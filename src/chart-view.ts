// The MCP App view: one self-contained HTML document (inline style and script,
// system fonts, SVG). It loads nothing from outside, so it runs under the host's
// default restrictive Content Security Policy and declares no csp.
//
// It speaks the MCP Apps handshake (spec 2026-01-26) over postMessage:
// ui/initialize -> ui/notifications/initialized -> size reports, then draws the
// structuredContent of ui/notifications/tool-result. Every label it shows comes
// from the tool result; it only formats axis ticks.
//
// The script is plain ES2019 inside a template literal: no backticks, no dollar-brace
// (the one interpolation joins in VIEW_VALIDATOR, the payload check, as source).

export const VIEW_URI = 'ui://cafe-forecast-mcp/forecast-chart.html';

/**
 * The view's payload check, as plain ES2019 source. It runs in the view before
 * anything is drawn, and the tests run the same source. It checks the shape,
 * the types and the bounds of every field the view reads, so a malformed or
 * oversized tool result shows a message instead of breaking the chart.
 */
export const VIEW_VALIDATOR = `function validChart(d) {
  var MAX_AMOUNT = 100000000;
  var STATUS = ['tight', 'could_run_tight', 'ok', 'closed'];
  function str(v, max) { return typeof v === 'string' && v.length <= max; }
  function num(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= MAX_AMOUNT; }
  function obj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function label(v) { return str(v, 24) && v.split(' ').length === 3; }
  function events(list) {
    if (!Array.isArray(list) || list.length > 6) return false;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!obj(e) || !str(e.name, 80) || (e.liftLabel !== undefined && !str(e.liftLabel, 24))) return false;
    }
    return true;
  }
  if (!obj(d) || d.view !== 'cafe-forecast-chart') return false;
  if (!str(d.title, 200) || !str(d.subtitle, 300) || !str(d.notice, 300) || !str(d.asOf, 120) || !str(d.forecastVersion, 40) || !str(d.currencySymbol, 4)) return false;
  if (!obj(d.total) || !str(d.total.mostLikely, 30) || !str(d.total.likelyRange, 60)) return false;
  if (!obj(d.today) || !label(d.today.label) || !str(d.today.mostLikely, 30) || !str(d.today.likelyRange, 60) || typeof d.today.open !== 'boolean') return false;
  if (!obj(d.busiest) || !label(d.busiest.label) || !str(d.busiest.mostLikely, 30)) return false;
  if (!obj(d.legend)) return false;
  var keys = ['actual', 'mostLikely', 'range', 'staffing', 'weekend'];
  for (var k = 0; k < keys.length; k++) if (!str(d.legend[keys[k]], 60)) return false;
  if (d.staffing !== null && (!obj(d.staffing) || !str(d.staffing.weekdayLabel, 30) || !str(d.staffing.weekendLabel, 30))) return false;
  if (!Array.isArray(d.recent) || d.recent.length < 1 || d.recent.length > 31) return false;
  if (!Array.isArray(d.days) || d.days.length < 1 || d.days.length > 31) return false;
  for (var i = 0; i < d.recent.length; i++) {
    var r = d.recent[i];
    if (!obj(r) || !label(r.label) || !num(r.actual) || !str(r.actualLabel, 30) || typeof r.open !== 'boolean') return false;
  }
  for (var j = 0; j < d.days.length; j++) {
    var day = d.days[j];
    if (!obj(day) || !label(day.label) || typeof day.open !== 'boolean' || typeof day.weekend !== 'boolean') return false;
    if (!num(day.p10) || !num(day.p50) || !num(day.p90) || day.p10 > day.p50 || day.p50 > day.p90) return false;
    if (!str(day.mostLikely, 30) || !str(day.likelyRange, 60) || !events(day.events)) return false;
    if (day.staffing !== undefined && (!obj(day.staffing) || !num(day.staffing.line) || !str(day.staffing.lineLabel, 30) || STATUS.indexOf(day.staffing.status) < 0)) return false;
  }
  return true;
}`;

