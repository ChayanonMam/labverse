// Cables: connectors at the ends and a flexible body between them. Jumper wires are stiff arcs; probes and
// leads hang as a small rope that is simulated only while it is moving. Purely visual: whether two points
// are connected is decided by where the ends are plugged, never by the shape of the cable.
import * as THREE from 'three';
import type { Cable, CableKind, Connector } from '../core/types';
import { CABLE_ENDS } from '../core/points';
import type { Pose } from './device';
import { MAT, box, cyl, lathe, mesh } from './kit';

const RAD: Record<CableKind, number> = { jumper: 0.052, probe: 0.17, bncclip: 0.2, testlead: 0.16, banana: 0.17, bnc: 0.21 };
const N = 18, SUB = 3, SIDES = 7;

/** connector with its contact end at the origin, body along +Y */
function connector(c: Connector, kind: CableKind, color: string, end: number): { o: THREE.Group; exit: number } {
  const o = new THREE.Group(), col = MAT.gloss(color, 0.42);
  if (c === 'pin') { o.add(mesh(cyl(0.03, 0.03, 0.75, 8), MAT.tin(), [0, -0.12, 0]), mesh(cyl(0.07, 0.06, 0.5, 12), col, [0, 0.42, 0])); return { o, exit: 0.62 }; }
  if (c === 'bnc') {
    o.add(mesh(lathe([[0, 0.15], [0.5, 0.15], [0.62, 0.2], [0.66, 0.3], [0.66, 1.0], [0.6, 1.1], [0.5, 1.14], [0.5, 1.5], [0.42, 1.56], [0, 1.56]], 28), MAT.chrome()));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; o.add(mesh(new THREE.BoxGeometry(0.05, 0.55, 0.1), MAT.chrome(), [Math.cos(a) * 0.665, 0.66, Math.sin(a) * 0.665], [0, -a, 0], false)); }
    o.add(mesh(lathe([[0.42, 1.5], [0.4, 1.7], [0.26, 2.9], [0.2, 3.1], [0, 3.1]], 18), MAT.rubber(kind === 'probe' ? '#2b2f33' : '#1b1d1f')));
    if (kind === 'probe') o.add(mesh(cyl(0.41, 0.4, 0.22, 18), col, [0, 1.86, 0]));
    return { o, exit: 3.05 };
  }
  if (c === 'banana') { o.add(mesh(lathe([[0, -0.55], [0.12, -0.5], [0.19, -0.3], [0.17, -0.1], [0.19, 0.1], [0.19, 0.3], [0, 0.3]], 14), MAT.brass()), mesh(lathe([[0.2, 0.22], [0.42, 0.25], [0.45, 0.4], [0.42, 1.9], [0.36, 2.05], [0.24, 2.6], [0, 2.6]], 22), col)); return { o, exit: 2.55 }; }
  // clips
  if (kind === 'probe' && end === 1) { // hook-tip probe body, 1X/10X slider on the grip
    o.add(mesh(cyl(0.028, 0.028, 0.6, 8), MAT.tin(), [0, 0.05, 0]), mesh(lathe([[0.05, 0.3], [0.13, 0.4], [0.18, 1.2], [0.24, 1.35], [0.24, 1.6], [0, 1.6]], 20), MAT.plastic('#1a1c1e')));
    o.add(mesh(lathe([[0, 1.55], [0.33, 1.6], [0.37, 1.72], [0.3, 1.85], [0.3, 5.0], [0.24, 5.35], [0.16, 6.1], [0, 6.1]], 22), MAT.plastic('#33383d')), mesh(cyl(0.305, 0.305, 0.2, 22), col, [0, 4.75, 0]));
    const sw = mesh(box(0.2, 0.34, 0.14, 0.04, 2), MAT.gloss('#f2f4f5'), [0, 3.1, 0.32]); sw.name = 'slider'; o.add(mesh(box(0.28, 0.85, 0.06, 0.03, 1), MAT.gloss('#0c0d0e'), [0, 3.1, 0.28]), sw);
    return { o, exit: 6.05 };
  }
  if (kind === 'testlead') { o.add(mesh(cyl(0.035, 0.06, 0.8, 10), MAT.chrome(), [0, 0.25, 0]), mesh(lathe([[0.08, 0.6], [0.2, 0.68], [0.36, 0.9], [0.24, 1.05], [0.28, 2.0], [0.28, 5.6], [0.18, 6.5], [0, 6.5]], 20), col)); return { o, exit: 6.45 }; }
  // small crocodile clip in an insulating boot
  const jaw = (s: number) => mesh(box(0.13, 0.95, 0.06, 0.02, 1), MAT.steel(), [0, 0.35, s * 0.06], [s * 0.1, 0, 0]);
  o.add(jaw(1), jaw(-1), mesh(lathe([[0.1, 0.62], [0.2, 0.75], [0.24, 1.2], [0.2, 1.9], [0.12, 2.4], [0, 2.4]], 16), col));
  return { o, exit: 2.35 };
}

