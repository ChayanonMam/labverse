// The 3D laboratory: owns the renderer, turns pointer events into changes of the bench state, and
// redraws whatever the state and the simulator say. It holds no electrical knowledge.
import * as THREE from 'three';
import type { Bench, Cable, DeviceId, Part, PointId } from '../core/types';
import { PARTS, partLabel } from '../core/parts';
import { CABLE_ENDS, PANEL, TERMINALS, fits, groupOf, pointLabel } from '../core/points';
import { BOARD_L, BOARD_W, HOLES, PITCH, nearestHole, offsetHole } from '../core/board';
import type { SimClient } from '../engine/client';
import { type Settings, capacity, occupancy, useLab } from '../state/store';
import { useHud } from '../state/hud';
import { fx } from '../state/fx';
import { ops } from '../state/ops';
import { type Control, type Device, type Pose, clamp } from './device';
import { INSTRUMENTS } from '../registry';
import { BOARD_T } from './trainer';
import { BUILD } from './build';
import { BENCH, environment, makeRoom, type Room } from './room';
import { type PartModel, buildPart } from './partmodels';
import { CableModel } from './cables';
import { Rig } from './rig';
import { Post } from './post';
import { dispose, flatten, setDetail } from './kit';

interface Aim { id: PointId | null; point: THREE.Vector3; device: Device | null; bench: boolean }
interface Hit { ctl?: Control; part?: string; lead?: number; cable?: string; end?: number; device?: Device; terminal?: PointId; point: THREE.Vector3 }
type Drag =
  | { k: 'cam' | 'pan' }
  | { k: 'knob'; c: Control; acc: number; moved: boolean; key: string }
  | { k: 'hold'; c: Control }
  | { k: 'tap'; hit: Hit }
  | { k: 'carry' }
  | { k: 'device'; d: Device; off: THREE.Vector3; key: string };

const PRESET = {
  low: { dpr: 1, shadow: 1024, tex: 48, ao: 0, msaa: 0 }, medium: { dpr: 1.5, shadow: 2048, tex: 72, ao: 0, msaa: 0 },
  high: { dpr: 2, shadow: 2048, tex: 100, ao: 10, msaa: 4 }, ultra: { dpr: 2.5, shadow: 4096, tex: 128, ao: 18, msaa: 4 },
};
const BX = PANEL.boardX - PANEL.w / 2, BZ = PANEL.boardZ - PANEL.d / 2, BHX = BOARD_W / 2 + 0.1, BHZ = BOARD_L / 2 + 0.1;
const OK = new THREE.Color('#56d6e7'), BAD = new THREE.Color('#f0693c'), DOT = new THREE.Color('#f6be68');
const lab = () => useLab.getState();

export class World {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(38, 1, 1, 900);
  readonly rig = new Rig(this.cam);
  devices = new Map<DeviceId, Device>();
  private room: Room; private sun = new THREE.DirectionalLight('#fff4e2', 2.5); private post: Post | null = null;
  private parts = new Map<string, { sig: string; m: PartModel }>(); private cables = new Map<string, { sig: string; m: CableModel }>();
  private loose = new THREE.Group(); private wires = new THREE.Group(); private marks: THREE.InstancedMesh; private dots: THREE.InstancedMesh;
  private ray = new THREE.Raycaster(); private ptr = new Map<number, { x: number; y: number }>(); private drag: Drag | null = null; private down = { x: 0, y: 0, t: 0, id: -1, touch: false };
  private aim: Aim | null = null; private hover: { x: number; y: number } | null = null; private lastTap = { t: 0, x: 0, y: 0 };
  private glow = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private need = 3; private last = 0; private alive = true; private scale = 1; private slow = 0; private frames = { n: 0, t: 0 }; private keys = new Set<string>();
  private panelY = 8; private off: (() => void)[] = []; private W = 1; private H = 1; private quality: Settings['quality']; private seq = -1; private synced: Bench | null = null; private camSaved = 0;

