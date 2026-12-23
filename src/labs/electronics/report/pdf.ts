// The smallest PDF that can hold a set of page pictures. Pages are drawn with the browser's own text
// engine, which shapes Thai correctly and works offline.
export function pdfFromJpegs(pages: { data: Uint8Array; w: number; h: number }[], title: string): Uint8Array {
  const enc = new TextEncoder(), out: Uint8Array[] = [], at: number[] = []; let len = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; out.push(b); len += b.length; };
  const obj = (n: number, body: () => void) => { at[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  const W = 595.28, H = 841.89, n = pages.length;
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`));
  obj(3, () => put(`<< /Title <FEFF${[...title].flatMap((c) => c.length > 1 ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).map((c) => c.toString(16).padStart(4, '0')).join('').toUpperCase()}> /Producer (LABVERSE) >>`));
  pages.forEach((p, i) => {
    const k = 4 + i * 3, s = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    obj(k, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${k + 2} 0 R >> >> /Contents ${k + 1} 0 R >>`));
    obj(k + 1, () => put(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`));
    obj(k + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>\nstream\n`); put(p.data); put('\nendstream'); });
  });
  const x = len, total = 4 + n * 3; put(`xref\n0 ${total}\n0000000000 65535 f \n`); for (let i = 1; i < total; i++) put(`${String(at[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${x}\n%%EOF\n`);
  const r = new Uint8Array(len); let o = 0; for (const b of out) { r.set(b, o); o += b.length; } return r;
}
