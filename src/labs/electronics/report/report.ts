// Lab report: a table for spreadsheets (CSV) and a printable document (PDF). Simulated values, values typed
// from a real laboratory and calculated values always stay in separate columns.
import type { Bench } from '../core/types';
import { PARTS, fmt, partLabel } from '../core/parts';
import { groupOf, pointLabel } from '../core/points';
import { idealNets } from '../exp/match';
import type { Experiment } from '../exp/format';
import { errorPct, latest } from '../exp/grade';
import type { Project, Row } from '../state/project';
import { pdfFromJpegs } from './pdf';

export const SOURCE: Record<Row['source'], string> = { sim: 'จำลอง', real: 'วัดจริง', calc: 'คำนวณ' };
const num = (v: number | null) => (v === null ? '' : String(+v.toPrecision(6))), pct = (v: number | null, t: number | null) => (v === null || t === null ? '' : errorPct(v, t).toFixed(2));
const cell = (s: string | number) => { let x = String(s); if (/^[=+@\t\r]/.test(x) || (/^-/.test(x) && !Number.isFinite(+x))) x = `'${x}`; return /[",\n\r]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x; };

export function toCsv(p: Project, e: Experiment | null): string {
  const L: (string | number)[][] = [['LABVERSE', p.name], ['ส่งออกเมื่อ', new Date().toLocaleString('th-TH')], []];
  if (e?.table.length) {
    L.push(['ตารางผลการทดลอง'], ['รายการ', 'หน่วย', 'ทฤษฎี', 'ค่าจำลอง', 'คลาดเคลื่อน (%)', 'ค่าวัดจริง', 'คลาดเคลื่อน (%)']);
    for (const l of e.table) { const s = latest(p.rows, l.key, 'sim')?.value ?? null, r = latest(p.rows, l.key, 'real')?.value ?? null; L.push([l.label, l.unit, num(l.theory), num(s), pct(s, l.theory), num(r), pct(r, l.theory)]); } L.push([]);
  }
  L.push(['บันทึกทั้งหมด'], ['เวลา', 'รายการ', 'ค่า', 'หน่วย', 'ที่มา', 'วิธีบันทึก', 'หมายเหตุ']);
  for (const r of p.rows) L.push([new Date(r.t).toLocaleString('th-TH'), r.label, num(r.value), r.unit, SOURCE[r.source], r.hand ? 'พิมพ์เอง' : 'คัดลอกจากเครื่องวัด', r.note]);
  return '\ufeff' + L.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** every conductor with the points on it, as plain text */
export function wiring(b: Bench): { parts: string[]; nets: string[] } {
  const n = idealNets(b), by = new Map<string, Set<string>>(), count = new Map<string, number>();
  const add = (p: string | null, l: string) => { if (!p) return; const r = n.find(groupOf(p)); (by.get(r) ?? by.set(r, new Set()).get(r)!).add(l); };
  const parts = b.parts.filter((p) => p.pins.some(Boolean)).map((p) => { const d = PARTS.get(p.type)!, k = (d.pkg === 'dip' ? 'U' : { resistor: 'R', cap: 'C', elco: 'C', inductor: 'L', diode: 'D', zener: 'D', led: 'D', bjt: 'Q', mosfet: 'Q' }[p.type] ?? 'X'), i = (count.get(k) ?? 0) + 1; count.set(k, i); p.pins.forEach((h, j) => add(h, `${k}${i}.${d.pins[j] ?? j + 1}`)); return `${k}${i}  ${partLabel(p)}`; });
  for (const c of b.cables) for (const e of c.ends) if (e.at && !/^[tr]\d/.test(e.at)) add(e.at, pointLabel(e.at, b));
  return { parts, nets: [...by.values()].filter((s) => s.size > 1).map((s) => [...s].join(' — ')) };
}

const PW = 1240, PH = 1754, M = 104, INK = '#14191e', DIM = '#5a6772', LINE = '#cfd6da';
class Paper {
  pages: HTMLCanvasElement[] = []; g!: CanvasRenderingContext2D; y = 0;
  constructor(private head: string) { this.next(); }
  next() { const c = document.createElement('canvas'); c.width = PW; c.height = PH; this.g = c.getContext('2d')!; this.g.fillStyle = '#fff'; this.g.fillRect(0, 0, PW, PH); this.pages.push(c); this.y = M; if (this.pages.length > 1) { this.font(20, 500); this.g.fillStyle = DIM; this.g.fillText(this.head, M, this.y); this.y += 52; } }
  font(px: number, w = 400, f = 'IBM Plex Sans Thai') { this.g.font = `${w} ${px}px "${f}", sans-serif`; this.g.textBaseline = 'alphabetic'; }
  room(h: number) { if (this.y + h > PH - M) this.next(); }
  /** break at spaces where possible; Thai runs break between grapheme clusters */
  wrap(s: string, w: number): string[] {
    const out: string[] = []; const seg = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s)].map((x) => x.segment) : s.split(/(?<=\s)/);
    let l = ''; for (const k of seg) { if (k === '\n') { out.push(l); l = ''; continue; } if (l && this.g.measureText(l + k).width > w) { out.push(l.trimEnd()); l = k.trimStart(); } else l += k; } if (l || !out.length) out.push(l); return out;
  }
  text(s: string, px = 24, o: { w?: number; color?: string; gap?: number; x?: number; f?: string } = {}) {
    for (const para of s.split('\n')) { this.font(px, o.w, o.f); for (const l of this.wrap(para, PW - 2 * M - (o.x ?? 0))) { this.room(px * 1.6); this.font(px, o.w, o.f); this.g.fillStyle = o.color ?? INK; this.y += px * 1.6; this.g.fillText(l, M + (o.x ?? 0), this.y - px * 0.4); } } this.y += o.gap ?? 6;
  }
  title(s: string, keep = 120) { this.room(keep); this.y += 30; this.text(s, 31, { w: 700, f: 'Prompt', gap: 8 }); }
  table(head: string[], rows: string[][], w: number[], right: number[] = []) {
    const W = PW - 2 * M, sum = w.reduce((a, b) => a + b, 0), xs = w.map((_, i) => M + (w.slice(0, i).reduce((a, b) => a + b, 0) / sum) * W), ws = w.map((x) => (x / sum) * W - 16);
    const line = (r: string[], bold: boolean) => {
      this.font(21, bold ? 600 : 400); const t = r.map((c, i) => this.wrap(c, ws[i])), h = Math.max(...t.map((x) => x.length)) * 31 + 16; if (this.y + h > PH - M) { this.next(); if (!bold) line(head, true); }
      this.font(21, bold ? 600 : 400); this.g.fillStyle = bold ? DIM : INK; t.forEach((ls, i) => ls.forEach((l, j) => { const R = right.includes(i); this.g.textAlign = R ? 'right' : 'left'; this.g.fillText(l, R ? xs[i] + ws[i] : xs[i], this.y + 31 * (j + 1)); })); this.g.textAlign = 'left';
      this.y += h; this.g.fillStyle = LINE; this.g.fillRect(M, this.y, W, bold ? 2 : 1); this.y += 2;
    };
    line(head, true); for (const r of rows) line(r, false); this.y += 14;
  }
  picture(im: ImageBitmap, cap: string) { const w = PW - 2 * M, k = Math.min(w / im.width, 620 / im.height), h = im.height * k; this.room(h + 60); this.y += 8; this.g.drawImage(im, M, this.y, im.width * k, h); this.y += h; this.text(cap, 20, { color: DIM, gap: 14 }); }
}

export async function toPdf(p: Project, e: Experiment | null, author: string, image: (id: string) => Promise<Blob | null>): Promise<Blob> {
  await Promise.all(['400 20px "IBM Plex Sans Thai"', '600 20px "IBM Plex Sans Thai"', '700 20px "Prompt"'].map((f) => document.fonts.load(f, 'กA')));
  const d = new Paper(p.name), when = new Date().toLocaleDateString('th-TH', { dateStyle: 'long' });
  d.text('รายงานผลการทดลอง', 22, { w: 600, color: '#0b7f91', gap: 0 }); d.text(p.name, 50, { w: 700, f: 'Prompt', gap: 4 }); d.text([author && `ผู้ทำการทดลอง ${author}`, when].filter(Boolean).join('   '), 22, { color: DIM, gap: 14 });
  if (e) { d.text(e.summary, 25); d.title('วัตถุประสงค์'); e.goals.forEach((g, i) => d.text(`${i + 1}. ${g}`, 23, { gap: 0 })); if (e.theory.length) { d.title('ทฤษฎี'); for (const t of e.theory) d.text(t, 23); for (const f of e.formulas ?? []) d.text(f, 24, { x: 40, w: 600, gap: 2 }); } }
  const w = wiring(p.bench); if (w.parts.length) { d.title('วงจรที่ต่อ'); d.text(w.parts.join('\n'), 21, { gap: 10 }); w.nets.forEach((n, i) => d.text(`จุดต่อ ${i + 1}:  ${n}`, 20, { color: DIM, gap: 0 })); }
  if (e?.table.length) {
    d.title('ตารางผลการทดลอง'); d.table(['รายการ', 'ทฤษฎี', 'ค่าจำลอง', 'ผิดพลาด', 'ค่าวัดจริง', 'ผิดพลาด'], e.table.map((l) => { const s = latest(p.rows, l.key, 'sim')?.value ?? null, r = latest(p.rows, l.key, 'real')?.value ?? null, u = (v: number | null) => (v === null ? '–' : fmt(v, l.unit)), q = (v: number | null) => (v === null ? '–' : `${errorPct(v, l.theory).toFixed(1)} %`); return [l.label, u(l.theory), u(s), q(s), u(r), q(r)]; }), [3.4, 1.4, 1.5, 1.2, 1.5, 1.2], [1, 2, 3, 4, 5]);
  }
  const extra = p.rows.filter((r) => !r.key); if (extra.length) { d.title('ค่าที่บันทึกเพิ่มเติม'); d.table(['รายการ', 'ค่า', 'ที่มา', 'หมายเหตุ'], extra.map((r) => [r.label, r.value === null ? '–' : fmt(r.value, r.unit), SOURCE[r.source] + (r.hand ? ' (พิมพ์เอง)' : ''), r.note]), [3, 1.5, 1.6, 3], [1]); }
  let head = false; for (const s of p.shots) { const b = await image(s.id); if (!b) continue; const im = await createImageBitmap(b); if (!head) { d.title('ภาพประกอบ', 160 + Math.min(620, (im.height * (PW - 2 * M)) / im.width)); head = true; } d.picture(im, s.name); im.close(); }
  if (p.notes.trim()) { d.title('บันทึกและสรุปผล'); d.text(p.notes, 23); }
  if (p.progress.grade) d.text(`คะแนนจากโหมดสอบ ${p.progress.grade.score} จาก 100`, 24, { w: 600 });
  d.title('ที่มาของค่า'); d.text('ค่าจำลองคำนวณด้วย ngspice จากวงจรที่ต่อใน LABVERSE ไม่ใช่ค่าที่วัดจากอุปกรณ์จริง ค่าวัดจริงคือค่าที่ผู้ทำการทดลองพิมพ์เข้ามาเอง', 20, { color: DIM });
  const n = d.pages.length; d.pages.forEach((c, i) => { const g = c.getContext('2d')!; g.font = '400 18px "IBM Plex Sans Thai"'; g.fillStyle = DIM; g.fillText('LABVERSE', M, PH - 50); g.textAlign = 'right'; g.fillText(`หน้า ${i + 1} จาก ${n}`, PW - M, PH - 50); });
  const jpg = await Promise.all(d.pages.map((c) => new Promise<{ data: Uint8Array; w: number; h: number }>((ok, no) => c.toBlob(async (b) => (b ? ok({ data: new Uint8Array(await b.arrayBuffer()), w: PW, h: PH }) : no(new Error('วาดหน้ารายงานไม่สำเร็จ'))), 'image/jpeg', 0.9))));
  return new Blob([pdfFromJpegs(jpg, p.name) as BlobPart], { type: 'application/pdf' });
}
