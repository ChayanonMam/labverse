// Everything on the screen that is about cables: the drawer they come from, the card of the one in question, the
// choice between connectors that lie on top of each other, and the magnified view of a contact.
import { Btn, Icon } from '@sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CABLE_ENDS, CABLE_INFO, connOf, pointLabel } from '../core/points';
import { cableName, endKey, ordinal, sourceOf } from '../core/place';
import { explain, handHint, loose, whereIs } from '../core/explain';
import type { Cable, CableKind } from '../core/types';
import { fx } from '../state/fx';
import { useHud } from '../state/hud';
import { ops } from '../state/ops';
import { assistOf } from '../state/project';
import { saveSettings, useLab } from '../state/store';
import { CableThumb, EndThumb, ExampleThumb } from './Thumb';
import { dragOut, wasDragged } from './drag';

const COLORS: [string, string][] = [['#c02a2a', 'แดง'], ['#1c1e20', 'ดำ'], ['#1e6fb0', 'น้ำเงิน'], ['#e0b020', 'เหลือง'], ['#2f8f4e', 'เขียว'], ['#d9731a', 'ส้ม'], ['#e8e8e4', 'ขาว'], ['#7a4fa3', 'ม่วง']];
const ORDER: CableKind[] = ['jumper', 'probe', 'bncclip', 'bnc', 'testlead', 'banana', 'croc', 'grabber'];

