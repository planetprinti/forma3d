import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
window.__f3ok = true;

/* ============ utilità ============ */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2 = v => Math.round(v * 100) / 100;
const fmt = v => (Math.round(v * 10) / 10).toLocaleString('it-IT');
const D2R = Math.PI / 180;
const uid = () => 'b' + Math.random().toString(36).slice(2, 8);
const fin = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', ms); }
const narrow = matchMedia('(max-width:760px)');
const boxSize = b => b.getSize(V3()).toArray();
/* svuota un gruppo liberando le geometrie (non quelle condivise, marcate userData.keep) */
function clearGroup(grp) { grp.traverse(o => { if (o !== grp && o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); }); grp.clear(); }
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };

/* ============ tema ============ */
const THEMES = ['auto', 'light', 'dark'];
function applyTheme(t) {
  const root = document.documentElement; if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  $('#bTheme').innerHTML = `<svg class="ic"><use href="#i-${t === 'auto' ? 'auto' : t === 'dark' ? 'moon' : 'sun'}"/></svg>`;
  $('#bTheme').title = 'Tema: ' + { auto: 'automatico', light: 'chiaro', dark: 'scuro' }[t];
  store.set('f3theme2', t);
}
applyTheme(store.get('f3theme2', 'dark'));   // si parte in modalità scura (salvo scelta diversa)
$('#bTheme').onclick = () => { const t = THEMES[(THEMES.indexOf(store.get('f3theme2', 'dark')) + 1) % 3]; applyTheme(t); toast($('#bTheme').title); };

/* ============ tipi di corpo ============ */
const DEF = {
  box:     { label: 'Parallelepipedo', p: { w: 20, d: 20, h: 20, r: 0 } },
  cylinder:{ label: 'Cilindro', p: { r: 10, h: 20, seg: 64 } },
  tube:    { label: 'Tubo', p: { ro: 10, ri: 7, h: 20 } },
  sphere:  { label: 'Sfera', p: { r: 10 } },
  cone:    { label: 'Cono', p: { r1: 10, r2: 0, h: 20 } },
  prism:   { label: 'Prisma', p: { r: 10, h: 20, n: 6 } },
  wedge:   { label: 'Cuneo', p: { w: 20, d: 20, h: 15 } },
  torus:   { label: 'Toro', p: { R: 12, r: 4 } },
  extrude: { label: 'Schizzo estruso', p: { h: 10 } },
  mesh:    { label: 'Mesh importata', p: { sx: 1, sy: 1, sz: 1 } }
};
const PL = { w: 'Larghezza X', d: 'Profondità Y', h: 'Altezza Z', r: 'Raggio', seg: 'Segmenti', ro: 'Raggio est.', ri: 'Raggio int.', r1: 'Raggio base', r2: 'Raggio cima', n: 'Lati', R: 'Raggio anello', sx: 'Scala X', sy: 'Scala Y', sz: 'Scala Z' };
const COLORS = ['#c9ced6', '#ff7a1a', '#2f6bff', '#1a9a5b', '#f2c200', '#22262b'];
const meshStore = {};

/* ============ stato ============ */
const S = {
  nodes: [], sel: null, face: null, edges: [], level: 'body', tool: 'select', filt: 'auto', preview: false, mode: null,
  bed: store.get('f3bed', { x: 220, y: 220, z: 250 }), snap: store.get('f3snap', 1), dens: store.get('f3dens', 1.24),
  undo: [], redo: [], ai: [], measure: [], msel: [], fsel: [], sketches: [], showSk: store.get('f3showsk', true), xray: store.get('f3xray', false), struct: store.get('f3struct', false)
};
const snapshot = () => JSON.stringify({ n: S.nodes, k: S.sketches, name: $('#pname').value });
function pushUndo(snap) { S.undo.push(snap ?? snapshot()); if (S.undo.length > 80) S.undo.shift(); S.redo = []; }
function clearSel() { S.listKeep = false; S.sel = null; S.face = null; S.edges = []; S.level = 'body'; S.lastFace = null; S.msel = []; S.fsel = []; }
/* più facce: S.fsel = [{id, fid}] (≥ 2, anche di oggetti diversi) con Ctrl+clic; l'ultima è anche S.sel / S.face */
const isMultiFace = () => S.fsel.length > 1;
function checkFsel() {
  if (S.face && node(S.sel)) { let ok; try { const fi = faceInfo(node(S.sel), S.face); ok = !!fi; fi?.og?.dispose(); } catch (e) { ok = false; } if (!ok) { S.face = null; S.fsel = []; if (S.level === 'face') S.level = 'body'; } }   // faccia che non esiste più
  if (!S.fsel.length) return;
  const ok = S.level === 'face' && S.fsel.some(f => f.id === S.sel && f.fid === S.face);
  S.fsel = ok ? S.fsel.filter(f => { const n = node(f.id); return n && faceIds(n).includes(f.fid); }) : [];
  if (S.fsel.length < 2) S.fsel = [];
}
const faceList = () => isMultiFace() ? S.fsel.map(f => ({ n: node(f.id), fid: f.fid })) : S.face && node(S.sel) ? [{ n: node(S.sel), fid: S.face }] : [];
function restore(str) { noBake = true; const o = JSON.parse(str); S.nodes = o.n; S.sketches = o.k || []; $('#pname').value = o.name || ''; S.msel = S.msel.filter(id => node(id)); if (S.msel.length < 2) S.msel = []; if (!S.nodes.find(n => n.id === S.sel)) { const m = S.msel; clearSel(); if (m.length) setMulti(m); } changed(); }
function commit(fn) { pushUndo(); fn(); changed(); }
const node = id => S.nodes.find(n => n.id === id);
const groupOf = n => n?.g ? S.nodes.filter(x => x.g === n.g) : n ? [n] : [];
/* selezione multipla: S.msel = id dei corpi scelti (≥ 2), S.sel = l'ultimo scelto. Con un solo corpo si torna alla selezione normale. */
const isMulti = () => S.msel.length > 1;
const selIds = () => isMulti() ? S.msel : isMultiFace() ? [...new Set(S.fsel.map(f => f.id))] : S.sel ? [S.sel] : [];   // con più facce: i corpi a cui appartengono
const manyBodies = () => selIds().length > 1;
function selMoveSet() { const out = new Set(); selIds().forEach(id => groupOf(node(id)).forEach(x => out.add(x))); return [...out]; }   // ciò che si muove insieme: i corpi scelti e i loro pezzi
/* cosa si sposta: i corpi scelti con i loro pezzi (un foro scelto si muove da solo) + i fori «liberi» che forano solo quei pezzi */
function riders(ms) {
  const set = new Set(ms), sb = ms.filter(x => !x.hole && !x.cut).map(boxOfNode); if (!sb.length) return [];
  const others = S.nodes.filter(x => !x.hole && !x.cut && !set.has(x)).map(boxOfNode);
  return S.nodes.filter(h => { if (!h.hole || h.cut || set.has(h) || holeScope(h)) return false; const hb = boxOfNode(h);
    return sb.some(b => b.intersectsBox(hb)) && !others.some(b => b.intersectsBox(hb)); });
}
function moveSet(ids = selIds(), part = !isMulti() && S.level === 'part') {
  const out = new Set(); ids.forEach(id => { const n = node(id); if (n) (n.hole && !part ? [n] : groupOf(n)).forEach(x => out.add(x)); });
  const ms = [...out]; return [...ms, ...riders(ms)];
}
function setMulti(ids) { ids = [...new Set(ids)].filter(id => node(id)); clearSel(); if (ids.length === 1) S.sel = ids[0]; else if (ids.length) { S.msel = ids; S.sel = ids[ids.length - 1]; } }
function copySet(list, M, suffix) {   // copia mantenendo separati i pezzi diversi
  const by = new Map(); list.forEach(x => { const k = x.g || x.id; if (!by.has(k)) by.set(k, []); by.get(k).push(x); });
  return [...by.values()].flatMap(ms => copyGroup(ms, M, suffix));
}

/* ============ descrizione geometrica ============ */
/* prof = profilo 2D (antiorario) estruso lungo Z di h, centrato; map porta lo spazio profilo nello spazio del corpo.
   lathe = profilo (raggio, z) tornito attorno a Z. */
const ROTX = new THREE.Matrix4().makeRotationX(Math.PI / 2);
function polyArea(pts) { let a = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }); return a / 2; }
/* catene: segmenti consecutivi uniti da vertici "lisci" (curve tassellate). Ogni catena è una sola faccia
   laterale ('s' + primo segmento) e un solo spigolo per tappo ('t'/'b' + primo segmento); i vertici lisci non hanno spigolo 'v'. */
const SMOOTH = 20 * D2R;
function chainsOf(pts) {
  const N = pts.length, turn = (A, P, B) => { let d = Math.atan2(B[1] - P[1], B[0] - P[0]) - Math.atan2(P[1] - A[1], P[0] - A[0]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };
  const smooth = pts.map((P, i) => turn(pts[(i - 1 + N) % N], P, pts[(i + 1) % N]) < SMOOTH);
  const of = new Array(N), list = {}, s0 = smooth.indexOf(false);
  if (s0 < 0) { of.fill(0); list[0] = pts.map((_, i) => i); return { smooth, of, list }; }
  let cur = s0;
  for (let k = 0; k < N; k++) { const i = (s0 + k) % N; if (!smooth[i]) cur = i; of[i] = cur; (list[cur] ||= []).push(i); }
  return { smooth, of, list };
}
const chainEnd = (ch, s, N) => { const l = ch.list[s]; return (l[l.length - 1] + 1) % N; };
function describe(n) {
  const D = describeRaw(n); if (D.k === 'prof') D.ch = chainsOf(D.pts);
  if (n.tap && TAP_TYPES.includes(n.type)) { D.tap = n.tap; D.h = n.p.h; }
  if (wallOk(n.wall)) { D.wall = wallTable(n.wall); D.wrad = WALL_RADIAL.includes(n.type); }
  return D;
}
/* deformazione (rastremazione): n.tap = { t:[sx,sy,dx,dy], b:[sx,sy,dx,dy] } scala e sposta il tappo superiore (t) o inferiore (b)
   di box, prism, extrude e tube; in mezzo la forma varia in modo lineare, la faccia opposta resta com'è. */
const TAP_ID = [1, 1, 0, 0], TAP_TYPES = ['box', 'prism', 'extrude', 'tube'];
function tapAt(T, z, h) { const u = Math.min(1, Math.max(0, z / h + 0.5)), b = T.b || TAP_ID, t = T.t || TAP_ID; return b.map((v, k) => v + (t[k] - v) * u); }
function tapV(D, v) { if (D.tap) { const s = tapAt(D.tap, v.z, D.h); v.x = v.x * s[0] + s[2]; v.y = v.y * s[1] + s[3]; } return v; }
function tapInv(D, v) { if (D.tap) { const s = tapAt(D.tap, v.z, D.h); v.x = (v.x - s[2]) / Math.max(1e-6, s[0]); v.y = (v.y - s[3]) / Math.max(1e-6, s[1]); } return v; }
function tapGeo(g, D) { const a = g.attributes.position, v = V3(); for (let i = 0; i < a.count; i++) { tapV(D, v.fromBufferAttribute(a, i)); a.setXYZ(i, v.x, v.y, v.z); } a.needsUpdate = true; return g; }
/* pareti sagomate: n.wall = { H, pts:[{p:[d, y], i?, o?, a?}] } è il profilo laterale disegnato dall'utente (d = quanto la parete
   esce (+) o rientra (−) in mm, y = quota dal fondo, 0…H, con maniglie Bézier come nello schizzo). Vale per ogni tipo di corpo: dopo la
   costruzione la geometria viene affettata in orizzontale (sliceZ) e ogni fetta si allarga o stringe di d(quota). Cilindri, coni, tubi,
   sfere e tori si spostano in senso radiale (lo spessore del tubo resta quello); gli altri scalano in X e Y così che i lati estremi si
   spostino proprio di d. H è l'altezza a cui è stato disegnato: se il corpo cambia altezza il profilo si stira. */
const WALL_RADIAL = ['cylinder', 'cone', 'tube', 'sphere', 'torus'];
const wallOk = W => W && W.H > 0 && Array.isArray(W.pts) && W.pts.length >= 2;
function wallTable(W) {
  const poly = rdp(skPoly(false, structuredClone(W.pts), false), 0.01), ts = [], ds = []; let tm = 0;   // curva semplificata entro 0,01 mm: meno fette
  for (const [d, y] of poly) { tm = Math.min(1, Math.max(tm, y / W.H)); ts.push(tm); ds.push(d); }   // quota sempre crescente: niente pareti che tornano indietro
  return { ts, ds };
}
function wallAt(T, t) {
  const ts = T.ts, n = ts.length; if (t <= ts[0]) return T.ds[0]; if (t >= ts[n - 1]) return T.ds[n - 1];
  let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (ts[m] <= t) a = m; else b = m; }
  const u = ts[b] - ts[a] > 1e-12 ? (t - ts[a]) / (ts[b] - ts[a]) : 1; return T.ds[a] + (T.ds[b] - T.ds[a]) * u;
}
function wallXY(D, v, inv) {
  const b = D.wb; if (!b) return v; const d = wallAt(D.wall, Math.min(1, Math.max(0, (v.z - b.z0) / (b.z1 - b.z0)))); if (!d) return v;
  const x = v.x - b.cx, y = v.y - b.cy;
  if (D.wrad) { const r = Math.hypot(x, y); if (r < 1e-9) return v; const f = inv ? Math.max(1e-6, r - d) / r : Math.max(0.02 * r, r + d) / r; v.x = b.cx + x * f; v.y = b.cy + y * f; }
  else { const fx = Math.max(0.02, 1 + d / b.rx), fy = Math.max(0.02, 1 + d / b.ry); v.x = b.cx + (inv ? x / fx : x * fx); v.y = b.cy + (inv ? y / fy : y * fy); }
  return v;
}
const wallV = (D, v) => D.wall ? wallXY(D, v, false) : v, wallInv = (D, v) => D.wall ? wallXY(D, v, true) : v;
/* taglia i triangoli lungo i piani orizzontali z = L[k] (ordinati): i punti sui lati si calcolano sempre dal capo più basso del lato,
   così due triangoli vicini ottengono gli stessi vertici e il solido resta chiuso */
function sliceZ(g, L) {
  const a = Float64Array.from((g.index ? g.toNonIndexed() : g).attributes.position.array), out = [];   // in doppia precisione: un vertice portato su una fetta deve starci esattamente
  // i vertici quasi alla quota di una fetta vi vengono portati sopra: niente triangoli a scaglia né lati quasi doppi
  for (let i = 2; i < a.length; i += 3) { const z = a[i]; let lo = 0, hi = L.length; while (lo < hi) { const m = (lo + hi) >> 1; if (L[m] < z) lo = m + 1; else hi = m; }
    for (const k of [lo - 1, lo]) if (k >= 0 && k < L.length && Math.abs(L[k] - z) < 2e-3) a[i] = L[k]; }
  const cut = (A, B, z) => { const [p, q] = A[2] < B[2] ? [A, B] : [B, A], t = (z - p[2]) / (q[2] - p[2]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, z]; };
  for (let i = 0; i < a.length; i += 9) {
    const T = [[a[i], a[i + 1], a[i + 2]], [a[i + 3], a[i + 4], a[i + 5]], [a[i + 6], a[i + 7], a[i + 8]]];
    const z0 = Math.min(T[0][2], T[1][2], T[2][2]), z1 = Math.max(T[0][2], T[1][2], T[2][2]);
    let lo = 0, hi = L.length; while (lo < hi) { const m = (lo + hi) >> 1; if (L[m] <= z0) lo = m + 1; else hi = m; }
    const B = [z0]; for (let k = lo; k < L.length && L[k] < z1; k++) B.push(L[k]);
    if (B.length === 1) { for (let k = 0; k < 9; k++) out.push(a[i + k]); continue; }
    B.push(z1);
    for (let b = 0; b + 1 < B.length; b++) {
      const zl = B[b], zh = B[b + 1], P = [];
      for (let e = 0; e < 3; e++) {
        const A = T[e], C = T[(e + 1) % 3];
        if (A[2] >= zl && A[2] <= zh) P.push(A);
        const cs = []; for (const z of [zl, zh]) if ((A[2] - z) * (C[2] - z) < 0) cs.push(z);
        if (cs.length === 2 && C[2] < A[2]) cs.reverse();
        cs.forEach(z => P.push(cut(A, C, z)));
      }
      for (let k = 1; k + 1 < P.length; k++) out.push(...P[0], ...P[k], ...P[k + 1]);
    }
  }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return r;
}
function wallPrep(g, D) {   // misure del corpo prima della deformazione e quote delle fette
  g.computeBoundingBox(); const bb = g.boundingBox;
  D.wb = { z0: bb.min.z, z1: Math.max(bb.max.z, bb.min.z + 1e-3), cx: (bb.min.x + bb.max.x) / 2, cy: (bb.min.y + bb.max.y) / 2, rx: Math.max(0.01, (bb.max.x - bb.min.x) / 2), ry: Math.max(0.01, (bb.max.y - bb.min.y) / 2) };
  // tra due punti della curva la deformazione è lineare in z: bastano le fette alle quote dei punti (distanti almeno 0,02 mm)
  const { z0, z1 } = D.wb, gap = Math.max(0.02, (z1 - z0) / 1500), L = [];
  D.wall.ts.forEach(t => { const z = z0 + (z1 - z0) * t; if (z - z0 > gap && z1 - z > gap && (!L.length || z - L[L.length - 1] > gap)) L.push(z); });
  D.wl = L;
}
function wallGeo(g, D) { g = sliceZ(g, D.wl); const a = g.attributes.position, v = V3(); for (let i = 0; i < a.count; i++) { wallV(D, v.fromBufferAttribute(a, i)); a.setXYZ(i, v.x, v.y, v.z); } return g; }
function wallPts(pts, D) {   // polilinea (spigolo) spezzata alle quote delle fette e deformata
  const L = D.wl, out = [];
  pts.forEach((v, j) => {
    if (j) { const A = pts[j - 1], zl = Math.min(A.z, v.z), zh = Math.max(A.z, v.z), mid = L.filter(z => z > zl && z < zh); if (A.z > v.z) mid.reverse(); mid.forEach(z => out.push(A.clone().lerp(v, (z - A.z) / (v.z - A.z)))); }
    out.push(v.clone());
  });
  return out.map(v => wallV(D, v));
}
function describeRaw(n) {
  const p = n.p;
  switch (n.type) {
    case 'box': return { k: 'prof', pts: [[-p.w / 2, -p.d / 2], [p.w / 2, -p.d / 2], [p.w / 2, p.d / 2], [-p.w / 2, p.d / 2]], h: p.h, map: null };
    case 'prism': { const N = Math.max(3, Math.round(p.n)), pts = []; for (let k = 0; k < N; k++) { const a = -Math.PI / 2 - Math.PI / N + 2 * Math.PI * k / N; pts.push([r2(p.r * Math.cos(a) * 1e2) / 1e2, r2(p.r * Math.sin(a) * 1e2) / 1e2]); } return { k: 'prof', pts, h: p.h, map: null }; }
    case 'extrude': return { k: 'prof', pts: n.pts, h: p.h, map: null };
    case 'wedge': return { k: 'prof', pts: [[-p.w / 2, -p.h / 2], [p.w / 2, -p.h / 2], [-p.w / 2, p.h / 2]], h: p.d, map: ROTX };
    case 'cylinder': return { k: 'lathe', prof: [[0, -p.h / 2], [p.r, -p.h / 2], [p.r, p.h / 2], [0, p.h / 2]], corners: { bot: 1, top: 2 }, seg: Math.max(12, Math.round(p.seg || 64)), closed: false };
    case 'cone': return p.r2 > 0.01
      ? { k: 'lathe', prof: [[0, -p.h / 2], [p.r1, -p.h / 2], [p.r2, p.h / 2], [0, p.h / 2]], corners: { bot: 1, top: 2 }, seg: 64, closed: false }
      : { k: 'lathe', prof: [[0, -p.h / 2], [p.r1, -p.h / 2], [0, p.h / 2]], corners: { bot: 1 }, seg: 64, closed: false };
    case 'tube': { const ri = Math.min(p.ri, p.ro - 0.1); return { k: 'lathe', prof: [[ri, -p.h / 2], [p.ro, -p.h / 2], [p.ro, p.h / 2], [ri, p.h / 2]], corners: { bi: 0, bo: 1, to: 2, ti: 3 }, seg: 64, closed: true }; }
    case 'mesh': return { k: 'mesh' };
    default: return { k: 'other' };
  }
}

/* arrotondamento / smusso degli angoli di un poligono 2D */
function roundPoly(pts, mods, closed) {
  const out = [], corners = [], N = pts.length;
  for (let i = 0; i < N; i++) {
    const P = pts[i], m = mods[i], s = out.length;
    const keep = () => { out.push(P); corners.push([s, s]); };
    if (!m || !(m.r > 0) || (!closed && (i === 0 || i === N - 1))) { keep(); continue; }
    const A = pts[(i - 1 + N) % N], B = pts[(i + 1) % N];
    let ax = A[0] - P[0], ay = A[1] - P[1], bx = B[0] - P[0], by = B[1] - P[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); if (la < 1e-6 || lb < 1e-6) { keep(); continue; }
    ax /= la; ay /= la; bx /= lb; by /= lb;
    const th = Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by))); if (th < 0.02 || th > Math.PI - 0.02) { keep(); continue; }
    const lim = Math.min(la, lb) * 0.49;
    if (m.k === 'c') { const t = Math.min(m.r, lim); out.push([P[0] + ax * t, P[1] + ay * t], [P[0] + bx * t, P[1] + by * t]); }
    else {
      const t = Math.min(m.r / Math.tan(th / 2), lim), rr = t * Math.tan(th / 2);
      let mx = ax + bx, my = ay + by; const ml = Math.hypot(mx, my); mx /= ml; my /= ml;
      const cd = rr / Math.sin(th / 2), cx = P[0] + mx * cd, cy = P[1] + my * cd;
      const a1 = Math.atan2(P[1] + ay * t - cy, P[0] + ax * t - cx), a2 = Math.atan2(P[1] + by * t - cy, P[0] + bx * t - cx);
      let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const k = Math.max(3, Math.ceil(Math.abs(d) / (Math.PI / 18)));
      for (let j = 0; j <= k; j++) { const a = a1 + d * j / k; out.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
    }
    corners.push([s, out.length - 1]);
  }
  return { pts: out, corners };
}
function shapeFromPts(pts) { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath(); return s; }

/* utensile che asporta il materiale lungo uno spigolo di un tappo (raccordo o smusso), spazzato lungo una polilinea
   del profilo (anche curva). sgn = +1 tappo superiore, -1 inferiore; e0/e1 = allungamento ai due capi; loop = anello chiuso. */
function sweepCutter(poly, z, sgn, kind, r, e0, e1, loop) {
  const eps = 0.03, sec = [[2 * eps, 2 * eps], [eps, -r]];   // sezione come coefficienti (lungo la normale del lato, lungo la normale del tappo)
  if (kind === 'c') sec.push([-r, eps]);
  else { for (let k = 1; k < 12; k++) { const a = k / 12 * Math.PI / 2; sec.push([-r + r * Math.cos(a), -r + r * Math.sin(a)]); } sec.push([-r, eps]); }
  const n = poly.length, dir = (A, B) => { const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const rings = poly.map((P, j) => {
    const tp = j > 0 || loop ? dir(poly[(j - 1 + n) % n], P) : dir(P, poly[1]), tn = j < n - 1 || loop ? dir(P, poly[(j + 1) % n]) : tp;
    let mx = tp[1] + tn[1], my = -tp[0] - tn[0]; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = 1 / Math.max(0.5, mx * tp[1] - my * tp[0]);   // raccordo a spigolo vivo tra tratti consecutivi
    let x = P[0], y = P[1];
    if (!loop && j === 0) { x -= tn[0] * e0; y -= tn[1] * e0; } if (!loop && j === n - 1) { x += tp[0] * e1; y += tp[1] * e1; }
    return sec.map(([a, b]) => [x + mx * k * a, y + my * k * a, z + sgn * b]);
  });
  const out = [], tri = (A, B, C) => out.push(...A, ...B, ...C), m = sec.length;
  for (let j = 0; j < (loop ? n : n - 1); j++) { const R = rings[j], Q = rings[(j + 1) % n]; for (let k = 0; k < m; k++) { const k2 = (k + 1) % m; tri(R[k], Q[k], Q[k2]); tri(R[k], Q[k2], R[k2]); } }
  if (!loop) for (const [R, f] of [[rings[0], 0], [rings[n - 1], 1]]) for (let k = 1; k < m - 1; k++) f ? tri(R[0], R[k + 1], R[k]) : tri(R[0], R[k], R[k + 1]);
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  if (signedVol(g) < 0) { g.setAttribute('position', new THREE.Float32BufferAttribute(flipTris(out), 3)); }
  g.computeVertexNormals(); return g;
}
let CSG = null, csgPendingGeo = false, bvhGeoUsed = false;
/* ============ booleane robuste: Manifold (WASM) ============
   unioni, fori e raccordi dei tappi passano da Manifold, che dà sempre un solido chiuso anche con facce complanari
   (fondi o cime alla stessa quota). Se non si carica, o un corpo non è chiuso (STL difettoso), si ripiega su three-bvh-csg. */
let MF = null;
function toMF(g, own) {   // geometria → Manifold (vertici saldati); own = lista dove registrare gli oggetti da liberare
  /* se i vertici non combaciano esattamente (STL, giunzioni), si riprova saldando con tolleranze più larghe: 0,1 µm → 1 µm → 10 µm → 0,1 mm */
  const a = (g.index ? g.toNonIndexed() : g).attributes.position.array; let last = '';
  for (const q of [1e4, 1e3, 1e2, 1e1]) {
    const map = new Map(), vp = [], tv = [];
    const vid = i => { const k = Math.round(a[i] * q) + ',' + Math.round(a[i + 1] * q) + ',' + Math.round(a[i + 2] * q); let v = map.get(k); if (v === undefined) { v = vp.length / 3; map.set(k, v); vp.push(a[i], a[i + 1], a[i + 2]); } return v; };
    for (let i = 0; i < a.length; i += 9) { const x = vid(i), y = vid(i + 3), z = vid(i + 6); if (x !== y && y !== z && x !== z) tv.push(x, y, z); }
    let m;
    try { const mesh = new MF.Mesh({ numProp: 3, vertProperties: new Float32Array(vp), triVerts: new Uint32Array(tv) }); mesh.merge(); m = new MF.Manifold(mesh); own.push(m); }
    catch (e) { last = String(e?.message || e); continue; }
    if (m.status() === 'NoError' && !m.isEmpty()) return m;
    last = m.status();
  }
  throw new Error('corpo non chiuso: ' + last);
}
function fromMF(m) {
  const mesh = m.getMesh(), vp = mesh.vertProperties, tv = mesh.triVerts, np = mesh.numProp, out = new Float32Array(tv.length * 3); let n = 0;
  for (let i = 0; i < tv.length; i++) { const o = tv[i] * np; out[n++] = vp[o]; out[n++] = vp[o + 1]; out[n++] = vp[o + 2]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out.slice(0, n), 3)); g.computeVertexNormals(); return g;
}
/* (A ∪ B ∪ …) ∩ (I1 ∪ …) ∩ … meno (H1 ∪ H2 …); null se Manifold non c'è o un ingresso non è valido */
function mfBool(adds, subs = [], ints = []) {
  if (!MF) return null; const own = [];
  try {
    const uni = gs => { const A = gs.map(g => toMF(g, own)); if (A.length === 1) return A[0]; const u = MF.Manifold.union(A); own.push(u); return u; };
    let r = uni(adds);
    for (const set of ints) { r = r.intersect(uni(set)); own.push(r); }
    if (subs.length) { const H = subs.map(g => toMF(g, own)), hu = H.length > 1 ? MF.Manifold.union(H) : H[0]; if (hu !== H[0]) own.push(hu); r = r.subtract(hu); own.push(r); }
    if (adds.length > 1 || subs.length || ints.length) { r = r.setTolerance(0.01); own.push(r); }   // toglie i triangoli a scaglia lungo i tagli (spostamento < 0,01 mm)
    return fromMF(r);
  } catch (e) { console.warn('Manifold: ripiego su three-bvh-csg', e?.message || e); return null; }
  finally { own.forEach(m => { try { m.delete(); } catch { } }); }
}
/* nella versione pubblicata su claude.ai la CDN non si può scaricare con fetch (connect-src): il WASM è incorporato nella pagina come base64 in window.__F3WASM */
const mfOpts = () => { const b = window.__F3WASM; if (!b) return undefined; const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return { wasmBinary: u }; };
import('manifold-3d').then(m => m.default(mfOpts())).then(w => { w.setup(); MF = w; partCache = new Map(); if (bvhGeoUsed) { clearGeoCache(); bvhGeoUsed = false; } sync(); scheduleCSG(); })
  .catch(e => console.warn('Manifold non disponibile, uso three-bvh-csg', e?.message || e));
function buildProf(n, D) {
  const mods = (n.type === 'box' && n.p.r > 0) ? {} : (n.mods || {}); const N = D.pts.length, h = D.h, ch = D.ch;
  const { pts: rp, corners } = roundPoly(D.pts, D.pts.map((_, i) => !ch.smooth[i] && mods['v' + i]), true);
  // senza punti doppi o allineati: il triangolatore li salterebbe nei tappi ma non nelle pareti, e il solido non sarebbe chiuso
  const rpE = rp.filter((P, i) => { const A = rp[(i - 1 + rp.length) % rp.length], B = rp[(i + 1) % rp.length]; return Math.abs((P[0] - A[0]) * (B[1] - P[1]) - (P[1] - A[1]) * (B[0] - P[0])) > 1e-9; });
  let g = new THREE.ExtrudeGeometry(shapeFromPts(rpE.length > 2 ? rpE : rp), { depth: h, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -h / 2);
  g.deleteAttribute('uv');
  const cutters = []; const arcDone = new Set(), R = rp.length, starts = Object.keys(ch.list).map(Number), endOf = s => chainEnd(ch, s, N);
  // angolo verticale raccordato: è tangente, quindi il raccordo del tappo ci passa attraverso (come nei CAD: catena tangente)
  const rnd = i => !ch.smooth[i] && mods['v' + i] && mods['v' + i].k !== 'c' && corners[i][1] > corners[i][0];
  const arcR = i => { const [cs, ce] = corners[i], A = rp[cs], B = rp[(cs + ce) >> 1], C = rp[ce], d = (P, Q) => Math.hypot(P[0] - Q[0], P[1] - Q[1]), a = d(B, C), b = d(A, C), c = d(A, B), k = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])); return k > 1e-9 ? a * b * c / (2 * k) : Infinity; };
  const convex = i => { const A = D.pts[(i - 1 + N) % N], P = D.pts[i], B = D.pts[(i + 1) % N]; return (P[0] - A[0]) * (B[1] - P[1]) - (P[1] - A[1]) * (B[0] - P[0]) > 0; };
  const prevOf = {}; starts.forEach(s => prevOf[endOf(s)] = s);
  const same = (a, b) => !!a && !!b && a.r === b.r && (a.k || 'f') === (b.k || 'f');
  for (const cap of ['t', 'b']) {
    const z = cap === 't' ? h / 2 : -h / 2, sgn = cap === 't' ? 1 : -1;
    const cm = {}; starts.forEach(s => { const m = mods[cap + s]; if (m && m.r > 0) cm[s] = m; });
    if (!Object.keys(cm).length) continue;
    if (starts.length === 1 && ch.smooth[starts[0]] && ch.list[starts[0]].length === N) {   // profilo tutto liscio: un anello
      const m = cm[starts[0]]; cutters.push(sweepCutter(rp, z, sgn, m.k, Math.min(m.r, h * 0.49), 0, 0, true)); continue;
    }
    for (let more = true; more;) {   // il raccordo si propaga ai lati collegati da angoli raccordati (se non hanno un raccordo loro)
      more = false;
      for (const s of starts) { if (!cm[s]) continue; const e = endOf(s), p = prevOf[s];
        if (rnd(e) && ch.list[e] && !cm[e]) { cm[e] = cm[s]; more = true; }
        if (rnd(s) && p !== undefined && !cm[p]) { cm[p] = cm[s]; more = true; } }
    }
    const joined = s => same(cm[s], cm[endOf(s)]);   // lati vicini con lo stesso raccordo: un solo utensile (unione a 45° negli angoli vivi)
    const runs = starts.every(s => joined(s)) ? [{ list: starts, loop: true }]
      : starts.filter(s => cm[s] && !(prevOf[s] !== undefined && joined(prevOf[s]))).map(a => { const list = [a]; let b = a; while (joined(b)) { b = endOf(b); list.push(b); } return { list, loop: false }; });
    for (const run of runs) {
      const m = cm[run.list[0]]; let r = Math.min(m.r, h * 0.49);
      const junc = run.loop ? run.list : run.list.slice(1);   // angoli raccordati attraversati: sul lato convesso il raggio non può superare quello dell'angolo
      junc.forEach(v => { if (rnd(v) && convex(v)) r = Math.min(r, arcR(v) * 0.95); });
      if (run.loop) { cutters.push(sweepCutter(rp, z, sgn, m.k, r, 0, 0, true)); continue; }
      const a = run.list[0], e = endOf(run.list[run.list.length - 1]), i1 = corners[e][0], poly = [];
      for (let i = corners[a][1], k = 0; k <= R; i = (i + 1) % R, k++) { poly.push(rp[i]); if (i === i1) break; }
      cutters.push(sweepCutter(poly, z, sgn, m.k, r, r, r, false));   // allungato di r verso gli spigoli vivi
      const small = r * 0.1 + 0.05;
      for (const ci of [a, e]) { const key = cap + ci; if (arcDone.has(key)) continue; arcDone.add(key); const [cs, ce] = corners[ci]; if (ce > cs) cutters.push(sweepCutter(rp.slice(cs, ce + 1), z, sgn, m.k, r, small, small, false)); }
    }
  }
  const mg = cutters.length && mfBool([g], cutters);
  if (mg) g = mg;
  else if (cutters.length) {
    if (!CSG) csgPendingGeo = true;
    else try { bvhGeoUsed = true;
      const ev = new CSG.Evaluator(); ev.attributes = ['position', 'normal']; ev.useGroups = false;
      const B = x => { const b = new CSG.Brush(x); b.updateMatrixWorld(); return b; };
      // unione ad albero: con molti utensili (bordi curvi) è molto più rapida di quella in fila
      let list = cutters.map(B);
      while (list.length > 1) { const nx = []; for (let k = 0; k < list.length; k += 2) nx.push(k + 1 < list.length ? ev.evaluate(list[k], list[k + 1], CSG.ADDITION) : list[k]); list = nx; }
      g = ev.evaluate(B(g), list[0], CSG.SUBTRACTION).geometry;
    } catch (e) { console.warn('raccordo non riuscito', e); }
  }
  if (D.map) g.applyMatrix4(D.map);
  return g;
}
function signedVol(g) {
  const pos = g.attributes.position, idx = g.index; let v = 0; const a = V3(), b = V3(), c = V3(); const cnt = idx ? idx.count : pos.count;
  for (let i = 0; i < cnt; i += 3) { a.fromBufferAttribute(pos, idx ? idx.getX(i) : i); b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1); c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2); v += a.dot(b.cross(c)) / 6; }
  return v;
}
/* triangoli senza indice, senza triangoli degeneri */
function cleanTris(g) {
  const src = (g.index ? g.toNonIndexed() : g).attributes.position.array, out = [];
  for (let i = 0; i < src.length; i += 9) {
    const ux = src[i + 3] - src[i], uy = src[i + 4] - src[i + 1], uz = src[i + 5] - src[i + 2], vx = src[i + 6] - src[i], vy = src[i + 7] - src[i + 1], vz = src[i + 8] - src[i + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx; if (cx * cx + cy * cy + cz * cz < 1e-12) continue;
    for (let k = 0; k < 9; k++) out.push(src[i + k]);
  }
  return out;
}
function flipTris(a) { for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; } return a; }
function buildLathe(n, D) {
  const mods = n.mods || {}; const keyAt = {}; for (const k in D.corners) keyAt[D.corners[k]] = k;
  let { pts } = roundPoly(D.prof, D.prof.map((_, i) => keyAt[i] && mods[keyAt[i]]), D.closed);
  const seg = Math.max(12, Math.round(D.seg / 2) * 2); const caps = [];
  if (!D.closed) {
    // un estremo sull'asse con il vicino alla stessa quota è un tappo piatto: lo costruisco a parte (niente ventagli degeneri)
    if (pts.length > 2 && pts[0][0] < 1e-6 && Math.abs(pts[1][1] - pts[0][1]) < 1e-6) { caps.push({ r: pts[1][0], z: pts[1][1], s: -1 }); pts = pts.slice(1); }
    const L = pts.length; if (L > 2 && pts[L - 1][0] < 1e-6 && Math.abs(pts[L - 2][1] - pts[L - 1][1]) < 1e-6) { caps.push({ r: pts[L - 2][0], z: pts[L - 2][1], s: 1 }); pts = pts.slice(0, -1); }
  }
  const arr = pts.map(p => new THREE.Vector2(Math.max(0, p[0]), p[1])); if (D.closed) arr.push(arr[0].clone());
  let side = cleanTris(new THREE.LatheGeometry(arr, seg).rotateX(Math.PI / 2));
  const capArr = [];
  for (const c of caps) {
    const sh = new THREE.Shape(); for (let i = 0; i < seg; i++) { const f = 2 * Math.PI * i / seg, x = c.r * Math.sin(f), y = -c.r * Math.cos(f); i ? sh.lineTo(x, y) : sh.moveTo(x, y); } sh.closePath();
    let cg = new THREE.ShapeGeometry(sh); if (c.s < 0) cg.rotateY(Math.PI); cg.translate(0, 0, c.z); capArr.push(...cleanTris(cg));
  }
  const build = a => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g; };
  let g = build([...side, ...capArr]);
  if (signedVol(g) < 0) g = build([...flipTris(side), ...capArr]);
  g.computeVertexNormals();
  return g;
}

/* spigoli "veri": tra facce con angolo > soglia. Le suddivisioni interne create dalle booleane
   (giunzioni a T sulle facce piane) non vengono disegnate. */
/* normali «a spigolo»: in ogni angolo di triangolo media le facce vicine entro thr gradi, pesate per area.
   Col peso per area una faccia piana grande resta piatta anche dove tocca un raccordo (niente effetto piramide),
   e i triangoli a scaglia dei tagli non contano. Restituisce una geometria senza indice. */
function creasedNormals(geo, thr = 30) {
  const p = (geo.index ? geo.toNonIndexed() : geo).attributes.position.array.slice(), T = p.length / 9, cosT = Math.cos(thr * D2R);
  const F = new Float64Array(T * 4), groups = new Map(), key = i => Math.round(p[i] * 1e4) + ',' + Math.round(p[i + 1] * 1e4) + ',' + Math.round(p[i + 2] * 1e4);
  for (let t = 0; t < T; t++) {
    const i = t * 9, ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, l = Math.hypot(cx, cy, cz) || 1e-30;
    F[t * 4] = cx / l; F[t * 4 + 1] = cy / l; F[t * 4 + 2] = cz / l; F[t * 4 + 3] = l / 2;
    for (let k = 0; k < 3; k++) { const kk = key(i + k * 3); let g = groups.get(kk); if (!g) groups.set(kk, g = []); g.push(t); }
  }
  const nrm = new Float32Array(p.length);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
    const i = t * 9 + k * 3, g = groups.get(key(i)); let x = 0, y = 0, z = 0;
    for (const f of g) { const d = F[f * 4] * F[t * 4] + F[f * 4 + 1] * F[t * 4 + 1] + F[f * 4 + 2] * F[t * 4 + 2]; if (d < cosT && f !== t) continue; const w = F[f * 4 + 3] + 1e-9; x += F[f * 4] * w; y += F[f * 4 + 1] * w; z += F[f * 4 + 2] * w; }
    const l = Math.hypot(x, y, z) || 1; nrm[i] = x / l; nrm[i + 1] = y / l; nrm[i + 2] = z / l;
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); return out;
}
function featureEdges(geo, thr = 30) {
  const p = (geo.index ? geo.toNonIndexed() : geo).attributes.position.array, cosT = Math.cos(thr * D2R), T = p.length / 9;
  const q = i => Math.round(p[i] * 1e3) + ',' + Math.round(p[i + 1] * 1e3) + ',' + Math.round(p[i + 2] * 1e3);
  const N = new Float64Array(T * 3), map = new Map(), out = [];
  const dot = (s, t) => N[s * 3] * N[t * 3] + N[s * 3 + 1] * N[t * 3 + 1] + N[s * 3 + 2] * N[t * 3 + 2];
  for (let t = 0; t < T; t++) {
    const i = t * 9, ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, l = Math.hypot(cx, cy, cz);
    const e2 = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2);
    if (l * l < 1e-14 || l * l < 4e-6 * e2) continue;   // triangolo a scaglia (largo < 2 µm, resta dai tagli): normale inaffidabile, non conta per gli spigoli
    N[t * 3] = cx / l; N[t * 3 + 1] = cy / l; N[t * 3 + 2] = cz / l;
    const K = [q(i), q(i + 3), q(i + 6)];
    for (let e = 0; e < 3; e++) { const kx = K[e], ky = K[(e + 1) % 3]; if (kx === ky) continue; const k = kx < ky ? kx + '|' + ky : ky + '|' + kx; const en = map.get(k); if (en) en.f.push(t); else map.set(k, { a: i + e * 3, b: i + (e + 1) % 3 * 3, f: [t] }); }
  }
  const push = en => out.push(p[en.a], p[en.a + 1], p[en.a + 2], p[en.b], p[en.b + 1], p[en.b + 2]);
  const loose = new Map();
  for (const en of map.values()) {
    if (en.f.length === 2) { if (dot(en.f[0], en.f[1]) < cosT) push(en); }
    else if (en.f.length > 2) push(en);
    else {
      const A = V3(p[en.a], p[en.a + 1], p[en.a + 2]), B = V3(p[en.b], p[en.b + 1], p[en.b + 2]); const d = B.clone().sub(A).normalize();
      if (d.x < -1e-9 || (Math.abs(d.x) < 1e-9 && (d.y < -1e-9 || (Math.abs(d.y) < 1e-9 && d.z < 0)))) d.negate();
      const P0 = A.clone().addScaledVector(d, -A.dot(d));
      const k = [d.x, d.y, d.z].map(v => Math.round(v * 200)).join(',') + '|' + [P0.x, P0.y, P0.z].map(v => Math.round(v * 20)).join(',');
      const t0 = A.dot(d), t1 = B.dot(d); en.t0 = Math.min(t0, t1); en.t1 = Math.max(t0, t1);
      if (!loose.has(k)) loose.set(k, []); loose.get(k).push(en);
    }
  }
  for (const list of loose.values()) for (const e of list) for (const o of list) {
    if (o === e || dot(e.f[0], o.f[0]) >= cosT) continue;
    if (Math.min(e.t1, o.t1) - Math.max(e.t0, o.t0) > 1e-4) { push(e); break; }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g;
}
function buildGeo(n, D) {
  const p = n.p; let g, smooth = true;
  if (n.type === 'box' && p.r > 0.05) { g = new RoundedBoxGeometry(p.w, p.d, p.h, 4, Math.min(p.r, Math.min(p.w, p.d, p.h) / 2 - 0.01)); smooth = false; }
  else if (D.k === 'prof') g = buildProf(n, D);
  else if (D.k === 'lathe') g = buildLathe(n, D);
  else if (n.type === 'sphere') { g = new THREE.SphereGeometry(p.r, 48, 32); smooth = false; }
  else if (n.type === 'torus') { g = new THREE.TorusGeometry(p.R, Math.min(p.r, p.R * 0.99), 24, 72); smooth = false; }
  else if (n.type === 'mesh') { const m = meshStore[n.mid]; g = m ? m.geo.clone().scale(p.sx, p.sy, p.sz) : new THREE.BoxGeometry(1, 1, 1); if (m && !D.tap && !D.wall) g = meshShade(g); smooth = false; }
  else g = new THREE.BoxGeometry(10, 10, 10);
  if (D.tap) { tapGeo(g, D); if (!smooth) g.computeVertexNormals(); }
  if (D.wall) { if (g.attributes.normal) g.deleteAttribute('normal'); wallPrep(g, D); g = wallGeo(g, D); smooth = true; }
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (smooth) g = creasedNormals(g, 32); else if (!g.attributes.normal) g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}
function edgeLines(n, D) {
  const E = [];
  if (D.k === 'prof') {
    const N = D.pts.length, h = D.h, ch = D.ch;
    D.pts.forEach((P, i) => { if (!ch.smooth[i]) E.push({ id: 'v' + i, pts: [V3(P[0], P[1], -h / 2), V3(P[0], P[1], h / 2)] }); });
    for (const s in ch.list) { const poly = [...ch.list[s], chainEnd(ch, s, N)].map(i => D.pts[i]);
      E.push({ id: 't' + s, pts: poly.map(P => V3(P[0], P[1], h / 2)) }, { id: 'b' + s, pts: poly.map(P => V3(P[0], P[1], -h / 2)) }); }
    if (D.map) E.forEach(e => e.pts.forEach(v => v.applyMatrix4(D.map)));
  } else if (D.k === 'lathe') {
    for (const k in D.corners) { const [r, z] = D.prof[D.corners[k]]; if (r < 0.01) continue; const pts = []; for (let i = 0; i <= 64; i++) { const a = i / 64 * Math.PI * 2; pts.push(V3(r * Math.cos(a), r * Math.sin(a), z)); } E.push({ id: k, pts }); }
  }
  if (D.tap) E.forEach(e => e.pts.forEach(v => tapV(D, v)));
  if (D.wall) E.forEach(e => e.pts = wallPts(e.pts, D));
  return E;
}
const gcache = new Map();
const dropGeo = e => { e.g.dispose(); e.edges.dispose(); };
function clearGeoCache() { gcache.forEach(dropGeo); gcache.clear(); }
function geoOf(n) {
  const k = JSON.stringify([n.type, n.p, n.pts, n.mods, n.mid, n.tap, n.wall]);
  let e = gcache.get(k);
  if (e) { gcache.delete(k); gcache.set(k, e); return e; }   // in coda = usata di recente
  const D = describe(n), g = buildGeo(n, D); e = { g, D, E: edgeLines(n, D), edges: n.type === 'mesh' && !D.tap && !D.wall ? regionEdges(g) : featureEdges(g, 28) }; gcache.set(k, e);
  if (gcache.size > 200) { const [k0, e0] = gcache.entries().next().value; gcache.delete(k0); dropGeo(e0); }
  return e;
}
const quatOf = n => new THREE.Quaternion().setFromEuler(new THREE.Euler(n.rot[0] * D2R, n.rot[1] * D2R, n.rot[2] * D2R));
function matOf(n) { return new THREE.Matrix4().compose(V3(...n.pos), quatOf(n), V3(1, 1, 1)); }
function setFromMatrix(n, M) { const p = V3(), q = new THREE.Quaternion(), s = V3(); M.decompose(p, q, s); const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); n.pos = [r2(p.x), r2(p.y), r2(p.z)]; n.rot = [r2(e.x / D2R), r2(e.y / D2R), r2(e.z / D2R)]; }
function boxOfNode(n) { return geoOf(n).g.boundingBox.clone().applyMatrix4(matOf(n)); }
function modelBox(includeHoles = false, list = S.nodes) { const b = new THREE.Box3(); list.forEach(n => { if (includeHoles || !n.hole) b.union(boxOfNode(n)) }); return b; }
function sizeOf(n) { const b = geoOf(n).g.boundingBox; return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z]; }

/* ============ facce ============ */
function quadGeo(list) { // list di [a,b,c,d] Vector3
  const arr = []; list.forEach(([a, b, c, d]) => arr.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray()));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return g;
}
function sideQuad(P, Q, h, ns, off = 0.03) { const o = V3(ns[0] * off, ns[1] * off, 0); return [V3(P[0], P[1], -h / 2).add(o), V3(Q[0], Q[1], -h / 2).add(o), V3(Q[0], Q[1], h / 2).add(o), V3(P[0], P[1], h / 2).add(o)]; }
function segNormal(P, Q) { const dx = Q[0] - P[0], dy = Q[1] - P[1], L = Math.hypot(dx, dy) || 1; return [dy / L, -dx / L]; }
/* ============ facce vere delle mesh (STL, oggetti forati): regioni di triangoli vicini con normali simili ============
   id 'rp<t>' = faccia piana, 'rc<t>' = superficie curva (t = primo triangolo della regione) */
const meshRegCache = new WeakMap(), mkey = v => `${Math.round(v.x * 1e3)},${Math.round(v.y * 1e3)},${Math.round(v.z * 1e3)}`;
function meshRegions(g) {
  /* facce di una mesh: triangoli vicini con normali simili (< 16°). I triangoli sottilissimi che restano lungo i tagli
     (larghi < 0,01 mm) hanno una normale poco affidabile: non decidono niente, vanno alla faccia con cui hanno il lato più lungo.
     Alla fine le facce piane vicine sullo stesso piano si uniscono (così una «riga» non divide mai una faccia). */
  let R = meshRegCache.get(g); if (R) return R;
  const pos = g.getAttribute('position'), ix = g.index, T = Math.floor((ix ? ix.count : pos.count) / 3), P = k => V3().fromBufferAttribute(pos, ix ? ix.getX(k) : k);
  const nrm = new Float32Array(T * 3), area = new Float32Array(T), sl = new Uint8Array(T), edges = new Map(), A = V3(), B = V3(), off = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    const a = P(3 * t), b = P(3 * t + 1), c = P(3 * t + 2), cr = A.subVectors(b, a).cross(B.subVectors(c, a)), l = cr.length();
    const L = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    area[t] = l / 2; if (l > 0) cr.divideScalar(l); nrm[3 * t] = cr.x; nrm[3 * t + 1] = cr.y; nrm[3 * t + 2] = cr.z; off[t] = cr.dot(a);
    if (l < 1e-9 || l / (L || 1) < 0.01) sl[t] = 1;
    const ps = [a, b, c], ks = [mkey(a), mkey(b), mkey(c)];
    for (let e = 0; e < 3; e++) { const k1 = ks[e], k2 = ks[(e + 1) % 3]; if (k1 === k2) continue; const ek = k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1; let E = edges.get(ek); if (!E) edges.set(ek, E = { t: [], len: ps[e].distanceTo(ps[(e + 1) % 3]), a: ps[e], b: ps[(e + 1) % 3] }); E.t.push(t); }
  }
  const par = new Int32Array(T); for (let i = 0; i < T; i++) par[i] = i;
  const find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[Math.max(a, b)] = Math.min(a, b); };
  const cosT = Math.cos(16 * D2R), dotT = (a, b) => nrm[3 * a] * nrm[3 * b] + nrm[3 * a + 1] * nrm[3 * b + 1] + nrm[3 * a + 2] * nrm[3 * b + 2];
  for (const E of edges.values()) { const L = E.t; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (!sl[a] && !sl[b] && dotT(a, b) > cosT) join(a, b); } }
  /* triangoli veri separati solo da file di triangoli ad ago (restano lungo i tagli delle booleane): se le normali sono simili
     sono la stessa faccia, altrimenti l'ago disegnerebbe una riga in mezzo a una superficie curva */
  const sp = new Int32Array(T); for (let i = 0; i < T; i++) sp[i] = i;
  const sfind = i => { while (sp[i] !== i) { sp[i] = sp[sp[i]]; i = sp[i]; } return i; };
  for (const E of edges.values()) { const L = E.t; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (sl[L[i]] && sl[L[j]]) { const a = sfind(L[i]), b = sfind(L[j]); if (a !== b) sp[Math.max(a, b)] = Math.min(a, b); } }
  const near = new Map();
  for (const E of edges.values()) for (const s of E.t) { if (!sl[s]) continue; const c = sfind(s); for (const x of E.t) if (!sl[x]) { let a = near.get(c); if (!a) near.set(c, a = []); if (a.length < 300 && !a.includes(x)) a.push(x); } }
  for (const a of near.values()) for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (dotT(a[i], a[j]) > cosT) join(a[i], a[j]);
  /* triangoli sottili: alla faccia del vicino col lato in comune più lungo (anche a catena) */
  const done = new Uint8Array(T); for (let t = 0; t < T; t++) if (!sl[t]) done[t] = 1;
  for (let pass = 0, left = true; pass < 8 && left; pass++) { left = false; const best = new Map();
    for (const E of edges.values()) for (const a of E.t) { if (done[a]) continue; for (const b of E.t) if (b !== a && done[b]) { const cur = best.get(a); if (!cur || E.len > cur.len) best.set(a, { b, len: E.len }); } }
    for (const [a, { b }] of best) { join(a, b); done[a] = 1; }
    for (let t = 0; t < T; t++) if (!done[t]) { left = true; break; } }
  /* facce piane sullo stesso piano che si toccano: una sola */
  const stat = () => { const S = new Map(); for (let t = 0; t < T; t++) { if (sl[t]) continue; const r = find(t); let s = S.get(r); if (!s) S.set(r, s = { n: V3(), d: 0, w: 0, flat: true, t0: t }); s.n.x += nrm[3 * t] * area[t]; s.n.y += nrm[3 * t + 1] * area[t]; s.n.z += nrm[3 * t + 2] * area[t]; s.d += off[t] * area[t]; s.w += area[t]; }
    for (const s of S.values()) { s.n.normalize(); s.d /= s.w || 1; }
    for (let t = 0; t < T; t++) { if (sl[t]) continue; const s = S.get(find(t)); if (nrm[3 * t] * s.n.x + nrm[3 * t + 1] * s.n.y + nrm[3 * t + 2] * s.n.z < 0.9998) s.flat = false; }
    return S; };
  const St = stat();
  for (const E of edges.values()) { if (E.t.length !== 2) continue; const ra = find(E.t[0]), rb = find(E.t[1]); if (ra === rb) continue; const sa = St.get(ra), sb = St.get(rb);
    if (sa && sb && sa.flat && sb.flat && sa.n.dot(sb.n) > 0.9998 && Math.abs(sa.d - sb.d) < 0.01) join(ra, rb); }
  const groups = new Map(); for (let t = 0; t < T; t++) { const r = find(t); let G = groups.get(r); if (!G) groups.set(r, G = []); G.push(t); }
  const of = new Int32Array(T), list = [], byId = new Map();
  for (const tris of groups.values()) {
    const real = tris.filter(t => !sl[t]), use = real.length ? real : tris;
    const n = V3(); use.forEach(t => n.add(V3(nrm[3 * t], nrm[3 * t + 1], nrm[3 * t + 2]).multiplyScalar(area[t] || 1e-9))); n.normalize();
    const planar = use.every(t => nrm[3 * t] * n.x + nrm[3 * t + 1] * n.y + nrm[3 * t + 2] * n.z > 0.9998);
    const reg = { id: (planar ? 'rp' : 'rc') + use[0], tris, planar, n }; tris.forEach(t => of[t] = list.length); list.push(reg); byId.set(reg.id, reg);
  }
  R = { of, list, byId, nrm, area, P, sl, edges }; meshRegCache.set(g, R); return R;
}
const SHADE_MAX = 300000;   // oltre questi triangoli (STL enormi) niente facce per regioni: troppo lento
/* ombre pulite: nelle facce piane la normale è quella della faccia (perfettamente piatta), nelle curve è la media
   dei triangoli della stessa faccia attorno al vertice (liscia ma con gli spigoli vivi ai bordi). Restituisce una geometria senza indice. */
function meshShade(g0) {
  const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position.array, T = p.length / 9;
  if (T > SHADE_MAX) { if (!g.attributes.normal) g.computeVertexNormals(); return g; }
  const R = meshRegions(g), out = new Float32Array(p.length), acc = new Map(), key = (i, r) => Math.round(p[i] * 1e3) + ',' + Math.round(p[i + 1] * 1e3) + ',' + Math.round(p[i + 2] * 1e3) + '|' + r;
  for (let t = 0; t < T; t++) { const r = R.of[t], reg = R.list[r]; if (reg.planar || R.sl[t]) continue; const w = R.area[t];
    for (let k = 0; k < 3; k++) { const kk = key(t * 9 + k * 3, r); let v = acc.get(kk); if (!v) acc.set(kk, v = [0, 0, 0]); v[0] += R.nrm[3 * t] * w; v[1] += R.nrm[3 * t + 1] * w; v[2] += R.nrm[3 * t + 2] * w; } }
  for (let t = 0; t < T; t++) { const r = R.of[t], reg = R.list[r];
    for (let k = 0; k < 3; k++) { const i = t * 9 + k * 3; let x, y, z;
      if (reg.planar) ({ x, y, z } = reg.n); else { const v = acc.get(key(i, r)); if (v) { const l = Math.hypot(...v) || 1; x = v[0] / l; y = v[1] / l; z = v[2] / l; } else ({ x, y, z } = reg.n); }
      out[i] = x; out[i + 1] = y; out[i + 2] = z; } }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}
/* spigoli disegnati = confini tra facce vere (mai righe dentro una faccia) */
function regionEdges(g) {
  const T = (g.index ? g.index.count : g.attributes.position.count) / 3; if (T > SHADE_MAX) return featureEdges(g, 30);
  const R = meshRegions(g), out = [];
  for (const E of R.edges.values()) { const rs = new Set(E.t.map(t => R.of[t])); if (rs.size > 1 || E.t.length === 1) out.push(E.a.x, E.a.y, E.a.z, E.b.x, E.b.y, E.b.z); }
  const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return e;
}
function meshFaceInfo(n, fid, g) {
  const R = meshRegions(g), reg = R.byId.get(fid); if (!reg) return null;
  const { nrm, area, P } = R, tn = t => V3(nrm[3 * t], nrm[3 * t + 1], nrm[3 * t + 2]);
  let big = reg.tris[0]; reg.tris.forEach(t => { if (area[t] > area[big]) big = t; });
  const arr = [], c = V3(); let A = 0;
  reg.tris.forEach(t => { const off = tn(t).multiplyScalar(0.03); for (let e = 0; e < 3; e++) { const p = P(3 * t + e); arr.push(p.x + off.x, p.y + off.y, p.z + off.z); c.addScaledVector(p, area[t] / 3); } A += area[t]; });
  if (A > 0) c.divideScalar(A);
  const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const pos = g.getAttribute('position'), all = i => V3().fromBufferAttribute(pos, i);
  const basis = nn => { let u = V3(1, 0, 0).addScaledVector(nn, -nn.x); if (u.lengthSq() < 0.05) u = V3(0, 1, 0).addScaledVector(nn, -nn.y); u.normalize(); return [u, V3().crossVectors(nn, u).normalize()]; };
  const ext = (dir, pts) => { let lo = Infinity, hi = -Infinity; pts.forEach(p => { const d = p.dot(dir); lo = Math.min(lo, d); hi = Math.max(hi, d); }); return [lo, hi]; };
  const rp = []; reg.tris.forEach(t => { for (let e = 0; e < 3; e++) rp.push(P(3 * t + e)); });
  if (reg.planar) {
    const nn = V3(); reg.tris.forEach(t => nn.addScaledVector(tn(t), area[t])); nn.normalize();
    const [u, v] = basis(nn), [a0, a1] = ext(u, rp), [b0, b1] = ext(v, rp);
    // spessore: dal centro del triangolo più grande verso l'interno fino alla prima superficie (ripiego: ingombro lungo la normale)
    const o = P(3 * big).add(P(3 * big + 1)).add(P(3 * big + 2)).divideScalar(3), ray = new THREE.Ray(o.clone().addScaledVector(nn, -1e-4), nn.clone().negate()), hit = V3(), inR = new Set(reg.tris);
    let th = Infinity; for (let t = 0; t < R.area.length; t++) { if (inR.has(t) || R.area[t] < 1e-7) continue; if (ray.intersectTriangle(P(3 * t), P(3 * t + 1), P(3 * t + 2), false, hit)) th = Math.min(th, hit.distanceTo(o)); }
    if (!isFinite(th)) { let lo = Infinity; for (let i = 0; i < pos.count; i++) lo = Math.min(lo, all(i).dot(nn)); th = c.dot(nn) - lo; }
    return { c, n: nn, a: a1 - a0, b: b1 - b0, t: th, og, edges: [], label: 'Faccia piana' };
  }
  // superficie curva: se è un cilindro (foro o perno) trova asse, centro e raggio
  const n1 = tn(big); let n2 = n1, md = 2; reg.tris.forEach(t => { if (area[t] < 1e-7) return; const d = Math.abs(tn(t).dot(n1)); if (d < md) { md = d; n2 = tn(t); } });
  const ax = V3().crossVectors(n1, n2); let cyl = null;
  if (ax.length() > 0.3) {
    ax.normalize();
    if (reg.tris.every(t => area[t] < 1e-7 || Math.abs(tn(t).dot(ax)) < 0.08)) {
      const [u, v] = basis(ax); let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0, N = 0;
      rp.forEach(p => { const x = p.dot(u), y = p.dot(v), z = x * x + y * y; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z; N++; });
      const M3 = new THREE.Matrix3().set(sxx, sxy, sx, sxy, syy, sy, sx, sy, N), det = M3.determinant();
      if (Math.abs(det) > 1e-9) {
        const s = V3(-sxz, -syz, -sz).applyMatrix3(M3.clone().invert()), cx = -s.x / 2, cy = -s.y / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - s.z));
        const [h0, h1] = ext(ax, rp), ctr = u.clone().multiplyScalar(cx).addScaledVector(v, cy).addScaledVector(ax, (h0 + h1) / 2);
        const inner = reg.tris.reduce((acc, t) => { const q = P(3 * t).sub(ctr); q.addScaledVector(ax, -q.dot(ax)); return acc + tn(t).dot(q) * area[t]; }, 0) < 0;
        if (r > 0.05 && r < 1e5) cyl = { ax, ctr, r, inner, h: h1 - h0 };
      }
    }
  }
  const bc = P(3 * big).add(P(3 * big + 1)).add(P(3 * big + 2)).divideScalar(3);
  if (cyl) return { c: bc, n: n1, a: 2 * cyl.r, b: cyl.h, t: cyl.r, og, edges: [], cyl, label: (cyl.inner ? 'Foro' : 'Superficie cilindrica') + ' ⌀ ' + fmt(2 * cyl.r) };
  const [u, v] = basis(n1), [a0, a1] = ext(u, rp), [b0, b1] = ext(v, rp);
  return { c: bc, n: n1, a: a1 - a0, b: b1 - b0, t: 0, og, edges: [], label: 'Faccia curva' };
}
/* sposta i vertici della regione (nel sistema del corpo, già scalato) con fn; la mesh nuova va in un nuovo mid (annulla resta possibile) */
function meshEditRegion(n, fid, fn, pred) {   // pred(v): il vertice sta sulla superficie (prende anche i vertici dei bordi usati solo dalle facce vicine)
  const g = geoOf(n).g, R = meshRegions(g), reg = R.byId.get(fid), src = meshStore[n.mid]?.geo; if (!reg || !src) return false;
  const keys = new Set(); reg.tris.forEach(t => { for (let e = 0; e < 3; e++) keys.add(mkey(R.P(3 * t + e))); });
  const on = pred || (v => keys.has(mkey(v)));
  const s = [n.p.sx, n.p.sy, n.p.sz], out = src.clone(), op = out.getAttribute('position'), v = V3();
  for (let i = 0; i < op.count; i++) { v.set(op.getX(i) * s[0], op.getY(i) * s[1], op.getZ(i) * s[2]); if (!on(v)) continue; const w = fn(v.clone()); op.setXYZ(i, w.x / s[0], w.y / s[1], w.z / s[2]); }
  op.needsUpdate = true; if (out.getAttribute('normal')) out.deleteAttribute('normal'); out.computeVertexNormals();
  const mid = uid(); meshStore[mid] = { geo: out }; n.mid = mid;
  return true;
}
function meshPush(n, fid, delta) {
  const fi = faceInfo(n, fid); if (!fi) return;
  const R = meshRegions(geoOf(n).g), reg = R.byId.get(fid); if (!reg) return;
  const rp = []; reg.tris.forEach(t => { for (let e = 0; e < 3; e++) rp.push(R.P(3 * t + e)); });
  if (fid.startsWith('rp')) return meshPushPlane(n, R, reg, fi, delta);
  const c = fi.cyl; if (!c) return;
  const nr = Math.max(0.2, c.r + (c.inner ? -delta : delta)), h2 = c.h / 2 + 1e-3;
  if (MF && Math.abs(nr - c.r) > 1e-4) {   // con Manifold: cilindro/anello sottratto o aggiunto (la triangolazione resta pulita)
    const seg = 96, tool = (ri, ro, hh) => { const pr = ri > 0 ? [[ri, -hh / 2], [ro, -hh / 2], [ro, hh / 2], [ri, hh / 2], [ri, -hh / 2]] : [[0, -hh / 2], [ro, -hh / 2], [ro, hh / 2], [0, hh / 2]];
      const g = new THREE.LatheGeometry(pr.map(q => new THREE.Vector2(q[0], q[1])), seg); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), c.ax)); g.translate(c.ctr.x, c.ctr.y, c.ctr.z); return g; };
    const grow = c.inner ? nr > c.r : nr < c.r;   // togli materiale? (foro più largo o perno più sottile)
    const base = geoOf(n).g, t = c.inner ? (grow ? tool(0, nr, c.h + 0.02) : tool(nr, c.r + 0.05, c.h)) : (grow ? tool(nr, c.r + 0.5, c.h) : tool(0, nr, c.h));
    const res = grow ? mfBool([base], [t]) : mfBool([base, t]); t.dispose();
    if (res) {
      res.computeVertexNormals(); const mid = uid(); meshStore[mid] = { geo: res }; n.mid = mid; n.p = { sx: 1, sy: 1, sz: 1 };
      const g2 = geoOf(n).g, R2 = meshRegions(g2); let nf = null;   // ritrova la nuova parete cilindrica
      for (const r of R2.list) { if (r.planar) continue; const f2 = meshFaceInfo(n, r.id, g2)?.cyl; if (f2 && Math.abs(f2.r - nr) < 0.02 * Math.max(1, nr) && f2.ctr.distanceTo(c.ctr) < 0.05 + c.h / 2) { nf = r.id; break; } }
      meshRemap(n, R, R2, cur => cur === fid ? nf : null);
      return;
    }
  }
  const onCyl = v => { const q = v.clone().sub(c.ctr), al = q.dot(c.ax); if (Math.abs(al) > h2) return false; return Math.abs(q.addScaledVector(c.ax, -al).length() - c.r) < 3e-3 * Math.max(1, c.r); };
  meshEditRegion(n, fid, v => { const w = v.clone().sub(c.ctr), al = w.dot(c.ax), rad = w.addScaledVector(c.ax, -al), l = rad.length() || 1; return c.ctr.clone().addScaledVector(c.ax, al).addScaledVector(rad, nr / l); }, onCyl);
}
/* dopo una booleana sulla mesh: ogni vecchio id di faccia punta alla regione nuova corrispondente (facce piane: stessa normale e stesso piano, la più vicina) */
function meshPlaneSig(R, reg) {
  const nn = V3(), c = V3(); let A = 0; reg.tris.forEach(t => { const a = R.area[t]; nn.x += R.nrm[3 * t] * a; nn.y += R.nrm[3 * t + 1] * a; nn.z += R.nrm[3 * t + 2] * a; c.add(R.P(3 * t).add(R.P(3 * t + 1)).add(R.P(3 * t + 2)).multiplyScalar(a / 3)); A += a; });
  nn.normalize(); if (A > 0) c.divideScalar(A); return { nn, c, d: c.dot(nn) };
}
function meshRemap(n, R1, R2, special) {
  const sig2 = R2.list.filter(r => r.planar).map(r => [r.id, meshPlaneSig(R2, r)]), memo = new Map();
  const to = id => { if (memo.has(id)) return memo.get(id); let nw = special(id); const reg = R1.byId.get(id);
    if (!nw && reg?.planar) { const a = meshPlaneSig(R1, reg); let best = Infinity; for (const [k, b] of sig2) { if (a.nn.dot(b.nn) < 0.9998 || Math.abs(a.d - b.d) > 2e-3) continue; const dd = a.c.distanceToSquared(b.c); if (dd < best) { best = dd; nw = k; } } }
    memo.set(id, nw || null); return nw || null; };
  if (S.sel === n.id && S.face) S.face = to(S.face);   // la faccia scelta segue la mesh nuova (se non c'è più, checkFsel la toglie)
  S.fsel = S.fsel.map(f => f.id === n.id ? { ...f, fid: to(f.fid) } : f).filter(f => f.fid);
}
/* sposta una faccia piana come in un CAD: la faccia trasla lungo la normale, le facce piane vicine si allungano o accorciano restando nel loro piano.
   Ogni vertice della faccia si muove del minimo che rispetta tutti i piani a cui appartiene; se un triangolo si ribalterebbe lo spostamento viene ridotto. */
function meshPushPlane(n, R, reg, fi, delta) {
  const nF = fi.n, planes = new Map();   // chiave vertice → piani (normali) delle regioni piane che lo toccano
  for (const r of R.list) { if (!r.planar) continue; const nn = V3(); r.tris.forEach(t => { nn.x += R.nrm[3 * t] * R.area[t]; nn.y += R.nrm[3 * t + 1] * R.area[t]; nn.z += R.nrm[3 * t + 2] * R.area[t]; }); nn.normalize();
    r.tris.forEach(t => { for (let e = 0; e < 3; e++) { const k = mkey(R.P(3 * t + e)); let L = planes.get(k); if (!L) planes.set(k, L = []); if (!L.some(m => m.r === r)) L.push({ r, n: nn }); } }); }
  const curved = new Set(); R.list.forEach(r => { if (!r.planar) r.tris.forEach(t => { for (let e = 0; e < 3; e++) curved.add(mkey(R.P(3 * t + e))); }); });
  const dirs = new Map();   // chiave → spostamento per 1 mm
  reg.tris.forEach(t => { for (let e = 0; e < 3; e++) {
    const k = mkey(R.P(3 * t + e)); if (dirs.has(k)) continue;
    const rows = [nF.clone()], rhs = [1];
    if (!curved.has(k)) for (const m of planes.get(k) || []) { if (m.r === reg) continue; let q = m.n.clone(); rows.forEach(w => q.addScaledVector(w, -q.dot(w) / w.lengthSq())); if (q.length() < 0.05 || rows.length >= 3) continue; rows.push(m.n.clone()); rhs.push(0); }
    // soluzione di norma minima di N·δ = rhs
    const N = rows.length, G = []; for (let a = 0; a < N; a++) { G.push([]); for (let b = 0; b < N; b++) G[a].push(rows[a].dot(rows[b])); }
    let lam; if (N === 1) lam = [1 / G[0][0]]; else if (N === 2) { const det = G[0][0] * G[1][1] - G[0][1] * G[1][0]; lam = [G[1][1] / det, -G[1][0] / det]; } else { const M3 = new THREE.Matrix3().set(...G[0], ...G[1], ...G[2]); if (Math.abs(M3.determinant()) < 1e-9) lam = [1]; else { const v = V3(1, 0, 0).applyMatrix3(M3.invert()); lam = [v.x, v.y, v.z]; } }
    const dv = V3(); lam.forEach((l, a) => dv.addScaledVector(rows[a], l)); if (dv.length() > 20) dv.copy(nF);   // piani quasi paralleli: niente spostamenti enormi
    dirs.set(k, dv);
  } });
  // riduce lo spostamento se qualche triangolo si ribalta o si schiaccia
  const T = R.area.length, okAt = d => { const A = V3(), B = V3(); for (let t = 0; t < T; t++) { if (R.area[t] < 1e-6) continue; const p = [0, 1, 2].map(e => { const q = R.P(3 * t + e), m = dirs.get(mkey(q)); return m ? q.addScaledVector(m, d) : q; }); if (!p.some((q, e) => dirs.has(mkey(R.P(3 * t + e))))) continue;
      const cr = A.subVectors(p[1], p[0]).cross(B.subVectors(p[2], p[0])); if (cr.length() < 1e-6 || cr.normalize().dot(V3(R.nrm[3 * t], R.nrm[3 * t + 1], R.nrm[3 * t + 2])) < 0.5) return false; } return true; };
  let d = delta; if (!okAt(d)) { let lo = 0, hi = 1; for (let it = 0; it < 24; it++) { const m = (lo + hi) / 2; if (okAt(delta * m)) lo = m; else hi = m; } d = delta * lo * 0.98; if (Math.abs(d) < 1e-3) { toast('La faccia non si può spostare così: le facce vicine si incrocerebbero'); return; } toast('Spostamento ridotto a ' + fmt(Math.abs(d)) + ' mm: oltre, le facce vicine si incrocerebbero'); }
  meshEditRegion(n, reg.id, v => v.addScaledVector(dirs.get(mkey(v)), d), v => dirs.has(mkey(v)));
}
function faceIds(n) {
  const D = geoOf(n).D;
  if (D.k === 'prof') return ['top', 'bot', ...Object.keys(D.ch.list).map(s => 's' + s)];
  if (D.k === 'lathe') return [...('top' in D.corners || 'to' in D.corners ? ['top'] : []), 'bot', 'side', ...(n.type === 'tube' ? ['inner'] : [])];
  if (D.k === 'mesh') return [...meshRegions(geoOf(n).g).list.map(r => r.id), 'x+', 'x-', 'y+', 'y-', 'z+', 'z-'];
  return ['surf'];
}
const hasGroupSel = (n, fid) => geoOf(n).D.k === 'prof' && /^s\d+$/.test(fid);
function faceInfo(n, fid) {
  const { D, g } = geoOf(n); const p = n.p; let o;
  if (D.k === 'prof') {
    const pts = D.pts, h = D.h, N = pts.length; const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const bx = [Math.min(...xs), Math.max(...xs)], by = [Math.min(...ys), Math.max(...ys)];
    const ext = ns => { const d = pts.map(q => q[0] * ns[0] + q[1] * ns[1]); return Math.max(...d) - Math.min(...d); };
    if (fid === 'top' || fid === 'bot') { const s = fid === 'top' ? 1 : -1;
      o = { c: V3((bx[0] + bx[1]) / 2, (by[0] + by[1]) / 2, s * h / 2), n: V3(0, 0, s), a: bx[1] - bx[0], b: by[1] - by[0], t: h, og: new THREE.ShapeGeometry(shapeFromPts(pts)).translate(0, 0, s * (h / 2 + 0.03)), edges: pts.map((_, i) => (s > 0 ? 't' : 'b') + i) };
    } else if (fid === 'sides') {
      const quads = pts.map((P, i) => { const Q = pts[(i + 1) % N]; return sideQuad(P, Q, h, segNormal(P, Q)); });
      const ns = segNormal(pts[0], pts[1]); let per = 0; pts.forEach((P, i) => { const Q = pts[(i + 1) % N]; per += Math.hypot(Q[0] - P[0], Q[1] - P[1]); });
      const nf = Object.keys(D.ch.list).length;
      o = { c: V3((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2, 0), n: V3(ns[0], ns[1], 0), a: per, b: h, t: Math.max(bx[1] - bx[0], by[1] - by[0]), og: quadGeo(quads), edges: pts.map((_, i) => 'v' + i).filter((_, i) => !D.ch.smooth[i]), group: true, label: nf > 1 ? `Tutte le ${nf} facce laterali` : 'Tutta la parete laterale' };
    } else { const ch = D.ch, s = ch.of[+fid.slice(1) % N], idx = ch.list[s], e = chainEnd(ch, s, N), mid = idx[idx.length >> 1];
      const P = pts[mid], Q = pts[(mid + 1) % N], ns = segNormal(P, Q); let len = 0;
      const quads = idx.map(i => { const A = pts[i], B = pts[(i + 1) % N]; len += Math.hypot(B[0] - A[0], B[1] - A[1]); return sideQuad(A, B, h, segNormal(A, B)); });
      o = { c: V3((P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, 0), n: V3(ns[0], ns[1], 0), a: len, b: h, t: ext(ns), og: quadGeo(quads), edges: [...new Set([s, e].filter(i => !ch.smooth[i]).map(i => 'v' + i)), 't' + s, 'b' + s], label: idx.length > 1 ? 'Faccia curva' : null, seg: [P, Q] }; }
    if (fid === 'sides') o.seg = [pts[0], pts[1]];
    if (D.tap) tapFace(o, D, (P, z) => V3(P[0], P[1], z));
    if (D.map) { o.c.applyMatrix4(D.map); o.n.applyMatrix4(D.map); o.og.applyMatrix4(D.map); }
  } else if (D.k === 'lathe') {
    const h = (n.p.h), C = D.corners;
    const R = key => C[key] != null ? D.prof[C[key]][0] : 0, rb = n.type === 'tube' ? p.ro : R('bot'), rt = n.type === 'tube' ? p.ro : R('top');
    if (fid === 'top' || fid === 'bot') { const s = fid === 'top' ? 1 : -1; const tube = n.type === 'tube';
      const ro = tube ? p.ro : R(s > 0 ? 'top' : 'bot'), ri = tube ? Math.min(p.ri, p.ro - 0.1) : 0;
      o = { c: V3(0, 0, s * h / 2), n: V3(0, 0, s), a: 2 * ro, b: 2 * ro, t: h, og: (tube ? new THREE.RingGeometry(ri, ro, 64) : new THREE.CircleGeometry(Math.max(0.3, ro), 64)).translate(0, 0, s * (h / 2 + 0.03)), edges: tube ? [s > 0 ? 'to' : 'bo', s > 0 ? 'ti' : 'bi'] : [s > 0 ? 'top' : 'bot'] };
    } else if (fid === 'inner') { const ri = Math.min(p.ri, p.ro - 0.1);
      o = { c: V3(ri, 0, 0), n: V3(-1, 0, 0), a: 2 * ri, b: h, t: p.ro - ri, og: new THREE.CylinderGeometry(ri * 0.995, ri * 0.995, h, 64, 1, true).rotateX(Math.PI / 2), edges: ['ti', 'bi'], label: 'Parete interna del tubo' };
    } else {
      o = { c: V3((rb + rt) / 2, 0, 0), n: V3(1, 0, 0), a: 2 * Math.max(rb, rt), b: h, t: (rb + rt) / 2, og: new THREE.CylinderGeometry(rt * 1.004 + 0.02, rb * 1.004 + 0.02, h, 64, 1, true).rotateX(Math.PI / 2), edges: n.type === 'tube' ? ['to', 'bo'] : Object.keys(C), label: 'Superficie laterale' }; }
    if (D.tap) { if (fid === 'side') o.seg = [[rb, 0], [rt, 0]]; else if (fid === 'inner') { const ri = Math.min(p.ri, p.ro - 0.1); o.seg = [[ri, 0], [ri, 0]]; o.inner = true; } tapFace(o, D, (P, z) => V3(P[0], P[1], z)); }
  } else if (D.k === 'mesh' && fid?.[0] === 'r' && (o = meshFaceInfo(n, fid, g))) {
  } else if (D.k === 'mesh') {
    if (!/^[xyz][+-]$/.test(fid || '')) return null;   // faccia che non esiste più (mesh rifatta)
    const [sx, sy, sz] = sizeOf(n); const ax = 'xyz'.indexOf(fid[0]), s = fid[1] === '+' ? 1 : -1, dims = [sx, sy, sz];
    const c = V3(); c.setComponent(ax, s * dims[ax] / 2); const nn = V3(); nn.setComponent(ax, s); const bd = dims.slice(); bd[ax] = 0.15; const ip = [0, 1, 2].filter(i => i !== ax);
    o = { c, n: nn, a: dims[ip[0]], b: dims[ip[1]], t: dims[ax], og: new THREE.BoxGeometry(...bd).translate(c.x, c.y, c.z), edges: [] };
  } else {
    const r = n.type === 'sphere' ? p.r : p.R + p.r;
    o = { c: V3(r, 0, 0), n: V3(1, 0, 0), a: 2 * r, b: n.type === 'sphere' ? 2 * r : 2 * p.r, t: r, og: g.clone().scale(1.004, 1.004, 1.004), edges: [], label: n.type === 'sphere' ? 'Superficie sferica' : 'Superficie del toro' };
  }
  if (D.wall) { o.og = wallGeo(o.og, D); wallV(D, o.c); }
  o.fid = fid; o.label ||= faceLabel(n, o.n); return o;
}
/* adatta centro, normale, misure e sagoma evidenziata di una faccia alla deformazione */
function tapFace(o, D, at) {
  const h = D.h, top = o.fid === 'top' || o.c.z > h / 2 - 1e-3, bot = o.c.z < -h / 2 + 1e-3;
  tapV(D, o.c); tapGeo(o.og, D);
  if (top || bot) { const s = tapAt(D.tap, top ? h / 2 : -h / 2, h); o.a *= s[0]; o.b *= s[1]; return; }
  if (!o.seg) return;
  const [P, Q] = o.seg, A = tapV(D, at(P, -h / 2)), B = tapV(D, at(Q, -h / 2)), C = tapV(D, at(Q, h / 2)), Dt = tapV(D, at(P, h / 2));
  if (P[0] === Q[0] && P[1] === Q[1]) {   // parete di rivoluzione: normale nel piano XZ
    const d = C.clone().sub(A); o.n.set(d.z, 0, -d.x).normalize(); if (o.inner) o.n.negate(); o.b = d.length(); return;
  }
  const nn = B.clone().sub(A).cross(C.clone().sub(B)); if (nn.lengthSq() > 1e-12) o.n.copy(nn.normalize());
  o.b = A.clone().lerp(B, 0.5).distanceTo(Dt.clone().lerp(C, 0.5));
}
function faceLabel(n, nl) {
  const w = nl.clone().applyQuaternion(quatOf(n)); const v = [w.x, w.y, w.z]; let i = 0; for (let k = 1; k < 3; k++) if (Math.abs(v[k]) > Math.abs(v[i])) i = k;
  const names = [['sinistra', 'destra'], ['anteriore', 'posteriore'], ['inferiore', 'superiore']];
  const pure = Math.abs(v[i]) > 0.98;
  return 'Faccia ' + (pure ? names[i][v[i] > 0 ? 1 : 0] : 'inclinata, verso ' + names[i][v[i] > 0 ? 1 : 0]);
}
/* la faccia «corrispondente» su altri corpi: stesso id se è rivolta allo stesso modo (o è curva), altrimenti la più esterna
   fra quelle con la normale (nel mondo) allineata a wn. Serve per estrudere insieme più oggetti selezionati. */
const ROUND_F = ['side', 'inner', 'surf'];
function facesAlong(ids, wn, fid) {
  const out = [];
  for (const id of ids) {
    const x = node(id); if (!x || x.hole && !x.g) continue; let best = null, bs = -Infinity;
    for (const f of faceIds(x)) {
      if (ROUND_F.includes(f) || ROUND_F.includes(fid)) { if (f === fid) { best = f; break; } continue; }
      const w = worldFace(x, f); w.og?.dispose(); const d = w.wn.dot(wn); if (d < 0.98) continue;
      const sc = w.wc.dot(wn) + (f === fid ? 1e6 : 0); if (sc > bs) { bs = sc; best = f; }
    }
    if (best && canPush(x, best)) out.push({ id, fid: best });
  }
  return out;
}
function selectFacesOf(ids, n, fid) {   // stessa faccia su tutti i corpi scelti; quella cliccata resta l'ultima (è S.face)
  const w = worldFace(n, fid); w.og?.dispose();
  const list = facesAlong(ids.filter(id => id !== n.id), w.wn, fid); list.push({ id: n.id, fid });
  const miss = ids.length - list.length; clearSel();
  S.fsel = list.length > 1 ? list : []; S.sel = n.id; S.face = fid; S.level = 'face'; S.lastFace = fid;
  toast(list.length > 1 ? `Faccia scelta su ${list.length} oggetti: la freccia (o «Sposta di mm») li estrude tutti insieme${miss ? ` · ${miss} senza una faccia rivolta così` : ''}` : 'Nessun altro oggetto ha una faccia rivolta così', 2600);
}
function worldFace(n, fid) { const fi = faceInfo(n, fid); return { ...fi, wc: fi.c.clone().applyMatrix4(matOf(n)), wn: fi.n.clone().applyQuaternion(quatOf(n)).normalize() }; }
function faceFromHit(n, hit) {
  const { D } = geoOf(n); const m = meshById[n.id]; const lp = wallInv(D, m.worldToLocal(hit.point.clone())); const ln = hit.face.normal.clone();
  if (D.k === 'prof') {
    const inv = D.map ? D.map.clone().invert() : null; if (inv) { lp.applyMatrix4(inv); ln.applyMatrix4(inv); }
    tapInv(D, lp);
    if (Math.abs(ln.z) > 0.9 && Math.abs(Math.abs(lp.z) - D.h / 2) < Math.max(0.5, D.h * 0.05)) return ln.z > 0 ? 'top' : 'bot';
    const N = D.pts.length; let best = 0, bd = Infinity; const l2 = Math.hypot(ln.x, ln.y) || 1;
    for (let i = 0; i < N; i++) { const P = D.pts[i], Q = D.pts[(i + 1) % N]; const ns = segNormal(P, Q);
      const dx = Q[0] - P[0], dy = Q[1] - P[1], L2 = dx * dx + dy * dy || 1; let t = ((lp.x - P[0]) * dx + (lp.y - P[1]) * dy) / L2; t = Math.max(0, Math.min(1, t));
      let d = Math.hypot(lp.x - P[0] - dx * t, lp.y - P[1] - dy * t); d -= (ns[0] * ln.x + ns[1] * ln.y) / l2 * 0.5; if (d < bd) { bd = d; best = i; } }
    if (!D.tap && !D.wall && Math.abs(ln.z) > 0.9) return ln.z > 0 ? 'top' : 'bot';
    return 's' + D.ch.of[best];
  }
  if (D.k === 'lathe') {
    const onCap = Math.abs(Math.abs(lp.z) - n.p.h / 2) < Math.max(0.3, n.p.h * 0.03);
    if (Math.abs(ln.z) > 0.85 && (onCap || !(D.tap || D.wall))) return ln.z > 0 && faceIds(n).includes('top') ? 'top' : ln.z > 0 ? 'side' : 'bot';
    if (n.type === 'tube' && lp.x * ln.x + lp.y * ln.y < 0) return 'inner';
    return 'side';
  }
  if (D.k === 'mesh' && hit.faceIndex != null && (hit.object.geometry === geoOf(n).g || hit.object === m)) { const R = meshRegions(hit.object.geometry), r = R.list[R.of[hit.faceIndex]]; if (r) return r.id; }
  if (D.k === 'mesh') { const v = [ln.x, ln.y, ln.z]; let i = 0; for (let k = 1; k < 3; k++) if (Math.abs(v[k]) > Math.abs(v[i])) i = k; return 'xyz'[i] + (v[i] >= 0 ? '+' : '-'); }
  return 'surf';
}

/* ============ push / pull ============ */
function shiftLocal(n, dirLocal, d) { const w = dirLocal.clone().normalize().applyQuaternion(quatOf(n)).multiplyScalar(d); n.pos = n.pos.map((v, i) => r2(v + w.getComponent(i))); }
function offsetPoly(pts, idxs, delta) {
  const N = pts.length; const lines = pts.map((P, i) => { const Q = pts[(i + 1) % N]; const ns = segNormal(P, Q); const off = idxs.includes(i) ? delta : 0; const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1; return { p: [P[0] + ns[0] * off, P[1] + ns[1] * off], d: [(Q[0] - P[0]) / L, (Q[1] - P[1]) / L] }; });
  return pts.map((_, i) => { const A = lines[(i - 1 + N) % N], B = lines[i]; const cr = A.d[0] * B.d[1] - A.d[1] * B.d[0];
    if (Math.abs(cr) < 1e-6) return [r2(B.p[0]), r2(B.p[1])];
    const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / cr; return [r2(A.p[0] + A.d[0] * t), r2(A.p[1] + A.d[1] * t)]; });
}
function recenterExtrude(n) {
  const xs = n.pts.map(q => q[0]), ys = n.pts.map(q => q[1]); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (Math.abs(cx) < 1e-3 && Math.abs(cy) < 1e-3) return; n.pts = n.pts.map(q => [r2(q[0] - cx), r2(q[1] - cy)]);
  const w = V3(cx, cy, 0).applyQuaternion(quatOf(n)); n.pos = n.pos.map((v, i) => r2(v + w.getComponent(i)));
}
function canPush(n, fid) { if (!fid) return false; if (n.type === 'mesh' && /^rc/.test(fid)) return !!faceInfo(n, fid)?.cyl; if (n.type === 'wedge' && fid === 'sides') return false; return n.type !== 'torus' || fid === 'surf'; }
function pushPull(n, fid, delta) {
  const p = n.p, fi = faceInfo(n, fid), nl = fi.n.clone();
  const grow = (key, shift = true, min = 0.2) => { const cur = p[key], nv = Math.max(min, cur + delta), act = nv - cur; p[key] = r2(nv); if (shift) shiftLocal(n, nl, act / 2); return act; };
  switch (n.type) {
    case 'box':
      if (fid === 'top' || fid === 'bot') grow('h');
      else if (fid === 'sides') { p.w = r2(Math.max(0.2, p.w + 2 * delta)); p.d = r2(Math.max(0.2, p.d + 2 * delta)); }
      else grow(+fid.slice(1) % 2 ? 'w' : 'd');
      if (p.r) p.r = Math.min(p.r, Math.min(p.w, p.d, p.h) / 2); break;
    case 'prism':
      if (fid === 'top' || fid === 'bot') { grow('h'); break; }
      if (fid === 'sides') { const c = Math.cos(Math.PI / Math.round(p.n)); p.r = r2(Math.max(0.3, (p.r * c + delta) / c)); break; }
      { const D = geoOf(n).D; n.type = 'extrude'; n.pts = D.pts.map(q => q.slice()); n.p = { h: p.h }; n.name = n.name.replace(/^Prisma/, 'Prisma modificato'); }
      // prosegue come estrusione
    case 'extrude':
      if (fid === 'top' || fid === 'bot') { const cur = n.p.h, nv = Math.max(0.2, cur + delta); n.p.h = r2(nv); shiftLocal(n, nl, (nv - cur) / 2); break; }
      { const ch = chainsOf(n.pts); n.pts = offsetPoly(n.pts, fid === 'sides' ? n.pts.map((_, i) => i) : ch.list[ch.of[+fid.slice(1) % n.pts.length]], delta); delete n.sk; }
      if (polyArea(n.pts) <= 0.01) return false; recenterExtrude(n); break;
    case 'wedge': {
      if (fid === 'top' || fid === 'bot') { grow('d'); break; }
      const i = +fid.slice(1);
      if (i === 0) grow('h'); else if (i === 2) grow('w');
      else { const L = Math.hypot(p.w, p.h); const w2 = Math.max(0.2, p.w + delta * L / p.h), h2 = Math.max(0.2, p.h + delta * L / p.w);
        const dw = w2 - p.w, dh = h2 - p.h; p.w = r2(w2); p.h = r2(h2); const loc = V3(dw / 2, 0, dh / 2); const w = loc.applyQuaternion(quatOf(n)); n.pos = n.pos.map((v, k) => r2(v + w.getComponent(k))); }
      break; }
    case 'cylinder': if (fid === 'side') grow('r', false); else grow('h'); break;
    case 'cone': if (fid === 'side') { p.r1 = r2(Math.max(0.2, p.r1 + delta)); if (p.r2 > 0) p.r2 = r2(Math.max(0.2, p.r2 + delta)); } else grow('h'); break;
    case 'tube':
      if (fid === 'side') p.ro = r2(Math.max(p.ri + 0.2, p.ro + delta));
      else if (fid === 'inner') p.ri = r2(Math.min(p.ro - 0.2, Math.max(0.2, p.ri - delta)));
      else grow('h'); break;
    case 'sphere': grow('r', false); break;
    case 'torus': grow('r', false); break;
    case 'mesh': { if (fid[0] === 'r') { meshPush(n, fid, delta); break; } const ax = 'xyz'.indexOf(fid[0]), key = 's' + fid[0], cur = sizeOf(n)[ax], nv = Math.max(0.2, cur + delta); p[key] = p[key] * nv / cur; shiftLocal(n, nl, (nv - cur) / 2); break; }
    default: return false;
  }
  return true;
}

/* ============ deforma una faccia (solo quella; la opposta resta uguale) ============ */
function canDeform(n, fid) {
  if (!n || !fid) return false;
  if (n.type === 'box') return fid === 'top' || fid === 'bot' || (/^s\d$/.test(fid) && !n.tap);
  if (['prism', 'extrude', 'tube', 'cylinder'].includes(n.type)) return fid === 'top' || fid === 'bot';
  if (n.type === 'cone') return fid === 'bot' || (fid === 'top' && n.p.r2 > 0.01);
  return false;
}
const deformOn = () => S.deform && canDeform(node(S.sel), S.face);
function profBase(n) { const D = geoOf(n).D, xs = D.pts.map(q => q[0]), ys = D.pts.map(q => q[1]); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; }
/* misure attuali della faccia: a, b (o diametro per le facce tonde) e spostamento dx, dy */
function deformInfo(n, fid) {
  if (n.type === 'cylinder') return { round: true, a: 2 * n.p.r };
  if (n.type === 'cone') return { round: true, a: 2 * (fid === 'top' ? n.p.r2 : n.p.r1) };
  if (n.type === 'box' && /^s/.test(fid)) { const fi = faceInfo(n, fid); return { side: true, off: true, a: fi.a, b: fi.b, dx: 0, dy: 0 }; }
  const s = n.tap?.[fid[0]] || TAP_ID;
  if (n.type === 'tube') return { round: true, off: true, a: 2 * n.p.ro * s[0], dx: s[2], dy: s[3] };
  const [bw, bd] = profBase(n); return { off: true, a: bw * s[0], b: bd * s[1], dx: s[2], dy: s[3] };
}
/* ruota un parallelepipedo in modo che la faccia laterale scelta diventi il tappo superiore (la forma non cambia) */
function boxFaceToTop(n, fid) {
  const i = +fid.slice(1) % 4, p = n.p;
  const Nn = [V3(0, -1, 0), V3(1, 0, 0), V3(0, 1, 0), V3(-1, 0, 0)][i], X = i % 2 ? V3(0, 1, 0) : V3(1, 0, 0), Y = Nn.clone().cross(X);
  const dim = v => Math.abs(v.x) * p.w + Math.abs(v.y) * p.d + Math.abs(v.z) * p.h;
  const q = quatOf(n).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Nn)));
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); n.rot = [e.x, e.y, e.z].map(v => r2(v / D2R));
  n.p = { w: r2(dim(X)), d: r2(dim(Y)), h: r2(dim(Nn)), r: p.r };
  if (n.mods) { delete n.mods; toast('Per deformare una faccia laterale ho riorientato il corpo: i raccordi sono stati tolti', 4000); }
}
const r4 = v => Math.round(v * 1e4) / 1e4;
/* imposta le misure della faccia (v = {a, b, dx, dy}); restituisce l'id della faccia dopo la modifica (o null se è sparita) */
function deformFace(n, fid, v) {
  const p = n.p, a = Math.max(0, fin(v.a, 0));
  if (n.type === 'cylinder') {   // un cilindro con una testa diversa diventa un tronco di cono
    n.type = 'cone'; n.p = { r1: p.r, r2: p.r, h: p.h }; if (/^Cilindro/.test(n.name)) n.name = n.name.replace(/^Cilindro/, 'Tronco di cono');
    return deformFace(n, fid, v);
  }
  if (n.type === 'cone') {
    if (fid === 'bot') { p.r1 = r2(Math.max(0.1, a / 2)); return fid; }
    p.r2 = r2(a / 2); if (p.r2 < 0.05) { p.r2 = 0; if (n.mods) { delete n.mods.top; if (!Object.keys(n.mods).length) delete n.mods; } return null; }
    return fid;
  }
  if (n.type === 'box' && /^s/.test(fid)) { boxFaceToTop(n, fid); fid = 'top'; }
  const k = fid[0], dx = fin(v.dx, 0), dy = fin(v.dy, 0);
  let s;
  if (n.type === 'tube') { const sc = Math.max(0.02, a / (2 * p.ro)); s = [sc, sc, dx, dy]; }
  else { const [bw, bd] = profBase(n); s = [Math.max(0.01, a / bw), Math.max(0.01, fin(v.b, bd) / bd), dx, dy]; }
  n.tap = { ...(n.tap || {}), [k]: s.map(r4) };
  for (const c of ['t', 'b']) if (n.tap[c] && n.tap[c].every((x, j) => Math.abs(x - TAP_ID[j]) < 1e-4)) delete n.tap[c];
  if (!Object.keys(n.tap).length) delete n.tap;
  return fid;
}
function deformBy(n, fid, delta) { const di = deformInfo(n, fid); return deformFace(n, fid, { a: di.a + 2 * delta, b: di.round ? undefined : di.b + 2 * delta, dx: di.dx, dy: di.dy }); }
const deformText = (n, fid) => { if (!fid) return 'punta'; const di = deformInfo(n, fid); return di.round ? `Ø ${fmt(di.a)} mm` : `${fmt(di.a)} × ${fmt(di.b)} mm`; };

/* ============ spigoli: raccordi e smussi ============ */
function applyEdgeMods(n, ids, kind, r) {
  if (n.type === 'box' && n.p.r > 0) { n.p.r = 0; toast('Raccordo globale rimosso: ora lavori sui singoli spigoli'); }
  n.mods = { ...(n.mods || {}) };
  for (const id of ids) { if (kind) n.mods[id] = { k: kind, r: r2(r) }; else delete n.mods[id]; }
  if (!Object.keys(n.mods).length) delete n.mods;
}

/* ============ scena ============ */
const vp = $('#vp');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
vp.prepend(renderer.domElement);
const canvas = renderer.domElement;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 20000);
camera.up.set(0, 0, 1); camera.position.set(140, -190, 140);
const orbit = new OrbitControls(camera, canvas);
/* si ridisegna solo quando qualcosa cambia: chi modifica la scena chiama invalidate() */
let dirty = true; const invalidate = () => { dirty = true; };
orbit.addEventListener('change', invalidate);
orbit.target.set(0, 0, 10); orbit.enableDamping = true; orbit.dampingFactor = 0.12; orbit.screenSpacePanning = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(80, -120, 200); scene.add(sun);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004;
function fitShadow() { const s = Math.max(S.bed.x, S.bed.y) / 2 + 80, c = sun.shadow.camera; c.left = -s; c.right = s; c.top = s; c.bottom = -s; c.near = 1; c.far = 900; c.updateProjectionMatrix(); }
fitShadow();
const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(-100, 120, 60); scene.add(fill);

const bedGroup = new THREE.Group(); scene.add(bedGroup);
function buildBed() {
  clearGroup(bedGroup); invalidate(); const { x, y } = S.bed; const pts = [], pts2 = [];
  for (let i = -x / 2; i <= x / 2 + 1e-6; i += 10) (Math.abs(i % 50) < 1e-6 ? pts2 : pts).push(i, -y / 2, 0, i, y / 2, 0);
  for (let j = -y / 2; j <= y / 2 + 1e-6; j += 10) (Math.abs(j % 50) < 1e-6 ? pts2 : pts).push(-x / 2, j, 0, x / 2, j, 0);
  const mk = (arr, op) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7d8792, transparent: true, opacity: op })); };
  bedGroup.add(mk(pts, 0.22), mk(pts2, 0.45));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(x, y), new THREE.MeshBasicMaterial({ color: 0x8892a0, transparent: true, opacity: 0.08, depthWrite: false })); plate.position.z = -0.05; bedGroup.add(plate);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(x + 200, y + 200), new THREE.ShadowMaterial({ opacity: 0.16 })); shade.position.z = 0.01; shade.receiveShadow = true; bedGroup.add(shade);
  const ax = new THREE.AxesHelper(18); ax.position.set(-x / 2, -y / 2, 0.05); bedGroup.add(ax);
}
buildBed();
const bodies = new THREE.Group(); scene.add(bodies);
const resultGroup = new THREE.Group(); scene.add(resultGroup);
const helpers = new THREE.Group(); scene.add(helpers);
const meshById = {};

/* gizmo sposta/ruota su un perno che porta con sé tutto il pezzo */
const tc = new TransformControls(camera, canvas);
tc.setTranslationSnap(S.snap || null); tc.setRotationSnap(15 * D2R); tc.setSpace('world');
if (matchMedia('(pointer:coarse)').matches) tc.size = 1.3;
scene.add(tc); tc.addEventListener('change', invalidate);
const pivot = new THREE.Object3D(); scene.add(pivot); let pivRel = [];
let tcSnap = null, tcWasDragging = false;
tc.addEventListener('dragging-changed', e => {
  orbit.enabled = !e.value;
  if (e.value) { tcSnap = snapshot(); tcWasDragging = true; if (S.tool === 'scale') { const ms = scaleSet(); scaleOrig = { ms: ms.map(x => [x, JSON.stringify(x)]), o: scaleOrigin(ms), p0: ptrXY.slice() }; rawify(ms.map(x => x.id)); } else rawify(pivRel.map(r => r.id)); }
  else if (tcSnap) { scaleOrig = null; liveIds = null; pivot.scale.set(1, 1, 1); pushUndo(tcSnap); tcSnap = null; changed(); }
});
let scaleOrig = null, ptrXY = [0, 0];
addEventListener('pointermove', e => { ptrXY = [e.clientX, e.clientY]; }, true);
tc.addEventListener('objectChange', () => {
  if (S.tool === 'scale') { if (scaleOrig) scaleLive(); return; }
  pivot.updateMatrixWorld();
  for (const r of pivRel) { const n = node(r.id); if (!n) continue; setFromMatrix(n, pivot.matrixWorld.clone().multiply(r.rel)); const m = meshById[n.id]; if (m) { m.position.set(...n.pos); m.quaternion.copy(quatOf(n)); } }
  renderStats(); renderInspectorSoft();
});

/* freccia push/pull */
const arrow = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0x2f6bff, depthTest: false, transparent: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 12), m); shaft.position.y = 0.5;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 20), m); head.position.y = 1.15;
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.6, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.8; hit.name = 'arrowHit';
  [shaft, head].forEach(o => o.renderOrder = 999); arrow.add(shaft, head, hit); arrow.visible = false; helpers.add(arrow);
}
const arrowState = { c: V3(), n: V3() };

/* ============ costruzione scena ============ */
const matCache = {};
function solidMat(color, lvl) { const x = S.xray, k = color + lvl + (x ? 'x' : ''); return matCache[k] ||= new THREE.MeshStandardMaterial({ color, roughness: .62, metalness: .05, emissive: lvl ? 0x2f6bff : 0, emissiveIntensity: lvl === 2 ? .28 : lvl === 1 ? .12 : 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, transparent: x, opacity: x ? (lvl ? .5 : .3) : 1, depthWrite: !x }); }
function isxMat(sel) { const k = 'isx' + sel; return matCache[k] ||= new THREE.MeshStandardMaterial({ color: 0x8b5cf6, transparent: true, opacity: sel ? .5 : .26, depthWrite: false, roughness: .5 }); }
function holeMat(sel) { const k = 'hole' + sel; return matCache[k] ||= new THREE.MeshStandardMaterial({ color: 0xe5484d, transparent: true, opacity: sel ? .55 : .32, depthWrite: false, roughness: .5 }); }
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1b1f24, transparent: true, opacity: .55 });
const edgeMatHole = new THREE.LineBasicMaterial({ color: 0xb4232a, transparent: true, opacity: .7 });
const edgeMatIsx = new THREE.LineBasicMaterial({ color: 0x6d3fd8, transparent: true, opacity: .75 });
function selLevelOf(n) {
  if (isMulti()) { if (S.msel.includes(n.id)) return 2; return n.g && S.msel.some(id => node(id)?.g === n.g) ? 1 : 0; }
  const s = node(S.sel); if (!s) return 0;
  if (n.id === s.id) return S.level === 'body' || S.level === 'part' ? 2 : 1;
  if (s.g && n.g === s.g) return S.level === 'part' ? 2 : 1;
  return 0;
}
/* Vista normale: i pezzi con fori, tagli o intersezioni si vedono già calcolati (resGroup); i loro corpi restano come
   «proxy» invisibili ma cliccabili (facce, spigoli, frecce). «Struttura» (S.struct) mostra i corpi grezzi con fori e tagli. */
const resGroup = new THREE.Group(); scene.add(resGroup);
const proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
let liveIds = null;   // durante un trascinamento i pezzi coinvolti si mostrano grezzi (il risultato arriva al rilascio)
function bodyMat(n, lv) { return n.hole ? holeMat(lv > 0) : n.isx ? isxMat(lv > 0) : solidMat(n.color || COLORS[0], lv); }
function bodyEdges(n) { return new THREE.LineSegments(geoOf(n).edges, n.hole ? edgeMatHole : n.isx ? edgeMatIsx : edgeMat); }
const eatenSeen = new Set(); let eatenIds = new Set();
const cutters = n => n.hole || n.cut ? [] : eatenBy(n).filter(h => !h.cut);
const eatenBy = n => { const k = n.g || n.id, mem = S.nodes.filter(x => !x.hole && (x.g || x.id) === k); return partHoles(k, mem, S.nodes.filter(x => x.hole)); };
const eatenMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, transparent: true, opacity: .28, depthWrite: false, roughness: .6 });
function resultPlan() {   // disegna i pezzi calcolati; restituisce id → 'proxy' per i corpi che rappresentano
  const plan = new Map(); eatenIds = new Set(); if (S.struct || S.xray || S.preview || !(MF || CSG)) return plan;   // con la trasparenza si vedono i corpi veri, anche quelli dentro altri
  const solids = S.nodes.filter(n => !n.hole), holes = S.nodes.filter(n => n.hole), ev = csgEval();
  const groups = new Map(); solids.forEach(n => { const k = n.g || n.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); });
  for (const [k, mem] of groups) {
    const hs = partHoles(k, mem, holes); if (!hs.length && !mem.some(x => x.isx) || mem.some(x => x.hid)) continue;
    if (liveIds && (mem.some(x => liveIds.has(x.id)) || hs.some(x => liveIds.has(x.id)))) continue;
    const e = partEntry(mem, hs, ev); if (!e || e.approx) continue;
    if (e.vol < 1e-3) {   // il pezzo è tolto per intero dai fori: si mostra in trasparenza invece di sparire
      mem.forEach(x => { plan.set(x.id, 'eaten'); eatenIds.add(x.id); });
      const nw = mem.filter(x => !eatenSeen.has(x.id)); nw.forEach(x => eatenSeen.add(x.id));
      if (nw.length) setTimeout(() => toast(`«${nw[0].name}» è tutto dentro ${hs.length === 1 ? 'il foro «' + hs[0].name + '»' : 'dei fori'}: nel pezzo finito non c'è (si vede in grigio). Sposta o elimina il foro.`, 6000), 0);
      continue;
    }
    e.disp ||= (() => { const g = meshShade(e.geo.clone()); return { g, edges: regionEdges(g) }; })();
    const lv = Math.max(...mem.map(selLevelOf)), m0 = mem.find(x => !x.isx) || mem[0];
    const m = new THREE.Mesh(e.disp.g, solidMat(m0.color || COLORS[0], lv)); m.castShadow = !S.xray; m.add(new THREE.LineSegments(e.disp.edges, edgeMat));
    m.userData.ids = [...mem, ...hs].map(x => x.id); resGroup.add(m);
    mem.forEach(x => plan.set(x.id, 'proxy')); hs.forEach(x => plan.set(x.id, 'proxy'));
  }
  return plan;
}
function sync() {
  bodies.clear(); resGroup.clear(); for (const k in meshById) delete meshById[k];
  const plan = resultPlan(), res = !S.struct && !S.xray && !S.preview;
  for (const n of S.nodes) {
    if (n.hid) continue;
    const lv = selLevelOf(n); if ((n.cut && (!lv || res)) || (S.tool === 'sketch' && n.id === SKD.edit)) continue;
    const eaten = plan.get(n.id) === 'eaten', { g } = geoOf(n), proxy = !eaten && plan.get(n.id) && !((n.hole || n.isx) && (S.sel === n.id || S.msel.includes(n.id)));   // il foro scelto direttamente si vede in trasparenza
    const ghost = n.hole || n.isx || eaten, m = new THREE.Mesh(g, proxy ? proxyMat : eaten ? eatenMat : bodyMat(n, lv));
    m.position.set(...n.pos); m.quaternion.copy(quatOf(n)); m.userData.id = n.id; m.renderOrder = ghost ? 2 : 0;
    if (proxy) m.userData.proxy = true; else { m.castShadow = !ghost && !S.xray; m.add(bodyEdges(n)); }
    bodies.add(m); meshById[n.id] = m;
  }
  drawKeptSketches(); bodies.visible = resGroup.visible = !S.preview; syncHideBtn(); syncHoleBtn(); updateGizmos();
}
function rawify(ids) {   // inizio di un trascinamento (gizmo): i pezzi calcolati coinvolti tornano ai corpi grezzi
  liveIds = new Set(ids);
  for (const r of resGroup.children) {
    if (!r.visible || !r.userData.ids.some(id => liveIds.has(id))) continue; r.visible = false;
    for (const id of r.userData.ids) { const m = meshById[id], n = node(id); if (!m || !n || !m.userData.proxy) continue;
      m.userData.proxy = false; m.material = bodyMat(n, selLevelOf(n)); const l = bodyEdges(n); m.add(l); m.children.splice(m.children.indexOf(l), 1); m.children.unshift(l); }
  }
  invalidate();
}
/* colpi del raggio sui corpi, tenendo solo le superfici che esistono davvero nella vista calcolata */
function bodyHits() {
  const hits = ray.intersectObjects(bodies.children, false).filter(x => x.object.userData.id);
  if (!resGroup.visible || !resGroup.children.some(r => r.visible)) return hits;
  const R = ray.intersectObjects(resGroup.children.filter(r => r.visible), false), tol = d => 0.05 + d * 3e-4;
  const out = hits.filter(h => !h.object.userData.proxy || R.some(r => Math.abs(r.distance - h.distance) < tol(r.distance)));
  if (R[0] && !(out[0] && out[0].distance < R[0].distance + tol(R[0].distance))) {   // superficie nata dal taglio: si sceglie un corpo del pezzo
    const ids = R[0].object.userData.ids, h = hits.find(x => ids.includes(x.object.userData.id) && !node(x.object.userData.id)?.hole);
    if (h) out.unshift({ ...h, distance: R[0].distance, point: R[0].point });
  }
  return out;
}
let faceOverlay = null, faceOverlays = []; const edgeOverlay = new THREE.Group(); helpers.add(edgeOverlay);
/* faccia selezionata: gialla, si distingue dal corpo blu */
const faceMat = new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: .72, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const edgeSelMat = new THREE.MeshBasicMaterial({ color: 0x2f6bff, depthTest: false, transparent: true, opacity: .95 });
const DOT = new THREE.SphereGeometry(1, 12, 8); DOT.userData.keep = true;
const M = {
  blue: new THREE.MeshBasicMaterial({ color: 0x2f6bff, depthTest: false }), orange: new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false }),
  lineBlue: new THREE.LineBasicMaterial({ color: 0x2f6bff, depthTest: false }), lineOrange: new THREE.LineBasicMaterial({ color: 0xff7a1a, depthTest: false }),
  grid: new THREE.LineBasicMaterial({ color: 0x2f6bff, transparent: true, opacity: .18 }),
  fill: new THREE.MeshBasicMaterial({ color: 0x2f6bff, transparent: true, opacity: .18, depthWrite: false, side: THREE.DoubleSide }),
  prev: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .04, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
};
function marker(at, r, mat, order = 999) { const d = new THREE.Mesh(DOT, mat); d.position.copy(at); d.scale.setScalar(r); d.renderOrder = order; return d; }
const camDist = () => camera.position.distanceTo(orbit.target);
function updateGizmos() {
  invalidate();
  if (faceOverlay) { faceOverlay.parent?.remove(faceOverlay); faceOverlay.geometry.dispose(); faceOverlay = null; }
  faceOverlays.forEach(o => { o.parent?.remove(o); o.geometry.dispose(); }); faceOverlays = []; checkFsel();
  clearGroup(edgeOverlay); arrow.visible = false; tc.detach();
  if (S.cut) { drawCut(); return; }
  if (S.loft) return;
  const n = node(S.sel); const m = n && meshById[n.id];
  if (!m || S.preview) return;
  m.updateMatrixWorld();
  if (isMulti()) {
    if (S.tool === 'scale') { scaleGizmo(); return; }
    if (S.tool === 'move' || S.tool === 'rotate') {
      const ms = moveSet(); pivot.position.copy(modelBox(true, ms).getCenter(V3())); pivot.rotation.set(0, 0, 0); pivot.updateMatrixWorld();
      const inv = pivot.matrixWorld.clone().invert(); pivRel = ms.map(x => ({ id: x.id, rel: inv.clone().multiply(matOf(x)) }));
      tc.setMode(S.tool === 'move' ? 'translate' : 'rotate'); tc.attach(pivot);
    }
    return;
  }
  for (const id of S.edges) { const t = edgeTube(n, id, edgeSelMat, 1); if (t) { t.renderOrder = 998; edgeOverlay.add(t); } }
  for (const f of S.fsel) { if (f.id === n.id && f.fid === S.face) continue; const nm = node(f.id), mm = meshById[f.id]; if (!nm || !mm) continue; const o = new THREE.Mesh(faceInfo(nm, f.fid).og, faceMat); o.renderOrder = 5; mm.add(o); faceOverlays.push(o); }
  if (S.face) { const fi = faceInfo(n, S.face); faceOverlay = new THREE.Mesh(fi.og, faceMat); faceOverlay.renderOrder = 5; m.add(faceOverlay);
    if (S.tool === 'select' && (isMultiFace() ? faceList().every(f => canPush(f.n, f.fid)) : canPush(n, S.face) || deformOn())) { arrowState.c.copy(fi.c).applyMatrix4(m.matrixWorld); arrowState.n.copy(fi.n).applyQuaternion(m.quaternion).normalize(); arrow.visible = true; } }
  if (S.tool === 'scale') scaleGizmo();
  if (S.tool === 'move' || S.tool === 'rotate') {
    const ms = moveSet(); const b = modelBox(true, ms); pivot.position.copy(b.getCenter(V3())); pivot.rotation.set(0, 0, 0); pivot.updateMatrixWorld();
    const inv = pivot.matrixWorld.clone().invert(); pivRel = ms.map(x => ({ id: x.id, rel: inv.clone().multiply(matOf(x)) }));
    tc.setMode(S.tool === 'move' ? 'translate' : 'rotate'); tc.attach(pivot);
  }
}

/* ============ CSG e statistiche ============ */
let csgTimer = 0, csgVer = 0;
import('three-bvh-csg').then(m => { CSG = m; if (csgPendingGeo) { clearGeoCache(); csgPendingGeo = false; } sync(); scheduleCSG(); }).catch(() => {});
function bakedGeo(n) { const g = geoOf(n).g.clone(); g.applyMatrix4(matOf(n)); return g; }
function mergeGeos(list) {
  const arrs = list.map(g => (g.index ? g.toNonIndexed() : g).attributes.position.array); let len = 0; arrs.forEach(a => len += a.length);
  const out = new Float32Array(len); let o = 0; arrs.forEach(a => { out.set(a, o); o += a.length; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3)); g.computeVertexNormals(); return g;
}
/* ogni corpo (o pezzo unito) è una parte a sé; un foro senza pezzo toglie materiale a ogni parte che attraversa,
   un foro dentro un pezzo solo a quel pezzo. Le booleane di ogni parte restano in cache finché i suoi corpi
   (e i fori che la toccano) non cambiano: una modifica ricalcola solo la parte interessata. */
let partCache = new Map();
const shapeKey = n => JSON.stringify([n.type, n.p, n.pts, n.mods, n.mid, n.tap, n.wall, n.isx, n.pos, n.rot]);
function csgEval() { const ev = CSG && new CSG.Evaluator(); if (ev) { ev.attributes = ['position', 'normal']; ev.useGroups = false; } return ev; }
/* geometria di un pezzo: unione dei corpi normali, intersecata con ogni gruppo «isx» (corpi con lo stesso isx si uniscono prima),
   meno i fori. Senza corpi normali il primo gruppo isx fa da base. */
function partGeo(mem, hs, ev) {
  const sets = new Map(); mem.filter(x => x.isx).forEach(x => { if (!sets.has(x.isx)) sets.set(x.isx, []); sets.get(x.isx).push(x); });
  let base = mem.filter(x => !x.isx); const I = [...sets.values()]; if (!base.length) base = I.shift();
  let geo = mfBool(base.map(bakedGeo), hs.map(bakedGeo), I.map(set => set.map(bakedGeo))), bad = !ev && !geo;
  if (!geo && ev) try {
    const brush = g => { const b = new CSG.Brush(g); b.updateMatrixWorld(); return b; };
    const uni = list => { let r = brush(bakedGeo(list[0])); for (let i = 1; i < list.length; i++) r = ev.evaluate(r, brush(bakedGeo(list[i])), CSG.ADDITION); return r; };
    let res = uni(base);
    for (const set of I) res = ev.evaluate(res, uni(set), CSG.INTERSECTION);
    for (const h of hs) res = ev.evaluate(res, brush(bakedGeo(h)), CSG.SUBTRACTION);
    geo = res.geometry;
  } catch (err) { console.warn(err); bad = true; }
  if (!geo) geo = mergeGeos(base.map(bakedGeo));
  return { geo, bad };
}
/* un foro di un pezzo fora solo quel pezzo; se non tocca più nessun corpo del suo pezzo (spostato altrove) fora quelli che attraversa */
function holeScope(h) {
  if (!h.g) return null; const own = S.nodes.filter(x => !x.hole && x.g === h.g && !x.cut); if (!own.length) return null;
  const hb = boxOfNode(h); return own.some(x => boxOfNode(x).intersectsBox(hb)) ? h.g : null;
}
/* un foro «libero» che taglia davvero dei solidi diventa parte del loro pezzo (prende il loro g; clonato se taglia più pezzi):
   nella vista normale sparisce insieme al materiale tolto, si sposta col pezzo e non buca più altri oggetti */
const isectCache = new Map(), attachSeen = new Set();
function cutsInto(h, x) {
  if (!boxOfNode(h).intersectsBox(boxOfNode(x))) return false; if (!MF) return true;
  const k = shapeKey(h) + '|' + shapeKey(x); if (isectCache.has(k)) return isectCache.get(k);
  const own = []; let r = true;
  try { const c = toMF(bakedGeo(h), own).intersect(toMF(bakedGeo(x), own)); own.push(c); r = c.volume() > 1e-3; } catch { r = true; } finally { own.forEach(o => { try { o.delete(); } catch {} }); }
  if (isectCache.size > 600) isectCache.clear(); isectCache.set(k, r); return r;
}
function attachHoles(silent) {
  const got = [];
  for (const h of S.nodes.filter(x => x.hole && !x.cut && !holeScope(x))) {
    const tg = new Map(); S.nodes.forEach(x => { if (!x.hole && !x.cut && cutsInto(h, x)) { const k = x.g || x.id; if (!tg.has(k)) tg.set(k, x); } });
    if (!tg.size) continue;
    [...tg.values()].forEach((x, i) => { x.g ||= 'p' + uid().slice(1); if (!i) { h.g = x.g; h.ag = 1; } else { const c = cloneNode(h, h.name); c.g = x.g; c.ag = 1; S.nodes.push(c); } });
    got.push([h, [...tg.values()]]);
  }
  const nw = got.filter(([h]) => !attachSeen.has(h.id)); nw.forEach(([h]) => attachSeen.add(h.id));
  if (nw.length && !silent) { const [h, ts] = nw[0]; setTimeout(() => toast(`Il foro «${h.name}» ora fa parte di ${ts.map(x => '«' + x.name + '»').join(', ')}: il materiale tolto sparisce e il foro si sposta col pezzo (lo rivedi con Struttura)`, 5000), 0); }
  return got.length > 0;
}
/* un foro che taglia davvero un pezzo lo «consuma»: il pezzo diventa un nuovo oggetto (mesh con la forma tagliata) e il foro sparisce.
   Gira in changed() dopo le modifiche dell'utente, non dopo annulla/ripeti o l'apertura di un progetto (noBake). */
let noBake = false;
const bakeWarned = new Set();
function bakeHoles() {
  if (!MF) return;   // Manifold non ancora caricato: si fonde alla prossima modifica
  attachHoles(true);
  const keys = new Set(S.nodes.filter(h => h.hole && !h.cut && !h.hid).map(holeScope).filter(Boolean)), done = [];
  for (const k of keys) {
    const ms = S.nodes.filter(x => x.g === k), sol = ms.filter(x => !x.hole && !x.cut && !x.isx);
    if (!sol.length || ms.some(x => x.hid)) continue;
    const hs = ms.filter(x => x.hole && !x.cut && sol.some(y => cutsInto(x, y))); if (!hs.length) continue;
    /* solo con Manifold: il ripiego (three-bvh-csg) lascia righe e facce spezzate, e fonderlo le renderebbe definitive. Senza Manifold il foro resta modificabile */
    let geo; try { const mem = ms.filter(x => !x.hole), I = new Map(); mem.filter(x => x.isx).forEach(x => { if (!I.has(x.isx)) I.set(x.isx, []); I.get(x.isx).push(x); });
      let base = mem.filter(x => !x.isx); const sets = [...I.values()]; if (!base.length) base = sets.shift();
      geo = mfBool(base.map(bakedGeo), ms.filter(x => x.hole).map(bakedGeo), sets.map(set => set.map(bakedGeo))); } catch (e) { console.warn(e); geo = null; }
    if (!geo) { if (!bakeWarned.has(k)) { bakeWarned.add(k); setTimeout(() => toast(`Il foro su «${sol[0].name}» resta modificabile: l'oggetto non è un solido chiuso (STL difettoso?), quindi non lo fondo per non rovinare le facce`, 6000), 0); } continue; }
    const pos = geo?.getAttribute('position'); if (!pos || pos.count < 12) continue;   // il foro toglie tutto: resta il pezzo «mangiato» da vedere
    const ids = ms.map(x => x.id), sks = S.sketches.filter(sk => ids.includes(sk.host)).map(sk => [sk, skWorld(sk)]);
    const wasSel = ids.includes(S.sel) || S.msel.some(id => ids.includes(id));
    const [n] = bakePiece(ms, geo); delete n.g; n.baked = 1;
    if (sol.length === 1) n.name = / forato$/.test(sol[0].name) ? sol[0].name : sol[0].name + ' forato';
    sks.forEach(([sk, F]) => { sk.host = n.id; sk.f = skLocal(F, n); });
    if (wasSel) { S.msel = S.msel.filter(id => !ids.includes(id)); S.sel = n.id; S.face = null; S.edges = []; S.fsel = []; if (S.level === 'face' || S.level === 'edge') S.level = 'body'; }
    done.push([n, hs]);
  }
  if (done.length) { const [n, hs] = done[0]; setTimeout(() => toast(`${hs.length > 1 ? 'I fori sono stati applicati' : `Il foro «${hs[0].name}» è stato applicato`}: ora «${n.name}» è un nuovo oggetto già forato (Annulla per tornare indietro)`, 5000), 0); }
}
/* un taglio di Dividi (cut) vale solo per il suo pezzo: se il pezzo non c'è più non taglia niente (prima tagliava, invisibile, tutto ciò che attraversava) */
function partHoles(k, mem, holes) { const pb = modelBox(false, mem); return holes.filter(h => { if (h.cut) return h.g === k && mem.some(x => x.g === k) && boxOfNode(h).intersectsBox(pb); if (!boxOfNode(h).intersectsBox(pb)) return false; const sc = holeScope(h); return sc ? sc === k : true; }); }
/* tagli rimasti senza pezzo (i corpi sono stati eliminati, separati o uniti altrove): si tolgono */
function dropOrphanCuts() { const gs = new Set(S.nodes.filter(x => !x.hole && !x.cut && x.g).map(x => x.g)), n0 = S.nodes.length; S.nodes = S.nodes.filter(x => !x.cut || gs.has(x.g)); return n0 - S.nodes.length; }
const partKey = (mem, hs, ev) => (MF ? 'm' : ev ? 'c' : 'a') + mem.map(shapeKey).join() + '|' + hs.map(shapeKey).join();
function partEntry(mem, hs, ev) {
  const key = partKey(mem, hs, ev); let e = partCache.get(key);
  if (!e) { const { geo, bad } = partGeo(mem, hs, ev); e = { geo, approx: bad, vol: volumeOf(geo) }; partCache.set(key, e); }
  return e;
}
function computeParts() {
  const solids = S.nodes.filter(n => !n.hole), holes = S.nodes.filter(n => n.hole);
  if (!solids.length) return null;
  const groups = new Map(); solids.forEach(n => { const k = n.g || n.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); });
  const parts = []; let approx = false;
  const ev = csgEval(), used = new Map();
  for (const [k, mem] of groups) {
    const hs = partHoles(k, mem, holes), key = partKey(mem, hs, ev), e = partEntry(mem, hs, ev);
    used.set(key, e); if (e.approx) approx = true;
    const m0 = mem.find(x => !x.isx) || mem[0];
    parts.push({ key: k, geo: e.geo, vol: e.vol, color: m0.color || COLORS[0], name: mem.length > 1 ? 'Pezzo ' + m0.name : m0.name });
  }
  partCache = used;
  return { parts, approx };
}
function mergeParts(parts) { return parts.length === 1 ? parts[0].geo : mergeGeos(parts.map(p => p.geo)); }
const volumeOf = g => Math.abs(signedVol(g));
let lastStats = null;
const OVER = Math.cos(45 * D2R);
function previewMesh(part) {
  const g = meshShade(part.geo.clone()); const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3), base = new THREE.Color(part.color), red = new THREE.Color(0xe5484d);
  const a = V3(), b = V3(), c = V3(), n = V3(), t = V3(); let over = 0; const showOver = $('#pbOver').checked;
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(t.subVectors(a, b)); const area = n.length() / 2; n.normalize();
    const bad = n.z < -OVER && Math.min(a.z, b.z, c.z) > 0.25; if (bad) over += area;
    const cl = bad && showOver ? red : base; for (let k = 0; k < 3; k++) cl.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, M.prev);
  m.castShadow = true; m.add(new THREE.LineSegments(regionEdges(g), edgeMat));
  return { m, over };
}
function scheduleCSG() {
  clearTimeout(csgTimer); const ver = ++csgVer;
  csgTimer = setTimeout(() => {
    if (ver !== csgVer) return;
    const r = computeParts(); clearGroup(resultGroup); invalidate();
    if (r && S.preview) {
      let over = 0; r.parts.forEach(p => { const x = previewMesh(p); resultGroup.add(x.m); over += x.over; });
      const np = r.parts.length;
      $('#pbText').textContent = `Anteprima di stampa · ${np} ${np === 1 ? 'parte' : 'parti separate'} · ` + (over > 1 ? `${fmt(over / 100)} cm² a sbalzo oltre 45° (in rosso: servono supporti)` : 'nessuno sbalzo critico') + (r.approx ? ' · fori non calcolati' : '');
    }
    $('#prevbar').classList.toggle('on', !!(r && S.preview));
    lastStats = r ? { vol: r.parts.reduce((s, p) => s + p.vol, 0), approx: r.approx, n: r.parts.length } : null; renderStats();
  }, S.preview ? 30 : 350);
}
$('#pbOver').addEventListener('change', scheduleCSG);
function renderStats() {
  const b = modelBox(); const empty = b.isEmpty(); const sz = boxSize(b);
  const fits = sz[0] <= S.bed.x && sz[1] <= S.bed.y && sz[2] <= S.bed.z; const floating = !empty && Math.abs(b.min.z) > 0.01;
  let html = `<div><span>Ingombro X × Y × Z</span><strong class="${fits ? '' : 'bad'}">${fmt(sz[0])} × ${fmt(sz[1])} × ${fmt(sz[2])} mm</strong></div>`;
  if (lastStats) { const cm3 = lastStats.vol / 1000, g = cm3 * S.dens, m = lastStats.vol / (Math.PI * 0.875 ** 2) / 1000;
    html += `<div><span>Volume${lastStats.approx ? ' (≈)' : ''} · ${lastStats.n} ${lastStats.n === 1 ? 'parte' : 'parti'}</span><strong>${fmt(cm3)} cm³</strong></div><div><span>Peso pieno · filamento 1,75</span><strong>${fmt(g)} g · ${fmt(m)} m</strong></div>`; }
  if (floating) html += `<div><span>Attenzione</span><strong class="bad">${b.min.z < 0 ? 'Sotto il piano' : 'Sollevato'} di ${fmt(Math.abs(b.min.z))} mm</strong></div>`;
  if (!fits) html += `<div><span>Piatto ${S.bed.x}×${S.bed.y}×${S.bed.z}</span><strong class="bad">Non ci sta</strong></div>`;
  if (empty) html = `<div><span>Progetto vuoto</span><strong>Aggiungi un corpo dalla barra strumenti</strong></div>`;
  $('#stats').innerHTML = html;
}

/* ============ ispettore ============ */
const numF = (lab, key, val, step = 0.5) => `<div class="fld"><label title="${esc(lab)}">${esc(lab)}</label><input type="number" inputmode="decimal" step="${step}" data-k="${key}" value="${esc(val)}"></div>`;
const EDGE_R = () => store.get('f3er', 2);
function edgeTools(label, idsAttr) {
  return `<div class="row" style="align-items:flex-end;margin-top:8px"><div class="fld" style="width:84px"><label>${esc(label)}</label><input type="number" inputmode="decimal" step="0.5" id="erv" value="${EDGE_R()}"></div>
  <button class="btn sm pri" data-em="f" data-ids="${idsAttr}">Raccordo</button><button class="btn sm" data-em="c" data-ids="${idsAttr}">Smusso</button><button class="btn sm" data-em="x" data-ids="${idsAttr}">Togli</button></div>`;
}
function levelChips(n) {
  const L = [];
  if (S.edges.length) L.push(['edge', S.edges.length > 1 ? S.edges.length + ' spigoli' : 'Spigolo']);
  const fid = S.face && S.face !== 'sides' ? S.face : S.lastFace;
  if (fid) L.push(['face', 'Faccia']);
  if (fid && hasGroupSel(n, fid)) L.push(['group', 'Facce laterali']);
  L.push(['body', 'Corpo']); if (n.g) L.push(['part', `Pezzo (${groupOf(n).length})`]);
  return `<div class="lv">${L.map(([k, t]) => `<button data-lv="${k}" class="${S.level === k ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`;
}
function deformCard(n, fid) {
  const di = deformInfo(n, fid), f = (lab, id, v) => `<div class="fld"><label>${lab}</label><input type="number" inputmode="decimal" step="0.5" id="${id}" value="${r2(v)}"></div>`;
  return `<div class="grid2" style="margin-top:8px">${di.round ? f('Diametro mm', 'dfA', di.a) : f(di.side ? 'Larghezza mm' : 'Larghezza X mm', 'dfA', di.a) + f(di.side ? 'Altezza mm' : 'Profondità Y mm', 'dfB', di.b)}</div>
  ${di.off ? `<div class="grid2" style="margin-top:6px">${f(di.round ? 'Sposta X mm' : 'Sposta ↔ mm', 'dfX', di.dx)}${f(di.round ? 'Sposta Y mm' : 'Sposta ↕ mm', 'dfY', di.dy)}</div>` : ''}
  <div class="row" style="margin-top:6px"><button class="btn sm pri" data-dfm="go">Applica</button><button class="btn sm" data-dfm="-">−1 mm</button><button class="btn sm" data-dfm="+">+1 mm</button>${n.tap ? '<button class="btn sm" data-dfm="reset">Raddrizza</button>' : ''}</div>
  <p class="hint">Cambia solo questa faccia: quella opposta resta com'è${n.type === 'cylinder' ? ' (il cilindro diventa un tronco di cono)' : ''}. «Sposta» la fa scorrere di lato e inclina le pareti. Puoi anche trascinare la freccia blu.${di.side ? ' Il corpo viene riorientato in modo che questa faccia diventi la sua testa.' : ''}</p>`;
}
function renderMultiPanel(el) {
  const ns = S.msel.map(node).filter(Boolean), ms = moveSet(), sz = boxSize(modelBox(true, ms)).map(r2), allHole = ns.every(x => x.hole), anyG = ns.some(x => x.g);
  const extra = ms.length - ns.length;
  el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>${ns.length} oggetti selezionati</h3><div class="sub" style="margin:0">Ingombro ${sz.map(fmt).join(' × ')} mm${extra ? ` · si muovono anche ${extra} corpi dei loro pezzi o fori` : ''}</div></div><button class="ib" data-act="desel" title="Deseleziona (Esc)"><svg class="ic"><use href="#i-x"/></svg></button></div>
  <div class="list">${ns.map(x => `<div style="display:flex;align-items:center"><button class="li" style="flex:1;min-width:0" data-pick="${esc(x.id)}" title="Seleziona solo questo"><span class="dot" style="background:${x.hole ? 'var(--hole)' : x.isx ? '#8b5cf6' : esc(x.color || COLORS[0])}"></span>${esc(x.name)}${x.hole ? '<em>FORO</em>' : x.isx ? '<em style="color:#8b5cf6">INTERSECA</em>' : ''}</button><button class="kx" data-unsel="${esc(x.id)}" title="Togli dalla selezione">×</button></div>`).join('')}</div>
  ${roleSeg(ns)}${S.tool === 'scale' ? scaleCard() : ''}
  <h4>Estrudi tutti</h4>
  <div class="row"><button class="btn sm" data-act="m-fz+" title="Sceglie la faccia superiore di ogni oggetto">Facce sopra</button><button class="btn sm" data-act="m-fz-" title="Sceglie la faccia inferiore di ogni oggetto">Facce sotto</button></div>
  <p class="hint" style="margin-top:4px">Oppure Ctrl+clic su una faccia di uno degli oggetti: si sceglie la stessa faccia su tutti, poi trascina la freccia o usa «Sposta di mm».</p>
  <h4>Sposta di (mm)</h4>
  <div class="grid3">${[0, 1, 2].map(i => `<div class="fld"><label>${'XYZ'[i]}</label><input type="number" inputmode="decimal" step="1" id="mv${i}" value="0"></div>`).join('')}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm pri" data-act="m-move">Sposta</button></div>
  <div class="row" style="align-items:flex-end;margin-top:6px"><div class="fld" style="width:110px"><label>Passo frecce mm</label><input type="number" inputmode="decimal" step="0.1" min="0.01" data-k="step" value="${S.step}"></div><p class="hint" style="flex:1;margin:0 0 4px">Le frecce e il gizmo Sposta/Ruota muovono tutti gli oggetti scelti insieme.</p></div>
  ${allHole ? '' : `<h4>Colore</h4><div class="row" style="margin:4px 0 6px">${COLORS.map(c => `<button class="sw" data-color="${c}" style="background:${c}" title="Colore"></button>`).join('')}</div>`}
  <h4>Allinea</h4>
  <div class="algrid">${[['X', 'Sinistra', 'Centro', 'Destra'], ['Y', 'Davanti', 'Centro', 'Dietro'], ['Z', 'Sotto', 'Centro', 'Sopra']].map(([a, ...t], ax) => `<span>${a}</span>${t.map((l, m) => `<button class="btn sm" data-al="${ax}${m}" title="Allinea ${AL_NAMES[ax][m]}">${ALICON(ax, m)}${l}</button>`).join('')}`).join('')}</div>
  <div class="row" style="margin-top:6px;align-items:center"><span style="font-size:12.5px;color:var(--mute)">Distribuisci</span>${[0, 1, 2].map(ax => `<button class="btn sm" data-dist="${ax}" title="Spazio uguale fra gli oggetti lungo ${'XYZ'[ax]} (servono 3 oggetti)" ${alignUnits().length > 2 ? '' : 'disabled'}>${'XYZ'[ax]}</button>`).join('')}</div>
  <label class="chk" style="margin-top:6px"><input type="checkbox" id="alLast" ${S.alignLast ? 'checked' : ''} style="accent-color:var(--acc)"> Rispetto all'ultimo selezionato («${esc(node(S.sel)?.name || '')}» resta fermo)</label>
  ${selPieces().length > 1 ? `<h4>Booleane</h4>${boolHTML()}` : ''}
  <h4>Azioni</h4>
  <div class="row"><button class="btn sm" data-act="m-join">Unisci in un pezzo</button>${anyG || ns.some(x => x.type === 'mesh') ? '<button class="btn sm" data-act="separate" title="Ogni pezzo composto torna in corpi indipendenti; un STL con più parti staccate diventa un corpo per parte">Separa</button>' : ''}${anyG ? '<button class="btn sm" data-act="m-unjoin">Separa dai pezzi</button>' : ''}</div>
  <div class="row"><button class="btn sm" data-act="bed">Porta sul piano</button><button class="btn sm" data-act="dup">Duplica</button><button class="btn sm" data-act="hide" title="Maiusc+H">Nascondi</button><button class="btn sm" data-act="fix">Correggi imperfezioni</button><button class="btn sm red" data-act="del">Elimina</button></div>
  <p class="hint">Maiusc+clic (o Ctrl+clic, o Alt+clic) su un oggetto lo aggiunge o lo toglie. Alt+trascina (o lo strumento Riquadro) seleziona tutto ciò che il riquadro tocca; con Maiusc aggiunge alla selezione. I corpi restano separati finché non premi «Unisci in un pezzo».</p>`;
}
const ALICON = (ax, m) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" style="margin-right:4px;${ax === 2 ? 'transform:rotate(-90deg)' : ax === 1 ? 'transform:rotate(90deg)' : ''}"><rect x="${m === 0 ? 1 : m === 1 ? 7.25 : 13.5}" y="1" width="1.5" height="14"/><rect x="${m === 0 ? 3 : m === 1 ? 4 : 5}" y="3.5" width="${m === 1 ? 8 : 8}" height="3" rx=".6" opacity=".75"/><rect x="${m === 0 ? 3 : m === 1 ? 5.5 : 8}" y="9.5" width="5" height="3" rx=".6" opacity=".75"/></svg>`;
/* elenco degli schizzi memorizzati (pannello Progetto e pannello del corpo ospite) */
function skListHtml(list, all) {
  if (!list.length && !all) return '';
  return `<h4>Schizzi${list.length ? ' (' + list.length + ')' : ''}</h4>${list.length ? `<div class="list">${list.map(s => { const h = node(s.host); return `<div style="display:flex;align-items:center${s.hid ? ';opacity:.5' : ''}">
    <button class="ib" data-skvis="${esc(s.id)}" title="${s.hid ? 'Mostra' : 'Nascondi'}" style="width:32px;height:32px;padding:0;flex:none"><svg class="ic"><use href="#${s.hid ? 'i-eyeoff' : 'i-eye'}"/></svg></button>
    <button class="li" style="flex:1;min-width:0" data-skopen="${esc(s.id)}" title="Apri per modificare"><span class="dot" style="background:#f59e0b"></span>${esc(s.name)}${h && all ? `<em style="color:var(--mute);font-weight:500">su «${esc(h.name)}»</em>` : ''}</button>
    <button class="ib" data-skdel="${esc(s.id)}" title="Elimina lo schizzo (i solidi restano)" style="width:32px;height:32px;padding:0;flex:none"><svg class="ic"><use href="#i-x"/></svg></button></div>`; }).join('')}</div>` : ''}
  ${all ? `<label class="chk"><input type="checkbox" id="showSk" ${S.showSk ? 'checked' : ''} style="accent-color:var(--acc)"> Mostra gli schizzi (linee arancioni)</label>` : ''}`;
}
function renderInspector() {
  checkFsel(); const el = $('#insp'); const n = node(S.sel);
  if (S.tool === 'sketch') { renderSketchPanel(el); return; }
  if (S.cut && node(S.cut.id)) { renderCutPanel(el); return; }
  if (S.loft) { renderLoftPanel(el); return; }
  if (S.wallEdit && !(S.wallEdit === S.sel && !isMulti() && n)) S.wallEdit = null;
  $('#tWall')?.classList.toggle('on', !!S.wallEdit);
  if (S.wallEdit) { renderWallPanel(el, n); return; }
  if (isMulti() && !S.listKeep) { renderMultiPanel(el); return; }
  if (!n || S.listKeep) {
    const sz = boxSize(modelBox()).map(r2);
    const groups = {}; S.nodes.forEach(x => { if (x.g) (groups[x.g] ||= []).push(x); }); const gIdx = Object.keys(groups);
    const nh = S.nodes.filter(x => x.hid && !x.cut).length;
    el.innerHTML = `<h3>Progetto</h3><div class="sub">${S.nodes.length} corpi · ${S.nodes.filter(x => x.hole).length} fori · ${gIdx.length} pezzi uniti${nh ? ` · ${nh} nascosti` : ''}</div>
    ${nh ? `<div class="row" style="margin:4px 0 2px"><button class="btn sm pri" data-act="showall">Mostra tutti (${nh} nascosti)</button></div>` : ''}
    ${n ? `<div class="row" style="margin:4px 0 2px;align-items:center"><b style="flex:1;font-size:13px">${selIds().length > 1 ? selIds().length + ' oggetti selezionati' : '«' + esc(n.name) + '» selezionato'}</b><button class="btn sm pri" data-act="listdone">Opzioni della selezione</button><button class="btn sm" data-act="desel">Deseleziona</button></div>` : ''}
    <div class="list plist">${S.nodes.filter(x => !x.cut).map(x => `<div style="display:flex;align-items:center${x.hid ? ';opacity:.5' : ''}"><button class="ib" data-vis="${esc(x.id)}" title="${x.hid ? 'Mostra' : 'Nascondi'}" style="width:32px;height:32px;padding:0;flex:none"><svg class="ic"><use href="#${x.hid ? 'i-eyeoff' : 'i-eye'}"/></svg></button><button class="li${n && selIds().includes(x.id) ? ' on' : ''}" style="flex:1;min-width:0" data-pick="${esc(x.id)}" title="Clic: seleziona · Maiusc/Ctrl+clic: aggiunge o toglie dalla selezione"><span class="dot" style="background:${x.hole ? 'var(--hole)' : x.isx ? '#8b5cf6' : esc(x.color || COLORS[0])}"></span>${esc(x.name)}${x.g ? `<em style="color:var(--acc)">P${gIdx.indexOf(x.g) + 1}</em>` : ''}${x.hole ? '<em>FORO</em>' : x.isx ? '<em style="color:#8b5cf6">INTERSECA</em>' : ''}${x.hid ? '<em>NASCOSTO</em>' : ''}</button></div>`).join('') || '<p class="hint">Nessun corpo. Tocca un\'icona della barra o chiedi all\'AI di creare un oggetto.</p>'}</div>${S.nodes.filter(x => !x.cut).length > 1 ? '<p class="hint" style="margin:2px 0 0">Maiusc+clic o Ctrl+clic sui nomi per sceglierne più di uno.</p>' : ''}${skListHtml(S.sketches, true)}
    ${S.nodes.length ? `<h4>Adatta tutto il pezzo a queste misure (mm)</h4>
    <div class="grid3">${numF('X', 'fit.0', sz[0])}${numF('Y', 'fit.1', sz[1])}${numF('Z', 'fit.2', sz[2])}</div>
    <label class="chk"><input type="checkbox" id="fitLock" ${store.get('f3lock', true) ? 'checked' : ''} style="accent-color:var(--acc)"> Mantieni le proporzioni</label>
    <div class="row"><button class="btn" data-act="drop-all">Appoggia sul piano</button><button class="btn" data-act="center-all">Centra sul piatto</button><button class="btn" data-act="fix">Correggi imperfezioni</button></div>` : ''}
    <h4>Prova con l'AI</h4><div class="chips">${['Crea una scatola 60×40×30 con pareti da 2 mm e coperchio a incastro', 'Aggiungi 4 fori M3 agli angoli della base', 'Raccorda gli spigoli verticali con raggio 3 mm', 'Crea un supporto per telefono inclinato a 60°'].map(t => `<button class="chip" data-ask="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
    return;
  }
  const d = DEF[n.type]; const pKeys = Object.keys(n.p).filter(k => !(n.type === 'cylinder' && k === 'seg'));
  let ctx = '';
  if (S.level === 'edge' && S.edges.length) {
    ctx = `<div class="card"><b>${S.edges.length === 1 ? '1 spigolo selezionato' : S.edges.length + ' spigoli selezionati'}</b><span style="font-size:12.5px">${S.edges.map(id => n.mods?.[id] ? `${id}: ${n.mods[id].k === 'f' ? 'raccordo' : 'smusso'} ${fmt(n.mods[id].r)}` : '').filter(Boolean).join(' · ') || 'Spigolo vivo'}</span>
    ${edgeTools('Misura mm', S.edges.join(','))}<p class="hint">${S.filt === 'edge' ? 'Tocca altri spigoli per aggiungerli alla selezione.' : 'Per selezionarne più di uno attiva «Spigoli» nella barra.'} Col mouse: rotellina sopra lo spigolo per regolare la misura, tasto C per passare da raccordo a smusso.</p></div>`;
  } else if (S.face && isMultiFace()) {
    const fl = faceList(), allPush = fl.every(f => canPush(f.n, f.fid)), nb = new Set(fl.map(f => f.n.id)).size;
    const eids = [...new Set(fl.flatMap(f => faceInfo(f.n, f.fid).edges.map(e => f.n.id + '@' + e)))];
    ctx = `<div class="card"><b>${fl.length} facce selezionate${nb > 1 ? ` su ${nb} oggetti` : ''}</b>
    <div style="margin-top:4px">${fl.map(f => `<div style="display:flex;align-items:center;font-size:12.5px;gap:4px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nb > 1 ? esc(f.n.name) + ' · ' : ''}${esc(faceInfo(f.n, f.fid).label)}</span><button class="kx" data-funsel="${esc(f.n.id)}|${esc(f.fid)}" title="Togli dalla selezione">×</button></div>`).join('')}</div>
    ${allPush ? `<div class="row" style="margin-top:8px;align-items:flex-end"><div class="fld" style="width:84px"><label>Sposta di mm</label><input type="number" inputmode="decimal" step="0.5" id="ppv" value="1"></div>
    <button class="btn sm" data-pp="-">−</button><button class="btn sm" data-pp="+">+</button><button class="btn sm pri" data-pp="go">Applica</button></div>` : '<p class="hint">Alcune di queste facce non si possono spostare.</p>'}
    ${eids.length ? edgeTools('Bordi delle facce mm', eids.join(',')) : ''}
    <p class="hint">Ctrl+clic su un'altra faccia la aggiunge, su una già scelta la toglie; clic sul vuoto o Esc per ricominciare. ${allPush ? 'La freccia blu sposta tutte le facce della stessa misura; Sposta, Ruota, Ridimensiona e le frecce della tastiera agiscono su tutti gli oggetti coinvolti.' : ''}</p></div>`;
  } else if (S.face) {
    const fi = faceInfo(n, S.face); const push = canPush(n, S.face), dfm = canDeform(n, S.face);
    ctx = `<div class="card"><b>${esc(fi.label)}</b><span style="font-size:12.5px">${fi.cyl ? `⌀ ${fmt(2 * fi.cyl.r)} mm · ${fi.cyl.inner ? 'profondità' : 'altezza'} ${fmt(fi.cyl.h)} mm` : fi.label === 'Faccia curva' ? `${fmt(fi.a)} × ${fmt(fi.b)} mm` : fi.group ? `perimetro ${fmt(fi.a)} mm · altezza ${fmt(fi.b)} mm` : `${fmt(fi.a)} × ${fmt(fi.b)} mm · spessore ${fmt(fi.t)} mm`}</span>
    ${dfm ? `<div class="seg" style="margin-top:8px"><button data-dfm="0" class="${S.deform ? '' : 'on'}" title="La freccia sposta la faccia (allunga o accorcia il corpo)">Sposta faccia</button><button data-dfm="1" class="${S.deform ? 'on' : ''}" title="Cambia le misure solo di questa faccia: quella opposta resta uguale">Deforma faccia</button></div>` : ''}
    ${dfm && S.deform ? deformCard(n, S.face) : push ? `<div class="row" style="margin-top:8px;align-items:flex-end"><div class="fld" style="width:84px"><label>Sposta di mm</label><input type="number" inputmode="decimal" step="0.5" id="ppv" value="1"></div>
    <button class="btn sm" data-pp="-">−</button><button class="btn sm" data-pp="+">+</button><button class="btn sm pri" data-pp="go">Applica</button></div>` : ''}
    ${fi.edges.length ? edgeTools('Bordi faccia mm', fi.edges.join(',')) : ''}
    <div class="row" style="margin-top:8px">${fi.group ? '' : `<button class="btn sm" data-act="mate">Sposta su…</button>`}${PLANAR(S.face) ? '<button class="btn sm" data-act="sketchface">Disegna su questa faccia</button><button class="btn sm" data-act="bed">Appoggia su questa faccia</button>' : ''}<button class="btn sm" data-act="join">Aggiungi al pezzo…</button></div>
    <p class="hint">${push ? 'Trascina la freccia blu. ' : ''}Ctrl+clic di nuovo (o tocca di nuovo) sulla stessa faccia per selezionare tutte le facce laterali. Tocca una forma nella barra per crearla appoggiata su questa faccia.</p></div>`;
  } else {
    const allE = geoOf(n).E.map(e => e.id);
    ctx = `${eatenIds.has(n.id) ? `<div class="card" style="border-color:#e5484d"><b>Nel pezzo finito non c'è</b><div style="font-size:12.5px">È tutto dentro ${eatenBy(n).map(h => '«' + esc(h.name) + '»').join(', ') || 'un foro'}: il foro lo toglie per intero. Sposta il corpo o elimina il foro (lo vedi con «Struttura»).</div></div>` : cutters(n).length ? `<div class="card"><b>Tagliato da</b><div style="font-size:12.5px;display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${cutters(n).map(h => `<button class="chip" data-pick="${esc(h.id)}" title="Seleziona il foro">${esc(h.name)}${h.hid ? ' (nascosto)' : h.cut ? ' (taglio di Dividi)' : ''}</button>`).join('')}</div></div>` : ''}<div class="row" style="margin-top:8px"><button class="btn sm" data-act="mate">Sposta su…</button><button class="btn sm" data-act="join">Aggiungi al pezzo…</button>${n.g ? '<button class="btn sm" data-act="unjoin">Separa dal pezzo</button>' : ''}</div>
    ${allE.length ? `<h4>Tutti gli spigoli del corpo</h4>${edgeTools('Misura mm', allE.join(','))}` : ''}`;
  }
  el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>${esc(n.name)}</h3><div class="sub" style="margin:0">${esc(n.baked ? 'Oggetto tagliato (forma fissa)' : d.label)}${n.hole ? ' · foro' : ''}${n.isx ? ' · interseca' : ''}${n.wall ? ' · pareti sagomate' : ''}${n.g ? ' · parte di un pezzo' : ''}</div></div><button class="ib" data-act="desel" title="Chiudi"><svg class="ic"><use href="#i-x"/></svg></button></div>
  ${levelChips(n)}${S.level === 'part' && groupOf(n).length > 1 ? '' : roleSeg([n])}${S.tool === 'scale' ? scaleCard() : ''}${ctx}
  <h4>Dimensioni</h4><div class="grid3">${pKeys.map(k => numF(n.type === 'box' && k === 'r' ? 'Raccordo tutto' : PL[k] || k, 'p.' + k, n.p[k], k === 'n' || k === 'seg' ? 1 : k.startsWith('s') && n.type === 'mesh' ? 0.05 : 0.5)).join('')}</div>
  <h4>Posizione centro (mm)</h4><div class="grid3">${[0, 1, 2].map(i => numF('XYZ'[i], 'pos.' + i, n.pos[i])).join('')}</div>
  <div class="row" style="align-items:flex-end;margin-top:6px"><div class="fld" style="width:110px"><label>Passo frecce mm</label><input type="number" inputmode="decimal" step="0.1" min="0.01" data-k="step" value="${S.step}"></div><p class="hint" style="flex:1;margin:0 0 4px">${esc(keyLabel(KEYS.map['n-l']?.[0]))} ${esc(keyLabel(KEYS.map['n-r']?.[0]))} ${esc(keyLabel(KEYS.map['n-u']?.[0]))} ${esc(keyLabel(KEYS.map['n-d']?.[0]))} spostano in X/Y secondo la vista, ${esc(keyLabel(KEYS.map['n-zu']?.[0]))}/${esc(keyLabel(KEYS.map['n-zd']?.[0]))} in Z.</p></div>
  <h4>Rotazione (gradi)</h4><div class="grid3">${[0, 1, 2].map(i => numF('XYZ'[i], 'rot.' + i, n.rot[i], 15)).join('')}</div>
  <div class="fld" style="margin-top:10px"><label>Nome</label><input data-k="name" value="${esc(n.name)}" style="font-size:16px"></div>
  ${n.hole && holeScope(n) ? (() => { const others = S.nodes.filter(x => !x.hole && !x.cut && x.g !== n.g && boxOfNode(x).intersectsBox(boxOfNode(n))); return `<div class="card"${others.length ? ' style="border-color:#f59e0b"' : ''}><div style="font-size:12.5px">Fa parte di un pezzo: fora <b>solo quel pezzo</b>${others.length ? `, non ${others.slice(0, 3).map(x => '«' + esc(x.name) + '»').join(', ')} che attraversa` : ''}.</div><div class="row" style="margin-top:6px"><button class="btn sm" data-act="holeall">Fora tutti i corpi che attraversa</button></div></div>`; })() : ''}
  ${n.hole ? '' : `<div class="row" style="margin:4px 0 6px">${COLORS.map(c => `<button class="sw ${n.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}" title="Colore"></button>`).join('')}</div>`}
  <h4>Azioni</h4>
  <div class="row"><button class="btn sm" data-act="bed">Porta sul piano</button><button class="btn sm" data-act="fix">Correggi imperfezioni</button>${skOfNode(n) ? '<button class="btn sm" data-act="resk" title="Riapre lo schizzo da cui è nato questo oggetto: «Crea solido 3D» lo ricostruisce">Modifica schizzo</button>' : ''}${n.sk ? '<button class="btn sm" data-act="editsk">Modifica contorno</button>' : ''}<button class="btn sm" data-act="wall" title="Disegna il profilo laterale delle pareti (onde, botte, svasature…)">Modifica pareti</button><button class="btn sm" data-act="dup">Duplica</button><button class="btn sm" data-act="hide" title="Nasconde l'oggetto (resta nel progetto; Maiusc+H)">Nascondi</button><button class="btn sm" data-act="mir-x">Specchia X</button><button class="btn sm" data-act="mir-y">Specchia Y</button><button class="btn sm" data-act="drop">Appoggia</button>${canSeparate(n) ? `<button class="btn sm" data-act="separate" title="${n.g ? 'Il pezzo torna in corpi indipendenti' : 'Un corpo per ogni parte staccata dell\'STL'}">Separa</button>` : ''}${n.g ? '<button class="btn sm" data-act="unjoin" title="Toglie solo questo corpo dal pezzo">Separa dal pezzo</button>' : ''}<button class="btn sm red" data-act="del">Elimina</button></div>
  ${skListHtml(S.sketches.filter(x => x.host === n.id))}
  <h4>Dividi in due</h4>
  <div class="row"><button class="btn sm" data-act="split">Scegli dove tagliare…</button></div>
  <h4>Svuota</h4>
  <div class="grid3">${numF('Pareti (mm)', 'sh.t', shellOpt().t, 0.5)}</div>
  <div class="sub" style="margin:6px 0 2px">Faccia da lasciare aperta</div>
  <div class="seg">${Object.entries({ none: 'Nessuna', top: 'Sopra', bot: 'Sotto', both: 'Sopra e sotto' }).map(([k, l]) => `<button class="${shellOpt().open === k ? 'on' : ''}" data-shopen="${k}">${l}</button>`).join('')}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm pri" data-act="shell" title="Toglie l'interno lasciando pareti dello spessore scelto">Svuota</button></div>
  <p class="hint">«Sopra» toglie anche la faccia in alto (una scatola senza coperchio), «Sotto» quella in basso. Si annulla con Ctrl+Z.</p>
  <h4>Serie lineare</h4>
  <div class="grid3">${numF('Copie totali', 'arr.n', store.get('f3arrN', 3), 1)}${numF('Passo X', 'arr.x', store.get('f3arrX', 20))}${numF('Passo Y', 'arr.y', store.get('f3arrY', 0))}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-act="arr-lin">Crea serie lineare</button></div>
  <h4>Serie circolare attorno a Z</h4>
  <div class="grid3">${numF(store.get('f3cirKeep', true) ? 'Copie attorno' : 'Elementi totali', 'cir.n', store.get('f3cirN', 6), 1)}${numF('Distanza dal centro mm', 'cir.r', store.get('f3cirR', 30))}${numF('Angolo iniziale °', 'cir.a', store.get('f3cirA', 0), 15)}</div>
  <label class="chk"><input type="checkbox" id="cirKeep" ${store.get('f3cirKeep', true) ? 'checked' : ''} style="accent-color:var(--acc)"> Pezzo al centro, copie attorno</label>
  <label class="chk"><input type="checkbox" id="cirRot" ${store.get('f3cirRot', true) ? 'checked' : ''} style="accent-color:var(--acc)"> Ruota le copie seguendo il cerchio</label>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-act="arr-circ">Crea serie circolare</button></div>
  <p class="hint">${store.get('f3cirKeep', true) ? 'Il pezzo selezionato resta dov\'è; le copie si dispongono attorno a lui alla distanza indicata (misurata da centro a centro).' : 'Il pezzo selezionato è il primo elemento della corona: il centro del cerchio sta alla distanza indicata, nella direzione opposta all\'angolo iniziale.'}</p>`;
}
function renderInspectorSoft() {
  const n = node(S.sel); if (!n) return;
  document.querySelectorAll('#insp [data-k^="pos."],#insp [data-k^="rot."]').forEach(inp => { if (document.activeElement !== inp) { const [a, i] = inp.dataset.k.split('.'); inp.value = n[a][i]; } });
}
function changed() {
  dropOrphanCuts();
  if (noBake) noBake = false; else bakeHoles();
  sync(); renderInspector(); renderStats(); scheduleCSG();
  $('#bUndo').disabled = !S.undo.length; $('#bRedo').disabled = !S.redo.length;
  store.set('f3proj', { n: S.nodes.filter(n => n.type !== 'mesh'), k: S.sketches, name: $('#pname').value, pid: S.pid, t: Date.now() });
  $('#sampleNote').style.display = S.isSample ? '' : 'none';
  scheduleSave();
}

/* ============ azioni sul modello ============ */
/* rototraslazione che porta il punto c1 (normale n1) in c2 con normale n2 */
function alignMat(c1, n1, c2, n2) {
  const q = new THREE.Quaternion().setFromUnitVectors(n1, n2);
  return new THREE.Matrix4().makeTranslation(c2.x, c2.y, c2.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-c1.x, -c1.y, -c1.z));
}
function addBody(type, extra = {}) {
  const b = modelBox(); const p = { ...DEF[type].p };
  const n = { id: uid(), name: DEF[type].label + ' ' + (S.nodes.filter(x => x.type === type).length + 1), type, p, pos: [0, 0, 0], rot: [0, 0, 0], hole: false, color: COLORS[0], ...extra };
  const sz = sizeOf(n); const host = node(S.sel), hf = host && S.face && S.face !== 'sides' ? S.face : null; let FB = null;
  if (hf) {
    FB = worldFace(host, hf); const base = baseOf(n);
    setFromMatrix(n, alignMat(base.wc, base.wn, FB.wc, FB.wn.clone().negate()).multiply(matOf(n)));
    if (host.color && !host.hole) n.color = host.color;
  } else n.pos = b.isEmpty() ? [0, 0, r2(sz[2] / 2)] : [r2(b.max.x + 8 + sz[0] / 2), r2((b.min.y + b.max.y) / 2), r2(sz[2] / 2)];
  commit(() => { S.nodes.push(n); clearSel(); S.sel = n.id; S.isSample = false; });
  if (FB) toast(`Appoggiato su: ${FB.label.toLowerCase()} di «${host.name}» (corpo separato)`);
}
function dropNodes(list) { const sol = list.filter(x => !x.hole); const b = modelBox(true, sol.length ? sol : list); if (b.isEmpty()) return; list.forEach(n => n.pos[2] = r2(n.pos[2] - b.min.z)); }
const dropAll = () => dropNodes(S.nodes);
function centerAll() { const b = modelBox(); if (b.isEmpty()) return; const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2; S.nodes.forEach(n => { n.pos[0] = r2(n.pos[0] - cx); n.pos[1] = r2(n.pos[1] - cy); }); }
/* ============ Ridimensiona: gizmo a cubetti + misure nel pannello. Scala il pezzo (o la selezione) attorno al centro della base ============ */
S.scaleLock = store.get('f3slock', true);
const scaleSet = () => manyBodies() ? selMoveSet() : groupOf(node(S.sel));
function scaleBox(ms) { const sol = ms.filter(x => !x.hole && !x.isx); return modelBox(true, sol.length ? sol : ms); }
function scaleOrigin(ms) { const b = scaleBox(ms); return [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z]; }
function scaleGizmo() { const ms = scaleSet(); if (!ms.length) return; pivot.position.copy(scaleBox(ms).getCenter(V3())); pivot.rotation.set(0, 0, 0); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(); tc.setMode('scale'); tc.attach(pivot); }
function scaleLive() {   // durante il trascinamento: riparte dalle misure iniziali e aggiorna solo le mesh coinvolte
  let f = [pivot.scale.x, pivot.scale.y, pivot.scale.z].map(v => Math.min(20, Math.max(0.05, Math.abs(v))));
  if (tc.axis === 'XYZ') { const d = (ptrXY[0] - scaleOrig.p0[0]) - (ptrXY[1] - scaleOrig.p0[1]); f = Array(3).fill(Math.min(20, Math.max(0.05, 2 ** (d / 160)))); }   // cubetto centrale: verso destra/su ingrandisce, ogni 160 px raddoppia
  if (S.scaleLock) { let k = 0; for (let i = 1; i < 3; i++) if (Math.abs(f[i] - 1) > Math.abs(f[k] - 1)) k = i; f = [f[k], f[k], f[k]]; }
  const ms = scaleOrig.ms.map(([n, js]) => { for (const key of Object.keys(n)) delete n[key]; Object.assign(n, JSON.parse(js)); return n; });
  scaleNodes(ms, f, scaleOrig.o);
  for (const n of ms) { const m = meshById[n.id]; if (!m) continue; const e = geoOf(n); m.geometry = e.g; if (m.children[0]) m.children[0].geometry = e.edges; m.position.set(...n.pos); m.quaternion.copy(quatOf(n)); }
  const sz = boxSize(scaleBox(ms)); [0, 1, 2].forEach(i => { const inp = $('#rs' + i); if (inp) inp.value = r2(sz[i]); }); const pp = $('#rsP'); if (pp) pp.value = r2(f[0] * 100);
  renderStats(); invalidate();
}
function resizeSel(f) { const ms = scaleSet(); if (!ms.length || f.some(v => !(v > 0))) return; const o = scaleOrigin(ms); commit(() => scaleNodes(ms, f, o)); }
function scaleCard() {
  const ms = scaleSet(); if (!ms.length) return '';
  const sz = boxSize(scaleBox(ms)).map(r2), what = manyBodies() ? 'la selezione' : ms.length > 1 ? 'il pezzo' : 'l\'oggetto';
  return `<div class="card"><b>Ridimensiona ${what}</b>
  <div class="grid3" style="margin-top:6px">${[0, 1, 2].map(i => `<div class="fld"><label>${'XYZ'[i]} mm</label><input type="number" inputmode="decimal" step="0.5" min="0.1" id="rs${i}" value="${sz[i]}"></div>`).join('')}</div>
  <div class="row" style="margin-top:6px;align-items:flex-end"><div class="fld" style="width:84px"><label>Scala %</label><input type="number" inputmode="decimal" step="5" min="1" id="rsP" value="100"></div><button class="btn sm pri" data-rs="go">Applica</button><button class="btn sm" data-rs="50">½</button><button class="btn sm" data-rs="200">×2</button></div>
  <label class="chk"><input type="checkbox" id="rsLock" ${S.scaleLock ? 'checked' : ''} style="accent-color:var(--acc)"> Mantieni le proporzioni</label>
  <p class="hint">Trascina i cubetti del gizmo (quello al centro scala tutto insieme) oppure scrivi le misure. La base resta appoggiata dov'è; i raccordi mantengono il loro raggio.</p></div>`;
}
function scaleModel(f) { const b = modelBox(); scaleNodes(S.nodes, f, [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z]); }
/* scala dei corpi della lista attorno al punto o (fattori f in X, Y, Z del mondo): cambia le misure, non deforma la mesh */
function scaleNodes(list, f, o) {
  for (const n of list) {
    n.pos = n.pos.map((v, i) => r2(o[i] + (v - o[i]) * f[i]));
    const R = new THREE.Matrix4().makeRotationFromQuaternion(quatOf(n));
    const lf = [0, 1, 2].map(i => { const v = V3(0, 0, 0).setComponent(i, 1).applyMatrix4(R); const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]; return f[a.indexOf(Math.max(...a))]; });
    const p = n.p, rad = Math.sqrt(lf[0] * lf[1]), all = Math.cbrt(lf[0] * lf[1] * lf[2]);
    const Sc = (k, s) => { if (p[k] != null) p[k] = r2(p[k] * s); };
    switch (n.type) {
      case 'box': Sc('w', lf[0]); Sc('d', lf[1]); Sc('h', lf[2]); Sc('r', Math.min(...lf)); break;
      case 'wedge': Sc('w', lf[0]); Sc('d', lf[1]); Sc('h', lf[2]); break;
      case 'cylinder': case 'prism': Sc('r', rad); Sc('h', lf[2]); break;
      case 'tube': Sc('ro', rad); Sc('ri', rad); Sc('h', lf[2]); break;
      case 'cone': Sc('r1', rad); Sc('r2', rad); Sc('h', lf[2]); break;
      case 'sphere': Sc('r', all); break;
      case 'torus': Sc('R', rad); Sc('r', all); break;
      case 'extrude': n.pts = n.pts.map(q => [r2(q[0] * lf[0]), r2(q[1] * lf[1])]); Sc('h', lf[2]);
        if (n.sk) n.sk = n.sk.map(q => { const o = { p: [r2(q.p[0] * lf[0]), r2(q.p[1] * lf[1])] }; if (q.a) o.a = 1; for (const h of ['i', 'o']) if (q[h]) o[h] = [r2(q[h][0] * lf[0]), r2(q[h][1] * lf[1])]; return o; }); break;
      case 'mesh': p.sx *= lf[0]; p.sy *= lf[1]; p.sz *= lf[2]; break;
    }
    if (n.tap) for (const c of ['t', 'b']) if (n.tap[c]) { const t = n.tap[c]; n.tap[c] = [t[0], t[1], r2(t[2] * lf[0]), r2(t[3] * lf[1])]; }
    if (n.wall) { const sr = Math.sqrt(lf[0] * lf[1]); n.wall.pts.forEach(q => { q.p[0] = r2(q.p[0] * sr); for (const h of ['i', 'o']) if (q[h]) q[h][0] = r2(q[h][0] * sr); }); }
  }
}
function mirrorCopy(n, axis) {
  const b = modelBox(); const i = 'xyz'.indexOf(axis); const c = i === 0 ? (b.min.x + b.max.x) / 2 : (b.min.y + b.max.y) / 2;
  const m = structuredClone(n); m.id = uid(); m.name = n.name + ' (specchio)'; delete m.g; delete m.mods; delete m.sk;
  m.pos[i] = r2(2 * c - n.pos[i]); m.rot = m.rot.map((v, k) => k === i ? v : -v);
  if (m.type === 'extrude') m.pts = m.pts.map(q => i === 0 ? [-q[0], q[1]] : [q[0], -q[1]]).reverse();
  if (m.type === 'wedge' && i === 0) m.rot[2] += 180;
  if (m.tap) for (const c of ['t', 'b']) if (m.tap[c]) m.tap[c][i === 0 ? 2 : 3] *= -1;
  return m;
}
function cloneNode(n, name) { const m = structuredClone(n); m.id = uid(); m.name = name; delete m.g; return m; }
/* copia di un corpo o di un pezzo intero, trasformata da M (matrice mondo): le copie di un pezzo restano unite tra loro */
function copyGroup(ms, M, suffix) {
  const g2 = ms.length > 1 ? 'p' + uid().slice(1) : null;
  return ms.map(x => { const m = cloneNode(x, x.name + suffix); if (g2) m.g = g2; setFromMatrix(m, M.clone().multiply(matOf(x))); return m; });
}
function arrayLinear(n, count, dx, dy) { const ms = groupOf(n), out = []; for (let k = 1; k < count; k++) out.push(...copyGroup(ms, new THREE.Matrix4().makeTranslation(dx * k, dy * k, 0), ' ' + (k + 1))); return out; }
/* serie circolare attorno a Z. keep: il pezzo resta al centro e «count» copie gli stanno attorno a distanza R;
   altrimenti il pezzo è il primo elemento di una corona di «count» elementi il cui centro sta a distanza R da lui. */
function arrayCirc(n, count, R, a0, keep, rotate) {
  const ms = groupOf(n), c = modelBox(true, ms).getCenter(V3()); c.z = 0; const out = [], A0 = a0 * D2R;
  const ctr = keep ? c : c.clone().sub(V3(R * Math.cos(A0), R * Math.sin(A0), 0));
  for (let k = keep ? 0 : 1; k < count; k++) {
    const a = A0 + 2 * Math.PI * k / count, t = ctr.clone().add(V3(R * Math.cos(a), R * Math.sin(a), 0));
    const M = new THREE.Matrix4().makeTranslation(t.x, t.y, 0).multiply(new THREE.Matrix4().makeRotationZ(rotate ? a - A0 : 0)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, 0));
    out.push(...copyGroup(ms, M, ' ' + (k + 1)));
  }
  return out;
}
function duplicateSel() {
  const n = node(S.sel); if (!n) { toast('Seleziona prima cosa duplicare'); return; }
  if (isMulti()) {
    const ms = selMoveSet(), w = modelBox(true, ms), copies = copySet(ms, new THREE.Matrix4().makeTranslation(r2(w.max.x - w.min.x + 5), 0, 0), ' copia');
    commit(() => { S.nodes.push(...copies); setMulti(S.msel.map(id => copies[ms.findIndex(x => x.id === id)]?.id)); }); return;
  }
  const ms = groupOf(n), w = modelBox(true, ms), copies = copyGroup(ms, new THREE.Matrix4().makeTranslation(r2(w.max.x - w.min.x + 5), 0, 0), ' copia');
  commit(() => { S.nodes.push(...copies); clearSel(); S.sel = copies[ms.indexOf(n)].id; });
}
function deleteSel() {
  const del = selIds().map(node).filter(Boolean); if (!del.length) return;
  commit(() => { del.forEach(unjoin); S.nodes = S.nodes.filter(x => !del.includes(x)); clearSel(); });
  if (del.length > 1) toast(`${del.length} oggetti eliminati`);
}
function toggleHoleSel() { const ns = selIds().map(node).filter(Boolean); if (!ns.length) return; const v = !ns.every(x => x.hole); commit(() => ns.forEach(x => { x.hole = v; if (v) delete x.isx; else if (x.ag) { delete x.g; delete x.ag; } })); }
function joinSel() {   // unisce in un unico pezzo tutti i corpi scelti (solo su richiesta esplicita)
  const ms = selMoveSet(); if (ms.length < 2) return;
  commit(() => { const g = ms.find(x => x.g)?.g || 'p' + uid().slice(1); ms.forEach(x => x.g = g); });
  toast('Uniti in un pezzo: ora si muovono insieme');
}
/* booleane tra oggetti scelti (ogni pezzo conta come un oggetto). Il risultato resta modificabile:
   Unisci = stesso pezzo; Taglia = gli altri diventano fori del pezzo principale; Interseca = gli altri diventano corpi «isx»
   del pezzo, che tiene solo il volume in comune. Un pezzo-utensile che contiene già fori o intersezioni viene prima fuso in una mesh. */
function selPieces() {
  const by = new Map(); selIds().map(node).filter(Boolean).forEach(n => { const k = n.g || n.id; if (!by.has(k)) by.set(k, { key: k, ms: groupOf(n) }); });
  return [...by.values()].map(u => { const m0 = u.ms.find(x => !x.hole && !x.isx) || u.ms[0]; return { ...u, name: u.ms.length > 1 ? 'Pezzo ' + m0.name : m0.name, solid: u.ms.some(x => !x.hole && !x.isx) }; });
}
/* corpi nati da uno schizzo (n.from = id dello schizzo), anche dentro i pezzi già fusi (n.src) */
const hasFrom = (n, id) => n.from === id || (n.src || []).some(x => hasFrom(x, id));
const skOfNode = n => { if (n.from && S.sketches.some(k => k.id === n.from)) return n.from; for (const x of n.src || []) { const k = skOfNode(x); if (k) return k; } return null; };
const deepNodes = list => list.flatMap(n => [n, ...deepNodes(n.src || [])]);
/* sfonde i pezzi fusi che contengono corpi dello schizzo id (rimettendo i corpi d'origine dove il pezzo è ora) e toglie i corpi dello schizzo.
   Restituisce il g dei corpi tolti (il pezzo su cui lo scasso era disegnato) */
function unbakeSketch(id) {
  let g = null;
  for (let guard = 0; guard < 50; guard++) {
    const m = S.nodes.find(x => x.src && !x.from && hasFrom(x, id)); if (!m) break;
    const D = matOf(m).multiply(new THREE.Matrix4().fromArray(m.srcM || matOf(m).toArray()).invert()), src = structuredClone(m.src);
    src.forEach(x => setFromMatrix(x, D.clone().multiply(matOf(x))));
    const host = src.find(x => !x.hole && !hasFrom(x, id)) || null;
    S.sketches.forEach(k => { if (k.host === m.id) { const F = skWorld(k); k.host = host?.id || null; k.f = skLocal(F, host); } });
    S.nodes.splice(S.nodes.indexOf(m), 1, ...src);
    if (S.sel === m.id) S.sel = null; S.msel = S.msel.filter(i => i !== m.id);
  }
  S.nodes = S.nodes.filter(x => { if (x.from !== id) return true; if (x.g && (x.hole || !g)) g = x.hole ? x.g : g || x.g; return false; });
  return g;
}
function bakePiece(ms, geo0) {   // un pezzo con fori/intersezioni → un solo corpo mesh con la forma risultante
  const hs = ms.filter(x => x.hole), mem = ms.filter(x => !x.hole);
  const geo = geo0 || partGeo(mem, hs, csgEval()).geo; geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(V3());
  const g = geo.clone().translate(-c.x, -c.y, -c.z); g.deleteAttribute('normal'); g.computeVertexNormals();
  const mid = uid(); meshStore[mid] = { geo: g }; const m0 = mem.find(x => !x.isx) || ms[0];
  const n = { id: uid(), name: (ms.filter(x => !x.hole).length > 1 ? 'Pezzo ' : '') + m0.name.replace(/^(Pezzo )+/, ''), type: 'mesh', p: { sx: 1, sy: 1, sz: 1 }, pos: [c.x, c.y, c.z].map(r2), rot: [0, 0, 0], hole: false, color: m0.color || COLORS[0], mid };
  n.src = structuredClone(ms); n.srcM = matOf(n).toArray().map(r4);   // ricetta: i corpi d'origine e dove stava il pezzo (per ricostruirlo dallo schizzo)
  if (ms.length === 1 && ms[0].g) n.g = ms[0].g;
  S.nodes.splice(S.nodes.indexOf(ms[0]), 1, n); S.nodes = S.nodes.filter(x => !ms.includes(x)); return [n];
}
/* ---------- Svuota: toglie l'interno lasciando pareti di spessore t. open = none|top|bot|both (faccia in alto / in basso, Z del mondo).
   Interno esatto per i corpi semplici (offset 2D della sezione con Manifold CrossSection): box, prism, extrude, cylinder, tube
   a sezione costante (raccordi verticali compresi) e torniti senza raccordi (cono, sfera, toro). Per il resto (STL, pezzi forati o uniti,
   raccordi sui tappi, deformazioni) interno approssimato: levelSet della distanza dalla superficie (three-mesh-bvh), poi ∩ oggetto. ---------- */
const SHELL_OPEN = { none: 'Chiuso', top: 'Aperto sopra', bot: 'Aperto sotto', both: 'Sopra e sotto' };
const shellOpt = () => ({ t: Math.max(0.2, +store.get('f3shT', 2) || 2), open: SHELL_OPEN[store.get('f3shO', 'top')] ? store.get('f3shO', 'top') : 'top' });
function shellExact(n, t, own, open = 'none') {   // interno nel riferimento locale del corpo: { I, opened } (opened = aperture già fatte); null se serve l'approssimazione
  if (n.tap || wallOk(n.wall) || n.isx) return null;
  const D = describeRaw(n), mods = Object.keys(n.mods || {});
  if (['box', 'prism', 'extrude', 'cylinder', 'tube'].includes(n.type)) {
    if (mods.some(k => !/^v\d+$/.test(k))) return null;   // raccordi sui tappi: la sezione non è costante
    const M = toMF(geoOf(n).g, own), bb = M.boundingBox(), z0 = bb.min[2], z1 = bb.max[2];
    const cs = M.slice((z0 + z1) / 2); own.push(cs); const ci = cs.offset(-t, 'Miter', 4); own.push(ci);
    if (ci.area() < 0.01 || z1 - z0 <= 2 * t + 0.01) throw new Error('pareti troppo spesse per questo oggetto');
    /* asse del corpo verticale (anche capovolto): l'apertura è solo un'estrusione più lunga, senza booleane in più */
    const wz = V3(0, 0, 1).applyQuaternion(quatOf(n)).z, up = wz > 0.9999, dn = wz < -0.9999, T = open === 'top' || open === 'both', B = open === 'bot' || open === 'both';
    const oTop = (up && T) || (dn && B), oBot = (up && B) || (dn && T), lo = z0 + (oBot ? -1 : t), hi = z1 + (oTop ? 1 : -t);
    const e = ci.extrude(hi - lo); own.push(e); const I = e.translate([0, 0, lo]); own.push(I); return { I, opened: up || dn };
  }
  if (D.k === 'lathe' && !mods.length) {
    const P = D.prof.map(p => [p[0], p[1]]); if (polyArea(P) < 0) P.reverse();
    const Q = P.map(p => [-p[0], p[1]]).reverse();   // metà specchiata: l'asse non è una parete
    const cs = new MF.CrossSection([P, Q], 'NonZero'); own.push(cs); const ci = cs.offset(-t, 'Miter', 4); own.push(ci);
    if (ci.area() < 0.01) throw new Error('pareti troppo spesse per questo oggetto');
    const I = ci.revolve(D.seg || 64); own.push(I); return { I };
  }
  if (n.type === 'sphere' && !mods.length && n.p.r - t > 0.05) { const I = MF.Manifold.sphere(n.p.r - t, 96); own.push(I); return { I }; }
  if (n.type === 'torus' && !mods.length && n.p.r - t > 0.05) { const c = MF.CrossSection.circle(n.p.r - t, 48); own.push(c); const c2 = c.translate([n.p.R, 0]); own.push(c2); const I = c2.revolve(96); own.push(I); return { I }; }
  return null;
}
/* foro allargato di t (nel mondo): ogni punto a meno di t dal foro è fuori dall'interno, così attorno al foro resta una parete.
   I raccordi del foro si ignorano (l'allargamento è un po' più grande: la parete non è mai più sottile di t). */
function shellGrow(h, t, own) {
  if (h.tap || wallOk(h.wall)) return null;
  const D = describeRaw(h), W = matOf(h).elements; let G = null;
  if (['box', 'prism', 'extrude', 'cylinder', 'tube'].includes(h.type)) {
    const M = toMF(geoOf(h).g, own), bb = M.boundingBox(), z0 = bb.min[2], z1 = bb.max[2];
    const cs = M.slice((z0 + z1) / 2); own.push(cs); const co = cs.offset(t, 'Miter', 2); own.push(co);
    const e = co.extrude(z1 - z0 + 2 * t); own.push(e); G = e.translate([0, 0, z0 - t]); own.push(G);
  } else if (D.k === 'lathe') {
    const P = D.prof.map(p => [p[0], p[1]]); if (polyArea(P) < 0) P.reverse(); const Q = P.map(p => [-p[0], p[1]]).reverse();
    const cs = new MF.CrossSection([P, Q], 'NonZero'); own.push(cs); const co = cs.offset(t, 'Miter', 2); own.push(co); G = co.revolve(D.seg || 64); own.push(G);
  } else if (h.type === 'sphere') { G = MF.Manifold.sphere(h.p.r + t, 96); own.push(G); }
  else if (h.type === 'torus') { const c = MF.CrossSection.circle(h.p.r + t, 48); own.push(c); const c2 = c.translate([h.p.R, 0]); own.push(c2); G = c2.revolve(96); own.push(G); }
  else if (h.type === 'mesh' && h.src) { const r = recipeOf(h); if (!r || r.hs.length || r.sol.length !== 1) return null; return shellGrow(r.sol[0], t, own); }
  if (!G) return null; const Gw = G.transform(W); own.push(Gw); return Gw;
}
/* ricetta di un oggetto forato (bakePiece): i corpi d'origine portati dove sta ora il pezzo */
function recipeOf(n) {
  if (!n.src?.length) return null;
  const D = matOf(n).multiply(new THREE.Matrix4().fromArray(n.srcM || matOf(n).toArray()).invert()), src = structuredClone(n.src);
  src.forEach(x => setFromMatrix(x, D.clone().multiply(matOf(x))));
  if (src.some(x => x.type === 'mesh' && !meshStore[x.mid])) return null;
  return { sol: src.filter(x => !x.hole && !x.isx && !x.hid), hs: src.filter(x => x.hole), isx: src.some(x => x.isx) };
}
/* interno esatto nel mondo di un corpo con i fori che lo tagliano: interno(corpo) − fori allargati di t. Per un oggetto forato
   si usa la ricetta (anche più livelli), ma solo se la ricetta dà ancora la stessa forma (una faccia spostata dopo la fusione la cambia). */
function shellInner(n, hs, t, own, open) {   // { I: interno del corpo nel mondo (senza fori), opened, G: fori allargati da togliere dopo le aperture }
  let R;
  if (n.type === 'mesh' && n.src) {
    const r = recipeOf(n); if (!r || r.isx || r.sol.length !== 1) return null;
    const vNow = toMF(bakedGeo(n), own).volume(), g = mfBool(r.sol.map(bakedGeo), r.hs.map(bakedGeo)); if (!g) return null;
    const vR = toMF(g, own).volume(); if (Math.abs(vNow - vR) > 0.003 * Math.max(1, vNow)) return null;
    R = shellInner(r.sol[0], r.hs, t, own, open); if (!R) return null;
  } else { const L = shellExact(n, t, own, open); if (!L) return null; const I = L.I.transform(matOf(n).elements); own.push(I); R = { I, opened: !!L.opened, G: [] }; }
  for (const h of hs) { const G = shellGrow(h, t, own); if (!G) return null; R.G.push(G); }
  return R;
}
async function shellApprox(M, gw, t, own) {   // interno = punti dell'oggetto a più di t dalla superficie
  const { MeshBVH } = await import('three-mesh-bvh');
  const g = new THREE.BufferGeometry(); g.setAttribute('position', (gw.index ? gw.toNonIndexed() : gw).attributes.position.clone());
  const bvh = new MeshBVH(g), bb = M.boundingBox(), sz = [0, 1, 2].map(i => bb.max[i] - bb.min[i]);
  const edge = Math.max(t / 2, Math.cbrt(sz[0] * sz[1] * sz[2] / 1.2e6)), P = new THREE.Vector3(), hit = {}, cap = 2 * t;
  const sdf = p => { P.set(p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z); const r = bvh.closestPointToPoint(P, hit, 0, cap); return (r ? Math.min(r.distance, cap) : cap) - t; };
  const L = MF.Manifold.levelSet(sdf, { min: bb.min.map(v => v - edge), max: bb.max.map(v => v + edge) }, edge, 0, edge / 20); own.push(L);
  const I = M.intersect(L); own.push(I); return { I, edge };
}
async function shellSel() {
  const n = node(S.sel); if (!n || n.hole || n.cut) { toast('Scegli l\'oggetto da svuotare'); return; }
  if (!MF) { toast('Il motore delle booleane si sta ancora caricando: riprova tra un attimo'); return; }
  const { t, open } = shellOpt(), k = n.g || n.id, mem = groupOf(n).filter(x => !x.hole && !x.cut && !x.hid), hs = partHoles(k, mem, S.nodes.filter(x => x.hole));
  toast('Svuoto «' + n.name + '»…', 1500); await new Promise(r => setTimeout(r, 40));
  const own = []; let geo, approx = false;
  try {
    const single = mem.length === 1 && !hs.length;
    const gw = single ? bakedGeo(mem[0]) : mfBool(mem.filter(x => !x.isx).map(bakedGeo), hs.map(bakedGeo), (() => { const s = new Map(); mem.filter(x => x.isx).forEach(x => { if (!s.has(x.isx)) s.set(x.isx, []); s.get(x.isx).push(bakedGeo(x)); }); return [...s.values()]; })());
    if (!gw) throw new Error('l\'oggetto non è un solido chiuso');
    const M = toMF(gw, own), bb = M.boundingBox(); let I, eps = 0.002, G = [], opened = false;
    const IE = mem.length === 1 && !mem[0].isx ? shellInner(mem[0], hs, t, own, open) : null;
    if (IE) ({ I, G, opened } = IE);
    else { approx = true; const r = await shellApprox(M, gw, t, own); I = r.I; eps = Math.max(0.01, 0.35 * r.edge); }
    if (I.isEmpty() || I.volume() < 1e-3) throw new Error('pareti troppo spesse per questo oggetto');
    const ib = I.boundingBox(), parts = [I];
    const col = (h, z0, z1) => { const cs = I.slice(h); own.push(cs); if (cs.area() < 0.05) throw new Error('la faccia ' + (z1 > h ? 'superiore' : 'inferiore') + ' non ha spazio per un\'apertura'); const e = cs.extrude(z1 - z0); own.push(e); const c = e.translate([0, 0, z0]); own.push(c); parts.push(c); };
    if (!opened && (open === 'top' || open === 'both')) { const h = ib.max[2] - eps; col(h, h, bb.max[2] + 1); }
    if (!opened && (open === 'bot' || open === 'both')) { const h = ib.min[2] + eps; col(h, bb.min[2] - 1, h); }
    let C = parts.length > 1 ? MF.Manifold.union(parts) : I; if (C !== I) own.push(C);
    /* i fori allargati si tolgono dopo le aperture: niente superfici coincidenti (lascerebbero triangoli ad ago e righe) */
    if (G.length) { const Gu = G.length > 1 ? MF.Manifold.union(G) : G[0]; if (Gu !== G[0]) own.push(Gu); C = C.subtract(Gu); own.push(C); }
    let R = M.subtract(C); own.push(R); R = R.setTolerance(0.01); own.push(R);
    if (R.isEmpty() || R.volume() < 1e-3) throw new Error('non resta niente dell\'oggetto');
    geo = fromMF(R);
  } catch (e) { console.warn(e); toast('Non riesco a svuotarlo: ' + (e?.message || e), 5000); return; }
  finally { own.forEach(m => { try { m.delete(); } catch { } }); }
  const ms = [...mem, ...hs.filter(h => h.g === k)], base = (mem.find(x => !x.isx) || mem[0]).name.replace(/ svuotato$/, '');
  commit(() => { const [nn] = bakePiece(ms, geo); nn.name = base + ' svuotato'; S.sel = nn.id; S.face = null; S.fsel = []; S.msel = []; });
  toast(`Svuotato: pareti di ${fmt(t)} mm, ${SHELL_OPEN[open].toLowerCase()}${approx ? ' (interno approssimato: oggetto complesso)' : ''}`, 4000);
}
const BOOL = { union: 'Unisci', isect: 'Interseca', cut: 'Taglia' };
function boolOp(kind, tk) {
  const U = selPieces(); if (U.length < 2) { toast('Seleziona almeno due oggetti: Maiusc+clic su ciascuno o un riquadro'); return; }
  const T = U.find(u => u.key === tk) || U[0], tools = U.filter(u => u !== T);
  if (!T.solid) { toast('L\'oggetto principale deve essere un solido, non un foro'); return; }
  const mixed = u => u.ms.some(x => x.hole || x.isx);
  commit(() => {
    let tms = T.ms; if (kind === 'union' && tms.some(x => x.isx)) tms = bakePiece(tms);
    const g = tms.find(x => x.g)?.g || 'p' + uid().slice(1); tms.forEach(x => x.g = g);
    for (const u of tools) {
      const ms = kind !== 'union' && mixed(u) ? bakePiece(u.ms) : u.ms, ik = 'i' + uid().slice(1, 7);
      ms.forEach(x => {
        x.g = g;
        if (kind === 'cut') { x.hole = true; delete x.isx; }
        else if (kind === 'isect' && !x.hole) x.isx = ik;
      });
    }
    clearSel(); S.sel = tms[0].id; S.level = 'part';   // resta selezionato il pezzo risultante
  });
  toast(kind === 'union' ? 'Uniti in un solo pezzo' : kind === 'cut' ? `«${T.name}» tagliato: gli altri oggetti ora sono fori del pezzo (li vedi con «Struttura»)` : `Intersezione: di «${T.name}» resta solo la parte in comune (i corpi usati li vedi con «Struttura»)`);
}
function boolHTML() {
  const U = selPieces();
  if (U.length < 2) return '<p class="hint" style="margin:0">Seleziona almeno due oggetti: Maiusc+clic su ciascuno, oppure Alt+trascina un riquadro (o lo strumento Riquadro).</p>';
  const T = U[0], ic = k => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.5">${k === 'union' ? '<path d="M9 6a6 6 0 0 1 3 .8A6 6 0 1 1 12 17.2 6 6 0 1 1 9 6z" fill="currentColor" fill-opacity=".35"/>' : k === 'isect' ? '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/><path d="M12 6.8a6 6 0 0 1 0 10.4 6 6 0 0 1 0-10.4z" fill="currentColor" fill-opacity=".55"/>' : '<path d="M9 6a6 6 0 0 1 3 .8 6 6 0 0 0 0 10.4A6 6 0 1 1 9 6z" fill="currentColor" fill-opacity=".35"/><circle cx="15" cy="12" r="6" stroke-dasharray="2 2"/>'}</svg>`;
  return `<div class="fld"><label>Oggetto principale</label><select id="boolT">${U.map(u => `<option value="${esc(u.key)}" ${u === T ? 'selected' : ''} ${u.solid ? '' : 'disabled'}>${esc(u.name)}</option>`).join('')}</select></div>
  <div class="bmenu">${Object.entries(BOOL).map(([k, l]) => `<button class="mi" data-bool="${k}">${ic(k)}<span><b>${l}</b><small>${k === 'union' ? 'Diventano un solo pezzo' : k === 'isect' ? 'Resta solo il volume in comune' : `Gli altri scavano l'oggetto principale`}</small></span></button>`).join('')}</div>`;
}
const boolTarget = () => $('#boolT')?.value;
function unjoinSel() { const ns = selIds().map(node).filter(x => x?.g); if (!ns.length) return; commit(() => ns.forEach(unjoin)); toast('Separati dai loro pezzi'); }
/* Separa: un pezzo composto torna in corpi indipendenti (ogni foro resta con i corpi che attraversa);
   un STL fatto di più parti staccate diventa un corpo per parte (i gusci interni restano col corpo che li contiene) */
const canSeparate = n => !!n && (!!n.g || n.type === 'mesh');
function meshShells(geo) {
  const pos = geo.attributes.position, idx = geo.index, T = idx ? idx.count / 3 : pos.count / 3, vi = k => idx ? idx.getX(k) : k;
  const key = new Map(), vid = i => { const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`; let v = key.get(k); if (v === undefined) key.set(k, v = key.size); return v; };
  const par = [], find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  const tv = new Int32Array(T * 3); for (let k = 0; k < T * 3; k++) { const v = vid(vi(k)); tv[k] = v; if (par[v] === undefined) par[v] = v; }
  for (let t = 0; t < T; t++) { uni(tv[3 * t], tv[3 * t + 1]); uni(tv[3 * t], tv[3 * t + 2]); }
  const comp = new Map(); for (let t = 0; t < T; t++) { const r = find(tv[3 * t]); if (!comp.has(r)) comp.set(r, []); comp.get(r).push(t); }
  const a = V3(), b = V3(), c = V3();
  return [...comp.values()].map(tris => {
    const arr = new Float32Array(tris.length * 9); let vol = 0;
    tris.forEach((t, j) => { for (let q = 0; q < 3; q++) { const i = vi(3 * t + q); arr.set([pos.getX(i), pos.getY(i), pos.getZ(i)], j * 9 + q * 3); }
      a.fromArray(arr, j * 9); b.fromArray(arr, j * 9 + 3); c.fromArray(arr, j * 9 + 6); vol += a.dot(b.cross(c)) / 6; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); g.computeBoundingBox(); return { g, vol, box: g.boundingBox.clone() };
  });
}
function separateMesh(n) {   // → nuovi corpi, oppure null se è già un pezzo unico
  const m = meshStore[n.mid]; if (!m) return null;
  let sh = meshShells(m.geo); if (sh.length < 2) return null;
  if (sh.length > 300) { toast('Troppe parti staccate (' + sh.length + '): non lo separo'); return []; }
  const outer = sh.filter(x => x.vol >= 0), inner = sh.filter(x => x.vol < 0);   // guscio interno (normali verso dentro) = cavità
  inner.forEach(x => { const host = outer.filter(o => o.box.containsBox(x.box)).sort((p, q) => p.box.getSize(V3()).length() - q.box.getSize(V3()).length())[0]; if (host) (host.kids ||= []).push(x); else outer.push(x); });
  if (outer.length < 2) return null;
  const sc = [n.p.sx, n.p.sy, n.p.sz];
  return outer.map((o, k) => {
    const parts = [o, ...(o.kids || [])], g = parts.length > 1 ? mergeGeos(parts.map(x => x.g)) : o.g; g.computeBoundingBox();
    const c = g.boundingBox.getCenter(V3()); g.translate(-c.x, -c.y, -c.z); g.computeBoundingBox(); g.computeVertexNormals();
    const mid = uid(); meshStore[mid] = { geo: g };
    const x = cloneNode(n, n.name + ' ' + (k + 1)); x.mid = mid; delete x.mods;
    setFromMatrix(x, matOf(n).multiply(new THREE.Matrix4().makeTranslation(c.x * sc[0], c.y * sc[1], c.z * sc[2]))); return x;
  });
}
function separatePart(ms) {
  const solids = ms.filter(x => !x.hole), holes = ms.filter(x => x.hole), out = [];
  solids.forEach(x => { delete x.g; delete x.isx; });
  for (const h of holes) {
    const hb = boxOfNode(h), tg = solids.filter(x => boxOfNode(x).intersectsBox(hb));
    if (!tg.length) { h.g = 'p' + uid().slice(1); continue; }   // non toccava nulla: resta un foro che non buca altri pezzi
    tg.forEach((x, i) => { x.g ||= 'p' + uid().slice(1); if (!i) h.g = x.g; else { const c = cloneNode(h, h.name); c.g = x.g; out.push(c); } });
  }
  return out;
}
function separateSel() {
  const ns = selIds().map(node).filter(Boolean), parts = new Map(), meshes = [];
  ns.forEach(n => { if (n.g) parts.set(n.g, groupOf(n)); else if (n.type === 'mesh') meshes.push(n); });
  const split = meshes.map(n => [n, separateMesh(n)]).filter(([, r]) => r?.length);
  if (!parts.size && !split.length) { toast(ns.some(n => n.type === 'mesh') ? 'È già un corpo unico: nessuna parte staccata' : 'Niente da separare: scegli un pezzo composto da più corpi o un STL con più parti'); return; }
  let nb = 0;
  commit(() => {
    const keep = [];
    for (const ms of parts.values()) { S.nodes.push(...separatePart(ms)); keep.push(...ms.filter(x => !x.hole)); }
    for (const [n, r] of split) { S.nodes.splice(S.nodes.indexOf(n), 1, ...r); keep.push(...r); }
    nb = keep.length; setMulti(keep.map(x => x.id));
  });
  toast(`Separato in ${nb} corpi indipendenti`);
}
/* allinea / distribuisci: ogni pezzo si muove intero; riferimento = ingombro della selezione o l'ultimo scelto */
S.alignLast = store.get('f3alr', false);
function alignUnits() {
  const by = new Map(), done = new Set(); selIds().map(node).filter(Boolean).forEach(n => { const k = n.hole ? n.id : n.g || n.id; if (by.has(k) || done.has(n.id)) return; const ms = moveSet([n.id], false).filter(x => !done.has(x.id)); ms.forEach(x => done.add(x.id)); by.set(k, ms); });
  return [...by.values()].map(ms => { const b = new THREE.Box3(), sol = ms.filter(x => !x.hole && !x.cut); (sol.length ? sol : ms).forEach(x => b.union(boxOfNode(x))); return { ms, b, last: ms.some(x => x.id === S.sel) }; });
}
const AL_NAMES = [['a sinistra', 'al centro in X', 'a destra'], ['davanti', 'al centro in Y', 'dietro'], ['in basso', 'al centro in Z', 'in alto']];
function alignSel(ax, mode) {
  const U = alignUnits(); if (U.length < 2) { toast('Scegli almeno due oggetti di pezzi diversi'); return; }
  const k = 'xyz'[ax], at = b => mode === 0 ? b.min[k] : mode === 2 ? b.max[k] : (b.min[k] + b.max[k]) / 2;
  const ref = S.alignLast ? U.find(u => u.last) : null, all = new THREE.Box3(); U.forEach(u => all.union(u.b)); const tgt = at(ref ? ref.b : all);
  commit(() => U.forEach(u => { if (u === ref) return; const d = tgt - at(u.b); if (Math.abs(d) > 1e-4) u.ms.forEach(x => x.pos[ax] = r2(x.pos[ax] + d)); }));
  toast(`Allineati ${AL_NAMES[ax][mode]}${ref ? ' rispetto a «' + node(S.sel).name + '»' : ''}`);
}
function distributeSel(ax) {
  const U = alignUnits(); if (U.length < 3) { toast('Per distribuire servono almeno tre oggetti'); return; }
  const k = 'xyz'[ax]; U.sort((p, q) => (p.b.min[k] + p.b.max[k]) - (q.b.min[k] + q.b.max[k]));
  const size = u => u.b.max[k] - u.b.min[k], gap = (U[U.length - 1].b.max[k] - U[0].b.min[k] - U.reduce((s, u) => s + size(u), 0)) / (U.length - 1);
  commit(() => { let cur = U[0].b.max[k] + gap; U.slice(1, -1).forEach(u => { const d = cur - u.b.min[k]; u.ms.forEach(x => x.pos[ax] = r2(x.pos[ax] + d)); cur += size(u) + gap; }); });
  toast(`Distribuiti in ${'XYZ'[ax]}: spazio uguale di ${fmt(gap)} mm fra gli oggetti`);
}
/* nascondi: n.hid = true, il corpo resta nel progetto (e nell'esportazione) ma non si vede né si seleziona */
function hideSel() {
  const n = node(S.sel); if (!n) { toast('Seleziona prima cosa nascondere'); return; }
  const ids = manyBodies() ? selMoveSet().map(x => x.id) : S.level === 'part' ? groupOf(n).map(x => x.id) : [n.id];
  commit(() => { ids.forEach(id => { const x = node(id); if (x) x.hid = true; }); clearSel(); });
  toast(`${ids.length > 1 ? ids.length + ' oggetti nascosti' : '«' + n.name + '» nascosto'} · per rivederli: «Mostra tutti» nel pannello del progetto (Maiusc+Alt+H)`, 3200);
}
function showAll() { const h = S.nodes.filter(x => x.hid); if (!h.length) { toast('Nessun oggetto nascosto'); return; } commit(() => h.forEach(x => delete x.hid)); toast(`${h.length} ${h.length > 1 ? 'oggetti di nuovo visibili' : 'oggetto di nuovo visibile'}`); }
function toggleHid(id) { const x = node(id); if (!x) return; commit(() => { if (x.hid) delete x.hid; else { x.hid = true; if (selIds().includes(id)) clearSel(); } }); }
function selectAll() { if (S.tool === 'sketch') return; const ids = S.nodes.filter(n => !n.cut && !n.hid).map(n => n.id); setMulti(ids); changed(); if (ids.length > 1) toast(`${ids.length} oggetti selezionati`); }
/* comportamento del corpo: unisci (solido) | foro | interseca */
const roleOf = n => n.hole ? 'hole' : n.isx ? 'isx' : 'solid';
function roleSeg(ns) {
  const r = new Set(ns.map(roleOf)), one = r.size === 1 ? [...r][0] : null;
  const b = (k, t, tip, col) => `<button data-role="${k}" class="${one === k ? 'on' : ''}" title="${tip}" style="flex:1${one === k && col ? ';background:' + col : ''}">${t}</button>`;
  return `<div class="fld" style="margin:10px 0 4px"><label>Comportamento${ns.length > 1 ? ` (${ns.length} oggetti)` : ''}</label><div class="seg" style="display:flex;width:100%">${b('solid', 'Unisci', 'Solido: aggiunge materiale')}${b('hole', 'Foro', 'Toglie materiale dai corpi che attraversa (o dal suo pezzo)', '#e5484d')}${b('isx', 'Interseca', 'Del pezzo resta solo la parte dentro questo corpo', '#8b5cf6')}</div></div>`;
}
function setRole(role, ids0) {
  const ids = ids0 || selIds(), ns = ids.map(node).filter(Boolean); if (!ns.length) { toast('Seleziona prima un oggetto'); return; }
  if (role === 'isx' && !ids0 && selPieces().length > 1) { boolOp('isect', boolTarget()); return; }   // più oggetti: resta la parte comune
  if (role === 'isx') {   // serve un pezzo: senza pezzo il corpo si unisce al corpo che tocca
    if (ns.length > 1 && ns.every(x => x.g && x.g === ns[0].g) && !S.nodes.some(x => x.g === ns[0].g && !ns.includes(x) && !x.hole)) {   // tutto il pezzo scelto: interseca l'ultimo scelto
      const last = node(S.sel) && ns.includes(node(S.sel)) ? node(S.sel) : ns[ns.length - 1], k = 'i' + uid().slice(1, 7);
      commit(() => ns.forEach(x => { if (x === last) { x.isx = k; x.hole = false; } else if (x.isx) delete x.isx; }));
      toast(`Interseca: del pezzo resta solo la parte dentro «${last.name}»`); return;
    }
    const plan = [];
    for (const n of ns) {
      if (n.g && S.nodes.some(x => x.g === n.g && x !== n && !x.hole && !ns.includes(x))) { plan.push([n, null]); continue; }
      const hb = boxOfNode(n), t = S.nodes.find(x => !ns.includes(x) && !x.hole && !x.isx && !x.cut && !x.hid && boxOfNode(x).intersectsBox(hb));
      if (!t) { toast(`«${n.name}» non tocca nessun altro corpo: per intersecare deve sovrapporsi a un solido`, 4000); return; }
      plan.push([n, t]);
    }
    const keys = new Map();
    commit(() => plan.forEach(([n, t]) => { if (t) joinInto([n], t); const g = n.g; if (!keys.has(g)) keys.set(g, 'i' + uid().slice(1, 7)); n.isx = keys.get(g); n.hole = false; }));
    const t = plan.find(p => p[1])?.[1]; toast(t ? `Interseca con «${t.name}»: resta solo la parte in comune (in viola in «Struttura»)` : 'Interseca: del pezzo resta solo la parte dentro questo corpo');
    return;
  }
  commit(() => ns.forEach(n => { n.hole = role === 'hole'; delete n.isx; if (!n.hole && n.ag) { delete n.g; delete n.ag; } }));   // un foro agganciato da solo che torna solido resta un corpo separato
  toast(role === 'hole' ? (ns.length > 1 ? 'Ora sono fori' : `«${ns[0].name}» ora è un foro`) : (ns.length > 1 ? 'Ora sono solidi' : `«${ns[0].name}» ora è un solido`));
}
function joinInto(list, target) { const g = target.g || ('p' + uid().slice(1)); target.g = g; list.forEach(x => x.g = g); }
function unjoin(n) { const g = n.g; if (!g) return; delete n.g; delete n.ag; const rest = S.nodes.filter(x => x.g === g); if (rest.length === 1) delete rest[0].g; }
function baseOf(n) {
  if (n.type === 'sphere' || n.type === 'torus' || geoOf(n).D.k === 'mesh') { const b = boxOfNode(n); return { wc: V3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z), wn: V3(0, 0, -1) }; }
  return worldFace(n, bottomFace(n));
}
function bottomFace(n) { let best = null, bz = Infinity; for (const f of faceIds(n)) { if (f === 'inner') continue; const w = worldFace(n, f); if (w.wn.z < bz) { bz = w.wn.z; best = f; } } return best; }
function doMate(A, fa, B, fb, join) {
  const FA = worldFace(A, fa), FB = worldFace(B, fb);
  const T = alignMat(FA.wc, FA.wn, FB.wc, FB.wn.clone().negate());
  const ms = moveSet([A.id]);
  commit(() => { ms.forEach(x => setFromMatrix(x, T.clone().multiply(matOf(x)))); if (join) joinInto(ms, B); S.face = null; S.edges = []; S.level = 'body'; });
  toast(join ? 'Spostato e aggiunto al pezzo' : 'Spostato sulla faccia scelta (resta un corpo separato)');
}

/* dividi: due metà, ognuna è un pezzo con un taglio nascosto (cut) che toglie l'altra metà */
function splitPart(n, axis, at, gap) {
  const ms = groupOf(n), b = modelBox(true, ms.filter(x => !x.cut)); const i = 'xyz'.indexOf(axis);
  const lo = b.min.getComponent(i), hi = b.max.getComponent(i), c = (lo + hi) / 2 + (at || 0);
  if (c <= lo + 0.1 || c >= hi - 0.1) { toast('Il taglio è fuori dal corpo: avvicinalo al centro'); return; }
  const size = b.getSize(V3()).addScalar(6), ctr = b.getCenter(V3()), key = ['w', 'd', 'h'][i];
  const half = side => {
    const g = 'p' + uid().slice(1), tag = side < 0 ? ' A' : ' B';
    const out = ms.map(x => { const m = cloneNode(x, x.cut ? x.name : x.name.replace(/ [AB]$/, '') + tag); m.g = g; return m; });
    const p = { w: r2(size.x), d: r2(size.y), h: r2(size.z), r: 0 }; const len = side < 0 ? hi + 3 - c : c - (lo - 3); p[key] = r2(len);
    const pos = ctr.toArray(); pos[i] = side < 0 ? c + len / 2 : c - len / 2;
    out.push({ id: uid(), name: 'Taglio' + tag, type: 'box', p, pos: pos.map(r2), rot: [0, 0, 0], hole: true, cut: true, color: COLORS[0], g });
    if (gap) out.forEach(x => x.pos[i] = r2(x.pos[i] + side * gap / 2));
    return out;
  };
  const A = half(-1), B = half(1);
  commit(() => { S.nodes = S.nodes.filter(x => !ms.includes(x)).concat(A, B); clearSel(); S.sel = A[0].id; S.level = 'part'; });
  toast(`Diviso lungo ${axis.toUpperCase()}: due parti separate${gap ? ', distanziate di ' + fmt(gap) + ' mm' : ''}`);
}
/* taglio interattivo: S.cut = { id, ax, at (mm dal centro), gap }. Il piano rosso si trascina col mouse/dito,
   si sposta con le frecce (passo S.step, Maiusc ×10) o col campo del pannello; clic sul pezzo = taglio in quel punto; Invio taglia, Esc annulla. */
const cutGroup = new THREE.Group(); helpers.add(cutGroup); let cutDrag = null, cutPlane = null;
const cutMat = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false });
const cutLineMat = new THREE.LineBasicMaterial({ color: 0xff3b30, depthTest: false, transparent: true, opacity: .9 });   // il bordo del piano si vede anche dietro al pezzo
const cutSet = () => { const n = S.cut && node(S.cut.id); return n ? groupOf(n).filter(x => !x.cut) : null; };
function cutRange() { const ms = cutSet(); if (!ms) return null; const b = modelBox(true, ms), i = 'xyz'.indexOf(S.cut.ax); return { b, i, lo: b.min.getComponent(i), hi: b.max.getComponent(i), c: (b.min.getComponent(i) + b.max.getComponent(i)) / 2 }; }
function splitSel() {
  const n = node(S.sel); if (!n) { toast('Seleziona prima il corpo da dividere'); return; }
  if (isMulti()) { toast('Dividi lavora su un oggetto alla volta: selezionane uno solo'); return; }
  if (S.cut) { doCut(); return; }
  if (S.tool !== 'select') { setTool('select'); if (S.tool !== 'select') return; }
  let ax = store.get('f3sax', 'auto');
  if (ax === 'auto') { const s = modelBox(true, groupOf(n)).getSize(V3()); ax = s.x >= s.y && s.x >= s.z ? 'x' : s.y >= s.z ? 'y' : 'z'; }
  S.cut = { id: n.id, ax, at: 0, gap: store.get('f3sgap', 2) }; S.face = null; S.edges = []; S.fsel = []; S.level = 'body';
  $('#mbText').textContent = 'Trascina il piano rosso o usa le frecce, poi Invio per tagliare'; $('#mbJoinL').style.display = 'none'; $('#mbOk').textContent = 'Taglia'; $('#mbOk').style.display = ''; $('#modebar').classList.add('on');
  changed(); openInsp();
}
function endCut() { S.cut = null; cutDrag = null; clearGroup(cutGroup); cutPlane = null; labels.cut = null; $('#mbOk').style.display = 'none'; if (!S.mode) $('#modebar').classList.remove('on'); invalidate(); }
function doCut() { const c = S.cut, n = c && node(c.id); if (!n) { endCut(); return; } endCut(); splitPart(n, c.ax, c.at, c.gap); }
function setCutAt(v) {
  const R = cutRange(); if (!R) return; const half = (R.hi - R.lo) / 2 - 0.2;
  S.cut.at = r2(Math.max(-half, Math.min(half, v))); drawCut(); syncCutPanel();
}
function cutText() { const R = cutRange(); if (!R) return ''; const x = R.c + S.cut.at; return `${S.cut.ax.toUpperCase()} ${fmt(r2(x))} mm · parti di ${fmt(r2(x - R.lo))} e ${fmt(r2(R.hi - x))} mm`; }
function drawCut() {
  clearGroup(cutGroup); cutPlane = null; labels.cut = null;
  const R = cutRange(); if (!R) { if (S.cut) endCut(); return; }
  const sz = R.b.getSize(V3()).addScalar(8), ctr = R.b.getCenter(V3()), i = R.i, x = R.c + S.cut.at;
  const w = [sz.y, sz.x, sz.x][i], h = [sz.z, sz.z, sz.y][i];
  const geo = new THREE.PlaneGeometry(w, h); if (i === 0) geo.rotateY(Math.PI / 2); else if (i === 1) geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, cutMat); m.position.copy(ctr).setComponent(i, x); m.renderOrder = 6;
  const ol = new THREE.LineSegments(new THREE.EdgesGeometry(geo), cutLineMat); ol.renderOrder = 999; m.add(ol); cutGroup.add(m); cutPlane = m;
  labels.cut = { at: m.position.clone().add(V3(0, 0, h / 2)), text: cutText() }; invalidate();
}
function syncCutPanel() { const el = $('#cutAt'); if (el && document.activeElement !== el) el.value = S.cut.at; const t = $('#cutInfo'); if (t) t.textContent = cutText(); }
function cutAxisPx() {   // direzione a schermo dell'asse di taglio e pixel per mm
  const R = cutRange(), c = R.b.getCenter(V3()), d = V3().setComponent(R.i, 10), p0 = toPx(c), p1 = toPx(c.clone().add(d));
  const v = new THREE.Vector2(p1.x - p0.x, p1.y - p0.y); let ppm = v.length() / 10; if (ppm < 0.05) { v.set(0, -1); ppm = 1; } return { v: v.normalize(), ppm };
}
function cutNudge(key, big) {
  const { v } = cutAxisPx(), st = S.step * (big ? 10 : 1);
  const sg = key === 'arrowright' ? Math.sign(v.x) || 1 : key === 'arrowleft' ? -(Math.sign(v.x) || 1) : key === 'arrowup' ? Math.sign(-v.y) || 1 : -(Math.sign(-v.y) || 1);
  setCutAt(S.cut.at + sg * st);
}
function renderCutPanel(el) {
  const n = node(S.cut.id);
  el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>Dividi «${esc(n?.name || '')}»</h3><div class="sub" style="margin:0" id="cutInfo">${esc(cutText())}</div></div><button class="ib" data-cut="no" title="Annulla (Esc)"><svg class="ic"><use href="#i-x"/></svg></button></div>
  <h4>Taglio perpendicolare a</h4>
  <div class="row">${['x', 'y', 'z'].map(a => `<button class="btn sm ${S.cut.ax === a ? 'pri' : ''}" data-cut="${a}">${a.toUpperCase()}</button>`).join('')}</div>
  <div class="grid3" style="margin-top:6px"><div class="fld"><label>Dal centro mm</label><input type="number" inputmode="decimal" step="0.5" id="cutAt" value="${S.cut.at}"></div><div class="fld"><label>Distanza mm</label><input type="number" inputmode="decimal" step="0.5" min="0" id="cutGap" value="${S.cut.gap}"></div></div>
  <div class="row" style="margin-top:8px"><button class="btn sm pri" data-cut="go">Taglia (Invio)</button><button class="btn sm" data-cut="mid">Al centro</button><button class="btn sm" data-cut="no">Annulla (Esc)</button></div>
  <p class="hint">Trascina il piano rosso col mouse (o col dito), oppure usa le frecce della tastiera: ogni pressione sposta di ${fmt(S.step)} mm, con Maiusc di ${fmt(S.step * 10)} mm. Un clic sul pezzo porta il taglio in quel punto. X, Y, Z cambiano l'orientamento.</p>`;
}
$('#tSplit').onclick = splitSel;
$('#tLoft').onclick = () => S.loft ? (endLoft(), renderInspector(), updateGizmos()) : startLoft();
/* pulsante accanto alla trasparenza: nasconde la selezione; ripremuto (con oggetti nascosti) li mostra di nuovo. Arancione = c'è qualcosa di nascosto */
function hideToggle() { const sel = selIds().map(node).filter(x => x && !x.hid); if (sel.length) hideSel(); else if (S.nodes.some(x => x.hid)) showAll(); else toast('Seleziona prima l\'oggetto da nascondere'); }
function syncHideBtn() {
  const nh = S.nodes.filter(x => x.hid && !x.cut).length, b = $('#bHide'); b.classList.toggle('on', nh > 0);
  b.title = nh ? `${nh} ${nh > 1 ? 'oggetti nascosti' : 'oggetto nascosto'}: clicca per mostrarli (Maiusc+Alt+H)${S.sel ? ' · con un oggetto selezionato lo nasconde' : ''}` : 'Nascondi l\'oggetto selezionato (Maiusc+H)';
}
$('#bHide').onclick = hideToggle;
$('#mbOk').onclick = () => { if (S.cut) doCut(); else if (S.loft) doLoft(); };
/* ============ Loft ============
   S.loft = { secs:[{k:'sk', id} | {k:'face', id, fid}], smooth, hole, err }: la forma passa da un profilo all'altro nell'ordine.
   Profili = contorno esterno chiuso di uno schizzo memorizzato (il più grande) o di una faccia piana di un corpo; i fori non contano.
   I contorni sono ricampionati allo stesso numero di punti (i vertici restano spigoli) e fatti partire dal punto più vicino;
   con tre o più profili e «Morbido» il passaggio è una curva (Catmull-Rom). Il risultato è un nuovo corpo mesh. */
const loftGroup = new THREE.Group(); scene.add(loftGroup);
const loftMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false, roughness: .6 });
const skClosedLoops = s => (s.loops || []).filter(L => L.closed && L.pts.length >= 3).map(L => skPoly(true, L.pts, true)).filter(P => Math.abs(polyArea(P)) > 0.01);
function faceLoop(n, fid) {   // contorno esterno di una faccia piana, nel mondo (i punti stanno sul piano della faccia)
  const F = worldFace(n, fid), g = F.og; if (!g) return null; const M = matOf(n), pos = g.getAttribute('position'), idx = g.index;
  const key = new Map(), P = [], vid = i => { const p = V3().fromBufferAttribute(pos, i).applyMatrix4(M), k = [p.x, p.y, p.z].map(x => Math.round(x * 1e3)).join(','); let v = key.get(k); if (v === undefined) { v = P.length; key.set(k, v); P.push(p); } return v; };
  const nt = (idx ? idx.count : pos.count) / 3, E = new Map();
  for (let t = 0; t < nt; t++) { const a = vid(idx ? idx.getX(3 * t) : 3 * t), b = vid(idx ? idx.getX(3 * t + 1) : 3 * t + 1), c = vid(idx ? idx.getX(3 * t + 2) : 3 * t + 2);
    if (a === b || b === c || a === c) continue; for (const [x, y] of [[a, b], [b, c], [c, a]]) { const r = y + ',' + x; if (E.has(r)) E.delete(r); else E.set(x + ',' + y, [x, y]); } }
  g.dispose(); const next = new Map(); for (const [x, y] of E.values()) next.set(x, y);
  const loops = [], used = new Set();
  for (const s of next.keys()) { if (used.has(s)) continue; const L = []; let v = s; while (v !== undefined && !used.has(v)) { used.add(v); L.push(v); v = next.get(v); } if (L.length >= 3) loops.push(L.map(i => P[i])); }
  if (!loops.length) return null;
  const nn = F.wn.clone().normalize(), area = L => { const N = V3(); L.forEach((p, i) => N.add(V3().crossVectors(p, L[(i + 1) % L.length]))); return Math.abs(N.dot(nn)) / 2; };
  const L = loops.sort((a, b) => area(b) - area(a))[0].map(p => p.clone().addScaledVector(nn, -p.clone().sub(F.wc).dot(nn)));
  /* toglie i punti allineati (restano gli spigoli veri) */
  const out = L.filter((p, i) => { const a = L[(i - 1 + L.length) % L.length], b = L[(i + 1) % L.length], d1 = p.clone().sub(a), d2 = b.clone().sub(p); return d1.lengthSq() > 1e-8 && d1.clone().cross(d2).length() > 1e-4 * d1.length() * d2.length(); });
  return { pts: out.length >= 3 ? out : L, n: nn, name: `${F.label || 'Faccia'} di «${n.name}»` };
}
function loftSec(sc) {   // profilo → { pts: Vector3[], n, name }
  if (sc.k === 'face') { const n = node(sc.id); if (!n || n.hid) throw new Error('La faccia scelta non c\'è più'); const r = faceLoop(n, sc.fid); if (!r) throw new Error('Non trovo il contorno della faccia'); return r; }
  const s = S.sketches.find(x => x.id === sc.id); if (!s) throw new Error('Lo schizzo scelto non c\'è più');
  const Ls = skClosedLoops(s); if (!Ls.length) throw new Error(`«${s.name}» non ha contorni chiusi`);
  const F = skWorld(s), P = Ls.sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)))[0];
  return { pts: P.map(([x, y]) => F.o.clone().addScaledVector(F.u, x).addScaledVector(F.v, y)), n: F.n.clone().normalize(), name: s.name };
}
const loopCtr = l => l.reduce((s, p) => s.add(p), V3()).multiplyScalar(1 / l.length);
function resampleLoop(l, n) {   // n punti: i vertici restano, i punti in più vanno sui lati più lunghi
  const m = l.length, len = l.map((p, i) => p.distanceTo(l[(i + 1) % m])), tot = len.reduce((a, b) => a + b, 0) || 1, extra = n - m;
  const raw = len.map(x => x / tot * extra), k = raw.map(Math.floor); const left = extra - k.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - k[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => k[i]++);
  const out = []; l.forEach((p, i) => { const q = l[(i + 1) % m]; out.push(p.clone()); for (let j = 1; j <= k[i]; j++) out.push(p.clone().lerp(q, j / (k[i] + 1))); });
  return out;
}
function alignLoop(a, b) {   // stesso punto di partenza: il giro di b più vicino ad a (a parte gli spostamenti)
  const ca = loopCtr(a), cb = loopCtr(b), n = a.length, A = a.map(p => p.clone().sub(ca)), B = b.map(p => p.clone().sub(cb)); let best = 0, bv = Infinity;
  for (let k = 0; k < n; k++) { let s = 0; for (let j = 0; j < n && s < bv; j++) s += A[j].distanceToSquared(B[(j + k) % n]); if (s < bv) { bv = s; best = k; } }
  return b.slice(best).concat(b.slice(0, best));
}
function loftGeo(L) {
  const secs = L.secs.map(loftSec); if (secs.length < 2) throw new Error('Scegli almeno due profili');
  const ctr = secs.map(s => loopCtr(s.pts));
  for (let i = 0; i + 1 < secs.length; i++) if (Math.abs(secs[i].n.dot(secs[i + 1].n)) > 0.9999 && Math.abs(ctr[i + 1].clone().sub(ctr[i]).dot(secs[i].n)) < 0.01) throw new Error(`${secs[i].name} e ${secs[i + 1].name} stanno sullo stesso piano: il loft serve profili su piani diversi`);
  /* ogni contorno antiorario rispetto alla direzione del loft in quel punto */
  const dirAt = i => (i + 1 < secs.length ? ctr[i + 1].clone().sub(ctr[i]) : ctr[i].clone().sub(ctr[i - 1]));
  const loops = secs.map((s, i) => { const d = dirAt(i); if (d.lengthSq() < 1e-8) throw new Error('Due profili di seguito hanno lo stesso centro: mettili su piani diversi');
    const N = V3(); s.pts.forEach((p, j) => N.add(V3().crossVectors(p, s.pts[(j + 1) % s.pts.length]))); return N.dot(d) < 0 ? s.pts.slice().reverse() : s.pts.slice(); });
  const N = Math.min(400, Math.max(64, ...loops.map(l => l.length)));
  const rs = []; loops.forEach((l, i) => { const r = resampleLoop(l.length > N ? l.filter((_, j) => j % Math.ceil(l.length / N) === 0) : l, N); rs.push(i ? alignLoop(rs[i - 1], r) : r); });
  let rings = rs;
  if (rs.length > 2 && L.smooth) {
    rings = []; const K = 12, at = i => rs[Math.max(0, Math.min(rs.length - 1, i))];
    for (let i = 0; i + 1 < rs.length; i++) for (let k = 0; k < K; k++) {
      const t = k / K, t2 = t * t, t3 = t2 * t, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      rings.push(p1.map((_, j) => V3().addScaledVector(p0[j], -0.5 * t3 + t2 - 0.5 * t).addScaledVector(p1[j], 1.5 * t3 - 2.5 * t2 + 1).addScaledVector(p2[j], -1.5 * t3 + 2 * t2 + 0.5 * t).addScaledVector(p3[j], 0.5 * t3 - 0.5 * t2)));
    }
    rings.push(rs[rs.length - 1]);
  }
  const V = [], T = [], nr = rings.length;
  rings.forEach(r => r.forEach(p => V.push(p.x, p.y, p.z)));
  for (let i = 0; i + 1 < nr; i++) for (let j = 0; j < N; j++) { const j2 = (j + 1) % N, a = i * N + j, b = i * N + j2, c = (i + 1) * N + j2, d = (i + 1) * N + j; T.push(a, b, c, a, c, d); }
  const cap = (ring, n0, d, off, flip) => {   // tappo: triangolazione nel piano del profilo
    const n = n0.dot(d) < 0 ? n0.clone().negate() : n0.clone(); let u = V3(1, 0, 0).addScaledVector(n, -n.x); if (u.lengthSq() < 0.05) u = V3(0, 1, 0).addScaledVector(n, -n.y); u.normalize(); const v = n.clone().cross(u);
    const p2 = ring.map(p => [p.dot(u), p.dot(v)]);
    THREE.ShapeUtils.triangulateShape(p2.map(p => new THREE.Vector2(...p)), []).forEach(([a, b, c]) => { const A = p2[a], B = p2[b], C = p2[c]; let t = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0 ? [a, c, b] : [a, b, c]; if (flip) t = [t[0], t[2], t[1]]; T.push(off + t[0], off + t[1], off + t[2]); });
  };
  cap(rings[0], secs[0].n, dirAt(0), 0, true); cap(rings[nr - 1], secs[secs.length - 1].n, dirAt(secs.length - 1), (nr - 1) * N, false);
  let vol = 0; for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; vol += V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) - V[a + 1] * (V[b] * V[c + 2] - V[b + 2] * V[c]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]); }
  if (Math.abs(vol) < 1e-6) throw new Error('La forma non ha volume: controlla i profili');
  if (vol < 0) for (let t = 0; t < T.length; t += 3) { const x = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = x; }
  const out = new Float32Array(T.length * 3); T.forEach((v, i) => { out[3 * i] = V[3 * v]; out[3 * i + 1] = V[3 * v + 1]; out[3 * i + 2] = V[3 * v + 2]; });
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  if (MF) { const own = []; try { const m = toMF(g, own); if (m.volume() < 1e-6) throw 0; const r = fromMF(m); g.dispose(); g = r; } catch { g.dispose(); throw new Error('La forma si intreccia: controlla l\'ordine dei profili'); } finally { own.forEach(o => o.delete()); } }
  else g.computeVertexNormals();
  return { g, secs };
}
function drawLoft() {
  clearGroup(loftGroup); invalidate(); const L = S.loft; if (!L) return; L.err = ''; L.names = [];
  for (const sc of L.secs) { let s; try { s = loftSec(sc); } catch (e) { L.names.push('?'); continue; } L.names.push(s.name);
    const a = []; s.pts.forEach((p, i) => { const q = s.pts[(i + 1) % s.pts.length]; a.push(p.x, p.y, p.z, q.x, q.y, q.z); });
    const l = new LineSegments2(new LineSegmentsGeometry().setPositions(a), skSelMat); l.renderOrder = 5; loftGroup.add(l); }
  if (L.secs.length < 2) return;
  try { const { g } = loftGeo(L); const m = new THREE.Mesh(g, loftMat); m.renderOrder = 4; loftGroup.add(m); L.vol = r2(meshVol(g)); } catch (e) { L.err = e.message; }
}
const meshVol = g => { const a = g.attributes.position.array; let v = 0; for (let i = 0; i < a.length; i += 9) v += a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) - a[i + 1] * (a[i + 3] * a[i + 8] - a[i + 5] * a[i + 6]) + a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6]); return Math.abs(v / 6); };
const loftKey = sc => sc.k + ':' + sc.id + ':' + (sc.fid || '');
function startLoft() {
  if (S.tool === 'sketch') { setTool('select'); if (S.tool === 'sketch') return; }
  if (S.cut) endCut(); endMode();
  const n = node(S.sel), first = n && S.face && PLANAR(S.face) ? [{ k: 'face', id: n.id, fid: S.face }] : [];
  S.loft = { secs: first, smooth: store.get('f3lsm', true), hole: false }; clearSel();
  $('#mbText').textContent = 'Loft: scegli i profili (schizzi o facce piane, nell\'ordine), poi Invio'; $('#mbJoinL').style.display = 'none'; $('#mbOk').textContent = 'Crea loft'; $('#mbOk').style.display = ''; $('#modebar').classList.add('on');
  if (!S.sketches.some(s => skClosedLoops(s).length) && !first.length) toast('Servono almeno due profili: disegna e salva degli schizzi su piani diversi, oppure clicca facce piane dei corpi', 5000);
  drawLoft(); updateGizmos(); renderInspector();
}
function endLoft() { S.loft = null; clearGroup(loftGroup); $('#mbOk').style.display = 'none'; if (!S.mode && !S.cut) $('#modebar').classList.remove('on'); invalidate(); }
function loftToggle(sc) {
  const L = S.loft, i = L.secs.findIndex(x => loftKey(x) === loftKey(sc));
  if (i >= 0) L.secs.splice(i, 1);
  else { /* va nel posto in cui il percorso tra i centri è più corto (a parità, in fondo) */
    let c; try { c = loopCtr(loftSec(sc).pts); } catch (e) { toast(e.message); return; }
    const C = L.secs.map(x => { try { return loopCtr(loftSec(x).pts); } catch { return null; } });
    if (C.some(x => !x) || C.length < 2) L.secs.push(sc);
    else { let best = C.length, bl = Infinity; for (let k = 0; k <= C.length; k++) { const P = [...C.slice(0, k), c, ...C.slice(k)]; let s = 0; for (let j = 1; j < P.length; j++) s += P[j].distanceTo(P[j - 1]); if (s <= bl) { bl = s; best = k; } } L.secs.splice(best, 0, sc); }
  }
  drawLoft(); renderInspector();
}
function doLoft() {
  const L = S.loft; if (!L) return; let res;
  try { res = loftGeo(L); } catch (e) { toast(e.message, 4500); return; }
  const g = res.g; g.computeBoundingBox(); const c = g.boundingBox.getCenter(V3()); g.translate(-c.x, -c.y, -c.z); g.computeBoundingBox();
  const mid = uid(); meshStore[mid] = { geo: g }; let k = 1; while (S.nodes.some(x => x.name === 'Loft ' + k)) k++;
  const n = { id: uid(), name: 'Loft ' + k, type: 'mesh', p: { sx: 1, sy: 1, sz: 1 }, pos: [c.x, c.y, c.z].map(r2), rot: [0, 0, 0], hole: !!L.hole, color: COLORS[0], mid };
  endLoft(); commit(() => { S.nodes.push(n); clearSel(); S.sel = n.id; S.isSample = false; });
  toast(`«${n.name}» creato${n.hole ? ' come foro' : ''}: ${fmt(r2(meshVol(g)))} mm³`);
}
function renderLoftPanel(el) {
  const L = S.loft, inList = new Set(L.secs.map(loftKey));
  const avail = S.sketches.filter(s => !s.hid && skClosedLoops(s).length && !inList.has('sk:' + s.id + ':'));
  el.innerHTML = `<h3>Loft</h3><div class="sub">Un solido che passa da un profilo all'altro</div>
  <h4>Profili, nell'ordine (${L.secs.length})</h4>
  ${L.secs.length ? `<div class="list">${L.secs.map((sc, i) => `<div style="display:flex;align-items:center;gap:4px"><span style="width:20px;color:var(--mute);font-size:12px;text-align:right">${i + 1}.</span><span class="li" style="flex:1;min-width:0;cursor:default"><span class="dot" style="background:#22d3ee"></span>${esc(L.names?.[i] || '')}</span>
    <button class="ib" data-lfup="${i}" title="Sposta prima" style="width:30px;height:30px;padding:0;flex:none" ${i ? '' : 'disabled'}>↑</button><button class="ib" data-lfdel="${i}" title="Togli" style="width:30px;height:30px;padding:0;flex:none"><svg class="ic"><use href="#i-x"/></svg></button></div>`).join('')}</div>`
    : '<p class="hint">Nessun profilo scelto.</p>'}
  <h4>Aggiungi un profilo</h4>
  ${avail.length ? `<div class="list">${avail.map(s => `<button class="li" data-lfadd="${esc(s.id)}"><span class="dot" style="background:#f59e0b"></span>${esc(s.name)}${node(s.host) ? `<em style="color:var(--mute);font-weight:500">su «${esc(node(s.host).name)}»</em>` : ''}</button>`).join('')}</div>` : '<p class="hint">Nessun altro schizzo con un contorno chiuso.</p>'}
  <p class="hint">Puoi anche cliccare nella vista le linee arancioni di uno schizzo o una <b>faccia piana</b> di un corpo (cliccala di nuovo per toglierla). Conta il contorno esterno: i fori dei profili non passano.</p>
  <h4>Opzioni</h4>
  <label class="chk"><input type="checkbox" id="lfSmooth" ${L.smooth ? 'checked' : ''} style="accent-color:var(--acc)"> Passaggio morbido (con tre o più profili)</label>
  <div class="seg" style="margin-top:6px"><button class="${L.hole ? '' : 'on'}" data-lfhole="0">Nuovo corpo</button><button class="${L.hole ? 'on' : ''}" data-lfhole="1">Foro</button></div>
  ${L.err ? `<div class="card" style="border-color:var(--red,#ef4444)"><b style="color:#f87171">Non si può fare</b><span style="font-size:12.5px">${esc(L.err)}</span></div>` : L.secs.length >= 2 && L.vol ? `<p class="hint">Volume: ${fmt(L.vol)} mm³</p>` : ''}
  <div class="row" style="margin-top:10px"><button class="btn pri" data-lfgo="1" ${L.secs.length >= 2 && !L.err ? '' : 'disabled'}>Crea loft</button><button class="btn" data-lfno="1">Annulla</button></div>`;
}
$('#insp').addEventListener('click', e => {
  if (!S.loft) return; const t = e.target.closest('[data-lfadd],[data-lfdel],[data-lfup],[data-lfhole],[data-lfgo],[data-lfno]'); if (!t) return; const L = S.loft;
  if (t.dataset.lfadd) loftToggle({ k: 'sk', id: t.dataset.lfadd });
  else if (t.dataset.lfdel) { L.secs.splice(+t.dataset.lfdel, 1); drawLoft(); renderInspector(); }
  else if (t.dataset.lfup) { const i = +t.dataset.lfup; if (i > 0) { [L.secs[i - 1], L.secs[i]] = [L.secs[i], L.secs[i - 1]]; drawLoft(); renderInspector(); } }
  else if (t.dataset.lfhole) { L.hole = t.dataset.lfhole === '1'; loftMat.color.set(L.hole ? 0xef4444 : 0x22d3ee); invalidate(); renderInspector(); }
  else if (t.dataset.lfgo) doLoft();
  else if (t.dataset.lfno) endLoft(), renderInspector(), updateGizmos();
});
$('#insp').addEventListener('change', e => { if (S.loft && e.target.id === 'lfSmooth') { S.loft.smooth = e.target.checked; store.set('f3lsm', S.loft.smooth); drawLoft(); renderInspector(); } });
function loftTap(hits) {   // clic nella vista durante il loft: linee di uno schizzo o faccia piana
  const lines = []; scene.traverse(o => { if (o.userData.kept && o.userData.skid && o.visible) lines.push(o); });
  const lh = lines.length ? ray.intersectObjects(lines, false)[0] : null, bh = hits.find(x => x.object.userData.id);
  if (lh && (!bh || lh.distance <= bh.distance + 0.5)) { const s = S.sketches.find(x => x.id === lh.object.userData.skid); if (s && skClosedLoops(s).length) { loftToggle({ k: 'sk', id: s.id }); return; } }
  if (!bh) return; const n = node(bh.object.userData.id), fid = faceFromHit(n, bh);
  if (!PLANAR(fid)) { toast('Per il loft scegli una faccia piana'); return; }
  loftToggle({ k: 'face', id: n.id, fid });
}


/* porta sul piano */
function layOnBed() {
  const n = node(S.sel);
  if (isMulti()) {   // ogni pezzo scelto si appoggia sul piano per conto suo
    const done = new Set(); commit(() => selIds().forEach(id => { if (done.has(id)) return; const ms = moveSet([id], false).filter(x => !done.has(x.id)); ms.forEach(x => done.add(x.id)); dropNodes(ms); }));
    toast('Oggetti appoggiati sul piano'); return;
  }
  if (!n) { if (!S.nodes.length) return; commit(dropAll); toast('Tutto appoggiato sul piano di stampa'); return; }
  const ms = moveSet([n.id]); const useFace = S.face && S.face !== 'sides';
  commit(() => {
    if (useFace) {
      const F = worldFace(n, S.face); const T = alignMat(F.wc, F.wn, F.wc, V3(0, 0, -1));
      ms.forEach(x => setFromMatrix(x, T.clone().multiply(matOf(x))));
    }
    dropNodes(ms); S.face = null; S.level = groupOf(n).length > 1 && !n.hole ? 'part' : 'body';
  });
  toast(useFace ? 'Ruotato e appoggiato sul piano con la faccia scelta' : 'Appoggiato sul piano di stampa');
}
$('#tBed').onclick = layOnBed;

/* correggi imperfezioni */
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function cleanPoly(P, minLen = 0.3, minAng = 6 * D2R) {
  P = P.map(p => p.slice()); let ch = true;
  while (ch && P.length > 3) {
    ch = false; const N = P.length;
    for (let i = 0; i < N; i++) {
      const A = P[(i - 1 + N) % N], B = P[i], C = P[(i + 1) % N];
      if (Math.hypot(B[0] - A[0], B[1] - A[1]) < minLen || Math.abs(wrapPi(ang(B, C) - ang(A, B))) < minAng) { P.splice(i, 1); ch = true; break; }
    }
  }
  return P;
}
function straightenPoly(pts) {
  let P = cleanPoly(pts);
  let sx = 0, sy = 0; P.forEach((A, i) => { const B = P[(i + 1) % P.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), a = ang(A, B); sx += L * Math.cos(4 * a); sy += L * Math.sin(4 * a); });
  let th0 = Math.atan2(sy, sx) / 4; if (Math.abs(th0) < 0.3 * D2R) th0 = 0;
  const c = Math.cos(-th0), s = Math.sin(-th0); P = P.map(p => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]);
  const lines = P.map((A, i) => {
    const B = P[(i + 1) % P.length]; let a = ang(A, B);
    const k90 = Math.round(a / (Math.PI / 2)) * Math.PI / 2, k45 = Math.round(a / (Math.PI / 4)) * Math.PI / 4;
    if (Math.abs(a - k90) < 10 * D2R) a = k90; else if (Math.abs(a - k45) < 6 * D2R) a = k45;
    return { p: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], d: [Math.cos(a), Math.sin(a)] };
  });
  const N = P.length;
  let out = P.map((orig, i) => {
    const A = lines[(i - 1 + N) % N], B = lines[i]; const cr = A.d[0] * B.d[1] - A.d[1] * B.d[0];
    if (Math.abs(cr) < 1e-6) { const k = (orig[0] - B.p[0]) * B.d[0] + (orig[1] - B.p[1]) * B.d[1]; return [B.p[0] + B.d[0] * k, B.p[1] + B.d[1] * k]; }
    const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / cr; return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t];
  });
  const axisOnly = lines.every(l => Math.abs(l.d[0]) < 1e-9 || Math.abs(l.d[1]) < 1e-9);
  out = out.map(p => axisOnly ? [Math.round(p[0] * 2) / 2, Math.round(p[1] * 2) / 2] : [r2(p[0]), r2(p[1])]);
  out = cleanPoly(out, 0.05, 0.5 * D2R);
  if (out.length < 3 || Math.abs(polyArea(out)) < 0.01) return null;
  if (polyArea(out) < 0) out.reverse();
  const moved = out.length !== pts.length || out.some((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) > 0.01);
  return { pts: out, changed: moved };
}
const snapHalf = v => { const q = Math.round(v * 2) / 2; return Math.abs(v - q) < 0.06 && Math.abs(v - q) > 1e-9 ? q : v; };
function fixNode(n) {
  let c = 0;
  n.rot = n.rot.map(a => { const q = Math.round(a / 90) * 90; if (Math.abs(a - q) < 4 && Math.abs(a - q) > 1e-6) { c++; return q % 360; } return a; });
  n.pos = n.pos.map(v => { const q = snapHalf(v); if (q !== v) c++; return q; });
  for (const k in n.p) { if (k === 'seg' || k === 'n' || /^s[xyz]$/.test(k)) continue; const q = snapHalf(n.p[k]); if (q !== n.p[k]) { n.p[k] = q; c++; } }
  if (n.type === 'extrude' && !Object.values(chainsOf(n.pts).list).some(l => l.length >= 4)) { const r = straightenPoly(n.pts); if (r && r.changed) { if (r.pts.length !== n.pts.length) delete n.mods; n.pts = r.pts; delete n.sk; recenterExtrude(n); c++; } }
  return c;
}
function fixImperfections() {
  const n = isMulti() ? null : node(S.sel); const list = isMulti() ? selMoveSet() : n ? groupOf(n) : S.nodes; if (!list.length) return;
  const snap = snapshot(); let c = 0;
  list.forEach(x => c += fixNode(x));
  const b = modelBox(false, list.filter(x => !x.hole)); if (!b.isEmpty() && Math.abs(b.min.z) > 1e-6 && Math.abs(b.min.z) < 0.5) { list.forEach(x => x.pos[2] = r2(x.pos[2] - b.min.z)); c++; }
  if (!c) { toast('Nessuna imperfezione trovata: è già in squadra'); return; }
  pushUndo(snap); if (S.face && n && S.face !== 'sides' && !faceIds(n).includes(S.face)) S.face = null; S.edges = []; if (S.level === 'edge') S.level = 'body'; changed();
  toast(`Corrette ${c} imperfezioni${n ? ' in «' + n.name + '»' : ''}: contorni raddrizzati e messi in squadra`, 3500);
}
$('#tFix').onclick = fixImperfections;
/* pulsante Booleane: menu a comparsa accanto alla barra */
function openBoolPop() {
  const pop = $('#boolPop'), b = $('#tBool');
  if (!pop.hidden) { pop.hidden = true; b.classList.remove('on'); return; }
  pop.innerHTML = '<h4>Booleane</h4>' + boolHTML(); pop.hidden = false; b.classList.add('on');
  const vp = $('#vp').getBoundingClientRect(), r = b.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  if (narrow.matches) { pop.style.left = Math.max(6, Math.min(vp.width - pw - 6, r.left - vp.left)) + 'px'; pop.style.top = Math.max(6, r.top - vp.top - ph - 8) + 'px'; }
  else { pop.style.left = (r.right - vp.left + 8) + 'px'; pop.style.top = Math.max(6, Math.min(vp.height - ph - 6, r.top - vp.top - 8)) + 'px'; }
  pop.querySelector('.mi')?.focus();
}
function closeBoolPop() { $('#boolPop').hidden = true; $('#tBool').classList.remove('on'); }
$('#tBool').onclick = openBoolPop;
$('#tHole').onclick = () => { const ns = selIds().map(node).filter(Boolean); if (!ns.length) { toast('Seleziona prima l\'oggetto da rendere foro (o solido)'); return; } setRole(ns.every(x => x.hole) ? 'solid' : 'hole'); };
function syncHoleBtn() { const ns = selIds().map(node).filter(Boolean), on = ns.length > 0 && ns.every(x => x.hole); const b = $('#tHole'); b.classList.toggle('hole', on); b.title = on ? 'È un foro: clic per renderlo solido (H)' : 'Foro: rendi foro l\'oggetto selezionato (H)'; }
$('#boolPop').addEventListener('click', e => { const t = e.target.closest('[data-bool]'); if (!t) return; const tk = boolTarget(); closeBoolPop(); boolOp(t.dataset.bool, tk); });
$('#boolPop').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeBoolPop(); $('#tBool').focus(); } });
addEventListener('pointerdown', e => { if (!$('#boolPop').hidden && !e.target.closest('#boolPop,#tBool')) closeBoolPop(); }, true);
$('#tWall').onclick = openWall;
/* raggi X: corpi trasparenti per vedere e scegliere ciò che sta dentro altri oggetti */
function toggleXray() {
  S.xray = !S.xray; store.set('f3xray', S.xray); $('#bXray').classList.toggle('on', S.xray); sync();
  if (S.xray) toast('Trasparenza: clicca di nuovo nello stesso punto per scegliere l\'oggetto o la faccia che sta sotto', 3500);
}
$('#bXray').onclick = toggleXray; $('#bXray').classList.toggle('on', S.xray);

/* modalità con tocco sul secondo oggetto */
function startMode(m) {
  S.mode = m; const bar = $('#modebar'); bar.classList.add('on');
  $('#mbText').textContent = m.kind === 'mate' ? 'Tocca la faccia dell\'altro oggetto su cui appoggiarlo' : 'Tocca l\'oggetto a cui aggiungerlo';
  $('#mbJoinL').style.display = m.kind === 'mate' ? '' : 'none'; $('#mbOk').style.display = 'none';
}
function endMode() { S.mode = null; if (S.cut || S.loft) return; $('#modebar').classList.remove('on'); }
$('#mbCancel').onclick = () => { if (S.cut) { endCut(); changed(); } else if (S.loft) { endLoft(); renderInspector(); updateGizmos(); } else endMode(); };

$('#insp').addEventListener('change', e => {
  const t = e.target; if (S.tool === 'sketch') { sketchPanelChange(t); return; }
  if (S.wallEdit && wallPanelChange(t)) return;
  if (t.id === 'showSk') { S.showSk = t.checked; store.set('f3showsk', t.checked); sync(); return; }
  if (t.id === 'rsLock') { S.scaleLock = t.checked; store.set('f3slock', t.checked); return; }
  if (/^rs[012]$/.test(t.id)) { const i = +t.id[2], v = parseFloat(t.value), cur = boxSize(scaleBox(scaleSet())); if (!(v > 0) || !(cur[i] > 0)) return; const k = v / cur[i]; resizeSel(S.scaleLock ? [k, k, k] : cur.map((_, j) => j === i ? k : 1)); return; }
  if (t.id === 'rsP') return;
  if (S.cut && t.id === 'cutAt') { setCutAt(parseFloat(t.value) || 0); return; }
  if (S.cut && t.id === 'cutGap') { S.cut.gap = Math.max(0, parseFloat(t.value) || 0); store.set('f3sgap', S.cut.gap); return; }
  if (t.id === 'sAx') { store.set('f3sax', t.value); return; }
  if (t.id === 'fitLock') { store.set('f3lock', t.checked); return; }
  if (t.id === 'alLast') { S.alignLast = t.checked; store.set('f3alr', t.checked); return; }
  if (t.id === 'cirKeep' || t.id === 'cirRot') { store.set(t.id === 'cirKeep' ? 'f3cirKeep' : 'f3cirRot', t.checked); renderInspector(); return; }
  if (t.id === 'erv') { store.set('f3er', parseFloat(t.value) || 1); return; }
  const k = t.dataset.k; if (!k) return;
  if (k.startsWith('fit.')) {
    const cur = boxSize(modelBox()); const i = +k.split('.')[1];
    const v = parseFloat(t.value); if (!(v > 0)) return; const lock = $('#fitLock')?.checked;
    const f = lock ? [v / cur[i], v / cur[i], v / cur[i]] : cur.map((c, j) => j === i ? v / c : 1);
    commit(() => scaleModel(f)); return;
  }
  if (k === 'split.at') { store.set('f3sat', parseFloat(t.value) || 0); return; }
  if (k === 'split.gap') { store.set('f3sgap', Math.max(0, parseFloat(t.value) || 0)); return; }
  if (k === 'sh.t') { store.set('f3shT', Math.max(0.2, parseFloat(t.value) || 2)); return; }
  if (k.startsWith('arr.')) { store.set({ n: 'f3arrN', x: 'f3arrX', y: 'f3arrY' }[k[4]], parseFloat(t.value) || 0); return; }
  if (k.startsWith('cir.')) { store.set({ n: 'f3cirN', r: 'f3cirR', a: 'f3cirA' }[k[4]], parseFloat(t.value) || 0); return; }
  if (k === 'step') { setStep(parseFloat(t.value)); return; }
  const n = node(S.sel); if (!n || isMulti()) return;
  commit(() => {
    if (k === 'name') n.name = t.value.slice(0, 40) || n.name;
    else if (k === 'hole') { n.hole = t.checked; if (n.hole) delete n.isx; }
    else if (k === 'isx') { if (t.checked) { n.isx = 'i' + n.id.slice(-6); n.hole = false; } else delete n.isx; }
    else { const [a, sub] = k.split('.'); let v = parseFloat(t.value); if (!isFinite(v)) return;
      if (a === 'p') { if (v <= 0 && !(sub === 'r2' || (n.type === 'box' && sub === 'r'))) v = 0.2; if (sub === 'n') v = Math.max(3, Math.round(v)); n.p[sub] = v; if (n.type === 'tube') n.p.ri = Math.min(n.p.ri, n.p.ro - 0.2); if (n.type === 'prism' && sub === 'n') { delete n.mods; S.face = null; S.edges = []; } }
      else if (a === 'pos' || a === 'rot') { const d = v - n[a][+sub]; if (a === 'pos') moveSet([n.id]).forEach(x => x.pos[+sub] = r2(x.pos[+sub] + d)); else n[a][+sub] = v; } }
  });
});
$('#insp').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) { if (narrow.matches && e.target.closest('h3')) $('#insp').classList.toggle('min'); return; }
  if (S.tool === 'sketch') { sketchPanelClick(t); return; }
  if (S.wallEdit) { wallPanelClick(t); return; }
  if (t.dataset.role) { setRole(t.dataset.role); return; }
  if (t.dataset.cut && S.cut) { const c = t.dataset.cut;
    if (c === 'go') doCut(); else if (c === 'no') { endCut(); changed(); } else if (c === 'mid') setCutAt(0);
    else { S.cut.ax = c; S.cut.at = 0; store.set('f3sax', c); drawCut(); renderInspector(); } return; }
  if (t.dataset.rs) { const p = t.dataset.rs === 'go' ? parseFloat($('#rsP')?.value) : +t.dataset.rs; if (p > 0 && p !== 100) resizeSel([p / 100, p / 100, p / 100]); return; }
  if (t.dataset.vis) { toggleHid(t.dataset.vis); return; }
  if (t.dataset.skopen) { S.skOpenReq = t.dataset.skopen; S.sel = null; S.msel = []; setTool('sketch'); return; }
  if (t.dataset.skvis) { const k = S.sketches.find(x => x.id === t.dataset.skvis); if (k) commit(() => { if (k.hid) delete k.hid; else k.hid = true; }); return; }
  if (t.dataset.skdel) { const k = S.sketches.find(x => x.id === t.dataset.skdel); if (k) { commit(() => S.sketches = S.sketches.filter(x => x !== k)); toast(`«${k.name}» eliminato (i solidi creati restano)`); } return; }
  if (t.dataset.pick) { const x = node(t.dataset.pick); if (x?.hid) { toggleHid(x.id); toast('«' + x.name + '» di nuovo visibile'); }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {   // Alt+clic sui nomi: aggiunge o toglie dalla selezione, l'elenco resta aperto
      const cur = selIds(), keep = S.listKeep || !!t.closest('.plist'); setMulti(cur.includes(x.id) ? cur.filter(id => id !== x.id) : [...cur, x.id]); S.listKeep = keep && !!S.sel; changed(); return; }
    clearSel(); S.sel = t.dataset.pick; changed(); return; }
  if (S.listKeep) { const a = t.dataset.act;
    if (a === 'listdone') { S.listKeep = false; renderInspector(); return; }
    if (a === 'desel') { clearSel(); changed(); return; }
    if (a === 'showall') { showAll(); return; } if (a === 'drop-all') { commit(dropAll); return; } if (a === 'center-all') { commit(centerAll); return; } }
  if (t.dataset.ask) { $('#aiq').value = t.dataset.ask; $('#aiq').focus(); return; }
  if (isMulti()) {
    const a = t.dataset.act, ns = S.msel.map(node).filter(Boolean);
    if (t.dataset.unsel) { setMulti(S.msel.filter(id => id !== t.dataset.unsel)); changed(); }
    else if (t.dataset.color) commit(() => ns.forEach(x => x.color = t.dataset.color));
    else if (a === 'desel') { clearSel(); changed(); }
    else if (a === 'm-fz+' || a === 'm-fz-') { const wn = V3(0, 0, a === 'm-fz+' ? 1 : -1), ids = S.msel.slice(), list = facesAlong(ids, wn, a === 'm-fz+' ? 'top' : 'bot');
      if (!list.length) { toast('Nessun oggetto ha una faccia rivolta ' + (a === 'm-fz+' ? 'in alto' : 'in basso')); return; }
      const last = list[list.length - 1]; selectFacesOf(list.map(f => f.id), node(last.id), last.fid); changed(); }
    else if (a === 'm-move') { const d = [0, 1, 2].map(i => parseFloat($('#mv' + i).value) || 0); if (d.some(Boolean)) commit(() => moveSet().forEach(x => x.pos = x.pos.map((v, i) => r2(v + d[i])))); }
    else if (t.dataset.al) alignSel(+t.dataset.al[0], +t.dataset.al[1]);
    else if (t.dataset.dist) distributeSel(+t.dataset.dist);
    else if (a === 'separate') separateSel();
    else if (t.dataset.bool) boolOp(t.dataset.bool, boolTarget());
    else if (a === 'm-join') joinSel(); else if (a === 'm-unjoin') unjoinSel(); else if (a === 'm-hole') toggleHoleSel();
    else if (a === 'bed') layOnBed(); else if (a === 'dup') duplicateSel(); else if (a === 'fix') fixImperfections(); else if (a === 'del') deleteSel(); else if (a === 'hide') hideSel();
    return;
  }
  const n = node(S.sel);
  if (t.dataset.lv && n) { setLevel(n, t.dataset.lv); return; }
  if (t.dataset.color && n) { commit(() => n.color = t.dataset.color); return; }
  if (t.dataset.funsel) {
    const [id, fid] = t.dataset.funsel.split('|'), list = S.fsel.filter(f => !(f.id === id && f.fid === fid)), last = list[list.length - 1];
    if (last) { S.sel = last.id; S.face = last.fid; S.level = 'face'; S.edges = []; } S.fsel = list.length > 1 ? list : []; changed(); return;
  }
  if (t.dataset.em && n && t.dataset.ids.includes('@')) {   // bordi di più facce, anche di oggetti diversi
    const r = Math.max(0.1, parseFloat($('#erv')?.value) || EDGE_R()); store.set('f3er', r); if (t.dataset.em !== 'x') store.set('f3ek', t.dataset.em);
    const by = new Map(); t.dataset.ids.split(',').filter(Boolean).forEach(x => { const [id, eid] = x.split('@'); if (!by.has(id)) by.set(id, []); by.get(id).push(eid); });
    commit(() => by.forEach((ids, id) => { const m = node(id); if (m) applyEdgeMods(m, ids, t.dataset.em === 'x' ? null : t.dataset.em, r); }));
    return;
  }
  if (t.dataset.em && n) {
    const r = Math.max(0.1, parseFloat($('#erv')?.value) || EDGE_R()); store.set('f3er', r);
    const ids = t.dataset.ids.split(',').filter(Boolean); if (t.dataset.em !== 'x') store.set('f3ek', t.dataset.em);
    commit(() => applyEdgeMods(n, ids, t.dataset.em === 'x' ? null : t.dataset.em, r));
    if (!CSG && ids.some(id => /^[tb]\d/.test(id))) toast('Motore booleano in caricamento: il raccordo comparirà tra poco');
    return;
  }
  if (t.dataset.dfm && n && S.face) {
    const v = t.dataset.dfm;
    if (v === '0' || v === '1') { S.deform = v === '1'; changed(); return; }
    if (v === 'reset') { commit(() => delete n.tap); return; }
    const di = deformInfo(n, S.face), num = (id, d) => { const x = parseFloat($('#' + id)?.value); return isFinite(x) ? x : d; };
    commit(() => {
      const f = v === 'go' ? deformFace(n, S.face, { a: num('dfA', di.a), b: num('dfB', di.b), dx: num('dfX', di.dx || 0), dy: num('dfY', di.dy || 0) }) : deformBy(n, S.face, v === '+' ? 1 : -1);
      S.face = f; S.edges = []; if (!f) S.level = 'body';
    });
    if (S.face) toast('Faccia ' + deformText(n, S.face)); else toast('La testa è diventata una punta');
    return;
  }
  if (t.dataset.pp && n && S.face) {
    let v = parseFloat($('#ppv').value) || 0;
    if (t.dataset.pp === '-') v = -Math.abs(v); else if (t.dataset.pp === '+') v = Math.abs(v);
    if (isMultiFace()) { const fl = faceList(); commit(() => fl.forEach(f => { if (faceIds(f.n).includes(f.fid)) pushPull(f.n, f.fid, v); })); return; }
    commit(() => { pushPull(n, S.face, v); if (!faceIds(n).includes(S.face) && S.face !== 'sides') S.face = null; }); return;
  }
  if (t.dataset.shopen) { store.set('f3shO', t.dataset.shopen); renderInspector(); return; }
  const a = t.dataset.act; if (!a) return;
  if (a === 'desel') { clearSel(); changed(); }
  else if (a === 'fix') fixImperfections();
  else if (a === 'split') splitSel();
  else if (a === 'shell') shellSel();
  else if (a === 'loft') startLoft();
  else if (a === 'hide') hideSel();
  else if (a === 'showall') showAll();
  else if (a === 'bed') layOnBed();
  else if (a === 'sketchface') setTool('sketch');
  else if (a === 'drop-all') commit(dropAll);
  else if (a === 'center-all') commit(centerAll);
  else if (!n) return;
  else if (a === 'mate') { const fa = S.face && S.face !== 'sides' ? S.face : bottomFace(n); startMode({ kind: 'mate', id: n.id, fid: fa }); if (S.face !== fa) { S.face = fa; S.level = 'face'; S.edges = []; changed(); } }
  else if (a === 'join') startMode({ kind: 'join', id: n.id });
  else if (a === 'editsk') { S.skEditReq = n.id; setTool('sketch'); }
  else if (a === 'resk') { const k = skOfNode(n); if (k) { S.skOpenReq = k; setTool('sketch'); } }
  else if (a === 'wall') openWall();
  else if (a === 'unjoin') commit(() => { unjoin(n); S.level = 'body'; });
  else if (a === 'holeall') { commit(() => { unjoin(n); S.level = 'body'; }); toast('Ora il foro toglie materiale da tutti i corpi che attraversa'); }
  else if (a === 'separate') separateSel();
  else if (a === 'dup') duplicateSel();
  else if (a === 'mir-x' || a === 'mir-y') { const m = mirrorCopy(n, a.slice(-1)); commit(() => S.nodes.push(m)); }
  else if (a === 'drop') commit(() => dropNodes(moveSet([n.id])));
  else if (a === 'del') deleteSel();
  else if (a === 'arr-lin') commit(() => S.nodes.push(...arrayLinear(n, Math.max(2, store.get('f3arrN', 3)), store.get('f3arrX', 20), store.get('f3arrY', 0))));
  else if (a === 'arr-circ') { const keep = store.get('f3cirKeep', true), N = Math.max(keep ? 1 : 2, Math.round(store.get('f3cirN', 6)));
    commit(() => S.nodes.push(...arrayCirc(n, N, store.get('f3cirR', 30), store.get('f3cirA', 0), keep, store.get('f3cirRot', true))));
    toast(keep ? `${N} copie attorno al pezzo, a ${fmt(store.get('f3cirR', 30))} mm dal centro` : `Corona di ${N} elementi di raggio ${fmt(store.get('f3cirR', 30))} mm`); }
});
function setLevel(n, lv) {
  if (lv === 'face') { S.face = S.face && S.face !== 'sides' ? S.face : S.lastFace; S.edges = []; }
  else if (lv === 'group') { S.face = 'sides'; S.edges = []; }
  else if (lv === 'edge') { S.face = null; }
  else { S.face = null; S.edges = []; }
  S.level = lv; changed();
}

/* ============ strumenti ============ */
function setTool(t, force) {
  if (S.tool === 'sketch' && !force && !SKD.need && (t === 'move' || t === 'rotate')) { skSetMode(t === 'rotate' ? 'rot' : 'sel'); return; }   // nello schizzo Sposta/Ruota della barra laterale agiscono sulle forme
  if (S.tool === 'sketch' && t !== 'sketch' && !force && skDirty()) { askSketchExit(t); return; }
  if (S.tool === 'sketch' && t !== 'sketch') endSketch();
  if (S.tool === 'measure' && t !== 'measure') { S.measure = []; drawMeasure(); }
  if (S.cut && t !== 'select') endCut();
  if (S.loft && t !== 'select') endLoft();
  if (t === 'area' && S.tool !== 'area') S.areaBack = ['move', 'rotate', 'scale'].includes(S.tool) ? S.tool : 'select';
  S.tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  if (t === 'sketch') startSketch();
  if (t === 'measure') toast('Tocca due punti per misurare la distanza');
  if (t === 'area') toast('Trascina un riquadro: si selezionano gli oggetti che tocca (Maiusc = aggiungi)');
  if (t === 'move' || t === 'rotate') toast('Le parti unite in un pezzo si muovono insieme');
  if (t === 'scale') toast(S.sel ? 'Trascina i cubetti del gizmo o scrivi le misure nel pannello' : 'Seleziona l\'oggetto da ridimensionare');
  updateGizmos(); renderInspector();
}
$('#tools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.filt) { S.filt = b.dataset.filt; document.querySelectorAll('[data-filt]').forEach(x => x.classList.toggle('on', x === b)); if (!['select', 'move', 'rotate', 'scale'].includes(S.tool)) setTool('select'); return; }
  if (b.dataset.tool) setTool(b.dataset.tool === S.tool && b.dataset.tool !== 'select' ? 'select' : b.dataset.tool);
  if (b.dataset.add) { if (S.tool !== 'select') { setTool('select'); if (S.tool !== 'select') return; } addBody(b.dataset.add); }
});

/* ============ schizzo: profilo di rette e curve di Bézier su un piano (piatto o faccia piana) ============
   SKD.pts = [{ p:[x,y], i?:[dx,dy], o?:[dx,dy] }] in coordinate del piano SK (basi u,v, normale n).
   i/o sono le maniglie entrante/uscente: un segmento è curvo se il punto di partenza ha o oppure l'arrivo ha i. */
const skGroup = new THREE.Group(), skHover = new THREE.Group(); helpers.add(skGroup, skHover);
const GROUND = { o: V3(0, 0, 0), u: V3(1, 0, 0), v: V3(0, 1, 0), n: V3(0, 0, 1), label: 'sul piano di stampa' };
const BASE_PLANES = { xy: GROUND, xz: { o: V3(0, 0, 0), u: V3(1, 0, 0), v: V3(0, 0, 1), n: V3(0, -1, 0), label: 'sul piano frontale (XZ)' }, yz: { o: V3(0, 0, 0), u: V3(0, 1, 0), v: V3(0, 0, 1), n: V3(1, 0, 0), label: 'sul piano laterale (YZ)' } };
let SK = GROUND, skSnapPts = [], skDrag = null;
const SKD = { pts: [], closed: false, loops: [], sel: -1, seg: -1, hist: [], edit: null, host: null, pick: false, cal: null, trace: false };   // loops = altri contorni dello schizzo {pts, closed}
const skOpt = { mode: 'line', h: 10, dir: 'out', op: 'new', shape: 'rect', a: 30, b: 20, n: 6, r: 0, sn: 5, si: 50, tt: 45, td: 2, ts: true, ...store.get('f3sk', {}) };
if (skOpt.mode === 'curve') skOpt.mode = 'line';   // Retta e Curva ora sono un solo strumento «Linea»
const saveSkOpt = () => { const { dir, op, ...o } = skOpt; store.set('f3sk', o); };
const skW = (x, y, lift = 0.1) => SK.o.clone().addScaledVector(SK.u, x).addScaledVector(SK.v, y).addScaledVector(SK.n, lift);
const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]], sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]], len2 = a => Math.hypot(a[0], a[1]);
const PLANAR = fid => !!fid && fid !== 'sides' && !['side', 'inner', 'surf'].includes(fid) && !/^rc/.test(fid);
const SK_MATS = {
  seg: new THREE.LineBasicMaterial({ color: 0xfacc15, depthTest: false }),
  path: new THREE.LineBasicMaterial({ color: 0x2f6bff, depthTest: false }), loop: new THREE.LineBasicMaterial({ color: 0x5b7fd0, depthTest: false, transparent: true, opacity: .8 }), handle: new THREE.LineBasicMaterial({ color: 0x8fb0ff, depthTest: false }),
  rubber: new THREE.LineDashedMaterial({ color: 0x2f6bff, depthTest: false, dashSize: 1.5, gapSize: 1 }), hdot: new THREE.MeshBasicMaterial({ color: 0x8fb0ff, depthTest: false }),
  add: new THREE.MeshBasicMaterial({ color: 0x2f6bff, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide }),
  cut: new THREE.MeshBasicMaterial({ color: 0xe5484d, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide }),
  cross: new THREE.MeshBasicMaterial({ color: 0xe5484d, depthTest: false })
};

/* geometria del profilo */
function bez(P0, P1, P2, P3, t) { const u = 1 - t; return [0, 1].map(k => u * u * u * P0[k] + 3 * u * u * t * P1[k] + 3 * u * t * t * P2[k] + t * t * t * P3[k]); }
function skSegCtl(i, P = SKD.pts) { const N = P.length, A = P[i], B = P[(i + 1) % N]; if (!A.o && !B.i) return null; return [A.p, A.o ? add2(A.p, A.o) : A.p, B.i ? add2(B.p, B.i) : B.p, B.p]; }
function skSegSteps(c) { return Math.min(48, Math.max(12, Math.ceil(len2(sub2(c[1], c[0])) + len2(sub2(c[2], c[1])) + len2(sub2(c[3], c[2]))))); }
/* contorno tassellato; closed = chiude anche l'ultimo segmento */
/* punti «spline» (a: 1): maniglie calcolate dai vicini, così la curva passa morbida per ogni punto */
function skAuto(P = SKD.pts, cl = SKD.closed) {
  const N = P.length;
  P.forEach((q, i) => {
    if (!q.a) return; delete q.i; delete q.o;
    const A = i > 0 ? P[i - 1].p : cl ? P[N - 1].p : null, B = i < N - 1 ? P[i + 1].p : cl ? P[0].p : null; if (!A && !B) return;
    const d = sub2(B || q.p, A || q.p), l = len2(d); if (l < 1e-6) return; const u = [d[0] / l, d[1] / l];
    if (A) { const la = len2(sub2(q.p, A)) / 3; q.i = [r2(-u[0] * la), r2(-u[1] * la)]; }
    if (B) { const lb = len2(sub2(B, q.p)) / 3; q.o = [r2(u[0] * lb), r2(u[1] * lb)]; }
  });
}
function skPoly(closed = SKD.closed, P = SKD.pts, cl = P === SKD.pts ? SKD.closed : closed) {
  skAuto(P, cl);
  const out = [], N = P.length;
  for (let i = 0; i < N; i++) {
    out.push(P[i].p.slice()); if (!closed && i === N - 1) break;
    const c = skSegCtl(i, P); if (!c) continue; const K = skSegSteps(c);
    for (let k = 1; k < K; k++) out.push(bez(...c, k / K));
  }
  return out;
}
function segCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function selfCross(P) { const N = P.length; for (let i = 0; i < N; i++) for (let j = i + 2; j < N; j++) { if (i === 0 && j === N - 1) continue; if (segCross(P[i], P[(i + 1) % N], P[j], P[(j + 1) % N])) return true; } return false; }
const inPoly2 = (q, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/* tutti i contorni chiudibili dello schizzo, con l'annidamento: profondità pari = solido, dispari = foro nel contorno che lo contiene */
function skItems() {
  const it = [...SKD.loops, { pts: SKD.pts, closed: SKD.closed, act: true }].filter(L => L.pts.length >= 3)
    .map(L => ({ L, P: skPoly(true, L.pts, L.closed) })).filter(a => (a.A = Math.abs(polyArea(a.P))) > 0.01);
  return skNest(it);
}
function skNest(it) { it.forEach(a => { const cont = it.filter(b => b !== a && b.A > a.A && a.P.every(q => inPoly2(q, b.P))).sort((x, y) => x.A - y.A); a.depth = cont.length; a.par = cont[0] || null; }); return it; }
function crossPts(P, max = 24) {   // punti in cui un contorno chiuso si incrocia
  const N = P.length, out = [];
  for (let i = 0; i < N && out.length < max; i++) for (let j = i + 2; j < N; j++) { if (i === 0 && j === N - 1) continue;
    const a = P[i], b = P[(i + 1) % N], c = P[j], d = P[(j + 1) % N]; if (!segCross(a, b, c, d)) continue;
    const r = sub2(b, a), q = sub2(d, c), den = r[0] * q[1] - r[1] * q[0]; if (Math.abs(den) < 1e-12) continue; const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den; out.push([a[0] + r[0] * t, a[1] + r[1] * t]); }
  return out;
}
/* un contorno che si incrocia diventa più parti semplici (Manifold, regola nonzero); null se Manifold non c'è */
function untangle(P) {
  if (!MF) return null; let cs;
  try { cs = new MF.CrossSection([P], 'NonZero'); return cs.toPolygons().map(q => q.map(v => [r2(v[0]), r2(v[1])])).filter(q => q.length > 2 && Math.abs(polyArea(q)) > 0.01); }
  catch (e) { return null; } finally { cs?.delete(); }
}
const polyLen = (P, closed) => P.reduce((s, q, i) => i < P.length - 1 || closed ? s + len2(sub2(P[(i + 1) % P.length], q)) : s, 0);

/* piano */
function planeFromFace(n, fid) {
  const F = worldFace(n, fid); const nn = F.wn.clone();
  let u = V3(1, 0, 0).addScaledVector(nn, -nn.x); if (u.lengthSq() < 0.05) u = V3(0, 1, 0).addScaledVector(nn, -nn.y); u.normalize();
  const v = new THREE.Vector3().crossVectors(nn, u).normalize();
  F.og?.dispose();
  return { o: F.wc.clone(), u, v, n: nn, label: 'su ' + F.label.toLowerCase() + ' di «' + n.name + '»', host: n.id, ext: [F.a, F.b] };
}
function planeFromNode(n) {   // per rimodificare: il piano è il tappo inferiore dell'estrusione
  const q = quatOf(n);
  return { o: V3(0, 0, -n.p.h / 2).applyMatrix4(matOf(n)), u: V3(1, 0, 0).applyQuaternion(q), v: V3(0, 1, 0).applyQuaternion(q), n: V3(0, 0, 1).applyQuaternion(q), label: 'modifica di «' + n.name + '»' };
}
function setPlane(P, host) {
  SK = P; skSnapPts = []; SKD.host = host?.id || null;
  if (host) {
    const m = meshById[host.id]; m.updateMatrixWorld(); const pos = geoOf(host).edges.attributes.position, seen = new Set();
    for (let i = 0; i < pos.count; i++) {
      const d = V3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(SK.o);
      if (Math.abs(d.dot(SK.n)) > 0.05) continue; const q = [r2(d.dot(SK.u)), r2(d.dot(SK.v))], k = q.join(',');
      if (!seen.has(k)) { seen.add(k); skSnapPts.push(q); }
    }
    skSnapPts.push([0, 0]);
  }
  if (!host && skOpt.op === 'join') skOpt.op = 'new';
}
function startSketch() {
  const ed = node(S.skEditReq); S.skEditReq = null;
  const ks = S.sketches.find(x => x.id === S.skOpenReq); S.skOpenReq = null;
  const host = ed || ks ? null : node(S.sel);
  Object.assign(SKD, { pts: [], closed: false, loops: [], sel: -1, hist: [], edit: ed?.id || null, host: null, pick: false, cal: null, trace: false, traceSeed: null, traceJSON: null, skid: null, kHost: null });
  let opened = null;
  if (ed) { setPlane(planeFromNode(ed), null); SKD.pts = structuredClone(ed.sk); SKD.closed = true; skOpt.h = ed.p.h; skOpt.dir = 'out'; skOpt.op = ed.hole ? 'cut' : 'new'; }
  else if (ks) { setPlane({ ...GROUND, label: '(«' + ks.name + '»)' }, null); skLoadKept(ks); opened = ks; }
  else if (host && PLANAR(S.face)) { setPlane(planeFromFace(host, S.face), host); skFitDefaults(); opened = skFindKept(SK, host.id); if (opened) skLoadKept(opened, host); }
  else { setPlane(GROUND, null); SKD.pick = true; SKD.need = true; }   // prima si sceglie per forza dove disegnare
  SKD.base = skState();
  if (opened) setTimeout(() => toast(`Riaperto «${opened.name}»: continua a disegnare (tocca un contorno per modificarlo)`, 3500), 0);
  if (!ed && !opened?.opt) { skOpt.op = 'new'; skOpt.dir = 'out'; }   // ogni nuovo schizzo parte da «Nuovo corpo, verso fuori»
  clearSel(); endMode(); S.preview = false; syncPreviewBtn(); $('#sketchbar').classList.add('on'); document.body.classList.add('sketching');
  if (!SKD.need) lookAtPlane(); changed(); drawSketch();
  if (SKD.need) toast('Scegli dove disegnare: clic su una faccia piana di un oggetto o sul piano di stampa (oppure un piano base nel pannello)', 4500);
}
/* misure predefinite delle forme sempre più piccole della faccia scelta */
function skFitDefaults() {
  if (!SK.ext) return; const m = Math.min(...SK.ext), lim = m * 0.6, nice = v => Math.max(0.5, v >= 10 ? Math.round(v) : Math.round(v * 2) / 2);
  if (skOpt.a > lim) skOpt.a = nice(lim); if (skOpt.b > lim * 0.6) skOpt.b = nice(lim * 0.6); if (skOpt.r > skOpt.b / 2) skOpt.r = 0;
}
function skChoose(P, host) {   // piano scelto (faccia o piano base): si allinea, avvicina la vista e sblocca gli strumenti
  setPlane(P, host); SKD.pick = false; SKD.need = false; skPickKey = ''; skFitDefaults(); clearGroup(skHover); labels.sk = null;
  const ks = !SKD.edit && !SKD.loops.length && !SKD.pts.length ? skFindKept(SK, host?.id) : null;
  if (ks) { skLoadKept(ks, host); SKD.base = skState(); }
  lookAtPlane(); skChanged(); toast(ks ? `Riaperto «${ks.name}» ${SK.label}: continua a disegnare` : 'Ora disegni ' + SK.label + ' · scegli uno strumento in alto', 2600);
}
function lookAtPlane() {   // vista perpendicolare al piano; su una faccia la inquadra da vicino
  if (SK === GROUND) { setView('top'); return; }
  const b = modelBox(true); const r = SK.ext ? Math.max(12, Math.max(...SK.ext) * 0.9) : Math.max(40, b.isEmpty() ? 60 : b.getSize(V3()).length() * 0.7);
  const d = r / Math.tan(camera.fov * D2R / 2) * (camera.aspect < 1 ? 1.4 : 1); orbit.target.copy(SK.o);
  camera.position.copy(SK.o).add(SK.n.clone().add(V3(0, -0.002, 0.002)).normalize().multiplyScalar(d)); orbit.update();
}
function endSketch() {
  const ed = SKD.edit; SKD.meas = null; SKD.ms = []; SKD.pts = []; SKD.loops = []; SKD.edit = null; SKD.skid = null; SKD.kHost = null; SKD.pick = false; SKD.need = false; SKD.seg = -1; SKD.sel = -1; canvas.style.cursor = ''; skDrag = null; SK = GROUND; labels.sk = null;
  $('#sketchbar').classList.remove('on'); document.body.classList.remove('sketching'); clearGroup(skGroup); clearGroup(skHover); invalidate();
  if (ed) setTimeout(() => changed());   // rimostra il corpo nascosto durante la modifica
}

/* ============ schizzi memorizzati ============
   S.sketches = [{ id, name, host, f:{o,u,v,n}, loops:[{pts, closed}], wf, hid? }]: f è la cornice del piano nel sistema del corpo
   ospite (o del mondo se non c'è), quindi lo schizzo segue il corpo quando lo sposti o lo ruoti. wf = ultima cornice nel mondo
   (serve se l'ospite viene eliminato). Le linee sono figlie della mesh dell'ospite: seguono anche durante il trascinamento. */
const frameOut = P => ({ o: [P.o.x, P.o.y, P.o.z], u: [P.u.x, P.u.y, P.u.z], v: [P.v.x, P.v.y, P.v.z], n: [P.n.x, P.n.y, P.n.z] });
const frameIn = f => ({ o: V3(...f.o), u: V3(...f.u), v: V3(...f.v), n: V3(...f.n) });
function skWorld(s) {   // cornice del piano nel mondo
  const h = s.host && node(s.host), F = frameIn(s.f); if (!h) return F;
  const M = matOf(h), q = quatOf(h); return { o: F.o.applyMatrix4(M), u: F.u.applyQuaternion(q), v: F.v.applyQuaternion(q), n: F.n.applyQuaternion(q) };
}
function skLocal(P, h) {   // cornice del mondo → sistema del corpo h
  if (!h) return frameOut(P); const inv = matOf(h).invert(), qi = quatOf(h).invert();
  return frameOut({ o: P.o.clone().applyMatrix4(inv), u: P.u.clone().applyQuaternion(qi), v: P.v.clone().applyQuaternion(qi), n: P.n.clone().applyQuaternion(qi) });
}
const skKeepMat = new LineMaterial({ color: 0xf59e0b, linewidth: 2.5, transparent: true, opacity: .95 }), skSelMat = new LineMaterial({ color: 0x22d3ee, linewidth: 4, transparent: true, opacity: .95 });
const skKeepGroup = new THREE.Group(); scene.add(skKeepGroup);
const skGeoCache = new Map();
function skKeptGeo(s, F) {   // segmenti delle linee nella cornice F (oggetti {o,u,v,n} in Vector3)
  const k = JSON.stringify([s.loops, F.o, F.u, F.v]), c = skGeoCache.get(s.id); if (c && c.k === k) return c.g;
  if (c) c.g.dispose();
  const out = [], W = (x, y) => F.o.clone().addScaledVector(F.u, x).addScaledVector(F.v, y).addScaledVector(F.n, 0.06);
  for (const L of s.loops) { if (L.pts.length < 2) continue; const P = skPoly(L.closed, L.pts, L.closed); const N = L.closed ? P.length : P.length - 1;
    for (let i = 0; i < N; i++) { const a = W(...P[i]), b = W(...P[(i + 1) % P.length]); out.push(a.x, a.y, a.z, b.x, b.y, b.z); } }
  const g = new LineSegmentsGeometry().setPositions(out); g.userData.keep = true; skGeoCache.set(s.id, { k, g }); return g;
}
function drawKeptSketches() {
  clearGroup(skKeepGroup);
  for (const s of S.sketches) {
    if (s.host && !node(s.host)) { if (s.wf) s.f = s.wf; s.host = null; }   // ospite eliminato: lo schizzo resta dov'era
    const h = s.host && node(s.host); if (h) s.wf = frameOut(skWorld(s));
    if (!S.showSk || s.hid || S.preview || (S.tool === 'sketch' && SKD.skid === s.id)) continue;
    if (h) { const m = meshById[h.id]; if (!m) continue; const l = new LineSegments2(skKeptGeo(s, frameIn(s.f)), skKeepMat); l.renderOrder = 3; l.userData.kept = true; l.userData.skid = s.id; m.add(l); }
    else { const l = new LineSegments2(skKeptGeo(s, frameIn(s.f)), skKeepMat); l.renderOrder = 3; l.userData.kept = true; l.userData.skid = s.id; skKeepGroup.add(l); }
  }
}
const coplanar = (A, B) => A.n.dot(B.n) > 0.999 && Math.abs(B.o.clone().sub(A.o).dot(A.n)) < 0.02;
function skFindKept(P, hostId) {   // schizzo memorizzato su questo stesso piano (prima quelli dello stesso ospite)
  const c = S.sketches.filter(s => coplanar(skWorld(s), P)); return c.find(s => (s.host || null) === (hostId || null)) || c[0] || null;
}
function skLoadKept(s, host) {   // apre lo schizzo memorizzato: il piano diventa il suo, i contorni tornano modificabili
  const F = skWorld(s), h = host || node(s.host); setPlane({ ...SK, o: F.o, u: F.u, v: F.v, n: F.n }, h && meshById[h.id] ? h : null);
  SKD.loops = structuredClone(s.loops); SKD.pts = []; SKD.closed = false; SKD.skid = s.id; SKD.kHost = s.host || null;
  if (s.opt) Object.assign(skOpt, s.opt);   // altezza, direzione e operazione con cui era stato estruso
}
const skRebuild = () => !!SKD.skid && !SKD.edit && deepNodes(S.nodes).some(x => x.from === SKD.skid);   // lo schizzo ha già dei corpi: «Crea solido 3D» li ricostruisce
const skAllLoops = () => [...SKD.loops, ...(SKD.pts.length >= 2 ? [{ pts: SKD.pts, closed: SKD.closed }] : [])].map(L => structuredClone({ pts: L.pts, closed: L.closed }));
function skStore(o) {   // {id, loops, plane, host}: salva (o aggiorna) lo schizzo; senza contorni lo elimina
  let s = S.sketches.find(x => x.id === o.id);
  if (!o.loops.length) { if (s) S.sketches = S.sketches.filter(x => x !== s); return null; }
  if (!s) { let k = S.sketches.length + 1; while (S.sketches.some(x => x.name === 'Schizzo ' + k)) k++; s = { id: uid(), name: 'Schizzo ' + k }; S.sketches.push(s); }
  Object.assign(s, { host: o.host?.id || null, f: skLocal(o.plane, o.host), loops: o.loops, wf: frameOut(o.plane) }); if (o.opt) s.opt = o.opt; delete s.hid; return s;
}
const skDirty = () => !SKD.need && skState() !== SKD.base;
let skExitTo = null;
function askSketchExit(t) {   // uscita dallo schizzo con modifiche: salvare?
  skExitTo = t; const ed = !!SKD.edit;
  $('#mSkExit h2').textContent = ed ? 'Salvare le modifiche allo schizzo?' : 'Salvare lo schizzo?';
  $('#skxText').textContent = ed ? 'Il corpo verrà aggiornato con il nuovo contorno.' : 'Lo schizzo resta memorizzato sul suo piano (e segue l\'oggetto su cui è disegnato): lo ritrovi riaprendo lo schizzo su quella faccia o dall\'elenco «Schizzi». Per farne un solido usa «Crea solido 3D».';
  $('#skxSave').textContent = ed ? 'Salva modifiche' : 'Salva schizzo'; $('#mSkExit').classList.add('on'); $('#skxSave').focus();
}
$('#mSkExit').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'skxSave') skSaveAndExit(); else if (b.id === 'skxNo') { closeModals(); setTool(skExitTo || 'select', true); toast('Modifiche allo schizzo scartate'); } else if (b.id === 'skxBack') closeModals(); });
function skSaveStay() {   // «Salva»: memorizza e resta nello schizzo
  if (SKD.need) { toast('Scegli prima dove disegnare'); return; }
  if (SKD.edit) { toast('Stai modificando il contorno di un corpo: «Crea solido 3D» (Invio) lo aggiorna'); return; }
  const o = { id: SKD.skid, loops: skAllLoops(), plane: SK, host: node(SKD.kHost ?? SKD.host) }; if (!o.loops.length) { toast('Lo schizzo è vuoto'); return; }
  pushUndo(); const k = skStore(o); SKD.skid = k.id; SKD.kHost = k.host; SKD.base = skState(); changed(); drawSketch(); toast(`«${k.name}» salvato`);
}
function skSaveAndExit() {
  if (SKD.edit) { closeModals(); finishSketch(); return; }
  const o = { id: SKD.skid, loops: skAllLoops(), plane: SK, host: node(SKD.kHost ?? SKD.host) }, t = skExitTo || 'select';
  closeModals(); commit(() => skStore(o)); setTool(t, true); toast(o.loops.length ? 'Schizzo salvato' : 'Schizzo vuoto: eliminato');
}

/* stato: annulla interno allo schizzo */
function skPush() { SKD.hist.push(skState()); if (SKD.hist.length > 100) SKD.hist.shift(); }
function skUndo() { const h = SKD.hist.pop(); if (!h) { toast('Niente da annullare nello schizzo'); return; } const o = JSON.parse(h); SKD.pts = o.pts; SKD.closed = o.closed; SKD.loops = o.loops || []; SKD.sel = Math.min(SKD.sel, SKD.pts.length - 1); SKD.seg = -1; skChanged(); }
const skState = () => JSON.stringify({ pts: SKD.pts, closed: SKD.closed, loops: SKD.loops });
/* nuovo contorno: quello attuale (se ha almeno 2 punti) passa fra gli altri; in «Modifica schizzo» c'è un solo contorno e viene sostituito */
function skNewLoop() { if (!SKD.edit && SKD.pts.length >= 2) SKD.loops.push({ pts: SKD.pts, closed: SKD.closed }); SKD.pts = []; SKD.closed = false; SKD.sel = -1; SKD.seg = -1; }
function skActivate(k) { const L = SKD.loops.splice(k, 1)[0]; if (!L) return; skNewLoop(); SKD.pts = L.pts; SKD.closed = L.closed; }
function skAddLoop(pts) { skPush(); skNewLoop(); SKD.pts = pts; SKD.closed = true; skChanged(); }
function skChanged(panel = true) { drawSketch(); if (panel) renderInspector(); }

/* disegno nel 3D */
function drawSketch() {
  clearGroup(skGroup); invalidate();
  const N = SKD.pts.length, NL = SKD.loops.length, shp = SHAPES[skOpt.mode];
  $('#skInfo').textContent = SKD.trace ? 'Tocca la forma da ricalcare sulla foto' : SKD.cal && SKD.cal.length < 2 ? 'Tocca due punti sulla foto per calibrare la scala' : SKD.pick ? 'Tocca una faccia piana di un pezzo' :
    skOpt.mode === 'meas' ? (SKD.meas?.length === 2 ? 'Misura fatta · clic per una nuova misura' : SKD.meas ? 'Clic sul secondo punto' : 'Misura: clic sul primo punto (si aggancia ai punti)') : (shp ? `${shp.t}: trascina${skOpt.mode === 'rect' || skOpt.mode === 'ellipse' ? ' · Maiusc = uguali, Alt = dal centro' : ''}`
      : skOpt.mode === 'rot' ? (skMsel().length ? 'Trascina per ruotare attorno al punto arancione · Maiusc = scatti di 15°' : 'Ruota: clic sulla forma da ruotare, poi trascina') : skOpt.mode === 'sel' ? (skMsel().length ? `${skMsel().length} ${skMsel().length > 1 ? 'forme scelte' : 'forma scelta'} · trascina per spostare, maniglie per ridimensionare e ruotare` : 'Clic su una forma · Maiusc+clic = aggiungi · trascina nel vuoto = riquadro') : N && !SKD.closed ? `${N} punti${N > 2 ? ' · tocca il primo punto per chiudere' : ''}` : skOpt.mode === 'line' ? 'Clic = punto · clic e trascina = curva' : skOpt.mode === 'spline' ? 'Clic per i punti: la curva passa morbida per ognuno' : 'Clic per aggiungere punti')
    + (NL ? ` · ${NL + (N ? 1 : 0)} contorni` : '') + ' · ' + SK.label;
  document.querySelectorAll('[data-skm]').forEach(b => b.classList.toggle('on', b.dataset.skm === skOpt.mode));
  { const ns = skMsel().length, bar = $('#skSelBar'); if (bar) { bar.style.display = ns || (skClip && skOpt.mode === 'sel') ? '' : 'none'; bar.querySelectorAll('[data-ska]').forEach(b => { const k = b.dataset.ska; b.disabled = k === 'paste' ? !skClip : ['union', 'sub', 'isect'].includes(k) ? ns < 2 : !ns; }); } }
  $('#sketchbar').classList.toggle('need', !!SKD.need);
  if (SKD.need) $('#skInfo').textContent = 'Scegli dove disegnare: una faccia piana o il piano di stampa';
  skBuildDims();
  if (S.tool !== 'sketch' || SKD.need) return;
  if (SK !== GROUND) {
    const ex = SK.ext ? Math.max(...SK.ext) : 0, E = ex ? Math.min(200, Math.max(10, Math.ceil(ex * 0.6 / 5) * 5)) : 40, st = E <= 15 ? 1 : E <= 30 ? 2 : E <= 80 ? 5 : 10, arr = [];
    for (let k = -E; k <= E; k += st) arr.push(...skW(k, -E, 0.05).toArray(), ...skW(k, E, 0.05).toArray(), ...skW(-E, k, 0.05).toArray(), ...skW(E, k, 0.05).toArray());
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    skGroup.add(new THREE.LineSegments(g, M.grid));
  }
  const r0 = camDist() * 0.0035; skSnapPts.forEach(q => skGroup.add(marker(skW(q[0], q[1]), r0, M.orange, 997)));
  const line = (pts, mat, loop) => { const g = new THREE.BufferGeometry().setFromPoints(pts.map(p => skW(p[0], p[1], 0.15))); const l = new (loop ? THREE.LineLoop : THREE.Line)(g, mat); l.renderOrder = 998; return l; };
  const rm = refMesh(); if (rm) skGroup.add(rm);
  if (SKD.meas) { SKD.meas.forEach(q => skGroup.add(marker(skW(q[0], q[1], 0.3), r0 * 2.2, M.orange, 999))); if (SKD.meas.length === 2) skGroup.add(line(SKD.meas, M.lineOrange)); }
  if (SKD.cal) { SKD.cal.forEach(q => skGroup.add(marker(skW(q[0], q[1], 0.25), r0 * 2, M.orange))); if (SKD.cal.length === 2) skGroup.add(line(SKD.cal, M.lineOrange)); }
  const rr = camDist() * 0.006;
  SKD.loops.forEach(L => { skGroup.add(line(skPoly(L.closed, L.pts), SK_MATS.loop, L.closed)); L.pts.forEach(q => skGroup.add(marker(skW(q.p[0], q.p[1], 0.2), rr * 0.6, SK_MATS.hdot))); });
  if (N) skGroup.add(line(skPoly(), SK_MATS.path, SKD.closed));
  skDrawSel();
  if (SKD.seg >= 0 && SKD.seg < skSegN()) {   // lato scelto: arancione e più spesso (tre linee affiancate)
    const i = SKD.seg, A = SKD.pts[i].p, B = SKD.pts[(i + 1) % N].p, c = skSegCtl(i), sp = []; for (let k = 0; k <= 24; k++) sp.push(c ? bez(...c, k / 24) : [A[0] + (B[0] - A[0]) * k / 24, A[1] + (B[1] - A[1]) * k / 24]);
    const w = camDist() * 0.0008; for (const o of [-2 * w, -w, 0, w, 2 * w]) skGroup.add(line(sp.map((p, k) => { const q = sp[Math.min(k + 1, 24)], r = sp[Math.max(k - 1, 0)], d = sub2(q, r), l = len2(d) || 1; return [p[0] - d[1] / l * o, p[1] + d[0] / l * o]; }), SK_MATS.seg));
  }
  SKD.pts.forEach((q, i) => {
    if (!q.a || i === SKD.sel) for (const h of ['i', 'o']) if (q[h]) { const e = add2(q.p, q[h]); skGroup.add(line([q.p, e], SK_MATS.handle), marker(skW(e[0], e[1], 0.15), rr * 0.75, SK_MATS.hdot)); }
    skGroup.add(marker(skW(q.p[0], q.p[1], 0.2), i === SKD.sel ? rr * 1.6 : i ? rr : rr * 1.4, i === SKD.sel ? M.orange : M.blue));
  });
  // area racchiusa (piatta): il solido nasce solo con «Crea solido 3D»; i contorni dentro un altro sono fori
  const its = skItems(), cut = skOpt.op === 'cut';
  its.forEach(a => crossPts(a.P).forEach(c => skGroup.add(marker(skW(c[0], c[1], 0.3), rr * 1.1, SK_MATS.cross, 999))));   // incroci in rosso
  its.filter(a => a.depth % 2 === 0).forEach(a => {
    const sh = shapeFromPts(polyArea(a.P) < 0 ? a.P.slice().reverse() : a.P);   // esterno antiorario, fori orari
    if (!cut) its.filter(b => b.par === a).forEach(b => { const h = new THREE.Path(); (polyArea(b.P) > 0 ? b.P.slice().reverse() : b.P).forEach((p, i) => i ? h.lineTo(p[0], p[1]) : h.moveTo(p[0], p[1])); h.closePath(); sh.holes.push(h); });
    const g = new THREE.ShapeGeometry(sh, 1);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(SK.u, SK.v, SK.n).setPosition(SK.o.clone().addScaledVector(SK.n, 0.12)));
    const m = new THREE.Mesh(g, cut ? SK_MATS.cut : SK_MATS.add); m.renderOrder = 3; skGroup.add(m);
  });
}
/* foto di riferimento (velina): S.ref = { img (dataURL), w larghezza mm, x, y centro sul piano, rot °, op opacità, on }
   si vede solo durante lo schizzo, sul piano corrente; è salvata nel progetto della scrivania */
let refTex = null;
function refMesh() {
  const R = S.ref; if (!R || !R.on) return null;
  if (!refTex || refTex.src !== R.img) {
    if (refTex) { refTex.tex.dispose(); refTex.mat.dispose(); }
    const img = new Image(), tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace;
    const cur = refTex = { src: R.img, tex, mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }), ok: false };
    img.onload = () => { tex.needsUpdate = true; cur.ok = true; if (S.tool === 'sketch') drawSketch(); }; img.src = R.img;
  }
  if (!refTex.ok) return null;
  const im = refTex.tex.image, g = new THREE.PlaneGeometry(R.w, R.w * im.height / im.width).rotateZ(R.rot * D2R).translate(R.x, R.y, 0.03);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(SK.u, SK.v, SK.n).setPosition(SK.o));
  refTex.mat.opacity = R.op; const m = new THREE.Mesh(g, refTex.mat); m.renderOrder = 1; return m;
}
async function loadRefImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const s = Math.min(1, 2048 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}
function refChanged(panel) { drawSketch(); if (panel) renderInspector(); scheduleSave(); }
function refPanel(fld) {
  const R = S.ref, file = t => `<label class="btn sm" style="display:inline-flex;align-items:center;cursor:pointer">${t}<input type="file" id="refFile" accept="image/*" hidden></label>`;
  if (!R) return `<h4>Foto di riferimento (velina)</h4><div class="row">${file('Carica foto…')}</div><p class="hint">Metti una foto sotto lo schizzo e ricalca la forma con rette e curve. Poi calibra la scala toccando due punti di cui conosci la distanza.</p>`;
  const cal = SKD.cal, dist = cal?.length === 2 ? len2(sub2(cal[1], cal[0])) : 0;
  const calHtml = !cal ? '' : `<div class="card"><b>Calibra la scala</b>${cal.length < 2 ? `<span style="font-size:12.5px">Tocca ${cal.length ? 'il secondo' : 'il primo'} punto sulla foto (es. le estremità di un righello o di un lato di misura nota).</span>`
    : `<span style="font-size:12.5px">Distanza sulla foto: ${fmt(dist)} mm</span><div class="row" style="align-items:flex-end;margin-top:6px"><div class="fld" style="width:120px"><label>Distanza reale mm</label><input type="number" id="refD" step="0.1" inputmode="decimal" value="${r2(dist)}"></div><button class="btn sm pri" data-skact="calok">Applica</button></div>`}
    <div class="row" style="margin-top:6px"><button class="btn sm" data-skact="calno">Annulla calibrazione</button></div></div>`;
  return `<h4>Foto di riferimento (velina)</h4>
  <div class="grid3">${fld('Larghezza mm', 'refW', R.w)}${fld('Centro X', 'refX', R.x)}${fld('Centro Y', 'refY', R.y)}</div>
  <div class="grid2" style="margin-top:6px">${fld('Rotazione °', 'refR', R.rot, 5)}<div class="fld"><label>Opacità</label><input type="range" id="refO" min="10" max="100" step="5" value="${Math.round(R.op * 100)}"></div></div>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-skact="refon">${R.on ? 'Nascondi' : 'Mostra'}</button><button class="btn sm" data-skact="cal" ${R.on ? '' : 'disabled'}>Calibra con 2 punti</button>${file('Sostituisci…')}<button class="btn sm red" data-skact="refdel">Togli foto</button></div>${calHtml}
  ${R.on ? `<h4>Ricalco automatico</h4>
  <div class="row"><button class="btn sm ${SKD.trace ? 'pri' : ''}" data-skact="trace">Tocca la forma da ricalcare</button><button class="btn sm" data-skact="traceauto">Forma principale</button></div>
  <div class="grid2" style="margin-top:6px"><div class="fld"><label>Tolleranza colore</label><input type="range" id="skTT" min="5" max="120" step="5" value="${skOpt.tt}"></div><div class="fld"><label>Dettaglio</label><select id="skTD">${[[1, 'Basso'], [2, 'Medio'], [3, 'Alto']].map(([v, t]) => `<option value="${v}" ${+skOpt.td === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
  <label class="chk"><input type="checkbox" id="skTS" ${skOpt.ts ? 'checked' : ''} style="accent-color:var(--acc)"> Curve morbide (spline), spigoli dove il contorno piega</label>
  <p class="hint">Tocca dentro la forma sulla foto: il suo contorno diventa punti e curve che puoi correggere. Se prende troppo o troppo poco, cambia la tolleranza (il ricalco si aggiorna da solo). Funziona meglio con foto contrastate su sfondo uniforme.</p>` : ''}`;
}
let skNudgeT = 0;
function skNudge(dir) {   // frecce nello schizzo: spostano il punto selezionato, o tutto il disegno
  if (dir === 'zu' || dir === 'zd' || !skSelRefs().length) return;
  const [a, b] = screenAxis(dir, SK.u, SK.v), d = [a * S.step, b * S.step];
  const now = Date.now(); if (now - skNudgeT > 1000) skPush(); skNudgeT = now;
  (skMsel().length ? skSelRefs().flat() : SKD.sel >= 0 ? [SKD.pts[SKD.sel]] : SKD.pts).forEach(q => q.p = add2(q.p, d).map(r2));
  skChanged();
}
/* intervallo lungo la normale del piano occupato dal solido */
function skSpan(forCut = skOpt.op === 'cut') {
  const h = Math.max(0.2, skOpt.h), ov = forCut && !SKD.edit ? 0.1 : 0;   // il foro sporge un po' dalla faccia per un taglio pulito
  return skOpt.dir === 'in' ? [-h, ov] : skOpt.dir === 'sym' ? [-h / 2, h / 2] : [-ov, h];
}

/* puntatore → coordinate del piano, con agganci */
function skPlanePt(e) { setRay(e); const P = V3(); if (!ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(SK.n, SK.o), P)) return null; P.sub(SK.o); return [P.dot(SK.u), P.dot(SK.v)]; }
const skPx = q => toPx(skW(q[0], q[1], 0));
function skSnap(e, q, skip = -1, from = null) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null;
  const cands = [...skSnapPts, ...SKD.pts.filter((_, i) => i !== skip).map(x => x.p), ...SKD.loops.flatMap(L => L.pts.map(x => x.p))];
  for (const c of cands) { const s = skPx(c), d = Math.hypot(s.x - mx, s.y - my); if (d < 12 && (!best || d < best.d)) best = { d, c }; }
  if (best) return { q: best.c.slice(), snapped: true };
  const st = S.snap || 0;
  if (e.shiftKey && from) {   // Maiusc: angolo a passi di 15°, lunghezza a passi di griglia
    const d = sub2(q, from); let a = Math.round(Math.atan2(d[1], d[0]) / (15 * D2R)) * 15 * D2R, L = len2(d); if (st) L = Math.round(L / st) * st;
    return { q: [r2(from[0] + L * Math.cos(a)), r2(from[1] + L * Math.sin(a))] };
  }
  return { q: st ? q.map(v => r2(Math.round(v / st) * st)) : q.map(r2) };
}
/* punto o maniglia sotto il puntatore */
function skHit(e) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null;
  const test = (c, what, i) => { const s = skPx(c), d = Math.hypot(s.x - mx, s.y - my); if (d < 12 && (!best || d < best.d)) best = { d, what, i }; };
  SKD.pts.forEach((q, i) => { test(q.p, 'p', i); if (!q.a || i === SKD.sel) for (const h of ['i', 'o']) if (q[h]) test(add2(q.p, q[h]), h, i); });
  return best;
}
/* gli altri contorni: punto (i ≥ 0) o tratto (i = -1) sotto il puntatore */
function skLoopHit(e) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let bp = null, bs = null;
  SKD.loops.forEach((L, k) => {
    L.pts.forEach((q, i) => { const s = skPx(q.p), d = Math.hypot(s.x - mx, s.y - my); if (d < 12 && (!bp || d < bp.d)) bp = { d, k, i }; });
    const P = skPoly(L.closed, L.pts).map(skPx), M = L.closed ? P.length : P.length - 1;
    for (let i = 0; i < M; i++) {
      const a = P[i], b = P[(i + 1) % P.length], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((mx - a.x) * dx + (my - a.y) * dy) / l)) : 0;
      const d = Math.hypot(a.x + dx * t - mx, a.y + dy * t - my); if (d < 9 && (!bs || d < bs.d)) bs = { d, k, i: -1 };
    }
  });
  return bp || bs;
}
/* punto più vicino sul contorno (per inserire un punto in un contorno chiuso) */
function skNearSeg(e) {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, N = SKD.pts.length; let best = null;
  for (let i = 0; i < skSegN(); i++) {
    const c = skSegCtl(i) || [SKD.pts[i].p, SKD.pts[i].p, SKD.pts[(i + 1) % N].p, SKD.pts[(i + 1) % N].p];
    for (let k = 1; k < 24; k++) { const t = k / 24, s = skPx(bez(...c, t)), d = Math.hypot(s.x - mx, s.y - my); if (d < 9 && (!best || d < best.d)) best = { d, i, t }; }
  }
  return best;
}
/* lati del contorno: curva ↔ dritto, dividi; angoli: raccordo/smusso; contorno: specchia, ruota, duplica, centra */
const skSmoothPt = q => { if (q.a) return true; if (!q.i || !q.o) return false; const a = len2(q.i), b = len2(q.o); return a > 1e-6 && b > 1e-6 && (q.i[0] * q.o[0] + q.i[1] * q.o[1]) / (a * b) < -0.995; };
const skSegN = () => SKD.closed ? SKD.pts.length : SKD.pts.length - 1;
const skSegCurved = i => { const N = SKD.pts.length, A = SKD.pts[i], B = SKD.pts[(i + 1) % N]; return !!(A.a || B.a || A.o || B.i); };
function skBow(i, sag = 0.25) {   // lato dritto → arco (verso l'esterno del contorno)
  const N = SKD.pts.length, A = SKD.pts[i], B = SKD.pts[(i + 1) % N]; if (!A || !B) return; skPush(); skAuto();
  const d = sub2(B.p, A.p), L = len2(d); if (L < 1e-6) return;
  let s = SKD.closed && N > 2 && polyArea(SKD.pts.map(q => q.p)) < 0 ? -1 : 1;   // antiorario: l'esterno è a destra del lato
  const nr = [d[1] / L * s, -d[0] / L * s], k = sag * L / 0.75;   // freccia = 3/4 dello scostamento delle maniglie
  for (const q of [A, B]) if (q.a) delete q.a;   // le maniglie diventano libere (l'altro lato resta com'è)
  A.o = [r2(d[0] / 3 + nr[0] * k), r2(d[1] / 3 + nr[1] * k)]; B.i = [r2(-d[0] / 3 + nr[0] * k), r2(-d[1] / 3 + nr[1] * k)];
}
function skStraight(i) {
  const N = SKD.pts.length, A = SKD.pts[i], B = SKD.pts[(i + 1) % N]; if (!A || !B) return; skPush(); skAuto();
  for (const q of [A, B]) if (q.a) delete q.a; delete A.o; delete B.i;
}
function skSegToggle(i) { const c = skSegCurved(i); if (c) skStraight(i); else skBow(i); SKD.seg = i; SKD.sel = -1; skChanged(); toast(c ? 'Lato dritto (doppio clic per curvarlo)' : 'Lato curvo: premi sulla curva e trascina per regolarla · doppio clic per raddrizzarla', 2600); }
function skCorner(i, r, chamfer) {   // raccorda o smussa l'angolo i con arretramento r mm
  const N = SKD.pts.length, P = SKD.pts[i]; if (!P || (!SKD.closed && (i === 0 || i === N - 1)) || N < 3) { toast('Scegli un angolo con due lati'); return; }
  if (P.a || P.i || P.o) { toast('Questo punto è già curvo'); return; }
  const Pr = SKD.pts[(i - 1 + N) % N], Nx = SKD.pts[(i + 1) % N];
  const a = sub2(Pr.o ? add2(Pr.p, Pr.o) : Pr.p, P.p), b = sub2(Nx.i ? add2(Nx.p, Nx.i) : Nx.p, P.p), la = len2(a), lb = len2(b);
  if (la < 1e-6 || lb < 1e-6) return; const ua = [a[0] / la, a[1] / la], ub = [b[0] / lb, b[1] / lb];
  const th = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1])));   // angolo interno
  if (th > Math.PI - 0.02) { toast('Qui i lati sono allineati: niente angolo'); return; }
  const t = Math.min(r, la * 0.49, lb * 0.49); if (t < 0.05) return; skPush();
  const p1 = add2(P.p, [ua[0] * t, ua[1] * t]).map(r2), p2 = add2(P.p, [ub[0] * t, ub[1] * t]).map(r2);
  const q1 = { p: p1 }, q2 = { p: p2 };
  if (!chamfer) { const R = t * Math.tan(th / 2), h = 4 / 3 * Math.tan((Math.PI - th) / 4) * R; q1.o = [r2(-ua[0] * h), r2(-ua[1] * h)]; q2.i = [r2(-ub[0] * h), r2(-ub[1] * h)]; }
  SKD.pts.splice(i, 1, q1, q2); SKD.sel = -1; SKD.seg = -1; skChanged();
  toast((chamfer ? 'Smusso ' : 'Raccordo ') + fmt(t) + ' mm' + (t < r - 0.01 ? ' (ridotto: i lati sono corti)' : ''));
}
function skCenterOf(P = SKD.pts) { const xs = P.map(q => q.p[0]), ys = P.map(q => q.p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; }
function skXform(f, hf, flip) {   // f: punto → punto, hf: maniglia → maniglia; flip = specchio (inverte il verso). Agisce sulle forme scelte, o sul contorno attivo
  const refs = skSelRefs(); if (!refs.length) return; const c = skCenterOf(refs.flat()); skPush();
  refs.forEach(arr => {
    arr.forEach(q => { q.p = add2(c, f(sub2(q.p, c))).map(r2); for (const h of ['i', 'o']) if (q[h]) q[h] = hf(q[h]).map(r2); });
    if (flip) { arr.reverse(); arr.forEach(q => { const i = q.i, o = q.o; delete q.i; delete q.o; if (o) q.i = o; if (i) q.o = i; }); }
  });
  SKD.sel = -1; SKD.seg = -1; skChanged();
}
function skLoopAct(a) {
  if (!skSelRefs().length) { toast('Nessun contorno attivo'); return; }
  if (a === 'dup' && skMsel().length) { skDup(); return; }
  if (a === 'mx') skXform(v => [-v[0], v[1]], v => [-v[0], v[1]], true);
  else if (a === 'my') skXform(v => [v[0], -v[1]], v => [v[0], -v[1]], true);
  else if (a === 'rot') skXform(v => [-v[1], v[0]], v => [-v[1], v[0]]);
  else if (a === 'center') { const c = skCenterOf(skSelRefs().flat()); skXform(v => add2(v, c.map(x => -x)), v => v); }
  else if (a === 'dup') { if (!SKD.closed) { toast('Chiudi prima il contorno'); return; } const ex = Math.max(...SKD.pts.map(q => q.p[0])) - Math.min(...SKD.pts.map(q => q.p[0])), dx = r2(Math.max(2, ex * 0.25 + 2)); const cp = JSON.parse(JSON.stringify(SKD.pts)); cp.forEach(q => q.p[0] = r2(q.p[0] + ex + dx)); skAddLoop(cp); toast('Contorno duplicato a destra: trascinalo dove serve'); }
}
/* misure esatte dello schizzo: lunghezza di un lato, angolo in un vertice, inclinazione, ingombro del contorno */
const skMove = (idx, d) => idx.forEach(j => { const q = SKD.pts[j].p; q[0] = r2(q[0] + d[0]); q[1] = r2(q[1] + d[1]); });
function skChainAfter(i, d) {   // punti da spostare per allungare il lato i: in un contorno chiuso fino al primo lato parallelo (quello che assorbe la differenza)
  const N = SKD.pts.length, out = [];
  if (!SKD.closed) { for (let j = i + 1; j < N; j++) out.push(j); return out; }
  const l = len2(d) || 1;
  for (let s = 1; s < N - 1; s++) {
    const k = (i + s) % N; out.push(k);
    const e = sub2(SKD.pts[(k + 1) % N].p, SKD.pts[k].p), le = len2(e);
    if (le > 1e-6 && !skSegCurved(k) && Math.abs((e[0] * d[0] + e[1] * d[1]) / (le * l)) > 0.97) return out;
  }
  return [(i + 1) % N];
}
function skSetLen(i, L) {
  const N = SKD.pts.length, A = SKD.pts[i].p, B = SKD.pts[(i + 1) % N].p, d = sub2(B, A), l = len2(d); if (!(L > 0.01) || l < 1e-9) return;
  skPush(); skMove(skChainAfter(i, d), [d[0] / l * (L - l), d[1] / l * (L - l)]); skChanged();
}
function skRotAfter(i, ang) {   // ruota attorno al punto i: contorno aperto = tutto il resto, chiuso = solo il punto seguente
  const N = SKD.pts.length, c = SKD.pts[i].p, cs = Math.cos(ang), sn = Math.sin(ang), rot = v => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs];
  const idx = SKD.closed ? [(i + 1) % N] : Array.from({ length: N - i - 1 }, (_, k) => i + 1 + k);
  idx.forEach(j => { const q = SKD.pts[j]; q.p = add2(c, rot(sub2(q.p, c))).map(r2); if (!SKD.closed) for (const h of ['i', 'o']) if (q[h]) q[h] = rot(q[h]).map(r2); });
}
const skDirAng = v => Math.atan2(v[1], v[0]);
function skCornerAng(i) {   // angolo nel vertice i (gradi): interno per i contorni chiusi, ≤ 180 per quelli aperti
  const N = SKD.pts.length, P = SKD.pts[i].p, a1 = skDirAng(sub2(SKD.pts[(i - 1 + N) % N].p, P)), a2 = skDirAng(sub2(SKD.pts[(i + 1) % N].p, P));
  let g = ((a1 - a2) / D2R % 360 + 360) % 360;
  if (SKD.closed) { if (polyArea(SKD.pts.map(q => q.p)) < 0) g = 360 - g; } else if (g > 180) g = 360 - g;
  return g;
}
function skSetAngle(i, deg) {
  if (!(deg > 0.5 && deg < 359.5)) return;
  const cur = skCornerAng(i); let dlt = (cur - deg) * D2R;
  const N = SKD.pts.length, P = SKD.pts[i].p, a1 = skDirAng(sub2(SKD.pts[(i - 1 + N) % N].p, P)), a2 = skDirAng(sub2(SKD.pts[(i + 1) % N].p, P));
  if (SKD.closed) { if (polyArea(SKD.pts.map(q => q.p)) < 0) dlt = -dlt; }
  else if (((a1 - a2) / D2R % 360 + 360) % 360 > 180) dlt = -dlt;
  skPush(); skRotAfter(i, dlt); skChanged();
}
function skSetIncl(i, deg) {   // inclinazione del lato i rispetto all'asse X del piano
  const N = SKD.pts.length, d = sub2(SKD.pts[(i + 1) % N].p, SKD.pts[i].p); if (len2(d) < 1e-9) return;
  skPush(); skRotAfter(i, deg * D2R - skDirAng(d)); skChanged();
}
function skBox(P = skPoly(SKD.closed)) { const xs = P.map(p => p[0]), ys = P.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }
function skSetSize(ax, v) {   // ingombro del contorno attivo in X (0) o Y (1), scala attorno al centro
  const b = skBox(), cur = ax ? b.y1 - b.y0 : b.x1 - b.x0; if (!(v > 0.01) || cur < 1e-6) return;
  const k = v / cur, f = w => ax ? [w[0], w[1] * k] : [w[0] * k, w[1]];
  skXform(f, f);
}
function skTransform(o) {   // o = { dx, dy, rot (gradi), sc (fattore), copies, cx, cy }
  const refs = skSelRefs(); if (!refs.length) { toast('Nessun contorno attivo'); return; }
  if (o.copies) {
    if (!o.dx && !o.dy) { toast('Scrivi il passo ΔX o ΔY delle copie'); return; }
    if (skNoMulti()) return;
    const all = skLoopsAll(), base = refs.map(p => all.find(L => L.pts === p)), news = []; skPush();
    for (let k = 1; k <= o.copies; k++) base.forEach(L => news.push(skCloneLoop(L, [o.dx * k, o.dy * k])));
    skAddLoopsSel(news); skChanged(); toast(`${o.copies} ${o.copies > 1 ? 'copie' : 'copia'} del contorno`); return;
  }
  if (o.rot) { const a = o.rot * D2R, cs = Math.cos(a), sn = Math.sin(a), f = v => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs]; skXform(f, f); }
  else if (o.sc) { const f = v => [v[0] * o.sc, v[1] * o.sc]; skXform(f, f); }
  else if (o.dx || o.dy) { skPush(); refs.forEach(arr => arr.forEach(q => { q.p = [r2(q.p[0] + o.dx), r2(q.p[1] + o.dy)]; })); skChanged(); }
}
/* quote dello schizzo (etichette cliccabili sul piano): lati dritti, angoli vivi, lato scelto, ingombro dei contorni curvi, misura */
function skBuildDims() {
  skDims = [];
  if (!S.showDims || SKD.need || SKD.pick) return;
  const N = SKD.pts.length, P = SKD.pts.map(q => q.p), off = camDist() * 0.03, W = (x, y) => skW(x, y, 0.3);
  if (SKD.meas && SKD.meas.length === 2) { const [a, b] = SKD.meas, d = sub2(b, a); skDims.push({ key: 'msr', at: W((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), cls: 'meas', text: `${fmt(len2(d))} mm · ΔX ${fmt(Math.abs(d[0]))} · ΔY ${fmt(Math.abs(d[1]))} · ${fmt(skDirAng(d) / D2R)}°` }); }
  if (N < 2) return;
  const segN = skSegN(), ccw = SKD.closed && polyArea(P) < 0 ? -1 : 1;
  let curved = false;
  for (let i = 0; i < segN; i++) {
    if (skSegCurved(i)) { curved = true; continue; }
    const A = P[i], B = P[(i + 1) % N], d = sub2(B, A), l = len2(d); if (l < 1e-6) continue;
    const nx = d[1] / l * ccw, ny = -d[0] / l * ccw;
    skDims.push({ key: 'l' + i, at: W((A[0] + B[0]) / 2 + nx * off, (A[1] + B[1]) / 2 + ny * off), text: fmt(l), val: r2(l), tip: `Lato ${i + 1}–${(i + 1) % N + 1}: clic per scrivere la lunghezza`, set: v => skSetLen(i, v) });
    if (i === SKD.seg) skDims.push({ key: 'in' + i, at: W(A[0] + d[0] / l * Math.min(l * 0.3, off * 2) - nx * off, A[1] + d[1] / l * Math.min(l * 0.3, off * 2) - ny * off), cls: 'ang', text: `∠ ${fmt(skDirAng(d) / D2R)}°`, val: r2(skDirAng(d) / D2R), tip: 'Inclinazione del lato rispetto all\'asse X del piano: clic per scriverla', set: v => skSetIncl(i, v) });
  }
  if (N <= 40) for (let i = 0; i < N; i++) {
    if (!SKD.closed && (i === 0 || i === N - 1)) continue;
    if (N < 3 || skSegCurved(i) || skSegCurved((i - 1 + N) % N)) continue;
    const g = skCornerAng(i); if (Math.abs(g - 180) < 0.5) continue;
    if (Math.abs(g - 90) < 0.05 && SKD.sel !== i && SKD.seg !== i && SKD.seg !== (i - 1 + N) % N) continue;   // gli angoli retti si vedono solo scegliendo il punto o un suo lato
    const C = P[i], u1 = sub2(P[(i - 1 + N) % N], C), u2 = sub2(P[(i + 1) % N], C), l1 = len2(u1), l2 = len2(u2); if (l1 < 1e-6 || l2 < 1e-6) continue;
    let bx = u1[0] / l1 + u2[0] / l2, by = u1[1] / l1 + u2[1] / l2, bl = Math.hypot(bx, by);
    if (bl < 1e-6) { bx = -u1[1] / l1; by = u1[0] / l1; bl = 1; }
    const s = g > 180 ? -1 : 1, r = Math.min(off * 1.3, l1 * 0.45, l2 * 0.45);
    skDims.push({ key: 'a' + i, at: W(C[0] + s * bx / bl * r, C[1] + s * by / bl * r), cls: 'ang', text: `${fmt(g)}°`, val: r2(g), tip: `Angolo nel punto ${i + 1}: clic per scriverlo`, set: v => skSetAngle(i, v) });
  }
  if (curved && N > 1) {
    const b = skBox();
    skDims.push({ key: 'bw', at: W((b.x0 + b.x1) / 2, b.y0 - off), cls: 'box', text: `↔ ${fmt(b.x1 - b.x0)}`, val: r2(b.x1 - b.x0), tip: 'Larghezza del contorno: clic per scriverla (scala attorno al centro)', set: v => skSetSize(0, v) });
    if (b.y1 - b.y0 > 1e-3) skDims.push({ key: 'bh', at: W(b.x1 + off, (b.y0 + b.y1) / 2), cls: 'box', text: `↕ ${fmt(b.y1 - b.y0)}`, val: r2(b.y1 - b.y0), tip: 'Altezza del contorno: clic per scriverla (scala attorno al centro)', set: v => skSetSize(1, v) });
  }
}
/* ============ schizzo: strumento Seleziona (più forme), appunti, booleane 2D, maniglie sposta/ridimensiona/ruota ============ */
let skClip = null, skClipN = 0, skSelLast = { p: null, t: 0 };
function skLoopsAll() { const a = SKD.loops.slice(); if (SKD.pts.length) a.push({ pts: SKD.pts, closed: SKD.closed, act: true }); return a; }
function skMsel() { const all = skLoopsAll(); SKD.ms = (SKD.ms || []).filter(p => all.some(L => L.pts === p)); return SKD.ms.map(p => all.find(L => L.pts === p)); }
const skSelRefs = () => { const s = skMsel(); return s.length ? s.map(L => L.pts) : SKD.pts.length ? [SKD.pts] : []; };
function skSetLoops(list) { list = list.filter(L => L.pts.length >= 2); const a = list.pop(); SKD.loops = list.map(L => ({ pts: L.pts, closed: L.closed })); SKD.pts = a ? a.pts : []; SKD.closed = a ? a.closed : false; SKD.sel = -1; SKD.seg = -1; }
const skNoMulti = () => { if (!SKD.edit) return false; toast('In «Modifica contorno» c\'è un solo contorno: copia, incolla e unione si usano nello schizzo normale'); return true; };
function skLoopsBox(Ls) { const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }; Ls.forEach(L => skPoly(L.closed, L.pts, L.closed).forEach(p => { b.x0 = Math.min(b.x0, p[0]); b.x1 = Math.max(b.x1, p[0]); b.y0 = Math.min(b.y0, p[1]); b.y1 = Math.max(b.y1, p[1]); })); return b; }
function skHandles(b) { const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, off = camDist() * 0.06; return { nw: [b.x0, b.y1], n: [cx, b.y1], ne: [b.x1, b.y1], e: [b.x1, cy], se: [b.x1, b.y0], s: [cx, b.y0], sw: [b.x0, b.y0], w: [b.x0, cy], rot: [cx, b.y1 + off] }; }
function skHandleHit(e, b) { const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null; for (const [k, q] of Object.entries(skHandles(b))) { const s = skPx(q), d = Math.hypot(s.x - mx, s.y - my); if (d < 11 && (!best || d < best.d)) best = { d, k }; } return best?.k; }
function skShapeHit(e, q0) {   // forma sotto il puntatore: prima il contorno vicino, poi la più piccola che contiene il punto
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null;
  skLoopsAll().forEach(L => {
    const P = skPoly(L.closed, L.pts, L.closed), S2 = P.map(skPx), M = L.closed ? S2.length : S2.length - 1; let d = Infinity;
    for (let i = 0; i < M; i++) { const a = S2[i], b = S2[(i + 1) % S2.length], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((mx - a.x) * dx + (my - a.y) * dy) / l)) : 0; d = Math.min(d, Math.hypot(a.x + dx * t - mx, a.y + dy * t - my)); }
    const inside = L.closed && P.length > 2 && inPoly2(q0, P), score = d < 9 ? -1 : inside ? Math.abs(polyArea(P)) : null;
    if (score != null && (!best || score < best.score)) best = { L, score };
  });
  return best?.L || null;
}
const skCloneLoop = (L, d = [0, 0]) => ({ pts: L.pts.map(q => ({ ...JSON.parse(JSON.stringify(q)), p: [r2(q.p[0] + d[0]), r2(q.p[1] + d[1])] })), closed: L.closed });
function skAddLoopsSel(news) { const all = skLoopsAll().map(L => ({ pts: L.pts, closed: L.closed })); skSetLoops([...all, ...news]); SKD.ms = news.map(L => L.pts); }
function skSelAll() { if (S.tool !== 'sketch' || SKD.need) return; if (skOpt.mode !== 'sel') skSetMode('sel'); SKD.ms = skLoopsAll().map(L => L.pts); skChanged(); }
function skCopy(cut) {
  const sel = skMsel(); if (!sel.length) { toast('Scegli prima le forme (strumento Seleziona, tasto V)'); return; }
  if (cut && skNoMulti()) return;
  skClip = sel.map(L => skCloneLoop(L)); skClipN = 0;
  if (cut) { skDelSel(true); toast(`${sel.length > 1 ? sel.length + ' forme tagliate' : 'Forma tagliata'}: Ctrl+V per incollarla`); }
  else { toast(`${sel.length > 1 ? sel.length + ' forme copiate' : 'Forma copiata'}: Ctrl+V per incollare`); renderInspector(); }
}
function skPaste() {
  if (!skClip) { toast('Niente da incollare: prima Copia o Taglia'); return; }
  if (skNoMulti()) return;
  skClipN++; const b = skLoopsBox(skClip), st = Math.max(3, Math.round(Math.min(b.x1 - b.x0, b.y1 - b.y0) * 0.15)) * skClipN;
  skPush(); if (skOpt.mode !== 'sel') { skOpt.mode = 'sel'; saveSkOpt(); }
  skAddLoopsSel(skClip.map(L => skCloneLoop(L, [st, -st]))); skChanged(); toast('Incollato: trascinalo dove serve');
}
function skDup() {
  const sel = skMsel().length ? skMsel() : SKD.pts.length > 1 ? [{ pts: SKD.pts, closed: SKD.closed }] : []; if (!sel.length) { toast('Scegli prima le forme da duplicare'); return; }
  if (skNoMulti()) return;
  const b = skLoopsBox(sel), dx = r2(b.x1 - b.x0 + Math.max(2, (b.x1 - b.x0) * 0.2));
  skPush(); if (skOpt.mode !== 'sel') { skOpt.mode = 'sel'; saveSkOpt(); }
  skAddLoopsSel(sel.map(L => skCloneLoop(L, [dx, 0]))); skChanged(); toast('Duplicato a destra: trascinalo dove serve');
}
function skDelSel(silent) {
  const sel = skMsel(); if (!sel.length) return;
  skPush(); const refs = sel.map(L => L.pts); skSetLoops(skLoopsAll().filter(L => !refs.includes(L.pts)).map(L => ({ pts: L.pts, closed: L.closed }))); SKD.ms = [];
  skChanged(); if (!silent) toast(sel.length > 1 ? `${sel.length} forme eliminate` : 'Forma eliminata');
}
/* poligono (da Manifold) → punti dello schizzo: tratti fitti diventano curve morbide, gli angoli veri restano spigoli */
function polyToSk(P) {
  let V = P.map(p => [p[0], p[1]]); if (polyArea(V) < 0) V.reverse();
  let far = 0, fd = 0; V.forEach((q, i) => { const dd = len2(sub2(q, V[0])); if (dd > fd) { fd = dd; far = i; } });
  V = [...rdp(V.slice(0, far + 1), 0.03).slice(0, -1), ...rdp([...V.slice(far), V[0]], 0.03).slice(0, -1)];
  const M = V.length;
  return V.map((q, i) => {
    const A = V[(i - 1 + M) % M], B = V[(i + 1) % M], u = sub2(q, A), v = sub2(B, q), lu = len2(u) || 1e-9, lv = len2(v) || 1e-9;
    const turn = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) / D2R;
    const o = { p: q.map(r2) }; if (M > 6 && turn < 30 && Math.max(lu, lv) < 4 * Math.min(lu, lv)) o.a = 1; return o;
  });
}
function skBool(kind) {   // union | sub | isect fra le forme chiuse scelte
  if (skNoMulti()) return;
  if (!MF) { toast('Il motore geometrico non è ancora pronto: riprova fra un attimo'); return; }
  const sel = skMsel().filter(L => L.closed && L.pts.length >= 3);
  if (sel.length < 2) { toast('Scegli almeno due forme chiuse (Maiusc+clic per aggiungerle)'); return; }
  const mk = L => { let P = skPoly(true, L.pts, true).map(p => [p[0], p[1]]); if (polyArea(P) < 0) P = P.reverse(); return new MF.CrossSection([P], 'NonZero'); };
  const cs = sel.map(mk), tmp = []; let res, out;
  try {
    const all = arr => arr.slice(1).reduce((a, b) => { const r = a.add(b); tmp.push(r); return r; }, arr[0]);
    if (kind === 'union') res = all(cs);
    else if (kind === 'sub') { const cut = cs.length > 2 ? all(cs.slice(1)) : cs[1]; res = cs[0].subtract(cut); tmp.push(res); }
    else res = cs.slice(1).reduce((a, b) => { const r = a.intersect(b); tmp.push(r); return r; }, cs[0]);
    out = res.toPolygons().filter(q => q.length > 2 && Math.abs(polyArea(q)) > 0.01);
  } catch (e) { console.warn(e); toast('Operazione non riuscita su queste forme'); return; }
  finally { cs.forEach(c => c.delete()); tmp.forEach(c => { try { c.delete(); } catch (e) {} }); }
  if (kind === 'union' && out.length === sel.length) { const a0 = sel.reduce((s, L) => s + Math.abs(polyArea(skPoly(true, L.pts, true))), 0), a1 = out.reduce((s, q) => s + Math.abs(polyArea(q)), 0); if (Math.abs(a0 - a1) < 0.01 * a0) { toast('Le forme non si toccano: avvicinale o sovrapponile per unirle'); return; } }
  if (!out.length) { toast(kind === 'isect' ? 'Le forme non hanno parti in comune' : 'Non resta niente: la forma è stata tolta tutta'); return; }
  skPush(); const refs = sel.map(L => L.pts), news = out.map(q => ({ pts: polyToSk(q), closed: true }));
  skSetLoops([...skLoopsAll().filter(L => !refs.includes(L.pts)).map(L => ({ pts: L.pts, closed: L.closed })), ...news]); SKD.ms = news.map(L => L.pts);
  skChanged(); toast(kind === 'union' ? `Forme unite${news.length > 1 ? ` (${news.length} contorni)` : ''}` : kind === 'sub' ? `Forma tagliata dalle altre${news.length > 1 ? ` (${news.length} contorni)` : ''}` : 'Resta solo la parte in comune');
}
/* trascinamento con lo strumento Seleziona */
function skSelDown(e, q0, at) {
  const sel = skMsel(), add = e.shiftKey || e.altKey || e.ctrlKey || e.metaKey;
  if (skOpt.mode === 'rot') {   // Ruota: trascina attorno al centro delle forme scelte (clic su una forma la sceglie)
    const L = skShapeHit(e, q0);
    if (L && add) { SKD.ms = SKD.ms.includes(L.pts) ? SKD.ms.filter(p => p !== L.pts) : [...SKD.ms, L.pts]; skDrag = { kind: 'none', ...at }; skChanged(); return true; }
    if (L && !SKD.ms.includes(L.pts)) { SKD.ms = [L.pts]; skChanged(); }
    const s2 = skMsel(); if (!s2.length) { toast('Clic sulla forma da ruotare (Maiusc+clic per sceglierne più di una)'); skDrag = { kind: 'none', ...at }; return true; }
    skDrag = { kind: 'xf', h: 'rot', q0, ...at, snap: skState(), box: skLoopsBox(s2), refs: s2.map(X => X.pts), orig: s2.map(X => JSON.parse(JSON.stringify(X.pts))) }; return true;
  }
  if (sel.length) { const h = skHandleHit(e, skLoopsBox(sel)); if (h) { skDrag = { kind: 'xf', h, q0, ...at, snap: skState(), box: skLoopsBox(sel), refs: sel.map(L => L.pts), orig: sel.map(L => JSON.parse(JSON.stringify(L.pts))) }; return true; } }
  const L = skShapeHit(e, q0);
  if (L && !add && skSelLast.p === L.pts && Date.now() - skSelLast.t < 420) {   // doppio clic su una forma: la modifichi punto per punto
    skSelLast = { p: null, t: 0 }; if (!L.act) skActivate(SKD.loops.findIndex(X => X.pts === L.pts)); SKD.ms = []; skSetMode('line'); skDrag = { kind: 'none', ...at };
    toast('Modifica i punti: trascina punti e lati · V per tornare a Seleziona'); return true;
  }
  if (L) skSelLast = { p: L.pts, t: Date.now() };
  if (L) {
    if (add) { SKD.ms = SKD.ms.includes(L.pts) ? SKD.ms.filter(p => p !== L.pts) : [...SKD.ms, L.pts]; skDrag = { kind: 'none', ...at }; skChanged(); return true; }
    const was = SKD.ms.includes(L.pts); if (!was) SKD.ms = [L.pts];
    const s2 = skMsel(); skDrag = { kind: 'xf', h: 'move', q0, ...at, snap: skState(), box: skLoopsBox(s2), refs: s2.map(X => X.pts), orig: s2.map(X => JSON.parse(JSON.stringify(X.pts))), only: was && s2.length > 1 ? L.pts : null };
    if (!was) skChanged(); return true;
  }
  skDrag = { kind: 'marq', a: q0, ...at, add, base: (SKD.ms || []).slice() }; return true;
}
function skXfApply(d, f, lin) { d.refs.forEach((arr, k) => d.orig[k].forEach((q, j) => { const o = { ...q, p: f(q.p).map(r2) }; for (const h of ['i', 'o']) if (q[h]) o[h] = lin(q[h]).map(r2); arr[j] = o; })); }
function skXfMove(e, q0) {
  const d = skDrag, b = d.box, h = d.h; let lab;
  if (h === 'move') {
    let m = sub2(q0, d.q0); if (e.shiftKey) { if (Math.abs(m[0]) > Math.abs(m[1])) m[1] = 0; else m[0] = 0; } if (S.snap) m = m.map(v => Math.round(v / S.snap) * S.snap);
    skXfApply(d, p => add2(p, m), v => v); lab = `Sposta: ΔX ${fmt(m[0])} · ΔY ${fmt(m[1])} mm · Maiusc = dritto`;
  } else if (h === 'rot') {
    const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; let a = skDirAng(sub2(q0, c)) - skDirAng(sub2(d.q0, c)); a = Math.atan2(Math.sin(a), Math.cos(a));
    if (e.shiftKey) a = Math.round(a / (15 * D2R)) * 15 * D2R; const cs = Math.cos(a), sn = Math.sin(a), R = v => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs];
    skXfApply(d, p => add2(c, R(sub2(p, c))), R); lab = `Ruota ${fmt(a / D2R)}° · Maiusc = a scatti di 15°`;
  } else {
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, W = b.x1 - b.x0, H = b.y1 - b.y0;
    const hx = h.includes('e') ? b.x1 : h.includes('w') ? b.x0 : null, hy = h.includes('n') ? b.y1 : h.includes('s') ? b.y0 : null;
    const ax = e.altKey ? cx : h.includes('e') ? b.x0 : b.x1, ay = e.altKey ? cy : h.includes('n') ? b.y0 : b.y1;
    let sx = hx != null && Math.abs(hx - ax) > 1e-6 ? (q0[0] - ax) / (hx - ax) : 1, sy = hy != null && Math.abs(hy - ay) > 1e-6 ? (q0[1] - ay) / (hy - ay) : 1;
    sx = Math.max(0.01, sx); sy = Math.max(0.01, sy);
    if (e.shiftKey) { const s = hx != null && hy != null ? Math.max(sx, sy) : hx != null ? sx : sy; sx = sy = s; }
    skXfApply(d, p => [ax + (p[0] - ax) * sx, ay + (p[1] - ay) * sy], v => [v[0] * sx, v[1] * sy]);
    lab = `${fmt(W * sx)} × ${fmt(H * sy)} mm · Maiusc = in proporzione, Alt = dal centro`;
  }
  drawSketch(); labels.sk = { at: skW(q0[0], q0[1]), text: lab };
}
function skMarqMove(q0) {
  const a = skDrag.a; clearGroup(skHover);
  const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[a[0], a[1]], [q0[0], a[1]], [q0[0], q0[1]], [a[0], q0[1]]].map(p => skW(p[0], p[1], 0.2))), SK_MATS.rubber); l.computeLineDistances(); l.renderOrder = 998; skHover.add(l);
  skDrag.b = q0; invalidate();
}
function skMarqEnd(d) {
  clearGroup(skHover);
  if (!d.moved || !d.b) { if (!d.add) SKD.ms = []; skChanged(); return; }
  const x0 = Math.min(d.a[0], d.b[0]), x1 = Math.max(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), y1 = Math.max(d.a[1], d.b[1]), R = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const inR = p => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  const hits = skLoopsAll().filter(L => { const P = skPoly(L.closed, L.pts, L.closed), M = L.closed ? P.length : P.length - 1; if (P.some(inR)) return true; if (L.closed && inPoly2(R[0], P)) return true; for (let i = 0; i < M; i++) for (let k = 0; k < 4; k++) if (segCross(P[i], P[(i + 1) % P.length], R[k], R[(k + 1) % 4])) return true; return false; }).map(L => L.pts);
  SKD.ms = d.add ? [...new Set([...d.base, ...hits])] : hits; skChanged();
  if (hits.length) toast(`${SKD.ms.length} ${SKD.ms.length > 1 ? 'forme scelte' : 'forma scelta'}`);
}
function skSelAct(a) { ({ copy: () => skCopy(false), cut: () => skCopy(true), paste: skPaste, dup: skDup, del: () => skDelSel(), union: () => skBool('union'), sub: () => skBool('sub'), isect: () => skBool('isect'), all: skSelAll, none: () => { SKD.ms = []; skChanged(); } })[a]?.(); }
function skDrawSel() {   // forme scelte: contorno azzurro spesso, riquadro tratteggiato con le maniglie
  const sel = skMsel(); if (!sel.length) return;
  const seg = []; sel.forEach(L => { const P = skPoly(L.closed, L.pts, L.closed), M = L.closed ? P.length : P.length - 1; for (let i = 0; i < M; i++) { const a = P[i], b = P[(i + 1) % P.length]; seg.push(...skW(a[0], a[1], 0.18).toArray(), ...skW(b[0], b[1], 0.18).toArray()); } });
  const g = new LineSegmentsGeometry(); g.setPositions(seg); const ls = new LineSegments2(g, skSelMat); ls.renderOrder = 999; skGroup.add(ls);
  if (skOpt.mode === 'rot') { const b = skLoopsBox(sel), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], rr = camDist() * 0.006; skGroup.add(marker(skW(c[0], c[1], 0.25), rr * 1.4, M.orange, 999)); return; }
  if (skOpt.mode !== 'sel') return;
  const b = skLoopsBox(sel), hs = skHandles(b), rr = camDist() * 0.0055;
  const box = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([hs.nw, hs.ne, hs.se, hs.sw].map(p => skW(p[0], p[1], 0.2))), SK_MATS.rubber); box.computeLineDistances(); box.renderOrder = 998; skGroup.add(box);
  skGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([hs.n, hs.rot].map(p => skW(p[0], p[1], 0.2))), SK_MATS.handle));
  for (const [k, q] of Object.entries(hs)) skGroup.add(marker(skW(q[0], q[1], 0.25), k === 'rot' ? rr * 1.3 : rr, k === 'rot' ? M.orange : M.blue, 999));
}
function skInsert(i, t) {   // divide il segmento i in t (de Casteljau: la curva non cambia forma)
  const N = SKD.pts.length, A = SKD.pts[i], B = SKD.pts[(i + 1) % N], c = skSegCtl(i); skPush(); SKD.seg = -1;
  if (!c) { SKD.pts.splice(i + 1, 0, { p: [0, 1].map(k => r2(A.p[k] + (B.p[k] - A.p[k]) * t)) }); SKD.sel = i + 1; return; }
  const L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const p01 = L(c[0], c[1]), p12 = L(c[1], c[2]), p23 = L(c[2], c[3]), a = L(p01, p12), b = L(p12, p23), m = L(a, b);
  if (A.o) A.o = sub2(p01, A.p).map(r2); if (B.i) B.i = sub2(p23, B.p).map(r2);
  const mp = m.map(r2); SKD.pts.splice(i + 1, 0, A.a && B.a ? { p: mp, a: 1 } : { p: mp, i: sub2(a, mp).map(r2), o: sub2(b, mp).map(r2) }); SKD.sel = i + 1;
}

/* interazione: premi su un punto/maniglia = trascina; in modalità Curva premi nel vuoto = nuovo punto con maniglie */
function skPointerDown(e) {
  if (SKD.cal || SKD.pick || SKD.trace || skOpt.mode === 'meas' || e.button !== 0) return false;
  const q0 = skPlanePt(e); if (!q0) return false;
  if (Date.now() - skLastTap.tog < 280) { skDrag = { kind: 'none', x: e.clientX, y: e.clientY }; return true; }   // clic in più dopo un doppio clic: ignorato
  const at = { x: e.clientX, y: e.clientY, moved: false }, drawing = !SKD.closed && SKD.pts.length > 0;
  /* Maiusc/Ctrl+clic su una forma, con qualsiasi strumento: la aggiunge (o toglie) alla selezione e passa a Seleziona.
     Mentre si traccia un contorno Maiusc resta il blocco degli angoli; Ctrl+clic fuori dalle forme cambia la faccia */
  const mod = e.shiftKey || e.ctrlKey || e.metaKey;
  if (mod && !SKD.edit && (skOpt.mode === 'sel' || skOpt.mode === 'rot' || !drawing)) {
    const L = skShapeHit(e, q0);
    if (L) { const first = skOpt.mode !== 'sel' && skOpt.mode !== 'rot';
      if (first) { const keep = skMsel().map(X => X.pts); skSetMode('sel'); SKD.ms = keep; }
      SKD.ms = SKD.ms.includes(L.pts) ? SKD.ms.filter(p => p !== L.pts) : [...SKD.ms, L.pts]; skDrag = { kind: 'none', ...at }; skChanged();
      if (first && !store.get('f3skmsel', false)) { store.set('f3skmsel', true); toast('Più forme: Maiusc o Ctrl+clic aggiunge o toglie · trascina per spostarle tutte · L per tornare a disegnare', 5000); }
      return true; }
    if (e.ctrlKey || e.metaKey) return false;   // Ctrl+clic nel vuoto o su un'altra faccia: come prima (cambia faccia)
  } else if (e.ctrlKey || e.metaKey) return false;
  if (skOpt.mode === 'sel' || skOpt.mode === 'rot') return skSelDown(e, q0, at);
  const h = skHit(e);
  if (h) { skDrag = { kind: h.what, i: h.i, ...at, snap: skState() }; return true; }
  if (!drawing) {   // un altro contorno: diventa quello attivo (non mentre se ne traccia uno: il clic aggiunge un punto)
    const lh = skLoopHit(e);
    if (lh) { const snap = skState(); skActivate(lh.k); SKD.sel = -1; skChanged(); if (lh.i >= 0) { skDrag = { kind: 'p', i: lh.i, ...at, snap }; return true; } }
  }
  if (SKD.pts.length > 1) { const sg = skNearSeg(e); if (sg) {   // lato (anche di un contorno aperto): premi e trascina = lo pieghi (un lato dritto diventa curvo); Alt = sposta il contorno
    const snap = skState();
    if (!e.altKey) { skAuto(); const N = SKD.pts.length, A = SKD.pts[sg.i], B = SKD.pts[(sg.i + 1) % N];
      skDrag = { kind: 'bend', i: sg.i, t: Math.max(0.15, Math.min(0.85, sg.t)), q0, ...at, snap, drawing, ao: A.o ? [...A.o] : [0, 0], bi: B.i ? [...B.i] : [0, 0], sa: skSmoothPt(A), sb: skSmoothPt(B) }; return true; }
    skDrag = { kind: 'seg', i: sg.i, t: sg.t, q0, ...at, orig: JSON.stringify(SKD.pts), snap }; return true; } }
  if (SHAPES[skOpt.mode]) { skDrag = { kind: 'shape', a: skSnap(e, q0).q, ...at }; return true; }
  if ((skOpt.mode === 'line' || skOpt.mode === 'curve') && (!SKD.closed || !SKD.edit) && SKD.seg < 0 && !(SKD.closed && SKD.sel >= 0)) {   // Linea: clic = punto ad angolo, clic e trascina = punto curvo
    skPush(); if (SKD.closed) skNewLoop(); const last = SKD.pts[SKD.pts.length - 1]; const { q } = skSnap(e, q0, -1, last?.p);
    SKD.pts.push({ p: q }); SKD.sel = SKD.pts.length - 1;
    skDrag = { kind: 'pen', i: SKD.sel, x: e.clientX, y: e.clientY, moved: false }; skChanged(false); return true;
  }
  return false;
}
let skPickKey = '';
function skPickHover(e) {   // scelta del piano: la faccia piana sotto il puntatore si illumina
  if (e.pointerType !== 'mouse' || e.buttons) return; setRay(e);
  const h = bodyHits()[0], n = h && node(h.object.userData.id), fid = n && faceFromHit(n, h), ok = n && PLANAR(fid), key = ok ? n.id + ':' + fid : h ? 'x' : groundPoint() ? 'g' : '';
  if (key === skPickKey) return; skPickKey = key; clearGroup(skHover); labels.sk = null; canvas.style.cursor = key && key !== 'x' ? 'pointer' : '';
  if (ok) { const fi = faceInfo(n, fid), m = new THREE.Mesh(fi.og, faceMat); m.matrixAutoUpdate = false; m.matrix.copy(meshById[n.id].matrixWorld); m.renderOrder = 5; skHover.add(m); labels.sk = { at: fi.c.clone().applyMatrix4(m.matrix), text: fi.label + ' di «' + n.name + '»' }; }
  else if (key === 'g') { const p = groundPoint(); labels.sk = { at: p, text: 'Piano di stampa' }; }
  invalidate();
}
function skPointerMove(e) {
  if (SKD.pick) { skPickHover(e); return; }
  const q0 = skPlanePt(e); if (!q0) return;
  if (skDrag) {
    if (skDrag.kind === 'none') return;
    if (!skDrag.moved && Math.hypot(e.clientX - skDrag.x, e.clientY - skDrag.y) < 4) return;
    if (!skDrag.moved && skDrag.snap) SKD.hist.push(skDrag.snap);
    skDrag.moved = true;
    if (skDrag.kind === 'shape') {   // forma trascinata: anteprima tratteggiata
      const r = skDrag.res = skDragShape(skOpt.mode, skDrag.a, skSnap(e, q0).q, e); clearGroup(skHover);
      const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(skPoly(true, r.pts, true).map(p => skW(p[0], p[1], 0.15))), SK_MATS.rubber); l.computeLineDistances(); l.renderOrder = 998; skHover.add(l);
      const c = r.c; labels.sk = { at: skW(c[0], c[1]), text: r.text }; invalidate(); return;
    }
    if (skDrag.kind === 'xf') { skXfMove(e, q0); return; }
    if (skDrag.kind === 'marq') { skMarqMove(q0); return; }
    if (skDrag.kind === 'bend') {    // piega il lato: il punto preso segue il mouse (maniglie spostate al minimo)
      const d = skDrag, N = SKD.pts.length, A = SKD.pts[d.i], B = SKD.pts[(d.i + 1) % N], t = d.t, c1 = 3 * (1 - t) * (1 - t) * t, c2 = 3 * (1 - t) * t * t, den = c1 * c1 + c2 * c2, m = sub2(q0, d.q0);
      delete A.a; delete B.a;
      A.o = [r2(d.ao[0] + m[0] * c1 / den), r2(d.ao[1] + m[1] * c1 / den)]; B.i = [r2(d.bi[0] + m[0] * c2 / den), r2(d.bi[1] + m[1] * c2 / den)];
      const keep = (P, h, other) => { const l = len2(P[other] || [0, 0]), u = len2(P[h]); if (l > 1e-6 && u > 1e-6) P[other] = [r2(-P[h][0] / u * l), r2(-P[h][1] / u * l)]; };
      if (d.sa) keep(A, 'o', 'i'); if (d.sb) keep(B, 'i', 'o');   // i punti lisci restano lisci
      drawSketch(); labels.sk = { at: skW(q0[0], q0[1]), text: 'Piega il lato · Alt+trascina = sposta il contorno · lo strumento Seleziona sposta le forme' }; return;
    }
    if (skDrag.kind === 'seg') {     // trascina il contorno intero
      let d = sub2(q0, skDrag.q0); if (S.snap) d = d.map(v => Math.round(v / S.snap) * S.snap);
      SKD.pts = JSON.parse(skDrag.orig).map(q => ({ ...q, p: add2(q.p, d).map(r2) })); drawSketch();
      labels.sk = { at: skW(q0[0], q0[1]), text: `Sposta contorno: X ${fmt(d[0])} · Y ${fmt(d[1])} mm` }; return;
    }
    const P = SKD.pts[skDrag.i];
    if (skDrag.kind === 'p') { const prev = SKD.pts[skDrag.i - 1] || (SKD.closed ? SKD.pts[SKD.pts.length - 1] : null); P.p = skSnap(e, q0, skDrag.i, prev?.p).q; }
    else {
      const d = sub2(q0, P.p).map(r2); if (len2(d) < 0.05) return;
      const k = skDrag.kind === 'pen' ? 'o' : skDrag.kind, other = k === 'o' ? 'i' : 'o';
      delete P.a; P[k] = d;   // toccare una maniglia rende il punto manuale
      if (skDrag.kind === 'pen') P[other] = [-d[0], -d[1]];
      else if (!e.altKey && P[other]) { const L = len2(P[other]), l = len2(d); P[other] = [r2(-d[0] / l * L), r2(-d[1] / l * L)]; }   // Alt: maniglie indipendenti
    }
    drawSketch(); const lb = skDrag.kind === 'p' ? P.p : add2(P.p, P[skDrag.kind === 'pen' ? 'o' : skDrag.kind]);
    labels.sk = { at: skW(lb[0], lb[1]), text: skDrag.kind === 'p' ? `X ${fmt(P.p[0])} · Y ${fmt(P.p[1])}` : 'Maniglia · Alt = indipendente' };
    return;
  }
  // linea elastica dall'ultimo punto al puntatore
  if (e.pointerType === 'mouse' && !e.buttons && SKD.pts.length > 1) {   // cursore: mano sui lati curvi (si piegano), frecce sui dritti (spostano)
    const sg = skOpt.mode === 'sel' ? null : skNearSeg(e), c = sg ? (!e.altKey ? 'grab' : 'move') : ''; if (canvas.style.cursor !== c) canvas.style.cursor = c;
  }
  if (e.pointerType !== 'mouse' || e.buttons || SKD.closed || SKD.pick || skOpt.mode === 'meas' || skOpt.mode === 'sel' || !SKD.pts.length) { if (skHover.children.length || labels.sk) { clearGroup(skHover); labels.sk = null; invalidate(); } return; }
  const last = SKD.pts[SKD.pts.length - 1], { q, snapped } = skSnap(e, q0, -1, last.p);
  clearGroup(skHover);
  let lo = skOpt.mode === 'curve' || skOpt.mode === 'line' ? last.o : null;
  if (skOpt.mode === 'spline' && last.a) { const prev = SKD.pts[SKD.pts.length - 2]?.p || last.p, d = sub2(q, prev), l = len2(d) || 1, L = len2(sub2(q, last.p)) / 3; lo = [d[0] / l * L, d[1] / l * L]; }
  const pts = lo ? Array.from({ length: 25 }, (_, k) => bez(last.p, add2(last.p, lo), q, q, k / 24)) : [last.p, q];
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p => skW(p[0], p[1], 0.15))), SK_MATS.rubber); l.computeLineDistances(); l.renderOrder = 998; skHover.add(l);
  if (snapped) skHover.add(marker(skW(q[0], q[1], 0.2), camDist() * 0.008, M.orange));
  const d = sub2(q, last.p); labels.sk = { at: skW(q[0], q[1]), text: `${fmt(len2(d))} mm · ${fmt(Math.atan2(d[1], d[0]) / D2R)}°` }; invalidate();
}
let skLastTap = { i: -1, t: 0, seg: -1, tog: 0 };
function skPointerUp(e) {
  const d = skDrag; skDrag = null; labels.sk = null;
  if (d.kind === 'none') return;
  if (d.kind === 'xf') { if (!d.moved && d.only) SKD.ms = [d.only]; skChanged(); return; }
  if (d.kind === 'marq') { skMarqEnd(d); return; }
  if (d.kind === 'pen') { skChanged(); return; }
  if (d.kind === 'shape') {
    clearGroup(skHover); const r = d.res;
    if (!d.moved) { skShape(skOpt.mode, d.a); return; }   // clic: forma con le misure del pannello
    if (!r || r.w < 0.2 || r.h < 0.2) { skChanged(); return; }
    skAddLoop(r.pts); return;
  }
  if (d.kind === 'bend' && d.moved) { SKD.seg = d.i; skChanged(); return; }
  if (d.kind === 'bend' && d.drawing) { sketchTap(e); return; }   // mentre si traccia, un clic vicino a un lato aggiunge il punto
  if (d.kind === 'bend') d.kind = 'seg';
  if (d.kind === 'seg') {   // clic su un lato = lo sceglie; doppio clic = curva ↔ dritto
    if (d.moved) { skChanged(); return; }
    const now = Date.now(), dbl = skLastTap.seg === d.i && now - skLastTap.t < 550; skLastTap = { i: -1, t: now, seg: d.i };
    if (dbl) { skLastTap.seg = -1; skLastTap.tog = now; skSegToggle(d.i); return; }
    SKD.seg = d.i; SKD.segT = d.t; SKD.sel = -1; skChanged(); return;
  }
  if (!d.moved) {
    const now = Date.now(), dbl = d.kind === 'p' && skLastTap.i === d.i && now - skLastTap.t < 380; skLastTap = { i: d.i, t: now, seg: -1, tog: dbl ? now : 0 };
    SKD.seg = -1;
    if (dbl) { const q = SKD.pts[d.i]; skSetSmooth(d.i, !(q.a || q.i || q.o)); toast(q.a || q.i || q.o ? 'Punto curvo (doppio clic per tornare a spigolo)' : 'Punto a spigolo vivo'); return; }
    if (d.kind === 'p' && d.i === 0 && !SKD.closed && SKD.pts.length > 2) { skPush(); SKD.closed = true; SKD.sel = -1; toast('Contorno chiuso: regola il solido e premi «Crea solido 3D»'); }
    else SKD.sel = d.i;
  }
  skChanged();
}
function sketchTap(e) {
  if (SKD.trace) { const q = skPlanePt(e); SKD.trace = false; if (q) autoTrace(q); else skChanged(); return; }
  if (SKD.cal) { if (SKD.cal.length < 2) { const q = skPlanePt(e); if (q) { SKD.cal.push(q.map(r2)); skChanged(); } } return; }
  if (SKD.pick || e.ctrlKey || e.metaKey) {   // scegli la faccia (o il piano di stampa) su cui disegnare
    const h = bodyHits()[0];
    const n = h && node(h.object.userData.id), fid = n && faceFromHit(n, h);
    if (n && PLANAR(fid)) { skChoose(planeFromFace(n, fid), n); return; }
    if (!h && SKD.pick && groundPoint()) { skChoose(GROUND, null); return; }
    toast(n ? 'Questa faccia è curva: scegli una faccia piana' : 'Scegli una faccia piana di un oggetto, o il piano di stampa'); return;
  }
  const q0 = skPlanePt(e); if (!q0) return;
  if (skOpt.mode === 'meas') {   // misura: due clic (si aggancia ai punti dei contorni), il terzo ricomincia
    const h = skHit(e), q = h && h.what === 'p' ? SKD.pts[h.i].p.slice() : skSnap(e, q0, -1).q;
    SKD.meas = !SKD.meas || SKD.meas.length >= 2 ? [q] : [SKD.meas[0], q]; skChanged(false); return;
  }
  if (SKD.seg >= 0) { SKD.seg = -1; if (SKD.closed) { skChanged(); return; } }
  if (SKD.closed && (SKD.sel >= 0 || SKD.edit)) { SKD.sel = -1; skChanged(); return; }
  skPush(); if (SKD.closed) skNewLoop();   // contorno chiuso: il clic nel vuoto ne comincia un altro
  const last = SKD.pts[SKD.pts.length - 1]; const { q } = skSnap(e, q0, -1, last?.p);
  if (last && skOpt.mode === 'line') delete last.o;   // Retta: dall'ultimo punto si parte dritti
  SKD.pts.push(skOpt.mode === 'spline' ? { p: q, a: 1 } : { p: q }); SKD.sel = -1;
  skChanged();
}

/* comandi del pannello */
function skAddPoint(q) { if (SKD.closed && SKD.edit) { toast('Il contorno è chiuso: tocca il contorno per inserire un punto'); return; } skPush(); if (SKD.closed) skNewLoop(); const last = SKD.pts[SKD.pts.length - 1]; if (last && skOpt.mode === 'line') delete last.o; SKD.pts.push(skOpt.mode === 'spline' ? { p: q.map(r2), a: 1 } : { p: q.map(r2) }); SKD.sel = -1; skChanged(); }
function skDeletePoint(i = SKD.sel >= 0 ? SKD.sel : SKD.pts.length - 1) { if (i < 0) return; skPush(); SKD.pts.splice(i, 1); if (SKD.pts.length < 3) SKD.closed = false; SKD.sel = -1; skChanged(); }
function skSetSmooth(i, smooth) {
  const N = SKD.pts.length, P = SKD.pts[i]; if (!P) return; skPush();
  delete P.i; delete P.o; delete P.a;
  if (smooth && N > 1) P.a = 1;   // curvo: maniglie automatiche (trascinandole diventano libere)
  skChanged();
}
/* forme: punti centrati nell'origine (w × h), poi ruotati e posati con skPlace */
const KAPPA = 0.5523;
const SHAPES = {
  rect: { t: 'Rettangolo', f: [['a', 'Larghezza'], ['b', 'Altezza'], ['r', 'Raggio angoli']] },
  circle: { t: 'Cerchio', f: [['a', 'Diametro']] },
  ellipse: { t: 'Ellisse', f: [['a', 'Larghezza'], ['b', 'Altezza']] },
  poly: { t: 'Poligono', f: [['a', 'Diametro'], ['n', 'Lati', 1]] },
  tri: { t: 'Triangolo', f: [['a', 'Diametro']] },
  star: { t: 'Stella', f: [['a', 'Diametro'], ['sn', 'Punte', 1], ['si', 'Interno %', 5]] },
  slot: { t: 'Asola', f: [['a', 'Lunghezza'], ['b', 'Larghezza']] }
};
function shapePts(kind, w, h, o = {}) {
  const P = (x, y, i, oo) => { const q = { p: [x, y] }; if (i) q.i = i; if (oo) q.o = oo; return q; };
  const ring = (N, R, t0, Ri) => Array.from({ length: N }, (_, j) => { const t = t0 + 2 * Math.PI * j / N, r = j % 2 && Ri != null ? Ri : R; return P(r * Math.cos(t), r * Math.sin(t)); });
  if (kind === 'circle') { h = w; kind = 'ellipse'; }
  if (kind === 'ellipse') { const a = w / 2, b = h / 2, ka = a * KAPPA, kb = b * KAPPA; return [P(a, 0, [0, -kb], [0, kb]), P(0, b, [ka, 0], [-ka, 0]), P(-a, 0, [0, kb], [0, -kb]), P(0, -b, [-ka, 0], [ka, 0])]; }
  if (kind === 'poly' || kind === 'tri') { const N = kind === 'tri' ? 3 : Math.max(3, Math.min(64, Math.round(o.n || 6))); return ring(N, w / 2, o.t0 ?? -Math.PI / 2 - Math.PI / N); }
  if (kind === 'star') { const N = Math.max(3, Math.min(40, Math.round(o.sn || 5))); return ring(2 * N, w / 2, o.t0 ?? Math.PI / 2, w / 2 * Math.max(0.05, Math.min(0.95, (o.si || 50) / 100))); }
  if (kind === 'slot') {   // lunghezza totale w, larghezza h
    const r = Math.min(h, w) / 2, L = Math.max(w / 2 - r, 0), k = r * KAPPA;
    if (L < 0.01) return shapePts('circle', 2 * r);
    return [P(L, -r, null, [k, 0]), P(L + r, 0, [0, -k], [0, k]), P(L, r, [k, 0], null), P(-L, r, null, [-k, 0]), P(-L - r, 0, [0, k], [0, -k]), P(-L, -r, [-k, 0], null)];
  }
  // rettangolo, con angoli raccordati se r > 0
  const x = w / 2, y = h / 2, r = Math.max(0, Math.min(o.r || 0, x, y));
  if (r < 0.01) return [P(-x, -y), P(x, -y), P(x, y), P(-x, y)];
  const k = r * KAPPA, out = [];
  for (const [sx, sy, di, dout] of [[1, -1, [1, 0], [0, 1]], [1, 1, [0, 1], [-1, 0]], [-1, 1, [-1, 0], [0, -1]], [-1, -1, [0, -1], [1, 0]]]) {
    const C = [sx * x, sy * y];
    out.push(P(C[0] - di[0] * r, C[1] - di[1] * r, null, [di[0] * k, di[1] * k]), P(C[0] + dout[0] * r, C[1] + dout[1] * r, [-dout[0] * k, -dout[1] * k], null));
  }
  // lati spariti (raggio = metà lato): i due punti coincidenti diventano uno solo
  const res = [];
  for (const q of out) { const prev = res[res.length - 1]; if (prev && len2(sub2(prev.p, q.p)) < 0.01) prev.o = q.o; else res.push(q); }
  if (res.length > 1 && len2(sub2(res[0].p, res[res.length - 1].p)) < 0.01) res[0].i = res.pop().i;
  return res;
}
function skPlace(pts, c, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), R = v => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs];
  return pts.map(q => { const o = { p: add2(R(q.p), c).map(r2) }; if (q.i) o.i = R(q.i).map(r2); if (q.o) o.o = R(q.o).map(r2); return o; });
}
const shapeOpt = () => ({ r: skOpt.r, n: skOpt.n, sn: skOpt.sn, si: skOpt.si });
/* forma da due punti trascinati: rettangolo ed ellisse da angolo ad angolo (Alt = dal centro, Maiusc = lati uguali);
   cerchio, poligoni e stella dal centro (il primo vertice segue il puntatore); asola da un centro all'altro */
function skDragShape(kind, a, b, e) {
  const d = sub2(b, a), L = len2(d), o = shapeOpt();
  if (kind === 'rect' || kind === 'ellipse') {
    let w = Math.abs(d[0]), h = Math.abs(d[1]); if (e.shiftKey) w = h = Math.max(w, h);
    const c = e.altKey ? a : [a[0] + (d[0] < 0 ? -w : w) / 2, a[1] + (d[1] < 0 ? -h : h) / 2]; if (e.altKey) { w *= 2; h *= 2; }
    return { pts: skPlace(shapePts(kind, w, h, o), c), c, w, h, text: `${fmt(w)} × ${fmt(h)} mm` };
  }
  let ang = Math.atan2(d[1], d[0]); if (e.shiftKey) ang = Math.round(ang / (15 * D2R)) * 15 * D2R;
  if (kind === 'slot') { const wd = Math.max(0.2, skOpt.b), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return { pts: skPlace(shapePts('slot', L + wd, wd), c, ang), c, w: L + wd, h: wd, text: `${fmt(L + wd)} × ${fmt(wd)} mm` }; }
  o.t0 = 0;
  const pts = skPlace(shapePts(kind, 2 * L, 2 * L, o), a, kind === 'circle' ? 0 : ang);
  return { pts, c: a, w: 2 * L, h: 2 * L, text: `Ø ${fmt(2 * L)} mm` + (kind === 'circle' ? '' : ` · ${fmt(ang / D2R)}°`) };
}
function skShape(kind, c) {   // forma con le misure del pannello, centrata in c
  const sh = SHAPES[kind]; if (!sh) return;
  skAddLoop(skPlace(shapePts(kind, Math.max(0.2, skOpt.a), Math.max(0.2, skOpt.b), shapeOpt()), c.map(r2)));
  toast(`${sh.t} inserito${SKD.loops.length ? ' · un contorno dentro un altro diventa un foro' : ''}`);
}
/* ============ ricalco automatico della foto ============
   immagine ridotta (≤ 480 px) → maschera della forma (dal punto toccato per somiglianza di colore, o soglia automatica)
   → contorno esterno (Moore) → semplificato (Ramer–Douglas–Peucker) → punti dello schizzo, curvi o a spigolo */
const refPix = { src: null };
function refPixels() {
  const R = S.ref, im = refTex?.ok && refTex.src === R?.img ? refTex.tex.image : null; if (!im) return null;
  if (refPix.src !== R.img) {
    const k = Math.min(1, 480 / Math.max(im.width, im.height)), w = Math.max(8, Math.round(im.width * k)), h = Math.max(8, Math.round(im.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
    x.filter = 'blur(1px)'; x.drawImage(im, 0, 0, w, h);
    Object.assign(refPix, { src: R.img, w, h, d: x.getImageData(0, 0, w, h).data });
  }
  return refPix;
}
function refToPx(R, q, P) { const H = R.w * P.h / P.w, c = Math.cos(-R.rot * D2R), s = Math.sin(-R.rot * D2R), dx = q[0] - R.x, dy = q[1] - R.y; return [((dx * c - dy * s) / R.w + 0.5) * P.w, (0.5 - (dx * s + dy * c) / H) * P.h]; }
function pxToRef(R, q, P) { const H = R.w * P.h / P.w, lx = (q[0] / P.w - 0.5) * R.w, ly = (0.5 - q[1] / P.h) * H, c = Math.cos(R.rot * D2R), s = Math.sin(R.rot * D2R); return [R.x + lx * c - ly * s, R.y + lx * s + ly * c]; }
function largestBlob(m, w, h) {   // tiene solo la regione connessa più grande
  const lab = new Int32Array(w * h), st = []; let best = 0, bestL = 0, L = 0;
  for (let i0 = 0; i0 < m.length; i0++) {
    if (!m[i0] || lab[i0]) continue; L++; let cnt = 0; lab[i0] = L; st.push(i0);
    while (st.length) { const i = st.pop(); cnt++; const x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < m.length && m[j] && !lab[j]) { lab[j] = L; st.push(j); } }
    if (cnt > best) { best = cnt; bestL = L; }
  }
  if (!bestL) return null; const out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = lab[i] === bestL ? 1 : 0; return out;
}
function fillHoles(m, w, h) {   // riempie i buchi interni: conta solo il contorno esterno
  const out = new Uint8Array(w * h), st = [];
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (!m[i] && !out[i]) { out[i] = 2; st.push(i); } }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (!m[i] && !out[i]) { out[i] = 2; st.push(i); } }
  while (st.length) { const i = st.pop(), x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < m.length && !m[j] && !out[j]) { out[j] = 2; st.push(j); } }
  for (let i = 0; i < out.length; i++) out[i] = out[i] === 2 ? 0 : 1; return out;
}
function traceMask(P, seed, tol) {
  const { w, h, d } = P, N = w * h; let m = new Uint8Array(N);
  const onBorder = i => { const x = i % w, y = (i / w) | 0; return !x || !y || x === w - 1 || y === h - 1; };
  if (seed) {
    const sx = Math.min(w - 1, Math.max(0, seed[0] | 0)), sy = Math.min(h - 1, Math.max(0, seed[1] | 0)); const c = [0, 0, 0]; let cn = 0;
    for (let y = Math.max(0, sy - 1); y <= Math.min(h - 1, sy + 1); y++) for (let x = Math.max(0, sx - 1); x <= Math.min(w - 1, sx + 1); x++) { const i = (y * w + x) * 4; c[0] += d[i]; c[1] += d[i + 1]; c[2] += d[i + 2]; cn++; }
    c.forEach((v, k) => c[k] = v / cn); const t2 = tol * tol;
    const near = j => { const i = j * 4, a = d[i] - c[0], b = d[i + 1] - c[1], e = d[i + 2] - c[2]; return a * a + b * b + e * e <= t2; };
    const st = [sy * w + sx]; m[st[0]] = 1; let area = 0, border = false;
    while (st.length) { const i = st.pop(); area++; if (onBorder(i)) border = true; const x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < N && !m[j] && near(j)) { m[j] = 1; st.push(j); } }
    if (border && area > N * 0.4) { for (let i = 0; i < N; i++) m[i] ^= 1; m = largestBlob(m, w, h); }   // hai toccato lo sfondo: la forma è il resto
  } else {   // soglia di Otsu sulla luminosità; la forma è il lato che tocca meno i bordi
    const lum = new Uint8Array(N), hist = new Float64Array(256);
    for (let i = 0; i < N; i++) { const v = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) | 0; lum[i] = v; hist[v]++; }
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let wB = 0, sB = 0, best = -1, T = 128; for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; T = t; } }
    let bIn = 0, bTot = 0; for (let i = 0; i < N; i++) { m[i] = lum[i] <= T ? 1 : 0; if (onBorder(i)) { bTot++; bIn += m[i]; } }
    if (bIn > bTot / 2) for (let i = 0; i < N; i++) m[i] ^= 1;
    m = largestBlob(m, w, h);
  }
  return m && fillHoles(m, w, h);
}
function mooreTrace(m, w, h) {   // contorno esterno, pixel per pixel
  const s0 = m.indexOf(1); if (s0 < 0) return null; const sx = s0 % w, sy = (s0 / w) | 0;
  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1], at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x];
  const out = []; let x = sx, y = sy, dir = 0, first = -1;
  for (let it = 0; it < 4 * w * h; it++) {
    let nd = -1; for (let k = 0; k < 8; k++) { const dd = (dir + 5 + k) % 8; if (at(x + DX[dd], y + DY[dd])) { nd = dd; break; } }
    if (nd < 0) break;
    if (x === sx && y === sy) { if (first < 0) first = nd; else if (nd === first) break; }
    out.push([x + 0.5, y + 0.5]); x += DX[nd]; y += DY[nd]; dir = nd;
  }
  return out;
}
function rdp(P, eps) {
  if (P.length < 3) return P; const [A, B] = [P[0], P[P.length - 1]], d = sub2(B, A), L = len2(d) || 1e-9; let md = 0, mi = 0;
  for (let i = 1; i < P.length - 1; i++) { const q = sub2(P[i], A), t = Math.abs(q[0] * d[1] - q[1] * d[0]) / L; if (t > md) { md = t; mi = i; } }
  return md > eps ? [...rdp(P.slice(0, mi + 1), eps).slice(0, -1), ...rdp(P.slice(mi), eps)] : [A, B];
}
function contourToSketch(C, R, P) {
  const N = C.length, k = N > 40 ? 2 : 0;   // leggera media mobile: toglie la scalettatura dei pixel
  let pts = C.map((_, i) => { let x = 0, y = 0; for (let j = -k; j <= k; j++) { const q = C[(i + j + N) % N]; x += q[0]; y += q[1]; } return [x / (2 * k + 1), y / (2 * k + 1)]; });
  let far = 0, fd = 0; pts.forEach((q, i) => { const dd = len2(sub2(q, pts[0])); if (dd > fd) { fd = dd; far = i; } });
  let eps = [0, 2.6, 1.5, 0.85][+skOpt.td || 2], V;
  for (let it = 0; it < 8; it++) { V = [...rdp(pts.slice(0, far + 1), eps).slice(0, -1), ...rdp([...pts.slice(far), pts[0]], eps).slice(0, -1)]; if (V.length <= 140) break; eps *= 1.5; }
  const M = V.length;
  return V.map((q, i) => {
    const A = V[(i - 1 + M) % M], B = V[(i + 1) % M], u = sub2(q, A), v = sub2(B, q), lu = len2(u) || 1, lv = len2(v) || 1;
    const turn = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) / D2R;
    const o = { p: pxToRef(R, q, P).map(r2) }; if (skOpt.ts && turn < 38) o.a = 1; return o;
  });
}
function autoTrace(seedQ, again = false) {
  const R = S.ref, P = R && refPixels(); if (!P) { toast('Carica prima una foto (e attendi che compaia)'); return; }
  let seed = null;
  if (seedQ) { seed = refToPx(R, seedQ, P); if (seed[0] < 0 || seed[1] < 0 || seed[0] >= P.w || seed[1] >= P.h) { toast('Tocca un punto dentro la foto'); skChanged(); return; } }
  const m = traceMask(P, seed, +skOpt.tt || 45), C = m && mooreTrace(m, P.w, P.h);
  if (!C || C.length < 16) { toast(seed ? 'Forma troppo piccola: aumenta la tolleranza o tocca un\'altra zona' : 'Non trovo una forma chiara: prova «Tocca la forma da ricalcare»', 4000); skChanged(); return; }
  const pts = contourToSketch(C, R, P);
  if (pts.length < 3) { toast('Contorno troppo semplice: alza il dettaglio'); return; }
  skPush(); if (!again && JSON.stringify(SKD.pts) !== SKD.traceJSON) skNewLoop();   // un ricalco non ancora ritoccato viene sostituito
  SKD.pts = pts; SKD.closed = true; SKD.sel = -1; SKD.traceSeed = seedQ || 'auto'; skAuto(); SKD.traceJSON = JSON.stringify(SKD.pts); skChanged();
  if (!again) toast(`Contorno ricalcato: ${pts.length} punti. Correggilo trascinando i punti; Ctrl+Z per tornare indietro.`, 4500);
}
function finishSketch() {
  let its = skItems(), nx = 0;
  if (!its.length) { toast(SKD.pts.length < 3 && !SKD.loops.length ? 'Servono almeno 3 punti (o una forma)' : 'Il contorno non racchiude un\'area'); return; }
  const fixed = [];
  for (const a of its) {
    let P = a.P.map(q => q.map(r2)); a.P = P.filter((q, i) => len2(sub2(P[(i + 1) % P.length], q)) > 0.005);
    if (a.P.length < 3 || Math.abs(polyArea(a.P)) < 0.01) continue;   // contorno senza area: si salta, gli altri si creano lo stesso
    if (selfCross(a.P)) {   // si incrocia: diviso nelle sue parti (i lobi diventano corpi, gli occhielli fori)
      const parts = untangle(a.P);
      if (!parts || !parts.length) { if (!a.L.act) { skActivate(SKD.loops.indexOf(a.L)); skChanged(); } toast('Il contorno evidenziato si incrocia (punti rossi): sposta i punti o le maniglie', 4000); return; }
      nx++; parts.forEach(q => fixed.push({ L: a.L, P: q, A: Math.abs(polyArea(q)), nosk: true }));
    } else fixed.push(a);
  }
  if (!fixed.length) { toast('Il contorno non racchiude un\'area'); return; }
  its = skNest(fixed);
  const PL = SK;   // il piano va preso ora: setTool('select') chiude lo schizzo e lo riporta al piano di stampa
  if (skOpt.op === 'cut' && SKD.host && !SKD.edit && skOpt.dir === 'out') skOpt.dir = 'in';   // uno scasso «fuori» dalla faccia non scaverebbe niente
  const rebuild = skRebuild() ? SKD.skid : null;
  const [z0, z1] = skSpan(), cut = skOpt.op === 'cut', ed = node(SKD.edit); let host = node(SKD.host); const join = skOpt.op === 'join' && (host || rebuild);
  const [h0, h1] = skSpan(false);   // i fori dentro un contorno sporgono un poco per un taglio pulito (non verso il pezzo a cui si uniscono)
  const holeSpan = join ? (Math.abs(h1) >= Math.abs(h0) ? [h0, h1 + 0.1] : [h0 - 0.1, h1]) : [h0 - 0.1, h1 + 0.1];
  const mk = (a, hole, [s0, s1]) => {
    let P = a.P, sk = a.nosk ? null : structuredClone(a.L.pts);
    if (polyArea(P) < 0) {   // profilo sempre antiorario: inverto anche lo schizzo (le maniglie si scambiano)
      P = P.slice().reverse(); sk = sk && sk.reverse().map(q => { const o = { p: q.p }; if (q.a) o.a = 1; if (q.o) o.i = q.o; if (q.i) o.o = q.i; return o; });
    }
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const data = { type: 'extrude', p: { h: r2(s1 - s0) }, pts: P.map(p => [r2(p[0] - cx), r2(p[1] - cy)]), hole };
    if (sk) data.sk = sk.map(q => ({ ...q, p: [r2(q.p[0] - cx), r2(q.p[1] - cy)] }));
    return { data, M4: new THREE.Matrix4().makeBasis(PL.u, PL.v, PL.n).setPosition(PL.o.clone().addScaledVector(PL.u, cx).addScaledVector(PL.v, cy).addScaledVector(PL.n, (s0 + s1) / 2)) };
  };
  const keep = ed ? null : { id: SKD.skid, loops: skAllLoops(), host: SKD.kHost ?? SKD.host, opt: { h: skOpt.h, dir: skOpt.dir, op: skOpt.op } };
  setTool('select', true);
  const made = [], created = []; let nh = 0, skipped = 0;
  commit(() => {
    if (ed) {
      const { data, M4 } = mk(its.find(a => a.L.act) || its[0], cut, [z0, z1]);
      if (ed.pts.length !== data.pts.length) delete ed.mods;   // stessi vertici: i raccordi restano validi
      Object.assign(ed, data); if (!data.sk) delete ed.sk; setFromMatrix(ed, M4); made.push(ed);
    } else {
      let oldName = null, oldColor = null;
      if (rebuild) {   // lo schizzo aveva già fatto dei corpi: si tolgono (aprendo i pezzi fusi che li contengono) e si rifanno
        const olds = deepNodes(S.nodes).filter(x => x.from === rebuild); oldName = olds.find(x => !x.hole)?.name || null; oldColor = olds.find(x => !x.hole)?.color || null;
        const g0 = unbakeSketch(rebuild); host = (g0 && S.nodes.find(x => !x.hole && x.g === g0)) || (node(keep.host) && !node(keep.host).hole ? node(keep.host) : null);
        if (keep && !node(keep.host)) keep.host = host?.id || null;
      }
      let k = S.nodes.filter(x => x.type === 'extrude').length;
      const add = (a, hole, span, name) => { const { data, M4 } = mk(a, hole, span); const n = { id: uid(), name, pos: [0, 0, 0], rot: [0, 0, 0], color: oldColor || (host && !host.hole ? host.color : COLORS[0]), ...data }; setFromMatrix(n, M4); S.nodes.push(n); created.push(n); return n; };
      for (const a of its.filter(x => x.depth % 2 === 0)) {
        const n = add(a, cut, [z0, z1], (made.length === 0 && oldName ? oldName.replace(/ forato$/, '') : (cut ? 'Scasso ' : 'Estrusione ') + (++k))); made.push(n);
        if (cut && host && !host.hole) n.g = host.g || (host.g = 'p' + uid().slice(1));   // lo scasso scava solo il pezzo su cui è disegnato
        const kids = its.filter(b => b.par === a);
        if (cut) { skipped += kids.length; continue; }
        const holes = kids.map(b => add(b, true, holeSpan, 'Foro ' + (++k))); nh += holes.length;
        if (holes.length) { const g = 'p' + uid().slice(1); [n, ...holes].forEach(x => x.g = g); }   // i fori dello schizzo bucano solo il proprio solido
        if (join && host) joinInto([n, ...holes], host);
      }
    }
    if (keep) { const k = skStore({ id: keep.id, loops: keep.loops, plane: PL, host: node(keep.host) || made[0], opt: keep.opt }); if (k) created.forEach(x => x.from = k.id); }   // lo schizzo resta e segue l'oggetto; i corpi ricordano da quale schizzo vengono
    setMulti(made.map(x => x.id)); if (made.length === 1 && made[0].g) S.level = 'part'; S.isSample = false;
  });
  setView('iso');
  const what = made.length > 1 ? `${made.length} ${cut ? 'scassi' : 'solidi'} creati` : null, hs = nh ? ` con ${nh} ${nh === 1 ? 'foro' : 'fori'}` : '';
  toast(ed ? 'Schizzo aggiornato' : rebuild ? 'Pezzo ricostruito dallo schizzo' + (made.length > 1 ? ` (${made.length} solidi)` : '') : (what || (host ? (cut ? `Scavato ${fmt(skOpt.h)} mm in «${host.name}»` : join ? `Aggiunto a «${host.name}»` : `Solido creato su «${host.name}» (corpo separato)`) : `Solido creato: ${fmt(z1 - z0)} mm`)) + hs + (skipped ? ' · i contorni interni non servono nello scasso' : '') + (nx ? ' · un contorno si incrociava ed è stato diviso nelle sue parti' : ''), 3500);
}

/* pannello nell'ispettore */
const segBtns = (key, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-sk-${key}="${v}" class="${skOpt[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
function renderSketchPanel(el) {
  const planeBtns = `<div class="row"><button class="btn sm" data-skact="pl-xy">Piano di stampa (XY)</button><button class="btn sm" data-skact="pl-xz">Frontale (XZ)</button><button class="btn sm" data-skact="pl-yz">Laterale (YZ)</button></div>`;
  if (SKD.need) {
    el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>Schizzo</h3><div class="sub" style="margin:0">Prima scegli dove disegnare</div></div><button class="ib" data-skact="exit" title="Esci dallo schizzo (Esc)"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="card"><b>1 · Scegli la faccia o il piano</b><div style="font-size:12.5px;line-height:1.45">Clic su una <b>faccia piana</b> di un oggetto (si illumina passandoci sopra) oppure sul <b>piano di stampa</b>. Lo schizzo si appoggia lì e la vista si avvicina.</div></div>
    <h4>Piani base</h4>${planeBtns}
    <p class="hint">Poi scegli uno strumento in alto (retta, curva, forme), disegna e premi «Crea solido 3D»: il solido nasce solo allora.</p>`;
    return;
  }
  const N = SKD.pts.length, P = N > 2 ? skPoly(true) : null, sel = SKD.pts[SKD.sel], sh = SHAPES[skOpt.shape] || SHAPES.rect, its = skItems(), nh = its.filter(a => a.depth % 2).length;
  const fld = (lab, id, val, step = 0.5) => `<div class="fld"><label>${lab}</label><input type="number" inputmode="decimal" step="${step}" id="${id}" value="${esc(val)}"></div>`;
  el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>${SKD.edit || skRebuild() ? 'Modifica schizzo' : 'Schizzo'}</h3><div class="sub" style="margin:0">Piano: ${esc(SK.label)}</div>${skRebuild() ? '<div class="sub" style="margin:2px 0 0;color:var(--acc,#3b82f6)">«Crea solido 3D» ricostruisce il pezzo con le modifiche</div>' : ''}</div><button class="ib" data-skact="exit" title="Esci dallo schizzo"><svg class="ic"><use href="#i-x"/></svg></button></div>
  ${SKD.edit ? '' : `<div class="row" style="margin-top:8px"><button class="btn sm ${SKD.pick ? 'pri' : ''}" data-skact="pick">Cambia faccia…</button></div><details style="margin-top:4px"><summary style="font-size:12.5px;cursor:pointer;color:var(--mute)">Piani base</summary>${planeBtns}</details>`}
  <p class="hint">${skOpt.mode === 'rot' ? '<b>Ruota</b>: clic su una forma (Maiusc+clic per aggiungerne), poi trascina per ruotarla attorno al suo centro; Maiusc = scatti di 15°. Per un angolo esatto usa «Ruota °» qui sotto.' : skOpt.mode === 'sel' ? '<b>Sposta</b>: scegli le forme da spostare, ridimensionare, ruotare, copiare o unire.' : skOpt.mode === 'meas' ? '<b>Misura</b>: clic su due punti.' : SHAPES[skOpt.mode] ? `<b>${SHAPES[skOpt.mode].t}</b>: trascina sul piano per disegnarlo, un clic lo inserisce con le misure qui sotto.` : skOpt.mode === 'spline' ? '<b>Spline</b>: clic per i punti, la curva passa morbida per ognuno (maniglie automatiche).' : '<b>Linea</b>: clic = punto ad angolo, <b>clic e trascina</b> = punto curvo; tocca il primo punto per chiudere.'} <b>Premi su un lato e trascinalo</b> per piegarlo in curva (doppio clic = curva ↔ dritto); trascina i punti per spostarli; Alt+trascina un lato = sposta il contorno; Maiusc = angoli a 15°.${SKD.edit ? '' : ' Più contorni: quelli dentro un altro diventano fori.'}</p>
  <h4>Punto preciso (mm, sul piano)</h4>
  <div class="grid3">${fld('X', 'skX', store.get('f3skX', 0))}${fld('Y', 'skY', store.get('f3skY', 0))}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="addpt">Aggiungi</button></div></div>
  <div class="grid3" style="margin-top:6px">${fld('Lunghezza', 'skL', store.get('f3skL', 10))}${fld('Angolo °', 'skA', store.get('f3skA', 0), 15)}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="addseg" ${N ? '' : 'disabled'}>Segmento</button></div></div>
  ${sel ? `<div class="card"><b>Punto ${SKD.sel + 1}${sel.a ? ' · curvo automatico' : sel.i || sel.o ? ' · curvo (maniglie libere)' : ' · spigolo'}</b><div class="grid2">${fld('X', 'skPX', sel.p[0])}${fld('Y', 'skPY', sel.p[1])}</div>
   <div class="row" style="margin-top:6px">${sel.a || sel.i || sel.o ? '<button class="btn sm" data-skact="corner">Spigolo vivo</button>' : ''}${sel.a ? '' : `<button class="btn sm" data-skact="smooth">${sel.i || sel.o ? 'Maniglie automatiche' : 'Rendi curvo'}</button>`}<button class="btn sm red" data-skact="delpt">Elimina punto</button></div></div>` : ''}
  ${SKD.seg >= 0 && SKD.seg < skSegN() ? (() => { const i = SKD.seg, A = SKD.pts[i].p, B = SKD.pts[(i + 1) % N].p, cv = skSegCurved(i); return `<div class="card"><b>Lato ${i + 1}–${(i + 1) % N + 1} · ${cv ? 'curvo' : 'dritto, ' + fmt(len2(sub2(B, A))) + ' mm'}</b>
   ${cv ? '' : `<div class="grid3" style="margin-top:6px">${fld('Lunghezza', 'skSL', r2(len2(sub2(B, A))))}${fld('Inclinazione °', 'skSA', r2(Math.atan2(B[1] - A[1], B[0] - A[0]) / D2R), 5)}<div class="fld"><label>&nbsp;</label><button class="btn sm pri" data-skact="segset">Applica</button></div></div>`}
   <div class="row" style="margin-top:6px">${cv ? '<button class="btn sm" data-skact="segstraight">Raddrizza</button><button class="btn sm" data-skact="segflip">Inverti curva</button>' : '<button class="btn sm" data-skact="segbow">Curva</button>'}<button class="btn sm" data-skact="segmid">Dividi a metà</button><button class="btn sm" data-skact="segpt">Punto qui</button></div>
   <p class="hint" style="margin:6px 0 0">Doppio clic sul lato = curva ↔ dritto. Premi sulla curva e trascina per regolarla (non servono le maniglie).</p></div>`; })() : ''}
  ${sel && !(sel.a || sel.i || sel.o) && N > 2 && (SKD.closed || (SKD.sel > 0 && SKD.sel < N - 1)) ? `<div class="card"><b>Angolo ${SKD.sel + 1}</b><div class="grid3">${fld('Raggio mm', 'skFR', skOpt.fr ?? 2)}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="fillet">Raccorda</button></div><div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="chamfer">Smussa</button></div></div></div>` : ''}
  ${(() => { const ns = skMsel().length; const B = (a, t, x = '', ti = '') => `<button class="btn sm ${x}" data-skact="s-${a}" ${ti ? `title="${ti}"` : ''}>${t}</button>`;
    if (ns) return `<div class="card" style="border-color:#22d3ee"><b>${ns > 1 ? ns + ' forme scelte' : '1 forma scelta'}</b>
    <div class="row" style="margin-top:6px">${B('copy', 'Copia', '', 'Ctrl+C')}${B('cut', 'Taglia', '', 'Ctrl+X')}${skClip ? B('paste', 'Incolla', '', 'Ctrl+V') : ''}${B('dup', 'Duplica', '', 'Ctrl+D')}${B('del', 'Elimina', 'red', 'Canc')}</div>
    ${ns > 1 ? `<div class="row" style="margin-top:6px">${B('union', 'Unisci', 'pri', 'Le forme diventano una sola')}${B('sub', 'Sottrai', '', 'La prima forma scelta viene tagliata dalle altre')}${B('isect', 'Interseca', '', 'Resta solo la parte in comune')}</div>` : ''}
    <p class="hint" style="margin:6px 0 0">${skOpt.mode === 'rot' ? 'Trascina in qualsiasi punto per ruotare attorno al punto arancione (Maiusc = scatti di 15°).' : skOpt.mode === 'sel' ? 'Trascina dentro il riquadro per spostare; i quadratini ridimensionano (Maiusc = in proporzione, Alt = dal centro); il pallino arancione ruota (Maiusc = scatti di 15°). Maiusc o Ctrl+clic aggiunge o toglie una forma (anche dagli altri strumenti). Doppio clic su una forma = modifica i punti.' : 'Premi V (Sposta) per spostare, ridimensionare e ruotare col mouse, O (Ruota) per ruotare.'}${ns > 1 ? ' <b>Sottrai</b>: la prima forma scelta viene tagliata dalle altre.' : ''}</p></div>`;
    return skOpt.mode === 'sel' ? `<div class="card"><b>Sposta</b><div style="font-size:12.5px;line-height:1.45;margin-top:4px">Clic su una forma per sceglierla, <b>Maiusc+clic</b> per aggiungerne altre, trascina nel vuoto per prenderle con un riquadro. Ctrl+A = tutte.</div>${skClip ? `<div class="row" style="margin-top:6px">${B('paste', 'Incolla', 'pri', 'Ctrl+V')}</div>` : ''}</div>` : ''; })()}
  ${N > 1 || skMsel().length ? `<h4>${skMsel().length ? 'Trasforma le forme scelte' : 'Contorno attivo'}</h4><div class="row"><button class="btn sm" data-skact="lp-mx" title="Specchia a sinistra/destra">Specchia ↔</button><button class="btn sm" data-skact="lp-my" title="Specchia sopra/sotto">Specchia ↕</button><button class="btn sm" data-skact="lp-rot">Ruota 90°</button><button class="btn sm" data-skact="lp-center" title="Al centro della faccia">Centra</button>${SKD.closed ? '<button class="btn sm" data-skact="lp-dup">Duplica</button>' : ''}</div>
   <div class="card" style="margin-top:6px"><b>Sposta, ruota, scala, copia (misure esatte)</b>
   <div class="grid3" style="margin-top:6px">${fld('ΔX mm', 'skTX', store.get('f3skTX', 10))}${fld('ΔY mm', 'skTY', store.get('f3skTY', 0))}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="tmove">Sposta</button></div></div>
   <div class="grid3" style="margin-top:6px">${fld('Copie', 'skTN', store.get('f3skTN', 1), 1)}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="tcopy" ${SKD.closed ? '' : 'disabled'} title="Copie del contorno a passo ΔX, ΔY">Duplica</button></div><div></div></div>
   <div class="grid3" style="margin-top:6px">${fld('Ruota °', 'skTR', store.get('f3skTR', 45), 5)}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="trot">Ruota</button></div>${(() => { const b = skBox(); return `<div class="fld"><label>Ingombro</label><div style="font-size:12px;padding-top:6px">${fmt(b.x1 - b.x0)} × ${fmt(b.y1 - b.y0)}</div></div>`; })()}</div>
   <div class="grid3" style="margin-top:6px">${fld('Scala %', 'skTS', store.get('f3skTS', 100), 5)}<div class="fld"><label>&nbsp;</label><button class="btn sm" data-skact="tscale">Scala</button></div><div></div></div>
   <p class="hint" style="margin:6px 0 0">Le quote sul disegno (lati, angoli, ingombro) si cambiano con un clic. Rotazione e scala attorno al centro del contorno.</p></div>` : ''}
  <h4>Forme (centrate su X, Y)</h4>
  <div class="grid3"><div class="fld"><label>Forma</label><select id="skShape">${Object.entries(SHAPES).map(([k, v]) => `<option value="${k}" ${k === skOpt.shape ? 'selected' : ''}>${v.t}</option>`).join('')}</select></div>
   ${sh.f.map(([k, lab, st]) => fld(lab, 'skS_' + k, skOpt[k], st || 0.5)).join('')}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-skact="shape">Inserisci ${esc(sh.t.toLowerCase())}</button>${SKD.loops.length || N ? `<button class="btn sm red" data-skact="delloop">Elimina contorno</button>` : ''}</div>
  ${refPanel(fld)}
  <h4>Solido 3D</h4>
  <div class="grid2">${fld('Altezza mm', 'skH', skOpt.h)}<div class="fld"><label>Direzione</label>${segBtns('dir', [['out', 'Fuori'], ['in', 'Dentro'], ['sym', '↕']])}</div></div>
  <div class="fld" style="margin-top:8px"><label>Operazione</label>${segBtns('op', [['new', 'Nuovo corpo'], ['cut', 'Foro / scasso'], ...SKD.host ? [['join', 'Unisci al pezzo']] : []])}</div>
  <p class="hint">${P ? `Contorno attivo: ${N} punti · perimetro ${fmt(polyLen(P, true))} mm · area ${fmt(Math.abs(polyArea(P)) / 100)} cm²${SKD.closed ? '' : ' · verrà chiuso automaticamente'}${selfCross(P) ? ' · <b style="color:#e5484d">si incrocia (punti rossi): verrà diviso nelle sue parti</b>' : ''}` : 'Disegna almeno 3 punti o inserisci una forma.'}${its.length > 1 ? ` · ${its.length} contorni: ${its.length - nh} ${its.length - nh === 1 ? 'solido' : 'solidi'}${nh ? `, ${nh} ${nh === 1 ? 'foro' : 'fori'}${skOpt.op === 'cut' ? ' (ignorati nello scasso)' : ''}` : ''}` : ''}</p>
  <div class="row" style="margin-top:8px"><button class="btn pri" data-skact="finish" style="flex:1" ${its.length ? '' : 'disabled'}>${SKD.edit ? 'Aggiorna solido' : 'Crea solido 3D'}</button><button class="btn" data-skact="undo">Annulla</button></div>`;
}
function skSetMode(m) { if (m === 'curve') m = 'line'; if (m !== 'sel' && m !== 'rot') SKD.ms = []; else { SKD.sel = -1; SKD.seg = -1; } SKD.meas = null; skOpt.mode = m; if (SHAPES[m]) skOpt.shape = m; saveSkOpt(); clearGroup(skHover); labels.sk = null; skChanged(); }
function sketchPanelChange(t) {
  const v = parseFloat(t.value);
  if (t.id === 'refFile') {
    const f = t.files[0]; if (!f) return;
    loadRefImage(f).then(img => { const o = S.ref || { w: 100, x: 0, y: 0, rot: 0, op: 0.5 }; S.ref = { ...o, img, on: true }; refChanged(true); toast('Foto caricata: ricalca la forma, poi «Calibra con 2 punti» per la scala', 4000); })
      .catch(() => toast('Foto non leggibile: usa JPG o PNG', 4000));
    return;
  }
  if (t.id === 'refO' && S.ref) { S.ref.op = v / 100; refChanged(); return; }
  if (t.id === 'skTT' || t.id === 'skTD' || t.id === 'skTS') {
    if (t.id === 'skTT') skOpt.tt = v; else if (t.id === 'skTD') skOpt.td = v; else skOpt.ts = t.checked; saveSkOpt();
    if (SKD.traceSeed && JSON.stringify(SKD.pts) === SKD.traceJSON) autoTrace(SKD.traceSeed === 'auto' ? null : SKD.traceSeed, true);
    return;
  }
  if (['refW', 'refX', 'refY', 'refR'].includes(t.id) && S.ref) { if (!isFinite(v) || (t.id === 'refW' && v <= 0)) return; S.ref[{ refW: 'w', refX: 'x', refY: 'y', refR: 'rot' }[t.id]] = r2(v); refChanged(); return; }
  if (t.id === 'skShape') { skOpt.shape = t.value; saveSkOpt(); renderInspector(); return; }
  if (t.id === 'skFR') { if (v > 0) { skOpt.fr = v; saveSkOpt(); } return; }
  if (t.id === 'refD' || !isFinite(v)) return;   // refD si legge con «Applica»: ridisegnare qui farebbe perdere il clic
  if (['skX', 'skY', 'skL', 'skA'].includes(t.id)) { store.set('f3' + t.id, v); return; }
  if (t.id.startsWith('skS_')) { const k = t.id.slice(4); skOpt[k] = k === 'r' ? Math.max(0, v) : k === 'n' || k === 'sn' ? Math.max(3, Math.min(k === 'n' ? 64 : 40, Math.round(v))) : k === 'si' ? Math.max(5, Math.min(95, v)) : Math.max(0.2, v); }
  else if (t.id === 'skH') { skOpt.h = Math.max(0.2, v); drawSketch(); }
  else if ((t.id === 'skPX' || t.id === 'skPY') && SKD.pts[SKD.sel]) { skPush(); SKD.pts[SKD.sel].p[t.id === 'skPX' ? 0 : 1] = r2(v); skChanged(); return; }
  saveSkOpt(); renderInspector();
}
function sketchPanelClick(t) {
  const val = id => parseFloat($('#' + id)?.value) || 0;
  if (t.dataset.skDir) { skOpt.dir = t.dataset.skDir; skChanged(); return; }
  if (t.dataset.skOp) { skOpt.op = t.dataset.skOp; if (SKD.host && !SKD.edit) skOpt.dir = skOpt.op === 'cut' ? 'in' : 'out'; skChanged(); return; }
  const a = t.dataset.skact; if (!a) return;
  if (a === 'exit') setTool('select');
  else if (a === 'pick') { SKD.pick = !SKD.pick; if (SKD.pick) toast('Tocca la faccia piana su cui disegnare'); skChanged(); }
  else if (a === 'ground' || a === 'pl-xy') skChoose(GROUND, null);
  else if (a === 'pl-xz' || a === 'pl-yz') skChoose(BASE_PLANES[a.slice(3)], null);
  else if (a === 'addpt') skAddPoint([val('skX'), val('skY')]);
  else if (a === 'addseg') { const last = SKD.pts[SKD.pts.length - 1]; if (!last) return; const L = val('skL'), an = val('skA') * D2R; skAddPoint([last.p[0] + L * Math.cos(an), last.p[1] + L * Math.sin(an)]); }
  else if (a === 'smooth' || a === 'corner') skSetSmooth(SKD.sel, a === 'smooth');
  else if (a === 'delpt') skDeletePoint();
  else if (a === 'segbow') { skBow(SKD.seg); skChanged(); }
  else if (a === 'segstraight') { skStraight(SKD.seg); skChanged(); }
  else if (a === 'segflip') { const N = SKD.pts.length, A = SKD.pts[SKD.seg], B = SKD.pts[(SKD.seg + 1) % N]; skPush(); skAuto(); const d = sub2(B.p, A.p), L = len2(d) || 1, u = [d[0] / L, d[1] / L];
    const fl = (h, sg) => { const t = h[0] * u[0] + h[1] * u[1]; return [r2(2 * t * u[0] - h[0]), r2(2 * t * u[1] - h[1])]; };   // riflette le maniglie sulla corda
    for (const q of [A, B]) delete q.a; if (A.o) A.o = fl(A.o); else A.o = [0, 0]; if (B.i) B.i = fl(B.i); else B.i = [0, 0]; skChanged(); }
  else if (a === 'segmid' || a === 'segpt') skInsert(SKD.seg, a === 'segmid' ? 0.5 : SKD.segT ?? 0.5), skChanged();
  else if (a === 'fillet' || a === 'chamfer') { const r = Math.max(0.1, val('skFR') || 2); skOpt.fr = r; saveSkOpt(); skCorner(SKD.sel, r, a === 'chamfer'); }
  else if (a.startsWith('lp-')) skLoopAct(a.slice(3));
  else if (a.startsWith('s-')) skSelAct(a.slice(2));
  else if (a === 'segset') { const i = SKD.seg, N = SKD.pts.length; if (i < 0) return; const A = SKD.pts[i].p, B = SKD.pts[(i + 1) % N].p, L = val('skSL'), g = val('skSA');
    if (Math.abs(Math.atan2(B[1] - A[1], B[0] - A[0]) / D2R - g) > 1e-3) skSetIncl(i, g); if (Math.abs(len2(sub2(SKD.pts[(i + 1) % N].p, SKD.pts[i].p)) - L) > 1e-3) skSetLen(i, L); }
  else if (/^t(move|copy|rot|scale)$/.test(a)) {
    const o = { dx: val('skTX'), dy: val('skTY') }; ['TX', 'TY', 'TN', 'TR', 'TS'].forEach(k => { const el = $('#sk' + k); if (el) store.set('f3sk' + k, parseFloat(el.value) || 0); });
    if (a === 'tmove') skTransform(o);
    else if (a === 'tcopy') skTransform({ ...o, copies: Math.max(1, Math.min(100, Math.round(val('skTN')))) });
    else if (a === 'trot') skTransform({ rot: val('skTR') });
    else { const sc = val('skTS') / 100; if (sc > 0) skTransform({ sc }); }
  }
  else if (a === 'shape') skShape(skOpt.shape, [val('skX'), val('skY')]);
  else if (a === 'delloop') { skPush(); SKD.pts = []; SKD.closed = false; SKD.sel = -1; if (SKD.loops.length) skActivate(SKD.loops.length - 1); skChanged(); }
  else if (a === 'finish') finishSketch();
  else if (a === 'undo') skUndo();
  else if (a === 'refon') { S.ref.on = !S.ref.on; SKD.cal = null; refChanged(true); }
  else if (a === 'refdel') { S.ref = null; SKD.cal = null; refChanged(true); }
  else if (a === 'cal') { SKD.cal = []; SKD.trace = false; skChanged(); toast('Tocca due punti sulla foto di cui conosci la distanza'); }
  else if (a === 'trace') { SKD.trace = !SKD.trace; SKD.cal = null; skChanged(); if (SKD.trace) toast('Tocca dentro la forma da ricalcare'); }
  else if (a === 'traceauto') { SKD.trace = false; autoTrace(null); }
  else if (a === 'calno') { SKD.cal = null; skChanged(); }
  else if (a === 'calok') {
    const [p1, p2] = SKD.cal, d = len2(sub2(p2, p1)), real = val('refD'), R = S.ref; if (!(d > 0.01 && real > 0)) return;
    const k = real / d; R.w = r2(R.w * k); R.x = r2(p1[0] + (R.x - p1[0]) * k); R.y = r2(p1[1] + (R.y - p1[1]) * k);   // scala attorno al primo punto
    SKD.cal = null; refChanged(true); toast(`Scala calibrata: la foto è larga ${fmt(R.w)} mm`);
  }
}
$('#insp').addEventListener('keydown', e => { if (e.key === 'Enter' && S.cut && /^cut(At|Gap)$/.test(e.target.id)) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); doCut(); return; } if (e.key === 'Enter' && /^df[ABXY]$/.test(e.target.id)) { e.preventDefault(); $('#insp [data-dfm="go"]')?.click(); } if (e.key === 'Enter' && e.target.id === 'rsP') { e.preventDefault(); $('#insp [data-rs="go"]')?.click(); } });
$('#insp').addEventListener('input', e => { if (e.target.id === 'refO' && S.ref && S.tool === 'sketch') { S.ref.op = e.target.value / 100; drawSketch(); } });
$('#sketchbar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.skm) skSetMode(b.dataset.skm);
  else if (b.dataset.ska) skSelAct(b.dataset.ska);
  else if (b.id === 'skUndo') skUndo(); else if (b.id === 'skCancel') setTool('select'); else if (b.id === 'skSave') skSaveStay(); else if (b.id === 'skDone') finishSketch();
});

/* misura */
const msGroup = new THREE.Group(); helpers.add(msGroup);
const labels = { measure: null, drag: null };
function drawMeasure() {
  clearGroup(msGroup); invalidate(); const p = S.measure; labels.measure = null;
  const rr = camDist() * 0.006; p.forEach(v => msGroup.add(marker(v, rr, M.orange)));
  if (p.length === 2) {
    msGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(p), M.lineOrange));
    const d = p[0].distanceTo(p[1]), dd = p[1].clone().sub(p[0]);
    labels.measure = { at: p[0].clone().lerp(p[1], .5), text: `${fmt(d)} mm  (ΔX ${fmt(Math.abs(dd.x))} · ΔY ${fmt(Math.abs(dd.y))} · ΔZ ${fmt(Math.abs(dd.z))})` };
  }
}

/* ============ input puntatore ============ */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function setRay(e) { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); }
function groundPoint() { const p = V3(); return ray.ray.intersectPlane(new THREE.Plane(V3(0, 0, 1), 0), p) ? p : null; }
const toPx = v => { const q = v.clone().project(camera); return { x: (q.x + 1) / 2 * canvas.clientWidth, y: (1 - q.y) / 2 * canvas.clientHeight, z: q.z }; };
function pickEdge(e, hit, onlyId, onlyEdges) {
  const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; let best = null;
  const limitD = hit ? hit.distance + Math.max(0.8, hit.distance * 0.012) : Infinity;
  for (const n of S.nodes) {
    if (onlyId && n.id !== onlyId) continue; const m = meshById[n.id]; if (!m) continue; m.updateMatrixWorld();
    for (const ed of geoOf(n).E) { if (onlyEdges && !onlyEdges.includes(ed.id)) continue;
      const W = ed.pts.map(v => v.clone().applyMatrix4(m.matrixWorld)); const P = W.map(toPx);
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1]; if (a.z > 1 || b.z > 1) continue;
        const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((mx - a.x) * dx + (my - a.y) * dy) / L2));
        const d = Math.hypot(mx - a.x - dx * t, my - a.y - dy * t); if (best && d >= best.d) continue;
        const wp = W[i].clone().lerp(W[i + 1], t); if (wp.distanceTo(camera.position) > limitD) continue;
        best = { d, id: n.id, eid: ed.id, wp };
      }
    }
  }
  return best;
}
let down = null, drag = null, marq = null;
canvas.addEventListener('pointerdown', e => {
  down = { x: e.clientX, y: e.clientY }; tcWasDragging = false;
  if (S.tool === 'sketch' && e.isPrimary && skPointerDown(e)) { orbit.enabled = false; canvas.setPointerCapture(e.pointerId); return; }
  if (S.cut && cutPlane && e.isPrimary && e.button === 0) {   // trascina il piano di taglio
    setRay(e); if (ray.intersectObject(cutPlane, false)[0]) { cutDrag = { x: e.clientX, y: e.clientY, at0: S.cut.at, ...cutAxisPx() }; orbit.enabled = false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; e.stopPropagation(); }
    return;
  }
  if (e.isPrimary && e.button === 0 && !S.preview && !S.mode && !tc.axis && (S.tool === 'area' || (e.altKey && ['select', 'move', 'rotate', 'scale'].includes(S.tool)))) {
    marq = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.shiftKey || e.ctrlKey || e.metaKey, on: false, mouse: e.pointerType === 'mouse' };
    orbit.enabled = false; canvas.setPointerCapture(e.pointerId); clearHover(); return;
  }
  if (arrow.visible && S.tool === 'select' && e.isPrimary && e.button === 0 && !S.mode) {
    setRay(e); const h = ray.intersectObject(arrow, true)[0];
    if (h) {
      const n = node(S.sel);
      const p0 = toPx(arrowState.c), p1 = toPx(arrowState.c.clone().addScaledVector(arrowState.n, 10));
      const v = new THREE.Vector2(p1.x - p0.x, p1.y - p0.y); let ppm = v.length() / 10; if (ppm < 0.05) { v.set(0, -1); ppm = 1; }
      drag = { snap: snapshot(), base: structuredClone(n), dir: v.normalize(), ppm, x: e.clientX, y: e.clientY, delta: 0, face: S.face, deform: !isMultiFace() && deformOn() };
      if (isMultiFace()) { drag.multi = S.fsel.slice(); drag.bases = {}; drag.multi.forEach(f => { drag.bases[f.id] ||= structuredClone(node(f.id)); }); }
      rawify(drag.multi ? drag.multi.map(f => f.id) : [n.id]);
      orbit.enabled = false; canvas.setPointerCapture(e.pointerId); e.stopPropagation();
    }
  }
}, true);
const hoverGroup = new THREE.Group(); helpers.add(hoverGroup); let hoverKey = '', hoverRAF = 0;
const edgeHoverMat = new THREE.MeshBasicMaterial({ color: 0x6ea0ff, depthTest: false, transparent: true, opacity: .8 });
function clearHover() { hoverKey = ''; clearGroup(hoverGroup); invalidate(); canvas.style.cursor = ''; }
function edgeTube(n, eid, mat, radMul) {
  const m = meshById[n.id], ed = geoOf(n).E.find(x => x.id === eid); if (!m || !ed) return null; m.updateMatrixWorld();
  const wp = ed.pts.map(v => v.clone().applyMatrix4(m.matrixWorld)); const rad = camDist() * 0.0028 * radMul;
  const curve = wp.length === 2 ? new THREE.LineCurve3(wp[0], wp[1]) : new THREE.CatmullRomCurve3(wp, false);
  const t = new THREE.Mesh(new THREE.TubeGeometry(curve, wp.length === 2 ? 1 : Math.min(400, Math.max(64, wp.length * 3)), rad, 8, false), mat); t.renderOrder = 997; return t;
}
canvas.addEventListener('pointermove', e => {
  if (S.tool === 'sketch') { skPointerMove(e); return; }
  if (S.cut) {
    if (cutDrag) { const d = ((e.clientX - cutDrag.x) * cutDrag.v.x + (e.clientY - cutDrag.y) * cutDrag.v.y) / cutDrag.ppm; setCutAt(Math.round((cutDrag.at0 + d) * 10) / 10); return; }
    if (e.pointerType === 'mouse' && !e.buttons && cutPlane) { setRay(e); canvas.style.cursor = ray.intersectObject(cutPlane, false)[0] ? 'grab' : ''; }
    return;
  }
  if (marq) {
    marq.x1 = e.clientX; marq.y1 = e.clientY; marq.on ||= Math.hypot(marq.x1 - marq.x0, marq.y1 - marq.y0) > 7;
    const el = $('#marq'); if (marq.on) Object.assign(el.style, { display: 'block', left: Math.min(marq.x0, marq.x1) + 'px', top: Math.min(marq.y0, marq.y1) + 'px', width: Math.abs(marq.x1 - marq.x0) + 'px', height: Math.abs(marq.y1 - marq.y0) + 'px' });
    return;
  }
  if (!drag && e.pointerType === 'mouse' && !e.buttons && !S.preview && !S.mode && ['select', 'move', 'rotate', 'scale'].includes(S.tool) && S.filt !== 'face') {
    if (!hoverRAF) hoverRAF = requestAnimationFrame(() => {
      hoverRAF = 0; setRay(e); const h = bodyHits()[0];
      const pe = pickEdge(e, h); const ok = pe && pe.d < (S.filt === 'edge' ? 20 : 9);
      const key = ok ? pe.id + ':' + pe.eid : ''; if (key === hoverKey) return; hoverKey = key; clearGroup(hoverGroup); invalidate();
      canvas.style.cursor = ok ? 'pointer' : '';
      if (ok) { const t = edgeTube(node(pe.id), pe.eid, edgeHoverMat, 1.3); if (t) hoverGroup.add(t); }
    });
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; const st = S.snap > 0 ? Math.min(S.snap, 1) : 0.5;
  const delta = Math.round(((dx * drag.dir.x + dy * drag.dir.y) / drag.ppm) / st) * st;
  if (delta === drag.delta) return; drag.delta = delta;
  if (drag.multi) {   // più facce: stessa distanza per tutte, ripartendo ogni volta dalle misure iniziali
    const done = new Map();
    for (const f of drag.multi) { let nn = done.get(f.id); if (!nn) { nn = structuredClone(drag.bases[f.id]); done.set(f.id, nn); } if (faceIds(nn).includes(f.fid)) pushPull(nn, f.fid, delta); }
    done.forEach((nn, id) => { const k = S.nodes.findIndex(x => x.id === id); if (k >= 0) S.nodes[k] = nn; });
    sync(); renderStats(); invalidate(); labels.drag = { at: arrowState.c.clone(), text: `${delta >= 0 ? '+' : ''}${fmt(delta)} mm · ${drag.multi.length} facce` }; return;
  }
  const i = S.nodes.findIndex(n => n.id === S.sel); const nn = structuredClone(drag.base);
  if (drag.deform) { S.face = deformBy(nn, drag.face, delta); S.nodes[i] = nn; sync(); renderStats(); invalidate(); labels.drag = { at: arrowState.c.clone(), text: `Deforma ${delta >= 0 ? '+' : ''}${fmt(delta)} mm → ${deformText(nn, S.face)}` }; return; }
  pushPull(nn, drag.face, delta); S.nodes[i] = nn;
  if (!faceIds(nn).includes(S.face) && S.face !== 'sides') S.face = null;
  sync(); renderStats();
  const fi = S.face ? faceInfo(nn, S.face) : null; invalidate(); labels.drag = { at: arrowState.c.clone(), text: `${delta >= 0 ? '+' : ''}${fmt(delta)} mm${fi && !fi.group ? ' → spessore ' + fmt(fi.t) : ''}` };
});
canvas.addEventListener('pointerleave', clearHover);
canvas.addEventListener('pointercancel', () => { if (marq) { marq = null; $('#marq').style.display = 'none'; orbit.enabled = true; } });
canvas.addEventListener('pointerup', e => {
  if (cutDrag) { cutDrag = null; orbit.enabled = true; down = null; canvas.style.cursor = 'grab'; syncCutPanel(); return; }
  if (skDrag) { orbit.enabled = true; skPointerUp(e); down = null; return; }
  if (marq) {
    const m = marq; marq = null; $('#marq').style.display = 'none'; orbit.enabled = true;
    if (m.on) { down = null; marqueeSelect(m); return; }
  }
  if (drag) { orbit.enabled = true; labels.drag = null; liveIds = null; if (drag.delta) pushUndo(drag.snap); drag = null; changed(); down = null; return; }
  if (!down || tcWasDragging || e.button === 2) { down = null; return; }   // il tasto destro sposta la vista o apre il menu, non seleziona
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 7) return;
  setRay(e); onTap(e);
});
/* selezione a riquadro: prende ogni corpo che il riquadro tocca, anche solo in parte */
function marqueeSelect(m) {
  const R = canvas.getBoundingClientRect(), x0 = Math.min(m.x0, m.x1) - R.left, x1 = Math.max(m.x0, m.x1) - R.left, y0 = Math.min(m.y0, m.y1) - R.top, y1 = Math.max(m.y0, m.y1) - R.top;
  const W = R.width, H = R.height, v = V3();
  const px = (p, mw) => { v.copy(p).applyMatrix4(mw).project(camera); return v.z > 1 || v.z < -1 ? null : [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
  const inR = q => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
  const segHits = (a, b) => {   // il segmento ab attraversa il riquadro? (Liang–Barsky)
    let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (p === 0) { if (q < 0) return false; continue; }
      const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return true;
  };
  const inTri = (q, a, b, c) => { const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]); const d1 = s(q, a, b), d2 = s(q, b, c), d3 = s(q, c, a); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
  const corner = [x0, y0];
  const hits = [];
  for (const n of S.nodes) {
    const mesh = meshById[n.id]; if (!mesh || n.cut) continue; mesh.updateMatrixWorld(); const mw = mesh.matrixWorld, g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox; let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, behind = false;
    for (let i = 0; i < 8; i++) { const q = px(V3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z), mw); if (!q) { behind = true; continue; } bx0 = Math.min(bx0, q[0]); bx1 = Math.max(bx1, q[0]); by0 = Math.min(by0, q[1]); by1 = Math.max(by1, q[1]); }
    if (!behind && (bx1 < x0 || bx0 > x1 || by1 < y0 || by0 > y1)) continue;          // proiezione lontana dal riquadro
    if (!behind && bx0 >= x0 && bx1 <= x1 && by0 >= y0 && by1 <= y1) { hits.push(n.id); continue; }   // tutto dentro
    const pos = g.attributes.position, idx = g.index, T = idx ? idx.count / 3 : pos.count / 3, P = new THREE.Vector3();
    const at = k => { const i = idx ? idx.getX(k) : k; return px(P.fromBufferAttribute(pos, i), mw); };
    for (let t = 0; t < T; t++) {
      const a = at(3 * t), b = at(3 * t + 1), c = at(3 * t + 2); if (!a || !b || !c) continue;
      if (inR(a) || inR(b) || inR(c) || segHits(a, b) || segHits(b, c) || segHits(c, a) || inTri(corner, a, b, c)) { hits.push(n.id); break; }
    }
  }
  const ids = m.add ? [...new Set([...selIds(), ...hits])] : hits;
  if (S.tool === 'area') setTool(S.areaBack || 'select');
  setMulti(ids); changed(); if (ids.length) openInsp();
  toast(ids.length ? `${ids.length} ${ids.length === 1 ? 'oggetto selezionato' : 'oggetti selezionati'}` + (ids.length > 1 && m.mouse ? ' · Maiusc+clic per aggiungere o togliere' : '') : 'Nessun oggetto nel riquadro');
}
/* menu del tasto destro: clic destro senza trascinare (trascinando col destro si sposta la vista) */
let rcDown = null;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => { closeCtx(); if (e.button === 2) rcDown = { x: e.clientX, y: e.clientY }; }, true);
canvas.addEventListener('pointerup', e => { if (e.button !== 2 || !rcDown) return; const d = Math.hypot(e.clientX - rcDown.x, e.clientY - rcDown.y); rcDown = null; if (d < 6) openCtx(e); }, true);
function insAct(a) { renderInspector(); const b = document.createElement('button'); b.dataset.act = a; b.hidden = true; $('#insp').appendChild(b); b.click(); b.remove(); }
function closeCtx() { const m = $('#ctxMenu'); if (m && !m.hidden) { m.hidden = true; m.innerHTML = ''; } }
function openCtx(e) {
  if (S.preview || S.cut || S.wallEdit) return;
  setRay(e); const items = [];   // [testo, funzione, {tip, red, on, row}] oppure '-' (separatore) o {h: titolo}
  const add = (t, run, o = {}) => items.push({ t, run, ...o });
  if (S.tool === 'sketch') {
    if (SKD.need || SKD.pick) {
      items.push({ h: 'Dove disegnare' });
      add('Piano di stampa (XY)', () => skChoose(GROUND, null)); add('Piano frontale (XZ)', () => skChoose(BASE_PLANES.xz, null)); add('Piano laterale (YZ)', () => skChoose(BASE_PLANES.yz, null));
      items.push('-'); add('Esci dallo schizzo', () => setTool('select'));
    } else {
      const ph = skHit(e), sg = !ph && SKD.pts.length > 1 ? skNearSeg(e) : null;
      if (ph && ph.what === 'p') { const i = ph.i, q = SKD.pts[i], cv = !!(q.a || q.i || q.o);
        items.push({ h: 'Punto ' + (i + 1) });
        add(cv ? 'Rendi spigolo vivo' : 'Rendi curvo', () => skSetSmooth(i, !cv));
        if (!cv && SKD.pts.length > 2 && (SKD.closed || (i > 0 && i < SKD.pts.length - 1))) { add('Raccorda ' + fmt(skOpt.fr ?? 2) + ' mm', () => skCorner(i, skOpt.fr ?? 2)); add('Smussa ' + fmt(skOpt.fr ?? 2) + ' mm', () => skCorner(i, skOpt.fr ?? 2, true)); }
        add('Elimina punto', () => skDeletePoint(i), { red: true }); items.push('-');
      } else if (sg) { const i = sg.i, cv = skSegCurved(i); SKD.seg = i; SKD.segT = sg.t; SKD.sel = -1; skChanged();
        items.push({ h: 'Lato ' + (i + 1) + '–' + ((i + 1) % SKD.pts.length + 1) });
        add(cv ? 'Raddrizza' : 'Curva', () => skSegToggle(i)); add('Dividi a metà', () => { skInsert(i, 0.5); skChanged(); }); add('Aggiungi un punto qui', () => { skInsert(i, sg.t); skChanged(); }); items.push('-');
      }
      if (!SKD.closed && SKD.pts.length > 2) add('Chiudi il contorno', () => { skPush(); SKD.closed = true; SKD.sel = -1; skChanged(); });
      if (!SKD.closed && SKD.pts.length) add('Termina il tratto (Esc)', () => { skPush(); skNewLoop(); skChanged(); });
      { const q = skPlanePt(e), L = q && skShapeHit(e, q); if (L && !SKD.ms.includes(L.pts)) { SKD.ms = [L.pts]; skChanged(); } }
      const nsel = skMsel().length;
      if (nsel) { items.push({ h: nsel > 1 ? nsel + ' forme scelte' : 'Forma scelta' }); add('Copia (Ctrl+C)', () => skCopy(false)); add('Taglia (Ctrl+X)', () => skCopy(true)); add('Duplica (Ctrl+D)', skDup);
        if (nsel > 1) { add('Unisci le forme', () => skBool('union')); add('Sottrai (la prima scelta viene tagliata)', () => skBool('sub')); add('Interseca', () => skBool('isect')); }
        add('Elimina (Canc)', () => skDelSel()); items.push('-'); }
      if (skClip) add('Incolla (Ctrl+V)', skPaste);
      if (!nsel && skLoopsAll().length) add('Seleziona tutte le forme (Ctrl+A)', skSelAll);
      add('Annulla (Ctrl+Z)', skUndo, { dis: !SKD.hist.length });
      if (SKD.pts.length > 1) { add('Specchia il contorno ↔', () => skLoopAct('mx')); add('Ruota il contorno 90°', () => skLoopAct('rot')); }
      items.push('-');
      if (!SKD.edit) add('Cambia faccia…', () => { SKD.pick = true; skPickKey = ''; skChanged(); toast('Clic sulla faccia piana su cui disegnare'); });
      add(SKD.edit ? 'Aggiorna solido' : 'Crea solido 3D (Invio)', finishSketch, { pri: true, dis: !skItems().length });
      add('Esci dallo schizzo…', () => setTool('select'));
    }
  } else {
    const h = bodyHits()[0], n = h && node(h.object.userData.id);
    if (n) {
      if (!selIds().includes(n.id)) { clearSel(); S.sel = n.id; changed(); }
      const fid = faceFromHit(n, h), many = selIds().length > 1, ns = selIds().map(node).filter(Boolean), role = new Set(ns.map(roleOf)).size === 1 ? roleOf(ns[0]) : null;
      items.push({ h: many ? ns.length + ' oggetti' : n.name });
      items.push({ row: [['Unisci', 'solid'], ['Foro', 'hole'], ['Interseca', 'isx']].map(([t, r]) => ({ t, on: role === r, col: r === 'hole' ? '#e5484d' : r === 'isx' ? '#8b5cf6' : '', run: () => setRole(r) })) });
      add('Duplica (Ctrl+D)', duplicateSel);
      add('Sposta', () => setTool('move')); add('Ruota', () => setTool('rotate')); add('Ridimensiona', () => setTool('scale'));
      if (!many && PLANAR(fid)) add('Disegna su questa faccia', () => { S.sel = n.id; S.face = fid; S.level = 'face'; S.edges = []; setTool('sketch'); });
      if (!many) add('Sposta su un\'altra faccia…', () => insAct('mate'));
      add('Appoggia sul piano', layOnBed);
      if (!many) add('Dividi…', splitSel);
      if (!many) add('Svuota (' + SHELL_OPEN[shellOpt().open].toLowerCase() + ', ' + fmt(shellOpt().t) + ' mm)', shellSel);
      items.push('-');
      if (!many) add('Aggiungi al pezzo…', () => insAct('join'));
      if (ns.some(x => x.g)) add('Separa dal pezzo', unjoinSel);
      add('Nascondi (Maiusc+H)', hideSel);
      add('Centra la vista qui', () => { orbit.target.copy(h.point); orbit.update(); invalidate(); });
      items.push('-');
      add('Elimina (Canc)', deleteSel, { red: true });
    } else {
      items.push({ h: 'Vista e modello' });
      add('Annulla (Ctrl+Z)', () => $('#bUndo').click(), { dis: $('#bUndo').disabled }); add('Ripeti (Ctrl+Y)', () => $('#bRedo').click(), { dis: $('#bRedo').disabled });
      items.push('-');
      add('Seleziona tutto (Ctrl+A)', selectAll, { dis: !S.nodes.length });
      if (S.nodes.some(x => x.hid)) add('Mostra tutti gli oggetti', showAll);
      if (S.sel || S.msel.length) add('Deseleziona', () => { clearSel(); changed(); });
      add('Nuovo schizzo', () => { clearSel(); setTool('sketch'); });
      items.push({ row: [['Cubo', 'box'], ['Cilindro', 'cylinder'], ['Sfera', 'sphere']].map(([t, k]) => ({ t, run: () => addBody(k) })) });
      items.push('-');
      add((S.struct ? '✓ ' : '') + 'Struttura (fori e tagli)', toggleStruct); add((S.xray ? '✓ ' : '') + 'Trasparenza', toggleXray);
      add('Inquadra tutto', () => setView('fit')); add('Vista isometrica', () => setView('iso')); add('Vista dall\'alto', () => setView('top'));
    }
  }
  const m = $('#ctxMenu'); m.innerHTML = ''; const fns = [];
  const btn = (it, cls = '') => { const i = fns.push(it.run) - 1; return `<button data-ci="${i}" class="${cls}${it.red ? ' red' : ''}${it.pri ? ' pri' : ''}${it.on ? ' on' : ''}" ${it.dis ? 'disabled' : ''} style="${it.on && it.col ? 'background:' + it.col + ';color:#fff' : ''}">${esc(it.t)}</button>`; };
  m.innerHTML = items.map(it => it === '-' ? '<hr>' : it.h ? `<div class="ch">${esc(it.h)}</div>` : it.row ? `<div class="cr">${it.row.map(x => btn(x)).join('')}</div>` : btn(it)).join('');
  m.onclick = ev => { const b = ev.target.closest('[data-ci]'); if (!b || b.disabled) return; const f = fns[+b.dataset.ci]; closeCtx(); f && f(); };
  m.hidden = false; const W = innerWidth, H = innerHeight, r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(e.clientX, W - r.width - 4)) + 'px'; m.style.top = Math.max(4, Math.min(e.clientY, H - r.height - 4)) + 'px';
  m.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
}
addEventListener('pointerdown', e => { if (!e.target.closest('#ctxMenu') && e.target !== canvas) closeCtx(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#ctxMenu').hidden) { e.stopPropagation(); e.preventDefault(); closeCtx(); } }, true);
addEventListener('wheel', closeCtx, { passive: true });

let lastTap = null;
function onTap(e) {
  if (S.tool === 'sketch') { sketchTap(e); return; }
  const hits = S.preview ? ray.intersectObjects(resultGroup.children, false) : bodyHits();
  if (S.tool === 'measure') { const p = hits[0]?.point || groundPoint(); if (!p) return; if (S.measure.length >= 2) S.measure = []; S.measure.push(p.clone()); drawMeasure(); return; }
  if (S.preview) { toast('Esci dall\'anteprima di stampa per modificare (tasto P o menu)'); return; }
  if (!e.altKey) S.listKeep = false;   // un clic nella scena torna al pannello della selezione (Alt+clic aggiunge e lascia aperto l'elenco)
  if (S.cut) {   // clic sul pezzo: il taglio va in quel punto
    const ms = cutSet() || [], hh = hits.find(x => ms.some(m => m.id === x.object.userData.id)), R = hh && cutRange();
    if (R) setCutAt(Math.round((hh.point.getComponent(R.i) - R.c) * 10) / 10); return;
  }
  if (S.loft) { loftTap(hits); return; }
  // raggi X: cliccando di nuovo nello stesso punto si passa all'oggetto/faccia successivo lungo il raggio
  const bh = hits.filter(x => x.object.userData.id); let h = bh[0], cyc = null;
  if (S.xray && bh.length > 1 && lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 6 && Date.now() - lastTap.t < 4000) {
    const k = (lastTap.k + 1) % bh.length; h = bh[k]; cyc = lastTap; lastTap = { x: e.clientX, y: e.clientY, k, t: Date.now() };
    toast(`Livello ${k + 1} di ${bh.length}: «${node(h.object.userData.id)?.name}»`, 1600);
  } else lastTap = { x: e.clientX, y: e.clientY, k: 0, t: Date.now() };
  if (S.mode) {
    if (!h) return; const src = node(S.mode.id), tgt = node(h.object.userData.id); if (!src || !tgt) { endMode(); return; }
    if (groupOf(src).includes(tgt)) { toast('Scegli un oggetto diverso (o separalo prima dal pezzo)'); return; }
    if (S.mode.kind === 'mate') { const fb = faceFromHit(tgt, h); const join = $('#mbJoin').checked; const m = S.mode; endMode(); doMate(src, m.fid, tgt, fb, join); }
    else { endMode(); commit(() => { joinInto(groupOf(src), tgt); S.level = 'part'; S.face = null; S.edges = []; }); toast('Aggiunto al pezzo: ora si muovono insieme'); }
    return;
  }
  const ctrl0 = e.ctrlKey || e.metaKey, hid0 = h?.object.userData.id, cur0 = selIds();
  /* più corpi: Alt+clic o Maiusc+clic aggiungono/tolgono; Ctrl+clic su un corpo diverso da quelli scelti (con corpi, non facce, scelti) lo aggiunge.
     Ctrl+clic sullo stesso corpo, o senza niente di scelto, resta la scelta della faccia; Maiusc con uno spigolo scelto aggiunge spigoli */
  const addBody = h && !cyc && (e.altKey || (e.shiftKey && !ctrl0 && S.level !== 'edge') ||
    (ctrl0 && !e.shiftKey && cur0.length && !cur0.includes(hid0) && !selMoveSet().some(x => x.id === hid0) && !S.face && S.level !== 'edge' && S.filt !== 'face'));
  if (addBody && !e.altKey && cur0.length === 1 && !store.get('f3msel', false)) { store.set('f3msel', true); setTimeout(() => toast('Più oggetti: Maiusc+clic (o Ctrl+clic su un altro oggetto) aggiunge o toglie · Ctrl+clic su un oggetto già scelto sceglie la faccia', 5500), 0); }
  if (e.altKey || addBody) {                                          // aggiunge o toglie dalla selezione multipla
    if (!h) return; const id = h.object.userData.id, cur = selIds();
    setMulti(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); clearHover(); changed(); openInsp(); return;
  }
  const mouse = e.pointerType === 'mouse', ctrl = e.ctrlKey || e.metaKey, add = ctrl || e.shiftKey;
  if (isMulti() && h && (ctrl || S.filt === 'face') && selMoveSet().some(x => x.id === h.object.userData.id)) {   // più oggetti scelti + Ctrl+clic su una faccia: la stessa faccia su tutti
    const n = node(h.object.userData.id), fid = faceFromHit(n, h), ids = S.msel.includes(n.id) ? S.msel.slice() : [...S.msel, n.id];
    selectFacesOf(ids, n, fid); clearHover(); changed(); openInsp(); return;
  }
  if (isMulti()) clearSel();
  // spigoli: col mouse quando sono illuminati sotto il puntatore, col dito con il filtro «Spigoli»
  if (S.filt !== 'face' && !cyc) {
    const thr = mouse ? (S.filt === 'edge' ? 20 : 9) : (S.filt === 'edge' ? 34 : 0);
    const pe = thr ? pickEdge(e, h) : null;
    if (pe && pe.d < thr) {
      const n = node(pe.id);
      if ((add || S.filt === 'edge') && S.sel === n.id && S.level === 'edge') { S.edges = S.edges.includes(pe.eid) ? S.edges.filter(x => x !== pe.eid) : [...S.edges, pe.eid]; if (!S.edges.length) S.level = 'body'; }
      else { if (S.sel !== n.id) S.lastFace = null; S.sel = n.id; S.edges = [pe.eid]; S.face = null; S.level = 'edge'; }
      clearHover(); changed(); openInsp(); return;
    }
    if (S.filt === 'edge') { if (!h) { clearSel(); changed(); } else toast(mouse ? 'Punta uno spigolo: si illumina quando è selezionabile' : 'Tocca più vicino a uno spigolo'); return; }
  }
  if (!h) { if (S.sel) { clearSel(); changed(); } return; }
  const n = node(h.object.userData.id); const fid = faceFromHit(n, h); const same = S.sel === n.id;
  if (ctrl && S.level === 'face' && S.face && S.face !== 'sides' && (isMultiFace() || !(same && S.face === fid))) {   // Ctrl+clic con una faccia già scelta: aggiunge o toglie
    let list = S.fsel.length ? S.fsel.slice() : [{ id: S.sel, fid: S.face }];
    if (cyc?.added) list = list.filter(f => !(f.id === cyc.added.id && f.fid === cyc.added.fid));   // raggi X: la faccia più in profondità prende il posto di quella sopra
    const k = list.findIndex(f => f.id === n.id && f.fid === fid);
    if (k >= 0 && !cyc) { list.splice(k, 1); const last = list[list.length - 1]; S.fsel = list.length > 1 ? list : []; S.sel = last.id; S.face = last.fid; S.edges = []; changed(); openInsp(); return; }
    if (k < 0) list.push({ id: n.id, fid }); lastTap.added = k < 0 ? { id: n.id, fid } : null;
    S.fsel = list.length > 1 ? list : []; S.face = fid; S.level = 'face'; S.lastFace = fid;
    if (S.fsel.length === 2 && !cyc) toast('Più facce: Ctrl+clic aggiunge o toglie una faccia', 2200);
  } else if (ctrl || S.filt === 'face') {                            // Ctrl+clic: faccia (di nuovo sulla stessa: facce laterali)
    S.fsel = [];
    if (same && S.level === 'face' && S.face === fid && hasGroupSel(n, fid) && !cyc) { S.face = 'sides'; S.level = 'group'; }
    else { S.face = fid; S.level = 'face'; S.lastFace = fid; lastTap.added = { id: n.id, fid }; }
  } else if (mouse) {                                                 // clic: corpo (di nuovo: pezzo unito)
    S.level = same && S.level === 'body' && n.g ? 'part' : 'body'; S.face = null; S.lastFace = fid;
  } else {                                                            // dito: corpo → faccia → facce laterali → corpo
    if (!same) { S.face = null; S.level = 'body'; S.lastFace = fid; }
    else if (S.level === 'body' || S.level === 'part' || S.level === 'edge') { S.face = fid; S.level = 'face'; S.lastFace = fid; }
    else if (S.level === 'face' && S.face === fid && hasGroupSel(n, fid)) { S.face = 'sides'; S.level = 'group'; }
    else if (S.level === 'face' && S.face !== fid) { S.face = fid; S.lastFace = fid; }
    else { S.face = null; S.level = n.g ? 'part' : 'body'; }
  }
  S.sel = n.id; S.edges = []; changed(); openInsp();
}
function openInsp() { if (narrow.matches) $('#insp').classList.remove('min'); }

/* ============ viste ============ */
function setView(v) {
  const b = modelBox(true); const c = b.isEmpty() ? V3(0, 0, 10) : b.getCenter(V3());
  const r = b.isEmpty() ? 60 : Math.max(30, b.getSize(V3()).length() * 0.9);
  const d = r / Math.tan(camera.fov * D2R / 2) * (camera.aspect < 1 ? 1.5 : 1);
  const dir = { iso: [0.55, -0.75, 0.55], top: [0, -0.001, 1], front: [0, -1, 0.02], right: [1, 0, 0.02], fit: camera.position.clone().sub(orbit.target).normalize().toArray() }[v];
  orbit.target.copy(c); camera.position.copy(c).add(V3(...dir).normalize().multiplyScalar(d)); orbit.update();
  if (S.edges.length) updateGizmos();
}
document.querySelector('.views').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });

/* ============ etichette + loop ============ */
function drawLabels() {
  const box = $('#lbls'); let html = '';
  for (const k in labels) { const L = labels[k]; if (!L) continue; const q = toPx(L.at); if (q.z > 1) continue; html += `<div class="lbl" style="left:${q.x}px;top:${q.y}px">${esc(L.text)}</div>`; }
  if (box.innerHTML !== html) box.innerHTML = html;
}
/* ============ quote cliccabili: etichette con le misure (schizzo e oggetto/faccia scelti), clic = scrivi il valore ============ */
var skDims = []; let dim3 = { key: '', list: [] }, dimEdit = null;
const dimEls = new Map();
S.showDims = store.get('f3dims', true);
function dims3Key() {
  const n = node(S.sel); if (!n || S.tool === 'sketch' || S.tool === 'measure' || S.preview || S.cut || S.wallEdit || drag || tc.dragging || isMultiFace() || S.level === 'edge') return '';
  const ms = S.face ? [n] : scaleSet();
  return JSON.stringify([S.sel, S.face, S.level, S.msel, S.tool, ms.map(x => [x.p, x.pos, x.rot, x.tap, x.pts, x.type, x.hid, x.mid])]);
}
function dims3d() {
  const n = node(S.sel); if (!n || n.hid) return [];
  const out = [], M = matOf(n), Wl = v => v.clone().applyMatrix4(M), cam = camera.position;
  if (S.face) {
    const fid = S.face; let fi; try { fi = faceInfo(n, fid); } catch (e) { return []; }
    const c = fi.c, nl = fi.n.clone().normalize(), top = fid === 'top' || fid === 'bot';
    const tg = top ? V3(1, 0, 0) : V3(0, 0, 1).cross(nl).normalize(), up = top ? V3(0, 1, 0) : V3(0, 0, 1);
    if (tg.lengthSq() < 0.5) tg.set(1, 0, 0);
    const off = Math.max(1.5, camDist() * 0.02), round = /^(side|surf|inner)$/.test(fid);
    if (canDeform(n, fid)) {
      const di = deformInfo(n, fid), apply = v => { let f = null; commit(() => { f = deformFace(n, fid, v); S.face = f; S.edges = []; if (!f) S.level = 'body'; }); };
      if (di.round) out.push({ key: 'fa', at: Wl(c.clone().addScaledVector(top ? up : tg, -(di.a / 2 + off))), text: `⌀ ${fmt(di.a)}`, val: r2(di.a), tip: 'Diametro della faccia: clic per scriverlo', set: v => apply({ ...di, a: v }) });
      else {
        const b = di.b ?? fi.b;
        out.push({ key: 'fa', at: Wl(c.clone().addScaledVector(up, -(b / 2 + off))), text: fmt(di.a), val: r2(di.a), tip: 'Larghezza della faccia: clic per scriverla', set: v => apply({ ...di, a: v }) });
        out.push({ key: 'fb', at: Wl(c.clone().addScaledVector(tg, di.a / 2 + off)), text: fmt(b), val: r2(b), tip: (top ? 'Profondità' : 'Altezza') + ' della faccia: clic per scriverla', set: v => apply({ ...di, b: v }) });
      }
    } else if (fi.a > 0 && !round && !fi.cyl && fi.label !== 'Faccia curva') out.push({ key: 'fs', at: Wl(c), cls: 'ro', text: `${fmt(fi.a)} × ${fmt(fi.b)}`, tip: fi.group ? 'Perimetro × altezza delle pareti' : 'Misure della faccia' });
    if (fi.cyl && canPush(n, fid)) { const cy = fi.cyl; out.push({ key: 'ft', at: Wl(c.clone().addScaledVector(nl, off)), cls: 'thk', text: '⌀ ' + fmt(2 * cy.r), val: r2(2 * cy.r), tip: (cy.inner ? 'Diametro del foro' : 'Diametro') + ': clic per scriverlo', set: v => { if (!(v > 0.3)) return; const d = (v / 2 - cy.r) * (cy.inner ? -1 : 1); commit(() => pushPull(n, fid, d)); } }); return out; }
    if (fi.t > 0 && !fi.group && canPush(n, fid) && faceIds(n).includes(fid)) {
      const rad = fid === 'side' || fid === 'surf', lab = rad ? 'R ' : fid === 'inner' ? 'parete ' : top ? '↕ ' : '⟂ ';
      out.push({ key: 'ft', at: Wl(rad || fid === 'inner' ? c.clone().addScaledVector(nl, off) : c.clone().addScaledVector(nl, -fi.t / 2)), cls: 'thk', text: lab + fmt(fi.t), val: r2(fi.t),
        tip: rad ? 'Raggio: clic per scriverlo' : fid === 'inner' ? 'Spessore della parete: clic per scriverlo' : 'Distanza dalla faccia opposta: clic per scriverla (sposta questa faccia)',
        set: v => { const d = fid === 'inner' ? fi.t - v : v - fi.t; if (Math.abs(d) < 1e-4) return; commit(() => { pushPull(n, fid, d); if (!faceIds(n).includes(S.face) && S.face !== 'sides') S.face = null; }); } });
    }
    return out;
  }
  const ms = scaleSet(); if (!ms.length) return out;
  const b = scaleBox(ms); if (b.isEmpty()) return out;
  const sz = boxSize(b), off = Math.max(2, camDist() * 0.025);
  const xe = cam.x > (b.min.x + b.max.x) / 2 ? b.max.x : b.min.x, ye = cam.y > (b.min.y + b.max.y) / 2 ? b.max.y : b.min.y;
  const one = ms.length === 1 && !manyBodies() ? ms[0] : null, flat = one && Math.abs(one.rot[0]) < 0.01 && Math.abs(one.rot[1]) < 0.01;
  const roundT = one && (one.type === 'sphere' || flat && ['cylinder', 'cone', 'tube', 'torus'].includes(one.type));
  const set = (ax, v) => { const f = [1, 1, 1]; if (!(v > 0.05) || sz[ax] < 1e-6) return; const k = v / sz[ax]; if (roundT && ax < 2) { f[0] = f[1] = k; if (one.type === 'sphere') f[2] = k; } else f[ax] = k; resizeSel(f); };
  const c = b.getCenter(V3()), sy = ye === b.max.y ? 1 : -1, sx = xe === b.max.x ? 1 : -1;
  if (roundT) out.push({ key: 'bd', cls: 'x', at: V3(c.x, ye + sy * off, b.min.z), text: `⌀ ${fmt(sz[0])}`, val: r2(sz[0]), tip: 'Diametro: clic per scriverlo', set: v => set(0, v) });
  else {
    out.push({ key: 'bx', cls: 'x', at: V3(c.x, ye + sy * off, b.min.z), text: `X ${fmt(sz[0])}`, val: r2(sz[0]), tip: 'Larghezza (X): clic per scriverla', set: v => set(0, v) });
    out.push({ key: 'by', cls: 'y', at: V3(xe + sx * off, c.y, b.min.z), text: `Y ${fmt(sz[1])}`, val: r2(sz[1]), tip: 'Profondità (Y): clic per scriverla', set: v => set(1, v) });
  }
  if (!(one?.type === 'sphere')) out.push({ key: 'bz', cls: 'z', at: V3(xe + sx * off * 0.6, ye + sy * off * 0.6, c.z), text: `Z ${fmt(sz[2])}`, val: r2(sz[2]), tip: 'Altezza (Z): clic per scriverla', set: v => set(2, v) });
  return out;
}
function dimsNow() {
  if (!S.showDims) return [];
  if (S.tool === 'sketch') return skDims;
  const key = dims3Key(); if (key !== dim3.key) { dim3.key = key; dim3.list = key ? dims3d() : []; }
  return dim3.list;
}
function drawDims() {
  const box = $('#dims'), seen = new Set();
  for (const d of dimsNow()) {
    const q = toPx(d.at); if (q.z > 1 || q.x < -40 || q.y < -40 || q.x > canvas.clientWidth + 40 || q.y > canvas.clientHeight + 40) continue;
    seen.add(d.key);
    let el = dimEls.get(d.key);
    if (!el) { el = document.createElement('div'); el.dataset.dk = d.key; box.appendChild(el); dimEls.set(d.key, el); }
    el.dim = d;
    if (dimEdit !== d.key) {
      const cls = 'dim' + (d.cls ? ' ' + d.cls : '') + (d.set ? '' : ' ro');
      if (el.className !== cls) el.className = cls;
      if (el.textContent !== d.text) el.textContent = d.text;
      if (el.title !== (d.tip || '')) el.title = d.tip || '';
    }
    el.style.left = q.x + 'px'; el.style.top = q.y + 'px';
  }
  for (const [k, el] of dimEls) if (!seen.has(k)) { if (dimEdit === k) dimEdit = null; el.remove(); dimEls.delete(k); }
}
function dimOpen(el) {
  const d = el.dim; if (!d?.set || dimEdit === d.key) return;
  if (dimEdit) dimEls.get(dimEdit)?.querySelector('input')?.blur();
  dimEdit = d.key; el.className = 'dim edit' + (d.cls ? ' ' + d.cls : '');
  el.innerHTML = `<input type="number" inputmode="decimal" step="any" value="${d.val}"><span>${/°/.test(d.text) ? '°' : 'mm'}</span>`;
  const inp = el.querySelector('input'); let done = false;
  const close = ok => {
    if (done) return; done = true; const v = parseFloat(inp.value);
    dimEdit = null; el.textContent = ''; el.className = '';   // si ridisegna al prossimo fotogramma
    if (ok && Number.isFinite(v) && Math.abs(v - d.val) > 1e-6) d.set(v);
    dim3.key = ''; invalidate();
  };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); close(false); } });
  inp.addEventListener('blur', () => close(true));
  inp.focus(); inp.select();
}
$('#dims').addEventListener('pointerdown', e => { const el = e.target.closest('.dim'); if (!el || e.target.tagName === 'INPUT') return; e.stopPropagation(); e.preventDefault(); dimOpen(el); });
function toggleDims() { S.showDims = !S.showDims; store.set('f3dims', S.showDims); syncDimsBtn(); dim3.key = ''; if (S.tool === 'sketch') drawSketch(); invalidate(); toast(S.showDims ? 'Quote visibili: clic su una misura per cambiarla' : 'Quote nascoste'); }
function syncDimsBtn() { $('#bDims')?.classList.toggle('on', S.showDims); $('#skDims')?.classList.toggle('on', S.showDims); }
$('#bDims').onclick = toggleDims; $('#skDims').onclick = toggleDims; syncDimsBtn();
function resize() { const w = vp.clientWidth, h = vp.clientHeight; renderer.setSize(w, h, false); skKeepMat.resolution.set(w, h); skSelMat.resolution.set(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); invalidate(); }
new ResizeObserver(resize).observe(vp); resize();
function loop() {
  requestAnimationFrame(loop); orbit.update();   // con lo smorzamento emette 'change' finché la vista si assesta
  if (!dirty) return; dirty = false;
  if (arrow.visible) { arrow.scale.setScalar(camera.position.distanceTo(arrowState.c) * 0.07); arrow.position.copy(arrowState.c); arrow.quaternion.setFromUnitVectors(V3(0, 1, 0), arrowState.n); }
  drawLabels(); drawDims(); renderer.render(scene, camera);
}
loop();
orbit.addEventListener('end', () => { if (S.edges.length) updateGizmos(); });

/* rotellina sopra gli spigoli selezionati: regola raccordo / smusso */
const edgeKind = n => { const k = S.edges.map(id => n.mods?.[id]?.k).find(Boolean); return k || store.get('f3ek', 'f'); };
let wheelAcc = 0, wheelSnap = null, wheelT = 0;
canvas.addEventListener('wheel', e => {
  const n = node(S.sel); if (!n || S.preview || S.level !== 'edge' || !S.edges.length) return;
  const pe = pickEdge(e, null, n.id, S.edges); if (!pe || pe.d > 90) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!wheelSnap) wheelSnap = snapshot();
  wheelAcc += -e.deltaY * (e.deltaMode === 1 ? 33 : 1);
  const steps = Math.trunc(wheelAcc / 50); if (!steps) return; wheelAcc -= steps * 50;
  const kind = edgeKind(n), cur = Math.max(0, ...S.edges.map(id => n.mods?.[id]?.r || 0));
  const st = cur < 2 ? 0.25 : 0.5; const r = r2(Math.max(0, cur + steps * st));
  applyEdgeMods(n, S.edges, r > 0 ? kind : null, r); sync(); renderStats();
  invalidate(); labels.drag = { at: pe.wp, text: r > 0 ? `${kind === 'f' ? 'Raccordo' : 'Smusso'} ${fmt(r)} mm · tasto C per cambiare` : 'Spigolo vivo' };
  clearTimeout(wheelT); wheelT = setTimeout(() => { if (wheelSnap) pushUndo(wheelSnap); wheelSnap = null; labels.drag = null; changed(); }, 800);
}, { capture: true, passive: false });
function toggleEdgeKind() {
  const n = node(S.sel); if (!n || S.level !== 'edge' || !S.edges.length) return false;
  const k = edgeKind(n) === 'f' ? 'c' : 'f'; store.set('f3ek', k);
  const has = S.edges.filter(id => n.mods?.[id]); if (has.length) commit(() => has.forEach(id => n.mods[id] = { k, r: n.mods[id].r }));
  toast(k === 'f' ? 'Raccordo (arrotondato)' : 'Smusso (a 45°)'); return true;
}

/* ============ undo / anteprima / tastiera ============ */
$('#bUndo').onclick = () => { if (!S.undo.length) return; S.redo.push(snapshot()); restore(S.undo.pop()); };
$('#bRedo').onclick = () => { if (!S.redo.length) return; S.undo.push(snapshot()); restore(S.redo.pop()); };
function syncPreviewBtn() { $('#bPrev').classList.toggle('on', S.preview); }
function toggleStruct() {
  S.struct = !S.struct; store.set('f3struct', S.struct); $('#bStruct').classList.toggle('on', S.struct);
  if (S.preview) { S.preview = false; syncPreviewBtn(); $('#prevbar').classList.remove('on'); }
  changed(); toast(S.struct ? 'Struttura: corpi originali, fori e tagli visibili in trasparenza' : 'Vista del pezzo finito: tagli e fori già applicati', 2200);
}
$('#bStruct').onclick = toggleStruct; $('#bStruct').classList.toggle('on', S.struct);
$('#bPrev').onclick = () => { closeModals(); S.preview = !S.preview; syncPreviewBtn(); if (!S.preview) $('#prevbar').classList.remove('on'); if (S.preview) { S.face = null; S.edges = []; endMode(); if (S.tool !== 'select' && S.tool !== 'measure') setTool('select'); } changed(); toast(S.preview ? 'Anteprima: risultato finale con i fori sottratti' : 'Modifica'); };
/* ============ tasti rapidi configurabili ============
   KEYS.map = { azione: [tasto principale, tasto alternativo] }, tasti come «Ctrl+Shift+D», «ArrowLeft», «Numpad7». */
const KEYLAB = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Canc', Backspace: '⌫', PageUp: 'PagSu', PageDown: 'PagGiù', Enter: 'Invio', Space: 'Spazio', Home: 'Inizio', End: 'Fine', Insert: 'Ins', NumpadAdd: 'Tn +', NumpadSubtract: 'Tn −', NumpadDecimal: 'Tn ,', NumpadEnter: 'Tn Invio', NumpadMultiply: 'Tn *', NumpadDivide: 'Tn /' };
const keyLabel = s => s ? s.split('+').map(p => KEYLAB[p] || p.replace(/^Numpad(\d)$/, 'Tn $1')).join('+') : '—';
function keyName(e) {
  let k = e.code?.startsWith('Numpad') ? e.code : /^Digit\d$/.test(e.code || '') ? e.code.slice(5) : e.key;   // cifre per posizione: Maiusc+1 resta «Shift+1» su ogni tastiera
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(k)) return null;
  if (k === ' ') k = 'Space'; if (k.length === 1) k = k.toUpperCase();
  const shiftable = /^[A-Z0-9]$/.test(k) || k.length > 1;   // per i simboli (?, +…) Maiusc fa già parte del carattere
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && shiftable ? 'Shift+' : '') + k;
}
const ADD = t => () => { if (S.tool !== 'select') { setTool('select'); if (S.tool !== 'select') return; } addBody(t); };
const ACTIONS = [
  ['Strumenti', [['select', 'Seleziona', () => setTool('select')], ['move', 'Sposta (gizmo)', () => setTool('move')], ['rotate', 'Ruota (gizmo)', () => setTool('rotate')], ['scale', 'Ridimensiona (gizmo)', () => setTool(S.tool === 'scale' ? 'select' : 'scale')], ['area', 'Selezione a riquadro', () => setTool(S.tool === 'area' ? 'select' : 'area')],
    ['sketch', 'Schizzo', () => setTool(S.tool === 'sketch' ? 'select' : 'sketch')], ['measure', 'Misura', () => setTool(S.tool === 'measure' ? 'select' : 'measure')], ['preview', 'Anteprima di stampa', () => $('#bPrev').click()], ['struct', 'Struttura (fori e tagli)', toggleStruct], ['hide', 'Nascondi oggetto', hideSel], ['showall', 'Mostra tutti gli oggetti', showAll]]],
  ['Sposta la selezione (o il punto dello schizzo)', [['n-l', 'Sinistra', () => nudge('l')], ['n-r', 'Destra', () => nudge('r')], ['n-u', 'Avanti (su nella vista)', () => nudge('u')], ['n-d', 'Indietro (giù nella vista)', () => nudge('d')],
    ['n-zu', 'Su in Z', () => nudge('zu')], ['n-zd', 'Giù in Z', () => nudge('zd')], ['step+', 'Passo frecce ×10', () => setStep(S.step * 10, true)], ['step-', 'Passo frecce ÷10', () => setStep(S.step / 10, true)]]],
  ['Modifica', [['undo', 'Annulla', () => $('#bUndo').click()], ['redo', 'Ripeti', () => $('#bRedo').click()], ['dup', 'Duplica', duplicateSel], ['del', 'Elimina', deleteSel],
    ['all', 'Seleziona tutto', selectAll], ['hole', 'Foro sì/no', toggleHoleSel], ['bed', 'Porta sul piano', layOnBed], ['split', 'Dividi', splitSel], ['loft', 'Loft tra profili', () => startLoft()], ['shell', 'Svuota oggetto', () => shellSel()], ['separate', 'Separa (pezzo composto o STL)', separateSel], ['al-x', 'Allinea al centro in X', () => alignSel(0, 1)], ['al-y', 'Allinea al centro in Y', () => alignSel(1, 1)], ['al-z', 'Allinea in basso (Z)', () => alignSel(2, 0)], ['fix', 'Correggi imperfezioni', fixImperfections],
    ['edgeKind', 'Raccordo ↔ smusso (spigoli)', toggleEdgeKind], ['xray', 'Trasparenza (raggi X)', toggleXray], ['dims', 'Quote (misure cliccabili)', toggleDims], ['b-union', 'Booleana: unisci', () => boolOp('union')], ['b-isect', 'Booleana: interseca', () => boolOp('isect')], ['b-cut', 'Booleana: taglia (il primo scelto viene tagliato)', () => boolOp('cut')], ['bool', 'Menu booleane', openBoolPop], ['wall', 'Modifica pareti', openWall]]],
  ['Vista', [['fit', 'Inquadra tutto', () => setView('fit')], ['v-iso', 'Isometrica', () => setView('iso')], ['v-top', 'Dall\'alto', () => setView('top')], ['v-front', 'Frontale', () => setView('front')], ['v-right', 'Destra', () => setView('right')]]],
  ['Aggiungi', [['a-box', 'Parallelepipedo', ADD('box')], ['a-cylinder', 'Cilindro', ADD('cylinder')], ['a-tube', 'Tubo', ADD('tube')], ['a-sphere', 'Sfera', ADD('sphere')], ['a-cone', 'Cono', ADD('cone')], ['a-prism', 'Prisma', ADD('prism')], ['a-wedge', 'Cuneo', ADD('wedge')], ['a-torus', 'Toro', ADD('torus')]]],
  ['App', [['desk', 'Scrivania dei progetti', () => openDesk()], ['keys', 'Tasti rapidi', () => openKeys()], ['help', 'Guida', () => $('#bHelp').click()]]]
];
const ACT = Object.fromEntries(ACTIONS.flatMap(([, l]) => l.map(([id, label, run]) => [id, { label, run }])));
const COMMON = { all: ['Ctrl+A'], area: ['A'], 'n-l': ['ArrowLeft'], 'n-r': ['ArrowRight'], 'n-u': ['ArrowUp'], 'n-d': ['ArrowDown'], 'n-zu': ['PageUp', 'Shift+ArrowUp'], 'n-zd': ['PageDown', 'Shift+ArrowDown'],
  'step+': ['Shift+PageUp'], 'step-': ['Shift+PageDown'], undo: ['Ctrl+Z'], redo: ['Ctrl+Y', 'Ctrl+Shift+Z'], dup: ['Ctrl+D'], del: ['Delete', 'Backspace'], xray: ['Shift+X'], dims: ['Shift+Q'], struct: ['Shift+S'], hide: ['Shift+H'], showall: ['Alt+Shift+H'] };
const PRESETS = {
  predef: ['Predefinito (lettere iniziali)', { ...COMMON, select: ['V'], move: ['G'], rotate: ['R'], sketch: ['S'], measure: ['M'], preview: ['P'], hole: ['H'], bed: ['B'], split: ['X'], fix: ['I'], edgeKind: ['C'],
    fit: ['F'], 'v-iso': ['1'], 'v-top': ['2'], 'v-front': ['3'], 'v-right': ['4'], desk: ['D'], keys: ['K'], help: ['?'] }],
  left: ['Mano sinistra (tutto vicino a Q W E R)', { ...COMMON, select: ['Q'], move: ['W'], rotate: ['E'], sketch: ['R'], measure: ['T'], preview: ['Z'], hole: ['H'], bed: ['B'], split: ['X'], fix: ['G'], edgeKind: ['C'],
    fit: ['F'], 'v-iso': ['1'], 'v-top': ['2'], 'v-front': ['3'], 'v-right': ['4'], 'a-box': ['Shift+1'], 'a-cylinder': ['Shift+2'], 'a-tube': ['Shift+3'], 'a-sphere': ['Shift+4'], desk: ['Shift+D'], keys: ['K'], help: ['?'] }],
  numpad: ['Tastierino numerico per viste e spostamenti', { ...COMMON, 'n-l': ['Numpad4', 'ArrowLeft'], 'n-r': ['Numpad6', 'ArrowRight'], 'n-u': ['Numpad8', 'ArrowUp'], 'n-d': ['Numpad2', 'ArrowDown'], 'n-zu': ['NumpadAdd', 'PageUp'], 'n-zd': ['NumpadSubtract', 'PageDown'],
    select: ['V'], move: ['G'], rotate: ['R'], sketch: ['S'], measure: ['M'], preview: ['P'], hole: ['H'], bed: ['B'], split: ['X'], fix: ['I'], edgeKind: ['C'],
    fit: ['NumpadDecimal', 'F'], 'v-iso': ['Numpad5'], 'v-top': ['Numpad7'], 'v-front': ['Numpad1'], 'v-right': ['Numpad3'], desk: ['D'], keys: ['K'], help: ['?'] }]
};
const presetMap = id => Object.fromEntries(Object.keys(ACT).map(a => [a, [...(PRESETS[id][1][a] || [])]]));
const KEYS = (() => { const s = store.get('f3keys', null); return s && s.map ? { preset: s.preset, map: { ...presetMap('predef'), ...s.map } } : { preset: 'predef', map: presetMap('predef') }; })();
const saveKeys = () => store.set('f3keys', KEYS);
const keyAct = name => name && Object.keys(KEYS.map).find(a => KEYS.map[a].includes(name));

/* passo delle frecce */
S.step = store.get('f3step', 1);
function setStep(v, say) { if (!(v > 0)) return; S.step = Math.min(1000, Math.max(0.01, r2(v) || 0.01)); store.set('f3step', S.step); document.querySelectorAll('[data-k="step"],#keyStep').forEach(i => { if (document.activeElement !== i) i.value = S.step; }); if (say) toast(`Passo frecce: ${fmt(S.step)} mm`); }
/* direzione sullo schermo → asse del piano (U,V) più allineato, col segno giusto */
function screenAxis(dir, U, V) {
  const q = camera.quaternion, w = V3(dir === 'l' || dir === 'r' ? 1 : 0, dir === 'u' || dir === 'd' ? 1 : 0, 0).applyQuaternion(q);
  let a = w.dot(U), b = w.dot(V);
  if (Math.hypot(a, b) < 0.3) { const f = orbit.target.clone().sub(camera.position).normalize(); a = f.dot(U); b = f.dot(V); }   // vista di lato: «su» = in profondità
  const s = dir === 'l' || dir === 'd' ? -1 : 1;
  return Math.abs(a) >= Math.abs(b) ? [s * (Math.sign(a) || 1), 0] : [0, s * (Math.sign(b) || 1)];
}
let nudgeT = 0, nudgeLblT = 0;
function nudge(dir) {
  if (S.tool === 'sketch') { skNudge(dir); return; }
  const n = node(S.sel); if (!n || S.preview) { toast('Seleziona prima un oggetto da spostare'); return; }
  const d = dir === 'zu' ? [0, 0, 1] : dir === 'zd' ? [0, 0, -1] : [...screenAxis(dir, V3(1, 0, 0), V3(0, 1, 0)), 0];
  const now = Date.now(); if (now - nudgeT > 1000) pushUndo(); nudgeT = now;   // pressioni ravvicinate = un solo passo di annulla
  const ms = moveSet(); ms.forEach(x => x.pos = x.pos.map((v, i) => r2(v + d[i] * S.step)));
  changed();
  const c = modelBox(true, ms).getCenter(V3()); labels.drag = { at: c, text: `${'XYZ'[d.findIndex(v => v)]} ${d.find(v => v) > 0 ? '+' : '−'}${fmt(S.step)} mm` + (manyBodies() ? ` · ${selIds().length} oggetti` : ` → X ${fmt(n.pos[0])} · Y ${fmt(n.pos[1])} · Z ${fmt(n.pos[2])}`) };
  clearTimeout(nudgeLblT); nudgeLblT = setTimeout(() => { labels.drag = null; invalidate(); }, 1200); invalidate();
}

/* finestra dei tasti rapidi */
function openKeys() { renderKeys(); $('#mKeys').classList.add('on'); }
function renderKeys() {
  $('#keyPreset').innerHTML = Object.entries(PRESETS).map(([k, [l]]) => `<option value="${k}" ${KEYS.preset === k ? 'selected' : ''}>${esc(l)}</option>`).join('') + (KEYS.preset === 'custom' ? '<option value="custom" selected>Personalizzato</option>' : '');
  $('#keyStep').value = S.step;
  $('#keyList').innerHTML = ACTIONS.map(([g, l]) => `<h4>${esc(g)}</h4>` + l.map(([id, label]) => `<div class="krow"><span>${esc(label)}</span>${[0, 1].map(sl => {
    const k = KEYS.map[id][sl], cap = S.keyCap && S.keyCap.id === id && S.keyCap.slot === sl;
    return `<span class="kb"><button class="key ${cap ? 'cap' : ''}" data-ka="${id}" data-slot="${sl}" title="${sl ? 'Tasto alternativo' : 'Tasto'}: clic e premi il nuovo tasto">${cap ? 'Premi…' : esc(keyLabel(k))}</button>${k && !cap ? `<button class="kx" data-kx="${id}" data-slot="${sl}" title="Togli">×</button>` : ''}</span>`;
  }).join('')}</div>`).join('')).join('');
}
$('#mKeys').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ka) { S.keyCap = { id: b.dataset.ka, slot: +b.dataset.slot }; renderKeys(); }
  else if (b.dataset.kx) { KEYS.map[b.dataset.kx][+b.dataset.slot] = undefined; KEYS.map[b.dataset.kx] = KEYS.map[b.dataset.kx].filter(Boolean); KEYS.preset = 'custom'; saveKeys(); renderKeys(); }
  else if (b.id === 'keyReset') { const p = KEYS.preset in PRESETS ? KEYS.preset : 'predef'; KEYS.preset = p; KEYS.map = presetMap(p); saveKeys(); renderKeys(); toast('Tasti ripristinati: ' + PRESETS[p][0]); }
});
$('#keyPreset').addEventListener('change', e => { if (!(e.target.value in PRESETS)) return; KEYS.preset = e.target.value; KEYS.map = presetMap(KEYS.preset); saveKeys(); renderKeys(); toast('Preset: ' + PRESETS[KEYS.preset][0]); });
$('#keyStep').addEventListener('change', e => setStep(parseFloat(e.target.value)));
// cattura del nuovo tasto (prima di ogni altro gestore)
addEventListener('keydown', e => {
  if (!S.keyCap) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === 'Escape') { S.keyCap = null; renderKeys(); return; }
  const name = keyName(e); if (!name) return;
  const { id, slot } = S.keyCap; S.keyCap = null;
  for (const a in KEYS.map) if (a !== id && KEYS.map[a].includes(name)) { KEYS.map[a] = KEYS.map[a].filter(x => x !== name); toast(`${keyLabel(name)} tolto da «${ACT[a].label}»`); }
  const cur = KEYS.map[id].filter(x => x !== name); cur[Math.min(slot, cur.length)] = name; KEYS.map[id] = cur.filter(Boolean).slice(0, 2);
  KEYS.preset = 'custom'; saveKeys(); renderKeys();
}, true);

addEventListener('keydown', e => {
  if (S.keyCap || e.target.matches('input,select,textarea')) return;
  if (document.querySelector('.modal.on')) { if (e.key === 'Escape') closeModals(); return; }
  const k = e.key.toLowerCase(), act = keyAct(keyName(e));
  if (S.tool === 'sketch') {
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); skUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); skSaveStay(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && 'cxvda'.includes(k) && k.length === 1 && !SKD.need) { e.preventDefault(); ({ c: () => skCopy(false), x: () => skCopy(true), v: skPaste, d: skDup, a: skSelAll })[k](); return; }
    if ((k === 'delete' || k === 'backspace') && skMsel().length) { e.preventDefault(); skDelSel(); return; }
    if (k === 'escape' && skMsel().length) { SKD.ms = []; skChanged(); return; }
    if (k === 'enter') { finishSketch(); return; }
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); skDeletePoint(); return; }
    const km = { v: 'sel', o: 'rot', l: 'line', b: 'line', s: 'spline', r: 'rect', c: 'circle', e: 'ellipse', p: 'poly', t: 'tri', m: 'meas' }[k];
    if (!e.ctrlKey && !e.metaKey && !e.altKey && km) { skSetMode(km); return; }
    if (k === 'escape' && SKD.need) { setTool('select'); return; }
    if (k === 'escape' && (SKD.pick || SKD.sel >= 0 || SKD.seg >= 0 || SKD.cal || SKD.trace)) { SKD.pick = false; SKD.sel = -1; SKD.seg = -1; SKD.cal = null; SKD.trace = false; skChanged(); return; }
    if (k === 'escape' && SKD.pts.length && !SKD.closed && !SKD.edit) { skPush(); skNewLoop(); skChanged(); clearGroup(skHover); labels.sk = null; return; }   // chiude il tratto in corso
  }
  if (S.cut) {
    if (k.startsWith('arrow')) { e.preventDefault(); cutNudge(k, e.shiftKey); return; }
    if (k === 'enter') { e.preventDefault(); doCut(); return; }
    if (k === 'escape') { endCut(); changed(); return; }
    if (['x', 'y', 'z'].includes(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { S.cut.ax = k; S.cut.at = 0; store.set('f3sax', k); drawCut(); renderInspector(); return; }
  }
  if (S.loft) {
    if (k === 'enter') { e.preventDefault(); doLoft(); return; }
    if (k === 'escape') { endLoft(); renderInspector(); updateGizmos(); return; }
  }
  if (S.wallEdit && (k === 'delete' || k === 'backspace')) { e.preventDefault(); const n = node(S.wallEdit); if (n && WED.sel >= 0) wallDelPt(n); return; }
  if (S.wallEdit && k === 'escape') { if (WED.sel >= 0) { WED.sel = -1; renderInspector(); } else closeWall(); return; }
  if (k === 'escape') { endMode(); setTool('select'); clearSel(); changed(); return; }
  if (!act) return;
  e.preventDefault(); ACT[act].run();
});
$('#pname').addEventListener('change', () => changed());

/* ============ file ============ */
let downloads = null;
(window.claude?.use?.('downloads') ?? Promise.resolve(null)).then(d => { downloads = d; }).catch(() => {});
async function saveFile(filename, data) {
  if (!downloads) {
    // fuori da claude.ai (es. server locale): download classico del browser
    try { const blob = data instanceof Blob ? data : new Blob([data]); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); toast('File pronto: ' + filename); }
    catch { toast('Il salvataggio file non è disponibile in questa vista', 4000); }
    return;
  }
  try { await downloads.save({ filename, data }); toast('File pronto: ' + filename); }
  catch (e) { if (e?.code === 'host_unavailable') toast('Questa app non può salvare file: aprila nel browser o su computer', 4500); else if (e?.code !== 'declined') toast('Salvataggio non riuscito (' + (e?.code || 'errore') + ')'); }
}
function stlBinary(geom) {
  const g = geom.index ? geom.toNonIndexed() : geom; const pos = g.attributes.position; const n = pos.count / 3;
  const buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf); const hdr = 'Forma3D STL'; for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true); const a = V3(), b = V3(), c = V3(), nm = V3(), t = V3(); let o = 84;
  for (let i = 0; i < n; i++) {
    a.fromBufferAttribute(pos, i * 3); b.fromBufferAttribute(pos, i * 3 + 1); c.fromBufferAttribute(pos, i * 3 + 2);
    nm.subVectors(c, b).cross(t.subVectors(a, b)).normalize();
    for (const v of [nm, a, b, c]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}
function crc32(u) { let c = ~0; for (let i = 0; i < u.length; i++) { c ^= u[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return (~c) >>> 0; }
function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const nb = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const L = new DataView(new ArrayBuffer(30)); L.setUint32(0, 0x04034b50, true); L.setUint16(4, 20, true); L.setUint16(12, 33, true); L.setUint32(14, crc, true); L.setUint32(18, sz, true); L.setUint32(22, sz, true); L.setUint16(26, nb.length, true);
    const C = new DataView(new ArrayBuffer(46)); C.setUint32(0, 0x02014b50, true); C.setUint16(4, 20, true); C.setUint16(6, 20, true); C.setUint16(14, 33, true); C.setUint32(16, crc, true); C.setUint32(20, sz, true); C.setUint32(24, sz, true); C.setUint16(28, nb.length, true); C.setUint32(42, off, true);
    parts.push(L, nb, f.data); cen.push(C, nb); off += 30 + nb.length + sz;
  }
  let cs = 0; cen.forEach(x => cs += x.byteLength);
  const E = new DataView(new ArrayBuffer(22)); E.setUint32(0, 0x06054b50, true); E.setUint16(8, files.length, true); E.setUint16(10, files.length, true); E.setUint32(12, cs, true); E.setUint32(16, off, true);
  return new Blob([...parts, ...cen, E], { type: 'application/zip' });
}
const safeName = () => ($('#pname').value || 'pezzo').replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'pezzo';
$('#fStl').onclick = async () => {
  if (!S.nodes.some(n => !n.hole)) { toast('Niente da esportare'); return; }
  const b = modelBox(); if (Math.abs(b.min.z) > 0.01) { commit(dropAll); toast('Pezzo appoggiato sul piano prima dell\'esportazione'); }
  const r = computeParts(); if (r.approx) toast('Fori non sottratti: motore booleano non disponibile', 3500);
  const files = [{ name: safeName() + '.stl', data: stlBinary(mergeParts(r.parts)) }];
  if (r.parts.length > 1) { const used = {}; r.parts.forEach((p, i) => { let nm = (p.name || 'parte ' + (i + 1)).replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'parte ' + (i + 1); if (used[nm]) nm += ' ' + (i + 1); used[nm] = 1; files.push({ name: 'parti/' + nm + '.stl', data: stlBinary(p.geo) }); }); }
  await saveFile(safeName() + '.zip', zip(files));
};
$('#fSave').onclick = () => saveFile(safeName() + '.json', JSON.stringify({ app: 'Forma3D', v: 2, name: $('#pname').value, nodes: S.nodes.filter(n => n.type !== 'mesh'), sketches: S.sketches }, null, 1));
$('#fOpen').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; e.target.value = '';
  let ns, o; try { o = JSON.parse(await f.text()); ns = sanitize(o.nodes || o.n); } catch { ns = []; }
  if (!ns.length) { toast('File di progetto non valido'); return; }
  await newProject(ns, String(o.name || f.name.replace(/\.json$/i, '')).slice(0, 60), false, Array.isArray(o.sketches) ? o.sketches : []); toast('Progetto importato sulla scrivania');
};
$('#fImp').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; e.target.value = '';
  try {
    const g = new STLLoader().parse(await f.arrayBuffer()); if (g.attributes.uv) g.deleteAttribute('uv'); g.computeBoundingBox();
    const c = g.boundingBox.getCenter(V3()); g.translate(-c.x, -c.y, -c.z); g.computeBoundingBox(); if (!g.attributes.normal) g.computeVertexNormals();
    const mid = uid(); meshStore[mid] = { geo: g }; addBody('mesh', { mid, name: f.name.replace(/\.stl$/i, '').slice(0, 40) }); closeModals(); setView('fit');
  } catch { toast('STL non leggibile'); }
};
$('#fNew').onclick = () => newProject();
$('#fEx').onclick = () => newProject(sampleModel(), 'Staffa di prova', true);
$('#fDesk').onclick = () => { closeModals(); openDesk(); };
$('#fKeys').onclick = () => { closeModals(); openKeys(); };
function bedInputs() { $('#bedX').value = S.bed.x; $('#bedY').value = S.bed.y; $('#bedZ').value = S.bed.z; $('#snap').value = S.snap; $('#dens').value = S.dens; }
['bedX', 'bedY', 'bedZ', 'snap', 'dens'].forEach(id => $('#' + id).addEventListener('change', () => {
  S.bed = { x: +$('#bedX').value || 220, y: +$('#bedY').value || 220, z: +$('#bedZ').value || 250 }; S.snap = Math.max(0, +$('#snap').value || 0); S.dens = +$('#dens').value || 1.24;
  store.set('f3bed', S.bed); store.set('f3snap', S.snap); store.set('f3dens', S.dens); tc.setTranslationSnap(S.snap || null); buildBed(); fitShadow(); renderStats(); scheduleCSG();
}));
function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('on')); }
$('#bMenu').onclick = () => { bedInputs(); $('#dlNote').textContent = downloads ? 'Lo .zip contiene un STL con tutte le parti separate e, nella cartella «parti», un STL per ciascuna.' : 'Il salvataggio file si attiva quando la pagina è aperta su claude.ai.'; $('#mFile').classList.add('on'); };
$('#bHelp').onclick = () => $('#mHelp').classList.add('on');
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeModals(); }));

/* ============ scrivania: tutti i progetti, salvati nel browser ============
   Record: { id, name, nodes, updated, thumb (jpeg dataURL), meshes { mid: Float32Array posizioni STL }, ref (foto velina) }.
   IndexedDB; se non c'è (alcune viste incorporate) ripiego su localStorage, senza STL. */
const Desk = (() => {
  let dbp = null, mode = null;
  const idb = () => dbp ||= new Promise((res, rej) => {
    try { const r = indexedDB.open('forma3d', 1); r.onupgradeneeded = () => r.result.createObjectStore('proj', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('bloccato')); }
    catch (e) { rej(e); }
  });
  const req = (rw, fn) => idb().then(db => new Promise((res, rej) => { const t = db.transaction('proj', rw ? 'readwrite' : 'readonly'), r = fn(t.objectStore('proj')); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => rej(t.error); }));
  const lsAll = () => { try { return JSON.parse(localStorage.getItem('f3desk') || '{}'); } catch { return {}; } };
  const lsSet = all => localStorage.setItem('f3desk', JSON.stringify(all));   // può lanciare (memoria piena)
  const use = async () => mode ||= await idb().then(() => 'idb', () => 'ls');
  return {
    get mode() { return mode; },
    async all() { return (await use()) === 'idb' ? req(false, s => s.getAll()) : Object.values(lsAll()); },
    async get(id) { return (await use()) === 'idb' ? req(false, s => s.get(id)) : lsAll()[id]; },
    async put(o) {
      if ((await use()) === 'idb') return req(true, s => s.put(o));
      const all = lsAll(); all[o.id] = { ...o, meshes: {} };
      try { lsSet(all); } catch { all[o.id] = { ...o, meshes: {}, ref: null }; lsSet(all); }
    },
    async del(id) { if ((await use()) === 'idb') return req(true, s => s.delete(id)); const all = lsAll(); delete all[id]; lsSet(all); }
  };
})();
const newPid = () => 'P' + Date.now().toString(36) + uid().slice(1);

/* miniatura: vista isometrica del modello, senza aiuti */
const thumbCam = new THREE.PerspectiveCamera(35, 1, 0.5, 20000); thumbCam.up.set(0, 0, 1);
function thumbnail() {
  try {
    const b = modelBox(true), src = renderer.domElement; if (!src.width || !src.height) return null;
    const c = b.isEmpty() ? V3(0, 0, 10) : b.getCenter(V3()), r = b.isEmpty() ? 60 : Math.max(20, b.getSize(V3()).length() * 0.62);
    thumbCam.aspect = src.width / src.height; thumbCam.updateProjectionMatrix();
    const fit = Math.max(1, 1.6 / thumbCam.aspect);
    thumbCam.position.copy(c).add(V3(0.55, -0.75, 0.55).normalize().multiplyScalar(r / Math.tan(17.5 * D2R) * fit)); thumbCam.lookAt(c);
    const vis = [helpers.visible, tc.visible]; helpers.visible = tc.visible = false;
    renderer.render(scene, thumbCam); helpers.visible = vis[0]; tc.visible = vis[1];
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 200; const x = cv.getContext('2d');
    x.fillStyle = '#e6e9ed'; x.fillRect(0, 0, 320, 200);
    const s = Math.max(320 / src.width, 200 / src.height); x.drawImage(src, (320 - src.width * s) / 2, (200 - src.height * s) / 2, src.width * s, src.height * s);
    invalidate(); return cv.toDataURL('image/jpeg', 0.72);
  } catch { return null; }
}

/* salvataggio automatico del progetto aperto */
let saveT = 0, saveWarned = false, thumbAt = 0, thumbPid = null, lastThumb = null;
function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(() => saveNow(false), 1200); }
let deskReady = false;
async function saveNow(fresh = true) {
  clearTimeout(saveT); if (!S.pid || !deskReady) return;
  if (fresh || thumbPid !== S.pid || Date.now() - thumbAt > 8000) { lastThumb = thumbnail(); thumbAt = Date.now(); thumbPid = S.pid; }   // la miniatura costa un render: non a ogni modifica
  const meshes = {}; deepNodes(S.nodes).forEach(n => { if (n.type === 'mesh' && meshStore[n.mid]) meshes[n.mid] = meshStore[n.mid].geo.attributes.position.array; });   // anche quelli delle ricette dei pezzi fusi
  try { await Desk.put({ id: S.pid, name: $('#pname').value || 'Senza nome', nodes: structuredClone(S.nodes), sketches: structuredClone(S.sketches), updated: Date.now(), thumb: lastThumb, meshes, ref: S.ref, sample: !!S.isSample }); }
  catch (e) { console.warn('salvataggio scrivania', e); if (!saveWarned) { saveWarned = true; toast('Non riesco a salvare sulla scrivania (memoria del browser piena?). Esporta il progetto in .json per sicurezza.', 6000); } }
}
addEventListener('pagehide', () => saveNow());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

function loadRecord(rec, keepView) {
  if (S.tool !== 'select') setTool('select', true);
  for (const [mid, pos] of Object.entries(rec.meshes || {})) if (!meshStore[mid] && pos?.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos instanceof Float32Array ? pos : new Float32Array(pos), 3));
    g.computeVertexNormals(); g.computeBoundingBox(); meshStore[mid] = { geo: g };
  }
  S.pid = rec.id; store.set('f3cur', rec.id);
  S.nodes = sanitize(rec.nodes); S.sketches = Array.isArray(rec.sketches) ? rec.sketches : []; S.ref = rec.ref || null; $('#pname').value = rec.name || 'Senza nome';
  S.undo = []; S.redo = []; S.ai = []; endMode(); clearSel(); S.isSample = !!rec.sample;
  noBake = true; changed(); if (!keepView) setView('iso');
}
async function openProject(id) {
  if (id === S.pid) { closeModals(); return; }
  await saveNow(); const rec = await Desk.get(id).catch(() => null);
  if (!rec) { toast('Progetto non trovato'); return; }
  loadRecord(rec); closeModals(); toast('Aperto: ' + rec.name);
}
async function newProject(nodes = [], name = 'Nuovo progetto', sample = false, sketches = []) {
  await saveNow();
  if (S.tool !== 'select') setTool('select', true);
  S.pid = newPid(); store.set('f3cur', S.pid);
  S.nodes = nodes; S.sketches = sketches; S.ref = null; $('#pname').value = name; S.undo = []; S.redo = []; S.ai = []; endMode(); clearSel(); S.isSample = sample;
  changed(); setView('iso'); await saveNow(); closeModals();
}

/* finestra Scrivania */
const deskDate = t => new Date(t).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
let deskDelArm = null;
async function openDesk() { await saveNow(); $('#mDesk').classList.add('on'); renderDesk(); }
async function renderDesk() {
  const list = (await Desk.all().catch(() => [])).sort((a, b) => b.updated - a.updated);
  const q = $('#deskQ').value.trim().toLowerCase(), shown = list.filter(p => !q || String(p.name).toLowerCase().includes(q));
  $('#deskGrid').innerHTML = `<button class="pc new" data-dnew="1"><span class="plus">+</span><b>Nuovo progetto</b><small>vuoto</small></button>` +
    shown.map(p => `<div class="pc ${p.id === S.pid ? 'cur' : ''}" data-did="${esc(p.id)}">
      <button class="pth" data-dopen="${esc(p.id)}" title="Apri">${p.thumb ? `<img src="${esc(p.thumb)}" alt="">` : '<span class="nothumb">Nessuna anteprima</span>'}${p.id === S.pid ? '<em>Aperto</em>' : ''}</button>
      <div class="pin"><b class="pn" title="${esc(p.name)}">${esc(p.name)}</b><small>${esc(deskDate(p.updated))} · ${(p.nodes || []).filter(n => !n.cut).length} corpi${p.ref ? ' · foto' : ''}</small></div>
      <div class="pa"><button class="btn sm" data-dren="${esc(p.id)}">Rinomina</button><button class="btn sm" data-ddup="${esc(p.id)}">Duplica</button><button class="btn sm red ${deskDelArm === p.id ? 'arm' : ''}" data-ddel="${esc(p.id)}">${deskDelArm === p.id ? 'Conferma' : 'Elimina'}</button></div></div>`).join('');
  $('#deskNote').textContent = `${list.length} ${list.length === 1 ? 'progetto' : 'progetti'} · salvati automaticamente in questo browser${Desk.mode === 'ls' ? ' (memoria ridotta: gli STL importati non vengono conservati)' : ''}. Per un backup o per spostarli su un altro dispositivo usa File → Esporta progetto (.json).`;
}
$('#deskQ').addEventListener('input', renderDesk);
$('#mDesk').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.dnew) { newProject(); return; }
  if (b.dataset.dsample) { newProject(sampleModel(), 'Staffa di prova', true); return; }
  if (b.dataset.dopen) { openProject(b.dataset.dopen); return; }
  if (b.dataset.dren) {
    const card = b.closest('.pc'), nm = card.querySelector('.pn'), id = b.dataset.dren;
    const inp = document.createElement('input'); inp.className = 'txt'; inp.value = nm.textContent; inp.maxLength = 60; nm.replaceWith(inp); inp.focus(); inp.select();
    const done = async () => { const v = inp.value.trim(); if (v) { if (id === S.pid) { $('#pname').value = v; changed(); await saveNow(); } else { const r = await Desk.get(id); if (r) { r.name = v; await Desk.put(r); } } } renderDesk(); };
    inp.addEventListener('keydown', k => { if (k.key === 'Enter') inp.blur(); if (k.key === 'Escape') { inp.value = ''; inp.blur(); } });
    inp.addEventListener('blur', done, { once: true }); return;
  }
  if (b.dataset.ddup) { const r = await Desk.get(b.dataset.ddup); if (r) { await Desk.put({ ...r, id: newPid(), name: r.name + ' (copia)', updated: Date.now() }); renderDesk(); toast('Progetto duplicato'); } return; }
  if (b.dataset.ddel) {
    const id = b.dataset.ddel;
    if (deskDelArm !== id) { deskDelArm = id; renderDesk(); setTimeout(() => { if (deskDelArm === id) { deskDelArm = null; if ($('#mDesk').classList.contains('on')) renderDesk(); } }, 4000); return; }
    deskDelArm = null; await Desk.del(id);
    if (id === S.pid) {   // ho eliminato quello aperto: apro il più recente, o un progetto nuovo
      S.pid = null; const rest = (await Desk.all()).sort((a, b) => b.updated - a.updated);
      if (rest.length) loadRecord(rest[0]); else await newProject();
      $('#mDesk').classList.add('on');
    }
    renderDesk(); toast('Progetto eliminato');
  }
});
$('#bDesk').onclick = openDesk;

/* ============ Modifica pareti: editor del profilo laterale ============
   Nel pannello si vede il corpo di fianco (asse a sinistra, parete originale tratteggiata); la curva blu è la nuova parete.
   Clic = nuovo punto, trascina = sposta, doppio clic = morbido ↔ angolo, clic destro / Canc = togli. Il modello si aggiorna dal vivo. */
S.wallEdit = null;
const WED = { sel: -1, kind: store.get('f3wk', 'a'), amp: store.get('f3wamp', 2), waves: store.get('f3wn', 3), view: null, drag: null };
const WPRESETS = [['flat', 'Dritta'], ['wave', 'Onda'], ['zig', 'Zig-zag'], ['barrel', 'Botte'], ['hour', 'Clessidra'], ['flare', 'Svasata']];
function wallBase(n) {
  const e = geoOf(n); if (e.D.wb) return e.D.wb; const bb = e.g.boundingBox;
  return { z0: bb.min.z, z1: bb.max.z, cx: (bb.min.x + bb.max.x) / 2, cy: (bb.min.y + bb.max.y) / 2, rx: Math.max(0.01, (bb.max.x - bb.min.x) / 2), ry: Math.max(0.01, (bb.max.y - bb.min.y) / 2) };
}
function wallPtsOf(n) {   // punti del profilo all'altezza attuale del corpo (se è cambiata, il profilo si stira)
  const b = wallBase(n), H = r4(b.z1 - b.z0);
  if (!wallOk(n.wall)) return [{ p: [0, 0] }, { p: [0, r2(H)] }];
  const W = n.wall; if (Math.abs(W.H - H) > 1e-4) { const f = H / W.H; W.pts.forEach(q => { q.p[1] = r2(q.p[1] * f); for (const h of ['i', 'o']) if (q[h]) q[h][1] = r2(q[h][1] * f); }); W.H = H; }
  return W.pts;
}
function wallEnsure(n) { if (!wallOk(n.wall)) { const b = wallBase(n); n.wall = { H: r4(b.z1 - b.z0), pts: wallPtsOf(n) }; } return n.wall.pts; }
function wallPreset(k, H, A, N) {
  const P = (d, y, a) => ({ p: [r2(d), r2(y)], ...(a ? { a: 1 } : {}) }), out = [];
  N = Math.max(1, Math.min(40, Math.round(N)));
  if (k === 'wave') for (let j = 0; j <= 4 * N; j++) out.push(P(A * Math.round(Math.sin(Math.PI * j / 2)), H * j / (4 * N), 1));
  else if (k === 'zig') for (let j = 0; j <= 2 * N; j++) out.push(P(j % 2 ? A : 0, H * j / (2 * N)));
  else if (k === 'barrel' || k === 'hour') out.push(P(0, 0), P(k === 'barrel' ? A : -A, H / 2, 1), P(0, H));
  else if (k === 'flare') out.push(P(0, 0), P(A * 0.2, H * 0.55, 1), P(A, H));
  else out.push(P(0, 0), P(0, H));
  return out;
}
function openWall() {
  const n = node(S.sel); if (!n || isMulti()) { toast('Seleziona un oggetto (uno solo) per sagomarne le pareti'); return; }
  if (S.wallEdit === n.id) { closeWall(); return; }
  if (S.tool === 'sketch') { setTool('select'); if (S.tool === 'sketch') return; }
  S.wallEdit = n.id; WED.sel = -1; S.face = null; S.edges = []; S.level = 'body'; changed();
}
function closeWall() { S.wallEdit = null; WED.drag = null; changed(); }
function renderWallPanel(el, n) {
  const b = wallBase(n), H = b.z1 - b.z0, P = wallPtsOf(n), q = P[WED.sel], end = WED.sel === 0 || WED.sel === P.length - 1;
  const f = (lab, id, v, step = 0.5, dis = false) => `<div class="fld"><label>${lab}</label><input type="number" inputmode="decimal" step="${step}" id="${id}" value="${r2(v)}" ${dis ? 'disabled' : ''}></div>`;
  el.innerHTML = `<div class="row" style="align-items:center;flex-wrap:nowrap"><div style="flex:1"><h3>Modifica pareti</h3><div class="sub" style="margin:0">${esc(n.name)} · vista di fianco · altezza ${fmt(H)} mm</div></div><button class="btn sm pri" data-wall="done">Fine</button></div>
  <canvas id="wcv" class="wcv"></canvas>
  <div class="row" style="margin-top:6px;align-items:center"><div class="seg"><button data-wk="a" class="${WED.kind === 'a' ? 'on' : ''}" title="I nuovi punti fanno una curva morbida">Punto morbido</button><button data-wk="c" class="${WED.kind === 'c' ? 'on' : ''}" title="I nuovi punti fanno uno spigolo">Punto ad angolo</button></div></div>
  ${q ? `<div class="card"><b>Punto ${WED.sel + 1} di ${P.length}${end ? (WED.sel ? ' · in cima' : ' · alla base') : ''}</b><div class="grid2" style="margin-top:6px">${f('Scostamento mm', 'wD', q.p[0], 0.1).replace('<label>', '<label title="Positivo = la parete esce, negativo = rientra">')}${f('Quota dal fondo mm', 'wY', q.p[1], 0.5, end)}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-wall="tog">${q.a || q.i || q.o ? 'Rendi ad angolo' : 'Rendi morbido'}</button>${end ? '' : '<button class="btn sm red" data-wall="delpt">Togli punto</button>'}</div></div>` : ''}
  <h4>Forme pronte</h4>
  <div class="grid2">${f('Ampiezza mm', 'wAmp', WED.amp, 0.5)}${f('Numero di onde / denti', 'wN', WED.waves, 1)}</div>
  <div class="row" style="margin-top:6px">${WPRESETS.map(([k, l]) => `<button class="btn sm" data-wp="${k}">${l}</button>`).join('')}</div>
  <div class="row" style="margin-top:6px"><button class="btn sm" data-wall="flip" title="Le parti in fuori vanno in dentro e viceversa">Inverti dentro/fuori</button><button class="btn sm" data-wall="updown" title="Scambia il basso con l'alto">Capovolgi</button>${n.wall ? '<button class="btn sm red" data-wall="clear">Pareti dritte</button>' : ''}</div>
  <p class="hint">Clic sul disegno per aggiungere un punto, trascinalo per dare la forma (si aggiorna subito il modello). Doppio clic: morbido ↔ angolo; clic destro o Canc: toglie il punto. Le maniglie del punto scelto piegano la curva (Alt = indipendenti). ${WALL_RADIAL.includes(n.type) ? 'Il profilo sposta la superficie in modo radiale' + (n.type === 'tube' ? ': il tubo mantiene il suo spessore.' : '.') : 'Il profilo allarga o stringe tutte le pareti: i lati in X seguono esattamente la curva, quelli in Y in proporzione.'}</p>`;
  const cv = $('#wcv'); wallCanvas(cv); drawWall();
}
function wallCanvas(cv) {
  const pt = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (P, H2, [x, y]) => {
    const V = WED.view; if (!V) return null; const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
    if (WED.sel >= 0 && H2[WED.sel]) for (const h of ['i', 'o']) { const q = H2[WED.sel]; if (q[h] && d2([x, y], V.to(q.p[0] + q[h][0], q.p[1] + q[h][1])) < 81) return { k: 'h', h, i: WED.sel }; }
    let best = null, bd = 121; P.forEach((q, i) => { const dd = d2([x, y], V.to(q.p[0], q.p[1])); if (dd < bd) { bd = dd; best = { k: 'p', i }; } }); return best;
  };
  const auto = P => { const Q = structuredClone(P); skAuto(Q, false); return Q; };
  cv.addEventListener('pointerdown', e => {
    const n = node(S.wallEdit); if (!n || !WED.view || e.button === 2) return; e.preventDefault(); cv.focus();
    const P0 = wallPtsOf(n), h = hit(P0, auto(P0), pt(e)), [d, y] = WED.view.from(...pt(e)), H = r4(wallBase(n).z1 - wallBase(n).z0);
    if (!h && !(y > 0.002 * H && y < 0.998 * H)) return;
    pushUndo(); const P = wallEnsure(n);
    if (h?.k === 'h') { const q = P[h.i], Q = auto(P)[h.i]; if (q.a) { delete q.a; if (Q.i) q.i = Q.i; if (Q.o) q.o = Q.o; } WED.drag = h; }
    else if (h) { WED.sel = h.i; WED.drag = h; }
    else {
      let i = P.findIndex(q => q.p[1] > y); if (i < 1) i = P.length - 1;
      P.splice(i, 0, { p: [r2(d), r2(y)], ...(WED.kind === 'a' ? { a: 1 } : {}) }); WED.sel = i; WED.drag = { k: 'p', i };
    }
    cv.setPointerCapture(e.pointerId); wallLive();
  });
  cv.addEventListener('pointermove', e => {
    const n = node(S.wallEdit); if (!n || !WED.view) return;
    if (!WED.drag) { const P = wallPtsOf(n); cv.style.cursor = hit(P, auto(P), pt(e)) ? 'grab' : 'crosshair'; return; }
    const P = n.wall.pts, D = WED.drag, q = P[D.i], [x, y] = WED.view.from(...pt(e)), H = n.wall.H, R = WED.view.R;
    if (D.k === 'p') {
      const last = D.i === P.length - 1, yy = D.i === 0 ? 0 : last ? H : Math.min(P[D.i + 1].p[1] - 0.002 * H, Math.max(P[D.i - 1].p[1] + 0.002 * H, y));
      const st = e.shiftKey ? 0.5 : 0.05, xx = Math.max(-0.95 * R, Math.round(x / st) * st);
      q.p = [r2(xx), r2(yy)];
    } else {
      const v = [r2(x - q.p[0]), r2(y - q.p[1])]; q[D.h] = v; const o = D.h === 'i' ? 'o' : 'i';
      if (!e.altKey && q[o]) { const L = Math.hypot(...q[o]), l = Math.hypot(...v) || 1; q[o] = [r2(-v[0] / l * L), r2(-v[1] / l * L)]; }
    }
    wallLive();
  });
  const up = () => { if (!WED.drag) return; WED.drag = null; changed(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('dblclick', e => { const n = node(S.wallEdit); if (!n) return; const P0 = wallPtsOf(n), h = hit(P0, auto(P0), pt(e)); if (h?.k === 'p') { WED.sel = h.i; wallToggle(n); } });
  cv.addEventListener('contextmenu', e => { e.preventDefault(); const n = node(S.wallEdit); if (!n) return; const P0 = wallPtsOf(n), h = hit(P0, auto(P0), pt(e)); if (h?.k === 'p') { WED.sel = h.i; wallDelPt(n); } });
}
let wallRaf = 0;
function wallLive() { drawWall(); if (wallRaf) return; wallRaf = requestAnimationFrame(() => { wallRaf = 0; sync(); scheduleCSG(); }); }
function wallToggle(n) { commit(() => { const q = wallEnsure(n)[WED.sel]; if (!q) return; if (q.a || q.i || q.o) { delete q.a; delete q.i; delete q.o; } else q.a = 1; }); }
function wallDelPt(n) { const P = wallPtsOf(n); if (WED.sel <= 0 || WED.sel >= P.length - 1) { toast('Il primo e l\'ultimo punto restano: puoi solo spostarli'); return; } commit(() => { wallEnsure(n).splice(WED.sel, 1); WED.sel = -1; }); }
function drawWall() {
  const cv = $('#wcv'), n = node(S.wallEdit); if (!cv || !n) return;
  const css = getComputedStyle(document.documentElement), C = k => css.getPropertyValue(k).trim();
  const dpr = devicePixelRatio || 1, W = cv.clientWidth || 272, Hc = cv.clientHeight || 300;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hc * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hc * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, Hc);
  const b = wallBase(n), H = b.z1 - b.z0, R = b.rx, P = structuredClone(wallPtsOf(n)), poly = skPoly(false, P, false);
  const ds = poly.map(q => q[0]), dmin = Math.min(0, ...ds), dmax = Math.max(0, ...ds), m = 18, pad = Math.max(2, H * 0.1, (dmax - dmin) * 0.3);
  const s = Math.min((Hc - 2 * m) / H, (W - 2 * m) / (dmax - dmin + 2 * pad));
  const xr = R + dmax + pad, full = 2 * xr <= W / s; const xl = full ? -W / s / 2 : xr - W / s;
  const to = (x, y) => [(x - xl) * s, Hc - m - y * s], from = (px, py) => [px / s + xl, (Hc - m - py) / s];
  WED.view = { to, from, R };
  // griglia
  const st = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(v => v * s >= 16) || 500;
  ctx.lineWidth = 1; ctx.strokeStyle = C('--line'); ctx.beginPath();
  for (let x = Math.ceil(xl / st) * st; x < xl + W / s; x += st) { const X = Math.round(to(x, 0)[0]) + .5; ctx.moveTo(X, 0); ctx.lineTo(X, Hc); }
  for (let y = Math.ceil(-m / s / st) * st; y < (Hc - m) / s; y += st) { const Y = Math.round(to(0, y)[1]) + .5; ctx.moveTo(0, Y); ctx.lineTo(W, Y); }
  ctx.globalAlpha = .55; ctx.stroke(); ctx.globalAlpha = 1;
  // sagoma del corpo (piena) e parete originale
  const acc = C('--acc') || '#2f6bff', right = poly.map(([d, y]) => to(R + d, y)), left = poly.map(([d, y]) => to(-(R + d), y)).reverse();
  ctx.beginPath(); [...right, ...left].forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath();
  ctx.fillStyle = acc; ctx.globalAlpha = .16; ctx.fill(); ctx.globalAlpha = 1;
  ctx.setLineDash([4, 4]); ctx.strokeStyle = C('--mute'); ctx.beginPath();
  for (const x of [R, -R]) { const A = to(x, 0), B = to(x, H); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); }
  const F0 = to(xl, 0), F1 = to(xl + W / s, 0); ctx.moveTo(F0[0], F0[1]); ctx.lineTo(F1[0], F1[1]); ctx.stroke();
  if (xl < 0) { ctx.setLineDash([8, 3, 2, 3]); ctx.beginPath(); const A = to(0, -m / s), B = to(0, H + m / s); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.strokeStyle = acc; ctx.lineWidth = 1; ctx.globalAlpha = .5; ctx.beginPath(); left.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.globalAlpha = 1;
  ctx.lineWidth = 2.5; ctx.beginPath(); right.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
  // maniglie del punto scelto
  const q = P[WED.sel];
  if (q) { ctx.lineWidth = 1; ctx.strokeStyle = C('--mute'); for (const h of ['i', 'o']) if (q[h]) { const A = to(R + q.p[0], q.p[1]), B = to(R + q.p[0] + q[h][0], q.p[1] + q[h][1]); ctx.beginPath(); ctx.moveTo(...A); ctx.lineTo(...B); ctx.stroke(); ctx.beginPath(); ctx.arc(B[0], B[1], 4, 0, 7); ctx.fillStyle = C('--panel'); ctx.fill(); ctx.stroke(); } }
  // punti: tondi = morbidi, quadrati = ad angolo
  P.forEach((p, i) => {
    const [x, y] = to(R + p.p[0], p.p[1]), on = i === WED.sel, r = on ? 6 : 5; ctx.beginPath();
    if (p.a || p.i || p.o) ctx.arc(x, y, r, 0, 7); else ctx.rect(x - r, y - r, 2 * r, 2 * r);
    ctx.fillStyle = on ? acc : C('--panel'); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = acc; ctx.stroke();
  });
  // quote
  ctx.fillStyle = C('--mute'); ctx.font = '11px Inter,system-ui,sans-serif';
  ctx.fillText('0', 4, to(0, 0)[1] - 3); ctx.fillText(fmt(H) + ' mm', 4, to(0, H)[1] - 3);
  WED.view.to = (d, y) => to(R + d, y); WED.view.from = (px, py) => { const [x, y] = from(px, py); return [x - R, y]; };
}
function wallPanelClick(t) {
  const n = node(S.wallEdit); if (!n) return;
  const w = t.dataset.wall;
  if (w === 'done') { closeWall(); return; }
  if (t.dataset.wk) { WED.kind = t.dataset.wk; store.set('f3wk', WED.kind); renderInspector(); return; }
  if (t.dataset.wp) { const b = wallBase(n), H = r4(b.z1 - b.z0); commit(() => { if (t.dataset.wp === 'flat') delete n.wall; else n.wall = { H, pts: wallPreset(t.dataset.wp, H, WED.amp, WED.waves) }; WED.sel = -1; }); return; }
  if (w === 'tog') wallToggle(n);
  else if (w === 'delpt') wallDelPt(n);
  else if (w === 'clear') commit(() => { delete n.wall; WED.sel = -1; });
  else if (w === 'flip') commit(() => wallEnsure(n).forEach(q => { q.p[0] = r2(-q.p[0]); for (const h of ['i', 'o']) if (q[h]) q[h][0] = r2(-q[h][0]); }));
  else if (w === 'updown') commit(() => { const P = wallEnsure(n), H = n.wall.H; n.wall.pts = P.reverse().map(q => { const o = { p: [q.p[0], r2(H - q.p[1])] }; if (q.a) o.a = 1; if (q.o) o.i = [q.o[0], -q.o[1]]; if (q.i) o.o = [q.i[0], -q.i[1]]; return o; }); if (WED.sel >= 0) WED.sel = P.length - 1 - WED.sel; });
}
function wallPanelChange(t) {
  const n = node(S.wallEdit); if (!n) return false; const v = parseFloat(t.value);
  if (t.id === 'wAmp') { WED.amp = isFinite(v) ? v : 2; store.set('f3wamp', WED.amp); return true; }
  if (t.id === 'wN') { WED.waves = Math.max(1, Math.round(v) || 3); store.set('f3wn', WED.waves); return true; }
  if ((t.id === 'wD' || t.id === 'wY') && isFinite(v)) {
    commit(() => { const P = wallEnsure(n), q = P[WED.sel]; if (!q) return; const H = n.wall.H;
      if (t.id === 'wD') q.p[0] = r2(Math.max(-0.95 * wallBase(n).rx, v));
      else if (WED.sel > 0 && WED.sel < P.length - 1) q.p[1] = r2(Math.min(P[WED.sel + 1].p[1] - 0.002 * H, Math.max(P[WED.sel - 1].p[1] + 0.002 * H, v))); });
    return true;
  }
  return false;
}

/* ============ validazione modello ============ */
const EDGE_ID = /^([vtb]\d{1,3}|top|bot|to|ti|bo|bi)$/;
function sanitize(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const r of list.slice(0, 200)) {
    if (!r || !DEF[r.type]) continue;
    const mid = r.type === 'mesh' ? (meshStore[r.mid] ? r.mid : S.nodes.find(n => n.id === r.id && n.type === 'mesh')?.mid) : null;
    if (r.type === 'mesh' && !mid) continue;
    const p = {}; for (const k in DEF[r.type].p) { let v = fin(Number(r.p?.[k]), DEF[r.type].p[k]); const zeroOk = k === 'r2' || (k === 'r' && r.type === 'box'); p[k] = r2(Math.min(5000, Math.max(zeroOk ? 0 : 0.05, v))); }
    if (r.type === 'box' && r.p?.r == null) p.r = 0;
    if (r.type === 'tube') p.ri = Math.min(p.ri, p.ro - 0.1);
    let id = typeof r.id === 'string' && r.id.length < 40 ? r.id : uid(); if (seen.has(id)) id = uid(); seen.add(id);
    const n = { id, name: String(r.name || DEF[r.type].label).slice(0, 40), type: r.type, p,
      pos: [0, 1, 2].map(i => r2(Math.max(-5000, Math.min(5000, fin(Number(r.pos?.[i]), 0))))),
      rot: [0, 1, 2].map(i => r2(fin(Number(r.rot?.[i]), 0) % 360)),
      hole: !!r.hole, color: /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : COLORS[0] };
    if (typeof r.g === 'string' && /^[\w-]{1,24}$/.test(r.g)) n.g = r.g;
    if (r.cut && n.hole) n.cut = true;
    if (r.hid) n.hid = true;
    if (typeof r.from === 'string' && /^[\w-]{1,24}$/.test(r.from)) n.from = r.from;
    if (r.baked) n.baked = 1;
    if (Array.isArray(r.src) && r.src.length && Array.isArray(r.srcM) && r.srcM.length === 16 && r.srcM.every(v => isFinite(v))) { const src = sanitize(r.src); if (src.length) { n.src = src; n.srcM = r.srcM.map(Number); } }
    if (typeof r.isx === 'string' && /^[\w-]{1,24}$/.test(r.isx) && !n.hole) n.isx = r.isx;
    const W = r.wall; if (W && W.H > 0 && W.H < 5000 && Array.isArray(W.pts) && W.pts.length >= 2 && W.pts.length <= 120) {
      const pair = a => Array.isArray(a) && a.length === 2 && a.every(v => isFinite(v) && Math.abs(v) < 5000) ? [r2(+a[0]), r2(+a[1])] : null;
      const pts = W.pts.map(q => { const o = { p: pair(q?.p) }; if (q?.a) o.a = 1; for (const h of ['i', 'o']) { const v = pair(q?.[h]); if (v && (v[0] || v[1])) o[h] = v; } return o; });
      if (pts.every(q => q.p)) n.wall = { H: r2(+W.H), pts };
    }
    if (r.mods && typeof r.mods === 'object') { const m = {}; for (const k of Object.keys(r.mods).slice(0, 300)) { const v = r.mods[k]; if (EDGE_ID.test(k) && v && (v.k === 'f' || v.k === 'c') && Number(v.r) > 0) m[k] = { k: v.k, r: r2(Math.min(500, Number(v.r))) }; } if (Object.keys(m).length) n.mods = m; }
    if (r.type === 'extrude') { let pts = (Array.isArray(r.pts) ? r.pts : []).filter(q => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])).slice(0, 400).map(q => [r2(+q[0]), r2(+q[1])]); if (pts.length < 3) continue; if (polyArea(pts) < 0) { pts = pts.reverse(); delete n.mods; } n.pts = pts;
      const pair = a => Array.isArray(a) && a.length === 2 && a.every(v => isFinite(v) && Math.abs(v) < 5000) ? [r2(+a[0]), r2(+a[1])] : null;
      if (Array.isArray(r.sk) && r.sk.length >= 3 && r.sk.length <= 200) { const sk = r.sk.map(q => { const o = { p: pair(q?.p) }; if (q?.a) o.a = 1; for (const h of ['i', 'o']) { const v = pair(q?.[h]); if (v && (v[0] || v[1])) o[h] = v; } return o; }); if (sk.every(q => q.p)) n.sk = sk; } }
    if (r.type === 'mesh') n.mid = mid;
    if (r.tap && typeof r.tap === 'object' && TAP_TYPES.includes(r.type)) {
      const t = {}, cl = (v, a, b) => Math.min(b, Math.max(a, v));
      for (const c of ['t', 'b']) { const a = r.tap[c]; if (Array.isArray(a) && a.length === 4 && a.every(v => isFinite(v))) { const v = [cl(+a[0], 0.01, 100), cl(+a[1], 0.01, 100), cl(+a[2], -5000, 5000), cl(+a[3], -5000, 5000)].map(r4); if (r.type === 'tube') v[1] = v[0]; if (!v.every((x, j) => Math.abs(x - TAP_ID[j]) < 1e-4)) t[c] = v; } }
      if (Object.keys(t).length) n.tap = t;
    }
    out.push(n);
  }
  const cnt = {}; out.forEach(n => { if (n.g) cnt[n.g] = (cnt[n.g] || 0) + 1; }); out.forEach(n => { if (n.g && cnt[n.g] < 2) delete n.g; });
  return out;
}

/* ============ AI ============ */
let sample = null, aiCtl = null;
(window.claude?.use?.('sample') ?? Promise.resolve(null)).then(s => { sample = s; if (!s) aiOff('L\'AI non è disponibile in questa vista.'); }).catch(() => aiOff());
function aiOff(msg) { $('#aiq').disabled = true; $('#aiSend').disabled = true; $('#aiq').placeholder = msg || 'AI non disponibile qui'; }
const PROMPT = `Sei il motore di modellazione AI di "Forma3D", un CAD parametrico per oggetti da stampare in 3D. Lavori su un modello JSON.

SISTEMA DI RIFERIMENTO: unità mm. Z verso l'alto, il piano di stampa è z = 0. X destra, Y profondità (−Y = davanti all'utente).
MODELLO: lista "nodes" di corpi. Ogni corpo solido è una PARTE SEPARATA; i corpi con lo stesso "g" sono uniti in un unico pezzo. I corpi hole:true (fori/tasche/scassi) tolgono materiale: senza "g" da ogni parte che attraversano, con "g" solo dal loro pezzo. Non unire corpi (non assegnare g) se l'utente non lo chiede esplicitamente; se crei un oggetto composto da più corpi che devono stare insieme, dai loro lo stesso g.
Ogni corpo: {"id","name","type","p":{parametri},"pos":[x,y,z],"rot":[rx,ry,rz],"hole":bool,"color":"#rrggbb","g":"idPezzo" (facoltativo),"mods":{...} (facoltativo)}
- pos è il CENTRO del corpo (centro del suo ingombro). rot in gradi, ordine XYZ, attorno al centro.
- type e parametri:
  box {w (lungo X), d (lungo Y), h (lungo Z), r (raccordo di TUTTI gli spigoli, 0 = spigoli vivi; se r>0 i mods sono ignorati)}
  cylinder {r, h, seg} asse lungo Z
  tube {ro raggio esterno, ri raggio interno, h} asse Z
  sphere {r}
  cone {r1 raggio in basso, r2 raggio in alto (0 = punta), h} asse Z
  prism {r raggio circoscritto, h, n lati} asse Z (n=6 esagono: ottimo per alloggi dadi)
  wedge {w, d, h} rampa: lato alto a −X, si abbassa fino a 0 verso +X; profilo triangolare nel piano XZ esteso lungo Y
  torus {R raggio dell'anello, r raggio della sezione} nel piano XY
  extrude {h} + "pts":[[x,y],...] contorno poligonale chiuso ANTIORARIO, RELATIVO a pos, estruso lungo Z di h, centrato in z
  mesh {sx,sy,sz} = STL importato: NON crearne di nuovi, puoi solo scalarlo/spostarlo/ruotarlo o rimuoverlo.
- "g": corpi con lo stesso g formano un unico pezzo che si sposta insieme (l'utente lo chiama "pezzo"). Mantienilo nei corpi che lo hanno.
- "isx": "chiave" (facoltativo, solo in un pezzo con g) = corpo di INTERSEZIONE: del pezzo resta solo il volume che sta dentro questo corpo (corpi con la stessa chiave isx si uniscono prima). Mantienilo com'è.
- "wall": true = l'utente ha sagomato a mano le pareti laterali del corpo (profilo disegnato): il campo viene conservato da solo, non toccarlo.
- "cut": true = taglio nascosto creato dal comando Dividi (un hole dentro un pezzo che toglie l'altra metà): mantienilo così com'è.
- "mods": raccordi/smussi dei singoli spigoli: {"<idSpigolo>":{"k":"f" (raccordo) | "c" (smusso),"r":mm}}.
  Per box, prism, extrude, wedge il corpo è un profilo poligonale con vertici 0..N-1, estruso:
    box: vertici 0(-w/2,-d/2) 1(w/2,-d/2) 2(w/2,d/2) 3(-w/2,d/2), estruso lungo Z.
    prism: vertice k all'angolo (-90° - 180°/n + k·360°/n). extrude: i vertici di pts.
    wedge: profilo nel piano XZ, vertici 0(-w/2,-h/2) 1(w/2,-h/2) 2(-w/2,h/2), estruso lungo Y; "t" = lato −Y, "b" = lato +Y.
    "v<i>" = spigolo lungo l'estrusione al vertice i; "t<i>" / "b<i>" = spigolo del segmento dal vertice i al vertice i+1 sulla faccia superiore / inferiore dell'estrusione.
  cylinder e cone: "top", "bot" = bordi circolari. tube: "to","ti","bo","bi" (top/bottom, esterno/interno).
  Il raggio di un raccordo non deve superare metà delle facce adiacenti.
- "tap" (facoltativo, solo box, prism, extrude, tube): deformazione a tronco. {"t":[sx,sy,dx,dy],"b":[sx,sy,dx,dy]} = scala X/Y e spostamento X/Y (mm, assi del corpo) del tappo superiore "t" o inferiore "b" rispetto al profilo; tra i due la forma varia in modo lineare. Mantienilo nei corpi che lo hanno (pos resta il centro del profilo non deformato).

REGOLE DI MODIFICA
1. Mantieni gli "id" dei corpi esistenti che conservi; i corpi nuovi hanno id nuovi brevi (es. "n1").
2. Quando cambi una misura, ADATTA TUTTO IL PEZZO in modo coerente: i corpi attaccati devono restare attaccati (nessuno spazio o compenetrazione indesiderata), i fori restano centrati/allineati rispetto alla parete o faccia che attraversano e devono attraversarla completamente (falli sporgere ~0.5 mm oltre le superfici), le proporzioni dei dettagli (raccordi, spessori minimi) restano sensate. Se cambi il numero di lati di un prisma o i vertici di un'estrusione, rivedi i mods.
3. Il pezzo deve restare appoggiato sul piano (quota minima dei corpi solidi = 0) salvo richiesta diversa.
4. Pensa alla stampabilità FDM: pareti ≥ 0.8 mm, evita sbalzi > 45° non necessari, fori per viti M3 Ø 3.2–3.4 mm, M4 Ø 4.3 mm, giochi di accoppiamento 0.2–0.3 mm.
5. FACCIA SELEZIONATA: le due misure "nel piano" della faccia sono a e b, lo "spessore"/"profondità" è la misura perpendicolare alla faccia. Se l'utente dice larghezza/lunghezza/altezza per una faccia, larghezza = a, lunghezza o altezza = b, spessore = perpendicolare. Se nomina due volte la stessa parola, usa la logica più plausibile e dichiaralo. SPIGOLI SELEZIONATI: "arrotonda"/"raccorda" = k "f", "smussa" = k "c".
6. Se la richiesta è ambigua scegli l'interpretazione più ragionevole e spiegala in breve. Restituisci "nodes": null solo se è impossibile procedere o è solo una domanda.
7. Arrotonda le misure a 0.01 mm. Nomi dei corpi brevi e in italiano.

RISPOSTA: solo JSON, senza testo attorno:
{"nodes":[ ...TUTTI i corpi del modello dopo la modifica... ],"message":"1-3 frasi in italiano: cosa hai cambiato, con le misure finali principali"}`;
function selContext() {
  if (isMulti()) return `Selezione multipla: ${S.msel.map(id => { const x = node(id); return x ? `"${x.id}" ("${x.name}", ${x.type})` : ''; }).filter(Boolean).join(', ')}. La richiesta riguarda questi corpi.`;
  const n = node(S.sel); if (!n) return 'Nessun corpo selezionato: la richiesta riguarda tutto il pezzo (o un oggetto nuovo).';
  let s = `Corpo selezionato: id "${n.id}" ("${n.name}", ${n.type})${n.g ? `, parte del pezzo g="${n.g}" (${groupOf(n).length} corpi)` : ''}. Livello di selezione: ${{ edge: 'spigoli', face: 'faccia', group: 'tutte le facce laterali', body: 'corpo intero', part: 'pezzo intero' }[S.level]}.`;
  if (S.edges.length) s += `\nSpigoli selezionati: ${S.edges.join(', ')}.`;
  if (S.face) {
    const fi = worldFace(n, S.face);
    s += `\nFaccia selezionata "${S.face}": ${fi.label}. Centro in coordinate mondo [${fi.wc.toArray().map(r2)}], normale verso l'esterno [${fi.wn.toArray().map(r2)}].` +
      (fi.group ? `\nSono tutte le facce laterali del corpo (perimetro ${r2(fi.a)} mm, altezza ${r2(fi.b)} mm).` : `\nMisure nel piano: a = ${r2(fi.a)} mm, b = ${r2(fi.b)} mm. Spessore perpendicolare alla faccia: ${r2(fi.t)} mm.`) +
      (fi.edges.length ? `\nSpigoli che bordano questa faccia: ${fi.edges.join(', ')}.` : '');
  }
  return s;
}
function setBusy(b) { $('#aibar').classList.toggle('busy', b); $('#aiSend').innerHTML = b ? '<svg class="ic"><use href="#i-x"/></svg>' : '<svg class="ic"><use href="#i-send"/></svg>'; $('#aiSend').title = b ? 'Ferma' : 'Invia'; $('#aiq').disabled = b; }
function aiSay(msg, canUndo) { $('#ailog').classList.add('on'); $('#aimsg').textContent = msg; $('#aiUndo').style.display = canUndo ? '' : 'none'; }
$('#aiform').addEventListener('submit', async e => {
  e.preventDefault();
  if (aiCtl) { aiCtl.abort(); return; }
  const q = $('#aiq').value.trim(); if (!q || !sample) return;
  const b = modelBox();
  const model = S.nodes.map(n => { const o = { ...n }; delete o.mid; delete o.sk; delete o.src; delete o.srcM; if (o.wall) o.wall = true; return o; });
  const hist = S.ai.slice(-4).map(h => `- Utente: ${h.q}\n  Tu: ${h.a}`).join('\n');
  const input = `${PROMPT}

PIATTO DI STAMPA: ${S.bed.x} × ${S.bed.y} × ${S.bed.z} mm.
INGOMBRO ATTUALE DEL PEZZO: ${b.isEmpty() ? 'vuoto' : `X ${r2(b.min.x)}…${r2(b.max.x)}, Y ${r2(b.min.y)}…${r2(b.max.y)}, Z ${r2(b.min.z)}…${r2(b.max.z)}`}.
${hist ? 'RICHIESTE PRECEDENTI (contesto):\n' + hist + '\n' : ''}
SELEZIONE: ${selContext()}

MODELLO ATTUALE:
${JSON.stringify({ nodes: model })}

RICHIESTA DELL'UTENTE: ${q}`;
  aiCtl = new AbortController(); setBusy(true); aiSay('Sto ragionando sul pezzo…', false);
  try {
    const res = await sample.json(input, { signal: aiCtl.signal, modelTier: $('#aiTier').value, cache: false, onText: () => $('#aimsg').textContent = 'Sto scrivendo la modifica…' });
    const msg = String(res?.message || '').slice(0, 600);
    if (res && Array.isArray(res.nodes)) {
      const ns = sanitize(res.nodes);
      ns.forEach(x => { const o = node(x.id); if (o?.sk && x.type === 'extrude' && JSON.stringify(o.pts) === JSON.stringify(x.pts)) x.sk = o.sk; if (o?.wall && x.type === o.type) x.wall = o.wall; if (o?.src && x.type === o.type && x.mid === o.mid) { x.src = o.src; x.srcM = o.srcM; } if (o?.from && x.type === o.type) x.from = o.from; });
      if (!ns.length && S.nodes.length) throw { code: 'empty_model' };
      pushUndo();
      const keep = ns.find(n => n.id === S.sel), mk = S.msel.filter(id => ns.some(n => n.id === id)); S.nodes = ns; if (mk.length > 1) setMulti(mk); else if (!keep) clearSel(); else { if (S.face && S.face !== 'sides' && !faceIds(keep).includes(S.face)) S.face = null; const E = geoOf(keep).E.map(x => x.id); S.edges = S.edges.filter(x => E.includes(x)); if (!S.edges.length && S.level === 'edge') S.level = 'body'; }
      S.isSample = false; changed(); if (b.isEmpty()) setView('iso');
      aiSay(msg || 'Modifica applicata.', true);
    } else aiSay(msg || 'Non ho modificato il pezzo.', false);
    S.ai.push({ q, a: msg }); $('#aiq').value = '';
  } catch (err) {
    const c = err?.code;
    const m = { cancelled: 'Richiesta interrotta.', not_granted: 'Per usare l\'AI devi consentirlo alla pagina.', rate_limited: 'Troppe richieste o limite di utilizzo raggiunto: riprova tra poco.', invalid_json: 'L\'AI ha risposto in un formato non valido. Riprova, magari con una richiesta più semplice.', refused: 'L\'AI non ha potuto eseguire questa richiesta.', empty_model: 'L\'AI ha restituito un modello vuoto: nessuna modifica applicata.', session_expired: 'Sessione scaduta: accedi di nuovo a Claude.' }[c] || 'Errore di comunicazione con l\'AI. Riprova.';
    aiSay(m, false); if (c === 'not_granted' || c === 'sampling_disabled') aiOff('AI non consentita in questa vista');
  } finally { aiCtl = null; setBusy(false); }
});
$('#aiUndo').onclick = () => { $('#bUndo').click(); $('#ailog').classList.remove('on'); };
$('#aiClose').onclick = () => $('#ailog').classList.remove('on');

/* dettatura */
(window.claude?.use?.('dictation') ?? Promise.resolve(null)).then(d => {
  if (!d) return; const b = $('#aiMic'); b.hidden = false; let on = false, base = '';
  d.onPartial(({ text }) => { $('#aiq').value = (base + ' ' + text).trim(); });
  d.onFinal(({ text }) => { base = (base + ' ' + text).trim(); $('#aiq').value = base; });
  d.onState(({ state }) => { on = state === 'listening'; b.classList.toggle('on', on); });
  b.onclick = () => { if (on) { d.stop().catch(() => {}); return; } base = $('#aiq').value.trim(); d.start().catch(e => { if (e?.code === 'not_granted') b.hidden = true; }); };
}).catch(() => {});

/* ============ avvio ============ */
function sampleModel() {
  return [
    { id: 'base', name: 'Base', type: 'box', p: { w: 60, d: 40, h: 5, r: 0 }, pos: [0, 0, 2.5], rot: [0, 0, 0], hole: false, color: '#ff7a1a', mods: { v0: { k: 'f', r: 4 }, v1: { k: 'f', r: 4 } } },
    { id: 'ala', name: 'Ala verticale', type: 'box', p: { w: 60, d: 5, h: 35, r: 0 }, pos: [0, 17.5, 22.5], rot: [0, 0, 0], hole: false, color: '#ff7a1a', mods: { t0: { k: 'c', r: 1 }, t2: { k: 'c', r: 1 } } },
    { id: 'rinf', name: 'Rinforzo sx', type: 'wedge', p: { w: 12, d: 4, h: 12 }, pos: [-26, 9, 11], rot: [0, 0, -90], hole: false, color: '#ff7a1a' },
    { id: 'rinf2', name: 'Rinforzo dx', type: 'wedge', p: { w: 12, d: 4, h: 12 }, pos: [26, 9, 11], rot: [0, 0, -90], hole: false, color: '#ff7a1a' },
    { id: 'f1', name: 'Foro base sx', type: 'cylinder', p: { r: 1.7, h: 6, seg: 48 }, pos: [-18, -6, 2.5], rot: [0, 0, 0], hole: true, color: COLORS[0] },
    { id: 'f2', name: 'Foro base dx', type: 'cylinder', p: { r: 1.7, h: 6, seg: 48 }, pos: [18, -6, 2.5], rot: [0, 0, 0], hole: true, color: COLORS[0] },
    { id: 'f3', name: 'Asola ala', type: 'box', p: { w: 16, d: 6, h: 6.4, r: 0 }, pos: [10, 17.5, 26], rot: [0, 0, 0], hole: true, color: COLORS[0] },
    { id: 'dado', name: 'Distanziale esagonale', type: 'prism', p: { r: 6, h: 8, n: 6 }, pos: [50, -5, 4], rot: [0, 0, 0], hole: false, color: '#2f6bff' }
  ];
}
const saved = store.get('f3proj', null);
S.pid = store.get('f3cur', null) || saved?.pid || null;
if (saved && Array.isArray(saved.n) && saved.n.length) { saved.n.forEach(x => { if (x && x.g === 'staffa') delete x.g; }); S.nodes = sanitize(saved.n); S.sketches = Array.isArray(saved.k) ? saved.k : []; $('#pname').value = saved.name || 'Pezzo'; S.isSample = false; }
else { S.nodes = sampleModel(); S.isSample = true; }
if (narrow.matches) $('#insp').classList.add('min');
noBake = true; changed(); setView('iso');
/* la scrivania: riprendo il progetto aperto (con STL e foto, che stanno solo lì); la prima volta ci salvo quello corrente */
(async () => {
  const rec = S.pid ? await Desk.get(S.pid).catch(() => null) : null;
  deskReady = true;
  if (!rec) { if (!S.pid) { S.pid = newPid(); store.set('f3cur', S.pid); } await saveNow(); return; }
  const cur = S.undo.length ? store.get('f3proj', null) : saved;   // se l'utente ha già cominciato a lavorare, tengo le sue modifiche
  if (cur && cur.pid === rec.id && cur.t > rec.updated)             // la copia veloce è più recente: le aggiungo solo gli STL
    rec.nodes = [...cur.n, ...(rec.nodes || []).filter(n => n.type === 'mesh')], rec.name = cur.name, rec.sketches = cur.k || rec.sketches;
  loadRecord(rec, true);
})();
if (!store.get('f3seen3', false)) { store.set('f3seen3', true); setTimeout(() => toast('Clic = corpo · Ctrl+clic = faccia · punta uno spigolo per selezionarlo', 6000), 800); }
