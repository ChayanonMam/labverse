// The 3D laboratory: owns the renderer, turns pointer events into changes of the bench state, and
// redraws whatever the state and the simulator say. It holds no electrical knowledge.
import * as THREE from 'three';
import type { Bench, Cable, DeviceId, Part, Place, PointId } from '../core/types';
import { PARTS, partLabel } from '../core/parts';
import { CABLE_ENDS, CABLE_INFO, PANEL, TERMINALS, bares, connOf, fits, grips, groupOf, jackOf, leadOf, leadPoint, pointLabel, wireOf, wirePoint } from '../core/points';
import { BENCH, FOOT, aboard, cableName, cableOf, canClipOver, clearFrom, clearSpot, guests, hangsOn, onDeck, standsFree, toBench, unplug } from '../core/place';
import { loose as looseEnds, whereIs } from '../core/explain';
import { BOARD_L, BOARD_W, HOLES, PITCH, nearestHole, offsetHole } from '../core/board';
import type { SimClient } from '../engine/client';
import { type Settings, capacity, occupancy, useLab } from '../state/store';
import { assistOf } from '../state/project';
import { type Choose, useHud } from '../state/hud';
import { fx } from '../state/fx';
import { ops } from '../state/ops';
import { type Control, type Device, type Pose, clamp } from './device';
import { INSTRUMENTS } from '../registry';
import { BOARD_T } from './trainer';
import { BUILD } from './build';
import { environment, makeRoom, type Room } from './room';
import { type PartModel, buildPart, gripOf } from './partmodels';
import { setCables } from './cables';
import { type Cand, type Carried, Hands, type Stage } from './hands';
import { Rig } from './rig';
import { Post } from './post';
import { dispose, flatten, setDetail } from './kit';
import { quickPick } from './bvh';

interface Aim { id: PointId | null; point: THREE.Vector3; device: Device | null; bench: boolean; /** why the connector in the hand does not go on there */ why?: string | null }
interface Hit { ctl?: Control; part?: string; lead?: number; cable?: string; end?: number; /** connectors that cannot be told apart here */ alike?: Cand[]; device?: Device; terminal?: PointId; point: THREE.Vector3 }
type Drag =
  | { k: 'cam' | 'pan' | 'orbit' | 'idle' }
  | { k: 'twist'; id: string; end: number; acc: number; from: number }
  | { k: 'cable'; id: string; last: THREE.Vector3; key: string }
  | { k: 'knob'; c: Control; acc: number; moved: boolean; key: string }
  | { k: 'hold'; c: Control }
  | { k: 'tap'; hit: Hit }
  | { k: 'carry' }
  | { k: 'device'; d: Device; off: THREE.Vector3; key: string; told: boolean; moved: boolean };

/** shade: while something is carried, shadows are drawn anew every so many frames */
const PRESET = {
  low: { dpr: 1, shadow: 1024, tex: 48, ao: 0, msaa: 0, shade: 5 }, medium: { dpr: 1.5, shadow: 2048, tex: 72, ao: 0, msaa: 0, shade: 4 },
  high: { dpr: 2, shadow: 2048, tex: 100, ao: 10, msaa: 4, shade: 3 }, ultra: { dpr: 2.5, shadow: 4096, tex: 128, ao: 18, msaa: 4, shade: 2 },
};
const BX = PANEL.boardX - PANEL.w / 2, BZ = PANEL.boardZ - PANEL.d / 2, BHX = BOARD_W / 2 + 0.1, BHZ = BOARD_L / 2 + 0.1;
/** how far above the finger a carried thing is, pixels */
const RAISE = 46;
const OK = new THREE.Color('#56d6e7'), FREE = new THREE.Color('#2b8a9c'), BAD = new THREE.Color('#f0693c'), DOT = new THREE.Color('#f6be68');
const lab = () => useLab.getState();

export class World {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(38, 1, 1, 900);
  readonly rig = new Rig(this.cam);
  devices = new Map<DeviceId, Device>();
  private room: Room; private sun = new THREE.DirectionalLight('#fff4e2', 2.5); private post: Post | null = null;
  private parts = new Map<string, { sig: string; m: PartModel }>(); readonly hands: Hands;
  private loose = new THREE.Group(); private tops = new Map<DeviceId, number>(); private foot: THREE.Mesh | null = null; private marks: THREE.InstancedMesh; private dots: THREE.InstancedMesh;
  private ray = new THREE.Raycaster(); private ptr = new Map<number, { x: number; y: number }>(); private drag: Drag | null = null; private down = { x: 0, y: 0, t: 0, id: -1, touch: false };
  private aim: Aim | null = null; private hover: { x: number; y: number } | null = null; private lastTap = { t: 0, x: 0, y: 0 };
  private glow = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private need = 3; private last = 0; private alive = true; private scale = 1; private slow = 0; private frames = { n: 0, t: 0 }; private keys = new Set<string>();
  private panelY = 8; private off: (() => void)[] = []; private W = 1; private H = 1; private quality: Settings['quality']; private seq = -1; private synced: Bench | null = null; private camSaved = 0;

