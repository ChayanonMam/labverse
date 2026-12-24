// The instrument cupboard, and the card of an instrument that is being moved about.
import { Btn } from '@sdk';
import { DEVICE_IDS } from '../core/place';
import { PROFILE } from '../core/profiles';
import { type DeviceId, defaultPlace } from '../core/types';
import { fx } from '../state/fx';
import type { Session } from '../state/session';
import { useLab } from '../state/store';
import { DeviceThumb } from './Thumb';

export function ToolsPanel({ close }: { close: () => void }) {
  const place = useLab((s) => s.project.bench.place), arrange = useLab((s) => s.arrange), { store, look } = useLab.getState(), all = DEVICE_IDS.every((id) => place[id].away);
  const every = () => { const { project, edit } = useLab.getState(), free = !project.bench.cables.length && !project.bench.parts.length; if (free) edit((b) => { b.place = defaultPlace(); }); else for (const id of DEVICE_IDS) if (project.bench.place[id].away) store(id, false); fx.play('plug'); close(); };
  const put = (id: DeviceId, away: boolean) => { if (store(id, away)) { fx.play(away ? 'drop' : 'plug'); if (!away) useLab.setState({ sel: { kind: 'device', id } }); } };
  return <><h2>เครื่องมือ</h2><p className="note lift">หยิบขึ้นโต๊ะเฉพาะที่ใช้ แล้วจัดวางเองได้</p><div className="scroll">
    {all && <Btn kind="main" onClick={every}>วางครบทุกเครื่อง</Btn>}{DEVICE_IDS.map((id) => { const p = PROFILE.get(id)!, away = !!place[id].away; return <div key={id} className="cr tool" data-id={id}><DeviceThumb id={id} /><span><b>{p.name}</b><small>{p.kind}</small><small className={away ? '' : 'used'}>{away ? 'อยู่ในตู้' : 'อยู่บนโต๊ะ'}</small></span><Btn small kind={away ? 'main' : 'plain'} onClick={() => put(id, !away)}>{away ? 'วางบนโต๊ะ' : 'เก็บ'}</Btn></div>; })}
    <label className="switch"><span><b>จัดตำแหน่งเครื่องมือ</b><small>ลากเครื่องเพื่อย้าย แตะเครื่องเพื่อหมุนหรือเก็บ</small></span><input type="checkbox" role="switch" checked={arrange} onChange={(e) => { useLab.setState({ arrange: e.target.checked, sel: null }); if (e.target.checked) { look('bench'); close(); } }} /><i /></label>
    {!all && <Btn small onClick={() => { for (const id of DEVICE_IDS) if (!useLab.getState().project.bench.place[id].away) store(id, true); fx.play('drop'); }}>เก็บทุกเครื่อง เหลือโต๊ะเปล่า</Btn>}
    <p className="note">เก็บเครื่องแล้ว สายที่เสียบอยู่จะหลุดมาวางบนโต๊ะ ค่าที่ตั้งไว้บนเครื่องยังอยู่</p></div></>;
}
export function DeviceCard({ id, ses }: { id: DeviceId; ses: Session }) {
  const { store, look } = useLab.getState(), turn = (d: number) => ses.world?.turnDevice(id, d);
  return <div className="act-bar tool"><span><b>{PROFILE.get(id)!.name}</b><small>ลากที่ตัวเครื่องเพื่อย้าย</small></span><Btn small title="หมุนซ้าย 15 องศา (Shift+R)" onClick={() => turn(15)}>↺ 15°</Btn><Btn small title="หมุนขวา 15 องศา (R)" onClick={() => turn(-15)}>↻ 15°</Btn><Btn small onClick={() => { store(id, true); useLab.setState({ sel: null }); fx.play('drop'); }}>เก็บเข้าตู้</Btn><Btn icon="show" small title="ดูใกล้ๆ" onClick={() => { look('focus', id); useLab.setState({ sel: null, arrange: false }); }} /><Btn icon="x" small title="ปิด" onClick={() => useLab.setState({ sel: null })} /></div>;
}
