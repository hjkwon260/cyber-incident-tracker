window.aisec = window.aisec || {};
const fmt = d3.format(',');
const PAGE_SIZE = 15;
const S = {
  s1: 'var(--aisec-s1)', s2: 'var(--aisec-s2)', s3: 'var(--aisec-s3)'
};
// series colors come from the dashboard palette
document.querySelectorAll('.aisec').forEach((el) => {
  el.style.setProperty('--aisec-s1', dash.colors[0]);
  el.style.setProperty('--aisec-s2', dash.colors[1]);
  el.style.setProperty('--aisec-s3', dash.colors[2]);
});
const toNum = (v) => (v === null || v === undefined || v === '' ? null : +String(v).replace(/[^0-9.\-]/g, ''));

dash.calc('by_category', {
  inputs: ['incidents'],
  title: 'Tracked incidents by attack type',
  description: 'Count of tracked incidents in each attack type, largest first.',
  fn: (incidents) => {
    const m = d3.rollup(incidents, (v) => v.length, (d) => d.category);
    return Array.from(m, ([category, count]) => ({category, incidents: count})).sort((a, b) => b.incidents - a.incidents || d3.ascending(a.category, b.category));
  }
});

dash.calc('by_year_ai', {
  inputs: ['incidents'],
  title: 'Tracked incidents by year and AI use',
  description: 'Count of tracked incidents per year, split by whether attackers used AI (confirmed, suspected, none known).',
  fn: (incidents) => {
    const years = Array.from(new Set(incidents.map((d) => String(d.year)))).sort();
    return years.map((year) => {
      const v = incidents.filter((d) => String(d.year) === year);
      return {year, confirmed: v.filter((d) => d.ai_use === 'Confirmed').length, suspected: v.filter((d) => d.ai_use === 'Suspected').length, none_known: v.filter((d) => d.ai_use === 'None known').length, incidents: v.length};
    });
  }
});

dash.calc('by_year_sev', {
  inputs: ['incidents'],
  title: 'Tracked incidents by year and severity',
  description: 'Count of tracked incidents per year at each severity level (1 Low to 4 Critical).',
  fn: (incidents) => {
    const years = Array.from(new Set(incidents.map((d) => String(d.year)))).sort();
    return years.map((year) => {
      const v = incidents.filter((d) => String(d.year) === year);
      const n = (s) => v.filter((d) => String(d.severity) === s).length;
      return {year, low: n('1'), moderate: n('2'), high: n('3'), critical: n('4'), incidents: v.length};
    });
  }
});

dash.calc('totals', {
  inputs: ['incidents', 'trends'],
  title: 'Headline figures',
  description: 'Tracked incident count, attacks with AI use, and year-on-year change in AI incidents.',
  fn: (incidents, trends) => {
    const y = (yr, f) => { const r = trends.find((t) => String(t.year) === yr); return r && r[f] !== '' && r[f] != null ? +r[f] : null; };
    const pct = (a, b) => (a != null && b ? Math.round((a - b) / b * 100) : null);
    const conf = incidents.filter((d) => d.ai_use === 'Confirmed').length;
    const susp = incidents.filter((d) => d.ai_use === 'Suspected').length;
    return [{
      tracked: incidents.length,
      ai_confirmed: conf,
      ai_suspected: susp,
      ai_used: conf + susp,
      aiid_change_pct: pct(y('2025', 'aiid_incidents'), y('2024', 'aiid_incidents'))
    }];
  }
});

// Text drawings
const pctTxt = (v) => (v > 0 ? '+' : '') + v + '%';
const usd = (v) => '$' + d3.format('.1f')(v) + 'B';
const unskel = (el, st) => { if (st !== 'loading') el.classList.remove('dash-skeleton'); };
const fromTrends = (name, year, field, f = fmt) => dash.draw(name, (el) => {
  const t = dash.data('trends'); unskel(el, t.status);
  const r = t.status === 'ok' ? t.data.find((x) => String(x.year) === year) : null;
  el.textContent = r && r[field] !== '' && r[field] != null ? f(+r[field]) : '—';
});
const fromTotals = (name, field, f = fmt) => dash.draw(name, (el) => {
  const t = dash.data('totals'); unskel(el, t.status);
  const r = t.status === 'ok' && t.data && t.data[0];
  el.textContent = r && r[field] != null ? f(r[field]) : '—';
});

// Shared tooltip helper
window.aisec.tipAt = (tip, el, ev, lines) => {
  const [px, py] = d3.pointer(ev, el);
  tip.style('display', null).html('');
  tip.append('div').text(lines[0]);
  lines.slice(1).forEach((l) => tip.append('span').text(l));
  const tw = tip.node().offsetWidth, th = tip.node().offsetHeight;
  tip.style('left', Math.min(Math.max(0, px + 12), el.clientWidth - tw) + 'px').style('top', Math.max(0, py - th - 8) + 'px');
};

