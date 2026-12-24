// Digital oscilloscope acquisition: takes the solver's waveform points and does what the front end,
// ADC and trigger of a real instrument do. The circuit's own data is never modified.
import type { Cable, ScopeState } from '../core/types';
import { CAL } from '../core/calibration';
import type { SimCore } from './simcore';

export const COLS = 800, HDIV = 16, VDIV = 8;
/** ADC codes per division: 8 bits over 10.24 divisions */
export const CODES = 25;
const POINTS = 8000;         // samples per screen
const MEM = POINTS * 4;      // capture memory per channel
const FMAX = 1e9;            // 1 GSa/s
const AC_CORNER = 5;         // Hz, AC coupling (Approximation)

export interface Meas {
  vpp: number; max: number; min: number; mean: number; rms: number;
  freq: number; period: number; duty: number; rise: number; fall: number; phase: number; clip: boolean;
}
export type Trace = { lo: Float32Array; hi: Float32Array };
export interface ScopeFrame {
  status: 'Auto' | "Trig'd" | 'Ready' | 'Armed' | 'Stop' | 'Roll';
  rate: number;
  tr: (Trace | null)[];
  zoom: (Trace | null)[] | null;
  math: Trace | null;
  meas: (Meas | null)[];
  /** trigger instant in divisions from the screen centre, null when free running */
  trig: number | null;
  /** Single has taken its picture */
  done?: boolean;
  /** number of the finished acquisition on the screen */
  seq: number;
  /** the picture and its measurements are from earlier; nothing new has come since */
  held: boolean;
  /** recent limits of the trigger source in displayed volts, null when nothing is plugged into it */
  src: { min: number; max: number } | null;
}

const NONE = NaN;
export const measKeys = ['freq', 'period', 'vpp', 'max', 'min', 'mean', 'rms', 'duty', 'rise', 'fall', 'phase'] as const;

/** Input bandwidth of a channel: 100 MHz, 6 MHz with the probe at 1X, 20 MHz with the limiter on (data sheet). */
export function channelBandwidth(ch: number, s: ScopeState, cables: Cable[]) {
  const p = cables.find((c) => c.kind === 'probe' && c.ends[0].at === `s.ch${ch + 1}`);
  return Math.min(p?.atten === 1 ? 6e6 : 100e6, s.ch[ch].bw20 ? 20e6 : Infinity);
}

/** Measure a record of samples in volts taken every ts seconds. */
export function measure(v: Float32Array, ts: number, vdiv: number, clip: boolean): Meas & { cross: number[] } {
  const n = v.length;
  let max = -Infinity, min = Infinity;
  for (let i = 0; i < n; i++) { if (v[i] > max) max = v[i]; if (v[i] < min) min = v[i]; }
  const vpp = max - min, mid = (max + min) / 2, h = Math.max(vpp * 0.1, vdiv * 0.04);
  const up: number[] = [], down: number[] = [];
  if (vpp > vdiv * 0.25) {
    let st = v[0] > mid ? 1 : 0;
    for (let i = 1; i < n; i++) {
      if (!st && v[i] > mid + h) { st = 1; up.push(back(v, i, mid)); }
      else if (st && v[i] < mid - h) { st = 0; down.push(back(v, i, mid)); }
    }
  }
  let a = 0, b = n, period = NONE, duty = NONE;
  if (up.length > 1) {
    period = ((up[up.length - 1] - up[0]) / (up.length - 1)) * ts;
    a = Math.round(up[0]); b = Math.round(up[up.length - 1]);
    let hi = 0, k = 0;
    for (let i = 0; i + 1 < up.length; i++) { const d = down.find((x) => x > up[i]); if (d !== undefined && d < up[i + 1]) { hi += d - up[i]; k++; } }
    if (k) duty = ((hi / k) * ts) / period * 100;
  }
  let sum = 0, sq = 0;
  for (let i = a; i < b; i++) { sum += v[i]; sq += v[i] * v[i]; }
  const N = b - a;
  const edge = (rise: boolean) => {
    const e = (rise ? up : down)[0]; if (e === undefined) return NONE;
    const L = min + vpp * 0.1, H = min + vpp * 0.9;
    let i = Math.floor(e), j = Math.ceil(e);
    while (i > 0 && (rise ? v[i] > L : v[i] < H)) i--;
    while (j < n - 1 && (rise ? v[j] < H : v[j] > L)) j++;
    const lin = (k: number, y: number) => (v[k + 1] === v[k] ? k : k + (y - v[k]) / (v[k + 1] - v[k]));
    return (lin(j - 1, rise ? H : L) - lin(i, rise ? L : H)) * ts;
  };
  return { vpp, max, min, mean: sum / N, rms: Math.sqrt(sq / N), period, freq: 1 / period, duty, rise: edge(true), fall: edge(false), phase: NONE, clip, cross: up };
}
/** where the signal last passed `mid` before sample i */
function back(v: Float32Array, i: number, mid: number) {
  const up = v[i] > mid;
  let k = i;
  while (k > 1 && (up ? v[k - 1] > mid : v[k - 1] < mid)) k--;
  const d = v[k] - v[k - 1];
  return d ? k - 1 + (mid - v[k - 1]) / d : k;
}

