// Judges a bench against an experiment. Wiring is compared as a netlist; behaviour is measured on a
// private simulator instance with the user's own circuit, never looked up.
import type { Bench, PointId } from '../core/types';
import { PARTS, type Stat, fmt } from '../core/parts';
import { contact, gripped, groupOf, pointLabel } from '../core/points';
import { meterReading } from '../core/meterRanges';
import type { EvalStep, Frame } from '../engine/protocol';
import type { Row } from '../state/project';
import { type Check, type Experiment, type Line, type Net, type Reading, type StatKey } from './format';
import { type Match, idealNets, matchCircuit, netName } from './match';

export interface Verdict { ok: boolean; why: string }
export type Evaluate = (b: Bench, steps: EvalStep[], pairs: [PointId, PointId][]) => Promise<(Stat | null)[][]>;
const yes: Verdict = { ok: true, why: '' }, no = (why: string): Verdict => ({ ok: false, why });
const LIVE = new Set(['is', 'net', 'on', 'row']);
/** answered from the bench alone, fast enough to repeat after every change */
export const isLive = (c: Check) => LIVE.has(c.k);

/** the point touched by the signal end of the lead in `jack` */
export function tipOf(b: Bench, jack: PointId): PointId | null {
  const g = gripped(b);
  for (const c of b.cables) {
    const i = c.ends.findIndex((e) => e.at === jack); if (i < 0) continue;
    const o = contact(c, c.kind === 'probe' || c.kind === 'bncclip' ? 1 : 1 - i, g); if (o) return o;
  }
  return null;
}
const pathOf = (o: any, p: string) => p.split('.').reduce((x, k) => x?.[k], o);

/** what a setting is called on the instrument, with its unit; teachers' files may use any path, so unknown ones fall back to the path */
const NAMES: [RegExp, (m: string[]) => string, string][] = [
  [/^trainer\.power$/, () => 'สวิตช์ไฟ M21', ''], [/^trainer\.vpos$/, () => '+V ADJ', 'V'], [/^trainer\.vneg$/, () => '−V ADJ', 'V'], [/^trainer\.vr1$/, () => 'โพเทนชิออมิเตอร์ 1 kΩ', ''], [/^trainer\.vr2$/, () => 'โพเทนชิออมิเตอร์ 100 kΩ', ''], [/^trainer\.cntExt$/, () => 'สวิตช์ EXT ของเครื่องนับ', ''], [/^trainer\.cntMode$/, () => 'โหมดเครื่องนับ', ''], [/^trainer\.fgFreq$/, () => 'ความถี่ Function Generator', 'Hz'], [/^trainer\.fgAmp$/, () => 'แอมพลิจูด Function Generator', 'V'], [/^trainer\.fgWave$/, () => 'รูปคลื่น Function Generator', ''], [/^trainer\.sw\.(\d+)$/, (m) => `SW${m[1]}`, ''],
  [/^meter\.range$/, () => 'ย่านมิเตอร์', ''], [/^scope\.power$/, () => 'สวิตช์ไฟสโคป', ''], [/^scope\.sdiv$/, () => 'แกนเวลา SEC/DIV', 's'], [/^scope\.hpos$/, () => 'ตำแหน่งแนวนอน', 's'], [/^scope\.trig\.level$/, () => 'ระดับทริกเกอร์', 'V'], [/^scope\.trig\.src$/, () => 'แหล่งทริกเกอร์', ''], [/^scope\.cursor\.mode$/, () => 'เคอร์เซอร์', ''], [/^scope\.meas$/, () => 'รายการวัด', ''],
  [/^scope\.ch\.(\d)\.on$/, (m) => `CH${+m[1] + 1} ของสโคป`, ''], [/^scope\.ch\.(\d)\.vdiv$/, (m) => `VOLTS/DIV ของ CH${+m[1] + 1}`, 'V'], [/^scope\.ch\.(\d)\.probe$/, (m) => `Probe ในเมนู CH${+m[1] + 1}`, 'X'], [/^scope\.ch\.(\d)\.coupling$/, (m) => `Coupling ของ CH${+m[1] + 1}`, ''],
  [/^gen\.power$/, () => 'สวิตช์ไฟเครื่องกำเนิดสัญญาณ', ''], [/^gen\.ch\.(\d)\.on$/, (m) => `ปุ่ม Output CH${+m[1] + 1}`, ''], [/^gen\.ch\.(\d)\.freq$/, (m) => `ความถี่ CH${+m[1] + 1} ของเครื่องกำเนิดสัญญาณ`, 'Hz'], [/^gen\.ch\.(\d)\.amp$/, (m) => `แอมพลิจูด CH${+m[1] + 1} ของเครื่องกำเนิดสัญญาณ`, 'V'], [/^gen\.ch\.(\d)\.offset$/, (m) => `ออฟเซต CH${+m[1] + 1} ของเครื่องกำเนิดสัญญาณ`, 'V'], [/^gen\.ch\.(\d)\.duty$/, (m) => `Duty CH${+m[1] + 1} ของเครื่องกำเนิดสัญญาณ`, '%'], [/^gen\.ch\.(\d)\.wave$/, (m) => `รูปคลื่น CH${+m[1] + 1} ของเครื่องกำเนิดสัญญาณ`, ''],
];
const nameOf = (p: string): [string, string] => { for (const [r, f, u] of NAMES) { const m = r.exec(p); if (m) return [f(m), u]; } return [p, '']; };

