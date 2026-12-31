/* file generato da tools/build-v2.py: modificare v2/src/*.js */
/* Forma3D 2 – modellazione a cronologia: schizzi → profili → estrusioni, tutto ricalcolato con Manifold.
   File unito da tools/build-v2.py (v2/src/*.js in ordine) in v2/app.js e forma3d2-standalone.html. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
window.__f3ok = true;

/* ============ utilità ============ */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r6 = v => Math.round(v * 1e6) / 1e6 + 0;   // + 0: niente «-0»
const fmt = v => (Math.round(v * 100) / 100).toLocaleString('it-IT', { maximumFractionDigits: 2 });
const num = s => { const v = parseFloat(String(s ?? '').trim().replace(',', '.')); return isFinite(v) ? v : NaN; };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const A3 = a => new THREE.Vector3(a[0], a[1], a[2]);
const nid = p => p + Math.random().toString(36).slice(2, 8);
const TAU = Math.PI * 2, D2R = Math.PI / 180;
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }

/* ============ Manifold ============ */
let MF = null;
/* la pagina pubblicata incorpora il WASM (window.__F3WASM, base64): su claude.ai il fetch dalla CDN è vietato */
const mfOpts = () => { const b = window.__F3WASM; if (!b) return undefined; const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return { wasmBinary: u }; };
/* ogni oggetto WASM creato passa da own(): gcManifold() libera quelli che nessuno stato in cache usa più */
const LIVE = new Set();
const own = m => { LIVE.add(m); return m; };

/* ============ documento ============
   DOC.feats = cronologia dei passi (sketch, extrude, move, bool, del); DOC.props = nome/colore dei corpi; DOC.hid = elementi nascosti */
