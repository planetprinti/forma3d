/* ============ stato dell'interfaccia ============
   S.sel: elementi scelti {k:'reg',sk,pt} | {k:'face',b,n,pt} | {k:'body',b} | {k:'crv',sk,c} | {k:'pt',sk,p}
   S.cur = schizzo su cui si lavora (mostra punti e quote), S.active = estrusione in modifica con la freccia,
   S.feat = passo scelto nella cronologia, S.tool = select | line | rect | circle | arc | poly */
const S = { sel: [], hover: null, tool: 'select', cur: null, active: null, feat: null, gmode: 'translate', base: null, sides: 6 };
const TOOLS = { select: 'Seleziona', line: 'Linea', rect: 'Rettangolo', circle: 'Cerchio', arc: 'Arco', poly: 'Poligono' };
const niceStep = x => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(x, 1e-4)))); for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p; return 10 * p; };

function clearSel() { S.sel = []; S.feat = null; S.con = null; }
function endActive() { S.active = null; }
function select(items, add) {
  endActive(); S.feat = null; S.con = null;
  if (!add) S.sel = [];
  for (const it of items) {
    const fam = x => x.k === 'pt' || x.k === 'crv' ? 'sk' : x.k;
    if (S.sel.length && (fam(S.sel[0]) !== fam(it) || ((it.k === 'reg' || fam(it) === 'sk') && S.sel[0].sk !== it.sk))) S.sel = [];
    const i = S.sel.findIndex(s => sameItem(s, it));
    if (i >= 0) { if (add) S.sel.splice(i, 1); } else S.sel.push(it);
  }
  const s0 = S.sel[0]; if (s0 && s0.sk) S.cur = s0.sk; else if (!s0) S.cur = null;
  refresh();
}
function refresh() { syncSketches(); syncHighlight(); updateGizmo(); renderPanel(); renderHistory(); renderItems(); renderDims(); invalidate(); }
let saveT;
function changed() {
  rebuild(); S.hover = null;   /* gli indici di facce e spigoli sotto il mouse non valgono più */
  S.sel = S.sel.filter(it => it.k === 'body' ? MOD.st.bodies.has(it.b) : it.k === 'face' ? MOD.st.bodies.has(it.b) && faceGroupOf(it) >= 0 : it.k === 'edge' ? MOD.st.bodies.has(it.b) && edgeChainOf(it) >= 0 : it.sk ? feat(it.sk) && (it.k !== 'crv' || feat(it.sk).curves.some(c => c.id === it.c)) && (it.k !== 'pt' || feat(it.sk).pts[it.p]) && (it.k !== 'reg' || findRegion(evalSketch(feat(it.sk)), it.pt)) : true);
  if (S.cur && !feat(S.cur)) S.cur = null; if (S.active && !feat(S.active)) S.active = null; if (S.feat && !feat(S.feat)) S.feat = null;
  syncBodies(); refresh();
  clearTimeout(saveT); saveT = setTimeout(() => store.set('f3v2doc', DOC), 300);
}
/* ricalcolo leggero durante i trascinamenti */
let liveReq = false, liveFn = null;
function live(fn) { liveFn = fn; if (liveReq) return; liveReq = true; requestAnimationFrame(() => { liveReq = false; liveFn?.(); rebuild(); syncBodies(); syncSketches(); syncHighlight(); renderDims(); updateArrow(); renderPanelLive(); invalidate(); }); }

