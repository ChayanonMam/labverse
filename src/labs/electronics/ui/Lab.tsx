// The workspace: the 3D bench fills the screen and the interface floats on top of it.
import { Btn, Icon, MODE, PrefsPanel, ago, ask, canFull, go, loadProject, mark, onBack, putBlob, savePoint, saveSettings, toggleFull, useDevice } from '@sdk';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PARTS, fmt, partLabel, type Stat } from '../core/parts';
import { checkBench } from '../core/checks';
import type { DeviceId, Part } from '../core/types';
import { defaultBench } from '../core/types';
import type { Frame } from '../engine/protocol';
import { INSTRUMENTS } from '../registry';
import { World } from '../scene/world';
import { findExperiment, loadCustom } from '../state/files';
import { fx } from '../state/fx';
import { Guide, currentStep } from '../state/guide';
import { type Panel, show, small, toggle, useHud, wide } from '../state/hud';
import { ops } from '../state/ops';
import { type Assist, assistOf, readProject } from '../state/project';
import { Session, useSaved } from '../state/session';
import { useLab } from '../state/store';
import { Helpers } from './Helpers';
import { ChecksPanel, PartsPanel } from './Drawers';
import { Arrows, CableCard, Chooser, EndBar, Loupe, WiresPanel } from './Cables';
import { DeviceCard, ToolsPanel } from './Tools';
import { SheetPanel } from './Sheet';
import { BookPanel } from './Book';
import { DocPanel } from './Docs';
import { Hello } from './Hello';
import { Floats, toggleFloat } from './Floating';
import { setBench } from './drag';

/** a slow copy of the simulator's newest frame for the interface; the 3D scene reads frames directly */
export function useFrame(ses: Session | null, ms = 300) { const [f, set] = useState<Frame | null>(null); useEffect(() => { if (!ses) return; const t = setInterval(() => set(ses.sim.frame), ms); return () => clearInterval(t); }, [ses, ms]); return f; }

