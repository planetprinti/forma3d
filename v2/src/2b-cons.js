/* ============ vincoli e quote dello schizzo (Fase 2) ============
   Ogni vincolo ha un id e un tipo t. Riferimenti: c, d = curve; p, q = punti ('O' = origine dello schizzo, fissa).
   Geometrici: h, v (linea c), hp, vp (punti p,q allineati), coi (p=q), perp, par, eq (c,d), tan (c,d, s = lato),
     conc (c,d cerchi/archi), on (p sulla curva c), mid (p a metà della linea c), fix (p fermo in v:[x,y]).
   Quote (val = v): len (linea c), dist (p,q), hdist / vdist (p,q, s = verso), rad (c; dia:1 = mostra il diametro),
     ang (c,d in gradi, s = verso), pld (p dalla linea c, s = lato). lo = posizione dell'etichetta (solo grafica).
   Un arco {o,a,b} va in senso antiorario da a a b attorno al centro o: |o-a| = |o-b| è un vincolo implicito. */
const CDEF = {
  h: ['Orizzontale', 'H'], v: ['Verticale', 'V'], hp: ['Allineati in orizzontale', 'H'], vp: ['Allineati in verticale', 'V'],
  coi: ['Coincidenti', '●'], perp: ['Perpendicolari', '⊥'], par: ['Parallele', '∥'], eq: ['Uguali', '='], tan: ['Tangenti', 'T'],
  conc: ['Concentrici', '◎'], on: ['Sulla curva', '∈'], mid: ['Punto medio', 'M'], fix: ['Fisso', '⚓'],
  len: ['Lunghezza'], dist: ['Distanza'], hdist: ['Distanza orizzontale'], vdist: ['Distanza verticale'], rad: ['Raggio'], ang: ['Angolo'], pld: ['Distanza dalla linea']
};
const DIMT = new Set(['len', 'dist', 'hdist', 'vdist', 'rad', 'ang', 'pld']);
const isDim = k => DIMT.has(k.t);

