// Small shared pieces of the interface.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { create } from 'zustand';

export function Btn({ icon, children, kind = 'plain', onClick, disabled, title, small, on, badge }: { icon?: string; children?: ReactNode; kind?: 'plain' | 'main' | 'soft' | 'bad' | 'ghost'; onClick?: () => void; disabled?: boolean; title?: string; small?: boolean; on?: boolean; badge?: number | null }) {
  return <button type="button" className={`btn ${kind}${small ? ' small' : ''}${children ? '' : ' round'}${on ? ' on' : ''}`} onClick={onClick} disabled={disabled} title={title} aria-label={children ? undefined : title} aria-pressed={on}>{icon && <Icon n={icon} s={small ? 18 : 22} />}{children && <span>{children}</span>}{!!badge && <i className="badge">{badge}</i>}</button>;
}
export function Switch({ on, set, label, sub }: { on: boolean; set: (v: boolean) => void; label: string; sub?: string }) {
  return <label className="switch"><span><b>{label}</b>{sub && <small>{sub}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /><i /></label>;
}
export function Pick<T extends string>({ value, set, items, label }: { value: T; set: (v: T) => void; items: [T, string][]; label: string }) {
  return <div className="pick" role="radiogroup" aria-label={label}>{items.map(([k, l]) => <button type="button" role="radio" aria-checked={k === value} key={k} className={k === value ? 'on' : ''} onClick={() => set(k)}>{l}</button>)}</div>;
}
/** blob as an address for <img>; revoked when no longer shown */
export function useBlobUrl(b: Blob | null | undefined) { const [u, set] = useState(''); useEffect(() => { if (!b) { set(''); return; } const x = URL.createObjectURL(b); set(x); return () => URL.revokeObjectURL(x); }, [b]); return u; }

// ------------------------------------------------------------------ questions that need an answer
interface Ask { title: string; text: string; yes: string; bad?: boolean; input?: string; done: (v: string | null) => void }
const useAsk = create<{ q: Ask | null }>()(() => ({ q: null }));
export const ask = (o: Omit<Ask, 'done'>) => new Promise<string | null>((ok) => useAsk.setState({ q: { ...o, done: (v) => { useAsk.setState({ q: null }); ok(v); } } }));
export function AskBox() {
  const q = useAsk((s) => s.q), ref = useRef<HTMLDialogElement>(null), [v, set] = useState('');
  useEffect(() => { if (q) { set(q.input ?? ''); ref.current?.showModal(); } }, [q]); if (!q) return null;
  return <dialog ref={ref} className="ask" onCancel={(e) => { e.preventDefault(); q.done(null); }}><form method="dialog" onSubmit={(e) => { e.preventDefault(); q.done(q.input !== undefined ? v.trim() || q.input : 'yes'); }}><h2>{q.title}</h2><p>{q.text}</p>{q.input !== undefined && <input autoFocus value={v} onChange={(e) => set(e.target.value)} maxLength={80} aria-label={q.title} />}<div className="row end"><Btn onClick={() => q.done(null)}>ยกเลิก</Btn><button className={`btn ${q.bad ? 'bad' : 'main'}`} autoFocus={q.input === undefined}><span>{q.yes}</span></button></div></form></dialog>;
}
export const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'เมื่อสักครู่' : m < 60 ? `${m} นาทีที่แล้ว` : m < 1440 ? `${Math.round(m / 60)} ชั่วโมงที่แล้ว` : new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); };
export const MODE: Record<string, string> = { sandbox: 'ทดลองอิสระ', guided: 'ทำตามขั้นตอน', exam: 'โหมดสอบ', trouble: 'หาจุดเสีย' };
