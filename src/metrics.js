'use strict';
// Turns cleaned rows into the numbers the page shows. Pure functions.

const DAY = 86400000;
const toMs = (d) => Date.parse(d + 'T00:00:00Z');
const toDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// Alert thresholds, in one place so they are easy to challenge.
const T = {
  errAlertRatio: 2, errAlertFloor: 0.01,   // error rate >= 2x prior week AND >= 1%
  p95AlertRatio: 1.5, p95AlertMinDelta: 100, // p95 >= 1.5x prior week AND +100ms
  watchRatio: 1.25,
  minDaysPerWindow: 3,
};

function aggregate(rows) {
  let requests = 0, errors = 0, cost = 0, costDays = 0, p95w = 0, p95req = 0;
  for (const r of rows) {
    requests += r.requests;
    errors += r.errors;
    if (r.cost_usd != null) { cost += r.cost_usd; costDays++; }
    if (r.p95_ms != null) { p95w += r.p95_ms * r.requests; p95req += r.requests; }
  }
  return {
    days: new Set(rows.map((r) => r.date)).size,
    requests,
    errors,
    // total errors / total requests; NOT the mean of daily rates
    errorRate: requests ? errors / requests : null,
    // request-weighted mean of daily p95s (percentiles can't be exactly merged; this is an approximation)
    p95: p95req ? p95w / p95req : null,
    cost: costDays ? cost : null,
  };
}

function windows(rows, endDate) {
  const end = toMs(endDate);
  const inWin = (from, to) => rows.filter((r) => { const t = toMs(r.date); return t >= from && t <= to; });
  return {
    recent: inWin(end - 6 * DAY, end),
    prior: inWin(end - 13 * DAY, end - 7 * DAY),
  };
}

const ratio = (a, b) => (a != null && b ? a / b : null);

function assess(name, recent, prior) {
  const out = { status: 'ok', reasons: [], recent, prior };
  if (recent.days < T.minDaysPerWindow || prior.days < T.minDaysPerWindow) return out; // not enough history to judge
  const er = ratio(recent.errorRate, prior.errorRate);
  const pr = ratio(recent.p95, prior.p95);
  const pct = (x) => (x * 100).toFixed(2) + '%';
  const ms = (x) => Math.round(x) + 'ms';
  const errAlert = er >= T.errAlertRatio && recent.errorRate >= T.errAlertFloor;
  const p95Alert = pr >= T.p95AlertRatio && recent.p95 - prior.p95 >= T.p95AlertMinDelta;
  if (errAlert) out.reasons.push(`error rate ${pct(recent.errorRate)} vs ${pct(prior.errorRate)} the week before (×${er.toFixed(1)})`);
  if (p95Alert) out.reasons.push(`p95 latency ${ms(recent.p95)} vs ${ms(prior.p95)} the week before (×${pr.toFixed(1)})`);
  if (errAlert || p95Alert) { out.status = 'alert'; return out; }
  if ((er >= T.watchRatio && recent.errorRate >= 0.005) || (pr >= T.watchRatio && recent.p95 - prior.p95 >= 20)) out.status = 'watch';
  return out;
}

const delta = (cur, prev) => (cur != null && prev ? (cur - prev) / prev : null);

/**
 * @param {object[]} rows cleaned rows
 * @param {{services?: string[], q?: string, from?: string, to?: string}} opts
 */
function summarize(rows, opts = {}) {
  const { services, q, from, to } = opts;
  const allDates = rows.map((r) => r.date);
  const bounds = { min: allDates[0] || null, max: allDates[allDates.length - 1] || null };

  let sel = rows;
  if (services && services.length) sel = sel.filter((r) => services.includes(r.service));
  if (q) sel = sel.filter((r) => r.service.includes(q.toLowerCase()));
  if (from) sel = sel.filter((r) => r.date >= from);
  if (to) sel = sel.filter((r) => r.date <= to);

  if (!sel.length) return { bounds, range: null, kpis: null, services: [], alerts: [] };

  const first = sel[0].date;
  const last = sel[sel.length - 1].date;
  const expectedDates = [];
  for (let t = toMs(first); t <= toMs(last); t += DAY) expectedDates.push(toDate(t));

  const names = [...new Set(sel.map((r) => r.service))];
  const svc = names.map((name) => {
    const mine = sel.filter((r) => r.service === name);
    const w = windows(mine, last);
    const a = assess(name, aggregate(w.recent), aggregate(w.prior));
    const have = new Set(mine.map((r) => r.date));
    return {
      name,
      region: mine[0].region,
      ...aggregate(mine),
      recent: a.recent,
      prior: a.prior,
      status: a.status,
      reasons: a.reasons,
      missingDays: expectedDates.filter((d) => !have.has(d)),
      series: mine.map((r) => ({ date: r.date, errorRate: r.errors / r.requests, p95: r.p95_ms, requests: r.requests })),
    };
  });

  const rank = { alert: 0, watch: 1, ok: 2 };
  svc.sort((x, y) => rank[x.status] - rank[y.status] || (y.errorRate ?? 0) - (x.errorRate ?? 0));

  const alerts = svc.filter((s) => s.status === 'alert').map((s) => ({ service: s.name, text: s.reasons.join('; ') }));

  const w = windows(sel, last);
  const rec = aggregate(w.recent), pri = aggregate(w.prior);
  const total = aggregate(sel);
  const slowest = svc.filter((s) => s.p95 != null).sort((x, y) => y.recent.p95 - x.recent.p95)[0];
  const hasPrior = pri.days >= T.minDaysPerWindow;

  return {
    bounds,
    range: { from: first, to: last },
    kpis: {
      errorRate: { value: total.errorRate, recent: rec.errorRate, prior: hasPrior ? pri.errorRate : null, change: hasPrior ? delta(rec.errorRate, pri.errorRate) : null },
      slowest: slowest ? { service: slowest.name, recentP95: slowest.recent.p95, priorP95: hasPrior ? slowest.prior.p95 : null } : null,
      cost: { total: total.cost, recent: rec.cost, prior: hasPrior ? pri.cost : null, change: hasPrior ? delta(rec.cost, pri.cost) : null },
      requests: total.requests,
    },
    services: svc,
    alerts,
  };
}

module.exports = { summarize, aggregate, assess, windows, T };
