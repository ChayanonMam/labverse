// Saved work of every lab. Records are treated as closed envelopes here, so all of this works while a lab is not installed.
import { useEffect, useRef, useState } from 'react';
import type { ProjectRecord } from '../sdk/contract';
import { deleteProject, listProjects, loadProject, saveProject } from '../state/db';
import { duplicateProject, labOf, packProject, pickFile, saveFile, unpackProject } from '../state/files';
import { about, loadLab, useLabs } from '../state/labs';
import { go } from '../state/nav';
import { toast } from '../state/settings';
import { type Point, dropPoints, keepPoint, points } from '../state/sysdb';
import { BenchPic } from './Brand';
import { Frame } from './Frame';
import { useLabId } from './Labs';
import { Btn, MODE, ago, ask } from './bits';

const WHY = { open: 'ก่อนเปิดครั้งนั้น', save: 'บันทึกเอง', update: 'ก่อนอัปเดตแอป', restore: 'ก่อนย้อนกลับ' };
/** earlier states of one project, newest first */
function Past({ p, done }: { p: ProjectRecord; done: (changed: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null), [l, set] = useState<Point[] | null>(null); useEffect(() => { ref.current?.showModal(); void points(p.id).then(set, () => set([])); }, [p.id]);
  const back = async (x: Point) => { const now = await loadProject(p.id); if (now) await keepPoint(now, 'restore'); await saveProject({ ...x.record, updated: Date.now() }); toast({ kind: 'good', text: `ย้อน ${p.name} กลับแล้ว`, sub: 'สภาพก่อนย้อนเก็บไว้ในรายการเดียวกัน' }); done(true); };
  return <dialog ref={ref} className="ask" onCancel={(e) => { e.preventDefault(); done(false); }}><h2>ย้อน {p.name}</h2><p>เลือกสภาพที่ต้องการ ภาพและเอกสารที่ลบไปแล้วจะไม่กลับมา</p>{l && !l.length && <p className="note">ยังไม่มีจุดย้อนกลับ ระบบเก็บให้ทุกครั้งที่เปิดโปรเจกต์ กดบันทึก หรืออัปเดตแอป</p>}<div className="past">{l?.map((x) => <button key={x.id} onClick={() => void back(x).catch((e: Error) => toast({ kind: 'bad', text: 'ย้อนกลับไม่ได้', sub: e.message }))}><b>{new Date(x.t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}</b><small>{WHY[x.why]}</small></button>)}</div><div className="row end"><Btn onClick={() => done(false)}>ปิด</Btn></div></dialog>;
}

export function Projects() {
  const [list, set] = useState<ProjectRecord[] | null>(null), [past, setPast] = useState<ProjectRecord | null>(null), labs = useLabs((s) => s.list), cur = useLabId(), load = () => void listProjects().then(set, () => set([])); useEffect(load, []);
  const act = (f: () => Promise<unknown>, bad: string) => void f().then(load).catch((x) => toast({ kind: 'bad', text: bad, sub: (x as Error).message }));
  const open = async () => { const f = await pickFile('.labverse,.json,application/json'); if (f) act(async () => { const p = await unpackProject(await f.text()); toast({ kind: 'good', text: `นำเข้า ${p.name} แล้ว` }); }, 'นำเข้าโปรเจกต์ไม่ได้'); };
  const has = (p: ProjectRecord) => labs.find((l) => l.id === labOf(p)), out = async (p: ProjectRecord) => { const l = has(p); let net: string | undefined; if (l && (l.phase === 'ready' || l.phase === 'direct')) try { net = (await loadLab(l.id)).projects.netlist?.(p); } catch { /* the project is complete without it */ } await saveFile(`${p.name}.labverse`, await packProject(p, net)); };
  return <Frame title="โปรเจกต์ที่บันทึก" sub="เก็บอยู่ในเครื่องนี้เท่านั้น ส่งออกไว้เพื่อสำรองหรือย้ายเครื่อง" side={<><Btn icon="up2" onClick={() => void open()}>นำเข้าโปรเจกต์</Btn><Btn kind="main" icon="plus" onClick={() => void loadLab(cur).then((m) => m.projects.create({})).then((p) => go('lab', p.id), (e: Error) => toast({ kind: 'warn', text: 'เปิดโต๊ะใหม่ไม่ได้', sub: e.message }))}>โต๊ะใหม่</Btn></>}>
    {list && !list.length && <div className="empty"><h2>ยังไม่มีโปรเจกต์</h2><p>เปิดโต๊ะใหม่ หรือเลือกการทดลอง ระบบจะบันทึกให้เองระหว่างทำ</p></div>}
    <div className="cards">{list?.map((p) => { const l = has(p), away = l && (l.phase === 'none' || l.phase === 'partial' || l.phase === 'loading'); return <article key={p.id} className="proj"><button className="shot" onClick={() => go('lab', p.id)} aria-label={`เปิด ${p.name}`}><BenchPic id={p.id} alt="" /></button><div><b>{p.name}</b><small>{MODE[p.mode ?? ''] ?? ''} แก้ไข {ago(p.updated)}{p.progress?.grade ? ` ได้ ${p.progress.grade.score}/100` : ''}</small>{(away || labs.length > 1) && <small>{l ? about(l).name : labOf(p)}{away ? ' ยังไม่ได้ดาวน์โหลด' : ''}</small>}</div><div className="row">
      <Btn small icon="edit" title="เปลี่ยนชื่อ" onClick={() => void ask({ title: 'เปลี่ยนชื่อโปรเจกต์', text: 'ใช้ชื่อที่หาเจอง่าย', yes: 'บันทึกชื่อ', input: p.name }).then((n) => { if (n) act(() => saveProject({ ...p, name: n }), 'เปลี่ยนชื่อไม่ได้'); })} /><Btn small icon="copy" title="ทำสำเนา" onClick={() => act(() => duplicateProject(p.id), 'ทำสำเนาไม่ได้')} /><Btn small icon="down2" title="ส่งออกไฟล์" onClick={() => act(() => out(p), 'ส่งออกไม่ได้')} /><Btn small icon="undo" title="ย้อนไปสภาพก่อนหน้า" onClick={() => setPast(p)} />
      <Btn small icon="trash" title="ลบ" onClick={() => void ask({ title: `ลบ ${p.name}`, text: 'วงจร ค่าที่บันทึก ภาพ และเอกสารในโปรเจกต์นี้จะหายไปและกู้คืนไม่ได้', yes: 'ลบโปรเจกต์', bad: true }).then((y) => { if (y) act(async () => { await deleteProject(p.id); await dropPoints(p.id).catch(() => {}); }, 'ลบไม่ได้'); })} /></div></article>; })}</div>
    {past && <Past p={past} done={(c) => { setPast(null); if (c) load(); }} />}
  </Frame>;
}
