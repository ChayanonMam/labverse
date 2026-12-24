// Everything a plug can go into, besides breadboard holes.
// Trainer positions are centimetres from the top-left corner of the M21-7000A panel, read off the
// vendor's product photo (Approximation, about +-3 mm). W x D from the data sheet: 334 x 258 mm.
import { type Bench, type Cable, type CableKind, type Connector, type PointId, mated } from './types';
import { PARTS, partLabel } from './parts';
import { holeLabel, holeOf } from './board';

export const PANEL = { w: 33.4, d: 25.8, h: 9.5, boardX: 18.15, boardZ: 12.0 };

export type JackType = 'hole' | 'banana' | 'bnc' | 'lead';
export interface Terminal {
  id: PointId; label: string; x: number; z: number; jack: JackType;
  /** electrical group; terminals with the same group are the same conductor */
  group: string; color?: 'red' | 'black' | 'green';
  device: 'trainer' | 'scope' | 'gen' | 'meter';
}

const T: Terminal[] = [];
const t = (id: string, label: string, x: number, z: number, group = id, color: Terminal['color'] = 'red', jack: JackType = 'hole') =>
  T.push({ id, label, x, z, jack, group, color, device: 'trainer' });

// DC power supply
t('m.p5', '+5V', 7.9, 4.0); t('m.gnd1', 'GND', 7.9, 4.6, 'm.gnd', 'black'); t('m.n5', '-5V', 7.9, 5.2);
t('m.pv', '0~+15V', 7.9, 6.0); t('m.gnd2', 'GND', 7.9, 6.6, 'm.gnd', 'black'); t('m.nv', '0~-15V', 7.9, 7.2);
// potentiometers: 1-2-3 is 100k, 4-5-6 is 1k (wiper is 2 and 5)
for (let i = 1; i <= 6; i++) t(`m.pot${i}`, `${i}`, 7.9, i <= 3 ? 8.8 + (i - 1) * 0.6 : 10.8 + (i - 4) * 0.5);
// universal counter
t('m.cnt', 'INPUT', 7.9, 15.3); t('m.gnd3', 'GND', 7.9, 15.9, 'm.gnd', 'black');
// function generator
t('m.fg', 'OUTPUT', 7.9, 18.4); t('m.gnd4', 'GND', 7.9, 19.0, 'm.gnd', 'black'); t('m.ttl', 'TTL', 7.9, 19.6);
// data switches SW15 (left) .. SW0 (right)
for (let i = 0; i < 16; i++) t(`m.sw${i}`, `SW${i}`, 10.4 + (15 - i) * 1.035, 21.95);
// LED inputs 0-7 and 8-15
for (let i = 0; i < 16; i++) t(`m.led${i}`, `${i}`, i < 8 ? 28.2 : 29.1, 3.75 + (i % 8) * 0.46);
// BCD displays
'abcd'.split('').forEach((c, i) => { t(`m.d1${c}`, c.toUpperCase(), 28.2, 8.55 + i * 0.44); t(`m.d2${c}`, c.toUpperCase(), 28.2, 10.6 + i * 0.44); });
// adapters
t('m.agnd', 'BNC GND', 28.2, 13.15, 'm.agnd', 'black');
['1.BNC', '2.BNC', '3.BANANA', '4.BANANA'].forEach((l, i) => t(`m.ad${i + 1}`, l, 28.2, 13.7 + i * 0.55));
t('m.bnc1', 'BNC 1', 31.6, 13.0, 'm.ad1', undefined, 'bnc'); t('m.bnc2', 'BNC 2', 31.6, 14.25, 'm.ad2', undefined, 'bnc');
t('m.ban3', 'BANANA 3', 31.6, 15.35, 'm.ad3', 'red', 'banana'); t('m.ban4', 'BANANA 4', 31.6, 16.2, 'm.ad4', 'black', 'banana');
// speaker
t('m.spk1', 'SPK', 28.2, 17.5); t('m.spk2', 'SPK', 28.2, 18.3);
// pulse switches
[['m.pan', 'A\u0305'], ['m.pa', 'A'], ['m.pbn', 'B\u0305'], ['m.pb', 'B']].forEach(([id, l], i) => t(id, l, 28.2, 20.3 + i * 0.55));

