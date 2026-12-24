// Cables: connectors with their moving pieces at the ends and a flexible body between them. What a connector does here
// (jaws open, collar turned, hook out) follows the state of the bench; it never decides it.
import * as THREE from 'three';
import type { Cable, CableKind } from '../core/types';
import { CABLE_ENDS } from '../core/points';
import { GROUND_LEAD, TAIL } from '../core/place';
import type { Pose } from './device';
import { MAT, box, canvas, cyl, flatten, fuse, label, lathe, mesh, texture, type V3 } from './kit';
import { Cord, type Exit, type Kind, Rope, type Solid } from './rope';

/** radius, smallest bend and stiffness of the flexible part */
const BODY: Record<CableKind, Kind> = {
  jumper: { r: 0.055, bend: 0.8, spring: 0.05 }, probe: { r: 0.17, bend: 2, spring: 0.05 }, bncclip: { r: 0.21, bend: 2.6, spring: 0.07 }, testlead: { r: 0.17, bend: 1.5, spring: 0.03 },
  banana: { r: 0.18, bend: 1.6, spring: 0.04 }, bnc: { r: 0.24, bend: 3, spring: 0.08 }, croc: { r: 0.12, bend: 1.1, spring: 0.03 }, grabber: { r: 0.09, bend: 0.9, spring: 0.03 },
};
const THIN: Kind = { r: 0.08, bend: 0.9, spring: 0.03 }, SIDES = 8, GROUND = '#1c1e20';

/** moving pieces of a connector: `open` jaws or hook 0..1, `turn` bayonet 0..1 of its quarter turn, `bare` hook taken off */
export interface Pieces { open: number; turn: number; bare: boolean }
export interface Plug {
  /** contact at the origin, body along +Y */
  o: THREE.Group;
  /** where the cable leaves, along +Y */
  exit: number;
  /** thickness of the body, for resting on the desk and for picking */
  r: number;
  set(p: Pieces): void;
}
const X90: V3 = [0, 0, Math.PI / 2];

function bnc(kind: CableKind, color: string): Plug {
  const o = new THREE.Group(), collar = new THREE.Group();
  // inside: centre pin, dielectric and the sleeve that grips the jack
  o.add(mesh(cyl(0.05, 0.05, 0.8, 10), MAT.brass(), [0, 0.5, 0]), mesh(cyl(0.2, 0.2, 0.3, 16), MAT.gloss('#efece2'), [0, 0.95, 0]), mesh(lathe([[0.4, 0.18], [0.44, 0.18], [0.44, 1.2], [0, 1.2]], 24), MAT.tin()));
  // bayonet collar: knurled, with the two curved slots the pins of the jack ride in
  collar.add(mesh(lathe([[0.5, 0.1], [0.62, 0.1], [0.67, 0.16], [0.67, 0.42], [0.63, 0.46], [0.63, 0.52], [0.72, 0.56], [0.72, 1.06], [0.66, 1.12], [0.48, 1.14], [0.48, 1.1]], 32), MAT.chrome()));
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; collar.add(mesh(new THREE.BoxGeometry(0.035, 0.44, 0.07), MAT.steel(), [Math.cos(a) * 0.722, 0.81, Math.sin(a) * 0.722], [0, -a, 0], false)); }
  for (const s of [0, Math.PI]) for (let i = 0; i < 6; i++) { const a = s + i * 0.17; collar.add(mesh(new THREE.BoxGeometry(0.03, i === 5 ? 0.17 : 0.13, 0.13), MAT.gloss('#0b0c0d'), [Math.cos(a) * 0.664, 0.14 + i * 0.045, Math.sin(a) * 0.664], [0, -a, 0], false)); }
  o.add(collar);
  const boot = (y: number, c: string) => { o.add(mesh(lathe([[0.4, y], [0.42, y + 0.2], [0.36, y + 0.4], [0.27, y + 1.5], [0.24, y + 1.6], [0, y + 1.6]], 20), MAT.rubber(c))); for (let i = 0; i < 4; i++) o.add(mesh(new THREE.TorusGeometry(0.36 - i * 0.026, 0.028, 6, 18), MAT.rubber(c), [0, y + 0.5 + i * 0.24, 0], [Math.PI / 2, 0, 0], false)); };
  if (kind === 'probe') { // the compensation box with its trimmer
    o.add(mesh(cyl(0.46, 0.46, 0.2, 24), MAT.chrome(), [0, 1.2, 0]), mesh(box(1.25, 2.2, 0.95, 0.22), MAT.plastic('#22262a'), [0, 2.35, 0]), mesh(cyl(0.13, 0.13, 0.05, 16), MAT.brass(), [0, 2.75, 0.48], [Math.PI / 2, 0, 0]), mesh(new THREE.BoxGeometry(0.2, 0.03, 0.03), MAT.gloss('#3a2a10'), [0, 2.75, 0.51], [0, 0, 0.5], false), mesh(box(0.9, 0.34, 0.02, 0.01, 1), MAT.gloss(color), [0, 1.85, 0.48], [0, 0, 0], false)); boot(3.4, '#1b1d1f');
  } else { o.add(mesh(cyl(0.5, 0.5, 0.34, 6), MAT.chrome(), [0, 1.3, 0]), mesh(cyl(0.34, 0.34, 0.55, 20), MAT.steel(), [0, 1.7, 0])); boot(1.85, kind === 'bncclip' ? '#7d1c1c' : '#15171a'); }
  return { o, exit: kind === 'probe' ? 4.95 : 3.4, r: 0.72, set: (p) => { collar.rotation.y = (-p.turn * Math.PI) / 2; } };
}

