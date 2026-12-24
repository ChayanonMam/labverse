// A cable that never stops trembling redraws every shadow on every frame, so each one has to come to rest.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CableModel } from '../src/labs/electronics/scene/cables';
import type { Solid } from '../src/labs/electronics/scene/rope';
import type { Cable } from '../src/labs/electronics/core/types';

// the connectors want textures drawn on a canvas; nothing here looks at them
const pixels = new Uint8ClampedArray(4 * 512 * 512), nothing: unknown = new Proxy(() => nothing, { get: (_, k) => (k === 'data' ? pixels : k === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) };

const up = new THREE.Vector3(0, 1, 0), pose = (x: number, y: number, z: number) => ({ pos: new THREE.Vector3(x, y, z), dir: up.clone() });
const cable = (id: string, kind: Cable['kind'], n: number) => ({ id, kind, color: '#c02a2a', ends: Array.from({ length: n }, () => ({ at: null })) }) as unknown as Cable;
/** a table with a hard edge in the middle: the ledge throws a cable out as soon as it falls in, so it never settles by itself */
const ledge: Solid = (p, r) => { const h = Math.sin(p.x * 9) > 0 ? 1.4 : 0; if (p.y >= h + r) return false; p.y = h + r; return true; };
const steps = (m: CableModel, floor = ledge) => { let n = 0; while (m.step(floor) && n < 2000) n++; return n; };

describe('cable bodies', () => {
  it.each([['testlead', 2], ['banana', 2], ['bnc', 2], ['probe', 3], ['bncclip', 3]] as const)('%s comes to rest within 4 s, also when wedged against an edge', (kind, n) => {
    for (let i = 0; i < 8; i += 3) { const m = new CableModel(cable('c' + i, kind, n)); m.place([pose(-6, 2, i), pose(6 + i, 2, 3), pose(8 + i, 2, 5)].slice(0, n)); expect(steps(m)).toBeLessThanOrEqual(240); m.dispose(); }
  });
  it('moves again when an end is moved', () => {
    const m = new CableModel(cable('c', 'testlead', 2)); m.place([pose(-6, 2, 0), pose(6, 2, 0)]); steps(m); expect(m.step(ledge)).toBe(false); m.place([pose(-6, 2, 0), pose(9, 2, 4)]); expect(m.step(ledge)).toBe(true);
  });
  it('a body that has lost its shape is laid anew, and the loss is reported', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {}); for (const [kind, n] of [['testlead', 2], ['probe', 3], ['bncclip', 3]] as const) { const m = new CableModel(cable('c', kind, n)); m.place([pose(-6, 2, 0), pose(6, 2, 3), pose(8, 2, 5)].slice(0, n)); m.ropes[0].x.fill(NaN); m.step(ledge); steps(m); expect(m.ropes.every((r) => Array.from(r.x).every(Number.isFinite)), kind).toBe(true); m.dispose(); }
    expect(said).toHaveBeenCalled(); said.mockRestore();
  });
  // over an instrument: a box 9 cm high standing on the table
  const box = { x0: -22, x1: 14, z0: -3, z1: 24, top: 9 }, bench: Solid = (p, r) => {
    let hit = false; if (p.y < r) { p.y = r; hit = true; } if (p.x <= box.x0 - r || p.x >= box.x1 + r || p.z <= box.z0 - r || p.z >= box.z1 + r || p.y >= box.top + r) return hit;
    const up = box.top + r - p.y, back = p.z - box.z0 + r; if (back < up) p.z -= back; else p.y += up; return true;
  };
  it.each([['testlead', 2, 90], ['banana', 2, 90], ['bnc', 2, 90], ['probe', 3, 100], ['bncclip', 3, 100]] as const)('%s laid over an instrument keeps its length and its ends, goes through nothing and has no sharp corner', (kind, n, len) => {
    const m = new CableModel(cable('c', kind, n)), ends = [pose(-6, 2, -14), pose(-4, 11, 14), pose(4, 11, 17)].slice(0, n); m.place(ends, { len }); steps(m, bench); expect(m.moving).toBe(false);
    for (const r of m.ropes) {
      let long = 0, deep = 0, bend = 99; const at = (k: number) => new THREE.Vector3().fromArray(r.x, k * 3);
      for (let k = 1; k < r.n; k++) long += at(k).distanceTo(at(k - 1));
      for (let k = 2; k < r.n - 2; k++) { const q = at(k); deep = Math.max(deep, -q.y); if (q.x > box.x0 && q.x < box.x1 && q.z > box.z0 && q.z < box.z1) deep = Math.max(deep, Math.min(box.top - q.y, q.z - box.z0, box.z1 - q.z, q.x - box.x0, box.x1 - q.x)); const u = at(k).sub(at(k - 1)), v = at(k + 1).sub(at(k)); bend = Math.min(bend, r.seg / Math.max(1e-6, u.angleTo(v))); }
      expect(long / r.len).toBeGreaterThan(0.95); expect(long / r.len).toBeLessThan(1.05); expect(deep).toBeLessThan(0.05); expect(bend).toBeGreaterThan(1);
      if (r.a) expect(at(0).distanceTo(new THREE.Vector3().copy(r.a.pos as THREE.Vector3))).toBeLessThan(0.01); if (r.b) expect(at(r.n - 1).distanceTo(new THREE.Vector3().copy(r.b.pos as THREE.Vector3))).toBeLessThan(0.01);
    }
    m.dispose();
  });
});