const COLORS = ['#c5cbd3', '#f97316', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ef4444', '#3a3f47'];
const blankDoc = () => ({ v: 2, name: 'Progetto senza nome', feats: [], props: {}, hid: {} });
let DOC = blankDoc();
const UNDO = [], REDO = [];
const snapDoc = () => JSON.stringify(DOC);
function pushUndo() { UNDO.push(snapDoc()); if (UNDO.length > 120) UNDO.shift(); REDO.length = 0; }
function commit(fn) { pushUndo(); fn(); changed(); }
const feat = id => DOC.feats.find(f => f.id === id);
const LABEL = { sketch: 'Schizzo', extrude: 'Estrusione', move: 'Spostamento', bool: 'Booleana', del: 'Eliminazione', fillet: 'Raccordo', chamfer: 'Smusso', shell: 'Guscio', revolve: 'Rivoluzione', mirror: 'Specchio', pattern: 'Serie', split: 'Divisione', sweep: 'Sweep', loft: 'Loft', mesh: 'Importa' };
function nextName(type) { const base = LABEL[type] || type; let n = DOC.feats.filter(f => f.type === type).length + 1; while (DOC.feats.some(f => f.name === base + ' ' + n)) n++; return base + ' ' + n; }
function bodyProps(id) {
  if (DOC.props[id]) return DOC.props[id];
  /* copie di specchio, serie e divisione: «<passo>.<origine>.<etichetta>» → nome e colore dell'originale */
  const p = String(id).split('.');
  if (p.length >= 3) { const o = bodyProps(p.slice(1, -1).join('.')), t = p[p.length - 1]; return { name: o.name + (t === 'm' ? ' specchiato' : t === 's' ? ' parte 2' : ' (' + (+t + 1) + ')'), color: o.color }; }
  return { name: 'Corpo', color: COLORS[0] };
}
function newBodyProps(id) {
  let n = Object.keys(DOC.props).length + 1; const names = new Set(Object.values(DOC.props).map(p => p.name));
  while (names.has('Corpo ' + n)) n++;
  DOC.props[id] = { name: 'Corpo ' + n, color: COLORS[0] };
}

/* ============ schizzo: curve, aree chiuse automatiche, vincoli ============
   Schizzo = { id, type:'sketch', name, plane:{o,u,v,n}, attach?:{body,n,pt}, pts:{pid:[x,y]}, curves:[…], cons:[…] }
   curve: {id,t:'line',a,b} | {id,t:'circle',o,r} | {id,t:'arc',o,a,b} (centro o, antiorario da a a b)
   vincoli e quote: vedi 2b-cons.js. arcInfo/bulge3 servono solo a disegnare l'arco per 3 punti e a convertire i vecchi archi. */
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
/* arco per 3 clic (inizio, fine, punto di passaggio) → centro e verso antiorario */
function arcFrom3(a, b, p) {
  const k = bulge3(a, b, p), g = arcInfo(a, b, k); if (!g) return null;
  return { o: g.c, a: k > 0 ? a : b, b: k > 0 ? b : a, r: g.r, swap: k < 0 };
}
function arcGeo(sk, c) {
  const o = sk.pts[c.o], a = sk.pts[c.a], b = sk.pts[c.b]; if (!o || !a || !b) return null;
  const r = Math.hypot(a[0] - o[0], a[1] - o[1]); if (r < 1e-9) return null;
  const a0 = Math.atan2(a[1] - o[1], a[0] - o[0]); let th = ((Math.atan2(b[1] - o[1], b[0] - o[0]) - a0) % TAU + TAU) % TAU; if (th < 1e-9) th = TAU;
  return { c: o, r, a0, th };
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
    const a = P(c.a), b = P(c.b); if (!a || !b) return null; const g = arcGeo(sk, c); if (!g) return [a, b];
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

/* misura attuale di una curva (lunghezza, raggio) */
function curveMeasure(sk, c) {
  if (c.t === 'line') { const a = sk.pts[c.a], b = sk.pts[c.b]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  if (c.t === 'circle') return c.r;
  if (c.t === 'arc') { const g = arcGeo(sk, c); return g ? g.r : 0; }
  return 0;
}
function skRemoveCurves(sk, ids) {
  const del = new Set(ids); sk.curves = sk.curves.filter(c => !del.has(c.id));
  const used = new Set(); for (const c of sk.curves) for (const k of ['a', 'b', 'o']) if (c[k]) used.add(c[k]);
  for (const p in sk.pts) if (!used.has(p)) delete sk.pts[p];
  sk.cons = sk.cons.filter(k => !del.has(k.c) && !del.has(k.d) && [k.p, k.q].every(p => p === undefined || p === 'O' || sk.pts[p]));
}
const curvesOfPoint = (sk, pid) => sk.curves.filter(c => c.a === pid || c.b === pid || c.o === pid);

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

/* ============ scena ============ */
const vp = $('#vp');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x15171b);
vp.prepend(renderer.domElement);
const canvas = renderer.domElement;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 20000);
camera.up.set(0, 0, 1); camera.position.set(120, -170, 120);
const orbit = new OrbitControls(camera, canvas);
orbit.target.set(0, 0, 0); orbit.enableDamping = true; orbit.dampingFactor = 0.14; orbit.screenSpacePanning = true;
orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
let dirty = true; const invalidate = () => { dirty = true; };
orbit.addEventListener('change', invalidate);
scene.add(new THREE.HemisphereLight(0xffffff, 0x50555e, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(80, -120, 200); scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.45); fill.position.set(-120, 100, -40); scene.add(fill);

const BED = store.get('f3v2bed', { x: 220, y: 220 });
const bedGroup = new THREE.Group(); scene.add(bedGroup);
{
  const { x, y } = BED, a = [], b = [];
  for (let i = -x / 2; i <= x / 2 + 1e-6; i += 10) (Math.abs(i % 50) < 1e-6 ? b : a).push(i, -y / 2, 0, i, y / 2, 0);
  for (let j = -y / 2; j <= y / 2 + 1e-6; j += 10) (Math.abs(j % 50) < 1e-6 ? b : a).push(-x / 2, j, 0, x / 2, j, 0);
  const mk = (arr, op) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x8b95a3, transparent: true, opacity: op, depthWrite: false })); };
  bedGroup.add(mk(a, 0.13), mk(b, 0.3));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(x, y), new THREE.MeshBasicMaterial({ color: 0x2a2f37, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  plate.position.z = -0.02; plate.renderOrder = -1; bedGroup.add(plate);
  const ax = (c, to) => { const g = new THREE.BufferGeometry().setFromPoints([V3(0, 0, 0.02), to]); return new THREE.Line(g, new THREE.LineBasicMaterial({ color: c })); };
  bedGroup.add(ax(0xef4444, V3(20, 0, 0.02)), ax(0x22c55e, V3(0, 20, 0.02)), ax(0x3b82f6, V3(0, 0, 20)));
}
const LM = (color, w, extra = {}) => new LineMaterial({ color, linewidth: w, ...extra });
const MAT = {
  edge: LM(0x101215, 1.3), edgeSel: LM(0x4f8cff, 2.2),
  sk: LM(0x9ec2ff, 1.6), skSel: LM(0x4f8cff, 3), skHov: LM(0xd7e6ff, 2.4), skDraw: LM(0xffffff, 1.8, { depthTest: false }),
  skDim: LM(0xf5b342, 1.2, { depthTest: false }), skOk: LM(0x4ade80, 1.8),
  edgePick: LM(0x4f8cff, 4, { depthTest: false }), axis: LM(0xf5b342, 2.4, { depthTest: false, dashed: true, dashSize: 2, gapSize: 1.2 }), edgeHov: LM(0x93c5fd, 3.4, { depthTest: false }),
  face: new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  faceHov: new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  reg: new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  regHov: new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  regIdle: new THREE.MeshBasicMaterial({ color: 0x9ec2ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  preview: new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.25, depthWrite: false })
};
const lineMats = Object.values(MAT).filter(m => m.isLineMaterial);
function segLines(arr, mat) { const g = new LineSegmentsGeometry(); g.setPositions(arr); const l = new LineSegments2(g, mat); l.computeLineDistances(); return l; }
function clearGroup(g) { g.traverse(o => { if (o !== g && o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); }); g.clear(); }

const bodyGroup = new THREE.Group(), skGroup = new THREE.Group(), hlGroup = new THREE.Group(), drawGroup = new THREE.Group();
scene.add(bodyGroup, skGroup, hlGroup, drawGroup);
const bodyMat = new Map();
function matFor(color) {
  let m = bodyMat.get(color);
  if (!m) bodyMat.set(color, m = new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  return m;
}
/* VIEW.bodies: id → { man, mesh, edges } (le mesh si rifanno solo se cambia il Manifold) */
const VIEW = { bodies: new Map() };
function syncBodies() {
  const st = MOD.st || emptySt(), seen = new Set();
  for (const [id, man] of st.bodies) {
    seen.add(id); let v = VIEW.bodies.get(id);
    if (!v || v.man !== man) {
      if (v) { bodyGroup.remove(v.mesh, v.edges); v.edges.geometry.dispose(); v.mesh.geometry.dispose(); }
      const mi = meshInfo(man);
      const mesh = new THREE.Mesh(mi.geo, matFor(bodyProps(id).color)); mesh.userData = { body: id }; mesh.geometry.userData.keep = true;
      const edges = segLines(mi.edges, MAT.edge); edges.userData = { body: id };
      v = { man, mesh, edges, mi }; VIEW.bodies.set(id, v); bodyGroup.add(mesh, edges);
    }
    v.mesh.material = matFor(bodyProps(id).color);
    const vis = !DOC.hid[id]; v.mesh.visible = v.edges.visible = vis;
    v.mesh.matrix.identity(); v.edges.matrix.identity(); v.mesh.matrixAutoUpdate = v.edges.matrixAutoUpdate = false;
    v.mesh.matrixWorldNeedsUpdate = v.edges.matrixWorldNeedsUpdate = true;
  }
  for (const [id, v] of VIEW.bodies) if (!seen.has(id)) { bodyGroup.remove(v.mesh, v.edges); v.edges.geometry.dispose(); v.mesh.geometry.dispose(); VIEW.bodies.delete(id); }
}
const visibleBodies = () => [...VIEW.bodies].filter(([id]) => !DOC.hid[id]);

/* schizzi visibili: [{ f, P, ev }] */
function visibleSketches() {
  const st = MOD.st || emptySt(), out = [];
  for (const [id, s] of st.sk) { const f = feat(id); if (!f || (DOC.hid[id] && S.cur !== id)) continue; out.push({ f, P: s.P, ev: evalSketch(f) }); }
  return out;
}
const skPlaneOf = id => MOD.st?.sk.get(id)?.P || feat(id)?.plane;
function polyLineArr(P, poly, off = 0.02, closed = false) {
  const n = A3(P.n).multiplyScalar(off), out = [];
  const W = p => toW(P, p[0], p[1]).add(n);
  for (let i = 0; i + 1 < poly.length; i++) { const a = W(poly[i]), b = W(poly[i + 1]); out.push(a.x, a.y, a.z, b.x, b.y, b.z); }
  if (closed && poly.length > 2) { const a = W(poly[poly.length - 1]), b = W(poly[0]); out.push(a.x, a.y, a.z, b.x, b.y, b.z); }
  return out;
}
function regionMesh(P, r, mat) {
  const sh = new THREE.Shape(r.outer.map(p => new THREE.Vector2(p[0], p[1])));
  for (const h of r.holes) sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1]))));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat);
  m.matrixAutoUpdate = false; m.matrix.copy(planeMat(P)).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.012)); m.renderOrder = 2; return m;
}
function syncSketches() {
  clearGroup(skGroup);
  for (const { f, P, ev } of visibleSketches()) {
    const selC = new Set(S.sel.filter(s => s.k === 'crv' && s.sk === f.id).map(s => s.c));
    const hovC = S.hover?.k === 'crv' && S.hover.sk === f.id ? S.hover.c : null;
    const groups = { n: [], s: [], h: [], ok: [] }, cur = S.cur === f.id, di = cur && f.curves.length ? dofInfo(f) : null;
    for (const { id, p } of ev.polys) (selC.has(id) ? groups.s : id === hovC ? groups.h : di?.detC.has(id) ? groups.ok : groups.n).push(...polyLineArr(P, p));
    if (groups.n.length) skGroup.add(segLines(groups.n, MAT.sk));
    if (groups.ok.length) skGroup.add(segLines(groups.ok, MAT.skOk));
    if (groups.h.length) skGroup.add(segLines(groups.h, MAT.skHov));
    if (groups.s.length) skGroup.add(segLines(groups.s, MAT.skSel));
    /* aree: leggera tinta per farle riconoscere, blu se scelte */
    const sel = S.sel.filter(s => s.k === 'reg' && s.sk === f.id).map(s => findRegion(ev, s.pt));
    const hov = S.hover?.k === 'reg' && S.hover.sk === f.id ? findRegion(ev, S.hover.pt) : null;
    for (const r of ev.regions) skGroup.add(regionMesh(P, r, sel.includes(r) ? MAT.reg : r === hov ? MAT.regHov : MAT.regIdle));
    /* punti: solo per lo schizzo su cui si lavora */
    if (S.cur === f.id) {
      const arr = [], arrOk = []; for (const pid in f.pts) { const w = toW(P, ...f.pts[pid]).addScaledVector(A3(P.n), 0.03); (di?.detP.has(pid) ? arrOk : arr).push(w.x, w.y, w.z); }
      const selP = S.sel.filter(s => s.k === 'pt' && s.sk === f.id).map(s => s.p);
      for (const [a, col] of [[arr, 0xe8f0ff], [arrOk, 0x4ade80]]) {
        if (!a.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
        const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: col, size: 7, sizeAttenuation: false, depthTest: false })); pts.renderOrder = 5; skGroup.add(pts);
      }
      /* origine dello schizzo e linee delle quote */
      { const o = toW(P, 0, 0), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.toArray(), 3)); const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xf5b342, size: 6, sizeAttenuation: false, depthTest: false })); m.renderOrder = 5; skGroup.add(m); }
      const dl = []; for (const k of f.cons) if (isDim(k)) { const G = dimGeom(f, k); if (G) for (const [a, b] of G.segs) dl.push(...polyLineArr(P, [a, b], 0.04)); }
      if (dl.length) { const l = segLines(dl, MAT.skDim); l.renderOrder = 7; skGroup.add(l); }
      if (selP.length) { const a2 = selP.flatMap(p => f.pts[p] ? toW(P, ...f.pts[p]).toArray() : []); const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(a2, 3)); const sp = new THREE.Points(g2, new THREE.PointsMaterial({ color: 0x4f8cff, size: 11, sizeAttenuation: false, depthTest: false })); sp.renderOrder = 6; skGroup.add(sp); }
    }
  }
}
/* evidenziazioni: facce scelte / sotto il mouse, corpi scelti */
function faceMesh(id, g, mat) {
  const v = VIEW.bodies.get(id); if (!v) return null; const mi = v.mi, G = mi.groups[g]; if (!G) return null;
  const arr = new Float32Array(G.tris.length * 9);
  G.tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { const p = mi.tv[t * 3 + k] * 3; arr[i * 9 + k * 3] = mi.pos[p]; arr[i * 9 + k * 3 + 1] = mi.pos[p + 1]; arr[i * 9 + k * 3 + 2] = mi.pos[p + 2]; } });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 3; return m;
}
const faceGroupOf = it => { const v = VIEW.bodies.get(it.b); return v ? findFace(v.mi, it.n, it.pt) : -1; };
/* spigolo scelto → catena del corpo com'è ora (-1 se non c'è più) */
const edgeChainOf = it => { const v = VIEW.bodies.get(it.b); const h = v && findEdge(v.mi, it); return h ? h.ci : -1; };
function edgeLine(it, mat) {
  const v = VIEW.bodies.get(it.b), ci = edgeChainOf(it), ch = v && ci >= 0 && edgeChains(v.mi)[ci]; if (!ch) return null;
  const arr = []; for (let i = 0; i + 1 < ch.P.length; i++) arr.push(...ch.P[i].toArray(), ...ch.P[i + 1].toArray());
  const l = segLines(arr, mat); l.renderOrder = 6; return l;
}
function syncHighlight() {
  clearGroup(hlGroup);
  for (const it of S.sel) {
    if (it.k === 'face') { const g = faceGroupOf(it); const m = g >= 0 && faceMesh(it.b, g, MAT.face); if (m) hlGroup.add(m); }
    if (it.k === 'edge') { const l = edgeLine(it, MAT.edgePick); if (l) hlGroup.add(l); }
    if (it.k === 'body') { const v = VIEW.bodies.get(it.b); if (v && !DOC.hid[it.b]) { const e = segLines(v.mi.edges, MAT.edgeSel); e.renderOrder = 4; hlGroup.add(e); const m = new THREE.Mesh(v.mi.geo, MAT.faceHov); m.renderOrder = 3; hlGroup.add(m); } }
  }
  const h = S.hover;
  if (h?.k === 'face' && !S.sel.some(s => s.k === 'face' && s.b === h.b && faceGroupOf(s) === h.g)) { const m = faceMesh(h.b, h.g, MAT.faceHov); if (m) hlGroup.add(m); }
  if (h?.k === 'edge') { const l = edgeLine(h, MAT.edgeHov); if (l) hlGroup.add(l); }
  /* spigoli e facce del passo in modifica (raccordo, guscio) */
  const fa = S.active && feat(S.active);
  if (fa?.type === 'fillet') for (const e of fa.edges) { const l = edgeLine(e, MAT.edgePick); if (l) hlGroup.add(l); }
  if (fa?.type === 'sweep') {
    const st = stateBefore(fa); let p = null; try { p = sweepPath(st, fa); } catch {}
    if (p) { const arr = []; const W = p.closed ? [...p.W, p.W[0]] : p.W; for (let i = 0; i + 1 < W.length; i++) arr.push(...W[i].toArray(), ...W[i + 1].toArray()); const l = segLines(arr, MAT.edgePick); l.renderOrder = 7; hlGroup.add(l); }
  }
  if (fa?.type === 'loft') for (const s of fa.secs) {
    const sk = feat(s.sk), P = skPlaneOf(s.sk), r = sk && P && findRegion(evalSketch(sk), s.pt); if (!r) continue;
    const arr = []; r.outer.forEach((p, i) => { const q = r.outer[(i + 1) % r.outer.length]; arr.push(...toW(P, ...p).toArray(), ...toW(P, ...q).toArray()); });
    const l = segLines(arr, MAT.edgePick); l.renderOrder = 7; hlGroup.add(l);
  }
  if (fa?.type === 'revolve') { const P = skPlaneOf(fa.src.sk), ax = P && revolveAxis(fa); if (ax) {
    let a = -1, b = 1; const sk = feat(fa.src.sk);
    if (fa.axis.c) { const c = sk.curves.find(x => x.id === fa.axis.c); const pa = sk.pts[c.a], pb = sk.pts[c.b], t = p => (p[0] - ax.A[0]) * ax.D[0] + (p[1] - ax.A[1]) * ax.D[1]; a = Math.min(t(pa), t(pb)); b = Math.max(t(pa), t(pb)); }
    else for (const p of Object.values(sk.pts)) { const t = (p[0] - ax.A[0]) * ax.D[0] + (p[1] - ax.A[1]) * ax.D[1]; a = Math.min(a, t); b = Math.max(b, t); }
    const W = t => toW(P, ax.A[0] + ax.D[0] * t, ax.A[1] + ax.D[1] * t), l = segLines([...W(a - 2).toArray(), ...W(b + 2).toArray()], MAT.axis); l.renderOrder = 7; hlGroup.add(l);
  } }
  if (h?.k === 'body') { const v = VIEW.bodies.get(h.b); if (v) { const m = new THREE.Mesh(v.mi.geo, MAT.faceHov); m.renderOrder = 3; hlGroup.add(m); } }
  invalidate();
}
function syncScene() { syncBodies(); syncSketches(); syncHighlight(); invalidate(); }

