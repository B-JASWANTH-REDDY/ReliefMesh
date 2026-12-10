import { findSafestShortestPath } from './routeEngine.ts';
import { getAvailableStock } from './stockAllocator.ts';
import type { SimulationState, SupplyStock } from '../types/domain.ts';
import type {
  AllocationPolicy,
  CampFairnessScore,
  FairShareAnalysis,
} from '../types/trust.ts';

export function createDefaultAllocationPolicy(): AllocationPolicy {
  return {
    id: 'POL-APSDMA-FAIR-01',
    name: 'Equitable Corridor Baseline Policy',
    organisationName: 'Vijayawada Joint Relief Coordination Cell',
    criticalMinimumCoveragePct: 60,
    regionalReserveRatioPct: 15,
    maxSingleCampConcentrationPct: 55,
    antiStarvationWaitThresholdMins: 60,
    allowPartialAllocation: true,
    weights: {
      unmetSeverity: 0.34,
      waitTime: 0.24,
      criticalShortage: 0.22,
      population: 0.12,
      vulnerability: 0.08,
    },
    updatedAt: new Date().toISOString(),
  };
}

function zeroStock(): SupplyStock {
  return { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 };
}

function sumUnits(s: SupplyStock): number {
  return s.medicalKits + Math.round(s.drinkingWaterL / 20) + s.foodPacks + s.powerGenerators * 15;
}

/**
 * Transparent FairShare Resource Allocation Engine.
 * Evaluates unmet severity, elapsed wait time (anti-starvation protection),
 * critical shortages, affected population, aggregated vulnerability needs,
 * road accessibility, regional reserves, and concentration limits.
 * Never ranks individual beneficiaries by sensitive personal attributes.
 */
