// Entry of the electronics lab. The shell loads this file and nothing else; pages, the 3D scene and the solver follow
// only when they are opened.
import { API, type LabModule } from '@sdk';
import { lazy } from 'react';
import { buildDeck } from './core/netlist';
import { PROFILES } from './core/profiles';
import { selfTest } from './engine/selftest';
import info from './module.json';
import { INSTRUMENTS } from './registry';
import { allExperiments, findExperiment, loadCustom, startProject } from './state/files';
import { FORMAT, type Mode, readProject } from './state/project';
import './ui/lab.css';

const lab: LabModule = {
  api: API, id: info.id,
  engine: { name: 'ngspice และ XSPICE', version: '47', selfTest },
  equipment: INSTRUMENTS.map((i) => { const p = PROFILES.find((x) => x.id === i.id)!; return { id: i.id, name: p.name, kind: p.kind }; }),
  async experiments() { await loadCustom(); return allExperiments().map((e) => ({ id: e.id, title: e.title, summary: e.summary, minutes: e.minutes })); },
  environment: { name: info.environment, views: [{ id: 'bench', label: 'มุมมองโต๊ะ' }, { id: 'first', label: 'มุมมองคนยืน' }, { id: 'top', label: 'มองจากด้านบน' }, ...INSTRUMENTS.map((i) => ({ id: i.id, label: i.label }))] },
  interaction: [
    { action: 'เสียบสายและชิ้นส่วน', touch: 'แตะค้างในแผงแล้วลากมาวาง หรือหยิบแล้วแตะจุดต่อ', mouse: 'ลากจากแผงมาวาง หรือหยิบแล้วคลิกจุดต่อ' },
    { action: 'จับปลายสาย', touch: 'แตะปลายเพื่อหยิบ แตะค้างเพื่อดูและถอด ถือสายอยู่ก็ใช้สองนิ้วหมุนกล้องได้', mouse: 'คลิกหรือลากปลายเพื่อหยิบ คลิกขวาเพื่อดูและถอด' },
    { action: 'ปลายสายซ้อนกัน', touch: 'มีรายการพร้อมภาพให้เลือกปลายที่ต้องการ', mouse: 'มีรายการพร้อมภาพให้เลือกปลายที่ต้องการ' },
    { action: 'ย้าย หมุน และเก็บเครื่องมือ', touch: 'แตะค้างที่ตัวเครื่อง', mouse: 'คลิกขวาที่ตัวเครื่อง' },
    { action: 'หมุนลูกบิด', touch: 'ลากขึ้นลงบนลูกบิด หรือใช้แผงควบคุมลอย', mouse: 'หมุนล้อเมาส์บนลูกบิด กด Shift เพื่อปรับละเอียด' },
    { action: 'หัวต่อคนละแบบเสียบกันไม่ได้', touch: 'วงแหวนสีส้มบอกว่าเสียบไม่ได้', mouse: 'วงแหวนสีส้มบอกว่าเสียบไม่ได้' },
  ],
  projects: {
    reads: Array.from({ length: FORMAT }, (_, i) => i + 1),
    async create({ mode = 'sandbox', exp = null }) { await loadCustom(); return startProject(findExperiment(exp), mode as Mode); },
    read: readProject, netlist: (raw) => buildDeck(readProject(raw).bench).text,
  },
  pages: { Lab: lazy(() => import('./ui/Lab').then((m) => ({ default: m.Lab }))), Experiments: lazy(() => import('./ui/Experiments').then((m) => ({ default: m.Experiments }))), Equipment: lazy(() => import('./ui/Equipment').then((m) => ({ default: m.Equipment }))) },
  Settings: lazy(() => import('./ui/Helpers').then((m) => ({ default: m.Helpers }))),
};
export default lab;
