/* ============ piani ============ */
const planeMat = P => new THREE.Matrix4().makeBasis(A3(P.u), A3(P.v), A3(P.n)).setPosition(A3(P.o));
const toW = (P, x, y) => A3(P.o).addScaledVector(A3(P.u), x).addScaledVector(A3(P.v), y);
const toL = (P, w) => { const d = w.clone().sub(A3(P.o)); return [d.dot(A3(P.u)), d.dot(A3(P.v))]; };
/* sistema di riferimento stabile per un piano di normale n che passa per pt (u orizzontale dove si può) */
function frameFor(n, pt) {
  n = n.clone().normalize(); let u;
  if (Math.abs(n.z) > 0.9) u = V3(1, 0, 0).addScaledVector(n, -n.x).normalize(); else u = V3(0, 0, 1).cross(n).normalize();
  const v = n.clone().cross(u), o = n.clone().multiplyScalar(n.dot(pt));
  return { o: o.toArray().map(r6), u: u.toArray().map(r6), v: v.toArray().map(r6), n: n.toArray().map(r6) };
}
const GROUND = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
const BASE_PLANES = { xy: GROUND, xz: { o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] }, yz: { o: [0, 0, 0], u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] } };
const samePlane = (A, B) => A3(A.n).dot(A3(B.n)) > 0.99999 && Math.abs(A3(A.n).dot(A3(A.o)) - A3(B.n).dot(A3(B.o))) < 1e-4;