/* ============ disegno ============ */
const DR = { P: null, sk: null, attach: null, pts: [], cur: null };
function matchSketch(P) {
  for (const [id, s] of MOD.st?.sk || []) if (!DOC.hid[id] && samePlane(s.P, P)) return { P: s.P, sk: id, attach: feat(id)?.attach || null };
  return { P, sk: null, attach: null };
}
function planeUnder(e) {
  if (S.base) return matchSketch(BASE_PLANES[S.base]);
  const sh = pickAt(e, { sketchOnly: true }), bh = hitBody(e);
  if (sh && (!bh || sh.t <= bh.dist + 0.05)) return { P: skPlaneOf(sh.sk), sk: sh.sk, attach: feat(sh.sk).attach || null };
  if (bh && bh.planar) {
    const G = VIEW.bodies.get(bh.b).mi.groups[bh.g], P = frameFor(A3(G.n), A3(G.c)), m = matchSketch(P);
    return m.sk ? m : { P, sk: null, attach: { body: bh.b, n: G.n.map(r6), pt: G.c.map(r6) } };
  }
  return matchSketch(GROUND);
}
/* punto sotto il mouse con aggancio e vincoli automatici (come in un CAD):
   punto esistente → stesso punto; origine → coincidente; metà di una linea → punto medio; su una curva → sulla curva;
   altrimenti griglia + orizzontale/verticale, perpendicolare alla linea precedente o parallela a un'altra linea */
