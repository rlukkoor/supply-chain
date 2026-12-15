"use strict";
/* Chokepoint Simulator interface: map, tabs and charts. Requires engine.js. */
/* =========================================================================
   FORMATTING
   ========================================================================= */
const nf0 = new Intl.NumberFormat('en-US', {maximumFractionDigits:0});
const nf1 = new Intl.NumberFormat('en-US', {maximumFractionDigits:1, minimumFractionDigits:1});
const fmtN = x => nf0.format(Math.round(x));
const fmt1 = x => nf1.format(x);
function money(x, signed = false) { const s = x < 0 ? '−' : (signed && x > 0 ? '+' : ''); const a = Math.abs(x);
  const v = a >= 1e9 ? fmt1(a / 1e9) + 'B' : a >= 1e6 ? fmt1(a / 1e6) + 'M' : a >= 1e3 ? fmtN(a / 1e3) + 'k' : fmtN(a); return s + '$' + v; }
const sgn = (x, f = fmtN) => (x > 0 ? '+' : x < 0 ? '−' : '±') + f(Math.abs(x));
const pct = (a, b) => b ? (a / b - 1) * 100 : 0;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gateName = g => GATES[g] ? GATES[g].name : g;
const ROUTE_KEYS = ['suez','panama','cape','horn','malacca','sunda','lombok','hormuz','babm'];
function corridorName(gates, bp) {
  const bps = Array.isArray(bp) ? bp : bp ? [bp] : [];
  if (bps.length) return 'via ' + bps.map(id => BP[id].short).join(' + ');
  const s = new Set(gates);
  if (s.has('suez')) return 'via Suez'; if (s.has('panama')) return 'via Panama'; if (s.has('cape')) return 'via Cape of Good Hope'; if (s.has('horn')) return 'via Cape Horn';
  if (s.has('malacca')) return 'via Malacca'; if (s.has('lombok')) return 'via Lombok'; if (s.has('sunda')) return 'via Sunda';
  return gates.length ? 'via ' + GATES[gates[0]].short : 'Direct';
}

/* =========================================================================
   MAP
   ========================================================================= */
const svg = d3.select('#map'), mapwrap = document.getElementById('mapwrap');
const proj = d3.geoNaturalEarth1().precision(0.3);
const gpath = d3.geoPath(proj);
const root = svg.append('g');
const L = {};
['sea','grat','land','lanes','flows','bypass','route','air','ports','gates'].forEach(n => L[n] = root.append('g').attr('class', n === 'flows' || n === 'bypass' ? n : n === 'air' ? 'airl' : null));
// Coastlines: a light 1:110m outline loads first; the detailed 1:50m one loads the first time you zoom in.
let landGeo = null, landHi = 'none';
function loadLand(url, hi) {
  return fetch(url).then(r => r.json()).then(t => { landGeo = topojson.feature(t, t.objects.land); if (hi) landHi = 'done';
    L.land.selectAll('path').data([landGeo]).join('path').attr('class', 'land').attr('d', gpath); }).catch(() => { if (hi) landHi = 'none'; });
}
function loadLandHi() { if (landHi !== 'none') return; landHi = 'loading'; loadLand('data/land-50m.json?v=' + APP_V, true); }
let zoomK = 1;
function edgeCoords(e, from) {
  const a = G.nodes[eA[e]], b = G.nodes[eB[e]], mid = G.geom[e];
  const c = [a, ...mid, b]; return eA[e] === from ? c : c.reverse();
}
function pathLine(path, o, d) {
  const coords = [[PORT[o].lon, PORT[o].lat]]; let cur = PORT[o].node;
  for (const e of path) { const c = edgeCoords(e, cur); for (const p of c) coords.push(p); cur = eA[e] === cur ? eB[e] : eA[e]; }
  coords.push([PORT[d].lon, PORT[d].lat]); return {type:'LineString', coordinates:coords};
}
let laneGeo = null;
function drawStatic() {
  const w = mapwrap.clientWidth, h = mapwrap.clientHeight;
  proj.rotate([S.pacific ? -155 : -12, 0]);
  const lo = S.pacific ? 155 : 12, frame = {type:'MultiPoint', coordinates:[[lo - 179.9, 0], [lo + 179.9, 0], [lo, 80], [lo, -58], [lo - 179.9, 60], [lo + 179.9, -50]]};
  proj.fitExtent([[6, 6], [w - 6, h - 6]], frame); const sW = proj.scale();
  proj.fitExtent([[0, 8], [w, h - 8]], {type:'MultiPoint', coordinates:[[lo, 80], [lo, -58]]}); const sH = proj.scale();
  proj.scale(Math.min(sH, sW * 1.3)).translate([w / 2, h / 2]);
  const yN = proj([lo, 80])[1], yS = proj([lo, -58])[1]; proj.translate([w / 2, h / 2 - (yN + yS) / 2 + h / 2]);
  svg.attr('viewBox', `0 0 ${w} ${h}`);
  L.sea.selectAll('path').data([{type:'Sphere'}]).join('path').attr('class', 'sea').attr('d', gpath);
  L.grat.selectAll('path').data([d3.geoGraticule10()]).join('path').attr('class', 'grat').attr('d', gpath);
  L.land.selectAll('path').data(landGeo ? [landGeo] : []).join('path').attr('class', 'land').attr('d', gpath);
  if (!laneGeo) { const lines = []; for (let e = 0; e < NE; e++) { if (eF[e] & 1) continue; lines.push([G.nodes[eA[e]], ...G.geom[e], G.nodes[eB[e]]]); } laneGeo = {type:'MultiLineString', coordinates:lines}; }
  L.lanes.selectAll('path').data([laneGeo]).join('path').attr('class', 'lanes').attr('d', gpath);
  drawBypass();
  drawMarkers(); drawFlows(); drawRoute(); drawAir();
}
function placeMarkers() {
  placeAir();
  L.ports.selectAll('g.port').attr('transform', p => { const xy = proj([p.lon, p.lat]); return `translate(${xy[0]},${xy[1]}) scale(${1 / zoomK})`; });
  L.gates.selectAll('g.gate').attr('transform', g => { const xy = proj(GATES[g].at); return `translate(${xy[0]},${xy[1]}) scale(${1 / zoomK})`; });
}
function drawMarkers() {
  const od = new Set([S.route.o, S.route.d]);
  const pg = L.ports.selectAll('g.port').data(PORTS, p => p.id).join(enter => { const g = enter.append('g').attr('class', 'port'); g.append('circle'); g.append('text').attr('x', 8).attr('y', 4); return g; });
  pg.classed('od', p => od.has(p.id)).select('circle').attr('r', p => od.has(p.id) ? 5.5 : (zoomK > 2.5 ? 3.2 : 2.4));
  pg.select('text').text(p => (od.has(p.id) || zoomK > 3) ? p.name : '');
  pg.on('mouseenter', (ev, p) => showTip(ev, `${p.name} · ${p.region}`)).on('mouseleave', hideTip).on('click', (ev, p) => { ev.stopPropagation(); openPortPop(p, ev); });
  const gg = L.gates.selectAll('g.gate').data(GATE_ORDER, g => g).join(enter => { const g = enter.append('g').attr('class', 'gate').attr('tabindex', 0).attr('role', 'button');
      g.append('rect').attr('class', 'hit').attr('x', -14).attr('y', -14).attr('width', 28).attr('height', 28);
      g.append('rect').attr('class', 'd').attr('x', -6).attr('y', -6).attr('width', 12).attr('height', 12).attr('transform', 'rotate(45)');
      g.append('path').attr('class', 'x').attr('d', 'M-3,-3L3,3M3,-3L-3,3');
      g.append('text'); return g; });
  gg.attr('data-status', g => S.gates[g].status).attr('aria-label', g => `${GATES[g].name}: ${S.gates[g].status}`)
    .select('text').text(g => GATES[g].short).attr('x', g => GATES[g].lab ? GATES[g].lab[0] : 11).attr('y', g => GATES[g].lab ? GATES[g].lab[1] : 4).attr('text-anchor', g => GATES[g].lab ? GATES[g].lab[2] : 'start');
  gg.on('click', (ev, g) => { ev.stopPropagation(); openGatePop(g, ev); })
    .on('keydown', (ev, g) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openGatePop(g, ev); } })
    .on('mouseenter', (ev, g) => showTip(ev, `${GATES[g].name} · ${S.gates[g].status}`)).on('mouseleave', hideTip);
  placeMarkers();
}
let NET = null, BASE = null; // latest assignments
const bpGeo = b => b.path ? {type:'LineString', coordinates:b.path} : ({type:'MultiLineString', coordinates:b.geo.map(([f, t]) => [[PORT[f].lon, PORT[f].lat], [PORT[t].lon, PORT[t].lat]])});
function drawBypass() {
  const data = [];
  for (const b of BYPASSES) { data.push({b, cls:'bp-base', w:1.2});
    const v = NET && bpOn(b) ? NET.bpMt[b.idx] : 0; if (v > 0.5) data.push({b, cls:'bp-on', w:1.5 + 4.5 * Math.min(1, v / 150)}); }
  for (const b of BYPASSES) data.push({b, cls:'bp-hit', w:14});
  L.bypass.selectAll('path').data(data).join(enter => { const p = enter.append('path'); p.append('title'); return p; })
    .attr('class', d => d.cls).style('stroke-width', d => d.w + 'px').attr('d', d => gpath(bpGeo(d.b)))
    .style('display', d => bpOn(d.b) ? null : 'none')
    .on('click', (ev, d) => { if (d.cls !== 'bp-hit') return; ev.stopPropagation(); openBypassPop(d.b, ev); })
    .select('title').text(d => `${d.b.name} (${d.b.mode})` + (NET ? ` · ${fmtN(NET.bpMt[d.b.idx])} of ${fmtN(bpCap(d.b))} Mt/yr in use` : '') + ' · click for details');
}
function drawFlows() {
  if (!SUM) return;
  if (!NET || !BASE) return;
  const vol = NET.edgeVol, bvol = BASE.edgeVol; let max = 0; for (let e = 0; e < NE; e++) if (vol[e] > max) max = vol[e];
  const widths = [0.8, 1.6, 2.8, 4.2, 6]; const thr = [0, 0.03, 0.1, 0.25, 0.5].map(t => t * Math.max(max, 1));
  const buckets = widths.map(() => []), gain = widths.map(() => []), lost = [];
  for (let e = 0; e < NE; e++) {
    const v = vol[e], b = bvol[e];
    if (v > 0.5) { let k = 0; while (k + 1 < thr.length && v >= thr[k + 1]) k++; const line = [G.nodes[eA[e]], ...G.geom[e], G.nodes[eB[e]]];
      (v > b * 1.25 + 5 ? gain : buckets)[k].push(line); }
    else if (b > 5) lost.push([G.nodes[eA[e]], ...G.geom[e], G.nodes[eB[e]]]);
  }
  const data = [{cls:'lost', w:1.2, c:lost}];
  buckets.forEach((c, k) => data.push({cls:'', w:widths[k], c}));
  gain.forEach((c, k) => data.push({cls:'gain', w:widths[k], c}));
  drawBypass();
  L.flows.selectAll('path').data(data).join('path').attr('class', d => d.cls).style('stroke-width', d => d.w + 'px')
    .attr('d', d => d.c.length ? gpath({type:'MultiLineString', coordinates:d.c}) : null);
}
let ROUTE = null;
function routeGeoms(route) {
  return route.steps.map(st => st.type === 'sea' ? {k:'sea', g:pathLine(st.path, st.o, st.d)}
    : {k:'bp', g:BP[st.bp].path ? {type:'LineString', coordinates:BP[st.bp].path} : {type:'LineString', coordinates:[[PORT[st.e].lon, PORT[st.e].lat], [PORT[st.x].lon, PORT[st.x].lat]]}}); }
function drawRoute() {
  const items = [];
  if (ROUTE) {
    if (ROUTE.base && ROUTE.base.route && (!ROUTE.main || ROUTE.base.key !== ROUTE.main.key)) for (const x of routeGeoms(ROUTE.base.route)) items.push({cls:'route-base', g:x.g});
    if (ROUTE.main && ROUTE.main.route) for (const x of routeGeoms(ROUTE.main.route)) { items.push({cls:'route-halo', g:x.g}); items.push({cls: x.k === 'bp' ? 'route-main route-bp' : 'route-main', g:x.g}); }
  }
  L.route.selectAll('path').data(items).join('path').attr('class', d => d.cls).attr('d', d => gpath(d.g));
}
const zoom = d3.zoom().scaleExtent([1, 16]).on('end', () => { mapwrap.classList.remove('zooming'); if (zoomK > 2.2) loadLandHi(); }).on('zoom', ev => { mapwrap.classList.add('zooming'); const prev = zoomK; zoomK = ev.transform.k; root.attr('transform', ev.transform);
  if ((prev > 2.5) !== (zoomK > 2.5) || (prev > 3) !== (zoomK > 3)) drawMarkers(); else placeMarkers(); closePop(); });
svg.call(zoom).on('dblclick.zoom', null);
document.getElementById('airBtn').onclick = () => { AIRS.show = !AIRS.show; drawAir(); };
document.getElementById('zoomReset').onclick = () => svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity);
document.getElementById('viewBtn').onclick = (ev) => { S.pacific = !S.pacific; ev.target.textContent = S.pacific ? 'Atlantic view' : 'Pacific view'; svg.call(zoom.transform, d3.zoomIdentity); drawStatic(); };
let RESIZING = false, roT = null;
new ResizeObserver(() => { if (RESIZING) { clearTimeout(roT); roT = setTimeout(drawStatic, 160); return; } drawStatic(); }).observe(mapwrap);
svg.on('click', () => closePop());

/* tooltip & popovers */
const tip = document.getElementById('tip'), pop = document.getElementById('pop');
function showTip(ev, text) { const r = mapwrap.getBoundingClientRect(); tip.textContent = text; tip.hidden = false; tip.style.left = (ev.clientX - r.left) + 'px'; tip.style.top = (ev.clientY - r.top) + 'px'; }
function hideTip() { tip.hidden = true; }
function placePop(ev) { const r = mapwrap.getBoundingClientRect(); const cx = (ev.clientX ?? r.left + r.width / 2) - r.left, cy = (ev.clientY ?? r.top + 80) - r.top;
  pop.hidden = false; const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = cx + 14, y = cy - 20; if (x + pw > r.width - 8) x = cx - pw - 14; if (x < 8) x = 8; if (y + ph > r.height - 8) y = r.height - ph - 8; if (y < 8) y = 8;
  pop.style.left = x + 'px'; pop.style.top = y + 'px'; }
