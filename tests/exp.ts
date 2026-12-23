// Runs the reference solution of an experiment through every check the application would make.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { SimCore } from '../src/labs/electronics/engine/simcore';
import create from '../src/labs/electronics/engine/wasm/labspice.mjs';
import { evaluate } from '../src/labs/electronics/engine/bench-eval';
import { Runner } from '../src/labs/electronics/engine/runner';
import { defaultBench } from '../src/labs/electronics/core/types';
import { type Experiment, finalStage, readExperiment, seedBench } from '../src/labs/electronics/exp/format';
import { type Evaluate, Judge, errorPct, gradeExam, readInstrument } from '../src/labs/electronics/exp/grade';
import { makeFault, working } from '../src/labs/electronics/exp/fault';
import type { Row } from '../src/labs/electronics/state/project';

const rows = (e: Experiment): Row[] => e.table.map((l) => ({ id: l.key, t: 0, label: l.label, value: l.theory, unit: l.unit, source: 'sim', theory: l.theory, note: '', key: l.key }));
export function suite(list: Experiment[]) {
  let sim: SimCore, run: Evaluate; const errs: string[] = [];
  beforeAll(async () => { sim = await SimCore.create(create as any); run = async (b, s, p) => evaluate(sim, b, s, p); });
  afterAll(() => { if (errs.length) console.log(errs.join('\n')); if (process.env.LAB_REPORT) writeFileSync(`.toolchain/measured-${list[0].id}.tsv`, errs.join('\n') + '\n'); });
  describe.each(list.map((e) => [e.id, e] as const))('%s', (_, e) => {
    it('survives being written to a file and read back', () => { const r = readExperiment(JSON.parse(JSON.stringify(e))); expect(r.steps.length).toBe(e.steps.length); expect(r.table).toEqual(e.table); });
    it('every step is satisfied by its reference bench', async () => {
      const bad: string[] = [];
      for (const [i, s] of e.steps.entries()) { const off = s.need.some((c) => c.k === 'is' && c.path === 'trainer.power' && c.eq === false), b = seedBench(e.stages, s.stage ?? 0); if (off) b.trainer.power = false; const j = new Judge(e, b, rows(e)); for (const c of s.need) { const r = await j.check(c, run); if (!r.ok) bad.push(`step ${i + 1} ${JSON.stringify(c).slice(0, 90)}: ${r.why}`); } }
      expect(bad).toEqual([]);
    });
    it('the finished circuit passes and an empty bench does not', async () => {
      const j = new Judge(e, seedBench(e.stages, finalStage(e))), z = new Judge(e, defaultBench());
      for (const v of e.verify) { const r = await j.check(v.check, run); expect(r.ok, `${v.label}: ${r.why}`).toBe(true); }
      const no = await Promise.all(e.verify.map((v) => z.check(v.check, run))); expect(no.some((r) => !r.ok)).toBe(true); for (const r of no) if (!r.ok) expect(r.why).not.toBe('');
    });
    it('theory, solver and instruments agree', async () => {
      const bad: string[] = [];
      for (const l of e.table) {
        const b = seedBench(e.stages, l.stage ?? 0), v = await new Judge(e, b).measure(l, run); if (l.how) { if (v === null) bad.push(`${l.key}: no value`); else { const p = errorPct(v, l.theory); errs.push(`${e.id}\t${l.key}\ttheory ${l.theory}\tsolver ${+v.toPrecision(5)}\t${p.toFixed(2)} %\t${l.unit}`); if (Math.abs(p) > l.tol) bad.push(`${l.key}: solver ${v} theory ${l.theory}`); } }
        if (!l.from) continue; const slow = b.scope.sdiv >= 0.1; const r = new Runner(sim, () => {}); sim.forgetState(); (sim as any).deck = null; r.apply(b); r.advance(slow ? 9 : e.id === 'rectifier' ? 2 : l.from.startsWith('counter') ? 0.5 : l.from === 'meter' ? 0.5 : Math.max(0.03, 40 * b.scope.sdiv), Infinity);
        const g = readInstrument(l.from, b, r.frame()); if (typeof g === 'string') bad.push(`${l.key}: ${g}`); else { const p = errorPct(g.value, l.theory); errs.push(`${e.id}\t${l.key}\ttheory ${l.theory}\t${l.from} ${+g.value.toPrecision(5)}\t${p.toFixed(2)} %\t${l.unit}`); if (Math.abs(p) > l.tol) bad.push(`${l.key}: ${l.from} ${g.value} theory ${l.theory}`); }
      }
      expect(bad).toEqual([]);
    });
    it('exam gives full marks to the solution and few to an empty bench', async () => {
      const g = await gradeExam(e, seedBench(e.stages, finalStage(e)), rows(e), run); expect(g.score, JSON.stringify(g.items.filter((x) => !x.ok))).toBe(100);
      expect((await gradeExam(e, defaultBench(), [], run)).score).toBeLessThanOrEqual(10);
    });
    it('a hidden fault stops the circuit', async () => {
      let k = 7; const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647), f = await makeFault(e, run, rnd);
      if (!e.stages[finalStage(e)].parts && !e.stages[finalStage(e)].base) { return; } expect(f, 'no fault found').not.toBeNull(); expect(await working(e, f!.bench, run)).toBe(false);
    });
  });
}
