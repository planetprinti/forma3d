/* ============ Fase 3: raccordi, smussi, guscio, rivoluzione, specchio, serie, dividi ============
   fillet  {edges:[{b, pt, na, nb}], r, k:'f'|'c'}            spigolo = punto + normali dei due triangoli che lo toccano
   shell   {body, open:[{n, pt}], t}                          facce aperte come nelle estrusioni (normale + punto)
   revolve {src:{k:'prof',sk,pts}, axis:{c}|{k:'u'|'v'}, ang, op, opUser?, targets}
   mirror  {bodies, plane, join}                             plane = {ax:'x'|'y'|'z', o} | {face:{body,n,pt}}
   pattern {bodies, kind:'lin'|'circ', ax, n, d, ang, c:[x,y,z], join}
   split   {body, plane}
   Le copie hanno id «<passo>.<corpo d'origine>.<etichetta>» (nome e colore presi dall'originale, vedi bodyProps). */
const v3 = a => V3(a[0], a[1], a[2]);
const vAt = (mi, k) => V3(mi.pos[k * 3], mi.pos[k * 3 + 1], mi.pos[k * 3 + 2]);
const triN = (mi, t) => V3(mi.tn[t * 3], mi.tn[t * 3 + 1], mi.tn[t * 3 + 2]);
function third(mi, t, a, b) { for (let k = 0; k < 3; k++) { const v = mi.tv[t * 3 + k]; if (v !== a && v !== b) return vAt(mi, v); } return null; }
function segDist3(p, a, b) { const ab = b.clone().sub(a), l2 = ab.lengthSq(); let t = l2 ? p.clone().sub(a).dot(ab) / l2 : 0; t = Math.max(0, Math.min(1, t)); const q = a.clone().addScaledVector(ab, t); return { d: q.distanceTo(p), q }; }

/* ---- spigoli: catene di lati tra due facce, classificate dritte o circolari ---- */
function edgeChains(mi) {
  if (mi.chains) return mi.chains;
  const nv = mi.pos.length / 3, em = new Map();
  for (let t = 0; t < mi.nt; t++) for (let e = 0; e < 3; e++) {
    const a = mi.tv[t * 3 + e], b = mi.tv[t * 3 + (e + 1) % 3], key = a < b ? a * nv + b : b * nv + a;
    const l = em.get(key); if (l) l.push(t); else em.set(key, [t]);
  }
  const byPair = new Map();
  for (const [key, l] of em) {
    if (l.length !== 2) continue; const g1 = mi.triG[l[0]], g2 = mi.triG[l[1]]; if (g1 === g2) continue;
    const a = Math.floor(key / nv), b = key - a * nv, pk = Math.min(g1, g2) + '_' + Math.max(g1, g2);
    if (!byPair.has(pk)) byPair.set(pk, []);
    byPair.get(pk).push({ a, b, ta: g1 < g2 ? l[0] : l[1], tb: g1 < g2 ? l[1] : l[0] });
  }
  const chains = [];
  for (const segs of byPair.values()) {
    const adj = new Map(); segs.forEach((s, i) => { for (const v of [s.a, s.b]) { if (!adj.has(v)) adj.set(v, []); adj.get(v).push(i); } });
    const used = new Uint8Array(segs.length), starts = [...adj.keys()].sort((x, y) => adj.get(x).length - adj.get(y).length);
    for (const s0 of starts) for (;;) {
      const i0 = adj.get(s0).find(i => !used[i]); if (i0 === undefined) break;
      const vs = [s0], ss = []; let v = s0, i = i0;
      while (i !== undefined) { used[i] = 1; ss.push(segs[i]); v = segs[i].a === v ? segs[i].b : segs[i].a; vs.push(v); i = adj.get(v).find(j => !used[j]); }
      chains.push(classifyChain(mi, vs, ss));
    }
  }
  mi.chains = chains; return chains;
}
function classifyChain(mi, vs, segs) {
  const closed = vs.length > 3 && vs[0] === vs[vs.length - 1], P = vs.map(k => vAt(mi, k)), ch = { vs, segs, P, closed, ga: mi.triG[segs[0].ta], gb: mi.triG[segs[0].tb] };
  const p0 = P[0], pN = P[P.length - 1], L = p0.distanceTo(pN);
  if (!closed && L > 1e-6) { const e = pN.clone().sub(p0).normalize(); if (P.every(p => { const w = p.clone().sub(p0); return w.sub(e.clone().multiplyScalar(w.dot(e))).length() < 1e-4 * Math.max(1, L); })) { ch.straight = { p0, e, L }; return ch; } }
  if (closed && P.length > 6) {
    const Q = P.slice(0, -1), C = Q.reduce((s, p) => s.add(p), V3()).multiplyScalar(1 / Q.length), N = V3();
    for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; N.x += (a.y - b.y) * (a.z + b.z); N.y += (a.z - b.z) * (a.x + b.x); N.z += (a.x - b.x) * (a.y + b.y); }
    N.normalize(); const R = Q.reduce((s, p) => s + p.distanceTo(C), 0) / Q.length;
    if (R > 1e-4 && Q.every(p => Math.abs(p.distanceTo(C) - R) < 2e-3 * R + 1e-5 && Math.abs(p.clone().sub(C).dot(N)) < 1e-4 * Math.max(1, R))) ch.circle = { C, R, N, n: Q.length };
  }
  return ch;
}
/* spigolo salvato → catena (stesse normali ai due lati, il più vicino al punto) */
function findEdge(mi, ref) {
  const p = v3(ref.pt), A = v3(ref.na), B = v3(ref.nb); let best = null;
  edgeChains(mi).forEach((ch, ci) => ch.segs.forEach(s => {
    const n1 = triN(mi, s.ta), n2 = triN(mi, s.tb);
    if (!((n1.dot(A) > 0.98 && n2.dot(B) > 0.98) || (n1.dot(B) > 0.98 && n2.dot(A) > 0.98))) return;
    const { d } = segDist3(p, vAt(mi, s.a), vAt(mi, s.b)); if (!best || d < best.d) best = { d, ci };
  }));
  return best;
}
/* spigolo vicino al punto colpito su un corpo (per la selezione) */
function edgeNear(mi, p, tol) {
  let best = null;
  edgeChains(mi).forEach((ch, ci) => ch.segs.forEach(s => { const r = segDist3(p, vAt(mi, s.a), vAt(mi, s.b)); if (r.d < tol && (!best || r.d < best.d)) best = { d: r.d, ci, q: r.q, s }; }));
  if (!best) return null;
  return { ci: best.ci, pt: best.q.toArray().map(r6), na: triN(mi, best.s.ta).toArray().map(r6), nb: triN(mi, best.s.tb).toArray().map(r6) };
}

