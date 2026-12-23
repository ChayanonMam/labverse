import { beforeEach, describe, expect, it } from 'vitest';
import { TestBench } from './bench';
import { SEG7 } from '../src/labs/electronics/core/parts';
let t: TestBench;
beforeEach(async () => { t = await TestBench.create(); });

/** place a DIP at t0.10.e with VCC/GND wired; returns hole of a pin on the outer side */
function chip(type: string, n: number, vcc = n, gnd = n / 2) {
  const p = t.part(type, 't0.10.e');
  const hole = (pin: number) => (pin <= n / 2 ? `t0.${9 + pin}.a` : `t0.${10 + n - pin}.j`);
  t.wire('m.p5', hole(vcc)); t.wire('m.gnd1', hole(gnd));
  return { p, hole };
}
const hi = (s: any, k: string) => (s[k].mean > 2.2 ? 1 : 0);

const GATES: [string, [number, number, number][], (a: number, b: number) => number][] = [
  ['74LS00', [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]], (a, b) => +!(a && b)],
  ['74LS02', [[2, 3, 1], [5, 6, 4], [8, 9, 10], [11, 12, 13]], (a, b) => +!(a || b)],
  ['74LS08', [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]], (a, b) => a & b],
  ['74LS32', [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]], (a, b) => a | b],
  ['74LS86', [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]], (a, b) => a ^ b],
];
const inputs = (n: number, x: number) => { for (let i = 0; i < n; i++) t.b.trainer.sw[i] = !!((x >> i) & 1); };

describe('74LS truth tables, driven by the data switches and read on the LEDs', () => {
  it.each(GATES)('%s, all four gates', (type, map, f) => {
    const { hole } = chip(type, 14);
    map.forEach(([a, b, y], g) => { t.wire('m.sw0', hole(a)); t.wire('m.sw1', hole(b)); t.wire(hole(y), `m.led${g}`); });
    for (let x = 0; x < 4; x++) { inputs(2, x); const s = t.measure(1e-5); for (let g = 0; g < 4; g++) expect(hi(s, `led${g}`), `${type} gate ${g} in ${x}`).toBe(f(x & 1, x >> 1)); }
  });
  it('74LS04', () => {
    const { hole } = chip('74LS04', 14); [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]].forEach(([a, y], i) => { t.wire(`m.sw${i}`, hole(a)); t.wire(hole(y), `m.led${i}`); });
    inputs(6, 0b010110); const s = t.measure(1e-5); for (let i = 0; i < 6; i++) expect(hi(s, `led${i}`)).toBe(((0b010110 >> i) & 1) ^ 1);
  });
  it('74LS138 decodes every address and obeys its enables', () => {
    const { hole } = chip('74LS138', 16); [1, 2, 3, 4, 5, 6].forEach((p, i) => t.wire(`m.sw${i}`, hole(p))); [15, 14, 13, 12, 11, 10, 9, 7].forEach((p, i) => t.wire(hole(p), `m.led${i}`));
    for (let a = 0; a < 8; a++) { inputs(6, a | 0b100000); const s = t.measure(1e-5); for (let k = 0; k < 8; k++) expect(hi(s, `led${k}`)).toBe(k === a ? 0 : 1); }
    for (const en of [0b000000, 0b101000, 0b110000]) { inputs(6, 3 | en); const s = t.measure(1e-5); for (let k = 0; k < 8; k++) expect(hi(s, `led${k}`)).toBe(1); }
  });
  it('74LS151 selects every input', () => {
    const { hole } = chip('74LS151', 16); [4, 3, 2, 1, 15, 14, 13, 12].forEach((p, i) => t.wire(`m.sw${i}`, hole(p))); [11, 10, 9].forEach((p, i) => t.wire(`m.sw${8 + i}`, hole(p))); t.wire('m.sw11', hole(7)); t.wire(hole(5), 'm.led0'); t.wire(hole(6), 'm.led1');
    const data = 0b10110010;
    for (let a = 0; a < 8; a++) { inputs(12, data | (a << 8)); const s = t.measure(1e-5), v = (data >> a) & 1; expect([hi(s, 'led0'), hi(s, 'led1')], `addr ${a}`).toEqual([v, v ^ 1]); }
    inputs(12, data | (1 << 8) | (1 << 11)); expect(hi(t.measure(1e-5), 'led0')).toBe(0);
  });
  it('74LS47 drives a common-anode display with the right segments', () => {
    const { p, hole } = chip('74LS47', 16); [7, 1, 2, 6].forEach((q, i) => t.wire(`m.sw${i}`, hole(q)));
    const d = t.part('segCA', 't1.30.d'); const dh = (pin: number) => (pin <= 5 ? `t1.${29 + pin}.a` : `t1.${40 - pin}.j`);
    t.wire('m.p5', dh(3)); const segs = { a: [13, 7], b: [12, 6], c: [11, 4], d: [10, 2], e: [9, 1], f: [15, 9], g: [14, 10] };
    let col = 0; for (const [ic, sg] of Object.values(segs)) { t.part('resistor', [hole(ic).replace(/.$/, ic <= 8 ? 'b' : 'i'), `t2.${40 + col}.a`], { value: 330 }); t.wire(`t2.${40 + col++}.b`, dh(sg)); }
    for (let n = 0; n < 16; n++) { inputs(4, n); const s = t.measure(1e-4); const got = [...'abcdefg'].map((g) => (s[`${d.id}.${g}`].mean > 2e-3 ? '1' : '0')).join(''); expect(got, `digit ${n}`).toBe(SEG7[n].toString(2).padStart(7, '0')); }
    expect(p.id).toBeTruthy();
  });
});

