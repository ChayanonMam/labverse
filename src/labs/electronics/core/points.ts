// Everything a plug can go into, besides breadboard holes.
// Trainer positions are centimetres from the top-left corner of the M21-7000A panel, read off the
// vendor's product photo (Approximation, about +-3 mm). W x D from the data sheet: 334 x 258 mm.
import type { Connector, PointId } from './types';
import { holeLabel, holeOf } from './board';

export const PANEL = { w: 33.4, d: 25.8, h: 9.5, boardX: 18.15, boardZ: 12.0 };

export type JackType = 'hole' | 'banana' | 'bnc';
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
export const jackOf = (p: PointId): JackType => TERMINAL.get(p)?.jack ?? 'hole';

const FITS: Record<Connector, JackType> = { pin: 'hole', clip: 'hole', banana: 'banana', bnc: 'bnc' };
export const fits = (c: Connector, p: PointId) => FITS[c] === jackOf(p);

export function pointLabel(p: PointId): string {
  if (p === 'earth') return 'กราวด์ของเครื่องวัด';
  if (p === 'm.gnd') return 'M21 GND';
  const x = TERMINAL.get(p);
  if (!x) return holeLabel(p);
  const d = { trainer: 'M21', scope: 'สโคป', gen: 'เครื่องกำเนิดสัญญาณ', meter: 'มิเตอร์' }[x.device];
  const pot = /^m\.pot(\d)$/.exec(p);
  return `${d} ${pot ? (+pot[1] <= 3 ? 'POT 100k ขา ' : 'POT 1k ขา ') : ''}${/^m\.led/.test(p) ? 'LED ' : /^m\.d1/.test(p) ? 'D1-' : /^m\.d2/.test(p) ? 'D2-' : ''}${x.label}`;
}

export const CABLE_ENDS: Record<string, { conn: Connector; label: string }[]> = {
  jumper: [{ conn: 'pin', label: 'ปลาย 1' }, { conn: 'pin', label: 'ปลาย 2' }],
  probe: [{ conn: 'bnc', label: 'BNC' }, { conn: 'clip', label: 'ปลายโพรบ' }, { conn: 'clip', label: 'คลิปกราวด์' }],
  bncclip: [{ conn: 'bnc', label: 'BNC' }, { conn: 'clip', label: 'คลิปแดง' }, { conn: 'clip', label: 'คลิปดำ' }],
  testlead: [{ conn: 'banana', label: 'ปลั๊กบานานา' }, { conn: 'clip', label: 'ปลายวัด' }],
  banana: [{ conn: 'banana', label: 'บานานา 1' }, { conn: 'banana', label: 'บานานา 2' }],
  bnc: [{ conn: 'bnc', label: 'BNC 1' }, { conn: 'bnc', label: 'BNC 2' }],
};
