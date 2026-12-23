// Scripted runs on a private engine instance. Used by graders: the circuit the user built is driven
// and measured electrically, so any equivalent wiring passes.
import type { Bench, PointId } from '../core/types';
import type { Stat } from '../core/parts';
import { buildDeck } from '../core/netlist';
import { groupOf } from '../core/points';
import { type SimCore, pickMaxStep } from './simcore';
import type { AcResult, EvalStep } from './protocol';

export function setPath(o: any, path: string, v: unknown) {
  const k = path.split('.'), last = k.pop()!;
  for (const x of k) o = o[x];
  o[last] = v;
}

export function evaluate(sim: SimCore, src: Bench, steps: EvalStep[], pairs: [PointId, PointId][], limitMs = 12000): (Stat | null)[][] {
  const b = structuredClone(src), out: (Stat | null)[][] = [];
  sim.forgetState(); sim.realistic = b.sim.realistic; sim.random = () => 0.9;
  (sim as any).deck = null;
  const t0 = performance.now();
  const go = (dt: number) => {
    const end = sim.time + dt, left = limitMs - (performance.now() - t0);
    if (!sim.advance(end, left)) throw new Error(sim.error ?? 'stopped');
    if (sim.time < end - 1e-12 && !sim.error) throw new Error('วงจรสลับเร็วเกินกว่าจะจำลองให้จบในเวลาที่กำหนด');
  };
  // edges are counted at TTL level first; a signal that swings elsewhere gets a threshold in its own middle
  const thr = pairs.map(() => ({ thr: 1.4, hyst: 0.3 }));
  for (const s of steps) {
    for (const [k, v] of Object.entries(s.set ?? {})) setPath(b, k, v);
    const d = buildDeck(b);
    pairs.forEach(([p, q], i) => {
      const x = d.nets[groupOf(p)], y = d.nets[groupOf(q)];
      if (x && y) d.monitors.push({ key: `#${i}`, a: x, b: y, ...thr[i] });
    });
    sim.setDeck(d, pickMaxStep(d, s.window));
    if (sim.error) throw new Error(sim.error);
    go(s.settle);
    sim.clearStats();
    go(s.window);
    let st = sim.stats(), moved = false;
    pairs.forEach((_, i) => { const q = st[`#${i}`]; if (!q || q.edges || q.max - q.min < 0.02) return; thr[i] = { thr: (q.max + q.min) / 2, hyst: (q.max - q.min) * 0.2 }; moved = true; });
    if (moved) { sim.setDeck({ ...d, monitors: d.monitors.map((m) => (m.key[0] === '#' ? { ...m, ...thr[+m.key.slice(1)] } : m)) }, pickMaxStep(d, s.window)); sim.clearStats(); go(s.window); st = sim.stats(); }
    out.push(pairs.map((_, i) => st[`#${i}`] ?? null));
  }
  return out;
}

/** small-signal response V(out)/V(ref) with every signal source replaced by 1 V AC */
export function bode(sim: SimCore, b: Bench, out: PointId, ref: PointId, f0: number, f1: number): AcResult {
  sim.realistic = b.sim.realistic;
  const d = buildDeck(b, { ac: true });
  const n = [out, ref].map((p) => d.nets[groupOf(p)]);
  if (!n[0] || !n[1]) throw new Error('จุดวัดไม่ได้ต่ออยู่กับวงจร');
  const r = sim.ac(d, n, f0, f1, 30);
  (sim as any).deck = null;
  const [o, i] = r.v;
  if (!o || !i) throw new Error('ไม่มีผลที่จุดวัด');
  const mag: number[] = [], phase: number[] = [];
  let prev = 0;
  r.f.forEach((_, k) => {
    const [a, c] = o[k], [e, g] = i[k], den = e * e + g * g;
    const x = (a * e + c * g) / den, y = (c * e - a * g) / den;
    mag.push(20 * Math.log10(Math.hypot(x, y)));
    let p = (Math.atan2(y, x) * 180) / Math.PI;
    if (k) p += 360 * Math.round((prev - p) / 360);
    prev = p; phase.push(p);
  });
  return { f: r.f, mag, phase };
}