/** one finished acquisition. It is a copy: nothing written later can change it. */
interface Capture {
  seq: number; ts: number;
  /** samples from .. end-1 are kept; a channel with nothing plugged in has no array and reads zero */
  from: number; end: number; mem: (Float32Array | null)[] | null;
  /** trigger instant in samples, null when the acquisition was not triggered */
  trig: number | null;
  /** samples across the screen when it was taken */
  n: number;
}
/** how long Auto waits for a trigger before it takes a picture without one, in seconds. The manual gives no figure (Approximation). */
export const AUTO_WAIT = 0.1097;
export const HOLDOFF = { min: 20e-9, max: 10 };
/** time base from which the instrument can roll (manual, 2.10.2) */
export const ROLL_FROM = 0.1;

/**
 * Three clocks are kept apart. The solver's time drives this class: samples are taken at t0 + k*ts and the trigger is
 * looked for between solver points as they arrive, so what is captured does not depend on when or how often the
 * display asks. The display takes the newest finished acquisition, whenever it likes.
 *
 * Cycle: fill the memory ahead of the trigger, wait for the trigger (after holdoff), fill the rest, keep a copy, start again.
 */
export class Acquisition {
  private ts = 0;
  private mem = Array.from({ length: 4 }, () => new Float32Array(MEM));
  /** index of the next sample; sample k is taken at t0 + k*ts. Samples base .. count-1 are in the ring without a gap */
  private count = 0; private base = 0; private t0 = NaN;
  private y = new Float64Array(4); private x = new Float64Array(4); private lp = new Float64Array(4);
  private tPrev = NaN; private born = 0; private read = 0; private builds = -1;
  private last: Capture | null = null; private seq = 0;
  /** trigger found, memory after it still filling */
  private cur: { trig: number; end: number } | null = null;
  /** the present hunt began here; triggers before `after` are ignored */
  private since = 0; private after = 0; private lastTrig = -Infinity;
  private low = false; private high = false;
  /** limits of the trigger source: this stretch and the one before */
  private rng = [Infinity, -Infinity, Infinity, -Infinity]; private rngAt = 0;
  private s: ScopeState | null = null; private fired = false; private key = ''; private trigKey = '';
  private avg: (Trace | null)[] = [null, null, null, null]; private avgSeq = -1; private avgKey = '';
  /** Force Trig pressed: finish an acquisition without a trigger */
  force = false;
  /** laboratory seconds per real second, so that Auto does not wait for minutes when the simulation is slow */
  pace = 1;
  bw = [100e6, 100e6, 100e6, 100e6];
  ac = [false, false, false, false];
  /** channels with something plugged in; the others read zero and cost nothing */
  private live = [0, 1, 2, 3];

  /** Single pressed: clear the screen and wait for a new trigger */
  arm() { this.restart(); this.last = null; }
  reset() { this.arm(); this.tPrev = NaN; }
  /** drop the acquisition in progress; the last finished one stays on the screen */
  private restart() { this.save(); this.cur = null; this.base = this.since = this.after = this.count; this.lastTrig = -Infinity; this.fired = this.low = this.high = false; this.avg.fill(null); }

