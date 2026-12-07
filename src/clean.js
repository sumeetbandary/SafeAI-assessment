'use strict';
// Turns the raw rows into rows we can trust, and records everything we changed.
// Pure function: no I/O, so it is easy to test.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sameValues(a, b) {
  return ['region', 'requests', 'errors', 'p95_ms', 'cost_usd'].every((k) => a[k] === b[k]);
}

/**
 * @param {object[]} raw rows as read from service-usage.json
 * @returns {{rows: object[], issues: object[]}}
 *   rows:   cleaned rows, sorted by date then service
 *   issues: [{date, service, problem, action}] one per thing we touched
 */
function cleanRows(raw) {
  const issues = [];
  const note = (r, problem, action) =>
    issues.push({ date: r.date, service: r.service, problem, action });

  // Pass 1: structurally unusable rows are dropped (and reported).
  const valid = [];
  for (const r of raw) {
    if (!r || typeof r.service !== 'string' || !DATE_RE.test(r.date || '')) {
      note(r || {}, 'Missing/invalid date or service', 'Row dropped');
      continue;
    }
    if (!Number.isFinite(r.requests) || r.requests <= 0 || !Number.isFinite(r.errors) || r.errors < 0 || r.errors > r.requests) {
      note(r, 'Impossible request/error counts', 'Row dropped');
      continue;
    }
    valid.push({ ...r });
  }

  // Pass 2: service names. Rows already in canonical (lowercase) form are
  // processed first so that a differently-cased row can be judged against them.
  const isCanonical = (r) => r.service === r.service.trim().toLowerCase();
  const ordered = [...valid.filter(isCanonical), ...valid.filter((r) => !isCanonical(r))];

  const byKey = new Map();
  const rows = [];
  for (const r of ordered) {
    const canonical = r.service.trim().toLowerCase();
    const key = `${r.date}|${canonical}`;
    const existing = byKey.get(key);
    if (existing) {
      if (isCanonical(r) && sameValues(existing, r)) {
        note(r, 'Exact duplicate row', 'Duplicate removed, first kept');
      } else if (!isCanonical(r)) {
        note(
          r,
          `Service name "${r.service}" collides with an existing "${canonical}" row for the same day, but with different numbers (likely mislabelled)`,
          'Row excluded; not reassigned to another service'
        );
      } else {
        note(r, 'Conflicting rows for the same service and day', 'First kept, later row excluded');
      }
      continue;
    }
    if (!isCanonical(r)) {
      note(r, `Service name "${r.service}" is not lowercase`, `Normalised to "${canonical}"`);
    }
    r.service = canonical;
    byKey.set(key, r);
    rows.push(r);
  }

  // Pass 3: per-field fixes.
  for (const r of rows) {
    if (r.p95_ms == null || !Number.isFinite(r.p95_ms) || r.p95_ms <= 0) {
      note(r, 'Missing p95 latency', 'Row kept; latency left out of averages (not treated as 0)');
      r.p95_ms = null;
    }
    if (!Number.isFinite(r.cost_usd) || r.cost_usd < 0) {
      note(r, `Invalid cost (${r.cost_usd})`, 'Row kept; cost left out of totals');
      r.cost_usd = null;
    }
  }

  rows.sort((a, b) => (a.date === b.date ? a.service.localeCompare(b.service) : a.date.localeCompare(b.date)));
  issues.sort((a, b) => a.date.localeCompare(b.date));
  return { rows, issues };
}

module.exports = { cleanRows };
