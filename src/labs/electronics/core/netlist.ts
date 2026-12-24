// Bench state -> electrical nodes -> ngspice deck.
import { type Bench, type Cable, type GenChannel, type PointId, mated } from './types';
import { type Deck, Emit, type SrcSpec, dc } from './emit';
import { PARTS } from './parts';
import { TERMINALS, connOf, contact, gripped, groupOf, leadOf, leadPoint, shellOf, wireOf, wirePoint } from './points';
import { RANGE, batteryV, meterResistance } from './meterRanges';

export class Nets {
  private parent = new Map<string, string>();
  /** number of plugs and leads on each conductor */
  readonly degree = new Map<string, number>();
  find(g: string): string {
    let p = this.parent.get(g);
    if (p === undefined) { this.parent.set(g, g); return g; }
    while (p !== this.parent.get(p)) p = this.parent.get(p)!;
    this.parent.set(g, p);
    return p;
  }
  union(a: string, b: string) {
    const x = this.find(a), y = this.find(b);
    if (x === y) return;
    if (x === 'earth' || (x < y && y !== 'earth')) this.parent.set(y, x); else this.parent.set(x, y);
  }
  touch(g: string) { this.degree.set(g, (this.degree.get(g) ?? 0) + 1); }
}

/** Conductors of a cable as pairs of electrical groups, probes excluded (they contain resistors). */
export function cableLinks(c: Cable, held: Set<PointId> = new Set()): [string, string][] {
  const a = contact(c, 0, held), b = contact(c, 1, held), g = contact(c, 2, held);
  const out: [string, string][] = [];
  if (c.broken) return out;
  if (c.kind === 'probe' || c.kind === 'bncclip') {
    if (a && g) out.push([shellOf(a), groupOf(g)]);
    if (c.kind === 'bncclip' && a && b) out.push([groupOf(a), groupOf(b)]);
  } else if (a && b) {
    out.push([groupOf(a), groupOf(b)]);
    if (c.kind === 'bnc') out.push([shellOf(a), shellOf(b)]);
  }
  return out;
}

export function buildNets(b: Bench): Nets {
  const n = new Nets(), held = gripped(b);
  n.find('earth');
  for (const c of b.cables) {
    c.ends.forEach((e, i) => {
      const me = wirePoint(c.id, i); if (!e.at && held.has(me)) n.touch(me); if (!mated(e)) return;
      n.touch(groupOf(e.at));
      if (connOf(c, i) === 'bnc') n.touch(shellOf(e.at));
      const l = leadOf(e.at), h = l && b.parts.find((p) => p.id === l.part)?.pins[l.pin]; if (h) n.union(e.at, groupOf(h)); // a clip on a leg is on the row the leg stands in
      const w = wireOf(e.at), o = w && b.cables.find((x) => x.id === w.cable)?.ends[w.end]; if (mated(o ?? undefined)) n.union(e.at, groupOf(o!.at!)); // and one on a connector is on whatever that connector is on
    });
    if (!b.sim.realistic) for (const [x, y] of cableLinks(c, held)) n.union(x, y);
  }
  for (const p of b.parts) for (const h of p.pins) if (h) n.touch(groupOf(h));
  // ideal conductors: merge. Realistic conductors are resistors, added by buildDeck.
  const byRoot = new Map<string, number>();
  for (const [g, d] of n.degree) byRoot.set(n.find(g), (byRoot.get(n.find(g)) ?? 0) + d);
  for (const [r, d] of byRoot) n.degree.set(r, d);
  return n;
}

export const SINE = 1, SQUARE = 2, TRI = 3, NOISE = 4;
export function genSource(c: GenChannel): SrcSpec {
  const k = c.load === '50' ? 2 : 1; // the display shows volts into the configured load
  const base = { on: true, offset: c.offset * k, amp: (c.amp / 2) * k, freq: c.freq, phase: c.phase / 360, duty: 0.5, rise: 8e-9 };
  switch (c.wave) {
    case 'sine': return { ...base, kind: SINE };
    case 'square': case 'pulse': return { ...base, kind: SQUARE, duty: Math.min(0.99, Math.max(0.01, c.duty / 100)) };
    case 'ramp': return { ...base, kind: TRI, duty: Math.min(0.999, Math.max(0.001, c.symmetry / 100)) };
    case 'noise': return { ...base, kind: NOISE, freq: 1e5, phase: 0 };
  }
}

export const SRC = { p5: 0, n5: 1, pv: 2, nv: 3, fg: 4, ttl: 5, sw0: 6, pa: 22, pan: 23, pb: 24, pbn: 25, g1: 30, g2: 31, cal: 32, bat: 33, warm: 34 } as const;
export const SUPPLY_LIMIT = 1.0, SUPPLY_R = 0.05;

