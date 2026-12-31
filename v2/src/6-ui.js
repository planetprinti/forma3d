/* ============ mouse e tocco ============ */
let down = null, lastClick = { t: 0, x: 0, y: 0 }, hoverReq = false, lastMove = null;
canvas.addEventListener('pointerdown', e => {
  hidePop();
  if (e.button !== 0) return;
  if (tc.axis) return;   // sul gizmo: ci pensa TransformControls
  down = { x: e.clientX, y: e.clientY, t: performance.now(), drag: null, moved: false };
  if (S.tool !== 'select') return;
  setRay(e);
  if (arrow.visible && ray.intersectObject(arrow, true).some(h => h.object.userData.arrowHit)) {
    const spec = ARW; if (!spec) return;
    const s0 = axisParam(e, spec.B, spec.N); if (s0 === null) return;
    orbit.enabled = false; canvas.setPointerCapture(e.pointerId);
    pushUndo(); let f = spec.f, isNew = false;
    if (!f) { f = newExtrude(0); isNew = true; }
    down.drag = { kind: 'arrow', f, s0, d0: f.d, B: spec.B, N: spec.N, isNew, t: camera.position.distanceTo(spec.B) };
    return;
  }
  const it = pickAt(e);
  if (it && (it.k === 'pt' || it.k === 'crv') && (S.cur === it.sk || S.sel.some(s => sameItem(s, it)))) {
    const f = feat(it.sk); orbit.enabled = false; canvas.setPointerCapture(e.pointerId);
    down.drag = { kind: 'sk', it, f, P: skPlaneOf(it.sk), started: false, orig: JSON.parse(JSON.stringify({ pts: f.pts, curves: f.curves })) };
  }
}, true);
canvas.addEventListener('pointermove', e => {
  lastMove = e;
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) down.moved = true;
  const dr = down?.drag;
  if (dr?.kind === 'arrow') {
    const s = axisParam(e, dr.B, dr.N); if (s === null) return;
    const step = Math.max(0.1, niceStep(pxAt(dr.t) * 4));
    const d = Math.round((dr.d0 + s - dr.s0) / step) * step;
    live(() => { const f = dr.f; const sg = Math.sign(f.d) || 1; f.d = r6(d); if (!f.opUser || Math.sign(f.d) !== sg || true) resolveOp(f); opChanged(f); });
    return;
  }
  if (dr?.kind === 'sk') { if (!down.moved) return; if (!dr.started) { dr.started = true; pushUndo(); } skDrag(e, dr); return; }
  if (down) return;
  if (!hoverReq) { hoverReq = true; requestAnimationFrame(() => { hoverReq = false; onHover(lastMove); }); }
});
function onHover(e) {
  if (!e) return;
  if (S.tool !== 'select') { const d = drawPoint(e); if (DR.pts.length) drawPreview(d); else { drawPreview(d); const h = d && !d.sk && d.attach ? { k: 'face', b: d.attach.body, g: findFace(VIEW.bodies.get(d.attach.body).mi, d.attach.n, d.attach.pt) } : null; if (JSON.stringify(h) !== JSON.stringify(S.hover)) { S.hover = h; syncHighlight(); } } return; }
  if (tc.axis || tc.dragging) return;
  const it = pickActive(e); let h = it ? { ...it } : null;
  if (h?.k === 'face' && S.sel.some(s => s.k === 'body' && s.b === h.b)) h = null;
  const key = x => x ? JSON.stringify([x.k, x.sk, x.c, x.p, x.b, x.g, x.ci, x.k === 'reg' ? x.pt : 0]) : '';
  if (key(h) !== key(S.hover)) { S.hover = h; syncSketches(); syncHighlight(); }
}
canvas.addEventListener('pointerleave', () => { if (S.hover) { S.hover = null; syncSketches(); syncHighlight(); } if (S.tool !== 'select' && !DR.pts.length) drawPreview(null); });
addEventListener('pointerup', e => {
  if (!down) return; const d = down; down = null; orbit.enabled = true;
  const dr = d.drag;
  if (dr?.kind === 'arrow') {
    liveFn?.(); liveFn = null; const f = dr.f;
    if (Math.abs(f.d) < 1e-6 && dr.isNew) { DOC.feats = DOC.feats.filter(x => x !== f); delete DOC.props[f.id]; UNDO.pop(); S.active = null; refresh(); return; }
    if (Math.abs(f.d - dr.d0) < 1e-9 && !dr.isNew) { UNDO.pop(); return; }
    resolveOp(f); opChanged(f); changed(); return;
  }
  if (dr?.kind === 'sk' && dr.started) { liveFn?.(); liveFn = null; changed(); return; }
  if (e.target !== canvas || d.moved || e.button !== 0) return;
  if (S.tool !== 'select') { drawClick(e); return; }
  const now = performance.now(), dbl = now - lastClick.t < 380 && Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 8;
  lastClick = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
  const add = e.shiftKey || e.ctrlKey || e.metaKey, it = pickActive(e);
  if (!it) { if (!add) { endActive(); clearSel(); S.cur = null; refresh(); } return; }
  if (S.active && activePick(it)) return;
  if (dbl && (it.k === 'face' || it.k === 'edge')) { if (!add) S.sel = S.sel.filter(s => !((s.k === 'face' || s.k === 'edge') && s.b === it.b)); select([{ k: 'body', b: it.b }], add); return; }
  if (dbl && it.k === 'face') { if (!add) S.sel = S.sel.filter(s => !(s.k === 'face' && s.b === it.b)); select([{ k: 'body', b: it.b }], add); return; }
  if (dbl && it.sk) { const ev = evalSketch(feat(it.sk)); select(ev.regions.map(r => ({ k: 'reg', sk: it.sk, pt: r.pt })), false); return; }
  const item = it.k === 'face' ? { k: 'face', b: it.b, n: it.n, pt: it.pt } : it.k === 'reg' ? { k: 'reg', sk: it.sk, pt: it.pt } : it.k === 'crv' ? { k: 'crv', sk: it.sk, c: it.c } : it.k === 'pt' ? { k: 'pt', sk: it.sk, p: it.p } : it.k === 'edge' ? { k: 'edge', b: it.b, pt: it.pt, na: it.na, nb: it.nb } : it;
  if ((it.k === 'face' || it.k === 'edge') && S.sel.some(s => s.k === 'body' && s.b === it.b) && !add) { select([{ k: 'body', b: it.b }], false); return; }
  select([item], add);
});
canvas.addEventListener('dblclick', e => e.preventDefault());
canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (S.tool !== 'select' && DR.pts.length && !down?.moved) endChain(); });

/* trascinare punti e linee dello schizzo: il risolutore tiene i vincoli, si muove ciò che è libero; i corpi si aggiornano subito */
function skDrag(e, dr) {
  setRay(e); const hp = rayPlane(dr.P); if (!hp) return;
  const q = toL(dr.P, hp.w), st = niceStep(pxAt(hp.t) * 3), sq = [r6(Math.round(q[0] / st) * st), r6(Math.round(q[1] / st) * st)];
  live(() => {
    const f = dr.f, it = dr.it, O = dr.orig, L = dr.last || O;
    const restore = src => { f.pts = JSON.parse(JSON.stringify(src.pts)); for (const c of f.curves) { const oc = src.curves.find(x => x.id === c.id); if (oc) Object.assign(c, JSON.parse(JSON.stringify(oc))); } };
    restore(L); if (!dr.q0) dr.q0 = sq;
    const keep = new Set();
    if (it.k === 'pt') { f.pts[it.p] = sq; keep.add(it.p); }
    else {
      const c = f.curves.find(x => x.id === it.c); if (!c) return;
      if (c.t === 'line') { const dx = sq[0] - dr.q0[0], dy = sq[1] - dr.q0[1]; for (const k of ['a', 'b']) { const p = O.pts[c[k]]; f.pts[c[k]] = [r6(p[0] + dx), r6(p[1] + dy)]; keep.add(c[k]); } }
      else if (c.t === 'circle') { c.r = r6(Math.max(0.05, Math.round(dist2(f.pts[c.o], q) / st) * st)); keep.add(c.id); }
      else { const o = f.pts[c.o], r = Math.max(0.05, Math.round(dist2(o, q) / st) * st); for (const k of ['a', 'b']) { const p = f.pts[c[k]], l = dist2(o, p) || 1; f.pts[c[k]] = [r6(o[0] + (p[0] - o[0]) / l * r), r6(o[1] + (p[1] - o[1]) / l * r)]; keep.add(c[k]); } }
    }
    const res = solveSketch(f, { keep });
    if (res.ok) dr.last = JSON.parse(JSON.stringify({ pts: f.pts, curves: f.curves })); else restore(L);
  });
}