export class Judge {
  private cache = new Map<string, Match>();
  constructor(readonly e: Experiment, readonly b: Bench, readonly rows: Row[] = []) {}
  match(use = 'main'): Match | null { const c = this.e.circuits?.[use]; if (!c) return null; let m = this.cache.get(use); if (!m) { m = matchCircuit(this.b, c); this.cache.set(use, m); } return m; }
  /** a real point for a name used in the definition, or null while that part of the circuit does not exist */
  point(n: Net): PointId | null {
    if (n.startsWith('@')) { const [t, i] = n.slice(1).split('.'); return this.b.parts.find((p) => p.type === t && p.pins[+i - 1])?.pins[+i - 1] ?? null; }
    if (n === 'earth' || n.includes('.')) return n;
    for (const k of Object.keys(this.e.circuits ?? {})) { const p = this.match(k)?.at.get(n); if (p) return p; }
    return null;
  }
  live(c: Check): Verdict {
    const b = this.b;
    switch (c.k) {
      case 'is': {
        const v = pathOf(b, c.path), [name, unit] = nameOf(c.path), now = () => `${name} ${typeof v === 'boolean' ? (v ? 'เปิดอยู่' : 'ยังปิดอยู่') : `ตอนนี้อยู่ที่ ${typeof v === 'number' && unit && unit !== 'X' && unit !== '%' ? fmt(v, unit) : `${v}${unit}`}`}`;
        if (c.has !== undefined) return Array.isArray(v) && v.includes(c.has) ? yes : no(`ยังไม่ได้เลือก${name}`);
        if (c.eq !== undefined) return (typeof c.eq === 'number' ? Math.abs(v - c.eq) <= Math.abs(c.eq) * 0.005 + 1e-12 : v === c.eq) ? yes : no(now());
        if (c.in) return c.in.includes(v) ? yes : no(now());
        return typeof v === 'number' && v >= (c.min ?? -Infinity) && v <= (c.max ?? Infinity) ? yes : no(now());
      }
      case 'net': { const m = this.match(c.use)!; return m.ok ? yes : no(m.why ?? ''); }
      case 'on': {
        const direct = c.jack.startsWith('='), t = direct ? this.point(c.jack.slice(1)) : tipOf(b, c.jack); // "=point" asks about the point itself
        if (!t) return no(direct ? `ยังไม่ได้ต่อขา ${c.jack.split('.')[1]} ของ ${PARTS.get(c.jack.slice(2).split('.')[0])?.name ?? c.jack.slice(1)}` : `ยังไม่มีสายจาก ${pointLabel(c.jack)}`);
        const p = this.point(c.net); if (!p) return no(this.match()?.why ?? 'วงจรยังไม่ครบ');
        const n = idealNets(b); return n.find(groupOf(t)) === n.find(groupOf(p)) ? yes : no(direct ? `ขา ${c.jack.split('.')[1]} ยังไม่ถึง${netName(c.net)}` : `สายจาก ${pointLabel(c.jack)} อยู่ที่ ${pointLabel(t, b)} ต้องแตะ${netName(c.net)}`);
      }
      case 'row': return this.rows.some((r) => r.key === c.key && r.source === 'sim' && r.value !== null) ? yes : no('ยังไม่ได้บันทึกค่านี้');
      default: return no('');
    }
  }
  async check(c: Check, run: Evaluate): Promise<Verdict> {
    if (isLive(c)) return this.live(c);
    const G = 'm.gnd', pts = (l: [Net, Net][]) => l.map(([x, y]) => [this.point(x), this.point(y)] as const);
    const need = (l: readonly (readonly [PointId | null, PointId | null])[]) => l.every(([x, y]) => x && y) ? (l as unknown as [PointId, PointId][]) : null;
    try {
      if (c.k === 'sim') {
        const p = need(pts(c.expect.map((x) => x.at))); if (!p) return no(this.match()?.why ?? 'วงจรยังไม่ครบ');
        const r = await run(this.b, c.run.map((s) => ({ set: s.set, settle: s.settle, window: s.window ?? Math.max(1e-4, s.settle * 0.02) })), p);
        for (let i = 0; i < c.expect.length; i++) { const x = c.expect[i], v = pick(r[x.step][i], x.stat); if (v === null) return no('วัดค่าไม่ได้ จุดวัดยังไม่ต่อกับวงจร'); if (v < (x.min ?? -Infinity) || v > (x.max ?? Infinity)) return no(`วัดได้ ${show(v, x.stat)} ที่${x.at.filter((q) => q !== G).map(netName).join(' ถึง ')} ซึ่งอยู่นอกช่วงที่ควรเป็น`); }
        return yes;
      }
      if (c.k === 'truth') {
        const p = need(pts(c.out.map((o) => o.at))); if (!p) return no('ยังต่อเอาต์พุตไม่ครบ');
        const N = 1 << c.in.length, r = await run(this.b, Array.from({ length: N }, (_, i) => ({ set: Object.fromEntries(c.in.map((k, j) => [k, !!((i >> j) & 1)])), settle: 3e-4, window: 1e-4 })), p);
        for (let i = 0; i < N; i++) for (let j = 0; j < c.out.length; j++) {
          const w = c.rows[j]?.[i] ?? 'x'; if (w === 'x') continue; const v = r[i][j]?.mean, g = level(v, c.out[j].hi, c.out[j].lo); if (g !== w) return no(`อินพุต ${c.in.map((k, q) => `${swName(k)}=${(i >> q) & 1}`).reverse().join(' ')} ได้ ${pointLabel(p[j][0])} = ${g === '?' ? (v === undefined ? 'ไม่มีสัญญาณ' : `${v.toFixed(2)} V (ไม่ใช่ทั้ง 0 และ 1)`) : g} แต่ควรเป็น ${w}`);
        }
        return yes;
      }
      if (c.k === 'seq') {
        const p = need(pts(c.out.map((o) => [o, G]))); if (!p) return no('ยังต่อเอาต์พุตไม่ครบ');
        const r = await run(this.b, c.steps.map((s) => ({ set: s.set, settle: 3e-4, window: 1e-4 })), p);
        for (let i = 0; i < c.steps.length; i++) { const got = c.out.map((_, j) => level(r[i][j]?.mean)).join(''), w = c.steps[i].want; if ([...w].some((q, j) => q !== 'x' && q !== got[j])) return no(`จังหวะที่ ${i + 1} (${Object.entries(c.steps[i].set).map(([k, v]) => `${swName(k)}=${v ? 1 : 0}`).join(' ')}) เอาต์พุต ${c.out.map((x) => pointLabel(x)).join(', ')} ได้ ${got} แต่ควรเป็น ${w}`); }
        return yes;
      }
    } catch (x) { return no(`ตัวจำลองคำนวณวงจรนี้ไม่สำเร็จ: ${(x as Error).message}`); }
    return no('');
  }
  /** the quantity of a table line, measured on this bench by the simulator */
  async measure(l: Line, run: Evaluate): Promise<number | null> { return l.how ? this.read(l.how, run) : null; }
  async read(h: Reading, run: Evaluate): Promise<number | null> {
    const p = this.point(h.at[0]), q = this.point(h.at[1]); if (!p || !q) return null;
    const steps = (h.run ?? [{ settle: 0.05 }]).map((s) => ({ set: s.set, settle: s.settle, window: s.window ?? Math.max(1e-4, s.settle * 0.1) }));
    const r = await run(this.b, steps, [[p, q]]), v = pick(r.at(-1)![0], h.stat); return v === null ? null : v * (h.k ?? 1);
  }
}
const pick = (s: Stat | null, k: StatKey): number | null => (!s ? null : k === 'vpp' ? s.max - s.min : k === 'duty' ? s.duty * 100 : s[k]);
const show = (v: number, k: StatKey) => (k === 'freq' ? fmt(v, 'Hz') : k === 'duty' ? `${v.toFixed(1)} %` : fmt(v, 'V'));
const level = (v: number | undefined, hi = 2, lo = 0.8) => (v === undefined ? '?' : v >= hi ? '1' : v <= lo ? '0' : '?');
const swName = (k: string) => k.replace(/^trainer\.sw\./, 'SW').replace('trainer.pulse.0', 'Pulse A').replace('trainer.pulse.1', 'Pulse B').replace(/^gen\.ch\.(\d)\./, (_, i) => `Gen CH${+i + 1} `);

