// Handling of cables on the 3D bench: where every connector is, how far it can be carried, what the cable body does,
// which connector a pointer means, and which cable stands out. The bench state says what is connected; this file
// only reads it, and works out poses from it.
import * as THREE from 'three';
import type { Bench, Cable, PointId } from '../core/types';
import { connOf, deviceOf, fits, grips, jackOf } from '../core/points';
import { BENCH, DEVICE_IDS, FOOT, clearSpot, endKey, onDeck, slackBetween, toLocal } from '../core/place';
import type { Pose } from './device';
import { CableModel, type Pieces } from './cables';
import { MAT, cyl, dispose } from './kit';
import type { Rope, Solid } from './rope';

export interface Stage {
  readonly cam: THREE.PerspectiveCamera;
  rect(): DOMRect;
  /** seat of a point in world space, before a clip leans */
  seat(id: PointId): Pose | null;
  /** solid things a connector can hide behind */
  solids(): THREE.Object3D[];
  /** height of the top of an instrument at a place in its own coordinates */
  top(id: string, lx: number, lz: number): number;
}
/** what the hand holds: a connector over a place, or in the air */
export interface Carried { id: string; end: number; at: PointId | null; ok: boolean; point: THREE.Vector3 }
export interface Cand { cable: string; end: number; /** pixels from the pointer to the outline, negative inside */ d: number; x: number; y: number; depth: number }
interface Ease { lift: number; turn: number; open: number }

const UP = new THREE.Vector3(0, 1, 0), LIFT = { bnc: 1.15, banana: 1.25, pin: 0.75, clip: 0.35, hook: 0.3, tip: 0.3 };
/** height of the test pin a clip or hook holds when there is no leg to hold */
const POST = 0.62;

export class Hands {
  readonly root = new THREE.Group();
  readonly models = new Map<string, { sig: string; m: CableModel }>();
  private ease = new Map<string, Ease>(); private b: Bench | null = null; private held: Carried | null = null; private stale = true; private first = true;
  /** loose ends drawn along by the end in the hand, until it is let go */
  readonly pulled = new Map<string, { rest: [number, number, number]; ry: number }>();
  /** the connector in the hand is at the end of its cable */
  taut = false;
  /** a bayonet collar that follows the finger: how far it is turned, 0..1 */
  turning: { key: string; v: number } | null = null;
  private posts: THREE.InstancedMesh; private boxes: { id: string; x: number; z: number; c: number; s: number; hx: number; hz: number }[] = [];
  private looks = { bright: new Map<THREE.Material, THREE.Material>(), dim: new Map<THREE.Material, THREE.Material>() }; private swapped = new Map<THREE.Mesh, THREE.Material>();
  constructor(private st: Stage, private saved: () => Record<string, number[][]> | undefined) {
    this.posts = new THREE.InstancedMesh(cyl(0.032, 0.032, 1, 8).translate(0, 0.5, 0), MAT.tin(), 64); this.posts.count = 0; this.posts.frustumCulled = false; this.posts.raycast = () => {}; this.posts.castShadow = true; this.root.add(this.posts);
  }

  /** take over the state of the bench and of the hand */
  sync(b: Bench, held: Carried | null) {
    const moved = b.place !== this.b?.place; this.b = b; this.held = held; this.stale = true;
    if (moved) this.boxes = DEVICE_IDS.filter((id) => !b.place[id].away).map((id) => { const p = b.place[id], a = (p.ry * Math.PI) / 180; return { id, x: p.x, z: p.z, c: Math.cos(a), s: Math.sin(a), hx: FOOT[id][0], hz: FOOT[id][1] }; });
    const seen = new Set<string>();
    for (const c of b.cables) { seen.add(c.id); const sig = c.kind + c.color; let e = this.models.get(c.id); if (!e || e.sig !== sig) { if (e) this.drop(c.id); e = { sig, m: new CableModel(c) }; this.models.set(c.id, e); this.root.add(e.m.root); } }
    for (const id of [...this.models.keys()]) if (!seen.has(id)) this.drop(id);
    if (!held) this.pulled.clear();
    this.pose(0); if (moved) for (const e of this.models.values()) e.m.wake();
    if (this.first) { // a bench that is opened shows its cables as they lay, or already at rest
      this.first = false; const s = this.saved(); for (const [id, e] of this.models) if (!(s?.[id] && e.m.recall(s[id]))) e.m.settle(this.solid);
    }
    this.pins(b);
  }
  /** the next bench is a different one */
  forget() { for (const id of [...this.models.keys()]) this.drop(id); this.ease.clear(); this.pulled.clear(); this.first = true; this.b = null; }
  private drop(id: string) { const e = this.models.get(id)!; this.plain(); this.lit = ''; e.m.root.removeFromParent(); dispose(e.m.root); e.m.dispose(); this.models.delete(id); for (const k of [...this.ease.keys()]) if (k.startsWith(`${id}:`)) this.ease.delete(k); }

