## What & why
<!-- Link the OpenSpec change/task ids, e.g. add-lendloop-mvp 5.2 -->

## Checklist (SOC 2 CC8 change management)
- [ ] Only files this agent/PR owns were changed (see docs/CONTRACTS.md)
- [ ] Every new public Convex function starts with a `lib/auth.ts` helper
- [ ] Tenant-scoped reads use a `tenantId`-prefixed index; no `.filter` scans
- [ ] Inputs validated (`v.*` + LIMITS); errors use `lib/errors.ts`
- [ ] No secrets, emails or message bodies added to logs, n8n payloads or client DTOs
- [ ] Tests added/updated; `npm run ci` passes locally
- [ ] Docs/spec updated if behaviour changed

## Verification
<!-- Commands run and results -->
