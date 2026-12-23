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
  status: 'Auto' | "Trig'd" | 'Ready' | 'Stop' | 'Roll';
  rate: number;
  tr: (Trace | null)[];
  zoom: (Trace | null)[] | null;
  math: Trace | null;
  meas: (Meas | null)[];
  /** trigger instant in divisions from the screen centre, null when free running */
  trig: number | null;
  done?: boolean;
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

interface Capture { ts: number; count: number; tEnd: number; mem: Float32Array[]; trig: number | null; free: boolean }

export class Acquisition {
  private ts = 0;
  private mem = Array.from({ length: 4 }, () => new Float32Array(MEM));
  /** samples stored since the last reset; sample k was taken at t0 + k*ts */
  private count = 0;
  private t0 = 0;
  private y = new Float64Array(4); private x = new Float64Array(4); private lp = new Float64Array(4);
  private tPrev = NaN; private born = 0; private read = 0; private builds = -1;
  private held: Capture | null = null;
  private avg: (Trace | null)[] = [null, null, null, null];
  private key = '';
  /** Force Trig pressed: take whatever is in memory once */
  force = false;
  bw = [100e6, 100e6, 100e6, 100e6];
  ac = [false, false, false, false];

  reset() { this.count = 0; this.tPrev = NaN; this.held = null; this.avg.fill(null); }

  /** channels with something plugged in; the others read zero and cost nothing */
  private live = [0, 1, 2, 3];
  /** `probes`: solver node behind each input, null when nothing is plugged in */
  configure(s: ScopeState, cables: Cable[], probes?: (string | null)[]) {
    if (!s.power) { this.ts = 0; this.key = ''; return; }
    if (probes) {
      const live = [0, 1, 2, 3].filter((c) => probes[c]);
      for (const c of this.live) if (!live.includes(c)) { this.mem[c].fill(0); this.x[c] = this.y[c] = this.lp[c] = 0; }
      this.live = live;
    }
    const ts = Math.max(1 / FMAX, (HDIV * s.sdiv) / POINTS);
    const ac = s.ch.map((c) => c.coupling === 'AC');
    const key = `${ts}|${ac}`;
    this.bw = s.ch.map((_, i) => channelBandwidth(i, s, cables));
    this.ac = ac;
    if ((s.run !== 'stop' || !this.key) && key !== this.key) { this.ts = ts; this.key = key; this.reset(); }
  }

  /** Sample everything the solver produced since the last call. */
  feed(core: SimCore) {
    if (!core.loaded || !this.ts) return;
    const r = core.ring();
    if (core.builds !== this.builds) { this.builds = core.builds; this.read = 0; }
    let k = this.read;
    if (r.count - k > r.size) k = r.count - r.size;
    const v = [0, 1, 2, 3].map((c) => r.v(c)), { ts } = this;
    const tau = this.bw.map((f) => 1 / (2 * Math.PI * f)), tl = 1 / (2 * Math.PI * AC_CORNER);
    const y0 = [0, 0, 0, 0], live = this.live, N = live.length;
    for (; k < r.count; k++) {
      const i = k & r.mask, t = r.base + r.t[i];
      if (!(this.tPrev < t)) { if (Number.isNaN(this.tPrev)) { this.tPrev = t; this.born = t; this.t0 = t + ts; for (const c of live) { this.x[c] = this.y[c] = this.lp[c] = v[c][i]; } } continue; }
      const h = t - this.tPrev;
      for (let j = 0; j < N; j++) {
        const c = live[j], u0 = this.x[c], u1 = v[c][i], sl = ((u1 - u0) / h) * tau[c];
        y0[c] = this.y[c];
        this.y[c] = u1 - sl + (this.y[c] - u0 + sl) * Math.exp(-h / tau[c]);
        this.x[c] = u1;
      }
      let next = this.t0 + this.count * ts;
      const due = Math.floor((t - next) / ts) + 1;
      if (due > MEM) { this.count += due - MEM; next = this.t0 + this.count * ts; }
      while (next <= t) {
        const f = (next - this.tPrev) / h, m = this.count % MEM;
        for (let j = 0; j < N; j++) { const c = live[j]; this.mem[c][m] = y0[c] + (this.y[c] - y0[c]) * f - (this.ac[c] ? this.lp[c] : 0); }
        next = this.t0 + ++this.count * ts;
      }
      // AC coupling: blocking capacitor charges to the average level
      const age = Math.min(tl, t - this.born + h);
      for (let j = 0; j < N; j++) { const c = live[j]; if (this.ac[c]) this.lp[c] += ((this.y[c] + y0[c]) / 2 - this.lp[c]) * (1 - Math.exp(-h / age)); }
      this.tPrev = t;
    }
    this.read = r.count;
  }

  /** newest trigger that leaves a full screen of data around it */
  private findTrigger(s: ScopeState, pre: number, post: number): number | null {
    const src = s.trig.src, ch = s.ch[src], m = this.mem[src], first = Math.max(0, this.count - MEM);
    const L = s.trig.level / ch.probe, h = (0.15 * ch.vdiv) / ch.probe, up = s.trig.slope === 'rise' !== ch.invert;
    const g = (i: number) => (up ? m[i % MEM] - L : L - m[i % MEM]);
    const lo = first + Math.max(1, Math.ceil(pre));
    let i = Math.min(this.count - 1, Math.floor(this.count - post - 1));
    while (i >= lo) {
      if (!(g(i) >= 0 && g(i - 1) < 0)) { i--; continue; }
      let j = i - 1;
      while (j > first && g(j) < 0 && g(j) > -h) j--;
      if (g(j) <= -h) return i - 1 + -g(i - 1) / (g(i) - g(i - 1));
      i = j;
    }
    return null;
  }

