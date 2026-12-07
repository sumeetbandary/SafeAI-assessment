'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows } = require('../src/clean');
const { summarize, aggregate } = require('../src/metrics');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
const { rows } = cleanRows(raw);

test('error rate is total errors / total requests, not the mean of daily rates', () => {
  const r = aggregate([
    { date: '2026-10-01', requests: 100, errors: 50, p95_ms: 10, cost_usd: 1 },
    { date: '2026-10-02', requests: 900, errors: 0, p95_ms: 10, cost_usd: 1 },
  ]);
  assert.equal(r.errorRate, 0.05); // mean of daily rates would be 0.25
});

test('null p95 and null cost are ignored, not counted as zero', () => {
  const r = aggregate([
    { date: '2026-10-01', requests: 100, errors: 0, p95_ms: 200, cost_usd: 10 },
    { date: '2026-10-02', requests: 100, errors: 0, p95_ms: null, cost_usd: null },
  ]);
  assert.equal(r.p95, 200);
  assert.equal(r.cost, 10);
});

test('search is the only service flagged, on the full range', () => {
  const s = summarize(rows);
  assert.deepEqual(s.alerts.map((a) => a.service), ['search']);
  assert.equal(s.services[0].name, 'search'); // worst first
});

test('stable services are not flagged on their own', () => {
  const s = summarize(rows, { services: ['ledger', 'web-gateway'] });
  assert.equal(s.alerts.length, 0);
});

test('early date range (before the slide) raises no alert', () => {
  const s = summarize(rows, { from: '2026-10-01', to: '2026-10-15' });
  assert.equal(s.alerts.length, 0);
});

test('service filter, search and date filter narrow the output', () => {
  assert.equal(summarize(rows, { services: ['ledger'] }).services.length, 1);
  assert.equal(summarize(rows, { q: 'pay' }).services[0].name, 'payments-api');
  const s = summarize(rows, { services: ['ledger'], from: '2026-10-10', to: '2026-10-12' });
  assert.equal(s.services[0].series.length, 3);
});

test('missing day is reported as a gap for web-gateway', () => {
  const g = summarize(rows).services.find((x) => x.name === 'web-gateway');
  assert.deepEqual(g.missingDays, ['2026-10-19']);
});

test('empty selection returns an empty shape, not a crash', () => {
  const s = summarize(rows, { q: 'nope' });
  assert.equal(s.range, null);
  assert.deepEqual(s.services, []);
});
