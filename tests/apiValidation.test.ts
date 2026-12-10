import { describe, expect, it } from 'vitest';
import {
  CoordinateRequestSchema,
  ManualOrderInputSchema,
  OrderDecisionSchema,
  StateMutationSchema,
} from '../src/types/domain.ts';

describe('apiValidation — strict Zod payload schemas', () => {
  it('rejects manual order when all relief supply quantities are zero', () => {
    const parsed = ManualOrderInputSchema.safeParse({
      campId: 'CAMP-PRAKASAM',
      priority: 'CRITICAL',
      medicalKits: 0,
      drinkingWaterL: 0,
      foodPacks: 0,
      powerGenerators: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects negative supply counts or out-of-range values', () => {
    const parsed = ManualOrderInputSchema.safeParse({
      campId: 'CAMP-PRAKASAM',
      priority: 'HIGH',
      medicalKits: -10,
      drinkingWaterL: 500,
      foodPacks: 0,
      powerGenerators: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it('validates coordinate request and order decision payloads', () => {
    expect(
      CoordinateRequestSchema.safeParse({
        incidentType: 'FLASH_FLOOD',
        liveAiEnabled: false,
      }).success,
    ).toBe(true);

    expect(
      OrderDecisionSchema.safeParse({
        proposalId: 'PROP-123',
        decision: 'APPROVE',
        operatorRole: 'DISPATCHER',
      }).success,
    ).toBe(true);

    expect(
      StateMutationSchema.safeParse({
        action: 'ADJUST_STOCK',
        warehouseId: 'WH-NORTH',
        supplyKey: 'medicalKits',
        delta: 50,
        operatorRole: 'DISPATCHER',
      }).success,
    ).toBe(true);
  });
});