  // ------------------------------------------------------------------ poses
  /** a connector on its point: clips lean over so that several fit side by side */
  private seated(c: Cable, i: number, at: PointId, over?: boolean): Pose | null {
    const p = this.st.seat(at); if (!p) return null; const k = connOf(c, i), side = i === 2 ? -1 : 1;
    if (!grips(k)) return p; if (jackOf(at) === 'lead') { p.dir.add(new THREE.Vector3(side * 0.18, 0, 0.35)).normalize(); return p; }
    const post = deviceOf(at) === 'trainer'; if (post) p.pos.addScaledVector(p.dir, over ? 0.28 : POST); const t = over ? 0.95 : 0.62; p.dir.add(new THREE.Vector3(side * 0.5 * t, 0, t)).normalize(); return p;
  }
  private lying(c: Cable, i: number): Pose {
    const e = c.ends[i], q = this.pulled.get(endKey(c, i)), r = q?.rest ?? e.rest ?? [46, 0, 8], a = q?.ry ?? e.ry ?? i * 1.1 + 0.5, m = this.models.get(c.id)?.m.ends[i], R = m?.r ?? 0.35, pl = this.b?.place, h = (x: number, z: number) => { const [lx, lz] = toLocal(pl!.trainer, x, z); return this.st.top('trainer', lx, lz); };
    if (!pl || !onDeck(pl, r[0], r[2])) return { pos: new THREE.Vector3(r[0], R, r[2]), dir: new THREE.Vector3(Math.cos(a), 0.02, -Math.sin(a)).normalize() };
    const y = h(r[0], r[2]), L = m?.exit ?? 2; return { pos: new THREE.Vector3(r[0], y + R, r[2]), dir: new THREE.Vector3(Math.cos(a) * L, h(r[0] + Math.cos(a) * L, r[2] - Math.sin(a) * L) - y, -Math.sin(a) * L).normalize() }; // the board slopes
  }
  /** where another end of the same cable is fastened to it: the strain relief, or the lug of a probe's ground lead */
  private anchor(c: Cable, i: number, p: Pose, other: number) { const e = this.models.get(c.id)?.m.ends[i]; return p.pos.clone().addScaledVector(p.dir, c.kind === 'probe' && i === 1 && other === 2 ? 3.4 : e?.exit ?? 1); }
  private far(c: Cable, i: number, j: number) { const L = slackBetween(c, i, j); return L * 0.94 - 0.6; }
  /** the pose of a connector as the bench has it, at rest */
  poseOf(c: Cable, i: number): Pose { const e = c.ends[i]; return (e.at && this.seated(c, i, e.at, e.over)) || this.lying(c, i); }
  /** can this end get from where the others are fixed to that point? */
  reaches(c: Cable, i: number, at: PointId): boolean {
    const p = this.seated(c, i, at); if (!p) return false;
    return c.ends.every((e, j) => j === i || !e.at || this.anchor(c, i, p, j).distanceTo(this.anchor(c, j, this.poseOf(c, j), i)) <= this.far(c, i, j));
  }
  /** every cable still reaches when the bench looks like this; used before an instrument is moved */
  allReach(): string | null {
    for (const c of this.b!.cables) for (let i = 0; i < c.ends.length; i++) for (let j = i + 1; j < c.ends.length; j++) if (c.ends[i].at && c.ends[j].at && this.anchor(c, i, this.poseOf(c, i), j).distanceTo(this.anchor(c, j, this.poseOf(c, j), i)) > this.far(c, i, j)) return c.id;
    return null;
  }
  /** loose ends follow the end that is carried away, or an instrument that is moved. Fills `pulled`. */
  private tow(c: Cable, known: Map<number, Pose>) {
    c.ends.forEach((e, j) => {
      if (known.has(j)) return; let p = this.lying(c, j);
      for (const [i, q] of known) {
        const from = this.anchor(c, i, q, j), to = this.anchor(c, j, p, i), L = this.far(c, i, j), d = from.distanceTo(to); if (d <= L) continue;
        const flat = Math.sqrt(Math.max(4, L * L * 0.94 - (from.y - to.y) ** 2)), dx = p.pos.x - from.x, dz = p.pos.z - from.z, l = Math.hypot(dx, dz) || 1, back = this.models.get(c.id)!.m.ends[j].exit, [x, z] = clearSpot(this.b!.place, from.x + (dx / l) * (flat + back), from.z + (dz / l) * (flat + back), 1.5, true, (u, v) => { const on = onDeck(this.b!.place, u, v), dy = on ? 3 : from.y - to.y; return Math.hypot(u - from.x, v - from.z) < Math.sqrt(Math.max(4, L * L * 0.94 - dy * dy)) + back * 0.4; });
        this.pulled.set(endKey(c, j), { rest: [+x.toFixed(1), 0, +z.toFixed(1)], ry: +Math.atan2(z - from.z, from.x - x).toFixed(2) }); p = this.lying(c, j);
      }
      known.set(j, p); void e;
    });
  }
  /** the way a connector lies when it is put down: its cable leads back to the rest of it */
  facing(c: Cable, i: number, x: number, z: number): number { const j = i === 0 ? 1 : i === 2 ? 1 : 0, q = this.poseOf(c, j).pos, dx = q.x - x, dz = q.z - z; return Math.hypot(dx, dz) < 2 ? c.ends[i].ry ?? 0.5 : +Math.atan2(-dz, dx).toFixed(2); }