// Stacked / simple vertical bars
window.aisec.stack = (el, rows, keys, opts) => {
  el.replaceChildren();
  const W = Math.max(260, el.clientWidth), H = 220, m = {t: 22, r: 8, b: 26, l: 8};
  const x = d3.scaleBand().domain(rows.map((d) => d.label)).range([m.l, W - m.r]).padding(0.28);
  const tot = (d) => d3.sum(keys, (k) => d[k.key]);
  const y = d3.scaleLinear().domain([0, d3.max(rows, tot) || 1]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', opts.aria);
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-axis)');
  const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
  const bw = x.bandwidth();
  const every = Math.max(1, Math.ceil(rows.length / Math.max(1, Math.floor((W - m.l - m.r) / 48))));
  rows.forEach((d, i) => {
    const g = svg.append('g');
    let acc = 0;
    const segs = keys.filter((k) => d[k.key] > 0);
    segs.forEach((k, i) => {
      const y0 = y(acc), y1 = y(acc + d[k.key]);
      acc += d[k.key];
      const top = i === segs.length - 1, h = y0 - y1 - (top ? 0 : 2), r = top ? Math.min(4, h, bw / 2) : 0, x0 = x(d.label);
      g.append('path').attr('d', `M${x0},${y0}V${y0 - h + r}Q${x0},${y0 - h} ${x0 + r},${y0 - h}H${x0 + bw - r}Q${x0 + bw},${y0 - h} ${x0 + bw},${y0 - h + r}V${y0}Z`)
        .style('fill', k.color).style('opacity', (k.opacity ?? 1) * (d.partial ? 0.5 : 1));
    });
    if (every === 1 || i === rows.length - 1) g.append('text').attr('class', 'val').attr('x', x(d.label) + bw / 2).attr('y', y(tot(d)) - 6).attr('text-anchor', 'middle').text((opts.fmt || fmt)(tot(d)) + (d.partial ? '*' : ''));
    if (i % every === 0) g.append('text').attr('x', x(d.label) + bw / 2).attr('y', H - 8).attr('text-anchor', 'middle').text(d.label);
    g.append('rect').attr('x', x(d.label) - x.step() * x.padding() / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).style('fill', 'transparent')
      .on('pointermove', (ev) => window.aisec.tipAt(tip, el, ev, [d.label + (d.partial ? ' (partial year)' : ''), ...(keys.length > 1 ? keys.map((k) => k.name + ': ' + d[k.key]) : []), 'Total: ' + (opts.fmt || fmt)(tot(d)) + ' ' + opts.unit]))
      .on('pointerleave', () => tip.style('display', 'none'));
  });
};
const statusMsg = (el, st, what) => {
  if (st === 'error') { el.replaceChildren(); el.textContent = 'Could not load ' + what + '.'; return true; }
  if (st !== 'ok') { el.replaceChildren(); el.textContent = '—'; return true; }
  return false;
};

dash.draw('aiid-chart', (el) => {
  const d = dash.data('trends');
  if (statusMsg(el, d.status, 'the yearly totals')) return;
  const rows = d.data.filter((r) => toNum(r.aiid_incidents) != null).map((r) => ({label: String(r.year), v: toNum(r.aiid_incidents), partial: String(r.year) === '2026'}));
  window.aisec.stack(el, rows, [{key: 'v', name: 'AI incidents', color: S.s3}], {aria: 'Bar chart of incidents reported to the AI Incident Database per year, 2022 to 2026', unit: 'incidents'});
});
dash.draw('ai-chart', (el) => {
  const d = dash.data('by_year_ai');
  if (statusMsg(el, d.status, 'the incident log')) return;
  const rows = (d.data || []).map((r) => ({label: r.year, confirmed: r.confirmed, suspected: r.suspected, none_known: r.none_known}));
  window.aisec.stack(el, rows, [
    {key: 'confirmed', name: 'Confirmed AI use', color: S.s1},
    {key: 'suspected', name: 'Suspected AI use', color: S.s2},
    {key: 'none_known', name: 'None known', color: 'var(--cds-chart-muted)'}
  ], {aria: 'Stacked bar chart of tracked incidents per year by whether attackers used AI', unit: 'incidents'});
});
dash.draw('sev-chart', (el) => {
  const d = dash.data('by_year_sev');
  if (statusMsg(el, d.status, 'the incident log')) return;
  const rows = (d.data || []).map((r) => ({label: r.year, critical: r.critical, high: r.high, moderate: r.moderate, low: r.low}));
  window.aisec.stack(el, rows, [
    {key: 'critical', name: 'Critical', color: S.s1, opacity: 1},
    {key: 'high', name: 'High', color: S.s1, opacity: 0.8},
    {key: 'moderate', name: 'Moderate', color: S.s1, opacity: 0.55},
    {key: 'low', name: 'Low', color: S.s1, opacity: 0.3}
  ], {aria: 'Stacked bar chart of tracked incidents per year by severity', unit: 'incidents'});
});


