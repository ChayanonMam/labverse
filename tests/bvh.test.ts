// The quick way of finding what a ray hits against the plain one of three.js: same mesh, same place.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { expect, it } from 'vitest';
import { quickPick } from '../src/labs/electronics/scene/bvh';

let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, v = (k: number) => new THREE.Vector3((rnd() - 0.5) * k, (rnd() - 0.5) * k, (rnd() - 0.5) * k);
const shapes = () => [new THREE.TorusKnotGeometry(2, 0.6, 90, 12), new THREE.SphereGeometry(1.5, 24, 16).toNonIndexed(), mergeGeometries([new THREE.BoxGeometry(3, 0.2, 2, 6, 1, 6), new THREE.CylinderGeometry(0.4, 0.5, 2, 24).translate(1, 1, 0)])!, new THREE.PlaneGeometry(4, 4, 9, 9), new THREE.LatheGeometry([[0, 0], [1, 0.2], [0.6, 1.5], [0, 2]].map(([x, y]) => new THREE.Vector2(x, y)), 30)];
const scene = () => { seed = 11; const g = new THREE.Group(); g.position.set(3, -2, 1); g.rotation.set(0.3, 1.1, -0.4); shapes().forEach((s, i) => { const m = new THREE.Mesh(s, new THREE.MeshBasicMaterial({ side: [THREE.FrontSide, THREE.DoubleSide, THREE.BackSide][i % 3] })); m.name = String(i); m.position.copy(v(7)); m.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); m.scale.setScalar(0.5 + rnd()); g.add(m); }); const mirror = g.children[2] as THREE.Mesh; mirror.scale.set(1.2, 0.6, 0.9); g.updateMatrixWorld(true); return g; };

it('finds the same mesh at the same place as testing every triangle', () => {
  const plain = scene(), quick = scene(); quickPick(quick); expect(quick.children.every((m) => m.raycast !== THREE.Mesh.prototype.raycast)).toBe(true); const rc = new THREE.Raycaster(); let hits = 0;
  for (let i = 0; i < 3000; i++) {
    const from = v(26), to = v(9).add(plain.position), d = i % 10 ? to.sub(from).normalize() : new THREE.Vector3(...([[0, -1, 0], [1, 0, 0], [0, 0, -1]] as const)[i % 3]); rc.set(from, d); rc.near = i % 4 ? 0 : 4; rc.far = i % 5 ? Infinity : 13;
    const first = (l: THREE.Intersection[]) => { const o = new Map<string, number>(); for (const x of l) if (!o.has(x.object.name)) o.set(x.object.name, x.distance); return o; }, a = first(rc.intersectObject(plain, true)), b = first(rc.intersectObject(quick, true)); expect([...b.keys()].sort(), `ray ${i}`).toEqual([...a.keys()].sort()); for (const [k, x] of a) expect(Math.abs(b.get(k)! - x), `ray ${i}, mesh ${k}`).toBeLessThan(1e-3); hits += a.size;
  }
  expect(hits).toBeGreaterThan(1000);
});
it('a ray along the face of a box and one that starts inside it', () => {
  const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2, 4, 4, 4), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); g.add(m); quickPick(g); g.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(new THREE.Vector3(-1, 5, 0.3), new THREE.Vector3(0, -1, 0)); expect(rc.intersectObject(g, true)[0]?.distance).toBeCloseTo(4, 5); rc.set(new THREE.Vector3(0.1, 0.1, 0.1), new THREE.Vector3(1, 0, 0)); expect(rc.intersectObject(g, true)[0]?.distance).toBeCloseTo(0.9, 5);
});