/** one jaw of an alligator clip from the side: spring steel with teeth along the inner edge */
let jawGeo: THREE.BufferGeometry | null = null;
function jaw() {
  if (jawGeo) return jawGeo; const s = new THREE.Shape(); s.moveTo(0.02, -0.05); for (let i = 0; i < 9; i++) { s.lineTo(0.075, 0.02 + i * 0.1); s.lineTo(0.02, 0.07 + i * 0.1); }
  s.lineTo(0.05, 1.05); s.lineTo(0.12, 1.5); s.lineTo(0.3, 1.5); s.lineTo(0.27, 0.95); s.lineTo(0.17, 0.2); s.lineTo(0.09, -0.05); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false, curveSegments: 1 }); g.translate(0, -1.4, -0.15); return (jawGeo = g);
}
function croc(color: string): Plug {
  const o = new THREE.Group(), arms = [1, -1].map((s) => {
    const a = new THREE.Group(), m = mesh(jaw(), MAT.steel(), [0, 0, 0], [0, s > 0 ? 0 : Math.PI, 0]); m.userData.shared = true; a.position.set(0, 1.42, 0); // the jaw geometry is one for all clips
    // the insulating boot is squeezed at its tail, and the jaws open at the other end
    const tail = mesh(box(0.3, 1.35, 0.42, 0.1, 2), MAT.gloss(color, 0.5), [s * 0.17, 0.72, 0], [0, 0, -s * 0.1]); a.add(m, tail); for (let i = 0; i < 4; i++) a.add(mesh(box(0.05, 0.05, 0.4, 0.02, 1), MAT.gloss(color, 0.7), [s * (0.33 + i * 0.012), 0.7 + i * 0.13, 0], [0, 0, 0], false)); o.add(a); return a;
  });
  o.add(mesh(cyl(0.06, 0.06, 0.4, 10), MAT.steel(), [0, 1.42, 0], [Math.PI / 2, 0, 0]), mesh(lathe([[0.1, 1.5], [0.17, 1.6], [0.17, 2.3], [0.13, 2.75], [0, 2.75]], 14), MAT.gloss(color, 0.5)));
  return { o, exit: 2.7, r: 0.36, set: (p) => { arms.forEach((a, i) => { a.rotation.z = (i ? -1 : 1) * (0.02 + p.open * 0.24); }); } };
}

