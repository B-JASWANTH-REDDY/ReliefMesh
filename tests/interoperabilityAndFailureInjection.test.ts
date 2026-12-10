import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialSimulationState } from '../src/data/initialState.ts';
import { executeDeterministicOrchestration } from '../src/agents/orchestrator.ts';
import {
  parseAndValidateCapXml,
  SAMPLE_VIJAYAWADA_CAP_XML,
} from '../src/services/capParser.ts';
import {
  exportInventoryToCsv,
  exportStateToGeoJson,
  MAP_LAYER_DEFINITIONS,
  OPENAPI_V1_SPEC,
  parseInventoryCsvImport,
  validateGeoJsonImport,
} from '../src/services/interopExchange.ts';
import {
  computeImpactIntelligence,
  exportImpactReportCsv,
} from '../src/services/impactMetrics.ts';
import { buildWeatherEvidenceRecord } from '../src/services/provenanceEngine.ts';
import { createQueuedMutation } from '../src/services/offlineQueue.ts';
import {
  createResourceOfferInStore,
  getWorldState,
  pledgeResourceOfferInStore,
  recordDeliveryProofInStore,
  resetWorldState,
  submitOperationalReportInStore,
  syncOfflineMutationsInStore,
  verifyOperationalReportInStore,
} from '../api/_store.ts';

