// Hantek HDG3000B digital twin. Control positions were read off the figure in the user manual
// (Approximation, about +-3 mm). Sweep, modulation and burst are not modelled; their keys say so.
import * as THREE from 'three';
import type { Bench, GenChannel } from '../core/types';
import { FIELD, type Field, WNAME, arrow, digit, digitRange, fieldsOf, preset, select, show, softkeys, step } from '../core/genpanel';
import { type Control, type Device, clamp } from './device';
import { MAT, box, canvas, contactShadow, cyl, knob, label, mesh, roundRect, slab, texture } from './kit';
import { Front, screen, tilted } from './front';

const W = 25.4, H = 10.15, D = 20, FOOT = 0.7, LEAN = 0.08, LW = 720, LH = 408;
const C1 = '#ffe14a', C2 = '#7fe07a';

function print(res: number) {
  const { c, g } = canvas(W * res, H * res); g.scale(res, res); g.fillStyle = '#23272a'; g.fillRect(0, 0, W, H);
  const T = (s: string, x: number, y: number, h: number, o: object = {}) => label(g, s, x, y, h, { color: '#e9ecec', weight: 600, ...o });
  const rr = (x: number, y: number, w: number, h: number, r: number, col: string, fill = false) => { g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = col; g.fill(); } else { g.strokeStyle = col; g.lineWidth = 0.05; g.stroke(); } };
  rr(3.1, 1.75, 10.5, 7.75, 0.3, '#16191b', true); T('HDG3000B', 3.55, 1.32, 0.42, { align: 'left', weight: 700 }); T('2 CH WAVEFORM GENERATOR  250 MSa/s', 13.45, 1.34, 0.2, { align: 'right', color: '#aeb6b9' });
  rr(13.95, 1.55, 3.75, 4.55, 0.25, '#8b9599'); T('ENTRY', 15.8, 1.55, 0.2, { color: '#aeb6b9' }); rr(13.75, 6.3, 4.4, 3.2, 0.25, '#8b9599'); g.fillStyle = '#23272a'; g.fillRect(15.1, 6.15, 1.7, 0.3); T('FUNCTION', 15.95, 6.31, 0.2, { color: '#aeb6b9' });
  g.fillStyle = '#23272a'; g.fillRect(15.3, 1.4, 1, 0.3); T('ENTRY', 15.8, 1.55, 0.2, { color: '#aeb6b9' });
  g.strokeStyle = '#e9ecec'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(20.1, 5.35); g.lineTo(21.3, 5.35); g.stroke();
  T('OUTPUT 1', 19.55, 7.18, 0.19); T('OUTPUT 2', 21.75, 7.18, 0.19); T('50 Ω', 20.65, 8.95, 0.22); for (const [x, k] of [[19.55, C1], [21.75, C2]] as const) { g.strokeStyle = k; g.lineWidth = 0.09; g.beginPath(); g.arc(x, 8.15, 0.86, 0, 7); g.stroke(); }
  g.strokeStyle = '#8b9599'; g.lineWidth = 0.12; g.beginPath(); g.arc(20.7, 3.2, 1.95, Math.PI * 0.85, Math.PI * 1.35); g.stroke();
  T('USB', 2.35, 7.35, 0.18, { color: '#aeb6b9' });
  return texture(c);
}

