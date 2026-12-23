// MCP M21-7000A trainer: black panel in a red case, breadboard in the middle, supplies and generator
// on the left, indicators on the right. Control positions follow the vendor photo (Approximation).
import * as THREE from 'three';
import type { Bench, PointId } from '../core/types';
import { BOARD_L, BOARD_W, COLS, HOLES, LAYOUT, PITCH, RAIL_HOLES, ROWS, holeOf, nearestHole, railZ, rowZ } from '../core/board';
import { PANEL, TERMINALS, TERMINAL } from '../core/points';
import { SEG7, fmt } from '../core/parts';
import type { Frame } from '../engine/protocol';
import { type Control, type Device, clamp, tag } from './device';
import { DIGIT, SevenSeg, segBits, segText } from './seg7';
import { MAT, type V3, bananaJack, bncJack, box, canvas, contactShadow, cyl, knob, label, lathe, merged, mesh, roundRect, slab, texture } from './kit';

const TILT = 0.075;                 // panel slopes towards the user
const BOARD_T = 0.85;               // breadboard thickness above the panel
const px = (x: number) => x - PANEL.w / 2, pz = (z: number) => z - PANEL.d / 2;
export const LED_POS = (i: number): [number, number] => [i < 8 ? 30.35 : 31.75, 3.75 + (i % 8) * 0.46];

