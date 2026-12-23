// The frame every page outside a lab shares, and the settings every lab shares.
import type { ReactNode } from 'react';
import { go } from '../state/nav';
import { type Prefs as P, saveSettings, useSettings } from '../state/settings';
import { Pick, Switch } from './bits';
import { Brand } from './Brand';
import { Icon } from './icons';

export function Frame({ title, sub, side, children }: { title: string; sub?: string; side?: ReactNode; children: ReactNode }) {
  return <div className="page"><header className="bar"><button className="home-link" onClick={() => go('home')} aria-label="กลับหน้าแรก"><Icon n="back" /><Brand small /></button></header><main><div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{side && <div className="row">{side}</div>}</div>{children}</main></div>;
}
const Q: [P['quality'], string][] = [['low', 'ต่ำ'], ['medium', 'กลาง'], ['high', 'สูง'], ['ultra', 'สูงสุด']];
const QT = { low: 'ภาพเบาที่สุด เงาความละเอียดต่ำ เหมาะกับเครื่องที่ร้อนง่าย', medium: 'เหมาะกับมือถือและแท็บเล็ต', high: 'เพิ่มเงาสัมผัสและลบรอยหยัก เหมาะกับคอมพิวเตอร์', ultra: 'ใช้การ์ดจอหนักที่สุด' };
export function Prefs() {
  const s = useSettings();
  return <div className="sets"><section><h3>ภาพ</h3><Pick label="คุณภาพภาพ" value={s.quality} set={(quality) => saveSettings({ quality })} items={Q} /><p className="note">{QT[s.quality]}</p><Switch on={s.autoRes} set={(autoRes) => saveSettings({ autoRes })} label="ปรับความละเอียดเองเมื่อภาพช้า" sub="ลดความละเอียดชั่วคราวเพื่อรักษาความลื่น" /></section>
    <section><h3>เสียงและการสั่น</h3><Switch on={s.sound} set={(sound) => saveSettings({ sound })} label="เสียง" sub="เสียงสวิตช์ สายไฟ และลำโพงของชุดทดลอง" />{s.sound && <label className="range"><span>ความดัง</span><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => saveSettings({ volume: +e.target.value })} /></label>}<Switch on={s.haptic} set={(haptic) => saveSettings({ haptic })} label="สั่นเมื่อเสียบสายหรือหมุน" sub="ใช้ได้เฉพาะเครื่องที่มีมอเตอร์สั่น" /></section></div>;
}

