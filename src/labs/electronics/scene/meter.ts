// Generic analog multimeter: moving-coil needle, rotary range switch, ohm-zero thumbwheel.
import * as THREE from 'three';

import { METER_RANGES, OHM_MID, RANGE, deflection } from '../core/meterRanges';
import { CAL } from '../core/calibration';
import { TERMINALS } from '../core/points';
import { type Control, type Device, clamp, tag } from './device';
import { MAT, bananaJack, box, canvas, contactShadow, cyl, knob, label, mesh, roundRect, slab, texture } from './kit';

const W = 9.6, D = 14.6, H = 3.2, TILT = 0.17;
const PIV = [4.8, 6.35] as const, SPAN = Math.PI / 4, SEL = [4.8, 9.95] as const;
const px = (x: number) => x - W / 2, pz = (z: number) => z - D / 2;
/** needle angle from straight up, clockwise */
const ang = (d: number) => (d * 2 - 1) * SPAN;
const STEP = 360 / 20;
const rangeAngle = (i: number) => ((i * STEP - 180 + STEP / 2) * Math.PI) / 180;

function scaleFace(res: number) {
  const w = 8.5, h = 5.3, { c, g } = canvas(w * res, h * res);
  g.scale(res, res); g.fillStyle = '#f3f1e8'; g.fillRect(0, 0, w, h);
  const cx = PIV[0] - 0.55, cy = PIV[1] - 0.6, K = '#1b1c1e', R = '#b3261e', G = '#1d6b3a';
  const at = (d: number, r: number) => [cx + Math.sin(ang(d)) * r, cy - Math.cos(ang(d)) * r] as const;
  const arc = (r: number, col: string) => { g.strokeStyle = col; g.lineWidth = 0.02; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2 - SPAN, -Math.PI / 2 + SPAN); g.stroke(); };
  const tick = (d: number, r: number, l: number, col: string, wd = 0.02) => { const a = at(d, r), b = at(d, r + l); g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); };
  const txt = (s: string, d: number, r: number, px: number, col: string) => { const [x, y] = at(d, r); g.save(); g.translate(x, y); g.rotate(ang(d)); label(g, s, 0, 0, px, { color: col, weight: 600 }); g.restore(); };
  // ohms: deflection = 1 / (1 + R / mid)
  const ohm = (r: number) => 1 / (1 + r / OHM_MID);
  arc(4.55, G);
  for (const [a, b, s] of [[0, 5, 0.5], [5, 10, 1], [10, 20, 1], [20, 50, 5], [50, 100, 10], [100, 200, 50], [200, 500, 100]]) for (let r = a; r <= b + 1e-9; r += s) tick(ohm(r), 4.55, 0.11, G);
  for (const r of [0, 1, 2, 5, 10, 20, 30, 50, 100, 200, 500, 1000]) { tick(ohm(r), 4.55, 0.19, G, 0.03); txt(r === 1000 ? '1k' : `${r}`, ohm(r), 4.87, 0.21, G); }
  tick(0, 4.55, 0.19, G, 0.03); txt('∞', 0, 4.87, 0.27, G); txt('Ω', 1.055, 4.68, 0.3, G);
  // mirror band and linear DC scale
  g.strokeStyle = '#c9ced1'; g.lineWidth = 0.13; g.beginPath(); g.arc(cx, cy, 4.33, -Math.PI / 2 - SPAN, -Math.PI / 2 + SPAN); g.stroke();
  arc(4.12, K);
  for (let i = 0; i <= 50; i++) tick(i / 50, 4.12, i % 5 ? -0.09 : -0.17, K, i % 5 ? 0.018 : 0.03);
  for (let i = 0; i <= 10; i += 2) { txt(`${i * 25}`, i / 10, 3.78, 0.2, K); txt(`${i * 5}`, i / 10, 3.54, 0.2, K); txt(`${i}`, i / 10, 3.3, 0.2, K); }
  txt('DC', -0.055, 3.95, 0.2, K); txt('V·A', 1.06, 3.95, 0.2, K);
  arc(2.98, R); for (let i = 0; i <= 50; i++) tick(i / 50, 2.98, i % 5 ? 0.07 : 0.14, R, i % 5 ? 0.018 : 0.03);
  for (let i = 0; i <= 10; i += 2) txt(`${i}`, i / 10, 2.8, 0.18, R); txt('AC', -0.075, 2.95, 0.2, R); txt('V', 1.065, 2.95, 0.2, R);
  label(g, 'LABVERSE', cx, 3.55, 0.34, { color: K, weight: 700 }); label(g, 'ANALOG MULTIMETER', cx, 3.88, 0.17, { color: K });
  label(g, 'DC 20 kΩ/V   AC 8 kΩ/V', cx, 4.15, 0.17, { color: '#555' });
  return texture(c);
}
function bodyFace(res: number) {
  const { c, g } = canvas((W - 0.3) * res, 8.0 * res); g.scale(res, res);
  g.fillStyle = '#22262a'; g.fillRect(0, 0, W, 9);
  const ox = SEL[0] - 0.15, oy = SEL[1] - 6.45, C = { dcv: '#f1efe8', acv: '#ef7467', dca: '#8fc7e8', ohm: '#86d39b', off: '#f1efe8' };
  METER_RANGES.forEach((r, i) => {
    const a = rangeAngle(i), s = Math.sin(a), q = -Math.cos(a);
    g.strokeStyle = C[r.kind]; g.lineWidth = 0.05; g.beginPath(); g.moveTo(ox + s * 1.72, oy + q * 1.72); g.lineTo(ox + s * 1.92, oy + q * 1.92); g.stroke();
    label(g, r.label, ox + s * 2.42, oy + q * 2.25, r.label.length > 4 ? 0.24 : 0.28, { color: C[r.kind], weight: 600 });
  });
  for (const [s, i, r, k] of [['DCV', 3, 3.35, 'dcv'], ['DCmA', 8, 3.5, 'dca'], ['Ω', 13.2, 3.4, 'ohm'], ['ACV', 17.8, 3.4, 'acv']] as const) { const a = rangeAngle(i); label(g, s, ox + Math.sin(a) * r, oy - Math.cos(a) * r, 0.34, { color: C[k], weight: 700 }); }
  label(g, '−COM', 1.85, 7.65, 0.26, { weight: 600 }); label(g, '+  V·Ω·mA', 7.05, 7.65, 0.26, { weight: 600, color: '#ef7467' });
  label(g, '0 Ω ADJ', 8.45, 0.55, 0.22, {});
  label(g, 'FUSE 0.5A', 4.65, 7.65, 0.2, { color: '#b8bcbf' });
  return texture(c);
}