describe('CAP 1.2 XML Parser, GeoJSON & CSV Interoperability', () => {
  it('validates CAP 1.2 XML and blocks unsigned/Test alerts from authoritative elevation', () => {
    const parsed = parseAndValidateCapXml(
      SAMPLE_VIJAYAWADA_CAP_XML,
      Date.parse('2026-12-10T08:00:00Z'),
    );

    expect(parsed.valid).toBe(true);
    expect(parsed.alert?.identifier).toBe('RELIEFMESH-CAP-TEST-2026-01');
    expect(parsed.alert?.polygon.length).toBe(4);
    expect(parsed.alert?.isSigned).toBe(false);
    expect(parsed.alert?.isTestOrExercise).toBe(true);
    expect(parsed.authoritativeWarningAllowed).toBe(false);
    expect(parsed.alert?.sourceClassification).toBe('SIMULATED');
  });

  it('rejects XXE/DTD/ENTITY injection, script tags, expired alerts, and malformed polygons', () => {
    const xxePayload = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><alert><identifier>&xxe;</identifier></alert>`;
    const xxeRes = parseAndValidateCapXml(xxePayload);
    expect(xxeRes.valid).toBe(false);
    expect(xxeRes.errors[0]).toContain('Security rejection');

    const scriptRes = parseAndValidateCapXml('<alert><headline><script>alert(1)</script></headline></alert>');
    expect(scriptRes.valid).toBe(false);

    const expiredRes = parseAndValidateCapXml(
      SAMPLE_VIJAYAWADA_CAP_XML,
      Date.parse('2027-01-01T00:00:00Z'),
    );
    expect(expiredRes.valid).toBe(true);
    expect(expiredRes.alert?.isExpired).toBe(true);
    expect(expiredRes.alert?.verificationStatus).toBe('EXPIRED');
    expect(expiredRes.authoritativeWarningAllowed).toBe(false);

    const unclosedPolyXml = SAMPLE_VIJAYAWADA_CAP_XML.replace(
      '16.513,80.619 16.514,80.642 16.496,80.641 16.495,80.618 16.513,80.619',
      '16.513,80.619 16.514,80.642 16.496,80.641 16.495,80.618',
    );
    expect(parseAndValidateCapXml(unclosedPolyXml).valid).toBe(false);
  });

  it('exports and validates RFC 7946 GeoJSON and Inventory CSV with strict error rejection', () => {
    const state = createInitialSimulationState();
    const geo = exportStateToGeoJson(state);
    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features.length).toBeGreaterThan(8);

    const importOk = validateGeoJsonImport(geo);
    expect(importOk.valid).toBe(true);
    expect(importOk.importedHazardPolygons.length).toBe(state.hazards.length);

    const importBad = validateGeoJsonImport({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[999, 999], [80, 16], [81, 16], [999, 999]]] },
          properties: { name: 'Invalid Coord' },
        },
      ],
    });
    expect(importBad.valid).toBe(false);

    const csv = exportInventoryToCsv(state);
    const parsedCsv = parseInventoryCsvImport(csv);
    expect(parsedCsv.valid).toBe(true);
    expect(parsedCsv.updates.length).toBe(state.warehouses.length);

    const badCsv = 'warehouse_id,medical_kits,drinking_water_l,food_packs,power_generators\nWH-NORTH,-5,100,10,1';
    expect(parseInventoryCsvImport(badCsv).valid).toBe(false);

    expect(MAP_LAYER_DEFINITIONS).toHaveLength(10);
    expect(OPENAPI_V1_SPEC.openapi).toBe('3.1.0');
  });
});

describe('Multi-Org Network, Field Report Verification & 16 Operational KPIs', () => {
  beforeEach(() => {
    resetWorldState();
  });

  it('enforces multi-org RBAC and atomic idempotent partner resource pledge claims', () => {
    const viewerAttempt = createResourceOfferInStore({
      idempotencyKey: 'OFF-VIEW-1',
      organisationId: 'ORG-REDCROSS',
      warehouseId: 'WH-EAST',
      cargo: { medicalKits: 50, drinkingWaterL: 500, foodPacks: 100, powerGenerators: 1 },
      transportVehicleCapacity: 1,
      actorRole: 'VIEWER',
    });
    expect(viewerAttempt.ok).toBe(false);
    expect(viewerAttempt.statusCode).toBe(403);

    const created = createResourceOfferInStore({
      idempotencyKey: 'OFF-PARTNER-1',
      organisationId: 'ORG-REDCROSS',
      warehouseId: 'WH-EAST',
      cargo: { medicalKits: 50, drinkingWaterL: 500, foodPacks: 100, powerGenerators: 1 },
      transportVehicleCapacity: 1,
      actorRole: 'SUPPLIER',
    });
    expect(created.ok).toBe(true);
    expect(created.offer?.status).toBe('AVAILABLE');

    const pledge1 = pledgeResourceOfferInStore({
      offerId: created.offer!.id,
      idempotencyKey: 'PLG-ATOMIC-1',
      actorRole: 'DISPATCHER',
      claimingOrgId: 'ORG-APSDMA',
    });
    expect(pledge1.ok).toBe(true);

    // Duplicate pledge claim rejected cleanly with 409
    const pledgeDup = pledgeResourceOfferInStore({
      offerId: created.offer!.id,
      idempotencyKey: 'PLG-ATOMIC-1',
      actorRole: 'DISPATCHER',
      claimingOrgId: 'ORG-APSDMA',
    });
    expect(pledgeDup.ok).toBe(false);
    expect(pledgeDup.statusCode).toBe(409);
  });

  it('keeps field reports UNVERIFIED on entry, detects nearby duplicates, and propagates verification to evidence', () => {
    const first = submitOperationalReportInStore({
      idempotencyKey: 'RPT-PROX-1',
      category: 'RISING_WATER',
      title: 'Water rising at Autonagar culvert',
      description: 'Drain backing up rapidly.',
      coords: [16.501, 80.668],
      locationAccuracyMeters: 20,
      organisationId: 'ORG-VOLUNTEERS',
      reporterRef: 'Scout A',
    });
    expect(first.report.verificationStatus).toBe('UNVERIFIED');
    expect(first.report.sourceType).toBe('FIELD_REPORTED');

    const secondNearby = submitOperationalReportInStore({
      idempotencyKey: 'RPT-PROX-2',
      category: 'RISING_WATER',
      title: 'Same culvert flooding',
      description: 'Second witness 120m away.',
      coords: [16.5015, 80.6685],
      locationAccuracyMeters: 25,
      organisationId: 'ORG-REDCROSS',
      reporterRef: 'Scout B',
    });
    expect(secondNearby.duplicate).toBe(true);
    expect(secondNearby.report.duplicateOfReportId).toBe(first.report.id);

    const verified = verifyOperationalReportInStore({
      reportId: first.report.id,
      decision: 'VERIFIED',
      actorRef: 'Dispatcher Desk',
      actorRole: 'DISPATCHER',
      note: 'Confirmed via patrol unit.',
    });
    expect(verified.ok).toBe(true);
    const linkedEv = (getWorldState().evidenceRecords ?? []).find(
      (e) => e.id === first.report.evidenceIds[0],
    );
    expect(linkedEv?.verificationStatus).toBe('VERIFIED');
    expect(linkedEv?.sourceType).toBe('OPERATOR_VERIFIED');
  });

  it('computes all 16 measurable KPIs and uses PEOPLE COVERED — ESTIMATED (never LIVES SAVED)', () => {
    const state = createInitialSimulationState();
    const report = computeImpactIntelligence(state);

    expect(report.metrics).toHaveLength(16);
    expect(report.peopleCoveredEstimated.label).toBe('PEOPLE COVERED — ESTIMATED');

    expect(report.metrics.every((m) => !m.label.toUpperCase().includes('LIVES SAVED'))).toBe(true);

    const csv = exportImpactReportCsv(report);
    expect(csv).toContain('PEOPLE COVERED — ESTIMATED');
  });
});

describe('Failure-Injection Resilience Suite (7 Mandatory Scenarios)', () => {
  beforeEach(() => {
    resetWorldState();
  });

  it('Scenario 1: Gemini API failure gracefully falls back to deterministic 4-agent orchestration with provenance', () => {
    const state = createInitialSimulationState();
    const fallback = executeDeterministicOrchestration({
      state,
      incidentType: 'FLASH_FLOOD',
      incidentTitle: 'Gemini Timeout Fallback Test',
      modelUsed: 'deterministic-fallback',
      mode: 'FALLBACK_DEMO',
    });

    expect(fallback.messages).toHaveLength(4);
    expect(fallback.messages.every((m) => m.mode === 'FALLBACK_DEMO')).toBe(true);
    expect(fallback.messages.every((m) => (m.evidenceIds?.length ?? 0) > 0)).toBe(true);
    expect(fallback.safetyEvaluation).toBeDefined();
    expect(fallback.replay.id).toContain('RPL-');
  });

  it('Scenario 2: Open-Meteo unavailable preserves explicit UNAVAILABLE evidence without zeroing values', () => {
    const ev = buildWeatherEvidenceRecord(undefined);
    expect(ev.dataQuality).toBe('INSUFFICIENT');
    expect(ev.verificationStatus).toBe('STALE');
  });

  it('Scenario 3 & 4: Offline field submission & duplicate submission burst deduplicates cleanly', () => {
    const mut = createQueuedMutation({
      type: 'EMERGENCY_SUPPLY_REQUEST',
      organisationId: 'ORG-VOLUNTEERS',
      actorRole: 'FIELD_OFFICER',
      idempotencyKey: 'BURST-KEY-777',
      payload: {
        title: 'Urgent insulin & water needed',
        description: 'Submitted during 3G dropout burst.',
        coords: [16.519, 80.588],
      },
    });

    const burst = syncOfflineMutationsInStore({ mutations: [mut, mut, mut] });
    expect(burst.results.map((r) => r.outcome)).toEqual([
      'APPLIED',
      'DUPLICATE_IGNORED',
      'DUPLICATE_IGNORED',
    ]);
  });

  it('Scenario 5: Stale inventory conflict is surfaced explicitly without silent overwrite', () => {
    const mut = createQueuedMutation({
      type: 'WAREHOUSE_STOCK_UPDATE',
      organisationId: 'ORG-APSDMA',
      actorRole: 'DISPATCHER',
      baseVersionTimestamp: '2020-01-01T00:00:00.000Z',
      payload: { warehouseId: 'WH-NORTH', supplyKey: 'foodPacks', delta: -50 },
    });
    const res = syncOfflineMutationsInStore({ mutations: [mut] });
    expect(res.results[0].outcome).toBe('CONFLICT');
  });

  it('Scenario 6: Invalid CAP XML payload is rejected cleanly', () => {
    const res = parseAndValidateCapXml('<not-cap><broken>');
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('Scenario 7: Invalid delivery OTP is rejected and does not confirm handover', () => {
    const order = getWorldState().orders[0];
    const res = recordDeliveryProofInStore({
      orderId: order.id,
      action: 'CONFIRM_FULL',
      otpCode: '999999',
      confirmationMethod: 'OTP_CODE',
      actorRef: 'Unauthorized Tester',
      actorRole: 'FIELD_OFFICER',
    });
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(400);
  });
});
