# ReliefMesh AI — Automated Testing Guide (`TESTING.md`)

## 1. Test Architecture Overview

ReliefMesh AI maintains **12 automated Vitest test suites (72 tests)** in `/tests/*.test.ts` validating deterministic algorithms, live API proxy resilience, security sanitizers, RBAC enforcement, offline sync recovery, and end-to-end 4-agent Server-Sent Events (SSE) streaming.

---

## 2. Test Suite Breakdown

| Suite File | Tier | Tests | Coverage Focus |
| :--- | :--- | :---: | :--- |
| `tests/geoUtils.test.ts` | Unit | 5 | Haversine distance, polyline length, point-in-polygon, segment-polygon hazard intersection |
| `tests/routeEngine.test.ts` | Unit | 3 | 14-node, 22-corridor Dijkstra zero-hazard shortest-path solver & `NO_SAFE_ROUTE` escalation |
| `tests/stockAllocator.test.ts` | Unit | 4 | Reservation-aware warehouse scoring, safety buffers, and offline hub exclusion |
| `tests/orchestrator.test.ts` | Unit | 2 | Sequential 4-agent execution (`HAZARD` → `INVENTORY` → `ROUTE` → `COORDINATOR`) |
| `tests/fairShareAndScenario.test.ts` | Unit | 4 | FairShare 15% regional reserve, anti-starvation wait-time boost, and What-If stress simulation |
| `tests/liveProviders.test.ts` | Integration | 7 | Open-Meteo risk index, weather code classifier, region slugifier, and real OSM facility normalization |
| `tests/orderApproval.test.ts` | Integration | 3 | Human-in-the-loop order approval, controlled operator override, and `409` idempotency protection |
| `tests/offlineSyncAndDelivery.test.ts` | Integration | 7 | Offline mutation queue replay, conflict detection, QR SVG matrix generator, and handover OTP proof |
| `tests/interoperabilityAndFailureInjection.test.ts` | Integration | 12 | OASIS CAP 1.2 XML parser, RFC 7946 GeoJSON import/export, OpenAPI v1 spec, and multi-org pledges |
| `tests/apiValidation.test.ts` | Security | 3 | Zod payload validation and `403` `VIEWER` read-only RBAC rejection |
| `tests/trustAndSafety.test.ts` | Security | 10 | Independent Safety Governor (`PASS`, `PASS_WITH_WARNINGS`, `REQUIRES_FIELD_CONFIRMATION`, `BLOCKED`) & TTL evidence provenance |
| `tests/securityAndIntegration.test.ts` | Security & E2E API | 12 | XSS URL sanitizers (`sanitizeExternalUrl`, `buildSafeOsmUrl`), `BoundedTtlCache` eviction, zero demo leakage in Real Connected Mode, `/api/health`, `/api/weather`, `/api/facilities`, `/api/route`, `/api/alerts`, and full 4-agent SSE stream on `POST /api/coordinate` |

---

## 3. Running Tests Locally & in CI

```bash
# Run all 12 test suites (72 tests)
npm test

# Run specific tiers
npm run test:unit
npm run test:integration
npm run test:security

# Run TypeScript strict compiler verification
npm run typecheck

# Audit Firestore security rules with @firebase/eslint-plugin-security-rules
npm run lint:rules

# Build production bundle
npm run build
```
