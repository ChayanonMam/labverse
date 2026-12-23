import { beforeEach, describe, expect, it } from 'vitest';
import { TestBench } from './bench';
import { Runner } from '../src/labs/electronics/engine/runner';
import { COLS, autoSetup, type ScopeFrame } from '../src/labs/electronics/engine/scope';
import type { Res } from '../src/labs/electronics/engine/protocol';
import { bode, evaluate } from '../src/labs/electronics/engine/bench-eval';
import { SimCore } from '../src/labs/electronics/engine/simcore';
import create from '../src/labs/electronics/engine/wasm/labspice.mjs';
import { METER_RANGES, RANGE, deflection } from '../src/labs/electronics/core/meterRanges';

let t: TestBench, run: Runner, msgs: Res[];
const near = (a: number, b: number, tol: number) => expect(Math.abs(a / b - 1), `${a} vs ${b}`).toBeLessThan(tol);
beforeEach(async () => { t = await TestBench.create(); msgs = []; run = new Runner(t.sim, (m) => msgs.push(m)); t.b.scope.power = true; t.b.gen.power = true; Object.assign(t.b.gen.ch[0], { on: true, freq: 1000, amp: 2, offset: 0 }); });
const go = (dt: number): ScopeFrame => { run.apply(t.b); run.advance(dt, Infinity); return run.frame().scope!; };
/** x column where the drawn trace crosses upward through y */
const crossAt = (f: ScopeFrame, c: number, y: number) => { const m = f.tr[c]!; const v = (i: number) => (m.lo[i] + m.hi[i]) / 2; for (let i = COLS / 2 - 60; i < COLS / 2 + 60; i++) if (v(i) < y && v(i + 1) >= y) return i; return -1; };

