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
  const it = pickAt(e); let h = it ? { ...it } : null;
  if (h?.k === 'face' && S.sel.some(s => s.k === 'body' && s.b === h.b)) h = null;
  const key = x => x ? JSON.stringify([x.k, x.sk, x.c, x.p, x.b, x.g, x.k === 'reg' ? x.pt : 0]) : '';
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
  const add = e.shiftKey || e.ctrlKey || e.metaKey, it = pickAt(e);
  if (!it) { if (!add) { endActive(); clearSel(); S.cur = null; refresh(); } return; }
  if (dbl && it.k === 'face') { if (!add) S.sel = S.sel.filter(s => !(s.k === 'face' && s.b === it.b)); select([{ k: 'body', b: it.b }], add); return; }
  if (dbl && it.sk) { const ev = evalSketch(feat(it.sk)); select(ev.regions.map(r => ({ k: 'reg', sk: it.sk, pt: r.pt })), false); return; }
  const item = it.k === 'face' ? { k: 'face', b: it.b, n: it.n, pt: it.pt } : it.k === 'reg' ? { k: 'reg', sk: it.sk, pt: it.pt } : it.k === 'crv' ? { k: 'crv', sk: it.sk, c: it.c } : it.k === 'pt' ? { k: 'pt', sk: it.sk, p: it.p } : it;
  if (it.k === 'face' && S.sel.some(s => s.k === 'body' && s.b === it.b) && !add) { select([{ k: 'body', b: it.b }], false); return; }
  select([item], add);
});
canvas.addEventListener('dblclick', e => e.preventDefault());
canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (S.tool !== 'select' && DR.pts.length && !down?.moved) endChain(); });

