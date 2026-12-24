// Procedural models of the loose components. Pins are given in a frame whose y = 0 is the surface the
// part stands on; bodies are built around the leads so any hole spacing works.
import * as THREE from 'three';
import type { Bench, Part } from '../core/types';
import { LED_COLORS, PARTS, SEG_PIN, colorBands, fmt } from '../core/parts';
import type { Stat } from '../core/parts';
import { PITCH } from '../core/board';
import { type Control, clamp, tag } from './device';
import { SevenSeg } from './seg7';
import { haloTex } from './trainer';
import { MAT, box, canvas, cyl, label, lathe, merged, mesh, texture, type V3 } from './kit';

export interface PartModel { root: THREE.Group; controls: Control[]; /** lead tips, for picking one lead */ leads: THREE.Object3D[]; /** switch position, button, wiper */ pose?: (state: number) => void; render?: (s: Record<string, Stat> | null | undefined, live: boolean) => boolean }
const U = new THREE.Vector3(0, 1, 0), v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function wire(pts: THREE.Vector3[], r = 0.03, mat: THREE.Material = MAT.tin()) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return mesh(new THREE.TubeGeometry(c, pts.length * 5, r, 7), mat);
}
/** leads from both holes up to a body lying at height y; returns the body frame */
function lying(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, len: number, y: number) {
  const d = b.clone().sub(a).setY(0), L = d.length(), dir = L > 1e-3 ? d.clone().normalize() : v3(1, 0, 0), body = new THREE.Group();
  const leads: THREE.Mesh[] = [];
  if (L > len + 0.12) {
    const m = a.clone().add(b).multiplyScalar(0.5).setY(y), k = 0.07;
    for (const [p, s] of [[a, -1], [b, 1]] as const) leads.push(wire([v3(p.x, p.y - 0.45, p.z), v3(p.x, y - k * 2, p.z), v3(p.x, y - k, p.z), p.clone().setY(y).addScaledVector(dir, -s * k), m.clone().addScaledVector(dir, s * len * 0.45)]));
    body.position.copy(m);
  } else { // standing: the far lead loops over the top
    const top = a.y + len + 0.35, h = a.y + 0.2 + len / 2;
    leads.push(wire([v3(a.x, a.y - 0.45, a.z), v3(a.x, h, a.z)]), wire([v3(a.x, h, a.z), v3(a.x, top - 0.08, a.z), a.clone().setY(top).addScaledVector(dir, L * 0.5), b.clone().setY(top - 0.1), v3(b.x, b.y - 0.45, b.z)]));
    body.position.set(a.x, h, a.z); body.quaternion.setFromUnitVectors(v3(1, 0, 0), U); g.add(body, ...leads); return { body, leads };
  }
  body.quaternion.setFromUnitVectors(v3(1, 0, 0), dir); g.add(body, ...leads);
  return { body, leads };
}
const X: V3 = [0, 0, Math.PI / 2];
const bandGeo = (r: number, w: number) => cyl(r, r, w, 20, true);
const text = (w: number, h: number, lines: string[], color: string, size: number, bg?: string) => {
  const { c, g } = canvas(Math.round(w * 220), Math.round(h * 220)); g.scale(220, 220);
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  lines.forEach((s, i) => label(g, s, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.25, size, { color, weight: 600 }));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: texture(c), transparent: true, roughness: 0.6 }));
  m.userData.own = true;
  return m;
};
const code3 = (f: number) => { const p = Math.round(f * 1e12); const e = Math.max(0, Math.floor(Math.log10(p)) - 1); return p < 10 ? `${p}` : `${Math.round(p / 10 ** e)}${e}`; };