/* ============ pannello contestuale (strumenti suggeriti dalla selezione) ============ */
const ctx = $('#ctx');
const btn = (a, label, cls = '', extra = '') => `<button class="btn ${cls}" data-a="${a}" ${extra}>${label}</button>`;
const fld = (f, label, v, extra = '') => `<div class="fld"><label>${label}</label><input data-f="${f}" value="${esc(v)}" inputmode="decimal" ${extra}></div>`;
const OPS = { new: 'Nuovo corpo', join: 'Unisci', cut: 'Sottrai', isect: 'Interseca' };
function renderPanel() {
  let h = '';
  if (!MF) h = '<h3>Carico il motore geometrico…</h3>';
  else if (S.tool !== 'select') h = drawPanel();
  else if (S.active && feat(S.active)) h = activePanel(feat(S.active));
  else if (S.feat && feat(S.feat)) h = featPanel(feat(S.feat));
  else if (S.con && feat(S.con.sk)?.cons.some(k => k.id === S.con.id)) { const f = feat(S.con.sk); h = conPanel(f, f.cons.find(k => k.id === S.con.id)); }
  else if (!S.sel.length) h = idlePanel();
  else { const k = S.sel[0].k; h = k === 'reg' ? regPanel() : k === 'face' ? facePanel() : k === 'body' ? bodyPanel() : k === 'edge' ? edgePanel() : sketchItemPanel(); }
  ctx.innerHTML = h;
}
function renderPanelLive() { if (S.active) { const f = feat(S.active), i = ctx.querySelector('[data-f="ed"]'); if (f && i && document.activeElement !== i) i.value = fmt(f.d); ctx.querySelectorAll('[data-op]').forEach(b => b.classList.toggle('on', b.dataset.op === f.op)); } }
const toolBtns = () => `<div class="tgrid">${['line', 'rect', 'circle', 'arc', 'poly'].map(t => `<button class="tbtn" data-tool="${t}"><svg class="ic"><use href="#i-${t}"/></svg>${TOOLS[t]}</button>`).join('')}</div>`;
function planeSeg() { return `<h4>Piano dello schizzo</h4><div class="seg">${[['', 'Automatico'], ['xy', 'XY'], ['xz', 'XZ'], ['yz', 'YZ']].map(([k, l]) => `<button data-base="${k}" class="${(S.base || '') === k ? 'on' : ''}">${l}</button>`).join('')}</div><p class="hint">Automatico: il piano è la faccia o lo schizzo sotto il mouse, altrimenti il piatto.</p>`; }
function idlePanel() {
  const nb = MOD.st?.bodies.size || 0, ns = DOC.feats.filter(f => f.type === 'sketch').length;
  return `<h3>Inizia da uno schizzo</h3><p class="sub">Scegli uno strumento e clicca sul piatto o su una faccia piana.</p>${toolBtns()}
  <ol class="steps"><li><b>Disegna</b>: le aree chiuse diventano profili, anche dove le linee si incrociano.</li><li><b>Clicca un profilo</b> e trascina la freccia blu: estrudi.</li><li>Spingendo dentro un corpo il materiale si toglie, tirando fuori da una faccia si aggiunge.</li><li><b>Doppio clic</b> su un corpo per sceglierlo tutto e spostarlo.</li></ol>
  <p class="hint">${nb} corp${nb === 1 ? 'o' : 'i'} · ${ns} schizz${ns === 1 ? 'o' : 'i'} · ${DOC.feats.length} passi nella cronologia</p>`;
}
function drawPanel() {
  const hints = {
    line: 'Clic per ogni punto. Clic sul primo punto per chiudere, Esc o tasto destro per finire. Scrivi un numero per la lunghezza. I vincoli (H, V, ⊥, ∥, punto medio, sulla curva) si aggiungono da soli quando compare l\'etichetta viola.',
    rect: 'Clic su un angolo e poi sull\'angolo opposto. Scrivi «40x20» per le misure.',
    circle: 'Clic sul centro e poi sul bordo. Scrivi un numero per il diametro.',
    arc: 'Clic sull\'inizio, sulla fine e poi su un punto dell\'arco.',
    poly: 'Clic sul centro e poi su un vertice. Scrivi un numero per il diametro.'
  };
  return `<h3>${TOOLS[S.tool]}</h3><p class="sub">${hints[S.tool]}</p>${toolBtns()}
  ${S.tool === 'poly' ? `<div class="grid2">${fld('sides', 'Lati', S.sides)}</div>` : ''}
  ${planeSeg()}<div class="row">${btn('done', 'Fine (Esc)', 'pri')}</div>`;
}
function regPanel() {
  const f = feat(S.sel[0].sk), ev = evalSketch(f), area = S.sel.reduce((s, it) => s + (findRegion(ev, it.pt)?.area || 0), 0);
  return `<h3>${S.sel.length === 1 ? 'Profilo' : S.sel.length + ' profili'}</h3><p class="sub">${esc(f.name)} · area ${fmt(area)} mm²</p>
  <div class="row">${btn('extrude', '<svg class="ic"><use href="#i-ext"/></svg>Estrudi', 'pri big')}${btn('revolve', '<svg class="ic"><use href="#i-rev"/></svg>Rivoluzione', 'big')}</div>
  <div class="row">${btn('sweep', '<svg class="ic"><use href="#i-sweep"/></svg>Sweep')}${btn('loft', '<svg class="ic"><use href="#i-loft"/></svg>Loft')}</div>
  <p class="hint">Oppure trascina la freccia blu. Maiusc+clic aggiunge altri profili. Rivoluzione: il profilo gira attorno a una linea. Sweep: scorre lungo un percorso. Loft: passa da un profilo all'altro.</p>
  <h4>Schizzo</h4><div class="row">${btn('allreg', 'Tutti i profili')}${btn('skedit', 'Modifica schizzo')}${btn('skhide', 'Nascondi')}</div>`;
}
function facePanel() {
  const it = S.sel[0], v = VIEW.bodies.get(it.b), g = faceGroupOf(it), G = v?.mi.groups[g]; if (!G) return '';
  if (S.sel.length > 1) return `<h3>${S.sel.length} facce</h3><div class="row">${btn('selbody', 'Scegli i corpi')}</div>`;
  const P = frameFor(A3(G.n), A3(G.c)), bb = bbOf(faceLoops(v.mi, g, P).flat());
  return G.planar ? `<h3>Faccia piana</h3><p class="sub">${esc(bodyProps(it.b).name)} · ${fmt(bb[2] - bb[0])} × ${fmt(bb[3] - bb[1])} mm</p>
    <div class="row">${btn('extrude', '<svg class="ic"><use href="#i-ext"/></svg>Estrudi', 'pri big')}</div>
    <p class="hint">Trascina la freccia: in fuori aggiunge, in dentro toglie materiale.</p>
    <div class="row">${btn('sketchon', 'Disegna su questa faccia')}${btn('shell', 'Guscio (apri questa faccia)')}${btn('selbody', 'Scegli il corpo')}</div>`
    : `<h3>Faccia curva</h3><p class="sub">${esc(bodyProps(it.b).name)}</p><div class="row">${btn('selbody', 'Scegli il corpo')}</div>`;
}
function bodyPanel() {
  const ids = selBodies(); if (!ids.length) return '';
  const bb = bodiesBox(ids), sz = bb.getSize(V3()), one = ids.length === 1, p = bodyProps(ids[0]);
  return `<h3>${one ? esc(p.name) : ids.length + ' corpi'}</h3><p class="sub">${fmt(sz.x)} × ${fmt(sz.y)} × ${fmt(sz.z)} mm</p>
  ${one ? `<div class="fld"><label>Nome</label><input data-f="bname" value="${esc(p.name)}"></div><h4>Colore</h4><div class="row">${COLORS.map(c => `<button class="sw ${c === p.color ? 'on' : ''}" style="background:${c}" data-color="${c}" aria-label="Colore ${c}"></button>`).join('')}</div>` : ''}
  <h4>Gizmo</h4><div class="seg">${[['translate', 'Sposta'], ['rotate', 'Ruota']].map(([k, l]) => `<button data-gm="${k}" class="${S.gmode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  <h4>Sposta di (mm)</h4><div class="grid3">${fld('mx', 'X', 0)}${fld('my', 'Y', 0)}${fld('mz', 'Z', 0)}</div>
  <div class="row" style="margin-top:6px">${btn('moveby', 'Sposta')}${btn('bed', 'Appoggia sul piatto')}${btn('center', 'Centra')}</div>
  ${ids.length > 1 ? `<h4>Booleane (il primo scelto è il principale)</h4><div class="row">${btn('b-union', 'Unisci')}${btn('b-sub', 'Sottrai')}${btn('b-isect', 'Interseca')}</div>` : ''}
  <h4>Operazioni</h4><div class="row">${one ? btn('shell', '<svg class="ic"><use href="#i-shell"/></svg>Guscio') : ''}${btn('mirror', '<svg class="ic"><use href="#i-mirror"/></svg>Specchia')}${btn('pattern', '<svg class="ic"><use href="#i-pattern"/></svg>Serie')}${one ? btn('split', '<svg class="ic"><use href="#i-split"/></svg>Dividi') : ''}</div>
  <p class="hint">Raccordi e smussi: clicca uno spigolo del corpo.</p>
  <h4>Altro</h4><div class="row">${btn('hide', 'Nascondi')}${btn('isolate', 'Isola')}${btn('stlsel', 'Esporta STL')}${btn('del', 'Elimina', 'red')}</div>`;
}
/* stato di definizione dello schizzo (verde = tutto bloccato, blu = ancora libero) */
function dofHtml(f) {
  const di = dofInfo(f), all = Object.keys(f.pts).length;
  if (di.bad) return `<div class="dof bad"><b></b>Vincoli in conflitto: annulla l'ultima modifica</div>`;
  return di.dof === 0 ? `<div class="dof ok"><b></b>Schizzo completamente definito</div>`
    : `<div class="dof"><b></b>${di.detP.size - 1} di ${all} punti bloccati · ancora ${di.dof} ${di.dof === 1 ? 'grado' : 'gradi'} di libertà</div>`;
}
/* elementi scelti nello schizzo */
function skSelParts() {
  const f = feat(S.sel[0]?.sk); if (!f) return null;
  const crvs = S.sel.filter(s => s.k === 'crv').map(s => f.curves.find(c => c.id === s.c)).filter(Boolean);
  const pts = S.sel.filter(s => s.k === 'pt').map(s => s.p).filter(p => f.pts[p]);
  return { f, crvs, pts, L: crvs.filter(c => c.t === 'line'), R: crvs.filter(c => c.t !== 'line') };
}
/* vincoli proponibili per la selezione: [azione, etichetta, già presente] */
function conOptions(sp) {
  const { f, crvs, pts, L, R } = sp, n = crvs.length + pts.length, out = [];
  const has = (t, test) => f.cons.some(k => k.t === t && test(k));
  const pair = (k, a, b) => (k.c === a && k.d === b) || (k.c === b && k.d === a);
  if (L.length === n && n >= 1) {
    out.push(['h', 'Orizzontale', L.every(c => has('h', k => k.c === c.id))], ['v', 'Verticale', L.every(c => has('v', k => k.c === c.id))]);
    if (n >= 2) out.push(['eq', 'Uguali', false]);
    if (n === 2) out.push(['par', 'Parallele', has('par', k => pair(k, L[0].id, L[1].id))], ['perp', 'Perpendicolari', has('perp', k => pair(k, L[0].id, L[1].id))]);
  }
  if (R.length === n && n >= 2) { out.push(['eq', 'Stesso raggio', false]); if (n === 2) out.push(['conc', 'Concentrici', false], ['tan', 'Tangenti', false]); }
  if (n === 2 && L.length === 1 && R.length === 1) out.push(['tan', 'Tangente', false]);
  if (pts.length === n && n === 2) out.push(['coi', 'Unisci i punti', false], ['hp', 'Allineati in orizzontale', false], ['vp', 'Allineati in verticale', false]);
  if (pts.length === 1 && n === 2 && L.length === 1) out.push(['on', 'Sulla linea', false], ['mid', 'Punto medio', false]);
  if (pts.length === 1 && n === 2 && R.length === 1) out.push(['on', 'Sulla curva', false], ['ctr', 'Al centro', false]);
  if (pts.length === 1 && n === 1) out.push(['fix', 'Fissa il punto', has('fix', k => k.p === pts[0])], ['org', 'Sull\'origine', has('coi', k => k.p === pts[0] && k.q === 'O')]);
  return out;
}
function sketchItemPanel() {
  const sp = skSelParts(); if (!sp) return ''; const { f, crvs, pts, L, R } = sp, n = crvs.length + pts.length;
  let h = `<h3>${n > 1 ? n + ' elementi' : crvs[0] ? { line: 'Linea', circle: 'Cerchio', arc: 'Arco' }[crvs[0].t] : 'Punto'}</h3><p class="sub">${esc(f.name)}</p>${dofHtml(f)}`;
  const q = (t, test) => f.cons.find(k => k.t === t && test(k));
  const dimFld = (t, label, cur, test, extra = '') => fld('dm-' + t, label + (q(t, test) ? ' 🔒' : ''), fmt(cur), extra);
  let flds = '';
  if (n === 1 && crvs.length === 1) {
    const c = crvs[0], m = curveMeasure(f, c);
    if (c.t === 'line') flds = dimFld('len', 'Lunghezza (mm)', m, k => k.c === c.id);
    if (c.t === 'circle') flds = dimFld('dia', 'Diametro (mm)', 2 * m, k => k.t === 'rad' && k.c === c.id);
    if (c.t === 'arc') flds = dimFld('rad', 'Raggio (mm)', m, k => k.c === c.id);
  }
  if (n === 1 && pts.length === 1) { const p = f.pts[pts[0]]; flds = fld('px', 'X', fmt(p[0])) + fld('py', 'Y', fmt(p[1])); }
  if (n === 2 && pts.length === 2) {
    const [a, b] = pts.map(p => f.pts[p]), pq = k => (k.p === pts[0] && k.q === pts[1]) || (k.p === pts[1] && k.q === pts[0]);
    flds = dimFld('dist', 'Distanza', dist2(a, b), pq) + dimFld('hdist', 'Dist. orizzontale', Math.abs(b[0] - a[0]), pq) + dimFld('vdist', 'Dist. verticale', Math.abs(b[1] - a[1]), pq);
  }
  if (n === 2 && pts.length === 1 && L.length === 1) { const m = dimMeasure(f, { t: 'pld', p: pts[0], c: L[0].id }); flds = dimFld('pld', 'Distanza dalla linea', m.v, k => k.p === pts[0] && k.c === L[0].id); }
  if (n === 2 && L.length === 2) { const m = dimMeasure(f, { t: 'ang', c: L[0].id, d: L[1].id, s: 1 }); flds = dimFld('ang', 'Angolo (°)', m.v, k => (k.c === L[0].id && k.d === L[1].id) || (k.c === L[1].id && k.d === L[0].id)); }
  if (n === 2 && R.length === 2 && !pts.length) { const o1 = f.pts[R[0].o], o2 = f.pts[R[1].o]; flds = fld('dm-cdist', 'Distanza tra i centri', fmt(dist2(o1, o2))); }
  if (flds) h += `<div class="grid2">${flds}</div><p class="hint">Scrivi una misura per bloccarla (anche 40/2+5). Le misure bloccate comandano la forma.</p>`;
  const opts = conOptions(sp);
  if (opts.length) h += `<h4>Vincoli</h4><div class="row">${opts.map(([t, lab, on]) => btn('con-' + t, lab, on ? 'on' : '')).join('')}</div>`;
  /* vincoli già presenti sugli elementi scelti */
  const ids = new Set([...crvs.map(c => c.id), ...pts]), mine = f.cons.filter(k => [k.c, k.d, k.p, k.q].some(x => x !== undefined && ids.has(x)));
  if (mine.length) h += `<h4>Vincoli presenti</h4><div class="conl">${mine.map(k => `<span>${esc(CDEF[k.t]?.[0] || k.t)}${isDim(k) ? ' ' + esc(dimText(f, k)) : ''}<button data-cdel="${k.id}" title="Togli">×</button></span>`).join('')}</div>`;
  h += `<p class="hint">Trascina punti e linee: si muove solo ciò che i vincoli lasciano libero.</p><div class="row">${btn('delsk', 'Elimina (Canc)', 'red')}${btn('allreg', 'Profili dello schizzo')}</div>`;
  return h;
}
/* pannello di un vincolo scelto dal suo simbolo */
function conPanel(f, k) {
  return `<h3>Vincolo: ${esc(CDEF[k.t]?.[0] || k.t)}</h3><p class="sub">${esc(f.name)}</p>${dofHtml(f)}<div class="row">${btn('condel', 'Togli il vincolo (Canc)', 'red')}${btn('conok', 'Chiudi')}</div>`;
}
function extrudePanel(f) {
  const err = MOD.errs[f.id];
  return `<h3>${esc(f.name)}</h3><p class="sub">${f.src.k === 'face' ? 'Da una faccia' : 'Da ' + esc(feat(f.src.sk)?.name || 'schizzo')}${err ? ` · <span class="bad">${esc(err)}</span>` : ''}</p>
  <div class="grid2">${fld('ed', 'Distanza (mm)', fmt(f.d))}<div class="fld"><label>&nbsp;</label>${btn('flip', 'Inverti')}</div></div>
  <h4>Operazione</h4><div class="seg ops">${btnOp('auto', 'Auto', !f.opUser)}${Object.entries(OPS).map(([k, l]) => btnOp(k, l, f.opUser && f.op === k, f.op === k)).join('')}</div>
  <p class="hint">${f.opUser ? 'Scelta a mano.' : 'Automatica: ' + OPS[f.op].toLowerCase() + '.'} ${f.op !== 'new' && f.targets?.length ? 'Corpi: ' + f.targets.map(id => esc(bodyProps(id).name)).join(', ') : ''}</p>
  <div class="row">${btn('ok', 'Fatto (Invio)', 'pri')}${btn('delfeat', 'Elimina passo', 'red')}</div>`;
}
const btnOp = (k, l, on, cur) => `<button data-op="${k}" class="${on ? 'on' : cur ? 'cur' : ''}">${l}</button>`;
function featPanel(f) {
  const err = MOD.errs[f.id];
  let h = `<h3>${esc(f.name)}</h3><p class="sub">${LABEL[f.type]}${err ? ` · <span class="bad">${esc(err)}</span>` : ''}</p><div class="fld"><label>Nome</label><input data-f="fname" value="${esc(f.name)}"></div>`;
  if (f.type === 'sketch') h += (f.curves.length ? dofHtml(f) : '') + `<p class="hint">${f.cons.length} vincoli · ${f.curves.length} curve · ${evalSketch(f).regions.length} profili${f.attach ? ' · segue la faccia su cui è disegnato' : ''}</p><div class="row">${btn('skedit', 'Modifica')}${btn('allreg', 'Profili')}${btn('skhide', DOC.hid[f.id] ? 'Mostra' : 'Nascondi')}</div>`;
  if (f.type === 'move') { const M = new THREE.Matrix4().fromArray(f.m), t = V3().setFromMatrixPosition(M); h += `<p class="hint">Spostamento ${fmt(t.x)}, ${fmt(t.y)}, ${fmt(t.z)} mm di ${f.bodies.length} corp${f.bodies.length === 1 ? 'o' : 'i'}</p>`; }
  if (f.type === 'bool') h += `<p class="hint">${{ union: 'Unione', sub: 'Sottrazione', isect: 'Intersezione' }[f.kind]} su ${esc(bodyProps(f.target).name)}</p>`;
  h += `<div class="row" style="margin-top:8px">${btn('delfeat', 'Elimina passo', 'red')}</div><p class="hint">I passi successivi si ricalcolano da soli.</p>`;
  return h;
}
ctx.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.cdel) { const f = feat(S.sel[0]?.sk); if (f) commit(() => { f.cons = f.cons.filter(k => k.id !== t.dataset.cdel); }); return; }
  if (t.dataset.tool) return setTool(t.dataset.tool);
  if (t.dataset.base !== undefined) { S.base = t.dataset.base || null; endChain(); renderPanel(); return; }
  if (t.dataset.gm) { S.gmode = t.dataset.gm; tc.setMode(S.gmode); renderPanel(); return; }
  if (t.dataset.color) { const id = selBodies()[0]; commit(() => { DOC.props[id] = { ...bodyProps(id), color: t.dataset.color }; }); return; }
  if (t.dataset.op) { const f = feat(S.active); commit(() => { f.opUser = t.dataset.op !== 'auto'; if (f.opUser) f.op = t.dataset.op; resolveOp(f); opChanged(f); }); return; }
  action(t.dataset.a);
});
ctx.addEventListener('change', e => { const i = e.target.closest('[data-f]'); if (i) field(i.dataset.f, i.value); });
ctx.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.target.blur(); } e.stopPropagation(); });
function action(a) {
  const f0 = S.sel[0] && S.sel[0].sk && feat(S.sel[0].sk);
  switch (a) {
    case 'done': setTool('select'); break;
    case 'extrude': { if (!arrowSpec()) { toast('Scegli un profilo o una faccia piana'); break; } pushUndo(); newExtrude(S.sel[0].k === 'face' ? 5 : 10); changed(); toast('Trascina la freccia o scrivi la distanza'); break; }
    case 'ok': endActive(); clearSel(); refresh(); break;
    case 'flip': { const f = feat(S.active); commit(() => { f.d = -f.d; resolveOp(f); opChanged(f); }); break; }
    case 'delfeat': { const id = S.active || S.feat; commit(() => { DOC.feats = DOC.feats.filter(f => f.id !== id); }); S.active = null; S.feat = null; refresh(); break; }
    case 'allreg': { const id = f0?.id || S.feat; const ev = evalSketch(feat(id)); select(ev.regions.map(r => ({ k: 'reg', sk: id, pt: r.pt })), false); break; }
    case 'skedit': { const id = f0?.id || S.feat; S.cur = id; select(feat(id).curves.map(c => ({ k: 'crv', sk: id, c: c.id })), false); toast('Trascina punti e linee; clicca una linea per le misure'); break; }
    case 'skhide': { const id = f0?.id || S.feat; commit(() => { if (DOC.hid[id]) delete DOC.hid[id]; else DOC.hid[id] = true; }); if (DOC.hid[id]) { clearSel(); S.cur = null; refresh(); } break; }
    case 'selbody': select([...new Set(S.sel.map(s => s.b))].map(b => ({ k: 'body', b })), false); break;
    case 'sketchon': { const it = S.sel[0], v = VIEW.bodies.get(it.b), g = faceGroupOf(it), G = v.mi.groups[g]; const m = matchSketch(frameFor(A3(G.n), A3(G.c))); setTool('line'); DR.P = m.P; DR.sk = m.sk; DR.attach = m.sk ? m.attach : { body: it.b, n: G.n.map(r6), pt: G.c.map(r6) }; lookAt(A3(G.c), A3(G.n)); toast('Disegna sulla faccia'); break; }
    case 'moveby': { const v = ['mx', 'my', 'mz'].map(k => num(ctx.querySelector(`[data-f="${k}"]`).value) || 0); if (v.some(x => x)) commit(() => addMove(selBodies(), new THREE.Matrix4().makeTranslation(...v))); break; }
    case 'bed': { const bb = bodiesBox(selBodies()); if (Math.abs(bb.min.z) > 1e-6) commit(() => addMove(selBodies(), new THREE.Matrix4().makeTranslation(0, 0, -bb.min.z))); break; }
    case 'center': { const c = bodiesBox(selBodies()).getCenter(V3()); commit(() => addMove(selBodies(), new THREE.Matrix4().makeTranslation(-c.x, -c.y, 0))); break; }
    case 'b-union': case 'b-sub': case 'b-isect': { const ids = selBodies(); commit(() => DOC.feats.push({ id: nid('b'), type: 'bool', name: nextName('bool'), kind: a.slice(2), target: ids[0], tools: ids.slice(1) })); select([{ k: 'body', b: ids[0] }], false); break; }
    case 'hide': commit(() => { for (const id of selBodies()) DOC.hid[id] = true; }); clearSel(); refresh(); break;
    case 'isolate': { const keep = new Set(selBodies()); commit(() => { for (const id of MOD.st.bodies.keys()) if (!keep.has(id)) DOC.hid[id] = true; }); toast('Solo i corpi scelti: «Mostra tutto» negli Elementi riporta gli altri'); break; }
    case 'stlsel': exportSTL(selBodies()); break;
    case 'del': case 'delsk': deleteSel(); break;
    case 'condel': { const f = feat(S.con.sk), id = S.con.id; commit(() => { f.cons = f.cons.filter(k => k.id !== id); }); S.con = null; refresh(); break; }
    case 'conok': S.con = null; refresh(); break;
    default: if (a.startsWith('con-')) applyCon(a.slice(4)); else featAction(a);
  }
}
function field(k, val) {
  const v = isFinite(evalExpr(val)) ? evalExpr(val) : num(val), f0 = S.sel[0]?.sk && feat(S.sel[0].sk);
  if (k === 'sides') { if (v >= 3) S.sides = Math.round(v); return; }
  if (k === 'bname') { const id = selBodies()[0]; commit(() => { DOC.props[id] = { ...bodyProps(id), name: val.trim() || 'Corpo' }; }); return; }
  if (k === 'fname') { const f = feat(S.feat); commit(() => { f.name = val.trim() || f.name; }); return; }
  if (['mx', 'my', 'mz'].includes(k)) return;
  if (S.active && feat(S.active) && feat(S.active).type !== 'extrude') { if (!featField(k, val)) renderPanel(); return; }
  if (!isFinite(v)) { renderPanel(); return; }
  if (k === 'ed') { const f = feat(S.active); if (Math.abs(v) < 1e-6) return; commit(() => { f.d = v; resolveOp(f); opChanged(f); }); return; }
  if (!f0) return;
  if (k.startsWith('dm-')) { if (!(v >= 0)) return renderPanel(); return setSelDim(k.slice(3), v); }
  if (k === 'px' || k === 'py') {
    const p = S.sel[0].p, i = k === 'px' ? 0 : 1, fx = f0.cons.find(x => x.t === 'fix' && x.p === p);
    const err = tryEdit(f0, () => { f0.pts[p][i] = v; if (fx) fx.v[i] = v; return solveSketch(f0, { keep: new Set([p]) }).ok ? null : 'Il punto non può andare lì con i vincoli attuali'; });
    if (err) toast(err);
  }
}
/* modifica dello schizzo con annulla: se fn restituisce un errore tutto torna com'era e non entra nella cronologia */
function tryEdit(f, fn) {
  const before = snapDoc(), keep = JSON.stringify({ pts: f.pts, curves: f.curves, cons: f.cons });
  const err = fn();
  if (err) { Object.assign(f, JSON.parse(keep)); renderPanel(); return err; }
  UNDO.push(before); if (UNDO.length > 120) UNDO.shift(); REDO.length = 0; changed(); return null;
}
/* quota sugli elementi scelti: esiste → cambia il valore, altrimenti la crea */
function setSelDim(t, v) {
  const sp = skSelParts(); if (!sp) return; const { f, crvs, pts, L, R } = sp; let k = null, nk = null;
  const pq = x => (x.p === pts[0] && x.q === pts[1]) || (x.p === pts[1] && x.q === pts[0]);
  if (t === 'len') { k = f.cons.find(x => x.t === 'len' && x.c === L[0].id); nk = { c: L[0].id }; }
  if (t === 'dia' || t === 'rad') { k = f.cons.find(x => x.t === 'rad' && x.c === crvs[0].id); nk = { c: crvs[0].id, dia: t === 'dia' ? 1 : undefined }; if (t === 'dia') v /= 2; t = 'rad'; }
  if (t === 'dist') { k = f.cons.find(x => x.t === 'dist' && pq(x)); nk = { p: pts[0], q: pts[1] }; }
  if (t === 'hdist' || t === 'vdist') { k = f.cons.find(x => x.t === t && pq(x)); const m = dimMeasure(f, { t, p: pts[0], q: pts[1], s: 1 }); nk = { p: pts[0], q: pts[1], s: m.s }; }
  if (t === 'pld') { k = f.cons.find(x => x.t === 'pld' && x.p === pts[0] && x.c === L[0].id); nk = { p: pts[0], c: L[0].id, s: dimMeasure(f, { t, p: pts[0], c: L[0].id, s: 1 }).s }; }
  if (t === 'ang') { k = f.cons.find(x => x.t === 'ang' && ((x.c === L[0].id && x.d === L[1].id) || (x.c === L[1].id && x.d === L[0].id))); nk = { c: L[0].id, d: L[1].id, s: dimMeasure(f, { t, c: L[0].id, d: L[1].id, s: 1 }).s }; }
  if (t === 'cdist') { t = 'dist'; const a = R[0].o, b = R[1].o; k = f.cons.find(x => x.t === 'dist' && ((x.p === a && x.q === b) || (x.p === b && x.q === a))); nk = { p: a, q: b }; }
  if (t === 'ang' && !(v > 0 && v < 180)) return toast('L\'angolo va tra 0 e 180°'), renderPanel();
  if (t !== 'ang' && t !== 'hdist' && t !== 'vdist' && t !== 'pld' && !(v > 0)) return toast('La misura deve essere maggiore di zero'), renderPanel();
  const err = tryEdit(f, () => {
    if (k) { const id = k.id; return setDimValue(f, f.cons.find(x => x.id === id), v); }
    for (const x in nk) if (nk[x] === undefined) delete nk[x];
    return addConstraint(f, newCon(t, { ...nk, v }), new Set(dimKeep(f, { t, ...nk })));
  });
  if (err) toast(err);
}
/* vincolo geometrico sugli elementi scelti */
function applyCon(t) {
  const sp = skSelParts(); if (!sp) return; const { f, crvs, pts, L, R } = sp;
  const keepAll = new Set(crvs.length ? [crvs[0].a, crvs[0].b, crvs[0].o, crvs[0].id].filter(Boolean) : [pts[0]]);
  /* vincolo già presente (pulsante acceso) → si toglie */
  const isPair = k => crvs.length === 2 && ((k.c === crvs[0].id && k.d === crvs[1].id) || (k.c === crvs[1].id && k.d === crvs[0].id));
  const off = (t === 'h' || t === 'v') && L.length && L.every(c => f.cons.some(k => k.t === t && k.c === c.id)) ? k => k.t === t && L.some(c => c.id === k.c)
    : (t === 'par' || t === 'perp') && f.cons.some(k => k.t === t && isPair(k)) ? k => k.t === t && isPair(k)
    : t === 'fix' && f.cons.some(k => k.t === 'fix' && k.p === pts[0]) ? k => k.t === 'fix' && k.p === pts[0]
    : t === 'org' && f.cons.some(k => k.t === 'coi' && k.p === pts[0] && k.q === 'O') ? k => k.t === 'coi' && k.p === pts[0] && k.q === 'O' : null;
  if (off) { commit(() => { f.cons = f.cons.filter(k => !off(k)); }); return; }
  const err = tryEdit(f, () => {
    const add = (tt, o) => addConstraint(f, newCon(tt, o), keepAll);
    if (t === 'h' || t === 'v') { for (const c of L) { f.cons = f.cons.filter(k => !(k.c === c.id && (k.t === 'h' || k.t === 'v'))); const e = add(t, { c: c.id }); if (e) return e; } return null; }
    if (t === 'eq') { for (let i = 1; i < crvs.length; i++) { const e = add('eq', { c: crvs[0].id, d: crvs[i].id }); if (e) return e; } return null; }
    if (t === 'par' || t === 'perp') return add(t, { c: L[0].id, d: L[1].id });
    if (t === 'conc') return add('conc', { c: R[0].id, d: R[1].id });
    if (t === 'tan') {
      const [c, d] = L.length ? [L[0], R[0]] : R, sys = sysOf(f);
      let s0 = 1;
      if (c.t === 'line') { const r = residual({ t: 'pld', p: d.o, c: c.id, s: 1, v: 0 }, sys, sys.X)[0]; s0 = r < 0 ? -1 : 1; }
      else { const dd = dist2(f.pts[c.o], f.pts[d.o]), r1 = curveMeasure(f, c), r2 = curveMeasure(f, d); s0 = Math.abs(dd - (r1 + r2)) <= Math.abs(dd - Math.abs(r1 - r2)) ? 1 : -1; }
      return add('tan', { c: c.id, d: d.id, s: s0 });
    }
    if (t === 'coi') { const [a, b] = pts; mergePoints(f, a, b); return solveSketch(f, { keep: new Set([a]) }).ok ? null : 'I due punti non possono coincidere con i vincoli attuali'; }
    if (t === 'ctr') { const o = R[0].o; mergePoints(f, o, pts[0]); return solveSketch(f, { keep: new Set([o]) }).ok ? null : 'Non riesco a portare il punto al centro'; }
    if (t === 'hp' || t === 'vp') return addConstraint(f, newCon(t, { p: pts[0], q: pts[1] }), new Set([pts[0]]));
    if (t === 'on' || t === 'mid') return addConstraint(f, newCon(t, { p: pts[0], c: crvs[0].id }), new Set([crvs[0].a, crvs[0].b, crvs[0].o].filter(Boolean)));
    if (t === 'fix') { f.cons.push(newCon('fix', { p: pts[0], v: f.pts[pts[0]].slice() })); return null; }
    if (t === 'org') return addConstraint(f, newCon('coi', { p: pts[0], q: 'O' }), new Set());
    return null;
  });
  if (err) toast(err);
  else if (t === 'coi' || t === 'ctr') { S.sel = S.sel.filter(it => it.k !== 'pt' || feat(it.sk).pts[it.p]); refresh(); }
}
function deleteSel() {
  if (S.con) { action('condel'); return; }
  if (S.active) { action('delfeat'); return; }
  if (S.feat) { action('delfeat'); return; }
  const it = S.sel[0]; if (!it) return;
  if (it.k === 'body') { const ids = selBodies(); commit(() => DOC.feats.push({ id: nid('d'), type: 'del', name: nextName('del'), bodies: ids })); clearSel(); refresh(); return; }
  if (it.k === 'crv' || it.k === 'pt') {
    const f = feat(it.sk);
    commit(() => {
      const ids = new Set(S.sel.filter(s => s.k === 'crv').map(s => s.c));
      for (const s of S.sel) if (s.k === 'pt') for (const c of curvesOfPoint(f, s.p)) ids.add(c.id);
      skRemoveCurves(f, [...ids]);
      if (!f.curves.length) DOC.feats = DOC.feats.filter(x => x !== f);
    });
    clearSel(); refresh(); return;
  }
  toast(it.k === 'reg' ? 'Per togliere un profilo elimina le sue linee (clic su una linea, poi Canc)' : 'Scegli il corpo con un doppio clic per eliminarlo');
}