// New-incident panels by week or month (shared zoomable time window)
const dayOf = (d) => { const s = String(d.day || ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : null; };
const PALETTE = (i) => (dash.colors && dash.colors[i]) || ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#9c755f'][i % 8];
window.aisec.tUnit = 'day'; // default view: daily bars
window.aisec.tWin = null; // always open on the last 3 months
window.aiRefresh = () => {
  const a = window.aisec;
  a.filter = {cat: '', year: '', country: '', ai: '', actor: '', q: '', from: '', to: ''}; a.page = 0; a.tWin = null; a.tFocus = {}; a.zoom = null; a.addedAll = false;
  const s = document.getElementById('log-search'); if (s) s.value = '';
  new Set([...document.querySelectorAll('[data-draw]')].map((el) => el.dataset.draw)).forEach((n) => { try { dash.draw(n); } catch (e) {} });
  setTimeout(() => { try { location.reload(); } catch (e) {} }, 50);
};
dash.draw('refresh-btn', (el) => { el.onclick = () => window.aiRefresh(); });
window.aisec.tFocus = window.aisec.tFocus || {};
const tPanels = ['month-type', 'month-ai'];
const redrawT = () => { dash.draw('month-range'); tPanels.forEach((n) => dash.draw(n)); };
const tInterval = () => (window.aisec.tUnit === 'day' ? d3.utcDay : d3.utcMonday);
// the chart reaches back 6 months from today; older incidents stay in the log
const T_START = +d3.utcMonth.offset(d3.utcDay.floor(new Date()), -6);
const tBounds = (inc) => { const ds = inc.map(dayOf).filter(Boolean); const lo = Math.max(T_START, +d3.utcDay.floor(d3.min(ds))); const hi = tInterval().offset(tInterval().floor(new Date(Math.max(+d3.max(ds), Date.now()))), 1); return [+lo, +hi]; };
const tGroups = (incidents, panel) => {
  if (panel === 'month-ai') return {groups: [
    {key: 'Confirmed', name: 'Confirmed AI use', color: S.s1},
    {key: 'Suspected', name: 'Suspected AI use', color: S.s2},
    {key: 'None known', name: 'None known', color: 'var(--cds-chart-muted)'}
  ], keyOf: (d) => d.ai_use};
  const counts = Array.from(d3.rollup(incidents, (v) => v.length, (d) => d.category)).sort((a, b) => b[1] - a[1]);
  const top = counts.slice(0, 7).map(([k]) => k);
  const rest = counts.slice(7).map(([k]) => k);
  const groups = top.map((k, i) => ({key: k, name: k, color: PALETTE(i)}));
  if (rest.length) groups.push({key: 'Other', name: 'Other (' + rest.join(', ') + ')', color: 'var(--cds-chart-muted)'});
  return {groups, keyOf: (d) => (top.includes(d.category) ? d.category : 'Other')};
};
const tSetWin = (a, b, bounds) => {
  const [lo, hi] = bounds, minSpan = 28 * 864e5;
  let span = Math.min(hi - lo, Math.max(minSpan, b - a));
  a = Math.max(lo, Math.min(hi - span, a));
  window.aisec.tWin = [a, a + span]; redrawT();
};
const tPreset = (months, bounds) => { const hi = bounds[1]; tSetWin(months ? +d3.utcMonth.offset(new Date(hi), -months) : bounds[0], hi, bounds); };
dash.draw('month-range', (el) => {
  el.replaceChildren();
  const d = dash.data('incidents');
  if (d.status !== 'ok') return;
  const bounds = tBounds(d.data);
  const mk = (label, pressed, fn, aria) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = label; if (aria) b.setAttribute('aria-label', aria); if (pressed != null) b.setAttribute('aria-pressed', String(pressed)); b.onclick = fn; el.appendChild(b); return b; };
  mk('Daily', window.aisec.tUnit === 'day', () => { window.aisec.tUnit = 'day'; redrawT(); });
  mk('Weekly', window.aisec.tUnit === 'week', () => { window.aisec.tUnit = 'week'; redrawT(); });
});
tPanels.forEach((panel) => dash.draw(panel, (el) => {
  const d = dash.data('incidents');
  if (statusMsg(el, d.status, 'the incident log')) return;
  el.replaceChildren();
  const inc = d.data.filter((r) => dayOf(r) && +dayOf(r) >= T_START && r.chart !== 'no');
  const bounds = tBounds(inc);
  if (!window.aisec.tWin) window.aisec.tWin = [+d3.utcMonth.offset(new Date(bounds[1]), -3), bounds[1]];
  const t1 = bounds[1], t0 = Math.max(bounds[0], t1 - (window.aisec.tWin[1] - window.aisec.tWin[0]));
  const iv = tInterval(), weekly = window.aisec.tUnit === 'week';
  const {groups, keyOf} = tGroups(inc, panel);
  const focus = window.aisec.tFocus[panel] || null;
  const buckets = iv.range(iv.floor(new Date(bounds[0])), new Date(bounds[1])).map((s) => { const row = {s, e: iv.offset(s, 1), total: 0}; groups.forEach((g) => { row[g.key] = 0; }); return row; });
  const bi = new Map(buckets.map((b, i) => [+b.s, i]));
  inc.forEach((r) => { const b = buckets[bi.get(+iv.floor(dayOf(r)))]; const k = keyOf(r); if (b && k in b) { b[k]++; b.total++; } });
  // legend (click to isolate a group)
  const lg = document.createElement('ul'); lg.className = 'legend month-legend';
  groups.forEach((g) => {
    const li = document.createElement('li');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lg-btn';
    b.setAttribute('aria-pressed', String(focus === g.key));
    b.innerHTML = '<i></i>'; b.querySelector('i').style.background = g.color; b.append(g.name);
    if (focus && focus !== g.key) b.style.opacity = 0.45;
    b.onclick = () => { window.aisec.tFocus[panel] = focus === g.key ? null : g.key; dash.draw(panel); };
    li.appendChild(b); lg.appendChild(li);
  });
  el.appendChild(lg);
  const W = Math.max(280, el.clientWidth), H = 260, m = {t: 12, r: 10, b: 26, l: 30};
  const x = d3.scaleUtc().domain([new Date(t0), new Date(t1)]).range([m.l, W - m.r]);
  const vis = buckets.filter((b) => +b.e > t0 && +b.s < t1);
  const shown = focus ? groups.filter((g) => g.key === focus) : groups;
  const val = (b) => (focus ? b[focus] : b.total);
  const y = d3.scaleLinear().domain([0, d3.max(vis, val) || 1]).nice().range([H - m.b, m.t]);
  const fmtB = (b) => (weekly ? 'Week of ' : '') + d3.utcFormat('%-d %b %Y')(b.s);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').style('touch-action', 'pan-y')
    .attr('aria-label', 'Stacked bars of new incidents per ' + window.aisec.tUnit + ' by ' + (panel === 'month-ai' ? 'AI use' : 'attack type') + ', ' + d3.utcFormat('%b %Y')(new Date(t0)) + ' to ' + d3.utcFormat('%b %Y')(new Date(t1)) + ', with a line per group');
  const cid = 'clip-' + panel;
  svg.append('clipPath').attr('id', cid).append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H);
  y.ticks(4).filter(Number.isInteger).forEach((t) => {
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(t)).attr('y2', y(t)).style('stroke', t === 0 ? 'var(--cds-chart-axis)' : 'var(--cds-chart-grid)');
    svg.append('text').attr('x', m.l - 6).attr('y', y(t)).attr('dy', '0.35em').attr('text-anchor', 'end').text(t);
  });
  const plot = svg.append('g').attr('clip-path', `url(#${cid})`);
  const step = vis.length ? x(vis[0].e) - x(vis[0].s) : 10, bw = Math.max(1.5, step * 0.72);
  const mid = (b) => x(new Date((+b.s + +b.e) / 2));
  vis.forEach((b) => {
    let acc = 0; const tot = val(b);
    shown.forEach((g) => {
      const v = b[g.key]; if (!v) return;
      const y0 = y(acc), y1 = y(acc + v); acc += v;
      plot.append('rect').attr('x', mid(b) - bw / 2).attr('width', bw).attr('y', y1).attr('height', Math.max(0, y0 - y1 - (acc < tot && step > 6 ? 2 : 0)))
        .attr('rx', step > 8 ? 2 : 0).style('fill', g.color).style('opacity', 0.45);
    });
  });
  shown.forEach((g) => {
    plot.append('path').attr('d', d3.line().x(mid).y((b) => y(b[g.key]))(buckets)).style('fill', 'none').style('stroke', g.color).style('stroke-width', 2).style('stroke-linejoin', 'round');
    if (step >= 14) plot.append('g').selectAll('circle').data(vis.filter((b) => b[g.key] > 0)).join('circle').attr('cx', mid).attr('cy', (b) => y(b[g.key])).attr('r', 3)
      .style('fill', g.color).style('stroke', 'var(--color-panel)').style('stroke-width', 1.5);
  });
  x.ticks(Math.max(2, Math.floor((W - m.l - m.r) / 80))).forEach((t) => {
    svg.append('text').attr('x', x(t)).attr('y', H - 8).attr('text-anchor', 'middle').text((d3.utcMonth(t) < t ? d3.utcFormat('%-d %b') : (d3.utcYear(t) < t ? d3.utcFormat('%b') : d3.utcFormat('%Y')))(t));
  });
  const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-axis)').style('display', 'none');
  const ov = svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H).style('fill', 'transparent').style('cursor', 'grab');
  const msPerPx = (t1 - t0) / (W - m.l - m.r);
  ov.style('cursor', 'pointer')
    .on('pointermove', (ev) => {
      const [px] = d3.pointer(ev);
      const t = x.invert(px); const b = buckets[bi.get(+iv.floor(t))]; if (!b) return;
      cross.style('display', null).attr('x1', mid(b)).attr('x2', mid(b));
      window.aisec.tipAt(tip, el, ev, [fmtB(b), ...shown.filter((g) => b[g.key]).map((g) => g.name.replace(/ \(.*/, '') + ': ' + b[g.key]), 'Total: ' + val(b) + ' new incident' + (val(b) === 1 ? '' : 's')]);
    })
    .on('pointerleave', () => { tip.style('display', 'none'); cross.style('display', 'none'); })
    .on('click', (ev) => {
      const [px] = d3.pointer(ev);
      const b = buckets[bi.get(+iv.floor(x.invert(px)))]; if (!b) return;
      const ymd = (t) => new Date(t).toISOString().slice(0, 10);
      window.aisec.setDates(ymd(+b.s), ymd(+b.e - 864e5));
      const log = document.getElementById('incident-log'); if (log) log.scrollIntoView({behavior: 'smooth', block: 'start'});
    })
    .on('wheel', (ev) => {
      if (Math.abs(ev.deltaY) < Math.abs(ev.deltaX)) return;
      ev.preventDefault();
      const f = Math.exp(ev.deltaY * (ev.deltaMode ? 0.05 : 0.002)), hi = bounds[1];
      tSetWin(hi - (t1 - t0) * f, hi, bounds);
    }, {passive: false});
}));

