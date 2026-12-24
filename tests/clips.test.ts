// Hundreds of random benches with cables clipped to each other every way round, carried about: every connector must have a real place,
// a clip must stay on what it holds, and no cable may be drawn longer than it is.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CABLE_ENDS, CABLE_INFO, TERMINALS, bares, connOf, fits, grips, wireOf, wirePoint } from '../src/labs/electronics/core/points';
import { cableOf, capacity, clearSpot, guests, hangsOn, occupancy, restSpot, slackBetween, standsFree, stow, tidy, toBench, unplug } from '../src/labs/electronics/core/place';
import { type Bench, type Cable, type CableKind, type DeviceId, defaultBench } from '../src/labs/electronics/core/types';
import type { Carried, Stage } from '../src/labs/electronics/scene/hands';

// the connectors want textures drawn on a canvas; nothing here looks at them
const pixels = new Uint8ClampedArray(4 * 512 * 512), nothing: unknown = new Proxy(() => nothing, { get: (_, k) => (k === 'data' ? pixels : k === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) };
const { Hands } = await import('../src/labs/electronics/scene/hands'), { setCables } = await import('../src/labs/electronics/scene/cables');

/** the same row of numbers every time for one seed */
const dice = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const JACKS = TERMINALS.filter((t) => t.jack !== 'hole' || /^m\.(gnd|p5|led)/.test(t.id)), HALF = { trainer: [16.7, 12.9], scope: [0, 6], gen: [0, 10], meter: [4.5, -7] } as const;
/** points stand about where they do on the real models: on top of the trainer and the meter, on the front of the other two */
const stage = (b: () => Bench): Stage => ({
  cam: new THREE.PerspectiveCamera(), rect: () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect, solids: () => [], top: () => 9.5,
  seat: (id) => { const t = TERMINALS.find((x) => x.id === id); if (!t || b().place[t.device].away) return null; const p = b().place[t.device], [hx, hz] = HALF[t.device], flat = t.device === 'trainer' || t.device === 'meter', [x, z] = flat ? toBench(p, t.x - hx, t.z - Math.abs(hz)) : toBench(p, t.x - 15, hz), a = (p.ry * Math.PI) / 180; return { pos: new THREE.Vector3(x, flat ? 9.6 : 16 - t.z, z), dir: flat ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(Math.sin(a), 0, Math.cos(a)) }; },
});
const KINDS = Object.keys(CABLE_ENDS) as CableKind[];

/** loose ends out of reach that were drawn over to a clip */
let met = 0;
/** one bench and a stretch of handling; returns what went wrong */
function play(seed: number, rounds = 12): string[] {
  const r = dice(seed), pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)], bad: string[] = []; let b = defaultBench(), held: Carried | null = null; const H = new Hands(stage(() => b), () => undefined);
  const edit = (f: (n: Bench) => void) => { const n = structuredClone(b); f(n); tidy(n); b = n; };
  edit((n) => { for (let k = 0; k < 2 + Math.floor(r() * 4); k++) { const kind = r() < 0.6 ? pick(['probe', 'bncclip', 'croc', 'testlead'] as CableKind[]) : pick(KINDS), s = restSpot(n); n.cables.push({ id: `w${k}`, kind, color: '#c02a2a', no: k + 1, ...(kind === 'jumper' ? {} : { len: pick(CABLE_INFO[kind].len) }), ends: CABLE_ENDS[kind].map((_, i) => ({ at: null, rest: [s[0] + i * 3, 0, s[2] + i * 2] as [number, number, number], ...(r() < 0.5 ? { ry: r() * 6 } : {}) })) }); } });
  const targets = (c: Cable, i: number) => { const k = connOf(c, i), occ = occupancy(b); return [...JACKS.map((t) => t.id), ...(grips(k) ? b.cables.flatMap((o) => o.ends.flatMap((e, j) => (e.at || !bares(connOf(o, j)) || (o.id === c.id && i === j) ? [] : [wirePoint(o.id, j)]))) : [])].filter((id) => fits(k, id) && (grips(k) || !guests(b, c.id, i).length) && (occ.get(id) ?? 0) < capacity(id) && !hangsOn(b, id, c.id, i)); };
  const look = (when: string) => {
    for (const [id, e] of H.models) { const c = cableOf(b, id)!;
      e.m.ends.forEach((g, i) => { if (![...g.o.position.toArray(), ...g.o.quaternion.toArray(), g.exit].every(Number.isFinite)) bad.push(`${when}: ${id}:${i} is nowhere`); }); if (e.m.ropes.some((q) => !Array.from(q.x).every(Number.isFinite))) bad.push(`${when}: the body of ${id} (${c.kind}) is not a number`);
      c.ends.forEach((x, i) => { const w = x.at && wireOf(x.at); if (!w || (held?.id === id && held.end === i)) return; const h = H.models.get(w.cable)!.m.ends[w.end].o.position, d = h.distanceTo(e.m.ends[i].o.position); if (d > 1.2) bad.push(`${when}: clip ${id}:${i} is ${d.toFixed(1)} cm from ${x.at}`); });
      for (let i = 0; i < c.ends.length; i++) for (let j = i + 1; j < c.ends.length; j++) { const out = (k: number) => { const g = e.m.ends[k]; return new THREE.Vector3(0, c.kind === 'probe' && k === 1 && i + j === 3 ? 3.4 : g.exit, 0).applyQuaternion(g.o.quaternion).add(g.o.position); }, L = slackBetween(c, i, j), d = out(i).distanceTo(out(j)); if (d > L * 1.12 + 3) bad.push(`${when}: ${c.kind} ${id} is ${d.toFixed(0)} cm from ${i} to ${j}, its cable ${L}`); }
    }
  };
  H.sync(b, null); look('at first');
  for (let n = 0; n < rounds && !bad.length; n++) {
    const c = pick(b.cables), i = Math.floor(r() * c.ends.length), from = H.poseOf(c, i); held = { id: c.id, end: i, at: null, ok: false, point: from.pos.clone().addScaledVector(from.dir, 0.8) };
    edit((m) => { const e = cableOf(m, c.id)!.ends[i]; if (e.at) unplug(e, e.rest ?? restSpot(m)); }); H.sync(b, held); H.update(0.016); look(`round ${n} taken ${c.id}:${i}`);
    const c1 = () => cableOf(b, c.id)!; for (let m = 0; m < 4; m++) { held = { ...held, at: null, ok: false, point: new THREE.Vector3(-80 + r() * 160, r() * 14, -25 + r() * 58) }; H.sync(b, held); H.update(r() < 0.2 ? 0.1 : 0.016); H.update(0.03); look(`round ${n} carried ${c.id}:${i}`); }
    const near = targets(c1(), i).filter((id) => H.reaches(c1(), i, id)), wires = near.filter((id) => wireOf(id)), to = r() < 0.8 && near.length ? pick(wires.length && r() < 0.6 ? wires : near) : null;
    if (!to) { held = { ...held, point: new THREE.Vector3(-80 + r() * 160, 0.4, -25 + r() * 58) }; H.sync(b, held); H.update(0.03); }
    const touch = (id: string, slip: boolean) => { // a needle or hook held against metal is in contact before it is let go, and loses it when it is moved on
      held = { ...held!, at: id, ok: true }; H.sync(b, held); H.update(0.05); edit((m) => { cableOf(m, c.id)!.ends[i].at = id; }); for (let m = 0; m < 3; m++) { held = { ...held, point: held.point.clone().add(new THREE.Vector3(r() - 0.5, 0, r() - 0.5)) }; H.sync(b, held); H.update(r() < 0.3 ? 0.1 : 0.016); look(`round ${n} ${c.id}:${i} touching ${id}`); }
      if (slip) { held = { ...held, at: null, ok: false, point: new THREE.Vector3(-80 + r() * 160, r() * 14, -25 + r() * 58) }; H.sync(b, held); edit((m) => { const e = cableOf(m, c.id)!.ends[i]; unplug(e, e.rest); }); H.sync(b, held); H.update(0.03); look(`round ${n} ${c.id}:${i} off ${id} again`); }
    }, soft = ['hook', 'tip'].includes(connOf(c1(), i)), still = near.filter((id) => H.reaches(c1(), i, id, true)), wired = still.filter((id) => wireOf(id));
    if (soft && still.length && r() < 0.6) touch(pick(wired.length && r() < 0.8 ? wired : still), true);
    let meet: ReturnType<typeof H.meeting> = null; if (to && !H.reaches(c1(), i, to)) continue;
    if (to) { if (soft && r() < 0.7 && H.reaches(c1(), i, to, true)) touch(to, false); else { held = { ...held, at: to, ok: true }; H.sync(b, held); H.update(0.05); look(`round ${n} ${c.id}:${i} over ${to}`); } if (wireOf(to) && !H.reaches(c1(), i, to, true)) { meet = H.meeting(c1(), i, to); met += meet ? 1 : 0; } }
    const drawn = new Map(H.pulled), p = held.point; edit((m) => { const e = cableOf(m, c.id)!.ends[i]; if (to) { unplug(e); e.at = to; } else { const [x, z] = clearSpot(m.place, p.x, p.z, 1.5, true); unplug(e, [+x.toFixed(1), 0, +z.toFixed(1)]); } for (const [key, v] of drawn) { const [id, k] = key.split(':'), o = cableOf(m, id)?.ends[+k]; if (o && !o.at) Object.assign(o, v); } if (meet) { const w = wireOf(to!)!; Object.assign(cableOf(m, w.cable)!.ends[w.end], meet); } });
    held = null; H.sync(b, null); const drawnOver = new Map(H.pulled); if (drawnOver.size) { edit((m) => { for (const [key, v] of drawnOver) { const [id, k] = key.split(':'), o = cableOf(m, id)?.ends[+k]; if (o && !o.at) Object.assign(o, v); } }); H.sync(b, null); } if (r() < 0.08) H.rest(); else for (let m = 0; m < 6; m++) H.update(0.05); look(`round ${n} ${to ? `${c.id}:${i} on ${to}` : `${c.id}:${i} laid down`}`);
    if (r() < 0.15) { const id = pick(b.cables).id; if (b.cables.length > 2) { edit((m) => { m.cables = m.cables.filter((x) => x.id !== id); }); H.sync(b, null); H.update(0.05); look(`round ${n} ${id} put away`); } }
    if (r() < 0.12) { const id = pick(['scope', 'gen', 'meter', 'trainer'] as DeviceId[]); if (b.place[id].away) edit((m) => { delete m.place[id].away; }); else if (r() < 0.4) edit((m) => stow(m, id)); else { const was = b, p = b.place[id], to = { ...p, x: p.x + (r() - 0.5) * 8, z: p.z + (r() - 0.5) * 5, ry: p.ry + (r() - 0.5) * 20 }; if (standsFree(b.place, id, to)) { edit((m) => { m.place[id] = to; }); H.sync(b, null); if (H.allReach()) b = was; } } H.sync(b, null); H.update(0.05); look(`round ${n} ${id} moved or put away`); }
  }
  H.forget(); return bad;
}

