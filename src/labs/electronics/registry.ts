// Equipment registry: the instruments on this bench, in the order of keys 4 to 7. The 3D scene, the camera bar, the
// control panels and the equipment page are all built from this list. Models are in scene/build.ts, electrical
// equivalents in core/netlist.ts, ratings in core/profiles.ts.
import type { Bench, DeviceId } from './core/types';
export interface Instrument { id: DeviceId; label: string; icon: string; key: string }
/** which controls the floating panel of an instrument shows, in groups; names, values and actions come from the model */
export interface Group { title?: string; look: 'soft' | 'keys' | 'knobs' | 'pad' | 'switches'; ids: string[] | ((b: Bench) => string[]) }
const n = (a: string, k: number, from = 1) => Array.from({ length: k }, (_, i) => `${a}${i + from}`);
export const GROUPS: Record<DeviceId, Group[]> = {
  scope: [
    { look: 'soft', ids: [...n('s.f', 5), 's.page'] }, { look: 'keys', ids: ['s.power', 's.run', 's.single', 's.auto', 's.force', 's.toggle'] }, { title: 'ช่องสัญญาณ', look: 'keys', ids: [...n('s.k', 4), 's.math'] },
    { look: 'knobs', ids: (b) => [`s.v${b.scope.sel + 1}`, `s.pos${b.scope.sel + 1}`, 's.sdiv', 's.hpos', 's.level', 's.v0'] }, { title: 'เมนู', look: 'keys', ids: ['s.meas', 's.cursors', 's.trigmenu', 's.display', 's.save', 's.utility', 's.default', 's.help'] },
  ],
  gen: [{ look: 'soft', ids: n('g.f', 6) }, { look: 'keys', ids: ['g.power', 'g.out1', 'g.out2', 'g.ch', 'g.wave', 'g.setting', 'g.utility'] }, { look: 'knobs', ids: ['g.knob'] }, { look: 'keys', ids: ['g.left', 'g.right'] }, { look: 'pad', ids: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '±'].map((x) => `g.n${x}`) }],
  meter: [{ look: 'knobs', ids: ['d.range', 'd.zero'] }],
  trainer: [
    { title: 'ไฟเลี้ยง', look: 'keys', ids: ['m.power'] }, { look: 'knobs', ids: ['m.vpos', 'm.vneg', 'm.vr1', 'm.vr2'] }, { title: 'Function generator', look: 'knobs', ids: ['m.wave', 'm.range', 'm.freq', 'm.amp'] },
    { title: 'สวิตช์ข้อมูล', look: 'switches', ids: Array.from({ length: 16 }, (_, i) => `m.t${15 - i}`) }, { title: 'พัลส์', look: 'keys', ids: ['m.pulseA', 'm.pulseB'] }, { title: 'เครื่องนับ', look: 'knobs', ids: ['m.cntmode'] }, { look: 'keys', ids: ['m.cntsrc'] },
  ],
};
export const INSTRUMENTS: Instrument[] = [
  { id: 'trainer', label: 'M21-7000A', icon: 'trainer', key: 'Digit4' },
  { id: 'scope', label: 'สโคป', icon: 'scope', key: 'Digit5' },
  { id: 'gen', label: 'เครื่องกำเนิดสัญญาณ', icon: 'gen', key: 'Digit6' },
  { id: 'meter', label: 'มัลติมิเตอร์', icon: 'meter', key: 'Digit7' },
];
