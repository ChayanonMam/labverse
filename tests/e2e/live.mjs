// The site as it is online: first visit, lab download, solver, and then the same browser with every address blocked.
//   node tests/e2e/live.mjs https://<user>.github.io/labverse/
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from './chrome.mjs';
import { inLab, ok, open, projects, test } from './kit.mjs';
const url = process.argv[2]; if (!url) throw new Error('address missing');
const profile = mkdtempSync(join(tmpdir(), 'labverse-e2e-')), own = new URL(url).origin; let b = await launch({ profile });
const divider = async (p) => {
  await p.eval(`(() => { const s = lab.store.getState(); s.edit((b) => { for (const x of Object.values(b.place ?? {})) delete x.away; b.trainer.power = true; const R = (id, a, c) => ({ id, type: 'resistor', value: 1000, tol: 1, pins: [a, c] }), W = (id, a, c) => ({ id, kind: 'jumper', color: '#c02a2a', ends: [{ at: a }, { at: c }] }); b.parts = [R('r1', 't1.5.a', 't1.10.a'), R('r2', 't1.10.b', 't1.15.b')]; b.cables = [W('w1', 'm.p5', 't1.5.c'), W('w2', 'm.gnd1', 't1.15.c')]; }); })()`);
  await p.until('Math.abs(Math.abs(lab.sim.frame?.stats?.r2?.mean ?? 0) - 2.5) < 0.05', 20000, 'the divider'); return p.eval('lab.sim.frame.stats.r2.mean');
};
await test(async () => {
  const p = await open(b, 'about:blank'), hosts = new Set(); await p.send('Network.enable'); p.on('Network.requestWillBeSent', (e) => { if (/^http/.test(e.request.url)) hosts.add(new URL(e.request.url).origin); });
  await p.goto(url); await p.see('ห้องแล็บ', 40000); ok('the site opens over HTTPS', await p.eval('isSecureContext && location.protocol === "https:"')); await p.until('!!navigator.serviceWorker.controller', 60000); ok('offline support is installed', true);
  await p.send('Page.enable'); const e = (await p.send('Page.getInstallabilityErrors')).installabilityErrors; ok('the browser finds it installable', e.length === 0, JSON.stringify(e));
  const t = Date.now(); await p.click('ดาวน์โหลดและเข้าแล็บ', 'button', 40000); await inLab(p, 120000); ok('the lab downloads and opens', true, `${((Date.now() - t) / 1000).toFixed(1)} s`); ok('ngspice gives the known answer', true, `${await divider(p)} V`);
  await p.eval('lab.store.getState().patch((q) => { q.notes = "จากเว็บจริง"; }); lab.ses.save()'); await sleep(1500); const id = await p.eval('lab.store.getState().project.id');
  await p.eval('location.hash = "#/settings"'); await p.click('ตรวจหารุ่นใหม่'); await sleep(4000); ok('looking for a new version reports no failure', !(await p.eval('/ไม่ครบ|ไม่สำเร็จ|เชื่อมต่อไม่ได้/.test(document.body.innerText)')));
  ok('nothing is asked of any other site', [...hosts].every((h) => h === own), [...hosts].join()); ok('no errors while online', !p.log.length, p.log.join(' | ').slice(0, 300));
  await b.close(true); await sleep(800); rmSync(join(profile, 'DevToolsActivePort'), { force: true }); /* the old address must not be read again */ b = await launch({ profile, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  const x = await open(b, 'https://github.com/'); await sleep(1500); ok('the network is really gone', !(await x.eval('location.href')).startsWith('https://github.com')); await x.close();
  const q = await open(b, url); await q.see('ห้องแล็บ', 30000); ok('the app starts after a restart with no network', true); await q.click('เข้าห้องแล็บ'); await inLab(q); ok('ngspice runs with no network', true, `${await divider(q)} V`);
  ok('the project is still there', (await projects(q)).some((r) => r.id === id && r.notes === 'จากเว็บจริง')); ok('no errors while offline', !q.log.length, q.log.join(' | ').slice(0, 300)); await q.shot('.toolchain/shots/live.png');
}, () => [() => b.close(), async () => { await sleep(1000); rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }]);