/* ============ cosa c'è sotto il mouse ============ */
const ray = new THREE.Raycaster();
function setRay(e) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera); return ray; }
/* mm per pixel alla distanza t dalla camera */
const pxAt = t => 2 * t * Math.tan(camera.fov * D2R / 2) / canvas.clientHeight;
function rayPlane(P) { const n = A3(P.n), dn = ray.ray.direction.dot(n); if (Math.abs(dn) < 1e-9) return null; const t = A3(P.o).sub(ray.ray.origin).dot(n) / dn; if (t < 0) return null; return { t, w: ray.ray.at(t, V3()) }; }
function distSeg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); }
function hitBody(e) {
  setRay(e); const list = visibleBodies().map(([, v]) => v.mesh);
  const h = ray.intersectObjects(list, false)[0]; if (!h) return null;
  const id = h.object.userData.body, v = VIEW.bodies.get(id), g = v.mi.triG[h.faceIndex];
  return { k: 'face', b: id, g, n: v.mi.groups[g].n.slice(), pt: h.point.toArray().map(r6), dist: h.distance, planar: v.mi.groups[g].planar };
}
/* opts.sketchOnly, opts.only (id schizzo) */
function pickAt(e, opts = {}) {
  const body = opts.sketchOnly ? null : hitBody(e); setRay(e);
  let best = null;
  for (const { f, P, ev } of visibleSketches()) {
    if (opts.only && f.id !== opts.only) continue;
    const hp = rayPlane(P); if (!hp) continue; if (body && hp.t > body.dist + 0.05) continue;
    const q = toL(P, hp.w), tol = pxAt(hp.t);
    let cand = null;
    if (S.cur === f.id || opts.points) { for (const pid in f.pts) { const d = Math.hypot(f.pts[pid][0] - q[0], f.pts[pid][1] - q[1]); if (d < 8 * tol && (!cand || d < cand.d)) cand = { k: 'pt', sk: f.id, p: pid, d }; } }
    if (!cand) for (const { id, p } of ev.polys) for (let i = 0; i + 1 < p.length; i++) { const d = distSeg(q, p[i], p[i + 1]); if (d < 6 * tol && (!cand || d < cand.d)) cand = { k: 'crv', sk: f.id, c: id, d }; }
    if (!cand) { const r = findRegion(ev, q); if (r) cand = { k: 'reg', sk: f.id, pt: r.pt, q, area: r.area }; }
    if (cand) { cand.t = hp.t; if (!best || cand.t < best.t - 1e-3 || (Math.abs(cand.t - best.t) < 1e-3 && (best.k === 'reg' && cand.k !== 'reg' || (cand.area ?? 0) < (best.area ?? Infinity)))) best = cand; }
  }
  if (!best && body && !opts.noEdge) {
    const v = VIEW.bodies.get(body.b), e = edgeNear(v.mi, V3(...body.pt), 6 * pxAt(body.dist));
    if (e) return { k: 'edge', b: body.b, ...e, dist: body.dist };
  }
  return best || body;
}
const sameItem = (a, b) => a && b && a.k === b.k && (a.k === 'reg' ? a.sk === b.sk && findRegion(evalSketch(feat(a.sk)), a.pt) === findRegion(evalSketch(feat(b.sk)), b.pt)
  : a.k === 'crv' ? a.sk === b.sk && a.c === b.c : a.k === 'pt' ? a.sk === b.sk && a.p === b.p : a.k === 'body' ? a.b === b.b
  : a.k === 'face' ? a.b === b.b && (a.g ?? faceGroupOf(a)) === (b.g ?? faceGroupOf(b))
  : a.k === 'edge' ? a.b === b.b && edgeChainOf(a) === edgeChainOf(b) : false);

