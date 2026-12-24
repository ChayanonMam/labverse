// Words for the beginner: how to handle the connector in the hand, and what a connection just made does electrically.
// They describe what is on the bench. They never say whether it is what a worksheet asks for.
import type { Bench, Cable, PointId } from './types';
import { CABLE_ENDS, connOf, deviceOf, jackOf, pointLabel } from './points';
import { isGround } from './place';

/** what to do with the connector in the hand */
export function handHint(c: Cable, i: number): string {
  const k = connOf(c, i), g = isGround(c, i);
  if (k === 'bnc') return c.kind === 'probe' ? 'เล็งช่อง BNC ของสโคปที่จะใช้ เช่น CH1 แล้วปล่อยให้เสียบ' : 'เล็งช่อง BNC ให้ตรงแล้วปล่อยให้เสียบ';
  if (k === 'banana') return 'เล็งช่องบานานาให้ตรง แล้วดันปลั๊กเข้าจนสุด';
  if (k === 'pin') return 'เล็งรูบนบอร์ดหรือขั้วของ M21 แล้วเสียบลงตรงๆ';
  if (k === 'tip') return 'แตะปลายโลหะที่ขาอุปกรณ์หรือจุดวัด ค่าจะขึ้นระหว่างที่แตะอยู่';
  if (g) return 'คีบกราวด์ของวงจร เช่น GND ของ M21 เพื่อให้มีจุดอ้างอิงร่วมกัน';
  return k === 'hook' ? 'เกี่ยวตะขอที่ขาอุปกรณ์หรือจุดวัด' : 'คีบขาอุปกรณ์หรือโลหะเปลือย ปากคีบจะปิดเมื่อปล่อย';
}
/** what is joined to what now that this end is on */
export function explain(b: Bench, c: Cable, i: number): string | null {
  const at = c.ends[i].at; if (!at) return null; const k = connOf(c, i), where = pointLabel(at, b);
  if (c.ends[i].loose) return `ดันหัว BNC เข้า ${where} แล้ว แต่หน้าสัมผัสยังไม่ถึงกันจนกว่าจะหมุนล็อก`;
  if (k === 'bnc') {
    const d = deviceOf(at), sh = d === 'trainer' ? 'ขั้ว BNC GND ของ M21' : 'กราวด์ของเครื่อง'; if (d === 'scope') return `แกนกลางต่อเข้าอินพุต ${where} เปลือกโลหะต่อกับ${sh}`;
    if (d === 'gen') return `แกนกลางรับสัญญาณจาก ${where} เปลือกโลหะต่อกับ${sh}`; return `แกนกลางต่อกับ ${where} เปลือกโลหะต่อกับ${sh}`;
  }
  if (isGround(c, i)) return `กราวด์ของหัว BNC ต่อกับ ${where} แล้ว`;
  if (c.kind === 'probe') return `ปลายโพรบอ่านแรงดันที่ ${where} เทียบกับคลิปกราวด์`;
  if (c.kind === 'testlead') return at === 'd.com' ? 'ช่อง COM เป็นจุดอ้างอิงของมิเตอร์ ปกติใช้สายดำ' : at === 'd.pos' ? 'ช่อง VΩmA รับค่าที่จะวัด ปกติใช้สายแดง' : `ปลายวัดแตะ ${where}`;
  const j = i === 0 ? 1 : 0, other = c.ends[j]?.at; return other ? `${pointLabel(other, b)} กับ ${where} ต่อถึงกันแล้ว` : jackOf(at) === 'lead' || c.ends.length === 2 ? `ปลายนี้ต่อกับ ${where} แล้ว เหลืออีกปลาย` : `${CABLE_ENDS[c.kind][i].label} ต่อกับ ${where} แล้ว`;
}
/** other ends still lying loose, for the words "next" */
export const loose = (c: Cable) => c.ends.flatMap((e, i) => (e.at ? [] : [i]));
/** where an end is, in words */
export const whereIs = (b: Bench, c: Cable, i: number, at: PointId | null = c.ends[i].at) => (at ? `${pointLabel(at, b)}${c.ends[i].loose ? ' ยังไม่ล็อก' : ''}` : 'วางอยู่บนโต๊ะ');