function drawPoint(e) {
  const pl = DR.P ? { P: DR.P, sk: DR.sk, attach: DR.attach } : planeUnder(e);
  setRay(e); const hp = rayPlane(pl.P); if (!hp) return null;
  let q = toL(pl.P, hp.w), pid = null, axis = null, snap = {}, inf = null; const tol = pxAt(hp.t), f = pl.sk && feat(pl.sk);
  let bd = 9 * tol;
  if (f) for (const id in f.pts) { const p = f.pts[id], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; pid = id; } }
  const first = DR.pts[0], last = DR.pts[DR.pts.length - 1];
  if (!pid && first && !first.pid && DR.pts.length > 2 && Math.hypot(first.q[0] - q[0], first.q[1] - q[1]) < 9 * tol) return { ...pl, q: first.q.slice(), close: true, tol, t: hp.t, inf: 'Chiudi' };
  if (pid) { q = f.pts[pid].slice(); inf = '●'; }
  else if (Math.hypot(q[0], q[1]) < 9 * tol) { q = [0, 0]; snap.orig = true; inf = 'Origine'; }
  else {
    let best = null;
    if (f) {
      const ev = evalSketch(f);
      for (const c of f.curves) {
        if (c.t === 'line') {
          const A = f.pts[c.a], B = f.pts[c.b], m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], dm = dist2(m, q);
          if (dm < 8 * tol && (!best || dm < best.d)) best = { d: dm, q: m, mid: c.id };
          const ds = distSeg(q, A, B);
          if (ds < 6 * tol && (!best || ds + 4 * tol < best.d)) { const dx = B[0] - A[0], dy = B[1] - A[1], t = ((q[0] - A[0]) * dx + (q[1] - A[1]) * dy) / (dx * dx + dy * dy || 1); best = { d: ds + 4 * tol, q: [A[0] + dx * t, A[1] + dy * t], on: c.id }; }
        } else {
          const o = f.pts[c.o], r = curveMeasure(f, c), l = dist2(o, q), ds = Math.abs(l - r);
          if (ds < 6 * tol && l > 1e-9 && (!best || ds + 4 * tol < best.d)) {
            const pr = [o[0] + (q[0] - o[0]) / l * r, o[1] + (q[1] - o[1]) / l * r];
            const poly = ev.polys.find(x => x.id === c.id)?.p; let near = c.t === 'circle';
            if (!near && poly) for (let i = 0; i + 1 < poly.length && !near; i++) if (distSeg(pr, poly[i], poly[i + 1]) < 1e-3 + r * 0.02) near = true;
            if (near) best = { d: ds + 4 * tol, q: pr, on: c.id };
          }
        }
      }
    }
    if (best) { q = best.q.map(r6); if (best.mid) { snap.mid = best.mid; inf = 'Punto medio'; } else { snap.on = best.on; inf = 'Sulla curva'; } }
    else {
      const st = niceStep(tol * 3); q = [r6(Math.round(q[0] / st) * st), r6(Math.round(q[1] / st) * st)];
      if (last && (S.tool === 'line' || (S.tool === 'arc' && DR.pts.length === 1))) {
        const dx = q[0] - last.q[0], dy = q[1] - last.q[1], L = Math.hypot(dx, dy), a = Math.atan2(Math.abs(dy), Math.abs(dx));
        if (L > 1e-6) {
          if (a < 4 * D2R) { q[1] = last.q[1]; axis = 'h'; inf = 'H'; } else if (a > 86 * D2R) { q[0] = last.q[0]; axis = 'v'; inf = 'V'; }
          else if (S.tool === 'line' && f) {
            /* perpendicolare alla linea precedente, altrimenti parallela a una linea dello schizzo */
            const dirOf = c => { const A = f.pts[c.a], B = f.pts[c.b], l = dist2(A, B); return l > 1e-9 ? [(B[0] - A[0]) / l, (B[1] - A[1]) / l] : null; };
            const prev = DR.lastC && f.curves.find(c => c.id === DR.lastC && c.t === 'line'), u = [dx / L, dy / L];
            const tryDir = (d, t, id) => { const cs = u[0] * d[0] + u[1] * d[1]; if (Math.abs(Math.abs(cs) - 1) < 1 - Math.cos(3.5 * D2R)) { const s = Math.sign(cs) * L; q = [r6(last.q[0] + d[0] * s), r6(last.q[1] + d[1] * s)]; inf = t === 'perp' ? '⊥' : '∥'; return { t, d: id }; } return null; };
            const pd = prev && dirOf(prev);
            if (pd) { const r = tryDir([-pd[1], pd[0]], 'perp', prev.id); if (r) snap.rel = r; }
            if (!snap.rel) for (const c of f.curves) { if (c.t !== 'line' || c.id === prev?.id) continue; const d = dirOf(c); if (!d || Math.abs(d[0]) < 1e-6 || Math.abs(d[1]) < 1e-6) continue; const r = tryDir(d, 'par', c.id); if (r) { snap.rel = r; break; } }
          }
        }
      }
    }
  }
  return { ...pl, q, pid, axis, tol, t: hp.t, inf, ...snap };
}
function ensureSketch() {
  let f = DR.sk && feat(DR.sk); if (f) return f;
  f = { id: nid('s'), type: 'sketch', name: nextName('sketch'), plane: DR.P, attach: DR.attach || undefined, pts: {}, curves: [], cons: [] };
  if (!f.attach) delete f.attach;
  DOC.feats.push(f); DR.sk = f.id; S.cur = f.id; return f;
}
function addPt(f, d) {
  if (d.pid && f.pts[d.pid]) return d.pid; const id = nid('p'); f.pts[id] = [r6(d.q[0]), r6(d.q[1])]; d.pid = id;
  if (d.orig) f.cons.push(newCon('coi', { p: id, q: 'O' }));
  if (d.mid && f.curves.some(c => c.id === d.mid)) f.cons.push(newCon('mid', { p: id, c: d.mid }));
  else if (d.on && f.curves.some(c => c.id === d.on)) f.cons.push(newCon('on', { p: id, c: d.on }));
  return id;
}
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function endChain() { DR.pts = []; DR.P = null; DR.sk = null; DR.attach = null; DR.lastC = null; drawPreview(null); hideDimIn(); }
function startDraw(d) {
  DR.P = d.P; DR.sk = d.sk; DR.attach = d.attach; DR.pts = [d]; DR.lastC = null; if (d.sk) S.cur = d.sk;
  /* si parte dal capo libero di una linea: la perpendicolare si riferisce a quella */
  const f = d.sk && feat(d.sk); if (f && d.pid) { const ls = curvesOfPoint(f, d.pid); if (ls.length === 1 && ls[0].t === 'line') DR.lastC = ls[0].id; }
}
function drawClick(e, typed) {
  const d = typed || drawPoint(e); if (!d) return;
  if (!DR.pts.length) { startDraw(d); drawPreview(d); refresh(); return; }
  const a = DR.pts[DR.pts.length - 1], tool = S.tool;
  if (tool === 'line') {
    if (dist2(a.q, d.q) < 1e-6) return;
    const first = DR.pts[0]; let closing = !!d.close;
    commit(() => {
      const f = ensureSketch(), pa = addPt(f, a);
      if (d.close) d.pid = addPt(f, first);
      const connected = d.pid && f.pts[d.pid] && curvesOfPoint(f, d.pid).length > 0;
      const pb = addPt(f, d);
      if (pb === first.pid || connected) closing = true;
      const c = { id: nid('c'), t: 'line', a: pa, b: pb }; f.curves.push(c); DR.lastC = c.id;
      if (d.axis) f.cons.push(newCon(d.axis, { c: c.id }));
      else if (d.rel && f.curves.some(x => x.id === d.rel.d)) f.cons.push(newCon(d.rel.t, { c: c.id, d: d.rel.d }));
      if (d.len) f.cons.push(newCon('len', { c: c.id, v: d.len }));
    });
    if (closing) endChain(); else DR.pts.push(d);
    drawPreview(null); return;
  }
  if (tool === 'arc' && DR.pts.length === 1) { if (dist2(a.q, d.q) < 1e-6) return; DR.pts.push(d); return; }
  if (tool === 'arc') {
    const [p0, p1] = DR.pts, g = arcFrom3(p0.q, p1.q, d.q); if (!g) return;
    commit(() => {
      const f = ensureSketch(), A = addPt(f, p0), B = addPt(f, p1), o = addPt(f, { q: g.o });
      const c = { id: nid('c'), t: 'arc', o, a: g.swap ? B : A, b: g.swap ? A : B }; f.curves.push(c);
      if (typed?.r) { f.cons.push(newCon('rad', { c: c.id, v: typed.r })); solveSketch(f, { keep: new Set([A, B]) }); }
    });
    endChain(); return;
  }
  if (tool === 'rect') {
    const [x0, y0] = a.q, [x1, y1] = d.q; if (Math.abs(x1 - x0) < 1e-6 || Math.abs(y1 - y0) < 1e-6) return;
    commit(() => {
      const f = ensureSketch(), p0 = addPt(f, a), p1 = addPt(f, { q: [x1, y0] }), p2 = addPt(f, d), p3 = addPt(f, { q: [x0, y1] });
      const L = [[p0, p1, 'h'], [p1, p2, 'v'], [p2, p3, 'h'], [p3, p0, 'v']].map(([a, b, t]) => { const c = { id: nid('c'), t: 'line', a, b }; f.curves.push(c); f.cons.push(newCon(t, { c: c.id })); return c; });
      if (typed?.w) { f.cons.push(newCon('len', { c: L[0].id, v: typed.w }), newCon('len', { c: L[1].id, v: typed.h })); }
    });
    endChain(); return;
  }
  if (tool === 'circle') {
    const r = typed?.r || dist2(a.q, d.q); if (r < 1e-4) return;
    commit(() => { const f = ensureSketch(); const c = { id: nid('c'), t: 'circle', o: addPt(f, a), r: r6(r) }; f.curves.push(c); if (typed?.r) f.cons.push(newCon('rad', { c: c.id, v: typed.r, dia: 1 })); });
    endChain(); return;
  }
  if (tool === 'poly') {
    const r = typed?.r || dist2(a.q, d.q); if (r < 1e-4) return; const n = Math.max(3, Math.min(64, S.sides | 0)), a0 = Math.atan2(d.q[1] - a.q[1], d.q[0] - a.q[0]);
    commit(() => {
      const f = ensureSketch(), ids = [];
      for (let i = 0; i < n; i++) ids.push(addPt(f, { q: [r6(a.q[0] + r * Math.cos(a0 + i * TAU / n)), r6(a.q[1] + r * Math.sin(a0 + i * TAU / n))] }));
      ids.forEach((p, i) => f.curves.push({ id: nid('c'), t: 'line', a: p, b: ids[(i + 1) % n] }));
    });
    endChain();
  }
}
/* anteprima di ciò che si sta disegnando (linee bianche) e misura accanto al mouse */
function drawPreview(d) {
  clearGroup(drawGroup); DR.cur = d; if (!d) { $('#infLbl').hidden = true; invalidate(); return; }
  const P = DR.P || d.P, arr = [], pts = DR.pts.map(p => p.q), q = d.q;
  const L = poly => arr.push(...polyLineArr(P, poly, 0.05));
  let label = null;
  if (pts.length) {
    const a = pts[pts.length - 1];
    if (S.tool === 'line') { L([...pts, q]); label = { at: [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2], text: fmt(dist2(a, q)) + ' mm', kind: 'len' }; }
    if (S.tool === 'rect') { L([a, [q[0], a[1]], q, [a[0], q[1]], a]); label = { at: q, text: fmt(Math.abs(q[0] - a[0])) + ' × ' + fmt(Math.abs(q[1] - a[1])), kind: 'wh' }; }
    if (S.tool === 'circle') { const r = dist2(a, q); L(Array.from({ length: 97 }, (_, i) => [a[0] + r * Math.cos(i / 96 * TAU), a[1] + r * Math.sin(i / 96 * TAU)])); L([a, q]); label = { at: q, text: '⌀ ' + fmt(2 * r), kind: 'dia' }; }
    if (S.tool === 'poly') { const r = dist2(a, q), n = Math.max(3, S.sides | 0), a0 = Math.atan2(q[1] - a[1], q[0] - a[0]); L(Array.from({ length: n + 1 }, (_, i) => [a[0] + r * Math.cos(a0 + i * TAU / n), a[1] + r * Math.sin(a0 + i * TAU / n)])); label = { at: q, text: '⌀ ' + fmt(2 * r), kind: 'dia' }; }
    if (S.tool === 'arc' && pts.length === 1) { L([a, q]); label = { at: q, text: fmt(dist2(a, q)) + ' mm', kind: 'none' }; }
    if (S.tool === 'arc' && pts.length === 2) { const g = arcFrom3(pts[0], pts[1], q); if (g) { L(curvePoly({ pts: { a: g.a, b: g.b, o: g.o } }, { t: 'arc', a: 'a', b: 'b', o: 'o' })); label = { at: q, text: 'R ' + fmt(g.r), kind: 'rad' }; } else L([pts[0], pts[1]]); }
  }
  if (arr.length) { const l = segLines(arr, MAT.skDraw); l.renderOrder = 9; drawGroup.add(l); }
  const w = toW(P, ...q).addScaledVector(A3(P.n), 0.05);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(w.toArray(), 3));
  const mk = new THREE.Points(g, new THREE.PointsMaterial({ color: d.pid || d.close ? 0xf5b342 : 0xffffff, size: d.pid || d.close ? 11 : 7, sizeAttenuation: false, depthTest: false })); mk.renderOrder = 10; drawGroup.add(mk);
  DR.label = label; showDimIn(label, P);
  const il = $('#infLbl'); if (d.inf) { const w2 = toW(P, ...q).project(camera), r = canvas.getBoundingClientRect(); il.hidden = false; il.textContent = d.inf; il.style.transform = `translate(${(w2.x + 1) / 2 * r.width - 10}px,${(1 - w2.y) / 2 * r.height - 30}px)`; } else il.hidden = true;
  invalidate();
}
/* casella per scrivere la misura mentre si disegna: basta digitare un numero */
const dimIn = $('#dimIn');
function showDimIn(label, P) {
  if (!label || label.kind === 'none') { if (document.activeElement !== dimIn) hideDimIn(); return; }
  const w = toW(P, ...label.at).project(camera), r = canvas.getBoundingClientRect();
  dimIn.style.left = ((w.x + 1) / 2 * r.width + 14) + 'px'; dimIn.style.top = ((1 - w.y) / 2 * r.height + 14) + 'px'; dimIn.hidden = false;
  if (document.activeElement !== dimIn) dimIn.value = label.text;
  dimIn.dataset.kind = label.kind;
}
function hideDimIn() { dimIn.hidden = true; if (document.activeElement === dimIn) dimIn.blur(); }
function applyTyped() {
  const kind = dimIn.dataset.kind, nums = dimIn.value.replace(/mm|⌀|R/gi, ' ').split(/[x×;\s]+/i).map(evalExpr).filter(v => isFinite(v) && v > 0), d = DR.cur;
  if (!nums.length || !d || !DR.pts.length) return;
  const a = DR.pts[DR.pts.length - 1].q;
  if (kind === 'len') { let dx = d.q[0] - a[0], dy = d.q[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-9) { dx = 1; dy = 0; l = 1; } drawClick(null, { ...d, pid: null, close: false, q: [r6(a[0] + dx / l * nums[0]), r6(a[1] + dy / l * nums[0])], len: nums[0] }); }
  else if (kind === 'wh') { const w = nums[0], h = nums[1] ?? nums[0], sx = d.q[0] < a[0] ? -1 : 1, sy = d.q[1] < a[1] ? -1 : 1; drawClick(null, { ...d, pid: null, q: [r6(a[0] + sx * w), r6(a[1] + sy * h)], w, h }); }
  else if (kind === 'dia') drawClick(null, { ...d, pid: null, r: nums[0] / 2 });
  else if (kind === 'rad') drawClick(null, { ...d, r: nums[0] });
  dimIn.blur(); hideDimIn();
}
dimIn.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); applyTyped(); } if (e.key === 'Escape') { dimIn.blur(); hideDimIn(); } });

