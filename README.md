# cafe-forecast-mcp

A read-only [MCP](https://modelcontextprotocol.io) server that answers forecast questions about **Larkspindle Coffee**, an invented chain of 12 coffee shops. In hosts that support MCP Apps, it also draws an interactive forecast chart inside the chat; other hosts get the same figures as text. Ask "Which shops are likely to run tight on Saturday?" (projected sales above what their standard shift schedule is built for) and get the answer, the reason, and a suggested step, with the figures to back it.

Every figure is synthetic. A seeded generator writes a year of sales, a small forecast engine turns them into a snapshot at build time, and the server only reads that snapshot. The engine computes every number once, ahead of time; the server can't compute, change or fetch anything, so every answer and the chart show exactly the figures in the snapshot.

**Live endpoint:** `https://cafe-forecast-mcp.vercel.app/mcp`

![The forecast chart for the whole chain: 14 days of actual sales, then the most likely line inside its likely range for the next 14 days](docs/chart.png)

*The chart view as rendered by the MCP Apps host bridge (`AppBridge` from `@modelcontextprotocol/ext-apps`) in headless Chrome, by `npm run test:view`.*

![A claude.ai chat: the question "show the Larkspindle chain forecast chart for the next 14 days" and the interactive forecast chart the connector draws in the reply](docs/chart-in-claude.gif)

*The same chart inside a claude.ai chat (December 2026), with the connector added as described below. The question names the connector.*

## What you can ask

- "Give me the overview for this morning."
- "Which shops are likely to run tight on Saturday?"
- "How is Wickerlamp Pier looking for the next two weeks?"
- "Why is Brassdial Square so high on the 24th?"
- "Is the chain on track for this week's target? Who is behind?"
- "Show me the forecast chart for Brisquell Harbor."

## Add it to Claude as a custom connector

These steps follow Claude's help center article [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). Check it if a button has moved.

**Individual plans (Free, Pro, Max and Ultra)**

1. Open Claude's connectors page: [claude.ai/customize/connectors](https://claude.ai/customize/connectors).
2. Click **+ Add**, then **Add custom connector**.
3. Paste `https://cafe-forecast-mcp.vercel.app/mcp` and click **Continue**.
4. Check the name Claude filled in, set **Sign-in method** to **No sign-in**, and click **Add**.

Free plans allow one custom connector.

**Team and Enterprise plans**

Owners and Primary Owners add it once for the organization: **Organization settings > Connectors**, click **Add**, hover over **Custom**, select **Web**, paste the URL, click **Continue**, set **Sign-in method** to **No sign-in**, and click **Add**. Members then find it on their connectors page and click **Connect**.

**Use it in a chat**

Name the connector in your question, or open the **+** button at the lower left of the chat, select **Connectors**, and turn it on. Claude marks custom connectors as not verified by Anthropic.

## Tools

All five tools are annotated read-only (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`). Each answer comes as plain text for any client and as `structuredContent` for clients that use it. Each one ends with the forecast version and the data notice ("Synthetic demo data: an invented coffee chain, not real figures.").

| Tool | The question it answers | Inputs |
|---|---|---|
| `get_overview` | Start here. Today and the next 7 days for the chain, this week against target, how many shop-days may run tight, the first alerts to act on, events coming up, and the backtest accuracy. | none |
| `get_shop_forecast` | The next 14 days for a shop, an area or the whole chain, with likely ranges, 7 and 14-day totals and the busiest day. Pass a day to get the full calculation, and for an area or the chain, each shop's figure for that day. | `shop`, `day` (both optional) |
| `list_alerts` | What needs a decision: shop-days that are likely to (or could) run tight against their staffing plan, and shops behind or at risk on this week's target, each with the reason and a suggested step. | `shop`, `day`, `kind` (`all`, `run_tight`, `behind_target`) |
| `get_week_vs_target` | Where this week (Mon 12 to Sun 18 Oct) most likely lands against the weekly target: sales so far, the most likely forecast for the remaining days, the likely range, and a verdict. | `shop` (optional) |
| `show_forecast_chart` | An interactive chart (an MCP App): the most likely line inside its likely range, actual sales for the last 14 days, weekends, calendar events, and (for a single shop) its staffing line with the days likely to run tight. | `shop` (optional) |

Inputs are forgiving. `shop` takes a shop name, an area name or an alias, with typos and partial names (for example "wickerlamp peir", "the station", or the UK spelling "harbour"). An ambiguous name ("row") comes back with its candidates, and an unknown one with the closest names. `day` takes "today", "tomorrow", a weekday ("Friday"), or a date ("Sat 17 Oct", "the 24th", "2026-10-17"). Leave `shop` out for the whole chain.

The chart is one self-contained HTML document served as `ui://cafe-forecast-mcp/forecast-chart.html` (`text/html;profile=mcp-app`). It loads nothing from outside and asks for no Content Security Policy exceptions, so the host runs it in its sandboxed frame under the host's own restrictive default. It checks the shape and size of every payload before drawing, and follows the host's light or dark theme. Hosts without MCP Apps get the chart tool's text instead: the 14-day total and range, the busiest day, the days that may run tight, the staffing line for a shop, the last 14 days of actual sales, and each forecast day's most likely figure and likely range.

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

The weather is one draw per day shared by the whole region, so shops move together a little. The generator's settings (base sales, weekday shapes, seasons, and how much each event really lifts each shop) are kept separate from what the business knows (shops, opening days, staffing lines, targets, and the event calendar). The engine never reads them: it has to learn them from the sales, as it would with real data.

The forecast is made on the morning of Wednesday 14 October 2026 and covers the next 14 days.

## How the forecast works

```
most likely = usual day lately x weekday x season change x event lift
```

An "ordinary" day is an open day with nothing on the calendar.

- **Usual day lately:** the average of the shop's last 28 ordinary days, with the weekday pattern and season taken out, then put back at the season of those days.
- **Weekday:** each weekday's share of its own week, averaged over the last 12 complete weeks with at least 3 ordinary days. A weekday closed in most of those weeks is a closed day.
- **Season:** the shop's average ordinary day by calendar month over the past year, relative to its yearly average, joined smoothly between months. The season change is that day's season value divided by the average season value of the usual-day window.
- **Event lift:** how much each calendar item moved the shop the last times it ran, against the 28 nearest ordinary days. An event with no past run adds nothing.

Ask `get_shop_forecast` for a shop and a day to see the full calculation, for example:

> Usual day lately $2,630 × Saturday 1.30 × season 0.90 × Brisquell Lantern Tide 1.25 = $3,850 most likely.

**The likely range comes from a backtest.** The engine is rerun from each of the last 84 mornings of the history, using only the sales before that morning for the usual day, the weekday pattern and the event lifts. The season curve is the full year's in every run, because one year of history has no earlier year to learn it from. Each run's forecasts for the next 14 days are compared with actual sales; the last 13 mornings have fewer than 14 days left to compare, so they count only the days that exist. The likely range is the most likely figure multiplied by the 10th and 90th percentiles of the actual-to-forecast ratio in that backtest. The band is calibrated on that same sample: about 8 days in 10 of those past days fell inside it, which is a description of the past, not a tested promise about new days. Totals (the remaining days this week, 7 and 14 days, an area, the chain) use the percentiles of their own sums rather than added daily ranges.

In that backtest, the chain's daily forecasts were off by 5% in aggregate (sales-weighted absolute error), and single shops' by 7% to 15%. Each figure is one aggregate over every compared day: the total absolute difference between forecast and actual sales, divided by total actual sales. It is not the error on a typical or median day.

**Alerts follow two plain rules.** A shop-day is *likely to run tight* when its most likely figure is above its staffing line (the sales its standard shift schedule is built for), and *could run tight* when only the top of its likely range is. A shop is *behind* its weekly target when even the top of its likely landing misses it, and *at risk* when only the top reaches it.

**Known limits.** One year of history means the season curve is learned from that same year, which also flatters the backtest a little. An event that ran once has a noisy lift: the half marathon's single past run shows almost no lift at Vatterly Arches. A real deployment would want more history.

## How the snapshot is built

```bash
npm run data            # both steps below
npm run data:generate   # seeded generator -> data/sales.csv (4,380 rows)
npm run data:snapshot   # sales + engine + backtest -> data/snapshot.json
```

`scripts/build-snapshot.ts` runs the engine and the backtest and writes every figure together with the words the answers print for it ("$3,850", "$3,210 to $4,460", the verdict sentences, the alert reasons). Before it writes, guards fail the build on any em or en dash (a house style rule for the answers), any number that is not finite, or a file over 300 KB. The write is atomic (a temp file, then a rename). Add `-- --check` to either step to check without writing.

At runtime the server takes every forecast figure and message from `data/snapshot.json`; besides the snapshot it imports only the MCP SDK packages, zod, and its own modules (the tools, name and day matching, the chart view and the endpoint checks). It computes no numbers, holds no keys, reads no environment variables, and makes no network calls; the tools select and format what is already in the snapshot.

## The public endpoint

`api/mcp.ts` serves the MCP endpoint as one stateless Vercel Function, behind three checks in `src/endpoint.ts` that run before the MCP handler:

- **Origin:** requests without an `Origin` header (every non-browser MCP client) pass. A present `Origin` must be a complete, well-formed origin (scheme, host and port, exactly as browsers send it) on an explicit allowlist: the endpoint's own origin, `https://claude.ai` and `https://claude.com`. An empty, malformed, opaque (`null`) or unlisted value gets 403. Responses carry no CORS headers.
- **Size:** a POST body over 64 KB (65,536 bytes) gets 413 before it is parsed. In a full SDK client session (discovery or initialize, `tools/list`, `resources/read` and all five tools), the largest request measured 351 bytes on protocol 2026-07-28 and 168 bytes on 2025-11-25; `test/endpoint.test.ts` asserts every request in such a session stays under 2 KB.
- **Batches:** a JSON-RPC batch of more than 10 messages gets 400.

GET and DELETE on the endpoint answer 405 (the server keeps no sessions). Rate limiting belongs in front of the function: see "Deploy your own".

## How the tests prove the numbers match

`npm test` runs the typecheck and 73 Vitest checks (3 more run only against a live endpoint). The CI workflow runs them on Node 20 and 22; locally they passed on Node 20.20, 22.24 and 24.18.

- **Rebuild equals committed.** The generator reproduces `data/sales.csv` byte for byte, and rebuilding the snapshot from it reproduces `data/snapshot.json` byte for byte. The generator and engine use only basic arithmetic and no locale formatting.
- **The engine learns what was planted.** The Makers Market lift comes out within 0.08 of the hidden value at every shop it reaches (12 past runs), the college break effect within 0.06, and the closed days and weekday shapes are found from the sales alone.
- **The snapshot follows its stated rules.** Every daily and total likely range equals its most likely figure multiplied by its backtest band, rounded to $10. The areas' and the chain's daily most likely figures and recent actual sales are the sums of their shops'. The 7 and 14-day most likely totals add their days. Each shop-day's calculation multiplies out to its most likely figure within $10. Each week's landing and verdict follow the rule. There is an alert for exactly the shop-days above their staffing line and the shops behind or at risk.
- **The tools say what the snapshot says.** `get_shop_forecast`, `get_week_vs_target` and `show_forecast_chart` are checked for every shop, every area and the chain; `get_shop_forecast` also for every shop on every forecast day; `get_overview` once; `list_alerts` unfiltered and with a set of shop, area, day and kind filters. In each case the text contains the snapshot's own strings and the `structuredContent` equals the snapshot's data. Name and day matching is checked on a list of typos, aliases, ids, ambiguous names and day phrases. Every answer is checked for the writing rules and the data notice.
- **The chart gets exactly the snapshot.** For all 16 scopes the chart payload's days, totals and recent sales equal the snapshot, and its text fallback carries the same figures. The view's payload check accepts every real payload and refuses 15 malformed or oversized ones, and the view runs it before drawing.
- **Bad input is refused, not crashed.** Twelve bad inputs (wrong types, empty or overlong names, unknown kinds, extra fields) come back as tool errors, both from the schemas and through an MCP client.
- **The endpoint guards hold.** No `Origin`, the endpoint's own origin, `https://claude.ai` and `https://claude.com` pass; 15 other values get 403, among them an empty header, `null`, a malformed value, `http://claude.ai`, a subdomain, an extra port, a trailing slash and two values in one header. A POST body over 64 KB gets 413, with or without a `Content-Length` header; a batch of 11 gets 400; and the Vercel Function's default export serves through the same checks.
- **Read-only by construction.** All five tools carry read-only annotations, the snapshot is deep-frozen, calling every tool twice gives the same answers and leaves the snapshot unchanged, and the runtime code has no file writes, network calls or environment reads.
- **Real MCP round trips.** The official TypeScript SDK client connects on protocol 2026-07-28 and on 2025-11-25, in-process and over real HTTP against the local server, and calls every tool. Raw JSON-RPC requests, as 2025-06-18 and 2025-11-25 hosts send them, are checked in-process. Against the local server, GET answers 405 and a foreign `Host` header gets 403.

`npm run test:view` (not part of `npm test`) renders the chart in headless Chrome inside a sandboxed iframe under a restrictive default CSP, hosted by the MCP Apps `AppBridge`, for eight cases: the chain, a hover, a shop, a shop with closed days, a phone width, dark mode, an unknown-name error and a malformed payload. It saves a screenshot of each. It needs Chrome and a copy of `playwright-core`, which this project does not install: set `CHROME` to the Chrome binary and `PLAYWRIGHT_CORE` to the path of a `playwright-core` package folder.

## Tested with

- **MCP Inspector CLI 2.20.0:** `tools/list`, every tool, and `resources/read` against the local server
- **The official MCP TypeScript SDK client 2.4.0** over HTTP, on protocol 2026-07-28 and 2025-11-25
- **The live round-trip suite** (`MCP_URL=... npx vitest run test/mcp-roundtrip.test.ts`) against the deployed endpoint
- **Claude Code** (headless, connecting to the deployed endpoint over remote HTTP), which answered forecast questions through the tools
- **claude.ai** (web, as a custom connector with no sign-in), which rendered the chart inside the chat: see the recording at the top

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

Add a rate limit in front of it with a Vercel Firewall rule that covers both `/mcp` and `/api/mcp` (the function answers on both paths).

## What it does not do

- **No sign-in.** Anyone with the URL can read what the tools return. That is fine only because every figure is invented. A connector over real data needs sign-in (OAuth) first, and each person scoped to their own shops.
- **No writes.** No tool can approve, order or change anything.
- **No live data.** It reads a fixed snapshot. There are no API keys, no AI model calls and no outside requests.
- **Not a production forecaster.** The engine is small on purpose so every figure can be explained in one line. It is not tuned for real sales.

## Project layout

```
api/mcp.ts                 Vercel Function (Streamable HTTP, stateless)
src/endpoint.ts            Origin, size and batch checks in front of the handler
src/server.ts              McpServer: five tools, the chart resource, instructions
src/tools.ts               the tools as pure functions over the snapshot
src/match.ts               forgiving shop, area and day matching
src/chart-view.ts          the MCP App view (one HTML document) and its payload check
src/snapshot.ts            loads and freezes data/snapshot.json
src/data/                  the invented chain and the seeded generator
src/engine/                forecast engine, backtest, snapshot build
scripts/                   data scripts, local server, view test
data/sales.csv             one year of generated daily sales
data/snapshot.json         every figure and message the server can return
docs/chart.png             the chart, from the view test
docs/chart-in-claude.gif   the chart inside a claude.ai chat
test/                      Vitest suites and the view-test host
```

Built with TypeScript, the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) (v2), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) and Vercel Functions.

## License

[MIT](LICENSE). The chain, its region, shops, events and every figure are invented; any likeness to a real business is a coincidence.
