// First visit to the bench: three things to know, shown once and in the language of the device in hand.
import { Btn, Icon, getKv, setKv } from '@sdk';
import { useEffect, useState } from 'react';

const TOUCH = [['part', 'เลือกจากแผงชิ้นส่วนหรือสายไฟ แล้วแตะรูหรือขั้วที่จะเสียบ'], ['rotate', 'ลากหนึ่งนิ้วเพื่อหมุนกล้อง สองนิ้วเพื่อเลื่อนและซูม'], ['swap', 'ลากขึ้นลงบนลูกบิดเพื่อหมุน แตะสวิตช์หรือปุ่มเพื่อกด']];
const MOUSE = [['part', 'เลือกจากแผงชิ้นส่วนหรือสายไฟ แล้วคลิกรูหรือขั้วที่จะเสียบ'], ['rotate', 'ลากพื้นที่ว่างเพื่อหมุนกล้อง คลิกขวาลากเพื่อเลื่อน ล้อเมาส์เพื่อซูม'], ['swap', 'ลากหรือหมุนล้อเมาส์บนลูกบิด กด Shift ค้างเพื่อปรับละเอียด']];
export function Hello() {
  const [on, set] = useState(false); useEffect(() => { void getKv<boolean>('hello').then((x) => set(!x)); }, []); if (!on) return null;
  const list = matchMedia('(pointer: coarse)').matches ? TOUCH : MOUSE;
  return <div className="hello"><h2>ใช้มือกับโต๊ะนี้ได้เลย</h2><ul>{list.map(([i, t]) => <li key={i}><Icon n={i} /><span>{t}</span></li>)}</ul><Btn kind="main" onClick={() => { set(false); void setKv('hello', true); }}>เริ่มทดลอง</Btn></div>;
}