  /** `probes`: solver node behind each input, null when nothing is plugged in */
  configure(s: ScopeState, cables: Cable[], probes?: (string | null)[]) {
    if (!s.power) { if (this.s) { this.reset(); this.s = null; this.ts = 0; this.key = ''; } return; }
    const was = this.s; this.s = s;
    if (probes) {
      const live = [0, 1, 2, 3].filter((c) => probes[c]);
      if (this.live.some((c) => !live.includes(c))) { this.save(); for (const c of this.live) if (!live.includes(c)) { this.mem[c].fill(0); this.x[c] = this.y[c] = this.lp[c] = 0; } }
      this.live = live;
    }
    this.bw = s.ch.map((_, i) => channelBandwidth(i, s, cables));
    this.ac = s.ch.map((c) => c.coupling === 'AC');
    const ts = Math.max(1 / FMAX, (HDIV * s.sdiv) / POINTS), key = `${ts}|${this.ac}`, t = s.trig, trigKey = [t.src, t.level, t.slope, s.ch[t.src].probe, s.ch[t.src].vdiv, s.ch[t.src].invert].join();
    if (was && was.run !== 'stop' && s.run === 'stop') { if (this.rolling(was)) this.publish(null); this.save(); this.cur = null; }
    if (s.run === 'run') this.fired = false;
    if ((s.run !== 'stop' || !this.key) && key !== this.key) {
      // the new sampling clock starts at the newest solver point
      this.save(); this.key = key; this.count = 1; this.t0 = this.tPrev; this.ts = ts; this.rngAt = 0; this.restart(); this.avgKey = '';
    } else if (was && was.run === 'stop' && s.run !== 'stop') this.restart();
    if (trigKey !== this.trigKey) { this.trigKey = trigKey; this.low = this.high = false; if (was && was.trig.src !== t.src) { this.rng = [Infinity, -Infinity, Infinity, -Infinity]; this.rngAt = this.count; } }
  }

  private get N() { return Math.round((HDIV * this.s!.sdiv) / this.ts); }
  /** samples needed before and after the trigger */
  private window() { const n = this.N, d = this.s!.hpos / this.ts, pre = Math.min(n / 2 - d, MEM - 64); return { n, pre, post: Math.max(0, n / 2 + d) }; }
  /** samples Auto waits: at least a screen and a half, so that anything with a period on the screen can trigger */
  private patience(n: number) { return Math.max(1.5 * n, Math.min(AUTO_WAIT, 0.9 * Math.max(1e-9, this.pace)) / this.ts); }
  private rolling(s: ScopeState) { return s.run === 'run' && s.sdiv >= ROLL_FROM * 0.999 && (s.roll || (s.trig.mode === 'auto' && !this.cur && (!this.last || this.last.trig === null || this.count - this.lastTrig > this.patience(this.N) + this.N))); }

