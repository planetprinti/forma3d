/* ============ schizzo: curve, aree chiuse automatiche, vincoli ============
   Schizzo = { id, type:'sketch', name, plane:{o,u,v,n}, attach?:{body,n,pt}, pts:{pid:[x,y]}, curves:[…], cons:[…] }
   curve: {id,t:'line',a,b} | {id,t:'circle',o,r} | {id,t:'arc',a,b,k} (k = bulge = tan(angolo/4), positivo = antiorario da a a b)
   vincoli: {t:'h'|'v', c} (linea orizzontale/verticale), {t:'len', c, v}, {t:'rad', c, v} */
const circN = r => Math.max(40, Math.min(128, Math.ceil(TAU * Math.abs(r) / 0.8)));
function arcInfo(a, b, k) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (Math.abs(k) < 1e-9 || d < 1e-12) return null;
  const th = 4 * Math.atan(k), h = (d / 2) / Math.tan(th / 2);
  const c = [(a[0] + b[0]) / 2 - dy / d * h, (a[1] + b[1]) / 2 + dx / d * h];
  return { c, r: Math.hypot(a[0] - c[0], a[1] - c[1]), th, a0: Math.atan2(a[1] - c[1], a[0] - c[0]) };
}
/* bulge dell'arco da a a b che passa per p */
function bulge3(a, b, p) {
  const [ax, ay] = a, [bx, by] = b, [px, py] = p;
  const D = 2 * (ax * (by - py) + bx * (py - ay) + px * (ay - by));
  if (Math.abs(D) < 1e-9) return 0;
  const A2 = ax * ax + ay * ay, B2 = bx * bx + by * by, P2 = px * px + py * py;
  const ux = (A2 * (by - py) + B2 * (py - ay) + P2 * (ay - by)) / D, uy = (A2 * (px - bx) + B2 * (ax - px) + P2 * (bx - ax)) / D;
  const m = x => ((x % TAU) + TAU) % TAU;
  const A = Math.atan2(ay - uy, ax - ux), B = Math.atan2(by - uy, bx - ux), P = Math.atan2(py - uy, px - ux);
  const ccw = m(B - A), th = m(P - A) < ccw ? ccw : ccw - TAU;
  return Math.tan(th / 4);
}
function arcSetR(sk, c, r) {
  const a = sk.pts[c.a], b = sk.pts[c.b], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(r > d / 2 + 1e-9)) r = d / 2 + 1e-6;
  const g = arcInfo(a, b, c.k); let th = 2 * Math.asin(Math.min(1, d / (2 * r)));
  if (g && Math.abs(g.th) > Math.PI) th = TAU - th;
  c.k = Math.tan(th / 4) * (c.k < 0 ? -1 : 1);
}
function curvePoly(sk, c) {
  const P = id => sk.pts[id];
  if (c.t === 'line') return P(c.a) && P(c.b) ? [P(c.a), P(c.b)] : null;
  if (c.t === 'circle') {
    const o = P(c.o); if (!o || !(c.r > 0)) return null; const n = circN(c.r), out = [];
    for (let i = 0; i < n; i++) { const t = i / n * TAU; out.push([o[0] + c.r * Math.cos(t), o[1] + c.r * Math.sin(t)]); }
    out.push(out[0]); return out;
  }
  if (c.t === 'arc') {
    const a = P(c.a), b = P(c.b); if (!a || !b) return null; const g = arcInfo(a, b, c.k); if (!g) return [a, b];
    const n = Math.max(2, Math.ceil(Math.abs(g.th) / TAU * circN(g.r))), out = [a];
    for (let i = 1; i < n; i++) { const t = g.a0 + g.th * i / n; out.push([g.c[0] + g.r * Math.cos(t), g.c[1] + g.r * Math.sin(t)]); }
    out.push(b); return out;
  }
  return null;
}
const polyArea = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
function pip(P, p) {
  let c = false; const [x, y] = p;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}
const bbOf = P => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of P) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; } return b; };
const inBB = (b, p, e = 0) => p[0] >= b[0] - e && p[0] <= b[2] + e && p[1] >= b[1] - e && p[1] <= b[3] + e;
const inRegion = (r, p) => inBB(r.bb, p) && pip(r.outer, p) && !r.holes.some(h => pip(h, p));
function interiorPt(outer, holes, bb) {
  const all = [outer, ...holes]; let best = null;
  for (const f of [0.5, 0.31, 0.69, 0.17, 0.83, 0.43, 0.57, 0.08, 0.92]) {
    const y = bb[1] + (bb[3] - bb[1]) * f, xs = [];
    for (const P of all) for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) { const w = xs[i + 1] - xs[i]; if (!best || w > best.w) best = { w, p: [(xs[i] + xs[i + 1]) / 2, y] }; }
  }
  return best ? best.p : outer[0];
}