function hookProbe(color: string): Plug {
  const o = new THREE.Group(), body = new THREE.Group(), hat = new THREE.Group(), dark = MAT.plastic('#2f3439'), black = MAT.plastic('#15181a');
  // needle, finger guard, grip, 1X/10X switch, strain relief
  body.add(mesh(lathe([[0, 0], [0.02, 0.05], [0.035, 0.3], [0.035, 0.75], [0, 0.75]], 10), MAT.chrome()), mesh(lathe([[0.1, 0.62], [0.13, 0.66], [0.15, 1.5], [0, 1.5]], 16), MAT.gloss('#e7e4da')), mesh(lathe([[0.15, 1.5], [0.27, 1.56], [0.3, 2.3], [0.5, 2.42], [0.55, 2.5], [0.55, 2.6], [0.45, 2.7], [0.34, 2.95], [0.3, 3.4], [0.33, 4.6], [0.35, 6.3], [0.27, 6.9], [0, 6.9]], 26), dark));
  for (let i = 0; i < 6; i++) body.add(mesh(new THREE.TorusGeometry(0.31 + i * 0.004, 0.025, 6, 22), black, [0, 3.2 + i * 0.16, 0], [Math.PI / 2, 0, 0], false));
  body.add(mesh(cyl(0.365, 0.365, 0.24, 26), MAT.gloss(color), [0, 6.05, 0]), mesh(box(0.34, 1, 0.08, 0.04, 1), MAT.gloss('#0b0c0d'), [0, 5.05, 0.31]));
  const sw = mesh(box(0.24, 0.36, 0.16, 0.05, 2), MAT.gloss('#f4f5f6'), [0, 5.2, 0.37]); sw.name = 'slider'; sw.userData.moves = true; body.add(sw);
  for (const [s, y] of [['10X', 5.42], ['1X', 4.68]] as const) { const { c, g } = canvas(96, 48); label(g, s, 48, 26, 40, { color: '#f4f5f6', weight: 700, font: 'IBM Plex Mono' }); const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), new THREE.MeshBasicMaterial({ map: texture(c), transparent: true })); m.position.set(0, y + (s === '1X' ? -0.12 : 0.16), 0.368); m.userData.own = true; body.add(m); }
  body.add(mesh(lathe([[0.2, 6.85], [0.24, 6.95], [0.17, 8.1], [0, 8.1]], 16), MAT.rubber()), mesh(cyl(0.09, 0.09, 0.34, 10), black, [0.33, 2.85, 0], X90));
  // spring hook: a sleeve over the needle that is drawn back to let the hook out
  const sleeve = new THREE.Group(); sleeve.add(mesh(lathe([[0.05, -0.02], [0.1, 0.05], [0.16, 0.55], [0.2, 0.9], [0.25, 1.05], [0.25, 1.75], [0.36, 1.84], [0.36, 1.98], [0.28, 2.06], [0, 2.06]], 22), MAT.plastic('#3d444a')));
  hat.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.5, 0], [0, 0.1, 0], [0, -0.09, 0.03], [0, -0.12, 0.1], [0, -0.03, 0.14]].map((v) => new THREE.Vector3(...(v as V3)))), 14, 0.026, 6), MAT.chrome()), sleeve);
  o.add(hat, body); const S = 0.55;
  const me: Plug = { o, exit: 8.6, r: 0.55, set: (p) => { hat.visible = !p.bare; body.position.y = p.bare ? 0 : S; me.exit = 8.05 + body.position.y; sleeve.position.y = 0.06 + p.open * 0.32; } }; return me;
}

