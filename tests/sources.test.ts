// Everything that puts out a voltage, against the settings on its panel: the trainer's supplies and both generators.
import { beforeEach, describe, expect, it } from 'vitest';
import { evaluate } from '../src/labs/electronics/engine/bench-eval';
import type { Bench } from '../src/labs/electronics/core/types';
import { TestBench } from './bench';

let t: TestBench; beforeEach(async () => { t = await TestBench.create(); });
const near = (a: number, b: number, tol: number, what = '') => expect(Math.abs(a - b), `${what} ${a} vs ${b}`).toBeLessThanOrEqual(tol);
const at = (p: string, q: string, set: (b: Bench) => void, settle = 0.02, window = 0.02) => { set(t.b); const s = evaluate(t.sim, t.b, [{ set: {}, settle, window }], [[p, q]])[0][0]; expect(s, t.sim.error ?? '').not.toBeNull(); return s!; };
const load = (p: string, q: string, ohm: number) => t.part('resistor', [p, q], { value: ohm });

describe('M21-7000A supplies', () => {
  beforeEach(() => { t.wire('m.p5', 't0.1.a'); t.wire('m.n5', 't0.2.a'); t.wire('m.pv', 't0.3.a'); t.wire('m.nv', 't0.4.a'); t.wire('m.gnd1', 't0.9.a'); });
  it('+5 V and -5 V with 500 mA drawn from each', () => {
    load('t0.1.b', 't0.9.b', 10); load('t0.2.b', 't0.9.c', 10); near(at('t0.1.c', 't0.9.d', () => {}).mean, 5, 0.05); near(at('t0.2.c', 't0.9.d', () => {}).mean, -5, 0.05);
  });
  it('the adjustable outputs follow their knobs from 0 to 15 V, one positive and one negative', () => {
    load('t0.3.b', 't0.9.b', 1000); load('t0.4.b', 't0.9.c', 1000);
    for (const v of [0, 0.5, 5, 9, 15]) { near(at('t0.3.c', 't0.9.d', (b) => { b.trainer.vpos = v; }).mean, v, 0.01 + v * 0.002, '+V'); near(at('t0.4.c', 't0.9.d', (b) => { b.trainer.vneg = v; }).mean, -v, 0.01 + v * 0.002, '-V'); }
  });
  it('every output is dead with POWER off', () => { load('t0.1.b', 't0.9.b', 1000); load('t0.4.b', 't0.9.c', 1000); for (const p of ['t0.1.c', 't0.4.c']) near(at(p, 't0.9.d', (b) => { b.trainer.power = false; b.trainer.vneg = 9; }).mean, 0, 1e-3); });
  it('a short is held at 1 A', () => { load('t0.4.b', 't0.9.c', 1); near(at('t0.4.c', 't0.9.d', (b) => { b.trainer.vneg = 12; }).mean, -1, 0.06); });
});

describe('M21-7000A function generator', () => {
  it.each([['sine', 1 / Math.sqrt(8)], ['triangle', 1 / Math.sqrt(12)], ['square', 0.5]] as const)('%s: frequency and RMS at both ends of the audio range', (wave, k) => {
    t.wire('m.fg', 't0.1.a'); t.wire('m.gnd4', 't0.9.a'); load('t0.1.b', 't0.9.b', 100000);
    for (const [f, a] of [[20, 1], [1000, 5], [20000, 10]] as const) { const s = at('t0.1.c', 't0.9.c', (b) => Object.assign(b.trainer, { fgWave: wave, fgFreq: f, fgAmp: a }), 2 / f, 20 / f); near(s.freq / f, 1, 0.005, 'freq'); near(s.rms / (a * k), 1, 0.02, 'rms'); near(s.mean, 0, a * 0.01, 'mean'); }
  });
});

describe('HDG3000B outputs', () => {
  const lead = () => { t.cable('bncclip', ['g.ch1', 't0.1.a', 't0.9.a']); t.b.gen.power = true; };
  it.each([['sine', 1 / Math.sqrt(8)], ['square', 0.5], ['ramp', 1 / Math.sqrt(12)]] as const)('%s: frequency, RMS and offset from 10 Hz to 1 MHz', (wave, k) => {
    lead(); load('t0.1.b', 't0.9.b', 1e6);
    for (const f of [10, 1e3, 1e5, 1e6]) { const s = at('t0.1.c', 't0.9.c', (b) => Object.assign(b.gen.ch[0], { on: true, wave, freq: f, amp: 4, offset: 1, duty: 50, symmetry: 50 }), 2 / f, 20 / f); near(s.freq / f, 1, 0.005, `${f} freq`); near(s.mean, 1, 0.03, `${f} mean`); near(Math.sqrt(s.rms ** 2 - s.mean ** 2) / (4 * k), 1, 0.03, `${f} rms`); }
  });
  it('pulse width follows the duty cycle', () => { lead(); load('t0.1.b', 't0.9.b', 1e6); for (const d of [10, 25, 80]) near(at('t0.1.c', 't0.9.c', (b) => Object.assign(b.gen.ch[0], { on: true, wave: 'pulse', freq: 1000, amp: 4, offset: 0, duty: d }), 2e-3, 2e-2).mean, 4 * (d / 100) - 2, 0.03, `${d} %`); });
  it('50 ohm source: a 50 ohm load halves a High-Z setting, and matches a 50 ohm setting', () => {
    lead(); load('t0.1.b', 't0.9.b', 50); const v = (load: 'HighZ' | '50') => { const s = at('t0.1.c', 't0.9.c', (b) => Object.assign(b.gen.ch[0], { on: true, wave: 'sine', freq: 1000, amp: 2, offset: 0, load }), 2e-3, 2e-2); return s.max - s.min; }; near(v('HighZ'), 1, 0.02); near(v('50'), 2, 0.04);
  });
  it('an output that is switched off drives nothing', () => { lead(); load('t0.1.b', 't0.9.b', 1000); const s = at('t0.1.c', 't0.9.c', (b) => Object.assign(b.gen.ch[0], { on: false, freq: 1000, amp: 10 })); near(s.max - s.min, 0, 1e-3); });
});
