// The experiment sheet: steps with live verdicts, the result table, exam and troubleshooting.
import { Btn, Icon, Switch, ask, go } from '@sdk';
import { useState } from 'react';
import { PARTS, fmt } from '../core/parts';
import type { Experiment, Line } from '../exp/format';
import { errorPct, latest, readInstrument } from '../exp/grade';
import { findExperiment, startProject } from '../state/files';
import { type Guide, currentStep, useGuide } from '../state/guide';
import type { Row } from '../state/project';
import type { Session } from '../state/session';
import { fx } from '../state/fx';
import { useLab } from '../state/store';

/** text with a prefix ("4.7k", "3,16 mA", "1.6 kHz") to a number in base units */
export function parseValue(s: string): number | null { const m = /^\s*([−+-]?\d*[.,]?\d+(?:e[+-]?\d+)?)\s*([GMkKmuµnp]?)\s*[^\d]*$/i.exec(s.trim()); if (!m) return null; const k: Record<string, number> = { G: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, u: 1e-6, µ: 1e-6, n: 1e-9, p: 1e-12, '': 1 }, v = parseFloat(m[1].replace('−', '-').replace(',', '.')) * (k[m[2]] ?? 1); return Number.isFinite(v) ? v : null; }

function LineRow({ l, rows, show, ses }: { l: Line; rows: Row[]; show: boolean; ses: Session }) {
  const { addRow, toast } = useLab.getState(), [open, setOpen] = useState(false), sim = latest(rows, l.key, 'sim'), real = latest(rows, l.key, 'real');
  const put = (value: number, source: 'sim' | 'real', hand: boolean) => { addRow({ label: l.label, unit: l.unit, source, value, theory: show ? l.theory : null, key: l.key, hand }); fx.play('button'); };
  const grab = () => { const r = readInstrument(l.from!, useLab.getState().project.bench, ses.sim.frame); if (typeof r === 'string') toast({ kind: 'warn', text: 'ยังบันทึกไม่ได้', sub: r }); else if (r.unit && r.unit !== l.unit) toast({ kind: 'warn', text: 'มิเตอร์อยู่คนละย่านกับค่านี้', sub: `ช่องนี้ต้องการหน่วย ${l.unit} แต่มิเตอร์วัดเป็น ${r.unit}` }); else put(+r.value.toPrecision(5), 'sim', false); };
  const err = (r: Row | null) => (r && show ? (() => { const p = errorPct(r.value!, l.theory); return <em className={Math.abs(p) <= l.tol ? 'good' : 'off'}>{p >= 0 ? '+' : '−'}{Math.abs(p).toFixed(1)} %</em>; })() : null);
  const src = l.from?.startsWith('meter') ? 'จากมิเตอร์' : l.from?.startsWith('counter') ? 'จากเครื่องนับ' : l.from ? 'จากสโคป' : '';
  return <div className={`line${sim ? ' done' : ''}`}><div className="lh"><b>{l.label}</b>{show && <small title={l.formula}>ทฤษฎี {fmt(l.theory, l.unit, 4)}{l.formula ? ` จาก ${l.formula}` : ''}</small>}</div>
    <div className="lv"><span><small>จำลอง</small><b>{sim ? fmt(sim.value!, l.unit, 4) : '–'}</b>{err(sim)}</span><span><small>วัดจริง</small><b>{real ? fmt(real.value!, l.unit, 4) : '–'}</b>{err(real)}</span></div>
    <div className="row">{l.from && <Btn small kind="soft" onClick={grab}>บันทึก{src}</Btn>}<Btn small kind="ghost" on={open} onClick={() => setOpen(!open)}>พิมพ์ค่า</Btn></div>
    {open && <form className="typed" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget), v = parseValue(String(d.get('v'))), src = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') as 'sim' | 'real'; if (v === null) { toast({ kind: 'warn', text: 'อ่านตัวเลขไม่ได้', sub: 'พิมพ์เช่น 4.95, 3.2m หรือ 1.59k' }); return; } put(v, src, true); setOpen(false); }}><input name="v" autoFocus inputMode="text" placeholder={`ค่าในหน่วย ${l.unit} เช่น 3.2m`} aria-label={`ค่าของ ${l.label}`} /><button className="btn small soft" value="sim"><span>อ่านจากแล็บนี้</span></button><button className="btn small ghost" value="real"><span>วัดจากของจริง</span></button></form>}
  </div>;
}

function Steps({ e, guide, hints }: { e: Experiment; guide: Guide; hints: boolean }) {
  const { res, busy } = useGuide(), passed = useLab((s) => s.project.progress.passed), look = useLab((s) => s.look), i = currentStep(e, passed);
  return <ol className="steps">{e.steps.map((s, k) => { const done = passed.includes(`s${k}`), now = k === i; return <li key={k} className={done ? 'done' : now ? 'now' : ''}><i>{done ? <Icon n="ok" s={16} /> : k + 1}</i><div><p>{s.text}</p>{now && <>
    {hints && s.hint && <p className="hint">{s.hint}</p>}{hints && s.need.length > 0 && res.some((r) => r && !r.ok) && <ul className="why">{res.map((r, n) => r && !r.ok && r.why ? <li key={n}>{r.why}</li> : null)}</ul>}{busy && <p className="note">กำลังทดสอบวงจรของคุณ</p>}
    <div className="row">{s.view && <Btn small kind="ghost" icon="show" onClick={() => (s.view === 'top' || s.view === 'bench' ? look(s.view) : look('focus', s.view as never))}>ไปที่จุดนี้</Btn>}<Btn small kind={s.need.length ? 'ghost' : 'soft'} onClick={() => guide.pass(k)}>{s.need.length ? 'ข้ามขั้นนี้' : 'ทำแล้ว'}</Btn></div></>}</div></li>; })}</ol>;
}