/** the cable on a stand: drag to turn it, pick a connector to look at it closely */
function Stand({ kind, color }: { kind: CableKind; color: string }) {
  const cv = useRef<HTMLCanvasElement>(null), tt = useRef<{ cable: (k: CableKind, c: string, e?: number | null) => void; destroy: () => void } | null>(null), [end, set] = useState<number | null>(null), [bad, fail] = useState(false);
  useEffect(() => { let dead = false; void import('../scene/thumbs').then((m) => { if (dead || !cv.current) return; const t = new m.Turntable(cv.current); tt.current = t; t.cable(kind, color, end); }).catch(() => fail(true)); return () => { dead = true; tt.current?.destroy(); tt.current = null; }; }, []);
  useEffect(() => { tt.current?.cable(kind, color, end); }, [kind, color, end]);
  if (bad) return <CableThumb kind={kind} color={color} />;
  return <><div className="stand small"><canvas ref={cv} aria-label={`โมเดล 3 มิติของ${CABLE_INFO[kind].th} ลากเพื่อหมุนดู`} /></div><div className="chips"><button className={end === null ? 'chip on' : 'chip'} onClick={() => set(null)}>ทั้งเส้น</button>{CABLE_ENDS[kind].map((e, i) => <button key={i} className={end === i ? 'chip on' : 'chip'} onClick={() => set(i)}>{e.label}</button>)}</div></>;
}
export function WiresPanel({ close }: { close: () => void }) {
  const [color, set] = useState(COLORS[0][0]), [open, setOpen] = useState<CableKind | null>(null), [len, setLen] = useState<Partial<Record<CableKind, number>>>({}), take = useLab((s) => s.takeCable), chain = useLab((s) => s.settings.chain), b = useLab((s) => s.project.bench), { edit } = useLab.getState(), free = (n: typeof b, c: Cable) => loose(n, c).length === c.ends.length, idle = b.cables.filter((c) => free(b, c));
  const get = (k: CableKind) => take(k, CABLE_INFO[k].color ?? color, { repeat: k === 'jumper' && chain, len: len[k] });
  return <><h2>สายและโพรบ</h2><p className="note lift">ลากออกไปที่โต๊ะ หรือกดหยิบ แล้วเสียบทีละปลาย</p><div className="scroll">
    <div className="swatches" role="radiogroup" aria-label="สีสาย">{COLORS.map(([c, n]) => <button key={c} role="radio" aria-checked={c === color} title={n} aria-label={n} className={c === color ? 'on' : ''} style={{ '--c': c } as React.CSSProperties} onClick={() => set(c)} />)}</div>
    {ORDER.map((k) => { const f = CABLE_INFO[k], c = f.color ?? color, on = open === k, n = b.cables.filter((x) => x.kind === k).length; return <article key={k} className={`ck${on ? ' on' : ''}`} data-kind={k}>
      <div className="cr"><button className="cb" {...dragOut(() => get(k))} aria-expanded={on} onClick={() => { if (!wasDragged()) setOpen(on ? null : k); }}><CableThumb kind={k} color={c} /><span><b>{f.th}</b><small>{f.en}</small>{n > 0 && <small className="used">อยู่บนโต๊ะ {n} เส้น</small>}</span></button><Btn small kind="soft" title={`หยิบ${f.th}`} onClick={() => { get(k); close(); }}>หยิบ</Btn></div>
      {on && <div className="cd"><Stand kind={k} color={c} /><p>{f.use}</p><dl><dt>ต่อกับ</dt><dd>{f.fits}</dd><dt>ตัวอย่าง</dt><dd>{f.example}</dd></dl><ExampleThumb kind={k} color={c} />
        {f.len.length > 1 && <div className="row lens"><small>ความยาวสาย</small>{f.len.map((l) => <button key={l} className={(len[k] ?? f.len[0]) === l ? 'chip on' : 'chip'} onClick={() => setLen({ ...len, [k]: l })}>{l} cm</button>)}</div>}<Btn kind="main" onClick={() => { get(k); close(); }}>หยิบสายนี้</Btn></div>}</article>; })}
    <label className="switch"><span><b>ต่อสายจัมเปอร์ต่อเนื่อง</b><small>เสียบปลายแรกแล้วหยิบอีกปลายให้ เสียบครบแล้วได้เส้นใหม่สีเดิม</small></span><input type="checkbox" role="switch" checked={chain} onChange={(e) => saveSettings({ chain: e.target.checked } as never)} /><i /></label>
    {b.cables.length > 0 && <section><h3>สายที่อยู่บนโต๊ะ</h3>{b.cables.map((c) => <button key={c.id} className="cl" onPointerEnter={() => ops.hint([c.id])} onPointerLeave={() => ops.hint(null)} onClick={() => { ops.hint(null); useLab.setState({ sel: { kind: 'cable', id: c.id } }); close(); }}><i style={{ background: c.color }} /><span><b>{cableName(b, c)}</b><small>{c.ends.map((_, i) => whereIs(b, c, i)).join(' / ')}</small></span></button>)}{idle.length > 0 && <Btn small onClick={() => { edit((x) => { x.cables = x.cables.filter((c) => !free(x, c)); }); fx.play('drop'); }}>{`เก็บสายที่ไม่ได้ต่อ ${idle.length} เส้น`}</Btn>}</section>}
  </div></>;
}

