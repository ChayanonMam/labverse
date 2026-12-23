import create from '../src/labs/electronics/engine/wasm/labspice.mjs';
import { SimCore, pickMaxStep } from '../src/labs/electronics/engine/simcore';
import { type Bench, type CableKind, type Part, defaultBench } from '../src/labs/electronics/core/types';
import { buildDeck } from '../src/labs/electronics/core/netlist';
import { PARTS } from '../src/labs/electronics/core/parts';
import { offsetHole } from '../src/labs/electronics/core/board';

export class TestBench {
  b: Bench = defaultBench();
  private n = 0;
  constructor(public sim: SimCore) { this.b.trainer.power = true; }
  static async create() { const s = await SimCore.create(create as any); s.random = () => 0.9; return new TestBench(s); }
  /** two-lead part between two points, or a package anchored at pin 1 */
  part(type: string, at: string | string[], o: Partial<Part> = {}): Part {
    const def = PARTS.get(type)!;
    const pins = Array.isArray(at) ? at : def.foot.map(([r, c]) => offsetHole(at, r, c));
    const p: Part = { id: `u${++this.n}`, type, pins, tol: 1, value: def.def, ...o };
    this.b.parts.push(p);
    return p;
  }
  cable(kind: CableKind, ends: (string | null)[], o: object = {}) { this.b.cables.push({ id: `k${++this.n}`, kind, color: '#f00', ends: ends.map((at) => ({ at })), ...o }); return this.b.cables.at(-1)!; }
  wire(a: string, b: string) { return this.cable('jumper', [a, b]); }
  deck() { return buildDeck(this.b); }
  apply(window: number | null = null) {
    const d = this.deck();
    this.sim.realistic = this.b.sim.realistic;
    const r = this.sim.setDeck(d, pickMaxStep(d, window));
    if (this.sim.error) throw new Error(this.sim.error);
    return r;
  }
  run(dt: number) { if (!this.sim.advance(this.sim.time + dt)) throw new Error(this.sim.error ?? 'stopped'); }
  /** settle for dt, then collect statistics over dt2 */
  measure(dt: number, dt2 = dt) { this.apply(); this.run(dt); this.sim.clearStats(); this.run(dt2); return this.sim.stats(); }
  v(point: string) { const n = this.deck().nets; const g = Object.keys(n).find((k) => k === point); return this.sim.value(g ? n[g] : point); }
}