/** tube whose vertices are rewritten in place */
class Tube {
  readonly geo = new THREE.BufferGeometry();
  private pos: Float32Array; private nor: Float32Array;
  constructor(private rings: number, private r: number) {
    this.pos = new Float32Array(rings * SIDES * 3); this.nor = new Float32Array(rings * SIDES * 3);
    const idx: number[] = [];
    for (let i = 0; i + 1 < rings; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES); idx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); }
    this.geo.setIndex(idx); this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
  }
  set(p: THREE.Vector3[]) {
    const t = new THREE.Vector3(), n = new THREE.Vector3(1, 0, 0.3), b = new THREE.Vector3();
    for (let i = 0; i < this.rings; i++) {
      t.copy(p[Math.min(i + 1, p.length - 1)]).sub(p[Math.max(i - 1, 0)]).normalize();
      n.addScaledVector(t, -n.dot(t)); if (n.lengthSq() < 1e-6) n.set(0, 0, 1).addScaledVector(t, -t.z); n.normalize(); b.crossVectors(t, n);
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), j = (i * SIDES + k) * 3;
        const x = n.x * c + b.x * s, y = n.y * c + b.y * s, z = n.z * c + b.z * s;
        this.nor[j] = x; this.nor[j + 1] = y; this.nor[j + 2] = z;
        this.pos[j] = p[i].x + x * this.r; this.pos[j + 1] = p[i].y + y * this.r; this.pos[j + 2] = p[i].z + z * this.r;
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}

/** steps after which a cable is at rest whatever happens, 4 s at 60 frames per second */
const REST = 240;

/** rope hanging between two poses */
class Strand {
  readonly mesh: THREE.Mesh;
  private tube: Tube;
  private x = Array.from({ length: N }, () => new THREE.Vector3()); private o = Array.from({ length: N }, () => new THREE.Vector3());
  private still = 0; private age = 0; private len = 0; private seg = 1; private fresh = true;
  constructor(private r: number, mat: THREE.Material, private stiff: boolean, private bias: number) {
    this.tube = new Tube((N - 1) * SUB + 1, r); this.mesh = new THREE.Mesh(this.tube.geo, mat); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
  }
  /** a and b are where the cable leaves its connectors, with the direction it leaves in */
  set(a: Pose, b: Pose) {
    const { x, o } = this, d = a.pos.distanceTo(b.pos);
    if (this.stiff) { // solid-core jumper: smooth arc, taller for longer wires, leaning a little so neighbours do not coincide
      const h = 0.35 + d * 0.2, side = new THREE.Vector3(-(b.pos.z - a.pos.z), 0, b.pos.x - a.pos.x).normalize().multiplyScalar(this.bias * Math.min(1.2, d * 0.12));
      const c = new THREE.CubicBezierCurve3(a.pos, a.pos.clone().addScaledVector(a.dir, h).add(side), b.pos.clone().addScaledVector(b.dir, h).add(side), b.pos);
      this.tube.set(c.getPoints((N - 1) * SUB)); this.still = 0; return;
    }
    const L = d * 1.12 + 5 + this.bias * 2;
    if (this.fresh || Math.abs(L - this.len) > 12) { for (let i = 0; i < N; i++) { const u = i / (N - 1); x[i].lerpVectors(a.pos, b.pos, u); x[i].y += Math.sin(u * Math.PI) * 1.5; x[i].z += Math.sin(u * Math.PI) * (2 + this.bias * 3); o[i].copy(x[i]); } this.fresh = false; }
    this.len = L; this.seg = L / (N - 1);
    this.ends = [a, b]; this.still = 90; this.age = 0;
  }
  private ends: [Pose, Pose] | null = null;
  get moving() { return this.still > 0; }
  step(floor: (p: THREE.Vector3, r: number) => void) {
    if (!this.still || !this.ends) return false;
    const { x, o, seg } = this, [a, b] = this.ends, t = new THREE.Vector3(); let move = 0;
    // a cable wedged against something can tremble for ever, which would redraw every shadow on every frame: calm it down, then stop
    const drag = 0.86 * Math.max(0, 1 - this.age / REST);
    for (let i = 0; i < N; i++) { t.copy(x[i]).sub(o[i]).multiplyScalar(drag); o[i].copy(x[i]); x[i].add(t); x[i].y -= 0.09; }
    for (let k = 0; k < 14; k++) {
      x[0].copy(a.pos); x[1].copy(a.pos).addScaledVector(a.dir, seg); x[N - 1].copy(b.pos); x[N - 2].copy(b.pos).addScaledVector(b.dir, seg);
      for (let i = 1; i < N; i++) { t.copy(x[i]).sub(x[i - 1]); const l = t.length() || 1e-6; t.multiplyScalar(((l - seg) / l) * 0.5); x[i - 1].add(t); x[i].sub(t); }
      for (let i = 1; i + 1 < N; i++) { t.copy(x[i - 1]).add(x[i + 1]).multiplyScalar(0.5).sub(x[i]).multiplyScalar(0.08); x[i].add(t); } // bending stiffness
      for (let i = 2; i < N - 2; i++) floor(x[i], this.r);
    }
    x[0].copy(a.pos); x[N - 1].copy(b.pos);
    for (let i = 0; i < N; i++) move = Math.max(move, x[i].distanceToSquared(o[i]));
    this.tube.set(new THREE.CatmullRomCurve3(x, false, 'centripetal').getPoints((N - 1) * SUB));
    this.still = move < 4e-6 || ++this.age >= REST ? 0 : this.still - (move < 4e-4 ? 1 : 0);
    return true;
  }
  dispose() { this.tube.geo.dispose(); }
}

