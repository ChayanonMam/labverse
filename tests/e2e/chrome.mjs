// Drives an installed Chrome or Edge over its own debugging protocol, with a profile that exists only for the test.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PATHS = { chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'], edge: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/microsoft-edge'] };

export async function launch({ which = 'chrome', headless = true, args = [], profile, pipe = false } = {}) {
  const exe = process.env.LV_BROWSER ?? PATHS[which].find(existsSync); if (!exe) throw new Error(`${which} is not installed`); const dir = profile ?? mkdtempSync(join(tmpdir(), 'labverse-e2e-'));
  const start = (extra = []) => spawn(exe, [`--user-data-dir=${dir}`, pipe ? '--remote-debugging-pipe' : '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--mute-audio', '--window-size=1280,800', ...(headless ? ['--headless=new'] : []), ...args, ...extra, 'about:blank'], { stdio: pipe ? ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] : 'ignore' });
  let proc = start(); const port = async () => { const f = join(dir, 'DevToolsActivePort'); for (let i = 0; i < 200; i++) { if (existsSync(f)) { const [p, w] = readFileSync(f, 'utf8').split('\n'); if (w) return `ws://127.0.0.1:${p}${w}`; } await sleep(100); } throw new Error('browser did not start'); };
  const b = await connect(pipe ? piped(proc) : await port()); b.dir = dir; b.exe = exe;
  const end = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore' }); else proc.kill('SIGKILL'); };
  b.close = async (keep = false) => { await Promise.race([b.send('Browser.close').catch(() => {}), sleep(4000)]); await sleep(600); if (proc.exitCode === null) end(); if (!keep) for (let i = 0; i < 10; i++) try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(400); } };
  return b;
}
/** the same talk over the browser's own pipe: only there does it offer to install apps */
function piped(proc) { const ws = { send: (s) => proc.stdio[3].write(s + '\0') }; let buf = Buffer.alloc(0); proc.stdio[4].on('data', (d) => { buf = Buffer.concat([buf, d]); for (let i; (i = buf.indexOf(0)) >= 0; buf = buf.subarray(i + 1)) ws.onmessage?.({ data: buf.subarray(0, i).toString('utf8') }); }); proc.stdio[4].on('close', () => ws.onclose?.()); proc.stdio[3].on('error', () => {}); return ws; }
async function connect(to) {
  const ws = typeof to === 'string' ? new WebSocket(to) : to; if (typeof to === 'string') await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('cannot reach the browser')); }); let id = 0; const wait = new Map(), subs = new Set();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = wait.get(m.id); wait.delete(m.id); if (m.error) p?.no(new Error(m.error.message)); else p?.ok(m.result); } else for (const f of subs) f(m); }; ws.onclose = () => { for (const p of wait.values()) p.no(new Error('browser closed')); wait.clear(); };
  const b = { send: (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++id; wait.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), on: (f) => { subs.add(f); return () => subs.delete(f); } };
  b.attach = async (targetId) => page(b, targetId, (await b.send('Target.attachToTarget', { targetId, flatten: true })).sessionId);
  b.page = async (url = 'about:blank') => { const { targetId } = await b.send('Target.createTarget', { url }); return b.attach(targetId); }; b.targets = async () => (await b.send('Target.getTargets')).targetInfos; return b;
}
async function page(b, targetId, sid) {
  const s = (m, p) => b.send(m, p, sid), log = [], p = { targetId, log, send: s }; b.on((m) => { if (m.sessionId !== sid) return; if (m.method === 'Runtime.exceptionThrown') log.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') log.push('error ' + m.params.args.map((a) => a.value ?? a.description).join(' ')); if (m.method === 'Page.javascriptDialogOpening') { p.dialogs.push(m.params.type); void s('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); } }); p.dialogs = []; p.on = (method, f) => b.on((m) => { if (m.sessionId === sid && m.method === method) f(m.params); });
  await s('Page.enable'); await s('Runtime.enable');
  p.eval = async (e) => { const r = await s('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  p.goto = async (u) => { await s('Page.navigate', { url: u }); };
  /** wait until an expression is true in the page; a reload in between is fine */
  p.until = async (e, ms = 20000, what = e) => { const t = Date.now(); let last; while (Date.now() - t < ms) { try { last = await p.eval(e); if (last) return last; } catch (x) { last = x.message; } await sleep(100); } throw new Error(`waited ${ms} ms for ${what}; last: ${last}; text: ${await p.eval('document.body?.innerText.slice(0,300)').catch(() => '')}`); };
  // found and pressed in one go: a button may be replaced between two calls
  p.click = (text, sel = 'button', ms = 15000) => p.until(`(() => { const t = ${JSON.stringify(text)}, b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => !b.disabled && b.getClientRects().length && (b.innerText.trim() === t || b.title === t || b.getAttribute('aria-label') === t)); if (b) b.click(); return !!b; })()`, ms, `button ${text}`);
  p.see = (t, ms) => p.until(`document.body.innerText.includes(${JSON.stringify(t)})`, ms, `text "${t}"`); p.shot = async (f) => { const r = await s('Page.captureScreenshot', { format: 'png' }); writeFileSync(f, Buffer.from(r.data, 'base64')); };
  p.size = (width, height, mobile = false, deviceScaleFactor = 1) => s('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor, screenOrientation: { type: width > height ? 'landscapePrimary' : 'portraitPrimary', angle: width > height && mobile ? 90 : 0 } });
  p.touch = async (on = true) => { await s('Emulation.setTouchEmulationEnabled', { enabled: on, maxTouchPoints: 5 }); await s('Emulation.setEmitTouchEventsForMouse', { enabled: false }); }; p.close = () => b.send('Target.closeTarget', { targetId }); return p;
}