function resize() { const w = vp.clientWidth, h = vp.clientHeight; renderer.setSize(w, h, false); for (const m of lineMats) m.resolution.set(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); invalidate(); }
addEventListener('resize', resize);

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

/* ============ Fase 3: pannelli e scelte delle nuove operazioni ============
   Ogni operazione nasce dalla selezione (spigoli, facce, profili, corpi), diventa il passo attivo S.active
   e si modifica dal pannello; alcuni clic nella vista sono intercettati da activePick (asse, facce, piano). */
const EDITABLE = new Set(['extrude', 'fillet', 'shell', 'revolve', 'mirror', 'pattern', 'split', 'sweep', 'loft']);
const reOp = f => { if (TOOLFN[f.type]) { resolveOp(f); opChanged(f); } };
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
  commit(() => { DOC.feats.push(f); reOp(f); });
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
  if (a === 'sweep' || a === 'loft') {
    const regs = S.sel.filter(s => s.k === 'reg'); if (!regs.length) return;
    if (a === 'sweep') { startFeat({ id: nid('w'), type: 'sweep', name: nextName('sweep'), src: { k: 'prof', sk: regs[0].sk, pts: [regs[0].pt.map(r6)] }, path: null, op: 'new', targets: [] }); toast('Clicca le linee del percorso (in un altro schizzo)'); }
    else { startFeat({ id: nid('l'), type: 'loft', name: nextName('loft'), secs: regs.map(s => ({ sk: s.sk, pt: s.pt.map(r6) })).slice(0, 1), op: 'new', targets: [] }); toast('Clicca i profili degli altri schizzi, nell\'ordine'); }
    return;
  }
  if (a === 'mirror' || a === 'pattern' || a === 'split') {
    const ids = selBodies(); if (!ids.length) return; const bb = featBox(ids), sz = bb.getSize(V3());
    if (a === 'mirror') startFeat({ id: nid('m'), type: 'mirror', name: nextName('mirror'), bodies: ids, plane: planeDefault('mirror', ids, 'x'), join: false });
    if (a === 'pattern') startFeat({ id: nid('a'), type: 'pattern', name: nextName('pattern'), bodies: ids, kind: 'lin', ax: 'x', n: 3, d: r6(Math.ceil(sz.x + 5)), ang: 360, c: [0, 0, 0], join: false });
    if (a === 'split') startFeat({ id: nid('v'), type: 'split', name: nextName('split'), body: ids[0], plane: planeDefault('split', ids, 'z') });
    return;
  }
  if (!f) return;
  const ed = fn => commit(() => { fn(); reOp(f); });
  if (a === 'fk-f' || a === 'fk-c') ed(() => { f.k = a.slice(3); });
  if (a.startsWith('pax-')) { const ax = a.slice(4), ids = f.bodies || [f.body]; ed(() => { f.plane = planeDefault(f.type, ids, ax, f); }); }
  if (a === 'pj-0' || a === 'pj-1') ed(() => { f.join = a === 'pj-1'; });
  if (a === 'pk-lin' || a === 'pk-circ') ed(() => { f.kind = a.slice(3); if (f.kind === 'circ' && f.ax === 'x') f.ax = 'z'; });
  if (a.startsWith('pdir-')) ed(() => { f.ax = a.slice(5); });
  if (a === 'pc-bb') { const c = featBox(f.bodies, f).getCenter(V3()); ed(() => { f.c = c.toArray().map(r6); }); }
  if (a === 'rax-u' || a === 'rax-v') ed(() => { f.axis = { k: a.slice(4) }; });
  if (a === 'shclr') ed(() => { f.open = []; });
  if (a === 'swclr') ed(() => { f.path = null; });
  if (a.startsWith('lsdel-')) { const i = +a.slice(6); ed(() => { f.secs = f.secs.filter((_, j) => j !== i); }); }
  if (a.startsWith('lsup-')) { const i = +a.slice(5); if (i > 0) ed(() => { const s = f.secs.slice(); [s[i - 1], s[i]] = [s[i], s[i - 1]]; f.secs = s; }); }
}
function featField(k, val) {
  const f = feat(S.active), v = evalExpr(val); if (!f || !isFinite(v)) return false;
  const ed = fn => { commit(() => { fn(); reOp(f); }); if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true; };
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
    commit(() => { f.axis = { c: c.id }; reOp(f); }); if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true;
  }
  if (f.type === 'sweep' && it.k === 'crv') {
    if (it.sk === f.src.sk) { toast('Il percorso va disegnato in un altro schizzo'); return true; }
    commit(() => { const p = f.path?.sk === it.sk ? f.path.curves.slice() : []; const i = p.indexOf(it.c); if (i >= 0) p.splice(i, 1); else p.push(it.c); f.path = p.length ? { sk: it.sk, curves: p } : null; reOp(f); });
    if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true;
  }
  if (f.type === 'loft' && it.k === 'reg') {
    const ev = evalSketch(feat(it.sk)), r = findRegion(ev, it.pt), i = f.secs.findIndex(s => s.sk === it.sk && findRegion(evalSketch(feat(s.sk)), s.pt) === r);
    commit(() => { f.secs = f.secs.slice(); if (i >= 0) f.secs.splice(i, 1); else if (f.secs.some(s => s.sk === it.sk)) f.secs[f.secs.findIndex(s => s.sk === it.sk)] = { sk: it.sk, pt: it.pt.map(r6) }; else f.secs = loftInsert(f.secs, { sk: it.sk, pt: it.pt.map(r6) }); reOp(f); });
    if (MOD.errs[f.id]) toast(MOD.errs[f.id]); return true;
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
/* nuovo profilo del loft dove allunga meno il cammino tra i centri */
function loftInsert(secs, s) {
  const c = x => { const P = skPlaneOf(x.sk); return P ? toW(P, ...x.pt) : V3(); }, C = secs.map(c), q = c(s);
  let best = secs.length, bl = Infinity;
  for (let i = 0; i <= secs.length; i++) { const L = [...C.slice(0, i), q, ...C.slice(i)]; let l = 0; for (let j = 1; j < L.length; j++) l += L[j].distanceTo(L[j - 1]); if (l <= bl + 1e-9) { bl = l; best = i; } }
  return [...secs.slice(0, best), s, ...secs.slice(best)];
}
/* sweep e loft: percorso e profili intermedi stanno dentro il solido, quindi gli schizzi hanno la precedenza */
function pickActive(e) {
  const f = S.active && feat(S.active);
  if (f && (f.type === 'sweep' || f.type === 'loft')) { const it = pickAt(e, { sketchOnly: true }); if (it && (it.k === 'crv' || it.k === 'reg')) return it; }
  return pickAt(e);
}
/* ---- pannelli ---- */
function featHead(f, sub) { const err = MOD.errs[f.id]; return `<h3>${esc(f.name)}</h3><p class="sub">${sub}${err ? ` · <span class="bad">${esc(err)}</span>` : ''}</p>`; }
const opSeg = f => `<h4>Operazione</h4><div class="seg ops">${btnOp('auto', 'Auto', !f.opUser)}${Object.entries(OPS).map(([k, l]) => btnOp(k, l, f.opUser && f.op === k, f.op === k)).join('')}</div>`;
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
      ` + opSeg(f) + featFoot();
  }
  if (f.type === 'sweep') {
    const ps = f.path && feat(f.path.sk), n = f.path?.curves.length || 0;
    return featHead(f, 'Profilo da ' + esc(feat(f.src.sk)?.name || 'schizzo')) + `<h4>Percorso</h4>
      <p class="hint">${n ? `${n} ${n === 1 ? 'linea' : 'linee'} di ${esc(ps?.name || 'schizzo')} (in blu). Clicca altre linee collegate per allungarlo, o una già scelta per toglierla.` : 'Clicca le linee del percorso: devono stare in un altro schizzo e formare una linea continua (rette, archi, cerchi).'}</p>
      ${n ? `<div class="row">${btn('swclr', 'Togli il percorso')}</div>` : ''}<p class="hint">Il profilo scorre lungo il percorso partendo dal capo più vicino; negli angoli vivi i tratti si uniscono a metà.</p>` + opSeg(f) + featFoot();
  }
  if (f.type === 'loft') {
    return featHead(f, f.secs.length + (f.secs.length === 1 ? ' profilo' : ' profili')) + `<h4>Profili, nell'ordine</h4>
      <div class="lsec">${f.secs.map((s, i) => `<div class="li"><span>${i + 1}. ${esc(feat(s.sk)?.name || '?')}</span>${i ? `<button class="eye" data-a="lsup-${i}" title="Sposta prima">↑</button>` : ''}<button class="eye" data-a="lsdel-${i}" title="Togli">×</button></div>`).join('')}</div>
      <p class="hint">Clicca i profili degli altri schizzi per aggiungerli (uno per schizzo). Con tre o più profili la forma passa morbida da uno all'altro. I fori dei profili non contano.</p>` + opSeg(f) + featFoot();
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

/* ============ Fase 4: mesh (STL), conversione dei progetti della versione 1 ============
   mesh {mid}: corpo da triangoli salvati a parte (MESH: mid → Float32Array di triangoli, 9 numeri ciascuno).
   Le mesh stanno nel browser in IndexedDB «forma3d2»/«mesh» (non nel documento in localStorage, troppo piccolo) e nel file
   .forma3d.json (base64). */
const MESH = new Map();
const MeshDB = (() => {
  let dbp = null;
  const db = () => dbp ||= new Promise((res, rej) => { try { const r = indexedDB.open('forma3d2', 1); r.onupgradeneeded = () => r.result.createObjectStore('mesh'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } });
  const tx = (rw, fn) => db().then(d => new Promise((res, rej) => { const t = d.transaction('mesh', rw ? 'readwrite' : 'readonly'), r = fn(t.objectStore('mesh')); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => rej(t.error); }));
  return { put: (mid, a) => tx(true, s => s.put(a, mid)).catch(() => {}), get: mid => tx(false, s => s.get(mid)).catch(() => null) };
})();
function addMesh(arr) { const mid = nid('m'); MESH.set(mid, arr); MeshDB.put(mid, arr); return mid; }
const meshMids = () => DOC.feats.filter(f => f.type === 'mesh').map(f => f.mid);
/* mesh del documento non ancora in memoria: le prende dal browser e ricalcola */
async function loadMeshes() {
  const miss = meshMids().filter(m => !MESH.has(m)); if (!miss.length) return;
  let got = 0; for (const mid of miss) { const a = await MeshDB.get(mid); if (a) { MESH.set(mid, a); got++; } }
  if (got && MF) { MOD.cache = []; changed(); }
}
/* corpo da triangoli sciolti: si saldano i vertici uguali (poi quelli vicini entro 1 µm) */
function meshManifold(arr) {
  const n = arr.length / 9, tv = new Uint32Array(n * 3); for (let i = 0; i < n * 3; i++) tv[i] = i;
  /* triangoli girati al contrario (volume negativo): si rigirano */
  const make = (V, T) => { let m = new MF.Mesh({ numProp: 3, vertProperties: V, triVerts: T }); m.merge(); let man = own(new MF.Manifold(m));
    if (man.volume() < 0) { const t2 = Uint32Array.from(T); for (let i = 0; i < t2.length; i += 3) { const x = t2[i + 1]; t2[i + 1] = t2[i + 2]; t2[i + 2] = x; } m = new MF.Mesh({ numProp: 3, vertProperties: V, triVerts: t2 }); m.merge(); man = own(new MF.Manifold(m)); }
    return man.isEmpty() ? null : man; };
  try { const man = make(arr, tv); if (man) return man; } catch {}
  const key = new Map(), V = [], T = new Uint32Array(n * 3);
  for (let i = 0; i < n * 3; i++) { const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2], k = Math.round(x * 1e3) + ',' + Math.round(y * 1e3) + ',' + Math.round(z * 1e3); let j = key.get(k); if (j === undefined) { j = V.length / 3; key.set(k, j); V.push(x, y, z); } T[i] = j; }
  const keep = []; for (let t = 0; t < n; t++) { const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; if (a !== b && b !== c && a !== c) keep.push(a, b, c); }
  try { const man = make(new Float32Array(V), new Uint32Array(keep)); if (man) return man; } catch {}
  throw new Error('La mesh non è un solido chiuso: non si può usare');
}
FEAT.mesh = (st, f) => {
  const a = MESH.get(f.mid); if (!a) throw new Error('Mesh non trovata: riapri il file del progetto');
  st.bodies.set(f.id, meshManifold(a));
};

/* ---- STL ---- */
function parseSTL(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const out = new Float32Array(n * 9);
      for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(84 + t * 50 + 12 + k * 4, true);
      return out;
    }
  }
  const txt = new TextDecoder().decode(buf), v = [], re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; let m;
  while ((m = re.exec(txt))) v.push(+m[1], +m[2], +m[3]);
  if (!v.length || v.length % 9 || v.some(x => !isFinite(x))) throw new Error('File STL non valido');
  return new Float32Array(v);
}
/* l'STL va sul piatto, accanto ai corpi che ci sono già */
function importSTL(buf, name) {
  const a = parseSTL(buf); if (!a.length) throw new Error('Il file STL è vuoto');
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[i + k]); mx[k] = Math.max(mx[k], a[i + k]); }
  let ox = 0; const vis = [...(MOD.st?.bodies || [])].filter(([id]) => !DOC.hid[id]);
  if (vis.length) { const bb = bodiesBox(vis.map(([id]) => id)); ox = bb.max.x + 10 + (mx[0] - mn[0]) / 2; }
  const d = [ox - (mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2]];
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) a[i + k] += d[k];
  const f = { id: nid('i'), type: 'mesh', name: 'Importa ' + name, mid: addMesh(a) };
  commit(() => { DOC.feats.push(f); DOC.props[f.id] = { name, color: COLORS[DOC.feats.filter(x => x.type === 'mesh').length % COLORS.length] }; });
  if (MOD.errs[f.id]) { toast(MOD.errs[f.id], 4500); return; }
  select([{ k: 'body', b: f.id }], false); fitView();
  toast(`Importato «${name}»: ${fmt(mx[0] - mn[0])} × ${fmt(mx[1] - mn[1])} × ${fmt(mx[2] - mn[2])} mm`, 3500);
}

