# Contributing to ReliefMesh AI (`CONTRIBUTING.md`)

Thank you for contributing to **ReliefMesh AI**. Because this platform models safety-critical humanitarian logistics, all contributions must uphold strict deterministic safety, operational honesty, and zero-trust security standards.

---

## 1. Core Engineering Invariants

1. **Preserve the 4-Agent Architecture:** Keep the sequential agent pipeline strictly bounded to `01 Hazard Monitor`, `02 Inventory & Supplier`, `03 Route Optimization`, and `04 Dispatch Coordinator`. The **Safety Governor** (`src/services/decisionSafetyGuard.ts`) must remain an independent deterministic verifier.
2. **Operational Honesty (Zero Fabricated Telemetry):**
   - Never coerce missing weather readings to `0`—use `null` and explicit `UNAVAILABLE` states.
   - Never label OpenStreetMap Overpass facilities as `VERIFIED_OFFICIAL` or `OPEN` until verified by an authorised operator in Firestore.
   - Never label a geometric fallback route as `OSRM_LIVE`.
3. **Server-Only Secrets:** Never import `@google/genai` in client-side `src/` files or expose API keys with a `VITE_` prefix.
4. **XSS-Safe DOM & URL Sanitization:** Never use `innerHTML` or `dangerouslySetInnerHTML` in Leaflet markers or React components. Route external URLs through `sanitizeExternalUrl()` or `buildSafeOsmUrl()`.
5. **Blueprint & Firestore Rules Sync:** Any schema change in `firebase-blueprint.json` must be reflected verbatim in `firestore.rules` and pass `npm run lint:rules`.

---

## 2. Pull Request Verification Checklist

Before submitting a Pull Request, run the full verification suite locally:

```bash
npm run typecheck
npm run lint:rules
npm test
npm run build
```

All 12 test suites (72 tests) and the production Vite build must pass with zero errors.
