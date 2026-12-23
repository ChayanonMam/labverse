// Component registry. To add a part: describe pins, footprint, ratings and an emit() that writes its
// electrical model. "ref" names the public data sheet the pin-out and ratings follow; model curves
// that are not from a data sheet are marked (approx).
import type { Part } from './types';
import { type Emit, LsChip, num } from './emit';

export interface Stat { T: number; mean: number; rms: number; abs: number; min: number; max: number; duty: number; edges: number; freq: number; last: number; /** lab time of the first and last rising edge */ t0: number; t1: number }
export type StatOf = (key: string) => Stat | undefined;

export interface EmitCtx { e: Emit; id: string; val: number; node: (pin: number) => string; used: (pin: number) => boolean }
export interface PartDef {
  type: string; name: string; th: string;
  cat: 'passive' | 'semi' | 'ic' | 'output' | 'switch';
  pkg: 'axial' | 'diode' | 'disc' | 'elco' | 'coil' | 'led' | 'to92' | 'dip' | 'seg' | 'tact' | 'slide' | 'trim' | 'buzzer' | 'speaker';
  /** pin names, pin 1 first */
  pins: string[];
  /** hole offsets from pin 1 as [rows, column pitches] */
  foot: [number, number][];
  /** leads may be moved one at a time */
  flex?: boolean;
  unit?: string; values?: number[]; def?: number;
  variants?: { key: string; label: string; color?: string }[];
  tol?: number;
  ratings: string; ref: string;
  emit: (c: EmitCtx, p: Part) => void;
  /** >1 means beyond the absolute rating; sustained overload destroys the part */
  stress?: (p: Part, s: StatOf) => { k: number; why: string } | null;
}

const VT = 0.025852;
const line2 = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [i, 0]);
/** DIP numbering: down the left side (column e), up the right side (column f) */
export const dip = (n: number, w = 3): [number, number][] => Array.from({ length: n }, (_, i) => (i < n / 2 ? [i, 0] : [n - 1 - i, w]));
const decade = (lo: number, hi: number, e12: number[]) => {
  const out: number[] = [];
  for (let d = lo; d <= hi; d++) for (const m of e12) out.push(+(m * 10 ** d).toPrecision(3));
  return out;
};
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

const LED = {
  red: { label: 'แดง', color: '#ff3b30', vf: 1.9 }, green: { label: 'เขียว', color: '#34d15b', vf: 2.1 },
  yellow: { label: 'เหลือง', color: '#ffcf33', vf: 2.05 }, blue: { label: 'น้ำเงิน', color: '#3b7bff', vf: 3.0 }, white: { label: 'ขาว', color: '#f4f6ff', vf: 3.0 },
} as const;
export const LED_COLORS: Record<string, { label: string; color: string; vf: number }> = LED;
/** forward voltage is specified at 10 mA; the exponential slope is approximate */
function ledModel(e: Emit, key: string) {
  const n = 2, rs = 3, vf = LED_COLORS[key].vf;
  const is = 0.01 / (Math.exp((vf - 0.01 * rs) / (n * VT)) - 1);
  return e.model(`led_${key}`, `d(is=${num(is)} n=${n} rs=${rs} bv=5.5 ibv=10u cjo=15p)`);
}
const DIODES: Record<string, { def: string; imax: number; label: string }> = {
  '1N4148': { label: '1N4148 (สัญญาณ)', imax: 0.45, def: 'd(is=2.52n rs=.568 n=1.752 cjo=4p m=.4 tt=20n bv=100 ibv=100u)' },
  '1N4007': { label: '1N4007 (เรียงกระแส)', imax: 3, def: 'd(is=7.02767n rs=0.0341512 n=1.80803 eg=1.05743 xti=5 bv=1000 ibv=5e-8 cjo=1e-11 vj=0.7 m=0.5 fc=0.5 tt=1e-7)' },
};
const ZENERS: Record<string, number> = { '3V3': 3.3, '5V1': 5.1, '9V1': 9.1, '12V': 12 };

const gate2 = (type: string, name: string, kind: 'and' | 'nand' | 'or' | 'nor' | 'xor', map: [number, number, number][], pins: string, icc: number, delay: number, ref: string): PartDef => ({
  type, name, th: name, cat: 'ic', pkg: 'dip', pins: pins.split(' '), foot: dip(14), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V', ref,
  emit({ e, id, node, used }) {
    const u = new LsChip(e, id, node, used, 14, 7, icc);
    for (const [a, b, y] of map) if (used(y)) u.out(y, u.gate(kind, [u.in(a), u.in(b)], undefined, delay));
    u.finish();
  },
  stress: vccStress,
});
function vccStress(p: Part, s: StatOf) {
  const v = s(`${p.id}.vcc`);
  if (!v) return null;
  if (v.min < -0.8) return { k: 5, why: 'จ่ายไฟกลับขั้ว VCC/GND' };
  return { k: v.max / 7, why: `VCC สูงถึง ${v.max.toFixed(1)} V เกินพิกัด 7 V` };
}
const STD = '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC';
const STDMAP: [number, number, number][] = [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]];

