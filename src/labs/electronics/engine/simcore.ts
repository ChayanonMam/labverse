// Drives the ngspice/XSPICE WebAssembly engine. Runs in a Web Worker in the app and in Node in tests.
// All electrical values the app shows come from here; nothing is substituted when the solver fails.
import type { Deck, SrcSpec } from '../core/emit';
import type { Stat } from '../core/parts';
import { NOISE, SRC } from '../core/netlist';

const MON_FIELDS = 11;
/** sources that run from one clock: the two outputs of the generator, and the TTL output of the trainer with its wave */
const MATE: Record<number, number> = { [SRC.g1]: SRC.g2, [SRC.g2]: SRC.g1, [SRC.fg]: SRC.ttl, [SRC.ttl]: SRC.fg };
const cycle = (x: number) => x - Math.floor(x), whole = (x: number) => Math.abs(x - Math.round(x)) < 1e-9;
/** Phase of `s` when its mate `m` stands at `at`, so that the phase set on each is the phase between them. Null when neither frequency is a multiple of the other. */
export function locked(s: SrcSpec, m: SrcSpec | undefined, at: number): number | null {
  if (!m || !(s.freq > 0) || !(m.freq > 0) || s.kind === NOISE || m.kind === NOISE) return null; const r = s.freq / m.freq; if (!whole(r) && !whole(1 / r)) return null; return cycle(r * cycle(at - m.phase) + s.phase);
}
// rshunt is in kilo-ohms (see native/ngspice/build.mjs): 1e9 means 1e12 ohm
const FLAVORS = [
  '.options rshunt=1e9 itl4=60 trtol=2',
  '.options rshunt=1e8 itl4=200 trtol=4 method=gear reltol=0.004 gmin=1e-10',
];

export class SimError extends Error {}

export class SimCore {
  private deck: Deck | null = null;
  private started = false;
  private flavor = 0;
  /** lab time at which the present ngspice run began */
  private base = 0;
  private carryCap = new Map<string, number>();
  private carryFf = new Map<string, number>();
  private maxStep = 0;
  error: string | null = null;
  /** number of circuit rebuilds, for diagnostics */
  builds = 0;
  random: () => number = Math.random;
  realistic = false;

  private constructor(readonly M: any) {}

  static async create(factory: (o?: object) => Promise<any>, opts: object = {}): Promise<SimCore> {
    const M = await factory({ print() {}, printErr() {}, ...opts });
    const s = new SimCore(M);
    if (M._lab_init() !== 0) throw new SimError('ngspice initialisation failed');
    return s;
  }

  private str(fn: string, s: string, ...rest: number[]): number {
    const p = this.M.stringToNewUTF8(s);
    try { return this.M[fn](p, ...rest); } finally { this.M._free(p); }
  }
  cmd(c: string) { return this.str('_lab_cmd', c); }
  takeLog(): string { const l = this.M.UTF8ToString(this.M._lab_log()); this.M._lab_log_clear(); return l; }
  /** instantaneous node voltage or branch current; NaN when the node does not exist */
  value(node: string): number { return node === '0' ? 0 : this.M._lab_value(this.str('_lab_node', node)); }
  digital(node: string): number { return this.str('_lab_digital', node); }
  get time() { return this.base + (this.started ? this.M._lab_time() : 0); }
  get steps(): number { return this.M._lab_steps(); }
  get loaded() { return !!this.deck && !this.error; }

  private source(id: number, s: SrcSpec, keepPhase: boolean) {
    this.M._lab_src(id, s.on ? 1 : 0, s.kind, s.offset, s.amp, s.freq, s.phase, s.duty, s.rise, keepPhase ? 1 : 0);
  }

