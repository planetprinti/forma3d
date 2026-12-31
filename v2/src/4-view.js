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
