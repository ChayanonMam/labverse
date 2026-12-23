import { Btn, Icon } from '@sdk';
import { Thumb } from './Thumb';
import { useMemo, useState } from 'react';
import { PART_LIST, type PartDef, PARTS, fmt } from '../core/parts';
import type { Issue } from '../core/checks';
import type { CableKind, Part } from '../core/types';
import type { Frame } from '../engine/protocol';
import { findExperiment } from '../state/files';
import { useLab } from '../state/store';
import { dragOut, wasDragged } from './drag';

const CAT: Record<string, string> = { need: 'ใช้ในใบงานนี้', passive: 'พาสซีฟ', semi: 'สารกึ่งตัวนำ', ic: 'ไอซี', output: 'แสดงผลและเสียง', switch: 'สวิตช์' };
export function PartsPanel({ close }: { close: () => void }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), take = useLab((s) => s.takePart), p = useLab((s) => s.project), e = findExperiment(p.exp);
  const list = useMemo(() => { const k = q.trim().toLowerCase(); return PART_LIST.filter((d) => !k || [d.type, d.name, d.th, ...(d.variants?.map((v) => v.label) ?? [])].some((s) => s.toLowerCase().includes(k))); }, [q]);
  const grab = (type: string, o: Partial<Part> = {}) => { if (wasDragged()) return; take(type, o); close(); }, pull = (type: string, o: Partial<Part> = {}) => dragOut(() => take(type, o));
  const Row = ({ d }: { d: PartDef }) => { const many = (d.values?.length ?? 0) > 1 || (d.variants?.length ?? 0) > 1, on = open === d.type; return <div className={`pr${on ? ' on' : ''}`}><button {...pull(d.type)} onClick={() => (wasDragged() ? undefined : many ? setOpen(on ? null : d.type) : grab(d.type))}><Thumb type={d.type} /><span><b>{d.th}</b><small>{d.ratings}</small></span>{many && <Icon n={on ? 'down' : 'next'} s={18} />}</button>{on && <div className="chips">{d.values?.map((v) => <button key={v} {...pull(d.type, { value: v })} onClick={() => grab(d.type, { value: v })}>{fmt(v, d.unit!)}</button>)}{d.variants?.map((v) => <button key={v.key} {...pull(d.type, { variant: v.key })} onClick={() => grab(d.type, { variant: v.key })}>{'color' in v && !!v.color && <i style={{ background: String(v.color) }} />}{v.label}</button>)}</div>}</div>; };
  return <><h2>ชิ้นส่วน</h2><p className="note lift">ลากไปวางบนบอร์ด หรือเลือกแล้วชี้ตำแหน่ง</p><label className="find"><Icon n="search" s={18} /><input value={q} onChange={(x) => setQ(x.target.value)} placeholder="หาจากชื่อหรือเบอร์ เช่น 74LS00" /></label>
    <div className="scroll">{!q && !!e?.need.length && <section><h3>{CAT.need}</h3><div className="needs">{e.need.map(([t, n, v], i) => { const d = PARTS.get(t)!, o = typeof v === 'number' ? { value: v } : v ? { variant: String(v) } : {}, have = p.bench.parts.filter((x) => x.type === t && (typeof v !== 'number' || Math.abs((x.value ?? 0) / v - 1) < 0.01)).length; return <button key={i} {...pull(t, o)} onClick={() => grab(t, o)}><Thumb type={t} o={o} /><b>{typeof v === 'number' ? fmt(v, d.unit!) : v ? d.variants?.find((x) => x.key === v)?.label : d.type}</b><small>{have} จาก {n}</small></button>; })}</div></section>}
      {(['passive', 'semi', 'ic', 'output', 'switch'] as const).map((c) => { const l = list.filter((d) => d.cat === c); return l.length ? <section key={c}><h3>{CAT[c]}</h3>{l.map((d) => <Row key={d.type} d={d} />)}</section> : null; })}{!list.length && <p className="note">ไม่มีชิ้นส่วนที่ตรงกับ “{q}”</p>}</div></>;
}