function silkscreen(res: number) {
  const { c, g } = canvas(PANEL.w * res, PANEL.d * res), W = '#eceeea';
  g.fillStyle = '#17191b'; g.fillRect(0, 0, c.width, c.height);
  g.scale(res, res);
  const T = (s: string, x: number, y: number, h = 0.3, o = {}) => label(g, s, x, y, h, { font: 'IBM Plex Sans Thai', weight: 500, color: W, ...o });
  const frame = (x: number, y: number, w: number, h: number, title: string) => {
    g.strokeStyle = W; g.lineWidth = 0.035; g.beginPath(); g.roundRect(x, y, w, h, 0.25); g.stroke();
    g.font = '600 0.31px "IBM Plex Sans Thai"'; const tw = g.measureText(title).width + 0.3;
    g.fillStyle = '#17191b'; g.fillRect(x + w / 2 - tw / 2, y - 0.2, tw, 0.4); T(title, x + w / 2, y + 0.01, 0.31, { weight: 600 });
  };
  const dial = (x: number, y: number, r: number, marks: string[], from = -140, to = 140, minor = 1) => {
    const n = (marks.length - 1) * minor;
    for (let i = 0; i <= n; i++) {
      const a = ((from + ((to - from) * i) / n) * Math.PI) / 180, s = Math.sin(a), q = -Math.cos(a), big = i % minor === 0;
      g.strokeStyle = W; g.lineWidth = big ? 0.04 : 0.025; g.beginPath(); g.moveTo(x + s * (r + 0.1), y + q * (r + 0.1)); g.lineTo(x + s * (r + (big ? 0.24 : 0.18)), y + q * (r + (big ? 0.24 : 0.18))); g.stroke();
      if (big) T(marks[i / minor], x + s * (r + 0.46), y + q * (r + 0.42), 0.23);
    }
  };
  // title block
  T('M21-7000A', 27.35, 1.25, 0.95, { align: 'left', weight: 700 }); T('ANALOG & DIGITAL TRAINING SYSTEM', 27.35, 2.15, 0.29, { align: 'left', weight: 600 });
  T('POWER', 1.9, 0.62, 0.28); T('UNIVERSAL COUNTER', 16.2, 0.45, 0.28, { weight: 600 });
  T('Hz', 24.1, 1.35, 0.26, { align: 'left' }); T('µs', 24.1, 2.2, 0.26, { align: 'left' });
  // left column
  frame(0.55, 3.5, 8.55, 4.45, 'DC POWER SUPPLY'); T('+V ADJ', 2.35, 7.55, 0.25); T('−V ADJ', 5.35, 7.55, 0.25); dial(2.35, 5.75, 0.85, ['0', '5', '10', '15'], -140, 140, 5); dial(5.35, 5.75, 0.85, ['0', '5', '10', '15'], -140, 140, 5);
  frame(0.55, 8.35, 8.55, 4.05, 'POTENTIOMETER'); T('100 kΩ', 2.35, 12.05, 0.25); T('1 kΩ', 5.35, 12.05, 0.25); dial(2.35, 10.3, 0.85, ['', '', '', '', '', ''], -140, 140, 2); dial(5.35, 10.3, 0.85, ['', '', '', '', '', ''], -140, 140, 2);
  frame(0.55, 12.8, 8.55, 3.75, 'UNIVERSAL COUNTER'); T('MODE', 2.35, 16.2, 0.25); dial(2.35, 14.75, 0.62, ['FREQ', 'TH', 'TL'], -50, 50); T('EXT', 5.35, 13.85, 0.23); T('INT', 5.35, 15.65, 0.23); T('CNTR', 5.35, 16.2, 0.25);
  frame(0.55, 16.95, 8.55, 8.35, 'FUNCTION GENERATOR'); T('RANGE', 2.35, 20.85, 0.25); T('FREQUENCY', 5.35, 20.85, 0.25); T('FUNCTION', 2.35, 24.7, 0.25); T('AMPLITUDE', 5.35, 24.7, 0.25);
  dial(2.35, 19.15, 0.75, ['1', '10', '100', '1k', '10k', '100k', '1M'], -120, 120); dial(5.35, 19.15, 0.85, ['.1', '.5', '1', '1.5', '2'], -140, 140, 5); dial(5.35, 23.0, 0.85, ['0', '', '5', '', '10'], -140, 140, 5);
  // waveform symbols around the function selector
  g.strokeStyle = W; g.lineWidth = 0.05;
  const wave = (cx: number, cy: number, f: (u: number) => number) => { g.beginPath(); for (let i = 0; i <= 24; i++) g[i ? 'lineTo' : 'moveTo'](cx - 0.3 + i * 0.025, cy - 0.14 * f(i / 24)); g.stroke(); };
  wave(1.2, 22.0, (u) => Math.sin(u * 6.283)); wave(2.35, 21.55, (u) => 1 - 4 * Math.abs(((u + 0.25) % 1) - 0.5)); wave(3.5, 22.0, (u) => (u < 0.5 ? 1 : -1));
  // terminals
  for (const t of TERMINALS) {
    if (t.device !== 'trainer' || t.jack !== 'hole') continue;
    if (t.x === 7.9) T(t.label, t.x - 0.3, t.z, 0.235, { align: 'right' });
    else if (/^m\.sw/.test(t.id)) T(t.label.slice(2), t.x, t.z + 0.5, 0.25);
    else if (/^m\.led/.test(t.id)) { if (+t.id.slice(5) < 8) T(t.label, t.x - 0.36, t.z, 0.22); else T(t.label, t.x + 0.36, t.z, 0.22); }
    else T(t.label, t.x + 0.32, t.z, 0.23, { align: 'left' });
  }
  frame(27.35, 3.35, 5.5, 4.05, 'LOGIC INDICATORS'); T('HIGH: GREEN', 31.05, 7.15, 0.2);
  frame(27.35, 7.95, 5.5, 4.55, 'BCD DISPLAYS'); T('D1', 29.35, 9.2, 0.28); T('D2', 29.35, 11.25, 0.28);
  frame(27.35, 12.75, 5.5, 4.15, 'ADAPTORS'); frame(27.35, 17.15, 5.5, 2.35, 'SPEAKER 8Ω 0.5W'); frame(27.35, 19.85, 5.5, 2.6, 'PULSE SWITCHES'); T('A', 32.25, 20.6, 0.28); T('B', 32.25, 21.75, 0.28);
  frame(9.7, 21.3, 17.0, 4.0, 'DATA SWITCHES'); T('HI', 10.0 + 0.02, 23.35, 0.24, { align: 'left' }); T('LO', 10.0 + 0.02, 24.75, 0.24, { align: 'left' });
  T('MCP', 27.45, 24.55, 0.62, { align: 'left', weight: 700 }); T('LABVERSE model', 32.8, 24.7, 0.2, { align: 'right', color: '#8b9094' });
  return texture(c);
}

