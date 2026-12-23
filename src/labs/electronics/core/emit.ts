// Deck writer shared by all component models. Produces ngspice/XSPICE text plus the lists the
// worker needs: resistances that may change without rebuilding, stateful devices, and monitors.

export interface SrcSpec { on: boolean; kind: 0 | 1 | 2 | 3 | 4; offset: number; amp: number; freq: number; phase: number; duty: number; rise: number; /** constant-current limit, A */ lim?: number }
export const dc = (v: number): SrcSpec => ({ on: true, kind: 0, offset: v, amp: 0, freq: 0, phase: 0, duty: 0.5, rise: 0 });

export interface Monitor { key: string; a: string; b: string; thr: number; hyst: number }
export interface Deck {
  /** @r:name@ = changeable resistance, @c:name@ = initial condition, @s:/@z: = flip-flop preset / clear constant */
  text: string;
  params: Record<string, number>;
  sources: Record<number, SrcSpec>;
  monitors: Monitor[];
  /** comparator inputs whose threshold crossings set the timing */
  cross: [a: string, b: string, thr: number][];
  /** full-rate waveforms, at most 8: scope channels 0-3, speaker 4-5 */
  probes: (string | null)[];
  caps: { name: string; a: string; b: string; /** internal lag, not part of the user's circuit */ aux?: boolean; /** voltage at the very first start */ ic0?: number }[];
  inds: string[];
  ffs: string[];
  /** highest frequency of a connected source, Hz (0 = nothing varies) */
  fmax: number;
  /** lowest frequency of a connected periodic source, Hz */
  fmin: number;
  /** group -> node */
  nets: Record<string, string>;
  hasDigital: boolean;
  /** logic inputs left open, and pins that drive a node: used for warnings only */
  floating: { part: string; pin: number }[];
  outs: { part: string; pin: number; node: string }[];
}

export class Emit {
  lines: string[] = [];
  params: Record<string, number> = {};
  sources: Record<number, SrcSpec> = {};
  monitors: Monitor[] = [];
  cross: Deck['cross'] = [];
  caps: Deck['caps'] = [];
  inds: string[] = [];
  ffs: string[] = [];
  models = new Map<string, string>();
  digital = false;
  floating: Deck['floating'] = [];
  outs: Deck['outs'] = [];
  constructor(public realistic: boolean) {}

  raw(l: string) { this.lines.push(l); }
  /** resistance that may be changed live */
  Rv(name: string, a: string, b: string, ohm: number) {
    this.lines.push(`r_${name} ${a} ${b} @r:${name}@`);
    this.params[name] = Math.min(1e12, Math.max(1e-3, ohm));
  }
  R(name: string, a: string, b: string, ohm: number) { this.lines.push(`r_${name} ${a} ${b} ${num(ohm)}`); }
  C(name: string, a: string, b: string, f: number) {
    this.lines.push(`c_${name} ${a} ${b} ${num(f)} ic=@c:${name}@`);
    this.caps.push({ name, a, b });
  }
  /** supply-good factor 0..1 of a chip. The 100 ns lag removes an algebraic loop between supply and output stage. */
  power(id: string, vcc: string, gnd: string, min: number) {
    this.lines.push(`bpw_${id} 0 pw_${id} i=0.5*(1+tanh(4*(v(${vcc})-v(${gnd})-${min})))`, `r_pw_${id} pw_${id} 0 1`, `c_pw_${id} pw_${id} 0 100n ic=@c:pw_${id}@`);
    this.caps.push({ name: `pw_${id}`, a: `pw_${id}`, b: '0', aux: true });
    this.Caux(`${id}vc`, vcc, gnd, 2e-9);
  }
  /** small capacitance every real supply or pin has; it does not force finer time steps */
  Caux(name: string, a: string, b: string, f: number, ic0 = 0) {
    if (a === b) return;
    this.lines.push(`c_${name} ${a} ${b} ${num(f)} ic=@c:${name}@`);
    this.caps.push({ name, a, b, aux: true, ic0 });
  }
  L(name: string, a: string, b: string, h: number) {
    this.lines.push(`l_${name} ${a} ${b} ${num(h)} ic=@c:l_${name}@`);
    this.inds.push(name);
  }
  model(name: string, def: string) { this.models.set(name, def); return name; }
  src(id: number, a: string, b: string, spec: SrcSpec) {
    this.lines.push(`vx${id} ${a} ${b} external`);
    this.sources[id] = spec;
  }
  mon(key: string, a: string, b: string, thr = 0, hyst = 0) { this.monitors.push({ key, a, b, thr, hyst }); }
}

export const num = (x: number) => (Number.isFinite(x) ? x.toExponential(6) : '0');