  /** Sample everything the solver produced since the last call. */
  feed(core: SimCore) {
    const s = this.s; if (!core.loaded || !this.ts || !s) return;
    const r = core.ring();
    if (core.builds !== this.builds) { this.builds = core.builds; this.read = 0; }
    let k = this.read;
    if (r.count - k > r.size) { k = r.count - r.size; this.tPrev = NaN; }
    const v = [0, 1, 2, 3].map((c) => r.v(c)), { ts, live } = this, N = live.length;
    const tau = this.bw.map((f) => 1 / (2 * Math.PI * f)), tl = 1 / (2 * Math.PI * AC_CORNER), y0 = [0, 0, 0, 0];
    const idle = s.run === 'stop' || (s.run === 'single' && this.fired), { n, pre, post } = this.window(), wait = this.patience(n);
    const keep = Math.min(MEM, Math.ceil(Math.max(pre, 0) + n) + 16), roll = s.roll && s.sdiv >= ROLL_FROM * 0.999 && s.run === 'run';
    // trigger comparator, in volts at the input
    const tr = s.trig, src = tr.src, ch = s.ch[src], L = ((ch.invert ? -1 : 1) * tr.level) / ch.probe, h = (0.15 * ch.vdiv) / ch.probe, on = live.includes(src) && ch.coupling !== 'GND';
    const rise = tr.slope === 'both' || (tr.slope === 'rise') !== ch.invert, fall = tr.slope === 'both' || (tr.slope === 'fall') !== ch.invert, hold = Math.max(HOLDOFF.min, tr.holdoff) / ts, free = tr.mode === 'auto' && s.run === 'run' && !roll && s.sdiv < ROLL_FROM * 0.999;
    for (; k < r.count; k++) {
      const i = k & r.mask, t = r.base + r.t[i];
      if (!(this.tPrev < t)) {
        if (this.tPrev !== this.tPrev) { // first point, or points were lost: start again from here without joining the gap
          const first = this.t0 !== this.t0; this.tPrev = t; if (first) { this.born = t; this.t0 = t; }
          this.save(); this.count = Math.max(this.count, Math.floor((t - this.t0) / ts) + 1); this.base = this.since = this.count; this.after = Math.max(this.after, this.count); this.cur = null;
          for (const c of live) { this.x[c] = this.y[c] = v[c][i]; if (first) this.lp[c] = v[c][i]; }
        }
        continue;
      }
      const t1 = this.tPrev, dt = t - t1;
      for (let j = 0; j < N; j++) {
        const c = live[j], u0 = this.x[c], u1 = v[c][i], sl = ((u1 - u0) / dt) * tau[c];
        y0[c] = this.y[c];
        this.y[c] = u1 - sl + (this.y[c] - u0 + sl) * Math.exp(-dt / tau[c]);
        this.x[c] = u1;
      }
      const end = Math.floor((t - this.t0) / ts); // last sample due by now
      if (idle) { if (end >= this.count) this.base = this.count = end + 1; } else {
        // where the straight line between two solver points passes the trigger level
        let T = NaN;
        if (on) {
          const o = this.ac[src] ? this.lp[src] : 0, a = y0[src] - o, b = this.y[src] - o, R = this.rng; let hit = false;
          if (b < R[0]) R[0] = b; if (b > R[1]) R[1] = b;
          if (b <= L - h) this.low = true; else if (this.low && b >= L) { this.low = false; hit = rise; }
          if (b >= L + h) this.high = true; else if (this.high && b <= L) { this.high = false; hit ||= fall; }
          if (hit) T = (t1 - this.t0 + ((a < L) !== (b < L) && b !== a ? (L - a) / (b - a) : 0) * dt) / ts;
        }
        if (this.cur) this.lead(pre, end, t1, dt, y0);
        if (!roll && !this.cur && T >= this.after && T >= this.since) {
          const from = Math.floor(T - pre) - 4; if (from > this.count) this.skip(Math.min(from, end + 1));
          if (from + 3 >= this.base) { this.cur = { trig: T, end: Math.ceil(T + post) + 4 }; this.lastTrig = T; this.after = T + hold; this.lead(pre, end, t1, dt, y0); }
        }
        if (!this.cur && end - this.count >= keep) this.skip(end - keep + 1);
        if (end >= this.count) this.fill(end, t1, dt, y0);
        if (free && !this.cur && this.count - Math.max(this.since, this.after) >= wait && this.count - this.base >= n + 8) this.publish(null);
        if (this.count - this.rngAt > Math.max(n, wait)) { this.rng = [Infinity, -Infinity, this.rng[0], this.rng[1]]; this.rngAt = this.count; }
      }
      // AC coupling: blocking capacitor charges to the average level
      const age = Math.min(tl, t - this.born + dt);
      for (let j = 0; j < N; j++) { const c = live[j]; if (this.ac[c]) this.lp[c] += ((this.y[c] + y0[c]) / 2 - this.lp[c]) * (1 - Math.exp(-dt / age)); }
      this.tPrev = t;
    }
    this.read = r.count;
  }

  /** samples count .. to, on the straight line between the last two solver points */
  private fill(to: number, t1: number, dt: number, y0: number[]) {
    if (this.last && !this.last.mem && to - this.last.from >= MEM) this.save();
    const { ts, live, ac, lp } = this, a = (this.t0 - t1) / dt, b = ts / dt;
    for (let j = 0; j < live.length; j++) { const c = live[j], m = this.mem[c], u = y0[c] - (ac[c] ? lp[c] : 0), d = this.y[c] - y0[c]; for (let q = this.count; q <= to; q++) m[q % MEM] = u + d * (a + q * b); }
    this.count = to + 1; if (this.count - this.base > MEM) this.base = this.count - MEM;
  }
  /** leave out samples nobody will look at */
  private skip(to: number) { if (to <= this.count) return; if (this.last && !this.last.mem) this.save(); this.count = this.base = to; }
  /** go on with the part after the trigger. With a long delay the samples in between are not wanted. */
  private lead(pre: number, end: number, t1: number, dt: number, y0: number[]) {
    const c = this.cur!, w = Math.floor(c.trig - pre) - 8; if (w > this.count) this.skip(Math.min(w, end + 1));
    const to = Math.min(c.end, end); if (to >= this.count) this.fill(to, t1, dt, y0); if (this.count > c.end) { this.publish(c.trig); this.cur = null; }
  }