function setTool(t) {
  if (t !== S.tool) endChain();
  S.tool = t; endActive();
  if (t !== 'select') { S.sel = []; S.feat = null; }
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  canvas.style.cursor = t === 'select' ? '' : 'crosshair';
  refresh();
}

/* ============ freccia dell'estrusione ============ */
const arrow = new THREE.Group(); arrow.visible = false; scene.add(arrow);
{
  const m = new THREE.MeshBasicMaterial({ color: 0x4f8cff, depthTest: false, transparent: true, opacity: 0.95 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 12), m); shaft.position.y = 0.375;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 20), m); head.position.y = 0.86;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), m);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.05, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.5; hit.userData.arrowHit = true;
  for (const o of [shaft, head, ball]) o.renderOrder = 20;
  arrow.add(shaft, head, ball, hit);
}
function arrowSpec() {
  if (S.tool !== 'select') return null;
  if (S.active) {
    const f = feat(S.active); if (!f || f.type !== 'extrude') return null;
    const s = extrudeSource(stateBefore(f), f); if (!s) return null;
    return { B: s.base, N: A3(s.P.n), d: f.d, f };
  }
  if (S.sel.length && S.sel.every(s => s.k === 'reg')) {
    const P = skPlaneOf(S.sel[0].sk); if (!P) return null;
    return { B: toW(P, ...S.sel[0].pt), N: A3(P.n), d: 0 };
  }
  if (S.sel.length === 1 && S.sel[0].k === 'face') {
    const it = S.sel[0], v = VIEW.bodies.get(it.b), g = faceGroupOf(it); if (!v || g < 0 || !v.mi.groups[g].planar) return null;
    return { B: A3(v.mi.groups[g].c), N: A3(v.mi.groups[g].n), d: 0 };
  }
  return null;
}
let ARW = null;
function updateArrow() { ARW = arrowSpec(); arrow.visible = !!ARW; if (ARW) { arrow.position.copy(ARW.B).addScaledVector(ARW.N, ARW.d); arrow.quaternion.setFromUnitVectors(V3(0, 1, 0), ARW.N); } scaleArrow(); positionDims(); invalidate(); }
function scaleArrow() { if (!arrow.visible) return; const s = pxAt(camera.position.distanceTo(arrow.position)) * 78; arrow.scale.setScalar(s); }
function axisParam(e, B, N) {
  setRay(e); const o = ray.ray.origin, r = ray.ray.direction, w0 = B.clone().sub(o);
  const b = N.dot(r), d = N.dot(w0), ee = r.dot(w0), den = 1 - b * b; if (den < 1e-5) return null;
  return (b * ee - d) / den;
}
function newExtrude(d) {
  const it = S.sel[0]; let src;
  if (it.k === 'reg') src = { k: 'prof', sk: it.sk, pts: S.sel.map(s => s.pt.map(r6)) };
  else { const v = VIEW.bodies.get(it.b), g = faceGroupOf(it); src = { k: 'face', body: it.b, n: v.mi.groups[g].n.map(r6), pt: v.mi.groups[g].c.map(r6) }; }
  const f = { id: nid('e'), type: 'extrude', name: nextName('extrude'), src, d, op: 'new', targets: [] };
  DOC.feats.push(f); resolveOp(f); if (f.op === 'new' || (f.src.k === 'face' && f.op === 'new')) newBodyProps(f.id);
  S.active = f.id; S.feat = null; return f;
}
function opChanged(f) { if (f.op === 'new' && !DOC.props[f.id]) newBodyProps(f.id); }