/* ============ cronologia ed elementi ============ */
const ICON = { sketch: 'sketch', extrude: 'ext', move: 'move', bool: 'bool', del: 'x', fillet: 'fillet', shell: 'shell', revolve: 'rev', mirror: 'mirror', pattern: 'pattern', split: 'split', sweep: 'sweep', loft: 'loft', mesh: 'imp' };
function renderHistory() {
  const el = $('#hist');
  el.innerHTML = DOC.feats.length ? DOC.feats.map(f => `<button class="hi ${MOD.errs[f.id] ? 'err' : ''} ${S.active === f.id || S.feat === f.id ? 'on' : ''}" data-h="${f.id}" title="${esc(MOD.errs[f.id] || f.name)}"><svg class="ic"><use href="#i-${ICON[f.type]}"/></svg>${esc(f.name)}</button>`).join('<span class="harr">›</span>')
    : '<span class="hempty">La cronologia dei passi comparirà qui: ogni schizzo ed estrusione si potrà riaprire e modificare.</span>';
  el.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#hist').addEventListener('click', e => {
  const b = e.target.closest('[data-h]'); if (!b) return; const f = feat(b.dataset.h); if (!f) return;
  if (S.tool !== 'select') setTool('select');
  S.sel = []; S.active = null; S.feat = null;
  if (EDITABLE.has(f.type)) S.active = f.id; else S.feat = f.id;
  S.cur = f.type === 'sketch' ? f.id : (f.type === 'extrude' || f.type === 'revolve') && f.src.k === 'prof' ? f.src.sk : null;
  refresh();
});
function renderItems() {
  const el = $('#itemsList'); if ($('#items').hidden) return;
  const bodies = [...(MOD.st?.bodies.keys() || [])], sks = DOC.feats.filter(f => f.type === 'sketch'), anyHid = bodies.some(id => DOC.hid[id]), fold = store.get('f3v2skfold', sks.length > 8);
  const eye = (id) => `<button class="eye" data-vis="${id}" title="${DOC.hid[id] ? 'Mostra' : 'Nascondi'}"><svg class="ic"><use href="#i-${DOC.hid[id] ? 'eyeoff' : 'eye'}"/></svg></button>`;
  const del = (id, k) => `<button class="eye del" data-idel="${id}" data-k="${k}" title="Elimina"><svg class="ic"><use href="#i-trash"/></svg></button>`;
  el.innerHTML = `<div class="ihead"><h4>Corpi · ${bodies.length}</h4>${anyHid ? '<button class="lnk" data-iall="1">Mostra tutto</button>' : ''}</div>
  ${bodies.length ? bodies.map(id => `<div class="li ${S.sel.some(s => s.k === 'body' && s.b === id) ? 'on' : ''} ${DOC.hid[id] ? 'off' : ''}"><span class="dot" style="background:${bodyProps(id).color}"></span><button class="nm" data-ib="${id}" title="Doppio clic per rinominare">${esc(bodyProps(id).name)}</button>${eye(id)}${del(id, 'b')}</div>`).join('') : '<p class="hint">Nessun corpo</p>'}
  <h4><button class="lnk fold" data-ifold="1">${fold ? '▸' : '▾'} Schizzi · ${sks.length}</button></h4>${fold ? '' : sks.length ? sks.map(f => `<div class="li ${S.cur === f.id ? 'on' : ''} ${DOC.hid[f.id] ? 'off' : ''}"><svg class="ic sm"><use href="#i-sketch"/></svg><button class="nm" data-is="${f.id}" title="Doppio clic per rinominare">${esc(f.name)}</button>${eye(f.id)}${del(f.id, 's')}</div>`).join('') : '<p class="hint">Nessuno schizzo</p>'}`;
}
/* chi usa uno schizzo (profili, percorsi, assi) */
const usersOf = id => DOC.feats.filter(f => f.id !== id && f.type !== 'sketch' && JSON.stringify(f).includes('"' + id + '"'));
function itemDelete(id, k) {
  if (k === 'b') { commit(() => DOC.feats.push({ id: nid('d'), type: 'del', name: nextName('del'), bodies: [id] })); clearSel(); refresh(); return; }
  const u = usersOf(id); if (u.length) return toast(`Lo schizzo serve a: ${u.map(f => f.name).join(', ')}. Elimina prima quei passi, oppure nascondilo con l'occhio`, 4500);
  commit(() => { DOC.feats = DOC.feats.filter(f => f.id !== id); delete DOC.hid[id]; }); S.cur = null; clearSel(); refresh();
}
function itemRename(btnEl) {
  const id = btnEl.dataset.ib || btnEl.dataset.is, isB = !!btnEl.dataset.ib, inp = document.createElement('input');
  inp.className = 'nmin'; inp.value = isB ? bodyProps(id).name : feat(id).name; btnEl.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const fin = ok => { if (done) return; done = true; const v = inp.value.trim();
    if (ok && v) commit(() => { if (isB) DOC.props[id] = { ...bodyProps(id), name: v }; else feat(id).name = v; }); else renderItems(); };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
}
$('#itemsList').addEventListener('click', e => {
  const v = e.target.closest('[data-vis]'), b = e.target.closest('[data-ib]'), s = e.target.closest('[data-is]'), d = e.target.closest('[data-idel]');
  if (e.target.closest('[data-ifold]')) { const sks = DOC.feats.filter(f => f.type === 'sketch').length; store.set('f3v2skfold', !store.get('f3v2skfold', sks > 8)); renderItems(); return; }
  if (e.target.closest('[data-iall]')) { commit(() => { DOC.hid = Object.fromEntries(Object.keys(DOC.hid).filter(id => DOC.feats.some(f => f.id === id && f.type === 'sketch')).map(id => [id, true])); }); return; }
  if (v) { const id = v.dataset.vis; commit(() => { if (DOC.hid[id]) delete DOC.hid[id]; else DOC.hid[id] = true; }); return; }
  if (d) { itemDelete(d.dataset.idel, d.dataset.k); return; }
  /* doppio clic sul nome = rinomina (l'elenco si ridisegna al primo clic, quindi si conta a mano) */
  const nmb = b || s, now = performance.now();
  if (nmb && lastItem.id === (nmb.dataset.ib || nmb.dataset.is) && now - lastItem.t < 450) { lastItem = { id: null, t: 0 }; const cur = $('#itemsList').querySelector(`[data-ib="${nmb.dataset.ib || ''}"],[data-is="${nmb.dataset.is || ''}"]`); if (cur) itemRename(cur); return; }
  if (nmb) lastItem = { id: nmb.dataset.ib || nmb.dataset.is, t: now };
  if (S.tool !== 'select') setTool('select');
  if (b) { if (DOC.hid[b.dataset.ib]) return toast('Il corpo è nascosto: mostralo con l\'occhio'); select([{ k: 'body', b: b.dataset.ib }], e.shiftKey || e.ctrlKey); }
  if (s) { S.sel = []; S.active = null; S.feat = s.dataset.is; S.cur = s.dataset.is; refresh(); }
});
let lastItem = { id: null, t: 0 };
$('#bItems').onclick = () => { $('#items').hidden = !$('#items').hidden; $('#bItems').classList.toggle('on', !$('#items').hidden); store.set('f3v2items', !$('#items').hidden); renderItems(); };
if (store.get('f3v2items', true)) { $('#items').hidden = false; $('#bItems').classList.add('on'); }

