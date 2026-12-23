// Labs as the user meets them: what each one is, whether it is on the device, and the button that takes you in.
import { type ReactNode, useEffect, useState } from 'react';
import type { LabModule, ProjectRecord } from '../sdk/contract';
import { loadProject } from '../state/db';
import { keepQuietly, useDevice } from '../state/device';
import { labOf } from '../state/files';
import { type LabState, ROOT, about, canStore, download, inspect, loadLab, pause, removeLab, replaceLab, startLabs, useLabs } from '../state/labs';
import { go } from '../state/nav';
import { toast } from '../state/settings';
import { keepPoint } from '../state/sysdb';
import { bytes } from '../state/version';
import { Btn, ask } from './bits';
import { Frame } from './Frame';

const KEY = 'labverse.lab';
/** the lab the library and equipment pages show */
export const useLabId = () => { const l = useLabs((s) => s.list), k = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY); return l.find((x) => x.id === k)?.id ?? l[0]?.id ?? 'electronics'; };
const choose = (id: string) => localStorage.setItem(KEY, id);
export const useLabState = (id: string) => useLabs((s) => s.list.find((l) => l.id === id) ?? null);
const fail = (text: string) => (e: Error) => toast({ kind: 'bad', text, sub: e.message });

/** into the lab with an empty bench, by way of the download when there is one to do */
async function enter(l: LabState) { choose(l.id); try { if (l.phase === 'none' || l.phase === 'partial') await download(l.id); } catch { return; /* shown beside the button */ } try { const m = await loadLab(l.id); go('lab', (await m.projects.create({})).id); } catch (e) { fail('เปิดแล็บไม่ได้')(e as Error); } }
const share = (l: LabState) => (l.total ? Math.min(1, l.done / l.total) : 0);

export function EnterButton({ l, plug }: { l: LabState | null; plug?: boolean }) {
  const [busy, set] = useState(false), p = l?.phase, load = p === 'loading', go1 = async () => { if (!l || busy) return; set(true); await enter(l); set(false); };
  const text = !l ? 'กำลังเตรียม' : load ? `กำลังดาวน์โหลด ${Math.floor(share(l) * 100)}%` : p === 'none' ? 'ดาวน์โหลดและเข้าแล็บ' : p === 'partial' ? 'ดาวน์โหลดต่อ' : 'เข้าห้องแล็บ';
  return <button className={`enter${load ? ' load' : ''}`} data-plug={plug ? 'a' : undefined} disabled={!l} aria-busy={load || busy} onClick={() => void go1()} style={load && l ? ({ '--p': share(l) } as React.CSSProperties) : undefined}><span>{text}</span></button>;
}
/** one line under the button: what the download is, or what went wrong */
export function EnterNote({ l }: { l: LabState | null }) {
  const online = useDevice((s) => s.online), err = useLabs((s) => s.error); if (!l) return err ? <p className="below bad">{err}</p> : null; const i = about(l);
  if (l.error) return <p className="below bad">{l.error}</p>; if (l.phase === 'loading') return <p className="below">{bytes(l.done)} จาก {bytes(l.total)} <button className="link" onClick={() => pause(l.id)}>หยุดไว้ก่อน</button></p>;
  if (l.phase === 'none' || l.phase === 'partial') return <p className="below">{!online ? 'ต่ออินเทอร์เน็ตเพื่อดาวน์โหลดครั้งแรก' : `ดาวน์โหลดครั้งเดียวราว ${bytes(i.transfer)} จากนั้นใช้ได้โดยไม่ต้องต่อเน็ต`}</p>; return null;
}

const WORD = { none: 'ยังไม่ได้ดาวน์โหลด', partial: 'ดาวน์โหลดค้างไว้', loading: 'กำลังดาวน์โหลด', ready: 'อยู่ในเครื่องครบทุกไฟล์', direct: 'พร้อมใช้' };
function offline(l: LabState) { return l.phase === 'ready' ? 'ใช้ได้โดยไม่ต้องต่อเน็ต' : l.phase === 'direct' ? (canStore() ? '' : location.protocol === 'https:' || /^(localhost|127\.)/.test(location.hostname) ? 'มากับแอปแล้ว' : 'ใช้ได้เฉพาะตอนออนไลน์ เบราว์เซอร์นี้เก็บไฟล์แล็บไม่ได้') : 'ยังใช้แบบออฟไลน์ไม่ได้'; }

