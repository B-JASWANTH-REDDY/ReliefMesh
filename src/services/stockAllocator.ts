import { haversineDistanceKm } from './geoUtils.ts';
import type {
  LatLngTuple,
  SupplyKey,
  SupplyStock,
  Warehouse,
  WarehouseStatus,
} from '../types/domain.ts';

export interface AllocationResult {
  warehouse: Warehouse;
  backupWarehouse: Warehouse | null;
  availableBefore: SupplyStock;
  allocatedCargo: SupplyStock;
  shortfalls: Partial<Record<SupplyKey, number>>;
  coverageRatio: number;
  distanceKm: number;
  preservesSafetyBuffer: boolean;
  reason: string;
}

const SUPPLY_KEYS: SupplyKey[] = [
  'medicalKits',
  'drinkingWaterL',
  'foodPacks',
  'powerGenerators',
];

/**
 * Unreserved available stock at a warehouse (never negative).
 */
export function getAvailableStock(warehouse: Warehouse): SupplyStock {
  return {
    medicalKits: Math.max(0, warehouse.stock.medicalKits - warehouse.reservedStock.medicalKits),
    drinkingWaterL: Math.max(0, warehouse.stock.drinkingWaterL - warehouse.reservedStock.drinkingWaterL),
    foodPacks: Math.max(0, warehouse.stock.foodPacks - warehouse.reservedStock.foodPacks),
    powerGenerators: Math.max(0, warehouse.stock.powerGenerators - warehouse.reservedStock.powerGenerators),
  };
}

/**
 * Recomputes warehouse availability status (<25% of capacity = LOW_STOCK).
 */
export function evaluateWarehouseStatus(
  stock: SupplyStock,
  capacity: SupplyStock,
  currentStatus: WarehouseStatus,
): WarehouseStatus {
  if (currentStatus === 'OFFLINE') return 'OFFLINE';
  const isLow = SUPPLY_KEYS.some(
    (key) => stock[key] / Math.max(1, capacity[key]) < 0.25,
  );
  return isLow ? 'LOW_STOCK' : 'ONLINE';
}

/**
 * Checks whether a warehouse has sufficient unreserved stock to fulfill requested cargo.
 */
export function hasSufficientStock(
  warehouse: Warehouse,
  requiredCargo: SupplyStock,
): boolean {
  if (warehouse.status === 'OFFLINE') return false;
  const avail = getAvailableStock(warehouse);
  return SUPPLY_KEYS.every((key) => avail[key] >= requiredCargo[key]);
}

/**
 * Computes fractional demand coverage (0..1), partial allocation, and safety buffer status.
 */
export function calculateCoverage(
  warehouse: Warehouse,
  requiredCargo: SupplyStock,
): {
  coverageRatio: number;
  allocatedCargo: SupplyStock;
  preservesSafetyBuffer: boolean;
  shortfalls: Partial<Record<SupplyKey, number>>;
} {
  const available = getAvailableStock(warehouse);
  let requestedCount = 0;
  let coveredSum = 0;
  let preservesSafetyBuffer = true;
  const shortfalls: Partial<Record<SupplyKey, number>> = {};
  const allocatedCargo: SupplyStock = {
    medicalKits: 0,
    drinkingWaterL: 0,
    foodPacks: 0,
    powerGenerators: 0,
  };

  for (const key of SUPPLY_KEYS) {
    const need = requiredCargo[key];
    if (need <= 0) continue;
    requestedCount += 1;

    const alloc = Math.min(available[key], need);
    allocatedCargo[key] = alloc;
    coveredSum += alloc / need;

    if (alloc < need) {
      shortfalls[key] = need - alloc;
    }

    const remainingRatio = (available[key] - alloc) / Math.max(1, warehouse.capacity[key]);
    if (remainingRatio < 0.15) {
      preservesSafetyBuffer = false;
    }
  }

  const coverageRatio = requestedCount === 0 ? 1 : coveredSum / requestedCount;
  return { coverageRatio, allocatedCargo, preservesSafetyBuffer, shortfalls };
}

/**
 * Selects the optimal online regional warehouse based on unreserved stock coverage,
 * safety buffer preservation, online health, and proximity to the relief camp.
 */
export function selectOptimalSupplier(
  warehouses: Warehouse[],
  requiredCargo: SupplyStock,
  destinationCoords: LatLngTuple,
  excludeWarehouseIds: string[] = [],
): AllocationResult | null {
  const excluded = new Set(excludeWarehouseIds);
  const eligible = warehouses.filter(
    (w) => w.status !== 'OFFLINE' && !excluded.has(w.id),
  );
  const fallbackOnline = warehouses.filter((w) => w.status !== 'OFFLINE');
  const pool = eligible.length > 0 ? eligible : fallbackOnline;

  if (pool.length === 0) return null;

  const ranked = pool.map((warehouse) => {
    const { coverageRatio, allocatedCargo, preservesSafetyBuffer, shortfalls } =
      calculateCoverage(warehouse, requiredCargo);
    const distanceKm =
      Math.round(haversineDistanceKm(warehouse.coords, destinationCoords) * 10) / 10;

    const score =
      coverageRatio * 100 +
      (preservesSafetyBuffer ? 20 : 0) +
      (warehouse.status === 'ONLINE' ? 12 : 0) -
      distanceKm * 1.4;

    return {
      warehouse,
      availableBefore: getAvailableStock(warehouse),
      allocatedCargo,
      coverageRatio: Math.round(coverageRatio * 100) / 100,
      distanceKm,
      preservesSafetyBuffer,
      shortfalls,
      score,
    };
  });

  ranked.sort((a, b) => b.score - a.score);
  const winner = ranked[0];
  const backup = ranked[1]?.warehouse ?? null;

  return {
    warehouse: winner.warehouse,
    backupWarehouse: backup,
    availableBefore: winner.availableBefore,
    allocatedCargo: winner.allocatedCargo,
    shortfalls: winner.shortfalls,
    coverageRatio: winner.coverageRatio,
    distanceKm: winner.distanceKm,
    preservesSafetyBuffer: winner.preservesSafetyBuffer,
    reason: `${winner.warehouse.name} provides ${Math.round(winner.coverageRatio * 100)}% unreserved stock coverage at ${winner.distanceKm} km${winner.preservesSafetyBuffer ? ' while maintaining >15% regional safety reserves' : ''}.`,
  };
}

/**
 * Safely deducts cargo quantities without ever permitting negative inventory.
 */
export function deductWarehouseStock(
  stock: SupplyStock,
  cargo: SupplyStock,
): SupplyStock {
  return {
    medicalKits: Math.max(0, stock.medicalKits - cargo.medicalKits),
    drinkingWaterL: Math.max(0, stock.drinkingWaterL - cargo.drinkingWaterL),
    foodPacks: Math.max(0, stock.foodPacks - cargo.foodPacks),
    powerGenerators: Math.max(0, stock.powerGenerators - cargo.powerGenerators),
  };
}
