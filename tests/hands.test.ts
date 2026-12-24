// What is joined to what when connectors are handled one at a time, and where things may stand.
import { describe, expect, it } from 'vitest';
import { type Bench, type Cable, type CableKind, defaultBench, emptyBench } from '../src/labs/electronics/core/types';
import { CABLE_ENDS, connOf, contact, fits, gripped, leadOf, leadPoint, pointLabel, wireOf, wirePoint } from '../src/labs/electronics/core/points';
import { buildDeck, buildNets } from '../src/labs/electronics/core/netlist';
import { groupOf } from '../src/labs/electronics/core/points';
import { DECK, DEVICE_IDS, FOOT, aboard, canClipOver, clearFrom, onDeck, capacity, clearSpot, findPlace, hangsOn, occupancy, restSpot, rootOf, slackBetween, standsFree, stow, tidy, toBench, toLocal, under } from '../src/labs/electronics/core/place';
import { explain, handHint, loose, whereIs } from '../src/labs/electronics/core/explain';
import { checkBench } from '../src/labs/electronics/core/checks';
import { tipOf } from '../src/labs/electronics/exp/grade';
import { evaluate } from '../src/labs/electronics/engine/bench-eval';
import { TestBench } from './bench';
import { matchCircuit } from '../src/labs/electronics/exp/match';
import { useLab } from '../src/labs/electronics/state/store';
import { newProject, readProject } from '../src/labs/electronics/state/project';

const cable = (id: string, kind: CableKind, ...at: (string | null)[]): Cable => ({ id, kind, color: '#c02a2a', len: 60, ends: CABLE_ENDS[kind].map((_, i) => ({ at: at[i] ?? null, rest: [46, 0, 8] as [number, number, number] })), ...(kind === 'probe' ? { atten: 10 as const } : {}) });
const bench = (f: (b: Bench) => void) => { const b = defaultBench(); f(b); return b; };
const same = (b: Bench, p: string, q: string) => { const n = buildNets(b); return n.find(groupOf(p)) === n.find(groupOf(q)); };

