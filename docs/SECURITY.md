# ReliefMesh AI — Security Architecture & Policy (`SECURITY.md`)

## 1. Credential & Secret Protection

- **Server-Only Gemini Key:** `GEMINI_API_KEY` is accessed exclusively in server-side `/api/coordinate.ts` and `/api/health.ts`. It is never prefixed with `VITE_`, never bundled into browser JavaScript, and never requested via any client UI form.
- **No Committed Secrets:** `.gitignore` excludes `.env`, `.env.local`, `.env.*.local`, and temporary state artifacts. `.env.example` contains safe placeholder keys only.

---

## 2. Authentication & Role-Based Access Control (RBAC)

- **Firebase Google OAuth:** Operators authenticate via Google Sign-In (`signInWithPopup`) with `request.auth.token.email_verified == true` enforced across all Cloud Firestore mutations.
- **Eight Operational Roles:**
  - `PLATFORM_ADMIN` / `ORGANISATION_ADMIN` / `EMERGENCY_COORDINATOR` / `DISPATCHER`: Authorized to approve dispatch proposals, verify facilities, and adjust warehouse inventory.
  - `FIELD_OFFICER` / `DRIVER`: Authorized to transmit live GPS and field SOS reports, update assigned vehicle telemetry, and confirm last-mile delivery proofs.
  - `SUPPLIER`: Authorized to register and update warehouse stock and mutual-aid resource offers.
  - `VIEWER`: Strictly read-only across both Cloud Firestore rules (`firestore.rules`) and server API handlers (`403 Forbidden` on write attempts).

---

## 3. Eight-Pillar Cloud Firestore Security Rules (`firestore.rules`)

Audited with `@firebase/eslint-plugin-security-rules` (`npm run lint:rules`):

1. **Master Gate:** Default-deny fallback (`match /{document=**} { allow read, write: if false; }`).
2. **Validation Blueprints:** Every collection enforces exact key allowlists (`hasAll` and `hasOnly`), string length caps (`isNonEmptyStr(val, maxLen)`), latitude/longitude bounds (`-90..90`, `-180..180`), and stock invariants (`0 <= reserved <= total`).
3. **Path Variable Hardening:** All document IDs are validated via `isValidId(id)` (`^[a-zA-Z0-9_-]{1,128}$`).
4. **Tiered Identity & Organisation Isolation:** `isSameOrg(orgId)` isolates multi-organisation records so operators only read/mutate records belonging to their active organisation.
5. **PII Isolation:** Operator email addresses and notification preferences are isolated inside `/users/{userId}/private/{docId}` (`allow list: if false`), preventing horizontal peer enumeration.
6. **Immutable Audit Ledger:** `/decision_audits/{auditId}` enforces `allow update, delete: if false;` so approved dispatches and operator overrides cannot be altered retroactively.

---

## 4. API & DOM Hardening

- **Strict Zod Validation:** Every POST/PATCH body and query parameter is validated with Zod before execution.
- **Sliding-Window Rate Limiting & Bounded Caches:** `checkRateLimit()` throttles abusive IPs (`429 Too Many Requests` with `Retry-After`), while `BoundedTtlCache` caps in-memory cache growth.
- **XSS-Free Leaflet Rendering & URL Sanitization:** Map markers and popups use `document.createElement` and `textContent` exclusively (zero `innerHTML` or `dangerouslySetInnerHTML`). External URLs are sanitized via `sanitizeExternalUrl()` (blocking `javascript:`, `data:`, `vbscript:`, `file:`) and `buildSafeOsmUrl()`.
- **HTTP Security Headers (`server.ts`):** Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-DNS-Prefetch-Control: off`, `Permissions-Policy: camera=(), microphone=(self), geolocation=(self)`, and disables `x-powered-by`.

---

## 5. Vulnerability Reporting

If you discover a security vulnerability in ReliefMesh AI, please report it responsibly by opening a private security advisory on GitHub (`https://github.com/B-JASWANTH-REDDY/ReliefMesh/security/advisories`) rather than a public issue.