describe('cables clipped to cables, carried about at random', () => {
  let turn = 0;
  it.each(['low', 'high', 'medium', 'low'] as const)('at %s detail', (q) => { setCables(q); const k = turn++, wrong: string[] = []; for (let s = 0; s < 20; s++) { const w = play(k * 1000 + s); if (w.length) wrong.push(`seed ${k * 1000 + s}: ${w[0]}`); } expect(wrong).toEqual([]); }, 60000);
  it('some of them were out of reach, and met half way', () => expect(met).toBeGreaterThan(10));
});
describe('a loose connector out of reach', () => {
  // the usual lengths from the drawer, both plugged in, the rest where it was put down: to the right of the trainer
  const bench = () => { const b = defaultBench(); b.cables = [{ id: 'p', kind: 'probe', color: '#ffe14a', len: 75, atten: 10, ends: [{ at: 's.ch1' }, { at: null, rest: [45, 0, 4] }, { at: null, rest: [48, 0, 6] }] }, { id: 'q', kind: 'bncclip', color: '#c02a2a', len: 55, ends: [{ at: 'g.ch1' }, { at: null, rest: [35, 0, 1] }, { at: null, rest: [37, 0, 2] }] }]; return b; };
  it('is drawn over to the clip, to a place both cables get to, and stays there', () => {
    const b = bench(), H = new Hands(stage(() => b), () => undefined); H.sync(b, null); const q = b.cables[1]; expect(H.reaches(q, 1, '@p:1', true)).toBe(false); expect(H.reaches(q, 1, '@p:1')).toBe(true);
    const m = H.meeting(q, 1, '@p:1')!; expect(m).not.toBeNull(); Object.assign(b.cables[0].ends[1], m); q.ends[1].at = '@p:1'; H.sync(b, null); expect(H.pulled.has('p:1')).toBe(false); const at = (id: string, i: number) => H.models.get(id)!.m.ends[i].o.position; expect(at('p', 1).distanceTo(at('q', 1))).toBeLessThan(0.5); expect(at('p', 1).x).toBeCloseTo(m.rest[0], 1); H.forget();
  });
  it('is refused when the two cables together are too short', () => { const b = bench(); b.place = { ...b.place, scope: { ...b.place.scope, x: 70 }, gen: { ...b.place.gen, x: -70 } }; const H = new Hands(stage(() => b), () => undefined); H.sync(b, null); expect(H.reaches(b.cables[1], 1, '@p:1')).toBe(false); H.forget(); });
  it('comes along when its cable is plugged in nowhere', () => { const b = bench(); b.cables[0].ends[0] = { at: null, rest: [42, 0, 2] }; const H = new Hands(stage(() => b), () => undefined); H.sync(b, null); expect(H.reaches(b.cables[1], 1, '@p:1')).toBe(true); expect(H.meeting(b.cables[1], 1, '@p:1')).not.toBeNull(); H.forget(); });
});

describe('what is wired already', () => {
  it('a probe that was nearly tight in an older version does not stop instruments from being moved', () => {
    const b = defaultBench(), H = new Hands(stage(() => b), () => undefined); b.cables = [{ id: 'p', kind: 'probe', color: '#ffe14a', len: 75, atten: 10, ends: [{ at: 's.ch1' }, { at: null, rest: [20, 0, 30] }, { at: 'm.gnd1' }] }];
    const gap = () => { H.sync(b, null); const [u, , v] = H.models.get('p')!.m.ends, out = (g: typeof u) => new THREE.Vector3(0, g.exit, 0).applyQuaternion(g.o.quaternion).add(g.o.position); return out(u).distanceTo(out(v)); };
    for (let x = b.place.scope.x; x < 80 && gap() < 81; x += 0.5) b.place = { ...b.place, scope: { ...b.place.scope, x } }; expect(gap()).toBeGreaterThan(79); expect(gap()).toBeLessThan(84); expect(H.allReach()).toBeNull();
    for (let n = 0; n < 60 && gap() < 88; n++) b.place = { ...b.place, scope: { ...b.place.scope, x: b.place.scope.x + 0.5 } }; expect(H.allReach()).toBe('p'); H.forget();
  });
});
