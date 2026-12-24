// Handling of cables on the 3D bench: where every connector is, how far it can be carried, what the cable body does,
// which connector a pointer means, and which cable stands out. The bench state says what is connected; this file
// only reads it, and works out poses from it.
import * as THREE from 'three';
import type { Bench, Cable, Connector, PointId } from '../core/types';
import { connOf, deviceOf, fits, gripped, grips, jackOf, wireOf, wirePoint } from '../core/points';
import { BENCH, DEVICE_IDS, FOOT, cableOf, clearSpot, endKey, guests, hangsOn, rootOf, slackBetween, toLocal, under } from '../core/place';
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
/** where along its body a connector has bare metal for another clip, and how far back from its contact it gets thick, cm */
const METAL: Record<Connector, number> = { clip: 0.14, hook: 0.08, tip: 0.3, pin: -0.2, banana: -0.1, bnc: 0 }, THICK: Record<Connector, number> = { clip: 1.2, hook: 2.4, tip: 1.9, pin: 1, banana: 1, bnc: 1 };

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
    if (held && !Number.isFinite(held.point.x + held.point.y + held.point.z)) { console.error('the hand is at no place'); held = { ...held, point: this.held?.point ?? new THREE.Vector3(46, 4, 8) }; }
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
    const w = wireOf(at); if (w) { const h = cableOf(this.b!, w.cable); return h?.ends[w.end] ? this.onMetal(c, i, h, w.end, this.poseOf(h, w.end)) : null; }
    const p = this.st.seat(at); if (!p) return null; const k = connOf(c, i), side = i === 2 ? -1 : 1;
    if (!grips(k)) return p; if (jackOf(at) === 'lead') { p.dir.add(new THREE.Vector3(side * 0.18, 0, 0.35)).normalize(); return p; }
    const post = deviceOf(at) === 'trainer'; if (post) p.pos.addScaledVector(p.dir, over ? 0.28 : POST); const t = over ? 0.95 : 0.62; p.dir.add(new THREE.Vector3(side * 0.5 * t, 0, t)).normalize(); return p;
  }
  /** a clip on the metal of another connector: nose to nose where that one lies, across it where it stands. Two of them spread apart. */
  private onMetal(c: Cable, i: number, h: Cable, hi: number, hp: Pose): Pose {
    const k = connOf(c, i), l = this.b!.cables, on = guests(this.b!, h.id, hi).filter((g) => g.c.id !== c.id || g.i !== i), me = l.findIndex((x) => x.id === c.id) * 4 + i, s = on.filter((g) => l.indexOf(g.c) * 4 + g.i < me).length % 2 ? -1 : 1, r = (q: Cable, j: number) => this.models.get(q.id)?.m.ends[j].r ?? 0.4;
    const m = hp.pos.clone().addScaledVector(hp.dir, METAL[connOf(h, hi)]), dir = new THREE.Vector3();
    if (Math.abs(hp.dir.y) < 0.5) dir.set(-hp.dir.x, 0, -hp.dir.z).normalize().applyAxisAngle(UP, s * 0.42).setY(Math.max(-0.12, Math.min(0.35, (r(c, i) + 0.02 - r(h, hi)) / THICK[k]))).normalize(); // its thick part clears the bench as well
    else dir.copy(hp.dir).multiplyScalar(0.3).add(new THREE.Vector3(s * 0.75, 0.1, 0.65)).normalize();
    return { pos: m.addScaledVector(dir, k === 'clip' ? -0.22 : k === 'hook' ? 0.06 : 0), dir };
  }
  /** the bare metal of a loose connector as something to aim at: from there the body runs to `to` */
  metal(id: PointId): (Pose & { to: THREE.Vector3 }) | null { const w = wireOf(id), h = w && this.b && cableOf(this.b, w.cable); if (!w || !h?.ends[w.end] || !this.models.has(h.id)) return null; const p = this.poseOf(h, w.end); return { pos: p.pos.clone().addScaledVector(p.dir, METAL[connOf(h, w.end)]), dir: p.dir.clone().multiplyScalar(-0.4).add(UP).normalize(), to: p.pos.clone().addScaledVector(p.dir, 1.6) }; }
  private lying(c: Cable, i: number): Pose {
    const e = c.ends[i], q = this.pulled.get(endKey(c, i)), r = q?.rest ?? e.rest ?? [46, 0, 8], a = q?.ry ?? e.ry ?? i * 1.1 + 0.5, m = this.models.get(c.id)?.m.ends[i], R = m?.r ?? 0.35, pl = this.b?.place, on = pl && under(pl, r[0], r[2]), h = (x: number, z: number) => { const [lx, lz] = toLocal(pl![on!], x, z); return this.st.top(on!, lx, lz); };
    if (!on) return { pos: new THREE.Vector3(r[0], R, r[2]), dir: new THREE.Vector3(Math.cos(a), 0.02, -Math.sin(a)).normalize() };
    const y = h(r[0], r[2]), L = m?.exit ?? 2, far = h(r[0] + Math.cos(a) * L, r[2] - Math.sin(a) * L); return { pos: new THREE.Vector3(r[0], y + R, r[2]), dir: new THREE.Vector3(Math.cos(a) * L, Math.max(-L * 0.4, Math.min(L * 0.4, far - y)), -Math.sin(a) * L).normalize() }; // the board slopes, and the top of an instrument has knobs and edges
  }
  /** where another end of the same cable is fastened to it: the strain relief, or the lug of a probe's ground lead */
  private anchor(c: Cable, i: number, p: Pose, other: number) { const e = this.models.get(c.id)?.m.ends[i]; return p.pos.clone().addScaledVector(p.dir, c.kind === 'probe' && i === 1 && other === 2 ? 3.4 : e?.exit ?? 1); }
  /** how far apart two ends may be drawn: a little less than their cable is long. From plug to ground clip of a probe the grip in between has to fit in as well; `full` leaves that out, for judging what has been plugged in already. */
  private far(c: Cable, i: number, j: number, full = false) { return slackBetween(c, i, j) * (c.kind === 'probe' && i + j === 2 && !full ? 0.86 : 0.94) - 0.6; }
  /** the pose of a connector as the bench has it, at rest */
  poseOf(c: Cable, i: number): Pose { const e = c.ends[i]; return (e.at && this.seated(c, i, e.at, e.over)) || this.lying(c, i); }
  /** can this end get from where the others are fixed to that point? A connector that lies loose is drawn over to meet it when its own cable allows that, unless it is to stay `still`. */
  reaches(c: Cable, i: number, at: PointId, still = false): boolean {
    const p = this.seated(c, i, at), held = this.leash(c, i), end = (t: (typeof held)[number]) => this.anchor(t.f, t.k, this.poseOf(t.f, t.k), t.via); if (!p) return false;
    if (held.every((t) => this.anchor(t.c, t.i, this.ride(t.c, t.i, c, i, p), t.j).distanceTo(end(t)) <= t.L)) return true;
    const w = wireOf(at), h = w && cableOf(this.b!, w.cable); if (still || !h || this.fixed(h, w.end)) return false;
    const other = this.leash(h, w.end); return held.every((t) => other.every((o) => end(t).distanceTo(end(o)) <= (t.L + o.L) * 0.92));
  }
  /**
   * A place where this end and a loose connector out of its reach can meet: both cables get there, nothing stands there, other connectors
   * lie clear of it, and it is in sight. The nearest one, or null when the bench has no room for it.
   */
  meeting(c: Cable, i: number, at: PointId): { rest: [number, number, number]; ry: number } | null {
    const w = wireOf(at)!, h = cableOf(this.b!, w.cable)!, from = this.poseOf(h, w.end).pos, long = this.models.get(h.id)!.m.ends[w.end].exit, back = this.models.get(c.id)!.m.ends[i].exit, q = this.st.rect(), cam = this.st.cam;
    const ties = [...this.leash(c, i), ...this.leash(h, w.end)].map((t) => ({ p: this.anchor(t.f, t.k, this.poseOf(t.f, t.k), t.via), L: t.L * 0.94 })), others = [...this.models].flatMap(([id, e]) => e.m.ends.flatMap((g, k) => ((id === c.id && k === i) || (id === h.id && k === w.end) ? [] : [g.o.position])));
    const on = (s: Spot, l: number) => new THREE.Vector3(s.x + Math.cos(s.ry) * l, 0.5, s.z - Math.sin(s.ry) * l), list: Spot[] = []; interface Spot { x: number; z: number; ry: number; cost: number }
    for (let x = BENCH.x0 + 5; x < BENCH.x1 - 4; x += 2) for (let z = BENCH.z0 + 7; z < BENCH.z1 - 3; z += 2) {
      if (ties.some((t) => Math.hypot(x - t.p.x, 0.5 - t.p.y, z - t.p.z) > t.L)) continue; const s: Spot = { x, z, ry: this.facing(h, w.end, x, z), cost: Math.hypot(x - from.x, z - from.z) + (others.some((o) => Math.hypot(o.x - x, o.z - z) < 5) ? 30 : 0) };
      if (![0, long, -back].some((l) => { const p = on(s, l); return under(this.b!.place, p.x, p.z, 1); })) list.push(s);
    }
    list.sort((a, b) => a.cost - b.cost); let looks = 150;
    const seen = (s: Spot) => [on(s, 0), on(s, long * 0.6)].every((p) => { const v = this.screen(p, q), x = (v.x - q.left) / q.width, y = (v.y - q.top) / q.height; if (v.z > 1 || x < 0.1 || x > 0.92 || y < 0.12 || y > 0.84 || looks-- < 0) return false; this.ray.set(cam.position, p.clone().sub(cam.position).normalize()); this.ray.far = p.distanceTo(cam.position) - 1.2; return !this.ray.intersectObjects(this.st.solids(), true).some((o) => o.object.visible); });
    const s = list.find(seen) ?? list[0]; return s ? { rest: [s.x, 0, s.z], ry: s.ry } : null;
  }
  /**
   * How far this end may be from every end that is fastened: along its own cable, along the cables of clips on it, and on through
   * connectors that are clipped together and lie loose. End `i` of `c` towards its end `j`; end `k` of `f` as reached from its end `via`.
   */
  private leash(c: Cable, i: number, alone = false): { c: Cable; i: number; j: number; f: Cable; k: number; via: number; L: number }[] {
    const b = this.b!, g = gripped(b), out: ReturnType<Hands['leash']> = [];
    for (const s of alone ? [{ c, i }] : [{ c, i }, ...this.riders(c, i)]) {
      const walk = (q: Cable, via: number, L: number, first: number | null, seen: string[]) => q.ends.forEach((_, k) => {
        const r = k === via ? null : rootOf(b, q.id, k); if (!r || (r.c.id === c.id && r.i === i)) return; const l = L + this.far(q, via, k, alone), j = first ?? k, key = endKey(r.c, r.i);
        if (r.c.ends[r.i].at) out.push({ ...s, j, f: q, k, via, L: first === null ? l : l * 0.92 }); // a joint in between needs some play to lie down
        else if (g.has(wirePoint(r.c.id, r.i)) && !seen.includes(key)) for (const m of [r, ...this.riders(r.c, r.i)]) if (m.c.id !== q.id || m.i !== k) walk(m.c, m.i, l, j, [...seen, key]);
      });
      walk(s.c, s.i, 0, null, []);
    }
    return out;
  }
  /** clips on this end, on those clips, and so on */
  private riders(c: Cable, i: number) { return this.b!.cables.flatMap((x) => x.ends.flatMap((e, k) => (e.at && hangsOn(this.b!, e.at, c.id, i) ? [{ c: x, i: k }] : []))); }
  /** where such a clip is when the end that carries it is at `p` */
  private ride(c: Cable, i: number, on: Cable, end: number, p: Pose): Pose { if (c.id === on.id && i === end) return p; const w = wireOf(c.ends[i].at!)!, h = cableOf(this.b!, w.cable)!; return this.onMetal(c, i, h, w.end, this.ride(h, w.end, on, end, p)); }
  /** every cable still reaches when the bench looks like this; used before an instrument is moved */
  allReach(): string | null {
    for (const c of this.b!.cables) for (let i = 0; i < c.ends.length; i++) if (this.fixed(c, i) && this.leash(c, i, true).some((t) => this.anchor(c, i, this.poseOf(c, i), t.j).distanceTo(this.anchor(t.f, t.k, this.poseOf(t.f, t.k), t.via)) > t.L)) return c.id;
    return null;
  }
  /** this end is on a point, or on a connector that is */
  private fixed(c: Cable, i: number) { const r = rootOf(this.b!, c.id, i); return !!r?.c.ends[r.i].at; }
  /** a loose end is drawn along by whichever cable pulls hardest, and connectors clipped together as one. Fills `pulled`. */
  private haul(c: Cable, i: number, ties: { c: Cable; i: number; j: number; f: Pose; /** ends in a joint that can still be moved itself */ gives?: boolean }[]): Pose {
    let p = this.lying(c, i); const key = endKey(c, i), firm = ties.filter((t) => !t.gives); if (!ties.length) return p;
    for (let n = 0; n < 8; n++) {
      const all = (n > 5 && firm.length ? firm : ties).map((t) => { const from = this.anchor(t.c, t.j, t.f, t.i), to = this.anchor(t.c, t.i, this.ride(t.c, t.i, c, i, p), t.j), L = this.far(t.c, t.i, t.j); return { t, from, to, over: from.distanceTo(to) - L, ox: to.x - p.pos.x, oz: to.z - p.pos.z, flat: Math.sqrt(Math.max(4, L * L * 0.94 - (from.y - to.y) ** 2)) }; });
      const w = all.reduce((a, q) => (q.over > a.over ? q : a)); if (w.over <= 0.05) return p; const o = w.t.c.kind === 'probe' && w.t.i === 1 && w.t.j === 2 ? all.find((q) => q.t.c === w.t.c && q.t.i === 1 && q.t.j === 0) ?? w : w; // a probe points along its own cable, not along its ground lead
      const dx = w.to.x - w.from.x, dz = w.to.z - w.from.z, l = Math.hypot(dx, dz) || 1, u = w.from.x + (dx / l) * w.flat - w.ox, v = w.from.z + (dz / l) * w.flat - w.oz, fits = (x: number, z: number) => all.every((q) => Math.hypot(x + q.ox - q.from.x, z + q.oz - q.from.z) <= q.flat * 1.01);
      const [x, z] = this.room(u, v, w.flat * 2 + 6, fits);
      const a = Math.atan2(z - o.from.z, o.from.x - x) + (o.t.c.id === c.id && o.t.i === i ? 0 : Math.PI), was = this.pulled.get(key); // the cable that pulls leaves towards what pulls it; the turn is kept while the place is adjusted
      this.pulled.set(key, { rest: [+x.toFixed(1), 0, +z.toFixed(1)], ry: n && was ? was.ry : +a.toFixed(2) }); p = this.lying(c, i);
    }
    // held higher than the cable is long: it hangs in the air
    for (const t of ties) { const from = this.anchor(t.c, t.j, t.f, t.i), to = this.anchor(t.c, t.i, this.ride(t.c, t.i, c, i, p), t.j), L = this.far(t.c, t.i, t.j), side = Math.min(L * 0.9, Math.hypot(to.x - from.x, to.z - from.z)); p.pos.y += Math.max(0, from.y - Math.sqrt(L * L - side * side) - to.y); }
    return p;
  }
  /** a free place at or near this one that the cables allow. Where there is none the end comes to lie on whatever stands there: better than out of reach. */
  private room(x: number, z: number, most: number, fits: (x: number, z: number) => boolean): [number, number] {
    const [p, q] = clearSpot(this.b!.place, x, z, 0.7, false, fits, 5); if (fits(p, q)) return [p, q]; // close by on the bench, if need be right beside an instrument, before it jumps onto the breadboard
    const [u, v] = clearSpot(this.b!.place, x, z, 1.5, true, fits, Math.min(140, most)); return fits(u, v) ? [u, v] : [Math.max(BENCH.x0 + 3, Math.min(BENCH.x1 - 3, x)), Math.max(BENCH.z0 + 6, Math.min(BENCH.z1 - 3, z))];
  }
  /** loose ends follow the end that is carried away, or an instrument that is moved. Fills `pulled`. */
  private tow(c: Cable, known: Map<number, Pose>) { c.ends.forEach((_, i) => { if (!known.has(i)) known.set(i, this.haul(c, i, [...known].map(([j, f]) => ({ c, i, j, f })))); }); }
  /** the way a connector lies when it is put down: its cable leads back to the rest of it */
  facing(c: Cable, i: number, x: number, z: number): number { const j = i === 0 ? 1 : i === 2 ? 1 : 0, q = this.poseOf(c, j).pos, dx = q.x - x, dz = q.z - z; return Math.hypot(dx, dz) < 2 ? c.ends[i].ry ?? 0.5 : +Math.atan2(-dz, dx).toFixed(2); }

  /** eased pieces and poses of every cable. True while a connector is still sliding on or off. */
  private pose(dt: number): boolean {
    const b = this.b; if (!b) return false; let busy = false; const h = this.held, k = dt ? 1 - Math.exp(-dt * 13) : 0, gr = gripped(b), all = new Map<string, Pieces[]>(), where = new Map<string, Pose>(); this.taut = false;
    for (const c of b.cables) {
      const m = this.models.get(c.id)!.m, pieces: Pieces[] = []; all.set(c.id, pieces);
      c.ends.forEach((e, i) => {
        const key = endKey(c, i), kind = connOf(c, i), mine = h?.id === c.id && h.end === i, bitten = kind === 'hook' && gr.has(wirePoint(c.id, i)) ? 0.6 : 0, /* the sleeve is drawn back from the hook */ on = mine && h!.ok && !!h!.at, touch = mine && !!e.at, goal: Ease = mine ? { lift: on && !touch ? LIFT[kind] : 0, turn: 0, open: Math.max(bitten, grips(kind) && !touch ? (on ? 1 : 0.35) : 0) } : { lift: e.loose ? 0.22 : 0, turn: this.turning?.key === key ? this.turning.v : kind === 'bnc' && e.at && !e.loose ? 1 : 0, open: bitten };
        let s = this.ease.get(key); if (!s) this.ease.set(key, (s = { ...goal })); else for (const f of ['lift', 'turn', 'open'] as const) { const d = goal[f] - s[f]; if (Math.abs(d) < 0.004) s[f] = goal[f]; else { s[f] += d * k; busy = true; } }
        pieces.push({ open: s.open, turn: s.turn, bare: i === 1 && !!c.bare }); m.ends[i].set(pieces[i]);
      });
    }
    // Poses are worked out end by end, since cables may be clipped to each other both ways round: first the one in the hand, then
    // what is on a point or on another connector, then connectors clipped together that lie loose.
    const at = (c: Cable, i: number): Pose | null => {
      const key = endKey(c, i), was = where.get(key); if (was) return was; const e = c.ends[i]; let p: Pose | null = null;
      if (e.at) { const w = wireOf(e.at), o = w && cableOf(b, w.cable), q = o ? at(o, w!.end) : null; p = w ? q && this.onMetal(c, i, o!, w.end, q) : this.seated(c, i, e.at, e.over); if (p) p.pos.addScaledVector(p.dir, this.ease.get(key)!.lift); }
      if (p) where.set(key, p); return p;
    };
    const mine = h && cableOf(b, h.id); if (mine) {
      const c = mine, hand = h.end, e = c.ends[hand], to = e.at ?? (h.ok ? h.at : null), s = this.ease.get(endKey(c, hand))!, kind = connOf(c, hand); let p = to && fits(kind, to) ? this.seated(c, hand, to) : null;
      if (p) p.pos.addScaledVector(p.dir, s.lift); else p = { pos: h.point.clone().add(new THREE.Vector3(0, 1.4, 0)), dir: kind === 'bnc' ? new THREE.Vector3(0, 0.25, 1).normalize() : new THREE.Vector3(0.15, 1, 0.3).normalize() };
      const held = p; for (const t of this.leash(c, hand)) { const f = at(t.f, t.k); if (!f) continue; const from = this.anchor(t.f, t.k, f, t.via), near = this.anchor(t.c, t.i, this.ride(t.c, t.i, c, hand, held), t.j), d = from.distanceTo(near); if (d > t.L) { held.pos.add(from.sub(near).multiplyScalar(1 - t.L / d)); this.taut = true; } } // the cables of clips it carries hold it back as well
      where.set(endKey(c, hand), held);
    }
    const heaps = b.cables.flatMap((c) => c.ends.flatMap((e, i) => (e.at || !gr.has(wirePoint(c.id, i)) || where.has(endKey(c, i)) ? [] : [{ c, i }]))), hold = mine ? endKey(mine, h!.end) : '';
    const crew = (r: { c: Cable; i: number }) => [r, ...this.riders(r.c, r.i)].filter((m) => endKey(m.c, m.i) !== hold), tied = (m: { c: Cable; i: number }) => m.c.ends.flatMap((_, j) => { const f = j === m.i ? null : at(m.c, j), r = f && rootOf(b, m.c.id, j); return f ? [{ ...m, j, f, gives: heaps.some((x) => x.c === r!.c && x.i === r!.i) }] : []; });
    const lay = (r: { c: Cable; i: number }) => { const l = crew(r); for (const m of l) where.delete(endKey(m.c, m.i)); const p = this.haul(r.c, r.i, l.flatMap(tied)); where.set(endKey(r.c, r.i), p); return p; };
    // first those with a cable to something that stands, then the rest after them; joints that hang together are gone over until they agree
    for (const left = [...heaps]; left.length; ) lay(left.splice(Math.max(0, left.findIndex((r) => crew(r).some((m) => tied(m).length))), 1)[0]);
    for (let n = 0, on = heaps.length > 1; on && n < 6; n++) { on = false; for (const r of heaps) { const was = where.get(endKey(r.c, r.i))!.pos; if (lay(r).pos.distanceTo(was) > 0.05) on = true; } }
    if (mine && gr.size) { // clipped connectors that could not come all the way, because other cables hold them, hold the hand as well
      const c = mine, i = h!.end, me = where.get(endKey(c, i))!, crew = this.riders(c, i), own = (q: Cable, j: number) => (q.id === c.id && j === i) || crew.some((m) => m.c.id === q.id && m.i === j);
      for (const m of [{ c, i }, ...crew]) m.c.ends.forEach((_, j) => { const f = own(m.c, j) ? null : at(m.c, j); if (!f) return; const from = this.anchor(m.c, j, f, m.i), near = this.anchor(m.c, m.i, this.ride(m.c, m.i, c, i, me), j), L = this.far(m.c, m.i, j), d = from.distanceTo(near); if (d > L + 0.1) { me.pos.add(from.sub(near).multiplyScalar(1 - L / d)); this.taut = true; } });
      for (const m of crew) where.delete(endKey(m.c, m.i));
    }
    for (const c of b.cables) {
      const m = this.models.get(c.id)!.m, known = new Map<number, Pose>(), hand = mine?.id === c.id ? h!.end : -1; c.ends.forEach((_, i) => { const p = i === hand ? null : at(c, i); if (p) known.set(i, p); }); if (hand >= 0) known.set(hand, at(c, hand)!);
      if (!known.size) known.set(0, this.lying(c, 0)); this.tow(c, known);
      m.place(c.ends.map((_, i) => known.get(i)!), { len: c.kind === 'jumper' ? undefined : c.len, atten: c.atten, pieces: all.get(c.id)!, arc: c.kind === 'jumper' && hand < 0 && !!c.ends[0].at && !!c.ends[1].at });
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
