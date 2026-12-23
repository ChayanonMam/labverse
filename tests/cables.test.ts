// A cable that never stops trembling redraws every shadow on every frame, so each one has to come to rest.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CableModel } from '../src/labs/electronics/scene/cables';
import type { Cable } from '../src/labs/electronics/core/types';

// the connectors want textures drawn on a canvas; nothing here looks at them
const pixels = new Uint8ClampedArray(4 * 512 * 512), nothing: unknown = new Proxy(() => nothing, { get: (_, k) => (k === 'data' ? pixels : k === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) };

const up = new THREE.Vector3(0, 1, 0), pose = (x: number, y: number, z: number) => ({ pos: new THREE.Vector3(x, y, z), dir: up.clone() });
const cable = (id: string, kind: Cable['kind'], n: number) => ({ id, kind, color: '#c02a2a', ends: Array.from({ length: n }, () => ({ at: null })) }) as unknown as Cable;
/** a table with a hard edge in the middle: the ledge throws a cable out as soon as it falls in, so it never settles by itself */
const ledge = (p: THREE.Vector3, r: number) => { const h = Math.sin(p.x * 9) > 0 ? 1.4 : 0; if (p.y < h + r) p.y = h + r; };
const steps = (m: CableModel, floor = ledge) => { let n = 0; while (m.step(floor) && n < 2000) n++; return n; };

describe('cable bodies', () => {
  it.each([['testlead', 2], ['banana', 2], ['bnc', 2], ['probe', 3], ['bncclip', 3]] as const)('%s comes to rest within 4 s, also when wedged against an edge', (kind, n) => {
    for (let i = 0; i < 8; i += 3) { const m = new CableModel(cable('c' + i, kind, n)); m.place([pose(-6, 2, i), pose(6 + i, 2, 3), pose(8 + i, 2, 5)].slice(0, n)); expect(steps(m)).toBeLessThanOrEqual(240); m.dispose(); }
  });
  it('moves again when an end is moved', () => {
    const m = new CableModel(cable('c', 'testlead', 2)); m.place([pose(-6, 2, 0), pose(6, 2, 0)]); steps(m); expect(m.step(ledge)).toBe(false); m.place([pose(-6, 2, 0), pose(9, 2, 4)]); expect(m.step(ledge)).toBe(true);
  });
});