const glFault = (e: Error) => (/webgl/i.test(e.message) ? 'เครื่องนี้เปิดภาพ 3D ไม่ได้ ต้องใช้เบราว์เซอร์ที่รองรับ WebGL2' : e.message);
export function Lab({ id }: { id: string }) {
  const cv = useRef<HTMLCanvasElement>(null), [ses, setSes] = useState<Session | null>(null), [fatal, setFatal] = useState<string | null>(null), [world, setWorld] = useState<World | null>(null), [guide, setGuide] = useState<Guide | null>(null), [build, setBuild] = useState(0);
  const { panel, side, hidden, dragging, loupe } = useHud(), losses = useRef<number[]>([]);
  // the experiment: project, simulator and guide. It lives on when the picture has to be made again.
  useEffect(() => {
    let dead = false, s: Session | null = null, g: Guide | null = null; const wake = () => fx.wake(); window.addEventListener('pointerdown', wake);
    void (async () => {
      const [raw] = await Promise.all([loadProject(id), loadCustom(), ...['500 20px "IBM Plex Sans Thai"', '600 20px "IBM Plex Sans Thai"', '700 20px "IBM Plex Sans Thai"', '500 20px "IBM Plex Mono"'].map((f) => document.fonts.load(f, 'กขA'))]); if (dead) return;
      if (!raw) { useLab.getState().toast({ kind: 'warn', text: 'ไม่พบโปรเจกต์นี้ในเครื่อง' }); go('projects', null, true); return; }
      const p = readProject(raw), e = findExperiment(p.exp); useLab.getState().open(p); useHud.setState({ hud: null, hidden: false, panel: null, side: null, floats: [] }); if (e && p.mode !== 'sandbox') show('exp'); else if (Object.values(p.bench.place).every((q) => q.away)) show('cupboard');
      s = new Session(setFatal); if (e) g = new Guide(e, s); setGuide(g); setSes(s);
    })().catch((x) => setFatal((x as Error).message));
    return () => { dead = true; window.removeEventListener('pointerdown', wake); void s?.save(true).catch(() => {}); g?.dispose(); s?.dispose(); };
  }, [id]);
  // the picture: built for this canvas, and built again on a new one when the graphics driver drops it
  useEffect(() => {
    if (!ses || !cv.current) return; let w: World;
    const lost = () => {
      const now = performance.now(), l = (losses.current = [...losses.current.filter((t) => now - t < 120e3), now]); setWorld(null); useLab.getState().cancel(); void ses.save().catch(() => {});
      if (l.length > 3) { setFatal('การ์ดจอหยุดทำงานซ้ำหลายครั้ง ปิดแท็บหรือโปรแกรมอื่นที่ใช้กราฟิก ลดคุณภาพภาพในหน้าตั้งค่า แล้วเปิดแล็บใหม่'); return; }
      if (l.length > 1) saveSettings({ quality: 'low' }); setTimeout(() => setBuild((n) => n + 1), 350 * l.length);
    };
    try { w = new World(cv.current, ses.sim, show, lost); } catch (e) { setFatal(glFault(e as Error)); return; }
    ses.world = w; setBench(w); const p = useLab.getState().project, e = findExperiment(p.exp); if (e) { w.worksheet(e.title, e.steps.slice(0, 7).map((x, i) => `${i + 1}. ${x.text}`)); if (p.mode === 'trouble' && !p.progress.fault) void guide?.plant(); }
    setWorld(w); if (build) useLab.getState().toast({ kind: 'warn', text: 'ภาพ 3D หยุดไปชั่วครู่ จัดโต๊ะใหม่ให้แล้ว', sub: 'วงจรและการจำลองทำงานต่อ ไม่มีค่าใดหาย' });
    if ((globalThis as any).__LABVERSE_TEST__) Object.assign(window, { lab: { world: w, sim: ses.sim, ses, store: useLab, hud: useHud } }); // set only by tests/e2e
    if (import.meta.env.DEV) void import('../dev/drive').then(({ makeDrive }) => Object.assign(window, { lab: { world: w, sim: ses.sim, ses, store: useLab, guide, hud: useHud, drive: makeDrive(w, ses.sim) } }));
    return () => {
      setBench(null); if (ses.world === w) ses.world = null; if (w.lost) { w.destroy(); return; } const pid = useLab.getState().project.id;
      void w.thumbnail().then((data) => putBlob({ id: `T${pid}`, project: pid, name: 'thumb', type: data.type, t: Date.now(), data })).then(() => { window.dispatchEvent(new Event('labverse-thumb')); }).catch(() => {}).finally(() => w.destroy());
    };
  }, [ses, build]);
  return <div className={`lab${hidden ? ' bare' : ''}${panel ? ' has-panel' : ''}${side ? ' has-side' : ''}${dragging ? ' dragging' : ''}${loupe ? ' aiming' : ''}`}>
    <canvas key={build} className="stage" ref={cv} aria-label="โต๊ะทดลอง 3 มิติ" />
    {!world && !fatal && <div className="boot"><img src={mark} alt="" width={96} height={96} /><p>{build ? 'กำลังจัดโต๊ะใหม่ วงจรยังอยู่ครบ' : 'กำลังจัดโต๊ะทดลอง'}</p></div>}
    {fatal && <div className="boot"><h2>เปิดห้องแล็บไม่ได้</h2><p>{fatal}</p><p>โปรเจกต์ของคุณยังอยู่ครบ ไม่มีการแสดงค่าที่ไม่ได้มาจากการคำนวณ</p><div className="row"><Btn kind="main" onClick={() => location.reload()}>เปิดใหม่</Btn><Btn onClick={() => go('home')}>กลับหน้าแรก</Btn></div></div>}
    {world && ses && !fatal && <Overlay ses={ses} guide={guide} panel={panel} side={side} hidden={hidden} />}
    <Loupe />
  </div>;
}