export const SEG7 = [
  0b1111110, 0b0110000, 0b1101101, 0b1111001, 0b0110011, 0b1011011, 0b0011111, 0b1110000,
  0b1111111, 0b1110011, 0b0001101, 0b0011001, 0b0100011, 0b1001011, 0b0001111, 0b0000000,
]; // a b c d e f g, patterns of the 74LS47 (6 without top bar, 9 without tail)

const DEFS: PartDef[] = [
  {
    type: 'resistor', name: 'Resistor', th: 'ตัวต้านทาน', cat: 'passive', pkg: 'axial', pins: ['1', '2'], foot: [[0, 0], [4, 0]], flex: true,
    unit: 'Ω', values: decade(0, 6, E12).concat(1e7), def: 1000, tol: 0.05, ratings: '¼ W, ±5 %', ref: 'IEC 60062 (รหัสสี), พิกัด ¼ W ทั่วไป',
    emit: ({ e, id, val, node }) => { e.Rv(id, node(1), node(2), val); e.mon(id, node(1), node(2)); },
    stress: (p, s) => {
      const v = s(p.id); if (!v) return null;
      const w = v.rms ** 2 / (p.value ?? 1000);
      return { k: w / 0.5, why: `กำลัง ${w.toFixed(2)} W เกินพิกัด ¼ W มาก` };
    },
  },
  {
    type: 'cap', name: 'Capacitor', th: 'ตัวเก็บประจุ', cat: 'passive', pkg: 'disc', pins: ['1', '2'], foot: line2(3).filter((_, i) => i !== 1), flex: true,
    unit: 'F', values: [22e-12, 1e-10, 4.7e-10, 1e-9, 2.2e-9, 4.7e-9, 1e-8, 2.2e-8, 4.7e-8, 1e-7, 2.2e-7, 4.7e-7], def: 1e-7, tol: 0.1, ratings: '50 V, ±10 %', ref: 'เซรามิก X7R ทั่วไป',
    emit: ({ e, id, val, node }) => e.C(id, node(1), node(2), val),
  },
  {
    type: 'elco', name: 'Electrolytic', th: 'ตัวเก็บประจุอิเล็กโทรไลต์', cat: 'passive', pkg: 'elco', pins: ['+', '−'], foot: [[0, 0], [1, 0]], flex: true,
    unit: 'F', values: [1e-6, 2.2e-6, 4.7e-6, 1e-5, 2.2e-5, 4.7e-5, 1e-4, 2.2e-4, 4.7e-4, 1e-3], def: 1e-5, tol: 0.2, ratings: '25 V, มีขั้ว, ±20 %', ref: 'อะลูมิเนียมอิเล็กโทรไลต์ทั่วไป; ESR 0.5 Ω และกระแสรั่ว (approx)',
    emit: ({ e, id, val, node }) => {
      if (e.realistic) { e.R(`${id}s`, node(1), `${id}i`, 0.5); e.C(id, `${id}i`, node(2), val); e.R(`${id}l`, `${id}i`, node(2), Math.max(1e5, 50 / val)); } else e.C(id, node(1), node(2), val);
      e.mon(id, node(1), node(2));
    },
    stress: (p, s) => {
      const v = s(p.id); if (!v) return null;
      return v.mean < 0 ? { k: -v.mean / 1.5, why: `ต่อกลับขั้ว ${v.mean.toFixed(1)} V` } : { k: v.max / 30, why: `แรงดัน ${v.max.toFixed(0)} V เกินพิกัด 25 V` };
    },
  },
  {
    type: 'inductor', name: 'Inductor', th: 'ตัวเหนี่ยวนำ', cat: 'passive', pkg: 'coil', pins: ['1', '2'], foot: [[0, 0], [4, 0]], flex: true,
    unit: 'H', values: [1e-5, 4.7e-5, 1e-4, 4.7e-4, 1e-3, 4.7e-3, 1e-2, 1e-1], def: 1e-2, tol: 0.1, ratings: '±10 %', ref: 'ความต้านทานขดลวด 8√(L/1 mH) Ω (approx)',
    emit: ({ e, id, val, node }) => { e.L(id, node(1), `${id}i`, val); e.R(`${id}s`, `${id}i`, node(2), 8 * Math.sqrt(val / 1e-3)); },
  },
  {
    type: 'pot', name: 'Trimmer', th: 'ตัวต้านทานปรับค่า', cat: 'passive', pkg: 'trim', pins: ['1', 'W', '3'], foot: line2(3),
    unit: 'Ω', values: [1e3, 5e3, 1e4, 5e4, 1e5, 1e6], def: 1e4, tol: 0.2, ratings: '½ W', ref: 'ทริมพอตเซอร์เม็ตทั่วไป แบบเชิงเส้น',
    emit: ({ e, id, val, node }, p) => { const k = p.state ?? 0.5; e.Rv(`${id}a`, node(1), node(2), val * k + 1); e.Rv(`${id}b`, node(2), node(3), val * (1 - k) + 1); },
  },
  {
    type: 'switch', name: 'Slide switch', th: 'สวิตช์เลื่อน SPDT', cat: 'switch', pkg: 'slide', pins: ['A', 'COM', 'B'], foot: line2(3), ratings: '0.3 A', ref: 'สวิตช์เลื่อน 3 ขา 2.54 mm ทั่วไป',
    emit: ({ e, id, node }, p) => { e.Rv(`sw_${id}a`, node(1), node(2), p.state ? 1e10 : 0.05); e.Rv(`sw_${id}b`, node(2), node(3), p.state ? 0.05 : 1e10); },
  },
  {
    type: 'button', name: 'Push button', th: 'สวิตช์กด', cat: 'switch', pkg: 'tact', pins: ['1', '2', '3', '4'], foot: [[0, 0], [0, 3], [2, 0], [2, 3]], ratings: '50 mA 12 V', ref: 'แท็กต์สวิตช์ 6×6 mm; ขา 1–2 และ 3–4 ต่อถึงกันภายใน',
    emit: ({ e, id, node }, p) => { e.R(`${id}x`, node(1), node(2), 0.02); e.R(`${id}y`, node(3), node(4), 0.02); e.Rv(`sw_${id}`, node(1), node(3), p.state ? 0.05 : 1e10); },
  },
  {
    type: 'led', name: 'LED', th: 'ไดโอดเปล่งแสง', cat: 'output', pkg: 'led', pins: ['A', 'K'], foot: [[0, 0], [1, 0]], flex: true,
    variants: Object.entries(LED).map(([key, v]) => ({ key, label: v.label, color: v.color })), ratings: 'IF 20 mA, สูงสุด 30 mA, VR 5 V', ref: 'LED 5 mm ทั่วไป; VF ที่ 10 mA, ความชันกราฟ (approx)',
    emit: ({ e, id, node }, p) => { e.R(`${id}s`, node(1), `${id}i`, 1); e.raw(`d_${id} ${id}i ${node(2)} ${ledModel(e, p.variant ?? 'red')}`); e.mon(id, node(1), `${id}i`); },
    stress: (p, s) => { const i = s(p.id); return i ? { k: i.abs / 0.05, why: `กระแสเฉลี่ย ${(i.abs * 1e3).toFixed(0)} mA เกินพิกัด 30 mA` } : null; },
  },
  {
    type: 'diode', name: 'Diode', th: 'ไดโอด', cat: 'semi', pkg: 'diode', pins: ['A', 'K'], foot: [[0, 0], [4, 0]], flex: true,
    variants: Object.entries(DIODES).map(([key, v]) => ({ key, label: v.label })), ratings: '1N4148: 200 mA 100 V, 1N4007: 1 A 1000 V', ref: '1N4148 / 1N400x data sheets; พารามิเตอร์ SPICE ที่เผยแพร่ทั่วไป',
    emit: ({ e, id, node }, p) => { const k = p.variant ?? '1N4007'; e.R(`${id}s`, node(1), `${id}i`, 0.02); e.raw(`d_${id} ${id}i ${node(2)} ${e.model(`d${k}`, DIODES[k].def)}`); e.mon(id, node(1), `${id}i`); },
    stress: (p, s) => { const i = s(p.id); const a = i ? i.abs / 0.02 : 0; return { k: a / DIODES[p.variant ?? '1N4007'].imax, why: `กระแส ${a.toFixed(2)} A เกินพิกัด` }; },
  },
  {
    type: 'zener', name: 'Zener diode', th: 'ซีเนอร์ไดโอด', cat: 'semi', pkg: 'diode', pins: ['A', 'K'], foot: [[0, 0], [4, 0]], flex: true,
    variants: Object.keys(ZENERS).map((key) => ({ key, label: key.replace('V', '.').replace(/\.$/, '') + ' V' })), ratings: '1 W', ref: '1N47xx data sheet; ความต้านทานซีเนอร์ (approx)',
    emit: ({ e, id, node }, p) => {
      const k = p.variant ?? '5V1';
      e.R(`${id}s`, node(1), `${id}i`, 0.05); e.mon(id, node(1), `${id}i`); e.mon(`${id}.v`, node(1), node(2));
      e.raw(`d_${id} ${id}i ${node(2)} ${e.model(`dz${k}`, `d(is=1n n=1.6 rs=2 bv=${ZENERS[k]} ibv=20m cjo=100p)`)}`);
    },
    stress: (p, s) => { const i = s(p.id), v = s(`${p.id}.v`); const w = i && v ? (i.abs / 0.05) * v.abs : 0; return { k: w / 2, why: `กำลัง ${w.toFixed(1)} W เกินพิกัด 1 W` }; },
  },
  {
    type: 'bjt', name: 'BJT', th: 'ทรานซิสเตอร์ BJT', cat: 'semi', pkg: 'to92', pins: ['E', 'B', 'C'], foot: line2(3),
    variants: [{ key: '2N3904', label: '2N3904 (NPN)' }, { key: '2N3906', label: '2N3906 (PNP)' }], ratings: 'IC 200 mA, 625 mW, VCEO 40 V', ref: '2N3904 / 2N3906 data sheets; โมเดล SPICE ที่เผยแพร่ทั่วไป',
    emit: ({ e, id, node }, p) => {
      const pnp = p.variant === '2N3906';
      const m = pnp
        ? e.model('q2n3906', 'pnp(is=1.41f xti=3 eg=1.11 vaf=18.7 bf=180.7 ne=1.5 ise=0 ikf=80m xtb=1.5 br=4.977 nc=2 isc=0 ikr=0 rc=2.5 cjc=9.728p mjc=.5776 vjc=.75 fc=.5 cje=8.063p mje=.3677 vje=.75 tr=33.42n tf=179.3p itf=.4 vtf=4 xtf=6 rb=10)')
        : e.model('q2n3904', 'npn(is=6.734f xti=3 eg=1.11 vaf=74.03 bf=416.4 ne=1.259 ise=6.734f ikf=66.78m xtb=1.5 br=.7371 nc=2 isc=0 ikr=0 rc=1 cjc=3.638p mjc=.3085 vjc=.75 fc=.5 cje=4.493p mje=.2593 vje=.75 tr=239.5n tf=301.2p itf=.4 vtf=4 xtf=2 rb=10)');
      e.R(`${id}s`, node(3), `${id}c`, 0.1); e.raw(`q_${id} ${id}c ${node(2)} ${node(1)} ${m}`);
      e.mon(id, node(3), `${id}c`); e.mon(`${id}.ce`, node(3), node(1)); e.mon(`${id}.be`, node(2), node(1));
    },
    stress: (p, s) => {
      const i = s(p.id), v = s(`${p.id}.ce`); if (!i || !v) return null;
      const a = i.abs / 0.1, w = a * v.abs;
      return a / 0.3 > w / 1 ? { k: a / 0.3, why: `IC ${(a * 1e3).toFixed(0)} mA เกินพิกัด 200 mA` } : { k: w, why: `กำลังสูญเสีย ${w.toFixed(2)} W เกินพิกัด 0.625 W` };
    },
  },
  {
    type: 'mosfet', name: 'MOSFET 2N7000', th: 'มอสเฟต N-channel', cat: 'semi', pkg: 'to92', pins: ['S', 'G', 'D'], foot: line2(3), ratings: 'ID 200 mA, VDS 60 V, 400 mW', ref: '2N7000 data sheet; โมเดล VDMOS (approx)',
    emit: ({ e, id, node }) => {
      e.R(`${id}s`, node(3), `${id}d`, 0.1);
      e.raw(`m_${id} ${id}d ${node(2)} ${node(1)} ${e.model('m2n7000', 'vdmos(rg=3 vto=1.6 rd=0 rs=.75 rb=.14 kp=.17 mtriode=1.25 cgdmax=80p cgdmin=12p cgs=50p cjo=50p is=.04p)')}`);
      e.mon(id, node(3), `${id}d`); e.mon(`${id}.ds`, node(3), node(1));
    },
    stress: (p, s) => { const i = s(p.id), v = s(`${p.id}.ds`); if (!i || !v) return null; const a = i.abs / 0.1; return { k: Math.max(a / 0.4, (a * v.abs) / 0.8), why: `กระแส ID ${(a * 1e3).toFixed(0)} mA หรือกำลังเกินพิกัด` }; },
  },
  gate2('74LS00', '74LS00 Quad NAND', 'nand', STDMAP, STD, 2.4e-3, 10, 'TI SN74LS00 (SDLS025)'),
  gate2('74LS02', '74LS02 Quad NOR', 'nor', [[2, 3, 1], [5, 6, 4], [8, 9, 10], [11, 12, 13]], '1Y 1A 1B 2Y 2A 2B GND 3A 3B 3Y 4A 4B 4Y VCC', 2.4e-3, 10, 'TI SN74LS02 (SDLS027)'),
  {
    type: '74LS04', name: '74LS04 Hex inverter', th: '74LS04 Hex inverter', cat: 'ic', pkg: 'dip', pins: '1A 1Y 2A 2Y 3A 3Y GND 4Y 4A 5Y 5A 6Y 6A VCC'.split(' '), foot: dip(14), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V', ref: 'TI SN74LS04 (SDLS029)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 14, 7, 3.6e-3);
      for (const [a, y] of [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]]) if (used(y)) u.out(y, u.gate('inverter', [u.in(a)]));
      u.finish();
    }, stress: vccStress,
  },
  gate2('74LS08', '74LS08 Quad AND', 'and', STDMAP, STD, 4.4e-3, 10, 'TI SN74LS08 (SDLS033)'),
  gate2('74LS32', '74LS32 Quad OR', 'or', STDMAP, STD, 4.9e-3, 14, 'TI SN74LS32 (SDLS100)'),
  gate2('74LS86', '74LS86 Quad XOR', 'xor', STDMAP, STD, 6.1e-3, 12, 'TI SN74LS86A (SDLS124)'),
  {
    type: '74LS74', name: '74LS74 Dual D flip-flop', th: '74LS74 Dual D flip-flop', cat: 'ic', pkg: 'dip', pins: '1CLR̅ 1D 1CLK 1PRE̅ 1Q 1Q̅ GND 2Q̅ 2Q 2PRE̅ 2CLK 2D 2CLR̅ VCC'.split(' '), foot: dip(14), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V, fmax 25 MHz', ref: 'TI SN74LS74A (SDLS119)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 14, 7, 4e-3);
      for (const [n, d, ck, pre, clr, q, qn] of [[1, 2, 3, 4, 1, 5, 6], [2, 12, 11, 10, 13, 9, 8]]) {
        if (!used(q) && !used(qn)) continue;
        const [Q, QN] = u.dff(`f${n}`, u.in(d), u.in(ck), u.in(pre), u.in(clr), 20);
        u.out(q, Q); u.out(qn, QN);
      }
      u.finish();
    }, stress: vccStress,
  },
  {
    type: '74LS138', name: '74LS138 3-to-8 decoder', th: '74LS138 3-to-8 decoder', cat: 'ic', pkg: 'dip', pins: 'A B C G̅2A G̅2B G1 Y7 GND Y6 Y5 Y4 Y3 Y2 Y1 Y0 VCC'.split(' '), foot: dip(16), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V', ref: 'TI SN74LS138 (SDLS014)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 16, 8, 6.3e-3);
      const y = u.lut([3, 2, 1, 6, 4, 5].map((p) => u.in(p)), 8, ([c, b, a, g1, g2a, g2b]) => Array.from({ length: 8 }, (_, k) => (g1 && !g2a && !g2b && k === c * 4 + b * 2 + a ? 0 : 1)), 20);
      [15, 14, 13, 12, 11, 10, 9, 7].forEach((p, k) => u.out(p, y[k]));
      u.finish();
    }, stress: vccStress,
  },
  {
    type: '74LS151', name: '74LS151 8-to-1 multiplexer', th: '74LS151 8-to-1 multiplexer', cat: 'ic', pkg: 'dip', pins: 'D3 D2 D1 D0 Y W G̅ GND C B A D7 D6 D5 D4 VCC'.split(' '), foot: dip(16), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V', ref: 'TI SN74LS151 (SDLS054)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 16, 8, 6e-3);
      const sel = [9, 10, 11].map((p) => u.in(p)), g = u.in(7), d = [4, 3, 2, 1, 15, 14, 13, 12].map((p) => u.in(p));
      const half = [0, 1].map((h) => u.lut([sel[1], sel[2], ...d.slice(h * 4, h * 4 + 4)], 1, ([b, a, ...x]) => [x[b * 2 + a]], 10)[0]);
      const [y, w] = u.lut([g, sel[0], half[0], half[1]], 2, ([gn, c, lo, hi]) => { const v = gn ? 0 : c ? hi : lo; return [v, v ? 0 : 1]; }, 12);
      u.out(5, y); u.out(6, w); u.finish();
    }, stress: vccStress,
  },
  {
    type: '74LS161', name: '74LS161 4-bit counter', th: '74LS161 4-bit counter', cat: 'ic', pkg: 'dip', pins: 'CLR̅ CLK A B C D ENP GND LOAD̅ ENT QD QC QB QA RCO VCC'.split(' '), foot: dip(16), ratings: 'VCC 4.75–5.25 V, สูงสุด 7 V, fmax 25 MHz', ref: 'TI SN74LS161A (SDLS060)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 16, 8, 19e-3);
      const clr = u.in(1), clk = u.in(2), load = u.in(9), en = u.gate('and', [u.in(7), u.in(10)], undefined, 5);
      const q = [0, 1, 2, 3].map((k) => `q_${id}_q${k}`);
      [3, 4, 5, 6].forEach((p, k) => {
        const d = u.lut([load, u.in(p), en, q[k], ...q.slice(0, k)], 1, ([ld, din, c, me, ...lower]) => [ld ? me ^ (c && lower.every(Boolean) ? 1 : 0) : din], 5)[0];
        u.dff(`q${k}`, d, clk, 'done', clr, 18);
        u.out(14 - k, q[k]);
      });
      if (used(15)) u.out(15, u.gate('and', [u.in(10), ...q], undefined, 15));
      u.finish();
    }, stress: vccStress,
  },
  {
    type: '74LS47', name: '74LS47 BCD-to-7-segment', th: '74LS47 BCD-to-7-segment', cat: 'ic', pkg: 'dip', pins: 'B C LT̅ BI̅/RBO̅ RBI̅ D A GND e d c b a g f VCC'.split(' '), foot: dip(16), ratings: 'VCC 4.75–5.25 V, เอาต์พุตคอลเลกเตอร์เปิด 24 mA', ref: 'TI SN74LS47 (SDLS111)',
    emit({ e, id, node, used }) {
      const u = new LsChip(e, id, node, used, 16, 8, 7e-3);
      const y = u.lut([3, 4, 5, 6, 2, 1, 7].map((p) => u.in(p)), 7, ([lt, bi, rbi, d, c, b, a]) => {
        const n = d * 8 + c * 4 + b * 2 + a;
        const pat = !bi ? 0 : !lt ? 127 : !rbi && n === 0 ? 0 : SEG7[n];
        return Array.from({ length: 7 }, (_, k) => ((pat >> (6 - k)) & 1 ? 0 : 1));
      }, 40);
      [13, 12, 11, 10, 9, 15, 14].forEach((p, k) => u.out(p, y[k], true));
      u.finish();
    }, stress: vccStress,
  },
  {
    type: 'NE555', name: 'NE555 Timer', th: 'NE555 ไทเมอร์', cat: 'ic', pkg: 'dip', pins: 'GND TRIG OUT RESET̅ CTRL THR DISCH VCC'.split(' '), foot: dip(8), ratings: 'VCC 4.5–16 V, เอาต์พุต 200 mA', ref: 'TI NE555 (SLFS022); แบบจำลองเชิงพฤติกรรม (approx)',
    emit({ e, id, node }) {
      e.digital = true;
      const [G, TR, O, RS, CV, TH, DI, V] = [1, 2, 3, 4, 5, 6, 7, 8].map(node), x = `${id}x`;
      e.R(`${id}1`, V, CV, 5e3); e.R(`${id}2`, CV, x, 5e3); e.R(`${id}3`, x, G, 5e3); e.R(`${id}q`, V, G, 5e3);
      e.R(`${id}th`, TH, G, 2e7); e.R(`${id}tr`, TR, V, 2e7); e.R(`${id}rs`, RS, V, 2e4);
      e.mon(`${id}.vcc`, V, G);
      e.model('adc555', 'adc_bridge(in_low=-1m in_high=1m rise_delay=1n fall_delay=1n)'); e.model('adc555r', 'adc_bridge(in_low=0.6 in_high=0.8 rise_delay=1n fall_delay=1n)');
      e.model('dacls', 'dac_bridge(out_low=0 out_high=1 out_undef=0.5 t_rise=4n t_fall=4n)');
      e.raw(`aadc_${id} [%vd(${TH} ${CV}) %vd(${x} ${TR})] [d_${id}_r d_${id}_s] adc555`);
      e.cross.push([TH, CV, 0], [x, TR, 0], [RS, G, 0.7]);
      e.raw(`aadr_${id} [%vd(${RS} ${G})] [d_${id}_rn] adc555r`);
      e.model('g_inv5', 'd_inverter(rise_delay=5n fall_delay=5n input_load=0.1p)'); e.model('g_and5', 'd_and(rise_delay=5n fall_delay=5n input_load=0.1p)'); e.model('g_or5', 'd_or(rise_delay=5n fall_delay=5n input_load=0.1p)');
      e.raw(`a_${id}a d_${id}_rn d_${id}_ri g_inv5`); e.raw(`a_${id}b d_${id}_s d_${id}_sn g_inv5`);
      // trigger dominates threshold; RESET dominates both
      e.raw(`a_${id}c [d_${id}_r d_${id}_sn] d_${id}_rr g_and5`); e.raw(`a_${id}d [d_${id}_rr d_${id}_ri] d_${id}_clr g_or5`); e.raw(`a_${id}e [d_${id}_s d_${id}_rn] d_${id}_set g_and5`);
      e.ffs.push(id);
      e.raw(`a_${id}w1 [dwarm @s:${id}@ d_${id}_rn] d_${id}_ws g_and5`); e.raw(`a_${id}w2 [dwarm @z:${id}@] d_${id}_wr g_and5`);
      e.raw(`a_${id}w3 [d_${id}_set d_${id}_ws] d_${id}_s2 g_or5`); e.raw(`a_${id}w4 [d_${id}_clr d_${id}_wr] d_${id}_c2 g_or5`); e.raw(`a_${id}w5 d_${id}_s2 d_${id}_s2n g_inv5`); e.raw(`a_${id}w6 [d_${id}_c2 d_${id}_s2n] d_${id}_c3 g_and5`);
      e.model('dff555', 'd_dff(clk_delay=80n set_delay=80n reset_delay=80n ic=0 rise_delay=1n fall_delay=1n)');
      e.raw(`a_${id}f dzero dzero d_${id}_s2 d_${id}_c3 q_${id} qn_${id} dff555`);
      e.raw(`adac_${id} [q_${id} qn_${id}] [c_${id} cn_${id}] dacls`);
      e.power(id, V, G, 2.5);
      e.R(`${id}ol`, O, G, 1e5); // keeps an unloaded output off the corner of max(), see LsChip.finish
      e.Caux(`${id}o`, O, G, 50e-12); e.Caux(`${id}d`, DI, G, 20e-12);
      e.raw(`boh_${id} ${V} ${O} i=v(pw_${id})*v(c_${id})*0.25*tanh(max(0,v(${V})-1.3-v(${O}))/3)`);
      e.raw(`bol_${id} ${O} ${G} i=v(pw_${id})*(1-v(c_${id}))*0.25*tanh(max(0,v(${O})-v(${G})-0.05)/2)`);
      e.raw(`bdi_${id} ${DI} ${G} i=v(pw_${id})*v(cn_${id})*0.2*tanh(max(0,v(${DI})-v(${G}))/2)`);
    },
    stress: (p, s) => { const v = s(`${p.id}.vcc`); return v ? (v.min < -0.8 ? { k: 5, why: 'จ่ายไฟกลับขั้ว' } : { k: v.max / 18, why: `VCC ${v.max.toFixed(1)} V เกินพิกัด 18 V` }) : null; },
  },
  {
    type: 'LM358', name: 'LM358 Dual op-amp', th: 'LM358 ออปแอมป์คู่', cat: 'ic', pkg: 'dip', pins: 'OUT1 IN1− IN1+ GND IN2+ IN2− OUT2 VCC'.split(' '), foot: dip(8), ratings: 'แหล่งจ่าย 3–32 V, GBW 0.7 MHz, SR 0.3 V/µs', ref: 'TI LM358 (SLOS068); มาโครโมเดลขั้วเดียว (approx)',
    emit({ e, id, node, used }) {
      const V = node(8), G = node(4), gbw = 0.7e6, sr = 0.3e6, C = 10e-9, gm = 2 * Math.PI * gbw * C, im = sr * C, vos = e.realistic ? 2e-3 : 0;
      e.R(`${id}q`, V, G, 2e4); e.mon(`${id}.vcc`, V, G);
      for (const [k, o, n, pp] of [[1, 1, 2, 3], [2, 7, 6, 5]]) {
        if (!used(o)) continue;
        const X = `${id}x${k}`, O = node(o), N = node(n), P = node(pp), pw = `min(1,max(0,v(${V})-v(${G})-2))`;
        e.R(`${id}i${k}`, P, N, 2e6);
        if (e.realistic) { e.raw(`ib${id}${k}a ${V} ${P} 20n`); e.raw(`ib${id}${k}b ${V} ${N} 20n`); }
        // transconductance stage with slew limit, dominant pole, and clamps at the swing limits
        e.raw(`bg_${id}${k} ${G} ${X} i=${num(im)}*tanh(${num(gm / im)}*(v(${P})-v(${N})+${vos}))`);
        e.C(`${id}p${k}`, X, G, C); e.R(`${id}r${k}`, X, G, 1e5 / gm);
        e.raw(`bc_${id}${k} ${X} ${G} i=0.1*max(0,v(${X})-v(${V})+1.3)+0.1*min(0,v(${X})-v(${G})-0.002)`);
        e.raw(`bs_${id}${k} ${V} ${O} i=${pw}*0.04*tanh(max(0,v(${X})-v(${O}))/0.8)`);
        e.raw(`bk_${id}${k} ${O} ${G} i=${pw}*0.02*tanh(max(0,v(${O})-v(${X}))/0.4)`);
      }
    },
    stress: (p, s) => { const v = s(`${p.id}.vcc`); return v ? (v.min < -0.5 ? { k: 5, why: 'จ่ายไฟกลับขั้ว' } : { k: v.max / 32, why: 'แรงดันเลี้ยงเกิน 32 V' }) : null; },
  },
  ...(['CA', 'CC'] as const).map((k): PartDef => ({
    type: `seg${k}`, name: `7-Segment ${k}`, th: k === 'CA' ? '7-Segment คอมมอนแอโนด' : '7-Segment คอมมอนแคโทด', cat: 'output', pkg: 'seg',
    pins: ['e', 'd', k, 'c', 'dp', 'b', 'a', k, 'f', 'g'], foot: dip(10, 6), ratings: 'กระแสต่อขีด 20 mA', ref: 'จอ 0.56 นิ้ว 10 ขาทั่วไป (5161)',
    emit({ e, id, node, used }) {
      const m = ledModel(e, 'red');
      e.R(`${id}com`, node(3), node(8), 0.01);
      for (const [seg, pin] of Object.entries(SEG_PIN)) {
        if (!used(pin)) continue;
        const [a, c] = k === 'CA' ? [node(3), node(pin)] : [node(pin), node(3)];
        e.R(`${id}${seg}`, a, `${id}${seg}i`, 1); e.raw(`d_${id}${seg} ${id}${seg}i ${c} ${m}`); e.mon(`${id}.${seg}`, a, `${id}${seg}i`);
      }
    },
    stress: (p, s) => { let i = 0; for (const g of Object.keys(SEG_PIN)) i = Math.max(i, s(`${p.id}.${g}`)?.abs ?? 0); return { k: i / 0.05, why: `กระแสต่อขีด ${(i * 1e3).toFixed(0)} mA เกินพิกัด` }; },
  })),
  {
    type: 'speaker', name: 'Speaker 8 Ω', th: 'ลำโพงเล็ก 8 Ω', cat: 'output', pkg: 'speaker', pins: ['+', '−'], foot: [[0, 0], [2, 0]], flex: true, ratings: '0.25 W', ref: 'ลำโพง 28 mm ทั่วไป',
    emit: ({ e, id, node }) => { e.L(id, node(1), `${id}i`, 1e-4); e.R(`${id}s`, `${id}i`, node(2), 8); e.mon(id, `${id}i`, node(2)); },
    stress: (p, s) => { const v = s(p.id); return v ? { k: v.rms ** 2 / 8 / 0.5, why: 'กำลังเกินพิกัดลำโพง' } : null; },
  },
  {
    type: 'buzzer', name: 'Active buzzer', th: 'บัซเซอร์ 5 V', cat: 'output', pkg: 'buzzer', pins: ['+', '−'], foot: [[0, 0], [3, 0]], ratings: '4–7 V, 30 mA', ref: 'บัซเซอร์แบบมีวงจรขับในตัว 2.3 kHz (approx)',
    emit: ({ e, id, node }) => { e.raw(`b_${id} ${node(1)} ${node(2)} i=0.03*tanh(max(0,v(${node(1)})-v(${node(2)})-1)/3)`); e.mon(id, node(1), node(2)); },
    stress: (p, s) => { const v = s(p.id); return v ? { k: v.max / 12, why: 'แรงดันเกินพิกัดบัซเซอร์' } : null; },
  },
];
export const SEG_PIN: Record<string, number> = { a: 7, b: 6, c: 4, d: 2, e: 1, f: 9, g: 10, dp: 5 };

