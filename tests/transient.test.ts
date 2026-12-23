import { beforeEach, describe, expect, it } from 'vitest';
import { TestBench } from './bench';
let t: TestBench;
beforeEach(async () => { t = await TestBench.create(); });
const near = (a: number, b: number, rel: number) => expect(Math.abs(a / b - 1), `${a} vs ${b}`).toBeLessThan(rel);

describe('time-domain behaviour', () => {
  it('RC charging follows 1-exp(-t/RC), and the charge survives rewiring', () => {
    t.b.trainer.vpos = 10; t.wire('m.pv', 't0.1.a'); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 10e3 });
    const c = t.part('elco', ['t0.5.c', 't0.6.c'], { value: 100e-6 }); t.wire('t0.6.a', 'm.gnd1');
    t.apply(); const vc = () => t.v('t0.5.L') - t.v('t0.6.L');
    t.run(1.0); near(vc(), 10 * (1 - Math.exp(-t.sim.time / 1)), 2e-3);
    const before = vc();
    t.b.cables = t.b.cables.filter((x) => x.ends[0].at !== 'm.pv'); t.wire('t0.1.a', 'm.gnd1'); // now discharge through the same resistor
    expect(t.apply()).toBe('rebuilt'); const t0 = t.sim.time; t.run(0.5);
    near(vc(), before * Math.exp(-(t.sim.time - t0) / 1), 3e-3); expect(c.id).toBeTruthy();
  });
  it('RC low-pass attenuates a sine by 1/sqrt(2) at the corner frequency', () => {
    const fc = 1 / (2 * Math.PI * 1000 * 100e-9);
    Object.assign(t.b.gen, { power: true }); Object.assign(t.b.gen.ch[0], { on: true, freq: fc, amp: 2 });
    t.cable('bncclip', ['g.ch1', 't0.1.a', 'm.gnd1']); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 950 }); // + 50 ohm source
    t.part('cap', ['t0.5.c', 't0.8.c'], { value: 100e-9 }); t.wire('t0.8.a', 'm.gnd1'); t.wire('t0.5.a', 'm.led0'); // 47k input as probe point
    const s = t.measure(5e-3, 10 / fc); near(s.led0.rms, 0.5, 0.02);
  });
  it('turning a knob keeps the waveform phase-continuous and changes nothing else', () => {
    t.b.trainer.fgAmp = 4; t.wire('m.fg', 'm.led0'); t.wire('m.gnd4', 'r0.n.1'); t.apply(); t.run(1.23e-3);
    const v0 = t.sim.stats().led0.last; t.b.trainer.fgFreq = 1700;
    expect(t.apply()).toBe('params'); t.run(1e-6); expect(Math.abs(t.sim.stats().led0.last - v0)).toBeLessThan(0.05);
    t.run(1e-3); t.sim.clearStats(); t.run(20 / 1700); near(t.sim.stats().led0.rms, (2 / Math.SQRT2) * (47e3 / 47050), 5e-3);
  });
  it('half-wave rectifier peak and frequency', () => {
    t.b.trainer.fgAmp = 10; t.wire('m.fg', 't0.1.a'); t.part('diode', ['t0.1.b', 't0.5.b'], { variant: '1N4007' });
    t.wire('t0.5.a', 'm.cnt'); t.part('resistor', ['t0.5.c', 't0.9.c'], { value: 10e3 }); t.wire('t0.9.a', 'm.gnd1');
    const s = t.measure(2e-3, 20e-3); expect(s.cnt.max).toBeGreaterThan(4.3); expect(s.cnt.max).toBeLessThan(4.6);
    expect(s.cnt.min).toBeGreaterThan(-0.02); near(s.cnt.freq, 1000, 1e-3);
  });
  it('2N3904 as a saturated switch', () => {
    t.wire('m.p5', 'r0.p.1'); t.wire('m.gnd1', 'r0.n.1'); t.wire('m.sw0', 't0.1.a'); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 10e3 });
    const q = t.part('bjt', ['t0.10.c', 't0.5.c', 't0.12.c'], { variant: '2N3904' }); t.wire('t0.10.a', 'r0.n.2');
    t.part('resistor', ['t0.12.a', 'r0.p.5'], { value: 1000 });
    expect(t.measure(1e-3)[`${q.id}.ce`].mean).toBeGreaterThan(4.95);
    t.b.trainer.sw[0] = true; const s = t.measure(1e-3); expect(s[`${q.id}.ce`].mean).toBeLessThan(0.2); near(s[q.id].mean / 0.1, 4.9e-3, 0.03);
  });
  it('probe divides by 10 on the 10X setting and loads the circuit by 10 Mohm', () => {
    t.b.trainer.vpos = 10; t.wire('m.pv', 't0.1.a'); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 1e6 });
    const p = t.cable('probe', ['s.ch1', 't0.5.a', 'm.gnd1'], { atten: 10 });
    t.apply(); t.run(0.01); near(t.v('s.ch1'), (10 / 11e6) * 1e6, 5e-3);
    p.atten = 1; t.apply(); t.run(0.01); near(t.v('s.ch1'), 5, 5e-3);
  });
  it('forgetting the probe ground gives a wrong reading, not the right one', () => {
    t.b.trainer.vpos = 10; t.wire('m.pv', 't0.1.a'); t.wire('m.gnd1', 'r0.n.1'); t.cable('probe', ['s.ch1', 't0.1.b', null], { atten: 1 });
    t.apply(); t.run(0.01); expect(t.v('s.ch1')).toBeLessThan(2);
  });
});
