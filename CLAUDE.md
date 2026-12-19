# cafe-forecast-mcp

A read-only MCP server with one MCP App chart, over a synthetic snapshot of an invented coffee chain. See README.md for what it does and how it is tested.

## Rules

- **The server computes no figure.** Every number and its display words come from `data/snapshot.json`, written by `scripts/build-snapshot.ts` from the engine in `src/engine/`. To change a figure, change the engine or `src/data/chain.ts`, then run `npm run data` and `npm test`.
- **Read-only.** Every tool keeps `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. No writes, network calls, environment variables, keys or secrets in `api/` or `src/`.
- **Invented data only.** Never add the name of a real business, place or person. New shops, areas and events must be made up.
- **Deterministic.** The generator and engine use basic arithmetic and no locale APIs, so the committed CSV and snapshot rebuild byte for byte on Node 20, 22 and 24. Keep it that way.
- **Answers:** plain words, US spelling, no em or en dashes, and say the data is synthetic. The snapshot guard and the tests enforce the dashes.
- **The view** (`src/chart-view.ts`) is one self-contained HTML string: no outside URLs, and its script uses no backticks or dollar-brace. It checks every payload with `VIEW_VALIDATOR` before drawing; when the payload changes, change the validator and its tests too.
- **The endpoint** (`src/endpoint.ts`) checks Origin, a 64 KB body cap and a batch cap before the MCP handler. Keep both `api/mcp.ts` and the local server on it.
- **Commits:** small and honest. Run `npm test` before each one.

## Commands

- `npm test`: typecheck and all Vitest checks
- `npm run data`: regenerate `data/sales.csv` and `data/snapshot.json`
- `npm run dev`: local endpoint at http://127.0.0.1:3330/mcp
- `npm run test:view`: the chart in headless Chrome (needs `CHROME` and `PLAYWRIGHT_CORE`)
- `MCP_URL=<live endpoint> npx vitest run test/mcp-roundtrip.test.ts`: the round trips against a deployed endpoint

## Deploy

Vercel, framework preset Other, no build command, no environment variables. `.env*` and `.vercel` stay ignored (`vercel link` writes `.env.local`).
