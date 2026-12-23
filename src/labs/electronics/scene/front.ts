// Vertical instrument front: built lying flat like the trainer panel, then stood up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DeviceId, PointId } from '../core/types';
import { TERMINALS } from '../core/points';
import { type Control, type Pose, tag } from './device';
import { bncJack, canvas, knob, label, mesh, roundRect, slab, texture } from './kit';

export interface KeySpec { w?: number; h?: number; r?: number; t?: number; text: string | string[]; px?: number; bg?: string; fg?: string; lit?: string; name: string; id: string; value?: Control['value']; press: NonNullable<Control['press']>; draw?: (g: CanvasRenderingContext2D, w: number, h: number) => void }

export class Front {
  readonly panel = new THREE.Group(); readonly controls: Control[] = [];
  private sheet: { c: HTMLCanvasElement; g: CanvasRenderingContext2D }; private tex: THREE.CanvasTexture; private mat: THREE.MeshStandardMaterial;
  private cx = 0; private cy = 0; private row = 0; private SW = 16; private SH = 10;
  constructor(readonly dev: DeviceId, readonly W: number, readonly H: number, res: number) {
    this.sheet = canvas(this.SW * res, this.SH * res); this.sheet.g.scale(res, res); this.tex = texture(this.sheet.c); this.mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.5 });
  }
  px = (x: number) => x - this.W / 2; pz = (z: number) => z - this.H / 2;
  /** stand the panel up: front face at z, bottom at y, leaning back by `lean` */
  stand(root: THREE.Group, y: number, z: number, lean: number) { this.panel.rotation.x = Math.PI / 2 - lean; this.panel.position.set(0, y + (this.H / 2) * Math.cos(lean), z - (this.H / 2) * Math.sin(lean)); root.add(this.panel); this.panel.updateMatrix(); this.base = root; }
  /** group that carries the case; tilted when the front feet are folded out */
  private base = new THREE.Group();
  put(o: THREE.Object3D, x: number, z: number, y = 0) { o.position.set(this.px(x), y, this.pz(z)); this.panel.add(o); return o; }
  add(o: THREE.Object3D, x: number, z: number, c: Omit<Control, 'object'>, y = 0) { this.put(o, x, z, y); const k = { ...c, object: o } as Control; tag(o, k); this.controls.push(k); return o; }

  private cell(w: number, h: number) { if (this.cx + w > this.SW) { this.cx = 0; this.cy += this.row + 0.06; this.row = 0; } const c = { x: this.cx, y: this.cy }; this.cx += w + 0.06; this.row = Math.max(this.row, h); return c; }
  /** key cap with its legend; one draw call per key. `glow` is set for keys with a lamp inside. */
  key(x: number, z: number, k: KeySpec) {
    const w = k.w ?? 1.25, h = k.h ?? 0.75, t = k.t ?? 0.32, { g } = this.sheet, c = this.cell(w, h), bg = k.bg ?? '#e8eaea';
    g.save(); g.beginPath(); g.rect(c.x, c.y, w, h); g.clip(); g.fillStyle = bg; g.fillRect(c.x, c.y, w, h); g.translate(c.x, c.y);
    if (k.draw) k.draw(g, w, h); else { const ls = Array.isArray(k.text) ? k.text : [k.text], p = k.px ?? 0.3; ls.forEach((s, i) => label(g, s, w / 2, h / 2 + (i - (ls.length - 1) / 2) * p * 1.02 + p * 0.04, p, { color: k.fg ?? '#1a1d1f', weight: 600 })); }
    g.restore();
    const U = (u: number) => (c.x + u) / this.SW, V = (v: number) => 1 - (c.y + v) / this.SH;
    const body = slab(roundRect(w, h, k.r ?? 0.18), t, 0.06), top = new THREE.PlaneGeometry(w - 0.14, h - 0.14).rotateX(-Math.PI / 2).translate(0, t + 0.004, 0).toNonIndexed();
    const bu = body.attributes.uv; for (let i = 0; i < bu.count; i++) bu.setXY(i, U(0.02), V(0.02));
    const tu = top.attributes.uv; for (let i = 0; i < tu.count; i++) tu.setXY(i, U(0.07 + tu.getX(i) * (w - 0.14)), V(0.07 + (1 - tu.getY(i)) * (h - 0.14)));
    const m = k.lit ? this.mat.clone() : this.mat; if (k.lit) { m.emissive = new THREE.Color(k.lit); m.emissiveMap = this.tex; m.emissiveIntensity = 0; }
    const o = mesh(mergeGeometries([body.index ? body.toNonIndexed() : body, top])!, m); this.add(o, x, z, { id: k.id, name: k.name, cap: Array.isArray(k.text) ? k.text.join(' ') : k.text, kind: 'button', value: k.value, press: (b) => { this.down = o; this.downT = 0.13; k.press(b); } });
    return { o, lamp: (on: boolean) => { if (k.lit) m.emissiveIntensity = on ? 1.1 : 0; } };
  }
  private down: THREE.Object3D | null = null; private downT = 0;
  /** travel of the key pressed last */
  tick(dt: number) { if (!this.down) return false; this.downT -= dt; this.down.position.y = this.downT > 0 ? -0.12 : 0; if (this.downT <= 0) this.down = null; return true; }
  dial(x: number, z: number, r: number, h: number, c: Omit<Control, 'object' | 'kind'>, o: { color?: string; ring?: string } = {}) {
    const g = new THREE.Group(); g.add(knob(r, h, { color: o.color ?? '#e6e7e5', pointer: o.ring ?? '#7e8588', flutes: Math.round(r * 30) })); this.add(g, x, z, { ...c, kind: 'knob' }); return g;
  }
  jacks(ring?: Record<string, string>) {
    for (const t of TERMINALS) if (t.device === this.dev && t.jack === 'bnc') { const j = bncJack(); void ring; j.traverse((o) => { o.userData.terminal = t.id; }); this.put(j, t.x, t.z, 0); }
  }
  terminal(id: PointId): Pose | null {
    const t = TERMINALS.find((x) => x.id === id && x.device === this.dev); if (!t) return null;
    return { pos: new THREE.Vector3(this.px(t.x), t.jack === 'bnc' ? 0.35 : 0.42, this.pz(t.z)).applyMatrix4(this.panel.matrix).applyMatrix4(this.base.matrix), dir: new THREE.Vector3(0, 1, 0).applyEuler(this.panel.rotation).applyEuler(this.base.rotation) };
  }
  done() { this.tex.needsUpdate = true; this.panel.traverse((o) => { o.userData.device = this.dev; }); }
}
/** stand a case on its rear feet and two folded-out front legs */
export function tilted(root: THREE.Group, angle: number, back: number, x: number, len: number, mat: THREE.Material) {
  const g = new THREE.Group(); g.rotation.x = -angle; g.position.y = Math.sin(angle) * back; g.updateMatrix(); root.add(g);
  for (const k of [-x, x]) root.add(mesh(new THREE.BoxGeometry(2.4, len, 0.5), mat, [k, len / 2, back - 1.6], [0.25, 0, 0]));
  return g;
}
/** a lit display that shows a canvas */
export function screen(w: number, h: number, c: HTMLCanvasElement) {
  const t = texture(c), m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false }), o = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), m);
  return { o, t };
}