describe('connectors one at a time', () => {
  it('a wire with one end in joins nothing', () => { const b = bench((x) => { x.cables = [cable('w', 'jumper', 'm.p5')]; }); expect(same(b, 'm.p5', 't1.5.a')).toBe(false); b.cables[0].ends[1].at = 't1.5.a'; expect(same(b, 'm.p5', 't1.5.a')).toBe(true); });
  it('a BNC plug that is pushed on but not turned is still open, for the centre and for the shield', () => {
    const b = bench((x) => { x.cables = [cable('w', 'bncclip', 'g.ch1', 't1.5.a', 'm.gnd1')]; }); expect(same(b, 'g.ch1', 't1.5.a')).toBe(true); expect(same(b, 'earth', 'm.gnd1')).toBe(true);
    b.cables[0].ends[0].loose = true; expect(same(b, 'g.ch1', 't1.5.a')).toBe(false); expect(same(b, 'earth', 'm.gnd1')).toBe(false);
  });
  it('the tip and the ground clip of a probe are separate contacts', () => {
    const only = (tip: string | null, clip: string | null) => buildDeck(bench((x) => { x.scope.power = true; x.cables = [cable('w', 'probe', 's.ch1', tip, clip)]; })).text; const both = only('t1.5.a', 'm.gnd1'), tip = only('t1.5.a', null), clip = only(null, 'm.gnd1');
    expect(new Set([both, tip, clip]).size).toBe(3); expect(same(bench((x) => { x.cables = [cable('w', 'probe', 's.ch1', 't1.5.a', null)]; }), 'earth', 'm.gnd')).toBe(false); expect(same(bench((x) => { x.cables = [cable('w', 'probe', 's.ch1', null, 'm.gnd1')]; }), 'earth', 'm.gnd')).toBe(true);
  });
  it('a clip on the leg of a part is on the hole the leg stands in', () => { const b = bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, pins: ['t1.5.a', 't1.10.a'] }]; x.cables = [cable('w', 'croc', leadPoint('r1', 0), 'm.p5')]; }); expect(same(b, 't1.5.e', 'm.p5')).toBe(true); expect(same(b, 't1.10.e', 'm.p5')).toBe(false); });
  it('two parts lying on the bench can be joined with clip leads alone', () => {
    const b = bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, pins: [null, null] }, { id: 'r2', type: 'resistor', value: 2000, pins: [null, null] }]; x.cables = [cable('a', 'croc', 'm.p5', leadPoint('r1', 0)), cable('b', 'croc', leadPoint('r1', 1), leadPoint('r2', 0)), cable('c', 'croc', leadPoint('r2', 1), 'm.gnd1')]; });
    const d = buildDeck(b).text; expect(d).toMatch(/r1/i); expect(d).toMatch(/r2/i); expect(matchCircuit(b, [{ t: 'resistor', v: 1000, pins: ['m.p5', 'mid'] }, { t: 'resistor', v: 2000, pins: ['mid', 'm.gnd1'] }]).ok).toBe(true);
    b.cables[1].ends[0].at = null; expect(matchCircuit(b, [{ t: 'resistor', v: 1000, pins: ['m.p5', 'mid'] }, { t: 'resistor', v: 2000, pins: ['mid', 'm.gnd1'] }]).ok).toBe(false);
  });
  it('a clip can close on the metal in an occupied hole, a pin cannot go into it', () => {
    const b = bench((x) => { x.cables = [cable('j', 'jumper', 'm.p5', 't1.5.a'), cable('c', 'croc'), cable('k', 'jumper')]; }), occ = occupancy(b); expect(occ.get('t1.5.a')).toBe(capacity('t1.5.a')); expect(canClipOver(b, b.cables[1], 0, 't1.5.a')).toBe(true); expect(canClipOver(b, b.cables[2], 0, 't1.5.a')).toBe(false);
    b.cables[1].ends[0] = { at: 't1.5.a', over: true }; expect(occupancy(b).get('t1.5.a')).toBe(1); b.cables[0].ends[1].at = null; expect(tidy(b)).toBe(1); expect(b.cables[1].ends[0]).toMatchObject({ at: null }); // the metal it held is gone
  });
  it('a clip falls off when its part is thrown away', () => { const b = bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', pins: [null, null] }]; x.cables = [cable('c', 'croc', leadPoint('r1', 0))]; }); expect(tidy(b)).toBe(0); b.parts = []; expect(tidy(b)).toBe(1); expect(b.cables[0].ends[0].at).toBeNull(); });
  it('shapes decide what goes together, not whether it makes sense', () => {
    expect(fits('bnc', 's.ch1')).toBe(true); expect(fits('bnc', 'd.pos')).toBe(false); expect(fits('banana', 'm.ban3')).toBe(true); expect(fits('pin', 's.ch1')).toBe(false); expect(fits('clip', leadPoint('r1', 0))).toBe(true); expect(fits('pin', leadPoint('r1', 0))).toBe(false);
    const p = cable('p', 'probe'); expect(connOf(p, 1)).toBe('hook'); p.bare = true; expect(connOf(p, 1)).toBe('tip');
    const b = bench((x) => { x.cables = [cable('w', 'jumper', 'm.p5', 'm.gnd1')]; }); expect(same(b, 'm.p5', 'm.gnd')).toBe(true); // a short circuit is allowed, and is one
  });
  it('lengths between the ends of a branched cable', () => { const p = cable('p', 'probe'); expect(slackBetween(p, 0, 1)).toBe(60); expect(slackBetween(p, 1, 2)).toBe(16); expect(slackBetween(p, 0, 2)).toBe(76); expect(slackBetween({ ...p, len: undefined }, 0, 1)).toBe(Infinity); });
  it('says in words what a connection does', () => { const b = bench((x) => { x.cables = [cable('w', 'probe', 's.ch1')]; }); expect(explain(b, b.cables[0], 0)).toMatch(/แกนกลาง.*CH1/); b.cables[0].ends[0].loose = true; expect(explain(b, b.cables[0], 0)).toMatch(/ล็อก/); for (const k of Object.keys(CABLE_ENDS) as CableKind[]) CABLE_ENDS[k].forEach((_, i) => expect(handHint(cable('x', k), i).length).toBeGreaterThan(10)); });
});

