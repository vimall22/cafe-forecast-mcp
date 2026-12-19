# cafe-forecast-mcp

A read-only [MCP](https://modelcontextprotocol.io) server that answers forecast questions about **Larkspindle Coffee**, an invented chain of 12 coffee shops, and draws an interactive forecast chart right inside the chat. Ask "Which shops are likely to run tight on Saturday?" and get the answer, the reason and a suggested step, with the figures to back it.

Every figure is synthetic. The sales history comes from a seeded generator, and a small, explainable forecast engine turns it into a snapshot at build time. The server only reads that snapshot.

**Live endpoint:** `https://<pending>/mcp`

<!-- GIF: the forecast chart rendering inside Claude goes here (docs/chart-in-claude.gif). -->
> A short recording of the chart inside Claude goes here (pending).

## What you can ask

- "Give me the overview for this morning."
- "Which shops are likely to run tight on Saturday?"
- "How is Wickerlamp Pier looking for the next two weeks?"
- "Why is Brassdial Square so high on the 24th?"
- "Is the chain on track for this week's target? Who is behind?"
- "Show me the forecast chart for Brisquell Harbor."

## Add it to Claude as a custom connector

These steps follow Claude's help center article *Get started with custom connectors using remote MCP*.

**Free, Pro and Max plans**

1. Open Claude's connectors page: [claude.ai/customize/connectors](https://claude.ai/customize/connectors).
2. Click **+ Add**, then **Add custom connector**.
3. Paste the endpoint URL (`https://<pending>/mcp`) and click **Continue**.
4. Check the name Claude filled in, set **Sign-in method** to **No sign-in**, and click **Add**.

Free plans allow one custom connector.

**Team and Enterprise plans**

An Owner adds it once for the organization: **Organization settings > Connectors**, click **Add**, hover over **Custom**, select **Web**, paste the URL, click **Continue**, set **Sign-in method** to **No sign-in**, and click **Add**. Members then find it on their connectors page and click **Connect**.

**Use it in a chat**

Name the connector in your question, or open the **+** button at the lower left of the chat, select **Connectors**, and turn it on. Claude marks custom connectors as not verified by Anthropic.

## Tools

All five tools are annotated read-only (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`). Each answer comes as plain text for any client and as `structuredContent` for clients that use it, and ends with the forecast version and the data notice.

| Tool | The question it answers | Inputs |
|---|---|---|
| `get_overview` | Start here. Today and the next 7 days for the chain, this week against target, how many shop-days may run tight, the first alerts to act on, events coming up, and the backtest accuracy. | none |
| `get_shop_forecast` | The next 14 days for a shop, an area or the whole chain, with likely ranges, 7 and 14-day totals and the busiest day. Give a day to get its full working, and for an area or the chain, each shop's figure that day. | `shop`, `day` (both optional) |
| `list_alerts` | What needs a decision: shop-days likely to run tight (or that could) against the rota they are staffed for, and shops behind or at risk on this week's target, each with the reason and a suggested step. | `shop`, `day`, `kind` (`all`, `run_tight`, `behind_target`) |
| `get_week_vs_target` | Where this week (Mon 12 to Sun 18 Oct) most likely lands against the weekly target: sold so far, the most likely rest, the likely range and a verdict. | `shop` (optional) |
| `show_forecast_chart` | An interactive chart (an MCP App): the most likely line inside its likely range, the last 14 days as sold, weekends, calendar events and, for a shop, its rota line with the days likely to run tight. | `shop` (optional) |

Inputs are forgiving. `shop` takes a shop name, an area name or an alias, with typos and partial names ("wickerlamp peir", "the station", "harbour"). An ambiguous name ("row") comes back with its candidates, and an unknown one with the closest names. `day` takes "today", "tomorrow", a weekday ("Friday"), or a date ("Sat 17 Oct", "2026-10-17"). Leave `shop` out for the whole chain.

The chart is one self-contained HTML document served as `ui://cafe-forecast-mcp/forecast-chart.html` (`text/html;profile=mcp-app`). It loads nothing from outside, declares no CSP, and follows the host's light or dark theme. Hosts without MCP Apps get the same figures as text.

## The invented chain

Larkspindle Coffee runs 12 shops in three areas of Brisquell, an invented coastal region:

- **Brisquell Harbor:** Wickerlamp Pier, Tollwhistle Quay, Saltwhorl Yard, Oarsend Row (closed Mondays)
- **Old Brisquell:** Brassdial Square, Ledgerhall Row (closed Sundays), Vatterly Arches, Shuttleby Lane
- **Brisquell Uplands:** Scholmere Green (closed Sundays), Railwhistle Halt, Pippinfold Rise, Emberkiln Hill

The calendar has the Brisquell Lantern Tide (a festival weekend each October), the Brisquell Half Marathon, the Scholmere College Open Day, the Old Brisquell Makers Market (the fourth Saturday of each month) and the college's breaks.

The history is one year of daily sales per shop, 14 Oct 2025 to 13 Oct 2026, written by `scripts/generate-sales.ts` with a fixed seed:

```
sales = base x trend x weekday shape x season x event lift x weather x noise
```

The weather is one draw per day shared by the whole region, so shops move together a little. The generator's settings (base sales, weekday shapes, seasons and how much each event really lifts each shop) are kept apart from what the business knows (shops, opening days, rota lines, targets, the event calendar). The engine never reads them: it has to learn them from the sales, as it would with real data.

The forecast is made on the morning of Wednesday 14 October 2026 and covers the next 14 days.

## How the forecast works

```
most likely = usual day lately x weekday x season change x event lift
```

An "ordinary" day is an open day with nothing on the calendar.

- **Usual day lately:** the average of the shop's last 28 ordinary days, with the weekday pattern and season taken out, then put back at the season of those days.
- **Weekday:** each weekday's share of its own week, averaged over the last 12 complete weeks with at least 3 ordinary days. A weekday closed in most of those weeks is a closed day.
- **Season:** the shop's average ordinary day by calendar month over the past year, relative to its yearly average, joined smoothly between months. The season change is the season on the day over the season of the usual-day window.
- **Event lift:** how much each calendar item moved the shop the last times it ran, against the 28 nearest ordinary days. An event with no past run adds nothing.

Ask `get_shop_forecast` for a shop and a day to see the working, for example:

> Usual day lately $2,630 × Saturday 1.30 × season 0.90 × Brisquell Lantern Tide 1.25 = $3,850 most likely.

**The likely range comes from a backtest.** The engine is rerun from each of the last 84 mornings of the history, using only the sales before that morning, and its forecasts for the next 14 days are compared with what sold. The likely range is the most likely figure times the 10th and 90th percentiles of actual over forecast, so about 8 days in 10 fell inside it. Totals (the days left this week, 7 and 14 days, an area, the chain) use the percentiles of their own sums rather than added daily ranges. In that backtest the chain's daily forecast was off by 5% on a typical day, and single shops by 7% to 15%.

**Alerts follow two plain rules.** A shop-day is *likely to run tight* when its most likely figure is above the rota line (the sales its standard rota is staffed for), and *could run tight* when only the top of its likely range is. A shop is *behind* its weekly target when even the top of its likely landing misses it, and *at risk* when only the top reaches it.

**Known limits.** One year of history means the season curve is learned from that same year, and the backtest uses the full year's season curve (it has no earlier year to learn it from). An event that ran once has a noisy lift: the half marathon's single past run shows almost no lift at Vatterly Arches. A real deployment would want more history.

## How the snapshot is built

```bash
npm run data            # both steps below
npm run data:generate   # seeded generator -> data/sales.csv (4,380 rows)
npm run data:snapshot   # sales + engine + backtest -> data/snapshot.json
```

`scripts/build-snapshot.ts` runs the engine and the backtest and writes every figure together with the words the answers print for it ("$3,850", "$3,210 to $4,460", the verdict sentences, the alert reasons). Before it writes, guards fail the build on a dash used as punctuation, any number that is not finite, or a file over 300 KB. The write is atomic (a temp file, then a rename). Add `-- --check` to either step to check without writing.

The server (`src/server.ts`, `src/tools.ts`) imports only `data/snapshot.json`. It computes no figure, holds no keys, reads no environment variables and makes no network calls; the tools choose and word what the snapshot already says.

## How the tests prove the numbers match

`npm test` runs the typecheck and 60 checks with [Vitest](https://vitest.dev). GitHub Actions runs them on Node 20 and 22.

- **Rebuild equals committed.** The generator reproduces `data/sales.csv` byte for byte, and rebuilding the snapshot from it reproduces `data/snapshot.json` byte for byte. The generator uses only basic arithmetic and no locale formatting, so the bytes are the same on every Node version.
- **The engine learns what was planted.** The Makers Market lift comes out within 0.08 of the hidden value at every shop it reaches (12 past runs), the college break effect within 0.06, and the closed days are found from the sales alone.
- **Every figure follows the stated rules.** Every likely range equals most likely times its backtest band, rounded to $10; areas and the chain are the sums of their shops; 7 and 14-day totals add their days; each day's working multiplies out to its most likely figure; the week's landing and verdict follow the rule; and there is an alert for exactly the shop-days above their rota line and the shops behind or at risk.
- **Every tool says what the snapshot says.** For every shop, area and day, each tool's text contains the snapshot's own strings and its `structuredContent` equals the snapshot's data. Typos, aliases, ids, ambiguous names and day phrases are covered, and every answer keeps the writing rules and ends with the data notice.
- **The chart gets exactly the snapshot.** For all 16 scopes the chart payload's days, totals and recent sales equal the snapshot; the view document has no outside URL, script or stylesheet, and speaks the MCP Apps handshake.
- **Bad input is refused, not crashed.** Wrong types, empty or overlong names, unknown kinds and extra fields come back as tool errors.
- **Read-only by construction.** All five tools carry read-only annotations, the snapshot is deep-frozen, calling every tool twice gives the same answers and leaves the snapshot unchanged, and the runtime code has no file writes, network calls or environment reads.
- **Real MCP round trips.** The official TypeScript SDK client connects on protocol 2026-07-28 and on 2025-11-25, and raw JSON-RPC runs as 2025-06-18 and 2025-11-25 hosts send it, both in-process and over real HTTP against the local server. GET on the endpoint answers 405 and a foreign `Host` header gets 403.

`npm run test:view` (not part of `npm test`) renders the chart in headless Chrome inside a sandboxed iframe under the default CSP, hosted by the MCP Apps `AppBridge` from `@modelcontextprotocol/ext-apps`, for seven cases (the chain, a hover, a shop, a shop with closed days, a phone width, dark mode and an error), and saves a screenshot of each. It needs Chrome and a copy of `playwright-core`, which this project does not install: set `CHROME` and `PLAYWRIGHT_CORE` to their paths.

## Tested with

- MCP Inspector CLI 2.20.0: `tools/list`, every tool and `resources/read` against the local server
- The official MCP TypeScript SDK client 2.4.0, on protocol 2026-07-28 and 2025-11-25
- Raw JSON-RPC requests as 2025-06-18 and 2025-11-25 hosts send them
- The chart view in headless Chrome with the ext-apps 2.0.4 `AppBridge` as the host
<!-- Add Claude here once the chart has been checked in a Claude chat. -->

## Run it locally

Node 20.19 or later.

```bash
npm ci
npm test
npm run dev   # serves http://127.0.0.1:3330/mcp
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:3330/mcp --transport http --method tools/list
```

The local server binds to 127.0.0.1 and checks the `Host` and `Origin` headers. Claude reaches connectors from Anthropic's servers, so to try it in Claude, deploy it to a public HTTPS URL.

## Deploy your own

It runs as one Vercel Function. Import the repository into Vercel with the **Other** framework preset, no build command and no environment variables. `api/mcp.ts` serves the endpoint, `vercel.json` rewrites `/mcp` to it and bundles the snapshot with the function, and `public/index.html` is a short page at `/` that shows the endpoint URL. The endpoint is `https://<your-project>.vercel.app/mcp`.

Then run the same round trips against it:

```bash
MCP_URL=https://<your-project>.vercel.app/mcp npx vitest run test/mcp-roundtrip.test.ts
```

## What it does not do

- **No sign-in.** Anyone with the URL can read what the tools return. That is fine only because every figure is invented. A connector over real data needs sign-in (OAuth) first, and each person scoped to their own shops.
- **No writes.** No tool can approve, order or change anything.
- **No live data.** It reads a fixed snapshot. There are no API keys, no AI model calls and no outside requests.
- **Not a production forecaster.** The engine is small on purpose so every figure can be explained in one line. It is not tuned for real sales.

## Project layout

```
api/mcp.ts                 Vercel Function (Streamable HTTP, stateless)
src/server.ts              McpServer: five tools, the chart resource, instructions
src/tools.ts               the tools as pure functions over the snapshot
src/match.ts               forgiving shop, area and day matching
src/chart-view.ts          the MCP App view (one HTML document)
src/snapshot.ts            loads and freezes data/snapshot.json
src/data/                  the invented chain and the seeded generator
src/engine/                forecast engine, backtest, snapshot build
scripts/                   data scripts, local server, view test
data/sales.csv             one year of generated daily sales
data/snapshot.json         every figure the server can say
test/                      Vitest suites and the view-test host
```

Built with TypeScript, the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) (v2), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) and Vercel Functions.

## License

[MIT](LICENSE). The chain, its region, shops, events and every figure are invented; any likeness to a real business is a coincidence.