  /** the graphics driver took the picture away; the world is dead and a new one must be built on a new canvas */
  lost = false;
  constructor(readonly el: HTMLCanvasElement, readonly sim: SimClient, open: (w: 'parts' | 'wires' | 'doc') => void, private onLost: () => void = () => {}) {
    const s = lab().settings; this.quality = s.quality; const P = PRESET[s.quality]; setDetail(s.quality);
    this.r = new THREE.WebGLRenderer({ canvas: el, antialias: !P.ao, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true; this.r.shadowMap.autoUpdate = false; this.r.shadowMap.needsUpdate = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 0.92; this.r.info.autoReset = false;
    this.scene.environment = environment(this.r); this.scene.environmentIntensity = 0.62; this.scene.background = new THREE.Color('#aeb6b6');
    this.sun.position.set(-95, 120, 62); this.sun.target.position.set(6, 0, 0); this.sun.castShadow = true;
    const c = this.sun.shadow.camera; c.left = -92; c.right = 92; c.top = 62; c.bottom = -62; c.near = 20; c.far = 320; this.sun.shadow.mapSize.set(P.shadow, P.shadow); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight('#eef5fa', '#6e6a60', 0.55));
    const maxTex = Math.min(this.r.capabilities.maxTextureSize, 4096), res = Math.min(P.tex, maxTex / 34);
    this.room = makeRoom(open);
    for (const d of INSTRUMENTS.map((i) => BUILD[i.id](res))) { flatten(d.root, d.controls.map((c) => c.object)); this.devices.set(d.id, d); this.scene.add(d.root); }
    this.scene.add(this.room.root, this.loose, this.wires);
    const ring = new THREE.TorusGeometry(0.13, 0.028, 8, 26); ring.rotateX(Math.PI / 2);
    this.marks = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ toneMapped: false, depthTest: false, transparent: true }), 20); this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.05, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: DOT, toneMapped: false }), 104);
    for (const m of [this.marks, this.dots]) { m.count = 0; m.frustumCulled = false; m.raycast = () => {}; m.renderOrder = 5; this.scene.add(m); }
    this.marks.setColorAt(0, OK); this.panelY = this.frame('panel').position.y;
    this.setPost();
    this.listen();
    ops.rotate = () => { this.rotateHeld(); this.sync(); };
    this.sync(true); this.applyCam(true);
    requestAnimationFrame(this.loop);
  }

  // ------------------------------------------------------------------ state -> scene
  private frame(id: string) { return this.devices.get('trainer')!.root.getObjectByName(id)!; }
  private setPost() {
    this.post?.dispose(); this.post = null; const P = PRESET[this.quality];
    if (P.ao) this.post = new Post(this.r, P.ao, P.msaa);
    if (this.sun.shadow.mapSize.x !== P.shadow) { this.sun.shadow.mapSize.set(P.shadow, P.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.r.shadowMap.needsUpdate = true;
    this.resize(true);
  }
  resize(force = false) {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; if (!force && w === this.W && h === this.H) return;
    this.W = w; this.H = h; const dpr = Math.min(devicePixelRatio, PRESET[this.quality].dpr) * this.scale;
    this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.post?.size(Math.floor(w * dpr), Math.floor(h * dpr)); this.need = 3;
  }
  private applyCam(jump = false) {
    const s = lab(), { mode, focus, seq } = s.cam; if (seq === this.seq) return; const first = this.seq < 0; this.seq = seq;
    const T = this.devices.get('trainer')!, sv = s.project.camera;
    if ((first || jump) && sv && sv.mode === mode && sv.focus === focus) this.rig.set(mode, { t: new THREE.Vector3(...sv.target), yaw: sv.yaw, pitch: sv.pitch, dist: sv.dist }, focus);
    else if (mode === 'bench') { const tall = this.el.clientWidth < this.el.clientHeight * 0.8; this.rig.set('bench', { t: new THREE.Vector3(tall ? 3 : 1, 3, tall ? -8 : -4), yaw: 0, pitch: tall ? 1 : 0.7, dist: 104 }); } // an upright phone looks down more steeply to fill its height
    else if (mode === 'first') { const eye = new THREE.Vector3(-3, 50, 74), yaw = 0, pitch = 0.62, dist = 20; this.rig.set('first', { t: eye.addScaledVector(this.rig.dir(yaw, pitch), -dist), yaw, pitch, dist }); }
    else if (mode === 'top') { const c = T.root.localToWorld(T.terminal('t1.32.j')!.pos.clone()); this.rig.set('top', { t: c, yaw: (lab().project.bench.place.trainer.ry * Math.PI) / 180, pitch: 1.5, dist: 34 }); }
    else { const d = this.devices.get(focus as DeviceId); if (d) this.rig.set('focus', { t: d.root.localToWorld(d.view.target.clone()), yaw: (lab().project.bench.place[d.id].ry * Math.PI) / 180 + d.view.yaw, pitch: d.view.pitch, dist: d.view.dist }, focus); }
    if (first) { this.rig.goal.dist += 0; } this.need = 90;
  }

  /** seat of a point in world space */
  pose(id: PointId, tilt = 0, side = 1): Pose | null {
    for (const d of this.devices.values()) {
      const p = d.terminal(id); if (!p) continue;
      const pos = d.root.localToWorld(p.pos), dir = p.dir.applyQuaternion(d.root.quaternion);
      if (tilt) dir.add(new THREE.Vector3(side * 0.5 * tilt, 0, tilt)).normalize();
      return { pos, dir };
    }
    return null;
  }
  private endPose(c: Cable, i: number): Pose {
    const h = lab().hold, conn = CABLE_ENDS[c.kind][i].conn, held = h?.kind === 'end' && h.id === c.id && h.end === i, tilt = conn === 'clip' ? 0.62 : 0, side = i === 2 ? -1 : 1;
    if (held && this.aim) {
      if (this.aim.id && fits(conn, this.aim.id)) { const p = this.pose(this.aim.id, tilt, side)!; p.pos.addScaledVector(p.dir, 0.75); return p; }
      return { pos: this.aim.point.clone().add(new THREE.Vector3(0, 1.4, 0)), dir: conn === 'bnc' ? new THREE.Vector3(0, 0.25, 1).normalize() : new THREE.Vector3(0.15, 1, 0.3).normalize() };
    }
    const e = c.ends[i], p = e.at && this.pose(e.at, tilt, side); if (p) return p;
    const r = e.rest ?? [46, 0, 8]; const a = i * 1.1 + 0.5; return { pos: new THREE.Vector3(r[0], conn === 'bnc' ? 0.7 : 0.35, r[2]), dir: new THREE.Vector3(Math.cos(a), 0.02, -Math.sin(a)).normalize() };
  }

  /** where the pins of a part are now, or would be if it were let go */
  private partPins(p: Part): { on: THREE.Object3D; pts: THREE.Vector3[]; sig: string } {
    const h = lab().hold, held = h && h.kind !== 'end' && h.id === p.id ? h : null, panel = this.frame('panel'), T = this.devices.get('trainer')!, def = PARTS.get(p.type)!;
    const seat = (id: PointId) => panel.worldToLocal(T.root.localToWorld(T.terminal(id)!.pos));
    const spread = (o: THREE.Vector3, from: number, rot = 0) => def.foot.map(([r, c]) => { const [R, C] = turn([r - def.foot[from][0], c - def.foot[from][1]], rot); return new THREE.Vector3(o.x + C * PITCH, o.y, o.z + R * PITCH); });
    let pts: THREE.Vector3[];
    if (held && this.aim) {
      const lift = 0.55, at = this.aim.device?.id === 'trainer' || this.aim.id ? panel.worldToLocal(this.aim.point.clone()) : null;
      if (held.kind === 'lead') { pts = p.pins.map((q, i) => (i === held.pin ? (this.aim!.id ? seat(this.aim!.id) : at ?? panel.worldToLocal(this.aim!.point.clone())).setY(0.85 + lift) : q ? seat(q) : new THREE.Vector3())); return { on: panel, pts, sig: 'h' + pts.map(vs).join() }; }
      if (at) { const pins = this.partTarget(p, held.rot); pts = pins && pins[0] && !def.flex ? pins.map((q) => (q ? seat(q) : new THREE.Vector3())) : pins?.[0] ? spread(seat(pins[0]), 0, held.rot) : spread(at.setY(0.85), 0, held.rot); for (const q of pts) q.y += lift; if (pts.every((q) => q.lengthSq() > 0.1)) return { on: panel, pts, sig: 'h' + pts.map(vs).join() }; }
      pts = spread(this.aim.point.clone().setY(this.aim.point.y + 1.2), 0, held.rot); return { on: this.loose, pts, sig: 'f' + pts.map(vs).join() };
    }
    const n = p.pins.findIndex(Boolean);
    if (n >= 0) { const g = spread(seat(p.pins[n]!), n); pts = p.pins.map((q, i) => (q ? seat(q) : g[i].setY(g[i].y + 0.4))); return { on: panel, pts, sig: 'b' + pts.map(vs).join() }; }
    const r = p.rest ?? [46, 0, 8]; pts = spread(new THREE.Vector3(r[0], 0.46, r[2]), 0); return { on: this.loose, pts, sig: 'r' + pts.map(vs).join() };
  }
  /** holes the held part would go into; entries are null where there is no hole */
  private partTarget(p: Part, rot: number): (PointId | null)[] | null {
    const a = this.aim, def = PARTS.get(p.type)!; if (!a || a.device?.id !== 'trainer') return null;
    if (def.flex) return a.id ? [a.id] : null;
    // aim with the middle of the package
    const board = this.frame('board'), q = board.worldToLocal(a.point.clone()), f = def.foot.map((x) => turn(x, rot)), mr = f.reduce((s, x) => s + x[0], 0) / f.length, mc = f.reduce((s, x) => s + x[1], 0) / f.length;
    // nearest position where every pin meets a hole, so a chip settles across the centre groove by itself
    const ox = q.x - mc * PITCH, oz = q.z - mr * PITCH; let best: (PointId | null)[] | null = null, bd = PITCH * 4.6;
    for (let dc = -5; dc <= 5; dc++) for (let dr = -2; dr <= 2; dr++) {
      const h = nearestHole(ox + dc * PITCH, oz + dr * PITCH, PITCH * 0.75); if (!h || !/^t/.test(h.id)) continue;
      const d = Math.hypot(h.x - ox, h.z - oz); if (d >= bd) continue;
      const ids = f.map(([r, c]) => offsetHole(h.id, r - f[0][0], c - f[0][1])); if (ids.every(Boolean)) { best = ids; bd = d; }
    }
    if (best) return best;
    const h = nearestHole(ox, oz, PITCH * 1.6); return h && /^t/.test(h.id) ? f.map(([r, c]) => offsetHole(h.id, r - f[0][0], c - f[0][1])) : null;
  }

  sync(force = false) {
    const s = lab(), b = s.project.bench; this.need = Math.max(this.need, 3); this.r.shadowMap.needsUpdate = true;
    if (force || b !== this.synced) {
      this.synced = b;
      for (const d of this.devices.values()) { const p = b.place[d.id]; d.root.position.set(p.x, 0, p.z); d.root.rotation.y = (p.ry * Math.PI) / 180; d.root.updateMatrixWorld(true); d.sync(b); }
    }
    this.syncLoose(b); this.marksFor(b); this.highlight();
  }
  private syncLoose(b: Bench) {
    const seen = new Set<string>();
    for (const p of b.parts) {
      seen.add(p.id); const w = this.partPins(p), sig = [p.type, p.value, p.variant, p.damaged, w.sig].join('|'); let e = this.parts.get(p.id);
      if (!e || e.sig !== sig) { if (e) this.dropPart(p.id); const m = buildPart(p, w.pts); w.on.add(m.root); e = { sig, m }; this.parts.set(p.id, e); m.render?.(this.sim.frame?.stats, b.sim.running); }
      e.m.pose?.(p.state ?? (PARTS.get(p.type)!.pkg === 'trim' ? 0.5 : 0));
    }
    for (const id of [...this.parts.keys()]) if (!seen.has(id)) this.dropPart(id);
    seen.clear();
    for (const c of b.cables) {
      seen.add(c.id); const sig = c.kind + c.color; let e = this.cables.get(c.id);
      if (!e || e.sig !== sig) { if (e) this.dropCable(c.id); e = { sig, m: new CableModel(c) }; this.cables.set(c.id, e); this.wires.add(e.m.root); }
      e.m.place(c.ends.map((_, i) => this.endPose(c, i)), c.atten);
    }
    for (const id of [...this.cables.keys()]) if (!seen.has(id)) this.dropCable(id);
  }
  private dropPart(id: string) { const e = this.parts.get(id)!; this.unglow(); e.m.root.removeFromParent(); dispose(e.m.root); e.m.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && (o.userData.own || m.userData?.own)) { m.map?.dispose(); m.dispose(); } }); this.parts.delete(id); }
  private dropCable(id: string) { const e = this.cables.get(id)!; this.unglow(); e.m.root.removeFromParent(); dispose(e.m.root); e.m.dispose(); this.cables.delete(id); }

  private unglow() { for (const [m, mat] of this.glow) m.material = mat; this.glow.clear(); }
  private highlight() {
    this.unglow(); const { sel } = lab(); if (!sel) return;
    const root = sel.kind === 'part' ? this.parts.get(sel.id)?.m.root : this.cables.get(sel.id)?.m.root;
    root?.traverse((o) => { const m = o as THREE.Mesh, mat = m.material as THREE.MeshStandardMaterial; if (!m.isMesh || !mat?.isMeshStandardMaterial) return; this.glow.set(m, m.material); const c = mat.clone(); c.emissive = OK.clone(); c.emissiveIntensity = 0.3; m.material = c; });
  }
  /** rings on the holes in question, dots on the holes joined to them inside the board */
  private marksFor(b: Bench) {
    const h = lab().hold, m = new THREE.Matrix4(); let n = 0, k = 0; const put = (id: PointId, ok: boolean) => { const p = this.pose(id); if (!p || n >= 20) return; m.compose(p.pos.addScaledVector(p.dir, 0.03), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.dir), new THREE.Vector3(1, 1, 1)); const wide = /\.(ch\d|ext|bnc\d)$/.test(id) ? 5 : /ban|^d\./.test(id) ? 3.4 : 1; if (wide > 1) m.scale(new THREE.Vector3(wide, 1, wide)); this.marks.setMatrixAt(n, m); this.marks.setColorAt(n++, ok ? OK : BAD); };
    if (h && this.aim) {
      const occ = occupancy(b); let ids: (PointId | null)[] = [];
      if (h.kind === 'end') { if (this.aim.id) ids = [this.aim.id]; const c = b.cables.find((x) => x.id === h.id); if (c && ids[0]) put(ids[0], !this.endProblem(c, h.end, ids[0], occ)); }
      else { const p = b.parts.find((x) => x.id === h.id)!; ids = h.kind === 'lead' ? [this.aim.id] : this.partTarget(p, h.rot) ?? []; for (const id of ids) if (id) put(id, !this.pinProblem(id, occ)); }
      if (lab().settings.showRow) for (const id of ids) if (id && /^[tr]\d/.test(id) && k < 100) { const g = groupOf(id); for (const q of HOLES) if (q.group === g && q.id !== id && k < 104) { const p = this.pose(q.id)!; m.compose(p.pos.addScaledVector(p.dir, 0.02), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.dir), new THREE.Vector3(1, 1, 1)); this.dots.setMatrixAt(k++, m); } }
    }
    this.marks.count = n; this.dots.count = k; this.marks.instanceMatrix.needsUpdate = this.dots.instanceMatrix.needsUpdate = true; if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ rules for plugging
  private endProblem(c: Cable, end: number, id: PointId, occ: Map<PointId, number>): string | null {
    const s = CABLE_ENDS[c.kind][end];
    if (!fits(s.conn, id)) return `${s.label} เสียบกับ ${pointLabel(id)} ไม่ได้ (หัวต่อคนละแบบ)`;
    return (occ.get(id) ?? 0) >= capacity(id) ? `${pointLabel(id)} มีอุปกรณ์เสียบอยู่แล้ว` : null;
  }
  private pinProblem(id: PointId | null, occ: Map<PointId, number>): string | null {
    if (!id) return 'ขาบางขาไม่ตรงรู'; if (!/^[tr]\d/.test(id) && !/^m\./.test(id)) return 'เสียบขาอุปกรณ์ที่นี่ไม่ได้'; if (/\.(bnc\d|ban\d)$/.test(id)) return 'เสียบขาอุปกรณ์ที่นี่ไม่ได้';
    return (occ.get(id) ?? 0) >= capacity(id) ? `${pointLabel(id)} มีอุปกรณ์เสียบอยู่แล้ว` : null;
  }
  /** let go of what is held at the present aim. Returns false when it stays in the hand. */
  private place(strict = false): boolean {
    const s = lab(), h = s.hold, a = this.aim; if (!h || !a) return false;
    const b = s.project.bench, occ = occupancy(b), bad = (t: string) => { s.toast({ kind: 'warn', text: t }); fx.play('deny'); return false; };
    const onTable = a.bench && !a.id, rest = (): [number, number, number] => [+clamp(a.point.x, BENCH.x0 + 4, BENCH.x1 - 4).toFixed(1), 0, +clamp(a.point.z, -25, 34).toFixed(1)];
    if (h.kind === 'end') {
      const c = b.cables.find((x) => x.id === h.id)!;
      if (a.id) { const e = this.endProblem(c, h.end, a.id, occ); if (e) return bad(e); } else if (!onTable) return strict ? false : bad('ยังไม่ตรงช่องเสียบ ขยับเข้าใกล้หรือซูมเข้าอีก');
      s.edit((n) => { const e = n.cables.find((x) => x.id === h.id)!.ends[h.end]; e.at = a.id; if (!a.id) e.rest = rest(); }, null);
      fx.play(a.id ? 'plug' : 'drop'); fx.buzz(a.id ? 12 : 6);
      const nx = h.fresh ? CABLE_ENDS[c.kind].findIndex((_, i) => i > h.end) : -1;
      if (nx > 0) { useLab.setState({ hold: { ...h, end: nx } }); return true; }
      const rep = s.repeat; s.drop(); if (rep && a.id) lab().takeCable(rep.kind, rep.color, true);
      return true;
    }
    const p = b.parts.find((x) => x.id === h.id)!, def = PARTS.get(p.type)!;
    if (h.kind === 'lead') {
      if (!a.id) return bad('ยังไม่ตรงรูเสียบ'); const e = this.pinProblem(a.id, occ); if (e) return bad(e);
      const o = p.pins.find((q, i) => q && i !== h.pin); if (o && this.pose(o)!.pos.distanceTo(this.pose(a.id)!.pos) > (p.type === 'led' || p.type === 'elco' || p.type === 'cap' ? 2.4 : 4.6)) return bad('ขาอุปกรณ์สั้นเกินไป เลือกรูที่ใกล้กว่านี้');
      s.edit((n) => { n.parts.find((x) => x.id === h.id)!.pins[h.pin] = a.id; }, null); fx.play('plug'); fx.buzz(12); s.drop(); return true;
    }
    if (onTable) { s.edit((n) => { const q = n.parts.find((x) => x.id === h.id)!; q.pins = q.pins.map(() => null); q.rest = rest(); }, null); fx.play('drop'); s.drop(); return true; }
    const t = this.partTarget(p, h.rot); if (!t) return strict ? false : bad('ขยับมาที่บอร์ดทดลองหรือวางบนโต๊ะ');
    for (const id of t) { const e = this.pinProblem(id, occ); if (e) return bad(e); }
    s.edit((n) => { const q = n.parts.find((x) => x.id === h.id)!; q.pins = def.flex ? [t[0], null] : t; }, null); fx.play('plug'); fx.buzz(12);
    if (def.flex) useLab.setState({ hold: { kind: 'lead', id: h.id, pin: 1, fresh: h.fresh } }); else s.drop();
    return true;
  }
  /** lift something off the board; its connection opens at once */
  private grab(hit: Hit): boolean {
    const s = lab(); if (s.project.bench.sim === undefined) return false;
    if (hit.cable !== undefined && hit.end !== undefined) { s.pick({ kind: 'end', id: hit.cable, end: hit.end, fresh: false }); s.edit((n) => { n.cables.find((c) => c.id === hit.cable)!.ends[hit.end!].at = null; }, null); fx.play('unplug'); fx.buzz(8); return true; }
    if (hit.part) {
      const p = s.project.bench.parts.find((x) => x.id === hit.part)!, two = PARTS.get(p.type)!.flex && p.pins.every(Boolean);
      const lead = two && hit.lead !== undefined ? hit.lead : null;
      s.pick(lead !== null ? { kind: 'lead', id: p.id, pin: lead, fresh: false } : { kind: 'part', id: p.id, rot: rotOf(p), fresh: false });
      s.edit((n) => { const q = n.parts.find((x) => x.id === p.id)!; q.pins = q.pins.map((z, i) => (lead === null || i === lead ? null : z)); }, null); fx.play('unplug'); fx.buzz(8); return true;
    }
    return false;
  }
  rotateHeld() { const s = lab(), h = s.hold; if (h?.kind === 'part') { useLab.setState({ hold: { ...h, rot: (h.rot + (PARTS.get(s.project.bench.parts.find((p) => p.id === h.id)!.type)!.foot.some((f) => f[1]) ? 2 : 1)) % 4 } }); fx.play('drop'); } }

  // ------------------------------------------------------------------ pointer
  private cast(x: number, y: number, roots: THREE.Object3D[]) {
    const q = this.el.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - q.left) / q.width) * 2 - 1, -((y - q.top) / q.height) * 2 + 1), this.cam);
    return this.ray.intersectObjects(roots, true).filter((i) => i.object.visible);
  }
  private describe(i: THREE.Intersection): Hit {
    const u = i.object.userData, h: Hit = { point: i.point, ctl: u.ctl, part: u.part, lead: u.lead, cable: u.cable, end: u.end, terminal: u.terminal, device: u.device ? this.devices.get(u.device) : undefined };
    if (h.part !== undefined) h.device = undefined;
    return h;
  }
  private resolve(x: number, y: number, touch: boolean): Hit | null {
    const roots = [...[...this.devices.values()].map((d) => d.root), this.loose, this.wires, this.room.root];
    const one = (a: number, b: number) => { const i = this.cast(a, b, roots)[0]; return i ? this.describe(i) : null; };
    const h = one(x, y), good = (q: Hit | null) => !!q && (!!q.ctl || q.end !== undefined || !!q.part);
    if (good(h) || !(touch || this.rig.goal.dist > 60)) return h;
    const R = touch ? 13 : 6; for (let k = 0; k < 8; k++) { const q = one(x + Math.cos(k * 0.785) * R, y + Math.sin(k * 0.785) * R); if (q && (q.ctl || q.end !== undefined) && !q.ctl?.id.startsWith('room.')) return q; }
    return h;
  }
  /** what a held item is over: plugs and parts in the way are ignored */
  private aimAt(x: number, y: number) {
    const roots = [...[...this.devices.values()].map((d) => d.root), this.room.root], hide = [...this.parts.values()].map((p) => p.m.root); for (const o of hide) o.visible = false;
    const vis = (o: THREE.Object3D | null): boolean => !o || (o.visible && vis(o.parent)), i = this.cast(x, y, roots).find((q) => vis(q.object)); for (const o of hide) o.visible = true;
    if (!i) { this.aim = null; return; }
    const h = this.describe(i), a: Aim = { id: null, point: i.point, device: h.device ?? null, bench: i.object.userData.surface === 'bench' };
    if (h.terminal) a.id = h.terminal; else if (h.device?.snap) a.id = h.device.snap(i.point, clamp(this.rig.goal.dist * 0.008, 0.3, 0.7));
    else if (h.device) { let bd = 1.7; for (const t of TERMINALS) if (t.device === h.device.id) { const d = this.pose(t.id)!.pos.distanceTo(i.point); if (d < bd) { bd = d; a.id = t.id; } } }
    this.aim = a;
  }
  private hud(h: Hit | null, x: number, y: number) {
    const b = lab().project.bench; let v: { title: string; value: string; tone: 'plain' | 'ok' | 'bad' } | null = null;
    if (lab().hold && this.aim) {
      const hold = lab().hold!, occ = occupancy(b), id = this.aim.id;
      if (hold.kind === 'end') { const c = b.cables.find((q) => q.id === hold.id), e = c && id ? this.endProblem(c, hold.end, id, occ) : null; v = { title: c ? CABLE_ENDS[c.kind][hold.end].label : '', value: id ? (e ?? pointLabel(id)) : this.aim.bench ? 'วางบนโต๊ะ' : 'เลื่อนไปที่ช่องเสียบ', tone: e ? 'bad' : id ? 'ok' : 'plain' }; }
      else { const p = b.parts.find((q) => q.id === hold.id)!, d = PARTS.get(p.type)!, t = hold.kind === 'lead' ? [id] : this.partTarget(p, hold.rot), e = t ? t.map((q) => this.pinProblem(q, occ)).find(Boolean) : null; v = { title: `${partLabel(p)} ขา ${d.pins[hold.kind === 'lead' ? hold.pin : 0]}`, value: t ? (e ?? pointLabel(t[0]!)) : this.aim.bench ? 'วางบนโต๊ะ' : 'เลื่อนไปที่บอร์ด', tone: e ? 'bad' : t ? 'ok' : 'plain' }; }
    } else if (h?.ctl) v = { title: h.ctl.name, value: h.ctl.value?.(b) ?? '', tone: 'plain' };
    else if (h?.part) { const p = b.parts.find((q) => q.id === h.part); if (p) v = { title: partLabel(p), value: p.damaged ? `เสียหาย: ${p.damaged}` : h.lead !== undefined && p.pins[h.lead] ? `ขา ${PARTS.get(p.type)!.pins[h.lead]} ที่ ${pointLabel(p.pins[h.lead]!)}` : PARTS.get(p.type)!.ratings, tone: p.damaged ? 'bad' : 'plain' }; }
    else if (h?.cable !== undefined && h.end !== undefined) { const c = b.cables.find((q) => q.id === h.cable); if (c) v = { title: CABLE_ENDS[c.kind][h.end].label, value: c.ends[h.end].at ? pointLabel(c.ends[h.end].at!) : 'ยังไม่ได้เสียบ', tone: 'plain' }; }
    else if (h?.device?.id === 'trainer' && this.rig.goal.dist < 60) { const id = h.device.snap!(h.point, 0.2); if (id) v = { title: pointLabel(id), value: '', tone: 'plain' }; }
    else if (h?.terminal) v = { title: pointLabel(h.terminal), value: '', tone: 'plain' };
    const q = this.el.getBoundingClientRect(); useHud.setState({ hud: v ? { ...v, x: x - q.left, y: y - q.top } : null });
  }

  private listen() {
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K | string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f, o); this.off.push(() => t.removeEventListener(k, f, o)); };
    on(this.el, 'pointerdown', (e: PointerEvent) => this.onDown(e)); on(window, 'pointermove', (e: PointerEvent) => this.onMove(e)); on(window, 'pointerup', (e: PointerEvent) => this.onUp(e)); on(window, 'pointercancel', (e: PointerEvent) => this.onUp(e, true));
    on(this.el, 'webglcontextlost', (e: Event) => { e.preventDefault(); this.lost = true; this.alive = false; this.onLost(); });
    on(this.el, 'contextmenu', (e: Event) => e.preventDefault()); on(this.el, 'pointerleave', () => { if (!this.drag) { this.hover = null; useHud.setState({ hud: null }); } });
    on(this.el, 'wheel', (e: WheelEvent) => {
      e.preventDefault(); const h = !lab().hold && !e.ctrlKey ? this.resolve(e.clientX, e.clientY, false) : null, n = -Math.sign(e.deltaY);
      if (h?.ctl?.turn && this.rig.goal.dist < 75) { this.turn(h.ctl, n, e.shiftKey, h.ctl.id); this.hud(h, e.clientX, e.clientY); return; }
      const g = this.cast(e.clientX, e.clientY, [this.room.root, ...[...this.devices.values()].map((d) => d.root)])[0]; this.rig.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016), g?.point); this.need = 30;
    }, { passive: false });
    on(window, 'keydown', (e: KeyboardEvent) => this.onKey(e)); on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code)); on(window, 'blur', () => this.keys.clear());
    this.off.push(useLab.subscribe((s, p) => {
      if (s.settings.quality !== p.settings.quality) { this.quality = s.settings.quality; setDetail(this.quality); this.scale = 1; this.setPost(); }
      if (s.project.id !== p.project.id) { this.aim = null; this.applyCam(true); this.sync(true); return; }
      if (s.cam.seq !== p.cam.seq) this.applyCam();
      if (s.hold !== p.hold && s.hold) { if (this.hover) this.aimAt(this.hover.x, this.hover.y + (this.down.touch ? -46 : 0)); if (!this.aim) this.aim = { id: null, point: this.rig.goal.t.clone().setY(8), device: null, bench: false }; }
      if (s.project.bench !== p.project.bench || s.hold !== p.hold || s.sel !== p.sel || s.settings.showRow !== p.settings.showRow) this.sync();
      this.need = Math.max(this.need, 3);
    }));
    this.off.push(this.sim.on((m) => { if (m.t === 'frame') this.need = Math.max(this.need, 1); }));
  }
  private turn(c: Control, n: number, fine: boolean, key: string) { const b0 = lab().project.bench; lab().edit((b) => c.turn!(b, n, fine), c.undo === false ? null : key); if (JSON.stringify(b0) !== JSON.stringify(lab().project.bench)) { fx.play('detent'); fx.buzz(3); } }
  private press(c: Control) { const room = c.id.startsWith('room.'); if (room) c.press?.(lab().project.bench); else lab().edit((b) => c.press!(b), c.undo === false ? null : c.id); fx.play(c.kind === 'toggle' || c.kind === 'rocker' ? 'switch' : 'button'); fx.buzz(8); }

  /** work a control by name, exactly as a hand on the model would */
  act(id: string, how: 'turn' | 'press' | 'release', n = 1, fine = false) {
    for (const d of this.devices.values()) { const c = d.controls.find((x) => x.id === id); if (!c) continue; if (how === 'turn') { if (c.turn) this.turn(c, n, fine, id); } else if (how === 'press') this.press(c); else { lab().edit((b) => c.release?.(b), null); fx.play('button'); } return; }
  }
  /** something was just taken from a panel and is still under the finger or the button: go on carrying it over the bench */
  carry(e: PointerEvent) {
    const touch = e.pointerType !== 'mouse'; fx.wake(); this.ptr.clear(); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, touch }; this.hover = { x: e.clientX, y: e.clientY }; this.drag = { k: 'carry' }; this.out = true;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ } this.aimAt(e.clientX, e.clientY + (touch ? -46 : 0)); this.sync();
  }
  private out = false;

  private onDown(e: PointerEvent) {
    fx.wake(); (document.activeElement as HTMLElement | null)?.blur?.(); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); const touch = e.pointerType !== 'mouse';
    if (this.ptr.size > 1) { this.endDrag(true); this.drag = { k: 'pan' }; return; }
    this.down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, touch }; this.hover = { x: e.clientX, y: e.clientY }; try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    if (e.button === 1 || e.button === 2) { this.drag = { k: 'pan' }; return; }
    if (lab().hold) { if (touch) { this.drag = { k: 'carry' }; this.aimAt(e.clientX, e.clientY - 46); this.sync(); this.hud(null, e.clientX, e.clientY - 46); } else this.drag = null; return; }
    const h = this.resolve(e.clientX, e.clientY, touch), base: Drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' };
    if (h?.ctl?.kind === 'hold') { this.press(h.ctl); this.drag = { k: 'hold', c: h.ctl }; this.hud(h, e.clientX, e.clientY); return; }
    if (h?.ctl?.kind === 'knob' && !lab().arrange) { this.drag = { k: 'knob', c: h.ctl, acc: 0, moved: false, key: `${h.ctl.id}#${this.down.t}` }; this.hud(h, e.clientX, e.clientY); return; }
    if (lab().arrange && h?.device && h.part === undefined) { this.drag = { k: 'device', d: h.device, off: h.device.root.position.clone().sub(this.table(e.clientX, e.clientY)), key: `move#${this.down.t}` }; return; }
    this.drag = h && (h.ctl || h.part || h.cable !== undefined || h.device) ? { k: 'tap', hit: h } : base;
  }
  private table(x: number, y: number) { const q = this.el.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - q.left) / q.width) * 2 - 1, -((y - q.top) / q.height) * 2 + 1), this.cam); return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? new THREE.Vector3(); }

  private onMove(e: PointerEvent) {
    const p = this.ptr.get(e.pointerId), touch = e.pointerType !== 'mouse';
    if (!p) { if (e.target !== this.el) { return; } this.hover = { x: e.clientX, y: e.clientY }; if (lab().hold) { this.aimAt(e.clientX, e.clientY); this.sync(); this.hud(null, e.clientX, e.clientY); } else { const h = this.resolve(e.clientX, e.clientY, false); this.hud(h, e.clientX, e.clientY); this.el.style.cursor = h?.ctl ? (h.ctl.kind === 'knob' ? 'ns-resize' : 'pointer') : h?.end !== undefined || h?.part ? 'grab' : ''; } return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (this.ptr.size > 1) { // two fingers: pinch, pan
      const o = [...this.ptr.entries()].find(([id]) => id !== e.pointerId)![1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      this.rig.pan(dx / 2, dy / 2, this.H); if (d0 > 8 && d1 > 8) { const g = this.cast((e.clientX + o.x) / 2, (e.clientY + o.y) / 2, [this.room.root, ...[...this.devices.values()].map((d) => d.root)])[0]; this.rig.zoom(d0 / d1, g?.point); } p.x = e.clientX; p.y = e.clientY; this.need = 30; return;
    }
    p.x = e.clientX; p.y = e.clientY; const far = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > (touch ? 9 : 5), D = this.drag; this.hover = { x: e.clientX, y: e.clientY };
    if (lab().hold && (D?.k === 'carry' || !D)) { if (!D && far) { this.drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' }; return; } const o = touch ? -46 : 0; this.aimAt(e.clientX, e.clientY + o); this.sync(); this.hud(null, e.clientX, e.clientY + o); return; }
    if (!D) return;
    if (D.k === 'cam') { this.rig.rotate(dx, dy); this.need = 30; }
    else if (D.k === 'pan') { this.rig.pan(dx, dy, this.H); this.need = 30; }
    else if (D.k === 'knob') { D.acc += (dx - dy) / (D.c.pitch ?? 5); const n = Math.trunc(D.acc); if (far) D.moved = true; if (n && D.moved) { D.acc -= n; this.turn(D.c, n, e.shiftKey, D.key); } this.hud({ ctl: D.c, point: new THREE.Vector3() }, this.down.x, this.down.y); }
    else if (D.k === 'tap' && far) {
      const h = D.hit;
      if ((h.part || h.end !== undefined) && this.grab(h)) { this.drag = { k: 'carry' }; const o = touch ? -46 : 0; this.aimAt(e.clientX, e.clientY + o); this.sync(); } else { this.drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' }; }
    } else if (D.k === 'device') {
      const t = this.table(e.clientX, e.clientY).add(D.off), pl = lab().project.bench.place, [hx, hz] = D.d.half;
      t.x = clamp(t.x, BENCH.x0 + hx, BENCH.x1 - hx); t.z = clamp(t.z, -34 + hz, BENCH.z1 - hz);
      const clash = [...this.devices.values()].some((o) => o !== D.d && Math.abs(pl[o.id].x - t.x) < o.half[0] + hx && Math.abs(pl[o.id].z - t.z) < o.half[1] + hz);
      if (!clash) lab().edit((b) => { b.place[D.d.id].x = +t.x.toFixed(1); b.place[D.d.id].z = +t.z.toFixed(1); }, D.key);
    }
  }
  private endDrag(cancelled = false) { const D = this.drag; this.drag = null; if (D?.k === 'hold') { lab().edit((b) => D.c.release?.(b), null); fx.play('button'); } if (cancelled && D?.k === 'carry' && lab().hold && !lab().hold!.fresh) { /* stays in the hand while the camera moves */ } }
  private onUp(e: PointerEvent, cancelled = false) {
    if (!this.ptr.delete(e.pointerId)) return; const D = this.drag, still = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < (this.down.touch ? 9 : 5);
    if (this.ptr.size) { this.drag = { k: 'pan' }; return; }
    this.endDrag(cancelled); const out = this.out; this.out = false; if (out) { useHud.setState({ dragging: false }); if (cancelled || document.elementFromPoint(e.clientX, e.clientY)?.closest('.panel,.dock,.top,.float')) { lab().cancel(); this.aim = null; this.sync(); useHud.setState({ hud: null }); return; } }
    if (cancelled) return;
    if (D?.k === 'carry') { if (!this.place(true) && !lab().hold?.fresh && !this.down.touch) lab().cancel(); this.after(e); return; }
    if (!D && lab().hold) { if (still) { this.aimAt(e.clientX, e.clientY); this.place(); this.after(e); } return; }
    if (D?.k === 'knob' && !D.moved && D.c.press) this.press(D.c);
    if (D?.k !== 'tap' && D?.k !== 'cam' && D?.k !== 'pan') { if (this.down.touch) setTimeout(() => useHud.setState({ hud: null }), 900); return; }
    if (!still) return;
    const h = D.k === 'tap' ? D.hit : null, now = performance.now(), dbl = now - this.lastTap.t < 340 && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 24; this.lastTap = { t: now, x: e.clientX, y: e.clientY };
    if (h?.ctl) { this.press(h.ctl); this.hud(h, e.clientX, e.clientY); return; }
    if (h?.end !== undefined) { this.grab(h); this.aimAt(e.clientX, e.clientY - (this.down.touch ? 46 : 0)); this.sync(); return; }
    if (h?.part || h?.cable !== undefined) { useLab.setState({ sel: h.part ? { kind: 'part', id: h.part } : { kind: 'cable', id: h.cable! } }); fx.play('button'); this.hud(h, e.clientX, e.clientY); return; }
    if (lab().sel) useLab.setState({ sel: null });
    if (dbl) { if (h?.device && !(this.rig.mode === 'focus' && this.rig.focus === h.device.id)) lab().look('focus', h.device.id); else lab().look('bench'); }
    this.hud(h, e.clientX, e.clientY);
  }
  private after(e: PointerEvent) { if (lab().hold) { this.aimAt(e.clientX, e.clientY); this.sync(); } else { this.aim = null; this.sync(); useHud.setState({ hud: null }); } }

  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable],dialog')) return;
    const s = lab(), mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); return; } if (mod && e.code === 'KeyY') { e.preventDefault(); s.redo(); return; } if (mod || e.altKey) return;
    switch (e.code) {
      case 'Escape': if (s.hold) { s.cancel(); this.aim = null; this.sync(); } else useLab.setState({ sel: null, arrange: false }); return;
      case 'KeyR': if (s.hold) { this.rotateHeld(); this.sync(); } return;
      case 'Delete': case 'Backspace': if (s.hold) { const h = s.hold; s.drop(); lab().remove({ kind: h.kind === 'end' ? 'cable' : 'part', id: h.id }); this.aim = null; } else if (s.sel) s.remove(s.sel); fx.play('drop'); return;
      case 'Digit1': s.look('bench'); return; case 'Digit2': s.look('first'); return; case 'Digit3': s.look('top'); return;
      case 'KeyH': useHud.setState({ hidden: !useHud.getState().hidden }); return;
      case 'Space': e.preventDefault(); s.edit((b) => { b.sim.running = !b.sim.running; }, null); return;
      case 'BracketLeft': case 'BracketRight': { const h = this.hover && this.resolve(this.hover.x, this.hover.y, false); if (h?.ctl?.turn) { this.turn(h.ctl, e.code === 'BracketRight' ? 1 : -1, e.shiftKey, h.ctl.id); this.hud(h, this.hover!.x, this.hover!.y); } return; }
    }
    const i = INSTRUMENTS.find((x) => x.key === e.code); if (i) { s.look('focus', i.id); return; }
    if (/^(Key[WASD]|Arrow)/.test(e.code)) { this.keys.add(e.code); e.preventDefault(); }
  }

  // ------------------------------------------------------------------ frame
  private floor = (p: THREE.Vector3, r: number) => {
    const b = this.synced!.place;
    if (p.y < r && p.x > BENCH.x0 && p.x < BENCH.x1 && p.z < BENCH.z1) p.y = r;
    for (const d of this.devices.values()) {
      const q = b[d.id], dx = p.x - q.x, dz = p.z - q.z, [hx, hz] = d.half; if (Math.abs(dx) > hx || Math.abs(dz) > hz) continue;
      if (d.id === 'trainer') { const on = Math.abs(dx - BX) < BHX && Math.abs(dz - BZ) < BHZ, y = this.panelY - dz * 0.0752 + (on ? BOARD_T : 0) + r; if (p.y < y) p.y = y; } else if (d.id === 'meter') { const y = 4 - dz * 0.17 + r; if (p.y < y) p.y = y; } else if (p.y < 14.5 && dz < hz) p.z = q.z + hz + r;
    }
  };
  private loop = (now: number) => {
    if (!this.alive) return; requestAnimationFrame(this.loop); if (document.hidden) return;
    const raw = now - this.last; this.last = now; this.tick(now, Math.min(0.1, raw / 1000 || 0.016), raw);
  };
  private tick(now: number, dt: number, raw = 1e3) {
    this.resize();
    const b = lab().project.bench, f = this.sim.frame; let live = false;
    if (this.keys.size) { const k = (a: string, c: string) => (this.keys.has(a) || this.keys.has(c) ? 1 : 0), v = 45 * dt; this.rig.walk((k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')) * v, (k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown')) * v); this.need = 20; }
    live = this.rig.update(dt, this.W, this.H) || live; if (this.room.update(dt)) live = this.r.shadowMap.needsUpdate = true;
    for (const d of this.devices.values()) live = d.render(f, b, dt) || live;
    for (const p of this.parts.values()) if (p.m.render) live = p.m.render(f?.stats, b.sim.running && !f?.error) || live;
    for (const c of this.cables.values()) if (c.m.step(this.floor)) live = this.r.shadowMap.needsUpdate = true;
    if (live) this.need = Math.max(this.need, 2);
    if (this.rig.goal.dist > 0 && now - this.camSaved > 1500) { this.camSaved = now; const c = this.rig.save(), o = lab().project; if (JSON.stringify(c) !== JSON.stringify(o.camera)) useLab.setState({ project: { ...o, camera: c }, dirty: lab().dirty + 1 }); }
    if (this.need <= 0) return; this.need--;
    this.draw();
    // frame rate and dynamic resolution, judged only over consecutive frames
    if (raw < 200) { this.frames.n++; this.frames.t += raw; if (this.frames.t > 700) { const ms = this.frames.t / this.frames.n; useHud.setState({ fps: Math.round(1000 / ms), scale: this.scale }); this.frames = { n: 0, t: 0 }; if (lab().settings.autoRes) { this.slow = ms > 27 ? this.slow + 1 : ms < 18.5 ? this.slow - 1 : 0; if (this.slow >= 2 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.12); this.slow = 0; this.resize(true); } else if (this.slow <= -8 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.08); this.slow = 0; this.resize(true); } } } }
  }
  /** jump to the camera goal and run some frames at once (tests, screenshots) */
  settle(n = 1) { this.rig.jump(); for (let i = 0; i < n; i++) { this.need = 2; this.tick(performance.now(), 0.033); } }
  private far = new Map<Device, boolean>();
  /** level of detail: a jack's 1.6 mm contact is under one and a half pixels from here */
  private detail() { for (const d of this.devices.values()) if (d.far) { const px = (0.16 / Math.max(1, this.cam.position.distanceTo(d.root.position))) * (this.H * this.r.getPixelRatio()) / (2 * Math.tan((this.cam.fov * Math.PI) / 360)), was = this.far.get(d) ?? false, on = was ? px < 1.7 : px < 1.5; if (on !== was) { this.far.set(d, on); d.far(on); } } }
  private draw() { this.detail(); this.r.info.reset(); if (this.post) this.post.render(this.scene, this.cam); else this.r.render(this.scene, this.cam); this.magnify(); }
  private lens = Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false });
  /** while a finger carries something, an enlarged view of the spot it will go to, on the other side of the screen */
  private magnify() {
    const on = this.drag?.k === 'carry' && this.down.touch && this.hover, had = useHud.getState().loupe; if (!on) { if (had) useHud.setState({ loupe: null }); return; }
    const q = this.el.getBoundingClientRect(), S = Math.round(Math.min(164, this.W * 0.38, this.H * 0.42)), Z = 2.6, x = this.hover!.x - q.left, y = this.hover!.y - q.top - 46, i = this.rig.inset, left = Math.round(x > this.W / 2 ? i.l + 14 : this.W - i.r - S - 14), top = this.H < 480 ? 12 : 88;
    if (had?.x !== left || had.y !== top || had.s !== S) useHud.setState({ loupe: { x: left, y: top, s: S } });
    const kx = (this.W * Z) / S, ky = (this.H * Z) / S, L = this.lens; L.matrixWorld.copy(this.cam.matrixWorld); L.matrixWorldInverse.copy(this.cam.matrixWorldInverse);
    L.projectionMatrix.set(kx, 0, 0, -kx * ((x / this.W) * 2 - 1), 0, ky, 0, -ky * (1 - (y / this.H) * 2), 0, 0, 1, 0, 0, 0, 0, 1).multiply(this.cam.projectionMatrix); L.projectionMatrixInverse.copy(L.projectionMatrix).invert();
    this.r.setScissorTest(true); this.r.setScissor(left, this.H - top - S, S, S); this.r.setViewport(left, this.H - top - S, S, S); this.r.render(this.scene, L); this.r.setScissorTest(false); this.r.setViewport(0, 0, this.W, this.H);
  }
  get stats() { return { calls: this.r.info.render.calls, triangles: this.r.info.render.triangles, geometries: this.r.info.memory.geometries, textures: this.r.info.memory.textures, scale: this.scale }; }
  /** the parts of the picture hidden behind panels, in pixels */
  inset(l: number, b: number, r = 0) { Object.assign(this.rig.inset, { l, b, r }); this.need = Math.max(this.need, 2); }
  worksheet(title: string, lines: string[]) { this.room.paper(title, lines); this.need = 3; }
  /** picture of the bench as it looks now */
  capture(type = 'image/jpeg'): Promise<Blob> { const i = this.rig.inset, k = { ...i }; i.l = i.b = i.r = 0; this.rig.jump(); this.rig.update(0, this.W, this.H); this.draw(); Object.assign(i, k); this.rig.jump(); this.need = 3; return new Promise((ok, no) => this.el.toBlob((b) => (b ? ok(b) : no(new Error('capture failed'))), type, 0.88)); }
  /** small picture for the project list */
  async thumbnail(): Promise<Blob> { const im = await createImageBitmap(await this.capture()), w = 640, h = 400, k = Math.max(w / im.width, h / im.height), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(im, (w - im.width * k) / 2, (h - im.height * k) / 2, im.width * k, im.height * k); im.close(); return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('capture failed'))), 'image/webp', 0.8)); }
  /** the oscilloscope screen as a PNG, straight from its own display memory */
  scopeImage(): Promise<Blob> { const d = this.devices.get('scope')!; return new Promise((ok, no) => d.screen!.toBlob((b) => (b ? ok(b) : no(new Error('capture failed'))), 'image/png')); }
  /** screen position of a point; used by tests and by the guide */
  project(id: PointId | string): { x: number; y: number } | null {
    let v: THREE.Vector3 | null = this.pose(id)?.pos ?? null; if (!v) for (const d of this.devices.values()) { const c = d.controls.find((q) => q.id === id); if (c) v = new THREE.Box3().setFromObject(c.object).getCenter(new THREE.Vector3()); }
    if (!v) { const e = this.parts.get(id); if (e) v = new THREE.Box3().setFromObject(e.m.root).getCenter(new THREE.Vector3()); } if (!v) return null;
    v = v.clone().project(this.cam); const q = this.el.getBoundingClientRect(); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height };
  }
  projectBoard(x: number, z: number) { const v = this.frame('board').localToWorld(new THREE.Vector3(x, BOARD_T, z)).project(this.cam), q = this.el.getBoundingClientRect(); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height }; }
  /** gives everything back to the graphics card at once, instead of when the browser gets round to it */
  destroy() { this.alive = false; for (const f of this.off) f(); useHud.setState({ hud: null, loupe: null, dragging: false }); this.post?.dispose(); dispose(this.scene); this.scene.environment?.dispose(); this.r.dispose(); if (!this.lost) this.r.forceContextLoss(); }
}

const vs = (v: THREE.Vector3) => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
/** quarter turns of a [row, column] offset */
function turn([r, c]: [number, number], rot: number): [number, number] { return rot === 1 ? [-c, r] : rot === 2 ? [-r, -c] : rot === 3 ? [c, -r] : [r, c]; }
function rotOf(p: Part) { const d = PARTS.get(p.type)!; for (let r = 0; r < 4; r++) if (p.pins[0] && d.foot.every((f, i) => { const a = turn(f, r); return offsetHole(p.pins[0]!, a[0], a[1]) === p.pins[i]; })) return r; return 0; }