export function LabCard({ l, bare }: { l: LabState; bare?: boolean }) {
  const i = about(l), [busy, set] = useState(''), files = l.current?.manifest.files, run = (t: string, f: () => Promise<unknown>, bad: string) => { set(t); void f().catch(fail(bad)).finally(() => set('')); };
  const inside = l.phase === 'ready' || l.phase === 'direct', cover = `${ROOT}labs/${l.id}/${l.current?.version ?? i.version}/${i.cover}`;
  return <article className={`labcard${bare ? ' bare' : ''}`}>
    <div className="cover"><img src={cover} alt={`ภาพปก ${i.name}`} loading="lazy" /></div>
    <div className="labtext"><h2>{i.name}</h2><p className="lead">{i.subject}</p><p>{i.description}</p>
      <dl className="facts"><div><dt>รุ่น</dt><dd>{l.current?.version ?? i.version}</dd></div><div><dt>{l.phase === 'ready' ? 'ใช้พื้นที่' : 'ดาวน์โหลดราว'}</dt><dd>{l.phase === 'ready' ? bytes(files!.reduce((s, f) => s + f.size, 0)) : bytes(i.transfer)}</dd></div>{l.phase !== 'ready' && <div><dt>ใช้พื้นที่</dt><dd>{bytes(i.size)}</dd></div>}<div><dt>สถานะ</dt><dd>{WORD[l.phase]}</dd></div><div><dt>ออฟไลน์</dt><dd>{offline(l)}</dd></div></dl>
      {l.phase === 'loading' && <><progress value={l.done} max={l.total || 1} aria-label={`ดาวน์โหลด ${i.name}`} /><p className="note">{bytes(l.done)} จาก {bytes(l.total)}</p></>}
      {l.error && <p className="below bad">{l.error}</p>}
      {l.update && l.phase === 'ready' && <div className="rel"><b>มีรุ่น {l.update.version}</b><ul>{l.update.notes.map((n) => <li key={n}>{n}</li>)}</ul><small>ไฟล์ที่ไม่เปลี่ยนจะไม่ดาวน์โหลดซ้ำ รุ่นเดิมใช้ได้จนกว่ารุ่นใหม่จะครบและผ่านการตรวจ</small></div>}
      {l.tooNew && <p className="note">รุ่น {l.tooNew.version} ต้องใช้ LABVERSE รุ่นใหม่กว่านี้ อัปเดตแอปก่อน</p>}
      <div className="row">{bare && inside && <EnterButton l={l} />}
        {l.phase === 'loading' ? <Btn icon="pause" onClick={() => pause(l.id)}>หยุดไว้ก่อน</Btn> : l.phase === 'none' || l.phase === 'partial' ? <Btn kind="main" icon="down2" onClick={() => void download(l.id).catch(() => {})}>{l.phase === 'partial' ? 'ดาวน์โหลดต่อ' : 'ดาวน์โหลดแล็บ'}</Btn> : <>{l.update && <Btn kind="main" icon="down2" onClick={() => void download(l.id).catch(() => {})}>อัปเดตแล็บ</Btn>}<Btn icon="sheet" onClick={() => { choose(l.id); go('experiments'); }}>การทดลอง</Btn><Btn icon="scope" onClick={() => { choose(l.id); go('equipment'); }}>เครื่องมือ</Btn></>}
        {l.full && l.current && <Btn onClick={() => run('swap', () => replaceLab(l.id), 'อัปเดตไม่สำเร็จ')}>ลบรุ่นเดิมก่อนแล้วลองใหม่</Btn>}</div>
      {(l.phase === 'ready' || l.phase === 'partial') && <div className="row quiet"><Btn small kind="ghost" icon="check" disabled={!!busy} onClick={() => run('check', async () => { const r = await inspect(l.id); toast(r.bad ? { kind: 'warn', text: `พบไฟล์เสีย ${r.bad} จาก ${r.files} ไฟล์`, sub: 'กดดาวน์โหลดต่อเพื่อแก้เฉพาะไฟล์นั้น' } : { kind: 'good', text: `ไฟล์ครบและถูกต้องทั้ง ${r.files} ไฟล์` }); }, 'ตรวจไฟล์ไม่ได้')}>{busy === 'check' ? 'กำลังตรวจไฟล์' : 'ตรวจไฟล์'}</Btn>
        <Btn small kind="ghost" icon="trash" disabled={!!busy} onClick={() => void ask({ title: `ลบไฟล์ของ ${i.name}`, text: 'คืนพื้นที่ในเครื่อง โปรเจกต์ ค่าที่บันทึก และใบงานของคุณยังอยู่ครบ จะเปิดได้อีกเมื่อดาวน์โหลดแล็บใหม่', yes: 'ลบไฟล์แล็บ', bad: true }).then((y) => { if (y) run('drop', () => removeLab(l.id), 'ยังลบไม่ได้'); })}>ลบไฟล์แล็บ</Btn></div>}
    </div></article>;
}

