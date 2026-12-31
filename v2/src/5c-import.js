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