export function evaluateFairShareAllocation(
  state: SimulationState,
  policyInput?: AllocationPolicy,
  nowMs = Date.now(),
): FairShareAnalysis {
  const policy = policyInput ?? state.allocationPolicy ?? createDefaultAllocationPolicy();
  const onlineWarehouses = state.warehouses.filter((w) => w.status !== 'OFFLINE');

  // 1. Aggregate total unreserved regional supply & reserve buffer
  const totalAvailable = zeroStock();
  for (const wh of onlineWarehouses) {
    const avail = getAvailableStock(wh);
    totalAvailable.medicalKits += avail.medicalKits;
    totalAvailable.drinkingWaterL += avail.drinkingWaterL;
    totalAvailable.foodPacks += avail.foodPacks;
    totalAvailable.powerGenerators += avail.powerGenerators;
  }

  const reserveRatio = Math.min(0.45, Math.max(0, policy.regionalReserveRatioPct / 100));
  const regionalReserveStock: SupplyStock = {
    medicalKits: Math.round(totalAvailable.medicalKits * reserveRatio),
    drinkingWaterL: Math.round(totalAvailable.drinkingWaterL * reserveRatio),
    foodPacks: Math.round(totalAvailable.foodPacks * reserveRatio),
    powerGenerators: Math.round(totalAvailable.powerGenerators * reserveRatio),
  };

  const distributable: SupplyStock = {
    medicalKits: Math.max(0, totalAvailable.medicalKits - regionalReserveStock.medicalKits),
    drinkingWaterL: Math.max(0, totalAvailable.drinkingWaterL - regionalReserveStock.drinkingWaterL),
    foodPacks: Math.max(0, totalAvailable.foodPacks - regionalReserveStock.foodPacks),
    powerGenerators: Math.max(0, totalAvailable.powerGenerators - regionalReserveStock.powerGenerators),
  };

  const maxPop = Math.max(1, ...state.camps.map((c) => c.population));

  // 2. Compute transparent per-camp fairness scores
  const rawCamps = state.camps.map((camp) => {
    const reqUnits = Math.max(1, sumUnits(camp.required));
    const delUnits = sumUnits(camp.delivered);
    const unmetUnits = sumUnits(camp.unmetDemand);
    const fulfilmentPct = Math.min(100, Math.round((delUnits / reqUnits) * 100));

    // Elapsed wait time since last completed delivery to this camp
    const campDeliveries = state.orders
      .filter((o) => o.destinationCampId === camp.id && o.deliveredAt)
      .map((o) => Date.parse(o.deliveredAt!))
      .filter((ms) => !Number.isNaN(ms))
      .sort((a, b) => b - a);

    const lastDeliveryMs = campDeliveries[0];
    const waitingTimeMins = lastDeliveryMs
      ? Math.max(5, Math.round((nowMs - lastDeliveryMs) / 60_000))
      : camp.priority === 'MODERATE'
        ? 95
        : camp.priority === 'HIGH'
          ? 75
          : 45;

    // Anti-starvation boost: explicitly lifts lower-volume camps waiting past threshold
    const starvationExcess = Math.max(0, waitingTimeMins - policy.antiStarvationWaitThresholdMins);
    const antiStarvationBoost =
      starvationExcess > 0 ? Math.min(25, Math.round(8 + starvationExcess * 0.25)) : 0;

    // Road accessibility from at least one online warehouse
    const roadAccessible = onlineWarehouses.some((wh) => {
      const route = findSafestShortestPath({
        startNodeId: wh.nodeId,
        endNodeId: camp.nodeId,
        nodes: state.roadNodes,
        segments: state.roadSegments,
        hazards: state.hazards,
      });
      return route.status === 'SAFE_ROUTE';
    });

    const unmetSeverityScore = Math.min(100, (unmetUnits / reqUnits) * 100);
    const waitTimeScore = Math.min(100, (waitingTimeMins / Math.max(1, policy.antiStarvationWaitThresholdMins)) * 75);
    const criticalShortageScore = Math.min(
      100,
      ((camp.unmetDemand.medicalKits / Math.max(1, camp.required.medicalKits)) * 60 +
        (camp.unmetDemand.drinkingWaterL / Math.max(1, camp.required.drinkingWaterL)) * 40),
    );
    const populationScore = Math.min(100, (camp.population / maxPop) * 100);
    // Aggregated non-PII shelter infrastructure vulnerability (e.g., generator/medical deficit)
    const vulnerabilityScore = Math.min(
      100,
      (camp.unmetDemand.powerGenerators / Math.max(1, camp.required.powerGenerators)) * 100,
    );

    const priorityFactor = camp.priority === 'CRITICAL' ? 1.15 : camp.priority === 'HIGH' ? 1.05 : 0.96;

    const baseScore =
      unmetSeverityScore * policy.weights.unmetSeverity +
      waitTimeScore * policy.weights.waitTime +
      criticalShortageScore * policy.weights.criticalShortage +
      populationScore * policy.weights.population +
      vulnerabilityScore * policy.weights.vulnerability;

    const compositeScore = Math.min(
      100,
      Math.round(baseScore * priorityFactor + antiStarvationBoost),
    );

    const repeatedShortage =
      fulfilmentPct < policy.criticalMinimumCoveragePct &&
      waitingTimeMins >= policy.antiStarvationWaitThresholdMins;

    return {
      camp,
      fulfilmentPct,
      criticalUnmetUnits: camp.unmetDemand.medicalKits + camp.unmetDemand.powerGenerators * 10,
      waitingTimeMins,
      antiStarvationBoost,
      repeatedShortage,
      roadAccessible,
      compositeScore,
    };
  });

  // 3. Apply Max Single-Camp Concentration Cap & Proportional Allocation
  const totalScore = Math.max(1, rawCamps.reduce((acc, c) => acc + c.compositeScore, 0));
  const maxShare = Math.min(90, Math.max(34, policy.maxSingleCampConcentrationPct)) / 100;

  let shares = rawCamps.map((c) => c.compositeScore / totalScore);
  // Clamp over-concentrated camps and redistribute surplus fairly
  let excess = 0;
  shares = shares.map((s) => {
    if (s > maxShare) {
      excess += s - maxShare;
      return maxShare;
    }
    return s;
  });
  if (excess > 0) {
    const uncappedIdx = shares
      .map((s, idx) => (s < maxShare ? idx : -1))
      .filter((idx) => idx >= 0);
    if (uncappedIdx.length > 0) {
      const addEach = excess / uncappedIdx.length;
      for (const idx of uncappedIdx) {
        shares[idx] = Math.min(maxShare, shares[idx] + addEach);
      }
    }
  }

  const camps: CampFairnessScore[] = rawCamps.map((item, idx) => {
    const share = shares[idx];
    const sharePct = Math.round(share * 100);

    const alloc: SupplyStock = {
      medicalKits: Math.min(
        item.camp.unmetDemand.medicalKits,
        Math.round(distributable.medicalKits * share),
      ),
      drinkingWaterL: Math.min(
        item.camp.unmetDemand.drinkingWaterL,
        Math.round((distributable.drinkingWaterL * share) / 50) * 50,
      ),
      foodPacks: Math.min(
        item.camp.unmetDemand.foodPacks,
        Math.round((distributable.foodPacks * share) / 10) * 10,
      ),
      powerGenerators: Math.min(
        item.camp.unmetDemand.powerGenerators,
        Math.round(distributable.powerGenerators * share),
      ),
    };

    const partialSupplyRecommended =
      policy.allowPartialAllocation &&
      (alloc.medicalKits < item.camp.unmetDemand.medicalKits ||
        alloc.drinkingWaterL < item.camp.unmetDemand.drinkingWaterL) &&
      alloc.medicalKits + alloc.drinkingWaterL + alloc.foodPacks + alloc.powerGenerators > 0;

    const reasons: string[] = [];
    reasons.push(`${item.fulfilmentPct}% fulfilled`);
    if (item.antiStarvationBoost > 0) {
      reasons.push(`+${item.antiStarvationBoost} anti-starvation wait boost (${item.waitingTimeMins}m since last delivery)`);
    }
    if (!item.roadAccessible) {
      reasons.push('road access currently degraded');
    }
    if (partialSupplyRecommended) {
      reasons.push('partial staged shipment recommended to protect regional reserves');
    }

    return {
      campId: item.camp.id,
      campName: item.camp.name,
      sector: item.camp.sector,
      priority: item.camp.priority,
      population: item.camp.population,
      fulfilmentPct: item.fulfilmentPct,
      criticalUnmetUnits: item.criticalUnmetUnits,
      waitingTimeMins: item.waitingTimeMins,
      antiStarvationBoost: item.antiStarvationBoost,
      repeatedShortage: item.repeatedShortage,
      roadAccessible: item.roadAccessible,
      compositeScore: item.compositeScore,
      recommendedSharePct: sharePct,
      recommendedAllocation: alloc,
      partialSupplyRecommended,
      rationale: reasons.join(' · '),
    };
  });

  camps.sort((a, b) => b.compositeScore - a.compositeScore);

  const totalReqAll = state.camps.reduce((acc, c) => acc + sumUnits(c.required), 0);
  const totalDelAll = state.camps.reduce((acc, c) => acc + sumUnits(c.delivered), 0);
  const regionCoveragePct = Math.min(100, Math.round((totalDelAll / Math.max(1, totalReqAll)) * 100));

  return {
    policyId: policy.id,
    policyName: policy.name,
    evaluatedAt: new Date(nowMs).toISOString(),
    camps,
    regionalReserveStock,
    totalAvailableStock: totalAvailable,
    regionCoveragePct,
    starvationAlertCampIds: camps.filter((c) => c.repeatedShortage).map((c) => c.campId),
    methodologyNote:
      'Configurable organisation policy weighting unmet severity, elapsed wait time (anti-starvation), critical shortages, shelter population, and aggregate infrastructure vulnerability. Thresholds are organisation-configurable and not hardcoded universal legal standards.',
  };
}
