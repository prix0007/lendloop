<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

## LendLoop project rules

- Specs live only in OpenSpec: `openspec/changes/add-lendloop-mvp/` (run the CLI as `npx -y @fission-ai/openspec@2.3.0`).
- Contracts and file ownership: `docs/CONTRACTS.md`. Frozen files are changed only by the orchestrator.
- Next.js 16: `proxy.ts` (not middleware), async `params`, Cache Components on; read `node_modules/next/dist/docs/` before using a Next API.
- Import Convex `mutation`/`internalMutation` from `convex/lib/functions.ts` (aggregate triggers).
- Never commit secrets; env names only in `.env.example`. Local backend: `CONVEX_AGENT_MODE=anonymous npx convex dev --once`.
- Gate before commit: `npm run typecheck && npm run lint && npm run check:contracts && npm test`.
