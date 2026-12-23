import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import hero from '../assets/hero.webp';
import type { ProjectRecord } from '../sdk/contract';
import { listProjects } from '../state/db';
import { installApp, useDevice } from '../state/device';
import { about, startLabs, useLabs } from '../state/labs';
import { go, type Page } from '../state/nav';
import { MODE, ago, Btn } from './bits';
import { BenchPic, Brand } from './Brand';
import { Icon } from './icons';
import { EnterButton, EnterNote, LabCard, useLabId, useLabState } from './Labs';


/** The one flourish of the page: a jumper wire plugged from the button into the bench. On a phone it runs round the edge of the screen, clear of the text. */
function Wire() {
  const me = useRef<SVGSVGElement>(null);
  const [d, set] = useState<{ p: string; w: number; h: number; x: number; y: number; bx: number; by: number; k: number } | null>(null);
  useLayoutEffect(() => {
    const el = me.current!.parentElement!; const run = () => {
      const r = el.getBoundingClientRect(), a = el.querySelector('[data-plug=a]')!.getBoundingClientRect(), b = el.querySelector('[data-plug=b]')!.getBoundingClientRect(), wide = b.left > a.right - 40, x = wide ? a.right - r.left - 20 : a.left - r.left + 28, y = a.top + a.height / 2 - r.top;
      // the counter INPUT terminal of the pictured trainer, through object-fit: cover
      const z = Math.max(b.width / HERO.w, b.height / HERO.h), bx = b.left - r.left + (b.width - HERO.w * z) * HERO.at + HERO.x * z, by = b.top - r.top + (b.height - HERO.h * z) / 2 + HERO.y * z, k = Math.max(0.6, Math.min(1, z * 2)), px = bx - 15 * k, py = by - 46 * k;
      set({ w: r.width, h: r.height, x, y, bx, by, k, p: wide ? `M${x} ${y} C ${x + 110} ${y}, ${x + 90} ${y + 104}, ${x + (px - x) * 0.5} ${y + 74} S ${px - 62 * k} ${py - 108 * k}, ${px} ${py}` : `M${x} ${y} C ${x - 40} ${y}, -52 ${y + 20}, -52 ${y - 80} L -52 ${b.bottom - r.top} C -52 ${py + 60}, ${px - 74} ${py - 130}, ${px} ${py}` });
    }; run(); const o = new ResizeObserver(run); o.observe(el); return () => o.disconnect();
  }, []);
  if (!d) return <svg ref={me} className="wire" />;
  return <svg ref={me} className="wire" width={d.w} height={d.h} aria-hidden="true"><path d={d.p} className="shade" /><path d={d.p} className="core" pathLength={1} /><path d={d.p} className="lit" pathLength={1} /><g transform={`translate(${d.bx} ${d.by}) rotate(-18) scale(${d.k})`} className="plug"><rect x="-1.600" y="-14" width="3.200" height="14" rx="1.200" className="pin" /><rect x="-7" y="-50" width="14" height="38" rx="4" /><rect x="-3.500" y="-47" width="2.600" height="31" rx="1.300" className="hl" /></g><circle cx={d.x} cy={d.y} r="9" className="jack" /><circle cx={d.x} cy={d.y} r="4" className="hole" /></svg>;
}
/** hero.webp: its size, the terminal in it, and the horizontal object-position used in theme.css */
const HERO = { w: 1500, h: 1200, x: 511, y: 782, at: 0.42 };
const LINKS: [Page, string, string, string][] = [['experiments', 'การทดลอง', 'ทำตามขั้นตอน สอบ หรือหาจุดเสีย', 'sheet'], ['equipment', 'เครื่องมือและชิ้นส่วน', 'ดูรอบตัว อ่านพิกัด และที่มาของข้อมูล', 'scope'], ['projects', 'โปรเจกต์ที่บันทึก', 'เปิดต่อ ทำสำเนา หรือส่งออก', 'book'], ['settings', 'ตั้งค่า', 'ภาพ เสียง พื้นที่ สำรองข้อมูล และการอัปเดต', 'gear']];

export function Home() {
  const [list, set] = useState<ProjectRecord[]>([]), labs = useLabs((s) => s.list), l = useLabState(useLabId()), dev = useDevice(), last = list[0]; useEffect(() => { void startLabs(); void listProjects().then(set, () => {}); }, []);
  return <div className="page home">
    <header className="bar"><Brand />{!dev.online && <span className="off">ออฟไลน์</span>}{dev.can && <Btn small kind="soft" icon="down2" onClick={() => void installApp()}>ติดตั้งแอป</Btn>}<nav>{LINKS.map(([p, t]) => <button key={p} onClick={() => go(p)}>{t}</button>)}</nav></header>
    <main>
      <section className="hero">
        <div className="pic" data-plug="b"><img src={hero} alt="โต๊ะทดลองอิเล็กทรอนิกส์ใน LABVERSE มีชุดทดลอง M21-7000A สโคป เครื่องกำเนิดสัญญาณ และมัลติมิเตอร์" /></div>
        <div className="say"><h1>ห้องแล็บ<br />ที่วงจรทำงานจริง</h1><p>หยิบชิ้นส่วน เสียบสาย หมุนลูกบิด แล้ววัดค่าที่คำนวณจากวงจรที่คุณต่อเอง ใช้งานได้โดยไม่ต้องต่อเน็ต</p>
          <div className="act"><div><EnterButton l={l} plug /><EnterNote l={l} /></div>{last && <button className="cont" onClick={() => go('lab', last.id)}><span className="mini"><BenchPic id={last.id} alt="" /></span><span><b>ทำต่อ</b><small>{last.name}</small></span></button>}</div></div>
        <Wire />
      </section>
      {labs.length > 0 && <section className="labs"><h2 className="sr">ห้องแล็บ</h2>{labs.map((x) => <LabCard key={x.id} l={x} bare={labs.length > 1} />)}</section>}
      <section className="ways">{LINKS.map(([p, t, s, i]) => <button key={p} className={`way ${p}`} onClick={() => go(p)}><Icon n={i} s={30} /><b>{t}</b><small>{p === 'experiments' && l ? `${about(l).experiments} เรื่อง ${s}` : p === 'projects' && list.length ? `${list.length} โปรเจกต์ ล่าสุด${ago(last.updated)}` : s}</small></button>)}</section>
      {list.length > 1 && <section className="recent"><h2>ล่าสุด</h2><div className="strip">{list.slice(0, 6).map((p) => <button key={p.id} onClick={() => go('lab', p.id)}><span className="shot"><BenchPic id={p.id} alt="" /></span><b>{p.name}</b><small>{MODE[p.mode ?? ''] ?? ''} {ago(p.updated)}</small></button>)}</div></section>}
    </main>
  </div>;
}
