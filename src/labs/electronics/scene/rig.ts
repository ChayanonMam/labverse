// Camera: orbit, first person, top-down and equipment focus share one set of smoothed parameters.
import * as THREE from 'three';
import type { CamState } from '../state/project';
import { clamp } from './device';

export class Rig {
  mode: CamState['mode'] = 'bench';
  focus: string | null = null;
  readonly goal = { t: new THREE.Vector3(2, 4, 0), yaw: 0.18, pitch: 0.62, dist: 96 };
  private now = { t: this.goal.t.clone(), yaw: 0.5, pitch: 0.5, dist: 150 };
  private fov = 38; private settle = 1;
  /** pixels covered by panels at the left, right and bottom; the view is composed in what is left */
  readonly inset = { l: 0, r: 0, b: 0 }; private cover = { l: 0, r: 0, b: 0 };
  /** eye position in first person */
  constructor(readonly cam: THREE.PerspectiveCamera) {}

  dir(yaw = this.goal.yaw, pitch = this.goal.pitch) { return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); }
  set(mode: CamState['mode'], g: { t: THREE.Vector3; yaw: number; pitch: number; dist: number }, focus: string | null = null) {
    this.mode = mode; this.focus = focus; this.goal.t.copy(g.t); this.goal.pitch = g.pitch; this.goal.dist = g.dist;
    this.goal.yaw = g.yaw + 2 * Math.PI * Math.round((this.now.yaw - g.yaw) / (2 * Math.PI)); this.settle = 1; this.fov = mode === 'first' ? 58 : 38;
  }
  jump() { this.cover = { ...this.inset }; this.now.t.copy(this.goal.t); Object.assign(this.now, { yaw: this.goal.yaw, pitch: this.goal.pitch, dist: this.goal.dist }); }
  rotate(dx: number, dy: number) {
    const g = this.goal; this.settle = 0;
    if (this.mode === 'first') { // turn the head: keep the eye, move the target
      const eye = g.t.clone().addScaledVector(this.dir(), g.dist);
      g.yaw -= dx * 0.0032; g.pitch = clamp(g.pitch + dy * 0.0032, -0.5, 1.35); g.t.copy(eye).addScaledVector(this.dir(), -g.dist);
    } else { g.yaw -= dx * 0.0055; g.pitch = clamp(g.pitch + dy * 0.0055, 0.06, 1.52); }
  }
  /** move sideways and up/down on screen by pixels */
  pan(dx: number, dy: number, h: number) {
    const g = this.goal, k = (2 * g.dist * Math.tan((this.cam.fov * Math.PI) / 360)) / h, s = Math.sin(g.yaw), c = Math.cos(g.yaw), sp = Math.sin(g.pitch); this.settle = 0;
    g.t.x += -dx * k * c - (dy * k * s) / Math.max(0.35, sp); g.t.z += dx * k * s - (dy * k * c) / Math.max(0.35, sp); this.bound();
  }
  zoom(f: number, toward?: THREE.Vector3) {
    const g = this.goal, d0 = g.dist; this.settle = 0;
    if (this.mode === 'first') { this.walk(0, (1 - f) * 60); return; }
    g.dist = clamp(g.dist * f, 6, 210);
    if (toward) g.t.lerp(toward, clamp(1 - g.dist / d0, -0.3, 1) * 0.9);
    this.bound();
  }
  walk(right: number, ahead: number) {
    const g = this.goal, s = Math.sin(g.yaw), c = Math.cos(g.yaw); this.settle = 0;
    g.t.x += right * c - ahead * s; g.t.z += -right * s - ahead * c;
    if (this.mode === 'first') { const e = g.t.clone().addScaledVector(this.dir(), g.dist), x = clamp(e.x, -150, 170), z = clamp(e.z, 44, 165); g.t.x += x - e.x; g.t.z += z - e.z; } else this.bound();
  }
  private bound() { const t = this.goal.t; t.x = clamp(t.x, -90, 95); t.z = clamp(t.z, -45, 50); }
  update(dt: number, W: number, H: number): boolean {
    const n = this.now, g = this.goal, k = 1 - Math.exp(-dt * (this.settle ? 5 : 16));
    const o = this.cover, u = this.inset, slide = Math.abs(u.l - o.l) + Math.abs(u.r - o.r) + Math.abs(u.b - o.b), q = 1 - Math.exp(-dt * 11); o.l += (u.l - o.l) * q; o.r += (u.r - o.r) * q; o.b += (u.b - o.b) * q;
    const wide = this.mode === 'first' ? 1 : Math.max(1, Math.min(W > 760 ? 1.7 : 9, ((W < H * 0.8 && o.b < H * 0.3 ? 0.98 : 1.35) * H) / Math.max(80, W - o.l - o.r)), (0.82 * H) / Math.max(80, H - o.b));
    const d = (slide > 0.4 ? 1 : 0) + n.t.distanceTo(g.t) + Math.abs(n.yaw - g.yaw) * 20 + Math.abs(n.pitch - g.pitch) * 20 + Math.abs(n.dist - g.dist) + Math.abs(this.cam.fov - this.fov);
    n.t.lerp(g.t, k); n.yaw += (g.yaw - n.yaw) * k; n.pitch += (g.pitch - n.pitch) * k; n.dist += (g.dist - n.dist) * k;
    this.cam.fov += (this.fov - this.cam.fov) * k; this.cam.aspect = W / H;
    this.cam.position.copy(n.t).addScaledVector(this.dir(n.yaw, n.pitch), n.dist * wide);
    if (this.mode !== 'first') this.cam.position.y = Math.max(1.5, this.cam.position.y);
    this.cam.position.x = clamp(this.cam.position.x, -260, 262); this.cam.position.z = Math.min(360, this.cam.position.z);
    const near = clamp(n.dist * 0.04, 0.3, 4); this.cam.near = near; this.cam.far = 900;
    this.cam.up.set(0, 1, 0); if (n.pitch > 1.45) this.cam.up.set(-Math.sin(n.yaw), 0.05, -Math.cos(n.yaw));
    this.cam.lookAt(n.t); if (o.l > 0.3 || o.r > 0.3 || o.b > 0.3) this.cam.setViewOffset(W, H, (o.r - o.l) / 2, o.b / 2, W, H); else this.cam.clearViewOffset(); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    return d > 0.004;
  }
  save(): CamState { const g = this.goal; return { mode: this.mode, focus: this.focus, target: [+g.t.x.toFixed(2), +g.t.y.toFixed(2), +g.t.z.toFixed(2)], yaw: +g.yaw.toFixed(3), pitch: +g.pitch.toFixed(3), dist: +g.dist.toFixed(1) }; }
}
