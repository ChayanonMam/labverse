// Small pictures of the real 3D models, for the component drawer, and a turntable for the equipment library.
import * as THREE from 'three';
import { type Bench, type DeviceId, type Part, defaultBench } from '../core/types';
import { PARTS } from '../core/parts';
import { PITCH } from '../core/board';
import { buildPart } from './partmodels';
import { environment } from './room';
import { dispose } from './kit';
import { BUILD } from './build';
import type { Device } from './device';

const cache = new Map<string, string>(), wait: { key: string; type: string; o: Partial<Part>; ok: (s: string) => void }[] = [];
let gl: { r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera } | null = null, idle = 0, busy = false;
const W = 176, H = 132;
function open() {
  if (gl) return gl; const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  const s = new THREE.Scene(); s.environment = environment(r); s.environmentIntensity = 0.75; const k = new THREE.DirectionalLight('#fff4e2', 2.6); k.position.set(-4, 7, 4); s.add(k); return (gl = { r, s, c: new THREE.PerspectiveCamera(24, W / H, 0.1, 100) });
}
function draw(type: string, o: Partial<Part>): string {
  const { r, s, c } = open(), d = PARTS.get(type)!, dip = d.pkg === 'dip', p: Part = { id: 't', type, value: d.def, variant: d.variants?.[0].key, pins: [], ...o };
  const L = d.flex ? 4 : 0, pts = d.foot.map(([R, C], i) => (L ? new THREE.Vector3(0, 0, i ? L * PITCH : 0) : new THREE.Vector3(C * PITCH, 0, R * PITCH))), m = buildPart(p, pts);
  m.root.rotation.y = dip || d.pkg === 'seg' ? 0 : Math.PI / 2 - 0.35; const g = new THREE.Group(); g.add(m.root); s.add(g); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g), q = b.getBoundingSphere(new THREE.Sphere()), a = dip ? [0.55, 1.05] : d.pkg === 'seg' ? [0.2, 1.25] : [0.25, 0.62], dist = (q.radius / Math.sin((c.fov * Math.PI) / 360)) * 0.86;
  c.position.set(q.center.x + dist * Math.sin(a[0]) * Math.cos(a[1]), q.center.y + dist * Math.sin(a[1]), q.center.z + dist * Math.cos(a[0]) * Math.cos(a[1])); c.lookAt(q.center); r.render(s, c); const u = r.domElement.toDataURL('image/png'); s.remove(g); dispose(g); return u;
}
function pump() {
  const j = wait.shift(); if (!j) { busy = false; clearTimeout(idle); idle = window.setTimeout(() => { if (!busy && gl) { gl.s.environment?.dispose(); gl.r.dispose(); gl.r.forceContextLoss(); gl = null; } }, 4000); return; }
  if (!cache.has(j.key)) try { cache.set(j.key, draw(j.type, j.o)); } catch { cache.set(j.key, ''); } j.ok(cache.get(j.key)!); setTimeout(pump, 0);
}
export const thumbKey = (type: string, o: Partial<Part> = {}) => [type, o.value, o.variant].join('|');
export const thumbNow = (key: string) => cache.get(key);
export function thumb(type: string, o: Partial<Part> = {}): Promise<string> { const key = thumbKey(type, o), h = cache.get(key); if (h !== undefined) return Promise.resolve(h); return new Promise((ok) => { wait.push({ key, type, o, ok }); if (!busy) { busy = true; setTimeout(pump, 0); } }); }

/** one instrument on a turntable; it draws only while something moves */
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
    this.g.clear(); if (this.dev) dispose(this.dev.root); const d = (this.dev = BUILD[id](60)); d.root.position.set(0, 0, 0); d.root.rotation.set(0, 0, 0); this.g.add(d.root); for (let i = 0; i < 40; i++) d.render(null, this.b, 0.05);
    const q = new THREE.Box3().setFromObject(this.g).getBoundingSphere(new THREE.Sphere()); this.g.position.set(-q.center.x, -q.center.y, -q.center.z); this.rad = q.radius; this.goal = { yaw: id === 'trainer' ? 0.35 : -0.45, pitch: id === 'trainer' || id === 'meter' ? 0.85 : 0.35 }; this.yaw = this.goal.yaw - 0.6; this.pitch = this.goal.pitch; this.kick();
  }
  private kick() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }
  private tick = () => {
    this.raf = 0; const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; const z = this.r.getSize(new THREE.Vector2()); if (z.x !== w || z.y !== h) this.r.setSize(w, h, false);
    this.yaw += (this.goal.yaw - this.yaw) * 0.16; this.pitch += (this.goal.pitch - this.pitch) * 0.16; this.c.aspect = w / h; const fit = Math.min(1, w / h), dist = (this.rad / Math.sin((this.c.fov * Math.PI) / 360) / fit) * 0.8; this.c.position.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(dist); this.c.lookAt(0, 0, 0); this.c.updateProjectionMatrix(); this.r.render(this.s, this.c);
    if (Math.abs(this.goal.yaw - this.yaw) + Math.abs(this.goal.pitch - this.pitch) > 2e-3) this.kick();
  };
  destroy() { cancelAnimationFrame(this.raf); this.off(); dispose(this.s); this.s.environment?.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
