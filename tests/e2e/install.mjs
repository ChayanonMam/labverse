// First visit, download on demand, broken transfers, offline start, damage and removal.
import { launch, sleep } from './chrome.mjs';
import { caches, inLab, ok, open, projects, test } from './kit.mjs';
import { host } from './server.mjs';
const s = await host(process.argv[2] ?? 'dist'), b = await launch(); let up = true;
await test(async () => {
  const p = await open(b, s.url); await p.click('ดาวน์โหลดแล็บ').catch(() => {}); // only to know the button exists; the first try is broken on purpose below
  await p.until('document.body.innerText.includes("เข้าห้องแล็บ")', 30000); ok('a lab downloads from its card', true);
  const early = s.hits.indexOf('labs/index.json'), files = s.hits.filter((h) => /^labs\/.+\/.+\./.test(h) && !h.endsWith('cover.webp')); ok('the catalogue comes before any lab file', early >= 0 && s.hits.findIndex((h) => files.includes(h)) > early);
  ok('every lab file is fetched once', new Set(files).size === files.length, `${files.length} files`);

  // take it off again, then break the network in the middle of the next download
  await p.click('ลบไฟล์แล็บ'); await p.click('ลบไฟล์แล็บ', 'dialog button'); await p.see('ยังไม่ได้ดาวน์โหลด'); ok('removing the files empties the lab caches', !(await caches(p)).some((k) => k.includes('lab-')));
  s.hits.length = 0; s.hurt = (f) => (f.endsWith('.wasm') ? 'cut' : undefined); await p.click('ดาวน์โหลดแล็บ'); await p.see('ดาวน์โหลดค้างไว้', 30000); const first = s.hits.filter((h) => h.startsWith('labs/') && h.endsWith('.wasm')).length;
  ok('a transfer that breaks is tried again, then reported', first === 3 && (await p.eval('!!document.querySelector(".below.bad")')), `${first} tries: ${await p.eval('document.querySelector(".below.bad")?.innerText')}`);
  ok('an unfinished lab does not offer to open', !(await p.eval('[...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "เข้าห้องแล็บ")')));
  const had = await p.eval('(async () => { const k = (await caches.keys()).find((k) => k.includes("lab-")); return (await (await caches.open(k)).keys()).map((r) => r.url.split("/").pop()); })()');
  s.hits.length = 0; let once = true; s.hurt = (f) => { if (f.endsWith('.wasm') && once) { once = false; return 'corrupt'; } }; await p.click('ดาวน์โหลดต่อ', '.labcard button'); await p.until('document.body.innerText.includes("อยู่ในเครื่องครบทุกไฟล์")', 30000); s.hurt = null;
  ok('continuing fetches only what is missing', !s.hits.some((h) => had.includes(h.split('/').pop()) && !h.endsWith('cover.webp')), `${had.length} kept, ${s.hits.filter((h) => h.startsWith('labs/')).length} fetched`);
  ok('a damaged transfer is noticed and fetched again', s.hits.filter((h) => h.endsWith('.wasm')).length === 2);

  await p.click('เข้าห้องแล็บ'); await inLab(p); const v = await p.eval('lab.sim.frame.error ?? "ok"'); ok('the lab opens and the solver answers', v === 'ok', v); await p.eval('lab.store.getState().patch((q) => { q.notes = "ก่อนปิดเน็ต"; })'); await sleep(1400);
  await s.stop(); up = false;
  const q = await open(b, s.url); await q.see('ห้องแล็บ'); ok('the app starts with the server gone', true); await q.click('เข้าห้องแล็บ'); await inLab(q); ok('a lab opens with the server gone', true);
  await q.eval('location.hash = "#/settings"'); await q.click('ทดสอบตัวจำลอง'); await q.until('/ทำงาน(ไม่)?ถูกต้อง /.test(document.body.innerText)', 40000); const line = await q.eval('document.body.innerText.match(/ทำงาน.*วินาที/)[0]'); ok('the solver gives the known answer offline', line.startsWith('ทำงานถูกต้อง'), line);
  await q.eval('location.hash = "#/experiments"'); await q.until('document.querySelectorAll(".page button").length > 15', 10000); ok('the experiment library opens offline', true); await q.eval('location.hash = "#/projects"'); await q.until('document.querySelectorAll(".proj").length >= 2', 10000); ok('saved projects are listed offline', true);
  await s.start(); up = true;

  // damage one stored file, let the check find it, and get only that one again
  await p.close(); await q.goto(`${s.url}?x#/home`); await q.see('ตรวจไฟล์'); await q.eval('(async () => { const k = (await caches.keys()).find((k) => k.includes("lab-")), c = await caches.open(k), r = (await c.keys()).find((r) => r.url.endsWith(".wasm")), o = await c.match(r), d = new Uint8Array(await o.arrayBuffer()); d[5000] ^= 1; await c.put(r, new Response(d, { headers: o.headers })); })()');
  s.hits.length = 0; await q.click('ตรวจไฟล์'); await q.see('พบไฟล์เสีย 1'); ok('checking finds a file damaged on the device', true); await q.click('ดาวน์โหลดต่อ', '.labcard button'); await q.see('อยู่ในเครื่องครบทุกไฟล์'); ok('only the damaged file is fetched', s.hits.filter((h) => h.startsWith('labs/electronics')).length === 1, s.hits.filter((h) => h.startsWith('labs/')).join());

  const before = await projects(q); await q.click('ลบไฟล์แล็บ'); await q.click('ลบไฟล์แล็บ', 'dialog button'); await q.see('ยังไม่ได้ดาวน์โหลด'); const after = await projects(q);
  ok('removing a lab leaves every project', before.length === after.length && after.length >= 2 && JSON.stringify(before) === JSON.stringify(after), `${after.length} projects`); ok('the note written earlier is still there', after.some((x) => x.notes === 'ก่อนปิดเน็ต'));
  await q.eval(`location.hash = "#/lab/${after[0].id}"`); await q.click('ดาวน์โหลดแล็บ'); await inLab(q); ok('opening a project whose lab was removed leads to the download, then to the project', true);
  await q.eval('location.hash = "#/home"'); await sleep(800); await q.click('ลบไฟล์แล็บ'); await q.click('ลบไฟล์แล็บ', 'dialog button'); await q.see('ยังไม่ได้ดาวน์โหลด'); ok('a lab can be removed right after it was used', !(await caches(q)).some((k) => k.includes('lab-')));
  ok('no errors in the page', !q.log.length && !p.log.length, [...p.log, ...q.log].join(' | ').slice(0, 300));
}, () => [() => b.close(), () => up && s.stop()]);