/** ends that point at the same place on the screen: the person says which one */
export function Chooser() {
  const ch = useHud((s) => s.choose), b = useLab((s) => s.project.bench), [on, set] = useState(0), box = useRef<HTMLDivElement>(null), own = useRef(false); useEffect(() => { set(0); own.current = false; box.current?.querySelector('button')?.focus({ preventScroll: true }); }, [ch]);
  const list = useMemo(() => (ch?.list ?? []).flatMap((x) => { const c = b.cables.find((q) => q.id === x.cable); return c ? [{ ...x, c }] : []; }), [ch, b]); if (!ch || !list.length) return null;
  const close = () => useHud.setState({ choose: null }), pick = (x: (typeof list)[number], e: { detail: number }) => { if (e.detail && !own.current) return; /* the press that opened the list chooses nothing */ close(); if (ch.then === 'take') ops.take(x.cable, x.end); else useLab.setState({ sel: { kind: 'cable', id: x.cable, end: x.end } }); };
  // markers stand apart on a ring, each on a line to its real connector
  const R = 58, W = innerWidth, H = innerHeight, above = ch.y > H * 0.46, cx = Math.max(R + 24, Math.min(W - R - 24, ch.x)), cy = above ? Math.max(H * 0.46 + R + 30, Math.min(H - R - 24, ch.y)) : Math.max(R + 24, ch.y), spots = list.map((_, i) => { const a = -Math.PI / 2 + (i / list.length) * Math.PI * 2 + (list.length === 2 ? Math.PI / 2 : 0); return { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R }; });
  return <div className="choose" ref={box} onPointerDownCapture={() => { own.current = true; }} role="dialog" aria-label="เลือกปลายสาย"><div className="veil" onClick={close} />
    <svg width="100%" height="100%" aria-hidden="true">{list.map((x, i) => <g key={endKey({ id: x.cable }, x.end)} className={i === on ? 'on' : ''}><line x1={spots[i].x} y1={spots[i].y} x2={x.x} y2={x.y} /><circle cx={x.x} cy={x.y} r="4" /></g>)}</svg>
    {list.map((x, i) => <button key={i} className={`mk${i === on ? ' on' : ''}`} style={{ left: spots[i].x, top: spots[i].y }} tabIndex={-1} aria-hidden="true" onPointerEnter={() => { set(i); ops.hint([x.cable]); }} onClick={(e) => pick(x, e)}>{i + 1}</button>)}
    <div className={`which${above ? ' above' : ''}`}><p>ปลายสายซ้อนกันตรงนี้ {list.length} ปลาย จะ{ch.then === 'take' ? 'หยิบ' : 'ดู'}ปลายไหน</p><div>{list.map((x, i) => { const src = sourceOf(x.c, x.end); return <button key={i} data-end={endKey({ id: x.cable }, x.end)} className={i === on ? 'on' : ''} onPointerEnter={() => { set(i); ops.hint([x.cable]); }} onFocus={() => { set(i); ops.hint([x.cable]); }} onClick={(e) => pick(x, e)}><i style={{ background: x.c.color }}>{i + 1}</i><EndThumb kind={x.c.kind} end={x.end} color={x.c.color} /><span><b>{CABLE_ENDS[x.c.kind][x.end].label}</b><small>{cableName(b, x.c)}</small><small>{x.c.ends[x.end].at ? `อยู่ที่ ${whereIs(b, x.c, x.end)}` : whereIs(b, x.c, x.end)}</small><small>{src ? `มาจาก ${pointLabel(src, b)}` : 'ยังไม่ได้ต่อเครื่องใด'}</small></span></button>; })}</div><Btn small onClick={close}>ไม่เลือก</Btn></div></div>;
}

