// University electronics laboratory: benches, mains riser, shelf, storage. Mains fittings are scenery;
// nothing in the room lets the user wire mains.
import * as THREE from 'three';
import type { Control } from './device';
import { tag } from './device';
import { MAT, type V3, box, canvas, contactShadow, cyl, grain, label, merged, mesh, roundRect, texture, flatten } from './kit';

export { BENCH } from '../core/place';
import { BENCH } from '../core/place';
const FLOOR = -76;

function laminate() {
  const { c, g } = canvas(512, 512); g.fillStyle = '#b4b8b5'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5200; i++) { g.fillStyle = ['rgba(90,96,98,.16)', 'rgba(255,255,255,.28)', 'rgba(120,112,96,.14)'][i % 3]; g.fillRect((i * 97.13) % 512, (i * 57.71 + i * i * 0.013) % 512, 1 + (i % 3), 1 + (i % 2)); }
  const t = texture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 4); return t;
}
function floorTiles() {
  const { c, g } = canvas(512, 512); g.fillStyle = '#8f9593'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { g.fillStyle = i % 2 ? 'rgba(40,46,48,.10)' : 'rgba(235,238,236,.12)'; g.fillRect((i * 71.3) % 512, (i * 131.7 + i * i * 0.007) % 512, 2, 2); }
  g.strokeStyle = 'rgba(40,44,46,.55)'; g.lineWidth = 3; g.strokeRect(0, 0, 512, 512);
  const t = texture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12, 10); return t;
}
function view() { // bright overcast outside the windows
  const { c, g } = canvas(256, 256), s = g.createLinearGradient(0, 0, 0, 256); s.addColorStop(0, '#dcebf5'); s.addColorStop(0.62, '#f3f7f6'); s.addColorStop(0.63, '#8ea88f'); s.addColorStop(1, '#5f7a62');
  g.fillStyle = s; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 46; i++) { g.fillStyle = `rgba(${70 + (i % 5) * 8},${104 + (i % 7) * 6},${76 + (i % 4) * 6},.8)`; g.beginPath(); g.ellipse((i * 37) % 256, 168 + ((i * 13) % 26), 20, 15, 0, 0, 7); g.fill(); }
  return texture(c);
}

/** lighting environment: ceiling panels, window wall, darker floor */
export function environment(r: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), add = (w: number, h: number, d: number, at: V3, col: string, k = 1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...at); s.add(m); };
  add(20, 12, 20, [0, 2, 0], '#6d7678', 0.62); add(20, 0.1, 20, [0, -3.9, 0], '#4b5052', 0.5);
  for (const x of [-5, 0, 5]) add(1.6, 0.05, 9, [x, 7.8, 0], '#ffffff', 9);
  add(0.05, 5, 11, [-9.8, 3.6, 1], '#dbe9f5', 5.5); add(6, 3, 0.05, [5, 3, 9.8], '#ffe7c4', 1.4);
  const p = new THREE.PMREMGenerator(r), t = p.fromScene(s, 0.03).texture; p.dispose();
  return t;
}

export interface Room { root: THREE.Group; controls: Control[]; paper: (title: string, lines: string[]) => void; update: (dt: number) => boolean }

