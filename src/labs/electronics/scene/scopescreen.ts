// What the oscilloscope shows. Drawn from the acquisition result only; layout is our own, not the maker's.
import type { Bench, ScopeState } from '../core/types';
import type { Frame } from '../engine/protocol';
import { HOLDOFF, type Meas, ROLL_FROM, SDIV, type Trace, VDIV, measKeys, vdivs } from '../engine/scope';
import { fmt } from '../core/parts';
import { clamp, stepIn } from './device';
import { ops } from '../state/ops';

export const SW = 800, SH = 480;
export const CH_COL = ['#ffe14a', '#45e3e9', '#ff7ad9', '#7aa8ff'], MATH_COL = '#ff9a4a';
const X0 = 16, Y0 = 32, DX = 48, DY = 49, GW = 768, GH = VDIV * DY;
const F = '"IBM Plex Mono"';
export const MNAME: Record<string, string> = { freq: 'Freq', period: 'Period', vpp: 'Vpp', max: 'Max', min: 'Min', mean: 'Mean', rms: 'RMS', duty: '+Duty', rise: 'Rise', fall: 'Fall', phase: 'Phase' };
export const MUNIT: Record<string, string> = { freq: 'Hz', period: 's', vpp: 'V', max: 'V', min: 'V', mean: 'V', rms: 'V', duty: '%', rise: 's', fall: 's', phase: '°' };
export const measText = (k: string, m: Meas | null | undefined) => { const v = m?.[k as keyof Meas] as number | undefined; return v === undefined || !Number.isFinite(v) ? '----' : k === 'duty' || k === 'phase' ? `${v.toFixed(1)} ${MUNIT[k]}` : fmt(v, MUNIT[k], 4); };

interface Item { l: string; v?: string; go?: () => void }
interface Menu { title: string; items: Item[]; v0?: string; turn?: (n: number) => void; push?: () => void }
const cyc = <T,>(a: readonly T[], v: T, n = 1) => a[(a.indexOf(v) + n + a.length) % a.length];