/** save by hand: to disk now, and as a point to come back to */
async function saveNow(ses: Session) { try { await ses.save(); await savePoint(useLab.getState().project as never); useLab.getState().toast({ kind: 'good', text: 'บันทึกแล้ว', sub: 'ย้อนกลับมาจุดนี้ได้จากหน้าโปรเจกต์ที่บันทึก' }); } catch { /* the session has said why */ } }

const SIZE = 'labverse.size', sizes = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(SIZE) ?? '{}'); } catch { return {}; } };
/** the edge of a drawer: drag for its width, or for its height on a phone; push a phone's drawer down to close it */
function Edge({ slot, close, moved }: { slot: 'left' | 'right' | 'sheet'; close: () => void; moved: () => void }) {
  const ref = useRef<HTMLDivElement>(null), at = useRef(false), sheet = slot === 'sheet', box = () => ref.current!.parentElement!, max = () => (sheet ? innerHeight * 0.84 : innerWidth * 0.6);
  const set = (v: number | null) => { const o = sizes(); if (v === null) delete o[slot]; else o[slot] = Math.round(v); localStorage.setItem(SIZE, JSON.stringify(o)); box().style[sheet ? 'height' : 'width'] = v === null ? '' : `${v}px`; moved(); };
  useEffect(() => { const v = sizes()[slot], el = box(); if (v) el.style[sheet ? 'height' : 'width'] = `${Math.min(v, max())}px`; moved(); return () => { el.style.width = el.style.height = ''; }; }, [slot]);
  const size = (e: { clientX: number; clientY: number }) => { const r = box().getBoundingClientRect(); return sheet ? r.bottom - e.clientY : slot === 'left' ? e.clientX - r.left : r.right - e.clientX; };
  return <div ref={ref} className={`edge ${slot}`} role="separator" tabIndex={0} aria-label={sheet ? 'ปรับความสูงของแผง' : 'ปรับความกว้างของแผง'} aria-orientation={sheet ? 'horizontal' : 'vertical'} onDoubleClick={() => set(null)}
    onPointerDown={(e) => { at.current = true; e.currentTarget.setPointerCapture(e.pointerId); box().classList.add('sizing'); }} onPointerMove={(e) => { if (at.current) box().style[sheet ? 'height' : 'width'] = `${Math.max(sheet ? 90 : 300, Math.min(max(), size(e)))}px`; }}
    onPointerUp={(e) => { if (!at.current) return; at.current = false; box().classList.remove('sizing'); const v = size(e); if (sheet && v < innerHeight * 0.2) { box().style.height = ''; close(); } else set(Math.max(sheet ? 200 : 300, Math.min(max(), v))); }} onPointerCancel={() => { at.current = false; box().classList.remove('sizing'); }}
    onKeyDown={(e) => { const k = { ArrowLeft: slot === 'left' ? -24 : 24, ArrowRight: slot === 'left' ? 24 : -24, ArrowUp: sheet ? 24 : 0, ArrowDown: sheet ? -24 : 0 }[e.key]; if (k) { e.preventDefault(); e.stopPropagation(); const r = box().getBoundingClientRect(); set(Math.max(sheet ? 200 : 300, Math.min(max(), (sheet ? r.height : r.width) + k))); } }} />;
}