export function makeRoom(open: (what: 'parts' | 'wires' | 'doc') => void): Room {
  const root = new THREE.Group(), controls: Control[] = [], wall = new THREE.MeshStandardMaterial({ color: '#d9dcd8', roughness: 0.94, normalMap: grain(), normalScale: new THREE.Vector2(0.12, 0.12) });
  const plane = (w: number, h: number, at: V3, rot: V3, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(...at); o.rotation.set(...rot); o.receiveShadow = true; root.add(o); return o; };
  plane(560, 460, [0, FLOOR, 150], [-Math.PI / 2, 0, 0], new THREE.MeshStandardMaterial({ map: floorTiles(), roughness: 0.42 }));
  plane(560, 290, [0, FLOOR + 145, -64], [0, 0, 0], wall); plane(460, 290, [280, FLOOR + 145, 150], [0, -Math.PI / 2, 0], wall); plane(560, 290, [0, FLOOR + 145, 380], [0, Math.PI, 0], wall);
  plane(560, 460, [0, FLOOR + 290, 150], [Math.PI / 2, 0, 0], new THREE.MeshStandardMaterial({ color: '#e6e8e5', roughness: 1 }));
  // window wall on the left
  const out = new THREE.MeshBasicMaterial({ map: view() }), al = MAT.painted('#b9bfc1');
  plane(460, 90, [-280, FLOOR + 45, 150], [0, Math.PI / 2, 0], wall); plane(460, 50, [-280, FLOOR + 265, 150], [0, Math.PI / 2, 0], wall);
  for (let i = 0; i < 4; i++) { plane(112, 150, [-284, FLOOR + 165, -22 + i * 115], [0, Math.PI / 2, 0], out); root.add(mesh(box(6, 152, 4, 0.5), al, [-279, FLOOR + 165, -80 + i * 115])); root.add(mesh(box(4, 4, 112, 0.5), al, [-279, FLOOR + 190, -22 + i * 115])); }
  // ceiling lights, seen from below only: on a narrow screen the view stands above them
  const tube = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (const x of [-130, 20, 170]) for (const z of [20, 190]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(30, 120).rotateX(Math.PI / 2), tube); o.position.set(x, FLOOR + 287, z); root.add(o); }
  // other benches further back in the room
  const steel = MAT.painted('#5c6468'), top2 = MAT.gloss('#c4c8c6', 0.5);
  for (const [x, z] of [[-150, 190], [30, 190], [190, 190], [-150, 310], [30, 310]]) { root.add(mesh(box(150, 3, 70, 0.6), top2, [x, -1.5, z])); const legs: [THREE.BufferGeometry, V3][] = []; for (const a of [-70, 70]) for (const b of [-30, 30]) legs.push([new THREE.BoxGeometry(4, 72, 4), [x + a, -39, z + b]]); root.add(merged(legs, steel)); root.add(mesh(box(42, 20, 14, 0.8), MAT.painted('#cfd3d2'), [x - 20, 10, z - 22]), mesh(box(30, 16, 24, 0.8), MAT.painted('#2c3134'), [x + 30, 8, z - 8])); }

  // --- the bench
  const cx = (BENCH.x0 + BENCH.x1) / 2, w = BENCH.x1 - BENCH.x0, d = BENCH.z1 - BENCH.z0;
  const topM = new THREE.MeshStandardMaterial({ map: laminate(), roughness: 0.48 }), slabTop = mesh(box(w, 3, d, 0.5, 3), MAT.gloss('#5a6164', 0.5), [cx, -1.52, 1]); root.add(slabTop);
  const top = plane(w - 1, d - 1, [cx, 0, 1], [-Math.PI / 2, 0, 0], topM); top.userData.surface = 'bench';
  // antistatic mat with its earth stud
  const matM = new THREE.MeshStandardMaterial({ color: '#33595d', roughness: 0.86, normalMap: grain(), normalScale: new THREE.Vector2(0.2, 0.2) }), rug = new THREE.Mesh(new THREE.ShapeGeometry(roundRect(116, 48, 1.6), 6), matM); rug.rotation.x = -Math.PI / 2; rug.position.set(8, 0.015, 13); rug.receiveShadow = true; rug.userData.surface = 'bench'; root.add(rug, mesh(cyl(0.6, 0.7, 0.25, 20), MAT.chrome(), [64, 0.12, 35]));
  const frame: [THREE.BufferGeometry, V3][] = []; for (const x of [BENCH.x0 + 5, BENCH.x1 - 5]) for (const z of [-28, 30]) frame.push([new THREE.BoxGeometry(4, 72, 4), [x, -39, z]]); frame.push([new THREE.BoxGeometry(w - 10, 6, 2.5), [cx, -8, 32]], [new THREE.BoxGeometry(w - 10, 30, 1.2), [cx, -22, -28]]); root.add(merged(frame, steel));

  // mains riser along the back
  const riser = MAT.painted('#d5d8d6'); root.add(mesh(box(w, 24, 7, 0.8), riser, [cx, 12, -40]));
  const { c: rc, g } = canvas(2048, 240); g.fillStyle = '#d5d8d6'; g.fillRect(0, 0, 2048, 240); g.scale(2048 / (w - 2), 2048 / (w - 2));
  const L = (s: string, x: number, y: number, h: number, col = '#2b3134', al: CanvasTextAlign = 'center', wt = 600) => label(g, s, x, y, h, { color: col, align: al, weight: wt });
  L('220 V~ 50 Hz', 22, 2.6, 1.5); L('อันตราย! ไฟฟ้าแรงดันสูง ใช้โดยผู้ได้รับอนุญาตเท่านั้น', 60, 2.6, 1.2, '#a3221c'); L('โต๊ะปฏิบัติการ 04', 150, 2.6, 1.5); L('CB 16 A', 9, 16.8, 1.1); L('RCD 30 mA', 99.5, 16.8, 1.1); L('หยุดฉุกเฉิน', 165, 18, 1.1, '#a3221c');
  for (const x of [105, 128]) { g.fillStyle = '#f0c52e'; g.beginPath(); g.moveTo(x, 13.4); g.lineTo(x + 2.6, 18); g.lineTo(x - 2.6, 18); g.fill(); L('ϟ', x, 16.3, 2.2, '#15181a'); }
  const rf = new THREE.Mesh(new THREE.PlaneGeometry(w - 2, (240 / 2048) * (w - 2)), new THREE.MeshStandardMaterial({ map: texture(rc), roughness: 0.6 })); rf.position.set(cx, 12.6, -36.48); root.add(rf);
  const x0 = BENCH.x0 + 1, socket: [THREE.BufferGeometry, V3][] = [], holes: [THREE.BufferGeometry, V3, V3?][] = [];
  for (const x of [22, 36, 50, 64, 78, 116, 140]) { socket.push([box(9, 9, 1, 0.5), [x0 + x, 11.5, -36.2]]); for (const s of [-2, 2]) for (const k of [-1, 1]) holes.push([k > 0 ? new THREE.BoxGeometry(0.35, 1.3, 0.1) : cyl(0.32, 0.32, 0.1, 12), [x0 + x + k * 0.95, 11.9 + s, -35.66], k > 0 ? undefined : [Math.PI / 2, 0, 0]]); }
  root.add(merged(socket, MAT.gloss('#f2f3f0', 0.35)), merged(holes, MAT.gloss('#15171a')));
  root.add(mesh(box(5.2, 9.5, 3.4, 0.3), MAT.gloss('#eceeea', 0.4), [x0 + 9, 11.2, -35.4]), mesh(box(1.1, 2.2, 1.6, 0.2), MAT.gloss('#1f2326'), [x0 + 8, 11.8, -33.2], [-0.4, 0, 0]), mesh(box(1.1, 2.2, 1.6, 0.2), MAT.gloss('#1f2326'), [x0 + 10, 11.8, -33.2], [-0.4, 0, 0]), mesh(box(7, 9.5, 3.4, 0.3), MAT.gloss('#eceeea', 0.4), [x0 + 99.5, 11.2, -35.4]), mesh(box(2.2, 2, 1.4, 0.2), MAT.gloss('#2c6e8f'), [x0 + 98.6, 11.8, -33.3], [-0.4, 0, 0]));
  root.add(mesh(box(7, 7, 2.4, 0.4), MAT.gloss('#f0c52e', 0.4), [x0 + 165, 11.4, -35.6]), mesh(cyl(1.6, 1.6, 1.8, 24), MAT.gloss('#26292b'), [x0 + 165, 11.4, -33.8], [Math.PI / 2, 0, 0]), mesh(cyl(2.6, 2.3, 1.2, 30), MAT.gloss('#c3211d', 0.35), [x0 + 165, 11.4, -32.6], [Math.PI / 2, 0, 0]));
  const lamp = (x: number, col: string) => { root.add(mesh(cyl(1, 1, 0.5, 20), MAT.chrome(), [x0 + x, 11.4, -36.1], [Math.PI / 2, 0, 0])); const m = new THREE.Mesh(new THREE.SphereGeometry(0.8, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.3 })); m.position.set(x0 + x, 11.4, -35.85); root.add(m); };
  lamp(152, '#2fbf5f'); lamp(156, '#e0a62a');

  // shelf above the riser
  const post = MAT.painted('#6a7276'), wood = MAT.gloss('#b7a386', 0.6);
  for (const x of [BENCH.x0 + 6, cx, BENCH.x1 - 6]) root.add(mesh(box(3, 34, 3, 0.3), post, [x, 41, -45]), mesh(box(2, 2, 24, 0.3), post, [x, 56.5, -44]));
  root.add(mesh(box(w, 2.2, 25, 0.4), wood, [cx, 58.6, -44]));
  // on the shelf: binders, boxes, a spool rack
  const book = (x: number, h: number, t: number, col: string, title: string) => { root.add(mesh(box(t, h, 20, 0.4), MAT.gloss(col, 0.6), [x, 59.8 + h / 2, -44])); const { c, g: q } = canvas(64, 256); q.fillStyle = '#f2f1ea'; q.fillRect(0, 0, 64, 256); q.translate(32, 128); q.rotate(-Math.PI / 2); label(q, title, 0, 0, 26, { color: '#22282b', weight: 600 }); const s = new THREE.Mesh(new THREE.PlaneGeometry(t * 0.62, h * 0.6), new THREE.MeshStandardMaterial({ map: texture(c), roughness: 0.8 })); s.position.set(x, 60.8 + h / 2, -33.97); root.add(s); };
  ([['#1f4f63', 'ELECTRONICS'], ['#8a3a2c', 'DIGITAL'], ['#2d3337', 'DATA SHEETS'], ['#c08a35', 'LAB SHEETS'], ['#3d6a4c', 'SAFETY']] as const).forEach(([c, t], i) => book(-74 + i * 7.4, 27 + (i % 2) * 2, 6.4, c, t));
  for (const [x, c, s] of [[-24, '#3c4448', 24], [5, '#7e868a', 20], [30, '#3c4448', 26]] as const) root.add(mesh(box(s, 15, 21, 1), MAT.plastic(c), [x, 67.4, -44]), mesh(box(s + 1, 2, 22, 0.6), MAT.plastic('#23282b'), [x, 75.4, -44]), mesh(box(7, 2.2, 0.4, 0.3), MAT.gloss('#f2f1ea'), [x, 67, -33.4]));
  ['#b9211f', '#1b1d1f', '#d9a520', '#1e6fb0', '#2c8a4a'].forEach((c, i) => root.add(mesh(cyl(4.4, 4.4, 4, 28), MAT.gloss(c, 0.5), [55 + i * 6, 64.2, -44], [0, 0, Math.PI / 2]), mesh(cyl(5, 5, 0.6, 28), MAT.plastic('#d8dad6'), [52.8 + i * 6, 64.4, -44], [0, 0, Math.PI / 2])));

  // --- small-parts cabinet: opens the component drawer
  const cab = new THREE.Group(); cab.position.set(-68, 0, -20); cab.rotation.y = 0.28; root.add(cab); cab.add(contactShadow(31, 17, 0.7));
  cab.add(mesh(box(30, 27, 0.8, 0.3), MAT.plastic('#244c8a'), [0, 13.5, -7.2]), mesh(box(0.8, 27, 15, 0.3), MAT.plastic('#244c8a'), [-14.8, 13.5, 0]), mesh(box(0.8, 27, 15, 0.3), MAT.plastic('#244c8a'), [14.8, 13.5, 0]));
  for (let r = 0; r <= 5; r++) cab.add(mesh(box(29.4, 0.5, 14.6, 0.15), MAT.plastic('#244c8a'), [0, 0.4 + r * 5.25, 0]));
  const clear = new THREE.MeshStandardMaterial({ color: '#dfe8ec', roughness: 0.15, transparent: true, opacity: 0.38 }), names = ['R 100', 'R 1k', 'R 10k', 'R 100k', 'C nF', 'C µF', 'L', 'POT', 'LED', '1N4148', '1N4007', 'ZENER', 'NPN', 'PNP', 'MOSFET', 'SW', '74LS', '74LS', '555', 'LM358', '7-SEG', 'BTN', 'SPK', 'BUZZ', 'ETC'];
  const drawers: THREE.Group[] = [], tags = canvas(640, 220); tags.g.fillStyle = '#fbfaf4'; tags.g.fillRect(0, 0, 640, 220); const tagM = new THREE.MeshStandardMaterial({ map: texture(tags.c), roughness: 0.8 });
  for (let i = 0; i < 25; i++) {
    const o = new THREE.Group(), x = -11.6 + (i % 5) * 5.8, y = 24.1 - Math.floor(i / 5) * 5.25; o.position.set(x, y, 0.4); cab.add(o); drawers.push(o);
    const f = mesh(box(5.3, 4.4, 0.35, 0.15), clear, [0, 0, 6.9], [0, 0, 0], false); o.add(f, mesh(box(5.1, 0.3, 13, 0.1), clear, [0, -2, 0], [0, 0, 0], false), mesh(box(1.8, 0.7, 0.7, 0.2), MAT.gloss('#dfe8ec', 0.3), [0, -0.9, 7.3], [0, 0, 0], false));
    const cx0 = (i % 5) * 128, cy0 = Math.floor(i / 5) * 44; label(tags.g, names[i], cx0 + 64, cy0 + 23, 25, { color: '#1c2226', weight: 700 });
    const tg = new THREE.PlaneGeometry(3.7, 1.27), uv = tg.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, (i % 5 + uv.getX(k)) / 5, 1 - (Math.floor(i / 5) + 1 - uv.getY(k)) / 5);
    const t = new THREE.Mesh(tg, tagM); t.position.set(0, 0.9, 7.1); o.add(t);
    const cols = ['#d8bf94', '#1b1c1d', '#c98a3a', '#1d2b4a', '#c2571f']; o.add(merged(Array.from({ length: 9 }, (_, k) => [cyl(0.22, 0.22, 1.1, 8), [((k * 37) % 40) / 10 - 2, -1.6 + (k % 3) * 0.3, ((k * 53) % 100) / 10 - 4.4], [1.57, k, 0]]), MAT.gloss(cols[(i * 3) % 5], 0.5)));
  }
  let pull = 0, want = 0;
  controls.push(tag(cab, { id: 'room.parts', name: 'ตู้เก็บชิ้นส่วน', kind: 'button', undo: false, object: cab, value: () => 'แตะเพื่อเปิดลิ้นชัก', press: () => { want = 1; open('parts'); } }));

  // lead rack on the riser: opens the cable list
  const rack = new THREE.Group(); rack.position.set(74, 0, -33.5); root.add(rack); rack.add(mesh(box(26, 1.2, 3, 0.3), MAT.steel(), [0, 30, -4]));
  ['#c02a2a', '#1c1e20', '#d9a520', '#1e6fb0', '#2c8a4a', '#d5d8d6', '#8a4fa0', '#c02a2a', '#1c1e20'].forEach((c, i) => { const x = -11.4 + i * 2.85, l = 20 + ((i * 7) % 5) * 1.5, curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x - 0.5, 29.4 - l, 0.2), new THREE.Vector3(x - 0.5, 29, 0), new THREE.Vector3(x, 30.9, -1.6), new THREE.Vector3(x + 0.6, 29, 0.2), new THREE.Vector3(x + 0.7, 29.4 - l * 0.93, 0.4)]); rack.add(mesh(new THREE.TubeGeometry(curve, 40, 0.17, 7), MAT.gloss(c, 0.5)), mesh(cyl(0.36, 0.3, 2.6, 12), MAT.gloss(c, 0.45), [x - 0.5, 28.4 - l, 0.2]), mesh(cyl(0.36, 0.3, 2.6, 12), MAT.gloss(c, 0.45), [x + 0.7, 28.4 - l * 0.93, 0.4])); });
  controls.push(tag(rack, { id: 'room.wires', name: 'ราวแขวนสาย', kind: 'button', undo: false, object: rack, value: () => 'แตะเพื่อเลือกสาย', press: () => open('wires') }));

  // worksheet on a clipboard
  const clip = new THREE.Group(); clip.position.set(-52, 0, 17); clip.rotation.y = 0.16; root.add(clip); clip.add(contactShadow(23, 31, 0.5), mesh(box(22.5, 0.35, 31, 0.15), MAT.gloss('#6b4a2e', 0.6), [0, 0.2, 0]), mesh(box(9, 0.8, 2.6, 0.3), MAT.steel(), [0, 0.75, -14]));
  const pc = canvas(840, 1188), pt = texture(pc.c), sheet = new THREE.Mesh(new THREE.PlaneGeometry(21, 29.7), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.92 })); sheet.rotation.x = -Math.PI / 2; sheet.position.y = 0.4; sheet.receiveShadow = true; clip.add(sheet);
  controls.push(tag(clip, { id: 'room.doc', name: 'ใบงาน', kind: 'button', undo: false, object: clip, value: () => 'แตะเพื่ออ่าน', press: () => open('doc') }));
  const paper = (title: string, lines: string[]) => {
    const q = pc.g; q.fillStyle = '#fbfaf5'; q.fillRect(0, 0, 840, 1188); q.fillStyle = '#0c93a8'; q.fillRect(70, 118, 110, 8);
    label(q, 'LABVERSE · ใบงานปฏิบัติการ', 70, 84, 26, { color: '#5a6468', align: 'left' });
    const wrap = (s: string, x: number, y: number, px: number, w: number, col: string, wt: number) => { q.font = `${wt} ${px}px "IBM Plex Sans Thai"`; let cur = ''; const seg = 'Segmenter' in Intl ? [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s)].map((a) => a.segment) : [...s]; for (const k of seg) { q.font = `${wt} ${px}px "IBM Plex Sans Thai"`; if (q.measureText(cur + k).width > w) { label(q, cur, x, y, px, { color: col, align: 'left', weight: wt }); y += px * 1.5; cur = k; } else cur += k; } label(q, cur, x, y, px, { color: col, align: 'left', weight: wt }); return y + px * 1.6; };
    let y = wrap(title, 70, 190, 50, 700, '#14191c', 700) + 12;
    for (const s of lines) { if (y > 1080) break; y = wrap(s, 70, y, 27, 700, '#333b3f', 400) + 6; }
    pt.needsUpdate = true;
  };
  paper('โต๊ะทดลองอิสระ', ['ต่อวงจรได้ตามต้องการ เลือกการทดลองได้จากคลังการทดลอง']);

  // one drawer slides; the rest of the room stands still
  const open6 = drawers[6]; flatten(cab, [open6]); flatten(open6); flatten(rack); flatten(clip); flatten(root, [cab, rack, clip]);
  return { root, controls, paper, update(dt) { if (Math.abs(want - pull) < 1e-3 && !want) return false; pull += (want - pull) * Math.min(1, dt * 7); drawers[6].position.z = 0.4 + pull * 6; if (pull > 0.985) want = 0; return true; } };
}