/** value an instrument shows right now, for copying into the table */
export function readInstrument(from: string, b: Bench, f: Frame | null): { value: number; unit: string } | string {
  const [dev, k, c] = from.split(':'); if (!f) return 'ตัวจำลองยังไม่พร้อม'; if (f.error) return 'ตัวจำลองหาคำตอบไม่ได้ จึงไม่มีค่าให้บันทึก';
  if (dev === 'meter') { const m = meterReading(b, f.stats?.dmm); return !m ? 'หมุนมิเตอร์ไปย่านวัดและต่อสายวัดก่อน' : m.value === null ? `อ่านค่าไม่ได้: ${m.text}` : { value: m.value, unit: m.unit }; }
  if (dev === 'counter') { const v = f.counter?.[k as 'freq']; return v ? { value: v, unit: k === 'freq' ? 'Hz' : 's' } : 'เครื่องนับยังไม่มีค่า'; }
  if (dev === 'scope') {
    if (!b.scope.power || !f.scope) return 'สโคปยังปิดอยู่';
    if (k === 'dt') return b.scope.cursor.mode === 'time' ? { value: Math.abs(b.scope.cursor.b - b.scope.cursor.a) * (b.scope.sdiv / b.scope.zoom), unit: 's' } : 'เปิด Cursor แบบเวลาแล้วเลื่อนให้ตรงจุดก่อน';
    const v = (f.scope.meas[+c] as Record<string, number> | null)?.[k]; return v === undefined || !Number.isFinite(v) ? `สโคป CH${+c + 1} ยังวัดค่านี้ไม่ได้ ปรับให้เห็นคลื่นอย่างน้อยหนึ่งคาบ` : { value: v, unit: '' };
  }
  return 'ไม่รู้จักเครื่องวัด';
}