describe('a clip on the metal of another connector', () => {
  /** generator lead and scope probe, joined in the ways a hand would: through a leg of a resistor, clip on tip, hook on clip, and one each way */
  const ways: Record<string, [(string | null)[], (string | null)[]]> = {
    'through a resistor leg': [['g.ch1', leadPoint('r1', 0), 'm.gnd1'], ['s.ch1', leadPoint('r1', 0), 'm.gnd2']], 'clips on the probe': [['g.ch1', '@p:1', '@p:2'], ['s.ch1', null, null]],
    'probe on the clips': [['g.ch1', null, null], ['s.ch1', '@q:1', '@q:2']], 'one each way': [['g.ch1', '@p:1', null], ['s.ch1', null, '@q:2']],
  };
  const wired = (w: string) => (x: Bench) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, tol: 1, pins: [null, null] }]; x.cables = [cable('q', 'bncclip', ...ways[w][0]), cable('p', 'probe', ...ways[w][1])]; x.scope.power = x.gen.power = true; Object.assign(x.gen.ch[0], { on: true, wave: 'sine', freq: 1000, amp: 2, offset: 0 }); };
  it('names the point, and tells it from the leg of a part', () => {
    expect(wireOf(wirePoint('w.1', 2))).toEqual({ cable: 'w.1', end: 2 }); expect(leadOf('@w1:2')).toBeNull(); expect(wireOf(leadPoint('r1', 0))).toBeNull(); expect(leadOf(leadPoint('r1', 1))).toEqual({ part: 'r1', pin: 1 });
    const b = bench(wired('clips on the probe')); expect(pointLabel('@p:1', b)).toBe('ปลายโพรบ ของโพรบสโคป 1X/10X 1'); expect(whereIs(b, b.cables[1], 1)).toMatch(/คีบอยู่กับ คลิปแดง/); expect(loose(b, b.cables[1])).toEqual([]);
  });
  it.each([false, true])('the scope sees the same wave whichever way they are joined (realistic: %s)', async (realistic) => {
    const t = await TestBench.create(), got: Record<string, [number, number]> = {};
    for (const w of Object.keys(ways)) { const b = bench(wired(w)); b.sim.realistic = realistic; const s = evaluate(t.sim, b, [{ set: {}, settle: 0.01, window: 0.02 }], [['s.ch1', 'earth']])[0][0]!; expect(s, w).not.toBeNull(); got[w] = [s.rms, s.freq]; }
    const [r0, f0] = got['through a resistor leg']; expect(r0).toBeCloseTo((2 / Math.sqrt(8)) / 10, 3); expect(f0).toBeCloseTo(1000, 0); // 2 Vpp through a 10X probe
    for (const w of Object.keys(ways)) { expect(Math.abs(got[w][0] / r0 - 1), w).toBeLessThan(0.002); expect(Math.abs(got[w][1] / f0 - 1), w).toBeLessThan(0.002); }
  });
  it('raises no false warning, and still warns when the ground really hangs', () => {
    const keys = (b: Bench) => checkBench(b, null).map((x) => x.key).filter((k) => /^(gnd|open)/.test(k)); for (const w of Object.keys(ways)) expect(keys(bench(wired(w))), w).toEqual([]);
    const b = bench(wired('clips on the probe')); b.cables[0].ends[2].at = null; expect(keys(b).sort()).toEqual(['gndp', 'gndq']);
    const l = bench((x) => { x.cables = [cable('a', 'croc', 'm.p5', null), cable('c', 'croc', '@a:1', 't1.5.a')]; }); expect(keys(l)).toEqual([]); expect(same(l, 'm.p5', 't1.5.a')).toBe(true);
  });
  it('worksheets follow the lead through the clip', () => {
    const b = bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, tol: 1, pins: ['t1.5.a', 't1.10.a'] }]; x.cables = [cable('p', 'probe', 's.ch1', null, null), cable('c', 'croc', '@p:1', leadPoint('r1', 0)), cable('j', 'jumper', 'm.p5', 't1.5.b')]; });
    const t = tipOf(b, 's.ch1')!; expect(t).toBe('@p:1'); expect(same(b, t, 'm.p5')).toBe(true); expect(contact(b.cables[0], 2, gripped(b))).toBeNull(); expect(matchCircuit(b, [{ t: 'resistor', v: 1000, pins: ['m.p5', 'x'] }]).ok).toBe(true);
  });
  it('goes on to whatever the other connector is put on', () => { const b = bench((x) => { x.cables = [cable('c', 'croc', '@p:1', 'm.p5'), cable('p', 'probe', 's.ch1', 't1.5.a', null)]; }); expect(tidy(b)).toBe(0); expect(same(b, 'm.p5', 't1.5.e')).toBe(true); });
  it('a probe on its own ground clip reads nothing', async () => { const t = await TestBench.create(), b = bench((x) => { x.scope.power = true; x.cables = [cable('p', 'probe', 's.ch1', '@p:2', null)]; }); expect(tidy(b)).toBe(0); expect(evaluate(t.sim, b, [{ set: {}, settle: 0.002, window: 0.01 }], [['s.ch1', 'earth']])[0][0]!.rms).toBeLessThan(1e-6); });
  it('falls off when there is nothing left to hold, and where that end lay', () => {
    const b = bench(wired('clips on the probe')); expect(tidy(b)).toBe(0); b.cables[1].ends[1].rest = [12, 0, 21]; tidy(b); expect(b.cables[0].ends[1].rest).toEqual([12, 0, 21]); b.cables.pop(); expect(tidy(b)).toBe(2); expect(b.cables[0].ends[1]).toMatchObject({ at: null, rest: [12, 0, 21] });
  });
  it.each([
    ['a cable that is not there', ['@zz:0', null], [null, null]], ['an end it does not have', ['@d:7', null], [null, null]], ['itself', ['@c:0', null], [null, null]], ['each other', ['@d:0', null], ['@c:0', null]],
  ] as const)('a file with a clip on %s is put right when it is read', (_, x, y) => { const p = JSON.parse(JSON.stringify(newProject())); p.bench.cables = [cable('c', 'croc', ...x), cable('d', 'croc', ...y)]; const r = readProject(p), n = r.bench.cables.flatMap((c) => c.ends).filter((e) => e.at).length; expect(n).toBeLessThan(2); buildDeck(r.bench); for (const c of r.bench.cables) c.ends.forEach((_, i) => expect(rootOf(r.bench, c.id, i)).not.toBeNull()); });
  it('no clip holds a coaxial plug, nor a plug that is in its socket', () => {
    const b = bench((x) => { x.cables = [cable('p', 'probe'), cable('c', 'croc', '@p:0', '@j:0'), cable('j', 'jumper')]; }); expect(tidy(b)).toBe(1); expect(b.cables[1].ends.map((e) => e.at)).toEqual([null, '@j:0']); b.cables[2].ends[0].at = 't1.5.a'; expect(tidy(b)).toBe(1);
  });
  it('knows what hangs on what', () => { const b = bench((x) => { x.cables = [cable('a', 'croc', '@b:0'), cable('b', 'croc', '@c:1'), cable('c', 'croc')]; }); expect(hangsOn(b, '@b:0', 'c', 1)).toBe(true); expect(hangsOn(b, '@c:1', 'a', 0)).toBe(false); expect(rootOf(b, 'a', 0)).toMatchObject({ i: 1, c: { id: 'c' } }); expect(capacity('@c:1')).toBe(2); });
  it('survives a save, and older labs refuse the file rather than misread it', () => { const p = newProject({ bench: bench((x) => { x.cables = [cable('q', 'bncclip', 'g.ch1', '@p:1', '@p:2'), cable('p', 'probe', 's.ch1')]; }) }), r = readProject(JSON.parse(JSON.stringify(p))); expect(r).toEqual(p); expect(r.v).toBe(3); });
});