/* ---- file del progetto con le mesh (base64) ---- */
const b64 = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
function docFile() { const meshes = {}; for (const mid of meshMids()) if (MESH.has(mid)) meshes[mid] = b64(MESH.get(mid)); return JSON.stringify({ format: 'forma3d2', doc: DOC, meshes }); }
function fileMeshes(o) { for (const [mid, s] of Object.entries(o.meshes || {})) { const a = unb64(s); MESH.set(mid, a); MeshDB.put(mid, a); } }

/* ---- conversione dei progetti della versione 1 ----
   Ogni corpo diventa uno schizzo (nascosto) + estrusione o rivoluzione, quindi resta modificabile; gli STL diventano mesh.
   Pezzi (g): unione dei solidi, poi intersezione con i corpi «isx», poi i fori. I fori senza pezzo tolgono materiale da ogni
   corpo che attraversano. Raccordi, pareti sagomate, deformazioni e bordi arrotondati dei box non si convertono. */
function v1Matrix(n) {
  const r = (n.rot || [0, 0, 0]).map(v => v * D2R), p = n.pos || [0, 0, 0];
  return new THREE.Matrix4().compose(V3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ')), V3(1, 1, 1));
}
function v1Feats(n, M, warn) {
  const p = n.p || {}, id = nid('e'), skId = nid('s'), R = new THREE.Matrix4().extractRotation(M);
  const plane = (o, u, v) => { const U = V3(...u).applyMatrix4(R).normalize(), Vv = V3(...v).applyMatrix4(R).normalize(); return { o: V3(...o).applyMatrix4(M).toArray().map(r6), u: U.toArray().map(r6), v: Vv.toArray().map(r6), n: U.clone().cross(Vv).normalize().toArray().map(r6) }; };
  const poly = (pts, pl) => { const P = {}, curves = []; pts.forEach((q, i) => { P['p' + i] = [r6(q[0]), r6(q[1])]; }); pts.forEach((_, i) => curves.push({ id: 'c' + i, t: 'line', a: 'p' + i, b: 'p' + ((i + 1) % pts.length) })); return { id: skId, type: 'sketch', name: 'Schizzo di ' + (n.name || 'corpo'), plane: pl, pts: P, curves, cons: [] }; };
  const ctr = pts => { let a = 0, x = 0, y = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length], c = x0 * y1 - x1 * y0; a += c; x += (x0 + x1) * c; y += (y0 + y1) * c; } return Math.abs(a) > 1e-12 ? [x / (3 * a), y / (3 * a)] : pts[0]; };
  /* punto sicuramente interno (anche per poligoni concavi) */
  const inner = pts => { const c = ctr(pts); return pip(pts, c) ? c : interiorPt(pts, [], bbOf(pts)); };
  const ext = (sk, pt, h) => [sk, { id, type: 'extrude', name: n.name || 'Corpo', src: { k: 'prof', sk: skId, pts: [pt.map(r6)] }, d: r6(h), op: 'new', opUser: true, targets: [] }];
  const rev = (sk, pt) => [sk, { id, type: 'revolve', name: n.name || 'Corpo', src: { k: 'prof', sk: skId, pts: [pt.map(r6)] }, axis: { k: 'v' }, ang: 360, op: 'new', opUser: true, targets: [] }];
  const flat = (h) => plane([0, 0, -h / 2], [1, 0, 0], [0, 1, 0]), side = plane([0, 0, 0], [1, 0, 0], [0, 0, 1]);
  if (n.mods && Object.keys(n.mods).length) warn.add('raccordi');
  if (n.wall) warn.add('pareti sagomate'); if (n.tap) warn.add('deformazioni');
  switch (n.type) {
    case 'box': { if (p.r > 0.05) warn.add('bordi arrotondati'); const P = [[-p.w / 2, -p.d / 2], [p.w / 2, -p.d / 2], [p.w / 2, p.d / 2], [-p.w / 2, p.d / 2]]; return { id, feats: ext(poly(P, flat(p.h)), [0, 0], p.h) }; }
    case 'extrude': { const P = (n.pts || []).map(q => [q[0], q[1]]); if (P.length < 3) return null; return { id, feats: ext(poly(P, flat(p.h)), inner(P), p.h) }; }
    case 'prism': { const N = Math.max(3, Math.round(p.n)), P = []; for (let k = 0; k < N; k++) { const a = -Math.PI / 2 - Math.PI / N + 2 * Math.PI * k / N; P.push([p.r * Math.cos(a), p.r * Math.sin(a)]); } return { id, feats: ext(poly(P, flat(p.h)), [0, 0], p.h) }; }
    case 'wedge': { const P = [[-p.w / 2, -p.h / 2], [p.w / 2, -p.h / 2], [-p.w / 2, p.h / 2]]; return { id, feats: ext(poly(P, plane([0, p.d / 2, 0], [1, 0, 0], [0, 0, 1])), ctr(P), p.d) }; }
    case 'cylinder': case 'tube': {
      const ro = n.type === 'tube' ? p.ro : p.r, ri = n.type === 'tube' ? Math.min(p.ri, p.ro - 0.1) : 0;
      const sk = { id: skId, type: 'sketch', name: 'Schizzo di ' + (n.name || 'corpo'), plane: flat(p.h), pts: { o: [0, 0] }, curves: [{ id: 'c0', t: 'circle', o: 'o', r: r6(ro) }], cons: [] };
      if (ri > 0) sk.curves.push({ id: 'c1', t: 'circle', o: 'o', r: r6(ri) });
      return { id, feats: ext(sk, [ri > 0 ? (ri + ro) / 2 : 0, 0], p.h) };
    }
    case 'cone': { const P = p.r2 > 0.01 ? [[0, -p.h / 2], [p.r1, -p.h / 2], [p.r2, p.h / 2], [0, p.h / 2]] : [[0, -p.h / 2], [p.r1, -p.h / 2], [0, p.h / 2]]; return { id, feats: rev(poly(P, side), ctr(P)) }; }
    case 'sphere': return { id, feats: rev({ id: skId, type: 'sketch', name: 'Schizzo di ' + (n.name || 'corpo'), plane: side, pts: { o: [0, 0], a: [0, -r6(p.r)], b: [0, r6(p.r)] }, curves: [{ id: 'c0', t: 'arc', o: 'o', a: 'a', b: 'b' }, { id: 'c1', t: 'line', a: 'b', b: 'a' }], cons: [] }, [p.r / 2, 0]) };
    case 'torus': { const r = Math.min(p.r, p.R * 0.99); return { id, feats: rev({ id: skId, type: 'sketch', name: 'Schizzo di ' + (n.name || 'corpo'), plane: side, pts: { o: [r6(p.R), 0] }, curves: [{ id: 'c0', t: 'circle', o: 'o', r: r6(r) }], cons: [] }, [p.R, 0]) }; }
    case 'mesh': {
      const a = n.__mesh; if (!a) { warn.add('mesh senza dati (salva il progetto come STL nella versione 1 e importalo)'); return null; }
      const s = [p.sx || 1, p.sy || 1, p.sz || 1], out = new Float32Array(a.length), v = V3();
      for (let i = 0; i < a.length; i += 3) { v.set(a[i] * s[0], a[i + 1] * s[1], a[i + 2] * s[2]).applyMatrix4(M); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; }
      return { id, feats: [{ id, type: 'mesh', name: n.name || 'Mesh', mid: addMesh(out) }] };
    }
  }
  warn.add('tipo «' + n.type + '»'); return null;
}
/* rec = { name, nodes, meshes? } (file .json della versione 1 o progetto della sua scrivania) */
function convertV1(rec) {
  const nodes = (rec.nodes || []).filter(n => n && n.type), warn = new Set(), doc = { ...blankDoc(), name: rec.name || 'Progetto importato' };
  const body = new Map();   // nodo → corpo
  for (const n of nodes) {
    if (n.type === 'mesh' && rec.meshes?.[n.mid]) n.__mesh = rec.meshes[n.mid] instanceof Float32Array ? rec.meshes[n.mid] : new Float32Array(rec.meshes[n.mid]);
    const r = v1Feats(n, v1Matrix(n), warn); delete n.__mesh; if (!r) continue;
    doc.feats.push(...r.feats); body.set(n, r.id);
    if (r.feats[0].type === 'sketch') doc.hid[r.feats[0].id] = true;
    doc.props[r.id] = { name: (n.name || 'Corpo') + (n.hole ? ' (foro)' : ''), color: /^#[0-9a-f]{6}$/i.test(n.color || '') ? n.color : COLORS[doc.feats.length % COLORS.length] };
    if (n.hid) doc.hid[r.id] = true;
  }
  /* pezzi */
  const groups = new Map(); for (const n of nodes) if (n.g && body.has(n)) { if (!groups.has(n.g)) groups.set(n.g, []); groups.get(n.g).push(n); }
  const used = new Set();
  for (const list of groups.values()) {
    const sol = list.filter(n => !n.hole && !n.isx).map(n => body.get(n)); if (!sol.length) continue;
    const T = sol[0];
    if (sol.length > 1) doc.feats.push({ id: nid('b'), type: 'bool', name: 'Unione ' + doc.props[T].name, kind: 'union', target: T, tools: sol.slice(1) });
    const keys = new Map(); for (const n of list) if (!n.hole && n.isx) { if (!keys.has(n.isx)) keys.set(n.isx, []); keys.get(n.isx).push(body.get(n)); }
    for (const ks of keys.values()) {
      if (ks.length > 1) doc.feats.push({ id: nid('b'), type: 'bool', name: 'Unione intersezione', kind: 'union', target: ks[0], tools: ks.slice(1) });
      doc.feats.push({ id: nid('b'), type: 'bool', name: 'Intersezione ' + doc.props[T].name, kind: 'isect', target: T, tools: [ks[0]] });
    }
    const hs = list.filter(n => n.hole).map(n => body.get(n));
    if (hs.length) { doc.feats.push({ id: nid('b'), type: 'bool', name: 'Fori di ' + doc.props[T].name, kind: 'sub', target: T, tools: hs }); hs.forEach(h => used.add(h)); }
  }
  const free = nodes.filter(n => n.hole && !n.g && body.has(n)).map(n => body.get(n));
  return { doc, free, warn: [...warn], count: body.size };
}
/* fori senza pezzo: tolgono materiale da ogni corpo che toccano (servono i corpi già calcolati) */
function applyFreeHoles(free) {
  if (!free.length) return;
  rebuild(); const st = MOD.st, cut = new Set(), add = [];
  for (const [id, m] of st.bodies) {
    if (free.includes(id)) continue;
    const hs = free.filter(h => { const hm = st.bodies.get(h); return hm && bbHit(m, hm) && own(m.intersect(hm)).volume() > 1e-6; });
    if (hs.length) { add.push({ id: nid('b'), type: 'bool', name: 'Fori di ' + bodyProps(id).name, kind: 'sub', target: id, tools: hs, keep: true }); hs.forEach(h => cut.add(h)); }
  }
  DOC.feats.push(...add);
  if (cut.size) DOC.feats.push({ id: nid('d'), type: 'del', name: 'Togli i fori usati', bodies: [...cut] });
  for (const h of free) if (!cut.has(h)) DOC.hid[h] = true;
}
function importV1(rec) {
  const r = convertV1(rec); if (!r.count) { toast('Nel progetto non c\'è nessun corpo da convertire'); return; }
  if (DOC.feats.length && !confirm('Il progetto convertito sostituisce quello aperto (salvalo prima con «Salva»). Continuare?')) return;
  pushUndo(); DOC = r.doc; MOD.cache = []; S.sel = []; S.active = S.feat = S.cur = null;
  applyFreeHoles(r.free); $('#pname').value = DOC.name; changed(); fitView();
  const nErr = Object.keys(MOD.errs).length;
  toast(`Convertiti ${r.count} corpi da «${DOC.name}»` + (r.warn.length ? '. Non convertiti: ' + r.warn.join(', ') : '') + (nErr ? `. ${nErr} passi non riusciti (in rosso)` : ''), 6000);
}
/* progetti della versione 1 salvati in questo browser (solo se le due versioni stanno sullo stesso sito) */
async function v1Projects() {
  const out = [];
  try {
    const has = indexedDB.databases ? (await indexedDB.databases()).some(d => d.name === 'forma3d') : false;
    if (has) {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('forma3d'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      if (db.objectStoreNames.contains('proj')) out.push(...await new Promise(res => { const r = db.transaction('proj').objectStore('proj').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); }));
      db.close();
    }
  } catch {}
  if (!out.length) { try { const d = JSON.parse(localStorage.getItem('f3desk') || '{}'); out.push(...Object.values(d)); } catch {} }
  if (!out.length) { try { const p = JSON.parse(localStorage.getItem('f3proj') || 'null'); if (p?.n?.length) out.push({ id: 'cur', name: p.name, nodes: p.n, updated: p.t }); } catch {} }
  return out.filter(r => Array.isArray(r.nodes) && r.nodes.length && !r.sample).sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
/* finestra «Importa» */
async function openImport() {
  const el = $('#imp'), list = await v1Projects(); IMPL = list;
  $('#impList').innerHTML = list.length ? `<h4>Progetti della versione 1 in questo browser</h4>${list.map((r, i) => `<button class="btn" data-v1="${i}">${esc(r.name || 'Senza nome')}<span class="sub"> · ${r.nodes.length} corpi${r.updated ? ' · ' + new Date(r.updated).toLocaleDateString('it-IT') : ''}</span></button>`).join('')}` : '';
  el.hidden = false;
}
let IMPL = [];
async function openFile(file) {
  const name = file.name.replace(/\.(stl|json)$/i, '').replace(/\.forma3d$/i, '');
  if (/\.stl$/i.test(file.name)) { try { importSTL(await file.arrayBuffer(), name); } catch (e) { toast(e.message || 'Non riesco a leggere il file STL'); } return; }
  let o; try { o = JSON.parse(await file.text()); } catch { toast('Non riesco a leggere il file'); return; }
  if (Array.isArray(o.nodes)) { importV1({ name: o.name || name, nodes: o.nodes }); return; }
  fileMeshes(o); loadDoc(o.doc || o, 'Aperto: ' + file.name);
}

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
