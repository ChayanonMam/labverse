// Frame rate of the real page on this computer: a busy bench, the camera moving all the time so every frame is drawn.
// Numbers are for the machine it runs on. A phone-sized window here is not a phone.
import { launch, sleep } from './chrome.mjs';
import { inLab, open } from './kit.mjs';
import { host } from './server.mjs';
import { cpus } from 'node:os';
const s = await host(process.argv[2] ?? 'dist'), b = await launch({ headless: !process.argv.includes('--window') });
const busy = () => { const f = () => cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y); return [a[0] + t, a[1] + c.times.idle]; }, [0, 0]), a = f(); return () => { const z = f(); return Math.round(100 * (1 - (z[1] - a[1]) / (z[0] - a[0]))); }; };
try {
  const p = await open(b, s.url); await p.click('ดาวน์โหลดและเข้าแล็บ'); await inLab(p); await p.click('เริ่มทดลอง').catch(() => {});
  await p.eval(`(() => { const s = lab.store.getState(); s.edit((b) => { b.trainer.power = b.scope.power = b.gen.power = true; for (let i = 0; i < 8; i++) { b.parts.push({ id: 'r' + i, type: 'resistor', value: 1000, tol: 1, pins: ['t1.' + (5 + i * 5) + '.a', 't1.' + (10 + i * 5) + '.b'] }); b.cables.push({ id: 'w' + i, kind: 'jumper', color: '#c02a2a', ends: [{ at: i ? 't1.' + (5 + i * 5) + '.c' : 'm.p5' }, { at: i === 7 ? 'm.gnd1' : 't2.' + (5 + i * 5) + '.c' }] }); } }); s.look('bench'); })()`); await sleep(1500); const id = await p.eval('lab.store.getState().project.id'); await p.eval('lab.ses.save()');
  console.log(await p.eval(`(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); })()`), '\nview | preset | drawn px | fps | ms median | ms p95 | CPU | solver frames/s');
  for (const [name, w, h, m] of [['desktop 1440x900', 1440, 900, false], ['phone size 390x844 @2', 390, 844, true]]) { await p.size(w, h, m, m ? 2 : 1); await sleep(700);
    for (const q of ['low', 'medium', 'high', 'ultra']) {
      await p.eval('window.lab = null; location.hash = "#/settings"'); await p.click({ low: 'ต่ำ', medium: 'กลาง', high: 'สูง', ultra: 'สูงสุด' }[q]); await p.eval(`location.hash = "#/lab/${id}"`); await inLab(p); await p.eval('lab.store.setState((s) => ({ settings: { ...s.settings, autoRes: false } }))'); await sleep(2500); const cpu = busy();
      const r = await p.eval(`new Promise((ok) => { const w = lab.world, t = [], y0 = w.rig.goal.yaw; let n = 0, last = 0, f = 0; const off = lab.sim.on((m) => { if (m.t === 'frame') f++; }), t0 = performance.now(); const go = (now) => { if (last) t.push(now - last); last = now; w.rig.goal.yaw = y0 + 0.25 * Math.sin((now - t0) / 700); w.need = 5; if (now - t0 < 4000) requestAnimationFrame(go); else { w.rig.goal.yaw = y0; off(); t.sort((a, b) => a - b); const c = w.el; ok({ px: c.width + 'x' + c.height, fps: +(1000 * t.length / t.reduce((a, b) => a + b, 0)).toFixed(1), med: +t[t.length >> 1].toFixed(1), p95: +t[Math.floor(t.length * 0.95)].toFixed(1), sim: +(f / 4).toFixed(0), ...w.stats }); } }; requestAnimationFrame(go); })`);
      console.log(`${name} | ${q} | ${r.px} | ${r.fps} | ${r.med} | ${r.p95} | ${cpu()} % | ${r.sim} | ${r.calls} calls ${r.triangles} tri`);
    } }
  if (p.log.length) console.log(p.log.join('\n').slice(0, 800));
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; } finally { await b.close(); await s.stop(); }
