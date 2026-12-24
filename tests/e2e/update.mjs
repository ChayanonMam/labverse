// A new version of the app, a new version of a lab, and what happens when either goes wrong.
//   node tests/e2e/update.mjs <built site> <same with a higher core version>
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from './chrome.mjs';
import { after, caches, inLab, nextLab, ok, open, projects, test } from './kit.mjs';
import { host } from './server.mjs';
const [A = 'dist', B = '.toolchain/e2e/core'] = process.argv.slice(2), tmp = join(tmpdir(), `lv-update-${process.pid}`), s = await host(A), b = await launch();
const ver = (p) => p.eval('new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); navigator.serviceWorker.controller.postMessage({ type: "status" }, [c.port2]); })');
await test(async () => {
  const vA = JSON.parse(readFileSync(join(A, 'release.json'), 'utf8')).version, vB = JSON.parse(readFileSync(join(B, 'release.json'), 'utf8')).version, sum = (d) => JSON.parse(readFileSync(join(d, 'labs/index.json'), 'utf8')).labs[0].sha256;
  ok('a new core version leaves the lab package untouched', sum(A) === sum(B), sum(A).slice(0, 12));
  const p = await open(b, s.url); await p.click('ดาวน์โหลดและเข้าแล็บ'); await inLab(p); const id = await p.eval('lab.store.getState().project.id'); await p.until('!!navigator.serviceWorker.controller'); ok('first version runs', (await ver(p)).version === vA, vA);

  // a new version whose files do not match must never be used
  const broken = `${tmp}-broken`; cpSync(B, broken, { recursive: true }); s.dir = broken; s.hurt = (f) => (/^assets\/index-.*\.js$/.test(f) ? 'corrupt' : undefined); await p.eval('window.mark = 1; location.hash = "#/settings"'); await p.click('ตรวจหารุ่นใหม่'); await p.see('ดาวน์โหลดรุ่นใหม่ไม่ครบ', 30000); s.hurt = null;
  ok('a damaged new version is refused and the old one stays', (await ver(p)).version === vA && (await p.eval('window.mark')) === 1);
  const r = await open(b, s.url); await r.see('ห้องแล็บ'); ok('the old version still starts afterwards', (await ver(r)).version === vA); await r.close();

  // the good one, while an experiment is open with something not saved yet
  s.dir = B; await p.eval(`location.hash = "#/lab/${id}"`); await inLab(p); await p.eval('navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => 1)'); await p.see(`รุ่น ${vB}พร้อมแล้ว`, 30000); await p.eval('window.typing = setInterval(() => lab.store.getState().patch((q) => { q.notes = "n" + Date.now(); }), 150)'); await sleep(2500);
  ok('nothing reloads by itself while an experiment runs', (await p.eval('window.mark')) === 1 && (await ver(p)).version === vA); await p.eval('clearInterval(window.typing); lab.store.getState().patch((q) => { q.notes = "เขียนก่อนอัปเดต"; }); lab.store.getState().edit((b) => { b.trainer.power = true; })');
  const w = await open(b, s.url); await w.see('ห้องแล็บ'); // a second window left on the old version
  await p.click('อัปเดต'); await p.click('บันทึกแล้วอัปเดต', 'dialog button'); await p.until('!window.mark && !!document.querySelector(".dock") && !!window.lab?.sim?.frame', 45000, 'the same project after the update');
  ok('the update is applied when asked', (await ver(p)).version === vB, vB); ok('the same project is open again', (await p.eval('lab.store.getState().project.id')) === id); ok('work not saved yet survived', (await p.eval('lab.store.getState().project.notes')) === 'เขียนก่อนอัปเดต' && (await p.eval('lab.store.getState().project.bench.trainer.power')) === true);
  await w.see('อีกหน้าต่าง'); ok('the other window is told and not reloaded', await w.eval('document.body.innerText.includes("บันทึกแล้วเปิดใหม่")')); await w.eval('location.hash = "#/projects"'); await w.until('document.querySelectorAll(".proj").length > 0'); ok('the other window keeps working on its old files', true); await w.close();
  const keep = (await caches(p)).filter((k) => k.includes('core-')); ok('the version before is kept', keep.length === 2, keep.join());

  // and back again
  await p.eval('location.hash = "#/settings"'); await p.click(`ใช้รุ่น ${vA}`); await p.click(`ใช้รุ่น ${vA}`, 'dialog button'); await p.see(`กลับมาใช้รุ่น ${vA}`, 30000); await p.see(`รุ่นที่ใช้อยู่ ${vA}`); ok('going back works', true); ok('projects are untouched by going back', (await projects(p)).find((x) => x.id === id).notes === 'เขียนก่อนอัปเดต');
  await p.click(`ใช้รุ่น ${vB}`); await p.click(`ใช้รุ่น ${vB}`, 'dialog button'); await p.see(`รุ่นที่ใช้อยู่ ${vB}`, 30000); ok('and forward again without a download', true);

  // a new version of the lab alone
  const L = `${tmp}-lab`, V = after(B), n = nextLab(B, L); s.dir = L; await p.eval('location.hash = "#/home"'); s.hits.length = 0; await p.goto(`${s.url}?2#/home`); await p.see(`มีรุ่น ${V}`); ok('a new lab version is offered', true);
  s.hits.length = 0; s.hurt = (f) => (f.endsWith(n.changed) ? 'cut' : undefined); await p.click('อัปเดตแล็บ'); await p.until('!!document.querySelector(".below.bad")', 30000); ok('a lab update that breaks leaves the installed version usable', await p.eval('[...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "เข้าห้องแล็บ")'));
  s.hurt = null; s.hits.length = 0; await p.click('อัปเดตแล็บ'); await p.until(`!document.body.innerText.includes("มีรุ่น ${V}") && document.body.innerText.includes("${V}")`, 30000); const got = s.hits.filter((h) => /^labs\/electronics\//.test(h) && !h.endsWith('cover.webp')); ok('only the changed file is downloaded', got.length === 1 && got[0].endsWith(n.changed), got.join());
  await p.click('เข้าห้องแล็บ'); await inLab(p); ok('the new lab version runs', (await p.eval('getComputedStyle(document.documentElement).getPropertyValue("--lab-test-mark").trim()')) === '7'); await p.eval(`location.hash = "#/lab/${id}"`); await p.until(`window.lab?.store.getState().project.id === "${id}"`, 30000); ok('a project from the old lab version opens in the new one', (await p.eval('lab.store.getState().project.notes')) === 'เขียนก่อนอัปเดต');
  ok('no old lab files are left mixed in', (await caches(p)).filter((k) => k.includes('lab-')).length === 1, (await caches(p)).filter((k) => k.includes('lab-')).join());

  // a lab that needs a newer shell is not offered as an update, it is explained
  nextLab(B, `${tmp}-far`, '2.0.0', { core: '>=9.0.0 <10.0.0' }); s.dir = `${tmp}-far`; await p.goto(`${s.url}?3#/home`); await p.see('ต้องใช้ LABVERSE รุ่นใหม่กว่านี้'); ok('a lab for a newer app is explained, not installed', true); await p.click('เข้าห้องแล็บ'); await inLab(p); ok('and the installed one still opens', true);
  ok('no errors in the page', !p.log.length, p.log.join(' | ').slice(0, 400));
}, () => [() => b.close(), () => s.stop(), () => { for (const x of ['broken', 'lab', 'far']) rmSync(`${tmp}-${x}`, { recursive: true, force: true }); }]);