function drawLcd(g: CanvasRenderingContext2D, b: Bench, blink: boolean, boot: number) {
  const s = b.gen; g.fillStyle = '#000'; g.fillRect(0, 0, LW, LH); if (!s.power) return;
  const T = (t: string, x: number, y: number, col = '#eef2f3', px = 22, al: CanvasTextAlign = 'left', wt = 500, mono = false) => { g.font = `${wt} ${px}px "${mono ? 'IBM Plex Mono' : 'IBM Plex Sans Thai'}"`; g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); };
  if (boot > 0) { T(s.model, LW / 2, 180, '#f2f4f5', 52, 'center', 600); T('Waveform generator', LW / 2, 235, '#8fa0a8', 22, 'center'); return; }
  const c = s.ch[s.sel], col = s.sel ? C2 : C1;
  [C1, C2].forEach((k, i) => { const a = s.sel === i; g.fillStyle = a ? k : '#2a3134'; g.beginPath(); g.roundRect(6 + i * 190, a ? 4 : 10, 184, 56, 8); g.fill(); T(`CH${i + 1}`, 22 + i * 190, 32, a ? '#0c0e0f' : k, 30, 'left', 700); T(s.ch[i].on ? 'ON' : 'OFF', 176 + i * 190, 33, a ? '#0c0e0f' : s.ch[i].on ? k : '#7f898d', 20, 'right', 600); });
  T(s.model, LW - 12, 32, '#8fa0a8', 18, 'right'); g.fillStyle = col; g.fillRect(6, 56, LW - 12, 4);
  T('Type', 16, 86, '#9aa7ad', 21); T(WNAME[c.wave], 150, 86, '#eef2f3', 23, 'left', 600);
  fieldsOf(c.wave).forEach((f, i) => {
    const y = 124 + i * 40, on = s.field === f, d = show(f, c[f]); if (on) { g.fillStyle = '#0f5560'; g.fillRect(8, y - 19, 436, 38); }
    T(FIELD[f], 16, y, on ? '#eef2f3' : '#9aa7ad', 21); if (on && s.entry) { T(s.entry + (blink ? '_' : ''), 150, y, '#f6be68', 25, 'left', 500, true); return; }
    T(d.text, 150, y, '#eef2f3', 25, 'left', 500, true); const w = g.measureText(d.text).width; T(d.unit, 160 + w, y, '#9aa7ad', 20);
    if (on) { g.font = '500 25px "IBM Plex Mono"'; const cw = g.measureText('0').width, [lo, hi] = digitRange(f, c[f]), e = clamp(s.digit, lo, hi), dot = d.text.indexOf('.'), k = e - d.exp, idx = k >= 0 ? dot - 1 - k : dot - k; g.fillStyle = '#56d6e7'; g.fillRect(150 + idx * cw, y + 14, cw, 3); }
  });
  drawIcon(g, c, 462, 80, 246, 200, col);
  g.fillStyle = col; g.fillRect(0, 312, LW, 30); T(s.msg || `${WNAME[c.wave]}, ${c.on ? 'ON' : 'OFF'}, ${c.load === '50' ? '50 Ω load' : 'High-Z load'}`, 12, 328, '#0c0e0f', 20, 'left', 600);
  softkeys(s).forEach((k, i) => { if (!k) return; const x = i * 120; g.fillStyle = k.on ? '#2d4a50' : '#171d20'; g.fillRect(x + 2, 346, 116, 60); T(k.l, x + 60, k.v ? 364 : 376, '#eef2f3', 18, 'center', 600); if (k.v) T(k.v, x + 60, 390, '#f6be68', 17, 'center'); });
}
/** the picture of the selected waveform that the instrument draws beside its settings */
function drawIcon(g: CanvasRenderingContext2D, c: GenChannel, x: number, y: number, w: number, h: number, col: string) {
  g.fillStyle = '#0b0f11'; g.fillRect(x, y, w, h); g.strokeStyle = '#2a3338'; g.strokeRect(x + 0.5, y + 0.5, w, h); g.strokeStyle = '#2a3338'; g.beginPath(); g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); g.stroke();
  g.strokeStyle = col; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); let r = 5;
  for (let i = 0; i <= w - 16; i++) { const p = ((((i / (w - 16)) * 2 + c.phase / 360) % 1) + 1) % 1, d = c.duty / 100, q = c.symmetry / 100; r = (r * 16807) % 2147483647; const v = c.wave === 'sine' ? Math.sin(p * 6.28318) : c.wave === 'square' || c.wave === 'pulse' ? (p < d ? 1 : -1) : c.wave === 'ramp' ? (p < q ? -1 + (2 * p) / q : 1 - (2 * (p - q)) / (1 - q || 1)) : (r / 2147483647) * 2 - 1; g[i ? 'lineTo' : 'moveTo'](x + 8 + i, y + h / 2 - v * h * 0.36); }
  g.stroke(); g.lineWidth = 1;
}

