import { useEffect, useState } from 'react';
import { native } from '../state/files';
import { CORE } from '../state/labs';
import { useNav } from '../state/nav';
import { toast } from '../state/settings';
import { type CoreStatus, applyUpdate, checkUpdate, coreStatus, downloadApk, goBackVersion, reopen, useUpdate } from '../state/update';
import { works } from '../state/work';
import { Btn, ask } from './bits';

/** an open experiment is saved, closed and opened again: say so first */
async function apply() { const w = works(); if (w.length && !(await ask({ title: 'อัปเดตตอนนี้', text: `จะบันทึก “${w[0].name()}” แล้วเปิดแอปใหม่ การจำลองจะหยุดครู่หนึ่ง จากนั้นเปิดงานเดิมให้ต่อ ประวัติเลิกทำจะเริ่มใหม่`, yes: 'บันทึกแล้วอัปเดต' }))) return; await applyUpdate(); }
const Notes = ({ l }: { l: string[] }) => (l.length ? <ul>{l.map((n, i) => <li key={i}>{n}</li>)}</ul> : <p className="note">ไม่มีบันทึกการเปลี่ยนแปลงของรุ่นนี้</p>);

/** the quiet notice; it can be put away and never covers a question or acts by itself */
export function UpdateNotice() {
  const u = useUpdate(), lab = useNav((s) => s.page) === 'lab', [open, set] = useState(false); if (u.later || !(u.kind === 'ready' || u.kind === 'stale' || u.kind === 'applying')) return null;
  return <aside className={`news${lab ? ' inlab' : ''}`} role="status"><b>{u.kind === 'applying' ? u.msg : u.kind === 'stale' ? 'มีหน้าต่างอื่นอัปเดต LABVERSE แล้ว' : `LABVERSE ${u.version ? `รุ่น ${u.version}` : 'รุ่นใหม่'}พร้อมแล้ว`}</b>{u.kind !== 'applying' && u.msg && <small>{u.msg}</small>}{open && u.kind === 'ready' && <Notes l={u.notes} />}
    {u.kind !== 'applying' && <div className="row">{u.kind === 'stale' ? <Btn small kind="main" onClick={() => void reopen()}>บันทึกแล้วเปิดใหม่</Btn> : <Btn small kind="main" onClick={() => void apply()}>อัปเดต</Btn>}{u.kind === 'ready' && !open && <Btn small kind="ghost" onClick={() => set(true)}>ดูสิ่งที่เปลี่ยน</Btn>}<Btn small kind="ghost" onClick={() => useUpdate.setState({ later: true })}>ภายหลัง</Btn></div>}</aside>;
}

export function Updates() {
  const u = useUpdate(), [st, set] = useState<CoreStatus | null>(null); useEffect(() => { if (!native()) void coreStatus().then(set, () => {}); }, [u.kind]);
  const back = async () => { if (st?.prev && (await ask({ title: `เปลี่ยนไปใช้รุ่น ${st.prev.version}`, text: 'บันทึกงานที่เปิดอยู่ แล้วเปิดแอปใหม่ด้วยรุ่นที่ยังเก็บไว้ในเครื่อง โปรเจกต์ไม่เปลี่ยน', yes: `ใช้รุ่น ${st.prev.version}` }))) await goBackVersion().catch((e: Error) => toast({ kind: 'bad', text: 'เปลี่ยนรุ่นไม่ได้', sub: e.message })); };
  return <section><h3>การอัปเดตแอป</h3><p className="note">รุ่นที่ใช้อยู่ {CORE} {u.kind === 'checking' ? 'กำลังตรวจสอบ' : u.msg}</p>
    {(u.kind === 'available' || u.kind === 'ready') && u.version && <div className="rel"><b>รุ่น {u.version}</b><Notes l={u.notes} />{u.apk && <small>{(u.apk.size / 1e6).toFixed(1)} MB</small>}</div>}
    {u.kind === 'loading' && <progress value={u.progress} max={1} aria-label="ความคืบหน้าการดาวน์โหลด" />}
    <div className="row">{u.kind === 'available' ? <Btn kind="main" icon="down2" onClick={() => void downloadApk()}>ดาวน์โหลดรุ่นใหม่</Btn> : u.kind === 'ready' ? <Btn kind="main" onClick={() => void apply()}>อัปเดต</Btn> : u.kind === 'stale' ? <Btn kind="main" onClick={() => void reopen()}>บันทึกแล้วเปิดใหม่</Btn> : <Btn icon="reset" disabled={u.kind === 'checking' || u.kind === 'loading' || u.kind === 'applying'} onClick={() => void checkUpdate()}>ตรวจหารุ่นใหม่</Btn>}{st?.prev && <Btn kind="ghost" onClick={() => void back()}>ใช้รุ่น {st.prev.version}</Btn>}</div>
    <p className="note">{st ? (st.complete ? `ตัวแอปอยู่ในเครื่องครบ ${st.files} ไฟล์ เปิดได้โดยไม่ต้องต่อเน็ต` : 'ไฟล์ของตัวแอปในเครื่องยังไม่ครบ ต่อเน็ตแล้วเปิดแอปอีกครั้ง') : ''} การตรวจหารุ่นใหม่ไม่ส่งข้อมูลโปรเจกต์หรือข้อมูลผู้ใช้</p></section>;
}