function closePop() { pop.hidden = true; pop.dataset.gate = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
function openBypassPop(b, ev) {
  hideTip(); pop.dataset.gate = '';
  const cp = bpCap(b), n = NET ? NET.bpMt[b.idx] : 0, o = BASE ? BASE.bpMt[b.idx] : 0;
  const users = {}; if (NET) ODS.forEach((od, i) => { for (const x of NET.res[i].rs) if (x.m.bypasses.includes(b.id)) users[od.lane.name] = (users[od.lane.name] || 0) + x.w * od.mt; });
  const top = Object.entries(users).sort((p, q) => q[1] - p[1]).slice(0, 5);
  const ends = dir => [...new Set(dir.map(id => PORT[id].name))].join(', ');
  pop.innerHTML = `<button class="close" aria-label="Close">×</button><h3>${b.name}</h3>
    <div class="sub">${b.mode[0].toUpperCase() + b.mode.slice(1)} for ${b.cargo === 'crude' ? 'crude oil' : 'containers'} · ${ends(b.from)} to ${ends(b.to)}${b.bidir ? ', both ways' : ''}</div>
    ${linkNote(b) ? `<div class="pw" style="border-left:3px solid var(--s3);padding-left:8px;margin:6px 0"><b>One route with ${b.feeds ? BP[b.feeds].short : fedBy(b).map(x => x.short).join(', ')}.</b> ${linkNote(b)}</div>` : ''}
    <div class="bar" style="height:8px"><i style="width:${Math.min(100, n / cp * 100).toFixed(1)}%;background:var(--s3)"></i></div>
    <div style="margin-top:6px;font-size:12.5px">In use now <b class="mono">${fmtN(n)}</b> of <b class="mono">${fmtN(cp)}</b> Mt/yr spare${n >= cp * 0.999 ? ' <span class="badge crit">full</span>' : ''}${Math.abs(n - o) > 0.5 ? ` · normal <b class="mono">${fmtN(o)}</b>` : ''}<br>Tariff <b class="mono">$${b.tariff}</b>/t · <b class="mono">${b.days}</b> days end to end</div>
    ${!S.bypass ? '<div class="pw note">Bypasses are switched off in the Network tab settings, so the network does not use this line. You can still price a voyage through it.</div>'
      : top.length ? `<div class="pw"><span class="k">Carrying now</span>${top.map(([l, v]) => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(l)}</span><span class="mono">${fmtN(v)} Mt</span></div>`).join('')}</div>`
      : '<div class="pw note">No modeled cargo uses it now. Cargo switches over when a closure makes the sea route cost more than the tariff.</div>'}
    <div class="note" style="margin-top:8px">${esc(b.note)}</div>
    <div style="margin-top:10px"><button class="btn primary" id="bpplan">Price a shipment on it</button></div>`;
  pop.querySelector('.close').onclick = closePop;
  pop.querySelector('#bpplan').onclick = () => { const R = S.route; R.o = b.from[0]; R.d = b.to[0]; R.cls = b.cargo === 'crude' ? 'vlcc' : (b.id === 'landbridge' ? 'neo' : 'ulcv'); R.speed = CLASSES[R.cls].speed; R.via = b.id;
    closePop(); setTab('voyage'); renderVoyageForm(); runVoyage(); drawMarkers(); };
  placePop(ev);
}
function openPortPop(p, ev) {
  hideTip();
  pop.innerHTML = `<button class="close" aria-label="Close">×</button><h3>${esc(p.name)}</h3><div class="sub">${esc(p.region)} · ${esc(p.cc)}</div>
    <div class="grid2"><button class="btn" data-set="o">Set as origin</button><button class="btn" data-set="d">Set as destination</button></div>`;
  pop.querySelector('.close').onclick = closePop;
  pop.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { S.route[b.dataset.set] = p.id; if (!['auto', 'sea'].includes(S.route.via)) S.route.via = 'auto'; S.route.block = []; closePop(); setTab('voyage'); renderVoyageForm(); runVoyage(); drawMarkers(); });
  placePop(ev);
}
function openGatePop(g, ev) {
  hideTip(); pop.dataset.gate = g;
  const st = S.gates[g], meta = GATES[g];
  const base = BASE ? BASE.gateMt[GI[g]] : 0, cur = NET ? NET.gateMt[GI[g]] : 0, cong = NET ? NET.delay[GI[g]] : 0;
  pop.innerHTML = `<button class="close" aria-label="Close">×</button><h3>${meta.name}</h3>
    <div class="sub">Modeled cargo: <b class="mono">${fmtN(base)}</b> Mt/yr baseline${st.status !== 'open' || Math.abs(cur - base) > 1 ? ` · <b class="mono">${fmtN(cur)}</b> now` : ''}${cong > 0.05 ? ` · queue <b class="mono">${fmt1(cong)}</b> d` : ''}</div>
    <div class="seg" role="group" aria-label="Status">${['open','delayed','closed'].map(v => `<button data-v="${v}" aria-pressed="${st.status === v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
    <div class="field" ${st.status === 'delayed' ? '' : 'hidden'}><label for="gd">Added wait per transit (days)</label><input id="gd" type="number" min="0" max="60" step="0.5" value="${st.delay}"></div>
    <div class="field" ${st.status === 'closed' ? 'hidden' : ''}><label for="gs">Risk premium per transit (USD)</label><input id="gs" type="number" min="0" step="50000" value="${st.surcharge}"></div>
    <div class="pw" id="pwbox"><span class="k">IMF PortWatch</span><div class="note">Loading recent transits…</div></div>`;
  pop.querySelector('.close').onclick = closePop;
  pop.querySelectorAll('.seg button').forEach(b => b.onclick = () => { setGate(g, {status:b.dataset.v}); openGatePop(g, ev); });
  const gd = pop.querySelector('#gd'), gs = pop.querySelector('#gs');
  gd.onchange = () => setGate(g, {delay: Math.max(0, +gd.value || 0)});
  gs.onchange = () => setGate(g, {surcharge: Math.max(0, +gs.value || 0)});
  placePop(ev);
  renderPW(g);
}

/* =========================================================================
   SCENARIO CONTROLS
   ========================================================================= */
const strip = document.getElementById('strip');
function renderStrip() {
  strip.innerHTML = GATE_ORDER.map(g => { const s = S.gates[g].status; return `<button class="chip" data-g="${g}" data-status="${s}" title="${GATES[g].name}: click to cycle open, delayed, closed"><span class="dot"></span>${GATES[g].short}${s !== 'open' ? `<span class="st">${s}</span>` : ''}</button>`; }).join('');
  strip.querySelectorAll('.chip').forEach(b => b.onclick = () => { const g = b.dataset.g, s = S.gates[g].status; setGate(g, {status: s === 'open' ? 'delayed' : s === 'delayed' ? 'closed' : 'open'}); });
}
function setGate(g, patch) { Object.assign(S.gates[g], patch); scenarioTouched(); onScenario(); }
// Real-event presets load the matching historical replay at its worst point; "what if" presets just set closures.
const PRESETS = {malacca:{malacca:'closed'}, taiwan:{taiwan:'closed'}, double:{suez:'closed', panama:'closed'}};
const PRESET_EVENT = {redsea:'redsea', suez:'evergiven', panama:'panama', hormuz:'hormuz'};
const EVENT_PEAK = {redsea:'2023-12-17', evergiven:'2021-03-25', panama:'2024-02-02', hormuz:'2026-03-02'};
let CUR_PRESET = '';
function syncPreset() {
  const key = HIST.linked && HIST.ev ? (Object.keys(PRESET_EVENT).find(k => PRESET_EVENT[k] === HIST.ev.id) || '') : CUR_PRESET;
  document.getElementById('preset').value = key;
}
function scenarioTouched() { HIST.linked = false; CUR_PRESET = ''; syncPreset(); }
document.getElementById('preset').onchange = (e) => { const v = e.target.value;
  if (PRESET_EVENT[v]) { const ev = EVENTS.find(x => x.id === PRESET_EVENT[v]); loadReplay(ev, EVENT_PEAK[ev.id]); return; }
  const p = PRESETS[v]; if (!p) return;
  stopPlay(); HIST.linked = false; CUR_PRESET = v;
  for (const g of GATE_ORDER) S.gates[g] = {status:'open', delay:GATES[g].delay, surcharge:0};
  for (const [g, x] of Object.entries(p)) { if (Array.isArray(x)) { S.gates[g].status = x[0]; S.gates[g].delay = x[1]; } else S.gates[g].status = x; }
  syncPreset(); onScenario(); if (S.tab === 'history') renderHistory(); };
document.getElementById('reset').onclick = () => { stopPlay(); for (const g of GATE_ORDER) S.gates[g] = {status:'open', delay:GATES[g].delay, surcharge:0}; scenarioTouched(); onScenario(); if (S.tab === 'history') renderHistory(); };

let netTimer = null, SUM = null;
function onScenario() {
  renderStrip(); drawMarkers();
  clearTimeout(netTimer); netTimer = setTimeout(runNetwork, 30);
}
/* ---------- Engine client: network solves run in a background worker so the page never freezes ---------- */
const ENG = {pool:{}, seq:0, pend:new Map(), local:false};
const engineSettings = () => ({bunker:S.bunker, co2f:S.co2f, arctic:S.arctic, congestion:S.congestion, headroom:S.headroom, panamaHeadroom:S.panamaHeadroom,
  fleet:S.fleet, bypass:S.bypass, bpScale:S.bpScale, slack:{...S.slack}, load:{...S.load}, depth:{...S.depth}, gates:JSON.parse(JSON.stringify(S.gates))});
function engineWorker(name) {
  if (ENG.local) return null; if (ENG.pool[name]) return ENG.pool[name];
  let w; try { w = new Worker('worker.js?v=' + APP_V); } catch (e) { ENG.local = true; return null; }
  w.onmessage = e => { const m = e.data, p = ENG.pend.get(m.id); if (m.type === 'fatal') return engineFallback(m.error); if (!p) return;
    if (m.type === 'progress') { if (p.onProgress) p.onProgress(m); return; }
    ENG.pend.delete(m.id); if (m.type === 'error') p.rej(new Error(m.error)); else p.res(m); };
  w.onerror = e => { e.preventDefault(); engineFallback(e.message); };
  return ENG.pool[name] = w;
}
function engineFallback(why) { // workers unavailable: run on the page instead
  if (ENG.local) return; ENG.local = true; console.warn('Engine worker unavailable, computing on the page:', why);
  for (const w of Object.values(ENG.pool)) w.terminate(); ENG.pool = {};
  for (const [id, p] of ENG.pend) { ENG.pend.delete(id); localEngine(p.msg, p.onProgress).then(p.res, p.rej); }
}
function engineCall(msg, onProgress, lane = 'main') {
  const w = engineWorker(lane); if (!w) return localEngine(msg, onProgress);
  return new Promise((res, rej) => { const id = ++ENG.seq; ENG.pend.set(id, {res, rej, onProgress, msg}); w.postMessage({...msg, id}); });
}
async function localEngine(msg, onProgress) {
  const call = m => { let out; handleEngine(m, r => { if (r.type === 'progress') { if (onProgress) onProgress(r); } else out = r; }); if (out.type === 'error') throw new Error(out.error); return out; };
  if (msg.type !== 'batch') { await new Promise(r => setTimeout(r, 0)); return call(msg); }
  const out = []; for (let i = 0; i < msg.list.length; i++) { await new Promise(r => setTimeout(r, 0)); out.push(call({type:'closure', settings:msg.settings, ids:msg.list[i], iters:msg.iters}).out); if (onProgress) onProgress({i:i + 1, n:msg.list.length}); }
  return {out};
}
let NET_BUSY = false, NET_AGAIN = false, BASE_KEY = null, NET_PROMISE = Promise.resolve();
function runNetwork() {
  if (NET_BUSY) { NET_AGAIN = true; return NET_PROMISE; }
  NET_BUSY = true; setBusy(true);
  NET_PROMISE = engineCall({type:'run', settings:engineSettings(), baseKey:BASE_KEY}).then(r => {
    if (r.base) { BASE = r.base; BASE_KEY = r.baseKey; }
    NET = r.net; SUM = summarize(BASE, NET); NET_BUSY = false;
    if (NET_AGAIN) { NET_AGAIN = false; return runNetwork(); }   // the scenario changed meanwhile: solve the latest one
    setBusy(false); renderAll();
  }).catch(e => { NET_BUSY = false; setBusy(false); console.error(e); });
  return NET_PROMISE;
}
function setBusy(on) { const b = document.getElementById('busy'); if (b) b.hidden = !on; }
function renderAll() {
  const boot = document.getElementById('boot'); if (boot) boot.remove();
  airSolve(); drawAir(); drawFlows(); renderStatus(); runVoyage(); renderNetwork(); renderExposure(); renderMethodCalib();
  if (S.tab === 'prices') renderPrices();
  if (S.tab === 'timeline') renderTimeline();
  if (S.tab === 'history' && HIST.ev) renderHistory();
  if (!pop.hidden && pop.dataset.gate) { const sub = pop.querySelector('.sub'); if (sub) { const g = pop.dataset.gate; sub.innerHTML = `Modeled cargo: <b class="mono">${fmtN(BASE.gateMt[GI[g]])}</b> Mt/yr baseline · <b class="mono">${fmtN(NET.gateMt[GI[g]])}</b> now${NET.delay[GI[g]] > 0.05 ? ` · queue <b class="mono">${fmt1(NET.delay[GI[g]])}</b> d` : ''}`; } }
}
function renderStatus() {
  if (!SUM) return;
  const T = SUM.T; const closed = GATE_ORDER.filter(g => S.gates[g].status === 'closed'), delayed = GATE_ORDER.filter(g => S.gates[g].status === 'delayed');
  const el = document.getElementById('status');
  const rp = HIST.linked && HIST.ev ? `<button class="pill rp" id="rp-open">Replay: <b>${HIST.ev.name}</b>, ${evDate(HIST.ev, HIST.day).toISOString().slice(0, 10)} · open in History</button>` : '';
  const wireRp = () => { const b = el.querySelector('#rp-open'); if (b) b.onclick = () => setTab('history'); };
  if (!closed.length && !delayed.length) { el.innerHTML = rp + `<div class="pill">All chokepoints open · <b>${fmtN(T.mt)}</b> Mt/yr of modeled trade on its usual lanes. Click a ◆ to close it.</div>`; wireRp(); return; }
  const ships = (T.vdB - T.vdA) / 365;
  el.innerHTML = rp + `<div class="pill">${closed.length ? `<b>${closed.length}</b> closed` : ''}${closed.length && delayed.length ? ' · ' : ''}${delayed.length ? `<b>${delayed.length}</b> delayed` : ''}</div>
    <div class="pill">Tonne-miles <b>${sgn(pct(T.tmB, T.tmA), fmt1)}%</b></div>
    <div class="pill">Extra ships <b>${sgn(ships)}</b></div>
    <div class="pill">Added cost <b>${money(T.costB - T.costA, true)}</b>/yr</div>
    ${T.stranded > 0.5 ? `<div class="pill alert">Stranded <b>${fmtN(T.stranded)}</b> Mt/yr</div>` : ''}
    ${(() => { const s = SEG_IDS.filter(x => (NET.mult[x] || 1) > 1.05).sort((a, b) => NET.mult[b] - NET.mult[a])[0]; return s ? `<div class="pill">${SEGMENTS[s].name} charter <b>${fmt1(NET.mult[s])}×</b></div>` : ''; })()}
    ${d3.sum(NET.bpMt) > d3.sum(BASE.bpMt) + 0.5 ? `<div class="pill">Bypass <b>${fmtN(d3.sum(NET.bpMt))}</b> Mt/yr</div>` : ''}
    ${T.short > 0.5 ? `<div class="pill alert">Fleet short <b>${fmtN(T.short)}</b> Mt/yr</div>` : ''}`;
  wireRp();
}
function renderLegend() {
  document.getElementById('legend').innerHTML = `
    <svg width="34" height="10"><line x1="0" y1="5" x2="34" y2="5" stroke="var(--flow)" stroke-width="4" stroke-linecap="round"/></svg><span>Modeled cargo flow</span>
    <svg width="34" height="10"><line x1="0" y1="5" x2="34" y2="5" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/></svg><span>Diverted onto lane</span>
    <svg width="34" height="10"><line x1="0" y1="5" x2="34" y2="5" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="2 3"/></svg><span>Lane emptied</span>
    <svg width="34" height="10"><line x1="0" y1="5" x2="34" y2="5" stroke="var(--s3)" stroke-width="3" stroke-dasharray="7 4" stroke-linecap="round"/></svg><span>Pipeline or rail bypass</span>
    <svg width="34" height="10"><line x1="0" y1="5" x2="34" y2="5" stroke="var(--air)" stroke-width="2" stroke-dasharray="4 3"/></svg><span>Air cargo; click an airport or arc</span>
    <svg width="34" height="12"><rect x="11" y="0" width="8" height="8" transform="rotate(45 15 4) translate(0 2)" fill="var(--open)"/></svg><span>Chokepoint: open / <span style="color:var(--delayed)">delayed</span> / <span style="color:var(--closed)">closed</span></span>`;
}

/* =========================================================================
   VOYAGE TAB
   ========================================================================= */
const paneV = document.getElementById('pane-voyage');
function portOptions(sel) {
  const regions = [...new Set(PORTS.map(p => p.region))];
  return regions.map(r => `<optgroup label="${r}">${PORTS.filter(p => p.region === r).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
}
/* ---------- Cargo on board (voyage planner): value tied up in transit and how many tonnes fit ---------- */
// v: cargo value in USD per tonne (approximate); f: tonnes carried relative to the ship's normal cargo, since light goods fill the space before the weight limit
const CARGO_TYPES = {
  container: [
    {id:'mix', name:'Average container mix', v:() => priceTonne('container'), f:1},
    {id:'elec', name:'Electronics and machinery', v:() => 25000, f:0.7},
    {id:'apparel', name:'Apparel and footwear', v:() => 12000, f:0.6},
    {id:'auto', name:'Auto parts', v:() => 8000, f:1},
    {id:'reefer', name:'Chilled and frozen food', v:() => 3500, f:0.9},
    {id:'furn', name:'Furniture and household goods', v:() => 3000, f:0.5},
    {id:'scrap', name:'Waste paper and scrap', v:() => 300, f:1}],
  cape: [{id:'ironore', name:'Iron ore', v:() => priceTonne('ironore'), f:1}, {id:'coal', name:'Coal', v:() => priceTonne('coal'), f:1}],
  kamsar: [{id:'coal', name:'Coal', v:() => priceTonne('coal'), f:1}, {id:'grain', name:'Grain and soybeans', v:() => priceTonne('grain'), f:0.88}, {id:'ironore', name:'Iron ore', v:() => priceTonne('ironore'), f:1}],
  crude: [{id:'crude', name:'Crude oil', v:() => priceTonne('crude'), f:1}],
  lng: [{id:'lng', name:'LNG', v:() => priceTonne('lng'), f:1}],
};
const OBJ_TIP = {cost:'Cheapest for the ship: fuel, charter, tolls, premiums and tariffs', delivered:'Cheapest once the carrying cost of the cargo on board is added, so valuable cargo leans toward faster routes', time:'Fewest days door to door', distance:'Shortest sea distance'};
const cargoList = cls => { const c = CLASSES[cls]; return c.cargo === 'container' ? CARGO_TYPES.container : cls === 'cape' ? CARGO_TYPES.cape : cls === 'kamsar' ? CARGO_TYPES.kamsar : c.cargo === 'lng' ? CARGO_TYPES.lng : CARGO_TYPES.crude; };
function setCargoCost(R) {
  const c = CLASSES[R.cls], list = cargoList(R.cls), type = list.find(t => t.id === R.cargo) || list[0]; R.cargo = type.id;
  const value = type.v(), t = c.payload * type.f, r = PRICE.carry / 100;
  S.route.invPerTDay = value * r / 365 * type.f;   // read by the 'delivered' objective in the engine
  return {type, value, t, load:S.load[c.seg], invDay:value * t * r / 365};
}
function cargoFormHtml(R) {
  const c = CLASSES[R.cls], list = cargoList(R.cls), seg = c.seg;
  return `<div class="grid2">
      <label>Cargo${list.length > 1 ? `<select id="vcg">${list.map(t => `<option value="${t.id}" ${t.id === R.cargo ? 'selected' : ''}>${t.name}</option>`).join('')}</select>` : `<select id="vcg" disabled><option>${list[0].name}</option></select>`}</label>
      <label>Share of capacity filled <span class="mono" id="vlv">${S.load[seg]}%</span><input id="vl" type="range" min="50" max="100" step="5" value="${S.load[seg]}" title="Applies to every ${SEGMENTS[seg].name.toLowerCase().replace(/s$/, '')} in the network"></label>
    </div>`;
}
function wireCargoForm(q, R) {
  const seg = CLASSES[R.cls].seg;
  q('#vcg').onchange = e => { R.cargo = e.target.value; runVoyage(); };
  q('#vl').oninput = e => { q('#vlv').textContent = e.target.value + '%'; };
  q('#vl').onchange = e => setLoad(seg, +e.target.value);
}
function setLoad(seg, v) { S.load[seg] = v; applyLoad(); renderVoyageForm(); onScenario(); }
function cargoRowsHtml(a, b, CG) {
  const ia = CG.invDay * a.days, ib = CG.invDay * b.days, ta = a.total + ia, tb = b.total + ib;
  const d = (x, y, f) => { const v = y - x; return `<td class="${v > 0.5 ? 'up' : v < -0.5 ? 'dn' : ''}">${Math.abs(v) < 0.5 ? '–' : f(v)}</td>`; };
  return `<tr><td>Cargo on board (t)</td><td>${fmtN(CG.t)}</td><td>${fmtN(CG.t)}</td><td>–</td></tr>
      <tr><td>Cargo time (inventory at ${PRICE.carry}%/yr)</td><td>${money(ia)}</td><td>${money(ib)}</td>${d(ia, ib, v => money(v, true))}</tr>
      <tr class="total"><td>Delivered cost, ship + cargo</td><td>${money(ta)}</td><td>${money(tb)}</td>${d(ta, tb, v => money(v, true))}</tr>
      <tr><td>Per tonne, ship + cargo</td><td>$${fmt1(ta / CG.t)}</td><td>$${fmt1(tb / CG.t)}</td>${d(ta / CG.t * 100, tb / CG.t * 100, v => sgn(v / 100, x => '$' + fmt1(x)))}</tr>`;
}

function renderVoyageForm() {
  const R = S.route;
  paneV.innerHTML = `
    <div><p class="eyebrow">Voyage planner</p><h2>Price one voyage, then break the network</h2>
      <p class="lede">Pick a port pair and a ship. The cheapest feasible route is found on a 6,500-node sea-lane network. Close a chokepoint on the map and the route, days and cost update.</p></div>
    <div class="grid2">
      <label>Origin<select id="vo">${portOptions(R.o)}</select></label>
      <label>Destination<select id="vd">${portOptions(R.d)}</select></label>
    </div>
    <div class="stack">
      <label>Vessel<select id="vc">${Object.entries(CLASSES).map(([k, c]) => `<option value="${k}" ${k === R.cls ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
      <label>Route via<select id="vv"><option value="auto" ${R.via === 'auto' ? 'selected' : ''}>Cheapest available (sea, pipeline or rail)</option><option value="sea" ${R.via === 'sea' ? 'selected' : ''}>Sea only</option><optgroup label="Through a pipeline or rail line">${BYPASSES.map(b => `<option value="${b.id}" ${R.via === b.id ? 'selected' : ''}>${b.name} (${b.mode})</option>`).join('')}</optgroup></select></label>
      <div class="grid2">
        <label>Speed <span class="mono" id="vsv">${R.speed} kn</span><input id="vs" type="range" min="8" max="22" step="0.5" value="${R.speed}"></label>
        <label>Bunker price (USD/t)<input id="vb" type="number" min="100" max="2000" step="10" value="${S.bunker}"></label>
      </div>
      ${cargoFormHtml(R)}
      <label>Route chosen by lowest<div class="radio" role="group" id="vobj" style="grid-template-columns:repeat(4,1fr)">${[['cost','Ship cost'],['delivered','Ship + cargo'],['time','Time'],['distance','Distance']].map(([o, l]) => `<button data-o="${o}" aria-pressed="${R.objective === o}" title="${OBJ_TIP[o]}">${l}</button>`).join('')}</div></label>
    </div>
    <div id="vout"></div>`;
  const q = s => paneV.querySelector(s);
  const freeVia = () => { R.block = []; if (R.via !== 'auto' && R.via !== 'sea') { R.via = 'auto'; q('#vv').value = 'auto'; } };   // a forced line rarely fits a new port pair
  q('#vo').onchange = e => { R.o = e.target.value; freeVia(); drawMarkers(); runVoyage(); };
  q('#vd').onchange = e => { R.d = e.target.value; freeVia(); drawMarkers(); runVoyage(); };
  q('#vc').onchange = e => { R.cls = e.target.value; R.speed = CLASSES[R.cls].speed; R.cargo = null; R.block = []; renderVoyageForm(); runVoyage(); };
  wireCargoForm(q, R);
  q('#vv').onchange = e => { R.via = e.target.value; R.block = []; runVoyage(); };
  q('#vs').oninput = e => { R.speed = +e.target.value; q('#vsv').textContent = R.speed + ' kn'; runVoyage(); };
  q('#vb').onchange = e => { S.bunker = Math.min(2000, Math.max(100, +e.target.value || 600)); onScenario(); };
  q('#vobj').querySelectorAll('button').forEach(b => b.onclick = () => { R.objective = b.dataset.o; q('#vobj').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); runVoyage(); });
}
function corridors(o, d, cls, scen, delay, objective, speed, mult, bpLoad) {
  const out = []; const seen = new Set();
  const first = bestRoute(o, d, cls, scen, delay, objective, speed, new Set(), mult, bpLoad); if (!first.route) return out;
  const queue = [{r:first, block:[]}];
  while (queue.length && out.length < 3) {
    const {r, block} = queue.shift(); const name = corridorName(r.m.gates, r.m.bypasses); if (seen.has(name)) continue; seen.add(name); out.push({...r, name, block});
    const keys = r.m.gates.filter(g => ['suez','panama','cape','horn','malacca','babm'].includes(g)); for (const id of r.m.bypasses) keys.push('bp:' + id);
    for (const g of keys) { const nb = [...block, g]; const r2 = bestRoute(o, d, cls, scen, delay, objective, speed, new Set(nb), mult, bpLoad); if (r2.route) queue.push({r:r2, block:nb}); }
  }
  return out;
}
function runVoyage() {
  if (!NET) return;
  const R = S.route, out = paneV.querySelector('#vout'); if (!out) return;
  if (R.o === R.d) { ROUTE = null; drawRoute(); out.innerHTML = `<div class="empty">Origin and destination are the same port. Pick a different destination.</div>`; return; }
  const zero = new Float64Array(NG); const c = CLASSES[R.cls]; const mult = NET.mult[c.seg] || 1; const CG = setCargoCost(R);
  const fb = BP[R.via] || null, seaOnly = R.via === 'sea';
  const noBp = new Set(BYPASSES.map(b => 'bp:' + b.id));
  const base = bestRoute(R.o, R.d, R.cls, OPEN_SCEN, BASE.delay, R.objective, R.speed, seaOnly ? noBp : new Set(), 1, BASE.bpMt);
  if (fb && fb.cargo !== c.cargo && !isPureBp(fb, R.o, R.d)) {
    ROUTE = {o:R.o, d:R.d, base, main:null}; drawRoute();
    const alt = fb.cargo === 'crude' ? 'vlcc' : 'neo';
    out.innerHTML = `<div class="headline"><div class="big">Wrong cargo for this line</div><p>The ${fb.name} carries ${fb.cargo === 'crude' ? 'crude oil' : 'containers'}, and a ${c.short} would have to load or unload there. Switch to a ${fb.cargo === 'crude' ? 'crude tanker' : 'container ship'}, or pick its two terminals as origin and destination to price the ${fb.mode} on its own.</p>
      <div class="via"><button class="btn primary" id="vswap">Switch to ${CLASSES[alt].name}</button></div></div>${overlandHtml(c, mult, null)}`;
    out.querySelector('#vswap').onclick = () => { R.cls = alt; R.speed = CLASSES[alt].speed; renderVoyageForm(); runVoyage(); };
    wireOverland(out); return;
  }
  const pinB = (R.block || []).filter(g => g.startsWith('bp:') ? BP[g.slice(3)] : GATES[g]), pinned = !fb && pinB.length > 0;
  const main = bestRoute(R.o, R.d, R.cls, curScen(), NET.delay, R.objective, R.speed, new Set([...(seaOnly ? noBp : []), ...pinB]), mult, NET.bpMt, fb ? fb.id : null);
  ROUTE = {o:R.o, d:R.d, base, main}; drawRoute();
  if (fb && !main.route) { out.innerHTML = `<div class="headline"><div class="big bad">No route through it</div><p>${esc(PORT[R.o].name)} to ${esc(PORT[R.d].name)} cannot be routed through the ${fb.name}. It runs ${[...new Set(fb.from.map(id => PORT[id].name))].join(', ')} to ${[...new Set(fb.to.map(id => PORT[id].name))].join(', ')}${fb.bidir ? ' (both ways)' : ''}${fb.originOnly || fb.destOnly ? ', and cargo has to start or end at its terminals' : ''}, so either it does not lie between these ports or the sea legs to it are cut off.</p></div>${overlandHtml(c, mult, null)}`; wireOverland(out); return; }
  const inland = [R.o, R.d].find(p => PORT[p].noSea);
  if (!base.route && inland) { const lb = BYPASSES.find(b => b.from.includes(inland) || b.to.includes(inland)); out.innerHTML = `<div class="headline"><div class="big bad">No route</div><p>${esc(PORT[inland].name)} has no berth for ships. Its cargo leaves by the ${lb ? lb.name : 'pipeline'}, which carries ${lb && lb.cargo === 'crude' ? 'crude oil' : 'one cargo'}. Pick a crude tanker (VLCC, Suezmax or Aframax) and it will be routed through the pipeline and on by sea.</p></div>`; return; }
  if (!base.route) { out.innerHTML = `<div class="headline"><div class="big bad">No route</div><p>A ${c.short} cannot sail from ${esc(PORT[R.o].name)} to ${esc(PORT[R.d].name)} even with every chokepoint open. Size limits block: ${c.banned.map(gateName).join(', ') || 'none'}.</p></div>`; return; }
  if (!main.route) { const blockers = base.m.gates.filter(g => S.gates[g].status === 'closed');
    out.innerHTML = `<div class="headline"><div class="big bad">Cut off</div><p>No feasible ${seaOnly ? 'sea route' : `sea route${S.bypass ? ' or bypass' : ''}`} for a ${c.short} from ${esc(PORT[R.o].name)} to ${esc(PORT[R.d].name)} with ${blockers.map(gateName).join(' and ') || 'the current closures'} closed. The usual route is ${fmtN(base.m.nm)} nm via ${base.m.gates.map(g => GATES[g].short).join(', ') || 'open water'}.</p></div>${overlandHtml(c, mult, null)}`;
    wireOverland(out); return; }
  const a = base.m, b = main.m; const same = base.key === main.key && Math.abs(b.total - a.total) < 1;
  const dnm = b.nm - a.nm, dd = b.days - a.days, dc = b.total - a.total;
  const newGates = b.gates.filter(g => !a.gates.includes(g));
  const viaTxt = m => m.bypass ? `${corridorName(m.gates, m.bypasses)}` : (m.gates.length ? 'via ' + m.gates.map(g => GATES[g].short).join(', ') : 'through open water');
  const fullNow = b.bypasses.some(id => NET.bpMt[BP[id].idx] >= bpCap(BP[id]) * 0.999) && !same;
  const free = fb || pinned ? bestRoute(R.o, R.d, R.cls, curScen(), NET.delay, R.objective, R.speed, new Set(), mult, NET.bpMt) : null;
  const freeCmp = free && free.route && free.key !== main.key ? (() => { const dd2 = b.days - free.m.days, dc2 = b.total - free.m.total;
    return dc2 > 1 ? `<b>That is ${dd2 > 0.05 ? fmt1(dd2) + ' days and ' : ''}${money(dc2)} more than the best route in this scenario</b> (${corridorName(free.m.gates, free.m.bypasses)}, ${fmt1(free.m.days)} days, ${money(free.m.total)}), so most of the change above comes from ${fb ? 'forcing this line' : 'pinning this corridor'}, not from the closures. ` : ''; })() : '';
  const pinNote = pinned && main.route ? `<p class="note" style="margin-top:6px">Route pinned to the corridor ${corridorName(b.gates, b.bypasses).replace(/^via /, 'via ')}. ${freeCmp}<button class="btn" id="vauto" style="height:26px">Back to cheapest</button></p>` : '';
  const forcedNote = fb ? `<p class="note" style="margin-top:6px">Route fixed through the ${fb.name}. ${freeCmp}${fullNow ? '<b>It is full in this scenario</b>, so this cargo would have to displace other shippers or wait. ' : ''}${fb.cargo !== c.cargo ? `Priced as a ${fb.cargo === 'crude' ? 'crude' : 'container'} shipment the size of one ${c.short} load. ` : ''}<button class="btn" id="vauto" style="height:26px">Back to cheapest</button></p>` : '';
  // Knock-on effects: the route is unchanged but the network around it is not.
  const knock = [];
  if (base.key === main.key && !same) {
    for (const g of [...new Set(b.gates)]) { const i = GI[g], q0 = BASE.delay[i], q1 = NET.delay[i]; if (q1 - q0 > 0.05 && S.gates[g].status !== 'delayed')
      knock.push(`the queue at the ${GATES[g].name} grows from ${fmt1(q0)} to ${fmt1(q1)} days, because ${fmtN(Math.max(0, NET.gateMt[i] - BASE.gateMt[i]))} Mt/yr of diverted cargo now squeezes through it`); }
    if (b.sur - a.sur > 1) knock.push(`risk premiums on this route add ${money(b.sur - a.sur)} per voyage (${b.gates.filter(g => S.gates[g].surcharge).map(g => GATES[g].name).join(', ')})`);
    if (mult > 1.01) knock.push(`${SEGMENTS[c.seg].name.toLowerCase()} charter at ${fmt1(mult)}× normal, because so many ships are tied up on longer routes elsewhere that every ship costs more to hire`);
  }
  const headline = base.key === main.key && !same && knock.length ? `<div class="big up">${sgn(dd, fmt1)} days · ${money(dc, true)}</div><p>Same route, but it costs more:</p><ul class="knock">${knock.map(k => `<li>${k[0].toUpperCase() + k.slice(1)}.</li>`).join('')}</ul>`
    : same ? `<div class="big">Unaffected</div><p>The usual route ${viaTxt(a)} is still the best choice under this scenario.${mult > 1.01 ? ` Charter rates are ${fmt1(mult)}× normal, so the same trip costs <b class="mono">${money(dc, true)}</b> more.` : ''}</p>`
    : `<div class="big up">${sgn(dd, fmt1)} days · ${money(dc, true)}</div><p>${b.bypass ? `Cargo moves through the <b>${b.bypasses.map(id => BP[id].name).join('</b> and the <b>')}</b>${b.legs.some(l => l.type === 'sea' && l.cls !== R.cls) ? `, switching to a ${[...new Set(b.legs.filter(l => l.type === 'sea' && l.cls !== R.cls).map(l => CLASSES[l.cls].short))].join(' and ')} where the ${CLASSES[R.cls].short} can't go (see the itinerary)` : ''}. ` : ''}${b.nm < 1 ? 'No ship is needed: the whole trip goes overland' : Math.abs(dnm) > 1 ? `Sea distance ${dnm > 0 ? 'grows' : 'shrinks'} by <b class="mono">${fmtN(Math.abs(dnm))}</b> nm (${sgn(pct(b.nm, a.nm), fmt1)}%)` : 'Sea distance barely changes; delays, fees and charter rates drive the cost'}. Per tonne of cargo that is <b class="mono">${sgn((b.total - a.total) / CG.t, x => '$' + fmt1(x))}</b>.</p>`;
  const rows = [['Sea distance (nm)', a.nm, b.nm, fmtN], ['Days at sea', a.seaDays, b.seaDays, fmt1], ['Waiting / queue days', a.delayDays, b.delayDays, fmt1]];
  if (a.bypass || b.bypass) rows.push(['Pipeline / rail days', a.bpDays, b.bpDays, fmt1]);
  rows.push(['Fuel burned (t)', a.fuelT, b.fuelT, fmtN], ['Fuel cost', a.fuelCost, b.fuelCost, x => money(x)], ['Ship time (charter)', a.charterCost, b.charterCost, x => money(x)], ['Canal tolls', a.tolls, b.tolls, x => money(x)], ['Risk premiums', a.sur, b.sur, x => money(x)]);
  if (a.bypass || b.bypass) rows.push(['Pipeline / rail tariff', a.bpCost, b.bpCost, x => money(x)]);
  const cor = corridors(R.o, R.d, R.cls, curScen(), NET.delay, R.objective, R.speed, mult, NET.bpMt);
  const tag = g => `<span class="tag ${S.gates[g].status === 'delayed' ? 'delayed' : newGates.includes(g) && !same ? 'new' : ''}">${GATES[g].short}</span>`;
  out.innerHTML = `
    <div class="headline">${headline}
      <div class="via">${b.gates.map(tag).join('') || (b.bypass ? '' : '<span class="tag">Open water</span>')}${b.bypasses.map(id => `<span class="tag bp">${BP[id].short}</span>`).join('')}</div>${forcedNote}${pinNote}</div>
    ${b.multi ? itineraryHtml(b, R.cls) : ''}
    <div class="tblwrap"><table class="tbl"><thead><tr><th>One way, laden</th><th>Normal</th><th>Scenario</th><th>Change</th></tr></thead><tbody>
      ${rows.map(([l, x, y, f]) => `<tr><td>${l}</td><td>${f(x)}</td><td>${f(y)}</td><td class="${y - x > 0.5 ? 'up' : y - x < -0.5 ? 'dn' : ''}">${Math.abs(y - x) < 0.05 ? '–' : (y > x ? '+' : '−') + f(Math.abs(y - x)).replace('−', '')}</td></tr>`).join('')}
      <tr class="total"><td>Voyage cost</td><td>${money(a.total)}</td><td>${money(b.total)}</td><td class="${dc > 1 ? 'up' : dc < -1 ? 'dn' : ''}">${Math.abs(dc) < 1 ? '–' : money(dc, true)}</td></tr>
      <tr><td>CO₂ (t)</td><td>${fmtN(a.co2)}</td><td>${fmtN(b.co2)}</td><td class="${b.co2 - a.co2 > 1 ? 'up' : ''}">${Math.abs(b.co2 - a.co2) < 1 ? '–' : sgn(b.co2 - a.co2)}</td></tr>
      ${cargoRowsHtml(a, b, CG)}
    </tbody></table></div>
    <p class="note">${c.name}: ${fmtN(CG.t)} t of ${esc(CG.type.name.toLowerCase())} (${CG.load}% filled${CG.type.f !== 1 ? `, ${CG.type.f < 1 ? 'fills the space before the weight limit' : ''}` : ''}), ${fmtN(c.charter)} USD/day normal charter${mult > 1.01 ? ` (<b>${fmt1(mult)}×</b> now: the ${SEGMENTS[c.seg].name.toLowerCase()} fleet is stretched)` : ''}, ${fmt1(fuelAt(c, R.speed))} t fuel/day at ${R.speed} kn. Closed or size-restricted passages for this class: ${c.banned.map(g => GATES[g].short).join(', ') || 'none'}.</p>
    ${cor.length ? '' : '<!--'}<div><h4>Corridors still open</h4><div class="corr">${cor.map((r, i) => { const ch = r.key === main.key; return `<button class="row cor ${ch ? 'best' : ''}" data-i="${i}" style="text-align:left;width:100%;cursor:pointer;font:inherit;color:inherit" title="${ch ? 'This is the route shown' : 'Route this voyage this way'}"><span class="sw" style="background:var(--s${i + 1})"></span><span><span class="n">${r.name}</span>${ch ? ' <span class="badge ok">chosen</span>' : ''}${i === 0 && !ch ? ' <span class="badge">cheapest</span>' : ''}</span><span class="m">${fmtN(r.m.nm)} nm · ${fmt1(r.m.days)} d · ${money(r.m.total)}</span></button>`; }).join('')}</div><p class="note">Click a corridor to route this voyage that way and compare it with the usual route.</p></div>${cor.length ? '' : '-->'}
    ${overlandHtml(c, mult, main, fb && free && free.route ? free : main)}
    ${cor.length > 1 ? `<div><h4>Break-even: voyage cost against bunker price</h4><div class="chartbox" id="bechart"></div><p class="note" id="benote"></p></div>` : ''}`;
  const va = out.querySelector('#vauto'); if (va) va.onclick = () => { R.via = 'auto'; R.block = []; renderVoyageForm(); runVoyage(); };
  out.querySelectorAll('.cor').forEach(btn => btn.onclick = () => { const r = cor[+btn.dataset.i]; R.block = r.block.slice(); if (R.via !== 'sea') R.via = 'auto'; renderVoyageForm(); runVoyage(); });
  wireOverland(out);
  out.insertAdjacentHTML('beforeend', airVoyageHtml(R, main));
  if (cor.length > 1) drawBreakEven(cor);
}
// Overland options: price every pipeline or rail line that can serve this port pair under the scenario.
// Linked lines: a line whose far end has no berth (the Caspian route ends at Sangachal) must continue on the line it feeds.
const fedBy = b => BYPASSES.filter(x => x.feeds === b.id);
function linkNote(b) {
  if (b.feeds) return `Linked to the ${BP[b.feeds].name}: cargo on this route arrives at ${PORT[b.to[0]].name}, which has no berth for ocean tankers, so it must continue on the ${BP[b.feeds].short}. The two make one route out of Kazakhstan.`;
  const f = fedBy(b); return f.length ? `Also fed by the ${f.map(x => x.name).join(' and ')}: Kazakh crude crossing the Caspian has no other way on, so the two make one route.` : '';
}
function overlandHtml(c, mult, main, best = main) {
  const R = S.route, rows = []; let hidden = 0;
  for (const b of BYPASSES) {
    const pure = isPureBp(b, R.o, R.d); if (b.cargo !== c.cargo && !pure) continue;
    const r = bestRoute(R.o, R.d, R.cls, curScen(), NET.delay, 'cost', R.speed, new Set(), mult, NET.bpMt, b.id); if (!r.route) continue;
    const bc = best && best.route ? best.m.total : Infinity, bd = best && best.route ? best.m.days : Infinity;
    // Hide detours that make no sense for this trip (well over the best cost and slower), unless it is the line in use or forced.
    if (!pure && b.id !== R.via && !(main && main.route && r.key === main.key) && isFinite(bc) && r.m.total > bc * 1.3 && r.m.days > bd + 5) { hidden++; continue; }
    const full = NET.bpMt[b.idx] >= bpCap(b) * 0.999, chosen = main && main.route && r.key === main.key;
    rows.push({b, r, pure, full, chosen, mismatch: b.cargo !== c.cargo});
  }
  if (!rows.length) return '';
  const merged = []; for (const x of rows) { const y = merged.find(z => z.r.key === x.r.key); if (y) { y.group.push(x.b); y.full = y.full || x.full; } else merged.push({...x, group:[x.b]}); }
  rows.length = 0; merged.forEach(x => { x.group.sort((p, q) => x.r.m.bypasses.indexOf(p.id) - x.r.m.bypasses.indexOf(q.id)); rows.push(x); });
  rows.sort((x, y) => x.r.m.total - y.r.m.total);
  return `<div><h4>Overland options</h4><div class="corr">${rows.map(x => { const m = x.r.m, sea = m.nm > 1 ? `${fmtN(m.nm)} nm by sea + ` : '', extra = m.bypasses.filter(id => !x.group.some(g => g.id === id));
    return `<button class="row ovl ${x.chosen ? 'best' : ''}" data-bp="${x.b.id}" style="text-align:left;width:100%;cursor:pointer;font:inherit;color:inherit"><span class="sw" style="background:var(--s3)"></span><span><span class="n">${x.group.map(g => g.name).join(' + ')}</span> ${x.group.length > 1 ? '<span class="badge re" title="These lines only work together on this trip">one route</span>' : ''}${x.chosen ? '<span class="badge ok">chosen</span>' : ''}${x.full ? '<span class="badge crit">full</span>' : ''}<br><span class="note" style="display:inline">${sea}${x.group.length > 1 ? x.group.map(g => `${g.short}: ${g.mode} ${g.days} d, ${fmtN(bpCap(g))} Mt/yr cap., ${fmtN(NET.bpMt[g.idx])} in use`).join(' + ') + '<!--' : ''}${x.b.mode} ${x.b.days} d${extra.length ? ` + ${extra.map(id => BP[id].short).join(', ')}` : ''} · ${fmtN(bpCap(x.b))} Mt/yr cap., ${fmtN(NET.bpMt[x.b.idx])} in use${x.mismatch ? ` · priced as ${x.b.cargo === 'crude' ? 'crude' : 'containers'}` : ''}${x.group.length > 1 ? '-->' : ''}${x.group.length > 1 ? `<br>${x.group[0].feeds ? `The ${x.group[0].name.replace(/ \(.*\)/, '')} ends at ${PORT[x.group[0].to[0]].name}, so cargo must carry on through the ${BP[x.group[0].feeds].short}.` : 'These lines only work together on this trip.'}` : ''}</span></span><span class="m">${fmt1(m.days)} d<br>$${fmt1(m.perT)}/t</span></button>`; }).join('')}</div>
    <p class="note">${hidden ? `${hidden} other line${hidden > 1 ? 's' : ''} hidden: more than 30% dearer and over 5 days slower than the best route. ` : ''}Click an option to route this voyage through it and compare with the usual route. Costs are per tonne delivered, including any sea legs and the ${'tariff'}.</p></div>`;
}
function wireOverland(out) { out.querySelectorAll('.ovl').forEach(btn => btn.onclick = () => { S.route.via = btn.dataset.bp; renderVoyageForm(); runVoyage(); }); }
// Leg-by-leg breakdown of a multimodal route.
// Why a leg runs on a different ship from the one picked.
function switchNotes(m, cls0) {
  const c0 = CLASSES[cls0], out = [];
  for (const l of m.legs) { if (l.type !== 'sea' || l.cls === cls0) continue;
    const c = CLASSES[l.cls], ban = [...new Set(l.gates.filter(g => c0.banned.includes(g)))];
    out.push(`<b>${esc(PORT[l.o].name)} → ${esc(PORT[l.d].name)} uses a ${c.short}.</b> ` + (ban.length
      ? `A ${c0.short} is too big for the ${ban.map(gateName).join(' and ')}, the only way through on this leg, so the cargo moves to a ${c.short}, ${c.payload < c0.payload ? `which carries ${fmtN(c.payload)} t, so it takes ${fmt1(l.trips)} trips per ${c0.short} load` : 'which fits'}.`
      : `A ${c0.short} has no feasible route on this leg in this scenario, so the cargo moves to a ${c.short}.`)); }
  return out.length ? `<div class="pw" style="border-left:3px solid var(--delayed);padding-left:8px;margin:8px 0;font-size:12.5px">${out.join('<br>')}<br><span class="note">Size limits in the model: ${['bosporus', 'suez', 'panama'].filter(g => c0.banned.includes(g)).map(gateName).join(', ') || 'none of the main canals'} ${c0.banned.length ? `${c0.banned.length > 1 ? 'are' : 'is'} closed to a laden ${c0.short}` : ''}. See the Method tab for every class.</span></div>` : '';
}
function itineraryHtml(m, cls0) {
  const nm = id => esc(PORT[id].name);
  return `<div><h4>Itinerary</h4><div class="tblwrap"><table class="tbl itin"><thead><tr><th>Leg</th><th>Mode</th><th>Distance</th><th>Days</th><th>Cost</th></tr></thead><tbody>
    ${m.legs.map((l, i) => `<tr><td>${i + 1}. ${nm(l.o)} → ${nm(l.d)}${l.type === 'sea' && l.gates.length ? `<div class="note">via ${l.gates.map(g => GATES[g].short).join(', ')}</div>` : ''}</td>
      <td style="font-family:var(--f-body);text-align:left">${l.type === 'sea' ? `<span class="mdot sea"></span>${CLASSES[l.cls].short}${l.trips > 1.05 ? `<div class="note">${fmt1(l.trips)} trips per ${CLASSES[cls0].short} load</div>` : ''}` : `<span class="mdot bp"></span>${BP[l.bp].short}<div class="note">${BP[l.bp].mode}, $${BP[l.bp].tariff}/t${BP[l.bp].feeds ? `, continues on ${BP[BP[l.bp].feeds].short}` : ''}</div>`}</td>
      <td>${l.type === 'sea' ? fmtN(l.nm) + ' nm' : '–'}</td><td>${fmt1(l.days)}</td><td>${money(l.cost)}</td></tr>`).join('')}
    <tr class="total"><td>Door to door</td><td></td><td>${fmtN(m.nm)} nm</td><td>${fmt1(m.days)}</td><td>${money(m.total)}</td></tr>
  </tbody></table></div>${switchNotes(m, cls0)}<p class="note">The ${CLASSES[cls0].short} you picked sails every sea leg it can. Where it can't, cargo moves at the terminal to the cheapest ship of the same type that fits. Costs cover one ${CLASSES[cls0].short} load, so a smaller ship makes several trips.</p></div>`;
}
function drawBreakEven(cor) {
  const box = document.getElementById('bechart'); const W = Math.max(280, box.clientWidth || 380), H = 210, m = {l:46, r:12, t:12, b:28};
  const P0 = 200, P1 = 1200; const lines = cor.map(r => { const fixed = r.m.charterCost + r.m.tolls + r.m.sur + r.m.bpCost; return {r, at:p => fixed + r.m.fuelT * p}; });
  const ys = lines.flatMap(l => [l.at(P0), l.at(P1)]); const x = d3.scaleLinear([P0, P1], [m.l, W - m.r]); const y = d3.scaleLinear([0, d3.max(ys) * 1.08], [H - m.b, m.t]).nice();
  let crosses = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) { const a = lines[i].r.m, b = lines[j].r.m; const df = a.fuelT - b.fuelT; if (Math.abs(df) < 1e-6) continue;
    const p = ((b.charterCost + b.tolls + b.sur + b.bpCost) - (a.charterCost + a.tolls + a.sur + a.bpCost)) / df; if (p > P0 && p < P1) crosses.push({p, i, j, c:lines[i].at(p)}); }
  const tick = y.ticks(4);
  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Voyage cost by bunker price for each corridor">
    ${tick.map(t => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 6}" y="${y(t) + 3.5}" text-anchor="end">${money(t)}</text>`).join('')}
    <line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>
    ${[200, 400, 600, 800, 1000, 1200].map(t => `<text x="${x(t)}" y="${H - m.b + 16}" text-anchor="middle">$${t}</text>`).join('')}
    <line x1="${x(S.bunker)}" x2="${x(S.bunker)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-2)" stroke-dasharray="3 3"/>
    ${lines.map((l, i) => `<line x1="${x(P0)}" y1="${y(l.at(P0))}" x2="${x(P1)}" y2="${y(l.at(P1))}" stroke="var(--s${i + 1})" stroke-width="2" stroke-linecap="round"/>`).join('')}
    ${crosses.map(c => `<circle cx="${x(c.p)}" cy="${y(c.c)}" r="4.5" fill="var(--raise)" stroke="var(--ink)" stroke-width="1.5"/>`).join('')}
    <rect class="hov" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>
    <line class="xh" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" visibility="hidden"/>
  </svg><div class="ctip" hidden></div>`;
  const svgEl = box.querySelector('svg'), ct = box.querySelector('.ctip'), xh = box.querySelector('.xh');
  svgEl.addEventListener('pointermove', ev => { const r = svgEl.getBoundingClientRect(); const px = (ev.clientX - r.left) * W / r.width; if (px < m.l || px > W - m.r) { ct.hidden = true; xh.setAttribute('visibility', 'hidden'); return; }
    const p = x.invert(px); xh.setAttribute('x1', px); xh.setAttribute('x2', px); xh.setAttribute('visibility', 'visible');
    ct.hidden = false; ct.innerHTML = `<b>Bunker $${fmtN(p)}/t</b><br>` + lines.map((l, i) => `<span style="color:var(--s${i + 1})">■</span> ${l.r.name}: ${money(l.at(p))}`).join('<br>');
    const left = (px / W) * r.width; ct.style.left = Math.min(left + 12, r.width - ct.offsetWidth - 4) + 'px'; ct.style.top = '8px'; });
  svgEl.addEventListener('pointerleave', () => { ct.hidden = true; xh.setAttribute('visibility', 'hidden'); });
  const note = document.getElementById('benote');
  const legend = lines.map((l, i) => `<span style="color:var(--s${i + 1})">■</span> ${l.r.name}`).join(' &nbsp; ');
  note.innerHTML = legend + '<br>' + (crosses.length ? crosses.map(c => `${lines[c.i].r.name} and ${lines[c.j].r.name} cost the same at about <b class="mono">$${fmtN(c.p)}/t</b>.`).join(' ') + ` Dashed line marks today's input of $${fmtN(S.bunker)}/t.`
    : `No break-even between $${P0} and $${P1}/t: the ranking holds across that fuel price range.`);
}

/* =========================================================================
   NETWORK TAB
   ========================================================================= */
const paneN = document.getElementById('pane-network');
function renderNetwork() {
  if (!SUM) return; const T = SUM.T; const ships = (T.vdB - T.vdA) / 365;
  const anyChange = GATE_ORDER.some(g => S.gates[g].status !== 'open' || S.gates[g].surcharge);
  const lanes = LANES.map(L => { const rows = SUM.perOD.filter(r => r.od.lane === L); let mt = 0, a = 0, b = 0, ca = 0, cb = 0, w = 0, str = 0, bp = 0;
    rows.forEach(r => { mt += r.od.mt; str += r.strandedW * r.od.mt; if (r.a && r.b) { const f = r.b.w * r.od.mt; w += f; a += f * r.a.days; b += f * r.b.days; ca += f * r.a.total / CLASSES[r.od.cls].payload; cb += f * r.b.total / CLASSES[r.od.cls].payload; } });
    ODS.forEach((od, i) => { if (od.lane !== L) return; for (const x of NET.res[i].rs) if (x.m.bypass) bp += x.w * od.mt; });
    return {L, mt, da: w ? a / w : 0, db: w ? b / w : 0, cpt: w ? (cb - ca) / w : 0, str, bp}; });
  lanes.sort((x, y) => (y.str - x.str) || ((y.db - y.da) - (x.db - x.da)));
  const gates = GATE_ORDER.map(g => ({g, a:BASE.gateMt[GI[g]], b:NET.gateMt[GI[g]], q:NET.delay[GI[g]]})).sort((p, q) => Math.max(q.a, q.b) - Math.max(p.a, p.b));
  const gmax = d3.max(gates, r => Math.max(r.a, r.b)) || 1;
  const bpNow = d3.sum(NET.bpMt), bpBase = d3.sum(BASE.bpMt);
  const fleetRows = SEG_IDS.map(s => { const B = BASE.ships[s], D = NET.ships[s], F = fleetAvail(s, B); return {s, B, D, F, u: F ? D / F : 0, m: NET.mult[s] || 1, sh: NET.shortfall[s] || 0}; });
  paneN.innerHTML = `
    <div><p class="eyebrow">System view</p><h2>What the whole network pays</h2>
      <p class="lede">${ODS.length} origin–destination flows across ${LANES.length} trade lanes (${fmtN(T.mt)} Mt/yr) are routed by least generalized cost for their ship type. Closures force every affected flow onto its next-best corridor, pipeline or rail line at once, and a stretched fleet pushes charter rates up for everyone.</p></div>
    <div class="kpis">
      <div class="kpi"><div class="v ${T.tmB > T.tmA * 1.001 ? 'up' : ''}">${sgn(pct(T.tmB, T.tmA), fmt1)}%</div><div class="l">Tonne-miles (${fmtN(T.tmA / 1e12)} trillion baseline)</div></div>
      <div class="kpi"><div class="v ${ships > 0.5 ? 'up' : ''}">${sgn(ships)}</div><div class="l">Ships needed to keep volumes moving</div></div>
      <div class="kpi"><div class="v ${T.costB > T.costA ? 'up' : ''}">${money(T.costB - T.costA, true)}</div><div class="l">Shipping cost per year, incl. higher charter rates (${money(T.costA)} baseline)</div></div>
      <div class="kpi"><div class="v ${T.stranded > 0.5 ? 'bad' : ''}">${fmtN(T.stranded)} Mt</div><div class="l">Cargo with no sea route or bypass</div></div>
      <div class="kpi"><div class="v ${T.short > 0.5 ? 'bad' : ''}">${fmtN(T.short)} Mt</div><div class="l">Cargo the fleet can't lift</div></div>
      <div class="kpi"><div class="v">${fmtN(T.rerouted)} Mt</div><div class="l">Cargo rerouted onto a new corridor</div></div>
      <div class="kpi"><div class="v ${bpNow > bpBase + 0.5 ? 'up' : ''}">${fmtN(bpNow)} Mt</div><div class="l">Moving by pipeline or rail bypass</div></div>
      <div class="kpi"><div class="v ${T.co2B > T.co2A ? 'up' : ''}">${sgn((T.co2B - T.co2A) / 1e6, fmt1)} Mt</div><div class="l">CO₂ per year from extra steaming</div></div>
      ${AIR_RES ? `<div class="kpi"><div class="v ${AIR_RES.T.shift > 0.05 ? 'up' : ''}">${sgn(AIR_RES.T.shift, fmt1)} Mt</div><div class="l">Container cargo shifted to air or sea-air</div></div>` : ''}
    </div>
    ${anyChange ? '' : `<div class="empty">Every chokepoint is open, so all changes read zero. Close one on the map or pick a scenario at the top to see the network respond.</div>`}
    ${airHtml()}
    <div><h4>Fleet and charter market</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Segment</th><th>Ships normal</th><th>Ships now</th><th>Fleet</th><th>Charter</th></tr></thead><tbody>
      ${fleetRows.map(r => `<tr><td>${SEGMENTS[r.s].name} ${!S.fleet ? '' : r.sh > 0.5 ? `<span class="badge crit">${fmtN(r.sh)} Mt short</span>` : r.u > 0.97 ? '<span class="badge warn">tight</span>' : ''}<div class="bar"><i style="width:${Math.min(100, r.u * 100).toFixed(1)}%;${r.u > 1 ? 'background:var(--closed)' : r.u > 0.97 ? 'background:var(--delayed)' : ''}"></i></div></td><td>${fmtN(r.B)}</td><td class="${r.D > r.B * 1.01 ? 'up' : ''}">${fmtN(r.D)}</td><td>${fmtN(r.F)}</td><td class="${r.m > 1.01 ? 'up' : ''}">${S.fleet ? fmt1(r.m) + '×' : 'off'}</td></tr>`).join('')}
    </tbody></table></div><p class="note">Ships are vessel equivalents serving the modeled lanes. Fleet is what those lanes can draw on: normal demand plus their share of the whole market's spare ships (spare share ÷ market share). Bars show how much of the fleet is in use; charter rates climb as it fills.</p></div>
    <div><h4>Pipeline and rail bypasses</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Bypass</th><th>Capacity</th><th>Normal</th><th>Now</th></tr></thead><tbody>
      ${BYPASSES.map(b => { const n = NET.bpMt[b.idx], o = BASE.bpMt[b.idx], cp = bpCap(b); return `<tr><td>${b.name} <span class="note" style="display:inline">${b.mode}</span>${b.feeds ? ` <span class="badge re" title="${esc(linkNote(b))}">feeds ${BP[b.feeds].short}</span>` : fedBy(b).length ? ` <span class="badge re" title="${esc(linkNote(b))}">fed by ${fedBy(b).map(x => x.short).join(', ')}</span>` : ''}${!S.bypass ? '' : n > cp * 0.97 ? '<span class="badge crit">full</span>' : n > 0.5 ? '<span class="badge re">in use</span>' : ''}<div class="bar"><i style="width:${Math.min(100, n / cp * 100).toFixed(1)}%;background:var(--s3)"></i></div></td><td>${fmtN(cp)} Mt</td><td>${fmtN(o)}</td><td class="${n > o + 0.5 ? 'up' : ''}">${S.bypass ? fmtN(n) : 'off'}</td></tr>`; }).join('')}
    </tbody></table></div><p class="note">Capacity is spare throughput available to divert cargo, in Mt per year; for the Trans-Alaska, BTC and CPC pipelines it is total usable capacity, since they are the normal routes. Pipelines carry crude only; rail carries containers. Routes can chain two of these with sea legs in between and switch ships at each terminal.</p></div>
    <div><h4>Chokepoint throughput (modeled Mt/yr)</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Chokepoint</th><th>Normal</th><th>Scenario</th><th>Queue</th></tr></thead><tbody>
      ${gates.filter(r => r.a > 0.5 || r.b > 0.5).map(r => { const s = S.gates[r.g].status; return `<tr><td>${GATES[r.g].name} ${s !== 'open' ? `<span class="badge ${s === 'closed' ? 'crit' : 'warn'}">${s}</span>` : ''}<div class="bar"><i style="width:${(r.b / gmax * 100).toFixed(1)}%;${r.b > r.a * 1.1 + 2 ? 'background:var(--accent)' : ''}"></i></div></td><td>${fmtN(r.a)}</td><td class="${r.b > r.a * 1.02 + 1 ? 'up' : ''}">${s === 'closed' ? '0' : fmtN(r.b)}</td><td>${r.q > 0.05 ? fmt1(r.q) + ' d' : '–'}</td></tr>`; }).join('')}
    </tbody></table></div></div>
    <div><h4>Trade lanes</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Lane</th><th>Mt/yr</th><th>Days</th><th>$/t</th></tr></thead><tbody>
      ${lanes.map(l => { const dd = l.db - l.da; const st = l.str > 0.5 ? `<span class="badge crit">${l.str >= l.mt - 0.5 ? 'stranded' : fmtN(l.str / l.mt * 100) + '% stranded'}</span>` : ''; const bpb = l.bp > 0.5 ? `<span class="badge re">${fmtN(l.bp / l.mt * 100)}% bypass</span>` : dd > 0.3 ? `<span class="badge re">rerouted</span>` : '';
        return `<tr><td>${l.L.name} ${st}${bpb}<div class="note">${CLASSES[l.L.cls].short}</div></td><td>${fmtN(l.mt)}</td><td class="${dd > 0.3 ? 'up' : ''}">${fmt1(l.da)}${Math.abs(dd) > 0.05 ? `<br><span>${sgn(dd, fmt1)}</span>` : ''}</td><td class="${l.cpt > 0.05 ? 'up' : ''}">${Math.abs(l.cpt) > 0.05 ? sgn(l.cpt, fmt1) : '–'}</td></tr>`; }).join('')}
    </tbody></table></div><p class="note">Days are average cargo transit one way, including any pipeline or rail leg. $/t is the change in delivered cost per tonne, including higher charter rates.</p></div>
    <div><h4>Model settings</h4>
      <div class="toggle"><span>Fleet limits and charter rates<small>Ships tied up on longer routes push charter rates up; demand beyond the fleet goes unlifted</small></span><input type="checkbox" id="nf" ${S.fleet ? 'checked' : ''}></div>
      ${SEG_IDS.map(s => `<div class="toggle"><span>Spare ships, ${SEGMENTS[s].name.toLowerCase()}<small>Idle ships across the whole market, as a share of its normal demand</small></span><span class="mono"><input data-slack="${s}" id="ns-${s}" type="range" min="0" max="30" step="1" value="${S.slack[s]}" style="width:110px;vertical-align:middle"> <span id="nsv-${s}">${S.slack[s]}%</span></span></div>`).join('')}
      ${SEG_IDS.map(s => `<div class="toggle"><span>Share filled, ${SEGMENTS[s].name.toLowerCase()}<small>How full each laden voyage sails. Below 100%, more voyages and ships carry the same tonnes and every tonne costs more</small></span><span class="mono"><input data-load="${s}" type="range" min="50" max="100" step="5" value="${S.load[s]}" style="width:110px;vertical-align:middle"> <span id="nlv-${s}">${S.load[s]}%</span></span></div>`).join('')}
      ${SEG_IDS.map(s => `<div class="toggle"><span>Market share of modeled lanes, ${SEGMENTS[s].name.toLowerCase()}<small>The modeled lanes' share of all ${SEGMENTS[s].name.toLowerCase()} demand. Lower means a deeper market that absorbs a shock better</small></span><span class="mono"><input data-depth="${s}" type="range" min="10" max="100" step="5" value="${S.depth[s]}" style="width:110px;vertical-align:middle"> <span id="ndv-${s}">${S.depth[s]}%</span></span></div>`).join('')}
      <div class="toggle"><span>Pipeline and rail bypasses<small>Saudi East-West, Habshan to Fujairah, SUMED, US land bridge, China Europe rail. Caspian tanker route to Baku. The Trans-Alaska, BTC and CPC pipelines stay on: they are the normal routes for North Slope, Azerbaijani and Kazakh crude</small></span><input type="checkbox" id="nbp" ${S.bypass ? 'checked' : ''}></div>
      <div class="toggle"><span>Bypass capacity<small>Scales the spare capacity of every bypass</small></span><span class="mono"><input id="nbs" type="range" min="25" max="200" step="25" value="${S.bpScale}" style="width:110px;vertical-align:middle"> <span id="nbsv">${S.bpScale}%</span></span></div>
      <div class="toggle"><span>Congestion at chokepoints<small>Diverted traffic queues when a canal runs above capacity (MSA equilibrium, 10 iterations)</small></span><input type="checkbox" id="nc" ${S.congestion ? 'checked' : ''}></div>
      <div class="toggle"><span>Spare capacity, Suez and Bosporus<small>Headroom above modeled baseline traffic</small></span><span class="mono"><input id="nh" type="range" min="0" max="100" step="5" value="${S.headroom}" style="width:110px;vertical-align:middle"> <span id="nhv">${S.headroom}%</span></span></div>
      <div class="toggle"><span>Spare capacity, Panama Canal<small>Lock capacity is tight even in normal years</small></span><span class="mono"><input id="np" type="range" min="0" max="100" step="5" value="${S.panamaHeadroom}" style="width:110px;vertical-align:middle"> <span id="npv">${S.panamaHeadroom}%</span></span></div>
      ${airSettingsHtml()}
      <div class="toggle"><span>Arctic routes (summer season)<small>Allow the Northern Sea Route and Northwest Passage</small></span><input type="checkbox" id="na" ${S.arctic ? 'checked' : ''}></div>
      <div class="toggle"><span>Bunker price (USD/t)</span><input id="nb" type="number" min="100" max="2000" step="10" value="${S.bunker}" style="width:90px;height:30px;border:1px solid var(--line);border-radius:4px;background:var(--raise);padding:0 8px;font-family:var(--f-mono)"></div>
    </div>`;
  const q = s => paneN.querySelector(s);
  q('#nf').onchange = e => { S.fleet = e.target.checked; onScenario(); };
  q('#nbp').onchange = e => { S.bypass = e.target.checked; onScenario(); };
  paneN.querySelectorAll('[data-depth]').forEach(el => { const s = el.dataset.depth; el.oninput = () => { q('#ndv-' + s).textContent = el.value + '%'; }; el.onchange = () => { S.depth[s] = +el.value; onScenario(); }; });
  paneN.querySelectorAll('[data-load]').forEach(el => { const s = el.dataset.load; el.oninput = () => { q('#nlv-' + s).textContent = el.value + '%'; }; el.onchange = () => setLoad(s, +el.value); });
  paneN.querySelectorAll('[data-slack]').forEach(el => { const s = el.dataset.slack; el.oninput = () => { q('#nsv-' + s).textContent = el.value + '%'; }; el.onchange = () => { S.slack[s] = +el.value; onScenario(); }; });
  q('#nbs').oninput = e => { q('#nbsv').textContent = e.target.value + '%'; }; q('#nbs').onchange = e => { S.bpScale = +e.target.value; onScenario(); };
  q('#nc').onchange = e => { S.congestion = e.target.checked; onScenario(); };
  q('#na').onchange = e => { S.arctic = e.target.checked; onScenario(); };
  q('#nh').oninput = e => { q('#nhv').textContent = e.target.value + '%'; }; q('#nh').onchange = e => { S.headroom = +e.target.value; onScenario(); };
  q('#np').oninput = e => { q('#npv').textContent = e.target.value + '%'; }; q('#np').onchange = e => { S.panamaHeadroom = +e.target.value; onScenario(); };
  q('#nb').onchange = e => { S.bunker = Math.min(2000, Math.max(100, +e.target.value || 600)); renderVoyageForm(); onScenario(); };
  bindAirSettings(paneN);
}

/* =========================================================================
   STRESS TEST
   ========================================================================= */
const paneS = document.getElementById('pane-stress');
let STRESS = null, PAIRS = null, STRESS_KEY = '', PAIR_KEY = '', STRESS_MODE = 'single', PAIR_METRIC = 'cost', STRESS_RUNNING = false;
const settingsKey = () => `${S.bunker}|${S.arctic}|${S.congestion}|${S.headroom}|${S.panamaHeadroom}|${S.fleet}|${S.bypass}|${S.bpScale}|${JSON.stringify(S.slack)}`;
const closeOnly = ids => ({gates: Object.fromEntries(GATE_ORDER.map(k => [k, {status: ids.includes(k) ? 'closed' : 'open', delay:0, surcharge:0}]))});
function renderStress() {
  const stale = (STRESS && STRESS_KEY !== settingsKey()) || (PAIRS && PAIR_KEY !== settingsKey());
  paneS.innerHTML = `
    <div><p class="eyebrow">Vulnerability ranking</p><h2>Which closure hurts most?</h2>
      <p class="lede">Each test closes chokepoints against an otherwise open network and re-optimizes every flow, with your current fleet, bypass and congestion settings. Closures that strand cargo rank first, then the rest by added annual shipping cost.</p></div>
    <div class="radio" id="smode" style="grid-template-columns:1fr 1fr">${[['single','One at a time (14)'],['pairs','Every pair (91)']].map(([v, l]) => `<button data-m="${v}" aria-pressed="${STRESS_MODE === v}">${l}</button>`).join('')}</div>
    <div><button class="btn primary" id="srun" ${STRESS_RUNNING ? 'disabled' : ''}>${(STRESS_MODE === 'single' ? STRESS : PAIRS) ? 'Run again' : STRESS_MODE === 'single' ? 'Run single closures' : 'Run all pairs'}</button> <span class="progress" id="sprog"></span></div>
    ${stale ? '<div class="empty">Settings changed since the last run. Run again to update these results.</div>' : ''}
    <div id="sout"></div>`;
  paneS.querySelectorAll('#smode button').forEach(b => b.onclick = () => { STRESS_MODE = b.dataset.m; renderStress(); });
  paneS.querySelector('#srun').onclick = () => STRESS_MODE === 'single' ? runStress() : runPairs();
  const out = paneS.querySelector('#sout');
  if (STRESS_MODE === 'single') { if (STRESS) drawStress(); else out.innerHTML = '<div class="empty">Runs 14 full network assignments in your browser, a few seconds in total.</div>'; }
  else { if (PAIRS) drawPairs(); else out.innerHTML = '<div class="empty">Closes every pair of chokepoints, 91 combinations plus the 14 singles, and shows where two closures compound. Takes about a minute; you can keep using the map while it runs.</div>'; }
}
function runBatch(list, iters, label, done) {
  STRESS_RUNNING = true; const t0 = performance.now();
  const upd = i => { const prog = paneS.querySelector('#sprog'), btn = paneS.querySelector('#srun'); if (btn) btn.disabled = true; if (!prog || i >= list.length) return;
    const el = (performance.now() - t0) / 1000, eta = i ? el / i * (list.length - i) : 0;
    prog.textContent = `${label(list[i])} (${i + 1}/${list.length}${i > 2 ? `, about ${Math.ceil(eta)} s left` : ''})`; };
  upd(0);
  engineCall({type:'batch', settings:engineSettings(), list, iters}, m => upd(m.i), 'batch')
    .then(r => { STRESS_RUNNING = false; done(r.out); })
    .catch(e => { STRESS_RUNNING = false; const prog = paneS.querySelector('#sprog'); if (prog) prog.textContent = 'The stress test failed: ' + e.message; const btn = paneS.querySelector('#srun'); if (btn) btn.disabled = false; });
}
function runStress() {
  runBatch(GATE_ORDER.map(g => [g]), 10, ids => `Closing ${GATES[ids[0]].name}…`, out => { STRESS = out.map(r => ({...r, g:r.ids[0]})); STRESS_KEY = settingsKey(); renderStress(); });
}
function runPairs() {
  const list = GATE_ORDER.map(g => [g]); for (let i = 0; i < GATE_ORDER.length; i++) for (let j = i + 1; j < GATE_ORDER.length; j++) list.push([GATE_ORDER[i], GATE_ORDER[j]]);
  runBatch(list, 6, ids => `Closing ${ids.map(g => GATES[g].short).join(' + ')}…`, out => {
    const single = {}; out.filter(r => r.ids.length === 1).forEach(r => single[r.ids[0]] = r);
    PAIRS = {single, pairs: out.filter(r => r.ids.length === 2).map(r => { const a = single[r.ids[0]], b = single[r.ids[1]];
      return {...r, sumCost: a.cost + b.cost, inter: r.cost - a.cost - b.cost, newStrand: r.stranded - a.stranded - b.stranded}; })};
    PAIR_KEY = settingsKey(); renderStress(); });
}
const sevKey = d => [d.stranded > 0.5 ? 1 : 0, d.stranded, d.cost];
const bySev = (a, b) => { const x = sevKey(a), y = sevKey(b); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]); };
function drawStress() {
  const box = paneS.querySelector('#sout'); const data = [...STRESS].sort(bySev);
  const W = Math.max(300, box.clientWidth || 400), rowH = 30, m = {l:120, r:110, t:6, b:24}, H = m.t + m.b + rowH * data.length;
  const x = d3.scaleLinear([0, d3.max(data, d => Math.max(d.cost, 0)) || 1], [m.l, W - m.r]).nice();
  box.innerHTML = `<div class="chartbox"><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Added annual shipping cost by chokepoint closure">
    ${x.ticks(4).map(t => `<line class="gridl" x1="${x(t)}" x2="${x(t)}" y1="${m.t}" y2="${H - m.b}"/><text x="${x(t)}" y="${H - 8}" text-anchor="middle">${money(t)}</text>`).join('')}
    ${data.map((d, i) => { const y0 = m.t + i * rowH; const w = Math.max(0, x(Math.max(d.cost, 0)) - m.l);
      return `<g class="srow" data-i="${i}"><rect x="0" y="${y0}" width="${W}" height="${rowH}" fill="transparent"/>
        <text class="lbl" x="${m.l - 8}" y="${y0 + rowH / 2 + 4}" text-anchor="end">${GATES[d.g].name}</text>
        <rect x="${m.l}" y="${y0 + 7}" width="${Math.max(w, 1.5)}" height="${rowH - 14}" rx="3" fill="var(--flow)"/>
        <text x="${m.l + w + 6}" y="${y0 + rowH / 2 + 4}" ${d.stranded > 0.5 ? 'style="fill:var(--closed)"' : ''}>${d.stranded > 0.5 ? '⚠ ' + fmtN(d.stranded) + ' Mt stranded' : money(d.cost)}</text></g>`; }).join('')}
  </svg><div class="ctip" hidden></div></div>
  <div class="tblwrap"><table class="tbl"><thead><tr><th>Closed</th><th>Cost/yr</th><th>Ships</th><th>T-miles</th><th>Stranded</th></tr></thead><tbody>
    ${data.map(d => `<tr><td>${GATES[d.g].short}</td><td>${money(d.cost, true)}</td><td>${sgn(d.ships)}</td><td>${sgn(d.tm, fmt1)}%</td><td class="${d.stranded > 0.5 ? 'up' : ''}">${d.stranded > 0.5 ? fmtN(d.stranded) + ' Mt' : '–'}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="note">Stranded cargo has no maritime or bypass alternative (for example Kuwaiti and Iraqi exports behind Hormuz, or Qatari LNG). Those closures are listed first: their cost is not in the bar, because no amount of extra steaming delivers the cargo.</p>`;
  const svgEl = box.querySelector('svg'), ct = box.querySelector('.ctip');
  svgEl.querySelectorAll('.srow').forEach(r => { r.addEventListener('pointerenter', () => { const d = data[+r.dataset.i];
      ct.hidden = false; ct.innerHTML = `<b>${GATES[d.g].name} closed</b><br>Added cost ${money(d.cost, true)}/yr · ${sgn(d.ships)} ships<br>Tonne-miles ${sgn(d.tm, fmt1)}%${d.stranded > 0.5 ? `<br>Stranded ${fmtN(d.stranded)} Mt/yr` : ''}${d.short > 0.5 ? `<br>Fleet can't lift ${fmtN(d.short)} Mt/yr` : ''}`;
      const rr = svgEl.getBoundingClientRect(), y = (+r.querySelector('rect').getAttribute('y') + rowH) * rr.height / H; ct.style.left = '8px'; ct.style.top = y + 'px'; });
    r.addEventListener('pointerleave', () => ct.hidden = true); });
}
function drawPairs() {
  const box = paneS.querySelector('#sout'); const {single, pairs} = PAIRS;
  const order = Object.values(single).sort(bySev).map(r => r.ids[0]); const n = order.length, idx = Object.fromEntries(order.map((g, i) => [g, i]));
  const cell = {}; pairs.forEach(p => { const [a, b] = p.ids.map(g => idx[g]); cell[Math.max(a, b) + ',' + Math.min(a, b)] = p; });
  const val = p => PAIR_METRIC === 'cost' ? p.cost : p.inter;
  const vals = pairs.map(val), vmax = d3.max(vals.map(Math.abs)) || 1, cmax = d3.max(pairs, p => p.cost) || 1;
  const W = Math.max(300, box.clientWidth || 400), lab = 74, bot = 58, cs = Math.floor((W - lab - 6) / n), H = n * cs + bot + 4;
  const fillOf = p => { if (PAIR_METRIC === 'cost') { const t = Math.sqrt(Math.max(0, p.cost) / cmax); return `color-mix(in srgb, var(--flow) ${(8 + 92 * t).toFixed(0)}%, var(--raise))`; }
    const t = Math.min(1, Math.abs(p.inter) / vmax); if (t < 0.04) return 'var(--line-2)'; return `color-mix(in srgb, ${p.inter > 0 ? 'var(--accent)' : 'var(--flow)'} ${(10 + 90 * Math.sqrt(t)).toFixed(0)}%, var(--line-2))`; };
  let cells = '';
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const p = cell[i + ',' + j]; if (!p) continue; const x = lab + j * cs, y = i * cs;
    cells += `<g class="pc" data-k="${i},${j}" tabindex="0" role="button" aria-label="${GATES[order[i]].short} and ${GATES[order[j]].short}"><rect x="${x + 1}" y="${y + 1}" width="${cs - 2}" height="${cs - 2}" rx="2" style="fill:${fillOf(p)}"/>${p.newStrand > 0.5 ? `<path d="M${x + cs - 1} ${y + 1}h-${Math.max(6, cs * 0.35)}l${Math.max(6, cs * 0.35)} ${Math.max(6, cs * 0.35)}z" style="fill:var(--closed)"/>` : ''}</g>`; }
  for (let i = 0; i < n; i++) { const r = single[order[i]], x = lab + i * cs, y = i * cs;
    cells += `<g class="pc" data-s="${i}"><rect x="${x + 1}" y="${y + 1}" width="${cs - 2}" height="${cs - 2}" rx="2" style="fill:var(--raise);stroke:var(--line)"/>${r.stranded > 0.5 ? `<path d="M${x + cs - 1} ${y + 1}h-${Math.max(6, cs * 0.35)}l${Math.max(6, cs * 0.35)} ${Math.max(6, cs * 0.35)}z" style="fill:var(--closed)"/>` : ''}</g>`; }
  const labels = order.map((g, i) => `<text class="lbl" x="${lab - 6}" y="${i * cs + cs / 2 + 4}" text-anchor="end">${GATES[g].short}</text><text class="lbl" transform="translate(${lab + i * cs + cs / 2 + 4},${n * cs + 8}) rotate(-55)" text-anchor="end">${GATES[g].short}</text>`).join('');
  const strandPairs = pairs.filter(p => p.newStrand > 0.5).sort((a, b) => b.newStrand - a.newStrand).slice(0, 6);
  const top = pairs.filter(p => p.newStrand <= 0.5).sort((a, b) => b.inter - a.inter).slice(0, 6);
  const legend = PAIR_METRIC === 'cost'
    ? `<span class="lg"><i style="background:color-mix(in srgb, var(--flow) 12%, var(--raise))"></i>lower</span><span class="lg"><i style="background:var(--flow)"></i>higher added cost (max ${money(cmax)})</span>`
    : `<span class="lg"><i style="background:var(--flow)"></i>overlap: together costs less than the two alone</span><span class="lg"><i style="background:var(--line-2)"></i>additive</span><span class="lg"><i style="background:var(--accent)"></i>compounding</span>`;
  box.innerHTML = `
    <div class="radio" id="pmet" style="grid-template-columns:1fr 1fr">${[['cost','Added cost'],['inter','Interaction']].map(([v, l]) => `<button data-v="${v}" aria-pressed="${PAIR_METRIC === v}">${l}</button>`).join('')}</div>
    <div class="chartbox"><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pairwise chokepoint closure matrix">${cells}${labels}</svg><div class="ctip" hidden></div></div>
    <div class="pleg">${legend}<span class="lg"><i style="background:var(--closed)"></i>strands cargo (on a pair: cargo neither closure strands alone)</span></div>
    <p class="note">Each cell closes the row and column chokepoints together; the diagonal is a single closure. Interaction is the pair's added cost minus the two single closures added together. Hover a cell for details; click to load that pair onto the map.</p>
    ${strandPairs.length ? `<div><h4>Pairs that trap cargo</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Closed together</th><th>Newly stranded</th><th>Total stranded</th></tr></thead><tbody>
      ${strandPairs.map(p => `<tr class="prow" data-ids="${p.ids.join(',')}" style="cursor:pointer"><td>${p.ids.map(g => GATES[g].short).join(' + ')}</td><td class="up">${fmtN(p.newStrand)} Mt</td><td>${fmtN(p.stranded)} Mt</td></tr>`).join('')}
    </tbody></table></div><p class="note">Cargo that either closure alone would reroute but the pair leaves with no way out, such as Black Sea exports when both exits from the Mediterranean close. Their cost interaction is not comparable, because trapped cargo drops out of the cost.</p></div>` : ''}
    <div><h4>Pairs that compound cost</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Closed together</th><th>Together</th><th>Sum alone</th><th>Interaction</th></tr></thead><tbody>
      ${top.map(p => `<tr class="prow" data-ids="${p.ids.join(',')}" style="cursor:pointer"><td>${p.ids.map(g => GATES[g].short).join(' + ')}</td><td>${money(p.cost)}</td><td>${money(p.sumCost)}</td><td class="${p.inter > 0 ? 'up' : 'dn'}">${money(p.inter, true)}</td></tr>`).join('')}
    </tbody></table></div><p class="note">These pairs block a route and its backup at once, such as Gibraltar or Suez together with the Cape. Click any row to load it onto the map.</p></div>`;
  box.querySelectorAll('#pmet button').forEach(b => b.onclick = () => { PAIR_METRIC = b.dataset.v; drawPairs(); });
  const svgEl = box.querySelector('svg'), ct = box.querySelector('.ctip');
  const load = ids => { stopPlay(); for (const g of GATE_ORDER) S.gates[g] = {status: ids.includes(g) ? 'closed' : 'open', delay:GATES[g].delay, surcharge:0}; scenarioTouched(); onScenario(); setTab('network'); };
  svgEl.querySelectorAll('.pc').forEach(gEl => {
    const info = () => { if (gEl.dataset.s !== undefined) { const r = single[order[+gEl.dataset.s]]; return {ids:r.ids, html:`<b>${GATES[r.ids[0]].name} alone</b><br>Added cost ${money(r.cost, true)}/yr · ${sgn(r.ships)} ships${r.stranded > 0.5 ? `<br>Stranded ${fmtN(r.stranded)} Mt/yr` : ''}`}; }
      const p = cell[gEl.dataset.k]; return {ids:p.ids, html:`<b>${p.ids.map(g => GATES[g].short).join(' + ')}</b><br>Together ${money(p.cost, true)}/yr · ${sgn(p.ships)} ships<br>Alone ${money(single[p.ids[0]].cost)} + ${money(single[p.ids[1]].cost)}<br>Interaction ${money(p.inter, true)}${p.stranded > 0.5 ? `<br>Stranded ${fmtN(p.stranded)} Mt/yr` : ''}${p.short > 0.5 ? `<br>Fleet can't lift ${fmtN(p.short)} Mt/yr` : ''}`}; };
    gEl.addEventListener('pointerenter', () => { const r = svgEl.getBoundingClientRect(), bb = gEl.getBBox(); ct.hidden = false; ct.innerHTML = info().html;
      const sx = r.width / W; let left = (bb.x + bb.width) * sx + 8; if (left + ct.offsetWidth > r.width) left = bb.x * sx - ct.offsetWidth - 8; ct.style.left = Math.max(0, left) + 'px'; ct.style.top = Math.max(0, bb.y * sx - 10) + 'px'; });
    gEl.addEventListener('pointerleave', () => ct.hidden = true);
    gEl.addEventListener('click', () => load(info().ids));
    gEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); load(info().ids); } });
  });
  box.querySelectorAll('.prow').forEach(r => r.onclick = () => load(r.dataset.ids.split(',')));
}

/* =========================================================================
   EXPOSURE TAB
   ========================================================================= */
const paneX = document.getElementById('pane-exposure');
const COUNTRY = (() => { const m = {}; PORTS.forEach(p => { if (!m[p.cc]) m[p.cc] = {cc:p.cc, m49:p.m49, ports:[], region:p.region}; m[p.cc].ports.push(p.id); }); return m; })();
const CC_NAME = {CN:'China',HK:'Hong Kong',KR:'South Korea',JP:'Japan',TW:'Taiwan',SG:'Singapore',MY:'Malaysia',TH:'Thailand',VN:'Vietnam',PH:'Philippines',ID:'Indonesia',LK:'Sri Lanka',IN:'India',BD:'Bangladesh',PK:'Pakistan',AE:'United Arab Emirates',SA:'Saudi Arabia',QA:'Qatar',KW:'Kuwait',IQ:'Iraq',OM:'Oman',DJ:'Djibouti',EG:'Egypt',KE:'Kenya',ZA:'South Africa',NG:'Nigeria',AO:'Angola',MA:'Morocco',NL:'Netherlands',BE:'Belgium',DE:'Germany',GB:'United Kingdom',FR:'France',ES:'Spain',IT:'Italy',GR:'Greece',TR:'Türkiye',RO:'Romania',RU:'Russia',PL:'Poland',US:'United States',CA:'Canada',MX:'Mexico',PA:'Panama',CO:'Colombia',BR:'Brazil',AR:'Argentina',CL:'Chile',PE:'Peru',AU:'Australia',NZ:'New Zealand'};
let COMTRADE = {}; // m49 -> {status, rows, year, err}
function renderExposure() {
  if (!SUM) return;
  if (!NET) return;
  const X = S.expo, C = COUNTRY[X.cc];
  const opts = Object.values(COUNTRY).sort((a, b) => (CC_NAME[a.cc] || a.cc).localeCompare(CC_NAME[b.cc] || b.cc)).map(c => `<option value="${c.cc}" ${c.cc === X.cc ? 'selected' : ''}>${CC_NAME[c.cc] || c.cc}</option>`).join('');
  paneX.innerHTML = `
    <div><p class="eyebrow">Country exposure</p><h2>How much of a country's trade runs through each chokepoint?</h2>
      <p class="lede">Modeled flows show bulk, energy and container tonnage. UN Comtrade pulls the country's actual import value by partner and routes each partner's goods to its nearest gateway port.</p></div>
    <div class="grid2"><label>Country<select id="xc">${opts}</select></label>
      <label>Data<div class="radio" id="xm" style="grid-template-columns:1fr 1fr">${[['model','Modeled flows'],['comtrade','UN Comtrade']].map(([v, l]) => `<button data-m="${v}" aria-pressed="${X.mode === v}">${l}</button>`).join('')}</div></label></div>
    <div id="xout"></div>`;
  paneX.querySelector('#xc').onchange = e => { X.cc = e.target.value; renderExposure(); };
  paneX.querySelectorAll('#xm button').forEach(b => b.onclick = () => { X.mode = b.dataset.m; renderExposure(); });
  const out = paneX.querySelector('#xout');
  if (X.mode === 'model') exposureModel(C, out); else exposureComtrade(C, out);
}
function exposureTable(rows, unit, fmt) {
  const max = d3.max(rows, r => r.base) || 1;
  return `<div class="tblwrap"><table class="tbl"><thead><tr><th>Chokepoint</th><th>Share passing</th><th>${unit}</th></tr></thead><tbody>
    ${rows.map(r => { const s = S.gates[r.g].status; return `<tr><td>${GATES[r.g].name} ${s !== 'open' ? `<span class="badge ${s === 'closed' ? 'crit' : 'warn'}">${s}</span>` : ''}<div class="bar"><i style="width:${(r.base / max * 100).toFixed(1)}%"></i></div></td><td>${fmt1(r.share)}%</td><td>${fmt(r.base)}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}
function exposureModel(C, out) {
  const ports = new Set(C.ports); const per = {}; let tot = 0, totIn = 0, totOut = 0, strand = 0, rer = 0, addDays = 0, w = 0;
  SUM.perOD.forEach((r, i) => { const isIn = ports.has(r.od.d), isOut = ports.has(r.od.o); if (!isIn && !isOut) return;
    tot += r.od.mt; if (isIn) totIn += r.od.mt; else totOut += r.od.mt;
    for (const x of BASE.res[i].rs) for (const g of new Set(x.m.gates)) per[g] = (per[g] || 0) + x.w * r.od.mt;
    strand += r.strandedW * r.od.mt; if (r.a && r.b) { const f = r.b.w * r.od.mt; addDays += f * (r.b.days - r.a.days); w += f; if (r.b.days - r.a.days > 0.3) rer += f; } });
  if (!tot) { out.innerHTML = `<div class="empty">No modeled trade lanes start or end in ${CC_NAME[C.cc] || C.cc}. Switch to UN Comtrade to route its full import mix.</div>`; return; }
  const rows = Object.entries(per).map(([g, v]) => ({g, base:v, share:v / tot * 100})).sort((a, b) => b.base - a.base);
  const lanesHit = LANES.filter(l => l.o.some(p => ports.has(p)) || l.d.some(p => ports.has(p)));
  out.innerHTML = `
    <div class="kpis"><div class="kpi"><div class="v">${fmtN(tot)} Mt</div><div class="l">Modeled seaborne trade (${fmtN(totIn)} in, ${fmtN(totOut)} out)</div></div>
      <div class="kpi"><div class="v ${strand > 0.5 ? 'bad' : ''}">${fmtN(strand)} Mt</div><div class="l">Cut off in this scenario</div></div>
      <div class="kpi"><div class="v ${rer > 0.5 ? 'up' : ''}">${fmtN(rer)} Mt</div><div class="l">Delayed or rerouted</div></div>
      <div class="kpi"><div class="v ${addDays > 0 ? 'up' : ''}">${w ? sgn(addDays / w, fmt1) : '±0'} d</div><div class="l">Average added transit, routable cargo</div></div></div>
    <div><h4>Chokepoints on ${CC_NAME[C.cc] || C.cc}'s modeled lanes (normal routing)</h4>${rows.length ? exposureTable(rows, 'Mt/yr', fmtN) : '<div class="empty">None. These lanes run through open water.</div>'}</div>
    <p class="note">Each row is the share of ${CC_NAME[C.cc] || C.cc}'s modeled tonnage that passes that chokepoint. One voyage passes several chokepoints in a row, so shares add up to more than 100%: a row at 100% means every modeled shipment goes through it. ${lanesHit.length <= 3 ? `Only ${lanesHit.length} modeled lane${lanesHit.length > 1 ? 's' : ''} touch${lanesHit.length > 1 ? '' : 'es'} ${CC_NAME[C.cc] || C.cc}'s ports (${lanesHit.map(l => l.name).join('; ')}), so this view is narrow. ` : `${lanesHit.length} modeled lanes touch ${CC_NAME[C.cc] || C.cc}'s ports. `}Cargo landed in other countries' ports, such as German imports through Rotterdam or Antwerp, is not counted. Switch to UN Comtrade for the full import mix.</p>`;
}
// UN Comtrade does not allow direct browser requests from other sites, so the deployed site calls its own
// Cloudflare Pages Function (/api/comtrade), which fetches Comtrade server side and caches for a day.
async function comtradeGet(qs) {
  const tries = [];
  if (/^https?:$/.test(location.protocol)) tries.push('/api/comtrade?' + qs);
  tries.push('https://comtradeapi.un.org/public/v1/preview/C/A/HS?' + qs);
  let last = null;
  for (const u of tries) { try { const r = await fetch(u); if (!r.ok) { last = new Error('HTTP ' + r.status); continue; } const ct = r.headers.get('content-type') || ''; if (!ct.includes('json')) { last = new Error('no proxy'); continue; } return await r.json(); } catch (e) { last = e; } }
  throw last || new Error('unreachable');
}
// Imports by partner. Order of attempts: the country's own reported imports for recent years; if it has not
// reported recently (Russia stopped publishing in 2022), partners' reported exports to it ("mirror" data);
// finally older own reports.
const CT_OK = d => (d.partner2Code == null || +d.partner2Code === 0) && (d.motCode == null || +d.motCode === 0) && (d.customsCode == null || d.customsCode === 'C00');
async function fetchComtrade(m49) {
  const c = COMTRADE[m49]; if (c && c.status !== 'error') return;
  COMTRADE[m49] = {status:'loading'}; renderExposure();
  const plan = [...[2024, 2023, 2022].map(y => ({y, mode:'own'})), ...[2024, 2023, 2022].map(y => ({y, mode:'mirror'})), ...[2021, 2020, 2019, 2018, 2017, 2016].map(y => ({y, mode:'own'}))];
  let lastErr = null, reached = false;
  for (const step of plan) {
    COMTRADE[m49] = {status:'loading', step}; renderExposure();
    try {
      const qs = step.mode === 'own' ? `reporterCode=${m49}&period=${step.y}&flowCode=M&cmdCode=TOTAL&includeDesc=true`
        : `partnerCode=${m49}&period=${step.y}&flowCode=X&cmdCode=TOTAL&includeDesc=true`;
      const j = await comtradeGet(qs); reached = true;
      const rows = (j.data || []).filter(CT_OK).map(d => step.mode === 'own' ? {m49:+d.partnerCode, name:d.partnerDesc, v:+d.primaryValue || 0} : {m49:+d.reporterCode, name:d.reporterDesc, v:+d.primaryValue || 0})
        .filter(r => r.m49 && r.m49 !== +m49 && r.v > 0);
      if (rows.length) { const by = {}; for (const r of rows) { by[r.m49] = by[r.m49] || {m49:r.m49, name:r.name || String(r.m49), v:0}; by[r.m49].v += r.v; }
        COMTRADE[m49] = {status:'ok', year:step.y, mode:step.mode, rows:Object.values(by)}; renderExposure(); return; }
    } catch (e) { lastErr = e; }
  }
  COMTRADE[m49] = {status:'error', err: reached ? 'none' : String((lastErr && lastErr.message) || lastErr || 'unreachable')}; renderExposure();
}
function exposureComtrade(C, out) {
  const m49 = C.m49, st = COMTRADE[m49];
  if (!st) { out.innerHTML = `<div class="empty">Imports by partner come live from the UN Comtrade public API (no key needed, latest year available).<br><br><button class="btn primary" id="xload">Load ${CC_NAME[C.cc] || C.cc} imports</button></div>`; out.querySelector('#xload').onclick = () => fetchComtrade(m49); return; }
  if (st.status === 'loading') { out.innerHTML = `<div class="empty">Fetching ${CC_NAME[C.cc] || C.cc} import data from UN Comtrade${st.step ? ` (${st.step.mode === 'own' ? 'its own reports' : 'partners\' reports'}, ${st.step.y})` : ''}…</div>`; return; }
  if (st.status === 'error' && st.err === 'none') { out.innerHTML = `<div class="empty">UN Comtrade has no import data for ${CC_NAME[C.cc] || C.cc} in 2016 to 2024, either from its own reports or from what its trading partners report exporting to it. Use Modeled flows instead.<br><br><button class="btn" id="xload">Try again</button></div>`; out.querySelector('#xload').onclick = () => { delete COMTRADE[m49]; fetchComtrade(m49); }; return; }
  if (st.status === 'error') { out.innerHTML = `<div class="empty">UN Comtrade could not be reached (${esc(st.err)}). Comtrade blocks direct requests from web pages, so this view works on your Cloudflare deployment, which includes a small server-side relay for it. It does not work in the Claude preview or from a plain file. If you see this on your own site, Comtrade may be rate limiting; try again in a minute.<br><br><button class="btn" id="xload">Try again</button></div>`; out.querySelector('#xload').onclick = () => { delete COMTRADE[m49]; fetchComtrade(m49); }; return; }
  const myBloc = blocOf(m49); let total = 0, land = 0, unm = 0; const flows = [];
  for (const r of st.rows) { total += r.v; if (myBloc >= 0 && blocOf(r.m49) === myBloc) { land += r.v; continue; } const own = PORTS.filter(q => q.m49 === r.m49).map(q => q.id); const ps = own.length ? own : (PARTNER_PORT[r.m49] ? [PARTNER_PORT[r.m49]] : []);
    if (!ps.length || ps.some(id => PORT[id].cc === C.cc)) { unm += r.v; continue; } flows.push({...r, ports:ps, key:ps.join(',')}); }
  const sea = flows.reduce((s, f) => s + f.v, 0);
  // route each partner port to the reporter's best gateway, normal vs scenario (Neopanamax container as neutral carrier)
  const zero = new Float64Array(NG); const Mb = costModel('neo', OPEN_SCEN, BASE.delay), Ms = costModel('neo', curScen(), NET.delay);
  const tgt = new Set(C.ports.map(id => PORT[id].node)); const cache = {};
  const best1 = (o, M) => { const R = dijkstra(PORT[o].node, M, tgt); let bp = null, bd = Infinity, bport = null; for (const id of C.ports) { const n = PORT[id].node; if (R.dist[n] < bd) { bd = R.dist[n]; bport = id; bp = pathTo(R, n); } } return bp ? {p:bp, port:bport, d:bd, m:voyage(bp, o, bport, M)} : null; };
  // partner with several modeled ports ships from whichever is cheapest to reach this country (chosen under normal conditions)
  const best = (ports, M, pick) => { if (pick) return best1(pick, M); let b = null, from = null; for (const o of ports) { const r = best1(o, M); if (r && (!b || r.d < b.d)) { b = r; from = o; } } if (b) b.from = from; return b; };
  const per = {}; let strand = 0, rer = 0, dd = 0, w = 0;
  for (const f of flows) { if (!cache[f.key]) { const a = best(f.ports, Mb); cache[f.key] = {a, b: a ? best(null, Ms, a.from || f.ports[0]) : null}; } const {a, b} = cache[f.key];
    if (a) for (const g of new Set(a.m.gates)) per[g] = (per[g] || 0) + f.v;
    if (a && !b) strand += f.v; else if (a && b) { const d = b.m.days - a.m.days; dd += d * f.v; w += f.v; if (d > 0.3 || a.m.gates.join() !== b.m.gates.join()) rer += f.v; } }
  const rows = Object.entries(per).map(([g, v]) => ({g, base:v, share:v / (sea || 1) * 100})).sort((a, b) => b.base - a.base);
  const topP = [...flows].sort((a, b) => b.v - a.v).slice(0, 8);
  out.innerHTML = `
    <div class="kpis"><div class="kpi"><div class="v">${money(total)}</div><div class="l">Imports ${st.year}, all partners${st.mode === 'mirror' ? ', from partner reports' : ''}</div></div>
      <div class="kpi"><div class="v">${fmtN(sea / total * 100)}%</div><div class="l">Routed by sea in this model (${money(sea)})</div></div>
      <div class="kpi"><div class="v ${strand > 0 ? 'bad' : ''}">${money(strand)}</div><div class="l">Import value cut off</div></div>
      <div class="kpi"><div class="v ${rer > 0 ? 'up' : ''}">${money(rer)}</div><div class="l">Rerouted or delayed${w ? ` (${sgn(dd / w, fmt1)} d avg)` : ''}</div></div></div>
    <div><h4>Share of seaborne import value through each chokepoint</h4>${rows.length ? exposureTable(rows, 'USD', x => money(x)) : '<div class="empty">No chokepoints on these routes.</div>'}</div>
    <div><h4>Largest seaborne suppliers</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Partner</th><th>Imports</th><th>Usual route</th></tr></thead><tbody>
      ${topP.map(f => { const c = cache[f.key]; const via = c.a ? (c.a.m.gates.map(g => GATES[g].short).join(', ') || 'open water') : '–'; const cut = c.a && !c.b;
        return `<tr><td>${esc(f.name)}<div class="note">from ${esc(PORT[c.a ? c.a.from || f.ports[0] : f.ports[0]].name)}</div></td><td>${money(f.v)}</td><td style="font-family:var(--f-body);text-align:right">${cut ? '<span class="badge crit">cut off</span>' : esc(via)}</td></tr>`; }).join('')}
    </tbody></table></div></div>
    ${st.mode === 'mirror' ? `<div class="empty">${CC_NAME[C.cc] || C.cc} has not reported its own trade to UN Comtrade for 2022 to 2024${C.cc === 'RU' ? ' (Russia stopped publishing customs statistics in spring 2022)' : ''}, so these figures are mirror data: what each trading partner reports exporting to ${CC_NAME[C.cc] || C.cc}. Mirror data values goods at the exporter's border and misses partners that do not report either.</div>` : st.year < 2022 ? `<div class="empty">The latest year ${CC_NAME[C.cc] || C.cc} reported to UN Comtrade is ${st.year}, and partner reports for recent years were not available, so these figures are old.</div>` : ''}
    <p class="note">Source: UN Comtrade public preview, ${st.year} ${st.mode === 'mirror' ? 'partner exports to ' + (CC_NAME[C.cc] || C.cc) : 'imports'}, total goods. ${money(land)} from land-bloc neighbours is treated as overland and excluded; ${money(unm)} from partners without a modeled port is unmapped. Each partner ships from its modeled port that is cheapest to reach this country under normal conditions.</p>`;
}

/* =========================================================================
   METHOD TAB
   ========================================================================= */
const paneM = document.getElementById('pane-method');
function renderMethod() {
  const groups = [...new Set(LANES.map(l => l.g))];
  paneM.innerHTML = `
    <div><p class="eyebrow">Method & sources</p><h2>How the simulator works</h2></div>
    <div class="prose">
      <p><b>Network.</b> Sea lanes come from the Eurostat MARNET maritime network (via the open-source searoute project), contracted to ${fmtN(NN)} nodes and ${fmtN(NE)} edges. Each chokepoint is a cut line across its strait or canal; every lane segment crossing that line carries the passage's tolls, waits and closure. Modeled port-to-port distances land within about 2% of published sea distances (Shanghai to Rotterdam via Suez: ${fmtN(bestRoute('CNSHA','NLRTM','neo',OPEN_SCEN,new Float64Array(NG),'distance').m.nm)} nm).</p>
      <p><b>Routing.</b> Dijkstra shortest path on generalized cost: steaming days × (charter + fuel), plus canal tolls, risk premiums and waiting time. Fuel burn scales with the cube of speed. Ship size limits matter: VLCCs cannot transit Suez laden or use Panama, ULCVs exceed the Neopanamax locks, Capesizes avoid Sunda, and so on.</p>
      <p><b>Network assignment.</b> ${ODS.length} origin–destination flows are each assigned to the cheapest feasible route for their ship class, by sea or through a bypass. With congestion on, traffic at a chokepoint adds a queue of ${Q0} × (volume ÷ capacity)⁴ days, and flows re-route over 10 rounds of the method of successive averages until the split settles. Queues are modeled only where lock or convoy capacity binds: the Suez and Panama canals and the Bosporus. Capacity is modeled traffic plus a headroom setting, so it measures relative strain, not absolute canal limits.</p>
      <p><b>Fleet and charter rates.</b> Ships form four markets: container ships, crude tankers, bulk carriers and LNG carriers. Normal demand in each is the ship count the open network needs. The modeled lanes are only part of each market (40% of container demand, 20% of crude tanker, 30% of bulk and 50% of LNG by default), and the rest of the market shares its idle ships, so extra demand is measured against the whole market. When rerouting ties up more ships, the charter rate rises as ((1 − u₀) ÷ (1 − u))^${FLEET_BETA}, where u is the market's utilization and u₀ its normal level, with a ceiling of ${FLEET_MCAP}× normal. Higher rates feed back into route choice inside the same equilibrium, and cargo beyond the fleet's reach is reported as unlifted. Calibration: the Red Sea scenario lifts container charter rates about 1.5× and crude tanker rates about 1.2×, in line with the 46% jump in container time charter rates in early 2024 (Braemar) and crude tanker rates that barely moved (EIA).</p>
      <p><b>Capacity investment.</b> The Invest tab weights each disruption scenario by its chance a year × months ÷ 12. For every candidate project it re-solves every scenario with the project in place and measures the expected saving a year: shipping cost plus a loss per tonne of cargo that would otherwise be stranded or unlifted. Capex is annualized with a capital recovery factor plus 2% upkeep. The recommended portfolio is the combination with the best stand-alone net benefit inside the budget, found by checking every combination. It is then re-solved as a set, and each project's value on top of the others is reported so overlaps show.</p>
      <p><b>Bypasses.</b> Pipelines and rail lines are extra links between terminal ports. A flow can sail to the entry, cross by pipeline or rail at a per-tonne tariff, and sail on from the exit. Each bypass has a spare capacity; a steep scarcity premium (${BP_PENALTY} USD/t at full capacity, rising with the sixth power of use) rations it during the equilibrium, so loads settle near capacity rather than far above it. The premium shapes routing only and is not counted as cost.</p>
      <p><b>Pair stress test.</b> Closing two chokepoints at once can cost more than the two closures added together, when they cut a route and its backup, or less, when both sit on the same route. The interaction is the pair's added cost minus the two single-closure costs. Pairs run 6 equilibrium rounds instead of 10 to keep the 105 runs to about a minute.</p>
      <p><b>Cargo type (voyage planner).</b> For container ships and bulk carriers you can pick what is on board. The cargo sets the value tied up in transit (inventory cost at the carrying rate in the Prices tab) and how many tonnes fit: light goods such as apparel or furniture fill a container ship's space before its weight limit, and grain fills a bulk carrier's holds before its deadweight. Routing by ship plus cargo cost adds that inventory cost to every day at sea, in a queue or on a pipeline or rail leg, so valuable cargo leans toward faster routes. The network itself already splits trade by commodity, so the cargo picker only changes the single voyage.</p>
      <p><b>Air cargo.</b> Only the high-value slice of container trade can fly. On each Asia, Europe and North America corridor the model takes a contestable pool of four times normal air tonnage and splits it between sea, air and sea-air with a logit choice on generalized cost: freight plus the inventory cost of the days in transit at the cargo value setting. The split is calibrated so the open network reproduces a 25% air share (3% sea-air on Asia to Europe). When sea slows down, more of the pool flies; air rates then rise against limited spare capacity, using the same curve as charter rates, until the market settles. Sea-air ships to Dubai, Colombo or Singapore on the modeled network, pays a transfer, then flies on; a Hormuz closure cuts off Dubai's port. Stranded sea cargo can only choose air or sea-air. Each mode's cost weight is the sensitivity setting divided by that mode's normal premium over sea, so the choice turns on the extra dollars per tonne each mode costs. Check: in the Red Sea scenario Dubai sea-air rises only about 6%, far below the 71% to 161% WorldACD measured in early 2024. A ten-day detour costs a $30,000/t cargo about $100/t in inventory, small next to a $2,000/t sea-air premium, and the model prices sea freight from ship costs, so it misses the spike in container spot rates and the loss of schedule reliability. Treat the air results as a conservative floor. They become large when sea routes are actually cut.</p>
      <p><b>Annual metrics.</b> Voyages per year = tonnes ÷ (ship payload × share filled). The share filled defaults to 100% for every fleet and can be lowered per fleet in the Network tab. Each voyage is a round trip whose return leg follows the same route. Extra ships = added ship-days ÷ 365, ignoring port time. CO₂ uses 3.114 t per tonne of fuel.</p>
    </div>
    <div><h4>Calibration check</h4><div id="calib"></div></div>
    <div><h4>Trade lanes in the model</h4><p class="note">Basis: <b>S</b> sourced figure, <b>A</b> model allocation of a sourced total, <b>E</b> approximate published magnitude.</p>
      <div class="tblwrap"><table class="tbl"><thead><tr><th>Lane</th><th>Mt/yr</th><th>Ship</th><th>Basis</th></tr></thead><tbody>
      ${groups.map(g => `<tr><td colspan="4" style="padding-top:12px"><span class="eyebrow">${g}</span></td></tr>` + LANES.filter(l => l.g === g).map(l => `<tr><td>${l.name}<div class="note">${l.note}</div></td><td>${fmtN(l.mt)}</td><td style="font-family:var(--f-body)">${CLASSES[l.cls].short}</td><td>${l.basis}</td></tr>`).join('')).join('')}
      </tbody></table></div></div>
    <div><h4>Bypasses in the model</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Bypass</th><th>Spare Mt/yr</th><th>USD/t</th><th>Days</th></tr></thead><tbody>
      ${BYPASSES.map(b => `<tr><td>${b.name}<div class="note">${linkNote(b) ? `<b>${esc(linkNote(b))}</b> ` : ''}${b.mode}, ${b.cargo === 'crude' ? 'crude oil' : 'containers'}: ${b.note}</div></td><td>${fmtN(b.cap)}</td><td>${b.tariff}</td><td>${b.days}</td></tr>`).join('')}
      </tbody></table></div><p class="note">Tariffs are indicative transport costs, including the extra port call. Kuwait, Iraq and Qatar have no bypass in the model, matching the real situation.</p></div>
    <div><h4>Ship assumptions</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Class</th><th>Market</th><th>Knots</th><th>t/day</th><th>USD/day</th><th>Suez</th><th>Panama</th></tr></thead><tbody>
      ${Object.values(CLASSES).map(c => `<tr><td>${c.short}</td><td style="font-family:var(--f-body)">${SEGMENTS[c.seg].name.replace(/ ships| carriers| tankers/, '')}</td><td>${c.speed}</td><td>${c.fuelRef}</td><td>${fmtN(c.charter / 1000)}k</td><td>${c.banned.includes('suez') ? 'no' : money(c.tolls.suez || 0)}</td><td>${c.banned.includes('panama') ? 'no' : money(c.tolls.panama || 0)}</td></tr>`).join('')}
      </tbody></table></div><p class="note">Indicative values for comparison, not quotes. Tolls vary with net tonnage, load state, discounts and auction slots.</p></div>
    <div class="prose"><h4>Sources</h4><ul>
      <li><a href="https://indiaseatradenews.com/?p=109626" target="_blank" rel="noopener">Container Trade Statistics 2024 volumes</a>, via India Seatrade News: 24.1M TEU Far East to North America, 18.3M TEU Asia to Europe.</li>
      <li><a href="https://eia.gov/todayinenergy/detail.php?id=65504" target="_blank" rel="noopener">EIA, Strait of Hormuz (2025)</a>: 20 mb/d in 2024; 69% of Hormuz crude to China, India, Japan and Korea.</li>
      <li><a href="https://www.eia.gov/international/content/analysis/special_topics/World_Oil_Transit_Chokepoints/wotc.pdf" target="_blank" rel="noopener">EIA, World Oil Transit Chokepoints</a>: Malacca 23.7 mb/d, Hormuz 20.9 mb/d (2023).</li>
      <li><a href="https://transportgeography.org/contents/chapter5/intermodal-transportation-containerization/container-cargo-flows-trade-routes/" target="_blank" rel="noopener">Rodrigue, The Geography of Transport Systems</a>: transpacific container imbalance (UNCTAD data).</li>
      <li><a href="https://www.worldports.org/?p=760064" target="_blank" rel="noopener">Suez transit cost for a 20,000 TEU ship</a> and the <a href="https://www.hellenicshippingnews.com/?p=1089132" target="_blank" rel="noopener">15% large-container discount</a>; <a href="https://argusmedia.com/en/news-and-insights/latest-market-news/2641684-trump-panama-tiff-highlights-rising-transit-cost" target="_blank" rel="noopener">Panama Canal tolls and auctions (Argus)</a>.</li>
      <li><a href="https://eia.gov/todayinenergy/detail.php?id=65504" target="_blank" rel="noopener">EIA</a> on Hormuz bypass pipelines: East-West 5 mb/d, UAE line 1.8 mb/d, about 2.6 mb/d unused; <a href="https://asiatimes.com/2026/05/what-alternatives-do-gulf-states-have-to-the-strait-of-hormuz/" target="_blank" rel="noopener">Asia Times (May 2026)</a> on the 7 mb/d East-West ceiling, SUMED's 2.5 mb/d and the IEA's 3.5 to 5.5 mb/d bypass estimate.</li>
      <li><a href="https://trans.info/en/china-europe-rail-freight-394607" target="_blank" rel="noopener">Trans.info</a>: China Europe Railway Express carried 1.23M TEU in January to July 2024.</li>
      <li>Replays: <a href="https://en.wikipedia.org/wiki/2021_Suez_Canal_obstruction" target="_blank" rel="noopener">2021 Suez Canal obstruction</a>; <a href="https://www.seatrade-maritime.com/containers/panama-canal-making-drastic-cuts-to-booking-slots-as-drought-worsens" target="_blank" rel="noopener">Panama slot cuts (Seatrade Maritime)</a>; <a href="https://maritime-executive.com/article/panama-canal-continues-to-restore-capacity-after-drought" target="_blank" rel="noopener">Panama recovery (Maritime Executive)</a>; <a href="https://www.imf.org/Blogs/Articles/2024/03/07/Red-Sea-Attacks-Disrupt-Global-Trade" target="_blank" rel="noopener">IMF on Red Sea attacks</a>; <a href="https://www.financemagnates.com/trending/why-oil-is-rising-brent-tops-115-highest-price-since-2022/" target="_blank" rel="noopener">Brent in April 2026 (Finance Magnates)</a>.</li>
      <li>Prices: <a href="https://globallnghub.com/natural-gas-prices-weekly-update-jkm-ttf-and-henry-hub-7-september-2026/" target="_blank" rel="noopener">Global LNG Hub, September 2026</a>; <a href="https://www.perspectify.com/article/935590743/brent-oil-price-nears-92" target="_blank" rel="noopener">Brent near $92, August 2026</a>. Reference prices for bulk commodities and container cargo value are approximate.</li>
      <li>Air: <a href="https://www.stattimes.com/air-cargo/global-air-cargo-rates-ease-after-peak-season-freightos-data-shows-1357688" target="_blank" rel="noopener">Freightos Air Index via STAT Times, December 2025</a>: China to North America $6.26/kg, China to North Europe $3.52/kg. Sea-air check: <a href="https://www.aircargonews.net/?p=1067616" target="_blank" rel="noopener">WorldACD via Air Cargo News, February 2024</a>, Dubai sea-air to Europe +71% to +161% during the Red Sea crisis.</li>
      <li>BTC pipeline: <a href="https://report.az/en/energy/btc-oil-exports-down-11-in-july" target="_blank" rel="noopener">report.az, July 2025 exports</a> (517,000 b/d); <a href="https://www.hurriyetdailynews.com/hormuz-risks-raise-ceyhans-potential-as-global-oil-hub-225666" target="_blank" rel="noopener">Hürriyet Daily News, August 2026</a> (about 600,000 b/d flowing, about 400,000 b/d spare).</li>
      <li>Kazakh crude: <a href="https://astanatimes.com/2026/02/around-63-million-tons-of-kazakh-oil-transported-via-cpc-pipeline-in-2025/" target="_blank" rel="noopener">Astana Times, February 2026</a> (CPC carried 70.5 Mt in 2025, 63 Mt Kazakh); <a href="https://hellenicshippingnews.com/kazakhstan-targets-7-million-mt-year-of-crude-via-btc-pipeline" target="_blank" rel="noopener">Hellenic Shipping News, October 2026</a> (1.2 Mt via BTC in 2025, 7 Mt a year targeted).</li>
      <li>Charter markets: <a href="https://www.seatrade-maritime.com/containers/charter-rates-take-flight-as-red-sea-driven-demand-prevails" target="_blank" rel="noopener">Seatrade Maritime, March 2024</a> (Braemar container time charter index +46% since 1 January); <a href="https://www.eia.gov/todayinEnergy/detail.php?id=61363" target="_blank" rel="noopener">EIA, January 2024</a> (product tanker rates +20% on Red Sea routes, crude tanker rates relatively unchanged).</li>
      <li><a href="https://portwatch.imf.org/" target="_blank" rel="noopener">IMF PortWatch</a> (live): daily chokepoint transits from AIS. Sources: UN Global Platform; IMF PortWatch.</li>
      <li><a href="https://comtradeplus.un.org/" target="_blank" rel="noopener">UN Comtrade</a> (live): imports by partner.</li>
      <li>MARNET network via <a href="https://github.com/genthalili/searoute-py" target="_blank" rel="noopener">searoute</a> (Apache-2.0); land from Natural Earth via world-atlas.</li>
    </ul></div>`;
  renderMethodCalib();
}
function renderMethodCalib() {
  if (!SUM) return;
  const el = document.getElementById('calib'); if (!el || !BASE) return;
  let horm = 0, mal = 0;
  ODS.forEach((od, i) => { if (od.lane.g !== 'Crude & products') return; for (const r of BASE.res[i].rs) { if (r.m.gates.includes('hormuz')) horm += r.w * od.mt; if (r.m.gates.includes('malacca')) mal += r.w * od.mt; } });
  el.innerHTML = `<div class="tblwrap"><table class="tbl"><thead><tr><th>Oil through</th><th>Model</th><th>EIA</th><th>Coverage</th></tr></thead><tbody>
    <tr><td>Strait of Hormuz</td><td>${fmt1(horm / BBL)} mb/d</td><td>20.0 mb/d</td><td>${fmtN(horm / BBL / 20 * 100)}%</td></tr>
    <tr><td>Strait of Malacca</td><td>${fmt1(mal / BBL)} mb/d</td><td>23.7 mb/d</td><td>${fmtN(mal / BBL / 23.7 * 100)}%</td></tr>
  </tbody></table></div><p class="note">Hormuz is fully allocated by design. Malacca coverage is lower because intra-Asian product trades and many smaller flows are not modeled.</p>`;
}

/* =========================================================================
   COMMODITY & PRICE IMPACT
   ========================================================================= */
const COMMODITIES = {
  container: {name:'Containerized goods', unit:'TEU', perT:10, priceKey:'teuValue', priceUnit:'USD of cargo per TEU', fmtU:x => money(x)},
  crude:     {name:'Crude oil', unit:'barrel', perT:1 / 7.33, priceKey:'brent', priceUnit:'USD/bbl', fmtU:x => '$' + x.toFixed(2)},
  products:  {name:'Refined products', unit:'barrel', perT:1 / 7.6, priceKey:'products', priceUnit:'USD/bbl', fmtU:x => '$' + x.toFixed(2)},
  lng:       {name:'LNG', unit:'MMBtu', perT:1 / 52, priceKey:'jkm', priceUnit:'USD/MMBtu', fmtU:x => '$' + x.toFixed(2)},
  ironore:   {name:'Iron ore', unit:'tonne', perT:1, priceKey:'ironore', priceUnit:'USD/t', fmtU:x => '$' + x.toFixed(2)},
  coal:      {name:'Thermal coal', unit:'tonne', perT:1, priceKey:'coal', priceUnit:'USD/t', fmtU:x => '$' + x.toFixed(2)},
  grain:     {name:'Grain and soybeans', unit:'bushel', perT:1 / 36.74, priceKey:'grain', priceUnit:'USD/t', fmtU:x => '$' + x.toFixed(2)},
  copper:    {name:'Copper concentrate', unit:'tonne', perT:1, priceKey:'copper', priceUnit:'USD/t', fmtU:x => '$' + x.toFixed(2)},
};
const CMD_OF = l => l.cargo === 'container' ? 'container' : l.cargo === 'crude' ? 'crude' : l.cargo === 'products' ? 'products' : l.cargo === 'lng' ? 'lng'
  : ['b1','b2','b3','b4'].includes(l.id) ? 'ironore' : ['b5','b6','b7','b8'].includes(l.id) ? 'coal' : l.id === 'b13' ? 'copper' : 'grain';
LANES.forEach(l => l.cmd = CMD_OF(l));
// Reference prices before a disruption. Editable on the Prices tab.
const PRICE = {brent:65, products:85, jkm:11.5, ironore:100, coal:110, grain:400, copper:2500, teuValue:40000, carry:12, eOil:0.25, eLng:0.15, spr:0, oilWorld:103, lngWorld:410};
const PRICE_DEFAULT = {...PRICE};
const PRICE_FIELDS = [
  ['brent', 'Crude oil (Brent)', 'USD/bbl', 1], ['products', 'Refined products', 'USD/bbl', 1], ['jkm', 'LNG (Asia spot)', 'USD/MMBtu', 0.5], ['ironore', 'Iron ore', 'USD/t', 1],
  ['coal', 'Thermal coal', 'USD/t', 1], ['grain', 'Grain and soybeans', 'USD/t', 5], ['copper', 'Copper concentrate', 'USD/t', 50], ['teuValue', 'Cargo value per container', 'USD/TEU', 1000],
  ['carry', 'Inventory carrying cost', '% a year', 1], ['eOil', 'Oil price response (elasticity)', 'short run', 0.01], ['eLng', 'LNG price response (elasticity)', 'short run', 0.01],
  ['spr', 'Emergency oil stock release', 'mb/d', 0.5], ['oilWorld', 'World oil demand', 'mb/d', 1], ['lngWorld', 'World LNG trade', 'Mt/yr', 5]];
const paneP = document.getElementById('pane-prices');
function priceImpact() {
  const out = {}; for (const k in COMMODITIES) out[k] = {mt:0, w:0, fa:0, fb:0, dd:0, strand:0, wa:0, fa0:0};
  for (const r of SUM.perOD) { const o = out[r.od.lane.cmd]; const P0 = CLASSES[r.od.cls].payload; o.mt += r.od.mt; o.strand += r.strandedW * r.od.mt;
    if (r.a) { o.wa += r.od.mt; o.fa0 += r.od.mt * r.a.total / P0; }
    if (r.a && r.b) { const f = r.b.w * r.od.mt; o.w += f; o.fa += f * r.a.total / P0; o.fb += f * r.b.total / P0; o.dd += f * (r.b.days - r.a.days); } }
  const rows = [];
  for (const [k, c] of Object.entries(COMMODITIES)) { const o = out[k]; if (!o.mt) continue;
    const fa = o.w ? o.fa / o.w : 0, fb = o.w ? o.fb / o.w : 0, dd = o.w ? o.dd / o.w : 0;
    const priceU = PRICE[c.priceKey];                                   // price per commodity unit (per TEU for containers, per t for grain)
    const priceT = k === 'container' ? priceU / c.perT : k === 'grain' ? priceU : priceU / c.perT; // USD per tonne of cargo
    const carryT = priceT * PRICE.carry / 100 * dd / 365;
    const u = c.perT; // tonnes per unit
    rows.push({k, c, mt:o.mt, strandShare:o.strand / o.mt, freightU: (o.wa ? o.fa0 / o.wa : 0) * u, dFreightU: (fb - fa) * u, dd, carryU: carryT * u, priceU: k === 'grain' ? priceU * u : priceU,
      pct: ((fb - fa) + carryT) / priceT * 100});
  }
  // Supply shock: cargo that cannot move (stranded or beyond the fleet) is lost supply in the short run.
  const segShare = s => NET.segMt[s] ? (NET.shortfall[s] || 0) / NET.segMt[s] : 0;
  const oilMt = rows.filter(r => r.k === 'crude' || r.k === 'products').reduce((s, r) => s + r.strandShare * r.mt + (1 - r.strandShare) * r.mt * segShare('tanker'), 0);
  const lngRow = rows.find(r => r.k === 'lng'); const lngMt = lngRow ? lngRow.strandShare * lngRow.mt + (1 - lngRow.strandShare) * lngRow.mt * segShare('lng') : 0;
  const oilLost = Math.max(0, oilMt / BBL - PRICE.spr), oilShare = oilLost / PRICE.oilWorld, lngShare = lngMt / PRICE.lngWorld;
  const oilPct = Math.min(300, oilShare / Math.max(PRICE.eOil, 0.01) * 100), lngPct = Math.min(300, lngShare / Math.max(PRICE.eLng, 0.01) * 100);
  const crude = rows.find(r => r.k === 'crude');
  return {rows, oil:{lost:oilLost, share:oilShare, pct:oilPct, price:PRICE.brent * (1 + oilPct / 100)}, lng:{lost:lngMt, share:lngShare, pct:lngPct, price:PRICE.jkm * (1 + lngPct / 100)},
    gasFreight: crude ? crude.dFreightU / 42 * 100 : 0, gasShock: PRICE.brent * oilPct / 100 / 42 * 100};
}
function renderPrices() {
  if (!SUM) return;
  if (!SUM || !paneP) return; const P = priceImpact(); const any = GATE_ORDER.some(g => S.gates[g].status !== 'open');
  const maxPct = d3.max(P.rows, r => Math.max(0, r.pct)) || 1;
  paneP.innerHTML = `
    <div><p class="eyebrow">Commodity and price impact</p><h2>What the disruption adds to the price of goods</h2>
      <p class="lede">Two effects reach prices. Freight and time costs pass through to every unit shipped. Cargo that cannot move at all is lost supply, which moves the market price of oil and gas far more than freight does.</p></div>
    ${any ? '' : '<div class="empty">Every chokepoint is open, so there is nothing to pass through. Close one on the map or load a replay from the History tab.</div>'}
    <div class="kpis">
      <div class="kpi"><div class="v ${P.oil.pct > 0.5 ? 'bad' : ''}">${P.oil.pct > 0.5 ? '$' + fmtN(P.oil.price) : '$' + fmtN(PRICE.brent)}</div><div class="l">Brent estimate${P.oil.pct > 0.5 ? `, ${sgn(P.oil.pct)}% from ${fmt1(P.oil.lost)} mb/d of lost supply` : ', no supply lost'}</div></div>
      <div class="kpi"><div class="v ${P.lng.pct > 0.5 ? 'bad' : ''}">$${fmt1(P.lng.pct > 0.5 ? P.lng.price : PRICE.jkm)}</div><div class="l">Asia LNG estimate per MMBtu${P.lng.pct > 0.5 ? `, ${sgn(P.lng.pct)}% from ${fmtN(P.lng.lost)} Mt/yr lost` : ''}</div></div>
      <div class="kpi"><div class="v ${P.gasShock + P.gasFreight > 0.5 ? 'up' : ''}">${sgn(P.gasShock + P.gasFreight, fmt1)}¢</div><div class="l">US gasoline per gallon: ${fmt1(P.gasShock)}¢ from crude price, ${fmt1(P.gasFreight)}¢ from freight</div></div>
      <div class="kpi"><div class="v ${(P.rows.find(r => r.k === 'container') || {}).dFreightU > 1 ? 'up' : ''}">${(() => { const r = P.rows.find(x => x.k === 'container'); return r ? money(2 * (r.dFreightU + r.carryU), true) : '–'; })()}</div><div class="l">Added cost per 40-ft container (2 TEU), freight plus inventory</div></div>
      ${AIR_RES ? (() => { const x = AIR_RES.rows[0]; return `<div class="kpi"><div class="v ${x.am > 1.01 ? 'up' : ''}">$${x.rate1.toFixed(2)}/kg</div><div class="l">Asia to Europe air freight (normal $${x.rate0.toFixed(2)})</div></div>`; })() : ''}
    </div>
    <div><h4>Freight and time cost per unit</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Commodity</th><th>Freight normal</th><th>Freight change</th><th>Days</th><th>Inventory</th><th>% of price</th></tr></thead><tbody>
      ${P.rows.map(r => `<tr><td>${r.c.name}<div class="note">per ${r.c.unit}${r.strandShare > 0.005 ? ` · <span style="color:var(--closed)">${fmtN(r.strandShare * 100)}% of modeled flow stranded</span>` : ''}</div><div class="bar"><i style="width:${(Math.max(0, r.pct) / maxPct * 100).toFixed(1)}%"></i></div></td>
        <td>${r.c.fmtU(r.freightU)}</td><td class="${r.dFreightU > 0.005 ? 'up' : r.dFreightU < -0.005 ? 'dn' : ''}">${Math.abs(r.dFreightU) < 0.005 ? '–' : (r.dFreightU > 0 ? '+' : '−') + r.c.fmtU(Math.abs(r.dFreightU)).replace('−', '')}</td>
        <td>${Math.abs(r.dd) < 0.05 ? '–' : sgn(r.dd, fmt1)}</td><td>${r.carryU > 0.005 ? '+' + r.c.fmtU(r.carryU) : '–'}</td><td class="${r.pct > 0.05 ? 'up' : ''}">${Math.abs(r.pct) < 0.05 ? '–' : sgn(r.pct, fmt1) + '%'}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">Freight is the carriers' modeled cost per unit delivered, not market freight rates, which can jump several times further in a crisis. It is averaged over every modeled flow of that commodity that can still move, including higher charter rates. Inventory is the cost of capital tied up in cargo during the extra days, at the carrying rate below. % of price adds both to the reference price. Bars compare commodities.</p></div>
    <div><h4>Supply shock estimate</h4><div class="prose">
      <p>Cargo that is stranded, or that the fleet cannot lift, is lost supply in the short run. The price change is the lost share of world supply divided by how strongly demand and other supply respond: % change ≈ lost share ÷ elasticity.</p>
      <ul><li><b>Oil:</b> ${fmt1(P.oil.lost)} mb/d lost after ${fmt1(PRICE.spr)} mb/d of emergency stocks, ${fmt1(P.oil.share * 100)}% of ${fmtN(PRICE.oilWorld)} mb/d world demand. At an elasticity of ${PRICE.eOil}, Brent moves ${sgn(P.oil.pct)}% from $${fmtN(PRICE.brent)} to about $${fmtN(P.oil.price)}.</li>
      <li><b>LNG:</b> ${fmtN(P.lng.lost)} Mt/yr lost, ${fmt1(P.lng.share * 100)}% of ${fmtN(PRICE.lngWorld)} Mt/yr world trade. At ${PRICE.eLng}, Asian spot LNG moves ${sgn(P.lng.pct)}% from $${fmt1(PRICE.jkm)} to about $${fmt1(P.lng.price)} per MMBtu.</li></ul>
      <p class="note">Calibration: with Hormuz closed and default settings this gives about +60% on oil (Brent near $103) and +125% on LNG (about $26). Brent traded between about $92 and $115 in spring 2026 after the strait closed, and Asian LNG was about $25 per MMBtu in September 2026. Results are capped at +300%. This is a rough first-order estimate; it ignores demand destruction over time, spare production elsewhere and futures market dynamics.</p></div></div>
    <div><h4>Reference prices and assumptions</h4>
      <div class="pgrid">${PRICE_FIELDS.map(([k, l, u, st]) => `<label>${l}<span class="note" style="display:inline"> · ${u}</span><input type="number" step="${st}" min="0" data-pk="${k}" id="pk-${k}" value="${PRICE[k]}"></label>`).join('')}</div>
      <p class="note">Prices are approximate levels before a disruption, so the estimate adds the shock on top. Defaults: Brent near $65 in early 2026 before the Hormuz closure; Asian LNG near $11.5. <button class="btn" id="preset-prices" style="height:26px">Reset to defaults</button></p></div>`;
  paneP.querySelectorAll('[data-pk]').forEach(inp => inp.onchange = () => { const v = +inp.value; if (isFinite(v) && v >= 0) { PRICE[inp.dataset.pk] = v; renderPrices(); } });
  paneP.querySelector('#preset-prices').onclick = () => { Object.assign(PRICE, PRICE_DEFAULT); renderPrices(); };
}

/* =========================================================================
   HISTORY: replays of real disruptions
   ========================================================================= */
const DAY = 864e5;
const slotsToWait = s => Math.max(0, 14 * (36 - s) / (36 - 18)); // model assumption: 18 slots ≈ 14-day wait
const EVENTS = [
  {id:'evergiven', name:'Ever Given grounding', when:'23 to 29 March 2021', from:'2021-03-01', to:'2021-04-30', gates:['suez','babm','cape'],
    phases:[{d:'2021-03-23', set:{suez:'closed'}}, {d:'2021-03-29', set:{}}],
    facts:[['The 400 m container ship Ever Given ran aground in the Suez Canal on 23 March 2021 and was refloated on 29 March.', 'Wikipedia', 'https://en.wikipedia.org/wiki/2021_Suez_Canal_obstruction'],
      ['At least 369 ships were queuing by 28 March and more than 400 by the time it was freed.', 'Wikipedia', 'https://en.wikipedia.org/wiki/2021_Suez_Canal_obstruction'],
      ['About $9.6 billion of goods were held up for each day of the blockage.', 'BBC via Wikipedia', 'https://en.wikipedia.org/wiki/2021_Suez_Canal_obstruction']],
    lesson:'Most ships waited instead of sailing around Africa, because the blockage was expected to be short. The model assumes a lasting closure and reroutes everything, so for a six-day event read its numbers as the cost rate per day, not a forecast of what ships did.'},
  {id:'panama', name:'Panama Canal drought', when:'July 2023 to September 2024', from:'2023-06-01', to:'2024-10-31', gates:['panama','suez','cape'],
    phases:[['2023-07-30', 32], ['2023-11-03', 25], ['2023-11-07', 24], ['2023-12-01', 22], ['2024-01-01', 20], ['2024-02-01', 18], ['2024-06-11', 32], ['2024-07-22', 34], ['2024-08-05', 35], ['2024-09-01', 36]]
      .map(([d, s]) => ({d, slots:s, set: s >= 36 ? {} : {panama:['delayed', +slotsToWait(s).toFixed(1)]}})),
    facts:[['Drought lowered Gatun Lake and the canal cut daily booking slots from a normal 36 to 40 transits to 32 in July 2023, 22 in December and 18 from 1 February 2024, with a 44 ft draft limit.', 'Seatrade Maritime', 'https://www.seatrade-maritime.com/containers/panama-canal-making-drastic-cuts-to-booking-slots-as-drought-worsens'],
      ['Trade through the canal fell 32% year on year in the first two months of 2024.', 'IMF', 'https://www.imf.org/Blogs/Articles/2024/03/07/Red-Sea-Attacks-Disrupt-Global-Trade'],
      ['Capacity came back as the rains returned: about 32 slots by June, 34 in late July, 35 from 5 August and 36 by September 2024.', 'Maritime Executive and 20Cube', 'https://maritime-executive.com/article/panama-canal-continues-to-restore-capacity-after-drought']],
    lesson:'The model has no slot limit, so the replay turns each slot cut into a waiting time (18 slots counts as a 14-day wait; this mapping is a model assumption). Cargo shifts to Suez and the Cape as the wait grows, as it did in early 2024.'},
  {id:'redsea', name:'Red Sea crisis', when:'December 2023 onward', from:'2023-10-01', to:'2024-12-31', gates:['babm','suez','cape'],
    phases:[{d:'2023-12-15', set:{babm:'closed'}}],
    facts:[['After attacks on shipping, most container lines stopped using Bab el-Mandeb in mid-December 2023 and sailed around the Cape of Good Hope.', 'IMF', 'https://www.imf.org/Blogs/Articles/2024/03/07/Red-Sea-Attacks-Disrupt-Global-Trade'],
      ['Trade through the Suez Canal fell 50% year on year in the first two months of 2024, and rerouted deliveries took 10 days or more longer.', 'IMF', 'https://www.imf.org/Blogs/Articles/2024/03/07/Red-Sea-Attacks-Disrupt-Global-Trade'],
      ['As of May 2025, Suez transits were still about 70% below 2023 averages.', 'UNCTAD Review of Maritime Transport 2025', 'https://www.iims.org.uk/unctad-review-of-maritime-transport-2025-report/']],
    lesson:'The model closes Bab el-Mandeb completely. In reality some ships kept transiting, so the real drop in Suez traffic (50 to 70%) is smaller than the model\'s near 100%.'},
  {id:'hormuz', name:'Strait of Hormuz closure', when:'28 February 2026 onward', from:'2026-01-01', to:'2026-10-18', gates:['hormuz','babm','malacca'],
    phases:[{d:'2026-02-28', set:{hormuz:'closed'}}],
    facts:[['The Strait of Hormuz has been effectively closed since 28 February 2026, removing roughly 20% of seaborne oil supply.', 'Finance Magnates', 'https://www.financemagnates.com/trending/why-oil-is-rising-brent-tops-115-highest-price-since-2022/'],
      ['Brent reached about $115 on 29 April 2026, its highest since June 2022, after trading between $92 and $115 for six weeks.', 'Finance Magnates', 'https://www.financemagnates.com/trending/why-oil-is-rising-brent-tops-115-highest-price-since-2022/'],
      ['Bypass pipelines (Saudi East-West, Habshan to Fujairah, SUMED) carry only part of the flow, and Kuwait and Qatar have no alternative route.', 'Asia Times', 'https://asiatimes.com/2026/05/what-alternatives-do-gulf-states-have-to-the-strait-of-hormuz/']],
    lesson:'The model\'s pipelines fill to capacity and the rest of Gulf exports strand, close to what happened. Open the Prices tab during this replay to compare the supply shock estimate with Brent\'s actual range.'},
];
const paneH = document.getElementById('pane-history');
const HIST = {ev:null, day:0, playing:false, timer:null, series:{}, status:{}};
const evDays = ev => Math.round((Date.parse(ev.to) - Date.parse(ev.from)) / DAY);
const evDate = (ev, i) => new Date(Date.parse(ev.from) + i * DAY);
function phaseAt(ev, t) { let cur = null; for (const p of ev.phases) if (Date.parse(p.d) <= t) cur = p; return cur; }
function applyPhase(ev, t) {
  const p = phaseAt(ev, t), set = p ? p.set : {};
  const key = JSON.stringify(set); if (HIST.applied === ev.id + key) return; HIST.applied = ev.id + key;
  for (const g of GATE_ORDER) S.gates[g] = {status:'open', delay:GATES[g].delay, surcharge:0};
  for (const [g, v] of Object.entries(set)) { if (Array.isArray(v)) { S.gates[g].status = v[0]; S.gates[g].delay = v[1]; } else S.gates[g].status = v; }
  renderStrip(); drawMarkers(); clearTimeout(netTimer); runNetwork();
}
function eventDays(ev) { // days within the window when any disruption phase is active
  let n = 0; for (let i = 0; i <= evDays(ev); i++) { const p = phaseAt(ev, evDate(ev, i).getTime()); if (p && Object.keys(p.set).length) n++; } return n;
}
async function loadEventSeries(ev) {
  if (HIST.series[ev.id] || HIST.status[ev.id] === 'loading') return;
  if (!PWDATA.db) { HIST.status[ev.id] = PWDATA.status === 'err' ? 'err' : 'wait'; if (PWDATA.status !== 'err') setTimeout(() => { if (HIST.ev === ev) { delete HIST.status[ev.id]; loadEventSeries(ev); } }, 1200); return; }
  HIST.status[ev.id] = 'loading';
  try {
    const out = {};
    for (const g of ev.gates) { const a = PWDATA.db[g]; if (!a) continue;
      const where = `portid='${a.portid}' AND date >= DATE '${ev.from}' AND date <= DATE '${ev.to}'`;
      const r = await fetch(`${PW}/Daily_Chokepoints_Data/FeatureServer/0/query?where=${encodeURIComponent(where)}&outFields=date,n_total&orderByFields=date&resultRecordCount=2000&returnGeometry=false&f=json`);
      const j = await r.json(); if (!j.features) continue;
      const rows = j.features.map(f => f.attributes).map(x => ({t: typeof x.date === 'number' ? x.date : Date.parse(x.date), n:+x.n_total || 0})).filter(x => isFinite(x.t)).sort((p, q) => p.t - q.t);
      out[g] = rows.map((r0, i) => ({t:r0.t, v:d3.mean(rows.slice(Math.max(0, i - 6), i + 1), x => x.n)}));
    }
    HIST.series[ev.id] = out; HIST.status[ev.id] = Object.keys(out).length ? 'ok' : 'err';
  } catch (e) { HIST.status[ev.id] = 'err'; }
  if (HIST.ev === ev) renderHistory();
}
function renderHistory() {
  if (!paneH || !SUM) return;
  const ev = HIST.ev;
  const cards = EVENTS.map(e => `<button class="evcard ${ev === e ? 'on' : ''}" data-ev="${e.id}"><span class="n">${e.name}</span><span class="note">${e.when}</span></button>`).join('');
  if (!ev) { paneH.innerHTML = `<div><p class="eyebrow">Historical replays</p><h2>Replay real disruptions</h2>
      <p class="lede">Load a real event onto the map, play it day by day, and compare what the model predicts with what actually happened, using IMF PortWatch transit counts for the same dates.</p></div>
    <div class="evlist">${cards}</div>`; wireCards(); return; }
  const n = evDays(ev), t = evDate(ev, HIST.day).getTime(), p = phaseAt(ev, t), active = p && Object.keys(p.set).length;
  const T = SUM.T, dE = eventDays(ev), ships = (T.vdB - T.vdA) / 365;
  const cmp = ev.gates.map(g => { const i = GI[g], a = BASE.x[i], b = NET.x[i]; return {g, a, b, pct: a > 0.01 ? (b / a - 1) * 100 : 0}; });
  const ser = HIST.series[ev.id], st = HIST.status[ev.id];
  const obs = g => { if (!ser || !ser[g]) return null; const first = ev.phases.find(ph => Object.keys(ph.set).length); if (!first) return null;
    const t0 = Date.parse(first.d), endPh = ev.phases.find(ph => Date.parse(ph.d) > t0 && !Object.keys(ph.set).length); const t1 = endPh ? Date.parse(endPh.d) : Date.parse(ev.to);
    const pre = ser[g].filter(r => r.t < t0 && r.t >= t0 - 45 * DAY), dur = ser[g].filter(r => r.t >= t0 && r.t < t1);
    if (!pre.length || !dur.length) return null; const a = d3.mean(pre, r => r.v), b = d3.mean(dur, r => r.v); return a ? (b / a - 1) * 100 : null; };
  paneH.innerHTML = `
    <div><p class="eyebrow">Historical replay</p><h2>${ev.name}</h2><p class="lede">${ev.when}</p></div>
    ${HIST.linked ? '' : `<div class="empty">The map no longer shows this replay because the scenario was changed. <button class="btn" id="hrel" style="height:26px">Reload replay</button></div>`}
    <div class="evlist">${cards}</div>
    <div class="replay">
      <div class="rbar"><button class="btn primary" id="hplay">${HIST.playing ? 'Pause' : 'Play'}</button>
        <input type="range" id="hday" min="0" max="${n}" step="1" value="${HIST.day}" aria-label="Replay date">
        <span class="mono" id="hdate">${evDate(ev, HIST.day).toISOString().slice(0, 10)}</span></div>
      <div class="rstate ${active ? 'on' : ''}">${active ? `<span class="badge crit">disrupted</span> ${Object.entries(p.set).map(([g, v]) => Array.isArray(v) ? `${GATES[g].name}: ${p.slots ? p.slots + ' daily slots, modeled as a ' : ''}${v[1]}-day wait` : `${GATES[g].name} closed`).join(' · ')}` : '<span class="badge ok">normal</span> All chokepoints open on this date'}</div>
      <div class="chartbox" id="hchart"></div>
      <p class="note" id="hnote"></p>
    </div>
    <div><h4>What happened</h4><ul class="facts">${ev.facts.map(([f, s, u]) => `<li>${f} <a href="${u}" target="_blank" rel="noopener">${s}</a></li>`).join('')}</ul></div>
    <div><h4>What the model says ${active ? 'on this date' : '(move the slider into the disruption)'}</h4>
      <div class="kpis">
        <div class="kpi"><div class="v ${ships > 0.5 ? 'up' : ''}">${sgn(ships)}</div><div class="l">Ships needed</div></div>
        <div class="kpi"><div class="v ${T.costB > T.costA ? 'up' : ''}">${money((T.costB - T.costA) / 365, true)}</div><div class="l">Added shipping cost per day</div></div>
        <div class="kpi"><div class="v ${T.stranded > 0.5 ? 'bad' : ''}">${fmtN(T.stranded)} Mt</div><div class="l">Stranded, annual rate</div></div>
        <div class="kpi"><div class="v">${dE} days</div><div class="l">Disrupted in this window${active ? `, about ${money((T.costB - T.costA) / 365 * dE)} at today's rate` : ''}</div></div>
      </div></div>
    <div><h4>Model against reality</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Chokepoint</th><th>Model</th><th>Observed</th></tr></thead><tbody>
      ${cmp.map(r => { const o = obs(r.g); return `<tr><td>${GATES[r.g].name}<div class="note">change in daily transits</div></td><td class="${r.pct > 1 ? 'up' : r.pct < -1 ? 'dn' : ''}">${active ? sgn(r.pct) + '%' : '–'}</td><td>${o == null ? (st === 'err' ? 'offline' : st === 'loading' || st === 'wait' ? '…' : '–') : sgn(o) + '%'}</td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="note">Model compares disrupted and open networks at the date on the slider. Observed compares PortWatch transits during the disruption with the 45 days before it (7-day averages). ${st === 'err' ? 'Live PortWatch data could not be loaded here; it loads on the deployed site.' : ''}</p></div>
    <div class="prose"><p><b>Reading the replay.</b> ${ev.lesson} <button class="btn" id="htl" style="height:26px">Simulate it day by day in Timeline</button></p></div>`;
  wireCards();
  paneH.querySelector('#hplay').onclick = () => togglePlay();
  const ht = paneH.querySelector('#htl'); if (ht) ht.onclick = () => { if (!active) loadReplay(ev, EVENT_PEAK[ev.id]); TL.dur = Math.max(1, eventDays(ev)); if (ev.id === 'evergiven') { TL.expect = 'short'; TL.short = 7; } else TL.expect = 'actual'; setTab('timeline'); };
  const hr = paneH.querySelector('#hrel'); if (hr) hr.onclick = () => loadReplay(ev, evDate(ev, HIST.day).toISOString().slice(0, 10));
  const sl = paneH.querySelector('#hday');
  sl.oninput = () => { HIST.day = +sl.value; paneH.querySelector('#hdate').textContent = evDate(ev, HIST.day).toISOString().slice(0, 10); drawHistChart(); };
  sl.onchange = () => { stopPlay(); HIST.linked = true; applyPhase(ev, evDate(ev, HIST.day).getTime()); syncPreset(); renderStatus(); renderHistory(); };
  drawHistChart();
  loadEventSeries(ev);
}
function wireCards() { paneH.querySelectorAll('.evcard').forEach(b => b.onclick = () => selectEvent(EVENTS.find(e => e.id === b.dataset.ev))); }
function selectEvent(ev) { loadReplay(ev, EVENT_PEAK[ev.id]); }
// Load a replay onto the map at a given date and link it to the Scenarios menu.
function loadReplay(ev, dateStr) {
  stopPlay(); HIST.ev = ev; HIST.applied = null; HIST.linked = true; CUR_PRESET = '';
  HIST.day = Math.min(evDays(ev), Math.max(0, Math.round((Date.parse(dateStr) - Date.parse(ev.from)) / DAY)));
  applyPhase(ev, evDate(ev, HIST.day).getTime()); syncPreset(); renderStatus();
  if (S.tab === 'history') renderHistory();
}
function stopPlay() { HIST.playing = false; clearInterval(HIST.timer); HIST.timer = null; }
function togglePlay() {
  const ev = HIST.ev; if (!ev) return;
  if (HIST.playing) { stopPlay(); renderHistory(); return; }
  const n = evDays(ev); if (HIST.day >= n) HIST.day = 0; HIST.playing = true; HIST.linked = true; syncPreset();
  const step = Math.max(1, Math.round(n / 120));
  HIST.timer = setInterval(() => {
    HIST.day = Math.min(n, HIST.day + step); const t = evDate(ev, HIST.day).getTime();
    const before = HIST.applied; applyPhase(ev, t);
    if (HIST.applied !== before || HIST.day >= n) { if (HIST.day >= n) stopPlay(); renderHistory(); renderStatus(); }
    else { const sl = paneH.querySelector('#hday'); if (sl) sl.value = HIST.day; const dl = paneH.querySelector('#hdate'); if (dl) dl.textContent = evDate(ev, HIST.day).toISOString().slice(0, 10); drawHistChart(); }
  }, 90);
}
function drawHistChart() {
  const ev = HIST.ev, box = document.getElementById('hchart'); if (!ev || !box) return;
  const ser = HIST.series[ev.id] || {}, st = HIST.status[ev.id];
  const W = Math.max(300, box.clientWidth || 400), H = 190, m = {l:34, r:10, t:10, b:24};
  const t0 = Date.parse(ev.from), t1 = Date.parse(ev.to);
  const x = d3.scaleTime([t0, t1], [m.l, W - m.r]);
  const all = Object.values(ser).flat(); const y = d3.scaleLinear([0, (d3.max(all, r => r.v) || 50) * 1.1], [H - m.b, m.t]).nice();
  const bands = []; for (let i = 0; i < ev.phases.length; i++) { const p = ev.phases[i]; if (!Object.keys(p.set).length) continue; const a = Date.parse(p.d), b = i + 1 < ev.phases.length ? Date.parse(ev.phases[i + 1].d) : t1;
    const sev = p.slots ? (36 - p.slots) / 18 : 1; bands.push({a, b, o:0.08 + 0.12 * Math.min(1, sev)}); }
  const cur = evDate(ev, HIST.day).getTime();
  const lines = ev.gates.map((g, i) => ser[g] ? {g, i, d:d3.line(r => x(r.t), r => y(r.v))(ser[g].filter(r => r.t >= t0 && r.t <= t1))} : null).filter(Boolean);
  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily transits through ${ev.gates.map(g => GATES[g].name).join(', ')}">
    ${bands.map(bd => `<rect x="${x(bd.a)}" y="${m.t}" width="${Math.max(1.5, x(bd.b) - x(bd.a))}" height="${H - m.t - m.b}" style="fill:var(--closed);opacity:${bd.o.toFixed(2)}"/>`).join('')}
    ${y.ticks(4).map(v => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join('')}
    ${x.ticks(5).map(v => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle">${d3.timeFormat(evDays(ev) > 200 ? '%b %Y' : '%d %b')(v)}</text>`).join('')}
    ${lines.map(l => `<path d="${l.d}" fill="none" stroke="var(--s${l.i + 1})" stroke-width="2" stroke-linejoin="round"/>`).join('')}
    <line x1="${x(cur)}" x2="${x(cur)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink)" stroke-width="1.5"/>
    ${lines.length ? '' : `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="lbl">${st === 'err' ? 'PortWatch transit data unavailable here' : 'Loading PortWatch transits…'}</text>`}
  </svg>`;
  const note = document.getElementById('hnote');
  if (note) note.innerHTML = `${ev.gates.map((g, i) => `<span style="color:var(--s${i + 1})">■</span> ${GATES[g].name}`).join(' &nbsp; ')}<br>Daily transits, 7-day average (IMF PortWatch). Red shading marks the disruption${ev.id === 'panama' ? ', darker as slots fell' : ''}; the vertical line is the slider date.`;
}

/* =========================================================================
   TIMELINE: time-phased disruption (closure of N days, wait or reroute, backlog, recovery)
   ========================================================================= */
const paneTL = document.getElementById('pane-timeline');
const TL = {dur:30, expect:'actual', short:7, surge:100};
// Daily simulation for flows whose normal route crosses a closed chokepoint.
// Each day, ships arriving at a closed chokepoint wait if (idle cost per day x days they expect it to stay shut)
// is below the extra cost of going around; otherwise they reroute. Queues clear after reopening at the canal's
// surge capacity. Deliveries are tracked relative to the normal schedule.
// Cargo value per tonne from the Prices tab reference prices (used for the cost of cargo sitting idle).
function priceTonne(cmd) { const c = COMMODITIES[cmd]; if (!c) return 0; const p = PRICE[c.priceKey]; return cmd === 'grain' ? p : p / c.perT; }
function timelineSim() {
  const closed = GATE_ORDER.filter(g => S.gates[g].status === 'closed'); if (!closed.length || !SUM) return null;
  const D = Math.max(1, Math.round(TL.dur)), Ebel = TL.expect === 'short' ? Math.min(Math.max(1, TL.short), D) : D;
  const flows = [];
  SUM.perOD.forEach((r, i) => { if (!r.a) return;
    let gate = null, w = 0; for (const x of BASE.res[i].rs) { const g = x.m.gates.find(gg => closed.includes(gg)); if (g) { gate = gate || g; w += x.w; } }
    if (!gate || w < 0.01) return;
    const c = CLASSES[r.od.cls], mult = NET.mult[c.seg] || 1;
    const idle = c.charter * mult + IDLE_SHARE * c.fuelRef * S.bunker;            // ship cost per waiting day
    const inv = priceTonne(r.od.lane.cmd) * c.payload * PRICE.carry / 100 / 365;   // cargo carrying cost per day of delay
    const stranded = !r.b || r.b.w < 0.01;
    const dC = stranded ? Infinity : Math.max(0, r.b.total - r.a.total), dD = stranded ? Infinity : Math.max(0, r.b.days - r.a.days);
    const goCost = dC + inv * dD, waitDay = idle + inv;
    flows.push({od:r.od, gate, vpd: r.voy / 365 * w, mtv: c.payload / 1e6, idle, inv, dC, dD, goCost, waitDay, thr: goCost / waitDay, stranded, q:0, re:0, wt:0});
  });
  if (!flows.length) return {closed, D, flows, none:true};
  const maxD = d3.max(flows.filter(f => !f.stranded), f => f.dD) || 0;
  const TMAX = Math.min(2000, D + Math.ceil(maxD) * 2 + 900);
  const deliv = new Float64Array(TMAX + 800), extra = new Float64Array(TMAX + 800), waiting = new Float64Array(TMAX + 1);
  const normal = d3.sum(flows, f => f.vpd * f.mtv);
  const gates = [...new Set(flows.map(f => f.gate))];
  // after reopening, each passage (and the ports behind it) handles normal traffic plus the surge share
  const rate = {}; for (const g of gates) rate[g] = d3.sum(flows.filter(f => f.gate === g), f => f.vpd) * (1 + TL.surge / 100);
  let costWait = 0, costRe = 0, costInv = 0, end = TMAX;
  const reroute = (f, t, n) => { const d = Math.round(f.dD); deliv[t + d] += n * f.mtv; costRe += n * f.dC; costInv += n * f.inv * f.dD; f.re += n;
    const hold = Math.max(1, Math.round(2 * f.dD)); extra[t] += n; extra[t + hold] -= n; };
  for (let t = 0; t <= TMAX; t++) {
    if (t < D) {
      if (t === Ebel && Ebel < D) for (const f of flows) if (f.q > 0 && !f.stranded && f.waitDay * (D - t) > f.goCost) { reroute(f, t, f.q); f.q = 0; }
      const rem = (t < Ebel ? Ebel : D) - t;
      for (const f of flows) { if (!f.stranded && f.waitDay * rem > f.goCost) reroute(f, t, f.vpd); else { f.q += f.vpd; f.wt += f.vpd; } }
    } else {
      for (const g of gates) { const fs = flows.filter(f => f.gate === g);
        for (const f of fs) f.q += f.vpd;                       // new arrivals join the line
        const Q = d3.sum(fs, f => f.q), rel = Math.min(Q, rate[g]), k = Q > 0 ? rel / Q : 0;
        for (const f of fs) { const out = f.q * k; f.q -= out; deliv[t] += out * f.mtv; }
      }
    }
    for (const f of flows) { costWait += f.q * f.idle; costInv += f.q * f.inv; }
    waiting[t] = d3.sum(flows, f => f.q);
    if (t >= D && waiting[t] < 1e-6 && t > D + 2 * maxD + 3) { end = t; break; }
  }
  const tied = new Float64Array(end + 1); let run = 0; for (let t = 0; t <= end; t++) { run += extra[t]; tied[t] = Math.max(0, run); }
  let cumN = 0, cumD = 0, delayTD = 0; const idx = new Float64Array(end + 1);
  for (let t = 0; t <= end; t++) { cumN += normal; cumD += deliv[t]; delayTD += Math.max(0, cumN - cumD); idx[t] = normal ? deliv[t] / normal * 100 : 100; }
  const clearDay = (() => { for (let t = D; t <= end; t++) if (waiting[t] < 0.5) return t - D; return null; })();
  const re = d3.sum(flows, f => f.re), wt = d3.sum(flows, f => f.wt), strandedMt = d3.sum(flows.filter(f => f.stranded), f => f.vpd * f.mtv) * D;
  const be = flows.filter(f => !f.stranded).map(f => ({thr:f.thr, w:f.vpd * f.mtv})).sort((a, b) => a.thr - b.thr);
  let acc = 0, half = d3.sum(be, x => x.w) / 2, median = null; for (const x of be) { acc += x.w; if (acc >= half) { median = x.thr; break; } }
  return {closed, D, Ebel, flows, end, waiting, tied, idx, normal, costWait, costRe, costInv, costPost:0, delayTD, clearDay, re, wt, median, strandedMt, peakWait: d3.max(waiting.slice(0, end + 1)), peakTied: d3.max(tied)};
}
function renderTimeline() {
  if (!SUM) return;
  if (!paneTL || !SUM) return;
  const linkedEv = HIST.linked && HIST.ev ? HIST.ev : null, evLen = linkedEv ? eventDays(linkedEv) : 0;
  const R = timelineSim();
  const head = `<div><p class="eyebrow">Time-phased disruption</p><h2>How a closure plays out day by day</h2>
    <p class="lede">The other tabs show a closure as a lasting state. Here it has a length. Ships reaching a closed chokepoint wait or go around depending on how long they expect it to stay shut, a queue builds, and after reopening the backlog clears and rerouted cargo arrives late, so ports see a gap and then a surge.</p></div>`;
  const controls = `<div class="tlc">
      <label>Closure length <span class="mono" id="tldv">${TL.dur} days</span><input type="range" id="tld" min="1" max="365" step="1" value="${TL.dur}"></label>
      <div class="grid2"><label>Carriers expect it to last<select id="tle"><option value="actual" ${TL.expect === 'actual' ? 'selected' : ''}>The real length (foresight)</option><option value="short" ${TL.expect === 'short' ? 'selected' : ''}>A short closure, then learn</option></select></label>
        <label>Expected length (days)<input type="number" id="tls" min="1" max="365" step="1" value="${TL.short}" ${TL.expect === 'short' ? '' : 'disabled'}></label></div>
      <label>Surge capacity after reopening (passage and ports, above normal traffic) <span class="mono" id="tlcv">+${TL.surge}%</span><input type="range" id="tlc" min="10" max="200" step="10" value="${TL.surge}"></label>
      ${linkedEv && evLen ? `<button class="btn" id="tlev">Use ${linkedEv.name} length (${evLen} days)</button>` : ''}
    </div>`;
  if (!R) { paneTL.innerHTML = head + controls + `<div class="empty">Close at least one chokepoint (on the map, from Scenarios, or with a History replay) to simulate its timeline. Delayed chokepoints are not simulated here.</div>`; wireTL(); return; }
  if (R.none) { paneTL.innerHTML = head + controls + `<div class="empty">No modeled flows normally pass ${R.closed.map(gateName).join(' or ')}, so there is nothing to simulate.</div>`; wireTL(); return; }
  const total = R.costWait + R.costRe + R.costInv, share = R.re + R.wt ? R.re / (R.re + R.wt) * 100 : 0;
  const scale = (() => { const g = R.closed[0], a = PWDATA.db && PWDATA.db[g], mod = BASE.x[GI[g]]; return a && mod > 0 ? (a.vessel_count_total / 365) / mod : null; })();
  const lanes = {}; for (const f of R.flows) { const L = f.od.lane; const o = lanes[L.id] || (lanes[L.id] = {L, w:0, thr:0, re:0, wt:0, st:false, dD:0}); const w = f.vpd * f.mtv; o.w += w; if (f.stranded) o.st = true; else { o.thr += w * f.thr; o.dD += w * f.dD; } o.re += f.re; o.wt += f.wt; }
  const laneRows = Object.values(lanes).sort((a, b) => b.w - a.w).slice(0, 10);
  paneTL.innerHTML = head + controls + `
    <div class="kpis">
      <div class="kpi"><div class="v ${total > 0 ? 'up' : ''}">${money(total)}</div><div class="l">Added cost over the event: ships waiting ${money(R.costWait)}, going around ${money(R.costRe)}, cargo sitting idle ${money(R.costInv)}</div></div>
      <div class="kpi"><div class="v">${fmtN(share)}%</div><div class="l">Ships that went around (the rest waited)</div></div>
      <div class="kpi"><div class="v ${R.peakWait > 0.5 ? 'up' : ''}">${fmtN(R.peakWait)}</div><div class="l">Peak laden ships waiting${scale && R.peakWait > 0.5 ? `, about ${fmtN(R.peakWait * 2 * scale)} counting all traffic both ways` : ''}</div></div>
      <div class="kpi"><div class="v">${R.clearDay == null ? '–' : R.clearDay + ' d'}</div><div class="l">To clear the backlog after reopening</div></div>
      <div class="kpi"><div class="v">${fmtN(R.delayTD)} Mt·d</div><div class="l">Cargo delay: tonnes late times days late</div></div>
      <div class="kpi"><div class="v">${R.median == null ? '–' : fmt1(R.median) + ' d'}</div><div class="l">Break-even: going around pays once a closure is expected to last longer than this (cargo-weighted median)</div></div>
    </div>
    ${R.strandedMt > 0.5 ? `<div class="empty">${fmtN(R.strandedMt)} Mt of cargo has no way around and can only wait for the reopening.</div>` : ''}
    <div><h4>Ships tied up</h4><div class="chartbox" id="tlc1"></div><p class="note"><span style="color:var(--s2)">■</span> waiting at the chokepoint &nbsp; <span style="color:var(--s1)">■</span> extra ships needed on longer routes. Laden ships on modeled lanes. Horizontal axis in both charts: days since the closure began; red shading is the closure.</p></div>
    <div><h4>Cargo deliveries against normal</h4><div class="chartbox" id="tlc2"></div><p class="note">Daily deliveries of the affected cargo as a share of normal. The dip is cargo waiting or still sailing the long way; the spike after reopening is the backlog and late rerouted ships arriving together.</p></div>
    <div><h4>Decision by lane</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Lane</th><th>Break-even</th><th>Went around</th><th>Extra days</th></tr></thead><tbody>
      ${laneRows.map(o => `<tr><td>${o.L.name}<div class="note">${CLASSES[o.L.cls].short}</div></td><td>${o.st ? '<span class="badge crit">no way around</span>' : fmt1(o.thr / o.w) + ' d'}</td><td>${o.re + o.wt ? fmtN(o.re / (o.re + o.wt) * 100) + '%' : '–'}</td><td>${o.st ? '–' : sgn(o.dD / o.w, fmt1)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">Break-even compares the two choices. Going around costs the extra voyage plus the cargo's carrying cost for the extra days; waiting costs the idle ship plus the cargo's carrying cost for each day in line. Cargo values come from the Prices tab, so a container of electronics reroutes much sooner than a bulk carrier of coal. With "a short closure, then learn", ships wait until the expected end date passes, then those still queued go around if the rest of the closure costs more than the detour. Costs use today's charter rates for each market. Market-wide charter repricing (Network tab) is not added here. After reopening, the line clears at normal traffic plus the surge capacity.</p></div>`;
  wireTL(); drawTL(R);
}
function wireTL() {
  const q = s => paneTL.querySelector(s);
  const d = q('#tld'); if (!d) return;
  d.oninput = () => { q('#tldv').textContent = d.value + ' days'; }; d.onchange = () => { TL.dur = +d.value; renderTimeline(); };
  q('#tle').onchange = e => { TL.expect = e.target.value; renderTimeline(); };
  q('#tls').onchange = e => { TL.short = Math.max(1, +e.target.value || 7); renderTimeline(); };
  const c = q('#tlc'); c.oninput = () => { q('#tlcv').textContent = '+' + c.value + '%'; }; c.onchange = () => { TL.surge = +c.value; renderTimeline(); };
  const ev = q('#tlev'); if (ev) ev.onclick = () => { TL.dur = eventDays(HIST.ev); if (HIST.ev.id === 'evergiven') { TL.expect = 'short'; TL.short = 7; } renderTimeline(); };
}
function drawTL(R) {
  const pre = 14, t0 = -pre, t1 = R.end;
  const mk = (id, H, yMax, body, ylab) => { const box = document.getElementById(id); if (!box) return;
    const W = Math.max(300, box.clientWidth || 400), m = {l:40, r:10, t:10, b:24};
    const x = d3.scaleLinear([t0, t1], [m.l, W - m.r]), y = d3.scaleLinear([0, yMax], [H - m.b, m.t]).nice();
    box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}">
      <rect x="${x(0)}" y="${m.t}" width="${Math.max(1, x(R.D) - x(0))}" height="${H - m.t - m.b}" style="fill:var(--closed);opacity:.1"/>
      ${y.ticks(4).map(v => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 5}" y="${y(v) + 3.5}" text-anchor="end">${ylab(v)}</text>`).join('')}
      ${x.ticks(W < 420 ? 4 : 6).map(v => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text>`).join('')}
      <text x="${x(R.D)}" y="${m.t + 10}" text-anchor="middle" class="lbl">reopens</text>
      ${body(x, y, H, m)}
      <line class="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" visibility="hidden"/>
    </svg><div class="ctip" hidden></div>`;
    return {box, W, x, m};
  };
  const n = R.end + 1, ts = d3.range(t0, n);
  const wv = t => t < 0 ? 0 : R.waiting[t] || 0, tv = t => t < 0 ? 0 : R.tied[t] || 0, iv = t => t < 0 ? 100 : R.idx[t];
  const c1 = mk('tlc1', 170, Math.max(1, d3.max(ts, t => wv(t) + tv(t))) * 1.08, (x, y) => {
    const a1 = d3.area(t => x(t), t => y(0), t => y(wv(t)))(ts), a2 = d3.area(t => x(t), t => y(wv(t)), t => y(wv(t) + tv(t)))(ts);
    return `<path d="${a1}" style="fill:var(--s2);opacity:.85"/><path d="${a2}" style="fill:var(--s1);opacity:.75"/>`; }, v => fmtN(v));
  const c2 = mk('tlc2', 170, Math.max(120, d3.max(ts, iv) * 1.05), (x, y, H, m) => {
    const l = d3.line(t => x(t), t => y(iv(t)))(ts);
    return `<line x1="${m.l}" x2="${x(t1)}" y1="${y(100)}" y2="${y(100)}" stroke="var(--ink-2)" stroke-dasharray="3 3"/><path d="${l}" fill="none" stroke="var(--flow)" stroke-width="2"/>`; }, v => v + '%');
  const hover = (c, fmt) => { if (!c) return; const svgEl = c.box.querySelector('svg'), tip = c.box.querySelector('.ctip'), xh = c.box.querySelector('.xh');
    svgEl.addEventListener('pointermove', ev => { const r = svgEl.getBoundingClientRect(), px = (ev.clientX - r.left) * c.W / r.width; const t = Math.round(c.x.invert(px));
      if (t < t0 || t > t1) { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); return; }
      xh.setAttribute('x1', c.x(t)); xh.setAttribute('x2', c.x(t)); xh.setAttribute('visibility', 'visible'); tip.hidden = false; tip.innerHTML = fmt(t);
      const left = c.x(t) / c.W * r.width; tip.style.left = Math.min(left + 10, r.width - tip.offsetWidth - 4) + 'px'; tip.style.top = '6px'; });
    svgEl.addEventListener('pointerleave', () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); }); };
  const lbl = t => t < 0 ? `${-t} days before` : t < R.D ? `Day ${t}, closed` : `Day ${t}, ${t - R.D} days after reopening`;
  hover(c1, t => `<b>${lbl(t)}</b><br><span style="color:var(--s2)">■</span> waiting ${fmtN(wv(t))}<br><span style="color:var(--s1)">■</span> on longer routes ${fmtN(tv(t))}`);
  hover(c2, t => `<b>${lbl(t)}</b><br>Deliveries ${fmtN(iv(t))}% of normal`);
}

/* =========================================================================
   IMF PORTWATCH (live)
   ========================================================================= */
const PW = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services';
const PWDATA = {db:null, daily:{}, status:'connecting'};
const liveEl = document.getElementById('live');
function setLive(st, text) { PWDATA.status = st; liveEl.className = 'overlay live ' + (st === 'ok' ? 'ok' : st === 'err' ? 'err' : ''); liveEl.querySelector('span').textContent = text; }
async function loadPWdb() {
  try {
    const r = await fetch(`${PW}/PortWatch_chokepoints_database/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=false&f=json`);
    const j = await r.json(); if (!j.features) throw new Error('no features');
    const map = {}; for (const f of j.features) { const a = f.attributes; for (const g of GATE_ORDER) if (GATES[g].pw.test(a.portname || '') && !map[g]) map[g] = a; }
    PWDATA.db = map; setLive('ok', `PortWatch: ${Object.keys(map).length} chokepoints linked`);
  } catch (e) { setLive('err', 'PortWatch: offline'); }
}
async function loadPWdaily(g) {
  if (PWDATA.daily[g]) return PWDATA.daily[g];
  const a = PWDATA.db && PWDATA.db[g]; if (!a) return null;
  const url = `${PW}/Daily_Chokepoints_Data/FeatureServer/0/query?where=${encodeURIComponent(`portid='${a.portid}'`)}&outFields=date,n_total,n_tanker,n_container,capacity&orderByFields=date%20DESC&resultRecordCount=420&returnGeometry=false&f=json`;
  const r = await fetch(url); const j = await r.json(); if (!j.features) throw new Error('no data');
  const rows = j.features.map(f => f.attributes).map(x => ({t: typeof x.date === 'number' ? x.date : Date.parse(x.date), n:+x.n_total || 0, cap:+x.capacity || 0})).filter(x => isFinite(x.t)).sort((p, q) => p.t - q.t);
  PWDATA.daily[g] = rows; return rows;
}
async function renderPW(g) {
  const box = document.getElementById('pwbox'); if (!box) return;
  const a = PWDATA.db && PWDATA.db[g];
  if (PWDATA.status === 'err' || (PWDATA.db && !a)) { box.innerHTML = `<span class="k">IMF PortWatch</span><div class="note">${PWDATA.status === 'err' ? 'Live transit data is unavailable from this page right now.' : 'This passage is not one of PortWatch\'s tracked chokepoints.'}</div>`; return; }
  if (!PWDATA.db) { setTimeout(() => { if (pop.dataset.gate === g) renderPW(g); }, 800); return; }
  const head = `<span class="k">IMF PortWatch · ${esc(a.portname)}</span><div>Average <b class="mono">${fmtN(a.vessel_count_total / 365)}</b> ships/day 2019–24 (${fmtN(a.vessel_count_tanker / 365)} tankers, ${fmtN(a.vessel_count_container / 365)} container)</div>`;
  box.innerHTML = head + `<div class="note">Loading daily series…</div>`;
  try {
    const rows = await loadPWdaily(g); if (pop.dataset.gate !== g || !rows || rows.length < 14) { if (pop.dataset.gate === g) box.innerHTML = head; return; }
    const roll = rows.map((r, i) => { const s = rows.slice(Math.max(0, i - 6), i + 1); return {t:r.t, v:d3.mean(s, x => x.n)}; });
    const last = roll[roll.length - 1], yr = d3.mean(rows.slice(0, -7), x => x.n);
    const W = 268, H = 54; const x = d3.scaleTime(d3.extent(roll, r => r.t), [2, W - 4]), y = d3.scaleLinear([0, d3.max(roll, r => r.v) * 1.1], [H - 2, 4]);
    const line = d3.line(r => x(r.t), r => y(r.v))(roll), area = d3.area(r => x(r.t), H - 2, r => y(r.v))(roll);
    const dpct = pct(last.v, yr);
    box.innerHTML = head + `<div style="margin-top:6px">Last 7 days <b class="mono">${fmt1(last.v)}</b>/day, <b class="mono" style="color:${dpct < -10 ? 'var(--closed)' : dpct > 10 ? 'var(--delayed)' : 'var(--open)'}">${sgn(dpct, fmtN)}%</b> vs prior-year average (to ${new Date(last.t).toISOString().slice(0, 10)})</div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Daily transits, 7-day average"><path d="${area}" fill="var(--flow)" opacity=".12"/><path d="${line}" fill="none" stroke="var(--flow)" stroke-width="1.6"/><circle cx="${x(last.t)}" cy="${y(last.v)}" r="3" fill="var(--flow)"/></svg>`;
  } catch (e) { if (pop.dataset.gate === g) box.innerHTML = head + `<div class="note">Daily series unavailable.</div>`; }
}

/* =========================================================================
   AIR CARGO: shift to air and sea-air hubs
   Computed on the page from the latest network result, so it adds no solve time.
   ========================================================================= */
const AIRPORTS = {PVG:[121.81,31.14,'Shanghai Pudong'], HKG:[113.92,22.31,'Hong Kong'], ICN:[126.45,37.46,'Seoul Incheon'], TPE:[121.23,25.08,'Taipei Taoyuan'], NRT:[140.39,35.77,'Tokyo Narita'],
  SIN:[103.99,1.36,'Singapore Changi'], DXB:[55.36,25.25,'Dubai'], CMB:[79.88,7.18,'Colombo'], FRA:[8.57,50.03,'Frankfurt'], AMS:[4.76,52.31,'Amsterdam'], LHR:[-0.45,51.47,'London Heathrow'],
  LAX:[-118.41,33.94,'Los Angeles'], ORD:[-87.90,41.98,'Chicago'], JFK:[-73.78,40.64,'New York JFK'], ANC:[-149.99,61.17,'Anchorage']};
// rate: USD/kg normal; mt: estimated air tonnes a year on the corridor (basis E); sa: sea-air leg direction (ship to a hub, then fly)
const AIR_CORR = [
  {id:'asia-eu', name:'Asia to Europe', lanes:['c1','c2'], rate:3.52, mt:2.7, sa:'out', saRate:{AEJEA:1.8, LKCMB:2.2, SGSIN:2.6}, saTo:'FRA', arcs:[['PVG','FRA'],['HKG','AMS'],['ICN','LHR']], note:'Freightos Air Index, China to North Europe, late December 2025'},
  {id:'eu-asia', name:'Europe to Asia', lanes:['c3','c4'], rate:2.0, mt:1.3, sa:'back', saRate:{AEJEA:1.4, LKCMB:1.2, SGSIN:1.0}, saTo:'PVG', arcs:[], note:'Backhaul, approximate'},
  {id:'asia-na', name:'Asia to North America', lanes:['c5','c6'], rate:6.26, mt:3.0, sa:null, arcs:[['PVG','LAX'],['HKG','ANC'],['ANC','ORD'],['ICN','JFK'],['TPE','LAX'],['NRT','ORD']], note:'Freightos Air Index, China to North America, late December 2025'},
  {id:'na-asia', name:'North America to Asia', lanes:['c7','c8'], rate:2.5, mt:1.0, sa:null, arcs:[], note:'Backhaul, approximate'},
];
const HUB_AP = {AEJEA:'DXB', LKCMB:'CMB', SGSIN:'SIN'}, HUB_NAME = {AEJEA:'Dubai', LKCMB:'Colombo', SGSIN:'Singapore'};
const AIRS = {show:true, spare:10, sens:2, value:30000};
const AIR_SHARE = {air:0.25, sa:0.03}, AIR_CONTEST = 4, SA_XFER = 150, SA_CAP = 2.5;
const capMult = (u, u0) => u >= 0.999 ? 3 : Math.max(0.8, Math.min(3, Math.pow((1 - u0) / (1 - u), 0.8)));
let AIR_RES = null;
function airSolve() {
  if (!SUM || !BASE || !NET || !BASE.hubs || !NET.hubs) return AIR_RES = null;
  const V = AIRS.value, r = PRICE.carry / 100, beta = AIRS.sens, inv = d => V * r * d / 365;
  const out = AIR_CORR.map(c => {
    let w0 = 0, p0 = 0, d0 = 0, w1 = 0, p1 = 0, d1 = 0, mt = 0, str = 0;
    for (const x of SUM.perOD) { if (!c.lanes.includes(x.od.lane.id)) continue; const pay = CLASSES[x.od.cls].payload; mt += x.od.mt; str += x.strandedW * x.od.mt;
      if (x.a) { w0 += x.od.mt; p0 += x.od.mt * x.a.total / pay; d0 += x.od.mt * x.a.days; }
      if (x.b) { const f = x.b.w * x.od.mt; w1 += f; p1 += f * x.b.total / pay; d1 += f * x.b.days; } }
    const sea0 = {perT:p0 / w0, days:d0 / w0}, sea1 = w1 ? {perT:p1 / w1, days:d1 / w1} : null, avail = mt ? Math.max(0, 1 - str / mt) : 1;
    const tot = c.mt * AIR_CONTEST, s0 = {air:AIR_SHARE.air, sa:c.sa ? AIR_SHARE.sa : 0}; s0.sea = 1 - s0.air - s0.sa;
    const gcSea = s => s.perT + inv(s.days + 7), gcAir = m => c.rate * 1000 * m + inv(4);
    const gcSA = (legs, hm) => { let best = null; if (!c.sa || !legs) return best;
      for (const [port, L] of Object.entries(legs[c.sa] || {})) { if (!L) continue; const g = L.perT + SA_XFER + c.saRate[port] * 1000 * hm + inv(L.days + 2 + 1 + 4); if (!best || g < best.gc) best = {gc:g, port, days:L.days + 7}; } return best; };
    // Logit on the extra cost of each mode over sea, in dollars. Each mode's cost weight is beta divided by its normal premium over sea,
    // so a change worth one normal premium moves its odds by e^beta. A slower or dearer sea trip raises the odds of both air and sea-air.
    const sa0 = gcSA(BASE.hubs, 1), lg = Math.log, g0 = gcSea(sea0), thA = beta / Math.max(1, gcAir(1) - g0), thH = sa0 ? beta / Math.max(1, sa0.gc - g0) : 0;
    const ascAir = lg(s0.air / s0.sea) + thA * (gcAir(1) - g0);
    const ascSA = sa0 ? lg(s0.sa / s0.sea) + thH * (sa0.gc - g0) : -Infinity;
    const capA = c.mt * (1 + AIRS.spare / 100), u0A = 1 / (1 + AIRS.spare / 100), saBase = tot * s0.sa, capH = saBase * SA_CAP;
    let sa1 = null;
    const shares = (am, hm) => { sa1 = gcSA(NET.hubs, hm);
      const gs = sea1 ? gcSea(sea1) : g0;   // stranded corridors keep the normal sea cost as the reference; their sea option is removed below
      const uSea = sea1 && avail > 0 ? lg(avail) : -Infinity, uAir = ascAir - thA * (gcAir(am) - gs), uSA = sa1 ? ascSA - thH * (sa1.gc - gs) : -Infinity;
      const mx = Math.max(uSea, uAir, uSA), e = [uSea, uAir, uSA].map(u => u === -Infinity ? 0 : Math.exp(u - mx)), z = e[0] + e[1] + e[2];
      return {sea:e[0] / z, air:e[1] / z, sa:e[2] / z}; };
    // Market clearing: the rate multiplier m solves m = curve(demand(m) / capacity); demand falls as m rises, so bisection finds the single crossing.
    const clear = (f) => { let lo = 0.8, hi = 3; if (f(hi) >= hi) return hi; if (f(lo) <= lo) return lo; for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (f(mid) > mid) lo = mid; else hi = mid; } return (lo + hi) / 2; };
    let am = 1, hm = 1;
    for (let it = 0; it < 6; it++) {
      am = clear(m => capMult(tot * shares(m, hm).air / capA, u0A));
      if (capH) hm = clear(m => capMult(tot * shares(am, m).sa / capH, 1 / SA_CAP));
    }
    const sh = shares(am, hm);
    const airDem = tot * sh.air, saDem = tot * sh.sa;
    return {c, rate0:c.rate, rate1:c.rate * am, am, hm, air0:c.mt, air1:Math.min(airDem, capA), airUnserved:Math.max(0, airDem - capA),
      sa0:saBase, sa1:Math.min(saDem, capH || 0), saUnserved:Math.max(0, saDem - (capH || 0)), hub0:sa0 && sa0.port, hub1:sa1 && sa1.port, saRate1:sa1 ? c.saRate[sa1.port] * hm : null,
      seaOff:tot * (s0.sea - sh.sea), sea0, sea1, avail, tot, gc:{sea:sea1 ? gcSea(sea1) : null, air:gcAir(am), sa:sa1 ? sa1.gc : null}};
  });
  const T = {shift:0, air0:0, air1:0, unserved:0};
  for (const x of out) { T.air0 += x.air0 + x.sa0; T.air1 += x.air1 + x.sa1; T.unserved += x.airUnserved + x.saUnserved; }
  T.shift = T.air1 - T.air0;
  return AIR_RES = {rows:out, T};
}
const apXY = id => [AIRPORTS[id][0], AIRPORTS[id][1]];
const PORT_OF_HUB = Object.fromEntries(Object.entries(HUB_AP).map(([p, a]) => [a, p]));
const fmtMt = v => v < 10 ? v.toFixed(2) : fmt1(v);
const pctTxt = (a, b) => { const v = b ? (a / b - 1) * 100 : 0; return (v >= 0 ? '+' : '−') + fmtN(Math.abs(v)) + '%'; };
// The ship leg of sea-air, drawn on the sea network: Shanghai (or Rotterdam on the way back) to the chosen hub port.
let SA_LEG_CACHE = {net:null, legs:{}};
function seaAirLeg(dir, port) {
  if (SA_LEG_CACHE.net !== NET) SA_LEG_CACHE = {net:NET, legs:{}};
  const k = dir + port; if (k in SA_LEG_CACHE.legs) return SA_LEG_CACHE.legs[k];
  const L = SEAAIR_LEGS[dir], r = bestRoute(L.from, port, L.cls, curScen(), NET.delay, 'cost', null, new Set(), NET.mult[CLASSES[L.cls].seg] || 1, NET.bpMt);
  return SA_LEG_CACHE.legs[k] = r.route ? routeGeoms(r.route).map(x => x.g) : null;
}
function hubStatus(apId) {   // sea-air state of a hub airport across corridors
  const port = PORT_OF_HUB[apId]; if (!port || !AIR_RES) return null;
  return AIR_RES.rows.filter(x => x.c.sa).map(x => { const L = NET.hubs[x.c.sa][port], L0 = BASE.hubs[x.c.sa][port];
    return {x, port, L, L0, chosen:x.hub1 === port, was:x.hub0 === port}; });
}
function drawAir() {
  const R = AIRS.show && AIR_RES ? AIR_RES : null, arcs = [], aps = new Set(), labs = [];
  if (R) {
    for (const x of R.rows) {
      const w = Math.min(5.5, 1.3 + 3 * Math.max(0, x.am - 1)), up = x.am > 1.1;
      x.c.arcs.forEach(([a, b], k) => { arcs.push({x, cls:'air' + (up ? ' hot' : ''), w, g:{type:'LineString', coordinates:[apXY(a), apXY(b)]}, kind:'corr'}); aps.add(a); aps.add(b);
        if (k === 0 && Math.abs(x.am - 1) > 0.02) labs.push({at:d3.geoInterpolate(apXY(a), apXY(b))(0.5), t:`$${x.rate1.toFixed(2)}/kg ${pctTxt(x.rate1, x.rate0)}`, hot:up}); });
      if (x.hub1 && x.sa1 > 0.02) { const h = HUB_AP[x.hub1], hot = x.sa1 > x.sa0 * 1.2;
        arcs.push({x, cls:'air sa' + (hot ? ' hot' : ''), w:hot ? 2.4 : 1.3, g:{type:'LineString', coordinates:[apXY(h), apXY(x.c.saTo)]}, kind:'sa'});
        for (const g of seaAirLeg(x.c.sa, x.hub1) || []) arcs.push({x, cls:'air saleg' + (hot ? ' hot' : ''), w:hot ? 2.2 : 1.2, g, kind:'saleg'});
        aps.add(h); aps.add(x.c.saTo);
        if (Math.abs(x.sa1 - x.sa0) > 0.05 * x.sa0 || x.hub1 !== x.hub0) labs.push({at:d3.geoInterpolate(apXY(h), apXY(x.c.saTo))(0.45), t:`sea-air via ${HUB_NAME[x.hub1]} ${pctTxt(x.sa1, x.sa0)}`, hot}); }
    }
    for (const h of Object.values(HUB_AP)) aps.add(h);
  }
  const data = [...arcs, ...arcs.map(a => ({...a, hit:true}))];
  L.air.selectAll('path').data(data).join(en => { const p = en.append('path'); p.append('title'); return p; })
    .attr('class', d => d.hit ? 'air-hit' : d.cls).style('stroke-width', d => d.hit ? '12px' : d.w + 'px').attr('d', d => gpath(d.g))
    .on('click', (ev, d) => { ev.stopPropagation(); openAirCorrPop(d.x, ev); })
    .select('title').text(d => d.kind === 'corr' ? `${d.x.c.name} air freight: $${d.x.rate1.toFixed(2)}/kg (normal $${d.x.rate0.toFixed(2)}). Click for details`
      : d.kind === 'sa' ? `Sea-air via ${HUB_NAME[d.x.hub1]}, flight leg: ${fmt1(d.x.sa1)} Mt/yr (normal ${fmt1(d.x.sa0)}). Click for details` : `Sea-air ship leg to ${HUB_NAME[d.x.hub1]}. Click for details`);
  const cut = id => { const st = hubStatus(id); return st && st.length && st.every(s => !s.L); };
  L.air.selectAll('g.ap').data([...aps], d => d).join(en => { const g = en.append('g').attr('class', 'ap').attr('tabindex', 0).attr('role', 'button');
      g.append('rect').attr('class', 'hit').attr('x', -9).attr('y', -9).attr('width', 18).attr('height', 18); g.append('rect').attr('class', 'm').attr('x', -3.5).attr('y', -3.5).attr('width', 7).attr('height', 7); g.append('text').attr('x', 7).attr('y', -6); return g; })
    .classed('hub', d => !!PORT_OF_HUB[d]).classed('cut', d => cut(d))
    .attr('aria-label', d => `${AIRPORTS[d][2]} airport`)
    .on('click', (ev, d) => { ev.stopPropagation(); openAirportPop(d, ev); })
    .on('keydown', (ev, d) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openAirportPop(d, ev); } })
    .on('mouseenter', (ev, d) => showTip(ev, `${AIRPORTS[d][2]} (${d})${PORT_OF_HUB[d] ? ' · sea-air hub' : ''}${cut(d) ? ' · cut off' : ''}`)).on('mouseleave', hideTip)
    .select('text').text(d => zoomK > 2.5 ? d : '');
  L.air.selectAll('g.alab').data(labs).join(en => { const g = en.append('g').attr('class', 'alab'); g.append('text'); return g; })
    .classed('hot', d => d.hot).attr('data-at', d => d.at.join(',')).select('text').text(d => d.t);
  placeAir();
  const btn = document.getElementById('airBtn'); if (btn) btn.setAttribute('aria-pressed', AIRS.show);
}
function placeAir() {
  L.air.selectAll('g.ap').attr('transform', d => { const xy = proj(apXY(d)); return `translate(${xy[0]},${xy[1]}) scale(${1 / zoomK})`; }).select('text').text(d => zoomK > 2.5 ? d : '');
  L.air.selectAll('g.alab').attr('transform', d => { const xy = proj(d.at); return `translate(${xy[0]},${xy[1]}) scale(${1 / zoomK})`; });
}
function airCorrRows(list) {
  return `<table class="tbl" style="margin-top:6px"><thead><tr><th>Corridor</th><th>$/kg</th><th>Air Mt</th><th>Sea-air Mt</th></tr></thead><tbody>${list.map(x => `<tr><td>${x.c.name}${x.airUnserved + x.saUnserved > 0.05 ? ' <span class="badge crit">full</span>' : x.am > 1.1 ? ' <span class="badge warn">tight</span>' : ''}</td>
    <td>${x.rate0.toFixed(2)}${Math.abs(x.am - 1) > 0.005 ? ` → <span class="${x.am > 1 ? 'up' : 'dn'}">${x.rate1.toFixed(2)}</span>` : ''}</td>
    <td>${fmtMt(x.air0)}${Math.abs(x.air1 - x.air0) > 0.05 ? ` → <span class="${x.air1 > x.air0 ? 'up' : ''}">${fmtMt(x.air1)}</span>` : ''}</td>
    <td>${x.c.sa ? fmtMt(x.sa0) + (Math.abs(x.sa1 - x.sa0) > 0.02 ? ` → <span class="${x.sa1 > x.sa0 ? 'up' : ''}">${fmtMt(x.sa1)}</span>` : '') : '–'}</td></tr>`).join('')}</tbody></table>`;
}
function airPopButtons() {
  pop.querySelector('.close').onclick = closePop;
  const b = pop.querySelector('[data-goair]'); if (b) b.onclick = () => { closePop(); setTab('network'); const h = [...document.querySelectorAll('#pane-network h4')].find(x => x.textContent.includes('Shift to air')); if (h) h.scrollIntoView({block:'start'}); };
}
function openAirportPop(id, ev) {
  if (!AIR_RES) return; hideTip(); pop.dataset.gate = '';
  const [lon, lat, name] = AIRPORTS[id], serves = AIR_RES.rows.filter(x => x.c.arcs.some(([a, b]) => a === id || b === id) || x.c.saTo === id);
  const hs = hubStatus(id);
  const hubTxt = hs ? hs.map(s => `<li><b>${s.x.c.name}</b> (ship from ${PORT[SEAAIR_LEGS[s.x.c.sa].from].name}): ${!s.L ? `<span class="bad">cut off</span>, no sea route to ${PORT[s.port].name} in this scenario${s.L0 ? '' : ' (none normally either)'}`
    : `${fmt1(s.L.days)} days by sea${s.L0 && Math.abs(s.L.days - s.L0.days) > 0.3 ? ` (normally ${fmt1(s.L0.days)})` : ''}, then a ${s.x.c.saRate[s.port] ? '$' + (s.x.c.saRate[s.port] * (s.chosen ? s.x.hm : 1)).toFixed(2) + '/kg' : ''} flight. ${s.chosen ? `<b>In use</b>: ${fmt1(s.x.sa1)} Mt/yr${s.was ? '' : ` (normally ${HUB_NAME[s.x.hub0] || 'none'})`}` : s.was ? 'Normally the best hub, now passed over' : 'Available, not the cheapest hub'}`}</li>`).join('') : '';
  pop.innerHTML = `<button class="close" aria-label="Close">×</button><h3>${esc(name)} (${id})</h3><div class="sub">Cargo airport${hs ? ' · sea-air hub' : ''}</div>
    ${serves.length ? `<p class="note" style="margin:6px 0 0">Air corridors through this airport:</p>${airCorrRows(serves)}` : ''}
    ${hs ? `<p class="note" style="margin:8px 0 2px">As a sea-air hub, cargo arrives by ship at ${PORT[PORT_OF_HUB[id]].name} and flies on:</p><ul class="knock">${hubTxt}</ul>` : ''}
    <div class="grid2" style="margin-top:8px"><button class="btn" data-goair>Open the Shift to air table</button></div>`;
  airPopButtons(); placePop(ev);
}
function openAirCorrPop(x, ev) {
  hideTip(); pop.dataset.gate = '';
  const why = x.avail < 0.999 ? `${fmtN((1 - x.avail) * 100)}% of the sea cargo on this corridor has no route, so it can only fly or go sea-air.`
    : x.sea1 && x.sea1.days - x.sea0.days > 0.5 ? `Ships take ${fmt1(x.sea1.days - x.sea0.days)} more days, so slow sea cargo costs more in inventory and some of it switches.` : 'Sea routes are about normal.';
  pop.innerHTML = `<button class="close" aria-label="Close">×</button><h3>${x.c.name} by air</h3><div class="sub">Starting rate: ${x.c.note}</div>
    ${airCorrRows([x])}
    <p class="note" style="margin:8px 0 0">${why} ${x.hub1 ? `Sea-air goes via ${HUB_NAME[x.hub1]}${x.hub0 && x.hub0 !== x.hub1 ? `, normally ${HUB_NAME[x.hub0]}` : ''}.` : x.c.sa ? 'No sea-air hub can be reached.' : ''} ${x.airUnserved > 0.05 ? `<b>${fmt1(x.airUnserved)} Mt/yr</b> wants to fly but finds no space.` : ''}</p>
    <div class="grid2" style="margin-top:8px"><button class="btn" data-goair>Open the Shift to air table</button></div>`;
  airPopButtons(); placePop(ev);
}
function airHtml() {
  const R = AIR_RES; if (!R) return '';
  const rows = R.rows;
  return `<div><h4>Shift to air</h4><p class="note">When sea gets slower or dearer, some high-value cargo flies instead, or sails to a hub such as Dubai, Colombo or Singapore and flies on from there (sea-air). Air capacity is limited, so rates climb as demand moves over.</p>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Corridor</th><th>Air $/kg</th><th>Air Mt/yr</th><th>Sea-air Mt/yr</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td>${x.c.name}${x.airUnserved + x.saUnserved > 0.05 ? ' <span class="badge crit">air full</span>' : x.am > 1.1 ? ' <span class="badge warn">tight</span>' : ''}<div class="note">${x.avail < 0.999 ? fmtN((1 - x.avail) * 100) + '% of sea cargo stranded. ' : ''}${x.hub1 ? 'Best hub: ' + HUB_NAME[x.hub1] + (x.hub0 && x.hub0 !== x.hub1 ? ` (normally ${HUB_NAME[x.hub0]})` : '') : x.c.sa ? 'No sea-air hub reachable' : 'No sea-air option modeled'}</div></td>
      <td>${x.rate0.toFixed(2)}${Math.abs(x.am - 1) > 0.005 ? `<br><span class="${x.am > 1 ? 'up' : 'dn'}">${x.rate1.toFixed(2)}</span>` : ''}</td>
      <td>${fmt1(x.air0)}${Math.abs(x.air1 - x.air0) > 0.05 ? `<br><span class="${x.air1 > x.air0 ? 'up' : ''}">${fmt1(x.air1)}</span>` : ''}</td>
      <td>${x.c.sa ? fmtMt(x.sa0) + (Math.abs(x.sa1 - x.sa0) > 0.02 ? `<br><span class="${x.sa1 > x.sa0 ? 'up' : ''}">${fmtMt(x.sa1)}</span>` : '') : '–'}</td></tr>`).join('')}
    </tbody></table></div><p class="note">Second figures are the scenario. Air tonnage per corridor is an estimate (basis E). Rates start from the Freightos Air Index; the model then moves them with demand against ${AIRS.spare}% spare belly and freighter capacity. Sea-air hubs can handle up to ${SA_CAP}× their normal volume.${R.T.unserved > 0.05 ? ` <b>${fmt1(R.T.unserved)} Mt/yr</b> wants to fly but finds no space even at triple rates.` : ''}</p></div>`;
}
function airSettingsHtml() {
  return `<div class="toggle"><span>Spare air cargo capacity<small>Belly and freighter space free to absorb cargo leaving sea, as a share of normal air volume</small></span><span class="mono"><input id="nas" type="range" min="0" max="40" step="5" value="${AIRS.spare}" style="width:110px;vertical-align:middle"> <span id="nasv">${AIRS.spare}%</span></span></div>
    <div class="toggle"><span>Shift to air sensitivity<small>How readily shippers switch mode when costs change</small></span><span class="mono"><input id="nase" type="range" min="0.5" max="4" step="0.25" value="${AIRS.sens}" style="width:110px;vertical-align:middle"> <span id="nasev">${AIRS.sens}</span></span></div>
    <div class="toggle"><span>Value of air-contestable cargo (USD/t)<small>Electronics, fashion, parts: drives how much a slower sea trip costs in tied-up inventory</small></span><input id="nav" type="number" min="5000" max="200000" step="5000" value="${AIRS.value}" style="width:100px;height:30px;border:1px solid var(--line);border-radius:4px;background:var(--raise);padding:0 8px;font-family:var(--f-mono)"></div>`;
}
function bindAirSettings(root) {
  const q = s => root.querySelector(s); if (!q('#nas')) return;
  const redo = () => { airSolve(); drawAir(); renderNetwork(); if (S.tab === 'prices') renderPrices(); runVoyage(); };
  q('#nas').oninput = e => { q('#nasv').textContent = e.target.value + '%'; }; q('#nas').onchange = e => { AIRS.spare = +e.target.value; redo(); };
  q('#nase').oninput = e => { q('#nasev').textContent = e.target.value; }; q('#nase').onchange = e => { AIRS.sens = +e.target.value; redo(); };
  q('#nav').onchange = e => { AIRS.value = Math.min(200000, Math.max(5000, +e.target.value || 30000)); redo(); };
}
function airVoyageHtml(R, main) {
  if (!AIR_RES || CLASSES[R.cls].cargo !== 'container' || !main || !main.m) return '';
  const x = AIR_RES.rows.find(r => r.c.lanes.some(id => { const l = LANES.find(z => z.id === id); return l.o.includes(R.o) && l.d.includes(R.d); }));
  if (!x) return '';
  const CG = setCargoCost(R), V = CG.value, r = PRICE.carry / 100, inv = d => V * r * d / 365, seaT = main.m.total / CG.t, seaD = main.m.days + 7;
  const opts = [{n:'Sea, this route', d:seaD, f:seaT, i:inv(seaD)}, {n:'Air', d:4, f:x.rate1 * 1000, i:inv(4)}];
  if (x.hub1 && x.gc.sa != null) { const L = NET.hubs[x.c.sa][x.hub1]; opts.push({n:`Sea-air via ${HUB_NAME[x.hub1]}`, d:L.days + 7, f:L.perT + SA_XFER + x.saRate1 * 1000, i:inv(L.days + 7)}); }
  return `<div><h4>Other modes for this cargo</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Mode</th><th>Door days</th><th>Freight $/t</th><th>Inventory $/t</th></tr></thead><tbody>
    ${opts.map(o => `<tr><td>${o.n}</td><td>${fmt1(o.d)}</td><td>${fmtN(o.f)}</td><td>${fmtN(o.i)}</td></tr>`).join('')}
    </tbody></table></div><p class="note">For ${esc(CG.type.name.toLowerCase())} worth $${fmtN(V)}/t. Door days add about a week of port and inland time to sea and sea-air. Air rates are scenario rates for ${x.c.name.toLowerCase()}. Bulk cargo never flies; this only matters for the top slice of container trade.</p></div>`;
}

/* ---------- Resizable side panel: drag the divider, arrow keys when focused, double-click to reset ---------- */
(function () {
  const sp = document.getElementById('splitter'), panel = document.querySelector('.panel'), rootEl = document.documentElement;
  if (!sp || !panel) return;
  const DEF = 440, MIN = 340, max = () => Math.max(MIN, Math.min(window.innerWidth - 360, Math.round(window.innerWidth * 0.75)));
  const set = w => { w = Math.round(Math.max(MIN, Math.min(max(), w))); rootEl.style.setProperty('--panel-w', w + 'px'); sp.setAttribute('aria-valuenow', w); return w; };
  const save = w => { try { localStorage.setItem('cp-panel-w', String(w)); } catch (e) {} };
  const settle = () => { RESIZING = false; mapwrap.classList.remove('zooming'); drawStatic(); setTab(S.tab); };
  try { const w = +localStorage.getItem('cp-panel-w'); if (w) set(w); } catch (e) {}
  sp.setAttribute('aria-valuemin', MIN);
  let x0 = 0, w0 = 0;
  sp.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); sp.setPointerCapture(e.pointerId); x0 = e.clientX; w0 = panel.getBoundingClientRect().width;
    RESIZING = true; sp.classList.add('drag'); document.body.classList.add('resizing'); mapwrap.classList.add('zooming'); });
  sp.addEventListener('pointermove', e => { if (!sp.hasPointerCapture(e.pointerId)) return; set(w0 + (x0 - e.clientX)); });
  const end = e => { if (!sp.hasPointerCapture(e.pointerId)) return; sp.releasePointerCapture(e.pointerId); sp.classList.remove('drag'); document.body.classList.remove('resizing');
    save(set(panel.getBoundingClientRect().width)); settle(); };
  sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
  sp.addEventListener('dblclick', () => { save(set(DEF)); settle(); });
  sp.addEventListener('keydown', e => { const st = e.shiftKey ? 80 : 24; let w = panel.getBoundingClientRect().width;
    if (e.key === 'ArrowLeft') w += st; else if (e.key === 'ArrowRight') w -= st; else if (e.key === 'Home') w = DEF; else return;
    e.preventDefault(); save(set(w)); clearTimeout(sp._t); sp._t = setTimeout(settle, 250); });
  window.addEventListener('resize', () => set(panel.getBoundingClientRect().width));
})();

/* =========================================================================
   INVEST TAB: optimal capacity investment under disruption risk
   ========================================================================= */
const paneI = document.getElementById('pane-invest');
const INV_SCEN = [
  {id:'redsea', name:'Red Sea closed (Bab el-Mandeb)', gates:{babm:{status:'closed'}}, p:15, mo:6},
  {id:'suez', name:'Suez Canal blocked', gates:{suez:{status:'closed'}}, p:5, mo:1},
  {id:'hormuz', name:'Strait of Hormuz closed', gates:{hormuz:{status:'closed'}}, p:3, mo:3},
  {id:'drought', name:'Panama drought (12-day delays)', gates:{panama:{status:'delayed', delay:12}}, p:20, mo:6},
  {id:'malacca', name:'Strait of Malacca closed', gates:{malacca:{status:'closed'}}, p:1, mo:1},
  {id:'bosporus', name:'Turkish Straits closed', gates:{bosporus:{status:'closed'}}, p:3, mo:1},
  {id:'taiwan', name:'Taiwan Strait closed', gates:{taiwan:{status:'closed'}}, p:2, mo:3},
];
const INV = {on:Object.fromEntries(INV_SCEN.map(s => [s.id, true])), p:Object.fromEntries(INV_SCEN.map(s => [s.id, s.p])), mo:Object.fromEntries(INV_SCEN.map(s => [s.id, s.mo])),
  proj:Object.fromEntries(PROJECTS.map(p => [p.id, true])), budget:10, rate:8, life:25, lambda:150, res:null, key:'', running:false};
const invCrf = () => { const r = INV.rate / 100, n = INV.life; return r ? r / (1 - Math.pow(1 + r, -n)) + 0.02 : 1 / n + 0.02; };   // annualized capital charge plus 2% upkeep
const invKey = () => JSON.stringify([INV.on, INV.p, INV.mo, INV.proj, INV.budget, INV.rate, INV.life, INV.lambda, settingsKey(), S.depth, S.slack]);
const invW = id => INV.on[id] ? INV.p[id] / 100 * INV.mo[id] / 12 : 0;
function runInvest() {
  if (INV.running) return;
  const scenarios = INV_SCEN.filter(s => INV.on[s.id]).map(s => ({id:s.id, gates:s.gates, w:invW(s.id)}));
  const projects = PROJECTS.filter(p => INV.proj[p.id]).map(p => p.id);
  if (!scenarios.length || !projects.length) return;
  INV.running = true; const t0 = performance.now(); renderInvest();
  engineCall({type:'invest', settings:{...engineSettings(), gates:JSON.parse(JSON.stringify(OPEN_SCEN.gates))}, scenarios, projects, lambda:INV.lambda, iters:5, budget:INV.budget, crf:invCrf()}, m => {
    const el = paneI.querySelector('#iprog'); if (!el) return; const s = (performance.now() - t0) / 1000;
    el.textContent = `Re-solving the network: ${m.i} of about ${m.n} runs${m.i > 3 ? `, about ${Math.max(1, Math.ceil(s / m.i * (m.n - m.i)))} s left` : ''}`; }, 'batch')
    .then(r => { INV.running = false; INV.res = r.out; INV.key = invKey(); renderInvest(); })
    .catch(e => { INV.running = false; const el = paneI.querySelector('#iprog'); if (el) el.textContent = 'The investment run failed: ' + e.message; });
}
function renderInvest() {
  if (!paneI) return;
  const R = INV.res, stale = R && INV.key !== invKey(), crf = invCrf();
  const projName = id => PROJECTS.find(p => p.id === id).name, scName = id => id === 'normal' ? 'Normal operations' : INV_SCEN.find(s => s.id === id).name;
  const wSum = INV_SCEN.reduce((a, s) => a + invW(s.id), 0);
  const capexOf = p => R ? (R.proj.find(x => x.id === p.id) || {}).capex ?? projCapex(p, R.baseShips) : (BASE ? projCapex(p, BASE.ships) : p.capex || 0);
  paneI.innerHTML = `
    <div><p class="eyebrow">Capacity investment</p><h2>Where should the next dollar of resilience go?</h2>
      <p class="lede">Pick disruption scenarios with a yearly probability and duration, and a set of candidate projects. For every project and scenario the network is re-solved with the project in place. Each project's expected yearly benefit is the probability-weighted saving in shipping cost, plus the value of cargo it keeps moving. The best set of projects within the budget is then re-solved together, so projects that cure the same closure don't get counted twice.</p></div>
    <div><h4>Disruption scenarios</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Scenario</th><th>Chance a year</th><th>Months</th><th>Weight</th></tr></thead><tbody>
      ${INV_SCEN.map(s => `<tr><td><label style="display:flex;gap:6px;align-items:center;font-family:var(--f-body)"><input type="checkbox" data-ion="${s.id}" ${INV.on[s.id] ? 'checked' : ''}>${s.name}</label></td>
        <td><input class="inum" data-ip="${s.id}" type="number" min="0" max="100" step="1" value="${INV.p[s.id]}">%</td><td><input class="inum" data-imo="${s.id}" type="number" min="0.25" max="12" step="0.25" value="${INV.mo[s.id]}"></td><td>${(invW(s.id) * 100).toFixed(2)}%</td></tr>`).join('')}
    </tbody></table></div><p class="note">Weight = chance a year × months ÷ 12, the expected share of a year spent in that scenario (${(wSum * 100).toFixed(1)}% in all; the rest is normal operations). The defaults are illustrative judgments, not forecasts. Set them to your own view.</p></div>
    <div><h4>Candidate projects</h4><div class="tblwrap"><table class="tbl"><thead><tr><th>Project</th><th>Capex</th><th>Per year</th></tr></thead><tbody>
      ${PROJECTS.map(p => { const cx = capexOf(p); return `<tr><td><label style="display:flex;gap:6px;align-items:flex-start;font-family:var(--f-body)"><input type="checkbox" data-iproj="${p.id}" ${INV.proj[p.id] ? 'checked' : ''} style="margin-top:3px"><span>${p.name}<div class="note">${esc(p.note)}</div></span></label></td><td>$${fmt1(cx)}B</td><td>${money(cx * 1e9 * crf)}</td></tr>`; }).join('')}
    </tbody></table></div><p class="note">Per year is the capital charge at ${INV.rate}% over ${INV.life} years plus 2% upkeep. Fleet costs scale with today's fleet, so they change with the market share setting.</p></div>
    <div><h4>Settings</h4>
      <div class="toggle"><span>Budget (USD billion)<small>Total capital the portfolio may spend</small></span><input class="inum" id="ib" type="number" min="0" max="100" step="0.5" value="${INV.budget}" style="width:80px"></div>
      <div class="toggle"><span>Discount rate (%)</span><input class="inum" id="ir" type="number" min="0" max="20" step="0.5" value="${INV.rate}" style="width:80px"></div>
      <div class="toggle"><span>Asset life (years)</span><input class="inum" id="il" type="number" min="5" max="60" step="1" value="${INV.life}" style="width:80px"></div>
      <div class="toggle"><span>Loss per tonne of stranded cargo (USD)<small>Economic cost of trade that cannot move or can't find a ship, beyond its freight</small></span><input class="inum" id="ilam" type="number" min="0" max="5000" step="10" value="${INV.lambda}" style="width:80px"></div>
    </div>
    <div class="rbar"><button class="btn primary" id="irun" ${INV.running ? 'disabled' : ''}>${R ? 'Run again' : 'Find the best portfolio'}</button><span class="note" id="iprog">${INV.running ? 'Starting…' : stale ? 'Inputs changed since the last run. Run again to update.' : R ? '' : `About ${(PROJECTS.filter(p => INV.proj[p.id]).length + 1) * (INV_SCEN.filter(s => INV.on[s.id]).length + 1)} network solves; around a minute.`}</span></div>
    ${R ? investResultsHtml(R, stale, projName, scName) : ''}`;
  const q = s => paneI.querySelector(s);
  const upd = () => { renderInvest(); };
  paneI.querySelectorAll('[data-ion]').forEach(el => el.onchange = () => { INV.on[el.dataset.ion] = el.checked; upd(); });
  paneI.querySelectorAll('[data-ip]').forEach(el => el.onchange = () => { INV.p[el.dataset.ip] = Math.max(0, Math.min(100, +el.value || 0)); upd(); });
  paneI.querySelectorAll('[data-imo]').forEach(el => el.onchange = () => { INV.mo[el.dataset.imo] = Math.max(0.25, Math.min(12, +el.value || 1)); upd(); });
  paneI.querySelectorAll('[data-iproj]').forEach(el => el.onchange = () => { INV.proj[el.dataset.iproj] = el.checked; upd(); });
  q('#ib').onchange = e => { INV.budget = Math.max(0, +e.target.value || 0); upd(); };
  q('#ir').onchange = e => { INV.rate = Math.max(0, Math.min(20, +e.target.value || 0)); upd(); };
  q('#il').onchange = e => { INV.life = Math.max(5, Math.min(60, +e.target.value || 25)); upd(); };
  q('#ilam').onchange = e => { INV.lambda = Math.max(0, +e.target.value || 0); upd(); };
  q('#irun').onclick = runInvest;
}
function investResultsHtml(R, stale, projName, scName) {
  const pf = R.pf, chosen = new Set(pf.ids), rows = R.proj.slice().sort((a, b) => b.net - a.net);
  const bcr = x => x.yearly > 0 ? x.benefit / x.yearly : 0;
  const sumStand = pf.ids.reduce((a, id) => a + R.proj.find(x => x.id === id).benefit, 0);
  const byS = pf.by.filter(x => Math.abs(x.d) > 1e5).sort((a, b) => b.d - a.d), maxB = Math.max(1, ...byS.map(x => Math.abs(x.d)));
  return `<div style="${stale ? 'opacity:.55' : ''}">
    <h4>Recommended portfolio</h4>
    ${pf.ids.length ? `<div class="kpis">
      <div class="kpi"><div class="v">$${fmt1(pf.capex)}B</div><div class="l">Capital spent of $${fmt1(INV.budget)}B budget</div></div>
      <div class="kpi"><div class="v ${pf.benefit > 0 ? 'dn' : ''}">${money(pf.benefit)}</div><div class="l">Expected benefit a year</div></div>
      <div class="kpi"><div class="v">${money(pf.yearly)}</div><div class="l">Cost a year (capital plus upkeep)</div></div>
      <div class="kpi"><div class="v ${pf.net > 0 ? 'dn' : 'up'}">${money(pf.net, true)}</div><div class="l">Net a year · benefit ÷ cost ${fmt1(bcr(pf))}</div></div></div>
      <p class="note" style="margin-top:8px">Build: <b>${pf.ids.map(projName).join('</b>, <b>')}</b>.${sumStand > pf.benefit * 1.03 ? ` Built together they return ${money(pf.benefit)} a year, ${money(sumStand - pf.benefit)} less than their stand-alone values added up, because they cure some of the same closures.` : ''}</p>
      ${pf.marginal && Object.keys(pf.marginal).length ? `<p class="note">Value each adds on top of the others: ${pf.ids.map(id => `${projName(id)} ${money(pf.marginal[id])} a year (cost ${money(R.proj.find(x => x.id === id).yearly)})${pf.marginal[id] < R.proj.find(x => x.id === id).yearly ? ' <span class="badge warn">not worth it in this set</span>' : ''}`).join('; ')}.</p>` : ''}
      ${byS.length ? `<p class="note" style="margin:8px 0 4px">Where the portfolio's benefit comes from:</p>${byS.map(x => `<div class="field" style="grid-template-columns:1fr 150px"><span>${scName(x.id)}</span><span class="mono" style="text-align:right">${money(x.d)}<div class="bar"><i style="width:${(Math.abs(x.d) / maxB * 100).toFixed(1)}%;background:${x.d >= 0 ? 'var(--open)' : 'var(--closed)'}"></i></div></span></div>`).join('')}` : ''}`
    : `<div class="empty">No project pays for itself under these assumptions. Raise the scenario probabilities, the loss per stranded tonne or the budget, or lower the discount rate, and run again.</div>`}
    <h4 style="margin-top:14px">Every project on its own</h4>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Project</th><th>Benefit/yr</th><th>Cost/yr</th><th>B÷C</th></tr></thead><tbody>
      ${rows.map(x => { const top = x.by.filter(b => b.d > 1e5).sort((a, b) => b.d - a.d)[0]; return `<tr><td>${projName(x.id)} ${chosen.has(x.id) ? '<span class="badge ok">in portfolio</span>' : ''}<div class="note">$${fmt1(x.capex)}B capex${top ? ` · mostly ${scName(top.id).toLowerCase()}` : Math.abs(x.benefit) > 5e4 ? ' · small benefit' : ' · no measurable benefit'}${x.by.some(b => b.strand > 0.5) ? ` · keeps ${fmtN(Math.max(...x.by.map(b => b.strand)))} Mt moving at most` : ''}</div></td>
        <td class="${x.benefit > x.yearly ? 'dn' : ''}">${money(x.benefit)}</td><td>${money(x.yearly)}</td><td class="${bcr(x) >= 1 ? 'dn' : bcr(x) < 0.5 ? 'up' : ''}">${fmt1(bcr(x))}</td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="note">Benefit is the expected saving a year, weighted by scenario: lower shipping cost (shorter routes, lower charter rates, shorter queues) plus $${fmtN(INV.lambda)} for each tonne that would otherwise be stranded or left without a ship. B÷C above 1 means the project pays for itself. The portfolio is the set with the highest stand-alone net benefit that fits the budget, found by checking every combination, then re-solved as a set. Projects cost no shipping money in normal years, but a bigger Suez or Panama Canal also trims everyday queues, which counts too.</p></div>`;
}

/* =========================================================================
   TABS & BOOT
   ========================================================================= */
function setTab(t) { S.tab = t; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  ['voyage','network','stress','invest','prices','history','timeline','exposure','method'].forEach(k => document.getElementById('pane-' + k).hidden = k !== t);
  if (t === 'stress') renderStress(); if (t === 'invest') renderInvest(); if (t === 'prices') renderPrices(); if (t === 'history') renderHistory(); if (t === 'timeline') renderTimeline(); if (t === 'voyage') runVoyage(); try { localStorage.setItem('cp-tab', t); } catch (e) {} }
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
renderLegend(); renderStrip(); renderVoyageForm(); renderMethod(); renderStress();
drawStatic();
loadLand('data/land-110m.json?v=' + APP_V, false);
// Open on a live example: the Red Sea crisis, so the first frame shows rerouting.
loadReplay(EVENTS.find(e => e.id === 'redsea'), EVENT_PEAK.redsea);
try { const t = localStorage.getItem('cp-tab'); if (t) setTab(t); } catch (e) {}
loadPWdb();
