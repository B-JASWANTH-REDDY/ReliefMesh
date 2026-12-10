# ReliefMesh AI — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Email-Verified Identity Gate**: Every operational write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User email addresses and notification preferences live strictly under `/users/{userId}/private/{docId}` readable only by the owning UID or verified Platform Admin (`beyondtheearth75@gmail.com`).
4. **No Self-Assigned Admin Escalation**: Users creating their own `/users/{userId}` document cannot assign `PLATFORM_ADMIN` unless they match the verified bootstrap admin email. Regular users cannot elevate their own `role` during profile updates.
5. **Organisation-Scoped Multi-Tenant List Queries**: Every `allow list` rule explicitly evaluates `resource.data.organisationId` against the caller's profile organisation (or verified Platform Admin), never delegating filtering to the client.
6. **Immutable Audit Trail**: `/decision_audits/{auditId}` is create-only; updates and deletes are unconditionally denied (`false`).
7. **Terminal State Locking**: Once a `relief_orders` document reaches `DELIVERED` or `CANCELLED`, or an `incidents` document reaches `RESOLVED` or `CANCELLED`, non-admin updates are strictly rejected.
8. **Temporal & Structural Integrity**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string enforces `.size()`, and `createdAt` / `updatedAt` strictly match `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Rejected)
1. **Unauthenticated Read/Write**: Read `/warehouses/WH-1` or write `/incidents/INC-1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Write as `beyondtheearth75@gmail.com` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Escalation**: Regular user creates `/users/{uid}` with `role: "PLATFORM_ADMIN"` -> `PERMISSION_DENIED`.
4. **Role Escalation Update**: Regular user updates `/users/{uid}` changing `role` from `"DRIVER"` to `"DISPATCHER"` -> `PERMISSION_DENIED`.
5. **Cross-User PII Access**: User B reads `/users/userA/private/info` -> `PERMISSION_DENIED`.
6. **Driver Identity Spoofing**: User B creates `/incidents/INC-99` with `driverId: "userA"` -> `PERMISSION_DENIED`.
7. **Shadow Field Injection**: Authorised user creates `/warehouses/WH-2` with extra ghost key `isOfficialGovHub: true` -> `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Create `/hazards/` with a 500-char or slash-injected document ID -> `PERMISSION_DENIED`.
9. **Client Timestamp Tampering**: Create `/incidents/INC-2` with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Terminal Order Mutation**: Non-admin updates `/relief_orders/ORD-1` after `status == "DELIVERED"` -> `PERMISSION_DENIED`.
11. **Audit Log Tampering**: Attempt `update` or `delete` on `/decision_audits/AUD-1` -> `PERMISSION_DENIED`.
12. **Cross-Organisation Scraping**: Member of `ORG-REDCROSS` lists `/warehouses` belonging to `ORG-MEDSUPPLY` -> `PERMISSION_DENIED`.