/** Printed face of the breadboard: strips, centre grooves, bus lines, row and column marks, hole pockets. */
function boardFace(res: number) {
  const { c, g } = canvas(BOARD_W * res, BOARD_L * res);
  g.fillStyle = '#f1efe9'; g.fillRect(0, 0, c.width, c.height); g.setTransform(res, 0, 0, res, (BOARD_W / 2) * res, (BOARD_L / 2) * res);
  for (const s of LAYOUT) {
    g.strokeStyle = 'rgba(60,58,50,.35)'; g.lineWidth = 0.03; g.strokeRect(s.x - s.w / 2, -BOARD_L / 2, s.w, BOARD_L);
    if (s.kind === 'strip') {
      const gr = g.createLinearGradient(s.x - 0.17, 0, s.x + 0.17, 0); gr.addColorStop(0, '#b9b5aa'); gr.addColorStop(0.5, '#d6d3c9'); gr.addColorStop(1, '#efece4'); g.fillStyle = gr; g.fillRect(s.x - 0.16, -BOARD_L / 2 + 0.1, 0.32, BOARD_L - 0.2);
      for (let r = 1; r <= ROWS; r++) if (r === 1 || r % 5 === 0) for (const sx of [-1.63, 1.63]) label(g, `${r}`, s.x + sx, rowZ(r) + 0.01, 0.15, { color: '#8a8a88' });
      for (let k = 0; k < 10; k++) for (const z of [-1, 1]) label(g, COLS[k], holeOf(`t${s.index}.1.${COLS[k]}`)!.x, z * (rowZ(ROWS) + 0.24), 0.16, { color: '#8a8a88' });
    } else for (const [dx, col, sym] of [[-0.36, '#d0342c', '+'], [0.36, '#2b5cc4', '−']] as const) {
      g.fillStyle = col; g.fillRect(s.x + dx - 0.018, railZ(1), 0.036, railZ(RAIL_HOLES) - railZ(1));
      for (const z of [-1, 1]) label(g, sym, s.x + dx * 0.4, z * (rowZ(ROWS) + 0.2), 0.26, { color: col, weight: 700 });
    }
  }
  for (const h of HOLES) { g.fillStyle = '#d9d6cc'; g.fillRect(h.x - 0.062, h.z - 0.062, 0.124, 0.124); g.fillStyle = '#23231f'; g.fillRect(h.x - 0.045, h.z - 0.045, 0.09, 0.09); }
  return texture(c);
}
/** close-up look of one contact hole */
function holeTexture() {
  const { c, g } = canvas(64, 64);
  g.fillStyle = '#e4e1d8'; g.fillRect(0, 0, 64, 64);
  const q = (a: string, p: number[]) => { g.fillStyle = a; g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.fill(); };
  q('#a9a69b', [2, 2, 62, 2, 48, 16, 16, 16]); q('#c4c1b6', [2, 2, 16, 16, 16, 48, 2, 62]); q('#f6f4ee', [62, 62, 2, 62, 16, 48, 48, 48]); q('#e9e6dd', [62, 62, 48, 48, 48, 16, 62, 2]);
  g.fillStyle = '#0e0e0d'; g.fillRect(16, 16, 32, 32); g.fillStyle = '#6d6a62'; g.fillRect(19, 24, 8, 16); g.fillRect(37, 24, 8, 16); g.fillStyle = '#b9b6ac'; g.fillRect(25, 24, 2, 16); g.fillRect(37, 24, 2, 16);
  const t = texture(c); t.generateMipmaps = true; return t;
}

const RANGES = [1, 10, 100, 1e3, 1e4, 1e5, 1e6];
/** the frequency dial runs 0.1 .. 2 times the selected range */
const rangeOf = (f: number) => { for (const r of RANGES) if (f <= 2 * r * 1.0001) return r; return 1e6; };