/** soft-key menu for the present state; `last` is the newest acquisition, needed by "set to 50 %" */
export function menuOf(b: Bench, last: Frame | null): Menu {
  const s = b.scope, c = s.ch[s.sel], n = s.sel + 1, probe = (p: 1 | 10 | 100) => { c.vdiv = +((c.vdiv / c.probe) * p).toPrecision(3); if (s.trig.src === s.sel) s.trig.level = +((s.trig.level / c.probe) * p).toPrecision(4); c.probe = p; };
  const half = () => centre(s, last);
  switch (s.menu) {
    case 'ch': return { title: `CH${n}`, v0: 'V/div', turn: (k) => setV(s, s.sel, k), items: [
      { l: 'Coupling', v: c.coupling, go: () => { c.coupling = cyc(['DC', 'AC', 'GND'] as const, c.coupling); } }, { l: 'BW Limit', v: c.bw20 ? '20 MHz' : 'Full', go: () => { c.bw20 = !c.bw20; } },
      { l: 'Probe', v: `${c.probe}X`, go: () => probe(cyc([1, 10, 100] as const, c.probe)) }, { l: 'Invert', v: c.invert ? 'On' : 'Off', go: () => { c.invert = !c.invert; } }, { l: 'V/div', v: c.fine ? 'Fine' : 'Coarse', go: () => { c.fine = !c.fine; if (!c.fine) c.vdiv = stepIn(vdivs(c.probe), c.vdiv, 0); } },
      { l: 'Position', v: 'Zero', go: () => { c.pos = 0; } }, { l: 'Trigger on', v: `CH${n}`, go: () => { s.trig.src = s.sel; } }, { l: `CH${n}`, v: 'Off', go: () => { c.on = false; } }] };
    case 'math': { const m = s.math; return { title: 'MATH', v0: 'Scale', turn: (k) => { m.vdiv = stepIn(vdivs(10), m.vdiv, -k); }, items: [
      { l: 'Math', v: m.on ? 'On' : 'Off', go: () => { m.on = !m.on; } }, { l: 'Operator', v: m.op, go: () => { m.op = cyc(['+', '-', '×'] as const, m.op); } }, { l: 'Source A', v: `CH${m.a + 1}`, go: () => { m.a = (m.a + 1) % 4; } }, { l: 'Source B', v: `CH${m.b + 1}`, go: () => { m.b = (m.b + 1) % 4; } }, { l: 'Scale', v: `${fmt(m.vdiv, m.op === '×' ? 'V²' : 'V')}` }] }; }
    case 'trig': { const t = s.trig; return { title: 'TRIGGER', v0: 'Level', turn: (k) => setLevel(s, k, 0.02), items: [
      { l: 'Source', v: `CH${t.src + 1}`, go: () => { t.src = (t.src + 1) % 4; } }, { l: 'Slope', v: { rise: 'Rising', fall: 'Falling', both: 'Rise+Fall' }[t.slope], go: () => { t.slope = cyc(['rise', 'fall', 'both'] as const, t.slope); } }, { l: 'Mode', v: t.mode === 'auto' ? 'Auto' : 'Normal', go: () => { t.mode = t.mode === 'auto' ? 'normal' : 'auto'; } }, { l: 'Level', v: 'Set 50 %', go: half }, { l: 'Holdoff', v: fmt(t.holdoff, 's'), go: () => { s.menu = 'hold'; s.page = 0; } }, { l: 'Type', v: 'Edge' }] }; }
    case 'hold': { const t = s.trig; return { title: 'HOLDOFF', v0: 'Holdoff', turn: (k) => { t.holdoff = stepIn(HOLDS, t.holdoff, k); }, push: () => { t.holdoff = HOLDOFF.min; }, items: [{ l: 'Holdoff', v: fmt(t.holdoff, 's') }, { l: 'Holdoff', v: 'Minimum', go: () => { t.holdoff = HOLDOFF.min; } }, { l: 'Back', v: 'Trigger', go: () => { s.menu = 'trig'; } }] }; }
    case 'meas': { const k = measKeys[s.mq], id = `${k}:${s.sel}`, has = s.meas.includes(id); return { title: 'MEASURE', v0: 'Type', turn: (d) => { s.mq = (s.mq + d + measKeys.length * 9) % measKeys.length; }, push: () => toggle(s, id), items: [
      { l: 'Source', v: `CH${n}`, go: () => { s.sel = (s.sel + 1) % 4; } }, { l: 'Type', v: MNAME[k], go: () => { s.mq = (s.mq + 1) % measKeys.length; } }, { l: has ? 'Remove' : 'Add', v: `${MNAME[k]} CH${n}`, go: () => toggle(s, id) }, { l: 'Common 6', v: `CH${n}`, go: () => { s.meas = ['freq', 'period', 'vpp', 'mean', 'rms', 'duty'].map((x) => `${x}:${s.sel}`); } }, { l: 'Clear', v: 'All', go: () => { s.meas = []; } }] }; }
    case 'cursor': { const q = s.cursor; return { title: 'CURSORS', v0: q.active ? 'Move B' : 'Move A', turn: (d) => { const lim = q.mode === 'volt' ? 4 : 8, k = q.active ? 'b' : 'a'; q[k] = clamp(+(q[k] + d * (q.mode === 'volt' ? -0.04 : 0.05) * (q.mode === 'volt' ? -1 : 1)).toFixed(2), -lim, lim); }, push: () => { q.active = q.active ? 0 : 1; }, items: [
      { l: 'Mode', v: { off: 'Off', time: 'Time', volt: 'Voltage' }[q.mode], go: () => { q.mode = cyc(['off', 'time', 'volt'] as const, q.mode); const l = q.mode === 'volt' ? 4 : 8; q.a = clamp(q.a, -l, l); q.b = clamp(q.b, -l, l); } }, { l: 'Source', v: `CH${q.src + 1}`, go: () => { q.src = (q.src + 1) % 4; } }, { l: 'Select', v: q.active ? 'B' : 'A', go: () => { q.active = q.active ? 0 : 1; } }] }; }
    case 'display': return { title: 'DISPLAY', v0: 'Zoom', turn: (k) => { s.zoom = stepIn(ZOOMS, s.zoom, k); }, push: () => { s.zoom = 1; }, items: [
      { l: 'Acquire', v: s.acq === 'normal' ? 'Normal' : 'Average 8', go: () => { s.acq = s.acq === 'normal' ? 'average' : 'normal'; } }, { l: 'Disp mode', v: s.sdiv < ROLL_FROM * 0.999 ? 'YT' : s.roll ? 'Roll' : 'YT', go: s.sdiv < ROLL_FROM * 0.999 ? undefined : () => { s.roll = !s.roll; } }, { l: 'Zoom window', v: s.zoom > 1 ? `×${s.zoom}` : 'Off', go: () => { s.zoom = cyc(ZOOMS, s.zoom); } }] };
    case 'save': return { title: 'SAVE', items: [{ l: 'Save screen', v: 'to notebook', go: () => ops.shot() }, { l: 'Save values', v: 'to table', go: () => ops.record() }, { l: 'Recall', v: 'Default', go: () => { s.menu = 'default'; } }] };
    case 'utility': return { title: 'UTILITY', items: [] };
    default: return { title: 'HELP', items: [] };
  }
}
const ZOOMS = [1, 2, 5, 10, 20, 50, 100];
const toggle = (s: ScopeState, id: string) => { s.meas = s.meas.includes(id) ? s.meas.filter((x) => x !== id) : [...s.meas, id].slice(-10); };
export function setV(s: ScopeState, i: number, n: number, fine = false) {
  const c = s.ch[i]; if (!(c.fine || fine)) { c.vdiv = stepIn(vdivs(c.probe), c.vdiv, -n); return; }
  const base = vdivs(c.probe).filter((v) => v <= c.vdiv * 1.0001).pop() ?? c.vdiv; c.vdiv = clamp(+(c.vdiv - n * base * 0.02).toPrecision(3), 5e-4 * c.probe, 10 * c.probe);
}
export function setLevel(s: ScopeState, n: number, step = 0.1) { const c = s.ch[s.trig.src]; s.trig.level = +clamp(s.trig.level + n * step * c.vdiv, (-4 - c.pos) * c.vdiv, (4 - c.pos) * c.vdiv).toPrecision(4); }
/** Set 50 %: the middle of what the trigger source did lately, whether or not the channel is shown. False when nothing is plugged in. */
export function centre(s: ScopeState, last: Frame | null) { const m = last?.scope?.src; if (!m) return false; s.trig.level = +((m.max + m.min) / 2).toPrecision(4); return true; }
const HOLDS = steps12(HOLDOFF.min, HOLDOFF.max);
function steps12(lo: number, hi: number) { const o = [lo]; for (let e = Math.floor(Math.log10(lo)); e <= 1; e++) for (const m of [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2]) { const v = +(m * 10 ** e).toPrecision(2); if (v > lo && v <= hi) o.push(v); } return o; }
export const setTime = (s: ScopeState, n: number) => { const x = s.sdiv; s.sdiv = stepIn(SDIV, s.sdiv, -n); s.hpos *= s.sdiv / x; };

