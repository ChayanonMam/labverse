// The notebook: every recorded value with its origin, pictures, frequency response, notes, export.
import { Btn, getBlob, getKv, putBlob, saveFile, setKv, useBlobUrl } from '@sdk';
import { useEffect, useRef, useState } from 'react';
import { fmt } from '../core/parts';
import type { AcResult } from '../engine/protocol';
import { tipOf } from '../exp/grade';
import { pointLabel } from '../core/points';
import { findExperiment } from '../state/files';
import { newId } from '../core/types';
import type { Shot } from '../state/project';
import type { Session } from '../state/session';
import { useLab } from '../state/store';
import { SOURCE, toCsv, toPdf } from '../report/report';
import { parseValue } from './Sheet';

function Pic({ s, drop }: { s: Shot; drop: () => void }) { const [b, set] = useState<Blob | null>(null), u = useBlobUrl(b); useEffect(() => { void getBlob(s.id).then((x) => set(x?.data ?? null)); }, [s.id]); return <figure>{u && <a href={u} target="_blank" rel="noreferrer"><img src={u} alt={s.name} /></a>}<figcaption>{s.name}<Btn icon="trash" small title={`ลบ ${s.name}`} onClick={drop} /></figcaption></figure>; }

export function drawBode(c: HTMLCanvasElement, r: AcResult, title: string) {
  const W = (c.width = 1080), H = (c.height = 760), g = c.getContext('2d')!, L = 96, R = 90, T = 60, B = 74, w = W - L - R, h = H - T - B, f0 = Math.log10(r.f[0]), f1 = Math.log10(r.f.at(-1)!), top = Math.ceil((Math.max(...r.mag) + 1) / 10) * 10, low = Math.min(top - 20, Math.floor(Math.min(...r.mag) / 10) * 10), X = (f: number) => L + ((Math.log10(f) - f0) / (f1 - f0)) * w, Y = (d: number) => T + ((top - d) / (top - low)) * h;
  const pt = Math.ceil(Math.max(...r.phase) / 45) * 45, pl = Math.min(pt - 90, Math.floor(Math.min(...r.phase) / 45) * 45), YP = (d: number) => T + ((pt - d) / (pt - pl)) * h; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.font = '500 22px "IBM Plex Sans Thai"'; g.textBaseline = 'middle';
  for (let d = Math.ceil(f0); d <= f1 + 1e-9; d++) for (let k = 1; k < 10; k++) { const f = k * 10 ** d; if (Math.log10(f) > f1 + 1e-9) break; g.fillStyle = k === 1 ? '#aab4ba' : '#e3e8ea'; g.fillRect(X(f), T, 1.5, h); if (k === 1) { g.fillStyle = '#14191e'; g.textAlign = 'center'; g.fillText(fmt(f, 'Hz'), X(f), H - B + 24); } }
  const step = top - low > 60 ? 20 : 10; for (let d = low; d <= top; d += step) { g.fillStyle = '#d3dadd'; g.fillRect(L, Y(d), w, 1.5); g.fillStyle = '#0b7f91'; g.textAlign = 'right'; g.fillText(`${d} dB`, L - 10, Y(d)); } for (let d = pl; d <= pt; d += 45) { g.fillStyle = '#a4650a'; g.textAlign = 'left'; g.fillText(`${d}°`, W - R + 10, YP(d)); }
  const line = (v: number[], y: (d: number) => number, col: string, dash: number[]) => { g.strokeStyle = col; g.lineWidth = 4; g.setLineDash(dash); g.lineJoin = 'round'; g.beginPath(); r.f.forEach((f, i) => (i ? g.lineTo(X(f), y(v[i])) : g.moveTo(X(f), y(v[i])))); g.stroke(); g.setLineDash([]); }; line(r.phase, YP, '#c98212', [12, 9]); line(r.mag, Y, '#0b7f91', []);
  g.fillStyle = '#14191e'; g.textAlign = 'left'; g.font = '600 25px "IBM Plex Sans Thai"'; g.fillText(title, L, 32); g.font = '500 20px "IBM Plex Sans Thai"'; g.textAlign = 'right'; g.fillStyle = '#0b7f91'; g.fillText('ขนาด', W - R - 90, 32); g.fillStyle = '#a4650a'; g.fillText('เฟส', W - R, 32);
}
/** frequency where the response is 3 dB below its largest value, or null */
export function cutoff(r: AcResult): number | null { const m = Math.max(...r.mag), k = r.mag.indexOf(m), at = (a: number, b: number) => { const t = (m - 3.0103 - r.mag[a]) / (r.mag[b] - r.mag[a]); return r.f[a] * (r.f[b] / r.f[a]) ** t; }; for (let i = k; i < r.f.length - 1; i++) if (r.mag[i + 1] < m - 3.0103) return at(i, i + 1); for (let i = k; i > 0; i--) if (r.mag[i - 1] < m - 3.0103) return at(i, i - 1); return null; }