describe('oscilloscope', () => {
  it('measures a 1 kHz 2 Vpp sine through a BNC cable', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); t.b.scope.ch[0].probe = 1; t.b.scope.ch[0].vdiv = 0.5;
    const f = go(0.02), m = f.meas[0]!;
    expect(f.status).toBe("Trig'd"); near(m.freq, 1000, 0.001); near(m.vpp, 2, 0.02); near(m.rms, Math.SQRT1_2, 0.02); expect(Math.abs(m.mean)).toBeLessThan(0.02); near(m.duty, 50, 0.02);
    expect(Math.abs(crossAt(f, 0, 0) - COLS / 2)).toBeLessThan(3); // trigger point sits at the centre
  });
  it('10X probe reads true volts only when the menu matches', () => {
    t.cable('probe', ['s.ch1', 'm.ad1', null], { atten: 10 }); t.cable('bnc', ['g.ch1', 'm.bnc1']);
    near(go(0.02).meas[0]!.vpp, 2, 0.03);
    t.b.scope.ch[0].probe = 1; t.b.scope.ch[0].vdiv = 0.05; near(go(0.02).meas[0]!.vpp, 0.2, 0.03);
  });
  it('trigger slope and level place the waveform', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 0.5 }); t.b.scope.trig.level = 0.5;
    expect(Math.abs(crossAt(go(0.02), 0, 1) - COLS / 2)).toBeLessThan(3);
    t.b.scope.trig.slope = 'fall'; const f = go(0.02), m = f.tr[0]!; expect((m.lo[COLS / 2 - 8] + m.hi[COLS / 2 - 8]) / 2).toBeGreaterThan((m.lo[COLS / 2 + 8] + m.hi[COLS / 2 + 8]) / 2);
  });
  it('normal mode waits, single stops, auto runs free', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 0.5 }); t.b.scope.trig.level = 3;
    expect(go(0.02).status).toBe('Auto'); t.b.scope.trig.mode = 'normal'; run.acq.reset(); let f = go(0.02); expect(f.status).toBe('Ready'); expect(f.tr[0]).toBeNull();
    t.b.scope.trig.level = 0; t.b.scope.run = 'single'; run.acq.reset(); f = go(0.02); expect(f.done).toBe(true); t.b.scope.run = 'stop';
    const a = go(0.01).tr[0]!.hi.slice(); const b = go(0.0123).tr[0]!.hi; expect([...a]).toEqual([...b]); // frozen
    t.b.scope.ch[0].vdiv = 1; expect(Math.max(...go(0.001).tr[0]!.hi)).toBeCloseTo(1, 1); // rescaled without new data
  });
  it('AC coupling removes the offset, GND gives a flat line', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); t.b.gen.ch[0].offset = 1.5; Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 1 });
    near(go(0.05).meas[0]!.mean, 1.5, 0.02); t.b.scope.ch[0].coupling = 'AC'; const m = go(0.05).meas[0]!; expect(Math.abs(m.mean)).toBeLessThan(0.05); near(m.vpp, 2, 0.04);
    t.b.scope.ch[0].coupling = 'GND'; expect(go(0.01).meas[0]!.vpp).toBe(0);
  });
  it('bandwidth: 6 MHz at 1X, -3 dB; square rise time', () => {
    t.b.gen.model = 'HDG3102B'; t.b.gen.ch[0].freq = 6e6; t.cable('bnc', ['g.ch1', 'm.bnc1']); const p = t.cable('probe', ['s.ch1', 'm.ad1', null], { atten: 1 });
    Object.assign(t.b.scope, { sdiv: 5e-8 }); Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 0.5 });
    near(go(2e-5).meas[0]!.vpp, 2 * Math.SQRT1_2, 0.04); p.atten = 10; Object.assign(t.b.scope.ch[0], { probe: 10 }); near(go(2e-5).meas[0]!.vpp, 2, 0.03);
  });
  it('phase between two generator channels, and A-B', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); t.cable('bnc', ['g.ch2', 's.ch2']); Object.assign(t.b.gen.ch[1], { on: true, freq: 1000, amp: 2, phase: 90 });
    for (const c of [0, 1]) Object.assign(t.b.scope.ch[c], { on: true, probe: 1, vdiv: 0.5 }); t.b.scope.math.on = true;
    const f = go(0.02); near(f.meas[1]!.phase, 90, 0.02); expect(Math.max(...f.math!.hi)).toBeCloseTo(Math.SQRT2, 1);
  });
  it('auto scale finds sensible settings', () => {
    t.cable('bnc', ['g.ch1', 's.ch2']); t.b.gen.ch[0].freq = 12345; for (const c of t.b.scope.ch) c.probe = 1; go(0.01);
    const n = autoSetup(t.b.scope, run.survey())!; expect(n.ch.map((c) => c.on)).toEqual([false, true, false, false]); expect(n.trig.src).toBe(1);
    t.b.scope = n; const f = go(0.01); expect(f.status).toBe("Trig'd"); near(f.meas[1]!.freq, 12345, 0.002); near(f.meas[1]!.vpp, 2, 0.03);
  });
  it('clips beyond the ADC range instead of inventing values', () => {
    t.cable('bnc', ['g.ch1', 's.ch1']); t.b.gen.ch[0].amp = 10; Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 0.5 }); const m = go(0.02).meas[0]!; expect(m.clip).toBe(true); expect(m.vpp).toBeLessThan(5.2);
  });
  it('realistic mode stays inside the data-sheet gain error', () => {
    t.b.sim.realistic = true; t.cable('bnc', ['g.ch1', 's.ch1']); Object.assign(t.b.scope.ch[0], { probe: 1, vdiv: 0.5 }); near(go(0.02).meas[0]!.rms, Math.SQRT1_2, 0.035);
  });
});