/* ============ quote e simboli dei vincoli dello schizzo (clic per modificare) ============ */
const dimsEl = $('#dims'); let DIMS = [];
function renderDims() {
  DIMS = []; const f = S.cur && feat(S.cur), P = f && skPlaneOf(f.id);
  /* con un profilo scelto o durante l'estrusione quote e simboli si nascondono: non coprono la freccia */
  if (f && P && S.tool === 'select' && !DOC.hid[f.id] && !S.active && !S.sel.some(s => s.k === 'reg')) {
    const W = at => toW(P, ...at);
    /* quote che comandano (arancioni) */
    const dirW = (at, d) => d && W([at[0] + d[0], at[1] + d[1]]);
    for (const k of f.cons) if (isDim(k)) { const G = dimGeom(f, k); if (G) DIMS.push({ w: W(G.at), dw: dirW(G.at, G.dir), px: 12, text: dimText(f, k), kind: 'dim', kid: k.id, sk: f.id }); }
    /* misure delle linee/curve scelte non ancora bloccate (tratteggiate): clic per bloccarle */
    for (const s of S.sel) if (s.k === 'crv' && s.sk === f.id) {
      const c = f.curves.find(x => x.id === s.c); if (!c) continue;
      const t = c.t === 'line' ? 'len' : 'rad'; if (f.cons.some(k => k.t === t && k.c === c.id)) continue;
      const k = { t, c: c.id, v: curveMeasure(f, c), dia: c.t === 'circle' ? 1 : undefined }, G = dimGeom(f, k); if (G) DIMS.push({ w: W(G.at), dw: dirW(G.at, G.dir), px: 12, text: dimText(f, k), kind: 'drv', nk: k, sk: f.id });
    }
    /* simboli dei vincoli geometrici, impilati se cadono nello stesso punto */
    const slots = new Map();
    for (const g of conGlyphs(f)) { const key = g.at.map(v => v.toFixed(3)).join(); const n = slots.get(key) || 0; slots.set(key, n + 1); DIMS.push({ w: W(g.at), dw: dirW(g.at, g.dir), px: 15, text: g.txt, kind: 'cg', kid: g.id, sk: f.id, slot: n, pt: g.pt }); }
  }
  dimsEl.innerHTML = DIMS.map((d, i) => d.kind === 'cg'
    ? `<button class="cg ${S.con?.id === d.kid ? 'on' : ''}" data-dim="${i}" title="${esc(CDEF[feat(d.sk).cons.find(k => k.id === d.kid)?.t]?.[0] || '')} · clic per sceglierlo">${esc(d.text)}</button>`
    : `<button class="dim ${d.kind === 'dim' ? 'fix' : 'drv'}" data-dim="${i}" title="${d.kind === 'dim' ? 'Quota: clic per cambiarla' : 'Clic per bloccare questa misura'}">${esc(d.text)}${d.kind === 'dim' ? '<span class="x" data-dimdel="' + i + '" title="Togli la quota">×</span>' : ''}</button>`).join('');
  positionDims();
}
function positionDims() {
  const r = canvas.getBoundingClientRect(), al = $('#arwLbl');
  if (ARW && S.active) { const p = arrow.position.clone().addScaledVector(ARW.N, arrow.scale.x * 1.15).project(camera); al.hidden = false; al.textContent = fmt(ARW.d) + ' mm'; al.style.transform = `translate(${(p.x + 1) / 2 * r.width + 12}px,${(1 - p.y) / 2 * r.height - 10}px)`; } else al.hidden = true;
  if (!DIMS.length) return;
  DIMS.forEach((d, i) => {
    const el = dimsEl.children[i]; if (!el) return; const p = d.w.clone().project(camera);
    let dx = 0, dy = 0;
    if (d.dw) { const q = d.dw.clone().project(camera), sx = (q.x - p.x) * r.width, sy = -(q.y - p.y) * r.height, l = Math.hypot(sx, sy); if (l > 1e-6) { dx = sx / l * d.px; dy = sy / l * d.px; } }
    if (d.kind === 'cg') { if (d.pt) { dx += 12; dy -= 14; } dx += d.slot * 19; }
    el.style.transform = `translate(${(p.x + 1) / 2 * r.width + dx}px,${(1 - p.y) / 2 * r.height + dy}px) translate(-50%,-50%)`; el.style.display = p.z > 1 ? 'none' : '';
  });
}
dimsEl.addEventListener('pointerdown', e => e.stopPropagation());
dimsEl.addEventListener('click', e => {
  const del = e.target.closest('[data-dimdel]');
  if (del) { const d = DIMS[+del.dataset.dimdel], f = d && feat(d.sk); if (f) commit(() => { f.cons = f.cons.filter(k => k.id !== d.kid); }); return; }
  const b = e.target.closest('[data-dim]'); if (!b) return; const d = DIMS[+b.dataset.dim]; if (!d) return;
  if (d.kind === 'cg') { S.con = S.con?.id === d.kid ? null : { sk: d.sk, id: d.kid }; S.sel = []; refresh(); return; }
  const f = feat(d.sk), k0 = d.kind === 'dim' ? f.cons.find(k => k.id === d.kid) : d.nk; if (!k0) return;
  const inp = document.createElement('input'); inp.className = 'dimedit'; inp.inputMode = 'decimal';
  inp.value = k0.t === 'rad' && k0.dia ? fmt(2 * k0.v) : fmt(k0.v);
  b.replaceWith(inp); inp.style.transform = b.style.transform; inp.focus(); inp.select();
  let done = false;
  const fin = ok => {
    if (done) return; done = true; let v = evalExpr(inp.value);
    if (!ok || !isFinite(v)) return renderDims();
    if (k0.t === 'rad' && k0.dia) v /= 2;
    if (!(v > 0) || (k0.t === 'ang' && v >= 180)) { toast('Misura non valida'); return renderDims(); }
    const err = tryEdit(f, () => {
      if (d.kind === 'dim') return setDimValue(f, f.cons.find(k => k.id === d.kid), v);
      const nk = { ...d.nk, v }; if (nk.dia === undefined) delete nk.dia; return addConstraint(f, newCon(nk.t, nk), new Set(dimKeep(f, nk)));
    });
    if (err) { toast(err); renderDims(); }
  };
  inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
});

