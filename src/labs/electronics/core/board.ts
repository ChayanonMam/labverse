// Solderless breadboard geometry and connectivity of the MCP M21-7000A trainer.
// All lengths are centimetres; origin is the board centre, x to the right, z towards the user.
//
// The vendor states 2,820 tie points. The product photo shows rail | strip | strip | rail | strip |
// strip | rail, and 4 terminal strips x 630 + 3 bus strips x 100 = 2,820 exactly, which is the
// layout used here. The vendor does not publish internal bus breaks: each bus line is modelled as
// continuous (Approximation, see docs/ACCURACY.md).

export const PITCH = 0.254;
export const ROWS = 63;
export const COLS = 'abcdefghij';
export const RAIL_HOLES = 50;
export const BOARD_W = 17.05;
export const BOARD_L = 16.6;
const RAIL_W = 0.95;
const STRIP_W = 3.55;

export interface StripGeom { kind: 'strip' | 'rail'; index: number; x: number; w: number }

export const LAYOUT: StripGeom[] = (() => {
  const order: ['rail' | 'strip', number][] = [['rail', 0], ['strip', 0], ['strip', 1], ['rail', 1], ['strip', 2], ['strip', 3], ['rail', 2]];
  let x = -BOARD_W / 2;
  return order.map(([kind, index]) => {
    const w = kind === 'rail' ? RAIL_W : STRIP_W;
    const g = { kind, index, x: x + w / 2, w };
    x += w;
    return g;
  });
})();

const stripX = LAYOUT.filter((g) => g.kind === 'strip').map((g) => g.x);
const railX = LAYOUT.filter((g) => g.kind === 'rail').map((g) => g.x);
/** column offsets in pitches: 0.3 inch between e and f, so DIP packages straddle the gap */
const COL_OFF = [-5.5, -4.5, -3.5, -2.5, -1.5, 1.5, 2.5, 3.5, 4.5, 5.5];

export const rowZ = (row: number) => (row - 1 - (ROWS - 1) / 2) * PITCH;
/** bus holes come in groups of five with one pitch between groups */
export const railZ = (n: number) => (n - 1 + Math.floor((n - 1) / 5) - 29) * PITCH;

export interface Hole { id: string; group: string; x: number; z: number }

export const stripHole = (s: number, row: number, col: number) => `t${s}.${row}.${COLS[col]}`;
export const railHole = (r: number, pol: 'p' | 'n', n: number) => `r${r}.${pol}.${n}`;

export const HOLES: Hole[] = [];
export const HOLE_INDEX = new Map<string, number>();
const add = (h: Hole) => { HOLE_INDEX.set(h.id, HOLES.length); HOLES.push(h); };
for (let r = 0; r < 3; r++)
  for (const pol of ['p', 'n'] as const)
    for (let n = 1; n <= RAIL_HOLES; n++)
      add({ id: railHole(r, pol, n), group: `r${r}.${pol}`, x: railX[r] + (pol === 'p' ? -0.5 : 0.5) * PITCH, z: railZ(n) });
for (let s = 0; s < 4; s++)
  for (let row = 1; row <= ROWS; row++)
    for (let c = 0; c < 10; c++)
      add({ id: stripHole(s, row, c), group: `t${s}.${row}.${c < 5 ? 'L' : 'R'}`, x: stripX[s] + COL_OFF[c] * PITCH, z: rowZ(row) });

export const holeOf = (id: string) => { const i = HOLE_INDEX.get(id); return i === undefined ? undefined : HOLES[i]; };

/** Nearest hole by arithmetic (no scan over 2,820 meshes). null when farther than maxDist. */
export function nearestHole(x: number, z: number, maxDist = PITCH * 0.75): Hole | null {
  let best: Hole | null = null, bd = maxDist * maxDist;
  const tryHole = (id: string) => {
    const h = holeOf(id);
    if (!h) return;
    const d = (h.x - x) ** 2 + (h.z - z) ** 2;
    if (d < bd) { bd = d; best = h; }
  };
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  for (let s = 0; s < 4; s++) {
    if (Math.abs(x - stripX[s]) > STRIP_W) continue;
    const row = clamp(Math.round(z / PITCH + (ROWS - 1) / 2) + 1, 1, ROWS);
    const u = (x - stripX[s]) / PITCH;
    let c = 0;
    for (let i = 1; i < 10; i++) if (Math.abs(COL_OFF[i] - u) < Math.abs(COL_OFF[c] - u)) c = i;
    tryHole(stripHole(s, row, c));
  }
  for (let r = 0; r < 3; r++) {
    if (Math.abs(x - railX[r]) > RAIL_W) continue;
    const slot = Math.round(z / PITCH + 29);
    for (const k of [slot - 1, slot, slot + 1]) {
      const n = k - Math.floor(k / 6) + 1;
      if (k < 0 || k % 6 === 5 || n > RAIL_HOLES) continue;
      tryHole(railHole(r, x < railX[r] ? 'p' : 'n', n));
    }
  }
  return best;
}

export interface HolePos { strip: number; row: number; col: number }
export function parseStripHole(id: string): HolePos | null {
  const m = /^t(\d)\.(\d+)\.([a-j])$/.exec(id);
  return m ? { strip: +m[1], row: +m[2], col: COLS.indexOf(m[3]) } : null;
}

/** Hole at an offset in rows / column pitches from another hole of the same strip. */
export function offsetHole(id: string, dRow: number, dPitch: number): string | null {
  const p = parseStripHole(id);
  if (!p) return null;
  const target = COL_OFF[p.col] + dPitch;
  const col = COL_OFF.findIndex((c) => Math.abs(c - target) < 0.01);
  const row = p.row + dRow;
  return col < 0 || row < 1 || row > ROWS ? null : stripHole(p.strip, row, col);
}

export function holeLabel(id: string): string {
  const p = parseStripHole(id);
  if (p) return `แถบ ${p.strip + 1} แถว ${p.row}${COLS[p.col]}`;
  const m = /^r(\d)\.([pn])\.(\d+)$/.exec(id);
  return m ? `รางไฟ ${+m[1] + 1} ${m[2] === 'p' ? '+' : '−'} ช่อง ${m[3]}` : id;
}