// Today card: incidents that happened (or were first reported) today, viewer's local date
window.aisec.latestAdded = (data) => data.reduce((m, r) => (r.added && r.added > m ? r.added : m), '');
// the last full day in Korea time (the scheduled scan runs at 08:00 KST and covers the day before)
window.aisec.todayStr = () => new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
window.aisec.fmtDay = (s) => d3.utcFormat('%-d %b %Y')(new Date(s + 'T00:00:00Z'));
window.aisec.latestDay = (data) => { const t = window.aisec.todayStr(); return data.reduce((m, r) => (/^\d{4}-\d\d-\d\d$/.test(r.day || '') && r.day <= t && r.day > m ? r.day : m), ''); };
// one linked incident line, shared by the "Newly added" and "Day by day" lists
const incidentLi = (ul, txt, meta, url) => {
  const x = document.createElement('li');
  if (/^https:\/\//.test(url || '')) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = txt; x.appendChild(a); }
  else x.appendChild(document.createTextNode(txt));
  if (meta) { const s = document.createElement('span'); s.className = 'meta'; s.textContent = ' · ' + meta; x.appendChild(s); }
  ul.appendChild(x);
};
const incidentMeta = (r) => [r.country, r.severity_label, r.ai_use !== 'None known' ? 'AI ' + r.ai_use.toLowerCase() : '', r.source_type === 'Gov' ? 'Gov: ' + r.reported_by : r.reported_by].filter(Boolean).join(' · ');
const bySeverity = (a, b) => (+b.severity - +a.severity) || ((b.ai_use !== 'None known') - (a.ai_use !== 'None known'));

// Newly added card: every row the latest scan added, whatever the incident date
const ADDED_MAX = 10;
const addedRows = () => {
  const d = dash.data('incidents');
  if (d.status !== 'ok') return {status: d.status, rows: [], day: ''};
  const day = window.aisec.latestAdded(d.data);
  return {status: 'ok', day, rows: day ? d.data.filter((r) => r.added === day).sort((a, b) => bySeverity(a, b) || d3.descending(a.day, b.day)) : []};
};
const whenTxt = (r) => (!r.day ? '' : r.day_basis === 'approx' ? 'around ' + d3.utcFormat('%b %Y')(new Date(r.day + 'T00:00:00Z')) : (r.day_basis === 'reported' ? 'reported ' : 'happened ') + window.aisec.fmtDay(r.day));
dash.draw('added-date', (el) => { const p = addedRows(); el.textContent = p.day ? window.aisec.fmtDay(p.day) : '—'; });
dash.draw('added-count', (el) => { const p = addedRows(); el.textContent = p.status === 'ok' ? String(p.rows.length) : '—'; });
dash.draw('added-list', (ul) => {
  const p = addedRows();
  ul.replaceChildren();
  if (p.status === 'error') { incidentLi(ul, 'Could not load the incident log.'); return; }
  for (const r of window.aisec.addedAll ? p.rows : p.rows.slice(0, ADDED_MAX)) incidentLi(ul, r.incident, [whenTxt(r), incidentMeta(r)].filter(Boolean).join(' · '), r.source_url);
});
dash.draw('added-more', (el) => {
  const n = addedRows().rows.length, open = !!window.aisec.addedAll;
  el.hidden = n <= ADDED_MAX;
  el.textContent = open ? 'Show fewer' : 'Show all ' + n;
  el.setAttribute('aria-expanded', String(open));
  el.onclick = () => { window.aisec.addedAll = !open; dash.draw('added-list'); dash.draw('added-more'); };
});

dash.draw('today-date', (el) => { el.textContent = window.aisec.fmtDay(window.aisec.todayStr()); });
dash.draw('today-count', (el) => {
  const d = dash.data('incidents');
  if (d.status !== 'ok') { el.textContent = '—'; return; }
  const t = window.aisec.todayStr();
  el.textContent = String(d.data.filter((r) => r.day === t).length);
});
const todayPick = (d) => {
  const t = window.aisec.todayStr();
  let rows = d.data.filter((r) => r.day === t), day = t;
  if (!rows.length) { day = window.aisec.latestDay(d.data); rows = d.data.filter((r) => r.day === day); }
  return {rows, day, isToday: day === t};
};
dash.draw('today-list-label', (el) => {
  const d = dash.data('incidents');
  if (d.status !== 'ok') return;
  const p = todayPick(d);
  el.textContent = p.isToday ? 'Major incidents that day' : (p.day ? 'Nothing logged for that day yet. Latest incidents, ' + window.aisec.fmtDay(p.day) : 'Nothing logged yet');
});
dash.draw('today-list', (ul) => {
  const d = dash.data('incidents');
  ul.replaceChildren();
  if (d.status !== 'ok') return;
  const p = todayPick(d);
  const isMajor = (r) => +r.severity >= 3 || r.ai_use !== 'None known';
  const list = (p.isToday ? p.rows.filter(isMajor) : p.rows)
    .sort(bySeverity);
  const MAX = 10;
  const li = (txt, meta, url) => incidentLi(ul, txt, meta, url);
  if (!list.length) { li(p.rows.length ? 'No High or Critical incidents and no AI use among them.' : 'Nothing yet.', ''); return; }
  for (const r of list.slice(0, MAX)) {
    li(r.incident, incidentMeta(r), r.source_url);
  }
  if (list.length > MAX) li('+' + (list.length - MAX) + ' more in the incident log', '');
});

// Day-by-day charts
dash.draw('daily-last', (el) => {
  const d = dash.data('daily');
  const rows = d.status === 'ok' ? d.data.filter((r) => r.date) : [];
  el.textContent = rows.length ? d3.utcFormat('%-d %b %Y')(new Date(rows[rows.length - 1].date + 'T00:00:00Z')) : '—';
});
const dailyChart = (name, field, color, unit) => dash.draw(name, (el) => {
  const d = dash.data('daily');
  if (statusMsg(el, d.status, 'the daily log')) return;
  const rows = d.data.filter((r) => r.date && toNum(r[field]) != null).slice(-30)
    .map((r) => ({label: d3.utcFormat('%-d %b')(new Date(r.date + 'T00:00:00Z')), v: toNum(r[field])}));
  if (!rows.length) { el.replaceChildren(); const p = document.createElement('p'); p.className = 'note'; p.textContent = 'The first daily figure arrives with tomorrow morning\'s update.'; el.appendChild(p); return; }
  window.aisec.stack(el, rows, [{key: 'v', name: unit, color}], {aria: 'Bar chart of ' + unit + ' per day, last 30 days', unit});
});
dailyChart('daily-inc', 'incidents_added', S.s2, 'incidents added');

// Horizontal bar chart by category
dash.draw('cat-chart', (el) => {
  const d = dash.data('by_category');
  if (statusMsg(el, d.status, 'the incident log')) return;
  el.replaceChildren();
  const rows = d.data || [];
  const W = Math.max(280, el.clientWidth), rowH = 30, m = {t: 4, r: 36, b: 4};
  const H = m.t + m.b + rows.length * rowH;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'Horizontal bar chart of tracked incidents by attack type');
  const probe = svg.append('g');
  const widths = rows.map((r) => probe.append('text').text(r.category).node().getComputedTextLength());
  probe.remove();
  const ml = Math.min(W * 0.55, (d3.max(widths) || 120) + 12);
  const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.incidents) || 1]).range([ml, W - m.r]);
  const y = d3.scaleBand().domain(rows.map((r) => r.category)).range([m.t, H - m.b]).padding(0.3);
  const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
  const total = d3.sum(rows, (r) => r.incidents);
  const g = svg.selectAll('g.b').data(rows).join('g').attr('class', 'b');
  g.append('text').attr('x', ml - 8).attr('y', (r) => y(r.category) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => r.category);
  const bh = y.bandwidth(), rr = Math.min(4, bh / 2);
  g.append('path').style('fill', S.s1)
    .attr('d', (r) => { const x1 = x(r.incidents), y0 = y(r.category), k = Math.min(rr, x1 - ml); return `M${ml},${y0}H${x1 - k}Q${x1},${y0} ${x1},${y0 + k}V${y0 + bh - k}Q${x1},${y0 + bh} ${x1 - k},${y0 + bh}H${ml}Z`; });
  g.append('text').attr('class', 'val').attr('x', (r) => x(r.incidents) + 6).attr('y', (r) => y(r.category) + bh / 2).attr('dy', '0.35em').text((r) => r.incidents);
  g.append('rect').attr('x', 0).attr('width', W).attr('y', (r) => y(r.category) - y.step() * y.padding() / 2).attr('height', y.step()).style('fill', 'transparent')
    .on('pointermove', (ev, r) => window.aisec.tipAt(tip, el, ev, [r.category, r.incidents + ' incidents · ' + Math.round(r.incidents / total * 100) + '% of tracked']))
    .on('pointerleave', () => tip.style('display', 'none'));
});

