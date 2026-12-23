import { useEffect, useState } from 'react';
import type { EngineCheck } from '../sdk/contract';
import { makeBackup, restoreBackup } from '../state/backup';
import { type Usage, installApp, keepData, usage, useDevice } from '../state/device';
import { native, pickFile, saveFile } from '../state/files';
import { CORE, about, loadLab, useLabs } from '../state/labs';
import { go } from '../state/nav';
import { toast } from '../state/settings';
import { bytes } from '../state/version';
import { Frame, Prefs } from './Frame';
import { useLabId, useLabState } from './Labs';
import { Updates } from './Updates';
import { Btn, ask } from './bits';

export function Install() {
  const d = useDevice(); if (native()) return null;
  return <section><h3>ติดตั้งเป็นแอป</h3>{d.installed ? <p className="note">กำลังใช้แบบแอปอยู่แล้ว การอัปเดตมาทางเว็บ ไม่ต้องติดตั้งซ้ำ</p> : d.can ? <><p className="note">เปิดในหน้าต่างของตัวเอง มีไอคอนบนเครื่อง และใช้ได้โดยไม่ต้องต่อเน็ต</p><div className="row"><Btn kind="main" icon="down2" onClick={() => void installApp()}>ติดตั้ง LABVERSE</Btn></div></> : d.byHand ? <p className="note">บน iPhone และ iPad เปิดหน้านี้ใน Safari แตะปุ่มแชร์ แล้วเลือกเพิ่มไปยังหน้าจอโฮม แอปบนหน้าจอโฮมอาจเก็บข้อมูลแยกจาก Safari ใช้ไฟล์สำรองย้ายโปรเจกต์ข้ามไป</p> : <p className="note">เบราว์เซอร์นี้ยังไม่เสนอให้ติดตั้ง ลองดูในเมนูของเบราว์เซอร์ หรือเปิดด้วย Chrome หรือ Edge</p>}</section>;
}
function Storage() {
  const [u, set] = useState<Usage | null>(null), kept = useDevice((s) => s.kept), labs = useLabs((s) => s.list), k = labs.map((l) => l.phase).join(); useEffect(() => { void usage().then(set, () => {}); }, [k]);
  return <section><h3>พื้นที่ในเครื่อง</h3>{u && <dl className="use"><dt>ไฟล์แล็บ</dt><dd>{bytes(u.labs)}</dd><dt>โปรเจกต์ {u.count} รายการ</dt><dd>{bytes(u.projects)}</dd><dt>ใช้ทั้งหมด</dt><dd>{bytes(u.used)}</dd>{u.quota > 0 && <><dt>เบราว์เซอร์ให้ใช้ได้ราว</dt><dd>{bytes(u.quota)}</dd></>}</dl>}
    <p className="note">{native() ? 'ข้อมูลเก็บในพื้นที่ของแอป การถอนการติดตั้งจะลบข้อมูลทั้งหมด' : kept ? 'เบราว์เซอร์รับปากว่าจะไม่ลบข้อมูลเองเมื่อพื้นที่ใกล้เต็ม แต่การล้างข้อมูลเว็บไซต์หรือถอนแอปยังลบทุกอย่างได้' : 'เบราว์เซอร์อาจลบข้อมูลนี้เองเมื่อพื้นที่ใกล้เต็มหรือไม่ได้เปิดนาน'} พื้นที่นี้ไม่ใช่ที่สำรองถาวร เก็บไฟล์สำรองไว้ที่อื่นด้วยเสมอ</p>
    {!native() && !kept && <div className="row"><Btn onClick={() => void keepData().then((ok) => toast(ok ? { kind: 'good', text: 'เบราว์เซอร์จะเก็บข้อมูลไว้ให้' } : { kind: 'warn', text: 'เบราว์เซอร์ยังไม่อนุญาต', sub: 'มักอนุญาตหลังติดตั้งเป็นแอปหรือใช้งานบ่อย ระหว่างนี้ส่งออกไฟล์สำรองไว้' }))}>ขอให้เก็บข้อมูลถาวร</Btn></div>}</section>;
}
function Backup() {
  const [busy, set] = useState(''), fail = (text: string) => (e: Error) => toast({ kind: 'bad', text, sub: e.message });
  const out = async () => { set('กำลังรวบรวมโปรเจกต์'); try { const b = await makeBackup((a, n) => set(`รวบรวมแล้ว ${a} จาก ${n} โปรเจกต์`)), d = new Date(), z = (n: number) => String(n).padStart(2, '0'); await saveFile(`LABVERSE ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.labverse-backup`, b.data); toast({ kind: 'good', text: `สำรองแล้ว ${b.projects} โปรเจกต์`, sub: `ไฟล์ขนาด ${bytes(b.data.size)}` }); } catch (e) { fail('สำรองข้อมูลไม่สำเร็จ')(e as Error); } set(''); };
  const back = async () => { const f = await pickFile('.labverse-backup'); if (!f || !(await ask({ title: 'กู้คืนจากไฟล์สำรอง', text: 'เพิ่มโปรเจกต์จากไฟล์เข้ามาในเครื่องนี้ ของที่มีอยู่จะไม่ถูกทับ ถ้าโปรเจกต์เดียวกันแก้ต่างกัน จะเก็บไว้ทั้งสองฉบับ', yes: 'กู้คืน' }))) return; set('กำลังอ่านไฟล์'); try { const r = await restoreBackup(f, (a, n) => set(`กู้คืนแล้ว ${a} จาก ${n}`)), l = [r.added && `เพิ่ม ${r.added}`, r.copied && `เก็บเป็นอีกฉบับ ${r.copied}`, r.same && `มีอยู่แล้ว ${r.same}`, r.damaged && `อ่านไม่ได้ ${r.damaged}`].filter(Boolean).join(', '); toast({ kind: r.damaged || r.short ? 'warn' : 'good', text: r.short ? 'ไฟล์สำรองขาดท้าย กู้คืนเท่าที่อ่านได้' : 'กู้คืนเสร็จแล้ว', sub: l || 'ไม่มีโปรเจกต์ในไฟล์' }); } catch (e) { fail('กู้คืนไม่สำเร็จ')(e as Error); } set(''); };
  return <section><h3>สำรองและย้ายเครื่อง</h3><p className="note">ไฟล์เดียวมีทุกโปรเจกต์ ภาพ เอกสาร ใบงานที่เพิ่ม และการตั้งค่า นำไปเปิดในเครื่องอื่นได้โดยไม่ต้องมีบัญชี</p><div className="row"><Btn kind="soft" icon="down2" disabled={!!busy} onClick={() => void out()}>สำรองทั้งหมด</Btn><Btn icon="up2" disabled={!!busy} onClick={() => void back()}>กู้คืนจากไฟล์</Btn></div>{busy && <p className="note" role="status">{busy}</p>}</section>;
}
/** runs the real solver here and now; there is no result to show until it has answered */
function Engine() {
  const id = useLabId(), l = useLabState(id), [r, set] = useState<EngineCheck | 'busy' | null>(null); if (!l || !(l.phase === 'ready' || l.phase === 'direct')) return null;
  return <section><h3>ตัวจำลองบนเครื่องนี้</h3><p className="note">{about(l).engine} คำนวณในเครื่องของคุณ กดทดสอบเพื่อให้แก้วงจรที่รู้คำตอบ</p>{r === 'busy' ? <p className="note">กำลังคำนวณ</p> : r && <p className={r.ok ? 'okay' : 'below bad'}>{r.ok ? 'ทำงานถูกต้อง' : 'ทำงานไม่ถูกต้อง'} {r.detail} ใช้เวลา {(r.ms / 1000).toFixed(2)} วินาที</p>}<div className="row"><Btn disabled={r === 'busy'} onClick={() => { set('busy'); void loadLab(id).then((m) => m.engine.selfTest()).then(set, (e: Error) => set({ ok: false, ms: 0, detail: e.message })); }}>ทดสอบตัวจำลอง</Btn></div></section>;
}
function LabPrefs() { const id = useLabId(), l = useLabState(id), can = l?.phase === 'ready' || l?.phase === 'direct', [C, set] = useState<React.ComponentType | null>(null); useEffect(() => { if (can) void loadLab(id).then((m) => set(() => m.Settings ?? null), () => {}); }, [id, can]); return C ? <C /> : null; }

export function SettingsPage() {
  return <Frame title="ตั้งค่า"><Prefs /><LabPrefs /><div className="sets"><Updates /><Install /><Storage /><Backup /><Engine />
    <section><h3>ข้อมูลของคุณ</h3><p className="note">โปรเจกต์ ภาพ และเอกสารเก็บในเครื่องนี้ ไม่มีการส่งออกไปที่ใด</p><div className="row"><Btn small kind="ghost" onClick={() => go('projects')}>ดูโปรเจกต์</Btn></div></section>
    <section><h3>เกี่ยวกับ</h3><p className="note">LABVERSE รุ่น {CORE} จำลองวงจรด้วย ngspice 47 และ XSPICE ชื่อรุ่นเครื่องมือเป็นของผู้ผลิตแต่ละราย แอปนี้ไม่มีความเกี่ยวข้องกับผู้ผลิต</p><a href="./licenses.txt" target="_blank" rel="noreferrer">สัญญาอนุญาตของซอฟต์แวร์ที่ใช้</a></section></div></Frame>;
}
