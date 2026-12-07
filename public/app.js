'use strict';
const $ = (id) => document.getElementById(id);
const state = { services: new Set(), from: '', to: '', q: '' };
let allServices = [];
let bounds = null;

// All server text goes through textContent / el(), never innerHTML.
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const pct = (x, d = 2) => (x == null ? '–' : (x * 100).toFixed(d) + '%');
const ms = (x) => (x == null ? '–' : Math.round(x).toLocaleString() + ' ms');
const usd = (x) => (x == null ? '–' : '$' + Math.round(x).toLocaleString());
const num = (x) => x.toLocaleString();

function change(c, label) {
  if (c == null) return el('span', { class: 'flat' }, 'no prior week to compare');
  const up = c > 0.02, down = c < -0.02;
  const cls = up ? 'up-bad' : down ? 'down-good' : 'flat';
  return el('span', { class: cls }, `${c > 0 ? '▲' : c < 0 ? '▼' : '•'} ${Math.abs(c * 100).toFixed(0)}% ${label}`);
}

function spark(values, color) {
  const w = 90, h = 24, pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'spark'); svg.setAttribute('width', w); svg.setAttribute('height', h);
  if (pts.length < 2) return svg;
  const max = Math.max(...pts.map(([, v]) => v)), min = Math.min(...pts.map(([, v]) => v));
  const span = max - min || 1;
  const x = (i) => (i / (values.length - 1)) * (w - 2) + 1;
  const y = (v) => h - 2 - ((v - min) / span) * (h - 4);
  const p = document.createElementNS(ns, 'polyline');
  p.setAttribute('points', pts.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '));
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', color); p.setAttribute('stroke-width', '1.5');
  svg.append(p);
  return svg;
}

function render(data) {
  allServices = data.allServices; bounds = data.bounds;
  const from = $('from'), to = $('to');
  from.min = to.min = bounds.min; from.max = to.max = bounds.max;

  // chips
  $('chips').replaceChildren(...allServices.map((s) =>
    el('button', { class: 'chip', 'aria-pressed': String(state.services.has(s)), onclick: () => { state.services.has(s) ? state.services.delete(s) : state.services.add(s); load(); } }, s)));

  const table = $('table'), banner = $('banner'), tiles = $('tiles');
  if (!data.range) {
    $('range').textContent = 'No data for this selection';
    banner.replaceChildren(); tiles.replaceChildren();
    table.replaceChildren(el('div', { class: 'empty' }, 'Nothing matches these filters.'));
    return;
  }
  $('range').textContent = `${data.range.from} → ${data.range.to} · trends compare the last 7 days of the range with the 7 days before`;

  // 1. needs attention
  if (data.alerts.length) {
    banner.replaceChildren(el('div', { class: 'banner' },
      el('h2', {}, `Needs attention (${data.alerts.length})`),
      el('ul', {}, data.alerts.map((a) => el('li', {}, el('b', {}, a.service), ': ', a.text)))));
  } else {
    banner.replaceChildren(el('div', { class: 'banner ok' }, 'Nothing is trending badly in this selection.'));
  }

  // 2. three numbers
  const k = data.kpis;
  tiles.replaceChildren(
    el('div', { class: 'tile' }, el('div', { class: 'label' }, 'Error rate'),
      el('div', { class: 'value' }, pct(k.errorRate.recent)),
      el('div', { class: 'note' }, 'last 7 days · ', change(k.errorRate.change, 'vs prior 7d'))),
    el('div', { class: 'tile' }, el('div', { class: 'label' }, 'Slowest service (p95)'),
      el('div', { class: 'value' }, k.slowest ? ms(k.slowest.recentP95) : '–'),
      el('div', { class: 'note' }, k.slowest ? [el('b', {}, k.slowest.service), k.slowest.priorP95 ? ` · was ${ms(k.slowest.priorP95)}` : ''] : '')),
    el('div', { class: 'tile' }, el('div', { class: 'label' }, 'Spend'),
      el('div', { class: 'value' }, usd(k.cost.total)),
      el('div', { class: 'note' }, 'whole range · last 7d ', change(k.cost.change, 'vs prior 7d'))));

  // 3. service table
  const rows = data.services.map((s) => el('tr', { class: s.status === 'alert' ? 'alertrow' : '' },
    el('td', {}, el('span', { class: 'dot ' + s.status, title: s.status }), s.name,
      s.missingDays.length ? el('span', { class: 'gap' }, `no data: ${s.missingDays.join(', ')}`) : null),
    el('td', {}, pct(s.errorRate)),
    el('td', {}, pct(s.recent.errorRate)),
    el('td', {}, ms(s.p95)),
    el('td', {}, ms(s.recent.p95)),
    el('td', { class: 'hide-sm' }, usd(s.cost)),
    el('td', { class: 'hide-sm' }, num(s.requests)),
    el('td', {}, spark(s.series.map((p) => p.errorRate), s.status === 'alert' ? '#c4321c' : '#667085')),
    el('td', {}, spark(s.series.map((p) => p.p95), s.status === 'alert' ? '#c4321c' : '#667085'))));
  table.replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, ['Service', 'Errors', 'Errors 7d', 'p95', 'p95 7d'].map((h) => el('th', {}, h)),
      el('th', { class: 'hide-sm' }, 'Cost'), el('th', { class: 'hide-sm' }, 'Requests'), el('th', {}, 'Error trend'), el('th', {}, 'p95 trend'))),
    el('tbody', {}, rows)));
}

async function load() {
  const p = new URLSearchParams();
  if (state.services.size) p.set('service', [...state.services].join(','));
  if (state.from) p.set('from', state.from);
  if (state.to) p.set('to', state.to);
  if (state.q) p.set('q', state.q);
  try {
    const res = await fetch('/api/summary?' + p);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    render(data);
  } catch (e) {
    $('table').replaceChildren(el('div', { class: 'empty' }, 'Could not load data: ' + e.message));
  }
}

async function loadQuality() {
  const d = await (await fetch('/api/data-quality')).json();
  $('dqsummary').textContent = `Data quality: ${d.issues.length} adjustments across ${d.received} rows received (${d.kept} kept)`;
  $('dqbody').replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, ['Date', 'Service', 'Problem', 'What we did'].map((h) => el('th', {}, h)))),
    el('tbody', {}, d.issues.map((i) => el('tr', {}, el('td', {}, i.date), el('td', {}, i.service), el('td', {}, i.problem), el('td', {}, i.action))))));
}

let timer;
$('q').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; load(); }, 200); });
$('from').addEventListener('change', (e) => { state.from = e.target.value; load(); });
$('to').addEventListener('change', (e) => { state.to = e.target.value; load(); });
$('reset').addEventListener('click', () => { state.services.clear(); state.from = state.to = state.q = ''; $('from').value = $('to').value = $('q').value = ''; load(); });

load();
loadQuality();