/* Aree chiuse: le curve vengono spezzate dove si incrociano e si cercano le facce del grafo piano
   (linee che si incrociano formano più aree, un contorno dentro un altro diventa un foro dell'area esterna). */
const RC = new Map();
function evalSketch(sk) {
  const key = JSON.stringify([sk.pts, sk.curves]);
  let ev = RC.get(key); if (ev) return ev;
  ev = computeRegions(sk);
  if (RC.size > 400) RC.delete(RC.keys().next().value);
  RC.set(key, ev); return ev;
}
function computeRegions(sk) {
  const segs = [], polys = [];
  for (const c of sk.curves) {
    const p = curvePoly(sk, c); if (!p) continue; polys.push({ id: c.id, p });
    for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-7) segs.push([a[0], a[1], b[0], b[1]]); }
  }
  const n = segs.length, T = segs.map(() => [0, 1]), E = 1e-6;
  const bb = segs.map(s => [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3])]);
  const order = [...segs.keys()].sort((i, j) => bb[i][0] - bb[j][0]);
  for (let ii = 0; ii < n; ii++) {
    const i = order[ii], A = bb[i];
    for (let jj = ii + 1; jj < n; jj++) {
      const j = order[jj], B = bb[j]; if (B[0] > A[2] + E) break;
      if (A[1] > B[3] + E || B[1] > A[3] + E) continue;
      const s = segs[i], t = segs[j];
      const px = s[0], py = s[1], rx = s[2] - px, ry = s[3] - py, qx = t[0], qy = t[1], sx = t[2] - qx, sy = t[3] - qy;
      const den = rx * sy - ry * sx, lr = Math.hypot(rx, ry), ls = Math.hypot(sx, sy), wx = qx - px, wy = qy - py;
      if (Math.abs(den) < 1e-10 * lr * ls) {
        if (Math.abs(wx * ry - wy * rx) / lr > E) continue;
        for (const [x, y] of [[t[0], t[1]], [t[2], t[3]]]) { const u = ((x - px) * rx + (y - py) * ry) / (lr * lr); if (u > 0 && u < 1) T[i].push(u); }
        for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const u = ((x - qx) * sx + (y - qy) * sy) / (ls * ls); if (u > 0 && u < 1) T[j].push(u); }
        continue;
      }
      const ta = (wx * sy - wy * sx) / den, tb = (wx * ry - wy * rx) / den, ea = E / lr, eb = E / ls;
      if (ta < -ea || ta > 1 + ea || tb < -eb || tb > 1 + eb) continue;
      T[i].push(Math.min(1, Math.max(0, ta))); T[j].push(Math.min(1, Math.max(0, tb)));
    }
  }
  const V = [], grid = new Map(), TOL = 1e-5;
  const vid = (x, y) => {
    const gx = Math.floor(x / TOL), gy = Math.floor(y / TOL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = grid.get((gx + a) + ',' + (gy + b)); if (l) for (const k of l) if (Math.abs(V[k][0] - x) <= TOL && Math.abs(V[k][1] - y) <= TOL) return k; }
    const k = V.length; V.push([x, y]); const key = gx + ',' + gy; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(k); return k;
  };
  const ES = new Set(), EL = [];
  segs.forEach((s, i) => {
    const ts = [...new Set(T[i])].sort((a, b) => a - b); let prev = null;
    for (const t of ts) {
      const k = vid(s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t);
      if (prev !== null && prev !== k) { const key = prev < k ? prev + '_' + k : k + '_' + prev; if (!ES.has(key)) { ES.add(key); EL.push([prev, k]); } }
      prev = k;
    }
  });
  /* via i tratti che non chiudono nulla */
  const adj = V.map(() => []); EL.forEach(([a, b], e) => { adj[a].push(e); adj[b].push(e); });
  const dead = new Uint8Array(EL.length), deg = adj.map(l => l.length), stack = [];
  deg.forEach((d, v) => { if (d === 1) stack.push(v); });
  while (stack.length) {
    const v = stack.pop(); if (deg[v] !== 1) continue; const e = adj[v].find(e => !dead[e]); if (e === undefined) continue;
    dead[e] = 1; deg[v]--; const [a, b] = EL[e], o = a === v ? b : a; if (--deg[o] === 1) stack.push(o);
  }
  /* semispigoli e facce */
  const HE = [], out = V.map(() => []);
  EL.forEach(([a, b], e) => { if (dead[e]) return; const h = HE.length; HE.push([a, b], [b, a]); out[a].push(h); out[b].push(h + 1); });
  const ang = HE.map(([a, b]) => Math.atan2(V[b][1] - V[a][1], V[b][0] - V[a][0]));
  out.forEach(l => l.sort((x, y) => ang[x] - ang[y]));
  const pos = new Int32Array(HE.length); out.forEach(l => l.forEach((h, i) => pos[h] = i));
  const next = h => { const v = HE[h][1], l = out[v]; return l[(pos[h ^ 1] - 1 + l.length) % l.length]; };
  const par = V.map((_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (const [a, b] of HE) par[find(a)] = find(b);
  const seen = new Uint8Array(HE.length), faces = [], outers = [];
  for (let h0 = 0; h0 < HE.length; h0++) {
    if (seen[h0]) continue; const vs = []; let h = h0, guard = 0;
    while (!seen[h] && guard++ < 1e6) { seen[h] = 1; vs.push(HE[h][0]); h = next(h); }
    const poly = vs.map(k => V[k]), a = polyArea(poly), comp = find(vs[0]);
    if (a > 1e-9) faces.push({ poly, a, comp, bb: bbOf(poly), holes: [] }); else if (a < -1e-9) outers.push({ poly, comp, p: poly[0] });
  }
  for (const o of outers) {
    let best = null;
    for (const f of faces) if (f.comp !== o.comp && (!best || f.a < best.a) && inBB(f.bb, o.p) && pip(f.poly, o.p)) best = f;
    if (best) best.holes.push(o.poly);
  }
  const regions = faces.map(f => {
    const area = f.a - f.holes.reduce((s, h) => s + Math.abs(polyArea(h)), 0);
    return { outer: f.poly, holes: f.holes, area, bb: f.bb, pt: interiorPt(f.poly, f.holes, f.bb) };
  }).filter(r => r.area > 1e-8);
  return { polys, regions };
}
function findRegion(ev, p) { let best = null; for (const r of ev.regions) if (inRegion(r, p) && (!best || r.area < best.area)) best = r; return best; }

/* Vincoli: proiezioni ripetute (i punti in `pinned` restano fermi). Le coincidenze sono punti condivisi. */
function solve(sk, pinned = new Set()) {
  const P = sk.pts, C = new Map(sk.curves.map(c => [c.id, c]));
  sk.cons = sk.cons.filter(k => C.has(k.c));
  for (const k of sk.cons) if (k.t === 'rad') { const c = C.get(k.c); if (c.t === 'circle') c.r = k.v; else if (c.t === 'arc') arcSetR(sk, c, k.v); }
  for (let it = 0; it < 200; it++) {
    let err = 0;
    for (const k of sk.cons) {
      if (k.t === 'rad') continue; const c = C.get(k.c); if (c.t !== 'line') continue;
      const a = P[c.a], b = P[c.b]; if (!a || !b) continue;
      const wa = pinned.has(c.a) ? 0 : 1, wb = pinned.has(c.b) ? 0 : 1, w = wa + wb; if (!w) continue;
      if (k.t === 'h' || k.t === 'v') { const i = k.t === 'h' ? 1 : 0, d = b[i] - a[i]; err = Math.max(err, Math.abs(d)); a[i] += d * wa / w; b[i] -= d * wb / w; }
      else if (k.t === 'len') {
        let dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-9) { dx = 1; dy = 0; L = 1e-9; }
        const e = L - k.v; err = Math.max(err, Math.abs(e)); const ux = dx / L, uy = dy / L;
        a[0] += ux * e * wa / w; a[1] += uy * e * wa / w; b[0] -= ux * e * wb / w; b[1] -= uy * e * wb / w;
      }
    }
    if (err < 1e-8) break;
  }
  for (const id in P) P[id] = [r6(P[id][0]), r6(P[id][1])];
}
/* misura attuale di una curva (lunghezza, raggio) */
function curveMeasure(sk, c) {
  if (c.t === 'line') { const a = sk.pts[c.a], b = sk.pts[c.b]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  if (c.t === 'circle') return c.r;
  if (c.t === 'arc') { const g = arcInfo(sk.pts[c.a], sk.pts[c.b], c.k); return g ? g.r : 0; }
  return 0;
}
function skRemoveCurves(sk, ids) {
  const del = new Set(ids); sk.curves = sk.curves.filter(c => !del.has(c.id)); sk.cons = sk.cons.filter(k => !del.has(k.c));
  const used = new Set(); for (const c of sk.curves) for (const k of ['a', 'b', 'o']) if (c[k]) used.add(c[k]);
  for (const p in sk.pts) if (!used.has(p)) delete sk.pts[p];
}
const curvesOfPoint = (sk, pid) => sk.curves.filter(c => c.a === pid || c.b === pid || c.o === pid);