describe('the bench top', () => {
  it('turned coordinates go there and back', () => { const p = { x: 5, z: -3, ry: 37 }, [x, z] = toBench(p, 4, 9), [u, v] = toLocal(p, x, z); expect(u).toBeCloseTo(4); expect(v).toBeCloseTo(9); });
  it('the usual layout stands free, and every instrument can be turned a full circle somewhere', () => { const b = defaultBench(); for (const id of DEVICE_IDS) { expect(standsFree(b.place, id, b.place[id])).toBe(true); for (let a = -180; a < 180; a += 15) { const e = emptyBench(); expect(findPlace(e.place, id, { x: 0, z: 0, ry: a })).not.toBeNull(); } } });
  it('nothing may stand in another instrument or over the edge', () => { const b = defaultBench(), t = b.place.trainer; expect(standsFree(b.place, 'meter', { x: t.x, z: t.z, ry: 45 })).toBe(false); expect(standsFree(b.place, 'meter', { x: 91, z: 0, ry: 0 })).toBe(false); const p = findPlace(b.place, 'meter', { x: t.x, z: t.z, ry: 45 })!; expect(standsFree(b.place, 'meter', p)).toBe(true); });
  it('things are laid down beside instruments, not under them', () => { const b = defaultBench(), [x, z] = clearSpot(b.place, b.place.trainer.x, b.place.trainer.z); expect(under(b.place, x, z)).toBeNull(); for (let i = 0; i < 30; i++) { const r = restSpot(b); expect(under(b.place, r[0], r[2])).toBeNull(); b.parts.push({ id: 'p' + i, type: 'resistor', pins: [null, null], rest: r }); } expect(new Set(b.parts.map((p) => p.rest!.join())).size).toBeGreaterThan(25); });
  it('something new lies free, in front of the trainer on an upright screen and beside it on a wide one', () => { const b = defaultBench(), seen = new Set<string>(); for (let k = 0; k < 8; k++) { const [x, , z] = restSpot(b, true); expect(under(b.place, x, z, 2)).toBeNull(); expect(Math.abs(x)).toBeLessThan(35); expect(z).toBeGreaterThan(26); seen.add(`${x},${z}`); b.cables.push({ ...cable(`w${k}`, 'croc'), ends: [{ at: null, rest: [x, 0, z] }, { at: null, rest: [x + 3, 0, z + 2] }] }); } expect(seen.size).toBe(8); expect(restSpot(defaultBench())[0]).toBeGreaterThan(40); });
  it('an instrument put away lets go of its plugs and keeps its settings', () => {
    const b = bench((x) => { x.scope.power = true; x.scope.ch[1].vdiv = 0.05; x.cables = [cable('w', 'probe', 's.ch2', 't1.5.a', 'm.gnd1'), cable('v', 'bnc', 'g.ch1', 's.ch1')]; }); stow(b, 'scope');
    expect(b.place.scope.away).toBe(true); expect(b.cables[0].ends.map((e) => e.at)).toEqual([null, 't1.5.a', 'm.gnd1']); expect(b.cables[1].ends.map((e) => e.at)).toEqual(['g.ch1', null]); expect(b.scope.power).toBe(false); expect(b.scope.ch[1].vdiv).toBe(0.05); for (const c of b.cables) for (const e of c.ends) if (!e.at) expect(under(b.place, e.rest![0], e.rest![2])).toBeNull(); expect(() => buildDeck(b)).not.toThrow();
  });
  it('the trainer put away lays its parts on the bench', () => { const b = bench((x) => { x.parts = [{ id: 'r', type: 'resistor', pins: ['t1.5.a', 't1.9.a'] }]; }); stow(b, 'trainer'); expect(b.parts[0].pins).toEqual([null, null]); expect(b.parts[0].rest).toBeDefined(); });
  it('a loose end may lie on the breadboard, goes with the trainer, and is not left under another instrument', () => {
    const b = bench((x) => { x.cables = [cable('w', 'probe')]; }), T = b.place.trainer, [x, z] = toBench(T, DECK.x, DECK.z); expect(onDeck(b.place, x, z)).toBe(true); expect(onDeck(b.place, ...toBench(T, -15, 0))).toBe(false); expect(clearSpot(b.place, x, z, 1.5, true)).toEqual([x, z]); expect(under(b.place, ...clearSpot(b.place, x, z))).toBeNull();
    b.cables[0].ends[2].rest = [x, 0, z]; expect(aboard(b)).toHaveLength(1); clearFrom(b); expect(b.cables[0].ends[2].rest).toEqual([x, 0, z]); clearFrom(b, () => false); expect(under(b.place, b.cables[0].ends[2].rest![0], b.cables[0].ends[2].rest![2])).toBeNull();
    const m = b.place.meter; b.cables[0].ends[1].rest = [m.x, 0, m.z]; clearFrom(b); expect(under(b.place, b.cables[0].ends[1].rest![0], b.cables[0].ends[1].rest![2])).toBeNull();
  });
  it('footprints are the sizes the scene uses', () => { for (const id of DEVICE_IDS) { expect(FOOT[id][0]).toBeGreaterThan(4); expect(FOOT[id][1]).toBeGreaterThan(4); } });
});