  /** the graphics driver took the picture away; the world is dead and a new one must be built on a new canvas */
  lost = false;
  constructor(readonly el: HTMLCanvasElement, readonly sim: SimClient, open: (w: 'parts' | 'wires' | 'doc') => void, private onLost: () => void = () => {}) {
    const s = lab().settings; this.quality = s.quality; const P = PRESET[s.quality]; setDetail(s.quality); setCables(s.quality);
    this.r = new THREE.WebGLRenderer({ canvas: el, antialias: !P.ao, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true; this.r.shadowMap.autoUpdate = false; this.r.shadowMap.needsUpdate = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 0.92; this.r.info.autoReset = false;
    this.scene.environment = environment(this.r); this.scene.environmentIntensity = 0.62; this.scene.background = new THREE.Color('#aeb6b6');
    this.sun.position.set(-95, 120, 62); this.sun.target.position.set(6, 0, 0); this.sun.castShadow = true;
    const c = this.sun.shadow.camera; c.left = -92; c.right = 92; c.top = 62; c.bottom = -62; c.near = 20; c.far = 320; this.sun.shadow.mapSize.set(P.shadow, P.shadow); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight('#eef5fa', '#6e6a60', 0.55));
    const maxTex = Math.min(this.r.capabilities.maxTextureSize, 4096), res = Math.min(P.tex, maxTex / 34);
    this.room = makeRoom(open);
    for (const d of INSTRUMENTS.map((i) => BUILD[i.id](res))) { flatten(d.root, d.controls.map((c) => c.object)); d.root.updateMatrixWorld(true); this.tops.set(d.id, new THREE.Box3().setFromObject(d.root).max.y); this.devices.set(d.id, d); this.scene.add(d.root); quickPick(d.root); }
    quickPick(this.room.root);
    const stage: Stage = { cam: this.cam, rect: () => this.el.getBoundingClientRect(), seat: (id) => this.pose(id), solids: () => this.roots(), top: (id, x, z) => this.top(id as DeviceId, x, z) }; this.hands = new Hands(stage, () => lab().project.ropes);
    this.scene.add(this.room.root, this.loose, this.hands.root);
    const ring = new THREE.TorusGeometry(0.13, 0.028, 8, 26); ring.rotateX(Math.PI / 2);
    this.marks = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ toneMapped: false, depthTest: false, transparent: true }), 160); this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.05, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: DOT, toneMapped: false }), 104);
    for (const m of [this.marks, this.dots]) { m.count = 0; m.frustumCulled = false; m.raycast = () => {}; m.renderOrder = 5; this.scene.add(m); }
    this.marks.setColorAt(0, OK); this.panelY = this.frame('panel').position.y;
    this.setPost();
    this.listen();
    Object.assign(ops, { rotate: () => { this.rotateHeld(); this.sync(); }, nudge: (x: number, z: number) => this.nudge(x, z), confirm: () => { this.place(); this.after(); }, take: (id: string, i: number) => this.take(id, i), twist: (id: string, i: number) => this.twist(id, i), unplug: (id: string, i: number) => this.pullOff(id, i), hint: (ids: string[] | null) => { this.hinted = ids; this.highlight(); this.need = 3; } });
    this.sync(true); this.applyCam(true);
    requestAnimationFrame(this.loop);
  }

  // ------------------------------------------------------------------ state -> scene
  /** instruments that stand on the bench */
  private roots() { const p = lab().project.bench.place; return [...this.devices.values()].filter((d) => !p[d.id].away).map((d) => d.root as THREE.Object3D); }
  /** height of an instrument's top at a place in its own coordinates */
  private top(id: DeviceId, x: number, z: number) { return id === 'trainer' ? this.panelY - z * 0.0752 + (Math.abs(x - BX) < BHX && Math.abs(z - BZ) < BHZ ? BOARD_T : Math.abs(x) > PANEL.w / 2 - 0.15 ? 0.6 : 0) : id === 'meter' ? 4 - z * 0.17 : this.tops.get(id)!; }
  private get assist() { return assistOf(lab().project); }
  /** the collar of a BNC plug is worked by hand, not by itself */
  private get manual() { return this.assist !== 'beginner'; }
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
  pose(id: PointId): Pose | null {
    if (wireOf(id)) return this.hands.metal(id); const l = leadOf(id), b = lab().project.bench;
    if (l) { const p = b.parts.find((x) => x.id === l.part); if (!p) return null; const w = this.partPins(p); if (l.pin >= w.pts.length) return null; const g = gripOf(p, w.pts, l.pin); w.on.updateWorldMatrix(true, false); return { pos: w.on.localToWorld(g.pos), dir: g.dir.transformDirection(w.on.matrixWorld) }; }
    for (const d of this.devices.values()) {
      if (b.place[d.id].away) continue; const p = d.terminal(id); if (p) return { pos: d.root.localToWorld(p.pos), dir: p.dir.applyQuaternion(d.root.quaternion) };
    }
    return null;
  }
  private carried(): Carried | null {
    const h = lab().hold; if (h?.kind !== 'end') return null; const a = this.aim, c = cableOf(lab().project.bench, h.id); if (!a) return c ? { id: h.id, end: h.end, at: null, ok: false, point: this.hands.poseOf(c, h.end).pos } : null;
    return { id: h.id, end: h.end, at: a.id, ok: !!a.id && !a.why, point: a.point };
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
    const s = lab(), b = s.project.bench; this.need = Math.max(this.need, 3); this.soft = true;
    if (force || b !== this.synced) {
      this.r.shadowMap.needsUpdate = true;
      this.synced = b;
      for (const d of this.devices.values()) { const p = b.place[d.id]; d.root.visible = !p.away; d.root.position.set(p.x, 0, p.z); d.root.rotation.y = (p.ry * Math.PI) / 180; d.root.updateMatrixWorld(true); d.sync(b); }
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
    this.hands.sync(b, this.carried());
  }
  private dropPart(id: string) { const e = this.parts.get(id)!; this.unglow(); e.m.root.removeFromParent(); dispose(e.m.root); e.m.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && (o.userData.own || m.userData?.own)) { m.map?.dispose(); m.dispose(); } }); this.parts.delete(id); }

  private unglow() { for (const [m, mat] of this.glow) m.material = mat; this.glow.clear(); }
  private hinted: string[] | null = null; private under: string | null = null;
  private highlight() {
    const { sel, hold } = lab(), ch = useHud.getState().choose; this.unglow(); this.outline(sel?.kind === 'device' ? (sel.id as DeviceId) : null);
    if (this.hinted) this.hands.emphasise(this.hinted, true); else if (ch) this.hands.emphasise([...new Set(ch.list.map((x) => x.cable))], true); else if (hold?.kind === 'end') this.hands.emphasise([hold.id], true);
    else this.hands.emphasise([...new Set([sel?.kind === 'cable' ? sel.id : null, hold ? null : this.under].filter((x): x is string => !!x))], false);
    const root = sel?.kind === 'part' ? this.parts.get(sel.id)?.m.root : null;
    root?.traverse((o) => { const m = o as THREE.Mesh, mat = m.material as THREE.MeshStandardMaterial; if (!m.isMesh || !mat?.isMeshStandardMaterial) return; this.glow.set(m, m.material); const c = mat.clone(); c.emissive = OK.clone(); c.emissiveIntensity = 0.3; m.material = c; });
  }
  /** a line on the bench around the instrument that is chosen */
  private outline(id: DeviceId | null) {
    if (this.foot) { this.foot.removeFromParent(); this.foot.geometry.dispose(); (this.foot.material as THREE.Material).dispose(); this.foot = null; } const p = id && lab().project.bench.place[id]; if (!p || p.away) return;
    const [x, z] = FOOT[id!], rect = (m: number) => [[-x - m, -z - m], [x + m, -z - m], [x + m, z + m], [-x - m, z + m]].map(([a, c]) => new THREE.Vector2(a, c)), s = new THREE.Shape(rect(1.5)); s.holes.push(new THREE.Path(rect(1.05)));
    this.foot = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: OK, toneMapped: false })); this.foot.raycast = () => {}; this.foot.position.set(p.x, 0.07, p.z); this.foot.rotation.y = (p.ry * Math.PI) / 180; this.scene.add(this.foot);
  }
  /** rings on the holes in question, dots on the holes joined to them inside the board */
  private marksFor(b: Bench) {
    const h = lab().hold, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); let n = 0, k = 0;
    const put = (id: PointId, col: THREE.Color, size = 1) => { const p = this.pose(id); if (!p || n >= 160) return; const w = (jackOf(id) === 'bnc' ? 5 : jackOf(id) === 'banana' ? 3.4 : wireOf(id) ? 2.6 : 1) * size; m.compose(p.pos.addScaledVector(p.dir, 0.03), q.setFromUnitVectors(up, p.dir), new THREE.Vector3(w, 1, w)); this.marks.setMatrixAt(n, m); this.marks.setColorAt(n++, col); };
    if (h && this.aim) {
      const occ = occupancy(b); let ids: (PointId | null)[] = [];
      if (h.kind === 'end') { const c = cableOf(b, h.id); ids = [this.aim.id]; if (c) { if (this.assist === 'beginner') for (const id of this.seats(c, h.end, occ)) if (id !== this.aim.id) put(id, FREE); if (this.aim.id) put(this.aim.id, this.aim.why ? BAD : OK); } }
      else { const p = b.parts.find((x) => x.id === h.id)!; ids = h.kind === 'lead' ? [this.aim.id] : this.partTarget(p, h.rot) ?? []; for (const id of ids) if (id) put(id, this.pinProblem(id, occ) ? BAD : OK); }
      if (lab().settings.showRow && this.assist !== 'exam') for (const id of ids) if (id && /^[tr]\d/.test(id) && k < 100) { const g = groupOf(id); for (const o of HOLES) if (o.group === g && o.id !== id && k < 104) { const p = this.pose(o.id); if (!p) continue; m.compose(p.pos.addScaledVector(p.dir, 0.02), q.setFromUnitVectors(up, p.dir), new THREE.Vector3(1, 1, 1)); this.dots.setMatrixAt(k++, m); } }
    }
    this.marks.count = n; this.dots.count = k; this.marks.instanceMatrix.needsUpdate = this.dots.instanceMatrix.needsUpdate = true; if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
  }
  /** sockets with room whose shape goes with this connector: every coaxial and banana jack in reach, the others only near the hand */
  private seats(c: Cable, end: number, occ: Map<PointId, number>): PointId[] {
    const k = connOf(c, end), b = lab().project.bench, wide = k === 'bnc' || k === 'banana', free = (id: PointId) => (occ.get(id) ?? 0) < capacity(id), out: PointId[] = [];
    for (const t of TERMINALS) if (fits(k, t.id) && free(t.id) && !b.place[t.device].away) { if (wide ? this.hands.reaches(c, end, t.id) : this.pose(t.id)!.pos.distanceTo(this.aim!.point) < 7) out.push(t.id); }
    if (grips(k)) for (const p of b.parts) p.pins.forEach((_, i) => { const id = leadPoint(p.id, i), q = free(id) && this.pose(id); if (q && q.pos.distanceTo(this.aim!.point) < 7) out.push(id); });
    if (grips(k)) for (const id of this.bare(c.id, end)) if (free(id) && this.pose(id)!.pos.distanceTo(this.aim!.point) < 7) out.push(id);
    return out.slice(0, 120);
  }

  /** the metal of every connector that lies loose, but for the one in the hand */
  private bare(id: string, end: number): PointId[] { return lab().project.bench.cables.flatMap((c) => c.ends.flatMap((e, i) => (e.at || !bares(connOf(c, i)) || (c.id === id && i === end) ? [] : [wirePoint(c.id, i)]))); }

  // ------------------------------------------------------------------ rules for plugging
  private endProblem(c: Cable, end: number, id: PointId): string | null {
    const s = CABLE_ENDS[c.kind][end], b = lab().project.bench, name = pointLabel(id, b); if (!fits(connOf(c, end), id)) return `${s.label} ต่อกับ ${name} ไม่ได้ หัวต่อคนละแบบ`;
    if (hangsOn(b, id, c.id, end)) return 'สองปลายนี้คีบกันอยู่แล้ว'; if (!grips(connOf(c, end)) && guests(b, c.id, end).length) return `มีคลิปหนีบโลหะของ${s.label}อยู่ ถอดคลิปออกก่อน`;
    const occ = occupancy(b), mine = c.ends[end]; if (mine.at && !mine.over) occ.set(mine.at, occ.get(mine.at)! - 1); // a needle that already touches is no obstacle to itself
    if ((occ.get(id) ?? 0) >= capacity(id) && !canClipOver(b, c, end, id, occ)) return `${name} มีหัวต่ออื่นเสียบอยู่แล้ว`;
    return this.hands.reaches(c, end, id) ? null : `สายยาวไม่ถึง ${name}`;
  }
  private pinProblem(id: PointId | null, occ: Map<PointId, number>): string | null {
    if (!id) return 'ขาบางขาไม่ตรงรู'; if (!/^[tr]\d/.test(id) && !/^m\./.test(id)) return 'เสียบขาอุปกรณ์ที่นี่ไม่ได้'; if (/\.(bnc\d|ban\d)$/.test(id)) return 'เสียบขาอุปกรณ์ที่นี่ไม่ได้';
    return (occ.get(id) ?? 0) >= capacity(id) ? `${pointLabel(id)} มีอุปกรณ์เสียบอยู่แล้ว` : null;
  }
  /** put a connector on a point, or down on the bench, and leave loose ends where they were drawn to */
  private settleEnd(c: Cable, end: number, at: PointId | null, rest: [number, number, number] | null) {
    const b = lab().project.bench, k = connOf(c, end), drawn = new Map(this.hands.pulled), over = !!at && canClipOver(b, c, end, at) && c.ends[end].at !== at, w = at ? wireOf(at) : null, meet = w && !this.hands.reaches(c, end, at!, true) ? this.hands.meeting(c, end, at!) : null, ry = rest ? this.hands.facing(c, end, rest[0], rest[2]) : 0;
    lab().edit((n) => {
      const q = cableOf(n, c.id)!, e = q.ends[end]; if (at) { const was = e.over; unplug(e); e.at = at; if (over || (was && c.ends[end].at === at)) e.over = true; if (k === 'bnc' && this.manual) e.loose = true; } else { unplug(e, rest!); e.ry = ry; }
      for (const [key, v] of drawn) { const [id, i] = key.split(':'), o = cableOf(n, id)?.ends[+i]; if (o && !o.at) Object.assign(o, v); }
      if (meet) Object.assign(cableOf(n, w!.cable)!.ends[w!.end], meet);
    }, null);
    fx.play(at ? 'plug' : 'drop'); fx.buzz(at ? 12 : 6); if (at && k === 'bnc' && !this.manual) setTimeout(() => fx.play('switch'), 190);
  }
  /** ends that were drawn over by a new connection, or by one that was moved, stay where they came to lie */
  private keep(key: string | null = null) { const drawn = new Map(this.hands.pulled); if (drawn.size) lab().edit((b) => { for (const [k, v] of drawn) { const [c, i] = k.split(':'), e = cableOf(b, c)?.ends[+i]; if (e && !e.at) Object.assign(e, v); } }, key); }
  /** what is in the hand falls onto the bench beside the place where it was let go */
  private layDown() { const s = lab(), h = s.hold, a = this.aim; if (h?.kind !== 'end' || !a) return; const [x, z] = clearSpot(s.project.bench.place, a.point.x, a.point.z, 1.5, true); this.settleEnd(cableOf(s.project.bench, h.id)!, h.end, null, [+x.toFixed(1), 0, +z.toFixed(1)]); s.drop(); this.keep(); }
  /** take one connector in the hand; whatever it was on is open from now on */
  take(id: string, end: number) {
    const s = lab(); if (s.hold) s.cancel(); const c = cableOf(lab().project.bench, id); if (!c) return; const e = c.ends[end], from = this.hands.poseOf(c, end), L = this.hands.length(id);
    this.aim = { id: null, point: from.pos.clone().addScaledVector(from.dir, 0.8), device: null, bench: false }; lab().pick({ kind: 'end', id, end, fresh: false }); // the hand is at the connector from the start: anywhere else it would draw the loose ends along
    lab().edit((n) => { const q = cableOf(n, id)!; if (e.at) unplug(q.ends[end], e.rest ?? this.beside(e.at)); if (!q.len && q.kind !== 'jumper') q.len = CABLE_INFO[q.kind].len.find((l) => l >= L) ?? CABLE_INFO[q.kind].len.at(-1)!; }, null);
    fx.play(e.at ? 'unplug' : 'drop'); fx.buzz(8); useHud.setState({ choose: null, hud: null });
  }
  /** bare bench in front of a point */
  private beside(at: PointId): [number, number, number] { const p = this.pose(at)?.pos ?? new THREE.Vector3(46, 0, 8), [x, z] = clearSpot(lab().project.bench.place, p.x, p.z + 3, 1.5, true); return [+x.toFixed(1), 0, +z.toFixed(1)]; }
  /** turn the collar of a BNC plug a quarter turn: to its stop, or back */
  twist(id: string, end: number) { const e = cableOf(lab().project.bench, id)?.ends[end]; if (!e?.at) return; lab().edit((n) => { const q = cableOf(n, id)!.ends[end]; if (q.loose) delete q.loose; else q.loose = true; }); fx.play('switch'); fx.buzz(14); useLab.setState({ sel: { kind: 'cable', id, end } }); }
  /** open one connection and leave the connector on the bench */
  pullOff(id: string, end: number) { const c = cableOf(lab().project.bench, id), e = c?.ends[end]; if (!c || !e?.at) return; const r = this.beside(e.at); lab().edit((n) => { const q = cableOf(n, id)!.ends[end]; unplug(q, r); q.ry = this.hands.facing(c, end, r[0], r[2]); }); fx.play('unplug'); fx.buzz(8); }
  /** let go of what is held at the present aim. Returns false when it stays in the hand. */
  private place(strict = false): boolean {
    const s = lab(), h = s.hold, a = this.aim; if (!h || !a) return false;
    const b = s.project.bench, occ = occupancy(b), bad = (t: string) => { s.toast({ kind: 'warn', text: t }); fx.play('deny'); return false; };
    const onTable = a.bench && !a.id, rest = (): [number, number, number] => { const [x, z] = clearSpot(b.place, clamp(a.point.x, BENCH.x0 + 4, BENCH.x1 - 4), clamp(a.point.z, -25, 34)); return [+x.toFixed(1), 0, +z.toFixed(1)]; };
    if (h.kind === 'end') {
      const c = cableOf(b, h.id)!, k = connOf(c, h.end); let at = a.id;
      if (at) { const e = this.endProblem(c, h.end, at); if (e) return bad(e); if (k === 'tip' && !s.settings.probeHold) at = null; } else if (!onTable) return strict ? false : bad('ยังไม่ตรงช่องเสียบ ขยับเข้าใกล้หรือซูมเข้าอีก');
      this.settleEnd(c, h.end, at, at ? null : rest());
      const rep = s.repeat, left = looseEnds(lab().project.bench, cableOf(lab().project.bench, c.id)!); s.drop(); this.keep();
      if (rep && at && c.kind === rep.kind) { if (left.length) { this.take(c.id, left[0]); useLab.setState({ repeat: rep }); } else lab().takeCable(rep.kind, rep.color, { repeat: true }); }
      else if (at) useLab.setState({ sel: left.length || this.assist === 'beginner' || k === 'bnc' ? { kind: 'cable', id: c.id, end: h.end } : null });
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
    if (hit.cable !== undefined && hit.end !== undefined) { this.take(hit.cable, hit.end); return true; }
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
  /** what the pointer is on. Connectors are found by their outline on the screen, so that thin and overlapping ones can be hit. */
  private resolve(x: number, y: number, touch: boolean): Hit | null {
    const roots = [...this.roots(), this.loose, this.room.root], one = (a: number, b: number) => { const i = this.cast(a, b, roots)[0]; return i ? this.describe(i) : null; };
    const h = one(x, y), c = this.hands.near(x, y, touch ? 20 : 6), solid = !!h && (!!h.ctl || !!h.part);
    if (c[0] && (c[0].d <= 0 || !solid)) return { point: h?.point ?? new THREE.Vector3(), device: h?.device, cable: c[0].cable, end: c[0].end, alike: Hands.alike(c, touch) };
    if (solid) return h; const w = this.hands.body(x, y, touch ? 14 : 5); if (w) return { point: h?.point ?? new THREE.Vector3(), device: h?.device, cable: w };
    if (touch || this.rig.goal.dist > 60) { const R = touch ? 13 : 6; for (let k = 0; k < 8; k++) { const q = one(x + Math.cos(k * 0.785) * R, y + Math.sin(k * 0.785) * R); if (q?.ctl && !q.ctl.id.startsWith('room.')) return q; } }
    return h;
  }
  private px(p: THREE.Vector3) { const q = this.el.getBoundingClientRect(), v = p.clone().project(this.cam); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height }; }
  /** pixels a centimetre takes up at this place */
  private zoomAt(p: THREE.Vector3) { return this.H / (2 * Math.tan((this.cam.fov * Math.PI) / 360) * Math.max(1, this.cam.position.distanceTo(p))); }
  /** what a held item is over: plugs and parts in the way are ignored */
  private aimAt(x: number, y: number) {
    const s = lab(), roots = [...this.roots(), this.room.root], hide = [...this.parts.values()].map((p) => p.m.root), help = this.assist === 'beginner' ? 1.6 : 0.7; for (const o of hide) o.visible = false;
    const vis = (o: THREE.Object3D | null): boolean => !o || (o.visible && vis(o.parent)), i = this.cast(x, y, roots).find((q) => vis(q.object)); for (const o of hide) o.visible = true;
    if (!i) { this.aim = null; return; }
    const h = this.describe(i), a: Aim = { id: null, point: i.point, device: h.device ?? null, bench: i.object.userData.surface === 'bench' }, end = s.hold?.kind === 'end' ? s.hold : null, c = end && cableOf(s.project.bench, end.id), k = c ? connOf(c, end.end) : null;
    if (h.device?.snap) a.id = h.device.snap(i.point, clamp(this.rig.goal.dist * 0.008, 0.3, 0.7) * (end ? help : 1)); else if (!end && h.terminal) a.id = h.terminal;
    if (c && k) {
      // sockets and legs stand proud of the panel: judged by how near they are on the screen
      const b = s.project.bench, near: [PointId, number][] = [], R = (this.down.touch ? 30 : 20) * help, look = (id: PointId, bias = 0) => { const p = this.pose(id); if (!p || p.dir.dot(this.cam.position.clone().sub(p.pos)) < 0) return; const q = this.px(p.pos), d = Math.hypot(q.x - x, q.y - y) + bias; if (d < Math.max(R, this.zoomAt(p.pos) * (jackOf(id) === 'bnc' ? 0.8 : jackOf(id) === 'banana' ? 0.6 : 0.2)) && !this.behind(p.pos)) near.push([id, d]); };
      for (const t of TERMINALS) if ((t.device !== 'trainer' || t.jack !== 'hole') && !b.place[t.device].away) look(t.id);
      if (grips(k)) for (const p of b.parts) p.pins.forEach((_, n) => look(leadPoint(p.id, n)));
      // the nose of a connector that lies about: a smaller target, so that things can still be laid down beside it
      if (grips(k)) for (const id of this.bare(c.id, end!.end)) { const m = this.hands.metal(id); if (!m) continue; const p = this.px(m.pos), q = this.px(m.to), dx = q.x - p.x, dy = q.y - p.y, u = clamp(((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(x - p.x - dx * u, y - p.y - dy * u), r = Math.max((this.down.touch ? 18 : 11) * help, this.zoomAt(m.pos) * 0.45); if (d < r && !this.behind(m.pos)) near.push([id, Math.max(0, d - r / 2)]); }
      if (a.id) { const p = this.px(this.pose(a.id)!.pos); near.push([a.id, Math.hypot(p.x - x, p.y - y)]); if (jackOf(a.id) !== 'hole') a.id = null; }
      const right = near.filter(([id]) => fits(k, id)), best = (help > 1 && right.length ? right : near).sort((u, v) => u[1] - v[1])[0]; a.id = best?.[0] ?? null;
      // a leg in the hole is what a clip there closes on
      if (a.id && grips(k) && jackOf(a.id) === 'hole') for (const p of b.parts) { const n = p.pins.indexOf(a.id); if (n >= 0) { a.id = leadPoint(p.id, n); break; } }
      a.why = a.id ? this.endProblem(c, end!.end, a.id) : null;
    }
    this.aim = a;
  }
  /** something solid stands between the eye and this place */
  private behind(p: THREE.Vector3) { const d = p.clone().sub(this.cam.position), l = d.length(); this.ray.set(this.cam.position, d.divideScalar(l)); this.ray.far = l - 1.3; const hit = this.ray.intersectObjects(this.roots(), true).some((q) => q.object.visible); this.ray.far = Infinity; return hit; }
  /** the aim one hole further, in the direction of the arrow as seen on the screen */
  nudge(dx: number, dz: number) {
    const a = this.aim, h = lab().hold; if (!a || !h) return; const T = this.devices.get('trainer')!, from = a.id ? this.pose(a.id)!.pos : a.point.clone(), ry = (lab().project.bench.place.trainer.ry * Math.PI) / 180, turn = Math.round((this.rig.goal.yaw - ry) / (Math.PI / 2)) * (Math.PI / 2) + ry, d = new THREE.Vector3(dx, 0, dz).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    if (h.kind === 'part') a.point = a.point.clone().addScaledVector(d, PITCH); else for (let i = 1; i <= 16; i++) { const p = from.clone().addScaledVector(d, i * PITCH * 0.5), id = T.snap!(p, 0.17); if (id && id !== a.id && (!leadOf(a.id ?? '') || this.pose(id)!.pos.distanceTo(from) > 0.35)) { a.id = id; a.point = this.pose(id)!.pos.clone(); a.device = T; a.bench = false; break; } }
    const c = h.kind === 'end' && cableOf(lab().project.bench, h.id); a.why = c && a.id ? this.endProblem(c, h.end, a.id) : null; fx.play('detent'); fx.buzz(4); this.sync(); this.tipAtAim();
  }
  private tipAtAim() { const a = this.aim; if (!a) return; const q = this.px(a.id ? this.pose(a.id)!.pos : a.point); this.hud(null, q.x, q.y); }
  private hud(h: Hit | null, x: number, y: number) {
    const b = lab().project.bench; let v: { title: string; value: string; tone: 'plain' | 'ok' | 'bad' } | null = null;
    if (lab().hold && this.aim) {
      const hold = lab().hold!, occ = occupancy(b), id = this.aim.id;
      if (hold.kind === 'end') { const c = cableOf(b, hold.id), e = this.aim.why, on = c?.ends[hold.end].at; v = { title: c ? CABLE_ENDS[c.kind][hold.end].label : '', value: id ? e ?? `${on ? 'แตะอยู่ที่ ' : ''}${pointLabel(id, b)}${c && wireOf(id) && !this.hands.reaches(c, hold.end, id, true) ? ' ปล่อยแล้วจะดึงมาหากัน' : ''}` : this.aim.bench ? 'วางบนโต๊ะ' : 'เลื่อนไปที่จุดต่อ', tone: e ? 'bad' : id ? 'ok' : 'plain' }; }
      else { const p = b.parts.find((q) => q.id === hold.id)!, d = PARTS.get(p.type)!, t = hold.kind === 'lead' ? [id] : this.partTarget(p, hold.rot), e = t ? t.map((q) => this.pinProblem(q, occ)).find(Boolean) : null; v = { title: `${partLabel(p)} ขา ${d.pins[hold.kind === 'lead' ? hold.pin : 0]}`, value: t ? (e ?? pointLabel(t[0]!)) : this.aim.bench ? 'วางบนโต๊ะ' : 'เลื่อนไปที่บอร์ด', tone: e ? 'bad' : t ? 'ok' : 'plain' }; }
    } else if (h?.ctl) v = { title: h.ctl.name, value: h.ctl.value?.(b) ?? '', tone: 'plain' };
    else if (h?.part) { const p = b.parts.find((q) => q.id === h.part); if (p) v = { title: partLabel(p), value: p.damaged ? `เสียหาย: ${p.damaged}` : h.lead !== undefined && p.pins[h.lead] ? `ขา ${PARTS.get(p.type)!.pins[h.lead]} ที่ ${pointLabel(p.pins[h.lead]!)}` : PARTS.get(p.type)!.ratings, tone: p.damaged ? 'bad' : 'plain' }; }
    else if (h?.cable !== undefined) { const c = cableOf(b, h.cable); if (c) v = h.end === undefined ? { title: cableName(b, c), value: 'แตะเพื่อดูปลายทั้งหมด', tone: 'plain' } : (h.alike?.length ?? 0) > 1 ? { title: `มี ${h.alike!.length} ปลายซ้อนกัน`, value: 'แตะเพื่อเลือก', tone: 'plain' } : { title: `${CABLE_ENDS[c.kind][h.end].label} ของ${cableName(b, c)}`, value: whereIs(b, c, h.end), tone: 'plain' }; }
    else if (h?.device?.id === 'trainer' && this.rig.goal.dist < 60) { const id = h.device.snap!(h.point, 0.2); if (id) v = { title: pointLabel(id), value: '', tone: 'plain' }; }
    else if (h?.terminal) v = { title: pointLabel(h.terminal), value: '', tone: 'plain' };
    const q = this.el.getBoundingClientRect(); useHud.setState({ hud: v ? { ...v, x: x - q.left, y: y - q.top } : null });
  }

  private listen() {
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K | string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f, o); this.off.push(() => t.removeEventListener(k, f, o)); };
    on(this.el, 'pointerdown', (e: PointerEvent) => this.onDown(e)); on(window, 'pointermove', (e: PointerEvent) => this.onMove(e)); on(window, 'pointerup', (e: PointerEvent) => this.onUp(e)); on(window, 'pointercancel', (e: PointerEvent) => this.onUp(e, true));
    on(this.el, 'webglcontextlost', (e: Event) => { e.preventDefault(); this.lost = true; this.alive = false; this.onLost(); });
    on(this.el, 'contextmenu', (e: Event) => e.preventDefault()); on(this.el, 'pointerleave', () => { if (!this.drag) { this.hover = null; this.over(null); if (!useHud.getState().fine) useHud.setState({ hud: null }); } });
    on(this.el, 'wheel', (e: WheelEvent) => {
      e.preventDefault(); const h = !lab().hold && !e.ctrlKey ? this.resolve(e.clientX, e.clientY, false) : null, n = -Math.sign(e.deltaY);
      if (h?.ctl?.turn && this.rig.goal.dist < 75) { this.turn(h.ctl, n, e.shiftKey, h.ctl.id); this.hud(h, e.clientX, e.clientY); return; }
      const g = this.cast(e.clientX, e.clientY, [this.room.root, ...this.roots()])[0]; this.rig.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016), g?.point); this.need = 30;
    }, { passive: false });
    // the browser would turn a tap into a mouse click as well, and give it to whatever the tap has just opened there
    on(this.el, 'touchend', (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    on(window, 'keydown', (e: KeyboardEvent) => this.onKey(e)); on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code)); on(window, 'blur', () => this.keys.clear());
    this.off.push(useLab.subscribe((s, p) => {
      if (s.settings.quality !== p.settings.quality) { this.quality = s.settings.quality; setDetail(this.quality); setCables(this.quality); this.scale = 1; this.setPost(); }
      if (s.project.id !== p.project.id) { this.aim = null; this.hands.forget(); this.applyCam(true); this.sync(true); return; }
      if (s.cam.seq !== p.cam.seq) this.applyCam();
      if (s.hold !== p.hold) { this.sure(false); this.touching = null; if (!s.hold) this.aim = null; else if (!this.aim) { if (this.hover && !this.down.touch) this.aimAt(this.hover.x, this.hover.y); this.aim ??= { id: null, point: this.rig.goal.t.clone().setY(8), device: null, bench: false }; } }
      if (s.project.bench !== p.project.bench || s.hold !== p.hold || s.sel !== p.sel || s.settings.showRow !== p.settings.showRow || s.project.assist !== p.project.assist) this.sync();
      this.need = Math.max(this.need, 3);
    }));
    this.off.push(useHud.subscribe((h, p) => { if (h.choose !== p.choose) { this.hinted = null; this.highlight(); this.need = Math.max(this.need, 3); } }));
    this.off.push(this.sim.on((m) => { if (m.t === 'frame') this.need = Math.max(this.need, 1); }));
  }
  private turn(c: Control, n: number, fine: boolean, key: string) { const b0 = lab().project.bench; lab().edit((b) => c.turn!(b, n, fine), c.undo === false ? null : key); if (JSON.stringify(b0) !== JSON.stringify(lab().project.bench)) { fx.play('detent'); fx.buzz(3); } }
  private press(c: Control) { const room = c.id.startsWith('room.'); if (room) c.press?.(lab().project.bench); else lab().edit((b) => c.press!(b), c.undo === false ? null : c.id); fx.play(c.kind === 'toggle' || c.kind === 'rocker' ? 'switch' : 'button'); fx.buzz(8); }

  /** work a control by name, exactly as a hand on the model would */
  act(id: string, how: 'turn' | 'press' | 'release', n = 1, fine = false) {
    for (const d of this.devices.values()) { if (lab().project.bench.place[d.id].away) continue; const c = d.controls.find((x) => x.id === id); if (!c) continue; if (how === 'turn') { if (c.turn) this.turn(c, n, fine, id); } else if (how === 'press') this.press(c); else { lab().edit((b) => c.release?.(b), null); fx.play('button'); } return; }
  }
  /** something was just taken from a panel and is still under the finger or the button: go on carrying it over the bench */
  carry(e: PointerEvent) {
    const touch = e.pointerType !== 'mouse'; fx.wake(); this.ptr.clear(); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, touch }; this.hover = { x: e.clientX, y: e.clientY }; this.drag = { k: 'carry' }; this.out = true; this.raise = touch ? RAISE : 0;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ } this.aimAt(e.clientX, e.clientY - this.raise); this.sync();
  }
  private out = false;

  /** pixels the carried thing is above the finger: none for a tap, then rising until the finger no longer covers it */
  private raise = 0; private wait = 0;
  /** after a finger has stayed for `ms`. On a slow phone the finger may be up already with the news still waiting behind a long frame, so that is let through first; for the same reason presses are timed by when they happened, not by when they are handled. */
  private later(ms: number, f: () => void) { clearTimeout(this.wait); this.wait = window.setTimeout(() => { this.wait = window.setTimeout(f, 30); }, ms - 30); }
  private over(h: Hit | null) { const id = h?.end !== undefined ? h.cable! : null; if (id !== this.under) { this.under = id; this.highlight(); this.need = Math.max(this.need, 2); } }
  /** first show the hole and let it be moved by arrows, then plug in when it is confirmed */
  private sure(on: boolean) { if (useHud.getState().fine !== on) useHud.setState({ fine: on }); }
  /** a hole of a breadboard is smaller than the tip of a finger from here */
  private tiny() { const a = this.aim; return !!a?.id && this.down.touch && jackOf(a.id) === 'hole' && this.zoomAt(this.pose(a.id)!.pos) * PITCH < 15; }
  private choose(h: Hit, x: number, y: number, then: Choose['then']) { const q = this.el.getBoundingClientRect(); useHud.setState({ hud: null, choose: { x: x - q.left, y: y - q.top, list: h.alike!.map((c) => ({ cable: c.cable, end: c.end, x: c.x - q.left, y: c.y - q.top })), then } }); fx.play('button'); fx.buzz(10); }
  /** hold a finger on something, or click it with the right button: its card, without moving it */
  private inspect(h: Hit, x: number, y: number) {
    if (h.end !== undefined) { if (h.alike!.length > 1) { this.choose(h, x, y, 'inspect'); return; } useLab.setState({ sel: { kind: 'cable', id: h.cable!, end: h.end } }); }
    else if (h.part || h.cable) useLab.setState({ sel: h.part ? { kind: 'part', id: h.part } : { kind: 'cable', id: h.cable! } }); else if (h.device && !h.ctl) useLab.setState({ sel: { kind: 'device', id: h.device.id } }); else return;
    fx.play('button'); fx.buzz(20); useHud.setState({ hud: null });
  }
  /** a BNC plug that is turned to its stop does not come off by pulling */
  private locked(h: Hit) { const c = h.end !== undefined && cableOf(lab().project.bench, h.cable!), e = c && c.ends[h.end!]; return !!e && this.manual && !!e.at && !e.loose && jackOf(e.at) === 'bnc'; }

  private onDown(e: PointerEvent) {
    fx.wake(); (document.activeElement as HTMLElement | null)?.blur?.(); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); const touch = e.pointerType !== 'mouse'; clearTimeout(this.wait);
    if (this.ptr.size > 1) { this.endDrag(true); this.drag = { k: lab().hold && this.rig.mode !== 'top' ? 'orbit' : 'pan' }; useHud.setState({ hud: null }); return; }
    this.down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, touch }; this.hover = { x: e.clientX, y: e.clientY }; try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    if (e.button === 1 || e.button === 2) { this.drag = { k: 'pan' }; return; }
    if (lab().hold) {
      if (!touch) { this.drag = null; return; }
      const D: Drag = (this.drag = { k: 'carry' }); this.raise = 0; this.aimAt(e.clientX, e.clientY); this.sync(); this.hud(null, e.clientX, e.clientY);
      this.later(240, () => { if (this.drag === D && !this.raise) { this.raise = RAISE; this.follow(); } }); return;
    }
    const h = this.resolve(e.clientX, e.clientY, touch), base: Drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' }, { arrange, sel } = lab();
    if (h?.end === undefined && h?.ctl?.kind === 'hold') { this.press(h.ctl); this.drag = { k: 'hold', c: h.ctl }; this.hud(h, e.clientX, e.clientY); return; }
    if (h?.ctl?.kind === 'knob' && !arrange) { this.drag = { k: 'knob', c: h.ctl, acc: 0, moved: false, key: `${h.ctl.id}#${this.down.t}` }; this.hud(h, e.clientX, e.clientY); return; }
    if (h?.device && h.part === undefined && h.cable === undefined && (arrange || (sel?.kind === 'device' && sel.id === h.device.id && !h.ctl))) { this.drag = { k: 'device', d: h.device, off: h.device.root.position.clone().sub(this.table(e.clientX, e.clientY)), key: `move#${this.down.t}`, told: false, moved: false }; return; }
    this.drag = h && (h.ctl || h.part || h.cable !== undefined || h.device) ? { k: 'tap', hit: h } : base;
    if (this.drag.k === 'tap' && !h!.ctl) { const D = this.drag; this.later(480, () => { if (this.drag === D) { this.drag = { k: 'idle' }; this.inspect(h!, e.clientX, e.clientY); } }); }
  }
  /** the thing in the hand goes where the pointer is */
  private follow() { if (!this.hover) return; const x = this.hover.x, y = this.hover.y - this.raise; this.aimAt(x, y); this.sync(); this.hud(null, x, y); }
  private table(x: number, y: number) { const q = this.el.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - q.left) / q.width) * 2 - 1, -((y - q.top) / q.height) * 2 + 1), this.cam); return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? new THREE.Vector3(); }

  private onMove(e: PointerEvent) {
    const p = this.ptr.get(e.pointerId), touch = e.pointerType !== 'mouse';
    if (!p) { if (e.target !== this.el) { return; } this.hover = { x: e.clientX, y: e.clientY }; if (lab().hold) { this.aimAt(e.clientX, e.clientY); this.sync(); this.hud(null, e.clientX, e.clientY); } else { const h = this.resolve(e.clientX, e.clientY, false); this.over(h); this.hud(h, e.clientX, e.clientY); this.el.style.cursor = h?.end !== undefined || h?.part ? 'grab' : h?.ctl ? (h.ctl.kind === 'knob' ? 'ns-resize' : 'pointer') : h?.cable ? 'pointer' : ''; } return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (this.ptr.size > 1) { // two fingers: pinch and pan; with something in the hand they turn the view instead
      const o = [...this.ptr.entries()].find(([id]) => id !== e.pointerId)![1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      if (this.drag?.k === 'orbit') { this.rig.rotate(dx / 2, dy / 2); if (d0 > 30 && d1 > 30) { let t = Math.atan2(e.clientY - o.y, e.clientX - o.x) - Math.atan2(p.y - o.y, p.x - o.x); t -= Math.round(t / (2 * Math.PI)) * 2 * Math.PI; this.rig.goal.yaw += t; } } else this.rig.pan(dx / 2, dy / 2, this.H); if (d0 > 8 && d1 > 8) { const g = this.cast((e.clientX + o.x) / 2, (e.clientY + o.y) / 2, [this.room.root, ...this.roots()])[0]; this.rig.zoom(d0 / d1, g?.point); } p.x = e.clientX; p.y = e.clientY; this.need = 30; return;
    }
    p.x = e.clientX; p.y = e.clientY; const far = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > (touch ? 9 : 5), D = this.drag; this.hover = { x: e.clientX, y: e.clientY };
    if (lab().hold && (D?.k === 'carry' || !D)) { if (!D && far) { this.drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' }; return; } if (!touch) this.raise = 0; else if (D && (far || this.raise)) this.raise = Math.min(RAISE, this.raise + Math.hypot(dx, dy) * 0.9); else if (D) return; if (far) this.sure(false); this.follow(); return; }
    if (!D) return;
    if (D.k === 'cam') { this.rig.rotate(dx, dy); this.need = 30; }
    else if (D.k === 'pan') { this.rig.pan(dx, dy, this.H); this.need = 30; }
    else if (D.k === 'knob') { D.acc += (dx - dy) / (D.c.pitch ?? 5); const n = Math.trunc(D.acc); if (far) D.moved = true; if (n && D.moved) { D.acc -= n; this.turn(D.c, n, e.shiftKey, D.key); } this.hud({ ctl: D.c, point: new THREE.Vector3() }, this.down.x, this.down.y); }
    else if (D.k === 'tap' && far) {
      const h = D.hit; clearTimeout(this.wait);
      if (h.end !== undefined && h.alike!.length > 1) { this.drag = { k: 'idle' }; this.choose(h, this.down.x, this.down.y, 'take'); }
      else if (this.locked(h)) this.drag = { k: 'twist', id: h.cable!, end: h.end!, acc: 0, from: 1 };
      else if ((h.part || h.end !== undefined) && this.grab(h)) { this.drag = { k: 'carry' }; this.raise = touch ? 12 : 0; this.follow(); }
      else if (h.cable && h.end === undefined && looseEnds(lab().project.bench, cableOf(lab().project.bench, h.cable)!).length === cableOf(lab().project.bench, h.cable)!.ends.length) this.drag = { k: 'cable', id: h.cable, last: this.table(this.down.x, this.down.y), key: `cable#${this.down.t}` };
      else this.drag = { k: this.rig.mode === 'top' ? 'pan' : 'cam' };
    } else if (D.k === 'twist') {
      D.acc += Math.hypot(dx, dy); const key = `${D.id}:${D.end}`; this.hands.turning = { key, v: clamp(1 - D.acc / 46, 0, 1) }; this.hands.stir(); this.need = 3;
      if (D.acc >= 46) { this.hands.turning = null; this.drag = { k: 'idle' }; this.twist(D.id, D.end); lab().toast({ kind: 'info', text: 'คลายล็อก BNC แล้ว', sub: 'ลากอีกครั้งเพื่อดึงหัวออก' }); }
    } else if (D.k === 'cable') {
      const t = this.table(e.clientX, e.clientY), mx = t.x - D.last.x, mz = t.z - D.last.z, c = cableOf(lab().project.bench, D.id); if (!c) return; if (c.ends.some((q) => q.rest && (q.rest[0] + mx < BENCH.x0 + 2 || q.rest[0] + mx > BENCH.x1 - 2 || q.rest[2] + mz < BENCH.z0 + 5 || q.rest[2] + mz > BENCH.z1 - 2))) return;
      D.last = t; this.hands.shift(D.id, mx, mz); lab().edit((n) => { for (const q of cableOf(n, D.id)!.ends) if (q.rest) q.rest = [+(q.rest[0] + mx).toFixed(2), 0, +(q.rest[2] + mz).toFixed(2)]; }, D.key);
    } else if (D.k === 'device') {
      if (!far && !D.moved) return; D.moved = true; const t = this.table(e.clientX, e.clientY).add(D.off), pl = lab().project.bench.place, id = D.d.id, x0 = pl[id].x, z0 = pl[id].z;
      // up against another instrument it slides along it
      for (const [x, z] of [[t.x, t.z], [t.x, z0], [x0, t.z]]) { const q: Place = { x: +x.toFixed(1), z: +z.toFixed(1), ry: pl[id].ry }; if ((q.x !== x0 || q.z !== z0) && standsFree(pl, id, q)) { if (!this.move(id, q, D.key) && !D.told) { D.told = true; lab().toast({ kind: 'info', text: 'สายตึงแล้ว', sub: 'ถอดปลายสายก่อน หรือเลือกสายที่ยาวกว่านี้' }); fx.play('deny'); } break; } }
    }
  }
  /** stand an instrument somewhere else. Its plugs go with it; when a cable would not reach, it stays where it was. */
  private move(id: DeviceId, to: Place, key: string): boolean {
    const was = lab().project.bench, turn = ((to.ry - was.place[id].ry) * Math.PI) / 180;
    lab().edit((b) => {
      const on = id === 'trainer' ? aboard(b) : []; b.place[id] = to; for (const q of on) { const [x, z] = toBench(to, q.x, q.z); q.e.rest = [+x.toFixed(2), 0, +z.toFixed(2)]; if (q.e.ry !== undefined) q.e.ry = +(q.e.ry + turn).toFixed(3); }
      clearFrom(b, (e) => on.some((q) => q.e === e) || (id !== 'trainer' && onDeck(b.place, e.rest![0], e.rest![2]))); // what lies in the way is pushed aside
    }, key);
    if (!this.hands.allReach()) return true; lab().edit((b) => { b.place[id] = was.place[id]; b.cables = structuredClone(was.cables); }, key); return false;
  }
  /** loose ends that were pulled along, or that an instrument now stands on, find a place beside it */
  private tidyUp(key: string) { this.keep(key); lab().edit((b) => clearFrom(b), key); }
  /** turn an instrument on the spot, degrees */
  turnDevice(id: DeviceId, deg: number) {
    const pl = lab().project.bench.place, p = pl[id], ry = ((((p.ry + deg + 180) % 360) + 360) % 360) - 180, key = `turn#${id}`; if (!standsFree(pl, id, { ...p, ry })) { lab().toast({ kind: 'warn', text: 'หมุนตรงนี้ไม่ได้', sub: 'ติดเครื่องข้างๆ หรือขอบโต๊ะ ลากออกมาก่อน' }); fx.play('deny'); return; }
    if (this.move(id, { x: p.x, z: p.z, ry }, key)) { this.tidyUp(key); fx.play('detent'); } else { lab().toast({ kind: 'info', text: 'สายตึงแล้ว หมุนต่อไม่ได้' }); fx.play('deny'); }
  }
  private endDrag(cancelled = false) {
    const D = this.drag; this.drag = null; clearTimeout(this.wait); void cancelled; if (this.hands.turning) { this.hands.turning = null; this.hands.stir(); }
    if (D?.k === 'hold') { lab().edit((b) => D.c.release?.(b), null); fx.play('button'); } if (D?.k === 'device' && D.moved) this.tidyUp(D.key);
  }
  private onUp(e: PointerEvent, cancelled = false) {
    if (!this.ptr.delete(e.pointerId)) return; const D = this.drag, still = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < (this.down.touch ? 9 : 5);
    if (this.ptr.size) { this.drag = { k: lab().hold || D?.k === 'idle' ? 'idle' : 'pan' }; return; }
    this.endDrag(cancelled); const out = this.out; this.out = false; if (out) { useHud.setState({ dragging: false }); if (cancelled || document.elementFromPoint(e.clientX, e.clientY)?.closest('.panel,.dock,.top,.float')) { lab().cancel(); this.aim = null; this.sync(); useHud.setState({ hud: null }); return; } }
    if (cancelled) return;
    if (D?.k === 'idle' || D?.k === 'twist' || D?.k === 'cable') { this.need = 3; return; }
    if (D?.k === 'device') { if (!D.moved) useLab.setState({ sel: { kind: 'device', id: D.d.id } }); return; }
    if (D?.k === 'carry') {
      if (this.down.touch && still && e.timeStamp - this.down.t < 400 && !out && !this.raise) { // a tap: exactly where the finger was
        const was = this.aim?.id, again = useHud.getState().fine; if (this.tiny() && !(again && was && was === this.asked)) { this.asked = was ?? null; this.sure(true); this.tipAtAim(); return; } this.place(); this.after(); return;
      }
      if (!this.place(true) && !this.down.touch) { if (lab().hold?.kind === 'end') this.layDown(); else if (!lab().hold?.fresh) lab().cancel(); } this.after(); return;
    }
    if (e.button === 2 && still && !lab().hold) { const h = this.resolve(e.clientX, e.clientY, false); if (h) this.inspect(h, e.clientX, e.clientY); return; }
    if (!D && lab().hold) { if (still) { this.aimAt(e.clientX, e.clientY); this.place(); this.after(); } return; }
    if (D?.k === 'knob' && !D.moved && D.c.press) this.press(D.c);
    if (D?.k !== 'tap' && D?.k !== 'cam' && D?.k !== 'pan') { if (this.down.touch) setTimeout(() => { if (!lab().hold) useHud.setState({ hud: null }); }, 900); return; }
    if (!still) return;
    const h = D.k === 'tap' ? D.hit : null, now = performance.now(), dbl = now - this.lastTap.t < 340 && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 24; this.lastTap = { t: now, x: e.clientX, y: e.clientY };
    if (h?.end !== undefined) {
      if (h.alike!.length > 1) { this.choose(h, e.clientX, e.clientY, 'take'); return; } const q = cableOf(lab().project.bench, h.cable!)!.ends[h.end];
      if (this.manual && q.at && jackOf(q.at) === 'bnc') this.twist(h.cable!, h.end); else { this.take(h.cable!, h.end); if (!this.down.touch) this.follow(); } return;
    }
    if (h?.ctl) { this.press(h.ctl); this.hud(h, e.clientX, e.clientY); return; }
    if (h?.part || h?.cable !== undefined) { useLab.setState({ sel: h.part ? { kind: 'part', id: h.part } : { kind: 'cable', id: h.cable! } }); fx.play('button'); this.hud(h, e.clientX, e.clientY); return; }
    if (lab().sel) useLab.setState({ sel: null });
    if (dbl) { if (h?.device && !(this.rig.mode === 'focus' && this.rig.focus === h.device.id)) lab().look('focus', h.device.id); else lab().look('bench'); }
    this.hud(h, e.clientX, e.clientY);
  }
  private asked: PointId | null = null;
  private after() { if (lab().hold) { if (this.down.touch || !this.hover) this.sync(); else this.follow(); } else { this.aim = null; this.sync(); useHud.setState({ hud: null }); } }

  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable],dialog')) return;
    const s = lab(), mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); return; } if (mod && e.code === 'KeyY') { e.preventDefault(); s.redo(); return; } if (mod || e.altKey) return;
    switch (e.code) {
      case 'Escape': if (useHud.getState().choose) useHud.setState({ choose: null }); else if (s.hold) { s.cancel(); this.aim = null; this.sync(); } else useLab.setState({ sel: null, arrange: false }); return;
      case 'KeyR': if (s.hold) { this.rotateHeld(); this.sync(); } else if (s.sel?.kind === 'device') this.turnDevice(s.sel.id as DeviceId, e.shiftKey ? 15 : -15); return;
      case 'Enter': if (s.hold && this.aim?.id) { this.place(); this.after(); } return;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': if (s.hold && this.aim) { e.preventDefault(); this.nudge(e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0, e.code === 'ArrowUp' ? -1 : e.code === 'ArrowDown' ? 1 : 0); return; } break;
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
  private touching: { id: PointId; t: number } | null = null;
  /** a needle or hook held on bare metal makes contact while it is held there, before it is let go */
  private contact(now: number) {
    const h = lab().hold; if (h?.kind !== 'end' || !this.aim) return; const c = cableOf(lab().project.bench, h.id), k = c && connOf(c, h.end); if (!c || (k !== 'tip' && k !== 'hook')) return;
    const at = c.ends[h.end].at, want = this.aim.id && !this.aim.why && this.drag?.k !== 'orbit' && (!wireOf(this.aim.id) || this.hands.reaches(c, h.end, this.aim.id, true)) ? this.aim.id : null;
    if (at && at !== want) { lab().edit((n) => { const e = cableOf(n, h.id)!.ends[h.end]; unplug(e, e.rest); }, null); this.touching = null; return; }
    if (!want) this.touching = null; else if (this.touching?.id !== want) this.touching = { id: want, t: now }; else if (!at && now - this.touching.t > 130) { const over = canClipOver(lab().project.bench, c, h.end, want); lab().edit((n) => { const e = cableOf(n, h.id)!.ends[h.end]; e.at = want; if (over) e.over = true; }, null); fx.play('detent'); fx.buzz(5); if (this.hover) this.tipAtAim(); }
  }
  private loop = (now: number) => {
    if (!this.alive) return; requestAnimationFrame(this.loop); if (document.hidden) return;
    const raw = now - this.last; this.last = now; this.tick(now, Math.min(0.1, raw / 1000 || 0.016), raw);
  };
  /** something moved that is not in the bench state: its shadow is owed */
  private soft = false; private shade = 0;
  private tick(now: number, dt: number, raw = 1e3) {
    this.resize();
    const b = lab().project.bench, f = this.sim.frame; let live = false;
    if (this.keys.size) { const k = (a: string, c: string) => (this.keys.has(a) || this.keys.has(c) ? 1 : 0), v = 45 * dt; this.rig.walk((k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')) * v, (k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown')) * v); this.need = 20; }
    live = this.rig.update(dt, this.W, this.H) || live; if (this.room.update(dt)) live = this.r.shadowMap.needsUpdate = true;
    for (const d of this.devices.values()) live = d.render(f, b, dt) || live;
    for (const p of this.parts.values()) if (p.m.render) live = p.m.render(f?.stats, b.sim.running && !f?.error) || live;
    this.contact(now); if (this.hands.update(dt)) live = this.soft = true;
    if (this.soft) { live = true; if (++this.shade >= PRESET[this.quality].shade) { this.r.shadowMap.needsUpdate = true; this.soft = false; this.shade = 0; } }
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
  /** while a finger carries something, an enlarged view of the spot it will go to, on the other side of the screen. The
   *  held connector is drawn as a ghost with solid metal, so that its contact and the hole under it are both seen. */
  private magnify() {
    const { loupe: had, fine } = useHud.getState(), a = this.aim, on = this.down.touch && !!lab().hold && !!a && ((this.drag?.k === 'carry' && !!this.hover && this.raise > 6) || fine); if (!on) { if (had) useHud.setState({ loupe: null }); return; }
    const q = this.el.getBoundingClientRect(), S = Math.round(Math.min(172, this.W * 0.42, this.H * 0.42)), pt = a!.id ? this.pose(a!.id)!.pos : a!.point, spot = fine || !this.hover ? this.px(pt) : { x: this.hover.x, y: this.hover.y - this.raise }, x = spot.x - q.left, y = spot.y - q.top, i = this.rig.inset, left = Math.round(x > this.W / 2 ? i.l + 14 : this.W - i.r - S - 14), top = this.H < 480 ? 12 : 88;
    const Z = clamp(30 / (this.zoomAt(pt) * PITCH), 2.2, 7), tx = Math.round(x), ty = Math.round(y); if (had?.x !== left || had.y !== top || had.s !== S || had.tx !== tx || had.ty !== ty) useHud.setState({ loupe: { x: left, y: top, s: S, tx, ty } });
    const kx = (this.W * Z) / S, ky = (this.H * Z) / S, L = this.lens; L.matrixWorld.copy(this.cam.matrixWorld); L.matrixWorldInverse.copy(this.cam.matrixWorldInverse);
    L.projectionMatrix.set(kx, 0, 0, -kx * ((x / this.W) * 2 - 1), 0, ky, 0, -ky * (1 - (y / this.H) * 2), 0, 0, 1, 0, 0, 0, 0, 1).multiply(this.cam.projectionMatrix); L.projectionMatrixInverse.copy(L.projectionMatrix).invert();
    this.hands.ghost(true); this.r.setScissorTest(true); this.r.setScissor(left, this.H - top - S, S, S); this.r.setViewport(left, this.H - top - S, S, S); this.r.render(this.scene, L); this.r.setScissorTest(false); this.r.setViewport(0, 0, this.W, this.H); this.hands.ghost(false);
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
    const w = /^(w.+):(\d)$/.exec(id); if (w) return this.hands.spot(w[1], +w[2]);
    let v: THREE.Vector3 | null = this.pose(id)?.pos ?? null; if (!v) for (const d of this.devices.values()) { const c = d.controls.find((q) => q.id === id); if (c) v = new THREE.Box3().setFromObject(c.object).getCenter(new THREE.Vector3()); }
    if (!v) { const e = this.parts.get(id); if (e) v = new THREE.Box3().setFromObject(e.m.root).getCenter(new THREE.Vector3()); } if (!v) return null;
    v = v.clone().project(this.cam); const q = this.el.getBoundingClientRect(); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height };
  }
  projectBoard(x: number, z: number) { const v = this.frame('board').localToWorld(new THREE.Vector3(x, BOARD_T, z)).project(this.cam), q = this.el.getBoundingClientRect(); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height }; }
  /** gives everything back to the graphics card at once, instead of when the browser gets round to it */
  destroy() { this.alive = false; clearTimeout(this.wait); for (const f of this.off) f(); useHud.setState({ hud: null, loupe: null, choose: null, fine: false, dragging: false }); this.hands.destroy(); this.post?.dispose(); dispose(this.scene); this.scene.environment?.dispose(); this.r.dispose(); if (!this.lost) this.r.forceContextLoss(); }
}

const vs = (v: THREE.Vector3) => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
/** quarter turns of a [row, column] offset */
function turn([r, c]: [number, number], rot: number): [number, number] { return rot === 1 ? [-c, r] : rot === 2 ? [-r, -c] : rot === 3 ? [c, -r] : [r, c]; }
function rotOf(p: Part) { const d = PARTS.get(p.type)!; for (let r = 0; r < 4; r++) if (p.pins[0] && d.foot.every((f, i) => { const a = turn(f, r); return offsetHole(p.pins[0]!, a[0], a[1]) === p.pins[i]; })) return r; return 0; }