export function drawScope(g: CanvasRenderingContext2D, b: Bench, f: Frame | null, boot: number) {
  const s = b.scope, sc = f?.scope ?? null;
  const T = (t: string, x: number, y: number, col = '#dfe5e8', px = 15, al: CanvasTextAlign = 'left', wt = 500) => { g.font = `${wt} ${px}px ${F}, "IBM Plex Sans Thai"`; g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); };
  g.fillStyle = '#000'; g.fillRect(0, 0, SW, SH);
  if (!s.power) return;
  if (boot > 0) { T('DSO4104B', SW / 2, 200, '#f2f4f5', 46, 'center', 500); T('4 CH  100 MHz  1 GSa/s', SW / 2, 250, '#8fa0a8', 18, 'center'); g.fillStyle = '#26323a'; g.fillRect(300, 300, 200, 4); g.fillStyle = '#56d6e7'; g.fillRect(300, 300, 200 * clamp(1 - boot, 0, 1), 4); return; }
  // graticule
  g.lineWidth = 1; g.strokeStyle = '#262c30'; g.beginPath();
  for (let i = 0; i <= 16; i++) { g.moveTo(X0 + i * DX + 0.5, Y0); g.lineTo(X0 + i * DX + 0.5, Y0 + GH); } for (let i = 0; i <= 8; i++) { g.moveTo(X0, Y0 + i * DY + 0.5); g.lineTo(X0 + GW, Y0 + i * DY + 0.5); } g.stroke();
  g.strokeStyle = '#4a5358'; g.beginPath(); for (let i = 0; i <= 80; i++) { const x = X0 + (i * DX) / 5 + 0.5; g.moveTo(x, Y0 + GH / 2 - 3); g.lineTo(x, Y0 + GH / 2 + 4); } for (let i = 0; i <= 40; i++) { const y = Y0 + (i * DY) / 5 + 0.5; g.moveTo(X0 + GW / 2 - 3, y); g.lineTo(X0 + GW / 2 + 4, y); } g.stroke(); g.strokeStyle = '#59636a'; g.strokeRect(X0 + 0.5, Y0 + 0.5, GW, GH);
  // traces
  const trace = (t: Trace, col: string, cy: number, dy: number, w: number) => {
    const n = t.lo.length, k = GW / n; g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); let pen = false;
    for (let i = 0; i < n; i++) { const a = t.lo[i], h = t.hi[i]; if (a !== a) { pen = false; continue; } const x = X0 + i * k, y1 = cy - h * dy, y2 = cy - a * dy; if (!pen) { g.moveTo(x, y1); pen = true; } else g.lineTo(x, y1); if (y2 - y1 > 0.4) g.lineTo(x, y2); }
    g.stroke();
  };
  const mid = Y0 + GH / 2; g.save(); g.beginPath(); g.rect(X0, Y0, GW, GH); g.clip();
  if (sc?.zoom) {
    const h = GH * 0.24; g.fillStyle = 'rgba(86,214,231,.10)'; const w = GW / s.zoom; g.fillRect(X0 + GW / 2 - w / 2, Y0, w, h); g.fillStyle = '#4a5358'; g.fillRect(X0, Y0 + h, GW, 1);
    [3, 2, 1, 0].forEach((i) => { if (sc.tr[i]) trace(sc.tr[i]!, CH_COL[i], Y0 + h / 2, h / 8.4, 1); if (sc.zoom![i]) trace(sc.zoom![i]!, CH_COL[i], Y0 + h + (GH - h) / 2, (GH - h) / 8, 1.6); });
  } else { [3, 2, 1, 0].forEach((i) => { const t = sc?.tr[i]; if (t) trace(t, CH_COL[i], mid, DY, 1.6); }); if (sc?.math) trace(sc.math, MATH_COL, mid, DY, 1.6); }
  // cursors
  const q = s.cursor;
  if (q.mode !== 'off') {
    const at = (v: number, on: boolean) => { g.strokeStyle = on ? '#ffffff' : '#9fb0b8'; g.setLineDash(on ? [] : [5, 4]); g.lineWidth = 1.2; g.beginPath(); if (q.mode === 'time') { const x = X0 + GW / 2 + v * DX; g.moveTo(x, Y0); g.lineTo(x, Y0 + GH); } else { const y = mid - v * DY; g.moveTo(X0, y); g.lineTo(X0 + GW, y); } g.stroke(); g.setLineDash([]); };
    at(q.a, !q.active); at(q.b, !!q.active); const c = s.ch[q.src], r = cursorValues(s);
    g.fillStyle = 'rgba(10,14,16,.86)'; g.fillRect(X0 + 8, Y0 + 8, 176, 82); g.strokeStyle = '#3a454b'; g.strokeRect(X0 + 8.5, Y0 + 8.5, 176, 82); const u = q.mode === 'time' ? 's' : 'V'; void c;
    T(`A  ${fmt(r.a, u, 4)}`, X0 + 18, Y0 + 24, '#dfe5e8', 14); T(`B  ${fmt(r.b, u, 4)}`, X0 + 18, Y0 + 43, '#dfe5e8', 14); T(`Δ  ${fmt(Math.abs(r.b - r.a), u, 4)}`, X0 + 18, Y0 + 62, '#56d6e7', 14, 'left'); if (q.mode === 'time') T(`1/Δ ${r.a === r.b ? '----' : fmt(1 / Math.abs(r.b - r.a), 'Hz', 4)}`, X0 + 18, Y0 + 79, '#56d6e7', 13);
  }
  g.restore();
  // zero and trigger marks
  s.ch.forEach((c, i) => { if (!c.on || sc?.zoom) return; const y = clamp(mid - c.pos * DY, Y0 + 7, Y0 + GH - 7); g.fillStyle = CH_COL[i]; g.beginPath(); g.moveTo(0, y - 7); g.lineTo(9, y - 7); g.lineTo(16, y); g.lineTo(9, y + 7); g.lineTo(0, y + 7); g.fill(); T(`${i + 1}`, 5, y + 1, '#000', 12, 'center', 500); });
  if (sc?.trig != null && !sc.zoom) { const x = clamp(X0 + GW / 2 + sc.trig * DX, X0 + 7, X0 + GW - 7); g.fillStyle = '#56d6e7'; g.beginPath(); g.moveTo(x - 7, Y0); g.lineTo(x + 7, Y0); g.lineTo(x, Y0 + 10); g.fill(); }
  { const c = s.ch[s.trig.src], y = clamp(mid - (c.pos + s.trig.level / c.vdiv) * DY, Y0 + 7, Y0 + GH - 7); if (!sc?.zoom && s.hide) { g.fillStyle = CH_COL[s.trig.src]; g.beginPath(); g.moveTo(X0 + GW, y); g.lineTo(X0 + GW + 12, y - 7); g.lineTo(X0 + GW + 12, y + 7); g.fill(); } }
  // status bar
  const st = f?.error ? 'NO DATA' : (sc?.status ?? 'Auto'), stc = { "Trig'd": '#5fe08a', Auto: '#f6be68', Ready: '#f6be68', Armed: '#f6be68', Stop: '#ff6b5e', Roll: '#5fe08a', 'NO DATA': '#ff6b5e' }[st];
  g.strokeStyle = '#59636a'; g.strokeRect(16.5, 4.5, 74, 22); T(st, 53, 16, stc, 14, 'center', 500);
  T('H', 104, 16, '#8fa0a8', 15); T(`${fmt(s.sdiv, 's')}`, 120, 16, '#f2f4f5', 15); T(`${fmt(sc?.rate ?? 0, 'Sa/s')}`, 214, 16, '#9fb0b8', 13);
  g.strokeStyle = '#59636a'; g.strokeRect(330.5, 7.5, 160, 16); g.strokeStyle = '#8d8248'; g.beginPath(); for (let i = 0; i < 158; i++) g[i ? 'lineTo' : 'moveTo'](331 + i, 15.5 + 4 * Math.sin(i / 3)); g.stroke(); { const w = clamp(160 / 4, 6, 160), x = 330 + 80 - w / 2 + clamp((s.hpos / s.sdiv) * 2.5, -60, 60); g.strokeStyle = '#f2f4f5'; g.strokeRect(x + 0.5, 4.5, w, 22); }
  T('D', 506, 16, '#8fa0a8', 15); T(fmt(s.hpos, 's', 4), 522, 16, '#f2f4f5', 15); T('T', 640, 16, '#8fa0a8', 15); T(`${{ rise: '↑', fall: '↓', both: '↕' }[s.trig.slope]}${fmt(s.trig.level, 'V')}`, 656, 16, CH_COL[s.trig.src], 15);
  // measurements
  const ms = s.meas.slice(0, 10); if (ms.length) { const rows = ms.length > 5 ? 2 : 1, y0 = Y0 + GH - rows * 21 - 2; g.fillStyle = 'rgba(8,11,13,.78)'; g.fillRect(X0 + 1, y0 - 2, GW - 2, rows * 21 + 3); ms.forEach((id, i) => { const [k, c] = id.split(':'); T(`${MNAME[k]} ${measText(k, sc?.meas[+c])}`, X0 + 8 + (i % 5) * 131, y0 + 9 + Math.floor(i / 5) * 21, CH_COL[+c], 12.5); }); }
  // channel tiles
  s.ch.forEach((c, i) => { const x = 8 + i * 126, y = 432; g.fillStyle = c.on ? '#12181b' : '#0b0e10'; g.fillRect(x, y, 120, 44); g.strokeStyle = c.on ? CH_COL[i] : '#333b40'; g.lineWidth = i === s.sel ? 2 : 1; g.strokeRect(x + 0.5, y + 0.5, 120, 44); g.fillStyle = c.on ? CH_COL[i] : '#333b40'; g.fillRect(x, y, 22, 45); T(`${i + 1}`, x + 11, y + 23, '#000', 17, 'center', 500); const col = c.on ? '#dfe5e8' : '#59636a'; T(`${c.coupling}${c.bw20 ? ' BW' : ''}${c.invert ? ' INV' : ''} ${c.probe}X`, x + 30, y + 13, col, 12); T(fmt(c.vdiv, 'V'), x + 30, y + 32, c.on ? CH_COL[i] : '#59636a', 16); });
  if (s.math.on) { g.strokeStyle = MATH_COL; g.strokeRect(514.5, 432.5, 120, 44); T(`M  CH${s.math.a + 1}${s.math.op}CH${s.math.b + 1}`, 522, 445, MATH_COL, 12); T(fmt(s.math.vdiv, s.math.op === '×' ? 'V²' : 'V'), 522, 464, MATH_COL, 16); }
  if (sc?.held && s.run !== 'stop') T('ภาพเดิม รอทริกเกอร์', X0 + GW - (s.hide ? 8 : 120), Y0 + 14, '#f6be68', 13, 'right');
  if (sc?.meas.some((m) => m?.clip)) T('CLIP: เพิ่ม V/div', 402, Y0 + GH - 60, '#ff6b5e', 15, 'center');
  if (f?.error) { g.fillStyle = 'rgba(20,6,6,.9)'; g.fillRect(180, 190, 400, 60); T('SIMULATION ERROR: ไม่มีข้อมูล', 380, 220, '#ff8f84', 18, 'center'); }
  if (s.menu === 'help' || s.menu === 'utility') {
    g.fillStyle = 'rgba(8,11,13,.93)'; g.fillRect(120, 70, 560, 330); g.strokeStyle = '#3a454b'; g.strokeRect(120.5, 70.5, 560, 330);
    const L = s.menu === 'help' ? ['HELP', 'CH1–CH4: เปิด/เลือกช่อง  กดซ้ำเพื่อปิด', 'VOLTS/DIV และ SEC/DIV: หมุนตามเข็มเพื่อขยาย', 'กดปุ่มหมุน POSITION: กลับศูนย์  LEVEL: 50 %', 'กด SEC/DIV: เปิดหน้าต่างซูม', 'AUTO SCALE: ตั้งค่าจากสัญญาณที่วัดได้', 'V0: ปรับค่าในเมนูที่เปิดอยู่', 'กด HELP อีกครั้งเพื่อปิด']
      : ['SYSTEM', 'Model      DSO4104B (LABVERSE model)', 'Bandwidth  100 MHz, 6 MHz @1X, 20 MHz BWL', 'ADC        8 bit, 1 GSa/s', 'Memory     8 kpts/screen (simulated)', `Mode       ${b.sim.realistic ? 'Realistic: gain, offset, noise' : 'Ideal: no front-end error'}`, `Points     ${f?.steps ?? 0} solver steps`, 'กด UTILITY อีกครั้งเพื่อปิด'];
    L.forEach((t, i) => T(t, 146, 100 + i * 38, i ? '#dfe5e8' : '#56d6e7', i ? 16 : 20)); return;
  }
  if (s.hide) return;
  // soft keys
  const m = menuOf(b, f), pg = Math.max(1, Math.ceil(m.items.length / 5)), x = 672; g.fillStyle = '#141a1e'; g.fillRect(x, 0, 128, SH); g.fillStyle = '#59636a'; g.fillRect(x, 0, 1, SH); T(m.title, x + 64, 22, '#56d6e7', 16, 'center', 500);
  for (let i = 0; i < 5; i++) { const it = m.items[s.page * 5 + i], y = 44 + i * 72; g.fillStyle = '#2a3338'; g.fillRect(x, y, 128, 1); if (!it) continue; T(it.l, x + 64, y + (it.v ? 22 : 36), '#c6d0d5', 14.5, 'center'); if (it.v) { g.fillStyle = it.go ? '#26323a' : '#181f23'; g.fillRect(x + 6, y + 38, 116, 25); T(it.v, x + 64, y + 51, '#f2f4f5', 14.5, 'center'); } }
  g.fillStyle = '#2a3338'; g.fillRect(x, 404, 128, 1); if (m.v0) T(`V0 ${m.v0}`, x + 64, 424, '#f6be68', 13, 'center'); T(`${s.page + 1}/${pg}`, x + 64, 456, '#8fa0a8', 14, 'center');
}
/** cursor positions in seconds after the trigger, or in volts */
export function cursorValues(s: ScopeState) { const q = s.cursor, c = s.ch[q.src], k = (d: number) => (q.mode === 'time' ? d * s.sdiv + s.hpos : (d - c.pos) * c.vdiv); return { a: k(q.a), b: k(q.b) }; }
