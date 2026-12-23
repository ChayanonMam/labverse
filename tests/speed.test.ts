// How fast each experiment runs on this computer. Off by default; `LAB_SPEED=1 npx vitest run tests/speed.test.ts` writes .toolchain/speed.tsv.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { SimCore } from '../src/labs/electronics/engine/simcore';
import create from '../src/labs/electronics/engine/wasm/labspice.mjs';
import { Runner } from '../src/labs/electronics/engine/runner';
import { finalStage, seedBench } from '../src/labs/electronics/exp/format';
import { LIBRARY } from '../src/labs/electronics/exp/library';

it.skipIf(!process.env.LAB_SPEED)('speed', async () => {
  const sim = await SimCore.create(create as any), L: string[] = [];
  for (const e of LIBRARY) {
    const r = new Runner(sim, () => {}); sim.forgetState(); (sim as any).deck = null; r.apply(seedBench(e.stages, finalStage(e))); r.advance(0.002, 200);
    const t0 = performance.now(), l0 = sim.time; while (performance.now() - t0 < 1200 && sim.time - l0 < 20) r.advance(0.002, 200);
    L.push(`${e.no}\t${e.id}\t${((sim.time - l0) / ((performance.now() - t0) / 1000)).toPrecision(3)}`);
  }
  writeFileSync('.toolchain/speed.tsv', L.join('\n') + '\n');
}, 120000);