/* ============ gizmo Sposta / Ruota per i corpi ============ */
const pivot = new THREE.Object3D(); scene.add(pivot);
const tc = new TransformControls(camera, canvas); tc.setSpace('world'); tc.setSize(0.9); scene.add(tc);
tc.addEventListener('change', invalidate);
let gz = null;
const selBodies = () => S.sel.filter(s => s.k === 'body').map(s => s.b).filter(id => MOD.st?.bodies.has(id));
function bodiesBox(ids) { const b = new THREE.Box3(); for (const id of ids) { const m = MOD.st.bodies.get(id); if (!m) continue; const bb = m.boundingBox(); b.expandByPoint(A3(bb.min)); b.expandByPoint(A3(bb.max)); } return b; }
function updateGizmo() {
  const ids = S.tool === 'select' && !S.active && S.sel.length && S.sel.every(s => s.k === 'body') ? selBodies().filter(id => !DOC.hid[id]) : [];
  if (!ids.length) { tc.detach(); updateArrow(); return; }
  if (gz) return;
  pivot.position.copy(bodiesBox(ids).getCenter(V3())); pivot.rotation.set(0, 0, 0); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld();
  tc.setMode(S.gmode); tc.setRotationSnap(5 * D2R); tc.attach(pivot); updateArrow();
}
tc.addEventListener('dragging-changed', e => {
  orbit.enabled = !e.value;
  if (e.value) { pivot.updateMatrixWorld(); gz = { ids: selBodies(), M0: pivot.matrixWorld.clone() }; hlGroup.visible = false; return; }
  if (!gz) return; const g = gz; gz = null; hlGroup.visible = true;
  pivot.updateMatrixWorld(); const D = pivot.matrixWorld.clone().multiply(g.M0.clone().invert());
  if (D.equals(new THREE.Matrix4())) return;
  commit(() => addMove(g.ids, D));
});
tc.addEventListener('objectChange', () => {
  if (!gz) return; pivot.updateMatrixWorld(); const D = pivot.matrixWorld.clone().multiply(gz.M0.clone().invert());
  for (const id of gz.ids) { const v = VIEW.bodies.get(id); if (!v) continue; for (const o of [v.mesh, v.edges]) { o.matrix.copy(D); o.matrixWorldNeedsUpdate = true; } }
  invalidate();
});
/* spostamenti consecutivi degli stessi corpi diventano un solo passo */
function addMove(ids, D) {
  const last = DOC.feats[DOC.feats.length - 1], key = [...ids].sort().join();
  if (last?.type === 'move' && [...last.bodies].sort().join() === key) { last.m = D.clone().multiply(new THREE.Matrix4().fromArray(last.m)).elements.map(r6); return last; }
  const f = { id: nid('m'), type: 'move', name: nextName('move'), bodies: [...ids], m: D.elements.map(r6) }; DOC.feats.push(f); return f;
}
