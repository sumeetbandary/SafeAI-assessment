'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows } = require('../src/clean');

const row = (o) => ({ date: '2026-10-01', service: 'a', region: 'r', requests: 1000, errors: 10, p95_ms: 100, cost_usd: 5, ...o });

test('exact duplicate rows are removed and reported', () => {
  const { rows, issues } = cleanRows([row(), row()]);
  assert.equal(rows.length, 1);
  assert.match(issues[0].problem, /duplicate/i);
});

test('a differently-cased name that collides with different numbers is excluded, not reassigned', () => {
  const { rows, issues } = cleanRows([row({ service: 'Pay' }), row({ service: 'pay', requests: 5000 })].reverse());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].requests, 5000);
  assert.ok(issues.some((i) => /mislabelled/.test(i.problem)));
});

test('a differently-cased name with no collision is normalised and kept', () => {
  const { rows } = cleanRows([row({ service: 'Pay' })]);
  assert.equal(rows[0].service, 'pay');
});

test('missing p95 keeps the row but nulls the latency (never 0)', () => {
  const { rows } = cleanRows([row({ p95_ms: null })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].p95_ms, null);
});

test('negative cost is nulled, row kept', () => {
  const { rows, issues } = cleanRows([row({ cost_usd: -3 })]);
  assert.equal(rows[0].cost_usd, null);
  assert.ok(issues.some((i) => /cost/i.test(i.problem)));
});

test('impossible counts (errors > requests) are dropped', () => {
  assert.equal(cleanRows([row({ errors: 2000 })]).rows.length, 0);
});

test('real file: 241 rows in, 239 usable, one row per service per day', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'service-usage.json'), 'utf8'));
  const { rows } = cleanRows(raw);
  assert.equal(raw.length, 241);
  assert.equal(rows.length, 239);
  assert.equal(new Set(rows.map((r) => r.date + r.service)).size, rows.length);
  assert.equal(new Set(rows.map((r) => r.service)).size, 8);
  assert.ok(rows.every((r) => r.service === r.service.toLowerCase()));
  assert.ok(!rows.some((r) => r.service === 'web-gateway' && r.date === '2026-10-19')); // gap preserved, not invented
});