  /** Remember charge, flux and flip-flop states so moving a wire does not reset the bench. */
  private saveState() {
    if (!this.deck || !this.started) return;
    for (const c of this.deck.caps) { const v = this.value(c.a) - this.value(c.b); if (Number.isFinite(v)) this.carryCap.set(c.name, v); }
    for (const l of this.deck.inds) { const i = this.value(`l_${l}#branch`); if (Number.isFinite(i)) this.carryCap.set(`l_${l}`, i); }
    const st = this.stats(false);
    for (const f of this.deck.ffs) {
      const vcc = Object.entries(st).find(([k]) => k.endsWith('.vcc') && f.startsWith(k.slice(0, -4)))?.[1].last ?? 5;
      const q = this.digital(`q_${f}`);
      if (vcc > 3 && (q === 0 || q === 1)) this.carryFf.set(f, q); else this.carryFf.delete(f);
    }
  }
  forgetState() { this.carryCap.clear(); this.carryFf.clear(); }

  private render(d: Deck, tail: string): string {
    const params = d.params, ic0 = new Map(d.caps.map((c) => [c.name, c.ic0 ?? 0]));
    return `${d.text
      .replace(/@r:([^@]+)@/g, (_, n) => params[n].toExponential(6))
      .replace(/@c:([^@]+)@/g, (_, n) => (this.carryCap.get(n) ?? ic0.get(n) ?? 0).toExponential(9))
      .replace(/@([sz]):([^@]+)@/g, (_, k, n) => {
        let q = this.carryFf.get(n);
        // power-up state of a real flip-flop is unpredictable; Ideal mode starts at 0
        if (q === undefined) { q = this.realistic && this.random() < 0.5 && !d.text.includes(`dff555_${n}`) ? 1 : 0; this.carryFf.set(n, q); }
        return (k === 's') === (q === 1) ? 'done' : 'dzero';
      })}\n${tail}\n.end`;
  }

  /** Apply a new bench description. Returns 'same', 'params' (changed live) or 'rebuilt'. */
  setDeck(d: Deck, maxStep: number): 'same' | 'params' | 'rebuilt' {
    const old = this.deck;
    if (old && this.started && !this.error && old.text === d.text) {
      let changed = false;
      for (const [k, v] of Object.entries(d.params)) if (old.params[k] !== v) { this.cmd(`alter r_${k} = ${v.toExponential(6)}`); changed = true; }
      for (const [k, s] of Object.entries(d.sources)) {
        if (+k === SRC.warm || JSON.stringify(old.sources[+k]) === JSON.stringify(s)) continue;
        // follows its mate, unless that one is about to change itself and will follow this one
        const m = MATE[+k], ms = d.sources[m], ph = ms && (m < +k || JSON.stringify(old.sources[m]) === JSON.stringify(ms)) ? locked(s, ms, this.M._lab_src_phase(m)) : null;
        if (ph !== null) this.source(+k, { ...s, phase: ph }, false); else this.source(+k, s, old.sources[+k].phase === s.phase); changed = true;
      }
      d.monitors.forEach((m, i) => { const o = old.monitors[i]; if (o && (o.thr !== m.thr || o.hyst !== m.hyst)) this.M._lab_mon_thr(i, m.thr, m.hyst); });
      this.deck = d;
      this.setMaxStep(maxStep);
      if (changed) this.M._lab_touch(Math.min(maxStep * 1e-3, 1e-7));
      return changed ? 'params' : 'same';
    }
    this.saveState();
    const phases = new Map<number, number>();
    if (old && this.started) {
      const same = (k: number) => { const a = old.sources[k], b = d.sources[k]; return !!a && a.phase === b.phase && a.freq === b.freq; };
      for (const k of Object.keys(old.sources)) phases.set(+k, this.M._lab_src_phase(+k));
      for (const k of Object.keys(d.sources).map(Number)) if (!same(k)) {
        if (old.sources[k] && old.sources[k].phase !== d.sources[k].phase) phases.delete(k);
        const m = MATE[k], ms = d.sources[m], ph = ms && (m < k || same(m)) ? locked(d.sources[k], ms, phases.get(m) ?? ms.phase) : null; if (ph !== null) phases.set(k, ph);
      }
    }
    this.base = this.time;
    this.deck = d;
    this.maxStep = maxStep;
    this.flavor = 0;
    this.error = null;
    this.build(phases);
    return 'rebuilt';
  }