// World map
const NO_COUNTRY = ['Unknown', 'Multiple'];
const countriesOf = (r) => String(r.country || '').split(';').map((s) => s.trim()).filter((s) => s && !NO_COUNTRY.includes(s));
const ATLAS_NAME = {'United States': 'United States of America'};
dash.calc('by_country', {
  inputs: ['incidents'],
  title: 'Tracked incidents by country',
  description: 'Count of tracked incidents that hit each country; an incident that hit several countries counts once in each.',
  fn: (incidents) => {
    const skip = ['Unknown', 'Multiple'];
    const pairs = incidents.flatMap((d) => String(d.country || '').split(';').map((s) => s.trim()).filter((s) => s && !skip.includes(s)));
    const m = d3.rollup(pairs, (v) => v.length, (c) => c);
    return Array.from(m, ([country, count]) => ({country, incidents: count})).sort((a, b) => b.incidents - a.incidents || d3.ascending(a.country, b.country));
  }
});
dash.calc('country_unmapped', {
  inputs: ['incidents'],
  title: 'Incidents with no single country',
  description: 'Tracked incidents whose victims are unnamed or spread worldwide, so no country is shown.',
  fn: (incidents) => incidents.filter((d) => String(d.country || '').split(';').map((s) => s.trim()).every((s) => !s || s === 'Unknown' || s === 'Multiple')).length
});
dash.draw('map-unmapped', (el) => {
  const d = dash.data('country_unmapped');
  el.textContent = d.status === 'ok' && d.data != null ? String(d.data) : '—';
});

