# Morning page: service health

The page an operations lead opens first. It answers one question in under a minute: **is anything getting worse, and where?**

```bash
npm start        # http://localhost:3000   (Node 18+, no dependencies, no install step)
npm test         # unit tests for the data cleaning and the numbers
```

## What you see
1. **Needs attention**: generated automatically. A service is flagged when, comparing the last 7 days of the selected range with the 7 days before, its error rate is at least 2× higher (and at least 1%), or its p95 latency is at least 1.5× higher (and at least 100 ms worse). On the supplied data this flags `search` (error rate ~0.7% → ~3.1%, p95 ~370 ms → ~1,200 ms) and nothing else.
2. **Three numbers**: error rate (last 7d, with change), slowest service by p95, and spend (with change).
3. **Service table**: sorted worst-first, with trend sparklines. Missing days are shown under the service name.
4. **Filters**: click service chips, pick a date range, or search by name. Everything, including the alerts, recomputes for the selection.
5. **Data quality** (collapsed at the bottom): every row we changed or dropped, and what we did.

API: `GET /api/summary?service=a,b&q=text&from=YYYY-MM-DD&to=YYYY-MM-DD` and `GET /api/data-quality`.

## Data problems found, and what I did
The file has 241 rows; 8 services × 30 days should be 240.

| Problem | What I did |
|---|---|
| `payments-api` on 2026-10-12 appears twice (identical) | Removed the duplicate |
| A `Payments-API` row on 2026-10-19 has ~588k requests, 46 ms p95, $147/day. That matches `web-gateway`, which has no row that day. | **Excluded.** It collides with the real `payments-api` row for the day, and I can't prove it belongs to web-gateway, so I did not move it. web-gateway shows as a gap on 10-19. Likely a mislabel; worth confirming upstream. |
| `p95_ms` is null (media-resize 10-05, auth-api 10-15) | Kept the row (requests/errors are fine); left out of latency averages. Not treated as 0. |
| Negative cost (search 10-09: -$130.28) | Cost left out of totals; row otherwise kept. It could be a credit/refund, but nothing says so. |
| Some costs are integers, not decimals | Harmless; no action. |

Not a problem, but handled: traffic dips ~40% on weekends. That is why trends compare 7-day windows rather than day to day.
Aggregates: error rate is total errors ÷ total requests (not an average of daily rates). The multi-day p95 is a request-weighted average of daily p95s, which is an approximation, since true percentiles can't be merged from daily values.

## How it's built
- `src/clean.js`: pure function, raw rows → cleaned rows + list of issues.
- `src/metrics.js`: pure functions, rows + filters → KPIs, per-service stats, alerts. Thresholds live in one object (`T`).
- `server.js`: loads and cleans once at startup; serves the API and `public/`.
- `public/`: plain HTML/JS; server-supplied text is only ever inserted via `textContent`.
- `test/`: 15 tests with `node:test`, including checks against the real file (239 rows kept, search is the only alert, the web-gateway gap is preserved rather than invented).

## What I'd change
The alert rule is a fixed "this week vs last week" threshold. It works on this data but is blunt: a service with a naturally spiky week would false-alarm, and a slow burn across several weeks would not fire at all. With more time I'd give each service its own baseline (median and spread, by weekday) and alert on departures from it. I'd also push the cleaning rules upstream so bad rows are rejected at ingestion instead of repaired in the dashboard.

## Where I stopped
Everything in the brief's core and all the stretches (date range, search, auto-flagged trend, tests) are done. Not done: persistent filter state in the URL, and charts beyond sparklines.