export function makeGen(res: number): Device {
  const root = new THREE.Group(), body = tilted(root, 0.15, D / 2, 8, 3.2, MAT.rubber('#141617')), F = new Front('gen', W, H, res), P = F.panel, S = (b: Bench) => b.gen;
  const shell = MAT.plastic('#2c3134', 0.55), rub = MAT.rubber('#141617');
  root.add(contactShadow(W, D, 0.7)); body.add(mesh(box(W - 1.6, H - 0.7, D - 1.6, 0.5), MAT.painted('#3a4044'), [0, FOOT + H / 2, 0]));
  for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) body.add(mesh(box(2.6, 3.1, 3.2, 0.7, 4), rub, [x * (W / 2 - 1.2), FOOT + (y ? H - 1.5 : 1.5), z * (D / 2 - 1.7)]));
  // carrying handle folded over the top
  body.add(mesh(box(W - 3.4, 0.75, 1.9, 0.35), rub, [0, H + FOOT + 0.62, -3]), mesh(box(0.9, 1.3, 1.9, 0.3), rub, [-(W / 2 - 2.1), H + FOOT + 0.1, -3]), mesh(box(0.9, 1.3, 1.9, 0.3), rub, [W / 2 - 2.1, H + FOOT + 0.1, -3]));
  F.stand(body, FOOT, D / 2 + 0.05, LEAN);
  P.add(mesh(slab(roundRect(W - 0.5, H - 0.2, 0.9), 0.9, 0.16, 3), shell, [0, -0.9, 0]));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 1.5, H - 0.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: (() => { const t = print(res); t.repeat.set((W - 1.5) / W, (H - 0.6) / H); t.offset.set(0.75 / W, 0.3 / H); return t; })(), roughness: 0.55 })); face.position.y = 0.012; face.receiveShadow = true; P.add(face);
  const { c, g } = canvas(LW, LH, true), scr = screen(9.6, 5.44, c); F.put(mesh(box(10.1, 0.12, 5.95, 0.06), MAT.gloss('#050607', 0.2)), 8.35, 5.0, 0.04); F.put(scr.o, 8.35, 5.0, 0.108);
  let boot = 0, was = false, shown: unknown = null, bl = false;

  const on = (f: (b: Bench) => void) => (b: Bench) => { if (S(b).power) f(b); };
  const k = (id: string, x: number, z: number, text: string, name: string, press: (b: Bench) => void, o = {}) => F.key(x, z, { id: `g.${id}`, text, name, press: on(press), ...o });
  for (let i = 0; i < 6; i++) k(`f${i + 1}`, 4.35 + i * 1.6, 8.75, '', `ปุ่มใต้จอ ${i + 1}`, (b) => { softkeys(S(b))[i]?.go(); }, { w: 1.35, h: 0.6, bg: '#3a4246', value: (b: Bench) => { const q = S(b).power ? softkeys(S(b))[i] : null; return q ? `${q.l}${q.v ? `: ${q.v}` : ''}` : ''; } });
  const pad = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '±'];
  pad.forEach((d, i) => k(`n${d}`, 14.6 + (i % 3) * 1.23, 2.3 + Math.floor(i / 3) * 1.07, d, `ปุ่มตัวเลข ${d}`, (b) => digit(S(b), d), { w: 0.92, h: 0.84, r: 0.4, bg: '#3a4246', fg: '#ffffff', px: 0.42 }));
  const green = { w: 1.2, h: 0.68, bg: '#1f9a4c', fg: '#ffffff', px: 0.25 }, no = (n: string) => (b: Bench) => { S(b).msg = `${n}: not simulated in LABVERSE`; };
  k('wave', 14.5, 6.95, 'Wave', 'เลือกรูปคลื่น', (b) => { S(b).menu = 'wave'; S(b).entry = ''; }, green); k('setting', 14.5, 7.95, 'Setting', 'ตั้งค่าพารามิเตอร์', (b) => { S(b).menu = 'setting'; S(b).entry = ''; }, green); k('utility', 15.95, 8.15, 'Utility', 'โหลด รุ่น และค่าเริ่มต้น', (b) => { S(b).menu = 'utility'; S(b).entry = ''; }, green);
  k('sweep', 15.95, 7.15, 'Sweep', 'Sweep (ไม่ได้จำลอง)', no('Sweep'), green); k('mod', 17.4, 6.95, 'Mod', 'Modulation (ไม่ได้จำลอง)', no('Modulation'), green); k('burst', 17.4, 7.95, 'Burst', 'Burst (ไม่ได้จำลอง)', no('Burst'), green); k('trig', 17.4, 8.95, 'Trigger', 'Trigger (ไม่ได้จำลอง)', no('Trigger'), green);
  k('ch', 14.5, 9.0, 'CH1/2', 'สลับช่องที่ตั้งค่า', (b) => select(S(b), S(b).sel ? 0 : 1), { ...green, bg: '#3a4246' });
  k('left', 19.55, 5.35, '◀', 'เลื่อนหลักไปซ้าย / ลบตัวเลข', (b) => arrow(S(b), true), { w: 0.95, h: 0.7, bg: '#3a4246', fg: '#fff', px: 0.36 }); k('right', 21.75, 5.35, '▶', 'เลื่อนหลักไปขวา', (b) => arrow(S(b), false), { w: 0.95, h: 0.7, bg: '#3a4246', fg: '#fff', px: 0.36 });
  const outs = [C1, C2].map((col, i) => k(`out${i + 1}`, i ? 21.75 : 19.55, 6.55, `${i + 1}`, `เปิด/ปิดเอาต์พุต ${i + 1}`, (b) => { S(b).ch[i].on = !S(b).ch[i].on; }, { w: 1.25, h: 0.72, r: 0.3, bg: '#f1f3f3', fg: '#1a1d1f', px: 0.4, lit: col, value: (b: Bench) => (S(b).ch[i].on ? 'จ่ายสัญญาณอยู่' : 'ปิด') }));
  k('preset', 2.35, 3.0, 'P', 'คืนค่าเริ่มต้น', (b) => preset(S(b)), { w: 0.7, h: 0.62, bg: '#e9ecec', px: 0.36 }); k('help', 2.35, 4.5, '?', 'วิธีใช้', (b) => { S(b).msg = 'Setting → พิมพ์ตัวเลข → เลือกหน่วยที่ปุ่มใต้จอ'; }, { w: 0.7, h: 0.62, bg: '#e9ecec', px: 0.36 });
  const kn = new THREE.Group(); kn.add(knob(1.4, 1.35, { color: '#1b1e20', flutes: 34 }), mesh(cyl(0.42, 0.42, 0.05, 28), MAT.gloss('#0b0c0d'), [0, 1.36, -0.75])); let ang = 0;
  const kc: Omit<Control, 'object'> = { id: 'g.knob', name: 'ปุ่มหมุนปรับค่า', kind: 'knob', pitch: 7, turn: (b, n, f) => { ang -= n * 0.24; kn.rotation.y = ang; if (S(b).power) step(S(b), n, f); }, value: (b) => { if (!S(b).power) return 'เครื่องปิดอยู่'; const f = S(b).field as Field, d = show(f, S(b).ch[S(b).sel][f]); return `${FIELD[f]} ${d.text} ${d.unit}`; } };
  F.add(kn, 20.7, 3.15, kc);
  const pm = new THREE.MeshStandardMaterial({ color: '#f1f3f3', roughness: 0.35, emissive: '#36e06d', emissiveIntensity: 0 }), pk = new THREE.Group(); pk.add(mesh(slab(roundRect(1, 0.95, 0.2), 0.3, 0.06), pm), mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 24, 5).rotateX(-Math.PI / 2).rotateY(2.2), MAT.gloss('#3a4246'), [0, 0.31, 0.03]), mesh(box(0.05, 0.02, 0.24, 0.01, 1), MAT.gloss('#3a4246'), [0, 0.315, -0.14]));
  F.add(pk, 2.35, 8.6, { id: 'g.power', name: 'ปุ่มเปิดเครื่อง', kind: 'button', value: (b) => (S(b).power ? 'เปิดอยู่' : 'ปิดอยู่'), press: (b) => { S(b).power = !S(b).power; if (!S(b).power) S(b).ch.forEach((q) => { q.on = false; }); } });
  F.put(mesh(box(0.7, 0.14, 1.45, 0.05), MAT.steel()), 2.35, 6.2, 0.03); F.put(mesh(box(0.28, 0.05, 1.2, 0.02, 1), MAT.gloss('#0b0c0d')), 2.35, 6.2, 0.1);
  F.jacks(); F.done(); root.traverse((o) => { o.userData.device = 'gen'; });

  return {
    id: 'gen', name: 'Hantek HDG3000B', root, controls: F.controls, half: [W / 2 + 0.2, D / 2 + 0.6],
    view: { target: new THREE.Vector3(0, 7.2, 9), dist: 28, yaw: 0, pitch: 0.62 },
    mirror: { w: LW, h: LH, draw: (x) => x.drawImage(c, 0, 0) }, terminal: (id) => F.terminal(id),
    sync(b) { const s = S(b); if (s.power && !was) boot = 1; was = s.power; pm.emissiveIntensity = s.power ? 0.5 : 0; outs.forEach((o, i) => o.lamp(s.power && s.ch[i].on)); kn.rotation.y = ang; },
    render(_f, b, dt) {
      const key = F.tick(dt), s = S(b); if (boot > 0) boot = Math.max(0, boot - dt * 1.1);
      const nb = !!s.entry && Math.floor(performance.now() / 500) % 2 === 0; if (!(boot > 0) && s === shown && nb === bl) return key;
      bl = nb; shown = boot > 0 ? null : s; drawLcd(g, b, nb, boot); scr.t.needsUpdate = true; return true;
    },
  };
}
