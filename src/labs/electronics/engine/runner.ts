// Keeps laboratory time moving. Independent of the display: the worker calls tick() from its own timer,
// and tests call it directly.
import type { Bench } from '../core/types';
import type { Deck } from '../core/emit';
import { buildDeck } from '../core/netlist';
import { PARTS, type Stat } from '../core/parts';
import { RANGE, SHUNT_DROP, OHM_MID } from '../core/meterRanges';
import { type SimCore, pickMaxStep } from './simcore';
import { Acquisition } from './scope';
import type { Frame, Res } from './protocol';

const DAMAGE = 0.3;      // seconds x (overload factor - 1) until a part fails (Approximation)
const FUSE_A = 0.5;

export class Runner {
  bench: Bench | null = null;
  deck: Deck | null = null;
  acq = new Acquisition();
  running = true;
  ratio = 1;
  stats: Record<string, Stat> | null = null;
  private statEnd = 0; private statT = 0.016;
  private heat = new Map<string, number>();
  private hot: Record<string, number> = {};
  private fuseHeat = 0;
  private bounce: { at: number; text: string; v: number }[] = [];
  private cnt = { edges: 0, t0: NaN, t1: NaN, high: 0, T: 0, freq: 0, th: 0, tl: 0, idle: 0 };
  constructor(readonly sim: SimCore, private emit: (m: Res, transfer?: Transferable[]) => void) {}

  apply(b: Bench) {
    const prev = this.deck;
    this.bench = b;
    const d = buildDeck(b);
    this.deck = d;
    const s = b.scope, scoped = s.power && b.cables.some((c) => c.ends.some((e) => e.at?.startsWith('s.ch')));
    this.acq.pace = this.ratio; this.acq.feed(this.sim);
    this.acq.configure(s, b.cables, d.probes);
    this.sim.realistic = b.sim.realistic;
    this.running = b.sim.running;
    // contact bounce: a closing switch opens again for a while
    this.bounce = [];
    if (b.sim.realistic && prev?.text === d.text) for (const [k, v] of Object.entries(d.params))
      if (k.startsWith('sw_') && v < 1 && prev.params[k] > 1e3) for (const t of [2e-4, 7e-4, 1.5e-3, 2.1e-3]) this.bounce.push({ at: this.sim.time + t, text: k, v: this.bounce.length % 2 ? 0.05 : 1e10 });
    const how = this.sim.setDeck(d, pickMaxStep(d, scoped ? 16 * s.sdiv : null));
    if (how !== 'same') this.restartStats();
    if (how === 'rebuilt') { this.cnt.idle = 0; this.stats = null; }
    for (const id of this.heat.keys()) if (!b.parts.some((p) => p.id === id && !p.damaged)) this.heat.delete(id);
  }

  private restartStats() {
    const f = this.deck?.fmin ?? 0, r = Math.max(1e-7, Math.min(1, this.ratio));
    const quick = Math.min(0.016, 0.05 * r);
    this.statT = f && 1 / f < 0.15 * r ? Math.max(1, Math.round(quick * f)) / f : quick;
    this.sim.clearStats();
    this.statEnd = this.sim.time + this.statT;
  }

  /** Move `dt` seconds of laboratory time, or less when the budget runs out. Returns seconds moved. */
  advance(dt: number, budgetMs: number): number {
    const { sim } = this, t0 = sim.time, end = t0 + dt, start = performance.now();
    if (!sim.loaded) return 0;
    while (sim.time < end - 1e-12) {
      const was = sim.time;
      const left = budgetMs - (performance.now() - start);
      if (left <= 0) break;
      const b = this.bounce[0];
      const next = Math.min(end, this.statEnd, b ? b.at : Infinity);
      if (next > sim.time && !sim.advance(next, left)) break;
      this.acq.pace = this.ratio; this.acq.feed(sim);
      if (b && sim.time >= b.at - 1e-12) { sim.cmd(`alter r_${b.text} = ${b.v}`); sim.M._lab_touch(1e-7); this.bounce.shift(); }
      if (sim.time >= this.statEnd - 1e-12) this.collect();
      else if (sim.time <= was) break;
    }
    return sim.time - t0;
  }

  private collect() {
    const st = this.sim.stats(), b = this.bench!;
    this.stats = st;
    this.restartStats();
    const T = Object.values(st)[0]?.T ?? 0;
    this.hot = {};
    for (const p of b.parts) {
      const def = PARTS.get(p.type)!;
      if (!def.stress || p.damaged) continue;
      const s = def.stress(p, (k) => st[k]);
      if (!s) continue;
      if (s.k > 0.9) this.hot[p.id] = s.k;
      const h = Math.max(0, (this.heat.get(p.id) ?? 0) + Math.min(20, s.k - 1) * T);
      if (h > DAMAGE) { p.damaged = s.why; this.heat.delete(p.id); this.emit({ t: 'damage', part: p.id, why: s.why }); } else if (h) this.heat.set(p.id, h);
    }
    const r = RANGE.get(b.meter.range)!, m = st.dmm;
    if (m && b.meter.fuse && (r.kind === 'dca' || r.kind === 'ohm')) {
      const i = r.kind === 'dca' ? (m.rms / SHUNT_DROP) * r.fs : m.rms / (OHM_MID * r.fs);
      this.fuseHeat = i > FUSE_A ? this.fuseHeat + T * (i / FUSE_A) ** 2 : 0;
      if (this.fuseHeat > 0.05) { this.fuseHeat = 0; this.emit({ t: 'fuse' }); }
    }
    this.count(st.cnt, T);
  }