function Bode({ ses }: { ses: Session }) {
  const b = useLab((s) => s.project.bench), { toast, patch, addRow, project } = useLab.getState(), cv = useRef<HTMLCanvasElement>(null), [r, set] = useState<AcResult | null>(null), [busy, setBusy] = useState(false), i = tipOf(b, 's.ch1'), o = tipOf(b, 's.ch2'), fc = r ? cutoff(r) : null;
  useEffect(() => { if (r && cv.current) drawBode(cv.current, r, 'ผลตอบสนองความถี่ CH2 / CH1'); }, [r]);
  const run = async () => { if (!i || !o) return; setBusy(true); try { set(await ses.sim.ac(b, o, i, 10, 1e6)); } catch (e) { toast({ kind: 'bad', text: 'คำนวณกราฟไม่ได้', sub: (e as Error).message }); } finally { setBusy(false); } };
  const keep = () => cv.current?.toBlob(async (d) => { if (!d) return; const id = newId('S'), name = `กราฟความถี่ ${project.shots.filter((x) => x.kind === 'graph').length + 1}`; await putBlob({ id, project: project.id, name, type: 'image/png', t: Date.now(), data: d }); patch((p) => { p.shots = [...p.shots, { id, kind: 'graph', t: Date.now(), name }]; }); if (fc) addRow({ label: 'ความถี่ตัด −3 dB', unit: 'Hz', source: 'sim', value: +fc.toPrecision(5) }); toast({ kind: 'good', text: 'เก็บกราฟลงสมุดแล้ว' }); });
  return <section><h3>ผลตอบสนองความถี่</h3><p className="note">{i && o ? `วัดจาก ${pointLabel(i)} ไป ${pointLabel(o)} วิเคราะห์แบบสัญญาณเล็ก 10 Hz ถึง 1 MHz` : 'แตะโพรบ CH1 ที่ขาเข้าและ CH2 ที่ขาออกของวงจรก่อน'}</p>{r && <><canvas ref={cv} className="graph" />{fc && <p>ความถี่ตัด {fmt(fc, 'Hz', 4)}</p>}</>}<div className="row"><Btn small kind="soft" icon="graph" disabled={!i || !o || busy} onClick={() => void run()}>{r ? 'คำนวณใหม่' : 'สร้างกราฟ'}</Btn>{r && <Btn small onClick={keep}>เก็บกราฟ</Btn>}</div></section>;
}

