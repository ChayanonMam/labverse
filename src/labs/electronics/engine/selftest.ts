// Proof that the solver runs on this very device: a divider whose answer is known, solved by ngspice in a worker.
import type { EngineCheck } from '@sdk';
import { defaultBench } from '../core/types';
import { SimClient } from './client';

export async function selfTest(): Promise<EngineCheck> {
  const t = performance.now(), sim = new SimClient(0), b = defaultBench(), r = (id: string, a: string, z: string) => ({ id, type: 'resistor', value: 1000, tol: 1, pins: [a, z] });
  b.trainer.power = true; b.parts.push(r('a', 'm.p5', 't0.10.a'), r('b', 't0.10.b', 'm.gnd'));
  let late = 0; const stop = new Promise<never>((_, no) => { sim.on((m) => { if (m.t === 'fatal') no(new Error(m.message)); }); late = window.setTimeout(() => no(new Error('ตัวจำลองไม่ตอบภายใน 30 วินาที')), 30000); });
  try {
    const v = (await Promise.race([sim.evaluate(b, [{ settle: 0.01, window: 0.01 }], [['t0.10.c', 'm.gnd'], ['m.p5', 'm.gnd']]), stop]))[0], mid = v[0]?.mean, top = v[1]?.mean;
    if (mid === undefined || top === undefined) throw new Error('ตัวจำลองไม่คืนค่า');
    const ok = Math.abs(mid / 2.5 - 1) < 0.01; return { ok, ms: performance.now() - t, detail: `แบ่งไฟ ${top.toFixed(3)} V ด้วย 1 kΩ สองตัว คำนวณได้ ${mid.toFixed(4)} V ค่าตามทฤษฎี 2.5 V` };
  } catch (e) { return { ok: false, ms: performance.now() - t, detail: (e as Error).message }; } finally { clearTimeout(late); sim.dispose(); }
}