const COLORS: [string, string][] = [['#c02a2a', 'แดง'], ['#1c1e20', 'ดำ'], ['#1e6fb0', 'น้ำเงิน'], ['#e0b020', 'เหลือง'], ['#2f8f4e', 'เขียว'], ['#d9731a', 'ส้ม'], ['#e8e8e4', 'ขาว'], ['#7a4fa3', 'ม่วง']];
const KINDS: [CableKind, string, string, string?][] = [['jumper', 'สายจัมเปอร์', 'ระหว่างรูบนบอร์ดและขั้วของ M21'], ['probe', 'โพรบสโคป', 'เสียบ CH แล้วแตะจุดวัดกับกราวด์', '#ffe14a'], ['bncclip', 'สาย BNC ปากคีบ', 'จากเครื่องกำเนิดสัญญาณเข้าวงจร', '#c02a2a'], ['bnc', 'สาย BNC', 'ต่อเครื่องมือถึงกันโดยตรง', '#1c1e20'], ['testlead', 'สายวัดมิเตอร์', 'ปลั๊กเข้ามิเตอร์ ปลายแตะจุดวัด'], ['banana', 'สายบานานา', 'ระหว่างช่องบานานาของ M21']];
export function WiresPanel({ close }: { close: () => void }) {
  const [color, set] = useState(COLORS[0][0]), [many, setMany] = useState(true), take = useLab((s) => s.takeCable);
  return <><h2>สายไฟ</h2><div className="scroll"><div className="swatches" role="radiogroup" aria-label="สีสาย">{COLORS.map(([c, n]) => <button key={c} role="radio" aria-checked={c === color} title={n} aria-label={n} className={c === color ? 'on' : ''} style={{ '--c': c } as React.CSSProperties} onClick={() => set(c)} />)}</div>
    {KINDS.map(([k, t, s, fix]) => <button key={k} className="wk" {...dragOut(() => take(k, fix ?? color, k === 'jumper' && many))} onClick={() => { if (wasDragged()) return; take(k, fix ?? color, k === 'jumper' && many); close(); }}><svg viewBox="0 0 64 40" width="64" height="40" aria-hidden="true"><path d="M8 32C8 4 30 44 34 20S56 8 56 8" fill="none" stroke={fix ?? color} strokeWidth={k === 'jumper' ? 4 : 5.5} strokeLinecap="round" /><path d="M8 32v5M56 8V3" stroke="#d7dde0" strokeWidth={k === 'jumper' ? 2 : 6} strokeLinecap="round" /></svg><span><b>{t}</b><small>{s}</small></span></button>)}
    <label className="switch"><span><b>ต่อสายจัมเปอร์ต่อเนื่อง</b><small>เสียบเสร็จหนึ่งเส้นแล้วได้เส้นใหม่สีเดิมทันที</small></span><input type="checkbox" role="switch" checked={many} onChange={(e) => setMany(e.target.checked)} /><i /></label>
    <p className="note">แตะปลายสายที่เสียบอยู่เพื่อดึงออก แตะกลางสายเพื่อเลือกแล้วถอดทิ้ง</p></div></>;
}

export function ChecksPanel({ issues, quiet, f }: { issues: Issue[]; quiet: boolean; f: Frame | null }) {
  const { edit } = useLab.getState(), bench = useLab((s) => s.project.bench);
  return <><h2>ตรวจวงจร</h2><div className="scroll">{quiet && <p className="note">โหมดนี้แจ้งเฉพาะอุปกรณ์ที่เสียหายหรือเกินพิกัด</p>}{!issues.length && <div className="empty small"><b>ไม่พบปัญหา</b><p>ระบบดูการลัดวงจร พิกัด ไฟเลี้ยงไอซี กราวด์ และการตั้งโพรบให้ตลอด</p></div>}
    {issues.map((x) => <article key={x.key} className={`issue ${x.level}`}><b>{x.title}</b><p>{x.text}</p>{(x.part || x.cable) && <Btn small onClick={() => useLab.setState({ sel: x.part ? { kind: 'part', id: x.part } : { kind: 'cable', id: x.cable! } })}>เลือกบนโต๊ะ</Btn>}{x.key === 'fuse' && <Btn small kind="main" onClick={() => edit((b) => { b.meter.fuse = true; })}>เปลี่ยนฟิวส์</Btn>}</article>)}
    <details><summary>สถานะตัวจำลอง</summary><dl className="kv"><dt>เวลาในแล็บ</dt><dd>{f ? fmt(f.time, 's', 4) : '–'}</dd><dt>ความเร็ว</dt><dd>{f ? `${f.ratio.toFixed(3)} เท่าของเวลาจริง` : '–'}</dd><dt>จุดต่อ</dt><dd>{f?.netCount ?? '–'}</dd><dt>ชิ้นส่วนบนบอร์ด</dt><dd>{bench.parts.filter((p) => p.pins.some(Boolean)).length}</dd><dt>ขั้นเวลาที่คำนวณ</dt><dd>{f?.steps.toLocaleString() ?? '–'}</dd></dl></details></div></>;
}
