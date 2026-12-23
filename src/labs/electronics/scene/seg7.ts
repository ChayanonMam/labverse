import * as THREE from 'three';

// segment outlines in a 1 x 1.8 digit cell: a b c d e f g dp
const S = 0.1;
const H = (x: number, y: number, w: number) => [[x - w / 2, y], [x - w / 2 + S, y - S], [x + w / 2 - S, y - S], [x + w / 2, y], [x + w / 2 - S, y + S], [x - w / 2 + S, y + S]];
const V = (x: number, y: number, h: number) => H(0, 0, h).map(([a, b]) => [x + b, y + a]);
const SEGS = [H(0, -0.72, 0.72), V(0.4, -0.36, 0.66), V(0.4, 0.36, 0.66), H(0, 0.72, 0.72), V(-0.4, 0.36, 0.66), V(-0.4, -0.36, 0.66), H(0, 0, 0.72),
  Array.from({ length: 8 }, (_, i) => [0.6 + 0.09 * Math.cos((i / 8) * 6.283), 0.76 + 0.09 * Math.sin((i / 8) * 6.283)])];

/** Row of seven-segment digits drawn as flat lit shapes in one mesh. Faces +Y, reading direction +X. */
export class SevenSeg {
  readonly mesh: THREE.Mesh;
  private color: THREE.BufferAttribute;
  private range: [number, number][] = [];
  private last: number[];
  constructor(readonly digits: number, h: number, pitch: number, private on: THREE.Color, private off: THREE.Color, slant = 0.12) {
    const pos: number[] = [], k = h / 1.8;
    for (let d = 0; d < digits; d++) for (const s of SEGS) {
      const start = pos.length / 3;
      for (let i = 1; i + 1 < s.length; i++) for (const j of [0, i + 1, i]) { const [x, y] = s[j]; pos.push(d * pitch + (x - y * slant) * k, 0, y * k); }
      this.range.push([start, pos.length / 3]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.color = new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3);
    g.setAttribute('color', this.color);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.toneMapped = false;
    this.mesh = new THREE.Mesh(g, m);
    this.last = Array(digits * 8).fill(-1);
    this.set(Array(digits * 8).fill(0));
  }
  /** brightness 0..1 of every segment, 8 per digit in the order a b c d e f g dp */
  set(v: number[]) {
    let dirty = false;
    const c = new THREE.Color();
    v.forEach((x, i) => {
      const q = Math.round(x * 50) / 50;
      if (this.last[i] === q) return;
      this.last[i] = q; dirty = true;
      c.copy(this.off).lerp(this.on, q);
      for (let k = this.range[i][0]; k < this.range[i][1]; k++) this.color.setXYZ(k, c.r, c.g, c.b);
    });
    if (dirty) this.color.needsUpdate = true;
    return dirty;
  }
}
/** patterns abcdefg for 0-9 on the trainer's own displays */
export const DIGIT = [0b1111110, 0b0110000, 0b1101101, 0b1111001, 0b0110011, 0b1011011, 0b1011111, 0b1110000, 0b1111111, 0b1111011];
export const segBits = (pat: number, dp = false) => [6, 5, 4, 3, 2, 1, 0].map((k) => (pat >> k) & 1).concat(dp ? 1 : 0);
/** "1234.5" right-aligned over n digits */
export function segText(s: string, n: number): number[] {
  const cells: number[][] = [];
  for (const ch of s) { if (ch === '.') { if (cells.length) cells[cells.length - 1][7] = 1; continue; } cells.push(ch === '-' ? segBits(1) : /\d/.test(ch) ? segBits(DIGIT[+ch]) : segBits(0)); }
  while (cells.length < n) cells.unshift(segBits(0));
  return cells.slice(-n).flat();
}
