// Generic educational analog multimeter (no specific model confirmed): 20 kohm/V DC, 8 kohm/V AC.
import type { Bench } from './types';
import { CAL } from './calibration';
export interface MeterRange { key: string; kind: 'off' | 'dcv' | 'acv' | 'dca' | 'ohm'; fs: number; label: string }
export const METER_RANGES: MeterRange[] = [
  { key: 'OFF', kind: 'off', fs: 1, label: 'OFF' },
  { key: 'DCV1000', kind: 'dcv', fs: 1000, label: '1000' }, { key: 'DCV250', kind: 'dcv', fs: 250, label: '250' }, { key: 'DCV50', kind: 'dcv', fs: 50, label: '50' },
  { key: 'DCV10', kind: 'dcv', fs: 10, label: '10' }, { key: 'DCV2.5', kind: 'dcv', fs: 2.5, label: '2.5' }, { key: 'DCV0.5', kind: 'dcv', fs: 0.5, label: '0.5' },
  { key: 'DCA50u', kind: 'dca', fs: 50e-6, label: '50µA' }, { key: 'DCA2.5m', kind: 'dca', fs: 2.5e-3, label: '2.5' }, { key: 'DCA25m', kind: 'dca', fs: 25e-3, label: '25' }, { key: 'DCA250m', kind: 'dca', fs: 0.25, label: '0.25A' },
  { key: 'R10k', kind: 'ohm', fs: 1e4, label: '×10k' }, { key: 'R1k', kind: 'ohm', fs: 1e3, label: '×1k' }, { key: 'R100', kind: 'ohm', fs: 100, label: '×100' }, { key: 'R10', kind: 'ohm', fs: 10, label: '×10' }, { key: 'R1', kind: 'ohm', fs: 1, label: '×1' },
  { key: 'ACV10', kind: 'acv', fs: 10, label: '10' }, { key: 'ACV50', kind: 'acv', fs: 50, label: '50' }, { key: 'ACV250', kind: 'acv', fs: 250, label: '250' }, { key: 'ACV1000', kind: 'acv', fs: 1000, label: '1000' },
];
export const RANGE = new Map(METER_RANGES.map((r) => [r.key, r]));
export const OHM_MID = 20;          // mid-scale resistance on x1
export const DC_SENS = 20e3, AC_SENS = 8e3;
export const SHUNT_DROP = 0.25;     // volts across the meter at full-scale current
export const batteryV = (r: MeterRange) => (r.fs >= 1e4 ? 12 : 3); // x10k uses the extra 9 V cell

export function meterResistance(r: MeterRange, fuse: boolean): number {
  if (!fuse && r.kind !== 'off') return 1e12;
  switch (r.kind) {
    case 'dcv': return r.fs * DC_SENS;
    case 'acv': return r.fs * AC_SENS;
    case 'dca': return SHUNT_DROP / r.fs;
    case 'ohm': return OHM_MID * r.fs;
    default: return 1e12;
  }
}
/**
 * Needle deflection (1 = full scale) from the voltage across the terminals, V(+) - V(COM).
 * AC ranges respond to the rectified average and are scaled in sine RMS, as moving-coil meters are.
 * On ohm ranges the internal battery makes the COM lead positive.
 */
export function deflection(r: MeterRange, mean: number, abs: number, zero: number, fuse: boolean): number {
  if (r.kind === 'off' || !fuse) return 0;
  if (r.kind === 'dcv' || r.kind === 'acv') return (r.kind === 'dcv' ? mean : 1.1107 * abs) / r.fs;
  if (r.kind === 'dca') return mean / SHUNT_DROP;
  return ((mean + batteryV(r)) / batteryV(r)) * zero;
}
export const ohmsAt = (r: MeterRange, d: number) => (d <= 0.001 ? Infinity : OHM_MID * r.fs * (1 / d - 1));
export function readingText(r: MeterRange, d: number): string {
  if (r.kind === 'off') return 'OFF';
  if (r.kind === 'ohm') { const o = ohmsAt(r, d); return o > 5e3 * r.fs ? '∞ Ω' : `${+Math.max(0, o).toPrecision(2)} Ω`; }
  const v = d * r.fs;
  return r.kind === 'dca' ? (r.fs < 1e-3 ? `${(v * 1e6).toFixed(1)} µA` : `${(v * 1e3).toPrecision(3)} mA`) : `${v.toPrecision(3)} V${r.kind === 'acv' ? 'AC' : ''}`;
}
/** Needle position and what a trained eye reads off the scale: half of the smallest division (fs/100), 2 digits on ohms. */
export function meterReading(b: Bench, st: { mean: number; abs: number } | undefined) {
  const r = RANGE.get(b.meter.range)!;
  if (!st || r.kind === 'off') return null;
  const d = deflection(r, st.mean, st.abs, b.meter.zero, b.meter.fuse) + (b.sim.realistic ? CAL.meterFs * (r.kind === 'ohm' ? 0.3 : 1) : 0);
  const over = d > 1.05, back = d < -0.03, o = ohmsAt(r, d), value = over || back ? null : r.kind === 'ohm' ? (o > 5e3 * r.fs ? null : +Math.max(0, o).toPrecision(2)) : +(Math.round(d * 100) * (r.fs / 100)).toPrecision(4);
  return { d, value, unit: r.kind === 'ohm' ? 'Ω' : r.kind === 'dca' ? 'A' : 'V', text: over ? 'เกินสเกล' : back ? 'เข็มตีกลับ (กลับขั้ว)' : readingText(r, d), range: r };
}
