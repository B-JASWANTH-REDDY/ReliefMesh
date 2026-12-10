import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeFloodStormRisk, describeWeatherCode } from '../api/weather.ts';
import { sanitizeFirestoreId } from '../src/repositories/firestoreRepos.ts';
import {
  PRESET_REGIONS,
  RouteProxyRequestSchema,
  slugifyRegionId,
} from '../src/types/live.ts';

describe('Live Weather & Flood Risk Engine', () => {
  it('computes deterministic flood/storm risk scores accurately across weather severities', () => {
    const clear = computeFloodStormRisk({ precipitationMm: 0, windSpeedKmh: 8, weatherCode: 0 });
    expect(clear.score).toBe(0);
    expect(clear.level).toBe('LOW');

    const heavyRain = computeFloodStormRisk({
      precipitationMm: 12,
      windSpeedKmh: 48,
      weatherCode: 95,
    });
    expect(heavyRain.score).toBeGreaterThanOrEqual(75);
    expect(heavyRain.level).toBe('CRITICAL');
  });

  it('normalizes WMO weather codes cleanly', () => {
    expect(describeWeatherCode(0)).toBe('Clear Sky');
    expect(describeWeatherCode(63)).toBe('Rain');
    expect(describeWeatherCode(95)).toBe('Thunderstorm');
  });
});

describe('Global Region Presets & Zod Routing Schemas', () => {
  it('exposes worldwide disaster-prone region presets with valid WGS84 coordinates', () => {
    const names = PRESET_REGIONS.map((r) => r.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'Hyderabad',
        'Tokyo',
        'San Francisco',
        'London',
        'Manila',
        'Istanbul',
        'Nairobi',
        'São Paulo',
        'Sydney',
        'Vijayawada',
        'Chennai',
        'Mumbai',
        'Wayanad',
      ]),
    );
    expect(PRESET_REGIONS.length).toBeGreaterThanOrEqual(10);
    for (const r of PRESET_REGIONS) {
      expect(r.latitude).toBeGreaterThan(-90);
      expect(r.latitude).toBeLessThan(90);
      expect(r.longitude).toBeGreaterThan(-180);
      expect(r.longitude).toBeLessThan(180);
      expect(r.id).toMatch(/^[a-zA-Z0-9_-]+$/);
    }
  });

  it('generates Firestore-safe region IDs and document IDs', () => {
    const regId = slugifyRegionId('São Paulo / Metro!', -23.55, -46.63);
    expect(regId).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(regId.length).toBeLessThanOrEqual(64);

    const docId = sanitizeFirestoreId('OSM/node:12345 $% invalid!');
    expect(docId).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(docId.length).toBeLessThanOrEqual(128);
  });

  it('validates OSRM route proxy requests and rejects invalid coordinates', () => {
    const ok = RouteProxyRequestSchema.safeParse({
      origin: [17.385, 78.4867],
      destination: [17.44, 78.5],
      hazards: [{ center: [17.41, 78.49], radiusMeters: 600 }],
    });
    expect(ok.success).toBe(true);

    const bad = RouteProxyRequestSchema.safeParse({
      origin: [999, 78.4867],
      destination: [17.44, 78.5],
    });
    expect(bad.success).toBe(false);
  });
});

describe('Firestore Security Rules & Blueprint Zero-Trust Verification', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8'),
  ) as { entities: Record<string, unknown>; firestore: Record<string, unknown> };

  it('enforces Eight-Pillar zero-trust security invariants in firestore.rules', () => {
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain("incoming().safetyVerdict != 'BLOCKED'");
    expect(rulesText).toContain('match /private/{docId}');
    expect(rulesText).toContain('allow update, delete: if false;');
    expect(rulesText).toContain('allow delete: if false;');
  });

  it('declares all required operational collections in firebase-blueprint.json', () => {
    const paths = Object.keys(blueprint.firestore);
    for (const expected of [
      '/users/{userId}',
      '/users/{userId}/private/{docId}',
      '/warehouses/{warehouseId}',
      '/relief_camps/{campId}',
      '/trucks/{truckId}',
      '/hazards/{hazardId}',
      '/incidents/{incidentId}',
      '/relief_orders/{orderId}',
      '/emergency_facilities/{facilityId}',
      '/disaster_alerts/{alertId}',
      '/decision_audits/{auditId}',
    ]) {
      expect(paths).toContain(expected);
    }
  });
});