function needle(color: string): Plug {
  const o = new THREE.Group(), c = MAT.gloss(color, 0.42);
  o.add(mesh(lathe([[0, 0], [0.025, 0.08], [0.06, 0.3], [0.06, 1.2], [0, 1.2]], 12), MAT.chrome()), mesh(lathe([[0.1, 1], [0.15, 1.04], [0.2, 1.7], [0.46, 1.9], [0.5, 2], [0.46, 2.1], [0.27, 2.26], [0.25, 2.9], [0.3, 3.4], [0.32, 6.4], [0.24, 7.1], [0.17, 8.2], [0, 8.2]], 24), c));
  for (let i = 0; i < 7; i++) o.add(mesh(new THREE.TorusGeometry(0.27 + i * 0.006, 0.024, 6, 20), c, [0, 2.7 + i * 0.17, 0], [Math.PI / 2, 0, 0], false));
  return { o, exit: 8.1, r: 0.48, set: () => {} };
}
function bananaPlug(color: string): Plug {
  const o = new THREE.Group(), c = MAT.gloss(color, 0.42);
  // four spring leaves that bulge in the middle
  o.add(mesh(lathe([[0, -0.62], [0.13, -0.6], [0.165, -0.45], [0.2, -0.15], [0.2, 0], [0.165, 0.25], [0.17, 0.42], [0, 0.42]], 20), MAT.brass())); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; o.add(mesh(new THREE.BoxGeometry(0.02, 0.66, 0.035), MAT.gloss('#33260c'), [Math.cos(a) * 0.192, -0.1, Math.sin(a) * 0.192], [0, -a, 0], false)); }
  o.add(mesh(lathe([[0.2, 0.3], [0.44, 0.32], [0.48, 0.42], [0.46, 1.1], [0.38, 1.3], [0.38, 1.9], [0.44, 2.1], [0.4, 2.35], [0.26, 2.7], [0.21, 3.2], [0, 3.2]], 24), c), mesh(cyl(0.21, 0.21, 0.9, 18), MAT.gloss('#0c0d0e'), [0, 0.86, 0], X90, false)); // and a hole across for a second plug
  return { o, exit: 3.1, r: 0.46, set: () => {} };
}
function pin(color: string): Plug {
  const o = new THREE.Group(), c = MAT.gloss(color, 0.42); o.add(mesh(cyl(0.032, 0.02, 0.62, 8), MAT.tin(), [0, -0.2, 0]), mesh(box(0.235, 1.3, 0.235, 0.05, 1), MAT.plastic('#17191b'), [0, 0.76, 0]), mesh(cyl(0.075, 0.075, 0.34, 10), c, [0, 1.5, 0]));
  return { o, exit: 1.6, r: 0.13, set: () => {} };
}
function miniGrabber(color: string): Plug {
  const o = new THREE.Group(), body = new THREE.Group(), c = MAT.gloss(color, 0.4);
  // two fine wire jaws come out of the nose when the plunger is pressed
  for (const s of [1, -1]) o.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[s * 0.03, 0.6, 0], [s * 0.035, 0.05, 0], [s * 0.05, -0.05, 0], [s * -0.03, -0.09, 0]].map((v) => new THREE.Vector3(...(v as V3)))), 10, 0.018, 6), MAT.chrome()));
  body.add(mesh(lathe([[0.05, 0], [0.075, 0.03], [0.1, 0.9], [0.17, 1.15], [0.19, 1.3], [0.17, 2.5], [0.3, 2.58], [0.32, 2.66], [0.3, 2.74], [0.15, 2.8], [0, 2.8]], 20), c)); o.add(body, mesh(lathe([[0.11, 2.8], [0.14, 2.86], [0.14, 3.3], [0.25, 3.36], [0.25, 3.5], [0.1, 3.62], [0.09, 4.1], [0, 4.1]], 18), MAT.plastic('#1a1c1e')));
  return { o, exit: 4, r: 0.32, set: (p) => { body.position.y = p.open * 0.3; } };
}
export function plug(kind: CableKind, end: number, color: string): Plug {
  const c = CABLE_ENDS[kind][end].conn, col = CABLE_ENDS[kind].length === 3 && end === 2 ? GROUND : color;
  const p = c === 'bnc' ? bnc(kind, col) : c === 'banana' ? bananaPlug(col) : c === 'pin' ? pin(col) : c === 'tip' ? needle(col) : c === 'clip' ? croc(kind === 'bncclip' && end === 1 ? '#c02a2a' : col) : kind === 'grabber' ? miniGrabber(col) : hookProbe(col);
  // everything that keeps its place inside a moving piece becomes one mesh per material
  for (const g of [...p.o.children]) if ((g as THREE.Group).isGroup) { const inner = g.children.filter((x) => (x as THREE.Group).isGroup); for (const i of inner) flatten(i); flatten(g, inner); } flatten(p.o, p.o.children.filter((x) => (x as THREE.Group).isGroup)); const groups: THREE.Object3D[] = []; p.o.traverse((x) => { if ((x as THREE.Group).isGroup) groups.push(x); }); groups.forEach(fuse); p.set({ open: 0, turn: 0, bare: false }); return p;
}

