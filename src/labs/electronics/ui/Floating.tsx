// Control panels that float over the bench: the same keys and knobs as on the 3D models, large enough for a finger.
// They hold no state of their own. Every control calls the model's, and every value and picture is read back from it.
import { Btn } from '@sdk';
import { type PointerEvent as RP, useEffect, useRef } from 'react';
import type { DeviceId } from '../core/types';
import { GROUPS, INSTRUMENTS } from '../registry';
import type { Control, Device } from '../scene/device';
import type { World } from '../scene/world';
import { type Float, small, useHud } from '../state/hud';
import type { Session } from '../state/session';
import { useLab } from '../state/store';
import { useFrame } from './Lab';

const KEY = 'labverse.floats', spots = (): Record<string, [number, number]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
export function toggleFloat(id: string) {
  const { floats } = useHud.getState(); if (floats.some((f) => f.id === id)) { useHud.setState({ floats: floats.filter((f) => f.id !== id) }); return; }
  const at = spots()[id], n = floats.length, f: Float = { id, x: at?.[0] ?? Math.max(8, innerWidth - 480 - n * 36), y: at?.[1] ?? 92 + n * 36 }; useHud.setState({ floats: small() ? [f] : [...floats, f], ...(small() ? { panel: null } : {}) });
}
const raise = (id: string) => useHud.setState((s) => (s.floats.at(-1)?.id === id ? s : { floats: [...s.floats.filter((f) => f.id !== id), s.floats.find((f) => f.id === id)!] }));

function Mirror({ d }: { d: Device }) {
  const ref = useRef<HTMLCanvasElement>(null), m = d.mirror!;
  useEffect(() => { const g = ref.current!.getContext('2d')!, t = setInterval(() => { if (!document.hidden) m.draw(g); }, 66); m.draw(g); return () => clearInterval(t); }, [m]);
  return <canvas ref={ref} width={m.w} height={m.h} aria-label={`หน้าจอ ${d.name}`} />;
}
/** press and hold repeats, as a finger on a real knob keeps turning */
function Step({ w, c, n, children }: { w: World; c: Control; n: number; children: string }) {
  const t = useRef(0), stop = () => clearTimeout(t.current); useEffect(() => stop, []);
  const down = (e: RP) => { e.preventDefault(); const run = (wait: number) => { w.act(c.id, 'turn', n, e.shiftKey); t.current = window.setTimeout(() => run(85), wait); }; stop(); run(420); };
  return <button tabIndex={-1} aria-label={`${c.name} ${n > 0 ? 'เพิ่ม' : 'ลด'}`} onPointerDown={down} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>{children}</button>;
}
function Knob({ w, c }: { w: World; c: Control }) {
  const b = useLab((s) => s.project.bench), d = useRef<{ x: number; acc: number; far: boolean } | null>(null), v = c.value?.(b) ?? '';
  const down = (e: RP<HTMLElement>) => { d.current = { x: e.clientX, acc: 0, far: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: RP) => { const q = d.current; if (!q) return; q.acc += (e.clientX - q.x) / Math.max(6, c.pitch ?? 6); q.x = e.clientX; const n = Math.trunc(q.acc); if (n) { q.acc -= n; q.far = true; w.act(c.id, 'turn', n, e.shiftKey); } };
  const up = () => { if (d.current && !d.current.far && c.press) w.act(c.id, 'press'); d.current = null; };
  return <div className="fk"><Step w={w} c={c} n={-1}>−</Step><div role="slider" tabIndex={0} aria-label={c.name} aria-valuetext={v} aria-valuenow={0} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { d.current = null; }}
    onKeyDown={(e) => { const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (n) { e.preventDefault(); e.stopPropagation(); w.act(c.id, 'turn', n, e.shiftKey); } else if (e.key === 'Enter' && c.press) w.act(c.id, 'press'); }}><small>{c.name}</small><b>{v}</b></div><Step w={w} c={c} n={1}>+</Step></div>;
}
/** legends that mean little without the panel printed around them */
const CAP: Record<string, string> = { 's.power': 'เปิดเครื่อง', 'g.power': 'เปิดเครื่อง', 'm.power': 'เปิดเครื่อง', 's.toggle': 'ซ่อนเมนู', 's.k1': 'CH1', 's.k2': 'CH2', 's.k3': 'CH3', 's.k4': 'CH4', 'g.out1': 'Out 1', 'g.out2': 'Out 2', 'm.pulseA': 'A', 'm.pulseB': 'B', 'm.cntsrc': 'INT / EXT' };
function Key({ w, c, look }: { w: World; c: Control; look: string }) {
  const b = useLab((s) => s.project.bench), v = c.value?.(b) ?? '', on = /^(เปิด|จ่าย|กำลังทำงาน|HI|กดอยู่|EXT)/.test(v), hold = c.kind === 'hold';
  const press = hold ? { onPointerDown: (e: RP<HTMLElement>) => { e.currentTarget.setPointerCapture(e.pointerId); w.act(c.id, 'press'); }, onPointerUp: () => w.act(c.id, 'release'), onPointerCancel: () => w.act(c.id, 'release'), onContextMenu: (e: React.MouseEvent) => e.preventDefault() } : { onClick: () => w.act(c.id, 'press') };
  if (look === 'switches') return <button className={on ? 'on' : ''} title={`${c.name} ${v}`} aria-pressed={on} {...press}><i /><small>{c.id.slice(3)}</small></button>;
  if (look === 'soft') return v || c.id === 's.page' ? <button title={c.name} {...press}>{v || 'หน้าถัดไป'}</button> : null;
  return <button className={on ? 'on' : ''} title={v ? `${c.name} ${v}` : c.name} aria-label={c.name} {...press}>{CAP[c.id] ?? c.cap ?? c.name}</button>;
}