const dev = (device: Terminal['device'], id: string, label: string, x: number, y: number, jack: JackType, group = id, color?: Terminal['color']) =>
  T.push({ id, label, x, z: y, jack, group, color, device });
// Instrument jacks: x from the left edge, z measured down the front panel, cm.
for (let i = 0; i < 4; i++) dev('scope', `s.ch${i + 1}`, `CH${i + 1}`, 21.5 + i * 2.2, 12.2, 'bnc');
dev('scope', 's.ext', 'EXT TRIG', 30.35, 12.2, 'bnc');
dev('scope', 's.cal', 'PROBE COMP', 9.0, 12.3, 'hole'); dev('scope', 's.calg', '\u23DA', 9.75, 12.3, 'hole', 'earth', 'black');
dev('gen', 'g.ch1', 'GEN CH1', 19.55, 8.15, 'bnc'); dev('gen', 'g.ch2', 'GEN CH2', 21.75, 8.15, 'bnc');
dev('meter', 'd.com', 'COM', 2.0, 13.2, 'banana', 'd.com', 'black'); dev('meter', 'd.pos', 'V\u03A9mA', 7.2, 13.2, 'banana', 'd.pos', 'red');

export const TERMINALS = T;
export const TERMINAL = new Map(T.map((x) => [x.id, x]));

/** Electrical groups of a point: signal conductor and, for BNC, the shell. */
export function groupOf(p: PointId): string {
  if (p === 'earth' || p === 'm.gnd') return p; // conductors that have no single socket of their own
  if (p[0] === '@') return p; // joined by buildNets to the hole the leg stands in, or to what the other connector is on
  const h = holeOf(p);
  if (h) return h.group;
  const x = TERMINAL.get(p);
  if (!x) throw new Error(`unknown point ${p}`);
  return x.group;
}
export function shellOf(p: PointId): string {
  // Mains-powered instruments tie their BNC shells to protective earth; the trainer's adapters do not.
  return p.startsWith('m.') ? 'm.agnd' : 'earth';
}
export const jackOf = (p: PointId): JackType => (p[0] === '@' ? 'lead' : TERMINAL.get(p)?.jack ?? 'hole');
/** the bare leg of a component as a place to clip on */
export const leadPoint = (part: string, pin: number): PointId => `@${part}.${pin + 1}`;
/** the bare metal of a connector as a place to clip on */
export const wirePoint = (cable: string, end: number): PointId => `@${cable}:${end}`;
export const wireOf = (p: PointId) => { const m = /^@(.+):(\d+)$/.exec(p); return m && { cable: m[1], end: +m[2] }; };
export const leadOf = (p: PointId) => { if (p[0] !== '@' || wireOf(p)) return null; const i = p.lastIndexOf('.'); return { part: p.slice(1, i), pin: +p.slice(i + 1) - 1 }; };
/** instrument a terminal belongs to; holes and trainer sockets are on the trainer */
export const deviceOf = (p: PointId) => (p[0] === '@' ? null : TERMINAL.get(p)?.device ?? 'trainer');

// A clip, hook or needle at a hole stands for one on a short test pin pushed into that hole, as is done on a real breadboard.
const FITS: Record<Connector, JackType[]> = { pin: ['hole'], clip: ['hole', 'lead'], hook: ['hole', 'lead'], tip: ['hole', 'lead'], banana: ['banana'], bnc: ['bnc'] };
/** a connector whose metal another clip can close on. A coaxial plug shows only its shell. */
export const bares = (c: Connector) => c !== 'bnc';
/** the shapes go together. Says nothing about whether the connection makes sense. */
export const fits = (c: Connector, p: PointId) => FITS[c].includes(jackOf(p));
export const grips = (c: Connector) => c === 'clip' || c === 'hook' || c === 'tip';