export function makeTrainer(res: number): Device {
  const root = new THREE.Group(), panel = new THREE.Group(), controls: Control[] = [];
  const hBack = PANEL.h - 1, hFront = hBack - PANEL.d * Math.sin(TILT);
  panel.position.set(0, (hBack + hFront) / 2, 0); panel.rotation.x = TILT;
  panel.name = 'panel';
  root.add(panel, contactShadow(PANEL.w + 2, PANEL.d + 0.6, 0.7));

  // case: red cheeks, black body
  const red = MAT.painted('#a81f24'), black = MAT.painted('#17191b');
  const side = new THREE.Shape(); { const d = PANEL.d / 2 + 0.35, r = 0.7; side.moveTo(-d + r, 0.35); side.lineTo(d - r, 0.35); side.quadraticCurveTo(d, 0.35, d, 0.35 + r); side.lineTo(d, hFront + 0.15 - r * 0.4); side.quadraticCurveTo(d, hFront + 0.35, d - r, hFront + 0.4); side.lineTo(-d + r, hBack + 0.42); side.quadraticCurveTo(-d, hBack + 0.4, -d, hBack - r); side.lineTo(-d, 0.35 + r); side.quadraticCurveTo(-d, 0.35, -d + r, 0.35); }
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(side, { depth: 0.8, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 3 });
    g.rotateY(-Math.PI / 2); g.translate(s > 0 ? PANEL.w / 2 + 0.95 : -PANEL.w / 2 - 0.1, 0, 0); root.add(mesh(g, red));
  }
  root.add(mesh(box(PANEL.w + 0.1, hFront - 0.6, PANEL.d + 0.2, 0.2), black, [0, (hFront - 0.6) / 2 + 0.35, 0]));
  const back = mesh(box(PANEL.w + 0.1, hBack - 1.2, 6, 0.2), black, [0, (hBack - 1.2) / 2 + 0.3, -PANEL.d / 2 + 2.9]); root.add(back);
  for (const x of [-1, 1]) for (const z of [-1, 1]) root.add(mesh(cyl(0.9, 1, 0.4, 20), MAT.rubber(), [x * 14, 0.2, z * 10.5]));
  const face = mesh(slab(roundRect(PANEL.w, PANEL.d, 0.35), 0.5, 0.06), black, [0, -0.5, 0]); panel.add(face);
  const print = new THREE.Mesh(new THREE.PlaneGeometry(PANEL.w, PANEL.d), new THREE.MeshStandardMaterial({ map: silkscreen(res), roughness: 0.55, metalness: 0.1 }));
  print.rotation.x = -Math.PI / 2; print.position.y = 0.012; print.receiveShadow = true; print.userData.surface = 'panel'; panel.add(print);
  for (const x of [0.45, PANEL.w - 0.45]) for (const z of [0.45, PANEL.d - 0.45]) panel.add(mesh(cyl(0.2, 0.22, 0.08, 16), MAT.steel(), [px(x), 0.05, pz(z)]));

  // breadboard
  const board = new THREE.Group(); board.name = 'board'; board.position.set(px(PANEL.boardX), 0, pz(PANEL.boardZ)); panel.add(board);
  board.add(mesh(box(BOARD_W, BOARD_T, BOARD_L, 0.09), MAT.plastic('#ebe8e0', 0.7), [0, BOARD_T / 2 - 0.003, 0]));
  const bf = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W - 0.12, BOARD_L - 0.12), new THREE.MeshStandardMaterial({ map: boardFace(res * 1.6), roughness: 0.68 }));
  { const uv = bf.geometry.attributes.uv; const kx = 0.06 / BOARD_W, kz = 0.06 / BOARD_L; for (let i = 0; i < uv.count; i++) uv.setXY(i, kx + uv.getX(i) * (1 - 2 * kx), kz + uv.getY(i) * (1 - 2 * kz)); }
  bf.rotation.x = -Math.PI / 2; bf.position.y = BOARD_T + 0.001; bf.receiveShadow = true; bf.userData.surface = 'board'; board.add(bf);
  // near level of detail: one instanced quad per hole
  const q = new THREE.PlaneGeometry(0.165, 0.165); q.rotateX(-Math.PI / 2);
  const holes = new THREE.InstancedMesh(q, new THREE.MeshStandardMaterial({ map: holeTexture(), roughness: 0.6 }), HOLES.length), m4 = new THREE.Matrix4();
  HOLES.forEach((h, i) => holes.setMatrixAt(i, m4.makeTranslation(h.x, BOARD_T + 0.004, h.z)));
  holes.receiveShadow = true; holes.raycast = () => {}; holes.frustumCulled = false; board.add(holes);

  // terminals: moulded collar with a dark contact hole
  const pins = TERMINALS.filter((t) => t.device === 'trainer' && t.jack === 'hole');
  const collar = lathe([[0.075, 0.02], [0.075, 0.1], [0.15, 0.12], [0.185, 0.08], [0.19, 0]], 16), pit = cyl(0.08, 0.08, 0.02, 12), collarFar = lathe([[0.075, 0.1], [0.185, 0.08], [0.19, 0]], 8), collars: THREE.InstancedMesh[] = [];
  for (const [col, hex] of [['red', '#c02a2a'], ['black', '#2d3033']] as const) {
    const list = pins.filter((t) => t.color === col), im = new THREE.InstancedMesh(collar, MAT.gloss(hex, 0.4), list.length);
    list.forEach((t, i) => im.setMatrixAt(i, m4.makeTranslation(px(t.x), 0, pz(t.z)))); im.raycast = () => {}; panel.add(im); collars.push(im);
  }
  const pits = new THREE.InstancedMesh(pit, MAT.gloss('#050505'), pins.length); pins.forEach((t, i) => pits.setMatrixAt(i, m4.makeTranslation(px(t.x), 0.03, pz(t.z)))); pits.raycast = () => {}; panel.add(pits);
  for (const t of TERMINALS) if (t.device === 'trainer' && t.jack !== 'hole') { const j = t.jack === 'bnc' ? bncJack() : bananaJack(t.color === 'black' ? '#1d1f21' : '#b8201f'); j.position.set(px(t.x), 0, pz(t.z)); j.scale.setScalar(t.jack === 'bnc' ? 0.78 : 0.62); j.traverse((o) => { o.userData.terminal = t.id; }); panel.add(j); }

  // --- controls
  const add = (o: THREE.Object3D, x: number, z: number, c: Omit<Control, 'object'>, y = 0) => { o.position.set(px(x), y, pz(z)); panel.add(o); const k = { ...c, object: o } as Control; tag(o, k); controls.push(k); return o; };
  const dial = (x: number, z: number, r: number, c: Omit<Control, 'object' | 'kind'>) => { const o = new THREE.Group(); o.add(knob(r, 1.25, { cap: 'silver', pointer: '#f4f4f0', skirt: true })); return add(o, x, z, { ...c, kind: 'knob' }); };
  const T = (b: Bench) => b.trainer;
  const spin: [THREE.Object3D, (b: Bench) => number][] = [];
  const deg = (u: number, a = 140) => -((u * 2 - 1) * a * Math.PI) / 180;
  const volt = (k: 'vpos' | 'vneg', x: number, name: string) => spin.push([dial(x, 5.75, 0.72, { id: `m.${k}`, name, pitch: 4, value: (b) => `${k === 'vneg' && T(b)[k] ? '−' : ''}${T(b)[k].toFixed(2)} V`, turn: (b, n, fine) => { T(b)[k] = clamp(+(T(b)[k] + n * (fine ? 0.01 : 0.1)).toFixed(2), 0, 15); } }), (b) => deg(T(b)[k] / 15)]);
  volt('vpos', 2.35, 'ปรับแรงดัน +V'); volt('vneg', 5.35, 'ปรับแรงดัน −V');
  const pot = (k: 'vr1' | 'vr2', x: number, ohm: number) => spin.push([dial(x, 10.3, 0.72, { id: `m.${k}`, name: `โพเทนชิออมิเตอร์ ${fmt(ohm, 'Ω')}`, pitch: 4, value: (b) => `ขา ${k === 'vr2' ? '1–2' : '4–5'} = ${fmt(ohm * T(b)[k], 'Ω')}`, turn: (b, n, fine) => { T(b)[k] = clamp(+(T(b)[k] + n * (fine ? 0.001 : 0.01)).toFixed(4), 0, 1); } }), (b) => deg(T(b)[k])]);
  pot('vr2', 2.35, 1e5); pot('vr1', 5.35, 1e3);
  const modes = ['freq', 'th', 'tl'] as const, waves = ['sine', 'triangle', 'square'] as const, thW = { sine: 'ไซน์', triangle: 'สามเหลี่ยม', square: 'สี่เหลี่ยม' };
  spin.push([dial(2.35, 14.75, 0.55, { id: 'm.cntmode', name: 'โหมดเครื่องนับ', pitch: 24, value: (b) => ({ freq: 'ความถี่', th: 'คาบช่วง HIGH', tl: 'คาบช่วง LOW' })[T(b).cntMode], turn: (b, n) => { T(b).cntMode = modes[clamp(modes.indexOf(T(b).cntMode) + Math.sign(n), 0, 2)]; }, press: (b) => { T(b).cntMode = modes[(modes.indexOf(T(b).cntMode) + 1) % 3]; } }), (b) => deg(modes.indexOf(T(b).cntMode) / 2, 50)]);
  spin.push([dial(2.35, 19.15, 0.62, { id: 'm.range', name: 'ย่านความถี่', pitch: 20, value: (b) => `×${fmt(rangeOf(T(b).fgFreq), 'Hz')}`, turn: (b, n) => { const f = T(b).fgFreq, r = rangeOf(f), i = clamp(RANGES.indexOf(r) + Math.sign(n), 0, 6); T(b).fgFreq = clamp((f / r) * RANGES[i], 0.1, 2e6); } }), (b) => deg(RANGES.indexOf(rangeOf(T(b).fgFreq)) / 6, 120)]);
  spin.push([dial(5.35, 19.15, 0.72, { id: 'm.freq', name: 'ความถี่', pitch: 4, value: (b) => fmt(T(b).fgFreq, 'Hz', 4), turn: (b, n, fine) => { const r = rangeOf(T(b).fgFreq); T(b).fgFreq = clamp(Math.round((T(b).fgFreq / r + n * (fine ? 0.001 : 0.01)) * 1000) / 1000, 0.1, 2) * r; } }), (b) => deg((T(b).fgFreq / rangeOf(T(b).fgFreq) - 0.1) / 1.9)]);
  spin.push([dial(2.35, 23.0, 0.62, { id: 'm.wave', name: 'รูปคลื่น', pitch: 24, value: (b) => thW[T(b).fgWave], turn: (b, n) => { T(b).fgWave = waves[clamp(waves.indexOf(T(b).fgWave) + Math.sign(n), 0, 2)]; }, press: (b) => { T(b).fgWave = waves[(waves.indexOf(T(b).fgWave) + 1) % 3]; } }), (b) => deg(waves.indexOf(T(b).fgWave) / 2, 50)]);
  spin.push([dial(5.35, 23.0, 0.72, { id: 'm.amp', name: 'แอมพลิจูด', pitch: 4, value: (b) => `${T(b).fgAmp.toFixed(2)} Vpp`, turn: (b, n, fine) => { T(b).fgAmp = clamp(+(T(b).fgAmp + n * (fine ? 0.01 : 0.1)).toFixed(2), 0, 10); } }), (b) => deg(T(b).fgAmp / 10)]);

  // power rocker, green lamp inside
  panel.add(mesh(box(1.7, 0.18, 1.35, 0.08), MAT.plastic('#0d0e0f'), [px(1.9), 0.06, pz(1.75)]));
  const rocker = new THREE.Group(), rockMat = new THREE.MeshStandardMaterial({ color: '#1f7a45', roughness: 0.3, emissive: '#29d272', emissiveIntensity: 0 });
  { const s = new THREE.Shape(); s.moveTo(-0.62, 0); s.lineTo(0.62, 0); s.lineTo(0.62, 0.34); s.quadraticCurveTo(0, 0.02, -0.62, 0.34); s.lineTo(-0.62, 0); const g = new THREE.ExtrudeGeometry(s, { depth: 0.98, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }); g.translate(0, 0, -0.49); rocker.add(mesh(g, rockMat)); }
  add(rocker, 1.9, 1.75, { id: 'm.power', name: 'สวิตช์เปิดเครื่อง', kind: 'rocker', value: (b) => (T(b).power ? 'เปิดอยู่' : 'ปิดอยู่'), press: (b) => { T(b).power = !T(b).power; } }, 0.2);

  const bat = () => { const g = new THREE.Group(); g.add(mesh(lathe([[0.05, 0], [0.09, 0.15], [0.12, 0.7], [0.155, 0.86], [0.12, 0.98], [0, 1.0]], 14), MAT.chrome())); return g; };
  const nut = merged(([[5.35, 14.75]] as [number, number][]).concat(Array.from({ length: 16 }, (_, i) => [10.4 + (15 - i) * 1.035, 24.0] as [number, number])).map(([x, z]) => [cyl(0.3, 0.33, 0.16, 6), [px(x), 0.08, pz(z)] as V3]), MAT.steel()); panel.add(nut);
  const levers: THREE.Object3D[] = [];
  for (let i = 0; i < 16; i++) levers.push(add(bat(), 10.4 + (15 - i) * 1.035, 24.0, { id: `m.t${i}`, name: `สวิตช์ข้อมูล SW${i}`, kind: 'toggle', value: (b) => (T(b).sw[i] ? 'HI (5 V)' : 'LO (0 V)'), press: (b) => { T(b).sw[i] = !T(b).sw[i]; } }, 0.12));
  const cntLever = add(bat(), 5.35, 14.75, { id: 'm.cntsrc', name: 'แหล่งสัญญาณเครื่องนับ', kind: 'toggle', value: (b) => (T(b).cntExt ? 'EXT: ช่อง INPUT' : 'INT: Function Generator ภายใน'), press: (b) => { T(b).cntExt = !T(b).cntExt; } }, 0.12);
  const keys: THREE.Object3D[] = [];
  (['A', 'B'] as const).forEach((n, i) => {
    panel.add(mesh(cyl(0.44, 0.47, 0.2, 24), MAT.steel(), [px(31.3), 0.1, pz(20.6 + i * 1.15)]));
    const k = new THREE.Group(); k.add(mesh(lathe([[0, 0.62], [0.26, 0.6], [0.31, 0.52], [0.31, 0]], 22), MAT.gloss('#c5211f', 0.35)));
    keys.push(add(k, 31.3, 20.6 + i * 1.15, { id: `m.pulse${n}`, name: `ปุ่มพัลส์ ${n}`, kind: 'hold', undo: false, value: (b) => (T(b).pulse[i] ? 'กดอยู่: HIGH' : 'ปล่อย: LOW'), press: (b) => { T(b).pulse[i] = true; }, release: (b) => { T(b).pulse[i] = false; } }, 0.14));
  });

  // speaker grille
  const grill: [THREE.BufferGeometry, V3][] = [];
  for (let r = 0; r < 4; r++) for (let k = 0; k < Math.max(1, r * 6); k++) { const a = (k / Math.max(1, r * 6)) * Math.PI * 2; grill.push([cyl(0.085, 0.085, 0.02, 10), [px(31.1) + Math.cos(a) * r * 0.27, 0.02, pz(18.32) + Math.sin(a) * r * 0.27]]); }
  panel.add(merged(grill, MAT.gloss('#020202')));

  // --- displays
  const RED = new THREE.Color('#ff4a36').multiplyScalar(1.15), DIM = new THREE.Color('#2a0d0b');
  panel.add(mesh(box(8.8, 0.12, 1.75, 0.08), MAT.gloss('#0b0607', 0.18), [px(19.4), 0.06, pz(1.75)]), mesh(box(1.35, 0.12, 1.75, 0.06), MAT.gloss('#0b0607', 0.18), [px(31.1), 0.06, pz(9.2)]), mesh(box(1.35, 0.12, 1.75, 0.06), MAT.gloss('#0b0607', 0.18), [px(31.1), 0.06, pz(11.25)]));
  const cnt = new SevenSeg(8, 1.2, 1.04, RED, DIM); cnt.mesh.position.set(px(15.75), 0.125, pz(1.75)); panel.add(cnt.mesh);
  const bcd = [9.2, 11.25].map((z) => { const d = new SevenSeg(1, 1.2, 1, RED, DIM); d.mesh.position.set(px(31.05), 0.125, pz(z)); panel.add(d.mesh); return d; });
  const unit = [1.35, 2.2].map((z) => { const m = new THREE.Mesh(cyl(0.09, 0.09, 0.06, 12), MAT.glow('#2a0d0b')); m.position.set(px(23.95), 0.04, pz(z)); panel.add(m); return m.material as THREE.MeshBasicMaterial; });

  // logic indicators
  const domeG = lathe([[0, 0.3], [0.09, 0.28], [0.145, 0.2], [0.155, 0]], 14), lampM = new THREE.MeshBasicMaterial(); lampM.toneMapped = false;
  const lamps = new THREE.InstancedMesh(domeG, lampM, 16), halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: haloTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 16);
  const lampOff = new THREE.Color('#1d3a24'), lampOn = new THREE.Color('#4dff7c'), black0 = new THREE.Color(0), tmp = new THREE.Color();
  for (let i = 0; i < 16; i++) { const [x, z] = LED_POS(i); lamps.setMatrixAt(i, m4.makeTranslation(px(x), 0, pz(z))); halo.setMatrixAt(i, m4.makeTranslation(px(x), 0.32, pz(z))); lamps.setColorAt(i, lampOff); halo.setColorAt(i, black0); }
  lamps.raycast = halo.raycast = () => {}; panel.add(lamps, halo);
  const lampV = Array(16).fill(-1);

  root.traverse((o) => { o.userData.device = 'trainer'; });
  root.updateMatrixWorld(true);
  const local = new THREE.Vector3();
  return {
    far(on) { pits.visible = !on; for (const c of collars) c.geometry = on ? collarFar : collar; },
    id: 'trainer', name: 'MCP M21-7000A', root, controls, half: [PANEL.w / 2 + 1, PANEL.d / 2 + 0.5],
    view: { target: new THREE.Vector3(0, hFront, 0), dist: 46, yaw: 0, pitch: 1.02 },
    terminal(id: PointId) {
      const h = holeOf(id), t = TERMINAL.get(id);
      if (h) local.set(board.position.x + h.x, BOARD_T, board.position.z + h.z); else if (t?.device === 'trainer') local.set(px(t.x), t.jack === 'bnc' ? 0.7 : t.jack === 'banana' ? 0.38 : 0.1, pz(t.z)); else return null;
      return { pos: local.clone().applyMatrix4(panel.matrix), dir: new THREE.Vector3(0, 1, 0).applyEuler(panel.rotation) };
    },
    snap(world, max) {
      panel.worldToLocal(local.copy(world));
      const h = nearestHole(local.x - board.position.x, local.z - board.position.z, max);
      let best: PointId | null = h?.id ?? null, bd = h ? Math.hypot(h.x + board.position.x - local.x, h.z + board.position.z - local.z) : max;
      for (const t of TERMINALS) { if (t.device !== 'trainer') continue; const d = Math.hypot(px(t.x) - local.x, pz(t.z) - local.z) - (t.jack === 'hole' ? 0 : 0.35); if (d < bd) { bd = d; best = t.id; } }
      return best;
    },
    sync(b) {
      for (const [o, f] of spin) o.rotation.y = f(b);
      levers.forEach((l, i) => { l.rotation.x = T(b).sw[i] ? -0.36 : 0.36; }); cntLever.rotation.x = T(b).cntExt ? -0.36 : 0.36;
      rocker.rotation.z = T(b).power ? 0.16 : -0.16; rockMat.emissiveIntensity = T(b).power ? 0.75 : 0;
      keys.forEach((k, i) => { k.position.y = T(b).pulse[i] ? 0 : 0.14; });
    },
    render(f: Frame | null, b) {
      const st = f?.stats, on = b.trainer.power && !f?.error;
      let ch = false;
      for (let i = 0; i < 16; i++) { const v = on ? Math.round((st?.[`led${i}`]?.duty ?? 0) * 40) / 40 : 0; if (v === lampV[i]) continue; lampV[i] = v; ch = true; const e = v ? 0.25 + 0.75 * v : 0; lamps.setColorAt(i, tmp.copy(lampOff).lerp(lampOn, e)); halo.setColorAt(i, tmp.copy(lampOn).multiplyScalar(0.3 * e)); }
      if (ch) lamps.instanceColor!.needsUpdate = halo.instanceColor!.needsUpdate = true;
      bcd.forEach((d, k) => { let n = 0; 'abcd'.split('').forEach((c, i) => { if ((st?.[`d${k + 1}${c}`]?.duty ?? 0) > 0.5) n |= 1 << i; }); ch = d.set(on ? segBits(n < 10 ? DIGIT[n] : SEG7[n]) : Array(8).fill(0)) || ch; });
      const m = b.trainer.cntMode, src = b.trainer.cntExt ? f?.counter : { freq: b.trainer.fgFreq, th: 0.5 / b.trainer.fgFreq, tl: 0.5 / b.trainer.fgFreq };
      let s = '';
      if (on && src) { const v = m === 'freq' ? src.freq : src[m] * 1e6; const dec = clamp(6 - Math.max(0, Math.floor(Math.log10(Math.max(v, 1e-9)))), 0, m === 'freq' ? 2 : 1); s = v < 1e8 ? v.toFixed(dec) : '99999999'; }
      ch = cnt.set(segText(s, 8)) || ch;
      unit[0].color.set(on && m === 'freq' ? '#ff4a36' : '#2a0d0b'); unit[1].color.set(on && m !== 'freq' ? '#ff4a36' : '#2a0d0b');
      return ch;
    },
  };
}

let halo_: THREE.Texture | null = null;
export function haloTex() {
  if (halo_) return halo_;
  const { c, g } = canvas(64, 64), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (halo_ = texture(c));
}
export { PITCH, BOARD_T };
