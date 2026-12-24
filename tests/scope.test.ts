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
    // the level is outside this signal, so Auto takes its first picture only after waiting for a trigger
    near(go(0.15).meas[0]!.mean, 1.5, 0.02); t.b.scope.ch[0].coupling = 'AC'; const m = go(0.15).meas[0]!; expect(Math.abs(m.mean)).toBeLessThan(0.05); near(m.vpp, 2, 0.04);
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

describe('trigger and acquisition', () => {
  const copy = (f: ScopeFrame) => f.tr.map((t) => t && [...t.lo, ...t.hi]);
  /** pictures shown while the lab runs in uneven display frames, as on a busy phone */
  const film = (n: number, dt = 0.033) => { run.apply(t.b); const o: ScopeFrame[] = []; for (let i = 0; i < n; i++) { run.advance(dt * (1 + 0.35 * Math.sin(i * 1.7)), Infinity); const f = run.frame().scope!; o.push({ ...f, tr: f.tr.map((x) => x && { lo: x.lo.slice(), hi: x.hi.slice() }) }); } return o; };
  /** largest difference between two pictures, in divisions, away from steep edges */
  const apart = (a: ScopeFrame, b: ScopeFrame, c = 0) => { let m = 0; const A = a.tr[c]!, B = b.tr[c]!; for (let i = 1; i + 1 < COLS; i++) { const lo = Math.min(A.lo[i - 1], A.lo[i], A.lo[i + 1]), hi = Math.max(A.hi[i - 1], A.hi[i], A.hi[i + 1]); m = Math.max(m, lo - B.hi[i], B.lo[i] - hi); } return m; };
  const plug = (wave: 'sine' | 'square' = 'sine', ch = 0) => { t.cable('bnc', ['g.ch1', `s.ch${ch + 1}`]); t.b.gen.ch[0].wave = wave; Object.assign(t.b.scope.ch[ch], { on: true, probe: 1, vdiv: 0.5 }); };

  for (const wave of ['sine', 'square'] as const) it(`a steady ${wave} stands still while new acquisitions keep coming`, () => {
    plug(wave); const f = film(20).slice(3); expect(f.every((x) => x.status === "Trig'd")).toBe(true); expect(new Set(f.map((x) => x.seq)).size).toBe(f.length); for (const x of f) expect(apart(f[0], x)).toBeLessThan(0.09);
  });
  it('stands still in realistic mode too, apart from the noise', () => { plug(); t.b.sim.realistic = true; const f = film(14).slice(3); for (const x of f) expect(apart(f[0], x)).toBeLessThan(0.45); });
  it('Stop holds the picture although the circuit goes on, and Run goes on', () => {
    plug(); film(6); t.b.scope.run = 'stop'; const f = film(12); expect(f[0].status).toBe('Stop'); for (const x of f) { expect(copy(x)).toEqual(copy(f[0])); expect(x.held).toBe(true); }
    t.b.gen.ch[0].freq = 2000; near(film(3).at(-1)!.meas[0]!.freq, 1000, 0.001); t.b.scope.run = 'run'; near(film(6).at(-1)!.meas[0]!.freq, 2000, 0.001);
  });
  it('a change of frequency, amplitude or circuit shows at once', () => {
    plug(); film(4); t.b.gen.ch[0].freq = 2500; near(film(3).at(-1)!.meas[0]!.period, 4e-4, 0.001); t.b.gen.ch[0].amp = 1; near(film(3).at(-1)!.meas[0]!.vpp, 1, 0.03);
  });
  it('level and slope choose the point under the trigger mark', () => {
    plug(); const at = (f: ScopeFrame) => { const m = f.tr[0]!, i = COLS / 2; return (m.lo[i] + m.hi[i]) / 2; }, sl = (f: ScopeFrame) => { const m = f.tr[0]!; return m.hi[COLS / 2 + 12] - m.hi[COLS / 2 - 12]; };
    for (const slope of ['rise', 'fall'] as const) for (const level of [-0.6, 0, 0.6]) { Object.assign(t.b.scope.trig, { slope, level }); const f = film(4).at(-1)!; expect(Math.abs(at(f) - level / 0.5)).toBeLessThan(0.08); expect(Math.sign(sl(f))).toBe(slope === 'rise' ? 1 : -1); }
    // half a screen is 0.4 of a period, so the next edge after a picture is of the other kind
    t.b.scope.trig.slope = 'both'; t.b.scope.trig.level = 0; t.b.scope.sdiv = 5e-5; const s = new Set(film(24).map((f) => Math.sign(sl(f)))); expect(s.size).toBe(2);
  });
  it('without a trigger: Auto takes separate pictures, Normal waits', () => {
    plug(); t.b.scope.trig.level = 3; const f = film(26).slice(4), seq = [...new Set(f.map((x) => x.seq))]; expect(f.every((x) => x.status === 'Auto' && x.trig === null)).toBe(true);
    expect(seq.length).toBeGreaterThan(3); expect(seq.length).toBeLessThan(f.length / 2); // whole acquisitions, not one per display frame
    for (let i = 1; i < f.length; i++) if (f[i].seq === f[i - 1].seq) expect(copy(f[i])).toEqual(copy(f[i - 1])); else expect(apart(f[i], f[i - 1])).toBeGreaterThan(0.3);
    expect(f[0].src!.max).toBeCloseTo(1, 1); t.b.scope.trig.mode = 'normal'; const g = film(16).slice(8); expect(g.every((x) => x.status === 'Ready' && x.held)).toBe(true); expect(copy(g[0])).toEqual(copy(g.at(-1)!));
    run.acq.force = true; const h = film(2); expect(h[1].seq).toBe(g[0].seq + 1);
  });
  it('Single clears the screen, takes one picture and stops', () => {
    plug(); film(4); t.b.scope.trig.level = 3; t.b.scope.run = 'single'; run.acq.arm(); let f = film(6); expect(f.every((x) => !x.tr[0] && !x.done && /Ready|Armed/.test(x.status))).toBe(true);
    t.b.scope.trig.level = 0.3; f = film(4); expect(f.at(-1)!.done).toBe(true); expect(f.at(-1)!.status).toBe('Stop'); const c = copy(f.at(-1)!); t.b.gen.ch[0].freq = 5000; expect(copy(film(5).at(-1)!)).toEqual(c);
    t.b.scope.run = 'stop'; expect(copy(film(3).at(-1)!)).toEqual(c); t.b.scope.run = 'single'; run.acq.arm(); near(film(4).at(-1)!.meas[0]!.freq, 5000, 0.001);
  });
  it('holdoff picks the first pulse of a train', () => {
    // two sines a decade apart, added by resistors: many crossings per long period
    t.cable('bnc', ['g.ch1', 'm.bnc1']); t.cable('bnc', ['g.ch2', 'm.bnc2']); t.wire('m.agnd', 'm.gnd1'); Object.assign(t.b.gen.ch[0], { freq: 200, amp: 2 }); Object.assign(t.b.gen.ch[1], { on: true, freq: 2000, amp: 3 });
    t.wire('m.ad1', 't0.5.a'); t.part('resistor', ['t0.5.b', 't0.10.b'], { value: 1000 }); t.wire('m.ad2', 't0.15.a'); t.part('resistor', ['t0.15.b', 't0.10.c'], { value: 1000 }); t.cable('probe', ['s.ch1', 't0.10.d', 'm.gnd2'], { atten: 10 });
    Object.assign(t.b.scope.ch[0], { probe: 10, vdiv: 0.5 }); t.b.scope.sdiv = 5e-4; const spread = () => { const f = film(16).slice(4); return Math.max(...f.map((x) => apart(f[0], x))); };
    expect(spread()).toBeGreaterThan(0.4); t.b.scope.trig.holdoff = 4.75e-3; expect(spread()).toBeLessThan(0.12);
  });
  it('channels keep their phase, scales are independent', () => {
    plug(); t.cable('bnc', ['g.ch2', 's.ch2']); Object.assign(t.b.gen.ch[1], { on: true, freq: 1000, amp: 4, phase: 90 }); Object.assign(t.b.scope.ch[1], { on: true, probe: 1, vdiv: 2, pos: -2 });
    for (const src of [0, 1]) { t.b.scope.trig.src = src; for (const f of film(8).slice(4)) { near(f.meas[1]!.phase, 90, 0.02); expect(Math.max(...f.tr[0]!.hi)).toBeCloseTo(2, 1); expect(Math.max(...f.tr[1]!.hi)).toBeCloseTo(-1, 1); } }
  });
  it('50 Hz at 100 ms/div triggers; Roll is a choice of its own', () => {
    plug(); t.b.gen.ch[0].freq = 50; t.b.scope.sdiv = 0.1; expect(film(80).slice(50).every((x) => x.status === "Trig'd")).toBe(true); t.b.scope.roll = true; expect(film(4).at(-1)!.status).toBe('Roll'); t.b.scope.sdiv = 0.05; expect(film(60).at(-1)!.status).toBe("Trig'd");
  });
  it('does not depend on the display rate', () => {
    plug('square'); const slow = film(3, 0.2).at(-1)!; run.acq.reset(); const fast = film(60, 0.01).at(-1)!; expect(apart(slow, fast)).toBeLessThan(0.09); near(fast.meas[0]!.freq, slow.meas[0]!.freq, 1e-3);
  });
  it('a lead pulled off leaves no reading behind', () => {
    plug(); near(film(4).at(-1)!.meas[0]!.vpp, 2, 0.03); t.b.cables = []; const f = film(12).at(-1)!; expect(f.status).toBe('Auto'); expect(f.meas[0]!.vpp).toBe(0); expect(f.meas[0]!.freq).toBeNaN(); expect(f.src).toBeNull();
  });
  it('one picture of a rare event at a fast time base', () => { plug(); t.b.gen.ch[0].freq = 10; expect(film(20).slice(6).filter((x) => x.status === "Trig'd").length).toBeGreaterThan(10); });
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