/* ============ viste ============ */
function lookAt(target, dir, dist) {
  const box = new THREE.Box3(); for (const [, v] of visibleBodies()) box.expandByObject(v.mesh);
  const r = dist || (box.isEmpty() ? 140 : Math.max(60, box.getSize(V3()).length() * 1.4));
  orbit.target.copy(target); camera.position.copy(target).addScaledVector(dir.clone().normalize(), r);
  if (Math.abs(dir.clone().normalize().z) > 0.999) camera.up.set(0, 1, 0); else camera.up.set(0, 0, 1);
  camera.lookAt(target); orbit.update(); camera.up.set(0, 0, 1); invalidate();
}
function fitView(dir = V3(0.55, -0.75, 0.55)) {
  const box = new THREE.Box3(); for (const [, v] of visibleBodies()) box.expandByObject(v.mesh);
  for (const { f, P } of visibleSketches()) for (const p of Object.values(f.pts)) box.expandByPoint(toW(P, ...p));
  if (box.isEmpty()) box.set(V3(-60, -60, 0), V3(60, 60, 30));
  const c = box.getCenter(V3()), s = box.getSize(V3()).length();
  lookAt(c, dir, Math.max(50, s / (2 * Math.tan(camera.fov * D2R / 2)) * 1.15));
}
$('#views').addEventListener('click', e => {
  const v = e.target.closest('[data-view]')?.dataset.view; if (!v) return;
  const D = { iso: V3(0.55, -0.75, 0.55), top: V3(0, -0.0001, 1), front: V3(0, -1, 0), right: V3(1, 0, 0) };
  fitView(D[v] || D.iso);
});

