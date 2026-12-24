// Small pictures of the real 3D models, for the drawers, and a turntable to look at one from all sides.
import * as THREE from 'three';
import { type Bench, type Cable, type CableKind, type DeviceId, type Part, type PointId, defaultBench } from '../core/types';
import { CABLE_ENDS, CABLE_INFO, deviceOf, leadOf } from '../core/points';
import { DEVICE_IDS } from '../core/place';
import { PARTS } from '../core/parts';
import { PITCH } from '../core/board';
import { buildPart, gripOf } from './partmodels';
import { environment } from './room';
import { CableModel, plug } from './cables';
import { Hands } from './hands';
import { MAT, dispose, mesh } from './kit';
import { BUILD } from './build';
import type { Device, Pose } from './device';

const cache = new Map<string, string>(), wait: { key: string; make: () => string; ok: (s: string) => void }[] = [];
let gl: { r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera } | null = null, idle = 0, busy = false;
const W = 176, H = 132;
function open() {
  if (gl) return gl; const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  const s = new THREE.Scene(); s.environment = environment(r); s.environmentIntensity = 0.75; const k = new THREE.DirectionalLight('#fff4e2', 2.6); k.position.set(-4, 7, 4); s.add(k); return (gl = { r, s, c: new THREE.PerspectiveCamera(24, W / H, 0.1, 100) });
}
function draw(type: string, o: Partial<Part>): string {
  const { r, s, c } = open(); size(r, c, W, H); const d = PARTS.get(type)!, dip = d.pkg === 'dip', p: Part = { id: 't', type, value: d.def, variant: d.variants?.[0].key, pins: [], ...o };
  const L = d.flex ? 4 : 0, pts = d.foot.map(([R, C], i) => (L ? new THREE.Vector3(0, 0, i ? L * PITCH : 0) : new THREE.Vector3(C * PITCH, 0, R * PITCH))), m = buildPart(p, pts);
  m.root.rotation.y = dip || d.pkg === 'seg' ? 0 : Math.PI / 2 - 0.35; const g = new THREE.Group(); g.add(m.root); s.add(g); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g), q = b.getBoundingSphere(new THREE.Sphere()), a = dip ? [0.55, 1.05] : d.pkg === 'seg' ? [0.2, 1.25] : [0.25, 0.62], dist = (q.radius / Math.sin((c.fov * Math.PI) / 360)) * 0.86;
  c.position.set(q.center.x + dist * Math.sin(a[0]) * Math.cos(a[1]), q.center.y + dist * Math.sin(a[1]), q.center.z + dist * Math.cos(a[0]) * Math.cos(a[1])); c.lookAt(q.center); r.render(s, c); const u = r.domElement.toDataURL('image/png'); s.remove(g); dispose(g); return u;
}
const size = (r: THREE.WebGLRenderer, c: THREE.PerspectiveCamera, w: number, h: number) => { r.setSize(w, h, false); c.aspect = w / h; c.updateProjectionMatrix(); };
/** photograph an object from this side, filling the frame with `fit` */
function shoot(o: THREE.Object3D, w: number, h: number, yaw: number, pitch: number, zoom = 1, fit: THREE.Object3D = o): string {
  const { r, s, c } = open(); size(r, c, w, h); s.add(o); o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(fit), m = b.getCenter(new THREE.Vector3()), d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  // the box seen from there, measured in the plane of the picture
  c.position.copy(m).add(d); c.lookAt(m); c.updateMatrixWorld(); const inv = c.matrixWorldInverse, v = new THREE.Vector3(); let hx = 0, hy = 0, hz = 0; for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(inv); hx = Math.max(hx, Math.abs(v.x)); hy = Math.max(hy, Math.abs(v.y)); hz = Math.max(hz, Math.abs(v.z + 1)); }
  const t = Math.tan((c.fov * Math.PI) / 360), dist = (Math.max(hy / t, hx / (t * c.aspect)) + hz * 0.6) / zoom; c.near = 0.1; c.far = 400; c.position.copy(m).addScaledVector(d, dist); c.lookAt(m); c.updateProjectionMatrix(); r.render(s, c); const u = r.domElement.toDataURL('image/png'); s.remove(o); return u;
}
const desk = (p: { x: number; y: number; z: number }, r: number) => { if (p.y < r) { p.y = r; return true; } return false; };
/** a short piece of the cable with its connectors side by side, as it would lie on a table */
export function specimen(kind: CableKind, color: string): CableModel {
  const n = CABLE_ENDS[kind].length, c = { id: `x${kind}`, kind, color, ends: CABLE_ENDS[kind].map(() => ({ at: null })) }, m = new CableModel(c), small = kind === 'jumper' || kind === 'grabber', gap = small ? 1.1 : kind === 'probe' ? 3 : 2.6;
  const at = (i: number): Pose => { const x = (i - (n - 1) / 2) * gap, long = m.ends[i].exit; return { pos: new THREE.Vector3(x, Math.max(0.12, m.ends[i].r), long * 0.5), dir: new THREE.Vector3(x * 0.03, 0, -1).normalize() }; };
  m.place(c.ends.map((_, i) => at(i)), { len: small ? 9 : kind === 'bncclip' ? 30 : 24, atten: 10 }); m.settle(desk, 300); return m;
}
const SHOT = { w: 232, h: 150 };
const picture = (kind: CableKind, color: string) => { const m = specimen(kind, color), u = shoot(m.root, SHOT.w, SHOT.h, kind === 'probe' ? 0.5 : -0.45, 0.72, 1.06); dispose(m.root); m.dispose(); return u; };
/** one connector on its own, body up and to the right */
const endPicture = (kind: CableKind, end: number, color: string) => { const p = plug(kind, end, color), g = new THREE.Group(); p.o.rotation.set(0.25, 0, -0.95); p.o.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 2, 8), MAT.gloss('#26292c', 0.5), [0, p.exit + 0.7, 0])); g.add(p.o); const u = shoot(g, 132, 88, 0.15, 0.35, 1.05); dispose(g); return u; };
/** the cable plugged in where it is meant to go: the same models, seats and physics as on the bench */
/** parts that belong in the picture */
const SCENE: Partial<Record<CableKind, Part[]>> = {
  croc: [{ id: 'r1', type: 'resistor', value: 1000, pins: [null, null], rest: [-3.4, 0, 0] }, { id: 'r2', type: 'resistor', value: 4700, pins: [null, null], rest: [3.4, 0, 0.6] }],
  grabber: [{ id: 'u1', type: '74LS04', pins: ['e', 'f'].flatMap((r, k) => Array.from({ length: 7 }, (_, i) => `t1.${k ? 60 - i : 54 + i}.${r}`)) }],
};
function examplePicture(kind: CableKind, color: string): string {
  const b = defaultBench(), to = CABLE_INFO[kind].show, use = new Set(to.flatMap((p) => deviceOf(p as PointId) ?? (SCENE[kind]?.some((x) => x.pins[0]) ? (['trainer'] as DeviceId[]) : []))), models = new Map<string, THREE.Vector3[]>(), on = new Map<string, THREE.Object3D>(), g = new THREE.Group(), dev = new Map<DeviceId, Device>(); for (const id of DEVICE_IDS) if (!use.has(id)) b.place[id].away = true;
  if (kind === 'bnc') { b.place.gen = { x: -20, z: 0, ry: 0 }; b.place.scope = { x: 20, z: -6, ry: 0 }; } else if (kind === 'testlead' || kind === 'banana') { b.place.trainer = { x: 0, z: 0, ry: 0 }; b.place.meter = { x: 27, z: 0, ry: 0 }; } else if (kind === 'bncclip') { b.place.trainer = { x: 8, z: 8, ry: 0 }; b.place.gen = { x: -14, z: -18, ry: 8 }; }
  b.scope.power = b.gen.power = true; const c: Cable = { id: 'x', kind, color, ends: to.map((at) => ({ at: at as PointId })), ...(kind === 'jumper' ? {} : { len: CABLE_INFO[kind].len[0] }), ...(kind === 'probe' ? { atten: 10 as const } : {}) }; b.cables = [c];
  for (const id of use) { const d = BUILD[id](34), p = b.place[id]; d.root.position.set(p.x, 0, p.z); d.root.rotation.y = (p.ry * Math.PI) / 180; d.root.updateMatrixWorld(true); d.sync(b); for (let i = 0; i < 40; i++) d.render(null, b, 0.25); dev.set(id, d); g.add(d.root); }
  const things = new THREE.Group(); g.add(things); for (const p of SCENE[kind] ?? []) {
    const d = PARTS.get(p.type)!, T = dev.get('trainer'), pts = p.pins[0] ? p.pins.map((h) => T!.terminal(h!)!.pos.clone()) : d.foot.map((_, i) => new THREE.Vector3(p.rest![0] + (i - 0.5) * 4.6 * PITCH, 0.12, p.rest![2])), m = buildPart(p, pts), at = p.pins[0] ? T!.root : g; at.add(m.root); if (!T) things.add(m.root); models.set(p.id, pts); on.set(p.id, at); b.parts.push(p);
  }
  g.updateMatrixWorld(true); const box = new Map([...dev].map(([id, d]) => { const q = d.root.rotation.y; d.root.rotation.y = 0; d.root.updateMatrixWorld(true); const y = new THREE.Box3().setFromObject(d.root).max.y; d.root.rotation.y = q; d.root.updateMatrixWorld(true); return [id as string, y]; }));
  const seat = (id: PointId): Pose | null => { const l = leadOf(id); if (l) { const q = gripOf(b.parts.find((x) => x.id === l.part)!, models.get(l.part)!, l.pin), o = on.get(l.part)!; return { pos: o.localToWorld(q.pos), dir: q.dir.transformDirection(o.matrixWorld) }; } for (const d of dev.values()) { const p = d.terminal(id); if (p) return { pos: d.root.localToWorld(p.pos), dir: p.dir.applyQuaternion(d.root.quaternion) }; } return null; };
  const h = new Hands({ cam: new THREE.PerspectiveCamera(), rect: () => new DOMRect(), seat, solids: () => [], top: (id, _x, z) => (id === 'trainer' ? 8.6 - z * 0.0752 : id === 'meter' ? 4 - z * 0.17 : box.get(id)!) }, () => undefined); h.sync(b, null); g.add(h.root); const top = new THREE.Mesh(new THREE.PlaneGeometry(260, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#8f9693', roughness: 0.9 })); g.add(top);
  const u = shoot(g, 520, 300, kind === 'probe' ? -0.25 : 0.12, 0.62, kind === 'jumper' || kind === 'grabber' ? 1.25 : kind === 'bnc' ? 0.84 : kind === 'croc' ? 0.62 : 1, things.children.length ? things : h.root); dispose(g); (top.material as THREE.Material).dispose(); h.forget(); h.destroy(); return u;
}
const job = (key: string, make: () => string): Promise<string> => { const h = cache.get(key); if (h !== undefined) return Promise.resolve(h); return new Promise((ok) => { wait.push({ key, make, ok }); if (!busy) { busy = true; setTimeout(pump, 0); } }); };
export const cableThumb = (kind: CableKind, color: string) => job(`c|${kind}|${color}`, () => picture(kind, color));
export const endThumb = (kind: CableKind, end: number, color: string) => job(`e|${kind}|${end}|${color}`, () => endPicture(kind, end, color));
export const exampleThumb = (kind: CableKind, color: string) => job(`x|${kind}|${color}`, () => examplePicture(kind, color));
export const deviceThumb = (id: DeviceId) => job(`d|${id}`, () => { const b = defaultBench(), d = BUILD[id](30); d.sync(b); for (let i = 0; i < 10; i++) d.render(null, b, 0.05); const u = shoot(d.root, 200, 130, -0.4, id === 'trainer' || id === 'meter' ? 0.85 : 0.35, 1.05); dispose(d.root); return u; });
function pump() {
  const j = wait.shift(); if (!j) { busy = false; clearTimeout(idle); idle = window.setTimeout(() => { if (!busy && gl) { gl.s.environment?.dispose(); gl.r.dispose(); gl.r.forceContextLoss(); gl = null; } }, 4000); return; }
  if (!cache.has(j.key)) try { cache.set(j.key, j.make()); } catch { cache.set(j.key, ''); } j.ok(cache.get(j.key)!); setTimeout(pump, 0);
}
export const thumbKey = (type: string, o: Partial<Part> = {}) => [type, o.value, o.variant].join('|');
export const thumbNow = (key: string) => cache.get(key);
export const thumb = (type: string, o: Partial<Part> = {}): Promise<string> => job(thumbKey(type, o), () => draw(type, o));

/** one instrument or cable on a turntable; it draws only while something moves */
export class Turntable {
  private r: THREE.WebGLRenderer; private s = new THREE.Scene(); private c = new THREE.PerspectiveCamera(26, 1, 1, 400); private g = new THREE.Group(); private yaw = -0.5; private pitch = 0.42; private goal = { yaw: -0.5, pitch: 0.42 }; private rad = 10; private raf = 0; private drag: { x: number; y: number } | null = null; private off: () => void; private dev: Device | null = null; private b: Bench;
  constructor(private el: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.s.environment = environment(this.r); this.s.environmentIntensity = 0.8;
    const k = new THREE.DirectionalLight('#fff4e2', 2.4); k.position.set(-30, 60, 45); this.s.add(k, this.g); this.b = defaultBench(); this.b.trainer.power = this.b.scope.power = this.b.gen.power = true;
    const dn = (e: PointerEvent) => { this.drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); }, mv = (e: PointerEvent) => { if (!this.drag) return; this.goal.yaw -= (e.clientX - this.drag.x) * 0.009; this.goal.pitch = Math.max(0.05, Math.min(1.45, this.goal.pitch + (e.clientY - this.drag.y) * 0.007)); this.drag = { x: e.clientX, y: e.clientY }; this.kick(); }, up = () => { this.drag = null; };
    el.addEventListener('pointerdown', dn); el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); const ro = new ResizeObserver(() => this.kick()); ro.observe(el);
    this.off = () => { el.removeEventListener('pointerdown', dn); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); ro.disconnect(); };
  }
  show(id: DeviceId) {
    this.empty(); const d = (this.dev = BUILD[id](60)); d.root.position.set(0, 0, 0); d.root.rotation.set(0, 0, 0); this.g.add(d.root); for (let i = 0; i < 40; i++) d.render(null, this.b, 0.05);
    const q = new THREE.Box3().setFromObject(this.g).getBoundingSphere(new THREE.Sphere()); this.g.position.set(-q.center.x, -q.center.y, -q.center.z); this.rad = q.radius; this.goal = { yaw: id === 'trainer' ? 0.35 : -0.45, pitch: id === 'trainer' || id === 'meter' ? 0.85 : 0.35 }; this.yaw = this.goal.yaw - 0.6; this.pitch = this.goal.pitch; this.kick();
  }
  private empty() { this.g.clear(); this.g.position.set(0, 0, 0); this.g.updateMatrixWorld(true); if (this.dev) dispose(this.dev.root); this.dev = null; if (this.cab) { dispose(this.cab.root); this.cab.dispose(); this.cab = null; } }
  private cab: CableModel | null = null;
  /** a cable; with `end` close up on that connector */
  cable(kind: CableKind, color: string, end: number | null = null) {
    this.empty(); const m = (this.cab = specimen(kind, color)); this.g.add(m.root); m.root.updateMatrixWorld(true); const q = new THREE.Box3().setFromObject(end === null ? m.root : m.ends[end].o).getBoundingSphere(new THREE.Sphere());
    this.g.position.copy(q.center).negate(); this.rad = q.radius * (end === null ? 0.92 : 1.05); this.goal = { yaw: end === null ? -0.5 : 0.7, pitch: end === null ? 0.7 : 0.5 }; this.yaw = this.goal.yaw - 0.7; this.pitch = this.goal.pitch; this.kick();
  }
  private kick() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }
  private tick = () => {
    this.raf = 0; const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; const z = this.r.getSize(new THREE.Vector2()); if (z.x !== w || z.y !== h) this.r.setSize(w, h, false);
    this.yaw += (this.goal.yaw - this.yaw) * 0.16; this.pitch += (this.goal.pitch - this.pitch) * 0.16; this.c.aspect = w / h; const fit = Math.min(1, w / h), dist = (this.rad / Math.sin((this.c.fov * Math.PI) / 360) / fit) * 0.8; this.c.position.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(dist); this.c.lookAt(0, 0, 0); this.c.updateProjectionMatrix(); this.r.render(this.s, this.c);
    if (Math.abs(this.goal.yaw - this.yaw) + Math.abs(this.goal.pitch - this.pitch) > 2e-3) this.kick();
  };
  destroy() { cancelAnimationFrame(this.raf); this.off(); dispose(this.s); this.s.environment?.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
