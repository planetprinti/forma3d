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