/* ---- profilo dell'angolo (2D): a, b = direzioni lungo le due facce dallo spigolo; r = raggio o lato dello smusso ---- */
function cornerPoly(a, b, r, chamfer, eps) {
  const dot = a[0] * b[0] + a[1] * b[1], th = Math.acos(Math.max(-1, Math.min(1, dot)));
  if (th < 2 * D2R || th > 178 * D2R) throw new Error('Le due facce sono quasi allineate: niente raccordo');
  const nz = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const bis = nz([a[0] + b[0], a[1] + b[1]]), Lt = chamfer ? r : r / Math.tan(th / 2);
  const awA = nz([-(b[0] - a[0] * dot), -(b[1] - a[1] * dot)]), awB = nz([-(a[0] - b[0] * dot), -(a[1] - b[1] * dot)]);
  const Ta = [a[0] * Lt, a[1] * Lt], Tb = [b[0] * Lt, b[1] * Lt], add = (p, v, s) => [p[0] + v[0] * s, p[1] + v[1] * s];
  const out = [add(add([0, 0], awA, eps), awB, eps), add(Ta, awA, eps), Ta];
  if (!chamfer) {
    const c = [bis[0] * r / Math.sin(th / 2), bis[1] * r / Math.sin(th / 2)];
    const a0 = Math.atan2(Ta[1] - c[1], Ta[0] - c[0]), a1 = Math.atan2(Tb[1] - c[1], Tb[0] - c[0]);
    let da = a1 - a0; while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
    const n = Math.max(3, Math.ceil(Math.abs(da) / TAU * circN(r)));
    for (let i = 1; i < n; i++) { const t = a0 + da * i / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  }
  out.push(Tb, add(Tb, awB, eps));
  return out;
}
/* utensile del raccordo per una catena: m da togliere (spigolo convesso) o da aggiungere (concavo) */
function edgeTool(mi, ch, r, chamfer) {
  const eps = Math.max(0.002, r * 0.01), s0 = ch.segs[0], G = mi.groups;
  if (ch.straight) {
    const { p0, e, L } = ch.straight;
    if (!G[ch.ga].planar || !G[ch.gb].planar) throw new Error('Raccordo possibile solo tra facce piane o su bordi circolari');
    const side = t => { const w = third(mi, t, s0.a, s0.b).sub(vAt(mi, s0.a)); return w.sub(e.clone().multiplyScalar(w.dot(e))).normalize(); };
    const a = side(s0.ta), b = side(s0.tb), X = a, Y = e.clone().cross(a).normalize();
    const nA = triN(mi, s0.ta), convex = nA.dot(b) < 0;
    const poly = cornerPoly([1, 0], [b.dot(X), b.dot(Y)], r, chamfer, eps);
    const cs = own(new MF.CrossSection([poly], 'NonZero'));
    const m = own(MF.Manifold.extrude(cs, L + 2 * eps));
    const M = new THREE.Matrix4().makeBasis(X, Y, e).setPosition(p0.clone().addScaledVector(e, -eps));
    return { m: own(m.transform(M.elements)), add: !convex };
  }
  if (ch.circle) {
    const { C, R, n } = ch.circle, pa = G[ch.ga].planar, pb = G[ch.gb].planar;
    if (pa === pb) throw new Error('Raccordo possibile solo tra facce piane o su bordi circolari');
    const tp = pa ? s0.ta : s0.tb, tc = pa ? s0.tb : s0.ta, Z = triN(mi, tp);
    if (Math.abs(triN(mi, tc).dot(Z)) > 0.08) throw new Error('Raccordo possibile solo su bordi di cilindri e fori dritti');
    const X = ch.P[0].clone().sub(C); X.sub(Z.clone().multiplyScalar(X.dot(Z))).normalize(); const Y = Z.clone().cross(X);
    const wp = third(mi, tp, s0.a, s0.b).sub(C), rr = wp.sub(Z.clone().multiplyScalar(wp.dot(Z))).length();
    const hh = third(mi, tc, s0.a, s0.b).sub(C).dot(Z);
    const a = [rr < R ? -1 : 1, 0], b = [0, hh < 0 ? -1 : 1], convex = b[1] < 0;
    const poly = cornerPoly(a, b, r, chamfer, eps).map(p => [p[0] + R, p[1]]);
    if (poly.some(p => p[0] < 1e-3)) throw new Error('Raggio troppo grande per questo foro');
    const cs = own(new MF.CrossSection([poly], 'NonZero'));
    const m = own(MF.Manifold.revolve(cs, Math.max(3, n), 360));
    const M = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(C);
    return { m: own(m.transform(M.elements)), add: !convex };
  }
  throw new Error('Raccordo possibile solo su spigoli dritti o circolari');
}
function applyFillet(st, f) {
  if (!(f.r > 0)) throw new Error('Misura non valida');
  const by = new Map(); for (const e of f.edges) { if (!by.has(e.b)) by.set(e.b, []); by.get(e.b).push(e); }
  for (const [b, list] of by) {
    const man = st.bodies.get(b); if (!man) throw new Error('Corpo non trovato');
    const mi = meshInfo(man), seen = new Set(), cut = [], add = [];
    for (const ref of list) {
      const h = findEdge(mi, ref); if (!h) throw new Error('Spigolo non trovato'); if (seen.has(h.ci)) continue; seen.add(h.ci);
      const T = edgeTool(mi, edgeChains(mi)[h.ci], f.r, f.k === 'c'); (T.add ? add : cut).push(T.m);
    }
    let m = man;
    if (cut.length) m = own(MF.Manifold.difference([m, ...cut]));
    if (add.length) m = own(MF.Manifold.union([m, ...add]));
    if (m.isEmpty()) throw new Error('Il raccordo toglie tutto il corpo');
    st.bodies.set(b, m);
  }
}

/* ---- guscio: superficie interna = ogni vertice spostato per rispettare i piani delle facce vicine spostati di t ---- */
function applyShell(st, f) {
  const man = st.bodies.get(f.body); if (!man) throw new Error('Corpo non trovato');
  const T = f.t; if (!(T > 0)) throw new Error('Spessore non valido');
  const mi = meshInfo(man), open = new Set();
  for (const ref of f.open || []) { const g = findFace(mi, ref.n, ref.pt); if (g < 0) throw new Error('Faccia da aprire non trovata'); open.add(g); }
  const nv = mi.pos.length / 3, planes = new Map();   // vertice → Map(gruppo → normale accumulata)
  for (let t = 0; t < mi.nt; t++) {
    const g = mi.triG[t], G = mi.groups[g];
    for (let k = 0; k < 3; k++) {
      const v = mi.tv[t * 3 + k]; let m = planes.get(v); if (!m) planes.set(v, m = new Map());
      let s = m.get(g); if (!s) m.set(g, s = [0, 0, 0]);
      if (G.planar) { s[0] = G.n[0]; s[1] = G.n[1]; s[2] = G.n[2]; } else { s[0] += mi.tn[t * 3] * mi.ta[t]; s[1] += mi.tn[t * 3 + 1] * mi.ta[t]; s[2] += mi.tn[t * 3 + 2] * mi.ta[t]; }
    }
  }
  const idx = new Map(), VP = [];
  for (const [v, m] of planes) {
    /* piani quasi paralleli (raccordi tangenti) contano una volta sola, prima le facce aperte e quelle piane: altrimenti il vertice scapperebbe lontano */
    const cand = [];
    for (const [g, s] of m) { const l = Math.hypot(...s); if (l < 1e-12) continue; cand.push({ n: [s[0] / l, s[1] / l, s[2] / l], off: open.has(g) ? T * 1.5 : -T, pri: open.has(g) ? 0 : mi.groups[g].planar ? 1 : 2 }); }
    cand.sort((a, b) => a.pri - b.pri);
    const rows = [];
    for (const c of cand) if (!rows.some(r => r.n[0] * c.n[0] + r.n[1] * c.n[1] + r.n[2] * c.n[2] > 0.906)) rows.push(c);
    /* minimi quadrati a norma minima: (NᵀN + λI) δ = Nᵀ b */
    const A = [[1e-9, 0, 0], [0, 1e-9, 0], [0, 0, 1e-9]], bb = [0, 0, 0];
    for (const { n, off } of rows) for (let i = 0; i < 3; i++) { bb[i] += n[i] * off; for (let j = 0; j < 3; j++) A[i][j] += n[i] * n[j]; }
    const d = linSolve(A, bb);
    idx.set(v, VP.length / 3); VP.push(mi.pos[v * 3] + d[0], mi.pos[v * 3 + 1] + d[1], mi.pos[v * 3 + 2] + d[2]);
  }
  const TV = new Uint32Array(mi.nt * 3); for (let i = 0; i < mi.nt * 3; i++) TV[i] = idx.get(mi.tv[i]);
  let inner;
  try { inner = own(new MF.Manifold(new MF.Mesh({ numProp: 3, vertProperties: new Float32Array(VP), triVerts: TV }))); } catch { throw new Error('Spessore troppo grande per questa forma'); }
  if (inner.isEmpty() || inner.volume() <= 1e-6) throw new Error('Spessore troppo grande per questa forma');
  const m = own(man.subtract(inner));
  if (m.isEmpty() || m.volume() >= man.volume() - 1e-6) throw new Error('Spessore troppo grande per questa forma');
  st.bodies.set(f.body, m);
}

/* ---- rivoluzione di un profilo attorno a una linea dello schizzo (o a un suo asse) ---- */
function revolveAxis(f) {
  const sk = feat(f.src.sk); if (!sk) return null;
  if (f.axis?.c) { const c = sk.curves.find(x => x.id === f.axis.c && x.t === 'line'); if (!c) return null; const a = sk.pts[c.a], b = sk.pts[c.b], l = dist2(a, b); if (l < 1e-9) return null; return { A: a, D: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }; }
  return { A: [0, 0], D: f.axis?.k === 'u' ? [1, 0] : [0, 1] };
}
/* lato del profilo rispetto all'asse: 1, -1, oppure 0 se lo attraversa */
function revolveSide(polys, ax) {
  let pos = false, neg = false;
  for (const P of polys.flat(2)) { const r = ax.D[0] * (P[1] - ax.A[1]) - ax.D[1] * (P[0] - ax.A[0]); if (r > 1e-6) pos = true; if (r < -1e-6) neg = true; }
  return pos && neg ? 0 : neg ? -1 : 1;
}
function revolveTool(st, f) {
  const s = extrudeSource(st, f); if (!s) throw new Error('Profilo non trovato');
  const ax = revolveAxis(f); if (!ax) throw new Error('Asse non trovato');
  const sg = revolveSide(s.polys, ax); if (!sg) throw new Error('Il profilo attraversa l\'asse: scegli un\'altra linea');
  let rmax = 0;
  const map = P => P.map(p => { const w = [p[0] - ax.A[0], p[1] - ax.A[1]], r = sg * (ax.D[0] * w[1] - ax.D[1] * w[0]); rmax = Math.max(rmax, r); return [Math.max(0, r), w[0] * ax.D[0] + w[1] * ax.D[1]]; });
  const list = s.polys.map(pp => own(new MF.CrossSection(pp.map(map), 'EvenOdd')));
  const cs = list.length === 1 ? list[0] : own(MF.CrossSection.union(list));
  const ang = Math.max(1, Math.min(360, f.ang || 360));
  const m = own(MF.Manifold.revolve(cs, circN(rmax), ang));
  const P = s.P, U = A3(P.u), Vv = A3(P.v), perp = [-ax.D[1] * sg, ax.D[0] * sg];
  const X = U.clone().multiplyScalar(perp[0]).addScaledVector(Vv, perp[1]).normalize(), Z = U.clone().multiplyScalar(ax.D[0]).addScaledVector(Vv, ax.D[1]).normalize(), Y = Z.clone().cross(X);
  return own(m.transform(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(toW(P, ...ax.A)).elements));
}
/* come per l'estrusione: se tocca un corpo si unisce, altrimenti nuovo corpo */
function resolveRevolve(f) {
  const st = stateBefore(f); let tool = null; try { tool = revolveTool(st, f); } catch { f.targets = []; if (!f.opUser) f.op = 'new'; return; }
  const hits = [...st.bodies].filter(([id, m]) => !DOC.hid[id] && bbHit(m, tool) && own(m.intersect(tool)).volume() > 1e-6).map(([id]) => id);
  if (!f.opUser) f.op = hits.length ? 'join' : 'new';
  f.targets = f.op === 'new' ? [] : f.op === 'join' ? hits.slice(0, 1) : hits;
}

/* ---- piani per specchio e dividi ---- */
const AXV = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
function featPlane(st, pl) {
  if (pl?.face) {
    const man = st.bodies.get(pl.face.body); if (!man) throw new Error('Corpo della faccia non trovato');
    const mi = meshInfo(man), g = findFace(mi, pl.face.n, pl.face.pt); if (g < 0) throw new Error('Faccia del piano non trovata');
    const G = mi.groups[g]; return { n: V3(...G.n), o: V3(...G.c) };
  }
  const n = v3(AXV[pl?.ax || 'x']); return { n, o: n.clone().multiplyScalar(pl?.o || 0) };
}
const copyId = (f, src, tag) => f.id + '.' + src + '.' + tag;
function applyMirror(st, f) {
  const { n, o } = featPlane(st, f.plane); let any = false;
  for (const id of f.bodies) {
    const m = st.bodies.get(id); if (!m) continue; any = true;
    const mm = own(own(own(m.translate([-o.x, -o.y, -o.z])).mirror([n.x, n.y, n.z])).translate([o.x, o.y, o.z]));
    if (f.join) st.bodies.set(id, own(MF.Manifold.union([m, mm]))); else st.bodies.set(copyId(f, id, 'm'), mm);
  }
  if (!any) throw new Error('Corpi non trovati');
}
function applyPattern(st, f) {
  const n = Math.max(2, Math.min(200, Math.round(f.n) || 2)); let any = false;
  for (const id of f.bodies) {
    const m = st.bodies.get(id); if (!m) continue; any = true; const copies = [];
    for (let i = 1; i < n; i++) {
      let c;
      if (f.kind === 'circ') {
        const full = Math.abs((f.ang || 360) - 360) < 1e-6, step = full ? 360 / n : (f.ang || 360) / (n - 1), a = step * i, cc = f.c || [0, 0, 0];
        const rot = f.ax === 'x' ? [a, 0, 0] : f.ax === 'y' ? [0, a, 0] : [0, 0, a];
        c = own(own(own(m.translate([-cc[0], -cc[1], -cc[2]])).rotate(rot)).translate(cc));
      } else { const d = AXV[f.ax || 'x'].map(v => v * (f.d || 0) * i); c = own(m.translate(d)); }
      copies.push(c);
    }
    if (f.join) st.bodies.set(id, own(MF.Manifold.union([m, ...copies]))); else copies.forEach((c, i) => st.bodies.set(copyId(f, id, i + 1), c));
  }
  if (!any) throw new Error('Corpi non trovati');
}
function applySplit(st, f) {
  const m = st.bodies.get(f.body); if (!m) throw new Error('Corpo non trovato');
  const { n, o } = featPlane(st, f.plane), [A, B] = m.splitByPlane([n.x, n.y, n.z], n.dot(o)); own(A); own(B);
  if (A.isEmpty() || B.isEmpty()) throw new Error('Il piano non taglia il corpo');
  st.bodies.set(f.body, A); st.bodies.set(copyId(f, f.body, 's'), B);
}
const FEAT = {
  fillet: applyFillet, shell: applyShell, mirror: applyMirror, pattern: applyPattern, split: applySplit,
  revolve: (st, f) => applyOp(st, f, revolveTool(st, f))
};