/* trascinare punti e linee dello schizzo: i vincoli tengono la forma, i corpi si aggiornano subito */
function skDrag(e, dr) {
  setRay(e); const hp = rayPlane(dr.P); if (!hp) return;
  const q = toL(dr.P, hp.w), st = niceStep(pxAt(hp.t) * 3), sq = [r6(Math.round(q[0] / st) * st), r6(Math.round(q[1] / st) * st)];
  live(() => {
    const f = dr.f, it = dr.it, O = dr.orig;
    f.pts = JSON.parse(JSON.stringify(O.pts)); for (const c of f.curves) { const oc = O.curves.find(x => x.id === c.id); if (oc) Object.assign(c, JSON.parse(JSON.stringify(oc))); }
    if (!dr.q0) { dr.q0 = q; }
    if (it.k === 'pt') { f.pts[it.p] = sq; solve(f, new Set([it.p])); return; }
    const c = f.curves.find(x => x.id === it.c); if (!c) return;
    if (c.t === 'line') { const dx = sq[0] - Math.round(dr.q0[0] / st) * st, dy = sq[1] - Math.round(dr.q0[1] / st) * st; for (const k of ['a', 'b']) { const p = O.pts[c[k]]; f.pts[c[k]] = [r6(p[0] + dx), r6(p[1] + dy)]; } solve(f, new Set([c.a, c.b])); }
    else if (c.t === 'circle') { const o = f.pts[c.o]; c.r = r6(Math.max(0.05, Math.round(dist2(o, q) / st) * st)); const k = f.cons.find(k => k.t === 'rad' && k.c === c.id); if (k) k.v = c.r; }
    else if (c.t === 'arc') { c.k = r6(bulge3(f.pts[c.a], f.pts[c.b], q)); const k = f.cons.find(k => k.t === 'rad' && k.c === c.id); if (k) k.v = r6(curveMeasure(f, c)); }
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
  else if (S.active && feat(S.active)) h = extrudePanel(feat(S.active));
  else if (S.feat && feat(S.feat)) h = featPanel(feat(S.feat));
  else if (!S.sel.length) h = idlePanel();
  else { const k = S.sel[0].k; h = k === 'reg' ? regPanel() : k === 'face' ? facePanel() : k === 'body' ? bodyPanel() : sketchItemPanel(); }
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
    line: 'Clic per ogni punto. Clic sul primo punto per chiudere, Esc o tasto destro per finire. Scrivi un numero per la lunghezza.',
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
  <div class="row">${btn('extrude', '<svg class="ic"><use href="#i-ext"/></svg>Estrudi', 'pri big')}</div>
  <p class="hint">Oppure trascina la freccia blu. Maiusc+clic aggiunge altri profili.</p>
  <h4>Schizzo</h4><div class="row">${btn('allreg', 'Tutti i profili')}${btn('skedit', 'Modifica schizzo')}${btn('skhide', 'Nascondi')}</div>`;
}
function facePanel() {
  const it = S.sel[0], v = VIEW.bodies.get(it.b), g = faceGroupOf(it), G = v?.mi.groups[g]; if (!G) return '';
  if (S.sel.length > 1) return `<h3>${S.sel.length} facce</h3><div class="row">${btn('selbody', 'Scegli i corpi')}</div>`;
  const P = frameFor(A3(G.n), A3(G.c)), bb = bbOf(faceLoops(v.mi, g, P).flat());
  return G.planar ? `<h3>Faccia piana</h3><p class="sub">${esc(bodyProps(it.b).name)} · ${fmt(bb[2] - bb[0])} × ${fmt(bb[3] - bb[1])} mm</p>
    <div class="row">${btn('extrude', '<svg class="ic"><use href="#i-ext"/></svg>Estrudi', 'pri big')}</div>
    <p class="hint">Trascina la freccia: in fuori aggiunge, in dentro toglie materiale.</p>
    <div class="row">${btn('sketchon', 'Disegna su questa faccia')}${btn('selbody', 'Scegli il corpo')}</div>`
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
  <h4>Altro</h4><div class="row">${btn('hide', 'Nascondi')}${btn('stlsel', 'Esporta STL')}${btn('del', 'Elimina', 'red')}</div>`;
}
function sketchItemPanel() {
  const f = feat(S.sel[0].sk); if (!f) return '';
  const crvs = S.sel.filter(s => s.k === 'crv').map(s => f.curves.find(c => c.id === s.c)).filter(Boolean);
  const pts = S.sel.filter(s => s.k === 'pt').map(s => s.p).filter(p => f.pts[p]);
  let h = `<h3>${crvs.length + pts.length > 1 ? (crvs.length + pts.length) + ' elementi' : crvs[0] ? { line: 'Linea', circle: 'Cerchio', arc: 'Arco' }[crvs[0].t] : 'Punto'}</h3><p class="sub">${esc(f.name)}</p>`;
  if (crvs.length === 1 && !pts.length) {
    const c = crvs[0], m = curveMeasure(f, c), has = t => f.cons.some(k => k.c === c.id && k.t === t);
    if (c.t === 'line') h += `<div class="grid2">${fld('len', 'Lunghezza (mm)', fmt(m))}</div><h4>Vincoli</h4><div class="row">${btn('con-h', 'Orizzontale', has('h') ? 'on' : '')}${btn('con-v', 'Verticale', has('v') ? 'on' : '')}${has('len') ? btn('con-len', 'Libera la lunghezza') : ''}</div>`;
    if (c.t === 'circle') h += `<div class="grid2">${fld('dia', 'Diametro (mm)', fmt(2 * m))}</div>`;
    if (c.t === 'arc') h += `<div class="grid2">${fld('rad', 'Raggio (mm)', fmt(m))}</div>`;
  }
  if (pts.length === 1 && !crvs.length) { const p = f.pts[pts[0]]; h += `<div class="grid2">${fld('px', 'X', fmt(p[0]))}${fld('py', 'Y', fmt(p[1]))}</div>`; }
  h += `<p class="hint">Trascina punti e linee per modificarli: i corpi si aggiornano.</p><div class="row">${btn('delsk', 'Elimina (Canc)', 'red')}${btn('allreg', 'Profili dello schizzo')}</div>`;
  return h;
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
  if (f.type === 'sketch') h += `<p class="hint">${f.curves.length} curve · ${evalSketch(f).regions.length} profili${f.attach ? ' · segue la faccia su cui è disegnato' : ''}</p><div class="row">${btn('skedit', 'Modifica')}${btn('allreg', 'Profili')}${btn('skhide', DOC.hid[f.id] ? 'Mostra' : 'Nascondi')}</div>`;
  if (f.type === 'move') { const M = new THREE.Matrix4().fromArray(f.m), t = V3().setFromMatrixPosition(M); h += `<p class="hint">Spostamento ${fmt(t.x)}, ${fmt(t.y)}, ${fmt(t.z)} mm di ${f.bodies.length} corp${f.bodies.length === 1 ? 'o' : 'i'}</p>`; }
  if (f.type === 'bool') h += `<p class="hint">${{ union: 'Unione', sub: 'Sottrazione', isect: 'Intersezione' }[f.kind]} su ${esc(bodyProps(f.target).name)}</p>`;
  h += `<div class="row" style="margin-top:8px">${btn('delfeat', 'Elimina passo', 'red')}</div><p class="hint">I passi successivi si ricalcolano da soli.</p>`;
  return h;
}
ctx.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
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
    case 'stlsel': exportSTL(selBodies()); break;
    case 'del': case 'delsk': deleteSel(); break;
    case 'con-h': case 'con-v': case 'con-len': { const c = S.sel[0].c, t = a.slice(4); commit(() => { const i = f0.cons.findIndex(k => k.c === c && k.t === t); if (i >= 0) f0.cons.splice(i, 1); else { f0.cons = f0.cons.filter(k => !(k.c === c && (k.t === 'h' || k.t === 'v'))); f0.cons.push({ t, c }); solve(f0, new Set([f0.curves.find(x => x.id === c).a])); } }); break; }
  }
}
function field(k, val) {
  const v = num(val), f0 = S.sel[0]?.sk && feat(S.sel[0].sk);
  if (k === 'sides') { if (v >= 3) S.sides = Math.round(v); return; }
  if (k === 'bname') { const id = selBodies()[0]; commit(() => { DOC.props[id] = { ...bodyProps(id), name: val.trim() || 'Corpo' }; }); return; }
  if (k === 'fname') { const f = feat(S.feat); commit(() => { f.name = val.trim() || f.name; }); return; }
  if (['mx', 'my', 'mz'].includes(k)) return;
  if (!isFinite(v)) { renderPanel(); return; }
  if (k === 'ed') { const f = feat(S.active); if (Math.abs(v) < 1e-6) return; commit(() => { f.d = v; resolveOp(f); opChanged(f); }); return; }
  if (!f0) return;
  const c = f0.curves.find(x => x.id === S.sel[0].c);
  commit(() => {
    if (k === 'len' && c && v > 0) { f0.cons = f0.cons.filter(x => !(x.c === c.id && x.t === 'len')); f0.cons.push({ t: 'len', c: c.id, v }); solve(f0, new Set([c.a])); }
    if ((k === 'dia' || k === 'rad') && c && v > 0) { const r = k === 'dia' ? v / 2 : v; f0.cons = f0.cons.filter(x => !(x.c === c.id && x.t === 'rad')); f0.cons.push({ t: 'rad', c: c.id, v: r }); solve(f0); }
    if ((k === 'px' || k === 'py')) { const p = S.sel[0].p; f0.pts[p][k === 'px' ? 0 : 1] = v; solve(f0, new Set([p])); }
  });
}
function deleteSel() {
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
const ICON = { sketch: 'sketch', extrude: 'ext', move: 'move', bool: 'bool', del: 'x' };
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
  if (f.type === 'extrude') S.active = f.id; else S.feat = f.id;
  S.cur = f.type === 'sketch' ? f.id : f.type === 'extrude' && f.src.k === 'prof' ? f.src.sk : null;
  refresh();
});
function renderItems() {
  const el = $('#itemsList'); if ($('#items').hidden) return;
  const bodies = [...(MOD.st?.bodies.keys() || [])], sks = DOC.feats.filter(f => f.type === 'sketch');
  const eye = (id) => `<button class="eye" data-vis="${id}" title="${DOC.hid[id] ? 'Mostra' : 'Nascondi'}"><svg class="ic"><use href="#i-${DOC.hid[id] ? 'eyeoff' : 'eye'}"/></svg></button>`;
  el.innerHTML = `<h4>Corpi</h4>${bodies.length ? bodies.map(id => `<div class="li ${S.sel.some(s => s.k === 'body' && s.b === id) ? 'on' : ''} ${DOC.hid[id] ? 'off' : ''}"><span class="dot" style="background:${bodyProps(id).color}"></span><button class="nm" data-ib="${id}">${esc(bodyProps(id).name)}</button>${eye(id)}</div>`).join('') : '<p class="hint">Nessun corpo</p>'}
  <h4>Schizzi</h4>${sks.length ? sks.map(f => `<div class="li ${S.cur === f.id ? 'on' : ''} ${DOC.hid[f.id] ? 'off' : ''}"><svg class="ic sm"><use href="#i-sketch"/></svg><button class="nm" data-is="${f.id}">${esc(f.name)}</button>${eye(f.id)}</div>`).join('') : '<p class="hint">Nessuno schizzo</p>'}`;
}
$('#itemsList').addEventListener('click', e => {
  const v = e.target.closest('[data-vis]'), b = e.target.closest('[data-ib]'), s = e.target.closest('[data-is]');
  if (v) { const id = v.dataset.vis; commit(() => { if (DOC.hid[id]) delete DOC.hid[id]; else DOC.hid[id] = true; }); return; }
  if (S.tool !== 'select') setTool('select');
  if (b) { if (DOC.hid[b.dataset.ib]) return toast('Il corpo è nascosto: mostralo con l\'occhio'); select([{ k: 'body', b: b.dataset.ib }], e.shiftKey || e.ctrlKey); }
  if (s) { S.sel = []; S.active = null; S.feat = s.dataset.is; S.cur = s.dataset.is; refresh(); }
});
$('#bItems').onclick = () => { $('#items').hidden = !$('#items').hidden; $('#bItems').classList.toggle('on', !$('#items').hidden); store.set('f3v2items', !$('#items').hidden); renderItems(); };
if (store.get('f3v2items', true)) { $('#items').hidden = false; $('#bItems').classList.add('on'); }

