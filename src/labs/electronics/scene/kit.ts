// Shared materials, procedural textures and geometry helpers. 1 unit = 1 cm.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];

/** `live`: drawn anew many times a second and sent to the graphics card each time. It is then kept in main memory, because fetching it back from the card for every upload costs far more than drawing it. */
export function canvas(w: number, h: number, live = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d', live ? { willReadFrequently: true } : undefined)! as CanvasRenderingContext2D };
}
export function texture(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

/** tangent-space normal map from a height function sampled on a tiling grid */
function normalMap(n: number, height: (x: number, y: number) => number, k: number) {
  const { c, g } = canvas(n, n), im = g.createImageData(n, n), H = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = height(x, y);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (H[y * n + ((x + 1) % n)] - H[y * n + ((x + n - 1) % n)]) * k, dy = (H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x]) * k;
    const l = Math.hypot(dx, dy, 1), i = (y * n + x) * 4;
    im.data[i] = 128 - (dx / l) * 127; im.data[i + 1] = 128 + (dy / l) * 127; im.data[i + 2] = 128 + (127 / l); im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = texture(c, false); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const lazy = <T,>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };
export const grain = lazy(() => normalMap(128, () => rnd(), 0.55));
export const brush = lazy(() => { const row = Array.from({ length: 128 }, () => rnd()); return normalMap(128, (_, y) => row[y] + rnd() * 0.15, 0.5); });
const cloth = lazy(() => normalMap(64, (x, y) => Math.sin((x / 64) * Math.PI * 16) * Math.sin((y / 64) * Math.PI * 16), 0.8));

type Std = THREE.MeshStandardMaterialParameters & { rep?: number };
const cache = new Map<string, THREE.Material>();
const std = (key: string, p: Std | (() => Std)) => {
  let m = cache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) { const { rep, ...q } = typeof p === 'function' ? p() : p; m = new THREE.MeshStandardMaterial(q); if (rep && m.normalMap) { m.normalMap = m.normalMap.clone(); m.normalMap.repeat.set(rep, rep); } cache.set(key, m); }
  return m;
};
export const MAT = {
  /** moulded plastic with a fine grain */
  plastic: (color: string, rough = 0.62) => std(`p${color}${rough}`, () => ({ color, roughness: rough, metalness: 0, normalMap: grain(), normalScale: new THREE.Vector2(0.25, 0.25), rep: 3 })),
  gloss: (color: string, rough = 0.28) => std(`g${color}${rough}`, { color, roughness: rough, metalness: 0 }),
  painted: (color: string) => std(`pm${color}`, () => ({ color, roughness: 0.45, metalness: 0.15, normalMap: grain(), normalScale: new THREE.Vector2(0.18, 0.18), rep: 6 })),
  rubber: (color = '#1b1d1f') => std(`r${color}`, () => ({ color, roughness: 0.92, metalness: 0, normalMap: grain(), normalScale: new THREE.Vector2(0.4, 0.4), rep: 4 })),
  chrome: () => std('chrome', { color: '#d9dde0', roughness: 0.2, metalness: 1 }),
  steel: () => std('steel', () => ({ color: '#b8bdc2', roughness: 0.38, metalness: 1, normalMap: brush(), normalScale: new THREE.Vector2(0.3, 0.3) })),
  tin: () => std('tin', { color: '#c9ccce', roughness: 0.34, metalness: 1 }),
  brass: () => std('brass', { color: '#d2ab5c', roughness: 0.3, metalness: 1 }),
  copper: () => std('copper', { color: '#b8693a', roughness: 0.35, metalness: 1 }),
  cloth: (color: string) => std(`c${color}`, () => ({ color, roughness: 0.95, metalness: 0, normalMap: cloth(), rep: 12 })),
  glow: (color: string) => { const m = new THREE.MeshBasicMaterial({ color }); m.toneMapped = false; return m; },
  glass: () => { let m = cache.get('glass'); if (!m) cache.set('glass', (m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false, envMapIntensity: 0.45 }))); return m; },
};