describe('store and project', () => {
  const s = () => useLab.getState();
  it('taking a cable holds its first end and leaves the others on the bench; each keeps a lasting name', () => {
    s().open(newProject()); s().takeCable('probe', '#ffe14a'); const c = s().project.bench.cables[0]; expect(s().hold).toMatchObject({ kind: 'end', id: c.id, end: 0 }); expect(c.ends.every((e) => e.at === null && !!e.rest)).toBe(true); expect(c.no).toBe(1); expect(c.len).toBe(75); s().drop();
    s().takeCable('probe', '#ffe14a'); s().drop(); expect(s().project.bench.cables.map((x) => x.no)).toEqual([1, 2]); s().remove({ kind: 'cable', id: c.id }); s().takeCable('probe', '#ffe14a'); s().drop(); expect(s().project.bench.cables.map((x) => x.no)).toEqual([2, 3]); expect(new Set(s().project.bench.cables.map((x) => x.id)).size).toBe(2);
  });
  it('an instrument is put away and taken out as one step each', () => { s().open(newProject()); s().store('scope', true); expect(s().project.bench.place.scope.away).toBe(true); s().store('scope', false); expect(s().project.bench.place.scope.away).toBeUndefined(); s().undo(); expect(s().project.bench.place.scope.away).toBe(true); s().undo(); expect(s().project.bench.place.scope.away).toBeUndefined(); });
  it('a bench with loose, clipped and stowed things survives a save', () => {
    const p = newProject({ assist: 'realistic', bench: bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, tol: 1, variant: undefined, pins: [null, null], rest: [40, 0, 5] }]; delete (x.parts[0] as { variant?: string }).variant; x.cables = [cable('a', 'probe', 's.ch1', leadPoint('r1', 0), null), cable('b', 'croc', 'm.p5', leadPoint('r1', 1))]; x.cables[0].ends[0].loose = true; x.cables[0].ends[2].ry = 1.2; x.place.meter.away = true; x.place.gen.ry = -75; }), ropes: { a: [[1, 2, 3], [4, 5, 6]] } });
    expect(readProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  it('a file of format 1 is read, and one that is newer is refused', () => { const p = JSON.parse(JSON.stringify(newProject())); p.v = 1; expect(readProject(p).v).toBe(3); p.v = 2; expect(readProject(p).v).toBe(3); p.v = 4; expect(() => readProject(p)).toThrow(/ใหม่กว่า/); });
  it('labels a leg by its part', () => { const b = bench((x) => { x.parts = [{ id: 'r1', type: 'resistor', value: 1000, pins: [null, null] }]; }); expect(pointLabel(leadPoint('r1', 0), b)).toMatch(/ขา/); });
});
