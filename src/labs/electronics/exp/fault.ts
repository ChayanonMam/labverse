// Troubleshooting mode: takes the finished circuit and hides one fault in it. A fault counts only if the
// circuit really stops doing its job, which the simulator decides, so there is always something to find.
import type { Bench } from '../core/types';
import { offsetHole } from '../core/board';
import { partLabel } from '../core/parts';
import { groupOf, pointLabel } from '../core/points';
import { type Experiment, finalStage, seedBench } from './format';
import { type Evaluate, Judge } from './grade';

export interface Fault { bench: Bench; /** told only after the circuit works again */ answer: string }

export function candidates(b: Bench, rnd: () => number): { apply: (n: Bench) => void; answer: string }[] {
  const out: { apply: (n: Bench) => void; answer: string }[] = [];
  b.cables.forEach((c, i) => {
    if (c.kind !== 'jumper') return; const [p, q] = c.ends.map((e) => e.at!);
    out.push({ apply: (n) => { n.cables[i].broken = true; }, answer: `สายจาก ${pointLabel(p)} ไป ${pointLabel(q)} ขาดใน` });
    const k = c.ends.findIndex((e) => /^t\d/.test(e.at!)); if (k < 0) return; const h = c.ends[k].at!, m = offsetHole(h, rnd() < 0.5 ? 1 : -1, 0);
    const taken = (x: string) => b.cables.some((o) => o.ends.some((e) => e.at === x)) || b.parts.some((o) => o.pins.includes(x));
    if (m && !taken(m) && groupOf(m) !== groupOf(h)) out.push({ apply: (n) => { n.cables[i].ends[k].at = m; }, answer: `สายจาก ${pointLabel(c.ends[1 - k].at!)} เสียบผิดแถวไปหนึ่งช่อง ที่ ${pointLabel(m)}` });
  });
  b.parts.forEach((p, i) => {
    out.push({ apply: (n) => { n.parts[i].fault = 'open'; }, answer: `${partLabel(p)} เสีย (วงจรภายในขาด)` });
    if (p.type === 'resistor' || p.type === 'cap' || p.type === 'elco') out.push({ apply: (n) => { n.parts[i].fault = 0.1; }, answer: `${partLabel(p)} มีค่าจริงเพียงหนึ่งในสิบของที่พิมพ์ไว้` });
    if (p.type === 'diode' || p.type === 'led') out.push({ apply: (n) => { n.parts[i].pins.reverse(); }, answer: `${partLabel(p)} ต่อกลับขั้ว` });
  });
  return out;
}

export async function makeFault(e: Experiment, run: Evaluate, rnd: () => number = Math.random): Promise<Fault | null> {
  const good = seedBench(e.stages, finalStage(e)), list = candidates(good, rnd); good.trainer.power = false;
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  for (const f of list) { const bench = structuredClone(good); f.apply(bench); if (!(await working(e, bench, run))) return { bench, answer: f.answer }; }
  return null;
}
/** the circuit does everything the experiment asks, whatever its wiring looks like */
export async function working(e: Experiment, b: Bench, run: Evaluate): Promise<boolean> {
  const j = new Judge(e, b); for (const v of e.verify) if (!(await j.check(v.check, run)).ok) return false; return true;
}