  /** Universal counter: reciprocal counting between edges, gate at least 0.25 s of laboratory time. */
  private count(s: Stat | undefined, T: number) {
    const c = this.cnt;
    if (!s) { Object.assign(c, { edges: 0, t0: NaN, high: 0, T: 0, freq: 0, th: 0, tl: 0, idle: 0 }); return; }
    c.high += s.duty * T; c.T += T; c.idle += T;
    if (s.edges) { if (Number.isNaN(c.t0)) { c.t0 = s.t0; c.edges = s.edges - 1; c.high = 0; c.T = 1e-30; } else c.edges += s.edges; c.t1 = s.t1; c.idle = 0; }
    const gate = Math.min(0.25, 0.4 * Math.max(1e-6, this.ratio));
    if (c.edges > 0 && c.t1 - c.t0 >= gate) {
      const p = (c.t1 - c.t0) / c.edges, d = Math.min(1, c.high / c.T);
      Object.assign(c, { freq: 1 / p, th: p * d, tl: p * (1 - d), t0: c.t1, edges: 0, high: 0, T: 1e-30 });
    } else if (c.idle > 12) Object.assign(c, { freq: 0, th: 0, tl: 0, t0: NaN, edges: 0 });
  }

  frame(): Frame {
    const b = this.bench!, d = this.deck!, { sim } = this;
    const byNode = new Map<string, string>(), clash: Frame['clash'] = [];
    for (const o of d.outs) { const id = `${o.part}:${o.pin}`, a = byNode.get(o.node); if (a) clash.push({ a, b: id }); else byNode.set(o.node, id); }
    return {
      t: 'frame', time: sim.time, ratio: this.ratio, running: this.running, stats: this.stats,
      scope: b.scope.power && sim.loaded ? this.acq.frame(b.scope, b.sim.realistic) : null,
      counter: b.trainer.power ? { freq: this.cnt.freq, th: this.cnt.th, tl: this.cnt.tl } : null,
      hot: this.hot, error: sim.error, steps: sim.steps, netCount: new Set(Object.values(d.nets)).size, floating: d.floating, clash,
    };
  }

  /** signal limits and frequency on every scope input, from the solver's own points */
  survey() {
    const { sim } = this;
    if (!sim.loaded) return [null, null, null, null];
    const r = sim.ring(), n = Math.min(r.count, r.size), from = r.count - n;
    return [0, 1, 2, 3].map((c) => {
      if (!this.deck!.probes[c] || n < 8) return null;
      const v = r.v(c);
      // look at the newest half of what is stored, which leaves out most start-up effects
      const tEnd = r.t[(r.count - 1) & r.mask], tBeg = r.t[from & r.mask], cut = Math.max(tBeg, tEnd - Math.max(0.5 * (tEnd - tBeg), 1e-9));
      let min = Infinity, max = -Infinity, a = r.count;
      for (let k = r.count - 1; k >= from && r.t[k & r.mask] >= cut; k--) { const x = v[k & r.mask]; if (x < min) min = x; if (x > max) max = x; a = k; }
      const mid = (min + max) / 2, h = (max - min) * 0.2;
      let st = v[a & r.mask] > mid, first = NaN, last = NaN, k0 = 0;
      for (let k = a; k < r.count; k++) { const x = v[k & r.mask]; if (!st && x > mid + h) { st = true; const t = r.t[k & r.mask]; if (!k0++) first = t; last = t; } else if (st && x < mid - h) st = false; }
      return { min, max, freq: k0 > 1 ? (k0 - 1) / (last - first) : 0 };
    });
  }

  /** a loopable piece of the loudspeaker voltage at its true pitch, or null when silent */
  audio(rate = 44100): Float32Array | null {
    const { sim } = this, d = this.deck;
    if (!sim.loaded || !d?.probes[4] || !this.running) return null;
    const r = sim.ring(), n = Math.min(r.count, r.size), A = r.v(4), B = r.v(5);
    if (n < 16) return null;
    const tEnd = r.t[(r.count - 1) & r.mask], len = Math.min(0.25, tEnd - r.t[(r.count - n) & r.mask]);
    const N = Math.floor(len * rate);
    if (N < 64) return null;
    const x = new Float32Array(N), tau = 1 / (2 * Math.PI * 14e3);
    let k = r.count - 1;
    while (k > r.count - n && r.t[k & r.mask] > tEnd - len) k--;
    let y = A[k & r.mask] - B[k & r.mask], tp = r.t[k & r.mask], i = 0;
    for (k++; k < r.count && i < N; k++) {
      const t = r.t[k & r.mask], u = A[k & r.mask] - B[k & r.mask], h = t - tp;
      const y1 = y + (u - y) * (1 - Math.exp(-h / tau));
      while (i < N && tEnd - len + i / rate <= t) { x[i] = y + (y1 - y) * Math.min(1, Math.max(0, (tEnd - len + i / rate - tp) / h)); i++; }
      y = y1; tp = t;
    }
    let mean = 0, pk = 0;
    for (const v of x) mean += v / N;
    for (let j = 0; j < N; j++) { x[j] -= mean; pk = Math.max(pk, Math.abs(x[j])); }
    if (pk < 5e-3) return null;
    // cut whole periods so the loop has no click
    const up: number[] = [];
    let arm = false;
    for (let j = 1; j < N; j++) { if (x[j] < -0.15 * pk) arm = true; if (arm && x[j] >= 0 && x[j - 1] < 0) { up.push(j); arm = false; } }
    if (up.length < 2) return x;
    return x.slice(up[0], up[up.length - 1]);
  }
}
