// The flexible part of a cable. Position based dynamics at a fixed time step: nodes a set distance apart, a smallest
// bend radius, gravity, friction on what they touch. It only decides how a cable looks; whether two points are
// connected is decided by where the connectors are.
/** moves a point out of whatever solid it is in; true when it touched something */
export type Solid = (p: { x: number; y: number; z: number }, r: number) => boolean;
export interface P3 { x: number; y: number; z: number }
/** where a rope leaves a connector, and the direction it leaves in */
export interface Exit { pos: P3; dir: P3 }
export interface Kind { /** radius */ r: number; /** smallest bend radius the jacket allows */ bend: number; /** 0..1, how strongly it straightens */ spring: number }

/** fixed step of the simulation, seconds. The display may run at any rate. */
export const STEP = 1 / 90;
/** over-relaxation of the length constraint: carries a pull along a long rope in few passes */
const RELAX = 0.7;
const G = 981 * STEP * STEP * 0.55, ITER = 14;
/** a rope is put to rest after this long whatever happens: one wedged against an edge could tremble for ever */
export const LIMIT = 4;

export class Rope {
  readonly n: number; seg = 1; len = 0;
  readonly x: Float64Array; private o: Float64Array; private q: Float64Array;
  a: Exit | null = null; b: Exit | null = null;
  touched = 0;
  constructor(readonly k: Kind, n: number) { this.n = n; this.x = new Float64Array(n * 3); this.o = new Float64Array(n * 3); this.q = new Float64Array(n * 3); }
  setLength(L: number) { this.len = L; this.seg = L / (this.n - 1); }
  /** first shape: straight between the ends, with the slack hanging out to one side */
  lay(p: P3, q: P3, side: number) {
    const { n, x, o } = this, d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z), extra = Math.sqrt(Math.max(0, this.len * this.len - d * d)) * 0.45;
    let nx = -(q.z - p.z), nz = q.x - p.x; const l = Math.hypot(nx, nz) || 1; nx = l > 1e-6 ? nx / l : 1; nz /= l;
    for (let i = 0; i < n; i++) { const u = i / (n - 1), s = Math.sin(u * Math.PI) * extra * side; x[i * 3] = p.x + (q.x - p.x) * u + nx * s; x[i * 3 + 1] = p.y + (q.y - p.y) * u + Math.sin(u * Math.PI) * 1.2; x[i * 3 + 2] = p.z + (q.z - p.z) * u + nz * s; }
    o.set(x);
  }
  load(v: number[]) { if (v.length !== this.x.length) return false; this.x.set(v); this.o.set(v); return true; }
  /** gravity and what is left of the speed; `calm` 1..0 takes the speed away */
  move(calm: number) {
    const { x, o, q } = this, k = 0.925 * calm; q.set(x);
    for (let i = 0; i < x.length; i += 3) { const vx = (x[i] - o[i]) * k, vy = (x[i + 1] - o[i + 1]) * k, vz = (x[i + 2] - o[i + 2]) * k; x[i] += vx; x[i + 1] += vy - G * calm; x[i + 2] += vz; }
    o.set(q);
  }
  /** connectors hold their end and the first bit of cable, where the strain relief is */
  pin() {
    const { x, n, seg } = this, put = (i: number, e: Exit, d: number) => { x[i * 3] = e.pos.x + e.dir.x * d; x[i * 3 + 1] = e.pos.y + e.dir.y * d; x[i * 3 + 2] = e.pos.z + e.dir.z * d; };
    if (this.a) { put(0, this.a, 0); put(1, this.a, seg); } if (this.b) { put(n - 1, this.b, 0); put(n - 2, this.b, seg); }
  }
  /** `last`: only the lengths, without overshoot, so that they are what is right in the end */
  solve(back: boolean, last = false) {
    const { x, n, seg } = this, w = last ? 0.5 : RELAX;
    for (let m = 1; m < n; m++) { // distance between neighbours
      const i = back ? n - m : m, a = (i - 1) * 3, b = i * 3, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, f = ((l - seg) / l) * w;
      x[a] += dx * f; x[a + 1] += dy * f; x[a + 2] += dz * f; x[b] -= dx * f; x[b + 1] -= dy * f; x[b + 2] -= dz * f;
    }
    if (last) return;
    // next but one: never closer than the smallest bend allows, and a little further apart than they like
    const turn = Math.min(2.4, seg / this.k.bend), least = 2 * seg * Math.cos(turn / 2), full = 2 * seg, sp = this.k.spring;
    for (let i = 2; i < n; i++) {
      const a = (i - 2) * 3, c = (i - 1) * 3, b = i * 3, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      if (l >= full) continue; const f = (((l < least ? (least - l) * 0.5 : 0) + (full - l) * sp) / l) * 0.5;
      x[a] -= dx * f; x[a + 1] -= dy * f; x[a + 2] -= dz * f; x[b] += dx * f; x[b + 1] += dy * f; x[b + 2] += dz * f; void c;
    }
  }
  /** no node may be further from a held end than the rope between them is long: this is what keeps a taut cable from stretching */
  reach() {
    const { x, n, seg } = this;
    for (const [e, d] of [[this.a, 1], [this.b, -1]] as const) {
      if (!e) continue; const f = d > 0 ? 3 : (n - 2) * 3, ox = x[f], oy = x[f + 1], oz = x[f + 2];
      for (let m = 2; m < n - 1; m++) { const i = (d > 0 ? m : n - 1 - m) * 3, dx = x[i] - ox, dy = x[i + 1] - oy, dz = x[i + 2] - oz, L = (m - 1) * seg, l2 = dx * dx + dy * dy + dz * dz; if (l2 > L * L) { const k = L / Math.sqrt(l2); x[i] = ox + dx * k; x[i + 1] = oy + dy * k; x[i + 2] = oz + dz * k; } }
    }
  }
  private p = { x: 0, y: 0, z: 0 };
  /** push nodes, and points between them, out of solids. `grip`: let friction hold what touches. */
  collide(solid: Solid, grip: boolean) {
    const { x, o, n, p } = this, r = this.k.r, i0 = this.a ? 1 : 0, i1 = this.b ? n - 1 : n; this.touched = 0;
    for (let i = i0; i < i1; i++) {
      const j = i * 3; p.x = x[j]; p.y = x[j + 1]; p.z = x[j + 2];
      if (solid(p, r)) {
        this.touched++; x[j] = p.x; x[j + 1] = p.y; x[j + 2] = p.z;
        if (grip) { const dx = x[j] - o[j], dy = x[j + 1] - o[j + 1], dz = x[j + 2] - o[j + 2], d = Math.hypot(dx, dy, dz), f = d < 0.03 ? 1 : 0.4; x[j] -= dx * f; x[j + 1] -= dy * f * 0.5; x[j + 2] -= dz * f; }
      }
      if (i + 1 < i1) { const k = j + 3, mx = (x[j] + x[k]) / 2, my = (x[j + 1] + x[k + 1]) / 2, mz = (x[j + 2] + x[k + 2]) / 2; p.x = mx; p.y = my; p.z = mz; if (solid(p, r)) { const ax = p.x - mx, ay = p.y - my, az = p.z - mz; x[j] += ax; x[j + 1] += ay; x[j + 2] += az; x[k] += ax; x[k + 1] += ay; x[k + 2] += az; } }
    }
  }
  /** lie on top of another rope that is at rest */
  over(q: Rope) {
    const { x, n } = this, y = q.x, R = this.k.r + q.k.r, R2 = R * R;
    for (let i = this.a ? 2 : 0; i < n - (this.b ? 2 : 0); i++) {
      const j = i * 3, px = x[j], py = x[j + 1], pz = x[j + 2];
      for (let k = 0; k + 3 < y.length; k += 3) {
        const ex = y[k + 3] - y[k], ey = y[k + 4] - y[k + 1], ez = y[k + 5] - y[k + 2], wx = px - y[k], wy = py - y[k + 1], wz = pz - y[k + 2]; if (Math.abs(wx) > q.seg + R || Math.abs(wz) > q.seg + R) continue;
        const u = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / (ex * ex + ey * ey + ez * ez || 1))), dx = wx - ex * u, dy = wy - ey * u, dz = wz - ez * u, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R2) continue; const h = Math.sqrt(Math.max(0, R2 - dx * dx - dz * dz)); if (dy > -R * 0.5) x[j + 1] = Math.max(x[j + 1], py + (h - dy) * 0.6);
      }
    }
  }
  /** greatest movement of a node in the last step, squared */
  speed() { const { x, q } = this; let m = 0; for (let i = 0; i < x.length; i += 3) { const a = x[i] - q[i], b = x[i + 1] - q[i + 1], c = x[i + 2] - q[i + 2], d = a * a + b * b + c * c; if (d > m) m = d; } return m; }
  /** longest link compared with what it should be */
  stretch() { const { x, seg } = this; let m = 0; for (let i = 3; i < x.length; i += 3) m = Math.max(m, Math.hypot(x[i] - x[i - 3], x[i + 1] - x[i - 2], x[i + 2] - x[i - 1]) / seg); return m; }
  stop() { this.o.set(this.x); }
  shift(dx: number, dy: number, dz: number) { for (const v of [this.x, this.o]) for (let i = 0; i < v.length; i += 3) { v[i] += dx; v[i + 1] += dy; v[i + 2] += dz; } }
}