// ---------------------------------------------------------------- 74LS family
// Interface levels follow typical 74LS data-sheet curves; the exact shape is an Approximation:
//   input:  1.3 V threshold, sources about 0.2 mA when pulled low, floats at 1.6 V and reads HIGH
//   output: VOH = VCC - 1.5 V behind 110 ohm, VOL = 0.15 V behind 22 ohm
export class LsChip {
  private inputs: [string, string][] = [];
  private outs: { d: string; pin: number; oc: boolean }[] = [];
  private n = 0;
  constructor(
    private e: Emit, readonly id: string, private node: (pin: number) => string,
    /** false when nothing else is on the pin's row */
    private used: (pin: number) => boolean, private vcc: number, private gnd: number, icc: number,
  ) {
    e.digital = true;
    const V = node(vcc), G = node(gnd);
    e.power(id, V, G, 3.6);
    e.R(`icc_${id}`, V, G, 5 / icc);
    e.mon(`${id}.vcc`, V, G);
    e.model('adcls', 'adc_bridge(in_low=1.2 in_high=1.4 rise_delay=1n fall_delay=1n)');
    e.model('dacls', 'dac_bridge(out_low=0 out_high=1 out_undef=0.5 t_rise=4n t_fall=4n)');
  }
  /** digital node of an input pin */
  in(pin: number): string {
    const d = `d_${this.id}_${pin}`;
    if (!this.used(pin)) { // floating LS input reads HIGH
      if (!this.e.floating.some((f) => f.part === this.id && f.pin === pin)) this.e.floating.push({ part: this.id, pin });
      return 'done';
    }
    if (!this.inputs.some(([, x]) => x === d)) {
      this.inputs.push([this.node(pin), d]);
      const V = this.node(this.vcc), G = this.node(this.gnd), I = this.node(pin);
      this.e.raw(`bi_${this.id}_${pin} ${V} ${I} i=v(pw_${this.id})*max(0,1.6-v(${I})+v(${G}))/7k`);
    }
    return d;
  }
  wire() { return `d_${this.id}_w${this.n++}`; }
  gate(kind: 'and' | 'nand' | 'or' | 'nor' | 'xor' | 'inverter' | 'buffer', ins: string[], out = this.wire(), delay = 10): string {
    const m = this.e.model(`g_${kind}_${delay}`, `d_${kind}(rise_delay=${delay}n fall_delay=${delay}n input_load=0.1p)`);
    this.e.raw(`a_${this.id}_g${this.n++} ${kind === 'inverter' || kind === 'buffer' ? ins[0] : `[${ins.join(' ')}]`} ${out} ${m}`);
    return out;
  }
  /** truth table: f receives input bits (0/1) in the order of `ins` and returns output bits */
  lut(ins: string[], outs: number, f: (b: number[]) => number[], delay = 15): string[] {
    const N = ins.length, table: string[] = Array(outs).fill('');
    for (let i = 0; i < 1 << N; i++) {
      const o = f(ins.map((_, k) => (i >> k) & 1)); // XSPICE: first input is the least significant bit
      for (let k = 0; k < outs; k++) table[k] += o[k] ? '1' : '0';
    }
    return table.map((tbl) => {
      const out = this.wire(), id = this.n++;
      this.e.raw(`a_${this.id}_l${id} [${ins.join(' ')}] ${out} lut_${this.id}_${id}`);
      this.e.raw(`.model lut_${this.id}_${id} d_lut(rise_delay=${delay}n fall_delay=${delay}n input_load=0.1p table_values="${tbl}")`);
      return out;
    });
  }
  /** positive-edge D flip-flop with active-low preset / clear. Keeps its state across circuit rebuilds. */
  dff(name: string, d: string, clk: string, preN: string, clrN: string, delay = 20): [string, string] {
    const key = `${this.id}_${name}`, e = this.e;
    e.ffs.push(key);
    const ws = this.gate('and', ['dwarm', `@s:${key}@`], undefined, 1), wr = this.gate('and', ['dwarm', `@z:${key}@`], undefined, 1);
    const set = preN === 'done' ? ws : this.gate('or', [this.gate('inverter', [preN], undefined, 2), ws], undefined, 2);
    const rst = clrN === 'done' ? wr : this.gate('or', [this.gate('inverter', [clrN], undefined, 2), wr], undefined, 2);
    const m = e.model(`dff_${delay}`, `d_dff(clk_delay=${delay}n set_delay=${delay}n reset_delay=${delay}n ic=0 rise_delay=1n fall_delay=1n)`);
    e.raw(`a_${key} ${d} ${clk} ${set} ${rst} q_${key} qn_${key} ${m}`);
    return [`q_${key}`, `qn_${key}`];
  }
  out(pin: number, d: string, openCollector = false) {
    if (!this.used(pin)) return;
    this.outs.push({ d, pin, oc: openCollector });
    if (!openCollector) this.e.outs.push({ part: this.id, pin, node: this.node(pin) });
  }
  finish() {
    const { e, id } = this, V = this.node(this.vcc), G = this.node(this.gnd);
    for (const [n] of this.inputs) e.cross.push([n, G, 1.3]);
    if (this.inputs.length) e.raw(`aadc_${id} [${this.inputs.map(([n]) => `%vd(${n} ${G})`).join(' ')}] [${this.inputs.map(([, d]) => d).join(' ')}] adcls`);
    if (this.outs.length) e.raw(`adac_${id} [${this.outs.map((o) => o.d).join(' ')}] [${this.outs.map((o) => `c_${id}_${o.pin}`).join(' ')}] dacls`);
    for (const { pin, oc } of this.outs) {
      const O = this.node(pin), c = `v(c_${id}_${pin})`, pw = `v(pw_${id})`;
      // 100 k inside the chip keeps an unloaded HIGH output off the corner of max(): without it Newton
      // jumps between "no slope" and "110 ohm" and needs a dozen iterations per time step
      if (!oc) e.R(`ol_${id}_${pin}`, O, G, 1e5);
      if (!oc) e.raw(`boh_${id}_${pin} ${V} ${O} i=${pw}*${c}*max(0,v(${V})-1.5-v(${O}))/110`);
      e.raw(`bol_${id}_${pin} ${O} ${G} i=${pw}*(1-${c})*max(0,v(${O})-v(${G})-0.15)/22`);
    }
  }
}