export function pointLabel(p: PointId, b?: Bench): string {
  const w = wireOf(p); if (w) { const c = b?.cables.find((x) => x.id === w.cable); return c?.ends[w.end] ? `${CABLE_ENDS[c.kind][w.end].label} ของ${cableName(b!, c)}` : 'ปลายสายอื่น'; }
  const l = leadOf(p); if (l) { const q = b?.parts.find((x) => x.id === l.part); return q ? `ขา ${PARTS.get(q.type)!.pins[l.pin]} ของ ${partLabel(q)}` : 'ขาอุปกรณ์'; }
  if (p === 'earth') return 'กราวด์ของเครื่องวัด';
  if (p === 'm.gnd') return 'M21 GND';
  const x = TERMINAL.get(p);
  if (!x) return holeLabel(p);
  const d = { trainer: 'M21', scope: 'สโคป', gen: 'เครื่องกำเนิดสัญญาณ', meter: 'มิเตอร์' }[x.device];
  const pot = /^m\.pot(\d)$/.exec(p);
  return `${d} ${pot ? (+pot[1] <= 3 ? 'POT 100k ขา ' : 'POT 1k ขา ') : ''}${/^m\.led/.test(p) ? 'LED ' : /^m\.d1/.test(p) ? 'D1-' : /^m\.d2/.test(p) ? 'D2-' : ''}${x.label}`;
}

export const CABLE_ENDS: Record<CableKind, { conn: Connector; label: string }[]> = {
  jumper: [{ conn: 'pin', label: 'ปลาย 1' }, { conn: 'pin', label: 'ปลาย 2' }],
  probe: [{ conn: 'bnc', label: 'BNC' }, { conn: 'hook', label: 'ปลายโพรบ' }, { conn: 'clip', label: 'คลิปกราวด์' }],
  bncclip: [{ conn: 'bnc', label: 'BNC' }, { conn: 'clip', label: 'คลิปแดง' }, { conn: 'clip', label: 'คลิปดำ' }],
  testlead: [{ conn: 'banana', label: 'ปลั๊กบานานา' }, { conn: 'tip', label: 'ปลายวัด' }],
  banana: [{ conn: 'banana', label: 'บานานา 1' }, { conn: 'banana', label: 'บานานา 2' }],
  bnc: [{ conn: 'bnc', label: 'BNC 1' }, { conn: 'bnc', label: 'BNC 2' }],
  croc: [{ conn: 'clip', label: 'ปากคีบ 1' }, { conn: 'clip', label: 'ปากคีบ 2' }],
  grabber: [{ conn: 'hook', label: 'มินิแกรบเบอร์ 1' }, { conn: 'hook', label: 'มินิแกรบเบอร์ 2' }],
};
/** connector type of an end as it is now: a probe without its spring hook is a needle */
export const connOf = (c: Cable, i: number): Connector => (c.kind === 'probe' && i === 1 && c.bare ? 'tip' : CABLE_ENDS[c.kind][i].conn);

/** the metal of loose or seated connectors that something is clipped to */
export const gripped = (b: Bench): Set<PointId> => new Set(b.cables.flatMap((c) => c.ends.flatMap((e) => (e.at && wireOf(e.at) ? [e.at] : []))));
/** what an end touches: the point it is on, or its own metal when it lies free and something is clipped to it; null when it touches nothing */
export const contact = (c: Cable, i: number, g: Set<PointId>): PointId | null => { const e = c.ends[i]; if (mated(e)) return e.at; const p = wirePoint(c.id, i); return e && !e.at && g.has(p) ? p : null; };