/* ============ quote dello schizzo (clic per modificare) ============ */
const dimsEl = $('#dims'); let DIMS = [];
function renderDims() {
  DIMS = []; const f = S.cur && feat(S.cur), P = f && skPlaneOf(f.id);
  if (f && P && S.tool === 'select' && !DOC.hid[f.id]) {
    const selC = new Set(S.sel.filter(s => s.k === 'crv' && s.sk === f.id).map(s => s.c));
    for (const c of f.curves) {
      const con = f.cons.find(k => k.c === c.id && (k.t === 'len' || k.t === 'rad')), on = selC.has(c.id);
      if (!con && !on) continue;
      const m = curveMeasure(f, c); let at, text, kind;
      if (c.t === 'line') { const a = f.pts[c.a], b = f.pts[c.b], l = Math.max(1e-9, dist2(a, b)); at = [(a[0] + b[0]) / 2 - (b[1] - a[1]) / l * 0.001, (a[1] + b[1]) / 2 + (b[0] - a[0]) / l * 0.001]; text = fmt(m); kind = 'len'; }
      else if (c.t === 'circle') { const o = f.pts[c.o]; at = [o[0] + c.r * 0.7071, o[1] + c.r * 0.7071]; text = '⌀' + fmt(2 * m); kind = 'dia'; }
      else { const g = arcInfo(f.pts[c.a], f.pts[c.b], c.k); if (!g) continue; const t = g.a0 + g.th / 2; at = [g.c[0] + g.r * Math.cos(t), g.c[1] + g.r * Math.sin(t)]; text = 'R' + fmt(m); kind = 'rad'; }
      DIMS.push({ w: toW(P, ...at), text, kind, c: c.id, fixed: !!con, sk: f.id });
    }
  }
  dimsEl.innerHTML = DIMS.map((d, i) => `<button class="dim ${d.fixed ? 'fix' : ''}" data-dim="${i}" title="${d.fixed ? 'Misura bloccata: clic per cambiarla' : 'Clic per bloccare questa misura'}">${d.text}</button>`).join('');
  positionDims();
}
function positionDims() {
  const r = canvas.getBoundingClientRect(), al = $('#arwLbl');
  if (ARW && S.active) { const p = arrow.position.clone().addScaledVector(ARW.N, arrow.scale.x * 1.15).project(camera); al.hidden = false; al.textContent = fmt(ARW.d) + ' mm'; al.style.transform = `translate(${(p.x + 1) / 2 * r.width + 12}px,${(1 - p.y) / 2 * r.height - 10}px)`; } else al.hidden = true;
  if (!DIMS.length) return;
  DIMS.forEach((d, i) => { const el = dimsEl.children[i]; if (!el) return; const p = d.w.clone().project(camera); el.style.transform = `translate(${(p.x + 1) / 2 * r.width}px,${(1 - p.y) / 2 * r.height}px) translate(-50%,-50%)`; el.style.display = p.z > 1 ? 'none' : ''; });
}
dimsEl.addEventListener('click', e => {
  const b = e.target.closest('[data-dim]'); if (!b) return; const d = DIMS[+b.dataset.dim]; if (!d) return;
  const inp = document.createElement('input'); inp.className = 'dimedit'; inp.value = d.text.replace(/^[⌀R]/, ''); inp.inputMode = 'decimal';
  b.replaceWith(inp); inp.style.transform = b.style.transform; inp.focus(); inp.select();
  let done = false;
  const fin = ok => {
    if (done) return; done = true; const v = num(inp.value);
    if (ok && v > 0) { const f = feat(d.sk), c = f.curves.find(x => x.id === d.c); commit(() => { if (d.kind === 'len') { f.cons = f.cons.filter(x => !(x.c === c.id && x.t === 'len')); f.cons.push({ t: 'len', c: c.id, v }); solve(f, new Set([c.a])); } else { f.cons = f.cons.filter(x => !(x.c === c.id && x.t === 'rad')); f.cons.push({ t: 'rad', c: c.id, v: d.kind === 'dia' ? v / 2 : v }); solve(f); } }); }
    else renderDims();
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
  DOC = { ...blankDoc(), ...d }; UNDO.length = 0; REDO.length = 0; MOD.cache = []; S.sel = []; S.active = S.feat = S.cur = null;
  $('#pname').value = DOC.name; changed(); fitView(); if (msg) toast(msg);
}
$('#bNew').onclick = () => { if (DOC.feats.length && !confirm('Iniziare un nuovo progetto? Quello attuale verrà sostituito (salvalo prima con «Salva»).')) return; loadDoc(blankDoc(), 'Nuovo progetto'); };
$('#bSave').onclick = () => saveFile(fileName('.forma3d.json'), new TextEncoder().encode(JSON.stringify({ format: 'forma3d2', doc: DOC })));
$('#bOpen').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const o = JSON.parse(await f.text()); loadDoc(o.doc || o, 'Aperto: ' + f.name); } catch { toast('Non riesco a leggere il file'); } };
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
  if (S.active && /^[0-9.,-]$/.test(k)) { const i = ctx.querySelector('[data-f="ed"]'); if (i) { e.preventDefault(); i.value = k; i.focus(); } return; }
  if (k === 'Escape') { if (!$('#help').hidden) { $('#help').hidden = true; return; } if (S.tool !== 'select') { if (DR.pts.length) endChain(); else setTool('select'); return; } if (S.active) { endActive(); clearSel(); S.cur = null; refresh(); return; } clearSel(); S.cur = null; refresh(); return; }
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
{ const d = store.get('f3v2doc', null); if (d && Array.isArray(d.feats)) DOC = { ...blankDoc(), ...d }; $('#pname').value = DOC.name; }
renderPanel(); renderHistory(); renderItems();
import('manifold-3d').then(m => m.default(mfOpts())).then(w => {
  w.setup(); MF = w; $('#loading').hidden = true;
  try { changed(); } catch (e) { console.error(e); DOC = blankDoc(); changed(); toast('Il progetto salvato non si apre: ne inizio uno nuovo'); }
  fitView();
}).catch(e => { console.warn('Manifold non disponibile', e); $('#loading').innerHTML = '<div>Il motore geometrico non si è caricato. Ricarica la pagina.</div>'; });
