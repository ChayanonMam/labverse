// The experiment library: what each one teaches, what it needs, and three ways to do it.
import { useEffect, useMemo, useState } from 'react';
import { Btn, Frame, Icon, type ProjectRecord, ask, go, listProjects, pickFile, toast, useNav } from '@sdk';
import { PARTS, fmt } from '../core/parts';
import type { Experiment } from '../exp/format';
import { GROUPS } from '../exp/library';
import { allExperiments, importExperiment, loadCustom, removeCustom, startProject } from '../state/files';
import type { Mode } from '../state/project';
import { Thumb } from './Thumb';

const partName = (t: string) => PARTS.get(t)!;
export function Experiments() {
  const arg = useNav((s) => s.arg), [, tick] = useState(0), [projects, setP] = useState<ProjectRecord[]>([]), list = allExperiments(), open = list.find((e) => e.id === arg) ?? null;
  useEffect(() => { void loadCustom().then(() => tick((x) => x + 1)); void listProjects().then((l) => setP(l.filter((p) => (p.lab ?? 'electronics') === 'electronics'))); }, []);
  const best = useMemo(() => { const m = new Map<string, { score: number | null; done: boolean }>(); for (const p of projects) if (p.exp) { const o = m.get(p.exp) ?? { score: null, done: false }, g = p.progress?.grade?.score; if (g !== undefined) o.score = Math.max(o.score ?? 0, g); o.done ||= !!p.progress?.finished; m.set(p.exp, o); } return m; }, [projects]);
  const add = async () => { const f = await pickFile('.json,application/json'); if (!f) return; try { const e = await importExperiment(f); tick((x) => x + 1); go('experiments', e.id); toast({ kind: 'good', text: `เพิ่มใบงาน ${e.title} แล้ว` }); } catch (x) { toast({ kind: 'bad', text: 'นำเข้าใบงานไม่ได้', sub: (x as Error).message }); } };
  const start = async (e: Experiment, m: Mode) => go('lab', (await startProject(e, m)).id);
  return <Frame title="การทดลอง" sub="ชุดนี้เขียนขึ้นสำหรับ LABVERSE เป็นข้อเสนอ ไม่ใช่หลักสูตรทางการของสถาบันใด" side={<Btn icon="plus" onClick={() => void add()}>นำเข้าใบงานของครู</Btn>}>
    <div className={`exps${open ? ' split' : ''}`}>
      <div className="list">{(Object.keys(GROUPS) as Experiment['group'][]).map((g) => { const l = list.filter((e) => e.group === g); return l.length ? <section key={g}><h2>{GROUPS[g]}</h2>{l.map((e) => { const b = best.get(e.id); return <button key={e.id} className={`exp${open?.id === e.id ? ' on' : ''}`} onClick={() => go('experiments', e.id, !!open)}><i>{e.no ?? <Icon n="sheet" s={18} />}</i><span><b>{e.title}</b><small>{e.summary}</small></span><em>{b?.score != null ? `${b.score}/100` : b?.done ? 'ทำแล้ว' : `${e.minutes} นาที`}</em></button>; })}</section> : null; })}</div>
      {open && <article className="detail" key={open.id}><Btn icon="x" title="ปิดรายละเอียด" small onClick={() => go('experiments', null, true)} /><h2>{open.title}</h2><p className="lead">{open.summary}</p>
        <div className="starts"><Btn kind="main" onClick={() => void start(open, 'guided')}>ทำตามขั้นตอน</Btn>{open.verify.length > 0 && <Btn onClick={() => void start(open, 'exam')}>โหมดสอบ</Btn>}{open.verify.length > 0 && open.stages.some((s) => s.parts?.length) && <Btn onClick={() => void start(open, 'trouble')}>หาจุดเสีย</Btn>}</div>
        <dl className="modes"><dt>ทำตามขั้นตอน</dt><dd>มีคำใบ้ และตรวจแต่ละขั้นจากวงจรที่ต่อจริง ปิดคำใบ้ได้</dd><dt>โหมดสอบ</dt><dd>ไม่มีคำใบ้ ให้คะแนนจากการต่อวงจร ผลการทำงาน และค่าที่บันทึก</dd>{open.stages.some((s) => s.parts?.length) && <><dt>หาจุดเสีย</dt><dd>รับวงจรที่ต่อเสร็จแล้วแต่มีของเสียซ่อนอยู่หนึ่งจุด</dd></>}</dl>
        <h3>เมื่อทำจบจะทำได้</h3><ul>{open.goals.map((g) => <li key={g}>{g}</li>)}</ul>
        {open.need.length > 0 && <><h3>ชิ้นส่วน</h3><div className="needs">{open.need.map(([t, n, v], i) => <span key={i}><Thumb type={t} o={typeof v === 'number' ? { value: v } : v ? { variant: String(v) } : {}} /><b>{typeof v === 'number' ? fmt(v, partName(t).unit ?? '') : v ? partName(t).variants?.find((x) => x.key === v)?.label ?? v : partName(t).type}</b><small>{n} ตัว</small></span>)}</div></>}
        <h3>ความปลอดภัย</h3><ul>{open.safety.map((g) => <li key={g}>{g}</li>)}</ul>
        {open.origin === 'teacher' && <Btn icon="trash" small onClick={() => void ask({ title: 'ลบใบงานนี้', text: 'โปรเจกต์ที่ทำไว้จะยังอยู่ แต่จะไม่มีขั้นตอนและตารางของใบงาน', yes: 'ลบใบงาน', bad: true }).then(async (y) => { if (y) { await removeCustom(open.id); go('experiments', null, true); } })}>ลบใบงาน</Btn>}</article>}
    </div>
  </Frame>;
}