window.aisec.filter = window.aisec.filter || {cat: '', year: '', country: '', ai: '', actor: '', q: ''};
window.aisec.setQuery = (v) => {
  clearTimeout(window.aisec.qTimer);
  window.aisec.qTimer = setTimeout(() => { window.aisec.filter.q = String(v || '').trim().toLowerCase(); window.aisec.goPage(0); }, 150);
};
dash.draw('log-search', (el) => {
  if (document.activeElement !== el && el.value.trim().toLowerCase() !== (window.aisec.filter.q || '')) el.value = window.aisec.filter.q || '';
  el.oninput = () => window.aisec.setQuery(el.value);
  el.onsearch = () => window.aisec.setQuery(el.value);
  el.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); window.aisec.setQuery(el.value); } };
});
window.aisec.redrawCountry = () => { window.aisec.page = 0; dash.draw('world-map'); dash.draw('country-filter'); dash.draw('log'); dash.draw('pager'); };

const POINTS = {'Singapore': [103.82, 1.35]};
dash.draw('world-map', (el) => {
  const w = dash.data('world'), c = dash.data('by_country');
  el.replaceChildren();
  if ([w, c].some((x) => x.status === 'error')) { el.textContent = 'Could not load the map.'; return; }
  if ([w, c].some((x) => x.status !== 'ok') || !w.data || !w.data.features || !c.data) { el.textContent = '—'; return; }
  const tracked = new Map(c.data.map((r) => [r.country, +r.incidents]));
  const values = tracked;
  const unit = 'incidents in the log';
  const nameOf = (atlasName) => (atlasName === 'United States of America' ? 'United States' : atlasName);
  const W = Math.max(280, el.clientWidth), H = Math.round(W * 0.5);
  const proj = d3.geoNaturalEarth1().fitSize([W, H], w.data);
  const path = d3.geoPath(proj);
  const max = d3.max(Array.from(values.values())) || 1;
  const op = d3.scaleLog().domain([1, max]).range([0.3, 1]).clamp(true);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'World map of ' + unit + ' by country: ' + Array.from(values).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + ' ' + v).join(', '));
  const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
  const sel = window.aisec.filter.country;
  const pick = (name) => {
    window.aisec.filter.country = window.aisec.filter.country === name ? '' : name;
    window.aisec.redrawCountry();
    if (window.aisec.filter.country) { const d = document.getElementById('incident-log'); if (d) d.scrollIntoView({behavior: 'smooth', block: 'start'}); }
  };
  const tipLines = (name) => [name, (tracked.get(name) || 0) + ' incidents in the log'];
  const layer = svg.append('g');
  layer.append('g').selectAll('path').data(w.data.features).join('path')
    .attr('class', (f) => { const n = nameOf(f.properties.name); return 'land hit' + (sel === n ? ' sel' : ''); })
    .attr('d', path)
    .attr('tabindex', (f) => (values.has(nameOf(f.properties.name)) ? 0 : null))
    .attr('role', 'button')
    .attr('aria-label', (f) => { const n = nameOf(f.properties.name); return n + ', ' + (values.get(n) || 0) + ' ' + unit; })
    .on('click', (ev, f) => pick(nameOf(f.properties.name)))
    .on('keydown', (ev, f) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(nameOf(f.properties.name)); } })
    .style('fill', (f) => (values.has(nameOf(f.properties.name)) ? S.s1 : 'var(--cds-chart-grid)'))
    .style('fill-opacity', (f) => { const v = values.get(nameOf(f.properties.name)); return v ? op(v) : 1; })
    .on('pointermove', (ev, f) => window.aisec.tipAt(tip, el, ev, tipLines(nameOf(f.properties.name))))
    .on('pointerleave', () => tip.style('display', 'none'));
  layer.selectAll('path.sel').raise();
  const mainCentroid = (f) => {
    if (f.geometry.type !== 'MultiPolygon') return path.centroid(f);
    const polys = f.geometry.coordinates.map((p) => ({type: 'Polygon', coordinates: p}));
    return path.centroid(polys.reduce((a, b) => (d3.geoArea(b) > d3.geoArea(a) ? b : a)));
  };
  const byName = new Map(w.data.features.map((f) => [nameOf(f.properties.name), f]));
  const badges = Array.from(values).filter(([, v]) => v > 0).map(([name, n]) => {
    const f = byName.get(name);
    const p = f ? mainCentroid(f) : (POINTS[name] ? proj(POINTS[name]) : null);
    if (!p) return null;
    return {name, n, ax: p[0], ay: p[1], x: p[0], y: p[1], r: String(n).length > 3 ? 15 : String(n).length > 2 ? 13 : String(n).length > 1 ? 11 : 9};
  }).filter(Boolean).sort((a, b) => b.n - a.n);
  badges.forEach((b, i) => { b.rank = i; });
  const leaders = layer.append('g').style('pointer-events', 'none');
  const bg = layer.append('g').selectAll('g').data(badges).join('g').style('cursor', 'pointer')
    .on('click', (ev, b) => pick(b.name))
    .on('pointermove', (ev, b) => window.aisec.tipAt(tip, el, ev, tipLines(b.name)))
    .on('pointerleave', () => tip.style('display', 'none'));
  const inner = bg.append('g');
  inner.append('circle').attr('class', 'badge').attr('r', (b) => b.r).style('stroke', (b) => (b.name === sel ? 'var(--color-bad)' : null)).style('stroke-width', (b) => (b.name === sel ? 2 : null));
  inner.append('text').attr('class', 'badge-t').attr('text-anchor', 'middle').attr('dy', '0.35em').style('pointer-events', 'none').text((b) => fmt(b.n));
  // show the biggest numbers first; more appear as you zoom in. Badges are pushed apart so they never overlap.
  const layout = (t) => {
    const k = t.k;
    const limit = Math.round((W < 500 ? 8 : 14) * k * k);
    const onScreen = (b) => { const [sx, sy] = t.apply([b.ax, b.ay]); return sx >= 0 && sx <= W && sy >= 0 && sy <= H; };
    const shown = badges.filter((b) => (b.rank < limit || b.name === sel) && onScreen(b));
    bg.style('display', (b) => (shown.includes(b) ? null : 'none'));
    shown.forEach((b) => { b.x = b.ax; b.y = b.ay; });
    const sim = d3.forceSimulation(shown).stop()
      .force('x', d3.forceX((b) => b.ax).strength(0.25))
      .force('y', d3.forceY((b) => b.ay).strength(0.25))
      .force('c', d3.forceCollide((b) => (b.r + 1.5) / k).iterations(3));
    for (let i = 0; i < 160; i++) sim.tick();
    // keep every visible badge inside the map's edges
    shown.forEach((b) => {
      const [sx, sy] = t.apply([b.x, b.y]);
      const cx = Math.min(Math.max(sx, b.r + 1), W - b.r - 1), cy = Math.min(Math.max(sy, b.r + 1), H - b.r - 1);
      [b.x, b.y] = t.invert([cx, cy]);
    });
    bg.attr('transform', (b) => `translate(${b.x},${b.y})`);
    leaders.selectAll('line').data(shown.filter((b) => Math.hypot(b.x - b.ax, b.y - b.ay) * k > b.r * 0.6)).join('line')
      .attr('x1', (b) => b.ax).attr('y1', (b) => b.ay).attr('x2', (b) => b.x).attr('y2', (b) => b.y)
      .style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1).attr('vector-effect', 'non-scaling-stroke');
  };
  const apply = (t) => {
    layer.attr('transform', t);
    inner.attr('transform', `scale(${1 / t.k})`);
    layout(t);
    svg.style('touch-action', t.k > 1.01 ? 'none' : 'pan-y');
  };
  const zoom = d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, H]]).extent([[0, 0], [W, H]])
    .filter((ev) => {
      if (ev.type === 'wheel') return true;
      if (ev.touches) return ev.touches.length > 1 || d3.zoomTransform(svg.node()).k > 1.01;
      return !ev.button;
    })
    .on('zoom', (ev) => { window.aisec.zoom = {t: ev.transform, W}; apply(ev.transform); tip.style('display', 'none'); });
  svg.call(zoom).on('dblclick.zoom', null);
  const saved = window.aisec.zoom;
  const start = saved && saved.W === W ? saved.t : d3.zoomIdentity;
  svg.call(zoom.transform, start);
  apply(start);
  const ctl = d3.select(el).append('div').attr('class', 'zoom-ctl');
  const b = (label, aria, fn) => ctl.append('button').attr('type', 'button').attr('aria-label', aria).text(label).on('click', fn);
  b('+', 'Zoom in', () => svg.transition().duration(250).call(zoom.scaleBy, 1.8));
  b('−', 'Zoom out', () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.8));
  b('⟲', 'Reset zoom', () => svg.transition().duration(250).call(zoom.transform, d3.zoomIdentity));
});