export function SheetPanel({ guide, ses, openDocs }: { guide: Guide | null; ses: Session; openDocs: () => void }) {
  const p = useLab((s) => s.project), patch = useLab((s) => s.patch), job = useGuide((s) => s.job), e = findExperiment(p.exp), pr = p.progress, [tab, setTab] = useState<'do' | 'why'>('do');
  if (!e || !guide) return <><h2>ใบงาน</h2><div className="scroll"><div className="empty small"><b>{p.exp ? 'ไม่พบใบงานของโปรเจกต์นี้' : 'โต๊ะนี้ไม่มีใบงาน'}</b><p>เปิดการทดลองจากคลัง หรือเปิดเอกสารของคุณวางไว้ข้างโต๊ะ</p><div className="row"><Btn kind="main" onClick={() => go('experiments')}>เลือกการทดลอง</Btn><Btn icon="sheet" onClick={openDocs}>เปิดเอกสาร</Btn></div></div></div></>;
  const exam = p.mode === 'exam', fix = p.mode === 'trouble', g = pr.grade, show = !exam || !!g;
  const table = e.table.length > 0 && !fix && <section><h3>ตารางผล</h3>{e.table.map((l) => <LineRow key={l.key} l={l} rows={p.rows} show={show} ses={ses} />)}</section>;
  return <><h2>{e.title}</h2>{!exam && !fix && <div className="pick tabs">{([['do', 'ทำการทดลอง'], ['why', 'ทฤษฎี']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>}
    <div className="scroll">
      {tab === 'why' && !exam && !fix ? <section className="theory">{e.theory.map((t) => <p key={t}>{t}</p>)}{e.formulas?.map((f) => <code key={f}>{f}</code>)}<h3>ความปลอดภัย</h3><ul>{e.safety.map((t) => <li key={t}>{t}</li>)}</ul></section> : <>
        {exam && <section><p>{e.summary}</p><h3>วงจรต้องทำได้</h3><ul className="must">{e.verify.map((v) => { const r = g?.items.find((x) => x.label === v.label); return <li key={v.label} className={r ? (r.ok ? 'good' : 'off') : ''}>{v.label}{r && !r.ok && r.why && <small>{r.why}</small>}</li>; })}</ul><p className="note">อุปกรณ์ที่ให้ {e.need.map(([t, n, v]) => `${PARTS.get(t)!.th}${typeof v === 'number' ? ' ' + fmt(v, PARTS.get(t)!.unit!) : ''} ${n} ตัว`).join(', ') || 'เครื่องมือบนโต๊ะ'}</p></section>}
        {fix && <section>{pr.finished ? <div className="verdict good"><b>ซ่อมสำเร็จ</b><p>จุดเสียคือ {pr.fault}</p><small>ทดสอบไป {pr.attempts} ครั้ง</small><div className="row"><Btn small kind="soft" onClick={() => void startProject(e, 'trouble').then((n) => go('lab', n.id))}>หาจุดเสียใหม่</Btn></div></div> : <><p>วงจรนี้ต่อไว้ครบแล้วแต่ทำงานไม่ถูกต้อง มีจุดเสียหนึ่งจุด หาให้พบด้วยเครื่องวัด แล้วย้ายสายหรือเปลี่ยนชิ้นส่วนที่เสีย</p><h3>วงจรที่ดีต้องทำได้</h3><ul className="must">{e.verify.map((v) => <li key={v.label}>{v.label}</li>)}</ul>{!!e.formulas?.length && <section className="theory">{e.formulas.map((f) => <code key={f}>{f}</code>)}</section>}<Btn kind="main" disabled={!!job || !pr.fault} onClick={() => void guide.tryFix()}>ทดสอบวงจร</Btn></>}</section>}
        {!exam && !fix && <><Switch on={pr.hints} set={(v) => patch((q) => { q.progress = { ...q.progress, hints: v }; })} label="คำใบ้" /><Steps e={e} guide={guide} hints={pr.hints} /></>}
        {table}
        {exam && <section>{g && <div className={`verdict ${g.score >= 60 ? 'good' : 'off'}`}><b>{g.score} จาก 100</b><small>ส่งครั้งที่ {pr.attempts}</small><ul>{g.items.map((x) => <li key={x.label} className={x.ok ? 'good' : 'off'}><span>{x.label}</span><em>{+x.got.toFixed(1)}/{+x.max.toFixed(1)}</em>{x.why && <small>{x.why}</small>}</li>)}</ul></div>}<Btn kind="main" disabled={!!job} onClick={() => void ask({ title: g ? 'ส่งตรวจอีกครั้ง' : 'ส่งตรวจ', text: 'ระบบจะทดสอบวงจรบนโต๊ะตอนนี้และเทียบค่าที่บันทึก', yes: 'ส่งตรวจ' }).then((y) => { if (y) void guide.submit(); })}>{g ? 'ส่งตรวจอีกครั้ง' : 'ส่งตรวจ'}</Btn></section>}
      </>}
      {job && <div className="job" role="status">{job}</div>}
    </div></>;
}
