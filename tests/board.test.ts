// The breadboard and the act of plugging in: what is connected, what is not, and what a lead fits.
import { describe, expect, it } from 'vitest';
import { COLS, HOLES, PITCH, RAIL_HOLES, ROWS, holeOf, nearestHole, offsetHole, railHole, stripHole } from '../src/labs/electronics/core/board';
import { buildNets } from '../src/labs/electronics/core/netlist';
import { PART_LIST } from '../src/labs/electronics/core/parts';
import { CABLE_ENDS, TERMINALS, groupOf } from '../src/labs/electronics/core/points';
import { type Bench, type CableKind, defaultBench } from '../src/labs/electronics/core/types';

const groups = () => { const m = new Map<string, string[]>(); for (const h of HOLES) m.set(h.group, [...(m.get(h.group) ?? []), h.id]); return m; };
let n = 0; const plug = (b: Bench, kind: CableKind, ...at: (string | null)[]) => { b.cables.push({ id: `k${n++}`, kind, color: '#f00', ends: at.map((x) => ({ at: x })) } as never); return b; };
const joined = (b: Bench, p: string, q: string) => { const t = buildNets(b); return t.find(groupOf(p)) === t.find(groupOf(q)); };

describe('breadboard', () => {
  it('has the 2,820 tie points the maker states: 4 strips and 3 double rails', () => {
    expect(HOLES.length).toBe(2820); expect(new Set(HOLES.map((h) => h.id)).size).toBe(2820);
    const g = [...groups()]; expect(g.filter(([k]) => k.startsWith('t')).every(([, v]) => v.length === 5)).toBe(true); expect(g.filter(([k]) => k.startsWith('t')).length).toBe(4 * ROWS * 2);
    expect(g.filter(([k]) => k.startsWith('r')).map(([, v]) => v.length)).toEqual(Array(6).fill(RAIL_HOLES));
  });
  it('joins a-e and f-j of one row, and nothing across the gap, to the next row or to the next strip', () => {
    for (let s = 0; s < 4; s++) for (const row of [1, 17, 63]) {
      const of = (c: string, r = row, t = s) => groupOf(`t${t}.${r}.${c}`);
      for (const c of 'bcde') expect(of(c)).toBe(of('a')); for (const c of 'ghij') expect(of(c)).toBe(of('f'));
      expect(of('e')).not.toBe(of('f')); if (row < 63) expect(of('a', row + 1)).not.toBe(of('a')); if (s < 3) expect(of('j')).not.toBe(of('a', row, s + 1));
    }
  });
  it('keeps every rail apart from the others and from the strips', () => { const g = new Set<string>(); for (const r of [0, 1, 2]) for (const p of ['p', 'n'] as const) g.add(groupOf(railHole(r, p, 1))); expect(g.size).toBe(6); });
  it('finds the hole that was aimed at, and none between two holes that are too far away', () => {
    for (const h of HOLES) expect(nearestHole(h.x + PITCH * 0.3, h.z - PITCH * 0.3)?.id).toBe(h.id);
    const a = holeOf(stripHole(0, 1, 0))!; expect(nearestHole(a.x, a.z - 3)).toBeNull();
  });
  it('puts holes of a row 2.54 mm apart, with 7.62 mm over the gap', () => {
    const x = [...COLS].map((_, c) => holeOf(stripHole(1, 20, c))!.x); x.slice(1).forEach((v, i) => expect(v - x[i]).toBeCloseTo(i === 4 ? 3 * PITCH : PITCH, 9));
  });
});

describe('parts in the board', () => {
  it('every package fits with each pin on its own conductor', () => {
    for (const d of PART_LIST) { expect(d.foot.length, d.type).toBe(d.pins.length); const at = d.foot.map(([r, c]) => offsetHole('t0.20.e', r, c)); expect(at.every(Boolean), d.type).toBe(true); if (d.pkg === 'dip') expect(new Set(at.map((p) => groupOf(p!))).size, d.type).toBe(d.pins.length); }
  });
  it('a DIP runs down the left side and up the right side, as on the chip', () => {
    const d = PART_LIST.find((x) => x.type === '74LS00')!, at = d.foot.map(([r, c]) => offsetHole('t0.20.e', r, c)); expect([at[0], at[6], at[7], at[13]]).toEqual(['t0.20.e', 't0.26.e', 't0.26.f', 't0.20.f']);
  });
  it('a package does not hang over the end of the board', () => { expect(offsetHole('t0.63.e', 1, 0)).toBeNull(); });
});

describe('leads', () => {
  it('a jumper joins two points only while both ends are plugged in', () => {
    expect(joined(plug(defaultBench(), 'jumper', 't0.1.a', 't2.9.j'), 't0.1.c', 't2.9.f')).toBe(true);
    expect(joined(plug(defaultBench(), 'jumper', 't0.1.a', null), 't0.1.c', 't2.9.f')).toBe(false);
    expect(joined(defaultBench(), 't0.1.a', 't2.9.j')).toBe(false);
  });
  it('two leads that lie across each other stay apart', () => { const b = plug(plug(defaultBench(), 'jumper', 't0.1.a', 't2.60.a'), 'jumper', 't2.1.a', 't0.60.a'); expect(joined(b, 't0.1.a', 't0.60.a')).toBe(false); });
  it('a probe carries the signal on its tip and the instrument ground on its clip', () => {
    const b = plug(defaultBench(), 'probe', 's.ch1', 't0.5.a', 't0.9.a'); expect(joined(b, 't0.9.a', 'earth')).toBe(true); expect(joined(b, 't0.5.a', 'earth')).toBe(false); expect(joined(b, 't0.5.a', 't0.9.a')).toBe(false);
  });
  it('grounds of the trainer are one conductor; its supplies are not', () => { expect(groupOf('m.gnd1')).toBe(groupOf('m.gnd4')); expect(groupOf('m.p5')).not.toBe(groupOf('m.pv')); });
  it('every kind of lead has a socket it fits', () => {
    const jacks = new Set<string>(TERMINALS.map((t) => t.jack)); for (const [k, ends] of Object.entries(CABLE_ENDS)) { expect(ends.length, k).toBeGreaterThan(1); if (ends.some((e) => e.conn === 'bnc')) expect(jacks.has('bnc')).toBe(true); }
  });
});
