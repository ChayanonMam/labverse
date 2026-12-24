// What the browser tests share: checks that are counted, a "next" lab made from the built one, and common steps.
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const sha = (d) => createHash('sha256').update(d).digest('hex');
const t0 = Date.now(); let good = 0; const bad = [];
export function ok(name, cond, detail = '') { if (cond) good++; else bad.push(name); console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s ${cond ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  [${detail}]` : ''}`); return cond; }
export function finish() { console.log(`${good} passed, ${bad.length} failed${bad.length ? ': ' + bad.join('; ') : ''}`); process.exitCode = bad.length ? 1 : 0; }
/** run a test body, close everything whatever happens */
export async function test(body, close) { try { await body(); } catch (e) { ok('ran to the end', false, e.message); } finally { for (const c of close()) await Promise.resolve(c?.()).catch(() => {}); finish(); } }

/** the version after the one that was built */
export const after = (dir) => { const [a, b] = JSON.parse(readFileSync(join(dir, 'labs/index.json'), 'utf8')).labs[0].version.split('.'); return `${a}.${+b + 1}.0`; };
/** a copy of a built site in which the lab has a new version and exactly one changed file */
export function nextLab(from, to, version = after(from), edit = {}) {
  rmSync(to, { recursive: true, force: true }); cpSync(from, to, { recursive: true }); const idx = JSON.parse(readFileSync(join(to, 'labs/index.json'), 'utf8')), l = idx.labs[0], dir = join(to, 'labs', l.id);
  renameSync(join(dir, l.version), join(dir, version)); const mf = join(dir, version, 'manifest.json'), m = JSON.parse(readFileSync(mf, 'utf8')); m.version = version; Object.assign(m, edit);
  const css = m.files.find((f) => f.path === m.styles[0]), p = join(dir, version, css.path), d = Buffer.concat([readFileSync(p), Buffer.from('\n:root{--lab-test-mark:7}\n')]); writeFileSync(p, d); css.size = d.length; css.sha256 = sha(d); m.size = m.files.reduce((s, f) => s + f.size, 0);
  const text = JSON.stringify(m, null, 1); writeFileSync(mf, text); const { files: _, ...line } = m; idx.labs = [{ ...line, manifest: `${l.id}/${version}/manifest.json`, sha256: sha(text) }]; writeFileSync(join(to, 'labs/index.json'), JSON.stringify(idx)); return { id: l.id, changed: css.path };
}
export const TESTING = 'globalThis.__LABVERSE_TEST__ = 1';
export async function open(b, url) { const p = await b.page('about:blank'); await p.send('Page.addScriptToEvaluateOnNewDocument', { source: TESTING }); await p.goto(url); return p; }
/** the lab is on screen and its solver has produced a frame. LV_Q=ต่ำ or กลาง picks that picture quality the first time, as a user would in the settings: the two lower ones build other connector models. */
export const inLab = async (p, ms = 45000) => {
  const up = () => p.until('!!document.querySelector(".dock") && !!window.lab?.sim?.frame', ms, 'the lab with a solver frame'); await up(); if (!process.env.LV_Q || p.chosen) return; p.chosen = true;
  const id = await p.eval('lab.ses.save().then(() => lab.store.getState().project.id)'); await p.eval('window.lab = null; location.hash = "#/settings"'); await p.click(process.env.LV_Q); await p.eval(`location.hash = "#/lab/${id}"`); await up(); console.log('picture quality', await p.eval('lab.world.quality'));
};
/** a free bench starts empty: take every instrument out of the cupboard and close the greeting */
export const setUp = async (p) => { await p.click('วางครบทุกเครื่อง'); await p.click('เริ่มทดลอง', 'button', 6000).catch(() => {}); };
export const projects = (p) => p.eval(`new Promise((ok, no) => { const r = indexedDB.open('labverse'); r.onerror = () => no(r.error); r.onsuccess = () => { const d = r.result, q = d.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { d.close(); ok(q.result); }; }; })`);
export const caches = (p) => p.eval('caches.keys()');
/** a voltage divider built through the same store the interface uses; resolves with the voltage the solver gives across the lower resistor */
export const divider = (p) => p.eval(`(async () => { const s = lab.store.getState(); s.edit((b) => { b.trainer.power = true; b.sim.running = true; b.parts = []; b.cables = []; }); return s.project.id; })()`);

/** hand a file to the next file chooser */
export const choose = async (p, file, press) => { await p.send('Page.setInterceptFileChooserDialog', { enabled: true }); const got = new Promise((done, no) => { const off = p.on('Page.fileChooserOpened', (e) => { off(); done(e); }); setTimeout(() => no(new Error('no file chooser')), 8000).unref(); }); await press(); const e = await got; await p.send('DOM.setFileInputFiles', { files: [file], backendNodeId: e.backendNodeId }); };