export const PARTS = new Map(DEFS.map((d) => [d.type, d]));
export const PART_LIST = DEFS;

export function fmt(x: number, unit: string, digits = 3): string {
  if (x === 0) return `0 ${unit}`;
  if (!Number.isFinite(x)) return `— ${unit}`;
  const a = Math.abs(x);
  for (const [k, p] of [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']] as [number, string][])
    if (a >= k * 0.9995) return `${+(x / k).toPrecision(digits)} ${p}${unit}`;
  return `${x.toExponential(1)} ${unit}`;
}
export function partLabel(p: Part): string {
  const d = PARTS.get(p.type)!;
  if (d.unit) return `${d.th} ${fmt(p.value ?? d.def!, d.unit)}`;
  const v = d.variants?.find((x) => x.key === (p.variant ?? d.variants![0].key));
  return v ? `${d.th} ${v.label}` : d.th;
}
/** four-band colour code of a 5 % resistor */
export function colorBands(ohm: number): string[] {
  const C = ['#111111', '#6b3a1e', '#c8281e', '#e8711a', '#f2cf1d', '#2c8f3c', '#2456b8', '#7d3fa0', '#8b8f94', '#f4f4f0'];
  let e = Math.floor(Math.log10(ohm) + 1e-9) - 1, m = Math.round(ohm / 10 ** e);
  if (m === 100) { m = 10; e++; }
  return [C[Math.floor(m / 10)], C[m % 10], e === -1 ? '#c9a13b' : e === -2 ? '#c4c8cc' : C[e], '#c9a13b'];
}
