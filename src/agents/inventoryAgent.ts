import { selectOptimalSupplier, type AllocationResult } from '../services/stockAllocator.ts';
import {
  formatCargoSummary,
  type IncidentType,
  type ReliefCamp,
  type SimulationState,
  type StructuredAgentOutput,
  type SupplyStock,
  type Warehouse,
} from '../types/domain.ts';

export interface InventoryAgentResult {
  allocation: AllocationResult | null;
  selectedWarehouse: Warehouse | null;
  backupWarehouse: Warehouse | null;
  allocatedCargo: SupplyStock;
  hasShortfall: boolean;
  inputSummary: string;
  decision: string;
  output: StructuredAgentOutput;
}

export function runInventoryAgent(
  state: SimulationState,
  incidentType: IncidentType,
  requiredCargo: SupplyStock,
  destinationCamp: ReliefCamp,
  isolatedWarehouseIds: string[] = [],
): InventoryAgentResult {
  const exclusions = new Set<string>(isolatedWarehouseIds);
  if (incidentType === 'WAREHOUSE_OUTAGE') exclusions.add('WH-CENTRAL');

  const allocation = selectOptimalSupplier(
    state.warehouses,
    requiredCargo,
    destinationCamp.coords,
    Array.from(exclusions),
  );

  const onlineCount = state.warehouses.filter((w) => w.status !== 'OFFLINE').length;

  if (!allocation) {
    const decision = 'No online regional warehouse available; human supply intervention required.';
    return {
      allocation: null,
      selectedWarehouse: null,
      backupWarehouse: null,
      allocatedCargo: { medicalKits: 0, drinkingWaterL: 0, foodPacks: 0, powerGenerators: 0 },
      hasShortfall: true,
      inputSummary: `${onlineCount}/${state.warehouses.length} hubs online`,
      decision,
      output: {
        headline: 'No Eligible Supply Hub Online',
        decision,
        summary: 'All regional warehouses are currently offline. Restore at least one hub in Inventory & Suppliers before approving dispatch.',
        highlights: [
          '0 online hubs available for reservation',
          'Negative inventory protection prevented unauthorized allocation',
        ],
        metrics: [
          { label: 'Online Hubs', value: '0/4' },
          { label: 'Coverage', value: '0%' },
          { label: 'Action', value: 'Manual' },
        ],
      },
    };
  }

  const coveragePct = Math.round(allocation.coverageRatio * 100);
  const hasShortfall = Object.keys(allocation.shortfalls).length > 0;
  const cargoText = formatCargoSummary(allocation.allocatedCargo);
  const decision = `Proposed reservation from ${allocation.warehouse.name} (${coveragePct}% demand coverage).`;

  return {
    allocation,
    selectedWarehouse: allocation.warehouse,
    backupWarehouse: allocation.backupWarehouse,
    allocatedCargo: allocation.allocatedCargo,
    hasShortfall,
    inputSummary: `Audited ${onlineCount} online hubs for ${formatCargoSummary(requiredCargo)}`,
    decision,
    output: {
      headline: `Source Selected · ${allocation.warehouse.name}`,
      decision,
      summary: `${allocation.reason}${allocation.backupWarehouse ? ` Secondary reserve identified at ${allocation.backupWarehouse.name}.` : ''}`,
      highlights: [
        `Proposed manifest: ${cargoText}`,
        allocation.preservesSafetyBuffer
          ? 'Unreserved stock remains above 15% safety threshold'
          : 'Safety buffer alert: stock replenishment advised after dispatch',
        'Reservation held as proposal until operator approval',
      ],
      metrics: [
        { label: 'Primary Hub', value: allocation.warehouse.id },
        { label: 'Coverage', value: `${coveragePct}%` },
        { label: 'Backup', value: allocation.backupWarehouse?.id ?? 'None' },
      ],
    },
  };
}
