// Netlist equivalence. Decides whether the wiring on the bench is the same circuit as a reference,
// whatever holes, wire routes or part positions were used.
import type { Bench, Part, PointId } from '../core/types';
import { PARTS, fmt } from '../core/parts';
import { type Nets, buildNets } from '../core/netlist';
import { groupOf, leadPoint, pointLabel } from '../core/points';
import { mated } from '../core/types';
import type { Net, NetPart } from './format';

/** parts whose pins can be swapped end for end */
const SYM: Record<string, number[]> = { resistor: [1, 0], cap: [1, 0], inductor: [1, 0], pot: [2, 1, 0], switch: [2, 1, 0], speaker: [1, 0] };
export interface Match {
  ok: boolean;
  /** free net name -> a hole or terminal on that conductor */
  at: Map<Net, PointId>;
  matched: number; total: number;
  /** what is still missing or wrong, in words */
  why: string | null;
  /** parts that take part in the circuit */
  used: string[];
}
export const idealNets = (b: Bench): Nets => buildNets({ ...b, sim: { ...b.sim, realistic: false } });
/** names with a dot are real terminals; anything else is a free name inside the reference circuit */
export const isFixed = (n: Net) => n === 'earth' || n.includes('.');
const root = (n: Nets, x: Net) => n.find(groupOf(x));

const NICE: Record<string, string> = { 'm.gnd': 'GND', 'm.gnd1': 'GND', earth: 'กราวด์ของเครื่องวัด' };
export const netName = (x: Net) => NICE[x] ?? (isFixed(x) ? pointLabel(x) : `จุด ${x}`);
export function describe(p: NetPart): string {
  const t = [p.t].flat()[0], d = PARTS.get(t)!, v = p.v !== undefined && d.unit ? ` ${fmt(p.v, d.unit)}` : '';
  const uniq = [...new Set(p.pins.filter(Boolean))];
  return p.pins.length <= 3 ? `${d.th}${v} ต่อระหว่าง ${uniq.map(netName).join(' กับ ')}` : `${d.name}`;
}

export function matchCircuit(b: Bench, circuit: NetPart[]): Match {
  const n = idealNets(b), held = new Set(b.cables.flatMap((c) => c.ends.filter(mated).map((e) => e.at)));
  // where a leg is: in a hole, or in the air with a clip on it
  const leg = (p: Part, i: number): PointId | null => p.pins[i] ?? (held.has(leadPoint(p.id, i)) ? leadPoint(p.id, i) : null), live = b.parts.filter((p) => p.pins.some((_, i) => leg(p, i)));
  // where every conductor can be touched
  const spot = new Map<string, PointId>(), see = (p: PointId | null) => { if (p) { const r = n.find(groupOf(p)); if (!spot.has(r)) spot.set(r, p); } };
  for (const p of live) p.pins.forEach((_, i) => see(leg(p, i))); for (const c of b.cables) c.ends.forEach((e) => { if (mated(e)) see(e.at); });
  const fixed = [...new Set(circuit.flatMap((p) => p.pins).filter((x) => x && isFixed(x)))], net = new Map<Net, string>(), taken = new Map<string, Net>();
  const fail = (why: string): Match => ({ ok: false, at: new Map(), matched: 0, total: circuit.length, why, used: [] });
  for (const f of fixed) {
    const r = root(n, f), o = taken.get(r); net.set(f, r);
    if (o && !(/^(m\.gnd\d?|earth)$/.test(o) && /^(m\.gnd\d?|earth)$/.test(f)) && groupOf(o) !== groupOf(f)) return fail(`${netName(o)} กับ ${netName(f)} ถูกต่อถึงกัน`);
    taken.set(r, f);
  }
  const pinNets = new Map<string, (string | null)[]>(live.map((p) => [p.id, p.pins.map((_, i) => { const h = leg(p, i); return h ? n.find(groupOf(h)) : null; })]));
  const fits = (p: Part, q: NetPart) => { if (![q.t].flat().includes(p.type) || p.damaged) return false; const v = p.value ?? PARTS.get(p.type)!.def; if (q.v !== undefined && !(v !== undefined && Math.abs(v / q.v - 1) < 0.011)) return false; return !q.variant || (p.variant ?? PARTS.get(p.type)!.variants?.[0].key) === q.variant; };
  // the rarest and best-anchored element first keeps the search short
  const order = circuit.map((q, i) => ({ q, i, w: live.filter((p) => fits(p, q)).length * 10 - q.pins.filter((x) => x && isFixed(x)).length }));
  order.sort((x, y) => x.w - y.w);
  const used = new Set<string>(); let best = 0, stuck: NetPart | null = order[0]?.q ?? null, steps = 0;
  const go = (k: number): boolean => {
    if (k > best) { best = k; stuck = order[k]?.q ?? null; } if (k === order.length) return true; if (++steps > 60000) return false;
    // among the rest prefer an element that touches a conductor already known
    let j = k; for (let i = k; i < order.length; i++) if (order[i].q.pins.some((x) => x && net.has(x))) { j = i; break; }
    [order[k], order[j]] = [order[j], order[k]]; const q = order[k].q;
    for (const p of live) {
      if (used.has(p.id) || !fits(p, q)) continue; const real = pinNets.get(p.id)!, sym = SYM[p.type];
      for (const map of sym ? [null, sym] : [null]) {
        const added: Net[] = []; let ok = true;
        for (let i = 0; i < q.pins.length && ok; i++) {
          const want = q.pins[i]; if (!want) continue; const r = real[map ? map[i] : i], have = net.get(want);
          if (!r) ok = false; else if (have !== undefined) ok = have === r; else if (taken.has(r)) ok = false; else { net.set(want, r); taken.set(r, want); added.push(want); }
        }
        if (ok) { used.add(p.id); if (go(k + 1)) return true; used.delete(p.id); }
        for (const a of added) { taken.delete(net.get(a)!); net.delete(a); }
      }
    }
    [order[k], order[j]] = [order[j], order[k]]; return false;
  };
  if (!go(0)) { const d = live.find((p) => p.damaged); return { ...fail(stuck ? `${d ? 'มีชิ้นส่วนเสียหาย และ' : ''}ยังไม่พบ ${describe(stuck)}` : 'ยังไม่มีวงจร'), matched: best }; }
  const at = new Map<Net, PointId>(); for (const [k, r] of net) at.set(k, isFixed(k) && k !== 'earth' ? k : spot.get(r) ?? k);
  // another part bridging two conductors of the circuit changes it
  const extra = live.find((p) => !used.has(p.id) && !p.damaged && new Set(pinNets.get(p.id)!.filter((r) => r && taken.has(r))).size > 1);
  return { ok: !extra, at, matched: circuit.length, total: circuit.length, used: [...used], why: extra ? `มี${PARTS.get(extra.type)!.th} เกินมาในวงจร` : null };
}