function Overlay({ ses, guide, panel, side, hidden }: { ses: Session; guide: Guide | null; panel: Panel | null; side: 'exp' | 'doc' | null; hidden: boolean }) {
  const p = useLab((s) => s.project), warn = useLab((s) => s.settings.warnings), f = useFrame(ses), quiet = p.mode === 'exam' || p.mode === 'trouble', [phone, setPhone] = useState(small()), floats = useHud((h) => h.floats.map((o) => o.id).join());
  const issues = useMemo(() => checkBench(p.bench, f).filter((x) => x.level === 'bad' || (warn && !quiet)), [p.bench, f, warn, quiet]), count = issues.filter((x) => x.level !== 'info').length;
  // keep the bench in the part of the screen that no panel covers
  const fit = () => { const at = (q: string) => document.querySelector(q)?.getBoundingClientRect(), s = small(), l = at('.panel.at-left') ?? (s ? at('.float') : undefined), r = at('.panel.at-right'), w = ses.world; if (!w) return; document.documentElement.style.setProperty('--pl', l && !s ? `${Math.round(l.right)}px` : '0px'); document.documentElement.style.setProperty('--pr', r ? `${Math.round(innerWidth - r.left)}px` : '0px'); if (hidden) w.inset(0, 0); else if (s) w.inset(0, l ? innerHeight - l.top : 70); else w.inset(l ? l.right : 0, 0, r ? innerWidth - r.left : 0); };
  useEffect(() => { const t = setTimeout(fit, 230), run = () => { setPhone(small()); const s = useHud.getState(); if (s.side && !wide()) useHud.setState({ panel: s.panel ?? s.side, side: null }); fit(); }; window.addEventListener('resize', run); return () => { clearTimeout(t); window.removeEventListener('resize', run); }; }, [panel, side, hidden, phone, ses, floats]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); void saveNow(ses); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [ses]);
  // Android's back button puts things away one at a time before it leaves
  useEffect(() => onBack(() => { const s = useLab.getState(), h = useHud.getState(); if (h.choose) useHud.setState({ choose: null }); else if (s.hold) s.cancel(); else if (h.hidden) useHud.setState({ hidden: false }); else if (h.floats.length) useHud.setState({ floats: h.floats.slice(0, -1) }); else if (h.panel) useHud.setState({ panel: null }); else if (h.side) useHud.setState({ side: null }); else if (s.sel || s.arrange) useLab.setState({ sel: null, arrange: false }); else return false; return true; }), []);
  if (hidden) return <><Tip /><HoldBar /><Chooser /><div className="unhide"><Btn icon="show" title="แสดงปุ่ม" onClick={() => useHud.setState({ hidden: false })} /></div></>;
  const docks: [Panel, string, string, number?][] = [['parts', 'part', 'ชิ้นส่วน'], ['wires', 'wire', 'สาย'], ['cupboard', 'bench', 'เครื่องมือ'], ['exp', 'sheet', 'ใบงาน'], ['book', 'book', 'สมุดบันทึก'], ['check', 'check', 'ตรวจวงจร', count]], put = () => { if (matchMedia('(max-width: 760px), (max-height: 520px)').matches) useHud.setState({ panel: null }); };
  const body = (k: Panel) => k === 'parts' ? <PartsPanel close={put} /> : k === 'wires' ? <WiresPanel close={put} /> : k === 'cupboard' ? <ToolsPanel close={() => useHud.setState({ panel: null })} /> : k === 'exp' ? <SheetPanel guide={guide} ses={ses} openDocs={() => show('doc')} /> : k === 'book' ? <BookPanel ses={ses} /> : k === 'check' ? <ChecksPanel issues={issues} quiet={quiet} f={f} /> : k === 'doc' ? <DocPanel /> : <><h2>ตั้งค่า</h2><div className="scroll"><PrefsPanel /><Helpers /></div></>;
  const drawer = (k: Panel, right: boolean) => { const close = () => useHud.setState(right ? { side: null } : { panel: null }); return <section key={right ? 'r' : 'l'} className={`panel ${k} ${right ? 'at-right' : 'at-left'}`} aria-label={right ? 'เอกสาร' : 'แผงข้อมูล'}><Btn icon="x" small title="ปิดแผง" onClick={close} />{body(k)}<Edge slot={right ? 'right' : phone ? 'sheet' : 'left'} close={close} moved={fit} /></section>; };
  return <>
    <TopBar ses={ses} f={f} guide={guide} />
    <nav className="dock" aria-label="อุปกรณ์">{docks.map(([k, i, t, n]) => { const on = panel === k || side === k; return <button key={k} className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggle(k)}><Icon n={i} s={25} /><span>{t}</span>{!!n && <i className="badge">{n}</i>}</button>; })}</nav>
    <Cams />{panel && drawer(panel, false)}{side && drawer(side, true)}
    <Floats ses={ses} /><HoldBar /><SelBar ses={ses} />{!panel && <Hello />}<Tip /><Chooser />
  </>;
}