/* ============ file ============ */
let downloads = null;
(window.claude?.use?.('downloads') ?? Promise.resolve(null)).then(d => { downloads = d; }).catch(() => {});
async function saveFile(filename, data) {
  if (!downloads) {
    try { const blob = data instanceof Blob ? data : new Blob([data]); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); toast('File pronto: ' + filename); }
    catch { toast('Il salvataggio dei file non è disponibile in questa vista', 4000); }
    return;
  }
  try { await downloads.save({ filename, data }); toast('File pronto: ' + filename); }
  catch (e) { if (e?.code === 'host_unavailable') toast('Questa app non può salvare file: aprila nel browser o su computer', 4500); else if (e?.code !== 'declined') toast('Salvataggio non riuscito (' + (e?.code || 'errore') + ')'); }
}
const fileName = ext => (DOC.name || 'progetto').replace(/[^\w\- àèéìòù]+/gi, '').trim().replace(/\s+/g, '_') + ext;
function exportSTL(ids) {
  ids = (ids?.length ? ids : [...MOD.st.bodies.keys()].filter(id => !DOC.hid[id]));
  if (!ids.length) return toast('Non c\'è nessun corpo da esportare');
  let n = 0; const mis = ids.map(id => meshInfo(MOD.st.bodies.get(id))); for (const mi of mis) n += mi.nt;
  const buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf); const hdr = 'Forma3D 2 STL'; for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true); let o = 84;
  for (const mi of mis) for (let t = 0; t < mi.nt; t++) {
    dv.setFloat32(o, mi.tn[t * 3], true); dv.setFloat32(o + 4, mi.tn[t * 3 + 1], true); dv.setFloat32(o + 8, mi.tn[t * 3 + 2], true); o += 12;
    for (let k = 0; k < 3; k++) { const p = mi.tv[t * 3 + k] * 3; dv.setFloat32(o, mi.pos[p], true); dv.setFloat32(o + 4, mi.pos[p + 1], true); dv.setFloat32(o + 8, mi.pos[p + 2], true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  saveFile(fileName('.stl'), new Uint8Array(buf));
}
function loadDoc(d, msg) {
  if (!d || !Array.isArray(d.feats)) return toast('File non valido');
  DOC = { ...blankDoc(), ...d }; DOC.feats.forEach(migrateSketch); UNDO.length = 0; REDO.length = 0; MOD.cache = []; S.sel = []; S.active = S.feat = S.cur = null;
  $('#pname').value = DOC.name; changed(); fitView(); if (msg) toast(msg); loadMeshes();
}
$('#bNew').onclick = () => { if (DOC.feats.length && !confirm('Iniziare un nuovo progetto? Quello attuale verrà sostituito (salvalo prima con «Salva»).')) return; loadDoc(blankDoc(), 'Nuovo progetto'); };
$('#bSave').onclick = () => saveFile(fileName('.forma3d.json'), new TextEncoder().encode(docFile()));
$('#bImp').onclick = () => openImport();
$('#impStl').onclick = () => $('#stlIn').click(); $('#impV1').onclick = () => $('#v1In').click();
for (const id of ['#stlIn', '#v1In']) $(id).onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('#imp').hidden = true; await openFile(f); };
$('#imp').addEventListener('click', e => { const b = e.target.closest('[data-v1]'); if (b) { const r = IMPL[+b.dataset.v1]; $('#imp').hidden = true; importV1(r); return; } if (e.target.id === 'imp' || e.target.closest('[data-close]')) $('#imp').hidden = true; });
$('#bOpen').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; await openFile(f); };
$('#bStl').onclick = () => exportSTL();
$('#pname').addEventListener('change', () => commit(() => { DOC.name = $('#pname').value.trim() || 'Progetto senza nome'; }));
function undo() { if (!UNDO.length) return; REDO.push(snapDoc()); DOC = JSON.parse(UNDO.pop()); S.active = null; endChain(); $('#pname').value = DOC.name; changed(); }
function redo() { if (!REDO.length) return; UNDO.push(snapDoc()); DOC = JSON.parse(REDO.pop()); S.active = null; endChain(); $('#pname').value = DOC.name; changed(); }
$('#bUndo').onclick = undo; $('#bRedo').onclick = redo;
document.querySelectorAll('#tools [data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('#bHelp').onclick = () => { $('#help').hidden = false; };
$('#help').addEventListener('click', e => { if (e.target.id === 'help' || e.target.closest('[data-close]')) $('#help').hidden = true; });
function hidePop() {}

/* ============ tastiera ============ */
addEventListener('keydown', e => {
  if (e.target.matches('input, textarea, select')) return;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl && k.toLowerCase() === 's') { e.preventDefault(); $('#bSave').click(); return; }
  if (ctrl) return;
  if (S.tool !== 'select' && DR.pts.length && /^[0-9.,]$/.test(k) && !dimIn.hidden) { e.preventDefault(); dimIn.value = k; dimIn.focus(); return; }
  if (S.active && /^[0-9.,-]$/.test(k)) { const i = ctx.querySelector('input[data-f]'); if (i) { e.preventDefault(); i.value = k; i.focus(); } return; }
  if (k === 'Escape') { if (!$('#help').hidden || !$('#imp').hidden) { $('#help').hidden = true; $('#imp').hidden = true; return; } if (S.tool !== 'select') { if (DR.pts.length) endChain(); else setTool('select'); return; } if (S.active) { endActive(); clearSel(); S.cur = null; refresh(); return; } clearSel(); S.cur = null; refresh(); return; }
  if (k === 'Enter') { if (S.active) { endActive(); clearSel(); S.cur = null; refresh(); } else if (S.tool !== 'select' && DR.pts.length) endChain(); return; }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); return; }
  const map = { l: 'line', r: 'rect', c: 'circle', a: 'arc', p: 'poly', v: 'select' };
  if (map[k.toLowerCase()]) { setTool(map[k.toLowerCase()]); return; }
  if (k.toLowerCase() === 'e' && arrow.visible && !S.active) { action('extrude'); return; }
  if (k.toLowerCase() === 'f') { fitView(); return; }
  if (k.toLowerCase() === 'g' && selBodies().length) { S.gmode = S.gmode === 'translate' ? 'rotate' : 'translate'; tc.setMode(S.gmode); renderPanel(); }
});

/* ============ avvio ============ */
function loop() {
  requestAnimationFrame(loop); orbit.update();
  if (dirty) { dirty = false; scaleArrow(); positionDims(); if (DR.label && S.tool !== 'select' && DR.cur) showDimIn(DR.label, DR.P || DR.cur.P); renderer.render(scene, camera); }
}
resize(); loop();
{ const d = store.get('f3v2doc', null); if (d && Array.isArray(d.feats)) { DOC = { ...blankDoc(), ...d }; DOC.feats.forEach(migrateSketch); } $('#pname').value = DOC.name; }
renderPanel(); renderHistory(); renderItems();
import('manifold-3d').then(m => m.default(mfOpts())).then(w => {
  w.setup(); MF = w; $('#loading').hidden = true;
  loadMeshes();
  try { changed(); } catch (e) { console.error(e); DOC = blankDoc(); changed(); toast('Il progetto salvato non si apre: ne inizio uno nuovo'); }
  fitView();
}).catch(e => { console.warn('Manifold non disponibile', e); $('#loading').innerHTML = '<div>Il motore geometrico non si è caricato. Ricarica la pagina.</div>'; });