/** how finely edges are rounded; set by the picture quality before a scene is built */
let fine = { seg: 3, curve: 12, bevel: 2 }, simple = false;
export const setDetail = (q: 'low' | 'medium' | 'high' | 'ultra') => { simple = q === 'low' || q === 'medium'; fine = q === 'low' ? { seg: 1, curve: 5, bevel: 1 } : q === 'medium' ? { seg: 2, curve: 8, bevel: 1 } : { seg: 3, curve: 12, bevel: 2 }; };
export const box = (w: number, h: number, d: number, r = 0.15, seg = 3): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, Math.min(seg, fine.seg), Math.min(r, w / 2, h / 2, d / 2));
export const cyl = (r1: number, r2: number, h: number, seg = 24, open = false) => new THREE.CylinderGeometry(r1, r2, h, seg, 1, open);
export const lathe = (pts: [number, number][], seg = 32) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

/** Extruded outline with a bevel, lying in the XZ plane with its top at y = h. */
export function slab(shape: THREE.Shape, h: number, bevel = 0.05, seg = 2) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: Math.min(seg, fine.bevel), curveSegments: fine.curve });
  g.rotateX(-Math.PI / 2);
  return g;
}
export function roundRect(w: number, h: number, r: number) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...at); m.rotation.set(...rot);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
/** Merge many placed geometries that share one material into a single draw call. */
export function merged(parts: [THREE.BufferGeometry, V3, V3?][], mat: THREE.Material) {
  const gs = parts.map(([g, p, r]) => {
    let c = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k);
    if (!c.attributes.uv) c.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
    if (r) c.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...r)));
    c.translate(...p);
    return c;
  });
  return mesh(mergeGeometries(gs)!, mat);
}

/** Instrument knob: skirt, fluted grip and an optional metal cap with a pointer line. Axis is +Y. */
export function knob(r: number, h: number, o: { color?: string; cap?: 'silver' | 'none' | 'same'; pointer?: string; flutes?: number; skirt?: boolean } = {}) {
  const g = new THREE.Group(), body = MAT.plastic(o.color ?? '#17191b', 0.55), n = o.flutes ?? 20;
  const sh = new THREE.Shape();
  for (let i = 0; i <= n * 6; i++) { const a = (i / (n * 6)) * Math.PI * 2, q = r * (0.965 + 0.035 * Math.cos(a * n)); i ? sh.lineTo(Math.cos(a) * q, Math.sin(a) * q) : sh.moveTo(Math.cos(a) * q, Math.sin(a) * q); }
  g.add(mesh(slab(sh, h, Math.min(0.08, h * 0.2)), body));
  if (o.skirt) g.add(mesh(cyl(r * 1.12, r * 1.2, h * 0.22, 40), body, [0, h * 0.11, 0]));
  if (o.cap === 'silver') g.add(mesh(cyl(r * 0.74, r * 0.78, 0.06, 32), MAT.steel(), [0, h + 0.05, 0]));
  if (o.pointer !== undefined) g.add(mesh(box(r * 0.1, 0.03, r * 0.62, 0.01, 1), MAT.gloss(o.pointer), [0, h + (o.cap === 'silver' ? 0.09 : 0.055), -r * 0.6], [0, 0, 0], false));
  return g;
}

/** BNC receptacle, axis +Y, base at y = 0 */
export function bncJack() {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0.72, 0], [0.72, 0.18], [0.58, 0.22], [0.49, 0.26], [0.49, 1.0], [0.46, 1.04], [0.4, 1.04], [0.4, 0.3], [0, 0.3]], 28), MAT.chrome()));
  g.add(mesh(cyl(0.2, 0.2, 0.62, 16), MAT.gloss('#e9e6dc'), [0, 0.6, 0]), mesh(cyl(0.05, 0.05, 0.1, 10), MAT.brass(), [0, 0.93, 0]));
  g.add(mesh(cyl(0.07, 0.07, 1.16, 10), MAT.chrome(), [0, 0.72, 0], [0, 0, Math.PI / 2]));
  return g;
}
/** 4 mm banana socket, axis +Y */
export function bananaJack(color: string) {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0.26, 0.6], [0.5, 0.6], [0.56, 0.54], [0.6, 0], [0, 0]], 28), MAT.gloss(color, 0.35)), mesh(lathe([[0.2, 0.1], [0.2, 0.63], [0.27, 0.63], [0.27, 0.58]], 20), MAT.brass()), mesh(cyl(0.2, 0.2, 0.02, 16), MAT.gloss('#050505'), [0, 0.3, 0]));
  return g;
}