/** What is in the cable drawer. Lengths are of the flexible part in centimetres; the first is the usual one. */
export interface CableInfo { th: string; en: string; use: string; fits: string; example: string; len: number[]; color?: string; /** where it goes in the example picture */ show: [PointId, PointId, PointId?] }
export const CABLE_INFO: Record<CableKind, CableInfo> = {
  probe: { th: 'โพรบสโคป 1X/10X', en: 'Passive oscilloscope probe', use: 'วัดรูปคลื่นที่จุดใดก็ได้ในวงจร มีสวิตช์ลดทอน 1X/10X ตะขอสปริง และคลิปกราวด์แยกปลาย', fits: 'BNC ของสโคป, ขาอุปกรณ์, ปลายสายอื่น, จุดวัดบนบอร์ด, ขั้ว PROBE COMP', example: 'เสียบ BNC ที่ CH1 เกี่ยวปลายที่จุดวัด แล้วคีบกราวด์ที่ GND ของวงจร', len: [75, 120], color: '#ffe14a', show: ['s.ch1', 's.cal', 's.calg'] },
  bnc: { th: 'สาย BNC–BNC', en: 'BNC to BNC coaxial cable', use: 'ส่งสัญญาณระหว่างเครื่องมือโดยตรง แกนกลางเป็นสัญญาณ เปลือกเป็นกราวด์', fits: 'BNC ของสโคป เครื่องกำเนิดสัญญาณ และ M21', example: 'ต่อ GEN CH1 เข้า CH1 ของสโคปเพื่อดูสัญญาณตรงจากเครื่อง', len: [60, 100], color: '#1c1e20', show: ['g.ch1', 's.ch1'] },
  bncclip: { th: 'สาย BNC ปากคีบคู่', en: 'BNC to dual alligator clips', use: 'ป้อนสัญญาณจากเครื่องกำเนิดเข้าวงจร คลิปแดงคือสัญญาณ คลิปดำคือกราวด์', fits: 'BNC ทุกเครื่อง, ปลายโพรบและปลายสายอื่น, ขาอุปกรณ์, จุดวัดบนบอร์ด', example: 'เสียบ BNC ที่ GEN CH1 คีบแดงที่อินพุตวงจร คีบดำที่ GND หรือคีบแดงกับปลายโพรบ คีบดำกับคลิปกราวด์ของโพรบ เพื่อดูสัญญาณตรง', len: [55, 90], color: '#c02a2a', show: ['g.ch1', 'm.cnt', 'm.gnd3'] },
  testlead: { th: 'สายวัดมัลติมิเตอร์', en: 'Multimeter test lead', use: 'ปลายเข็มแตะจุดวัด ใช้คู่กันแดงกับดำ', fits: 'ช่องบานานาของมิเตอร์, ขาอุปกรณ์, ปลายสายอื่น, จุดวัดบนบอร์ด', example: 'ปลั๊กแดงที่ VΩmA ปลั๊กดำที่ COM แล้วแตะสองจุดที่จะวัด', len: [60, 100], show: ['d.pos', 'm.p5'] },
  banana: { th: 'สายปลั๊กบานานา', en: 'Banana plug cable, 4 mm', use: 'ต่อระหว่างช่องบานานา ใช้กับแรงดันและกระแส', fits: 'ช่องบานานาของมิเตอร์และ M21', example: 'ต่อ BANANA 3 ของ M21 ไปช่องของมิเตอร์', len: [45, 80], show: ['d.pos', 'm.ban3'] },
  croc: { th: 'สายปากคีบ', en: 'Alligator clip lead', use: 'คีบขาอุปกรณ์หรือโลหะเปลือยเพื่อต่อชั่วคราว', fits: 'ขาอุปกรณ์, ปลายสายอื่น, จุดวัดบนบอร์ด, ขั้วบน M21', example: 'คีบขาตัวต้านทานสองตัวให้ต่อถึงกันโดยไม่ต้องเสียบบอร์ด', len: [35, 60], show: ['@r1.2', '@r2.1'] },
  jumper: { th: 'สายจัมเปอร์', en: 'Breadboard jumper wire', use: 'ต่อรูบนบอร์ดกับขั้วของ M21 สายแกนแข็งตัดตามระยะ', fits: 'รูบนบอร์ดทดลองและขั้วเสียบสายของ M21', example: 'จากขั้ว +5V ไปรางไฟแดงของบอร์ด', len: [40], show: ['m.p5', 't0.5.a'] },
  grabber: { th: 'สายมินิแกรบเบอร์', en: 'Mini grabber test lead', use: 'ตะขอเล็กเกี่ยวขาไอซีและขาอุปกรณ์ที่ชิดกัน', fits: 'ขาอุปกรณ์, ปลายสายอื่น, จุดวัดบนบอร์ด, ขั้วบน M21', example: 'เกี่ยวขาไอซีไปยังช่อง LED ลอจิกของ M21', len: [25, 45], show: ['@u1.12', 'm.led0'] },
};
/** which one of its kind this is, counting from one */
export const ordinal = (b: Bench, c: Cable) => c.no ?? b.cables.filter((x) => x.kind === c.kind).indexOf(c) + 1;
export const cableName = (b: Bench, c: Cable) => `${CABLE_INFO[c.kind].th} ${ordinal(b, c)}`;