export function makeMeter(res: number): Device {
  const root = new THREE.Group(), body = new THREE.Group(), controls: Control[] = [];
  body.rotation.x = TILT; body.position.y = Math.sin(TILT) * (D / 2) + 0.05; root.add(body, contactShadow(W, D, 0.7));
  const shell = MAT.plastic('#22262a', 0.6);
  body.add(mesh(slab(roundRect(W, D, 0.9), H, 0.28, 4), shell));
  body.add(mesh(slab(roundRect(W + 0.24, D + 0.24, 1), 1.3, 0.2, 3), MAT.rubber('#c9862c'), [0, 0.6, 0]));
  root.add(mesh(box(6, 0.25, 0.5, 0.1), shell, [0, 0.9, -D / 2 + 1.4], [0.9, 0, 0]));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, 8.0), new THREE.MeshStandardMaterial({ map: bodyFace(res), roughness: 0.55, transparent: true }));
  face.rotation.x = -Math.PI / 2; face.position.set(0, H + 0.006, pz(6.45 + 4.0)); face.receiveShadow = true; body.add(face);
  // recessed scale behind glass
  body.add(mesh(slab(roundRect(9.0, 5.85, 0.45), 0.34, 0.08), MAT.plastic('#101214', 0.5), [0, H - 0.02, pz(3.3)]));
  const dial = scaleFace(res * 1.6), sc = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 5.3), new THREE.MeshStandardMaterial({ map: dial, roughness: 0.8 }));
  sc.rotation.x = -Math.PI / 2; sc.position.set(0, H + 0.325, pz(3.25)); sc.receiveShadow = true; body.add(sc);
  const needle = new THREE.Group(); needle.position.set(px(PIV[0]), H + 0.4, pz(PIV[1])); // the centre the scale is drawn around
  needle.add(mesh(new THREE.BoxGeometry(0.028, 0.012, 3.75), MAT.gloss('#a01717'), [0, 0, -2.62]), mesh(new THREE.BoxGeometry(0.07, 0.014, 0.6), MAT.gloss('#111'), [0, 0, -0.5]));
  needle.traverse((o) => { o.userData.moves = true; }); body.add(needle, mesh(slab(roundRect(4.6, 0.95, 0.35), 0.24, 0.06), MAT.plastic('#101214', 0.5), [0, H + 0.33, pz(5.72)]), mesh(cyl(0.2, 0.2, 0.06, 20), MAT.steel(), [0, H + 0.59, pz(5.72)]));
  const glass = new THREE.Mesh(box(8.7, 0.09, 5.5, 0.04), MAT.glass()); glass.position.set(0, H + 0.62, pz(3.25)); glass.raycast = () => {}; body.add(glass);
  for (const x of [-1, 1]) for (const s of [0, 1]) body.add(mesh(s ? box(0.14, 0.38, 5.7, 0.05) : box(8.9, 0.38, 0.14, 0.05), MAT.plastic('#101214', 0.5), s ? [x * 4.4, H + 0.46, pz(3.25)] : [0, H + 0.46, pz(3.25) + x * 2.8]));

  const sel = new THREE.Group(); sel.add(knob(1.45, 0.75, { color: '#111315', pointer: '#f4f4f0', flutes: 28 }), mesh(box(0.55, 0.45, 2.7, 0.18), MAT.plastic('#0d0f10'), [0, 0.95, 0]), mesh(box(0.09, 0.03, 0.9, 0.01, 1), MAT.gloss('#f4f4f0'), [0, 1.18, -0.8]));
  sel.position.set(px(SEL[0]), H, pz(SEL[1])); body.add(sel);
  const keys = METER_RANGES.map((r) => r.key), names = { off: 'OFF', dcv: 'DC V', acv: 'AC V', dca: 'DC A', ohm: 'Ω' };
  controls.push(tag(sel, { id: 'd.range', name: 'สวิตช์เลือกย่าน', kind: 'knob', object: sel, pitch: 16, value: (b) => { const r = RANGE.get(b.meter.range)!; return r.kind === 'off' ? 'OFF' : `${names[r.kind]} ${r.label}`; }, turn: (b, n) => { b.meter.range = keys[(keys.indexOf(b.meter.range) + Math.sign(n) + 20) % 20]; } }));
  const zero = new THREE.Group(); zero.add(knob(0.5, 0.35, { color: '#111315', flutes: 16, pointer: '#f4f4f0' })); zero.position.set(px(8.6), H, pz(7.75)); body.add(zero);
  controls.push(tag(zero, { id: 'd.zero', name: 'ปรับศูนย์โอห์ม', kind: 'knob', object: zero, pitch: 3, value: (b) => `${((b.meter.zero - 1) * 100).toFixed(1)} %`, turn: (b, n, fine) => { b.meter.zero = clamp(+(b.meter.zero + n * (fine ? 0.0005 : 0.002)).toFixed(4), 0.88, 1.12); } }));
  for (const t of TERMINALS) if (t.device === 'meter') { const j = bananaJack(t.color === 'red' ? '#b8201f' : '#151719'); j.position.set(px(t.x), H - 0.02, pz(t.z)); j.scale.set(0.95, 0.6, 0.95); j.traverse((o) => { o.userData.terminal = t.id; }); body.add(j); }

  body.updateMatrix();
  root.traverse((o) => { o.userData.device = 'meter'; });
  let th = 0, vel = 0, goal = 0;
  return {
    id: 'meter', name: 'มัลติมิเตอร์แบบเข็ม', root, controls, half: [W / 2 + 0.3, D / 2 + 0.3],
    view: { target: new THREE.Vector3(0, 3, 0.2), dist: 27, yaw: 0, pitch: 1.1 },
    mirror: { w: 680, h: 424, draw(g) { g.drawImage(dial.image as HTMLCanvasElement, 0, 0, 680, 424); g.save(); g.scale(80, 80); g.translate(PIV[0] - 0.55, PIV[1] - 0.6); g.rotate(-needle.rotation.y); g.strokeStyle = '#a01717'; g.lineWidth = 0.035; g.beginPath(); g.moveTo(0, -0.6); g.lineTo(0, -4.5); g.stroke(); g.restore(); } },
    terminal(id) { const t = TERMINALS.find((x) => x.id === id && x.device === 'meter'); return t ? { pos: new THREE.Vector3(px(t.x), H + 0.36, pz(t.z)).applyMatrix4(body.matrix), dir: new THREE.Vector3(0, 1, 0).applyEuler(body.rotation) } : null; },
    sync(b) { sel.rotation.y = -rangeAngle(keys.indexOf(b.meter.range)); zero.rotation.y = -(b.meter.zero - 1) * 20; },
    render(f, b, dt) {
      const r = RANGE.get(b.meter.range)!, s = f?.stats?.dmm;
      if (f?.stats || f?.error) goal = s && !f?.error ? deflection(r, s.mean, s.abs, b.meter.zero, b.meter.fuse) + (b.sim.realistic && r.kind !== 'off' ? CAL.meterFs * (r.kind === 'ohm' ? 0.3 : 1) : 0) : r.kind === 'ohm' ? 0 : 0;
      const g = clamp(goal, -0.05, 1.07), w = 2 * Math.PI * 1.1;
      // coil and spring: second order, slightly under-damped (Approximation)
      for (let left = Math.min(dt, 0.1); left > 0; left -= 0.004) { const h = Math.min(0.004, left); vel += (w * w * (g - th) - 2 * 0.72 * w * vel) * h; th += vel * h; }
      if (th < -0.05) { th = -0.05; vel = 0; } if (th > 1.07) { th = 1.07; vel = 0; }
      const a = -ang(th), moved = Math.abs(a - needle.rotation.y) > 1e-5;
      needle.rotation.y = a;
      return moved;
    },
  };
}