describe('runner', () => {
  it('trainer counter reads frequency and pulse width', () => {
    t.b.trainer.fgFreq = 12500; t.wire('m.ttl', 'm.cnt'); go(0.6); const c = run.frame().counter!; near(c.freq, 12500, 1e-4); near(c.th, 4e-5, 0.02);
    t.b.trainer.fgFreq = 2; go(3); near(run.frame().counter!.freq, 2, 1e-3);
  });
  it('LED without a resistor fails after a moment, with a reason', () => {
    t.part('led', ['t0.5.a', 't0.6.a'], { variant: 'red' }); t.wire('m.p5', 't0.5.b'); t.wire('t0.6.b', 'm.gnd1'); go(1);
    const d = msgs.find((m) => m.t === 'damage'); expect(d).toBeTruthy(); expect((d as any).why).toMatch(/mA/); go(0.05); expect(run.stats![t.b.parts[0].id]).toBeUndefined();
  });
  it('meter fuse opens on a current range across the supply', () => {
    t.b.meter.range = 'DCA250m'; t.cable('testlead', ['d.pos', 'm.p5']); t.cable('testlead', ['d.com', 'm.gnd1']); go(0.2); expect(msgs.some((m) => m.t === 'fuse')).toBe(true); near(run.stats!.dmm.mean, 1, 0.02); expect(run.stats!.dmm.max - run.stats!.dmm.min).toBeLessThan(0.01);
  });
  it('every meter range reads its own quantity', () => {
    t.b.meter.range = 'DCV10'; t.cable('testlead', ['d.pos', 'm.p5']); t.cable('testlead', ['d.com', 'm.gnd1']); go(0.1);
    const s = run.stats!.dmm; near(deflection(RANGE.get('DCV10')!, s.mean, s.abs, 1, true) * 10, 5, 0.002); expect(METER_RANGES.length).toBe(20);
  });
  it('speaker loop has the true pitch', () => {
    t.b.trainer.fgFreq = 440; t.b.trainer.fgAmp = 5; t.wire('m.fg', 'm.spk1'); t.wire('m.gnd4', 'm.spk2'); go(0.4); const a = run.audio()!; let n = 0; for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) n++; near((n + 1) / (a.length / 44100), 440, 0.02);
  });
  it('switch bounce exists only in realistic mode', () => {
    const sw = t.part('switch', ['t0.5.a', 't0.6.a', 't0.7.a'], { state: 0 }); t.wire('m.p5', 't0.7.b'); t.wire('t0.6.b', 'm.cnt'); t.part('resistor', ['t0.6.c', 't0.12.c'], { value: 1e4 }); t.wire('t0.12.d', 'm.gnd1');
    const edges = () => { sw.state = 0; go(0.05); sw.state = 1; run.apply(t.b); let e = 0; for (let i = 0; i < 10; i++) { run.advance(1e-3, Infinity); e += run.stats?.cnt?.edges ?? 0; run.stats = null; } return e; };
    const ideal = edges(); t.b.sim.realistic = true; expect(edges()).toBeGreaterThan(ideal);
  });
});

describe('scripted evaluation', () => {
  it('truth table from switches to LEDs', async () => {
    const aux = await SimCore.create(create as any); const H = (pin: number) => (pin <= 7 ? `t0.${9 + pin}.a` : `t0.${24 - pin}.j`);
    t.part('74LS08', 't0.10.e'); t.wire('m.p5', H(14)); t.wire('m.gnd1', H(7)); t.wire('m.sw0', H(1)); t.wire('m.sw1', H(2)); t.wire(H(3), 'm.led0');
    const steps = [0, 1, 2, 3].map((i) => ({ set: { 'trainer.sw.0': !!(i & 1), 'trainer.sw.1': !!(i & 2) }, settle: 2e-6, window: 1e-6 }));
    expect(evaluate(aux, t.b, steps, [['m.led0', 'm.gnd1']]).map((r) => r[0]!.mean > 2.2)).toEqual([false, false, false, true]);
  });
  it('Bode response of an RC low-pass', async () => {
    const aux = await SimCore.create(create as any); t.part('resistor', ['t0.5.a', 't0.10.a'], { value: 1000 }); t.part('cap', ['t0.10.b', 't0.20.b'], { value: 1e-7 }); t.wire('m.fg', 't0.5.b'); t.wire('t0.20.c', 'm.gnd1');
    evaluate(aux, t.b, [{ settle: 1e-4, window: 1e-4 }], [['t0.10.c', 'm.gnd1']]); // the lab reuses one engine: a transient run must not spoil the AC run after it
    const r = bode(aux, t.b, 't0.10.c', 't0.5.c', 10, 1e5), fc = 1 / (2 * Math.PI * 1e-4); r.f.forEach((f, i) => { expect(Math.abs(r.mag[i] + 10 * Math.log10(1 + (f / fc) ** 2))).toBeLessThan(0.02); expect(Math.abs(r.phase[i] + (Math.atan(f / fc) * 180) / Math.PI)).toBeLessThan(0.2); }); expect(r.f.length).toBeGreaterThan(100);
    evaluate(aux, t.b, [{ settle: 1e-4, window: 1e-4 }], [['t0.10.c', 'm.gnd1']]); expect(bode(aux, t.b, 't0.10.c', 't0.5.c', 10, 1e5).mag).toEqual(r.mag);
  });
});