function Problem({ title, text }: { title: string; text: string }) { return <div className="boot"><h2>{title}</h2><p>{text}</p><p>โปรเจกต์ที่บันทึกไว้ยังอยู่ครบ</p><div className="row"><Btn kind="main" onClick={() => location.reload()}>เปิดใหม่</Btn><Btn onClick={() => go('home')}>กลับหน้าแรก</Btn></div></div>; }
/** shows a page of a lab once the lab runs, and its card with the download until then */
export function LabGate({ id, title, show }: { id: string; title: string; show: (m: LabModule) => ReactNode }) {
  const l = useLabState(id), ready = useLabs((s) => s.ready), err = useLabs((s) => s.error), [m, set] = useState<LabModule | null>(null), [bad, setBad] = useState(''), can = l?.phase === 'ready' || l?.phase === 'direct';
  useEffect(() => { void startLabs(); }, []); useEffect(() => { if (!can || m?.id === id) return; let live = true; setBad(''); loadLab(id).then((x) => live && set(x), (e: Error) => live && setBad(e.message)); return () => { live = false; }; }, [id, can]);
  if (m?.id === id) return <>{show(m)}</>; if (bad && can) return <Problem title="เปิดแล็บไม่ได้" text={bad} />; if (!ready || can) return <div className="boot"><p>กำลังเปิดห้องแล็บ</p></div>;
  return <Frame title={title} sub="ต้องมีไฟล์ของแล็บในเครื่องก่อน จึงจะเปิดหน้านี้ได้">{l ? <LabCard l={l} /> : <div className="empty"><h2>ไม่พบแล็บนี้</h2><p>{err || 'รายการแล็บของเว็บไซต์นี้ไม่มีแล็บที่โปรเจกต์ต้องใช้'}</p></div>}</Frame>;
}
/** a saved project: find out which lab made it, then open it there */
export function OpenProject({ id }: { id: string }) {
  const [p, set] = useState<ProjectRecord | null | undefined>(undefined);
  useEffect(() => { void loadProject(id).then(async (x) => { if (x) await keepPoint(x, 'open').catch(() => {}); set(x ?? null); void keepQuietly(); }, () => set(null)); }, [id]);
  useEffect(() => { if (p === null) { toast({ kind: 'warn', text: 'ไม่พบโปรเจกต์นี้ในเครื่อง' }); go('projects', null, true); } }, [p]); if (!p) return <div className="boot"><p>กำลังเปิดโปรเจกต์</p></div>;
  return <LabGate id={labOf(p)} title={p.name} show={(m) => (m.projects.reads.includes(p.v) ? <m.pages.Lab key={id} id={id} /> : <Problem title="โปรเจกต์นี้มาจากแล็บรุ่นที่ใหม่กว่า" text="อัปเดตแล็บจากหน้าแรก แล้วเปิดโปรเจกต์อีกครั้ง" />)} />;
}