describe('sequential logic', () => {
  it('74LS74 divides by two, toggles only on the rising edge, and keeps Q when a wire moves while CLK is HIGH', () => {
    const { hole } = chip('74LS74', 14); t.wire(hole(6), hole(2)); t.wire('m.pa', hole(3)); t.wire(hole(5), 'm.led0');
    const q = () => hi(t.measure(1e-5), 'led0'); const seq = [q()];
    for (let i = 0; i < 3; i++) { t.b.trainer.pulse[0] = true; seq.push(q()); t.b.trainer.pulse[0] = false; seq.push(q()); }
    expect(seq).toEqual([0, 1, 1, 0, 0, 1, 1]);
    t.b.trainer.pulse[0] = true; const held = q(); for (let i = 0; i < 4; i++) { t.wire(`m.sw${i + 3}`, `m.led${i + 3}`); expect(t.apply()).toBe('rebuilt'); expect(q()).toBe(held); }
  });
  it('74LS161 counts 0..15 with carry, clears and loads', () => {
    const { hole } = chip('74LS161', 16); t.wire('m.pa', hole(2)); [14, 13, 12, 11].forEach((p, i) => t.wire(hole(p), `m.led${i}`)); t.wire(hole(15), 'm.led4');
    t.wire('m.sw0', hole(1)); t.wire('m.sw1', hole(9)); [3, 4, 5, 6].forEach((p, i) => t.wire(`m.sw${4 + i}`, hole(p))); inputs(8, 0b1010_0011);
    const n = () => { const s = t.measure(1e-5); return [0, 1, 2, 3].reduce((a, i) => a + (hi(s, `led${i}`) << i), 0) + 16 * hi(s, 'led4'); };
    const tick = () => { t.b.trainer.pulse[0] = true; t.measure(1e-5); t.b.trainer.pulse[0] = false; return n(); };
    expect(n()).toBe(0); for (let i = 1; i <= 17; i++) expect(tick()).toBe(i % 16 === 15 ? 31 : i % 16);
    inputs(8, 0b1010_0001); expect(n()).toBe(1); expect(tick()).toBe(10); inputs(8, 0b1010_0010); expect(n()).toBe(0);
  });
  it('a chip without VCC drives nothing', () => {
    const { hole } = chip('74LS04', 14); t.wire(hole(2), 'm.led0'); t.wire('m.gnd2', hole(1)); expect(hi(t.measure(1e-5), 'led0')).toBe(1);
    t.b.cables = t.b.cables.filter((c) => c.ends[0].at !== 'm.p5'); expect(t.measure(1e-5).led0.mean).toBeLessThan(0.1);
  });
  it('a floating LS input reads HIGH and sits near 1.6 V', () => {
    const { hole } = chip('74LS04', 14); t.wire(hole(2), 'm.led0'); t.wire(hole(1), 't3.5.a'); const s = t.measure(1e-5); expect(hi(s, 'led0')).toBe(0); expect(t.v('t0.10.L') - t.v('m.gnd')).toBeCloseTo(1.6, 1);
  });
  it('outputs fighting each other settle at a bad level', () => {
    const { hole } = chip('74LS04', 14); t.wire('m.sw0', hole(1)); t.wire('m.sw1', hole(3)); inputs(2, 0b01); t.wire(hole(2), hole(4)); t.wire(hole(2), 'm.led0'); const v = t.measure(1e-5).led0.mean; expect(v).toBeGreaterThan(0.4); expect(v).toBeLessThan(1.5);
  });
});

describe('analog ICs', () => {
  it('NE555 astable frequency and duty', () => {
    const { hole } = chip('NE555', 8, 8, 1); // pins 2 and 6 joined; RA 10k, RB 47k, C 10n
    t.wire(hole(4), hole(8).replace('j', 'i')); t.wire(hole(2), hole(6)); t.part('resistor', [hole(8).replace('j', 'h'), hole(7)], { value: 10e3 }); t.part('resistor', [hole(7).replace('j', 'i'), hole(6).replace('j', 'i')], { value: 47e3 });
    t.part('cap', [hole(2).replace('a', 'b'), hole(1).replace('a', 'b')], { value: 10e-9 }); t.wire(hole(3), 'm.cnt');
    const s = t.measure(3e-3, 20e-3).cnt; const f = 1.44 / ((10e3 + 2 * 47e3) * 10e-9);
    expect(Math.abs(s.freq / f - 1), `${s.freq} vs ${f}`).toBeLessThan(0.03); expect(s.duty).toBeCloseTo((10 + 47) / (10 + 94), 1);
    t.b.sim.realistic = true; const r = t.measure(3e-3, 20e-3).cnt; expect(Math.abs(r.freq / f - 1), `realistic ${r.freq}`).toBeLessThan(0.05);
  });
  it('LM358 non-inverting gain of 11 and output saturation', () => {
    const { hole } = chip('LM358', 8, 8, 4); t.b.trainer.vpos = 0.2; t.wire('m.pv', hole(3)); t.part('resistor', [hole(1), hole(2)], { value: 100e3 }); t.part('resistor', [hole(2).replace('a', 'b'), hole(4).replace('a', 'b')], { value: 10e3 }); t.wire(hole(1).replace('a', 'b'), 'm.led0');
    expect(t.measure(2e-3).led0.mean).toBeCloseTo(2.2, 1); t.b.trainer.vpos = 1; const v = t.measure(2e-3).led0.mean; expect(v).toBeGreaterThan(3.3); expect(v).toBeLessThan(3.9);
  });
});
