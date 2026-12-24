// Where things stand on the bench top, and what is still plugged into what. Nothing here knows about 3D or pictures.
import { type Bench, type Cable, type CableEnd, type CableKind, type DeviceId, type Place, type PointId, connections } from './types';
import { BOARD_L, BOARD_W } from './board';
import { PANEL, CABLE_ENDS, CABLE_INFO, bares, connOf, deviceOf, grips, leadOf, ordinal, wireOf } from './points';

export { cableName, ordinal } from './points';

export const BENCH = { x0: -88, x1: 92, z0: -36, z1: 38 };
/** half width and half depth of every instrument on the bench, cm */
export const FOOT: Record<DeviceId, [number, number]> = { trainer: [17.7, 13.4], scope: [16.1, 6.1], gen: [12.9, 10.6], meter: [5.1, 7.6] };
export const DEVICE_IDS = Object.keys(FOOT) as DeviceId[];

/** bench coordinates to the instrument's own, before its tilt */
export function toLocal(p: Place, x: number, z: number): [number, number] { const a = (p.ry * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = x - p.x, dz = z - p.z; return [dx * c - dz * s, dx * s + dz * c]; }
export function toBench(p: Place, lx: number, lz: number): [number, number] { const a = (p.ry * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [p.x + lx * c + lz * s, p.z - lx * s + lz * c]; }

/** the instrument standing on this spot */
export function under(place: Bench['place'], x: number, z: number, margin = 0, skip?: DeviceId): DeviceId | null {
  for (const id of DEVICE_IDS) { const p = place[id]; if (p.away || id === skip) continue; const [lx, lz] = toLocal(p, x, z), [hx, hz] = FOOT[id]; if (Math.abs(lx) < hx + margin && Math.abs(lz) < hz + margin) return id; }
  return null;
}
/** the breadboard in the trainer's own coordinates: the one part of an instrument that is flat and free enough to lay a plug on */
export const DECK = { x: PANEL.boardX - PANEL.w / 2, z: PANEL.boardZ - PANEL.d / 2, hx: BOARD_W / 2 - 0.4, hz: BOARD_L / 2 - 0.4 };
export function onDeck(place: Bench['place'], x: number, z: number): boolean { const p = place.trainer; if (p.away) return false; const [lx, lz] = toLocal(p, x, z); return Math.abs(lx - DECK.x) < DECK.hx && Math.abs(lz - DECK.z) < DECK.hz; }
const corners = (id: DeviceId, p: Place, m = 0): [number, number][] => { const [hx, hz] = FOOT[id]; return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => toBench(p, a * (hx + m), b * (hz + m))); };
/** separating axis test for two turned rectangles */
function overlap(a: [number, number][], b: [number, number][]) {
  for (const q of [a, b]) for (let i = 0; i < 2; i++) {
    const nx = q[i + 1][1] - q[i][1], nz = q[i][0] - q[i + 1][0], span = (o: [number, number][]) => { const v = o.map(([x, z]) => x * nx + z * nz); return [Math.min(...v), Math.max(...v)]; }, [a0, a1] = span(a), [b0, b1] = span(b);
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
/** the instrument may stand there: on the bench, and not in another one */
export function standsFree(place: Bench['place'], id: DeviceId, p: Place): boolean {
  const c = corners(id, p); if (c.some(([x, z]) => x < BENCH.x0 || x > BENCH.x1 || z < BENCH.z0 + 1 || z > BENCH.z1)) return false;
  return !DEVICE_IDS.some((o) => o !== id && !place[o].away && overlap(c, corners(o, place[o])));
}
/** a free place for an instrument, as near as possible to where it is wanted */
export function findPlace(place: Bench['place'], id: DeviceId, want: Place): Place | null {
  for (let r = 0; r <= 120; r += 3) { const n = r ? Math.max(8, Math.round(r * 1.2)) : 1; for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, p = { x: +(want.x + Math.cos(a) * r).toFixed(1), z: +(want.z + Math.sin(a) * r).toFixed(1), ry: want.ry }; if (standsFree(place, id, p)) return p; } }
  return null;
}
/** nearest spot on the bare bench top, away from instruments */
export function clearSpot(place: Bench['place'], x: number, z: number, margin = 1.5, /** the breadboard will do as well */ deck = false, near?: (x: number, z: number) => boolean, /** no further than this */ most = 140): [number, number] {
  const ok = (a: number, b: number) => a > BENCH.x0 + 3 && a < BENCH.x1 - 3 && b > BENCH.z0 + 6 && b < BENCH.z1 - 3 && (!under(place, a, b, margin) || (deck && onDeck(place, a, b))) && (!near || near(a, b));
  if (ok(x, z)) return [x, z];
  for (let r = 1; r < most; r += 1.5) { const n = Math.max(8, Math.round(r * 1.5)); for (let k = 0; k < n; k++) { const a = Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((Math.PI * 2) / n), u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (ok(u, v)) return [+u.toFixed(1), +v.toFixed(1)]; } }
  return [BENCH.x1 - 6, BENCH.z1 - 6];
}
/** a tidy free spot for something new, clear of instruments and of whatever already lies there. `tall`: an upright screen shows the bench in front of the trainer, but not its sides. */
export function restSpot(b: Bench, tall = false): [number, number, number] {
  const lying: [number, number][] = [...b.parts.filter((p) => !p.pins.some(Boolean) && p.rest).map((p) => [p.rest![0], p.rest![2]] as [number, number]), ...b.cables.flatMap((c) => c.ends.filter((e) => !e.at && e.rest).map((e) => [e.rest![0], e.rest![2]] as [number, number]))];
  const row = (x0: number, x1: number, z0: number, z1: number) => { const o: [number, number][] = []; for (let z = z0; z <= z1; z += 4.4) for (let x = x0; x <= x1; x += 5) o.push([x, z]); return o; };
  const front = row(-22, 34, 28, 33), near = tall ? front.sort((p, q) => Math.abs(p[0] - 1) - Math.abs(q[0] - 1)) : [];
  for (const [x, z] of [...near, ...row(42, 57, 2, 24), ...row(-52, -30, 4, 26), ...front, ...row(-80, 84, -28, 33)]) if (!under(b.place, x, z, 2.5) && !lying.some(([u, v]) => Math.abs(u - x) < 4 && Math.abs(v - z) < 3.6)) return [x, 0, z];
  return [46, 0, 8];
}

// ---------------------------------------------------------------- cables
export const cableOf = (b: Bench, id: string) => b.cables.find((c) => c.id === id);
export const endKey = (c: { id: string }, i: number) => `${c.id}:${i}`;
export const nextNo = (b: Bench, kind: CableKind) => Math.max(0, ...b.cables.filter((c) => c.kind === kind).map((c) => ordinal(b, c))) + 1;

/** flexible lengths between two ends, cm. A jumper is cut to fit, up to its reel length. */
export const TAIL = 18, GROUND_LEAD = 16;
export function slackBetween(c: Cable, i: number, j: number): number {
  const L = c.kind === 'jumper' ? CABLE_INFO.jumper.len[0] : c.len; if (!L) return Infinity; const [a, b] = i < j ? [i, j] : [j, i];
  if (c.kind === 'probe') return a === 0 && b === 1 ? L : a === 1 ? GROUND_LEAD : L + GROUND_LEAD;
  if (c.kind === 'bncclip') return a === 0 ? L : TAIL * 2;
  return L;
}
/** the ends that carry the signal of this cable, and its return */
export const isGround = (c: Cable, i: number) => CABLE_ENDS[c.kind].length === 3 && i === 2;

/** take a connector off whatever it is on */
export function unplug(e: CableEnd, rest?: [number, number, number]) { e.at = null; delete e.loose; delete e.over; if (rest) e.rest = rest; }
/** the end this point ends up on when one clip holds another: the first that is not itself clipped to a connector */
export function rootOf(b: Bench, id: string, i: number): { c: Cable; i: number } | null { let c = cableOf(b, id); for (let n = 0; c && c.ends[i] && n < 99; n++) { const w = c.ends[i].at && wireOf(c.ends[i].at!); if (!w) return { c, i }; c = cableOf(b, w.cable); i = w.end; } return null; }
/** does this point hang, clip by clip, on that end? */
export function hangsOn(b: Bench, p: PointId | null, id: string, i: number): boolean { for (let n = 0; p && n < 99; n++) { const w = wireOf(p); if (!w) return false; if (w.cable === id && w.end === i) return true; p = cableOf(b, w.cable)?.ends[w.end]?.at ?? null; } return false; }
/** everything clipped to the metal of this end */
export const guests = (b: Bench, id: string, i: number): { c: Cable; i: number }[] => { const p = `@${id}:${i}`; return b.cables.flatMap((c) => c.ends.flatMap((e, k) => (e.at === p ? [{ c, i: k }] : []))); };
/** a plug goes all the way into its socket, so its metal is out of reach there */
const sinks = (c: Cable, i: number) => { const k = connOf(c, i); return k === 'pin' || k === 'banana'; };
/** connectors whose contact has gone: the leg or the connector they were clipped to, or the plug under them, is no longer there. Returns how many fell off. */
export function tidy(b: Bench): number {
  let n = 0;
  for (const c of b.cables) for (const e of c.ends) {
    if (!e.at) continue; const l = leadOf(e.at), w = wireOf(e.at), h = w && cableOf(b, w.cable);
    const gone = w ? !h?.ends[w.end] || !grips(connOf(c, c.ends.indexOf(e))) || !bares(connOf(h, w.end)) || (!!h.ends[w.end].at && sinks(h, w.end)) || hangsOn(b, e.at, c.id, c.ends.indexOf(e)) : l ? !b.parts.some((p) => p.id === l.part && l.pin < p.pins.length) : e.over ? !seated(b, e.at) : false;
    if (gone) { unplug(e, e.rest ?? restSpot(b)); n++; }
  }
  // a clip on a loose end lies where that end lies, also when the end is taken from under it
  for (const c of b.cables) c.ends.forEach((e, i) => { if (!e.at || !wireOf(e.at)) return; const r = rootOf(b, c.id, i), q = r && r.c.ends[r.i]; if (q && !q.at && q.rest) e.rest = [...q.rest]; });
  return n;
}
/** something that takes up the hole is in it */
const seated = (b: Bench, at: PointId) => b.parts.some((p) => p.pins.includes(at)) || b.cables.some((c) => c.ends.some((e) => e.at === at && !e.over));
/** put an instrument in the cupboard: every plug comes out and stays on the bench, and what stood on its breadboard is laid down */
export function stow(b: Bench, id: DeviceId) {
  const p = b.place[id]; p.away = true;
  const lay = (dx: number): [number, number, number] => { const [x, z] = clearSpot(b.place, p.x + dx, Math.min(33, p.z + FOOT[id][1] * 0.6)); return [x, 0, z]; }; let k = 0;
  for (const c of b.cables) c.ends.forEach((e) => { if (e.at && deviceOf(e.at) === id) unplug(e, lay(((k++ * 7) % 40) - 18)); });
  if (id === 'trainer') { b.trainer.power = false; for (const q of b.parts) if (q.pins.some(Boolean)) { q.pins = q.pins.map(() => null); q.rest = restSpot(b); } } else if (id === 'scope') b.scope.power = false; else if (id === 'gen') b.gen.power = false; else b.meter.range = 'OFF';
  tidy(b);
}
/** the loose ends that lie on the trainer's breadboard, with their place on it */
export function aboard(b: Bench): { e: CableEnd; x: number; z: number }[] { return b.cables.flatMap((c) => c.ends.flatMap((e) => { if (e.at || !e.rest || !onDeck(b.place, e.rest[0], e.rest[2])) return []; const [x, z] = toLocal(b.place.trainer, e.rest[0], e.rest[2]); return [{ e, x, z }]; })); }
/** connectors lying where an instrument now stands make room for it, but for those that were on it before */
export function clearFrom(b: Bench, keep: (e: CableEnd) => boolean = (e) => onDeck(b.place, e.rest![0], e.rest![2])) { for (const c of b.cables) for (const e of c.ends) if (!e.at && e.rest && under(b.place, e.rest[0], e.rest[2], 0.8) && !keep(e)) { const [x, z] = clearSpot(b.place, e.rest[0], e.rest[2]); e.rest = [x, 0, z]; } for (const p of b.parts) if (!p.pins.some(Boolean) && p.rest && under(b.place, p.rest[0], p.rest[2], 0.8)) { const [x, z] = clearSpot(b.place, p.rest[0], p.rest[2]); p.rest = [x, 0, z]; } }

/** how many plugs or legs sit in every point. A clip on the metal of a plug takes no room in the hole. */
export function occupancy(b: Bench): Map<PointId, number> {
  const m = new Map<PointId, number>(), add = (p: PointId | null) => { if (p) m.set(p, (m.get(p) ?? 0) + 1); };
  for (const c of b.cables) for (const e of c.ends) if (!e.over) add(e.at);
  for (const p of b.parts) for (const h of p.pins) add(h);
  return m;
}
/** a breadboard contact and a coaxial jack take one plug; panel sockets take stacked pins and clips, a leg or a bare connector takes two clips */
export const capacity = (p: PointId) => (p[0] === '@' ? 2 : /^[tr]\d/.test(p) || /\.(ch\d|ext|bnc\d)$/.test(p) ? 1 : 3);
/** a clip can close on the metal of what is in this hole already */
export const canClipOver = (b: Bench, c: Cable, i: number, at: PointId, occ = occupancy(b)) => grips(connOf(c, i)) && at[0] !== '@' && (occ.get(at) ?? 0) >= capacity(at) && b.cables.flatMap((x) => x.ends).filter((e) => e.at === at && e.over).length < 2;

/** the instrument and port a cable comes from: its first end that is plugged into an instrument, not counting the end asked about */
export function sourceOf(c: Cable, not = -1): PointId | null { let any: PointId | null = null; for (const [i, e] of connections(c)) { if (i === not) continue; const d = deviceOf(e); if (d && d !== 'trainer') return e; any ??= e; } return any; }