  /** eased pieces and poses of every cable. True while a connector is still sliding on or off. */
  private pose(dt: number): boolean {
    const b = this.b; if (!b) return false; let busy = false; const h = this.held, k = dt ? 1 - Math.exp(-dt * 13) : 0; this.taut = false;
    for (const c of b.cables) {
      const m = this.models.get(c.id)!.m, pieces: Pieces[] = [], known = new Map<number, Pose>(); let hand = -1;
      c.ends.forEach((e, i) => {
        const key = endKey(c, i), kind = connOf(c, i), mine = h?.id === c.id && h.end === i, on = mine && h!.ok && !!h!.at, touch = mine && !!e.at, goal: Ease = mine ? { lift: on && !touch ? LIFT[kind] : 0, turn: 0, open: grips(kind) && !touch ? (on ? 1 : 0.35) : 0 } : { lift: e.loose ? 0.22 : 0, turn: this.turning?.key === key ? this.turning.v : kind === 'bnc' && e.at && !e.loose ? 1 : 0, open: 0 };
        let s = this.ease.get(key); if (!s) this.ease.set(key, (s = { ...goal })); else for (const f of ['lift', 'turn', 'open'] as const) { const d = goal[f] - s[f]; if (Math.abs(d) < 0.004) s[f] = goal[f]; else { s[f] += d * k; busy = true; } }
        pieces.push({ open: s.open, turn: s.turn, bare: i === 1 && !!c.bare }); m.ends[i].set(pieces[i]);
        if (mine) { hand = i; return; } if (e.at) { const p = this.seated(c, i, e.at, e.over); if (p) { p.pos.addScaledVector(p.dir, s.lift); known.set(i, p); } }
      });
      if (hand >= 0) {
        const e = c.ends[hand], at = e.at ?? (h!.ok ? h!.at : null), s = this.ease.get(endKey(c, hand))!, kind = connOf(c, hand); let p = at && fits(kind, at) ? this.seated(c, hand, at) : null;
        if (p) p.pos.addScaledVector(p.dir, s.lift); else p = { pos: h!.point.clone().add(new THREE.Vector3(0, 1.4, 0)), dir: kind === 'bnc' ? new THREE.Vector3(0, 0.25, 1).normalize() : new THREE.Vector3(0.15, 1, 0.3).normalize() };
        for (const [j, q] of known) { const from = this.anchor(c, j, q, hand), to = this.anchor(c, hand, p, j), L = this.far(c, hand, j), d = from.distanceTo(to); if (d > L) { p.pos.add(from.sub(to).multiplyScalar(1 - L / d)); this.taut = true; } }
        known.set(hand, p);
      }
      if (known.size) this.tow(c, known); else c.ends.forEach((_, i) => known.set(i, this.lying(c, i)));
      m.place(c.ends.map((_, i) => known.get(i)!), { len: c.kind === 'jumper' ? undefined : c.len, atten: c.atten, pieces, arc: c.kind === 'jumper' && hand < 0 && !!c.ends[0].at && !!c.ends[1].at });
    }
    return busy;
  }
  /** test pins under clips that hold a hole instead of a leg */
  private pins(b: Bench) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(); let n = 0;
    for (const c of b.cables) c.ends.forEach((e, i) => { if (!e.at || e.over || n >= 64 || !grips(connOf(c, i)) || jackOf(e.at) !== 'hole' || deviceOf(e.at) !== 'trainer') return; const p = this.st.seat(e.at); if (p) this.posts.setMatrixAt(n++, m.compose(p.pos, q.setFromUnitVectors(UP, p.dir), new THREE.Vector3(1, POST + 0.12, 1))); });
    this.posts.count = n; this.posts.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ motion
  /** the bench top and the instruments, as something a cable lies on */
  readonly solid: Solid = (p, r) => {
    let hit = false; if (p.y < r && p.y > -4 && p.x > BENCH.x0 && p.x < BENCH.x1 && p.z < BENCH.z1) { p.y = r; hit = true; }
    for (const q of this.boxes) {
      const dx = p.x - q.x, dz = p.z - q.z, lx = dx * q.c - dz * q.s, lz = dx * q.s + dz * q.c, X = q.hx + r - Math.abs(lx), Z = q.hz + r - Math.abs(lz); if (X <= 0 || Z <= 0) continue;
      const Y = this.st.top(q.id, lx, lz) + r - p.y; if (Y <= 0) continue; hit = true;
      // the nearest face; the top wins a near tie so that a cable lying on an edge stays there
      if (Y <= X * 1.2 && Y <= Z * 1.2) p.y += Y; else if (X < Z) { const s = Math.sign(lx) || 1; p.x += X * s * q.c; p.z -= X * s * q.s; } else { const s = Math.sign(lz) || 1; p.x += Z * s * q.s; p.z += Z * s * q.c; }
    }
    return hit;
  };
  /** advance by real time; true while anything moves */
  update(dt: number): boolean {
    let live = false; if (this.stale || this.easing) { this.easing = this.pose(dt); this.stale = false; live = this.easing; }
    const moving = [...this.models.values()].filter((e) => e.m.moving); if (!moving.length) return live;
    const still: Rope[] = []; for (const e of this.models.values()) if (!e.m.moving) still.push(...e.m.ropes);
    for (const e of moving) e.m.step(this.solid, dt, still); return true;
  }
  private easing = false;
  /** something that is not in the bench state changed, such as a collar under the finger */
  stir() { this.stale = true; }
  /** length of the flexible part as it is drawn */
  length(id: string) { const m = this.models.get(id)?.m; return m ? m.length : 0; }
  shift(id: string, dx: number, dz: number) { this.models.get(id)?.m.shift(dx, dz); }
  /** no cable is moving */
  get calm() { for (const e of this.models.values()) if (e.m.moving) return false; return true; }
  /** let every cable come to rest at once: the bench is about to be left */
  rest() { for (const e of this.models.values()) e.m.settle(this.solid); }
  /** resting shapes, for the project file; a cable still moving is left out */
  shapes(): Record<string, number[][]> { const o: Record<string, number[][]> = {}; for (const [id, e] of this.models) { const s = e.m.shape(); if (s) o[id] = s; } return o; }

