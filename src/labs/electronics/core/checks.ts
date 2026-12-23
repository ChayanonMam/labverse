// Safety and wiring checks. They read the bench and the solved values; they never change either.
import type { Bench, PointId } from './types';
import { PARTS, partLabel } from './parts';
import { CABLE_ENDS, groupOf, pointLabel } from './points';
import { RANGE } from './meterRanges';
import { type Nets, SUPPLY_LIMIT, SUPPLY_R, buildNets } from './netlist';
import type { Frame } from '../engine/protocol';

export interface Issue { key: string; level: 'bad' | 'warn' | 'info'; title: string; text: string; part?: string; cable?: string }
const RAIL = ['+5 V', '−5 V', '0…+15 V', '0…−15 V'];

export function checkBench(b: Bench, f: Frame | null): Issue[] {
  const out: Issue[] = [], add = (key: string, level: Issue['level'], title: string, text: string, o: Partial<Issue> = {}) => out.push({ key, level, title, text, ...o });
  // connectivity is judged with ideal conductors, also in Realistic mode
  const n: Nets = buildNets({ ...b, sim: { ...b.sim, realistic: false } }), net = (p: PointId) => n.find(groupOf(p)), deg = (p: PointId) => n.degree.get(net(p)) ?? 0;
  const st = f?.stats, wired = b.parts.some((p) => p.pins.some(Boolean)) || b.cables.some((c) => c.ends.some((e) => e.at?.startsWith('m.')));
  if (f?.error) add('error', 'bad', 'ตัวจำลองหาคำตอบไม่ได้', `ค่าที่แสดงถูกหยุดไว้ ไม่มีการแทนค่า: ${f.error}`);
  if (b.trainer.power && st) for (let i = 0; i < 4; i++) { const a = Math.abs(st[`psu${i}`]?.mean ?? 0) / SUPPLY_R; if (a > SUPPLY_LIMIT * 0.97) add(`psu${i}`, 'bad', `แหล่งจ่าย ${RAIL[i]} จำกัดกระแสที่ 1 A`, 'โหลดกินกระแสเกินพิกัดหรือมีการลัดวงจร ปิดเครื่องแล้วตรวจสายก่อน'); }
  if (!b.trainer.power && wired && b.parts.some((p) => p.pins.some(Boolean))) add('off', 'info', 'เครื่อง M21 ยังปิดอยู่', 'ต่อวงจรให้เสร็จแล้วกดสวิตช์ POWER');
  for (const p of b.parts) {
    const d = PARTS.get(p.type)!, name = partLabel(p);
    if (p.damaged) { add(`dmg${p.id}`, 'bad', `${name} เสียหาย`, `${p.damaged} เปลี่ยนตัวใหม่ได้จากเมนูของชิ้นส่วน`, { part: p.id }); continue; }
    if (!p.pins.some(Boolean)) continue;
    const hot = f?.hot[p.id]; if (hot && hot > 1) add(`hot${p.id}`, 'bad', `${name} ทำงานเกินพิกัด`, `สูงกว่าพิกัด ${hot.toFixed(1)} เท่า ถ้าปล่อยไว้จะเสียหาย`, { part: p.id });
    if (d.flex && p.pins.every(Boolean) && net(p.pins[0]!) === net(p.pins[1]!)) add(`sh${p.id}`, 'warn', `${name} ถูกลัดวงจร`, `ขาทั้งสองอยู่บนจุดต่อเดียวกัน (${pointLabel(p.pins[0]!)})`, { part: p.id });
    if (d.pkg === 'dip') {
      const v = d.pins.findIndex((x) => /^V(CC|\+|DD)$/.test(x)), g = d.pins.findIndex((x) => /^(GND|V-|V−)$/.test(x));
      if (p.pins.every(Boolean)) for (const [i, l] of [[v, d.pins[v]], [g, d.pins[g]]] as [number, string][]) if (i >= 0 && deg(p.pins[i]!) < 2) add(`vcc${p.id}${i}`, 'warn', `${d.name} ยังไม่ได้ต่อขา ${l}`, `ขา ${i + 1} ต้องต่อไฟเลี้ยงก่อนชิปจึงจะทำงาน`, { part: p.id });
    }
  }
  for (const c of f?.clash ?? []) { const [a, i] = c.a.split(':'), [q, j] = c.b.split(':'), A = b.parts.find((p) => p.id === a), B = b.parts.find((p) => p.id === q); if (A && B) add(`cl${c.a}${c.b}`, 'warn', 'เอาต์พุตสองตัวต่อชนกัน', `${PARTS.get(A.type)!.name} ขา ${i} กับ ${PARTS.get(B.type)!.name} ขา ${j} ขับจุดเดียวกัน`, { part: a }); }
  const fl = (f?.floating ?? []).filter((x) => b.parts.some((p) => p.id === x.part)); if (fl.length) { const by = new Map<string, number[]>(); for (const x of fl) by.set(x.part, [...(by.get(x.part) ?? []), x.pin]); for (const [id, pins] of by) { const p = b.parts.find((q) => q.id === id)!; add(`fl${id}`, 'info', `${PARTS.get(p.type)!.name} มีอินพุตลอย`, `ขา ${pins.sort((x, y) => x - y).join(', ')} ไม่ได้ต่อ ตระกูล LS จะอ่านเป็น HIGH`, { part: id }); } }
  // probes and earth reference
  for (const c of b.cables) {
    const [a, t, g] = c.ends;
    if ((c.kind === 'probe' || c.kind === 'bncclip') && a.at && t.at) {
      const inst = a.at.startsWith('s.') || a.at.startsWith('g.');
      if (!g.at && inst && !b.cables.some((o) => o !== c && o.ends[2]?.at && o.ends[0].at && !o.ends[0].at.startsWith('m.') && n.degree.has(net(o.ends[2].at)))) add(`gnd${c.id}`, 'warn', `${CABLE_ENDS[c.kind][0].label} ที่ ${pointLabel(a.at)} ยังไม่ต่อกราวด์`, 'เครื่องวัดกับวงจรไม่มีจุดอ้างอิงร่วมกัน ค่าที่เห็นจึงเชื่อถือไม่ได้', { cable: c.id });
    }
    const ch = /^s\.ch(\d)$/.exec(a.at ?? ''); if (c.kind === 'probe' && ch && b.scope.power) { const k = b.scope.ch[+ch[1] - 1]; if (k.on && k.probe !== c.atten) add(`att${c.id}`, 'warn', `CH${ch[1]} ตั้ง Probe ${k.probe}X แต่โพรบอยู่ที่ ${c.atten}X`, `แรงดันบนจอผิดไป ${k.probe > c.atten! ? k.probe / c.atten! : c.atten! / k.probe} เท่า ปรับสวิตช์ที่โพรบหรือเมนูช่องให้ตรงกัน`, { cable: c.id }); }
    if (c.ends.filter((e) => e.at).length === 1 && c.kind === 'jumper') add(`open${c.id}`, 'info', 'สายต่อค้างปลายเดียว', `ปลายที่เสียบอยู่: ${pointLabel(c.ends.find((e) => e.at)!.at!)}`, { cable: c.id });
  }
  if (!b.meter.fuse) add('fuse', 'bad', 'ฟิวส์มิเตอร์ขาด', 'กระแสเกิน 0.5 A ในย่านวัดกระแสหรือโอห์ม เปลี่ยนฟิวส์ได้ที่เมนูมิเตอร์');
  const r = RANGE.get(b.meter.range)!, m = st?.dmm;
  if (m && b.meter.fuse) {
    if (r.kind === 'dcv' && m.mean < -0.03 * r.fs) add('rev', 'warn', 'ต่อมิเตอร์กลับขั้ว', 'เข็มตีกลับไปทางซ้ายของศูนย์ สลับสายวัดแดงกับดำ');
    if ((r.kind === 'dcv' ? Math.abs(m.mean) : r.kind === 'acv' ? m.abs * 1.11 : 0) > 1.05 * r.fs) add('over', 'warn', 'มิเตอร์เกินสเกล', 'เปลี่ยนไปย่านที่สูงกว่าทันที');
    if (r.kind === 'ohm' && b.trainer.power) add('ohm', 'info', 'กำลังวัดความต้านทานขณะเครื่องเปิดอยู่', 'ถ้าจุดที่วัดมีไฟ ค่าที่ได้จะผิด ปิดเครื่องหรือถอดชิ้นส่วนออกมาวัด');
  }
  const rank = { bad: 0, warn: 1, info: 2 }; return out.sort((x, y) => rank[x.level] - rank[y.level]);
}