const monthFmt = d3.utcFormat('%b %Y');
const mdate = (s) => monthFmt(new Date(s + '-01T00:00:00Z'));

// Filters
dash.draw('cat-filter', (sel) => {
  const g = dash.data('by_category');
  sel.replaceChildren(new Option('All attack types', ''), ...((g.status === 'ok' && g.data) || []).map((r) => new Option(r.category, r.category)));
  sel.value = window.aisec.filter.cat;
  sel.onchange = () => { window.aisec.filter.cat = sel.value; window.aisec.goPage(0); };
});
dash.draw('country-filter', (sel) => {
  const g = dash.data('by_country');
  sel.replaceChildren(new Option('All countries', ''), ...((g.status === 'ok' && g.data) || []).map((r) => new Option(r.country, r.country)), new Option('No country named', '__none'));
  sel.value = window.aisec.filter.country;
  sel.onchange = () => { window.aisec.filter.country = sel.value; dash.draw('world-map'); window.aisec.goPage(0); };
});
window.aisec.setDates = (from, to) => { const f = window.aisec.filter; f.from = from || ''; f.to = to || from || ''; dash.draw('date-filter'); window.aisec.goPage(0); };
dash.draw('date-filter', (el) => {
  const f = window.aisec.filter;
  el.replaceChildren();
  const inp = document.createElement('input'); inp.type = 'date'; inp.className = 'dash-select'; inp.setAttribute('aria-label', 'Date');
  inp.value = f.from || ''; inp.max = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  inp.onchange = () => window.aisec.setDates(inp.value, inp.value);
  el.appendChild(inp);
  if (f.from && f.to && f.to !== f.from) { const s = document.createElement('span'); s.className = 'note'; s.textContent = 'to ' + window.aisec.fmtDay(f.to); el.appendChild(s); }
  if (f.from) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = '✕ Any date'; b.setAttribute('aria-label', 'Clear date filter'); b.onclick = () => window.aisec.setDates('', ''); el.appendChild(b); }
});
dash.draw('actor-filter', (sel) => {
  sel.replaceChildren(new Option('Any attacker', ''), new Option('Human', 'Human'), new Option('Human using AI', 'Human using AI'), new Option('AI itself', 'AI itself'));
  sel.value = window.aisec.filter.actor || '';
  sel.onchange = () => { window.aisec.filter.actor = sel.value; window.aisec.goPage(0); };
});
dash.draw('ai-filter', (sel) => {
  sel.replaceChildren(new Option('Any AI use', ''), new Option('Confirmed or suspected', 'any'), new Option('Confirmed', 'Confirmed'), new Option('Suspected', 'Suspected'), new Option('None known', 'None known'), new Option('Attacks on AI systems', 'target'));
  sel.value = window.aisec.filter.ai;
  sel.onchange = () => { window.aisec.filter.ai = sel.value; window.aisec.goPage(0); };
});

