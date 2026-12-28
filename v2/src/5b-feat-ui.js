/* ============ Fase 3: pannelli e scelte delle nuove operazioni ============
   Ogni operazione nasce dalla selezione (spigoli, facce, profili, corpi), diventa il passo attivo S.active
   e si modifica dal pannello; alcuni clic nella vista sono intercettati da activePick (asse, facce, piano). */
const EDITABLE = new Set(['extrude', 'fillet', 'shell', 'revolve', 'mirror', 'pattern', 'split']);
const selEdges = () => S.sel.filter(s => s.k === 'edge');
const edgeRef = s => ({ b: s.b, pt: s.pt, na: s.na, nb: s.nb });
function edgePanel() {
  const n = selEdges().length;
  return `<h3>${n === 1 ? 'Spigolo' : n + ' spigoli'}</h3><p class="sub">${esc(bodyProps(S.sel[0].b).name)}</p>
  <div class="row">${btn('fillet', 'Raccordo', 'pri big')}${btn('chamfer', 'Smusso', 'big')}</div>
  <p class="hint">Maiusc+clic per aggiungere altri spigoli. Vale per gli spigoli dritti tra facce piane e per i bordi di cilindri e fori.</p>
  <div class="row">${btn('selbody', 'Scegli il corpo')}</div>`;
}
function startFeat(f) {
  commit(() => { DOC.feats.push(f); if (f.type === 'revolve') { resolveOp(f); opChanged(f); } });
  S.sel = []; S.feat = null; S.active = f.id; S.cur = f.type === 'revolve' ? f.src.sk : null; refresh();
  if (MOD.errs[f.id]) toast(MOD.errs[f.id]);
}
/* asse proposto per la rivoluzione: una linea dello schizzo staccata dal profilo (la più vicina), poi l'asse Y o X
   dello schizzo, infine un lato del profilo (meglio se parallelo all'asse Y). Si cambia cliccando una linea. */