/* espressioni nei campi: 40/2+3, (10+5)*2, virgola decimale */
function evalExpr(s) {
  const src = String(s ?? '').trim().replace(/,/g, '.').replace(/[×]/g, '*').replace(/\s+/g, ''); let i = 0;
  const peek = () => src[i], eat = c => src[i] === c ? (i++, true) : false;
  const atom = () => { if (eat('(')) { const v = add(); if (!eat(')')) throw 0; return v; } if (eat('-')) return -atom(); if (eat('+')) return atom(); const m = /^\d*\.?\d+(e[+-]?\d+)?|^\d+\./i.exec(src.slice(i)); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
  const mul = () => { let v = atom(); for (;;) { if (eat('*')) v *= atom(); else if (eat('/')) v /= atom(); else return v; } };
  const add = () => { let v = mul(); for (;;) { if (eat('+')) v += mul(); else if (eat('-')) v -= mul(); else return v; } };
  try { const v = add(); return i === src.length && isFinite(v) ? v : NaN; } catch { return NaN; }
}

/* vecchi archi {a,b,k} → {o,a,b}; id ai vincoli */
function migrateSketch(f) {
  if (f.type !== 'sketch') return f;
  for (const c of f.curves) if (c.t === 'arc' && c.o === undefined) {
    const g = arcInfo(f.pts[c.a], f.pts[c.b], c.k || 0);
    if (!g) { c.t = 'line'; delete c.k; continue; }
    const o = nid('p'); f.pts[o] = g.c.map(r6); c.o = o; if (c.k < 0) [c.a, c.b] = [c.b, c.a]; delete c.k;
  }
  for (const k of f.cons) if (!k.id) k.id = nid('k');
  return f;
}
const newCon = (t, o) => ({ id: nid('k'), t, ...o });

/* ---- sistema: variabili = coordinate dei punti non fissi + raggi dei cerchi ---- */
function sysOf(sk) {
  const fixed = new Map([['O', [0, 0]]]);
  for (const k of sk.cons) if (k.t === 'fix' && sk.pts[k.p]) fixed.set(k.p, k.v);
  const pi = new Map(), ri = new Map(), X = [], vars = [];
  for (const pid in sk.pts) { if (fixed.has(pid)) continue; pi.set(pid, X.length); X.push(sk.pts[pid][0], sk.pts[pid][1]); vars.push({ p: pid, i: 0 }, { p: pid, i: 1 }); }
  for (const c of sk.curves) if (c.t === 'circle') { ri.set(c.id, X.length); X.push(c.r); vars.push({ r: c.id }); }
  const C = new Map(sk.curves.map(c => [c.id, c]));
  const eqs = sk.cons.filter(k => k.t !== 'fix' && consValid(sk, k, C));
  for (const c of sk.curves) if (c.t === 'arc') eqs.push({ t: 'arcR', c: c.id });
  return { fixed, pi, ri, X, vars, C, eqs };
}
function consValid(sk, k, C) {
  for (const f of ['c', 'd']) if (k[f] !== undefined && !C.has(k[f])) return false;
  for (const f of ['p', 'q']) if (k[f] !== undefined && k[f] !== 'O' && !sk.pts[k[f]]) return false;
  return true;
}
/* residui di un'equazione; acc legge le variabili (e registra quali usa) */
function residual(k, sys, X, trace) {
  const P = id => { if (sys.fixed.has(id)) return sys.fixed.get(id); const i = sys.pi.get(id); if (i === undefined) return [0, 0]; if (trace) trace.add(i).add(i + 1); return [X[i], X[i + 1]]; };
  const C = id => sys.C.get(id);
  const R = c => { if (c.t === 'circle') { const i = sys.ri.get(c.id); if (trace) trace.add(i); return X[i]; } const o = P(c.o), a = P(c.a); return Math.hypot(a[0] - o[0], a[1] - o[1]); };
  const L = c => { const a = P(c.a), b = P(c.b); return [a, b, b[0] - a[0], b[1] - a[1]]; };
  const D = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const sd = (p, c) => { const [a, , dx, dy] = L(c), l = Math.hypot(dx, dy) || 1e-12; return (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / l; };
  const c = k.c !== undefined ? C(k.c) : null, d = k.d !== undefined ? C(k.d) : null;
  switch (k.t) {
    case 'arcR': { const o = P(c.o); return [D(o, P(c.a)) - D(o, P(c.b))]; }
    case 'h': { const [a, b] = L(c); return [b[1] - a[1]]; }
    case 'v': { const [a, b] = L(c); return [b[0] - a[0]]; }
    case 'hp': return [P(k.q)[1] - P(k.p)[1]];
    case 'vp': return [P(k.q)[0] - P(k.p)[0]];
    case 'coi': { const p = P(k.p), q = P(k.q); return [q[0] - p[0], q[1] - p[1]]; }
    case 'len': { const [a, b] = L(c); return [D(a, b) - k.v]; }
    case 'dist': return [D(P(k.p), P(k.q)) - k.v];
    case 'hdist': return [(P(k.q)[0] - P(k.p)[0]) - k.s * k.v];
    case 'vdist': return [(P(k.q)[1] - P(k.p)[1]) - k.s * k.v];
    case 'rad': return [R(c) - k.v];
    case 'par': case 'perp': case 'ang': {
      const [, , x1, y1] = L(c), [, , x2, y2] = L(d), l = (Math.hypot(x1, y1) * Math.hypot(x2, y2)) || 1e-12;
      const cr = (x1 * y2 - y1 * x2) / l, dt = (x1 * x2 + y1 * y2) / l;
      if (k.t === 'par') return [cr]; if (k.t === 'perp') return [dt];
      let e = Math.atan2(cr, dt) - k.s * k.v * D2R; e = Math.atan2(Math.sin(e), Math.cos(e)); return [e];
    }
    case 'eq': return c.t === 'line' && d.t === 'line' ? [D(...L(c).slice(0, 2)) - D(...L(d).slice(0, 2))] : [R(c) - R(d)];
    case 'tan': {
      if (c.t === 'line') return [k.s * sd(P(d.o), c) - R(d)];
      if (d.t === 'line') return [k.s * sd(P(c.o), d) - R(c)];
      const dd = D(P(c.o), P(d.o)); return [k.s > 0 ? dd - (R(c) + R(d)) : dd - Math.abs(R(c) - R(d))];
    }
    case 'conc': { const a = P(c.o), b = P(d.o); return [b[0] - a[0], b[1] - a[1]]; }
    case 'on': { const p = P(k.p); return c.t === 'line' ? [sd(p, c)] : [D(p, P(c.o)) - R(c)]; }
    case 'mid': { const p = P(k.p), [a, b] = L(c); return [p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2]; }
    case 'pld': return [sd(P(k.p), c) - k.s * k.v];
  }
  return [];
}
/* matrice jacobiana (differenze finite solo sulle variabili toccate) */
function jacobian(sys, X, eqs) {
  const rows = [], F = [];
  for (const k of eqs) {
    const tr = new Set(), r0 = residual(k, sys, X, tr);
    const J = r0.map(() => new Map());
    for (const i of tr) { const h = 1e-7 * Math.max(1, Math.abs(X[i])), xi = X[i]; X[i] = xi + h; const r1 = residual(k, sys, X); X[i] = xi; r1.forEach((v, j) => { const g = (v - r0[j]) / h; if (Math.abs(g) > 1e-12) J[j].set(i, g); }); }
    r0.forEach((v, j) => { F.push(v); rows.push(J[j]); });
  }
  return { rows, F };
}
const norm2 = F => Math.sqrt(F.reduce((s, v) => s + v * v, 0));
/* risolve A y = b (A m×m densa, eliminazione con pivot) */
function linSolve(A, b) {
  const m = b.length;
  for (let c = 0; c < m; c++) {
    let p = c; for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) continue;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < m; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < m; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const y = new Array(m).fill(0);
  for (let c = m - 1; c >= 0; c--) { if (Math.abs(A[c][c]) < 1e-14) continue; let s = b[c]; for (let k = c + 1; k < m; k++) s -= A[c][k] * y[k]; y[c] = s / A[c][c]; }
  return y;
}
/* passo di minima norma pesata: dX = -W Jᵀ (J W Jᵀ + λI)⁻¹ F (i punti con peso basso si muovono poco) */
function gnSolve(sys, X, eqs, W, iters = 60) {
  let { rows, F } = jacobian(sys, X, eqs), e = norm2(F);
  for (let it = 0; it < iters && e > 1e-10; it++) {
    const m = F.length, A = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let r = 0; r < m; r++) for (let s = r; s < m; s++) { let v = 0; const a = rows[r], b = rows[s]; const [sm, lg] = a.size < b.size ? [a, b] : [b, a]; for (const [i, g] of sm) { const h = lg.get(i); if (h !== undefined) v += g * h * W[i]; } A[r][s] = A[s][r] = v; }
    for (let r = 0; r < m; r++) A[r][r] += 1e-10 + 1e-9 * A[r][r];
    const y = linSolve(A, F.slice()), dX = new Array(X.length).fill(0);
    rows.forEach((row, r) => { for (const [i, g] of row) dX[i] -= W[i] * g * y[r]; });
    let t = 1, ok = false;
    for (let ls = 0; ls < 12; ls++) {
      const X2 = X.map((v, i) => v + t * dX[i]); const J2 = jacobian(sys, X2, eqs), e2 = norm2(J2.F);
      if (e2 < e || e2 < 1e-10) { for (let i = 0; i < X.length; i++) X[i] = X2[i]; rows = J2.rows; F = J2.F; e = e2; ok = true; break; }
      t /= 2;
    }
    if (!ok) break;
  }
  return e;
}
/* opts.keep = punti (o id dei cerchi, per il raggio) che si muovono il meno possibile; risolve partendo dallo stato attuale */
function solveSketch(sk, opts = {}) {
  const sys = sysOf(sk), keep = opts.keep || new Set(), kept = v => v.p ? keep.has(v.p) : keep.has(v.r);
  /* prima i punti da tenere restano fermi del tutto; se così non si risolve, possono muoversi un poco */
  let X = sys.X.slice(), e = gnSolve(sys, X, sys.eqs, sys.vars.map(v => kept(v) ? 0 : 1));
  if (e > 1e-6 && keep.size) { X = sys.X.slice(); e = gnSolve(sys, X, sys.eqs, sys.vars.map(v => kept(v) ? 1e-4 : 1)); }
  if (e > 1e-6) return { ok: false, err: e };
  for (const [pid, i] of sys.pi) sk.pts[pid] = [r6(X[i]), r6(X[i + 1])];
  for (const c of sk.curves) if (c.t === 'circle' && sys.ri.has(c.id)) c.r = r6(Math.max(1e-4, X[sys.ri.get(c.id)]));
  for (const k of sk.cons) if (k.t === 'fix' && sk.pts[k.p]) sk.pts[k.p] = k.v.slice();
  return { ok: true, err: e };
}
/* rango della jacobiana e variabili ancora libere (spazio nullo) */
function rrefInfo(rows, n) {
  const M = rows.map(r => { const a = new Array(n).fill(0); for (const [i, g] of r) a[i] = g; return a; });
  const piv = []; let r = 0;
  for (let c = 0; c < n && r < M.length; c++) {
    let p = r; for (let i = r + 1; i < M.length; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    if (Math.abs(M[p][c]) < 1e-8) continue;
    [M[r], M[p]] = [M[p], M[r]]; const d = M[r][c]; for (let k = c; k < n; k++) M[r][k] /= d;
    for (let i = 0; i < M.length; i++) if (i !== r && Math.abs(M[i][c]) > 0) { const f = M[i][c]; for (let k = c; k < n; k++) M[i][k] -= f * M[r][k]; }
    piv.push(c); r++;
  }
  const isPiv = new Set(piv), free = [];
  for (let c = 0; c < n; c++) if (!isPiv.has(c)) free.push(c);
  /* variabile determinata = nessun vettore dello spazio nullo la muove */
  const det = new Array(n).fill(true);
  for (const f of free) { det[f] = false; piv.forEach((c, row) => { if (Math.abs(M[row][f]) > 1e-7) det[c] = false; }); }
  return { rank: piv.length, det };
}
/* stato di definizione dello schizzo (cache): punti e curve verdi se bloccati */
const DOFC = new Map();
function dofInfo(sk) {
  const key = JSON.stringify([sk.pts, sk.curves, sk.cons.map(k => ({ ...k, lo: 0 }))]);
  let r = DOFC.get(key); if (r) return r;
  const sys = sysOf(sk), { rows, F } = jacobian(sys, sys.X.slice(), sys.eqs), info = rrefInfo(rows, sys.X.length);
  const detP = new Set([...sys.fixed.keys()]), detR = new Set();
  for (const [pid, i] of sys.pi) if (info.det[i] && info.det[i + 1]) detP.add(pid);
  for (const [cid, i] of sys.ri) if (info.det[i]) detR.add(cid);
  const crvOk = c => c.t === 'line' ? detP.has(c.a) && detP.has(c.b) : c.t === 'circle' ? detP.has(c.o) && detR.has(c.id) : detP.has(c.o) && detP.has(c.a) && detP.has(c.b);
  const detC = new Set(sk.curves.filter(crvOk).map(c => c.id));
  r = { dof: sys.X.length - info.rank, detP, detC, bad: norm2(F) > 1e-5, rank: info.rank };
  if (DOFC.size > 200) DOFC.delete(DOFC.keys().next().value);
  DOFC.set(key, r); return r;
}
const rankOf = sk => { const sys = sysOf(sk); return rrefInfo(jacobian(sys, sys.X.slice(), sys.eqs).rows, sys.X.length).rank; };
/* aggiunge un vincolo: rifiutato se è già implicito o se va in conflitto (lo schizzo resta com'era) */
function addConstraint(f, k, keep) {
  const snap = JSON.stringify({ pts: f.pts, curves: f.curves, cons: f.cons }), back = () => Object.assign(f, JSON.parse(snap));
  const r0 = rankOf(f);
  if (k.t === 'fix') { f.cons = f.cons.filter(x => !(x.t === 'fix' && x.p === k.p)); f.cons.push(k); if (rankOf(f) < 0) back(); return null; }
  f.cons.push(k);
  const s = solveSketch(f, { keep });
  if (!s.ok) { back(); return 'Questo vincolo va in conflitto con quelli che ci sono già'; }
  if (rankOf(f) <= r0) { back(); return 'Questo vincolo è già garantito dagli altri'; }
  return null;
}
/* cambia il valore di una quota; se è impossibile torna indietro */
function setDimValue(f, k, v) {
  const snap = JSON.stringify({ pts: f.pts, curves: f.curves, cons: f.cons }), old = k.v;
  k.v = v; const keep = new Set(dimKeep(f, k));
  const s = solveSketch(f, { keep });
  if (!s.ok) { Object.assign(f, JSON.parse(snap)); return 'Misura impossibile con i vincoli attuali'; }
  return null;
}
/* quando cambia una quota resta fermo il primo punto (come in un CAD, la linea si allunga dalla fine) */
function dimKeep(f, k) {
  const c = k.c !== undefined && f.curves.find(x => x.id === k.c);
  if (k.t === 'len' && c) return [c.a];
  if ((k.t === 'dist' || k.t === 'hdist' || k.t === 'vdist') && k.p !== 'O') return [k.p];
  if (k.t === 'rad' && c) return [c.o];
  if (k.t === 'ang' && c) return [c.a, c.b];
  if (k.t === 'pld' && c) return [c.a, c.b];
  return [];
}
/* misura attuale di una quota */
function dimMeasure(f, k) {
  const sys = sysOf(f), r = residual({ ...k, v: 0 }, sys, sys.X);
  if (k.t === 'hdist' || k.t === 'vdist' || k.t === 'pld' || k.t === 'ang') { const raw = k.t === 'ang' ? r[0] / D2R : r[0]; return { v: Math.abs(raw), s: raw < 0 ? -1 : 1 }; }
  return { v: r[0], s: 1 };
}
/* unisce il punto drop nel punto keep (coincidenza) */
function mergePoints(f, keep, drop) {
  if (keep === drop || !f.pts[drop]) return;
  for (const c of f.curves) for (const key of ['a', 'b', 'o']) if (c[key] === drop) c[key] = keep;
  for (const k of f.cons) for (const key of ['p', 'q']) if (k[key] === drop) k[key] = keep;
  delete f.pts[drop];
  f.curves = f.curves.filter(c => !(c.t === 'line' && c.a === c.b));
  f.cons = f.cons.filter(k => !(k.p !== undefined && k.p === k.q) && !(k.t === 'mid' && f.curves.find(c => c.id === k.c && (c.a === k.p || c.b === k.p))));
}

/* ---- disegno di quote e simboli (coordinate dello schizzo) ---- */
const ptOf = (f, id) => id === 'O' ? [0, 0] : f.pts[id];
function skCenter(f) { const b = bbOf(Object.values(f.pts).concat([[0, 0]])); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(b[2] - b[0], b[3] - b[1], 10)]; }
function curveMid(f, c) {
  if (c.t === 'line') { const a = f.pts[c.a], b = f.pts[c.b]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
  if (c.t === 'circle') { const o = f.pts[c.o]; return [o[0] - c.r * 0.7071, o[1] + c.r * 0.7071]; }
  const g = arcGeo(f, c); if (!g) return f.pts[c.a]; const t = g.a0 + g.th / 2; return [g.c[0] + g.r * Math.cos(t), g.c[1] + g.r * Math.sin(t)];
}
/* quota tra due punti allineata (len, dist) con linee di richiamo; off = distanza dal tratto, verso l'esterno dello schizzo */
function alignedDim(a, b, ctr, off) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-9; let n = [-dy / l, dx / l];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((m[0] - ctr[0]) * n[0] + (m[1] - ctr[1]) * n[1] < 0) n = [-n[0], -n[1]];
  const A = [a[0] + n[0] * off, a[1] + n[1] * off], B = [b[0] + n[0] * off, b[1] + n[1] * off];
  return { at: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], segs: [[a, A], [b, B], [A, B]], dir: n };
}
function dimGeom(f, k) {
  const C = id => f.curves.find(c => c.id === id), [cx, cy, size] = skCenter(f), ctr = [cx, cy], off = k.lo ?? Math.max(1.5, size * 0.08);
  if (k.t === 'len') { const c = C(k.c); return c && alignedDim(f.pts[c.a], f.pts[c.b], ctr, off); }
  const p = k.p !== undefined && ptOf(f, k.p), q = k.q !== undefined && ptOf(f, k.q);
  if (k.t === 'dist') return p && q && alignedDim(p, q, ctr, off);
  if (k.t === 'hdist' || k.t === 'vdist') {
    if (!p || !q) return null; const i = k.t === 'hdist' ? 1 : 0, j = 1 - i;
    const top = (p[i] + q[i]) / 2 >= ctr[i], lev = top ? Math.max(p[i], q[i]) + off : Math.min(p[i], q[i]) - off;
    const P2 = (x, y) => i === 1 ? [x, y] : [y, x];
    const A = P2(p[j], lev), B = P2(q[j], lev);
    return { at: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], segs: [[p, A], [q, B], [A, B]], dir: P2(0, top ? 1 : -1) };
  }
  if (k.t === 'rad') {
    const c = C(k.c); if (!c) return null; const o = f.pts[c.o], r = curveMeasure(f, c);
    let t = -Math.PI / 4; if (c.t === 'arc') { const g = arcGeo(f, c); if (g) t = g.a0 + g.th / 2; }
    const d = [Math.cos(t), Math.sin(t)], E = [o[0] + d[0] * r, o[1] + d[1] * r];
    if (k.dia && c.t === 'circle') { const S0 = [o[0] - d[0] * r, o[1] - d[1] * r]; return { at: [o[0] + d[0] * r * 0.55, o[1] + d[1] * r * 0.55], segs: [[S0, E]] }; }
    return { at: [o[0] + d[0] * r * 0.55, o[1] + d[1] * r * 0.55], segs: [[o, E]] };
  }
  if (k.t === 'pld') { const c = C(k.c); if (!c || !p) return null; const a = f.pts[c.a], b = f.pts[c.b], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-12, t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, F = [a[0] + dx * t, a[1] + dy * t]; return { at: [(p[0] + F[0]) / 2, (p[1] + F[1]) / 2], segs: [[p, F]] }; }
  if (k.t === 'ang') {
    const c = C(k.c), d = C(k.d); if (!c || !d) return null;
    const a1 = f.pts[c.a], b1 = f.pts[c.b], a2 = f.pts[d.a], b2 = f.pts[d.b];
    const r1 = [b1[0] - a1[0], b1[1] - a1[1]], r2 = [b2[0] - a2[0], b2[1] - a2[1]], den = r1[0] * r2[1] - r1[1] * r2[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((a2[0] - a1[0]) * r2[1] - (a2[1] - a1[1]) * r2[0]) / den, I = [a1[0] + r1[0] * t, a1[1] + r1[1] * t];
    const toward = (a, b) => { const m = [(a[0] + b[0]) / 2 - I[0], (a[1] + b[1]) / 2 - I[1]], l = Math.hypot(...m); if (l > 1e-9) return [m[0] / l, m[1] / l]; const v = [b[0] - a[0], b[1] - a[1]], lv = Math.hypot(...v); return [v[0] / lv, v[1] / lv]; };
    const u1 = toward(a1, b1), u2 = toward(a2, b2), R = Math.max(2, Math.min(Math.hypot(...r1), Math.hypot(...r2)) * 0.35);
    let t0 = Math.atan2(u1[1], u1[0]), t1 = Math.atan2(u2[1], u2[0]), dt = ((t1 - t0) % TAU + TAU) % TAU; if (dt > Math.PI) { [t0, t1] = [t1, t0]; dt = TAU - dt; }
    const segs = [], N = 16; let prev = [I[0] + R * Math.cos(t0), I[1] + R * Math.sin(t0)];
    for (let i = 1; i <= N; i++) { const a = t0 + dt * i / N, cur = [I[0] + R * Math.cos(a), I[1] + R * Math.sin(a)]; segs.push([prev, cur]); prev = cur; }
    const am = t0 + dt / 2; return { at: [I[0] + R * 1.3 * Math.cos(am), I[1] + R * 1.3 * Math.sin(am)], segs };
  }
  return null;
}
function dimText(f, k) {
  if (k.t === 'rad') return k.dia ? '⌀' + fmt(2 * k.v) : 'R' + fmt(k.v);
  if (k.t === 'ang') return fmt(k.v) + '°';
  return fmt(k.v);
}
/* verso l'interno dello schizzo dal punto medio di una curva (lì vanno i simboli; le quote stanno fuori) */
function inward(f, c) {
  const m = curveMid(f, c), [cx, cy] = skCenter(f);
  if (c.t !== 'line') { const o = f.pts[c.o], v = [o[0] - m[0], o[1] - m[1]], l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l]; }
  const a = f.pts[c.a], b = f.pts[c.b], l = dist2(a, b) || 1; let n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  if ((cx - m[0]) * n[0] + (cy - m[1]) * n[1] < 0) n = [-n[0], -n[1]]; return n;
}
/* simboli dei vincoli geometrici: [{id, at, txt}] (uno per curva o punto coinvolto) */
function conGlyphs(f) {
  const out = [], C = id => f.curves.find(c => c.id === id);
  for (const k of f.cons) {
    if (isDim(k) || !CDEF[k.t]) continue; const txt = CDEF[k.t][1];
    if (k.c !== undefined && !['on', 'mid', 'pld'].includes(k.t)) { for (const id of [k.c, k.d]) { const c = id !== undefined && C(id); if (c) out.push({ id: k.id, at: curveMid(f, c), txt, dir: inward(f, c) }); } }
    else if (k.p !== undefined) { const p = ptOf(f, k.p); if (p) out.push({ id: k.id, at: p, txt, pt: true }); }
  }
  return out;
}