/** the cable in question: where every end is, and what can be done with it */
export function CableCard({ c }: { c: Cable }) {
  const p = useLab((s) => s.project), b = p.bench, sel = useLab((s) => s.sel), { edit, remove } = useLab.getState(), as = assistOf(p), manual = as !== 'beginner', i = sel?.end ?? -1, e = c.ends[i], bnc = !!e && connOf(c, i) === 'bnc', locked = manual && bnc && !!e?.at && !e.loose;
  const patch = (f: (x: Cable) => void) => { edit((n) => f(n.cables.find((x) => x.id === c.id)!)); fx.play('switch'); }, says = as === 'beginner' && e?.at ? explain(b, c, i) : null, left = loose(b, c);
  return <div className="act-bar cable"><header><span><b>{cableName(b, c)}</b><small>{CABLE_INFO[c.kind].en}{c.len ? ` ${c.len} cm` : ''}</small></span>{c.kind === 'probe' && <span className="pick" title="สวิตช์ลดทอนที่ด้ามโพรบ">{([1, 10] as const).map((a) => <button key={a} className={c.atten === a ? 'on' : ''} aria-pressed={c.atten === a} onClick={() => patch((x) => { x.atten = a; })}>{a}X</button>)}</span>}<Btn icon="trash" small title={`เก็บ${cableName(b, c)}เข้าลิ้นชัก (Delete)`} onClick={() => { remove({ kind: 'cable', id: c.id }); fx.play('drop'); }} /><Btn icon="x" small title="ปิด" onClick={() => useLab.setState({ sel: null })} /></header>
    <div className="ends">{c.ends.map((x, k) => <button key={k} data-end={k} className={`${k === i ? 'on ' : ''}${x.at ? (x.loose ? 'half' : 'in') : left.includes(k) ? '' : 'in'}`} aria-pressed={k === i} onClick={() => useLab.setState({ sel: { kind: 'cable', id: c.id, end: k } })}><b>{CABLE_ENDS[c.kind][k].label}</b><small>{whereIs(b, c, k)}</small></button>)}</div>
    {e ? <div className="todo">{!locked && <Btn small kind={e.at ? 'plain' : 'main'} onClick={() => ops.take(c.id, i)}>{e.at ? 'หยิบไปต่อที่อื่น' : 'หยิบปลายนี้'}</Btn>}{manual && bnc && e.at && <Btn small kind={e.loose ? 'main' : 'plain'} onClick={() => ops.twist(c.id, i)}>{e.loose ? 'หมุนล็อก' : 'หมุนคลายล็อก'}</Btn>}{e.at && !locked && <Btn small onClick={() => ops.unplug(c.id, i)}>ถอดวางบนโต๊ะ</Btn>}{c.kind === 'probe' && i === 1 && !e.at && <Btn small onClick={() => patch((x) => { if (x.bare) delete x.bare; else x.bare = true; })}>{c.bare ? 'สวมตะขอ' : 'ถอดตะขอ'}</Btn>}</div> : left.length > 0 && <div className="todo">{left.map((k) => <Btn key={k} small onClick={() => ops.take(c.id, k)}>{`หยิบ${CABLE_ENDS[c.kind][k].label}`}</Btn>)}</div>}
    {says && <p>{says}</p>}</div>;
}

/** what is in the hand, and the arrows for a hole too small for a finger */
export function EndBar() {
  const h = useLab((s) => s.hold), p = useLab((s) => s.project), rep = useLab((s) => s.repeat), cancel = useLab((s) => s.cancel), fine = useHud((s) => s.fine), v = useHud((s) => s.hud), c = h?.kind === 'end' ? p.bench.cables.find((x) => x.id === h.id) : null; if (h?.kind !== 'end' || !c) return null; const as = assistOf(p);
  return <div className="act-bar hold"><span><b>{CABLE_ENDS[c.kind][h.end].label} {CABLE_INFO[c.kind].th} {ordinal(p.bench, c)}</b><small>{fine && v ? v.value : as === 'beginner' ? handHint(c, h.end) : 'วางที่จุดต่อ หรือวางบนโต๊ะ'}</small></span>{fine && <Arrows />}<Btn onClick={() => { cancel(); }}>{rep && !h.fresh ? 'พอแล้ว' : 'ยกเลิก'}</Btn></div>;
}
export function Arrows() {
  const a = (d: string, x: number, z: number, r: number) => <button key={d} title={d} aria-label={d} onClick={() => ops.nudge(x, z)}><span style={{ transform: `rotate(${r}deg)` }}><Icon n="down" s={20} /></span></button>;
  return <span className="nudge"><span>{a('เลื่อนไปซ้าย', -1, 0, 90)}{a('เลื่อนขึ้น', 0, -1, 180)}{a('เลื่อนลง', 0, 1, 0)}{a('เลื่อนไปขวา', 1, 0, -90)}</span><Btn kind="main" onClick={() => ops.confirm()}>เสียบตรงนี้</Btn></span>;
}
/** frame, cross and caption of the magnified view, and the mark on the bench it belongs to */
export function Loupe() {
  const l = useHud((s) => s.loupe), v = useHud((s) => s.hud); if (!l) return null;
  return <><div className="aimx" style={{ left: l.tx, top: l.ty }} /><div className="loupe" style={{ left: l.x, top: l.y, width: l.s, height: l.s }}>{v && <span className={v.tone}><b>{v.title}</b>{v.value && <em>{v.value}</em>}</span>}</div></>;
}