function Window({ f, ses, top }: { f: Float; ses: Session; top: boolean }) {
  const w = ses.world!, d = w.devices.get(f.id as DeviceId)!, b = useLab((s) => s.project.bench), ref = useRef<HTMLElement>(null), grip = useRef<{ x: number; y: number } | null>(null); useFrame(ses, 250); // menu texts follow the newest frame
  const put = (x: number, y: number) => { const r = ref.current!.getBoundingClientRect(), q = { x: Math.max(8 - r.width + 120, Math.min(innerWidth - 120, x)), y: Math.max(8, Math.min(innerHeight - (small() ? 310 : 248), y)) }; useHud.setState((s) => ({ floats: s.floats.map((o) => (o.id === f.id ? { ...o, ...q } : o)) })); return q; };
  useEffect(() => { const fit = () => put(small() ? 8 : Math.min(f.x, innerWidth - (ref.current?.offsetWidth ?? 440) - 8), f.y); fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }, []);
  const end = () => { if (!grip.current) return; grip.current = null; localStorage.setItem(KEY, JSON.stringify({ ...spots(), [f.id]: [Math.round(f.x), Math.round(f.y)] })); };
  return <section ref={ref} className={`float ${f.id}${top ? ' top1' : ''}`} style={{ left: f.x, top: f.y, maxHeight: Math.max(240, innerHeight - f.y - (small() ? 76 : 8)) }} aria-label={`แผงควบคุม ${d.name}`} onPointerDownCapture={() => raise(f.id)}>
    <header onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); grip.current = { x: e.clientX - f.x, y: e.clientY - f.y }; }} onPointerMove={(e) => { if (grip.current) put(e.clientX - grip.current.x, e.clientY - grip.current.y); }} onPointerUp={end} onPointerCancel={end}><b>{d.name}</b><Btn small icon="x" title={`ปิดแผง ${d.name}`} onClick={() => toggleFloat(f.id)} /></header>
    <div className="fbody">{d.mirror && <Mirror d={d} />}{GROUPS[d.id].map((g, i) => { const ids = typeof g.ids === 'function' ? g.ids(b) : g.ids, cs = ids.map((x) => d.controls.find((c) => c.id === x)).filter((c): c is Control => !!c); return <div key={i} className="fg">{g.title && <h4>{g.title}</h4>}<div className={g.look}>{cs.map((c) => (g.look === 'knobs' ? <Knob key={c.id} w={w} c={c} /> : <Key key={c.id} w={w} c={c} look={g.look} />))}</div></div>; })}</div>
  </section>;
}
/** panels of instruments that are on the bench */
export function Floats({ ses }: { ses: Session }) { const all = useHud((s) => s.floats), place = useLab((s) => s.project.bench.place), l = all.filter((f) => !place[f.id as DeviceId].away); return <>{INSTRUMENTS.map((i) => { const k = l.findIndex((f) => f.id === i.id); return k < 0 ? null : <Window key={i.id} f={l[k]} ses={ses} top={k === l.length - 1} />; })}</>; }