const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h >>> 0) % 1000) / 500 - 1; };
const COLOR = { gnd: '#1c1e20' };

export class CableModel {
  readonly root = new THREE.Group();
  readonly ends: { o: THREE.Group; exit: number }[];
  private strands: Strand[] = [];
  private sig = '';
  constructor(readonly c: Cable) {
    const spec = CABLE_ENDS[c.kind], b = hash(c.id);
    this.ends = spec.map((s, i) => { const e = connector(s.conn, c.kind, i === 2 ? COLOR.gnd : c.color, i); e.o.traverse((x) => { x.userData.cable = c.id; x.userData.end = i; }); this.root.add(e.o); return e; });
    const skin = c.kind === 'probe' || c.kind === 'bnc' ? '#2a2d30' : c.kind === 'bncclip' ? '#26292c' : c.color;
    this.strands.push(new Strand(RAD[c.kind], MAT.gloss(skin, 0.5), c.kind === 'jumper', b));
    if (spec.length === 3) this.strands.push(new Strand(0.07, MAT.gloss(COLOR.gnd, 0.5), false, -b));
    for (const s of this.strands) { s.mesh.userData.cable = c.id; this.root.add(s.mesh); }
  }
  /** seat every connector at its pose and re-route the body if something changed */
  place(p: Pose[], atten?: number) {
    const sig = p.map((q) => [...q.pos.toArray(), ...q.dir.toArray()].map((v) => v.toFixed(3)).join()).join('|') + atten;
    if (sig === this.sig) return; this.sig = sig;
    const up = new THREE.Vector3(0, 1, 0);
    p.forEach((q, i) => { const { o } = this.ends[i]; o.position.copy(q.pos); o.quaternion.setFromUnitVectors(up, q.dir); });
    const out = (i: number): Pose => ({ pos: p[i].pos.clone().addScaledVector(p[i].dir, this.ends[i].exit), dir: p[i].dir });
    const sl = this.ends[1].o.getObjectByName('slider'); if (sl) sl.position.y = atten === 1 ? 2.92 : 3.28;
    this.strands[0].set(out(0), out(1));
    // the ground lead of a probe leaves the grip near the tip
    if (this.strands[1]) { const t = p[1], s = new THREE.Vector3(1, 0, 0).applyQuaternion(this.ends[1].o.quaternion); this.strands[1].set({ pos: t.pos.clone().addScaledVector(t.dir, this.c.kind === 'probe' ? 1.7 : 2.3).addScaledVector(s, 0.25), dir: s }, out(2)); }
  }
  step(floor: (p: THREE.Vector3, r: number) => void) { let m = false; for (const s of this.strands) m = s.step(floor) || m; return m; }
  dispose() { for (const s of this.strands) s.dispose(); }
}