window.aisec.page = window.aisec.page || 0;
window.aisec.filtered = (data) => {
  const f = window.aisec.filter;
  const aiOk = (r) => !f.ai || (f.ai === 'any' ? r.ai_use !== 'None known' : f.ai === 'target' ? r.ai_target === 'Yes' : r.ai_use === f.ai);
  const cOk = (r) => !f.country || (f.country === '__none' ? countriesOf(r).length === 0 : countriesOf(r).includes(f.country));
  const terms = (f.q || '').split(/\s+/).filter(Boolean);
  const qOk = (r) => !terms.length || ((s) => terms.every((w) => s.includes(w)))([r.incident, r.target, r.impact, r.ai_note, r.reported_by, r.country, r.category].join(' ').toLowerCase());
  return data.filter((r) => qOk(r) && (!f.cat || r.category === f.cat) && (!f.from || ((r.day || '') >= f.from && (r.day || '') <= (f.to || f.from))) && cOk(r) && aiOk(r) && (!f.actor || r.attacker === f.actor))
    .slice().sort((a, b) => d3.descending(a.day || a.date, b.day || b.date) || d3.ascending(a.incident, b.incident));
};
window.aisec.goPage = (p) => { window.aisec.page = p; dash.draw('log'); dash.draw('pager'); };
dash.draw('pager', (el) => {
  const d = dash.data('incidents');
  el.replaceChildren();
  if (d.status !== 'ok') return;
  const n = window.aisec.filtered(d.data).length;
  const pages = Math.max(1, Math.ceil(n / PAGE_SIZE));
  const cur = Math.min(window.aisec.page, pages - 1);
  const info = document.createElement('span');
  info.textContent = n ? `Showing ${cur * PAGE_SIZE + 1}–${Math.min(n, (cur + 1) * PAGE_SIZE)} of ${n} incidents` : '';
  const btns = document.createElement('div'); btns.className = 'btns';
  const mk = (label, page, aria, current) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = label;
    b.setAttribute('aria-label', aria);
    if (current) b.setAttribute('aria-pressed', 'true');
    b.disabled = page < 0 || page >= pages || (current && true);
    b.onclick = () => window.aisec.goPage(page);
    btns.appendChild(b);
  };
  mk('‹ Prev', cur - 1, 'Previous page', false);
  const lo = Math.max(0, Math.min(cur - 2, pages - 5)), hi = Math.min(pages, lo + 5);
  for (let p = lo; p < hi; p++) mk(String(p + 1), p, 'Page ' + (p + 1), p === cur);
  mk('Next ›', cur + 1, 'Next page', false);
  el.append(info, btns);
});
dash.draw('log', (tb) => {
  const d = dash.data('incidents');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 10; td.textContent = t; };
  if (d.status === 'error') return msg('Could not load the incident log.');
  if (d.status !== 'ok') return msg('—');
  const all = window.aisec.filtered(d.data);
  if (!all.length) return msg('No incidents match these filters.');
  const pages = Math.ceil(all.length / PAGE_SIZE);
  if (window.aisec.page >= pages) window.aisec.page = pages - 1;
  const rows = all.slice(window.aisec.page * PAGE_SIZE, (window.aisec.page + 1) * PAGE_SIZE);
  for (const r of rows) {
    const tr = tb.insertRow();
    const c = (cls, text) => { const td = tr.insertCell(); if (cls) td.className = cls; td.textContent = text; return td; };
    const pill = (cls, text) => { const td = tr.insertCell(); const p = document.createElement('span'); p.className = 'pill ' + cls; p.textContent = text; td.appendChild(p); return td; };
    c('date', r.day ? d3.utcFormat('%-d %b %Y')(new Date(r.day + 'T00:00:00Z')) + (r.day_basis === 'approx' ? ' ~' : '') : mdate(r.date));
    c('inc', r.incident);
    c('', r.target);
    c('', r.country);
    c('', r.category);
    pill('sev-' + r.severity, r.severity_label);
    const ai = pill('ai-' + r.ai_use.replace(/\s/g, ''), r.ai_use);
    if (r.ai_note) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = r.ai_note; ai.appendChild(s); }
    pill('act-' + (r.attacker || '').replace(/\s/g, ''), r.attacker || '');
    c('', r.impact);
    const src = tr.insertCell();
    if (r.source_type) { const sp = document.createElement('span'); sp.className = 'pill src src-' + r.source_type; sp.textContent = r.source_type; src.appendChild(sp); }
    if (/^https:\/\//.test(r.source_url || '')) {
      const a = document.createElement('a'); a.href = r.source_url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = r.reported_by; src.appendChild(a);
    } else { src.appendChild(document.createTextNode(r.reported_by)); }
  }
});
