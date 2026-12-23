// Every instrument and part with its ratings and where the numbers come from.
import { useEffect, useRef, useState } from 'react';
import { Btn, Frame, Pick, go, toast, useNav } from '@sdk';
import { PARTS, PART_LIST, fmt } from '../core/parts';
import { PROFILES } from '../core/profiles';
import type { DeviceId } from '../core/types';
import { Thumb } from './Thumb';

export function Equipment() {
  const arg = useNav((s) => s.arg), id = (PROFILES.some((p) => p.id === arg) ? arg : 'trainer') as DeviceId, p = PROFILES.find((x) => x.id === id)!, cv = useRef<HTMLCanvasElement>(null), tt = useRef<{ show: (d: DeviceId) => void; destroy: () => void } | null>(null), [part, setPart] = useState<string | null>(null);
  useEffect(() => { let dead = false; void Promise.all([import('../scene/thumbs'), document.fonts.load('600 20px "IBM Plex Sans Thai"', 'กA'), document.fonts.load('500 20px "IBM Plex Mono"', 'A')]).then(([m]) => { if (dead || !cv.current) return; tt.current = new m.Turntable(cv.current); tt.current.show(id); }).catch(() => toast({ kind: 'bad', text: 'เครื่องนี้แสดงภาพ 3D ไม่ได้', sub: 'ต้องใช้เบราว์เซอร์ที่รองรับ WebGL2' })); return () => { dead = true; tt.current?.destroy(); tt.current = null; }; }, []);
  useEffect(() => { tt.current?.show(id); }, [id]); const d = part ? PARTS.get(part)! : null;
  return <Frame title="เครื่องมือและชิ้นส่วน" sub="พิกัดมาจากเอกสารผู้ผลิต รายการที่กำกับว่า ค่าประมาณ คือสิ่งที่เอกสารไม่ระบุ">
    <Pick label="เครื่องมือ" value={id} set={(v) => go('equipment', v, true)} items={PROFILES.map((x) => [x.id as DeviceId, x.name])} />
    <section className="gear"><div className="stand"><canvas ref={cv} aria-label={`โมเดล 3 มิติของ ${p.name} ลากเพื่อหมุนดู`} /></div><div className="spec"><h2>{p.name}</h2><p className="lead">{p.kind}</p><p>{p.use}</p><table><tbody>{p.specs.map((s) => <tr key={s.k}><th>{s.k}</th><td>{s.v}{s.approx && <small><i className="tag">ค่าประมาณ</i> {s.approx}</small>}</td></tr>)}</tbody></table><small className="src">ที่มา {p.source}</small></div></section>
    <h2 className="mt">ชิ้นส่วน {PART_LIST.length} ชนิด</h2><div className="partgrid">{PART_LIST.map((x) => <button key={x.type} className={part === x.type ? 'on' : ''} onClick={() => setPart(part === x.type ? null : x.type)}><Thumb type={x.type} /><b>{x.th}</b><small>{x.ratings}</small></button>)}</div>
    {d && <aside className="partinfo"><Btn icon="x" small title="ปิด" onClick={() => setPart(null)} /><Thumb type={d.type} /><h3>{d.name}</h3><p>{d.ratings}</p>{d.values && <p>ค่าที่มี {d.values.length > 14 ? `${fmt(d.values[0], d.unit!)} ถึง ${fmt(d.values.at(-1)!, d.unit!)} (${d.values.length} ค่า)` : d.values.map((v) => fmt(v, d.unit!)).join(', ')}</p>}{d.variants && <p>แบบที่มี {d.variants.map((v) => v.label).join(', ')}</p>}<ol className="pins">{d.pins.map((n, i) => <li key={i}>{n}</li>)}</ol><small className="src">อ้างอิง {d.ref}</small></aside>}
  </Frame>;
}
