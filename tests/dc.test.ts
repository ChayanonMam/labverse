import { beforeEach, describe, expect, it } from 'vitest';
import { TestBench } from './bench';
import { RANGE, deflection, readingText } from '../src/labs/electronics/core/meterRanges';

let t: TestBench;
beforeEach(async () => { t = await TestBench.create(); });
const near = (a: number, b: number, rel: number) => expect(Math.abs(a / b - 1), `${a} vs ${b}`).toBeLessThan(rel);
/** +5V to the + rail, GND to the - rail */
const rails = () => { t.wire('m.p5', 'r0.p.1'); t.wire('m.gnd1', 'r0.n.1'); };
const meter = (range: string, pos: string, com: string) => { t.b.meter.range = range; t.cable('testlead', ['d.pos', pos]); t.cable('testlead', ['d.com', com]); };
const read = (s: Record<string, any>) => { const r = RANGE.get(t.b.meter.range)!; return deflection(r, s.dmm.mean, s.dmm.abs, t.b.meter.zero, t.b.meter.fuse) * r.fs; };

describe('DC circuits against hand calculation', () => {
  it("Ohm's law: 5 V across 1k gives 5 mA through a series meter", () => {
    rails(); t.wire('r0.p.2', 't0.10.a'); t.part('resistor', ['t0.10.b', 't0.20.b'], { value: 1000 });
    meter('DCA25m', 't0.20.a', 'r0.n.2'); // 10 ohm shunt in series
    near(read(t.measure(0.01)), 5 / 1010.05, 1e-3);
  });
  it('voltage divider, and the loading error of a 20 kohm/V meter', () => {
    rails(); t.wire('r0.p.2', 't0.10.a');
    t.part('resistor', ['t0.10.b', 't0.20.b'], { value: 100e3 }); t.part('resistor', ['t0.20.c', 't0.30.c'], { value: 100e3 }); t.wire('t0.30.a', 'r0.n.3');
    meter('DCV2.5', 't0.20.a', 'r0.n.2');
    const Rm = 50e3, par = (100e3 * Rm) / (100e3 + Rm);
    near(read(t.measure(0.01)), (5 * par) / (100e3 + par), 1e-3); // 1.25 V, not 2.5 V
    t.b.meter.range = 'DCV50';
    const Rm2 = 1e6, par2 = (100e3 * Rm2) / (100e3 + Rm2);
    near(read(t.measure(0.01)), (5 * par2) / (100e3 + par2), 1e-3);
  });
  it("Kirchhoff: two sources, two loops", () => {
    t.b.trainer.vpos = 9; rails(); t.wire('m.pv', 't1.1.a'); t.wire('r0.p.3', 't0.1.a');
    t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 1000 }); t.part('resistor', ['t1.1.b', 't1.5.b'], { value: 2200 });
    t.wire('t0.5.a', 't1.5.a'); t.part('resistor', ['t0.5.c', 't0.9.c'], { value: 3300 }); t.wire('t0.9.a', 'r0.n.5');
    t.measure(0.01);
    const V = (5 / 1000 + 9 / 2200) / (1 / 1000 + 1 / 2200 + 1 / 3300);
    near(t.v('t0.5.L') - t.v('r0.n'), V, 1e-3);
  });
  it('reads resistance; COM is positive on ohm ranges so a diode conducts "backwards"', () => {
    t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 4700 }); meter('R100', 't0.1.a', 't0.5.a');
    expect(readingText(RANGE.get('R100')!, read(t.measure(0.01)) / 100)).toBe('4700 Ω');
    t.b.parts = []; t.part('diode', ['t0.1.b', 't0.5.b']);   // anode on the red (+) lead
    expect(read(t.measure(0.01)) / 100).toBeLessThan(0.02);
    t.b.parts = []; t.part('diode', ['t0.5.b', 't0.1.b']);   // anode on COM
    expect(read(t.measure(0.01)) / 100).toBeGreaterThan(0.6);
  });
  it('LED current through 330 ohm is set by its forward voltage', () => {
    rails(); t.wire('r0.p.2', 't0.10.a'); t.part('resistor', ['t0.10.b', 't0.20.b'], { value: 330 });
    const led = t.part('led', ['t0.20.c', 't0.21.c'], { variant: 'red' }); t.wire('t0.21.a', 'r0.n.4');
    near(t.measure(0.01)[led.id].mean, (5 - 1.9) / 330, 0.02);
    led.pins.reverse(); // reversed: dark
    expect(Math.abs(t.measure(0.01)[led.id].mean)).toBeLessThan(1e-4);
  });
  it('a shorted supply limits at 1 A and recovers', () => {
    rails(); const bad = t.wire('r0.p.9', 'r0.n.9');
    let s = t.measure(0.01); near(s.psu0.mean / 0.05, 1, 0.02);
    t.b.cables = t.b.cables.filter((c) => c !== bad); t.part('resistor', ['r0.p.5', 'r0.n.5'], { value: 1000 });
    s = t.measure(0.01); near(t.v('r0.p') - t.v('r0.n'), 5, 1e-3);
  });
  it('a crossing wire that is not plugged in connects nothing', () => {
    rails(); t.cable('jumper', ['r0.p.7', null]); t.part('resistor', ['t2.1.a', 't2.5.a'], { value: 1000 });
    t.measure(0.01); expect(Math.abs(t.v('t2.1.L'))).toBeLessThan(1e-3);
  });
  it('an empty bench and a bench without ground both solve', () => {
    t.apply(); t.run(0.01);
    t.b.trainer.vpos = 5; t.wire('m.pv', 't0.1.a'); t.part('resistor', ['t0.1.b', 't0.5.b'], { value: 1000 }); // open circuit
    t.measure(0.01); near(t.v('t0.5.L') - t.v('m.gnd'), 5, 1e-3);
  });
});