/** bare metal of a leg above the board, where a clip or hook can take hold, and the way a clip stands off it. Same frame as `pts`. */
export function gripOf(p: Part, pts: THREE.Vector3[], i: number): { pos: THREE.Vector3; dir: THREE.Vector3 } {
  const d = PARTS.get(p.type)!, a = pts[i], mid = pts.reduce((s, q) => s.add(q), v3(0, 0, 0)).multiplyScalar(1 / pts.length), out = a.clone().sub(mid).setY(0), L = out.length(); if (L > 1e-3) out.divideScalar(L);
  if (['axial', 'diode', 'coil'].includes(d.pkg) && L > 0.45) { const y = d.pkg === 'axial' ? 0.17 : d.pkg === 'coil' ? 0.24 : 0.14; return { pos: a.clone().setY(a.y + y).addScaledVector(out, -Math.min(0.22, (L - 0.4) / 2)), dir: v3(out.x * 0.35, 1, out.z * 0.35).normalize() }; }
  return { pos: a.clone().setY(a.y + 0.24).addScaledVector(out, d.pkg === 'dip' || d.pkg === 'seg' ? 0.05 : 0), dir: v3(out.x * 0.75, 1, out.z * 0.75).normalize() };
}
export function buildPart(p: Part, pts: THREE.Vector3[]): PartModel {
  const g = new THREE.Group(), d = PARTS.get(p.type)!, controls: Control[] = [], [a, b] = pts;
  let leads: THREE.Object3D[] = [], render: PartModel['render'], pose: PartModel['pose'];
  const val = p.value ?? d.def ?? 0, part = (n: Bench) => n.parts.find((x) => x.id === p.id)!;
  const mid = pts.reduce((s, q) => s.add(q), v3(0, 0, 0)).multiplyScalar(1 / pts.length);
  /** direction of the pin row */
  const row = pts.length > 1 ? pts[pts.length > 2 && d.pkg !== 'dip' && d.pkg !== 'seg' && d.pkg !== 'tact' ? pts.length - 1 : 1].clone().sub(a).setY(0) : v3(0, 0, 1);
  if (row.lengthSq() < 1e-6) row.set(0, 0, 1);
  const along = (o: THREE.Object3D) => { o.quaternion.setFromUnitVectors(v3(1, 0, 0), row.clone().normalize()); return o; };
  const straight = (h: number) => { leads = pts.map((q) => wire([v3(q.x, q.y - 0.45, q.z), v3(q.x, q.y + h, q.z)], 0.028)); g.add(...leads); };
  switch (d.pkg) {
    case 'axial': {
      const r = lying(g, a, b, 0.63, a.y + 0.17); leads = r.leads;
      const s = MAT.gloss('#d8bf94', 0.5);
      r.body.add(mesh(lathe([[0, -0.32], [0.09, -0.315], [0.125, -0.27], [0.125, -0.19], [0.1, -0.14], [0.1, 0.14], [0.125, 0.19], [0.125, 0.27], [0.09, 0.315], [0, 0.32]], 22), s, [0, 0, 0], X));
      const cols = colorBands(val); [-0.23, -0.09, 0.02, 0.23].forEach((x, i) => { const w = 0.055, rr = Math.abs(x) > 0.18 ? 0.1265 : 0.1015; r.body.add(mesh(bandGeo(rr, w), i === 3 ? MAT.brass() : MAT.gloss(cols[i], 0.5), [x, 0, 0], X, false)); });
      break;
    }
    case 'diode': {
      const small = (p.variant ?? '') === '1N4148', L = small ? 0.38 : 0.5, R = small ? 0.09 : 0.135, r = lying(g, a, b, L, a.y + R + 0.03); leads = r.leads;
      r.body.add(mesh(lathe([[0, -L / 2], [R * 0.85, -L / 2], [R, -L / 2 + 0.03], [R, L / 2 - 0.03], [R * 0.85, L / 2], [0, L / 2]], 20), small ? MAT.gloss('#c2571f', 0.15) : MAT.plastic(p.type === 'zener' ? '#7c4a2a' : '#1a1b1c'), [0, 0, 0], X));
      r.body.add(mesh(bandGeo(R + 0.002, 0.07), MAT.gloss(small ? '#111' : '#d9dcde', 0.4), [L / 2 - 0.09, 0, 0], X, false));
      break;
    }
    case 'coil': {
      const r = lying(g, a, b, 0.86, a.y + 0.24); leads = r.leads;
      r.body.add(mesh(lathe([[0, -0.43], [0.21, -0.43], [0.22, -0.32], [0.14, -0.31], [0.14, 0.31], [0.22, 0.32], [0.21, 0.43], [0, 0.43]], 22), MAT.rubber('#2a2c2e'), [0, 0, 0], X));
      const rings = Array.from({ length: 13 }, (_, i) => [new THREE.TorusGeometry(0.165, 0.024, 6, 20), [-0.29 + i * 0.048, 0, 0] as V3, [0, Math.PI / 2, 0] as V3] as [THREE.BufferGeometry, V3, V3]);
      r.body.add(merged(rings, MAT.copper()));
      break;
    }
    case 'disc': {
      straight(0.35); const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y + 0.62);
      const s = mesh(new THREE.SphereGeometry(0.34, 24, 16), MAT.gloss('#c98a3a', 0.5)); s.scale.set(1, 1, 0.38); o.add(s);
      for (const k of [-1, 1]) { const t = text(0.5, 0.24, [code3(val)], '#2b1c0c', 0.17); t.position.z = k * 0.132; if (k < 0) t.rotation.y = Math.PI; o.add(t); }
      g.add(o); break;
    }
    case 'elco': {
      const k = clamp((Math.log10(val) + 6) / 3, 0, 1), R = 0.25 + 0.25 * k, h = 0.75 + 0.6 * k; straight(0.12);
      const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y + 0.06);
      o.add(mesh(lathe([[0, 0], [R * 0.94, 0], [R, 0.05], [R * 0.95, 0.12], [R, 0.18], [R, h - 0.04], [R - 0.04, h], [R * 0.8, h - 0.015], [0, h - 0.015]], 30), MAT.gloss('#1d2b4a', 0.35)));
      o.add(mesh(cyl(R * 0.8, R * 0.8, 0.01, 24), MAT.steel(), [0, h - 0.012, 0]));
      const st = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.004, R + 0.004, h - 0.26, 10, 1, true, Math.PI / 2 - 0.42, 0.84), MAT.gloss('#cfd6e2', 0.4)); st.position.y = h / 2 + 0.05; o.add(st);
      const t = text(R * 1.5, 0.3, [fmt(val, 'F'), '25V'], '#e8ecf4', 0.13); t.position.set(0, h * 0.55, R + 0.006); o.add(t);
      const m = text(0.12, 0.2, ['−'], '#1d2b4a', 0.24); m.position.set(R + 0.008, h * 0.6, 0); m.rotation.y = Math.PI / 2; o.add(m);
      g.add(o); break;
    }
    case 'led': {
      const c = LED_COLORS[p.variant ?? 'red'].color, on = new THREE.Color(c), y = a.y + 0.55;
      leads = [a, b].map((q, i) => wire([v3(q.x, q.y - 0.45, q.z), v3(q.x, q.y + 0.25, q.z), mid.clone().setY(y).addScaledVector(row.clone().normalize(), i ? 0.127 : -0.127)], 0.028)); g.add(...leads);
      const o = along(new THREE.Group()); o.position.copy(mid).setY(y);
      const lens = new THREE.MeshPhysicalMaterial({ color: on.clone().lerp(new THREE.Color('#ffffff'), 0.1), roughness: 0.12, transparent: true, opacity: 0.82, emissive: on, emissiveIntensity: 0, clearcoat: 1 }); lens.userData.own = true;
      o.add(mesh(lathe([[0, 0.86], [0.1, 0.84], [0.18, 0.77], [0.235, 0.66], [0.25, 0.55], [0.25, 0.1], [0.29, 0.1], [0.29, 0], [0, 0]], 26), lens));
      o.add(mesh(box(0.05, 0.32, 0.1, 0.01, 1), MAT.tin(), [-0.05, 0.25, 0]), mesh(box(0.13, 0.22, 0.12, 0.01, 1), MAT.tin(), [0.07, 0.25, 0]), mesh(box(0.03, 0.1, 0.36, 0.005, 1), MAT.gloss(c), [0.272, 0.05, 0]));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: 0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); halo.scale.setScalar(1.7); halo.position.y = 0.55; halo.raycast = () => {}; o.add(halo); g.add(o);
      let last = -1;
      render = (s, live) => {
        const i = live ? Math.max(0, s?.[p.id]?.mean ?? 0) : 0, e = i > 2e-5 ? clamp(0.22 * (i * 1000) ** 0.55, 0.05, 1.6) : 0; // eye response to current is roughly a power law
        if (Math.abs(e - last) < 0.01) return false;
        last = e; lens.emissiveIntensity = e * 2.2; (halo.material as THREE.SpriteMaterial).color.copy(on).multiplyScalar(Math.min(0.5, e * 0.4));
        return true;
      };
      break;
    }
    case 'to92': {
      straight(0.4); const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y + 0.4);
      const s = new THREE.Shape(); s.absarc(0, 0, 0.235, Math.PI * 1.22, Math.PI * 1.78, true); s.closePath();
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: 20 }); e.rotateX(-Math.PI / 2); o.add(mesh(e, MAT.plastic('#1b1c1d')));
      const t = text(0.34, 0.3, p.type === 'mosfet' ? ['2N', '7000'] : [(p.variant ?? '2N3904').slice(0, 2), (p.variant ?? '2N3904').slice(2)], '#c9cccf', 0.12); t.position.set(0, 0.24, 0.2); o.add(t); g.add(o); break;
    }
    case 'dip': {
      const n = d.pins.length, L = (n / 2) * PITCH + 0.12, o = new THREE.Group(); o.position.copy(mid).setY(a.y);
      // body frame: pin 1 side to the left (-x), pin 1 towards -z
      const side = pts[n - 1].clone().sub(a).setY(0).normalize(); o.quaternion.setFromUnitVectors(v3(1, 0, 0), side);
      const hw = pts[n - 1].distanceTo(a) / 2;
      o.add(mesh(box(hw * 2 - 0.12, 0.33, L, 0.03, 2), MAT.plastic('#1c1d1f', 0.7), [0, 0.3, 0]));
      const legs: [THREE.BufferGeometry, V3][] = [];
      for (let i = 0; i < n / 2; i++) for (const s of [-1, 1]) { const z = (i - (n / 2 - 1) / 2) * PITCH; legs.push([new THREE.BoxGeometry(0.1, 0.03, 0.13), [s * (hw - 0.03), 0.3, z]], [new THREE.BoxGeometry(0.03, 0.34, 0.12), [s * hw, 0.14, z]], [new THREE.BoxGeometry(0.03, 0.4, 0.05), [s * hw, -0.2, z]]); }
      o.add(merged(legs, MAT.tin()));
      o.add(mesh(cyl(0.075, 0.075, 0.02, 18), MAT.gloss('#0a0a0b'), [0, 0.461, -L / 2 + 0.06], [0, 0, 0], false), mesh(cyl(0.035, 0.035, 0.012, 12), MAT.gloss('#73777a'), [-hw + 0.17, 0.465, -L / 2 + 0.17], [0, 0, 0], false));
      const t = text(L * 0.86, hw * 1.3, [p.type, 'LABVERSE'], '#c4c8cb', 0.17); t.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); t.position.y = 0.468; o.add(t);
      for (const [k, z, x] of [['1', -1, -1], [`${n / 2}`, 1, -1], [`${n / 2 + 1}`, 1, 1], [`${n}`, -1, 1]] as const) { const q = text(0.13, 0.1, [k], '#8d9296', 0.09); q.rotation.x = -Math.PI / 2; q.position.set(x * (hw - 0.21), 0.4675, z * (L / 2 - (k === '1' ? 0.32 : 0.1))); o.add(q); }
      g.add(o); leads = [o]; break;
    }
    case 'seg': {
      const o = new THREE.Group(); o.position.copy(mid).setY(a.y); const side = pts[9].clone().sub(a).setY(0).normalize(); o.quaternion.setFromUnitVectors(v3(0, 0, -1), side); // digit top points away from pin 1's row
      o.add(mesh(box(1.26, 0.78, 1.9, 0.04, 2), MAT.plastic('#d9dad6', 0.6), [0, 0.46, 0]), mesh(box(1.22, 0.02, 1.86, 0.01, 1), MAT.gloss('#17191b', 0.45), [0, 0.85, 0]));
      const s7 = new SevenSeg(1, 1.32, 1, new THREE.Color('#ff4630').multiplyScalar(1.15), new THREE.Color('#3a2422')); s7.mesh.position.set(-0.04, 0.866, 0); o.add(s7.mesh);
      o.add(merged(pts.map((_, i) => [new THREE.BoxGeometry(0.05, 0.55, 0.03), [(i < 5 ? i - 2 : 7 - i) * PITCH, -0.15, i < 5 ? 0.762 : -0.762] as V3]), MAT.tin()));
      g.add(o); leads = [o];
      render = (s, live) => s7.set(Object.keys(SEG_PIN).map((k) => { const i = live ? s?.[`${p.id}.${k}`]?.mean ?? 0 : 0; return i > 2e-5 ? clamp(0.3 * (i * 1000) ** 0.5, 0.08, 1) : 0; }));
      break;
    }
    case 'tact': {
      const o = new THREE.Group(); o.position.copy(mid).setY(a.y); const k = new THREE.Group(); k.add(mesh(cyl(0.17, 0.17, 0.24, 22), MAT.plastic('#c23a2c'), [0, 0.5, 0]));
      o.add(mesh(box(0.6, 0.34, 0.6, 0.03, 2), MAT.plastic('#1a1b1d'), [0, 0.2, 0]), mesh(box(0.58, 0.02, 0.58, 0.01, 1), MAT.steel(), [0, 0.38, 0]), k); straight(0.12); g.add(o); leads = [o];
      pose = (v) => { k.position.y = v ? -0.07 : 0; };
      controls.push(tag(k, { id: `p.${p.id}`, name: 'ปุ่มกด', kind: 'hold', undo: false, object: k, value: (n) => (part(n)?.state ? 'กดอยู่: หน้าสัมผัสปิด' : 'ปล่อย: หน้าสัมผัสเปิด'), press: (n) => { part(n).state = 1; }, release: (n) => { part(n).state = 0; } }));
      break;
    }
    case 'slide': {
      const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y); straight(0.1); const k = new THREE.Group(); k.add(mesh(box(0.2, 0.36, 0.2, 0.03, 2), MAT.plastic('#16181a'), [0, 0.6, 0])); pose = (v) => { k.position.x = v ? 0.13 : -0.13; };
      o.add(mesh(box(0.86, 0.4, 0.38, 0.03, 2), MAT.steel(), [0, 0.24, 0]), mesh(box(0.5, 0.02, 0.22, 0.005, 1), MAT.gloss('#050505'), [0, 0.445, 0]), k); g.add(o); leads = [o];
      controls.push(tag(k, { id: `p.${p.id}`, name: 'สวิตช์เลื่อน', kind: 'toggle', object: k, value: (n) => (part(n)?.state ? 'COM ต่อกับ B' : 'COM ต่อกับ A'), press: (n) => { part(n).state = part(n).state ? 0 : 1; } }));
      break;
    }
    case 'trim': {
      const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y); straight(0.1);
      o.add(mesh(box(0.95, 0.95, 0.5, 0.03, 2), MAT.gloss('#2360a8', 0.4), [0, 0.56, 0]));
      const k = new THREE.Group(); k.position.set(0.28, 1.04, 0); k.add(mesh(cyl(0.11, 0.11, 0.09, 18), MAT.brass(), [0, 0.03, 0]), mesh(new THREE.BoxGeometry(0.2, 0.02, 0.03), MAT.gloss('#3a2a10'), [0, 0.08, 0])); pose = (v) => { k.rotation.y = -v * 12; }; o.add(k);
      const t = text(0.8, 0.5, [code3(val * 1e-12), fmt(val, 'Ω')], '#e9eef5', 0.17); t.position.set(0, 0.58, 0.256); o.add(t); g.add(o); leads = [o];
      controls.push(tag(k, { id: `p.${p.id}`, name: `ทริมเมอร์ ${fmt(val, 'Ω')}`, kind: 'knob', object: k, pitch: 4, value: (n) => `ขา 1–W = ${fmt(val * (part(n)?.state ?? 0.5), 'Ω')}`, turn: (n, s, fine) => { part(n).state = clamp(+((part(n).state ?? 0.5) + s * (fine ? 0.001 : 0.01)).toFixed(4), 0, 1); } }));
      break;
    }
    case 'buzzer': {
      straight(0.1); const o = along(new THREE.Group()); o.position.copy(mid).setY(a.y + 0.08);
      o.add(mesh(lathe([[0, 0], [0.6, 0], [0.6, 0.8], [0.56, 0.85], [0.14, 0.85], [0.12, 0.6], [0, 0.6]], 30), MAT.plastic('#141516')), (() => { const t = text(0.2, 0.2, ['+'], '#d9dcde', 0.22); t.rotation.x = -Math.PI / 2; t.position.set(-0.36, 0.856, 0); return t; })()); g.add(o); break;
    }
    case 'speaker': {
      leads = pts.map((q, i) => wire([v3(q.x, q.y - 0.45, q.z), v3(q.x, q.y + 0.3, q.z), mid.clone().add(v3(i ? 0.2 : -0.2, 0.5, 0))], 0.045, MAT.gloss(i ? '#1a1b1d' : '#c02a2a'))); const o = new THREE.Group(); o.position.copy(mid).setY(a.y + 0.45);
      o.add(mesh(lathe([[0, 0], [0.75, 0], [0.8, 0.28], [1.4, 0.42], [1.42, 0.55], [1.3, 0.55], [1.2, 0.5], [0.42, 0.3], [0, 0.42]], 40), MAT.plastic('#1b1d1f')), mesh(lathe([[1.42, 0.45], [1.45, 0.45], [1.45, 0.58], [1.3, 0.58]], 40), MAT.steel())); g.add(o, ...leads); break;
    }
  }
  if (!leads.length) leads = [g];
  g.traverse((o) => { o.userData.part = p.id; });
  leads.forEach((l, i) => l.traverse((o) => { if (d.flex) o.userData.lead = i; }));
  if (p.damaged) scorch(g);
  return { root: g, controls, leads, render, pose };
}
/** a failed part is discoloured, nothing more */
function scorch(g: THREE.Group) {
  g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.material === MAT.tin()) return; const c = (m.material as THREE.MeshStandardMaterial).clone(); c.color?.multiplyScalar(0.28); if (c.emissive) c.emissiveIntensity = 0; c.roughness = 0.95; c.userData.own = true; m.material = c; });
}
