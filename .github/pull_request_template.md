## Summary

Describe the problem or feature addressed by this Pull Request.

## Verification Checklist

- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm run lint:rules` passes with 0 Firestore rule violations
- [ ] `npm test` passes all unit, integration, security, and 4-agent SSE tests
- [ ] `npm run build` succeeds cleanly
- [ ] No client-side secret exposure (`GEMINI_API_KEY` remains server-only)
- [ ] Operational Honesty preserved (no fabricated telemetry or unverified facility claims)
