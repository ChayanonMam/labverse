// docs/ACCURACY.md is written from the same tables the app uses, so the two cannot drift apart.
// After changing a profile or a part: npx vitest run tests/docs.test.ts -u
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { defaultBench } from '../src/labs/electronics/core/types';
import { evaluate } from '../src/labs/electronics/engine/bench-eval';
import { SimCore } from '../src/labs/electronics/engine/simcore';
import create from '../src/labs/electronics/engine/wasm/labspice.mjs';
import { readExperiment, seedBench } from '../src/labs/electronics/exp/format';
import { type Evaluate, Judge, errorPct } from '../src/labs/electronics/exp/grade';
import { PART_LIST, fmt } from '../src/labs/electronics/core/parts';
import { PROFILES } from '../src/labs/electronics/core/profiles';
import { CAL } from '../src/labs/electronics/core/calibration';
import { LIBRARY } from '../src/labs/electronics/exp/library';

const cell = (s: string) => s.replace(/\|/g, '\\|');
it('the accuracy document matches the tables in the app', async () => {
  const L = ['# ความแม่นยำของอุปกรณ์ใน LABVERSE', '', 'ไฟล์นี้สร้างจากตารางเดียวกับที่แอปใช้ (`src/labs/electronics/core/profiles.ts`, `src/labs/electronics/core/parts.ts`) อย่าแก้ด้วยมือ', '',
    'ค่าที่ไม่มีหมายเหตุมาจากเอกสารผู้ผลิตที่ระบุไว้ ค่าที่เขียนว่า **Approximation** คือค่าที่เอกสารไม่ได้ให้ จึงใช้ค่าทั่วไปหรือวัดจากภาพถ่าย', '', 'ยังไม่มีการเทียบกับเครื่องจริง ความแม่นยำที่อ้างได้จึงเป็นความแม่นยำเทียบกับทฤษฎีและเอกสารเท่านั้น'];
  for (const p of PROFILES) { L.push('', `## ${p.name}`, '', `${p.kind} ที่มา: ${p.source}`, '', '| รายการ | ค่าในแอป | สถานะ |', '|---|---|---|', ...p.specs.map((s) => `| ${cell(s.k)} | ${cell(s.v)} | ${s.approx ? `**Approximation** ${cell(s.approx)}` : 'ตามเอกสาร'} |`)); }
  L.push('', '## ค่าคลาดเคลื่อนในโหมดสมจริง', '', 'โหมดสมจริงใช้เครื่องสมมติหนึ่งเครื่องที่ยังอยู่ในพิกัดผู้ผลิต ไม่ใช่ค่าที่วัดจากเครื่องจริง (**Approximation**)', '', '| รายการ | ค่า |', '|---|---|',
    `| อัตราขยายสโคป CH1–CH4 | ${CAL.scopeGain.map((x) => `${((x - 1) * 100).toFixed(1)} %`).join(', ')} |`, `| ออฟเซตสโคป CH1–CH4 (div) | ${CAL.scopeOffset.join(', ')} |`, `| มัลติมิเตอร์ | ${(CAL.meterFs * 100).toFixed(1)} % ของเต็มสเกล |`, `| แอมพลิจูดเครื่องกำเนิดสัญญาณ | ${CAL.genAmp.map((x) => `${((x - 1) * 100).toFixed(1)} %`).join(', ')} |`, `| แหล่งจ่าย +5 V, −5 V | ${[CAL.supply.p5, CAL.supply.n5].map((x) => `${((x - 1) * 100).toFixed(1)} %`).join(', ')} |`);
  L.push('', '## ชิ้นส่วน', '', '| ชิ้นส่วน | พิกัด | ค่าคลาดเคลื่อน | ที่มาของแบบจำลอง |', '|---|---|---|---|', ...PART_LIST.map((d) => `| ${cell(d.name)} | ${cell(d.ratings)} | ${d.tol ? `±${+(d.tol * 100).toFixed(1)} %` : '–'} | ${cell(d.ref)} |`));
  // what the reference circuits really set, so that nothing outside it is claimed
  const all = LIBRARY.flatMap((e) => e.stages.map((_, i) => seedBench(e.stages, i))), span = (v: number[], u: string) => { const o = [...new Set(v)].sort((x, y) => x - y); return !o.length ? '–' : o.length === 1 ? fmt(o[0], u) : `${fmt(o[0], u)} ถึง ${fmt(o.at(-1)!, u)}`; };
  const gen = all.flatMap((b) => (b.gen.power ? b.gen.ch.filter((c) => c.on) : [])), sc = all.filter((b) => b.scope.power), tr = all.filter((b) => b.trainer.power);
  L.push('', '## ช่วงที่ตรวจสอบแล้ว', '', 'นอกช่วงนี้แอปยังทำงานตามแบบจำลองเดียวกัน แต่ไม่มีเทสต์เทียบค่า คลาดเคลื่อนที่วัดได้อยู่ใน `MEASURED.md`', '', '| เครื่อง | วงจรทดสอบ 20 เรื่อง | เทสต์แยก |', '|---|---|---|',
    `| MCP M21-7000A | +5 V, ไฟบวกปรับค่า ${span(tr.filter((b) => b.cables.some((c) => c.ends.some((x) => x.at === 'm.pv'))).map((b) => b.trainer.vpos), 'V')} | ±5 V ที่ 0.5 A ภายใน 1 %, ไฟปรับค่า 0–15 V ทั้งสองขั้วภายใน 0.2 % + 10 mV, จำกัดกระแส 1 A, เครื่องกำเนิดสัญญาณ 20 Hz–20 kHz RMS ภายใน 2 %, เครื่องนับ 2 Hz และ 12.5 kHz |`,
    `| Hantek DSO4104B | ${span(sc.map((b) => b.scope.sdiv), 's')} ต่อช่อง, ${span(sc.flatMap((b) => b.scope.ch.filter((c) => c.on).map((c) => c.vdiv)), 'V')} ต่อช่อง | แบนด์วิดท์ที่ −3 dB, เฟส, คัปปลิง, ทริกเกอร์, การล้นจอ |`,
    `| Hantek HDG3000B | ${span(gen.map((c) => c.freq), 'Hz')}, ${span(gen.map((c) => c.amp), 'V')}pp ${[...new Set(gen.map((c) => c.wave))].join(', ')} | 10 Hz–1 MHz ไซน์ สี่เหลี่ยม แรมป์ RMS ภายใน 3 %, Duty 10–80 %, โหลด 50 Ω |`,
    `| มัลติมิเตอร์ | ย่าน ${[...new Set(all.filter((b) => b.meter.range !== 'OFF').map((b) => b.meter.range))].sort().join(', ')} | อ่านค่าครบทุกย่าน, ผลโหลด, ฟิวส์ |`);
  L.push('', '## เกณฑ์คลาดเคลื่อนของแต่ละการทดลอง', '', 'ชุดทดสอบอัตโนมัติบังคับให้ค่าจาก ngspice และค่าที่อ่านจากเครื่องมือในแอปอยู่ในเกณฑ์นี้เทียบกับทฤษฎี ค่าที่วัดได้จริงอยู่ใน `MEASURED.md`', '', '| ที่ | การทดลอง | รายการ | ทฤษฎี | เกณฑ์ |', '|---|---|---|---|---|', ...LIBRARY.flatMap((e) => e.table.map((l) => `| ${e.no} | ${cell(e.title)} | ${cell(l.label)} | ${fmt(l.theory, l.unit, 4)} | ±${l.tol} % |`)), '');
  await expect(L.join('\n')).toMatchFileSnapshot('../docs/ACCURACY.md');
});

it('the example in the format guide is a working experiment', async () => {
  const e = readExperiment(JSON.parse(readFileSync('docs/example-experiment.json', 'utf8'))), sim = await SimCore.create(create as any), run: Evaluate = async (b, s, p) => evaluate(sim, b, s, p), b = seedBench(e.stages), j = new Judge(e, b);
  for (const v of e.verify) { const r = await j.check(v.check, run); expect(r.ok, `${v.label}: ${r.why}`).toBe(true); }
  const v = await j.measure(e.table[0], run); expect(Math.abs(errorPct(v!, e.table[0].theory))).toBeLessThan(e.table[0].tol);
  const bad = new Judge(e, defaultBench()); expect((await bad.check(e.verify[0].check, run)).ok).toBe(false);
});