/** how much the lab helps with the hands; what is measured is the same in all three */
const ASSIST: [Assist, string, string][] = [['beginner', 'ผู้เริ่มต้น', 'ชี้ช่องที่เสียบได้ ดูดเข้าช่องแรงขึ้น ล็อก BNC ให้ และอธิบายการต่อ'], ['realistic', 'สมจริง', 'เล็งเอง หมุนล็อก BNC เอง ไม่มีคำแนะนำ'], ['exam', 'สอบ', 'ไม่มีคำใบ้ ไม่ชี้ช่อง ไม่มี Auto Scale ยังกันหัวที่เสียบกันไม่ได้']];
function TopBar({ ses, f, guide }: { ses: Session; f: Frame | null; guide: Guide | null }) {
  const saved = useSaved(), full = useDevice((s) => s.full), keep = { saved: `บันทึกล่าสุด ${ago(saved.at)}`, waiting: 'กำลังบันทึก', failed: 'บันทึกไม่สำเร็จ กดเพื่อลองใหม่' }[saved.state];
  const p = useLab((s) => s.project), s = useLab(), [menu, setMenu] = useState(false), b = p.bench, as = assistOf(p), fixed = p.mode === 'exam' || p.mode === 'trouble', run = b.sim.running, ratio = f?.ratio ?? 1, e = guide?.e, n = e ? currentStep(e, p.progress.passed) : 0;
  const state = f?.error ? 'หาคำตอบไม่ได้' : !run ? 'หยุดเวลาไว้' : ratio < 0.93 ? `ช้ากว่าจริง ${ratio < 0.1 ? ratio.toFixed(3) : ratio.toFixed(2)}×` : 'เวลาจริง';
  const reset = async () => { setMenu(false); if (await ask({ title: 'รีเซ็ตโต๊ะ', text: 'ถอดชิ้นส่วนและสายทั้งหมด และตั้งเครื่องมือกลับค่าเริ่มต้น ค่าที่บันทึกไว้ยังอยู่ และกดเลิกทำเพื่อย้อนกลับได้', yes: 'รีเซ็ตโต๊ะ' })) { s.edit((x) => { const place = x.place, sim = x.sim; Object.assign(x, defaultBench(), { place, sim }); }); if (p.mode === 'guided') s.patch((q) => { q.progress = { ...q.progress, passed: [], step: 0, finished: null }; }); } };
  return <header className="top">
    <button className="isle where" onClick={() => go('home')} title="บันทึกและกลับหน้าแรก"><img src={mark} alt="" width={36} height={36} /><span><b>{p.name}</b><small>{MODE[p.mode]}{e && p.mode === 'guided' ? ` ขั้น ${Math.min(n + 1, e.steps.length)} จาก ${e.steps.length}` : ''}</small></span></button>
    <div className="isle tools"><span className={`keep ${saved.state}`}><Btn icon="save" title={`บันทึก (Ctrl+S) ${keep}`} onClick={() => void saveNow(ses)} /></span><Btn icon="undo" title="เลิกทำ" disabled={!s.past.length && !s.hold} onClick={s.undo} /><span className="redo"><Btn icon="redo" title="ทำซ้ำ" disabled={!s.future.length} onClick={s.redo} /></span><span className={`time${f?.error ? ' bad' : ''}`}><Btn icon={run ? 'pause' : 'play'} title={run ? 'หยุดการจำลอง' : 'เดินการจำลอง'} onClick={() => s.edit((x) => { x.sim.running = !run; }, null)} /><small>{state}</small></span>{canFull() && <span className="roomy"><Btn icon={full ? 'unfull' : 'full'} title={full ? 'ออกจากเต็มจอ' : 'เต็มจอ'} onClick={() => void toggleFull()} /></span>}<Btn icon="more" title="เมนูเพิ่มเติม" on={menu} onClick={() => setMenu(!menu)} /></div>
    {menu && <><div className="veil" onClick={() => setMenu(false)} /><div className="menu">
      {small() && <><button onClick={() => { setMenu(false); void saveNow(ses); }}><Icon n="save" /><span><b>บันทึก</b><small>{keep}</small></span></button><button disabled={!s.future.length} onClick={s.redo}><Icon n="redo" /><span><b>ทำซ้ำ</b><small>คืนสิ่งที่เพิ่งเลิกทำ</small></span></button></>}
      {small() && canFull() && <button onClick={() => { setMenu(false); void toggleFull().then(() => (screen.orientation as { lock?: (o: string) => Promise<void> })?.lock?.('landscape')).catch(() => {}); }}><Icon n={full ? 'unfull' : 'full'} /><span><b>{full ? 'ออกจากเต็มจอ' : 'เต็มจอแนวนอน'}</b><small>{full ? 'กลับมาแนวตั้งได้' : 'โต๊ะกว้างขึ้นเมื่อถือเครื่องแนวนอน'}</small></span></button>}
      <button onClick={() => { s.edit((x) => { x.sim.realistic = !x.sim.realistic; }); }}><Icon n={b.sim.realistic ? 'ok' : 'graph'} /><span><b>{b.sim.realistic ? 'ค่าคลาดเคลื่อนของจริง เปิดอยู่' : 'ค่าคลาดเคลื่อนของจริง'}</b><small>คิดค่าคลาดเคลื่อน ความต้านทานสาย และสวิตช์เด้ง</small></span></button>
      <div className="assist" role="radiogroup" aria-label="การช่วยเหลือ"><b>การช่วยเหลือ</b><span className="pick">{ASSIST.map(([k, t]) => <button key={k} role="radio" aria-checked={as === k} className={as === k ? 'on' : ''} disabled={fixed && k !== 'exam'} onClick={() => s.patch((q) => { q.assist = k; })}>{t}</button>)}</span><small>{ASSIST.find((x) => x[0] === as)![2]}{fixed ? ' โหมดนี้เปลี่ยนไม่ได้ระหว่างสอบ' : ''}</small></div>
      <button onClick={() => { setMenu(false); useLab.setState({ arrange: !s.arrange }); }}><Icon n="move" /><span><b>{s.arrange ? 'เลิกจัดเครื่องมือ' : 'จัดตำแหน่งเครื่องมือ'}</b><small>ลากเพื่อย้าย แตะเพื่อหมุนหรือเก็บเข้าตู้</small></span></button>
      <button onClick={() => { setMenu(false); void ses.shot('bench'); }}><Icon n="camera" /><span><b>ถ่ายภาพโต๊ะ</b><small>เก็บลงสมุดบันทึก</small></span></button>
      <button onClick={() => { setMenu(false); show('doc'); }}><Icon n="sheet" /><span><b>เปิดเอกสาร</b><small>PDF รูปภาพ ข้อความ หรือ Markdown</small></span></button>
      <button onClick={() => { setMenu(false); useHud.setState({ hidden: true, panel: null }); }}><Icon n="hide" /><span><b>ซ่อนปุ่มทั้งหมด</b><small>เหลือแต่ห้องแล็บ กด H เพื่อสลับ</small></span></button>
      <button onClick={() => { setMenu(false); show('set'); }}><Icon n="gear" /><span><b>ตั้งค่า</b><small>กราฟิก เสียง และการสั่น</small></span></button>
      <button onClick={() => void reset()}><Icon n="reset" /><span><b>รีเซ็ตโต๊ะ</b><small>เริ่มวงจรใหม่ตั้งแต่ต้น</small></span></button></div></>}
    {s.arrange && <div className="arr isle"><span>ลากเครื่องเพื่อย้าย แตะเพื่อหมุนหรือเก็บ</span><Btn small kind="main" onClick={() => useLab.setState({ arrange: false })}>เสร็จแล้ว</Btn></div>}
  </header>;
}
function Cams() {
  const place = useLab((s) => s.project.bench.place), tools = INSTRUMENTS.filter((d) => !place[d.id].away), cam = useLab((s) => s.cam), look = useLab((s) => s.look), floats = useHud((s) => s.floats), [open, setOpen] = useState(false);
  useEffect(() => { useHud.setState({ hud: null }); }, [cam.seq]); // what the pointer was on has moved away
  return <nav className="cams" aria-label="มุมมอง">{([['bench', 'มุมมองโต๊ะ', 'bench'], ['first', 'มุมมองคนยืน เดินด้วย WASD', 'first'], ['top', 'มองบอร์ดจากด้านบน', 'top']] as const).map(([m, t, i]) => <Btn key={m} icon={i} title={t} on={cam.mode === m} onClick={() => look(m)} />)}{tools.length > 0 && <hr />}{tools.map((d) => <Btn key={d.id} icon={d.icon} title={d.label} on={cam.mode === 'focus' && cam.focus === d.id} onClick={() => look('focus', d.id)} />)}<hr /><Btn icon="float" title="แผงควบคุมลอย" on={open || floats.length > 0} onClick={() => setOpen(!open)} />
    {open && <><div className="veil" onClick={() => setOpen(false)} /><div className="menu picks"><h4>แผงควบคุมลอย</h4>{!tools.length && <p>ยังไม่มีเครื่องมือบนโต๊ะ</p>}{tools.map((d) => { const on = floats.some((x) => x.id === d.id); return <button key={d.id} aria-pressed={on} onClick={() => { toggleFloat(d.id); setOpen(false); }}><Icon n={on ? 'ok' : d.icon} /><span><b>{d.label}</b></span></button>; })}</div></>}</nav>;
}
function Tip() {
  const h = useHud((s) => s.hud), ref = useRef<HTMLSpanElement>(null);
  // slide back in when the words would run off the edge
  useLayoutEffect(() => { const e = ref.current; if (!e) return; e.style.marginLeft = '0'; const r = e.getBoundingClientRect(), out = r.right > innerWidth - 8 ? innerWidth - 8 - r.right : r.left < 8 ? 8 - r.left : 0; if (out) e.style.marginLeft = `${out}px`; });
  const l = useHud((s) => !!s.loupe); return h && !l ? <div className={`tip ${h.tone}${h.x > innerWidth * 0.55 ? ' flip' : ''}${matchMedia('(pointer: coarse)').matches || innerWidth < 760 ? ' up' : ''}`} style={{ transform: `translate(${h.x}px, ${h.y}px)` }}><span ref={ref}><b>{h.title}</b>{h.value && <em>{h.value}</em>}</span></div> : null;
}