/** tube whose vertices are rewritten in place */
class Tube {
  readonly geo = new THREE.BufferGeometry();
  private pos: Float32Array; private nor: Float32Array; private c: Float64Array;
  constructor(readonly rings: number, private r: number) {
    this.pos = new Float32Array(rings * SIDES * 3); this.nor = new Float32Array(rings * SIDES * 3); this.c = new Float64Array(rings * 3); const idx: number[] = [];
    for (let i = 0; i + 1 < rings; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES); idx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); }
    this.geo.setIndex(idx); this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
  }
  /** a smooth line through the nodes of a rope, `sub` rings for every link */
  along(x: ArrayLike<number>, sub: number) {
    const c = this.c, n = x.length / 3; let w = 0;
    for (let i = 0; i + 1 < n; i++) {
      const p0 = Math.max(0, i - 1) * 3, p1 = i * 3, p2 = (i + 1) * 3, p3 = Math.min(n - 1, i + 2) * 3;
      for (let s = 0; s < sub; s++) { const f = s / sub; for (let k = 0; k < 3; k++) { const a = x[p0 + k], b = x[p1 + k], d = x[p2 + k], e = x[p3 + k]; c[w++] = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a))); } }
    }
    for (let k = 0; k < 3; k++) c[w++] = x[(n - 1) * 3 + k]; this.skin();
  }
  curve(p: THREE.Vector3[]) { p.forEach((v, i) => v.toArray(this.c, i * 3)); this.skin(); }
  private skin() {
    const { c, rings, pos, nor, r } = this; let nx = 1, ny = 0, nz = 0.3;
    for (let i = 0; i < rings; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(rings - 1, i + 1) * 3, j = i * 3; let tx = c[b] - c[a], ty = c[b + 1] - c[a + 1], tz = c[b + 2] - c[a + 2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      let d = nx * tx + ny * ty + nz * tz; nx -= tx * d; ny -= ty * d; nz -= tz * d; d = Math.hypot(nx, ny, nz); if (d < 1e-3) { nx = -tx * tz; ny = -ty * tz; nz = 1 - tz * tz; d = Math.hypot(nx, ny, nz) || 1; } nx /= d; ny /= d; nz /= d; const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      for (let k = 0; k < SIDES; k++) { const u = COS[k], v = SIN[k], q = (i * SIDES + k) * 3, x = nx * u + bx * v, y = ny * u + by * v, z = nz * u + bz * v; nor[q] = x; nor[q + 1] = y; nor[q + 2] = z; pos[q] = c[j] + x * r; pos[q + 1] = c[j + 1] + y * r; pos[q + 2] = c[j + 2] + z * r; }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true; this.geo.computeBoundingSphere();
  }
}
const COS = Array.from({ length: SIDES }, (_, k) => Math.cos((k / SIDES) * Math.PI * 2)), SIN = Array.from({ length: SIDES }, (_, k) => Math.sin((k / SIDES) * Math.PI * 2));

const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h >>> 0) % 1000) / 500 - 1; };
const UP = new THREE.Vector3(0, 1, 0), dist = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceTo(b);
/** what a cable without a length of its own is cut to */
export const fitted = (d: number) => d * 1.12 + 5;

