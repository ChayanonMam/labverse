// Hantek DSO4104B digital twin: body, front panel controls, connectors and screen.
// Control positions were read off the figure in the user manual (Approximation, about +-3 mm).
import * as THREE from 'three';
import { type Bench, defaultScope } from '../core/types';
import type { Frame } from '../engine/protocol';
import { type Control, type Device, clamp } from './device';
import { MAT, box, canvas, contactShadow, cyl, label, mesh, roundRect, slab, texture } from './kit';
import { Front, screen, tilted } from './front';
import { CH_COL, SH, SW, centre, drawScope, menuOf, setLevel, setTime, setV } from './scopescreen';
import { fmt } from '../core/parts';
import { ops } from '../state/ops';

const W = 31.8, H = 14.4, D = 11, FOOT = 0.9, LEAN = 0.07;

function print(res: number) {
  const { c, g } = canvas(W * res, H * res); g.scale(res, res); g.fillStyle = '#dfe1e0'; g.fillRect(0, 0, W, H);
  const rr = (x: number, y: number, w: number, h: number, r: number, col: string) => { g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  rr(0.35, 0.45, 18.6, 13.4, 0.5, '#15181a'); // dark screen surround
  rr(19.7, 0.6, 11.6, 4.3, 0.35, '#c9cccb'); rr(19.7, 5.0, 11.6, 5.75, 0.35, '#d3d6d5'); rr(25.0, 0.6, 2.6, 4.3, 0.3, '#b4b8b8'); rr(27.7, 0.6, 1.95, 4.3, 0.3, '#a8adad');
  const T = (s: string, x: number, y: number, h: number, o: object = {}) => label(g, s, x, y, h, { color: '#24292b', weight: 600, ...o });
  T('DSO4104B', 1.3, 0.98, 0.5, { color: '#f1f3f3', align: 'left', weight: 700 }); T('4 CH OSCILLOSCOPE', 5.4, 0.98, 0.25, { color: '#aeb6b9', align: 'left' }); T('100 MHz  1 GSa/s', 16.85, 0.98, 0.27, { color: '#aeb6b9', align: 'right' });
  T('V0', 20.75, 0.42 + 0.18, 0.26); T('MENU', 23.35, 0.62, 0.24); T('HORIZONTAL', 26.3, 0.42 + 0.18, 0.21); T('TRIGGER', 28.65, 0.6, 0.21); T('VERTICAL', 25.4, 4.98, 0.24);
  T('◂  POSITION  ▸', 26.3, 2.42, 0.17); T('SEC/DIV', 26.3, 4.62, 0.18); T('LEVEL', 28.65, 2.32, 0.17);
  for (const x of [21.2, 24.0, 26.7, 29.5]) { T('POSITION', x, 6.62, 0.16); T('VOLTS/DIV', x, 10.45, 0.18); }
  [21.5, 23.7, 25.9, 28.1].forEach((x, i) => { g.strokeStyle = CH_COL[i]; g.lineWidth = 0.09; g.beginPath(); g.arc(x, 12.2, 0.9, 0, 7); g.stroke(); T(`${i + 1}`, x + 0.95, 13.25, 0.42, { weight: 700 }); }); T('EXT TRIG', 30.35, 13.45, 0.2); T('1 MΩ ∥ 20 pF   300 Vrms CAT I', 24.8, 13.85, 0.17);
  T('USB', 5.35, 12.35, 0.2, { color: '#aeb6b9' }); T('PROBE COMP  2 Vpp 1 kHz', 9.35, 13.35, 0.17, { color: '#aeb6b9' }); T('⏚', 10.35, 12.3, 0.3, { color: '#aeb6b9' });
  g.strokeStyle = '#4c5357'; g.lineWidth = 0.03; g.strokeRect(2.9, 11.5, 14.8, 1.55);
  return texture(c);
}

export function makeScope(res: number): Device {
  const root = new THREE.Group(), body = tilted(root, 0.17, D / 2, 11, 2.4, MAT.plastic('#4a5154')), F = new Front('scope', W, H, res), P = F.panel, shell = MAT.plastic('#d8dad9', 0.55), S = (b: Bench) => b.scope;
  // body: tapered case, feet, handle, rear vents
  const side = new THREE.Shape(); side.moveTo(-D / 2 + 0.9, 0); side.lineTo(D / 2 - 0.35, 0); side.lineTo(D / 2 - 0.35 - H * LEAN, H - 0.15); side.quadraticCurveTo(D / 2 - 1.2, H, D / 2 - 2, H); side.lineTo(-D / 2 + 1.8, H - 0.5); side.quadraticCurveTo(-D / 2 + 0.6, H - 0.8, -D / 2 + 0.5, H - 2);
  const bg = new THREE.ExtrudeGeometry(side, { depth: W - 0.7, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 4 }); bg.rotateY(-Math.PI / 2); bg.translate(W / 2 - 0.35, FOOT, 0);
  root.add(contactShadow(W, D, 0.7)); body.add(mesh(bg, shell)); for (const x of [-12.5, 12.5]) body.add(mesh(box(3.6, FOOT + 0.2, 7, 0.3), MAT.rubber('#4a5154'), [x, FOOT / 2, 0]));
  body.add(mesh(box(13, 0.7, 1.6, 0.3), MAT.plastic('#4a5154'), [0, H + FOOT + 1.15, -1.6]), mesh(box(1.2, 1.5, 1.6, 0.3), MAT.plastic('#4a5154'), [-6.2, H + FOOT + 0.5, -1.6]), mesh(box(1.2, 1.5, 1.6, 0.3), MAT.plastic('#4a5154'), [6.2, H + FOOT + 0.5, -1.6]));
  F.stand(body, FOOT, D / 2 + 0.05, LEAN);
  P.add(mesh(slab(roundRect(W, H, 0.7), 0.5, 0.12, 3), shell, [0, -0.5, 0]));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.25, H - 0.25).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: print(res), roughness: 0.55 })); face.position.y = 0.012; face.receiveShadow = true; P.add(face);
  // screen
  const { c, g } = canvas(SW, SH, true), scr = screen(15.24, 9.14, c); F.put(mesh(box(15.9, 0.12, 9.75, 0.06), MAT.gloss('#050607', 0.2)), 9.05, 5.95, 0.04); F.put(scr.o, 9.05, 5.95, 0.108);
  let last: Frame | null = null, boot = 0, was = false, lastT = 0, shown: unknown = null, shownF: unknown = null;

  // --- keys
  const menu = (m: string) => (b: Bench) => { const s = S(b); if (!s.power) return; if ((m === 'help' || m === 'utility') && s.menu === m) s.menu = 'ch'; else s.menu = m; s.page = 0; s.hide = false; };
  const on = (f: (b: Bench) => void) => (b: Bench) => { if (S(b).power) f(b); };
  const grey = { bg: '#6d7579', fg: '#ffffff' }, k = (id: string, x: number, z: number, text: string | string[], name: string, press: (b: Bench) => void, o = {}) => F.key(x, z, { id: `s.${id}`, text, name, press, w: 1.35, h: 0.85, px: 0.25, ...grey, ...o });
  k('toggle', 18.2, 2.0, '◂▸', 'ซ่อน/แสดงเมนู', on((b) => { S(b).hide = !S(b).hide; }), { w: 0.95, h: 0.95, bg: '#33393c', px: 0.34 });
  for (let i = 0; i < 5; i++) k(`f${i + 1}`, 18.2, 3.35 + i * 1.33, `F${i + 1}`, `ปุ่มเมนู F${i + 1}`, on((b) => { if (S(b).hide) { S(b).hide = false; return; } menuOf(b, last).items[S(b).page * 5 + i]?.go?.(); if (S(b).menu === 'default') { b.scope = { ...defaultScope(), power: true }; } }), { w: 0.95, h: 0.95, bg: '#33393c', px: 0.34, value: (b: Bench) => { const it = S(b).power && !S(b).hide ? menuOf(b, last).items[S(b).page * 5 + i] : null; return it ? `${it.l}${it.v ? `: ${it.v}` : ''}` : ''; } });
  k('page', 18.2, 10.0, '▼', 'เมนูหน้าถัดไป', on((b) => { S(b).page = (S(b).page + 1) % Math.max(1, Math.ceil(menuOf(b, last).items.length / 5)); }), { w: 0.95, h: 0.95, bg: '#33393c', px: 0.34 });
  k('default', 22.5, 1.47, 'Default', 'คืนค่าเริ่มต้น', on((b) => { b.scope = { ...defaultScope(), power: true }; })); k('help', 24.2, 1.47, 'Help', 'วิธีใช้ย่อ', menu('help'));
  k('utility', 20.75, 2.9, 'Utility', 'ข้อมูลระบบ', menu('utility')); k('cursors', 22.5, 2.9, 'Cursors', 'เคอร์เซอร์', on((b) => { menu('cursor')(b); if (S(b).cursor.mode === 'off') S(b).cursor.mode = 'time'; })); k('meas', 24.2, 2.9, 'Meas', 'การวัดอัตโนมัติ', menu('meas'));
  k('save', 22.5, 4.2, ['Save', 'Recall'], 'บันทึก', menu('save')); k('display', 24.2, 4.2, 'Display', 'การแสดงผล', menu('display'));
  k('trigmenu', 28.65, 2.95, ['Trig', 'Menu'], 'เมนูทริกเกอร์', menu('trig')); k('force', 28.65, 4.2, ['Force', 'Trig'], 'บังคับทริกเกอร์', on(() => ops.force()));
  const run = k('run', 30.5, 1.7, ['Run', 'Stop'], 'Run / Stop', on((b) => { S(b).run = S(b).run === 'stop' ? 'run' : 'stop'; }), { bg: '#f1f3f3', fg: '#1a1d1f', lit: '#36e06d', w: 1.3, value: (b: Bench) => ({ run: 'กำลังทำงาน', stop: 'หยุด', single: 'รอสัญญาณ' })[S(b).run] });
  const single = k('single', 30.5, 2.95, 'Single', 'จับครั้งเดียว', on((b) => { S(b).run = 'single'; ops.arm(); }), { bg: '#f1f3f3', fg: '#1a1d1f', lit: '#f6be68', w: 1.3 });
  k('auto', 30.5, 4.2, ['Auto', 'Scale'], 'ปรับสเกลอัตโนมัติ', on(() => ops.autoscale()), { bg: '#f1f3f3', fg: '#1a1d1f', w: 1.3 });
  const XS = [21.2, 24.0, 26.7, 29.5];
  const chs = XS.map((x, i) => k(`k${i + 1}`, x, 7.45, `${i + 1}`, `ช่อง CH${i + 1}`, on((b) => { const s = S(b), c = s.ch[i]; if (!c.on) c.on = true; else if (s.sel === i && s.menu === 'ch') { c.on = false; return; } s.sel = i; s.menu = 'ch'; s.page = 0; s.hide = false; }), { w: 0.95, h: 0.95, bg: '#f1f3f3', fg: '#1a1d1f', px: 0.42, lit: CH_COL[i], value: (b: Bench) => (S(b).ch[i].on ? 'เปิด' : 'ปิด') }));
  const mathK = k('math', 22.6, 7.45, 'Math', 'คณิตศาสตร์', on((b) => { const s = S(b); if (s.menu === 'math' && s.math.on) s.math.on = false; else { s.math.on = true; menu('math')(b); } }), { w: 0.95, h: 0.75, bg: '#f1f3f3', fg: '#1a1d1f', px: 0.26, lit: '#ff9a4a' });

  // --- knobs
  const spin: [THREE.Object3D, () => number][] = [], angle: Record<string, number> = {};
  const dial = (id: string, x: number, z: number, r: number, name: string, turn: NonNullable<Control['turn']>, value: Control['value'], press?: Control['press'], pitch = 7) => { const o = F.dial(x, z, r, r > 0.7 ? 1.0 : 0.85, { id: `s.${id}`, name, pitch, turn: (b, n, f) => { angle[id] = (angle[id] ?? 0) - n * 0.3; o.rotation.y = angle[id]; if (S(b).power) turn(b, n, f); }, value: (b) => (S(b).power ? (value?.(b) ?? '') : 'เครื่องปิดอยู่'), press: press && on(press) }); spin.push([o, () => angle[id] ?? 0]); };
  dial('v0', 20.75, 1.47, 0.55, 'ปุ่มหมุน V0', (b, n) => menuOf(b, last).turn?.(n), (b) => menuOf(b, last).v0 ?? 'ไม่ใช้ในเมนูนี้', (b) => menuOf(b, last).push?.(), 12);
  dial('hpos', 26.3, 1.52, 0.55, 'ตำแหน่งแนวนอน', (b, n, f) => { const s = S(b); s.hpos = +(s.hpos - n * s.sdiv * (f ? 0.02 : 0.1)).toPrecision(5); s.hpos = clamp(s.hpos, -40 * s.sdiv, 1000 * s.sdiv); if (Math.abs(s.hpos) < s.sdiv * 1e-3) s.hpos = 0; }, (b) => fmt(S(b).hpos, 's', 4), (b) => { S(b).hpos = 0; });
  dial('sdiv', 26.3, 3.6, 0.62, 'SEC/DIV', (b, n) => setTime(S(b), Math.sign(n)), (b) => `${fmt(S(b).sdiv, 's')}/div`, (b) => { S(b).zoom = S(b).zoom > 1 ? 1 : 10; }, 16);
  dial('level', 28.65, 1.52, 0.5, 'ระดับทริกเกอร์', (b, n, f) => setLevel(S(b), n, f ? 0.02 : 0.1), (b) => fmt(S(b).trig.level, 'V'), (b) => { if (!centre(S(b), last)) S(b).trig.level = 0; });
  XS.forEach((x, i) => {
    dial(`pos${i + 1}`, x, 5.85, 0.52, `ตำแหน่ง CH${i + 1}`, (b, n, f) => { const c = S(b).ch[i]; c.pos = +clamp(c.pos + n * (f ? 0.02 : 0.1), -10, 10).toFixed(2); }, (b) => `${S(b).ch[i].pos.toFixed(2)} div`, (b) => { S(b).ch[i].pos = 0; });
    dial(`v${i + 1}`, x, 9.25, 0.85, `VOLTS/DIV CH${i + 1}`, (b, n, f) => setV(S(b), i, f || S(b).ch[i].fine ? n : Math.sign(n), f), (b) => `${fmt(S(b).ch[i].vdiv, 'V')}/div (${S(b).ch[i].probe}X)`, undefined, 16);
  });

  // power key, USB, probe compensation posts, connectors
  const pw = new THREE.MeshStandardMaterial({ color: '#3a4246', roughness: 0.4, emissive: '#36e06d', emissiveIntensity: 0 }), pk = new THREE.Group(); pk.add(mesh(cyl(0.55, 0.58, 0.3, 32), MAT.gloss('#24292c'), [0, 0.15, 0]), mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 28, 5).rotateX(-Math.PI / 2).rotateY(2.2), pw, [0, 0.31, 0]), mesh(box(0.06, 0.03, 0.3, 0.01, 1), pw, [0, 0.315, -0.2]));
  F.add(pk, 1.65, 12.3, { id: 's.power', name: 'ปุ่มเปิดเครื่อง', kind: 'button', value: (b) => (S(b).power ? 'เปิดอยู่' : 'ปิดอยู่'), press: (b) => { S(b).power = !S(b).power; } });
  F.put(mesh(box(1.5, 0.12, 0.75, 0.04), MAT.steel()), 7.0, 12.3, 0.03); F.put(mesh(box(1.25, 0.05, 0.28, 0.02, 1), MAT.gloss('#e8eaea')), 7.0, 12.2, 0.09);
  for (const [id, x] of [['s.cal', 9.0], ['s.calg', 9.75]] as const) { const t = new THREE.Group(); t.add(mesh(box(0.34, 0.5, 0.09, 0.03, 1), MAT.brass(), [0, 0.25, 0])); t.traverse((o) => { o.userData.terminal = id; }); F.put(t, x, 12.3); }
  F.jacks(); F.done(); root.traverse((o) => { o.userData.device = 'scope'; });

  return {
    id: 'scope', name: 'Hantek DSO4104B', root, controls: F.controls, half: [W / 2 + 0.2, D / 2 + 0.6],
    view: { target: new THREE.Vector3(0, 8.6, 5), dist: 34, yaw: 0, pitch: 0.6 },
    screen: c, mirror: { w: SW, h: SH, draw: (x) => x.drawImage(c, 0, 0) }, terminal: (id) => F.terminal(id),
    sync(b) { const s = S(b); if (s.power && !was) boot = 1; was = s.power; pw.emissiveIntensity = s.power ? 1.2 : 0.05; chs.forEach((c, i) => c.lamp(s.power && s.ch[i].on)); mathK.lamp(s.power && s.math.on); run.lamp(s.power && s.run === 'run'); single.lamp(s.power && s.run === 'single'); for (const [o, a] of spin) o.rotation.y = a(); },
    render(f, b, dt) {
      last = f; const key = F.tick(dt); const s = S(b); if (boot > 0) boot = Math.max(0, boot - dt * 0.9);
      const now = performance.now(), fresh = f?.scope !== shownF && now - lastT > 33;
      if (!(boot > 0) && s === shown && !(s.power && fresh)) return key;
      lastT = now; shown = boot > 0 ? null : s; shownF = f?.scope; drawScope(g, b, f, boot); scr.t.needsUpdate = true; return true;
    },
  };
}
