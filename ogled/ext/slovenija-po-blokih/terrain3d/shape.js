// The blocks of one piece as triangles, and what a ray meets. Pure numbers, tested in node.
//
// Contract:
//   shapeOf(blocks, taken, step, [x0, y0, z0]) -> {pos: Float32Array, nor: Int8Array, col: Uint16Array (light), idx: Uint32Array, faces}
//        blocks of the grid; taken(x, y, z) -> is there a block (also in the piece beside); step = 1: every block, 4 or 16: cubes of so many cells with the mean colour
//        the scene's axes from the corner of the piece: x east, y up, z south (m).  Faces between two blocks are left out
//   hit(has, [e, n, h], [de, dn, dh], far) -> {x, y, z, face: [a, b, c], t} | null      the first block a ray meets; places in m, the direction of length 1; has(x, y, z)
import { COLOURS, light } from "../core/palette.js";

// a face: which way it looks (x, y, z of the grid) and its corners, seen from outside against the clock
const FACES = [
  [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]]],
  [[0, 1, 0], [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]]]];
// a little lighter or darker, so that blocks of one colour can be counted
const grain = (x, y, z) => 1 - (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 5 * 0.018;

export function shapeOf(blocks, taken, step, [x0, y0, z0]) {
  let cells = blocks, there = taken;
  if (step > 1) {
    const big = new Map();
    for (const b of blocks) {
      const x = Math.floor(b.x / step), y = Math.floor(b.y / step), z = Math.floor(b.z / step), k = `${x},${y},${z}`, q = COLOURS[b.c] || COLOURS[0];
      const s = big.get(k) || { x, y, z, n: 0, q: [0, 0, 0] };
      s.n++; s.q[0] += q[0]; s.q[1] += q[1]; s.q[2] += q[2];
      big.set(k, s);
    }
    cells = [...big.values()]; there = (x, y, z) => big.has(`${x},${y},${z}`);
  }
  const open = [];
  for (const b of cells) for (let f = 0; f < 6; f++) { const [a, c, d] = FACES[f][0]; if (!there(b.x + a, b.y + c, b.z + d)) open.push([b, f]); }
  const pos = new Float32Array(open.length * 12), nor = new Int8Array(open.length * 12), col = new Uint16Array(open.length * 12), idx = new Uint32Array(open.length * 6);
  open.forEach(([b, f], i) => {
    const [[a, c, d], corners] = FACES[f], q = b.q ? b.q.map((v) => v / b.n) : COLOURS[b.c] || COLOURS[0], k = grain(b.x, b.y, b.z);
    corners.forEach(([u, v, w], j) => {
      const o = (i * 4 + j) * 3;
      pos[o] = ((b.x + u) * step - x0) / 10; pos[o + 1] = ((b.z + w) * step - z0) / 10; pos[o + 2] = -((b.y + v) * step - y0) / 10;
      nor[o] = a * 127; nor[o + 1] = d * 127; nor[o + 2] = -c * 127;
      col[o] = light(q[0] * k); col[o + 1] = light(q[1] * k); col[o + 2] = light(q[2] * k);
    });
    idx.set([0, 1, 2, 0, 2, 3].map((v) => i * 4 + v), i * 6);
  });
  return { pos, nor, col, idx, faces: open.length };
}

export function hit(has, from, dir, far) {
  const p = from.map((v) => v * 10), c = p.map(Math.floor), way = dir.map(Math.sign), step = dir.map((d) => (d ? Math.abs(1 / d) : Infinity));
  const next = p.map((v, i) => (way[i] > 0 ? (c[i] + 1 - v) * step[i] : way[i] < 0 ? (v - c[i]) * step[i] : Infinity));
  let axis = -1, t = 0;
  for (const end = far * 10; t <= end;) {
    if (has(c[0], c[1], c[2])) return { x: c[0], y: c[1], z: c[2], face: [0, 1, 2].map((i) => (i === axis ? -way[i] : 0)), t: t / 10 };
    axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    t = next[axis]; next[axis] += step[axis]; c[axis] += way[axis];
  }
  return null;
}