  /** an acquisition is complete. Its samples are copied before the ring comes round to them. */
  private publish(trig: number | null) {
    this.last = { seq: ++this.seq, ts: this.ts, from: Math.max(this.base, this.count - MEM), end: this.count, mem: null, trig, n: this.N };
    this.since = this.count; if (this.s!.run === 'single') this.fired = true;
  }
  private save() { const c = this.last; if (c && !c.mem) c.mem = this.mem.map((m, i) => { if (!this.live.includes(i)) return null; const o = new Float32Array(c.end - c.from); for (let k = 0; k < o.length; k++) o[k] = m[(c.from + k) % MEM]; return o; }); }

  private volts(cap: Capture, c: number, s: ScopeState, real: boolean, from: number, n: number): { v: Float32Array; clip: boolean } {
    const ch = s.ch[c], out = new Float32Array(n), m = cap.mem ? cap.mem[c] : this.mem[c], o = cap.mem ? cap.from : 0;
    const g = ((ch.invert ? -1 : 1) * ch.probe * (real ? CAL.scopeGain[c] : 1)) / ch.vdiv, off = ch.pos + (real ? CAL.scopeOffset[c] : 0);
    const noise = real ? 0.05 + (2e-4 * ch.probe) / ch.vdiv : 0;
    let clip = false;
    for (let i = 0; i < n; i++) {
      const k = from + i;
      if (k < cap.from || k >= cap.end) { out[i] = NaN; continue; }
      const x = (ch.coupling === 'GND' || !m ? 0 : m[cap.mem ? k - o : k % MEM]) * g + off + (noise ? noise * gauss(k * 4 + c) : 0);
      let code = Math.round(x * CODES);
      if (code > 127) { code = 127; clip = true; } else if (code < -128) { code = -128; clip = true; }
      out[i] = code / CODES;
    }
    return { v: out, clip };
  }