export const VIEW_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Cafe forecast chart</title>
<style>
:root {
  --fg: #1d2433; --muted: #5b6475; --grid: #e4e7ee; --accent: #0f766e; --band: rgba(15, 118, 110, 0.16);
  --actual: #8a93a5; --weekend: rgba(100, 116, 139, 0.08); --staffing: #b45309; --tight: #c2410c;
  --pill-bg: #eef2f6; --pill-fg: #334155; --card: rgba(100, 116, 139, 0.07); --tip-bg: #ffffff; --tip-border: #d5dae3;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --fg: #e7eaf0; --muted: #a3acbd; --grid: #2c3240; --accent: #2dd4bf; --band: rgba(45, 212, 191, 0.18);
    --actual: #7d8698; --weekend: rgba(148, 163, 184, 0.09); --staffing: #f59e0b; --tight: #fb923c;
    --pill-bg: #232a37; --pill-fg: #cbd5e1; --card: rgba(148, 163, 184, 0.08); --tip-bg: #1a202b; --tip-border: #343c4c;
  }
}
:root[data-theme="dark"] {
  --fg: #e7eaf0; --muted: #a3acbd; --grid: #2c3240; --accent: #2dd4bf; --band: rgba(45, 212, 191, 0.18);
  --actual: #7d8698; --weekend: rgba(148, 163, 184, 0.09); --staffing: #f59e0b; --tight: #fb923c;
  --pill-bg: #232a37; --pill-fg: #cbd5e1; --card: rgba(148, 163, 184, 0.08); --tip-bg: #1a202b; --tip-border: #343c4c;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: transparent; color: var(--fg);
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.wrap { padding: 14px 16px 12px; }
.top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
h1 { font-size: 16px; font-weight: 650; margin: 0; letter-spacing: -0.01em; }
.pill { flex: none; font-size: 11.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: var(--pill-bg); color: var(--pill-fg); white-space: nowrap; }
.sub { margin: 3px 0 12px; color: var(--muted); font-size: 12.5px; }
.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
.stat { background: var(--card); border-radius: 10px; padding: 8px 10px; min-width: 0; }
.stat .k { font-size: 11.5px; color: var(--muted); }
.stat .v { font-size: 20px; font-weight: 680; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.stat .r { font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chart { position: relative; }
svg { display: block; width: 100%; overflow: visible; }
svg text { fill: var(--muted); font-size: 10.5px; font-variant-numeric: tabular-nums; }
svg .grid { stroke: var(--grid); stroke-width: 1; }
svg .weekend { fill: var(--weekend); }
svg .band { fill: var(--band); }
svg .ml { fill: none; stroke: var(--accent); stroke-width: 2.25; stroke-linejoin: round; stroke-linecap: round; }
svg .act { fill: none; stroke: var(--actual); stroke-width: 1.75; stroke-linejoin: round; stroke-linecap: round; }
svg .dot { fill: var(--accent); }
svg .adot { fill: var(--actual); }
svg .tight { fill: var(--tight); }
svg .could { fill: var(--tip-bg); stroke: var(--tight); stroke-width: 2; }
svg .staffing { stroke: var(--staffing); stroke-width: 1.5; stroke-dasharray: 4 3; }
svg .now { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 2 3; }
svg .ev { fill: var(--staffing); }
svg .hit { fill: transparent; cursor: default; outline: none; }
svg .hit:focus { fill: var(--weekend); }
svg .sel { fill: var(--weekend); }
svg .lbl { font-weight: 600; fill: var(--muted); }
.tip { position: absolute; pointer-events: none; background: var(--tip-bg); border: 1px solid var(--tip-border); border-radius: 8px;
  padding: 7px 9px; font-size: 12px; line-height: 1.4; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12); max-width: 240px; z-index: 2; }
.tip b { font-weight: 650; }
.tip .m { color: var(--muted); }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 8px 0 2px; font-size: 12px; color: var(--muted); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.sw { display: inline-block; width: 18px; height: 10px; border-radius: 2px; }
.cal { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
footer { margin-top: 8px; font-size: 11.5px; color: var(--muted); }
.message { padding: 14px 16px; color: var(--fg); white-space: pre-wrap; font-size: 13px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 520px) {
  .stats { grid-template-columns: 1fr 1fr; }
  .stats .stat:nth-child(3) { display: none; }
  .stat .v { font-size: 18px; }
}
</style>
</head>
<body>
<div class="wrap" id="content" hidden>
  <div class="top"><h1 id="title"></h1><span class="pill">Synthetic demo data</span></div>
  <p class="sub" id="subtitle"></p>
  <div class="stats">
    <div class="stat"><div class="k" id="totalK"></div><div class="v" id="total"></div><div class="r" id="totalR"></div></div>
    <div class="stat"><div class="k" id="todayK"></div><div class="v" id="today"></div><div class="r" id="todayR"></div></div>
    <div class="stat"><div class="k">Busiest day</div><div class="v" id="busiest"></div><div class="r" id="busiestR"></div></div>
  </div>
  <div class="chart" id="chart">
    <svg id="svg" role="img" aria-labelledby="title svgDesc"></svg>
    <div class="tip" id="tip" hidden></div>
  </div>
  <div class="legend" id="legend"></div>
  <p class="cal" id="cal" hidden></p>
  <table class="sr-only" id="table"></table>
  <footer id="foot"></footer>
</div>
<div class="message" id="message">Loading the chart...</div>
<script>
${VIEW_VALIDATOR}
(function () {
  'use strict';
  var host = window.parent;
  var embedded = !!host && host !== window;
  var nextId = 1;
  var pending = {};
  var data = null;
  var lastWidth = 0;
  var NS = 'http://www.w3.org/2000/svg';

  function el(id) { return document.getElementById(id); }
  function send(m) { if (embedded) host.postMessage(m, '*'); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: '2.0', id: id, method: method, params: params });
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject };
      setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error('No answer to ' + method)); } }, 15000);
    });
  }
  function notify(method, params) { send({ jsonrpc: '2.0', method: method, params: params || {} }); }

  function setTheme(ctx) {
    if (ctx && (ctx.theme === 'dark' || ctx.theme === 'light')) document.documentElement.setAttribute('data-theme', ctx.theme);
  }

  function reportSize() {
    requestAnimationFrame(function () {
      var doc = document.documentElement;
      var before = doc.style.height;
      doc.style.height = 'max-content';
      var h = Math.ceil(doc.getBoundingClientRect().height);
      doc.style.height = before;
      notify('ui/notifications/size-changed', { width: Math.ceil(window.innerWidth), height: h });
    });
  }

  function showMessage(text) {
    data = null;
    el('content').hidden = true;
    var m = el('message');
    m.hidden = false;
    m.textContent = text;
    reportSize();
  }

  function resultText(result) {
    var parts = (result && result.content) || [];
    for (var i = 0; i < parts.length; i++) if (parts[i] && parts[i].type === 'text') return parts[i].text;
    return 'The chart could not be drawn. Ask for it again.';
  }

  function render(result) {
    var d = result && result.structuredContent;
    if (!d || d.view !== 'cafe-forecast-chart' || result.isError) { showMessage(resultText(result)); return; }
    if (!validChart(d)) { showMessage('The chart data was not in the expected shape, so it was not drawn. Ask for the chart again.'); return; }
    data = d;
    el('message').hidden = true;
    el('content').hidden = false;
    el('title').textContent = d.title;
    el('subtitle').textContent = d.subtitle;
    el('totalK').textContent = 'Next 14 days, most likely';
    el('total').textContent = d.total.mostLikely;
    el('totalR').textContent = 'Likely range ' + d.total.likelyRange;
    el('todayK').textContent = 'Today, ' + d.today.label;
    el('today').textContent = d.today.mostLikely;
    el('todayR').textContent = d.today.open ? 'Likely range ' + d.today.likelyRange : 'Closed today';
    el('busiest').textContent = d.busiest.mostLikely;
    el('busiestR').textContent = d.busiest.label;
    el('foot').textContent = 'Forecast ' + d.forecastVersion + ', made ' + d.asOf + '. ' + d.notice;
    legend(d);
    table(d);
    draw();
    reportSize();
  }

  function legend(d) {
    var items = [
      ['<span class="sw" style="height:2px;background:var(--actual)"></span>', d.legend.actual],
      ['<span class="sw" style="height:3px;background:var(--accent)"></span>', d.legend.mostLikely],
      ['<span class="sw" style="background:var(--band)"></span>', d.legend.range],
      ['<span class="sw" style="background:var(--weekend)"></span>', d.legend.weekend]
    ];
    if (d.staffing) items.push(['<span class="sw" style="height:0;border-top:2px dashed var(--staffing)"></span>', d.legend.staffing + ' (' + d.staffing.weekdayLabel + ' weekdays, ' + d.staffing.weekendLabel + ' weekends)']);
    var box = el('legend');
    box.innerHTML = '';
    items.forEach(function (it) {
      var s = document.createElement('span');
      s.innerHTML = it[0];
      s.appendChild(document.createTextNode(it[1]));
      box.appendChild(s);
    });
    var names = [];
    d.days.forEach(function (day) { day.events.forEach(function (e) { if (names.indexOf(e.name) < 0) names.push(e.name); }); });
    var cal = el('cal');
    cal.hidden = names.length === 0;
    cal.textContent = names.length ? 'Diamonds mark calendar events: ' + names.join(', ') + '.' : '';
  }

  function table(d) {
    var t = el('table');
    t.innerHTML = '';
    var cap = document.createElement('caption');
    cap.textContent = d.title + '. ' + d.notice;
    t.appendChild(cap);
    var head = document.createElement('tr');
    ['Day', 'Actual sales', 'Most likely', 'Likely range', 'Notes'].forEach(function (h) { var th = document.createElement('th'); th.textContent = h; head.appendChild(th); });
    t.appendChild(head);
    function row(cells) {
      var tr = document.createElement('tr');
      cells.forEach(function (c) { var td = document.createElement('td'); td.textContent = c; tr.appendChild(td); });
      t.appendChild(tr);
    }
    d.recent.forEach(function (r) { row([r.label, r.actualLabel, '', '', '']); });
    d.days.forEach(function (day) {
      var notes = day.events.map(function (e) { return e.name; });
      if (day.staffing && day.staffing.status === 'tight') notes.push('likely to run tight');
      if (day.staffing && day.staffing.status === 'could_run_tight') notes.push('could run tight');
      row([day.label, '', day.mostLikely, day.open ? day.likelyRange : '', notes.join(', ')]);
    });
  }

  function niceStep(max, count) {
    var raw = max / count;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  }
  function tick(v, sym) {
    if (v === 0) return sym + '0';
    if (v >= 1000) return sym + (Math.round(v / 100) / 10) + 'k';
    return sym + v;
  }
  function node(name, attrs, text) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, String(attrs[k]));
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function draw() {
    var d = data;
    if (!d) return;
    var svg = el('svg');
    var W = Math.max(280, el('chart').clientWidth);
    lastWidth = W;
    var narrow = W < 520;
    var H = narrow ? 220 : 260;
    var m = { l: 46, r: 10, t: 22, b: 34 };
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var cols = d.recent.concat(d.days);
    var n = cols.length, cw = pw / n, split = d.recent.length;
    var max = 0;
    d.recent.forEach(function (r) { if (r.actual > max) max = r.actual; });
    d.days.forEach(function (day) { if (day.p90 > max) max = day.p90; if (day.staffing && day.staffing.line > max && day.open) max = day.staffing.line; });
    var step = niceStep(max * 1.05 || 1, narrow ? 3 : 4);
    var top = Math.ceil((max * 1.05) / step) * step;
    function x(i) { return m.l + (i + 0.5) * cw; }
    function y(v) { return m.t + ph - (v / top) * ph; }
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('height', String(H));
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.appendChild(node('desc', { id: 'svgDesc' }, d.subtitle + ' Next 14 days most likely ' + d.total.mostLikely + ', likely range ' + d.total.likelyRange + '.'));

    cols.forEach(function (c, i) {
      var weekend = i < split ? /^(Sat|Sun) /.test(c.label) : c.weekend;
      if (weekend) svg.appendChild(node('rect', { 'class': 'weekend', x: m.l + i * cw, y: m.t, width: cw, height: ph }));
    });
    for (var v = 0; v <= top + 0.5; v += step) {
      svg.appendChild(node('line', { 'class': 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
      svg.appendChild(node('text', { x: m.l - 6, y: y(v) + 3.5, 'text-anchor': 'end' }, tick(v, d.currencySymbol)));
    }
    var nowX = m.l + split * cw;
    svg.appendChild(node('line', { 'class': 'now', x1: nowX, x2: nowX, y1: m.t - 14, y2: m.t + ph }));
    svg.appendChild(node('text', { 'class': 'lbl', x: nowX - 6, y: m.t - 8, 'text-anchor': 'end' }, d.legend.actual));
    svg.appendChild(node('text', { 'class': 'lbl', x: nowX + 6, y: m.t - 8 }, 'Forecast'));

    function segments(points) {
      var segs = [], cur = [];
      points.forEach(function (p) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } });
      if (cur.length) segs.push(cur);
      return segs;
    }
    function path(pts) { return pts.map(function (p, k) { return (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' '); }

    var bandPts = d.days.map(function (day, k) { return day.open ? [x(split + k), y(day.p90), y(day.p10)] : null; });
    segments(bandPts).forEach(function (seg) {
      var upper = seg.map(function (p) { return [p[0], p[1]]; });
      var lower = seg.slice().reverse().map(function (p) { return [p[0], p[2]]; });
      if (seg.length === 1) { upper = [[seg[0][0] - cw * 0.3, seg[0][1]], [seg[0][0] + cw * 0.3, seg[0][1]]]; lower = [[seg[0][0] + cw * 0.3, seg[0][2]], [seg[0][0] - cw * 0.3, seg[0][2]]]; }
      svg.appendChild(node('path', { 'class': 'band', d: path(upper.concat(lower)) + ' Z' }));
    });

    if (d.staffing) {
      d.days.forEach(function (day, k) {
        if (!day.open || !day.staffing) return;
        var x0 = m.l + (split + k) * cw + 1, x1 = x0 + cw - 2;
        svg.appendChild(node('line', { 'class': 'staffing', x1: x0, x2: x1, y1: y(day.staffing.line), y2: y(day.staffing.line) }));
      });
    }

    var actPts = d.recent.map(function (r, k) { return r.open ? [x(k), y(r.actual)] : null; });
    segments(actPts).forEach(function (seg) { svg.appendChild(node('path', { 'class': 'act', d: path(seg) })); });
    actPts.forEach(function (p) { if (p) svg.appendChild(node('circle', { 'class': 'adot', cx: p[0], cy: p[1], r: 2.25 })); });

    var mlPts = d.days.map(function (day, k) { return day.open ? [x(split + k), y(day.p50)] : null; });
    segments(mlPts).forEach(function (seg) { svg.appendChild(node('path', { 'class': 'ml', d: path(seg) })); });
    d.days.forEach(function (day, k) {
      var cx = x(split + k);
      if (!day.open) {
        svg.appendChild(node('text', { x: cx, y: m.t + ph - 6, 'text-anchor': 'middle' }, 'Closed'));
        return;
      }
      var status = day.staffing ? day.staffing.status : 'ok';
      var cls = status === 'tight' ? 'tight' : status === 'could_run_tight' ? 'could' : 'dot';
      svg.appendChild(node('circle', { 'class': cls, cx: cx, cy: y(day.p50), r: status === 'ok' ? 3.25 : 4 }));
      if (day.events.length) {
        var ey = m.t - 1;
        svg.appendChild(node('path', { 'class': 'ev', d: 'M' + cx + ' ' + (ey - 5) + ' L' + (cx + 4) + ' ' + ey + ' L' + cx + ' ' + (ey + 5) + ' L' + (cx - 4) + ' ' + ey + ' Z' }));
      }
    });

    cols.forEach(function (c, i) {
      if (narrow && (n - 1 - i) % 2 === 1) return;
      var parts = c.label.split(' ');
      svg.appendChild(node('text', { x: x(i), y: m.t + ph + 14, 'text-anchor': 'middle' }, parts[1]));
      svg.appendChild(node('text', { x: x(i), y: m.t + ph + 27, 'text-anchor': 'middle' }, parts[0].charAt(0)));
    });

    var sel = node('rect', { 'class': 'sel', x: 0, y: m.t, width: cw, height: ph, visibility: 'hidden' });
    svg.insertBefore(sel, svg.childNodes[1]);
    cols.forEach(function (c, i) {
      var hit = node('rect', { 'class': 'hit', x: m.l + i * cw, y: m.t, width: cw, height: ph, tabindex: i >= split ? 0 : -1 });
      hit.setAttribute('aria-label', i < split ? c.label + ': actual sales ' + c.actualLabel : c.label + ': most likely ' + c.mostLikely + (c.open ? ', likely range ' + c.likelyRange : ''));
      function show() { sel.setAttribute('x', String(m.l + i * cw)); sel.setAttribute('visibility', 'visible'); tip(c, i < split, x(i), cw, W, m.t); }
      function hide() { sel.setAttribute('visibility', 'hidden'); el('tip').hidden = true; }
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('focus', show);
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener('blur', hide);
      svg.appendChild(hit);
    });
  }

  function tip(c, past, cx, cw, W, top) {
    var t = el('tip');
    var html = '<b>' + esc(c.label) + '</b><br>';
    if (past) html += 'Actual sales: ' + esc(c.actualLabel);
    else if (!c.open) html += 'Closed';
    else {
      html += 'Most likely: <b>' + esc(c.mostLikely) + '</b><br><span class="m">Likely range ' + esc(c.likelyRange) + '</span>';
      c.events.forEach(function (e) { html += '<br>' + esc(e.name) + (e.liftLabel ? ' (' + esc(e.liftLabel) + ')' : ''); });
      if (c.staffing && c.staffing.status === 'tight') html += '<br><b>Likely to run tight</b> <span class="m">(staffing line ' + esc(c.staffing.lineLabel) + ')</span>';
      if (c.staffing && c.staffing.status === 'could_run_tight') html += '<br>Could run tight <span class="m">(staffing line ' + esc(c.staffing.lineLabel) + ')</span>';
    }
    t.innerHTML = html;
    t.hidden = false;
    // Beside the hovered day, never on top of it.
    var w = t.offsetWidth;
    var left = cx < W / 2 ? cx + cw / 2 + 8 : cx - cw / 2 - 8 - w;
    t.style.left = Math.min(Math.max(4, left), W - w - 4) + 'px';
    t.style.top = top + 'px';
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
    });
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (data && el('chart').clientWidth !== lastWidth) draw();
      reportSize();
    }, 80);
  });

  window.addEventListener('message', function (event) {
    if (event.source !== host) return;
    var msg = event.data;
    if (!msg || msg.jsonrpc !== '2.0') return;
    if (msg.method === undefined && msg.id !== undefined) {
      var w = pending[msg.id];
      if (w) { delete pending[msg.id]; if (msg.error) w.reject(new Error(msg.error.message)); else w.resolve(msg.result); }
      return;
    }
    switch (msg.method) {
      case 'ui/notifications/tool-input':
        if (!data) showMessage('Loading the chart...');
        break;
      case 'ui/notifications/tool-result':
        render(msg.params);
        break;
      case 'ui/notifications/tool-cancelled':
        if (!data) showMessage('The chart was canceled.');
        break;
      case 'ui/notifications/host-context-changed':
        setTheme(msg.params);
        break;
      case 'ui/resource-teardown':
      case 'ping':
        send({ jsonrpc: '2.0', id: msg.id, result: {} });
        break;
      default:
        if (msg.id !== undefined && msg.method) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
    }
  });

  if (!embedded) { showMessage('This chart opens inside an MCP host such as Claude. Call the show_forecast_chart tool to see it.'); return; }
  request('ui/initialize', {
    appInfo: { name: 'cafe-forecast-chart', version: '1.0.0' },
    appCapabilities: { availableDisplayModes: ['inline'] },
    protocolVersion: '2026-01-26'
  }).then(function (result) {
    setTheme(result && result.hostContext);
    notify('ui/notifications/initialized', {});
    reportSize();
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { reportSize(); });
      ro.observe(document.body);
    }
  }).catch(function () { showMessage('The host did not answer. Ask for the chart again.'); });
})();
</script>
</body>
</html>
`;