  private build(phases = new Map<number, number>()) {
    const d = this.deck!;
    this.started = false;
    this.builds++;
    this.M._lab_unload();
    this.takeLog();
    this.M._lab_src_reset();
    const bad = this.str('_lab_load', this.render(d, `.save none\n${FLAVORS[this.flavor]}\n.tran 1u 1e7 0 ${this.maxStep.toExponential(3)} uic`));
    if (bad || this.M._lab_failed()) return this.fail('วงจรนี้แปลงเป็น netlist ให้ ngspice ไม่สำเร็จ');
    this.M._lab_src_reset();
    for (const [k, s] of Object.entries(d.sources)) {
      const ph = phases.get(+k);
      this.source(+k, ph !== undefined && s.freq > 0 ? { ...s, phase: ph } : s, false);
    }
    // first instant: flip-flops are held at their remembered state before clocks are looked at
    if (d.hasDigital) this.M._lab_src(SRC.warm, 1, 0, 5, 0, 0, 0, 0.5, 0, 0);
    if (this.M._lab_run(1, 0, 1e6) !== 0) return this.retry();
    this.started = true;
    for (const [k, s] of Object.entries(d.sources)) if (s.lim) this.M._lab_src_limit(+k, s.lim, this.str('_lab_node', `vx${k}#branch`));
    for (const p of d.probes) p ? this.str('_lab_add_probe', p) : this.str('_lab_add_probe', '#none');
    const nd = (n: string) => (n === '0' ? 0 : this.str('_lab_node', n));
    for (const [a, b, thr] of d.cross) this.M._lab_add_cross(nd(a), nd(b), thr);
    for (const m of d.monitors) this.M._lab_add_monitor(m.a === '0' ? 0 : this.str('_lab_node', m.a), m.b === '0' ? 0 : this.str('_lab_node', m.b), m.thr, m.hyst);
    if (d.hasDigital) {
      if (this.M._lab_run(0, 1e-6, 1e6) !== 0) return this.retry();
      this.M._lab_src(SRC.warm, 1, 0, 0, 0, 0, 0, 0.5, 0, 0);
      this.M._lab_touch(1e-9);
      if (this.M._lab_run(0, 1.2e-6, 1e6) !== 0) return this.retry();
    }
    this.clearStats();
  }
  private retry() {
    if (this.flavor + 1 < FLAVORS.length) { this.flavor++; this.build(); } else this.fail('ngspice หาคำตอบของวงจรนี้ไม่ได้ (ไม่ลู่เข้า)');
  }
  private fail(why: string) {
    const log = this.takeLog().split('\n').filter((l) => /rror|singular|too small|Trouble|unknown|no such/i.test(l)).slice(-4).join(' · ');
    this.error = log ? `${why}: ${log.replaceAll('stderr ', '')}` : why;
    this.started = false;
  }

  setMaxStep(dt: number) { if (dt !== this.maxStep) { this.maxStep = dt; if (this.started) this.M._lab_maxstep(dt); } }

  /** Advance laboratory time. Stops early when the wall-clock budget is used up. */
  advance(until: number, budgetMs = Infinity): boolean {
    if (!this.started || this.error) return false;
    const t0 = performance.now();
    const chunk = this.maxStep * 400;
    let t: number = this.M._lab_time();
    const end = until - this.base;
    while (t < end) {
      const next = Math.min(end, t + chunk);
      if (this.M._lab_run(0, next, 150) === 1) {
        this.saveState();
        this.base = this.time;
        if (this.flavor + 1 < FLAVORS.length) { this.flavor++; this.build(); if (this.error) return false; return true; }
        this.fail('ngspice หาคำตอบของวงจรนี้ไม่ได้ (ไม่ลู่เข้า)');
        return false;
      }
      t = this.M._lab_time();
      if (performance.now() - t0 > budgetMs) break;
    }
    return true;
  }