export function BookPanel({ ses }: { ses: Session }) {
  const p = useLab((s) => s.project), { patch, addRow, toast } = useLab.getState(), e = findExperiment(p.exp), [who, setWho] = useState(''), [busy, setBusy] = useState(false); useEffect(() => { void getKv<string>('author').then((x) => setWho(x ?? '')); }, []);
  const out = async (k: 'pdf' | 'csv') => { setBusy(true); try { await setKv('author', who); if (k === 'csv') await saveFile(`${p.name}.csv`, new Blob([toCsv(p, e)], { type: 'text/csv;charset=utf-8' })); else await saveFile(`${p.name}.pdf`, await toPdf(p, e, who.trim(), async (id) => (await getBlob(id))?.data ?? null)); toast({ kind: 'good', text: k === 'csv' ? 'ส่งออกตาราง CSV แล้ว' : 'ส่งออกรายงาน PDF แล้ว' }); } catch (x) { toast({ kind: 'bad', text: 'ส่งออกไม่สำเร็จ', sub: (x as Error).message }); } finally { setBusy(false); } };
  return <><h2>สมุดบันทึก</h2><div className="scroll">
    <section><h3>ค่าที่บันทึก</h3>{p.rows.length ? <table className="rows"><tbody>{p.rows.map((r) => <tr key={r.id}><td><b>{r.label}</b><input value={r.note} placeholder="หมายเหตุ" aria-label={`หมายเหตุของ ${r.label}`} onChange={(x) => patch((q) => { q.rows = q.rows.map((y) => (y.id === r.id ? { ...y, note: x.target.value } : y)); })} /></td><td className="n">{r.value === null ? '–' : fmt(r.value, r.unit, 4)}<small className={r.source}>{SOURCE[r.source]}{r.hand && r.source === 'sim' ? ' พิมพ์เอง' : ''}</small></td><td><Btn icon="trash" small title={`ลบ ${r.label}`} onClick={() => patch((q) => { q.rows = q.rows.filter((y) => y.id !== r.id); })} /></td></tr>)}</tbody></table> : <p className="note">กดบันทึกจากใบงาน หรือกด Save to USB บนสโคปเพื่อเก็บค่าและภาพจอ</p>}
      <form className="typed" onSubmit={(x) => { x.preventDefault(); const f = x.currentTarget, d = new FormData(f), v = parseValue(String(d.get('v'))), l = String(d.get('l')).trim(); if (!l || v === null) { toast({ kind: 'warn', text: 'ใส่ชื่อรายการและตัวเลข' }); return; } addRow({ label: l, unit: String(d.get('u')).trim(), value: v, source: String(d.get('s')) as 'sim' | 'real' | 'calc', hand: true }); f.reset(); }}><input name="l" placeholder="รายการ" aria-label="รายการ" /><input name="v" placeholder="ค่า" aria-label="ค่า" className="s" /><input name="u" placeholder="หน่วย" aria-label="หน่วย" className="s" /><select name="s" aria-label="ที่มา" defaultValue="real"><option value="real">วัดจริง</option><option value="sim">จำลอง</option><option value="calc">คำนวณ</option></select><button className="btn small soft"><span>เพิ่มค่า</span></button></form></section>
    <section><h3>ภาพ</h3><div className="row"><Btn small icon="scope" onClick={() => void ses.shot('scope')}>จอสโคป</Btn><Btn small icon="camera" onClick={() => void ses.shot('bench')}>โต๊ะทดลอง</Btn><Btn small onClick={() => ses.recordScope()}>ค่าจากสโคป</Btn></div><div className="pics">{p.shots.map((s) => <Pic key={s.id} s={s} drop={() => void ses.dropShot(s.id)} />)}</div></section>
    <Bode ses={ses} />
    <section><h3>บันทึกและสรุปผล</h3><textarea value={p.notes} rows={6} placeholder="สิ่งที่สังเกต สาเหตุของความคลาดเคลื่อน และข้อสรุป" onChange={(x) => patch((q) => { q.notes = x.target.value; })} /></section>
    <section><h3>ส่งออกรายงาน</h3><label className="field"><span>ชื่อผู้ทำการทดลอง</span><input value={who} onChange={(x) => setWho(x.target.value)} maxLength={80} placeholder="แสดงบนหน้าแรกของ PDF" /></label><div className="row"><Btn kind="main" icon="down2" disabled={busy} onClick={() => void out('pdf')}>รายงาน PDF</Btn><Btn icon="down2" disabled={busy} onClick={() => void out('csv')}>ตาราง CSV</Btn></div><p className="note">ค่าจำลองกับค่าวัดจริงแยกคอลัมน์กันเสมอ</p></section>
  </div></>;
}