  frame(s: ScopeState, real: boolean): ScopeFrame {
    this.s = s; const { n: N, pre } = this.window(), stop = s.run === 'stop' || (s.run === 'single' && this.fired), wait = this.patience(N);
    if (this.force) { if (stop) this.force = false; else if (this.count - this.base >= N + 8) { this.cur = null; this.publish(null); this.force = false; } }
    this.save();
    const ended = s.run === 'single' && this.fired, roll = !ended && this.rolling(s), explicit = roll && s.roll;
    const hunting = this.count - this.lastTrig < Math.max(wait, Math.max(HOLDOFF.min, s.trig.holdoff) / this.ts) + 1.5 * N;
    const status: ScopeFrame['status'] = stop || ended ? 'Stop' : explicit ? 'Roll' : this.cur || hunting ? "Trig'd" : s.run === 'run' && s.trig.mode === 'auto' ? 'Auto' : this.count - this.base < pre ? 'Armed' : 'Ready';
    const R = this.rng, lo = Math.min(R[0], R[2]), hi = Math.max(R[1], R[3]), sc = s.ch[s.trig.src], k = sc.probe * (sc.invert ? -1 : 1);
    const out: ScopeFrame = {
      status, rate: 1 / this.ts, tr: [null, null, null, null], zoom: s.zoom > 1 ? [null, null, null, null] : null, math: null, meas: [null, null, null, null], trig: null, done: ended, seq: this.last?.seq ?? 0,
      held: !roll && !!this.last && (stop || ended || status === 'Ready' || status === 'Armed'), src: hi >= lo && this.live.includes(s.trig.src) ? { min: Math.min(lo * k, hi * k), max: Math.max(lo * k, hi * k) } : null,
    };
    const ring = (trig: number | null): Capture => ({ seq: 0, ts: this.ts, from: this.base, end: this.count, mem: null, trig, n: N });
    // slow time bases: show the acquisition in progress as it fills, in its final place, over the picture before it
    const fresh = !stop && !ended && !roll && this.count > this.base && (this.cur ? (N * this.ts) / Math.max(1e-9, this.pace) > 0.3 || !this.last : !this.last && s.run === 'run' && s.trig.mode === 'auto') ? ring(this.cur?.trig ?? null) : null;
    const cap = roll ? ring(null) : this.last, main = cap ?? fresh; if (!main) return out;
    if (main.trig !== null) out.trig = -s.hpos / s.sdiv;
    const spanOf = (c: Capture) => (HDIV * s.sdiv) / c.ts, midOf = (c: Capture) => (c.trig !== null ? c.trig + s.hpos / c.ts : c === fresh ? this.base + N / 2 : c.end - c.n / 2);
    const recs: ({ v: Float32Array; clip: boolean } | null)[] = [null, null, null, null], cross: (number[] | null)[] = [null, null, null, null];
    const span = spanOf(main), mid = midOf(main), a = Math.floor(mid - span / 2) - 2, n = Math.ceil(span) + 5;
    const f2 = fresh && cap ? { mid: midOf(fresh), span: spanOf(fresh) } : null, x2 = f2 ? ((this.count - 1 - (f2.mid - f2.span / 2)) / f2.span) * COLS : 0;
    const avgKey = [s.sdiv, s.hpos, s.trig.src, s.trig.level, s.trig.slope, ...s.ch.map((c) => [c.on, c.vdiv, c.pos, c.coupling, c.probe, c.invert, c.bw20])].join(), again = main.seq === this.avgSeq && avgKey === this.avgKey;
    if (avgKey !== this.avgKey) { this.avgKey = avgKey; this.avg.fill(null); }
    for (let c = 0; c < 4; c++) {
      if (!s.ch[c].on && !(s.math.on && (s.math.a === c || s.math.b === c))) continue;
      const rec = (recs[c] = this.volts(main, c, s, real, a, n));
      if (!s.ch[c].on) continue;
      let t = draw(rec.v, mid - span / 2 - a, span);
      if (s.acq === 'average' && main.trig !== null && main === this.last) { // one more waveform into the average, not one more picture of the same one
        const o = this.avg[c];
        if (!o) this.avg[c] = t; else if (!again) for (let i = 0; i < COLS; i++) { o.lo[i] += (t.lo[i] - o.lo[i]) / 8 || 0; o.hi[i] += (t.hi[i] - o.hi[i]) / 8 || 0; }
        t = { lo: this.avg[c]!.lo.slice(), hi: this.avg[c]!.hi.slice() };
      } else this.avg[c] = null;
      if (f2 && x2 > 0) {
        const b = Math.floor(f2.mid - f2.span / 2) - 2, w = draw(this.volts(fresh!, c, s, real, b, Math.ceil(f2.span) + 5).v, f2.mid - f2.span / 2 - b, f2.span);
        for (let i = 0; i < COLS && i < x2 + 6; i++) { t.lo[i] = i < x2 - 1 ? w.lo[i] : NaN; t.hi[i] = i < x2 - 1 ? w.hi[i] : NaN; }
      }
      out.tr[c] = t;
      if (out.zoom) out.zoom[c] = draw(rec.v, mid - span / 2 / s.zoom - a, span / s.zoom);
      // measurements use the samples on screen, converted back to volts
      const ok = rec.v.filter((x) => x === x);
      if (ok.length < 16 || main === fresh) continue;
      const vd = s.ch[c].vdiv, pos = s.ch[c].pos;
      for (let i = 0; i < ok.length; i++) ok[i] = (ok[i] - pos) * vd;
      const { cross: cr, ...m } = measure(ok, main.ts, vd, rec.clip);
      out.meas[c] = m; cross[c] = cr;
    }
    this.avgSeq = main.seq;
    const ref = cross.findIndex((x) => x && x.length > 1);
    for (let c = 0; c < 4; c++) {
      const m = out.meas[c], r = c === ref ? cross.findIndex((x, i) => i !== c && x && x.length > 1) : ref;
      if (!m || !cross[c]?.length || r < 0) continue;
      const p = out.meas[r]!.period / main.ts;
      const d = ((cross[r]![0] - cross[c]![0]) / p) * 360;
      m.phase = d - 360 * Math.round(d / 360);
    }
    const M = s.math;
    if (M.on && recs[M.a] && recs[M.b]) {
      const A = s.ch[M.a], B = s.ch[M.b], va = recs[M.a]!.v, vb = recs[M.b]!.v, r = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (va[i] - A.pos) * A.vdiv, y = (vb[i] - B.pos) * B.vdiv;
        r[i] = (M.op === '+' ? x + y : M.op === '-' ? x - y : x * y) / M.vdiv + M.pos;
      }
      out.math = draw(r, mid - span / 2 - a, span);
    }
    return out;
  }
}