  private volts(cap: Capture, c: number, s: ScopeState, real: boolean, from: number, n: number): { v: Float32Array; clip: boolean } {
    const ch = s.ch[c], out = new Float32Array(n), m = cap.mem[c], first = Math.max(0, cap.count - MEM);
    const g = ((ch.invert ? -1 : 1) * ch.probe * (real ? CAL.scopeGain[c] : 1)) / ch.vdiv, off = ch.pos + (real ? CAL.scopeOffset[c] : 0);
    const noise = real ? 0.05 + (2e-4 * ch.probe) / ch.vdiv : 0;
    let clip = false;
    for (let i = 0; i < n; i++) {
      const k = from + i;
      if (k < first || k >= cap.count) { out[i] = NaN; continue; }
      const x = (ch.coupling === 'GND' ? 0 : m[k % MEM]) * g + off + (noise ? noise * gauss(k * 4 + c) : 0);
      let code = Math.round(x * CODES);
      if (code > 127) { code = 127; clip = true; } else if (code < -128) { code = -128; clip = true; }
      out[i] = code / CODES;
    }
    return { v: out, clip };
  }

  frame(s: ScopeState, real: boolean): ScopeFrame {
    const N = Math.round((HDIV * s.sdiv) / this.ts), pre = N / 2 - s.hpos / this.ts, post = N / 2 + s.hpos / this.ts;
    const roll = s.run === 'run' && s.sdiv >= 0.1 && s.trig.mode === 'auto';
    let status: ScopeFrame['status'], done = false;
    if (s.run === 'stop') {
      status = 'Stop';
      if (!this.held) this.held = this.snap(null, true);
    } else {
      const tr = roll ? null : this.findTrigger(s, pre, post);
      if (tr !== null) {
        this.held = this.snap(tr, s.run === 'single'); status = "Trig'd";
        if (s.run === 'single') { done = true; status = 'Stop'; }
      } else if (roll) { this.held = this.snap(null, false); status = 'Roll'; }
      else if (this.force) { this.held = this.snap(null, true); status = s.run === 'single' ? 'Stop' : 'Ready'; done = s.run === 'single'; }
      else if (s.run === 'single' || s.trig.mode === 'normal') status = 'Ready';
      else { this.held = this.snap(null, false); status = 'Auto'; }
    }
    this.force = false;
    const out: ScopeFrame = { status, rate: 1 / this.ts, tr: [null, null, null, null], zoom: s.zoom > 1 ? [null, null, null, null] : null, math: null, meas: [null, null, null, null], trig: null, done };
    const cap = this.held;
    if (!cap) return out;
    // sample index at the screen centre
    const mid = cap.trig !== null ? cap.trig + s.hpos / cap.ts : cap.count - (HDIV / 2) * (s.sdiv / cap.ts);
    const span = (HDIV * s.sdiv) / cap.ts;
    if (cap.trig !== null) out.trig = -s.hpos / s.sdiv;
    const a = Math.floor(mid - span / 2) - 2, n = Math.ceil(span) + 5;
    const recs: ({ v: Float32Array; clip: boolean } | null)[] = [null, null, null, null];
    const cross: (number[] | null)[] = [null, null, null, null];
    for (let c = 0; c < 4; c++) {
      if (!s.ch[c].on && !(s.math.on && (s.math.a === c || s.math.b === c))) continue;
      const rec = (recs[c] = this.volts(cap, c, s, real, a, n));
      if (!s.ch[c].on) continue;
      let t = draw(rec.v, mid - span / 2 - a, span);
      if (s.acq === 'average' && status === "Trig'd") {
        const o = this.avg[c];
        if (o) for (let i = 0; i < COLS; i++) { o.lo[i] += (t.lo[i] - o.lo[i]) / 8 || 0; o.hi[i] += (t.hi[i] - o.hi[i]) / 8 || 0; } else this.avg[c] = t;
        t = { lo: this.avg[c]!.lo.slice(), hi: this.avg[c]!.hi.slice() };
      } else this.avg[c] = null;
      out.tr[c] = t;
      if (out.zoom) out.zoom[c] = draw(rec.v, mid - span / 2 / s.zoom - a, span / s.zoom);
      // measurements use the samples on screen, converted back to volts
      const ok = rec.v.filter((x) => x === x);
      if (ok.length < 16) continue;
      const vd = s.ch[c].vdiv, pos = s.ch[c].pos;
      for (let i = 0; i < ok.length; i++) ok[i] = (ok[i] - pos) * vd;
      const { cross: cr, ...m } = measure(ok, cap.ts, vd, rec.clip);
      out.meas[c] = m; cross[c] = cr;
    }
    const ref = cross.findIndex((x) => x && x.length > 1);
    for (let c = 0; c < 4; c++) {
      const m = out.meas[c], r = c === ref ? cross.findIndex((x, i) => i !== c && x && x.length > 1) : ref;
      if (!m || !cross[c]?.length || r < 0) continue;
      const p = out.meas[r]!.period / cap.ts;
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
  private snap(trig: number | null, copy: boolean): Capture {
    return { ts: this.ts, count: this.count, tEnd: this.t0 + this.count * this.ts, mem: copy ? this.mem.map((m) => m.slice()) : this.mem, trig, free: trig === null };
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
  n.trig = { src: t, slope: 'rise', mode: 'auto', level: +(((sig[t]!.max + sig[t]!.min) / 2) * n.ch[t].probe).toPrecision(3) };
  return n;
}
