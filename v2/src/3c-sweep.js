/* ============ Sweep e loft ============
   sweep {src:{k:'prof',sk,pts}, path:{sk, curves:[id…]}, op, opUser?, targets}
     il profilo scorre lungo la catena di curve: tratti dritti = prismi, giunzioni ad angolo tagliate a metà (come un tubo a 45°),
     il riferimento ruota col minimo (trasporto parallelo), quindi non si attorciglia.
   loft  {secs:[{sk, pt}], op, opUser?, targets}
     passa per i profili nell'ordine; i contorni hanno lo stesso numero di punti (i vertici restano spigoli) e partono dal punto
     più vicino; con più di due profili la superficie è morbida (Catmull-Rom). I fori dei profili non contano. */

/* solido da anelli di contorni: rings[i] = [contorno esterno, fori…] (stesso numero di punti in tutti gli anelli);
   caps = triangolazioni dei tappi d'inizio e di fine (indici nel contorno concatenato), closed = anello chiuso senza tappi */
function ringSolid(rings, caps, closed, msg = 'La forma si chiude su sé stessa: prova un profilo più piccolo o un percorso più largo') {
  const L = rings[0].map(l => l.length), per = L.reduce((a, b) => a + b, 0), V = [], T = [];
  for (const r of rings) for (const l of r) for (const p of l) V.push(p.x, p.y, p.z);
  const idx = (i, li, j) => i * per + L.slice(0, li).reduce((a, b) => a + b, 0) + j;
  const nr = rings.length, last = closed ? nr : nr - 1;
  for (let i = 0; i < last; i++) { const i2 = (i + 1) % nr;
    for (let li = 0; li < L.length; li++) for (let j = 0; j < L[li]; j++) {
      const j2 = (j + 1) % L[li], a = idx(i, li, j), b = idx(i, li, j2), c = idx(i2, li, j2), d = idx(i2, li, j);
      T.push(a, b, c, a, c, d);
    } }
  if (!closed) { for (const [x, y, z] of caps[0]) T.push(x, z, y); const o = (nr - 1) * per; for (const [x, y, z] of caps[1]) T.push(o + x, o + y, o + z); }
  /* verso: volume con segno */
  let vol = 0; for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; vol += V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) - V[a + 1] * (V[b] * V[c + 2] - V[b + 2] * V[c]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]); }
  if (vol < 0) for (let t = 0; t < T.length; t += 3) { const x = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = x; }
  let m;
  try { const mesh = new MF.Mesh({ numProp: 3, vertProperties: new Float32Array(V), triVerts: new Uint32Array(T) }); mesh.merge(); m = own(new MF.Manifold(mesh)); }
  catch { throw new Error(msg); }
  if (m.isEmpty() || m.volume() < 1e-9) throw new Error(msg);
  return m;
}
const openLoop = l => l.length > 2 && dist2(l[0], l[l.length - 1]) < 1e-9 ? l.slice(0, -1) : l.slice();
/* contorni 2D: esterno antiorario, fori orari; triangolazione del tappo (orientata antioraria) */
function profLoops(outer, holes) {
  const o = openLoop(outer); if (polyArea(o) < 0) o.reverse();
  const hs = holes.map(h => { const x = openLoop(h); if (polyArea(x) > 0) x.reverse(); return x; });
  const all = [o, ...hs].flat(), tri = THREE.ShapeUtils.triangulateShape(o.map(p => new THREE.Vector2(...p)), hs.map(h => h.map(p => new THREE.Vector2(...p))));
  const cap = tri.map(([a, b, c]) => { const A = all[a], B = all[b], C = all[c]; return (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0 ? [a, c, b] : [a, b, c]; });
  return { loops: [o, ...hs], cap };
}

/* ---- percorso: le curve scelte unite in una catena (mondo) ---- */
function sweepPath(st, f) {
  const sk = feat(f.path?.sk), s = st.sk.get(f.path?.sk); if (!sk || !s || !f.path.curves?.length) return null;
  const parts = f.path.curves.map(id => sk.curves.find(c => c.id === id)).filter(Boolean).map(c => curvePoly(sk, c)).filter(Boolean);
  if (!parts.length) return null;
  const same = (a, b) => dist2(a, b) < 1e-6;
  const closedPart = parts.find(p => same(p[0], p[p.length - 1]));
  if (closedPart && parts.length > 1) throw new Error('Il percorso deve essere una sola linea continua');
  let chain = parts.shift();
  /* si parte da un capo libero */
  const free = q => !parts.some(p => same(p[0], q) || same(p[p.length - 1], q));
  if (!free(chain[0]) && free(chain[chain.length - 1])) chain.reverse();
  while (parts.length) {
    const e = chain[chain.length - 1], s0 = chain[0]; let i = parts.findIndex(p => same(p[0], e) || same(p[p.length - 1], e));
    if (i >= 0) { const p = parts.splice(i, 1)[0]; chain = chain.concat(same(p[0], e) ? p.slice(1) : p.slice().reverse().slice(1)); continue; }
    i = parts.findIndex(p => same(p[0], s0) || same(p[p.length - 1], s0));
    if (i < 0) throw new Error('Il percorso deve essere una sola linea continua');
    const p = parts.splice(i, 1)[0]; chain = (same(p[p.length - 1], s0) ? p : p.slice().reverse()).slice(0, -1).concat(chain);
  }
  const closed = chain.length > 3 && same(chain[0], chain[chain.length - 1]);
  let W = chain.map(p => toW(s.P, ...p)); if (closed) W.pop();
  W = W.filter((p, i) => i === 0 || p.distanceTo(W[i - 1]) > 1e-7);
  if (W.length < 2) return null;
  return { W, closed };
}
function sweepTool(st, f) {
  const s = extrudeSource(st, f); if (!s) throw new Error('Profilo non trovato');
  const path = sweepPath(st, f); if (!path) throw new Error('Scegli il percorso: clicca le linee di un altro schizzo');
  let W = path.W; const P = s.P, polys = s.polys; if (polys.length > 1) throw new Error('Per lo sweep scegli un solo profilo');
  const { loops, cap } = profLoops(polys[0][0], polys[0].slice(1));
  const prof = loops.map(l => l.map(p => toW(P, ...p))), ctr = prof[0].reduce((a, p) => a.add(p), V3()).multiplyScalar(1 / prof[0].length);
  /* comincia dal capo (o dal punto, se chiuso) più vicino al profilo */
  if (path.closed) { let k = 0; W.forEach((p, i) => { if (p.distanceTo(ctr) < W[k].distanceTo(ctr)) k = i; }); W = W.slice(k).concat(W.slice(0, k)); }
  else if (W[W.length - 1].distanceTo(ctr) < W[0].distanceTo(ctr)) W = W.slice().reverse();
  const n = W.length, segs = path.closed ? n : n - 1, tan = [];
  for (let i = 0; i < segs; i++) tan.push(W[(i + 1) % n].clone().sub(W[i]).normalize());
  /* rotazioni minime da un tratto al successivo */
  const R = [new THREE.Quaternion()];
  for (let i = 1; i < segs; i++) R.push(new THREE.Quaternion().setFromUnitVectors(tan[i - 1], tan[i]).multiply(R[i - 1]));
  const off = prof.map(l => l.map(p => p.clone().sub(W[0])));
  const miter = (k, ta, tb, q) => {
    const T = ta.clone().add(tb); if (T.lengthSq() < 1e-12) throw new Error('Il percorso torna indietro su sé stesso');
    T.normalize(); const c = ta.dot(T);
    return off.map(l => l.map(v => { const w = v.clone().applyQuaternion(q); return W[k].clone().add(w).addScaledVector(ta, -w.dot(T) / c); }));
  };
  const rings = [];
  if (path.closed) {
    for (let k = 0; k < n; k++) { const kin = (k - 1 + n) % n; rings.push(miter(k, tan[kin], tan[k], k === 0 ? R[n - 1] : R[k - 1])); }
    /* il primo anello usa il riferimento d'arrivo: se il giro non torna uguale (percorso non piano) si riparte da quello d'inizio */
    rings[0] = miter(0, tan[n - 1], tan[0], new THREE.Quaternion());
    return ringSolid(rings, null, true);
  }
  rings.push(prof);
  for (let k = 1; k < n - 1; k++) rings.push(miter(k, tan[k - 1], tan[k], R[k - 1]));
  rings.push(off.map(l => l.map(v => W[n - 1].clone().add(v.clone().applyQuaternion(R[segs - 1])))));
  /* contorni antiorari nel piano del profilo: pareti e tappi hanno lo stesso verso, ringSolid lo raddrizza col volume */
  return ringSolid(rings, [cap, cap], false);
}

/* ---- loft ---- */
/* contorno con n punti: i vertici restano, i punti in più vanno sui lati più lunghi */
function resampleLoop(l, n) {
  const m = l.length, len = l.map((p, i) => p.distanceTo(l[(i + 1) % m])), tot = len.reduce((a, b) => a + b, 0), extra = n - m;
  const raw = len.map(x => x / tot * extra), k = raw.map(Math.floor); let left = extra - k.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - k[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => k[i]++);
  const out = [];
  l.forEach((p, i) => { const q = l[(i + 1) % m]; out.push(p.clone()); for (let j = 1; j <= k[i]; j++) out.push(p.clone().lerp(q, j / (k[i] + 1))); });
  return out;
}
function alignLoop(a, b) {
  const ca = a.reduce((s, p) => s.add(p), V3()).multiplyScalar(1 / a.length), cb = b.reduce((s, p) => s.add(p), V3()).multiplyScalar(1 / b.length), n = a.length;
  const A = a.map(p => p.clone().sub(ca)), B = b.map(p => p.clone().sub(cb)); let best = 0, bv = Infinity;
  for (let k = 0; k < n; k++) { let s = 0; for (let j = 0; j < n && s < bv; j++) s += A[j].distanceToSquared(B[(j + k) % n]); if (s < bv) { bv = s; best = k; } }
  return b.slice(best).concat(b.slice(0, best));
}
function loftSections(st, f) {
  const out = [];
  for (const sc of f.secs || []) {
    const sk = feat(sc.sk), s = st.sk.get(sc.sk); if (!sk || !s) throw new Error('Profilo non trovato');
    const r = findRegion(evalSketch(sk), sc.pt); if (!r) throw new Error('Profilo non trovato');
    out.push({ P: s.P, outer: r.outer });
  }
  return out;
}
function loftTool(st, f) {
  const secs = loftSections(st, f); if (secs.length < 2) throw new Error('Scegli almeno due profili: clicca i profili degli altri schizzi');
  const ctr = secs.map(s => { const o = openLoop(s.outer); return toW(s.P, ...o.reduce((a, p) => [a[0] + p[0] / o.length, a[1] + p[1] / o.length], [0, 0])); });
  const dir = ctr[ctr.length - 1].clone().sub(ctr[0]); if (dir.lengthSq() < 1e-12) throw new Error('I profili sono sullo stesso piano');
  /* ogni contorno antiorario rispetto alla direzione del loft */
  const loops = secs.map((s, i) => {
    const o = openLoop(s.outer); if (polyArea(o) < 0) o.reverse();
    const d = i + 1 < secs.length ? ctr[i + 1].clone().sub(ctr[i]) : ctr[i].clone().sub(ctr[i - 1]);
    const w = o.map(p => toW(s.P, ...p)); return A3(s.P.n).dot(d) < 0 ? w.reverse() : w;
  });
  const N = Math.max(48, ...loops.map(l => l.length));
  const rs = []; loops.forEach((l, i) => { const r = resampleLoop(l, N); rs.push(i ? alignLoop(rs[i - 1], r) : r); });
  /* più di due profili: passaggio morbido */
  let rings = rs;
  if (rs.length > 2) {
    rings = []; const S = 10, at = i => rs[Math.max(0, Math.min(rs.length - 1, i))];
    for (let i = 0; i + 1 < rs.length; i++) for (let k = 0; k < S; k++) {
      const t = k / S, t2 = t * t, t3 = t2 * t, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      rings.push(p1.map((_, j) => V3().addScaledVector(p0[j], -0.5 * t3 + t2 - 0.5 * t).addScaledVector(p1[j], 1.5 * t3 - 2.5 * t2 + 1).addScaledVector(p2[j], -1.5 * t3 + 2 * t2 + 0.5 * t).addScaledVector(p3[j], 0.5 * t3 - 0.5 * t2)));
    }
    rings.push(rs[rs.length - 1]);
  }
  /* tappi: triangolazione nel piano di ciascun profilo, antioraria rispetto alla direzione */
  const capOf = (ring, s, d) => {
    const n = A3(s.P.n).dot(d) < 0 ? A3(s.P.n).negate() : A3(s.P.n), u = A3(s.P.u), v = n.clone().cross(u);
    const p2 = ring.map(p => [p.dot(u), p.dot(v)]), tri = THREE.ShapeUtils.triangulateShape(p2.map(p => new THREE.Vector2(...p)), []);
    return tri.map(([a, b, c]) => { const A = p2[a], B = p2[b], C = p2[c]; return (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0 ? [a, c, b] : [a, b, c]; });
  };
  const caps = [capOf(rings[0], secs[0], dir), capOf(rings[rings.length - 1], secs[secs.length - 1], dir)];
  return ringSolid(rings.map(r => [r]), caps, false, 'La forma si intreccia: controlla l\'ordine dei profili');
}
/* come la rivoluzione: tocca un corpo → unisci, altrimenti nuovo corpo */
const TOOLFN = { revolve: (st, f) => revolveTool(st, f), sweep: sweepTool, loft: loftTool };
function resolveByTool(f) {
  const st = stateBefore(f); let tool = null; try { tool = TOOLFN[f.type](st, f); } catch { f.targets = []; if (!f.opUser) f.op = 'new'; return; }
  const hits = [...st.bodies].filter(([id, m]) => !DOC.hid[id] && bbHit(m, tool) && own(m.intersect(tool)).volume() > 1e-6).map(([id]) => id);
  if (!f.opUser) f.op = hits.length ? 'join' : 'new';
  f.targets = f.op === 'new' ? [] : f.op === 'join' ? hits.slice(0, 1) : hits;
}
FEAT.sweep = (st, f) => applyOp(st, f, sweepTool(st, f));
FEAT.loft = (st, f) => applyOp(st, f, loftTool(st, f));