/* ============ mesh di un corpo: facce (triangoli vicini con normali simili), spigoli, normali ============ */
const MI = new WeakMap();
const FACE_ANGLE = Math.cos(20 * D2R);
function meshInfo(man) {
  let mi = MI.get(man); if (mi) return mi;
  const mg = man.getMesh(), np = mg.numProp, VP = mg.vertProperties, TVin = mg.triVerts;
  const nv = VP.length / np, nt = TVin.length / 3;
  const pos = new Float64Array(nv * 3); for (let i = 0; i < nv; i++) { pos[i * 3] = VP[i * np]; pos[i * 3 + 1] = VP[i * np + 1]; pos[i * 3 + 2] = VP[i * np + 2]; }
  const rep = new Int32Array(nv); for (let i = 0; i < nv; i++) rep[i] = i;
  if (mg.mergeFromVert) for (let k = 0; k < mg.mergeFromVert.length; k++) rep[mg.mergeFromVert[k]] = mg.mergeToVert[k];
  const tv = new Int32Array(nt * 3); for (let i = 0; i < nt * 3; i++) tv[i] = rep[TVin[i]];
  /* operazione d'origine di ogni triangolo (Manifold la conserva nelle booleane): le facce curve non si fondono con quelle di un'altra operazione */
  const tid = new Int32Array(nt);
  if (mg.runIndex && mg.runOriginalID) for (let r = 0; r < mg.runOriginalID.length; r++) for (let t = mg.runIndex[r] / 3; t < mg.runIndex[r + 1] / 3; t++) tid[t] = mg.runOriginalID[r];
  const tn = new Float64Array(nt * 3), ta = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = tv[t * 3] * 3, b = tv[t * 3 + 1] * 3, c = tv[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z); ta[t] = l / 2;
    if (l > 0) { x /= l; y /= l; z /= l; } tn[t * 3] = x; tn[t * 3 + 1] = y; tn[t * 3 + 2] = z;
  }
  const par = new Int32Array(nt); for (let i = 0; i < nt; i++) par[i] = i;
  const find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  const em = new Map();
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
    const a = tv[t * 3 + e], b = tv[t * 3 + (e + 1) % 3], key = a < b ? a * nv + b : b * nv + a;
    const l = em.get(key); if (l) l.push(t); else em.set(key, [t]);
  }
  const dot = (s, t) => tn[s * 3] * tn[t * 3] + tn[s * 3 + 1] * tn[t * 3 + 1] + tn[s * 3 + 2] * tn[t * 3 + 2];
  /* stessa faccia: complanari, oppure quasi allineati e nati dalla stessa operazione (così un raccordo non si fonde con la faccia piana che tocca) */
  for (const l of em.values()) if (l.length === 2) { const d = dot(l[0], l[1]); if (d > 0.99999 || (d > FACE_ANGLE && tid[l[0]] === tid[l[1]]) || ta[l[0]] < 1e-10 || ta[l[1]] < 1e-10) par[find(l[0])] = find(l[1]); }
  const gid = new Map(), triG = new Int32Array(nt), groups = [];
  for (let t = 0; t < nt; t++) {
    const r = find(t); let g = gid.get(r);
    if (g === undefined) { g = groups.length; gid.set(r, g); groups.push({ tris: [], n: [0, 0, 0], area: 0, c: [0, 0, 0] }); }
    triG[t] = g; const G = groups[g]; G.tris.push(t); G.area += ta[t];
    for (let k = 0; k < 3; k++) { G.n[k] += tn[t * 3 + k] * ta[t]; G.c[k] += (pos[tv[t * 3] * 3 + k] + pos[tv[t * 3 + 1] * 3 + k] + pos[tv[t * 3 + 2] * 3 + k]) / 3 * ta[t]; }
  }
  for (const G of groups) {
    const l = Math.hypot(...G.n) || 1; G.n = G.n.map(v => v / l); G.c = G.c.map(v => v / (G.area || 1));
    G.planar = G.tris.every(t => ta[t] < 1e-9 || tn[t * 3] * G.n[0] + tn[t * 3 + 1] * G.n[1] + tn[t * 3 + 2] * G.n[2] > 0.99999);
    G.d = G.n[0] * G.c[0] + G.n[1] * G.c[1] + G.n[2] * G.c[2];
  }
  /* spigoli disegnati: confini tra facce diverse */
  const edges = [];
  for (const [key, l] of em) if (l.length !== 2 || triG[l[0]] !== triG[l[1]]) { const a = Math.floor(key / nv), b = key % nv; edges.push(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]); }
  /* geometria da disegnare: facce piane con normale piatta, facce curve lisce */
  const vn = new Map();
  for (let t = 0; t < nt; t++) { const G = groups[triG[t]]; if (G.planar) continue; for (let k = 0; k < 3; k++) { const key = tv[t * 3 + k] * groups.length + triG[t]; let s = vn.get(key); if (!s) vn.set(key, s = [0, 0, 0]); s[0] += tn[t * 3] * ta[t]; s[1] += tn[t * 3 + 1] * ta[t]; s[2] += tn[t * 3 + 2] * ta[t]; } }
  const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) {
    const G = groups[triG[t]];
    for (let k = 0; k < 3; k++) {
      const v = tv[t * 3 + k]; P.set([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], t * 9 + k * 3);
      let n = G.n; if (!G.planar) { const s = vn.get(v * groups.length + triG[t]); const l = Math.hypot(...s) || 1; n = [s[0] / l, s[1] / l, s[2] / l]; }
      N.set(n, t * 9 + k * 3);
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.computeBoundingSphere(); geo.computeBoundingBox();
  mi = { pos, tv, tn, ta, nt, triG, groups, edges, geo };
  MI.set(man, mi); return mi;
}
/* faccia piana con normale n più vicina al punto pt (0 se pt ci cade dentro) */
function findFace(mi, n, pt) {
  const N = A3(n), p = A3(pt); let best = -1, bs = Infinity;
  const a = V3(), b = V3(), c = V3(), q = V3(), tri = new THREE.Triangle();
  mi.groups.forEach((G, g) => {
    if (!G.planar || A3(G.n).dot(N) < 0.999) return;
    const pd = Math.abs(A3(G.n).dot(p) - G.d); q.copy(p).addScaledVector(A3(G.n), G.d - A3(G.n).dot(p));
    let lat = Infinity;
    for (const t of G.tris) {
      a.fromArray(mi.pos, mi.tv[t * 3] * 3); b.fromArray(mi.pos, mi.tv[t * 3 + 1] * 3); c.fromArray(mi.pos, mi.tv[t * 3 + 2] * 3);
      tri.set(a, b, c); const cp = tri.closestPointToPoint(q, V3()); lat = Math.min(lat, cp.distanceTo(q)); if (lat < 1e-6) break;
    }
    const s = pd + lat * 10; if (s < bs) { bs = s; best = g; }
  });
  return best;
}
/* contorni della faccia g nel piano P (coordinate 2D) */
function faceLoops(mi, g, P) {
  const G = mi.groups[g], dir = new Map(), set = new Set();
  for (const t of G.tris) for (let e = 0; e < 3; e++) set.add(mi.tv[t * 3 + e] + '>' + mi.tv[t * 3 + (e + 1) % 3]);
  for (const t of G.tris) for (let e = 0; e < 3; e++) {
    const a = mi.tv[t * 3 + e], b = mi.tv[t * 3 + (e + 1) % 3];
    if (!set.has(b + '>' + a)) { if (!dir.has(a)) dir.set(a, []); dir.get(a).push(b); }
  }
  const loops = [];
  for (const start of [...dir.keys()]) {
    while (dir.get(start)?.length) {
      const loop = []; let v = start, guard = 0;
      while (guard++ < 1e6) { const l = dir.get(v); if (!l?.length) break; const w = l.pop(); loop.push(v); v = w; if (v === start) break; }
      if (loop.length > 2) loops.push(loop.map(k => toL(P, V3(mi.pos[k * 3], mi.pos[k * 3 + 1], mi.pos[k * 3 + 2]))));
    }
  }
  return loops;
}
const faceCentroid = (mi, g) => A3(mi.groups[g].c);

/* ============ cronologia: ricalcolo ============ */
const MOD = { cache: [], st: null, errs: {} };
const emptySt = () => ({ bodies: new Map(), sk: new Map() });
const cloneSt = s => ({ bodies: new Map(s.bodies), sk: new Map(s.sk) });
function stateBefore(f) {
  const i = DOC.feats.indexOf(f); if (i <= 0) return emptySt();
  if (!MOD.cache[i - 1] || MOD.cache.length < i) rebuild();
  return MOD.cache[i - 1]?.st || emptySt();
}
function rebuild() {
  if (!MF) return;
  const F = DOC.feats; let i = 0;
  while (i < F.length && MOD.cache[i] && MOD.cache[i].id === F[i].id && MOD.cache[i].key === JSON.stringify(F[i])) i++;
  MOD.cache.length = i;
  const st = i ? cloneSt(MOD.cache[i - 1].st) : emptySt();
  for (; i < F.length; i++) {
    const f = F[i], key = JSON.stringify(f);
    try { applyFeat(st, f); delete MOD.errs[f.id]; } catch (e) { MOD.errs[f.id] = e.message || String(e); }
    MOD.cache.push({ id: f.id, key, st: cloneSt(st) });
  }
  for (const id in MOD.errs) if (!F.some(f => f.id === id)) delete MOD.errs[id];   /* passi eliminati */
  MOD.st = st; gcManifold();
}
function gcManifold() {
  const keep = new Set(); for (const c of MOD.cache) for (const m of c.st.bodies.values()) keep.add(m);
  for (const m of LIVE) if (!keep.has(m)) { try { m.delete(); } catch {} LIVE.delete(m); }
}
/* piano dello schizzo: se è attaccato a una faccia segue la faccia quando questa si sposta lungo la normale */
function sketchPlane(st, f) {
  const P = f.plane, A = f.attach; if (!A) return P;
  const man = st.bodies.get(A.body); if (!man) return P;
  const mi = meshInfo(man), g = findFace(mi, A.n, A.pt); if (g < 0) return P;
  const n = A3(P.n), G = mi.groups[g]; if (A3(G.n).dot(n) < 0.999) return P;
  const delta = G.d - n.dot(A3(P.o)); if (Math.abs(delta) < 1e-7) return P;
  return { ...P, o: A3(P.o).addScaledVector(n, delta).toArray().map(r6) };
}
function applyFeat(st, f) {
  if (FEAT[f.type]) { FEAT[f.type](st, f); return; }
  if (f.type === 'sketch') { st.sk.set(f.id, { P: sketchPlane(st, f) }); return; }
  if (f.type === 'extrude') {
    const tool = extrudeTool(st, f); if (!tool) throw new Error(f.src.k === 'face' ? 'Faccia non trovata' : 'Profilo non trovato');
    if (Math.abs(f.d) < 1e-6) return;
    applyOp(st, f, tool); return;
  }
  if (f.type === 'move') { const M = new THREE.Matrix4().fromArray(f.m); for (const id of f.bodies) { const m = st.bodies.get(id); if (m) st.bodies.set(id, own(m.transform(M.elements))); } return; }
  if (f.type === 'del') { for (const id of f.bodies) st.bodies.delete(id); return; }
  if (f.type === 'bool') {
    const T = st.bodies.get(f.target); if (!T) throw new Error('Corpo principale non trovato');
    const tools = f.tools.map(id => st.bodies.get(id)).filter(Boolean); if (!tools.length) throw new Error('Corpi non trovati');
    let m = T;
    if (f.kind === 'union') m = own(MF.Manifold.union([T, ...tools]));
    else if (f.kind === 'sub') m = own(MF.Manifold.difference([T, ...tools]));
    else m = own(MF.Manifold.intersection([T, ...tools]));
    st.bodies.set(f.target, m);
    if (!f.keep) for (const id of f.tools) st.bodies.delete(id);
    if (m.isEmpty()) st.bodies.delete(f.target);
  }
}
function applyOp(st, f, tool) {
  const op = f.op;
  if (op === 'new') { st.bodies.set(f.id, tool); return; }
  const tg = (f.targets || []).filter(id => st.bodies.has(id));
  if (!tg.length) { if (op === 'join') st.bodies.set(f.id, tool); return; }
  if (op === 'join') {
    const m = own(MF.Manifold.union([tool, ...tg.map(id => st.bodies.get(id))]));
    st.bodies.set(tg[0], m); for (const id of tg.slice(1)) st.bodies.delete(id); return;
  }
  for (const id of tg) {
    const m = own(op === 'cut' ? st.bodies.get(id).subtract(tool) : st.bodies.get(id).intersect(tool));
    if (m.isEmpty()) st.bodies.delete(id); else st.bodies.set(id, m);
  }
}
/* prisma di altezza d (con segno) dal piano P */
function prism(cs, P, d) {
  const m = own(MF.Manifold.extrude(cs, Math.abs(d)));
  const M = planeMat(P).multiply(new THREE.Matrix4().makeTranslation(0, 0, Math.min(0, d)));
  return own(m.transform(M.elements));
}
/* sorgente dell'estrusione: aree dello schizzo (punti interni salvati) o faccia piana di un corpo */
function extrudeSource(st, f) {
  if (f.src.k === 'prof') {
    const sk = feat(f.src.sk), s = st.sk.get(f.src.sk); if (!sk || !s) return null;
    const ev = evalSketch(sk), regs = [];
    for (const p of f.src.pts) { const r = findRegion(ev, p); if (r && !regs.includes(r)) regs.push(r); }
    if (!regs.length) return null;
    return { P: s.P, polys: regs.map(r => [r.outer, ...r.holes]), base: toW(s.P, ...regs[0].pt) };
  }
  const man = st.bodies.get(f.src.body); if (!man) return null;
  const mi = meshInfo(man), g = findFace(mi, f.src.n, f.src.pt); if (g < 0) return null;
  const G = mi.groups[g], P = frameFor(A3(G.n), A3(G.c));
  const loops = faceLoops(mi, g, P); if (!loops.length) return null;
  return { P, polys: [loops], base: A3(G.c), face: g };
}
function extrudeTool(st, f) {
  const s = extrudeSource(st, f); if (!s) return null;
  const list = s.polys.map(p => own(new MF.CrossSection(p, 'EvenOdd')));
  const cs = list.length === 1 ? list[0] : own(MF.CrossSection.union(list));
  if (cs.isEmpty() || Math.abs(f.d) < 1e-6) return Math.abs(f.d) < 1e-6 ? own(MF.Manifold.cube([0, 0, 0])) : null;
  return prism(cs, s.P, f.d);
}
/* punto p dentro il corpo? (intersezione con un cubetto) */
function inside(man, p, e = 0.01) {
  const bb = man.boundingBox(); if (p.x < bb.min[0] || p.y < bb.min[1] || p.z < bb.min[2] || p.x > bb.max[0] || p.y > bb.max[1] || p.z > bb.max[2]) return false;
  const c = own(MF.Manifold.cube([e, e, e], true).translate([p.x, p.y, p.z])); const i = own(man.intersect(c));
  return i.volume() > e * e * e * 0.5;
}
const bbHit = (a, b) => { const A = a.boundingBox(), B = b.boundingBox(); for (let k = 0; k < 3; k++) if (A.min[k] > B.max[k] + 1e-6 || B.min[k] > A.max[k] + 1e-6) return false; return true; };
/* come in Shapr3D: tirando fuori da una faccia si aggiunge al corpo, spingendo dentro si toglie, altrimenti nuovo corpo.
   Con f.opUser l'operazione resta quella scelta e si aggiornano solo i corpi coinvolti. */
function resolveOp(f) {
  if (TOOLFN[f.type]) return resolveByTool(f);
  const st = stateBefore(f);
  if (f.src.k === 'face') {
    if (!f.opUser) f.op = f.d >= 0 ? 'join' : 'cut';
    f.targets = f.op === 'new' ? [] : [f.src.body]; return;
  }
  const s = extrudeSource(st, f); if (!s) return;
  const n = A3(s.P.n), sg = f.d >= 0 ? 1 : -1, p = s.base;
  const vis = [...st.bodies].filter(([id]) => !DOC.hid[id]);
  const front = vis.filter(([, m]) => inside(m, p.clone().addScaledVector(n, sg * 0.03))).map(([id]) => id);
  const back = vis.filter(([, m]) => inside(m, p.clone().addScaledVector(n, -sg * 0.03))).map(([id]) => id);
  if (!f.opUser) f.op = front.length ? 'cut' : back.length ? 'join' : 'new';
  if (f.op === 'new') { f.targets = []; return; }
  const tool = extrudeTool(st, f);
  const hits = tool && Math.abs(f.d) > 1e-6 ? vis.filter(([, m]) => bbHit(m, tool) && own(m.intersect(tool)).volume() > 1e-6).map(([id]) => id) : [];
  if (f.op === 'join') f.targets = back.length ? [back[0], ...hits.filter(id => id !== back[0])].slice(0, 1) : hits.slice(0, 1);
  else f.targets = hits.length ? hits : front;
}
