import { describe, expect, it } from 'vitest';
import { getWorldState } from '../api/_store.ts';
import {
  buildDtnMuleBundlePacket,
  buildHl7FhirHospitalCapacityBundle,
  buildOasisEdxlDistributionEnvelopeXml,
  computeCampStockoutForecasts,
  computeColdChainTelemetry,
  FRONTIER_CAPABILITY_LAYERS,
  generateTamperProofAidHandshake,
  verifyTamperProofAidHandshake,
} from '../src/services/frontierResilienceEngine.ts';

describe('17-Layer Frontier Resilience & Swarm Capabilities Engine', () => {
  it('defines all 17 open-source disaster resilience layers across 4 tiers', () => {
    expect(FRONTIER_CAPABILITY_LAYERS).toHaveLength(17);
    const newCaps = FRONTIER_CAPABILITY_LAYERS.filter((l) => l.tier === 'NEW_CAPABILITIES');
    const blindSpots = FRONTIER_CAPABILITY_LAYERS.filter((l) => l.tier === 'BLIND_SPOTS');
    const frontier = FRONTIER_CAPABILITY_LAYERS.filter((l) => l.tier === 'FRONTIER_LAYER');
    const extreme = FRONTIER_CAPABILITY_LAYERS.filter((l) => l.tier === 'EXTREME_FAILURE');

    expect(newCaps).toHaveLength(5);
    expect(blindSpots).toHaveLength(5);
    expect(frontier).toHaveLength(4);
    expect(extreme).toHaveLength(3);
  });

  it('computes 48-hour camp stockout horizons and truck pre-positioning recommendations', () => {
    const state = getWorldState();
    const forecasts = computeCampStockoutForecasts(state);
    expect(forecasts.length).toBeGreaterThan(0);
    for (const fc of forecasts) {
      expect(fc.waterHoursRemaining).toBeGreaterThanOrEqual(2);
      expect(fc.foodHoursRemaining).toBeGreaterThanOrEqual(3);
      expect(fc.medicalHoursRemaining).toBeGreaterThanOrEqual(2);
      expect(['PRE_POSITION_NOW', 'SCHEDULE_24H_REPLENISH', 'STABLE_48H_BUFFER']).toContain(
        fc.prePositionAction,
      );
    }
  });

  it('computes WHO 2°C-8°C medical cold-chain telemetry for active fleet vehicles', () => {
    const state = getWorldState();
    const telemetry = computeColdChainTelemetry(state);
    expect(telemetry.length).toBe(state.trucks.length);
    expect(telemetry[0].targetRangeC).toEqual([2.0, 8.0]);
    expect(telemetry[0].compartmentTempC).toBeGreaterThanOrEqual(2.0);
  });

  it('signs and cryptographically verifies WebCrypto SHA-256 tamper-proof QR aid handshakes', async () => {
    const handshake = await generateTamperProofAidHandshake({
      orderId: 'ORD-TEST-01',
      campId: 'CAMP-01',
      campName: 'Benz Circle High School Relief Camp',
      cargoSummary: '40 Med Kits · 1,500L Water',
    });
    expect(handshake.sha256DigestHex).toMatch(/^[a-f0-9]{64}$/);

    const intactCheck = await verifyTamperProofAidHandshake(handshake);
    expect(intactCheck.valid).toBe(true);

    const tamperedCheck = await verifyTamperProofAidHandshake({
      ...handshake,
      cargoSummary: '10 Med Kits (Tampered)',
    });
    expect(tamperedCheck.valid).toBe(false);
  });

  it('builds valid HL7 FHIR R4 Hospital Capacity MeasureReport Bundles, OASIS EDXL-DE 2.0 XML, and RFC 9171 DTN Bundles', () => {
    const state = getWorldState();
    const fhir = buildHl7FhirHospitalCapacityBundle(state, 'Hyderabad');
    expect(fhir.resourceType).toBe('Bundle');
    expect(fhir.type).toBe('collection');

    const edxlXml = buildOasisEdxlDistributionEnvelopeXml(state, 'Hyderabad');
    expect(edxlXml).toContain('<EDXLDistribution xmlns="urn:oasis:names:tc:emergency:EDXL:DE:2.0">');
    expect(edxlXml).toContain('<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">');

    const dtn = buildDtnMuleBundlePacket(state, 'Hyderabad');
    expect(dtn.bpVersion).toBe(7);
    expect(dtn.crdtStateVectorHash).toMatch(/^yjs-sv-[a-f0-9]{8}$/);
  });
});