/** reduce samples [from, from+span) to one min/max pair per pixel column */
function draw(v: Float32Array, from: number, span: number): Trace {
  const lo = new Float32Array(COLS), hi = new Float32Array(COLS), per = span / COLS;
  const at = (x: number) => { // Catmull-Rom between samples, for fast time bases
    const i = Math.floor(x), f = x - i, p1 = v[i], p2 = v[i + 1], p0 = v[i - 1] ?? p1, p3 = v[i + 2] ?? p2;
    return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
  };
  for (let c = 0; c < COLS; c++) {
    const a = from + c * per, b = a + per;
    let l: number, h: number;
    if (per < 2) { const x = at(a), y = at(b); l = Math.min(x, y); h = Math.max(x, y); }
    else { l = Infinity; h = -Infinity; for (let i = Math.floor(a), e = Math.min(v.length - 1, Math.ceil(b)); i <= e; i++) { const x = v[i]; if (x < l) l = x; if (x > h) h = x; } if (l > h) l = h = NaN; }
    lo[c] = l; hi[c] = h;
  }
  return { lo, hi };
}

/** repeatable noise, so a stopped trace does not shimmer */
function gauss(k: number) {
  const u = (x: number) => { let t = (x + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return u(k * 3) + u(k * 3 + 1) + u(k * 3 + 2) + u(k * 3 + 7) - 2;
}

const STEP = [1, 2, 5];
export const steps125 = (lo: number, hi: number) => { const o: number[] = []; for (let e = Math.floor(Math.log10(lo) + 1e-9); 10 ** e <= hi * 1.001; e++) for (const m of STEP) { const x = +(m * 10 ** e).toPrecision(3); if (x >= lo * 0.999 && x <= hi * 1.001) o.push(x); } return o; };
export const SDIV = steps125(2e-9, 100), VDIVS = steps125(5e-4, 10);

/** volts per division is stored as displayed, that is including the probe factor set in the menu */
export const vdivs = (probe: number) => VDIVS.map((v) => +(v * probe).toPrecision(3));

/** Auto Scale: settings that show about four periods of every active input */
export function autoSetup(s: ScopeState, sig: ({ min: number; max: number; freq: number } | null)[]): ScopeState | null {
  const act = sig.map((x, i) => (x && x.max - x.min > 2e-3 ? i : -1)).filter((i) => i >= 0);
  const any = sig.map((x, i) => (x && Math.max(Math.abs(x.max), Math.abs(x.min)) > 5e-3 ? i : -1)).filter((i) => i >= 0);
  const use = act.length ? act : any;
  if (!use.length) return null;
  const n = structuredClone(s), room = VDIV / use.length;
  n.ch.forEach((c, i) => { c.on = use.includes(i); });
  use.forEach((i, k) => {
    const c = n.ch[i], x = sig[i]!, lo = (act.length ? x.min : Math.min(0, x.min)) * c.probe, hi = (act.length ? x.max : Math.max(0, x.max)) * c.probe;
    c.coupling = 'DC'; c.invert = false;
    c.vdiv = VDIVS.map((v) => +(v * c.probe).toPrecision(3)).find((v) => (hi - lo) / v <= room * 0.8 && Math.abs(hi + lo) / 2 / v < 4) ?? 10 * c.probe;
    const centre = use.length === 1 ? 0 : VDIV / 2 - room * (k + 0.5);
    c.pos = +(centre - (hi + lo) / 2 / c.vdiv).toFixed(2);
  });
  const t = use.reduce((a, b) => (sig[b]!.max - sig[b]!.min > (sig[a]!.max - sig[a]!.min) * 1.5 ? b : a), use[0]);
  const f = sig[t]!.freq;
  if (f > 0) n.sdiv = SDIV.find((d) => d * HDIV * f >= 3) ?? n.sdiv;
  n.hpos = 0; n.zoom = 1; n.run = 'run'; n.sel = use[0];
  n.roll = false; n.trig = { src: t, slope: 'rise', mode: 'auto', holdoff: HOLDOFF.min, level: +(((sig[t]!.max + sig[t]!.min) / 2) * n.ch[t].probe).toPrecision(3) };
  return n;
}
