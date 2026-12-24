// Picking on detailed models: a tree of boxes over the triangles of each still mesh, so that a ray looks at a few dozen of them instead of all.
import * as THREE from 'three';

const LEAF = 6, FEW = 48;
interface Tree { /** min x y z, max x y z of every node */ box: Float32Array; /** leaf: first entry in `tri` and count; else: index of the right child and 0. The left child follows its parent. */ at: Int32Array; n: Int32Array; tri: Uint32Array }
const trees = new WeakMap<THREE.BufferGeometry, Tree>();

function grow(g: THREE.BufferGeometry): Tree {
  const pos = g.attributes.position, ix = g.index, N = Math.floor((ix ? ix.count : pos.count) / 3), lo = new Float32Array(N * 3), hi = new Float32Array(N * 3), mid = new Float32Array(N * 3);
  for (let t = 0; t < N; t++) for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (let c = 0; c < 3; c++) { const v = pos.getComponent(ix ? ix.getX(t * 3 + c) : t * 3 + c, k); if (v < a) a = v; if (v > b) b = v; } lo[t * 3 + k] = a; hi[t * 3 + k] = b; mid[t * 3 + k] = (a + b) / 2; }
  const tri = Uint32Array.from({ length: N }, (_, i) => i), box: number[] = [], at: number[] = [], n: number[] = [];
  const node = (from: number, to: number) => {
    const me = at.length, a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity], p = [Infinity, Infinity, Infinity], q = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) { const j = tri[i] * 3 + k; if (lo[j] < a[k]) a[k] = lo[j]; if (hi[j] > b[k]) b[k] = hi[j]; if (mid[j] < p[k]) p[k] = mid[j]; if (mid[j] > q[k]) q[k] = mid[j]; }
    box.push(...a, ...b); at.push(from); n.push(to - from); if (to - from <= LEAF) return;
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], k = d[0] >= d[1] && d[0] >= d[2] ? 0 : d[1] >= d[2] ? 1 : 2, m = (from + to) >> 1; tri.subarray(from, to).sort((x, y) => mid[x * 3 + k] - mid[y * 3 + k]);
    n[me] = 0; node(from, m); at[me] = at.length; node(m, to);
  };
  if (N) node(0, N); return { box: Float32Array.from(box), at: Int32Array.from(at), n: Int32Array.from(n), tri };
}

const inv = new THREE.Matrix4(), ray = new THREE.Ray(), ball = new THREE.Sphere(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), P = new THREE.Vector3(), H = new THREE.Vector3(), stack: number[] = [];
/** Like Mesh.raycast, but reports the nearest hit of this mesh only. */
function nearest(this: THREE.Mesh, rc: THREE.Raycaster, out: THREE.Intersection[]) {
  const g = this.geometry, mat = this.material; if (!mat || Array.isArray(mat)) { THREE.Mesh.prototype.raycast.call(this, rc, out); return; }
  if (!g.boundingSphere) g.computeBoundingSphere(); ball.copy(g.boundingSphere!).applyMatrix4(this.matrixWorld); if (!rc.ray.intersectsSphere(ball)) return;
  let t = trees.get(g); if (!t) trees.set(g, (t = grow(g))); if (!t.at.length) return;
  ray.copy(rc.ray).applyMatrix4(inv.copy(this.matrixWorld).invert()); const { box, at, n, tri } = t, o = ray.origin, d = ray.direction, ix = 1 / (d.x || 1e-20), iy = 1 / (d.y || 1e-20), iz = 1 / (d.z || 1e-20), pos = g.attributes.position, idx = g.index, back = mat.side === THREE.BackSide, cull = mat.side !== THREE.DoubleSide;
  let best = Infinity, face = -1; stack.length = 0; stack.push(0);
  while (stack.length) {
    const i = stack.pop()!, j = i * 6, x1 = (box[j] - o.x) * ix, x2 = (box[j + 3] - o.x) * ix, y1 = (box[j + 1] - o.y) * iy, y2 = (box[j + 4] - o.y) * iy, z1 = (box[j + 2] - o.z) * iz, z2 = (box[j + 5] - o.z) * iz;
    let a = 0, b = best; if (x1 < x2) { if (x1 > a) a = x1; if (x2 < b) b = x2; } else { if (x2 > a) a = x2; if (x1 < b) b = x1; } if (y1 < y2) { if (y1 > a) a = y1; if (y2 < b) b = y2; } else { if (y2 > a) a = y2; if (y1 < b) b = y1; } if (z1 < z2) { if (z1 > a) a = z1; if (z2 < b) b = z2; } else { if (z2 > a) a = z2; if (z1 < b) b = z1; }
    if (a > b * (1 + 1e-5) + 1e-5) continue; if (!n[i]) { stack.push(at[i], i + 1); continue; }
    for (let k = at[i]; k < at[i] + n[i]; k++) {
      const f = tri[k] * 3; A.fromBufferAttribute(pos, idx ? idx.getX(f) : f); B.fromBufferAttribute(pos, idx ? idx.getX(f + 1) : f + 1); C.fromBufferAttribute(pos, idx ? idx.getX(f + 2) : f + 2);
      if (!(back ? ray.intersectTriangle(C, B, A, cull, P) : ray.intersectTriangle(A, B, C, cull, P))) continue;
      const s = (P.x - o.x) * d.x + (P.y - o.y) * d.y + (P.z - o.z) * d.z; if (s >= best) continue; const w = H.copy(P).applyMatrix4(this.matrixWorld).distanceTo(rc.ray.origin); if (w < rc.near || w > rc.far) continue; best = s; face = tri[k];
    }
  }
  if (face < 0) return; const point = ray.at(best, new THREE.Vector3()).applyMatrix4(this.matrixWorld); out.push({ distance: point.distanceTo(rc.ray.origin), point, object: this, faceIndex: face });
}
/** for models whose geometry does not change; moving them as a whole is fine */
export function quickPick(root: THREE.Object3D) {
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || m.raycast !== THREE.Mesh.prototype.raycast) return; const g = m.geometry; if ((g.index ? g.index.count : g.attributes.position.count) / 3 > FEW) m.raycast = nearest; });
}