/** how finely cables are simulated and drawn, set from the picture quality */
let fine = { link: 1.7, sub: 5, most: 46, cross: true };
export const setCables = (q: 'low' | 'medium' | 'high' | 'ultra') => { fine = q === 'low' ? { link: 2.6, sub: 3, most: 26, cross: false } : q === 'medium' ? { link: 2, sub: 4, most: 36, cross: true } : { link: 1.7, sub: 5, most: 46, cross: true }; };

/** a yoke where the coaxial cable of a BNC-to-clips lead divides */
function yoke() { const g = new THREE.Group(); g.add(mesh(lathe([[0, -0.9], [0.24, -0.9], [0.27, -0.7], [0.34, -0.3], [0.34, 0.5], [0.28, 0.75], [0, 0.75]], 18), MAT.rubber('#1b1d1f'))); return g; }

export class CableModel {
  readonly root = new THREE.Group();
  readonly ends: Plug[];
  private cord: Cord | null = null; private tubes: Tube[] = []; private skins: THREE.Mesh[] = []; private fork: THREE.Group | null = null; private mats: THREE.Material[]; private kinds: Kind[]; private side: number; private stiff = false;
  private sig = ''; private lens: number[] = [];
  constructor(readonly c: Pick<Cable, 'id' | 'kind' | 'color' | 'ends'>) {
    this.side = hash(c.id); this.ends = c.ends.map((_, i) => { const e = plug(c.kind, i, c.color); e.o.traverse((x) => { x.userData.cable = c.id; x.userData.end = i; }); this.root.add(e.o); return e; });
    const skin = c.kind === 'probe' || c.kind === 'bnc' ? '#2a2d30' : c.kind === 'bncclip' ? '#26292c' : c.color, k = BODY[c.kind];
    if (c.kind === 'bncclip') { this.kinds = [k, THIN, THIN]; this.mats = [MAT.gloss(skin, 0.5), MAT.gloss('#c02a2a', 0.5), MAT.gloss(GROUND, 0.5)]; this.fork = yoke(); this.fork.traverse((x) => { x.userData.cable = c.id; }); this.root.add(this.fork); }
    else if (c.kind === 'probe') { this.kinds = [k, THIN]; this.mats = [MAT.gloss(skin, 0.5), MAT.gloss(GROUND, 0.5)]; } else { this.kinds = [k]; this.mats = [MAT.gloss(skin, 0.5)]; }
  }
  /** ropes for these lengths, made again only when one needs a different number of nodes */
  private build(L: number[]) {
    const n = L.map((l) => Math.max(10, Math.min(fine.most, Math.round(l / fine.link) + 1))); if (this.cord && this.cord.ropes.every((r, i) => Math.abs(r.n - n[i]) <= 3)) { this.cord.ropes.forEach((r, i) => r.setLength(L[i])); return false; }
    for (const s of this.skins) { s.removeFromParent(); s.geometry.dispose(); }
    this.cord = new Cord(n.map((k, i) => { const r = new Rope(this.kinds[i], k); r.setLength(L[i]); return r; }), this.c.kind === 'bncclip');
    this.tubes = this.cord.ropes.map((r) => new Tube((r.n - 1) * fine.sub + 1, r.k.r)); this.skins = this.tubes.map((t, i) => { const m = new THREE.Mesh(t.geo, this.mats[i]); m.castShadow = m.receiveShadow = true; m.userData.cable = this.c.id; this.root.add(m); return m; }); return true;
  }
  private exit(p: Pose, i: number): Pose { return { pos: p.pos.clone().addScaledVector(p.dir, this.ends[i].exit), dir: p.dir }; }
  /** where the ground lead of a probe leaves the grip */
  private lug(): Pose { const o = this.ends[1].o, s = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion), d = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion); return { pos: o.position.clone().addScaledVector(d, 3.4).addScaledVector(s, 0.5), dir: s }; }
  /**
   * Seat every connector at its pose and let the body follow. `len` is the length of the flexible part; without one the
   * cable is as long as it needs to be. `arc`: a jumper with both ends in, which keeps the bend it was given.
   */
  place(p: Pose[], o: { len?: number; atten?: number; pieces?: Pieces[]; arc?: boolean } = {}) {
    const lost = p.findIndex((q) => ![q.pos, q.dir].every((v) => Number.isFinite(v.x + v.y + v.z))); if (lost >= 0) { console.error(`end ${lost} of a ${this.c.kind} is at no place`); return; } // it stays where it was
    o.pieces?.forEach((x, i) => this.ends[i].set(x)); const sl = this.ends[1].o.getObjectByName('slider'); if (sl) sl.position.y = o.atten === 1 ? 4.9 : 5.2;
    const sig = p.map((q) => [...q.pos.toArray(), ...q.dir.toArray()].map((v) => v.toFixed(3)).join()).join('|') + `|${o.len}|${!!o.arc}|${this.ends[1].exit}`; if (sig === this.sig) return; this.sig = sig;
    p.forEach((q, i) => { const e = this.ends[i].o; e.position.copy(q.pos); e.quaternion.setFromUnitVectors(UP, q.dir); });
    const E = p.map((q, i) => this.exit(q, i)), d = dist(E[0].pos, E[1].pos); this.stiff = !!o.arc;
    if (this.stiff) { // solid wire: a smooth arc, taller for longer wires, leaning a little so neighbours do not coincide
      this.build([12]); const [a, b] = E, h = 0.35 + d * 0.2, lean = new THREE.Vector3(-(b.pos.z - a.pos.z), 0, b.pos.x - a.pos.x).normalize().multiplyScalar(this.side * Math.min(1.2, d * 0.12)), c = new THREE.CubicBezierCurve3(a.pos, a.pos.clone().addScaledVector(a.dir, h).add(lean), b.pos.clone().addScaledVector(b.dir, h).add(lean), b.pos), pts = c.getPoints(this.tubes[0].rings - 1); this.tubes[0].curve(pts);
      const r = this.cord!.ropes[0]; for (let i = 0; i < r.n; i++) pts[Math.round((i / (r.n - 1)) * (pts.length - 1))].toArray(r.x, i * 3); r.stop(); this.cord!.awake = false; return;
    }
    const keep = (i: number, need: number, len?: number) => { if (len) return len; const was = this.lens[i]; return was && was > need * 1.03 && was < need * 1.6 + 10 ? was : fitted(need); };
    const main = this.c.kind === 'bncclip' ? Math.max(...E.slice(1).map((e) => dist(E[0].pos, e.pos))) : d, lens = [keep(0, main, o.len)]; const old = this.cord;
    if (this.c.kind === 'bncclip') { const all = lens[0], t = Math.min(TAIL, Math.max(9, all * 0.34, dist(E[1].pos, E[2].pos) * 0.62)); this.lens = lens; lens[0] = Math.max(8, all - t); lens.push(t, t); this.lens = [all]; } else { if (this.c.kind === 'probe') lens.push(keep(1, dist(this.lug().pos, E[2].pos), o.len ? GROUND_LEAD : undefined)); this.lens = [...lens]; }
    const made = this.build(lens), R = this.cord!.ropes, ex = (q: Pose): Exit => q;
    R[0].a = ex(E[0]); if (this.c.kind === 'bncclip') { R[1].b = ex(E[1]); R[2].b = ex(E[2]); } else R[0].b = ex(E[1]); if (this.c.kind === 'probe') { R[1].a = ex(this.lug()); R[1].b = ex(E[2]); }
    if (made) {
      if (this.c.kind === 'bncclip') { const m = E[1].pos.clone().add(E[2].pos).multiplyScalar(0.5).lerp(E[0].pos, 0.25); R[0].lay(E[0].pos, m, this.side || 0.5); R[1].lay(m, E[1].pos, 0.4); R[2].lay(m, E[2].pos, -0.4); }
      else { R[0].lay(E[0].pos, E[1].pos, this.side < 0 ? -1 : 1); if (R[1]) R[1].lay(R[1].a!.pos, E[2].pos, 0.6); }
      if (old && old.ropes.length === R.length) R.forEach((r, i) => { const q = old.ropes[i], n = q.n - 1; for (let k = 0; k < r.n; k++) { const u = (k / (r.n - 1)) * n, a = Math.min(n - 1, Math.floor(u)), f = u - a; for (let j = 0; j < 3; j++) r.x[k * 3 + j] = q.x[a * 3 + j] * (1 - f) + q.x[(a + 1) * 3 + j] * f; } r.stop(); });
    }
    this.cord!.wake(); this.skin();
  }
  /** something under the cable moved */
  wake() { if (!this.stiff) this.cord?.wake(); }
  get moving() { return !!this.cord?.awake; }
  /** from connector to connector */
  get length() { return this.lens[0] ?? 0; }
  get ropes() { return this.cord?.ropes ?? []; }
  private skin() {
    this.cord!.ropes.forEach((r, i) => this.tubes[i].along(r.x, fine.sub));
    if (this.fork) { const x = this.cord!.ropes[0].x, n = x.length, e = new THREE.Vector3(x[n - 3], x[n - 2], x[n - 1]), b = new THREE.Vector3(x[n - 6], x[n - 5], x[n - 4]); this.fork.position.copy(e); this.fork.quaternion.setFromUnitVectors(UP, e.clone().sub(b).normalize()); }
  }
  /** advance the body by real time; true while it moves */
  step(solid: Solid, dt = 1 / 60, others: Rope[] = []) { if (!this.cord?.awake) return false; this.cord.advance(dt, solid, fine.cross ? others : []); this.skin(); return true; }
  /** let it come to rest at once, for a scene that is just being set up */
  settle(solid: Solid, max?: number) { if (!this.cord?.awake) return; this.cord.settle(solid, max); this.skin(); }
  shift(dx: number, dz: number) { this.cord?.ropes.forEach((r) => r.shift(dx, 0, dz)); }
  /** the shape it has now, in tenths of a millimetre, for saving; null for a stiff arc or a cable still moving */
  shape(): number[][] | null { return this.stiff || !this.cord || this.cord.awake ? null : this.cord.ropes.map((r) => Array.from(r.x, (v) => Math.round(v * 100))); }
  /** take a saved shape; false when it belongs to another number of nodes */
  recall(s: number[][]) { const R = this.cord?.ropes; if (!R || this.stiff || s.length !== R.length || s.some((v, i) => !Array.isArray(v) || v.length !== R[i].x.length || !v.every(Number.isFinite))) return false;
    // a shape from before something was moved does not start and end at the connectors
    const off = (v: number[], k: number, e: Exit | null) => !!e && Math.hypot(v[k] / 100 - e.pos.x, v[k + 1] / 100 - e.pos.y, v[k + 2] / 100 - e.pos.z) > 0.6; if (R.some((r, i) => off(s[i], 0, r.a) || off(s[i], s[i].length - 3, r.b))) return false; R.forEach((r, i) => r.load(s[i].map((v) => v / 100))); this.cord!.awake = false; this.skin(); return true; }
  dispose() { for (const s of this.skins) s.geometry.dispose(); }
}
