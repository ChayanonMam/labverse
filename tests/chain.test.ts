// The circuit wired by hand in the 3D lab: NE555 -> 74LS161 -> 74LS47 -> common-anode display.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Bench } from '../src/labs/electronics/core/types';
import { Runner } from '../src/labs/electronics/engine/runner';
import { TestBench } from './bench';

const DIGIT: Record<string, number> = { abcdef: 0, bc: 1, abdeg: 2, abcdg: 3, bcfg: 4, acdfg: 5, cdefg: 6, abc: 7, abcdefg: 8, abcfg: 9, deg: 10, cdg: 11, bfg: 12, adfg: 13, defg: 14, '': 15 };

test('555 clocks a counter and decoder; every digit appears in order at the calculated rate', async () => {
  const b = JSON.parse(readFileSync('tests/fixtures/counter555.json', 'utf8')) as Bench;
  const { sim } = await TestBench.create();
  const r = new Runner(sim, () => {});
  r.apply(b);
  const seg = b.parts.find((p) => p.type === 'segCA')!.id, seen: [number, number][] = [];
  const t0 = process.cpuUsage(); // processor time, so other programs on the machine do not matter
  while (sim.time < 9.5) {
    r.advance(0.016, 1e9);
    expect(sim.error).toBeNull();
    const on = [...'abcdefg'].filter((s) => (r.stats?.[`${seg}.${s}`]?.min ?? 0) > 4e-3).join('');
    const settled = [...'abcdefg'].every((s) => { const m = r.stats?.[`${seg}.${s}`]; return !m || m.min > 4e-3 || m.max < 1e-3; });
    if (settled && DIGIT[on] !== undefined && seen.at(-1)?.[0] !== DIGIT[on]) seen.push([DIGIT[on], sim.time]);
  }
  expect(seen.length).toBeGreaterThanOrEqual(17);
  for (let i = 1; i < seen.length; i++) expect(seen[i][0]).toBe((seen[i - 1][0] + 1) % 16);
  const RA = 10e3, RB = 68e3, C = 4.7e-6, T = Math.LN2 * (RA + 2 * RB) * C;
  const measured = (seen.at(-1)![1] - seen[1][1]) / (seen.length - 2);
  expect(Math.abs(measured / T - 1)).toBeLessThan(0.02);
  // keeps its place in real time with a wide margin on a desktop computer
  const u = process.cpuUsage(t0);
  expect((u.user + u.system) / 9.5e6).toBeLessThan(0.5);
}, 40000);