function autoAxis(sk, polys) {
  const free = [], edge = [];
  for (const c of sk.curves) {
    if (c.t !== 'line') continue; const ax = revolveAxis({ src: { sk: sk.id }, axis: { c: c.id } }); if (!ax || !revolveSide(polys, ax)) continue;
    let dmin = Infinity; for (const p of polys.flat(2)) dmin = Math.min(dmin, Math.abs(ax.D[0] * (p[1] - ax.A[1]) - ax.D[1] * (p[0] - ax.A[0])));
    (dmin > 1e-4 ? free : edge).push({ d: dmin, v: Math.abs(ax.D[1]), axis: { c: c.id } });
  }
  if (free.length) return free.sort((a, b) => a.d - b.d)[0].axis;
  for (const k of ['v', 'u']) if (revolveSide(polys, revolveAxis({ src: { sk: sk.id }, axis: { k } }))) return { k };
  return edge.length ? edge.sort((a, b) => b.v - a.v)[0].axis : null;
}
function featBox(ids, f) { const st = f ? stateBefore(f) : MOD.st, b = new THREE.Box3(); for (const id of ids) { const m = st.bodies.get(id); if (!m) continue; const bb = m.boundingBox(); b.expandByPoint(A3(bb.min)); b.expandByPoint(A3(bb.max)); } return b; }
function planeDefault(type, ids, ax, f) {
  const bb = featBox(ids, f), k = { x: 'x', y: 'y', z: 'z' }[ax];
  return { ax, o: r6(type === 'mirror' ? bb.max[k] : bb.getCenter(V3())[k]) };
}
function featAction(a) {
  const f = S.active && feat(S.active);
  if (a === 'fillet' || a === 'chamfer') { const edges = selEdges().map(edgeRef); if (!edges.length) return; startFeat({ id: nid('f'), type: 'fillet', name: nextName(a), edges, r: 1, k: a === 'fillet' ? 'f' : 'c' }); return; }
  if (a === 'shell') {
    const s0 = S.sel[0]; if (!s0?.b) return; const body = s0.b;
    const open = S.sel.filter(s => s.k === 'face' && s.b === body).map(s => ({ n: s.n, pt: s.pt }));
    startFeat({ id: nid('h'), type: 'shell', name: nextName('shell'), body, open, t: 2 }); return;
  }
  if (a === 'revolve') {
    const it = S.sel[0]; if (it?.k !== 'reg') return; const sk = feat(it.sk), ev = evalSketch(sk);
    const pts = S.sel.filter(s => s.k === 'reg').map(s => s.pt.map(r6)), polys = pts.map(p => findRegion(ev, p)).filter(Boolean).map(r => [r.outer, ...r.holes]);
    const axis = autoAxis(sk, polys); if (!axis) { toast('Disegna una linea accanto al profilo da usare come asse'); return; }
    startFeat({ id: nid('r'), type: 'revolve', name: nextName('revolve'), src: { k: 'prof', sk: sk.id, pts }, axis, ang: 360, op: 'new', targets: [] }); return;
  }
  if (a === 'mirror' || a === 'pattern' || a === 'split') {
    const ids = selBodies(); if (!ids.length) return; const bb = featBox(ids), sz = bb.getSize(V3());
    if (a === 'mirror') startFeat({ id: nid('m'), type: 'mirror', name: nextName('mirror'), bodies: ids, plane: planeDefault('mirror', ids, 'x'), join: false });
    if (a === 'pattern') startFeat({ id: nid('a'), type: 'pattern', name: nextName('pattern'), bodies: ids, kind: 'lin', ax: 'x', n: 3, d: r6(Math.ceil(sz.x + 5)), ang: 360, c: [0, 0, 0], join: false });
    if (a === 'split') startFeat({ id: nid('v'), type: 'split', name: nextName('split'), body: ids[0], plane: planeDefault('split', ids, 'z') });
    return;
  }
  if (!f) return;
  const ed = fn => commit(() => { fn(); if (f.type === 'revolve') { resolveOp(f); opChanged(f); } });
  if (a === 'fk-f' || a === 'fk-c') ed(() => { f.k = a.slice(3); });
  if (a.startsWith('pax-')) { const ax = a.slice(4), ids = f.bodies || [f.body]; ed(() => { f.plane = planeDefault(f.type, ids, ax, f); }); }
  if (a === 'pj-0' || a === 'pj-1') ed(() => { f.join = a === 'pj-1'; });
  if (a === 'pk-lin' || a === 'pk-circ') ed(() => { f.kind = a.slice(3); if (f.kind === 'circ' && f.ax === 'x') f.ax = 'z'; });
  if (a.startsWith('pdir-')) ed(() => { f.ax = a.slice(5); });
  if (a === 'pc-bb') { const c = featBox(f.bodies, f).getCenter(V3()); ed(() => { f.c = c.toArray().map(r6); }); }
  if (a === 'rax-u' || a === 'rax-v') ed(() => { f.axis = { k: a.slice(4) }; });
  if (a === 'shclr') ed(() => { f.open = []; });
}
function featField(k, val) {
  const f = feat(S.active), v = evalExpr(val); if (!f || !isFinite(v)) return false;
  const ed = fn => { commit(() => { fn(); if (f.type === 'revolve') { resolveOp(f); opChanged(f); } }); if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true; };
  if (k === 'fr' && v > 0) return ed(() => { f.r = v; });
  if (k === 'st' && v > 0) return ed(() => { f.t = v; });
  if (k === 'ra' && v > 0) return ed(() => { f.ang = Math.min(360, v); });
  if (k === 'pn' && v >= 2) return ed(() => { f.n = Math.round(v); });
  if (k === 'pd') return ed(() => { f.d = v; });
  if (k === 'pa' && v > 0) return ed(() => { f.ang = Math.min(360, v); });
  if (['pcx', 'pcy', 'pcz'].includes(k)) return ed(() => { f.c = (f.c || [0, 0, 0]).slice(); f.c['xyz'.indexOf(k[2])] = v; });
  if (k === 'po' && f.plane && !f.plane.face) return ed(() => { f.plane = { ...f.plane, o: v }; });
  return false;
}
/* clic nella vista mentre si modifica un passo: asse, facce da aprire, piano, spigoli in più */
function activePick(it) {
  const f = feat(S.active); if (!f) return false;
  if (f.type === 'revolve' && it.k === 'crv' && it.sk === f.src.sk) {
    const c = feat(it.sk).curves.find(x => x.id === it.c); if (c?.t !== 'line') { toast('L\'asse deve essere una linea dritta'); return true; }
    commit(() => { f.axis = { c: c.id }; resolveOp(f); opChanged(f); }); if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true;
  }
  if (f.type === 'shell' && it.k === 'face' && it.b === f.body) {
    const before = stateBefore(f).bodies.get(f.body); if (!before) return true; const mi = meshInfo(before), g = findFace(mi, it.n, it.pt);
    const i = (f.open || []).findIndex(o => findFace(mi, o.n, o.pt) === g);
    commit(() => { f.open = (f.open || []).slice(); if (i >= 0) f.open.splice(i, 1); else f.open.push({ n: it.n, pt: it.pt }); }); return true;
  }
  if ((f.type === 'mirror' || f.type === 'split') && it.k === 'face') {
    const v = VIEW.bodies.get(it.b), g = v && faceGroupOf(it); if (!v || g < 0 || !v.mi.groups[g].planar) { toast('Scegli una faccia piana'); return true; }
    commit(() => { f.plane = { face: { body: it.b, n: it.n, pt: it.pt } }; }); if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true;
  }
  if (f.type === 'fillet' && it.k === 'edge') {
    const st = stateBefore(f), m = st.bodies.get(it.b); if (!m) return true; const mi = meshInfo(m), h = findEdge(mi, it); if (!h) { toast('Questo spigolo nasce dal raccordo stesso'); return true; }
    const i = f.edges.findIndex(e => e.b === it.b && findEdge(mi, e)?.ci === h.ci);
    commit(() => { f.edges = f.edges.slice(); if (i >= 0) f.edges.splice(i, 1); else f.edges.push(edgeRef(it)); if (!f.edges.length) DOC.feats = DOC.feats.filter(x => x !== f); }); return true;
  }
  return false;
}
/* ---- pannelli ---- */
function featHead(f, sub) { const err = MOD.errs[f.id]; return `<h3>${esc(f.name)}</h3><p class="sub">${sub}${err ? ` · <span class="bad">${esc(err)}</span>` : ''}</p>`; }
const featFoot = () => `<div class="row" style="margin-top:8px">${btn('ok', 'Fatto (Invio)', 'pri')}${btn('delfeat', 'Elimina passo', 'red')}</div>`;
const segA = (items, cur) => `<div class="seg">${items.map(([a, l]) => `<button data-a="${a}" class="${cur === a ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const planeName = { x: 'YZ', y: 'XZ', z: 'XY' };
function planeHtml(f) {
  const pl = f.plane || {};
  return `<h4>Piano</h4>${segA([['pax-x', 'YZ'], ['pax-y', 'XZ'], ['pax-z', 'XY']], pl.face ? '' : 'pax-' + pl.ax)}
  ${pl.face ? `<p class="hint">Piano: faccia di ${esc(bodyProps(pl.face.body).name)}. Scegli YZ, XZ o XY per tornare a un piano base.</p>` : `<div class="grid2">${fld('po', 'Posizione ' + pl.ax.toUpperCase() + ' (mm)', fmt(pl.o || 0))}</div>`}
  <p class="hint">Oppure clicca una faccia piana nella vista.</p>`;
}
function activePanel(f) {
  if (f.type === 'extrude') return extrudePanel(f);
  if (f.type === 'fillet') {
    const n = f.edges.length;
    return featHead(f, n + (n === 1 ? ' spigolo' : ' spigoli')) + segA([['fk-f', 'Raccordo'], ['fk-c', 'Smusso']], 'fk-' + f.k)
      + `<div class="grid2" style="margin-top:8px">${fld('fr', f.k === 'c' ? 'Distanza (mm)' : 'Raggio (mm)', fmt(f.r))}</div><p class="hint">Clicca altri spigoli per aggiungerli o toglierli.</p>` + featFoot();
  }
  if (f.type === 'shell') {
    const n = (f.open || []).length;
    return featHead(f, esc(bodyProps(f.body).name)) + `<div class="grid2">${fld('st', 'Spessore (mm)', fmt(f.t))}</div>
      <p class="hint">${n ? n + (n === 1 ? ' faccia aperta' : ' facce aperte') : 'Corpo chiuso, vuoto dentro'}. Clicca le facce del corpo per aprirle o richiuderle.</p>
      ${n ? `<div class="row">${btn('shclr', 'Chiudi tutte le facce')}</div>` : ''}` + featFoot();
  }
  if (f.type === 'revolve') {
    const sk = feat(f.src.sk), c = f.axis?.c && sk?.curves.find(x => x.id === f.axis.c);
    return featHead(f, 'Da ' + esc(sk?.name || 'schizzo')) + `<h4>Asse</h4>${segA([['rax-u', 'Asse X'], ['rax-v', 'Asse Y']], f.axis?.k ? 'rax-' + f.axis.k : '')}
      <p class="hint">${c ? 'Asse: la linea tratteggiata dello schizzo. ' : 'Asse ' + (f.axis?.k === 'u' ? 'X' : 'Y') + ' dello schizzo (tratteggiato). '}Clicca una linea dello schizzo per usarla come asse.</p>
      <div class="grid2" style="margin-top:8px">${fld('ra', 'Angolo (°)', fmt(f.ang))}</div>
      <h4>Operazione</h4><div class="seg ops">${btnOp('auto', 'Auto', !f.opUser)}${Object.entries(OPS).map(([k, l]) => btnOp(k, l, f.opUser && f.op === k, f.op === k)).join('')}</div>` + featFoot();
  }
  if (f.type === 'mirror') return featHead(f, f.bodies.length + (f.bodies.length === 1 ? ' corpo' : ' corpi')) + planeHtml(f) + `<h4>Risultato</h4>${segA([['pj-0', 'Copia separata'], ['pj-1', 'Unisci all\'originale']], f.join ? 'pj-1' : 'pj-0')}` + featFoot();
  if (f.type === 'split') return featHead(f, esc(bodyProps(f.body).name)) + planeHtml(f) + '<p class="hint">Il corpo diventa due corpi separati.</p>' + featFoot();
  if (f.type === 'pattern') {
    const circ = f.kind === 'circ', c = f.c || [0, 0, 0];
    return featHead(f, f.bodies.length + (f.bodies.length === 1 ? ' corpo' : ' corpi')) + segA([['pk-lin', 'Lineare'], ['pk-circ', 'Circolare']], 'pk-' + f.kind)
      + `<h4>${circ ? 'Asse di rotazione' : 'Direzione'}</h4>${segA([['pdir-x', 'X'], ['pdir-y', 'Y'], ['pdir-z', 'Z']], 'pdir-' + f.ax)}
      <div class="grid2" style="margin-top:8px">${fld('pn', 'Numero di copie (totale)', f.n)}${circ ? fld('pa', 'Angolo totale (°)', fmt(f.ang)) : fld('pd', 'Passo (mm)', fmt(f.d))}</div>
      ${circ ? `<h4>Centro</h4><div class="grid3">${fld('pcx', 'X', fmt(c[0]))}${fld('pcy', 'Y', fmt(c[1]))}${fld('pcz', 'Z', fmt(c[2]))}</div><div class="row">${btn('pc-bb', 'Centro del corpo')}</div>` : ''}
      <h4>Risultato</h4>${segA([['pj-0', 'Corpi separati'], ['pj-1', 'Un solo corpo']], f.join ? 'pj-1' : 'pj-0')}` + featFoot();
  }
  return featPanel(f);
}