  // ------------------------------------------------------------------ which connector is meant
  private v = new THREE.Vector3(); private ray = new THREE.Raycaster();
  private screen(p: THREE.Vector3, q: DOMRect) { const v = this.v.copy(p).project(this.st.cam); return { x: q.left + ((v.x + 1) / 2) * q.width, y: q.top + ((1 - v.y) / 2) * q.height, z: v.z }; }
  /** connectors under or near the pointer, nearest first. Those behind an instrument do not count. */
  near(x: number, y: number, R: number, skip?: string): Cand[] {
    const q = this.st.rect(), out: Cand[] = [], cam = this.st.cam, k = q.height / (2 * Math.tan((cam.fov * Math.PI) / 360));
    for (const [id, e] of this.models) e.m.ends.forEach((g, i) => {
      if (`${id}:${i}` === skip) return; const d = this.v.set(0, 1, 0).applyQuaternion(g.o.quaternion).clone(), a3 = g.o.position.clone(), b3 = a3.clone().addScaledVector(d, g.exit * 0.94), a = this.screen(a3, q), b = this.screen(b3, q); if (a.z > 1 || b.z > 1) return;
      const dx = b.x - a.x, dy = b.y - a.y, u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))), mid = a3.lerp(b3, u), depth = mid.distanceTo(cam.position), px = Math.hypot(x - a.x - dx * u, y - a.y - dy * u) - (g.r * 0.8 * k) / depth;
      if (px > R) return; this.ray.set(cam.position, mid.clone().sub(cam.position).normalize()); this.ray.far = depth - 1.2; if (this.ray.intersectObjects(this.st.solids(), true).some((h) => h.object.visible)) return;
      const c = this.screen(g.o.position.clone().addScaledVector(d, g.exit * 0.5), q); out.push({ cable: id, end: i, d: px, x: c.x, y: c.y, depth });
    });
    return out.sort((a, b) => Math.max(0, a.d) - Math.max(0, b.d) || a.depth - b.depth);
  }
  /** the cable whose flexible part runs under the pointer */
  body(x: number, y: number, R: number): string | null {
    const q = this.st.rect(), p = new THREE.Vector3(); let best: string | null = null, bd = R, at = new THREE.Vector3();
    for (const [id, e] of this.models) for (const r of e.m.ropes) { let u = null as { x: number; y: number; z: number } | null; for (let i = 0; i < r.x.length; i += 3) { const v = this.screen(p.set(r.x[i], r.x[i + 1], r.x[i + 2]), q); if (u && v.z < 1 && u.z < 1) { const dx = v.x - u.x, dy = v.y - u.y, t = Math.max(0, Math.min(1, ((x - u.x) * dx + (y - u.y) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - u.x - dx * t, y - u.y - dy * t); if (d < bd) { bd = d; best = id; at.copy(p); } } u = v; } }
    if (!best) return null; const cam = this.st.cam, l = at.distanceTo(cam.position); this.ray.set(cam.position, at.clone().sub(cam.position).normalize()); this.ray.far = l - 1.2; return this.ray.intersectObjects(this.st.solids(), true).some((h) => h.object.visible) ? null : best;
  }
  /** middle of a connector on the screen, and the direction from its contact to its cable */
  spot(id: string, i: number) { const g = this.models.get(id)?.m.ends[i]; if (!g) return null; const v = this.screen(new THREE.Vector3(0, g.exit * 0.5, 0).applyQuaternion(g.o.quaternion).add(g.o.position), this.st.rect()); return { x: v.x, y: v.y }; }
  /** connectors that cannot be told apart at this place: the nearest, and every other one about as near */
  static alike(c: Cand[], touch: boolean): Cand[] { const m = Math.max(0, c[0]?.d ?? 0) + (touch ? 11 : 1.5); return c.filter((x) => x.d <= m).slice(0, 8); }

  // ------------------------------------------------------------------ standing out
  private skin(m: THREE.Material, how: 'bright' | 'dim') {
    let o = this.looks[how].get(m); if (o) return o; o = m.clone(); const s = o as THREE.MeshStandardMaterial;
    if (how === 'bright') { if (s.emissive) { s.emissive = new THREE.Color('#56d6e7'); s.emissiveIntensity = 0.24; } } else { o.transparent = true; o.opacity = 0.2; o.depthWrite = false; } this.looks[how].set(m, o); return o;
  }
  private plain() { for (const [m, mat] of this.swapped) m.material = mat; this.swapped.clear(); }
  private lit = '';
  /** light up whole cables; with `dim` the others fade until it is over */
  emphasise(ids: string[], dim: boolean) {
    let nodes = 0; for (const e of this.models.values()) for (const r of e.m.ropes) nodes += r.n; const sig = `${ids}|${dim}|${this.models.size}|${nodes}`; if (sig === this.lit) return; this.plain(); this.lit = sig; if (!ids.length) return;
    for (const [k, e] of this.models) { const on = ids.includes(k); if (!on && !dim) continue; e.m.root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; this.swapped.set(m, m.material); m.material = this.skin(m.material, on ? 'bright' : 'dim'); }); }
  }
  /** the held connector becomes a ghost for one drawing, so that the magnified view shows what is under it */
  ghost(on: boolean) { const h = this.held, e = h && this.models.get(h.id)?.m.ends[h.end]; if (!e) return; e.o.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (on) { m.userData.solid = m.material; const metal = (m.material as THREE.MeshStandardMaterial).metalness > 0.5; if (!metal) m.material = this.skin(this.swapped.get(m) ?? (m.material as THREE.Material), 'dim'); } else if (m.userData.solid) { m.material = m.userData.solid; delete m.userData.solid; } }); }
  destroy() { for (const s of Object.values(this.looks)) for (const m of s.values()) m.dispose(); }
}
