# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 2.4.x   | :white_check_mark: |
| < 2.4.0 | :x:                |

## Security Architecture Highlights

1. **Zero Client-Side Secret Exposure:** `GEMINI_API_KEY` is accessed exclusively on the server (`/api/coordinate.ts`, `/api/health.ts`) via `process.env.GEMINI_API_KEY`.
2. **Hardened Cloud Firestore Security Rules:** `firestore.rules` enforces default-deny, exact schema validation synced with `firebase-blueprint.json`, role-based access control (`DISPATCHER`, `DRIVER`, `FIELD_OFFICER`, `SUPPLIER`, `VIEWER`), PII isolation under `/users/{uid}/private/info`, and immutable append-only `/decision_audits`.
3. **Input Validation & XSS Prevention:** All API payloads are validated with **Zod**. All Leaflet map markers and popups use safe DOM construction (`document.createElement`, `textContent`) with zero `innerHTML` or `dangerouslySetInnerHTML`. External links are sanitized through `sanitizeExternalUrl()` and `buildSafeOsmUrl()`.

Full technical details are documented in [`docs/SECURITY.md`](./docs/SECURITY.md).

## Reporting a Vulnerability

Please report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/B-JASWANTH-REDDY/ReliefMesh/security/advisories). Do not open public issues for suspected security vulnerabilities.