export function buildDeck(b: Bench, opts: { ac?: boolean } = {}): Deck {
  const real = b.sim.realistic, held = gripped(b);
  const nets = buildNets(b), e = new Emit(real);
  const names = new Map<string, string>([[nets.find('earth'), '0']]);
  const groups: Record<string, string> = { earth: '0' };
  const node = (g: string) => {
    const r = nets.find(g);
    let n = names.get(r);
    if (!n) { n = `n${names.size}`; names.set(r, n); }
    groups[g] = n;
    return n;
  };
  const at = (p: PointId) => node(groupOf(p));
  const used = (g: string) => nets.degree.has(g) || (nets.degree.get(nets.find(g)) ?? 0) > 0;
  // stable order: the deck text must not depend on insertion history of unrelated parts
  for (const g of [...nets.degree.keys()].sort()) node(g);

  // --- wires
  if (real) for (const c of b.cables) cableLinks(c, held).forEach(([x, y], i) => { if (x !== y) e.R(`w_${c.id}_${i}`, node(x), node(y), c.kind === 'jumper' ? 0.03 : 0.08); });
  for (const c of b.cables) {
    const from = contact(c, 0, held), on = contact(c, 1, held); if (c.kind !== 'probe' || c.broken || !from || !on) continue;
    const bnc = at(from), tip = at(on), k = `pr_${c.id}`;
    if (c.atten === 1) { e.R(k, tip, bnc, 100); if (real) e.C(k, tip, '0', 90e-12); }
    else { e.R(k, tip, bnc, 9e6); if (real) e.C(k, tip, bnc, 20e-12 / 9); }
  }

  // --- M21-7000A trainer
  const t = b.trainer, G = node('m.gnd');
  // the trainer is mains-isolated: leakage and winding capacitance of its transformer (Approximation).
  // Without the capacitance the floating ground is numerically undefined at picosecond steps.
  e.R('iso', G, '0', 1e7); e.Caux('iso', G, '0', 220e-12);
  const supply = (id: number, g: string, v: number) => {
    if (!used(g)) return;
    if (!t.power) { e.R(`bl_${id}`, node(g), G, 1000); return; }
    // regulator: 0.05 ohm output, constant-current limit at 1 A
    e.src(id, `ps${id}`, G, { ...dc(v), lim: SUPPLY_LIMIT });
    e.R(`ps${id}`, `ps${id}`, node(g), SUPPLY_R);
    e.Caux(`ps${id}`, node(g), G, 100e-9, v);
    e.mon(`psu${id}`, `ps${id}`, node(g));
  };
  supply(SRC.p5, 'm.p5', 5); supply(SRC.n5, 'm.n5', -5); supply(SRC.pv, 'm.pv', t.vpos); supply(SRC.nv, 'm.nv', -t.vneg);
  const pot = (k: string, ohm: number, w: number, a: string, m: string, c: string) => {
    if (!used(a) && !used(m) && !used(c)) return;
    e.Rv(`${k}a`, node(a), node(m), ohm * w + ohm * 1e-3); e.Rv(`${k}b`, node(m), node(c), ohm * (1 - w) + ohm * 1e-3);
  };
  pot('vr2', 1e5, t.vr2, 'm.pot1', 'm.pot2', 'm.pot3'); pot('vr1', 1e3, t.vr1, 'm.pot4', 'm.pot5', 'm.pot6');
  const drive = (id: number, g: string, spec: SrcSpec, ohm: number) => {
    if (!used(g)) return;
    if (!t.power) { e.R(`bl_${id}`, node(g), G, 1e4); return; }
    e.src(id, `o${id}`, G, spec); e.R(`o${id}`, `o${id}`, node(g), ohm);
  };
  const kind = { sine: SINE, square: SQUARE, triangle: TRI }[t.fgWave] as SrcSpec['kind'];
  drive(SRC.fg, 'm.fg', { on: true, kind, offset: 0, amp: t.fgAmp / 2, freq: t.fgFreq, phase: 0, duty: 0.5, rise: 1e-7 }, 50);
  drive(SRC.ttl, 'm.ttl', { on: true, kind: SQUARE, offset: 2, amp: 2, freq: t.fgFreq, phase: 0, duty: 0.5, rise: 2e-8 }, 50);
  t.sw.forEach((on, i) => drive(SRC.sw0 + i, `m.sw${i}`, dc(on ? 5 : 0), 330));
  drive(SRC.pa, 'm.pa', dc(t.pulse[0] ? 5 : 0), 330); drive(SRC.pan, 'm.pan', dc(t.pulse[0] ? 0 : 5), 330);
  drive(SRC.pb, 'm.pb', dc(t.pulse[1] ? 5 : 0), 330); drive(SRC.pbn, 'm.pbn', dc(t.pulse[1] ? 0 : 5), 330);
  const sense = (key: string, g: string, ohm: number, thr: number, hyst = 0) => { if (used(g)) { e.R(`in_${key}`, node(g), G, ohm); e.mon(key, node(g), G, thr, hyst); } };
  for (let i = 0; i < 16; i++) sense(`led${i}`, `m.led${i}`, 47e3, 2.2);
  for (const d of ['d1', 'd2']) for (const c of 'abcd') sense(`${d}${c}`, `m.${d}${c}`, 47e3, 1.8);
  sense('cnt', 'm.cnt', 1e6, 1.4, 0.4);
  if (used('m.spk1') || used('m.spk2')) { e.R('spk', node('m.spk1'), node('m.spk2'), 8); e.mon('spk', node('m.spk1'), node('m.spk2')); }

  // --- waveform generator, outputs referenced to earth
  b.gen.ch.forEach((c, i) => {
    const g = `g.ch${i + 1}`;
    if (!used(g)) return;
    if (!b.gen.power || !c.on) { e.R(`go${i}`, node(g), '0', 1e7); return; }
    e.src(SRC.g1 + i, `g${i}`, '0', genSource(c)); e.R(`go${i}`, `g${i}`, node(g), 50);
  });

  // --- oscilloscope inputs: 1 Mohm || 20 pF; probe compensation 2 Vpp, 1 kHz
  const probes: Deck['probes'] = [null, null, null, null, null, null];
  for (let i = 0; i < 4; i++) {
    const g = `s.ch${i + 1}`;
    if (!used(g)) continue;
    e.R(`sc${i}`, node(g), '0', 1e6);
    if (real) e.C(`sc${i}`, node(g), '0', 20e-12);
    probes[i] = node(g);
  }
  if (used('s.cal')) {
    if (b.scope.power) { e.src(SRC.cal, 'cal', '0', { on: true, kind: SQUARE, offset: 1, amp: 1, freq: 1000, phase: 0, duty: 0.5, rise: 1e-7 }); e.R('cal', 'cal', node('s.cal'), 1000); } else e.R('cal', node('s.cal'), '0', 1000);
  }

  // --- multimeter: movement or shunt in series with the ohm battery
  if (used('d.pos') || used('d.com')) {
    const r = RANGE.get(b.meter.range)!;
    const P = node('d.pos'), C = node('d.com');
    e.src(SRC.bat, 'dmb', C, dc(r.kind === 'ohm' ? -batteryV(r) : 0));
    e.Rv('dmm', P, 'dmb', meterResistance(r, b.meter.fuse));
    e.mon('dmm', P, C);
  }

  // --- parts
  for (const p of b.parts) {
    /** a leg in the air is still a conductor when something is clipped to it */
    const leg = (pin: number) => { const l = leadPoint(p.id, pin - 1); return nets.degree.has(l) ? l : null; };
    if (p.pins.every((h, i) => !h && !leg(i + 1))) continue;
    const def = PARTS.get(p.type)!;
    if (p.damaged || p.fault === 'open') continue; // a failed part is modelled as open circuit
    const nominal = p.value ?? def.def ?? 0;
    def.emit({
      e, id: p.id, val: (real ? nominal * (p.tol ?? 1) : nominal) * (typeof p.fault === 'number' ? p.fault : 1),
      node: (pin) => { const h = p.pins[pin - 1]; const l = h ? null : leg(pin); return h ? at(h) : l ? node(l) : `f_${p.id}_${pin}`; },
      used: (pin) => { const h = p.pins[pin - 1]; return h ? (nets.degree.get(nets.find(groupOf(h))) ?? 0) > 1 || TERMINALS.some((x) => x.group === groupOf(h)) : !!leg(pin); },
    }, p);
  }
  if (probes[4] === null) {
    const s = b.parts.find((p) => p.type === 'speaker' && !p.damaged && p.pins[0] && p.pins[1]);
    if (used('m.spk1') && used('m.spk2')) { probes[4] = node('m.spk1'); probes[5] = node('m.spk2'); }
    else if (s) { probes[4] = `${s.id}i`; probes[5] = at(s.pins[1]!); }
  }

  if (e.digital) {
    e.src(SRC.warm, 'warm', '0', dc(0));
    e.raw('awarm [warm] [dwarm] adcwarm'); e.model('adcwarm', 'adc_bridge(in_low=2 in_high=3 rise_delay=1n fall_delay=1n)');
    e.raw('apu done dpu'); e.model('dpu', 'd_pullup(load=0.1p)'); e.raw('apd dzero dpd'); e.model('dpd', 'd_pulldown(load=0.1p)');
  }
  let fmax = 0, fmin = 0;
  for (const s of Object.values(e.sources)) if (s.kind !== 0 && s.freq > 0) { fmax = Math.max(fmax, s.freq); if (s.kind !== NOISE) fmin = fmin ? Math.min(fmin, s.freq) : s.freq; }
  let body = e.lines.join('\n');
  if (opts.ac) body = body.replace(new RegExp(`^(vx(?:${SRC.fg}|${SRC.g1}) \\S+ \\S+) external$`, 'gm'), '$1 dc 0 ac 1 external');
  const text = `labverse\n${body}\n${[...e.models].map(([n, d]) => `.model ${n} ${d}`).join('\n')}`;
  return { text, params: e.params, sources: e.sources, monitors: e.monitors, cross: e.cross, probes, caps: e.caps, inds: e.inds, ffs: e.ffs, fmax, fmin, nets: groups, hasDigital: e.digital, floating: e.floating, outs: e.outs };
}
