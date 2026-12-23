// Turns the numbers recorded by the tests into docs/MEASURED.md.
//   LAB_REPORT=1 npx vitest run      then   LAB_SPEED=1 npx vitest run tests/speed.test.ts      then   node tools/measured.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
const D = '.toolchain/', rows = new Map();
for (const f of readdirSync(D).filter((x) => /^measured-.*\.tsv$/.test(x))) for (const l of readFileSync(D + f, 'utf8').trim().split('\n')) {
  const [e, k, th, v, p, u = ''] = l.split('\t'), id = `${e}\t${k}`, r = rows.get(id) ?? { e, k, u, th: th.replace('theory ', '') }, i = v.lastIndexOf(' '), src = v.slice(0, i), val = v.slice(i + 1); if (src === 'solver') Object.assign(r, { s: val, sp: p }); else Object.assign(r, { m: val, mp: p, src }); rows.set(id, r);
}
const all = [...rows.values()], speed = existsSync(D + 'speed.tsv') ? readFileSync(D + 'speed.tsv', 'utf8').trim().split('\n').map((l) => l.split('\t')) : [], order = new Map(speed.map(([n, id]) => [id, +n])); all.sort((a, b) => (order.get(a.e) ?? 99) - (order.get(b.e) ?? 99));
const worst = (k) => { const v = all.filter((r) => r[k]).map((r) => Math.abs(parseFloat(r[k]))).sort((a, b) => a - b); return v.length ? `ค่ากลาง ${v[v.length >> 1].toFixed(2)} %, มากสุด ${v.at(-1).toFixed(2)} % จาก ${v.length} ค่า` : '–'; };
const si = (x, u) => { for (const [k, n] of [[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n']]) if (Math.abs(x) >= k * 0.9995) return `${+(x / k).toPrecision(3)} ${n}${u}`; return `${x} ${u}`; };
const device = (r) => (r.src === 'meter' ? 'มัลติมิเตอร์' : r.src.startsWith('counter') ? 'เครื่องนับของ M21-7000A' : 'สโคป DSO4104B'), by = new Map();
for (const r of all.filter((x) => x.src)) { const id = `${device(r)}\t${r.u}`; by.set(id, [...(by.get(id) ?? []), r]); }
const top = (l, k) => { const c = l.filter((r) => r[k]); if (!c.length) return '–'; const w = c.reduce((a, b) => (Math.abs(parseFloat(b[k])) > Math.abs(parseFloat(a[k])) ? b : a)); return `${Math.abs(parseFloat(w[k])).toFixed(2)} % (${w.e} ${w.k})`; };
const profile = [...by].sort().map(([id, l]) => { const [d, u] = id.split('\t'), v = l.map((r) => Math.abs(+r.m)).filter((x) => x).sort((a, b) => a - b); return `| ${d} | ${l.length} | ${v.length ? (v[0] === v.at(-1) ? si(v[0], u) : `${si(v[0], u)} ถึง ${si(v.at(-1), u)}`) : '0'} | ${top(l, 'sp')} | ${top(l, 'mp')} |`; });
writeFileSync('docs/MEASURED.md', `# ค่าที่วัดได้จากชุดทดสอบ

สร้างโดย \`tools/measured.mjs\` เมื่อ ${new Date().toISOString().slice(0, 10)} จากวงจรเฉลยของการทดลองทั้ง 20 เรื่อง

- **Solver** คือค่าที่ ngspice คำนวณได้ในวงจรจริงของแอป รวมผลโหลดของเครื่องมือที่ต่ออยู่
- **เครื่องมือ** คือค่าที่อ่านจากมิเตอร์ สโคป หรือเครื่องนับในแอป รวมความละเอียดของหน้าจอและการสุ่มตัวอย่าง
- คลาดเคลื่อนเทียบกับค่าทฤษฎีในใบงาน บางสูตรเป็นสูตรประมาณ เช่น ริปเปิล \`Vr ≈ Vp / (f R C)\` ความต่างจึงมาจากสูตร ไม่ใช่จาก solver

Solver: ${worst('sp')}
เครื่องมือ: ${worst('mp')}

## คลาดเคลื่อนและช่วงที่ตรวจสอบแล้วของแต่ละเครื่อง

| เครื่อง | จำนวนค่า | ช่วงค่าที่อ่าน | Solver ต่างจากทฤษฎีมากสุด | ค่าที่อ่านต่างจากทฤษฎีมากสุด |
|---|---|---|---|---|
${profile.join('\n')}

**0.00 % ไม่ได้แปลว่าไม่มีคลาดเคลื่อน** แปลว่าค่าที่อ่านถูกปัดไปตรงกับขีดเดียวกับทฤษฎี ให้ดูคอลัมน์ Solver ประกอบ เช่น กระแส 5 mA ในวงจรจริงคือ 4.95 mA เพราะมิเตอร์มีความต้านทานภายใน แต่เข็มอ่านได้ 5 mA

- มัลติมิเตอร์อ่านได้ละเอียด 1 % ของเต็มสเกล เช่น 0.1 V ในย่าน 10 V, 0.025 V ในย่าน 2.5 V และ 0.25 mA ในย่าน 25 mA ส่วนย่านโอห์มอ่านสองหลัก
- สโคปแปลงแรงดันเป็น 25 ขั้นต่อช่อง เช่น ขั้นละ 40 mV ที่ 1 V/div ความละเอียดจึงขึ้นกับ V/div ที่ตั้ง

แหล่งจ่ายและเครื่องกำเนิดสัญญาณตรวจผ่านเครื่องวัดข้างต้น ช่วงที่ตั้งไว้อยู่ใน [ACCURACY.md](ACCURACY.md) ตัวเลขนี้คือความต่างจากทฤษฎีในโหมดอุดมคติ ไม่ใช่ความแม่นยำของเครื่องจริง

## ทุกค่า

| การทดลอง | รายการ | ทฤษฎี | Solver | คลาดเคลื่อน | เครื่องมือ | อ่านได้ | คลาดเคลื่อน |
|---|---|---|---|---|---|---|---|
${all.map((r) => `| ${r.e} | ${r.k} | ${r.th} | ${r.s ?? '–'} | ${r.sp ?? '–'} | ${r.src ?? '–'} | ${r.m ?? '–'} | ${r.mp ?? '–'} |`).join('\n')}

## ความเร็วการจำลอง

จำนวนวินาทีในห้องแล็บที่ solver คำนวณได้ต่อหนึ่งวินาทีจริง วัดด้วย Node บน ${cpus()[0].model.trim()} หนึ่งเธรด ขณะมีโปรแกรมอื่นทำงานอยู่ ตัวเลขจึงต่ำกว่าที่เครื่องทำได้เมื่อว่าง ตั้งแต่ 1 ขึ้นไปคือเดินได้ทันเวลาจริง ต่ำกว่านั้นแอปจะแสดงว่า "ช้ากว่าจริง" พร้อมตัวเลข ความถี่ที่อ่านได้ยังถูกต้อง เพราะคิดจากเวลาในห้องแล็บ

| ที่ | การทดลอง | เท่าของเวลาจริง |
|---|---|---|
${speed.map(([n, id, x]) => `| ${n} | ${id} | ${x} |`).join('\n')}
`);
console.log('solver', worst('sp'), '\ninstruments', worst('mp'));
