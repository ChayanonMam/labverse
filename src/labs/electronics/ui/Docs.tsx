// Worksheets the user brings along: PDF, picture, plain text or Markdown, read beside the bench.
import { Btn, deleteBlob, getBlob, pickFile, useBlobUrl } from '@sdk';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { DOC_TYPES, addDoc } from '../state/files';
import type { Doc } from '../state/project';
import { useLab } from '../state/store';

/** Headings, lists, tables, quotes, code, emphasis. Text only ever becomes text nodes, so a file cannot inject markup. */
function inline(s: string): ReactNode[] { return s.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/).map((x, i) => (/^\*\*.+\*\*$/.test(x) ? <b key={i}>{x.slice(2, -2)}</b> : /^`.+`$/.test(x) ? <code key={i}>{x.slice(1, -1)}</code> : /^\*.+\*$/.test(x) ? <i key={i}>{x.slice(1, -1)}</i> : <Fragment key={i}>{x.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')}</Fragment>)); }
export function Markdown({ text }: { text: string }) {
  const L = text.replace(/\r/g, '').split('\n'), out: ReactNode[] = []; let i = 0;
  while (i < L.length) {
    const s = L[i], k = out.length; if (!s.trim()) { i++; continue; } let m;
    if ((m = /^(#{1,6})\s+(.*)/.exec(s))) { const H = (['h2', 'h3', 'h4', 'h4', 'h4', 'h4'] as const)[m[1].length - 1]; out.push(<H key={k}>{inline(m[2])}</H>); i++; }
    else if (/^```/.test(s)) { const b: string[] = []; for (i++; i < L.length && !/^```/.test(L[i]); i++) b.push(L[i]); i++; out.push(<pre key={k}>{b.join('\n')}</pre>); }
    else if (/^\s*\|.*\|\s*$/.test(s) && /^\s*\|?[\s:|-]+\|?\s*$/.test(L[i + 1] ?? '')) { const cut = (x: string) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()), h = cut(s), b: string[][] = []; for (i += 2; i < L.length && /\|/.test(L[i]); i++) b.push(cut(L[i])); out.push(<table key={k}><thead><tr>{h.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{b.map((r, j) => <tr key={j}>{r.map((c, n) => <td key={n}>{inline(c)}</td>)}</tr>)}</tbody></table>); }
    else if (/^\s*([-*+]|\d+[.)])\s+/.test(s)) { const n = /^\s*\d/.test(s), b: string[] = []; for (; i < L.length && /^\s*([-*+]|\d+[.)])\s+/.test(L[i]); i++) b.push(L[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')); const T = n ? 'ol' : 'ul'; out.push(<T key={k}>{b.map((x, j) => <li key={j}>{inline(x)}</li>)}</T>); }
    else if (/^>\s?/.test(s)) { const b: string[] = []; for (; i < L.length && /^>\s?/.test(L[i]); i++) b.push(L[i].replace(/^>\s?/, '')); out.push(<blockquote key={k}>{inline(b.join(' '))}</blockquote>); }
    else if (/^\s*(-{3,}|\*{3,})\s*$/.test(s)) { out.push(<hr key={k} />); i++; }
    else { const b: string[] = []; for (; i < L.length && L[i].trim() && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s)/.test(L[i]); i++) b.push(L[i]); out.push(<p key={k}>{inline(b.join(' '))}</p>); }
  } return <div className="md">{out}</div>;
}
function Pdf({ data }: { data: Blob }) {
  const box = useRef<HTMLDivElement>(null), [err, setErr] = useState(''), [zoom, setZoom] = useState(1);
  useEffect(() => {
    let dead = false; const el = box.current!; el.replaceChildren(); let task: { destroy: () => Promise<void> } | null = null; let io: IntersectionObserver | null = null;
    void (async () => {
      const lib = await import('pdfjs-dist'); lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default; const t = lib.getDocument({ data: new Uint8Array(await data.arrayBuffer()), enableXfa: false }); task = t; const d = await t.promise; if (dead) return;
      const w = el.clientWidth * zoom, dpr = Math.min(2, devicePixelRatio); io = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting && !(x.target as HTMLElement).dataset.done) { const c = x.target as HTMLCanvasElement; c.dataset.done = '1'; void d.getPage(+c.dataset.page!).then((pg) => { const v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: (w / v0.width) * dpr }); c.width = v.width; c.height = v.height; c.style.aspectRatio = `${v.width}/${v.height}`; return pg.render({ canvas: c, viewport: v }).promise; }).catch(() => {}); } }, { root: el.closest('.scroll'), rootMargin: '600px' });
      const first = (await d.getPage(1)).getViewport({ scale: 1 }); for (let i = 1; i <= d.numPages; i++) { const c = document.createElement('canvas'); c.dataset.page = String(i); c.style.width = `${zoom * 100}%`; c.style.aspectRatio = `${first.width}/${first.height}`; c.setAttribute('aria-label', `หน้า ${i}`); el.append(c); io.observe(c); }
    })().catch((e) => { if (!dead) setErr((e as Error).message); }); return () => { dead = true; io?.disconnect(); void task?.destroy(); };
  }, [data, zoom]);
  return <>{err && <p className="note">เปิด PDF นี้ไม่ได้ {err}</p>}<div className="row"><Btn small onClick={() => setZoom(Math.max(1, zoom - 0.5))} disabled={zoom <= 1}>ย่อ</Btn><Btn small onClick={() => setZoom(Math.min(3, zoom + 0.5))} disabled={zoom >= 3}>ขยาย</Btn></div><div className="pdf" ref={box} /></>;
}
function View({ d }: { d: Doc }) {
  const [b, set] = useState<Blob | null>(null), [text, setText] = useState(''), img = d.type.startsWith('image/'), u = useBlobUrl(img ? b : null); useEffect(() => { let live = true; void getBlob(d.id).then(async (x) => { if (!live) return; set(x?.data ?? null); if (x && d.type.startsWith('text/')) setText(await x.data.text()); }); return () => { live = false; }; }, [d.id]);
  if (!b) return null; if (img) return <img className="docimg" src={u} alt={d.name} />; if (d.type === 'application/pdf') return <Pdf data={b} />; return d.type === 'text/markdown' ? <Markdown text={text} /> : <pre className="plain">{text}</pre>;
}
export function DocPanel() {
  const p = useLab((s) => s.project), { patch, toast } = useLab.getState(), [at, setAt] = useState<string | null>(p.docs[0]?.id ?? null), d = p.docs.find((x) => x.id === at) ?? p.docs[0] ?? null;
  const add = async () => { const f = await pickFile(DOC_TYPES); if (!f) return; try { const n = await addDoc(p.id, f); patch((q) => { q.docs = [...q.docs, n]; }); setAt(n.id); } catch (e) { toast({ kind: 'bad', text: 'เปิดเอกสารไม่ได้', sub: (e as Error).message }); } };
  return <><h2>เอกสาร</h2><div className="row docs">{p.docs.map((x) => <button key={x.id} className={`chip${x.id === d?.id ? ' on' : ''}`} onClick={() => setAt(x.id)}>{x.name}</button>)}<Btn small icon="plus" onClick={() => void add()}>เพิ่มเอกสาร</Btn>{d && <Btn small icon="trash" title={`เอา ${d.name} ออก`} onClick={() => { void deleteBlob(d.id); patch((q) => { q.docs = q.docs.filter((x) => x.id !== d.id); }); }} />}</div>
    <div className="scroll">{d ? <View key={d.id} d={d} /> : <div className="empty small"><b>วางใบงานไว้ข้างโต๊ะ</b><p>เปิด PDF รูปภาพ ข้อความ หรือ Markdown จากเครื่องของคุณ ไฟล์จะถูกเก็บไว้กับโปรเจกต์นี้</p></div>}</div></>;
}