  clearStats() { const n = this.deck?.monitors.length ?? 0; for (let i = 0; i < n; i++) this.M._lab_mon_clear(i); }
  statsTime(): number { return this.deck?.monitors.length ? this.M.HEAPF64[this.M._lab_mon_out() >> 3] : 0; }
  /** Time-weighted statistics of every monitored node pair since the last clear. */
  stats(clear = true): Record<string, Stat> {
    const out: Record<string, Stat> = {};
    if (!this.deck || !this.started) return out;
    const p = this.M._lab_mon_out() >> 3, H: Float64Array = this.M.HEAPF64;
    this.deck.monitors.forEach((m, i) => {
      const o = p + i * MON_FIELDS, T = H[o];
      if (!(T > 0)) return;
      const edges = H[o + 7];
      out[m.key] = {
        T, mean: H[o + 1] / T, rms: Math.sqrt(H[o + 2] / T), abs: H[o + 3] / T, min: H[o + 4], max: H[o + 5], duty: H[o + 6] / T,
        edges, freq: edges > 1 ? (edges - 1) / (H[o + 9] - H[o + 8]) : 0, last: H[o + 10],
        t0: this.base + H[o + 8], t1: this.base + H[o + 9],
      };
    });
    if (clear) this.clearStats();
    return out;
  }

  // --- waveform ring
  get ringCount(): number { return this.M._lab_ring_count(); }
  ring() {
    const size: number = this.M._lab_ring_size();
    const t = new Float64Array(this.M.HEAPF64.buffer, this.M._lab_ring_time(), size);
    const v = (ch: number) => new Float32Array(this.M.HEAPF32.buffer, this.M._lab_ring_values() + ch * size * 4, size);
    return { size, mask: size - 1, count: this.ringCount, t, v, base: this.base };
  }

  // --- one-shot analyses on a separate instance
  private vec(name: string): { re: Float64Array; im: Float64Array } | null {
    const pp = this.M._malloc(8);
    const n = this.str('_lab_vec', name, pp, pp + 4);
    const u = this.M.HEAPF64;
    if (n < 0) { this.M._free(pp); return null; }
    const h32 = new Uint32Array(u.buffer, pp, 2);
    const re = u.slice(h32[0] >> 3, (h32[0] >> 3) + n), im = u.slice(h32[1] >> 3, (h32[1] >> 3) + n);
    this.M._free(pp);
    return { re, im };
  }
  /** Small-signal frequency response: complex node voltages for a 1 V AC source. */
  ac(d: Deck, nodes: string[], f0: number, f1: number, ptsPerDecade = 20) {
    this.M._lab_unload(); this.takeLog(); this.M._lab_src_reset();
    if (this.str('_lab_load', this.render(d, `${FLAVORS[0]}\n.ac dec ${ptsPerDecade} ${f0} ${f1}`)) || this.M._lab_failed()) throw new SimError(this.takeLog());
    for (const [k, s] of Object.entries(d.sources)) this.source(+k, { ...s, on: true, kind: 0 }, false);
    if (this.cmd('run') || this.M._lab_failed()) throw new SimError(this.takeLog());
    const f = this.vec('frequency');
    if (!f) throw new SimError('no AC result');
    return { f: Array.from(f.re), v: nodes.map((n) => { const x = n === '0' ? null : this.vec(n); return x ? Array.from(x.re, (re, i) => [re, x.im[i]] as [number, number]) : null; }) };
  }
  /** DC operating point */
  op(d: Deck, nodes: string[]): number[] {
    this.M._lab_unload(); this.takeLog(); this.M._lab_src_reset();
    if (this.str('_lab_load', this.render(d, `${FLAVORS[0]}\n.op`)) || this.M._lab_failed()) throw new SimError(this.takeLog());
    for (const [k, s] of Object.entries(d.sources)) this.source(+k, { ...s, kind: 0 }, false);
    if (this.cmd('run') || this.M._lab_failed()) throw new SimError(this.takeLog());
    return nodes.map((n) => (n === '0' ? 0 : this.vec(n)?.re[0] ?? NaN));
  }
}

/** Integration step ceiling. Fast sources need about 50 points per period; otherwise ngspice's own error control decides. */
export function pickMaxStep(d: Deck, scopeWindow: number | null): number {
  let dt = 2e-3;
  if (scopeWindow && (d.caps.some((c) => !c.aux) || d.inds.length || d.fmax)) dt = Math.min(dt, Math.max(scopeWindow / 150, 2e-5));
  if (d.fmax) dt = Math.min(dt, 1 / (d.fmax * 50));
  return dt;
}
