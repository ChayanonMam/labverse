import { beforeEach, describe, expect, it } from 'vitest';
import { TestBench } from './bench';
let t: TestBench;
beforeEach(async () => { t = await TestBench.create(); });
describe('failure handling', () => {
  it('reports a solver failure and returns no readings, then recovers', () => {
    t.wire('m.p5', 'm.led0'); t.apply(); t.run(1e-3); expect(Object.keys(t.sim.stats())).toContain('led0');
    const d = t.deck(); d.text += '\nxbad 1 2 nosuchsubckt'; t.sim.setDeck(d, 1e-3);
    expect(t.sim.error).toBeTruthy(); expect(t.sim.stats()).toEqual({}); expect(t.sim.advance(1)).toBe(false);
    t.apply(); t.run(1e-3); expect(t.sim.stats().led0.mean).toBeCloseTo(5, 1);
  });
  it('survives 150 rewirings without growing memory', () => {
    t.wire('m.p5', 't0.1.a'); t.part('resistor', ['t0.1.b', 't0.5.b']); t.part('74LS00', 't1.10.e'); t.wire('m.p5', 't1.10.j'); t.wire('m.gnd1', 't1.16.a'); t.wire('t0.1.c', 't1.10.a'); t.wire('t1.12.a', 'm.led1');
    for (let i = 0; i < 20; i++) { t.wire('t0.5.a', 'm.led0'); t.apply(); t.run(1e-4); t.b.cables.pop(); t.apply(); }
    const m0 = t.sim.M.HEAPF64.length; const t0 = performance.now();
    for (let i = 0; i < 150; i++) { t.wire('t0.5.a', 'm.led0'); t.apply(); t.run(1e-4); t.b.cables.pop(); t.apply(); }
    console.log('rebuild', ((performance.now() - t0) / 300).toFixed(1), 'ms, heap', m0 * 8 / 1e6, '->', t.sim.M.HEAPF64.length * 8 / 1e6);
    expect(t.sim.M.HEAPF64.length).toBeLessThanOrEqual(m0 * 1.3);
  });
  it('realistic mode with tolerances, contact resistance and bench instruments solves', () => {
    t.b.sim.realistic = true; t.b.gen.power = true; Object.assign(t.b.gen.ch[0], { on: true, freq: 10e3, amp: 2 });
    t.cable('bncclip', ['g.ch1', 't0.1.a', 'm.gnd1']); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 1000, tol: 1.04 }); t.part('cap', ['t0.5.c', 't0.8.c'], { value: 1e-8, tol: 0.93 }); t.wire('t0.8.a', 'm.gnd2'); t.cable('probe', ['s.ch1', 't0.5.a', 'm.gnd3'], { atten: 10 });
    t.apply(1e-3); t.run(2e-3); expect(t.sim.error).toBeNull();
  });
});