function HoldBar() {
  const h = useLab((s) => s.hold), b = useLab((s) => s.project.bench), cancel = useLab((s) => s.cancel), fine = useHud((s) => s.fine), v = useHud((s) => s.hud); if (!h) return null; if (h.kind === 'end') return <EndBar />;
  const p = b.parts.find((x) => x.id === h.id);
  return <div className="act-bar hold"><span><b>{p && partLabel(p)}</b><small>{fine && v ? v.value : h.kind === 'part' ? 'แตะรูบนบอร์ดเพื่อวาง' : 'แตะรูที่จะย้ายขาไป'}</small></span>{h.kind === 'part' && <Btn icon="rotate" title="หมุน (R)" onClick={() => ops.rotate()} />}{fine && <Arrows />}<Btn onClick={cancel}>ยกเลิก</Btn></div>;
}

/** a steady voltage as it is, an alternating one as RMS; below a microvolt there is nothing to report but solver noise */
const across = (s: Stat) => { const ac = Math.sqrt(Math.max(0, s.rms ** 2 - s.mean ** 2)), v = (x: number) => fmt(Math.abs(x) < 1e-6 ? 0 : x, 'V'); return ac > 0.02 * Math.abs(s.mean) && ac > 1e-6 ? `คร่อม ${v(s.rms)} RMS` : `คร่อม ${v(s.mean)}`; };
function SelBar({ ses }: { ses: Session }) {
  const mode = useLab((s) => s.project.mode), sel = useLab((s) => s.sel), hold = useLab((s) => s.hold), b = useLab((s) => s.project.bench), { edit, remove } = useLab.getState(), f = useFrame(sel ? ses : null, 200);
  if (!sel || hold) return null; if (sel.kind === 'device') return b.place[sel.id as DeviceId].away ? null : <DeviceCard id={sel.id as DeviceId} ses={ses} />; const close = <Btn icon="x" small title="เลิกเลือก" onClick={() => useLab.setState({ sel: null })} />, del = <Btn icon="trash" small title="ถอดออก (Delete)" onClick={() => { remove(sel); fx.play('drop'); }} />;
  if (sel.kind === 'cable') {
    const c = b.cables.find((x) => x.id === sel.id); return c ? <CableCard c={c} /> : null;
  }
  const test = mode === 'exam' || mode === 'trouble'; // there the user must measure
  const p = b.parts.find((x) => x.id === sel.id); if (!p) return null; const d = PARTS.get(p.type)!, ch = (o: Partial<Part>) => edit((n) => { const x = n.parts.find((y) => y.id === p.id)!; Object.assign(x, o); delete x.fault; });
  const st = f?.stats?.[p.id], vals = d.values ?? [], i = vals.findIndex((v) => Math.abs(v / (p.value ?? 1) - 1) < 1e-3), step = (k: number) => { const v = vals[Math.max(0, Math.min(vals.length - 1, i + k))]; if (v !== undefined) ch({ value: v, damaged: null }); };
  return <div className={`act-bar${p.damaged ? ' hurt' : ''}`}><span><b>{partLabel(p)}</b><small>{p.damaged ? `เสียหาย ${p.damaged}` : st && d.flex && b.sim.running && !test ? across(st) : d.ratings}</small></span>
    {vals.length > 1 && <span className="stepper"><Btn icon="back" small title="ค่าก่อนหน้า" disabled={i <= 0} onClick={() => step(-1)} /><select value={i} aria-label="ค่า" onChange={(e) => ch({ value: vals[+e.target.value], damaged: null })}>{i < 0 && <option value={-1}>{fmt(p.value ?? 0, d.unit!)}</option>}{vals.map((v, k) => <option key={v} value={k}>{fmt(v, d.unit!)}</option>)}</select><Btn icon="next" small title="ค่าถัดไป" disabled={i >= vals.length - 1} onClick={() => step(1)} /></span>}
    {d.variants && <select value={p.variant} aria-label="แบบ" onChange={(e) => ch({ variant: e.target.value, damaged: null })}>{d.variants.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}</select>}
    <Btn icon="swap" small title="เปลี่ยนตัวใหม่ชนิดเดียวกัน" kind={p.damaged ? 'main' : 'plain'} onClick={() => { ch({ damaged: null, tol: +(1 + (Math.random() * 2 - 1) * (d.tol ?? 0) * 0.8).toFixed(4) }); fx.play('plug'); useLab.getState().toast({ kind: 'info', text: `เปลี่ยน ${d.th} ตัวใหม่แล้ว` }); }}>{p.damaged ? 'เปลี่ยนตัวใหม่' : undefined}</Btn>{del}{close}</div>;
}
