import { describe, expect, it } from 'vitest';
import { createInitialSimulationState } from '../src/data/initialState.ts';
import {
  calculateCoverage,
  deductWarehouseStock,
  evaluateWarehouseStatus,
  getAvailableStock,
  hasSufficientStock,
  selectOptimalSupplier,
} from '../src/services/stockAllocator.ts';
import type { SupplyStock } from '../src/types/domain.ts';

describe('stockAllocator — reservation-aware regional supplier matching', () => {
  it('computes unreserved available stock without ever going negative', () => {
    const state = createInitialSimulationState();
    const central = state.warehouses.find((w) => w.id === 'WH-CENTRAL')!;
    const avail = getAvailableStock(central);
    expect(avail.medicalKits).toBe(central.stock.medicalKits - central.reservedStock.medicalKits);
    expect(avail.drinkingWaterL).toBeGreaterThan(0);
  });

  it('skips offline hubs and selects best online supplier', () => {
    const state = createInitialSimulationState();
    const central = state.warehouses.find((w) => w.id === 'WH-CENTRAL')!;
    central.status = 'OFFLINE';

    const need: SupplyStock = {
      medicalKits: 120,
      drinkingWaterL: 2500,
      foodPacks: 400,
      powerGenerators: 4,
    };
    const res = selectOptimalSupplier(state.warehouses, need, state.camps[0].coords);
    expect(res).not.toBeNull();
    expect(res!.warehouse.id).not.toBe('WH-CENTRAL');
    expect(res!.coverageRatio).toBe(1);
    expect(hasSufficientStock(res!.warehouse, need)).toBe(true);
  });

  it('reports shortfalls accurately when demand exceeds unreserved stock', () => {
    const state = createInitialSimulationState();
    const south = state.warehouses.find((w) => w.id === 'WH-SOUTH')!;
    const hugeNeed: SupplyStock = {
      medicalKits: 200,
      drinkingWaterL: 0,
      foodPacks: 0,
      powerGenerators: 0,
    };
    const cov = calculateCoverage(south, hugeNeed);
    expect(cov.coverageRatio).toBeLessThan(1);
    expect(cov.shortfalls.medicalKits).toBeGreaterThan(0);
  });

  it('prevents negative inventory during stock deduction and detects LOW_STOCK', () => {
    const state = createInitialSimulationState();
    const north = state.warehouses[0];
    const next = deductWarehouseStock(north.stock, {
      medicalKits: 99999,
      drinkingWaterL: 500,
      foodPacks: 100,
      powerGenerators: 2,
    });
    expect(next.medicalKits).toBe(0);
    expect(evaluateWarehouseStatus(next, north.capacity, 'ONLINE')).toBe('LOW_STOCK');
  });
});