export function label(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, o: { color?: string; align?: CanvasTextAlign; weight?: number; font?: string; base?: CanvasTextBaseline } = {}) {
  g.font = `${o.weight ?? 500} ${px}px "${o.font ?? 'IBM Plex Sans Thai'}", sans-serif`;
  g.textAlign = o.align ?? 'center'; g.textBaseline = o.base ?? 'middle'; g.fillStyle = o.color ?? '#f1f1ec';
  g.fillText(s, x, y);
}

/** soft dark patch under an object: contact shading that costs nothing */
let blob: THREE.Texture | null = null;
export function contactShadow(w: number, d: number, strength = 0.55) {
  if (!blob) {
    const { c, g } = canvas(128, 128), im = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const dx = Math.max(0, Math.abs(x - 63.5) - 40) / 23.5, dy = Math.max(0, Math.abs(y - 63.5) - 40) / 23.5, a = Math.max(0, 1 - Math.hypot(dx, dy));
      im.data[(y * 128 + x) * 4 + 3] = 255 * a * a * (3 - 2 * a);
    }
    g.putImageData(im, 0, 0); blob = texture(c, false);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.57, d * 1.57), new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: strength, depthWrite: false, color: '#000' }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.03; m.renderOrder = -1;
  return m;
}
/**
 * Join the meshes under `root` that never move against it and look the same into one mesh each, so that a room full
 * of small things costs a few draw calls. `moving` lists the groups that must stay separate.
 */
export function flatten(root: THREE.Object3D, moving: THREE.Object3D[] = []) {
  const sets = new Map<string, THREE.Mesh[]>(), skip = new Set(moving); root.updateMatrixWorld(true);
  const walk = (o: THREE.Object3D) => {
    if (o !== root && skip.has(o)) return;
    const m = o as THREE.Mesh, mat = m.material as THREE.Material, u = o.userData;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mat) && o.visible && !o.children.length && !u.moves && o.matrixWorld.determinant() > 0) {
      const k = [mat.uuid, +m.castShadow, +m.receiveShadow, m.renderOrder, u.ctl?.id, u.surface, u.terminal].join('|'); sets.set(k, [...(sets.get(k) ?? []), m]);
    }
    for (const c of o.children) walk(c);
  };
  walk(root); const inv = root.matrixWorld.clone().invert();
  for (const l of sets.values()) {
    if (l.length < 2) continue;
    const gs = l.map((m) => { const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); });
    const one = new THREE.Mesh(mergeVertices(mergeGeometries(gs)!, 1e-5), l[0].material), a = l[0]; one.castShadow = a.castShadow; one.receiveShadow = a.receiveShadow; one.renderOrder = a.renderOrder; one.userData = { ...a.userData };
    for (const g of gs) g.dispose(); for (const m of l) { m.removeFromParent(); if (!m.userData.shared) m.geometry.dispose(); } root.add(one);
  }
}
const cast = { metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.3 }), plain: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.46 }) };
/** On the two lower picture settings the pieces directly inside `g` are joined to one of metal and one of everything else, with their colours in the vertices and
 *  without the fine grain. A bench with many cables then takes far fewer draw calls. */
export function fuse(g: THREE.Object3D) {
  if (!simple) return; const sets = { metal: [] as THREE.Mesh[], plain: [] as THREE.Mesh[] };
  for (const o of g.children) { const m = o as THREE.Mesh, k = m.material as THREE.MeshStandardMaterial; if (m.isMesh && k.type === 'MeshStandardMaterial' && !k.map && !k.transparent && !m.userData.moves) sets[k.metalness > 0.5 ? 'metal' : 'plain'].push(m); }
  for (const key of ['metal', 'plain'] as const) {
    const l = sets[key]; if (l.length < 2) continue;
    const gs = l.map((m) => { m.updateMatrix(); const q = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), n = q.attributes.position.count, c = (m.material as THREE.MeshStandardMaterial).color, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(col, i * 3); for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); q.setAttribute('color', new THREE.BufferAttribute(col, 3)); return q.applyMatrix4(m.matrix); });
    const one = new THREE.Mesh(mergeVertices(mergeGeometries(gs)!, 1e-5), cast[key]); one.castShadow = one.receiveShadow = true; for (const q of gs) q.dispose(); for (const m of l) { m.removeFromParent(); if (!m.userData.shared) m.geometry.dispose(); } g.add(one);
  }
}
export function dispose(o: THREE.Object3D) { o.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh && !m.userData.shared) m.geometry.dispose(); }); }