/** One cable: a rope, or several that share a node where the cable divides. */
export class Cord {
  private age = 0; private still = 0; private left = 0; awake = false;
  constructor(readonly ropes: Rope[], /** ropes[0] ends where the others begin */ readonly fork: boolean) {}
  wake() { this.awake = true; this.age = 0; this.still = 0; }
  /** advance by real time; true while the shape changes */
  advance(dt: number, solid: Solid, others: Rope[] = []): boolean {
    if (!this.awake) return false; this.mend(); this.left = Math.min(this.left + dt, STEP * 5);
    while (this.left >= STEP && this.awake) { this.left -= STEP; this.step(solid, others); }
    return true;
  }
  /** a body whose shape is no longer a set of places would stay invisible for good: lay it anew, and say so */
  private mend() {
    if (this.ropes.every((r) => Number.isFinite(r.x[(r.n >> 1) * 3]))) return; const R = this.ropes, a = R[0].a?.pos, b = (this.fork ? R[1] : R[0]).b?.pos; if (!a || !b || ![a.x, a.y, a.z, b.x, b.y, b.z].every(Number.isFinite)) return;
    console.error('a cable lost its shape and is laid anew'); for (const r of R) r.lay(r.a?.pos ?? b, r.b?.pos ?? b, 0.5);
  }
  step(solid: Solid, others: Rope[] = []) {
    const calm = this.age < LIMIT * 0.6 ? 1 : Math.max(0, (LIMIT - this.age) / (LIMIT * 0.4)), R = this.ropes; this.age += STEP;
    for (const r of R) r.move(calm);
    for (let k = 0; k < ITER; k++) { for (const r of R) { r.pin(); r.solve(k % 2 === 1, k >= ITER - 4); if (k < ITER - 4) r.reach(); } if (this.fork) this.join(); if (k % 5 === 4) for (const r of R) r.collide(solid, false); }
    for (const r of R) { for (const o of others) r.over(o); r.collide(solid, true); r.pin(); } if (this.fork) this.join();
    let m = 0; for (const r of R) m = Math.max(m, r.speed());
    this.still = m < 9e-6 ? this.still + 1 : 0; if (this.still > 24 || this.age >= LIMIT) { this.awake = false; for (const r of R) r.stop(); }
  }
  private join() {
    const R = this.ropes, a = R[0], e = (a.n - 1) * 3, w = 2; let x = a.x[e] * w, y = a.x[e + 1] * w, z = a.x[e + 2] * w; for (let i = 1; i < R.length; i++) { x += R[i].x[0]; y += R[i].x[1]; z += R[i].x[2]; }
    const n = w + R.length - 1; x /= n; y /= n; z /= n; a.x[e] = x; a.x[e + 1] = y; a.x[e + 2] = z; for (let i = 1; i < R.length; i++) { R[i].x[0] = x; R[i].x[1] = y; R[i].x[2] = z; }
  }
  /** run until it lies still, for a scene that opens with its cables at rest */
  settle(solid: Solid, max = Math.ceil(LIMIT / STEP) + 1) { let n = 0; while (this.awake && n++ < max) this.step(solid); }
}