export interface Part100 { label: string; ok: boolean; got: number; max: number; why: string }
export interface Grade { score: number; items: Part100[]; at: number }
export const errorPct = (v: number, theory: number) => (theory === 0 ? (Math.abs(v) < 1e-9 ? 0 : Infinity) : (v / theory - 1) * 100);
/** newest entry for a table line */
export const latest = (rows: Row[], key: string, source: Row['source']) => rows.findLast((r) => r.key === key && r.source === source && r.value !== null) ?? null;

/**
 * Exam mark out of 100: the circuit 60 (wiring as a netlist, behaviour measured by the simulator), recorded
 * measurements 30 (compared with theory, half marks up to twice the tolerance), nothing damaged 10.
 */
export async function gradeExam(e: Experiment, b: Bench, rows: Row[], run: Evaluate): Promise<Grade> {
  const j = new Judge(e, b, rows), items: Part100[] = [], W = e.verify.reduce((s, v) => s + (v.weight ?? 1), 0) || 1, table = e.table.length > 0, top = table ? 60 : 90;
  for (const v of e.verify) { const r = await j.check(v.check, run), max = (top * (v.weight ?? 1)) / W; items.push({ label: v.label, ok: r.ok, got: r.ok ? max : 0, max, why: r.why }); }
  for (const l of e.table) {
    const max = 30 / e.table.length, r = latest(rows, l.key, 'sim'); if (!r) { items.push({ label: l.label, ok: false, got: 0, max, why: 'ไม่ได้บันทึกค่า' }); continue; }
    const err = Math.abs(errorPct(r.value!, l.theory)); items.push({ label: l.label, ok: err <= l.tol, got: err <= l.tol ? max : err <= l.tol * 2 ? max / 2 : 0, max, why: err <= l.tol ? '' : `บันทึก ${fmt(r.value!, l.unit)} ห่างจากค่าที่ควรได้ ${err.toFixed(1)} % (ยอมรับ ±${l.tol} %)` });
  }
  const hurt = b.parts.filter((p) => p.damaged); items.push({ label: 'ไม่มีอุปกรณ์เสียหาย', ok: !hurt.length && b.meter.fuse, got: hurt.length || !b.meter.fuse ? 0 : 10, max: 10, why: hurt.length ? hurt.map((p) => PARTS.get(p.type)!.th).join(', ') : b.meter.fuse ? '' : 'ฟิวส์มิเตอร์ขาด' });
  return { score: Math.round(items.reduce((s, x) => s + x.got, 0)), items, at: Date.now() };
}
