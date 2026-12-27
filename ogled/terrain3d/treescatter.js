// Where the trees stand: a deterministic scatter over the land cover (no three.js here, so node can test it).
// The trees are not real positions: a jittered 8 m grid inside the forest class, plus a few single trees on
// meadows and fields along forest edges. Every choice comes from a hash of the global grid position, so the same
// place always gets the same trees, whichever cell or order they are built in.
//
// Contract:
//   CELL (m), FOREST, MEADOW, FIELDS                 cell size and land cover class numbers (app/terrain/landcover.py)
//   scatterCell(cx, cy, classAt, zAt) -> {count, x, y, h, w, type, rank, tint}
//       cell (cx, cy) covers E cx·CELL … +CELL, N cy·CELL … +CELL
//       classAt(E, N) -> class number (0 = unknown);  zAt(E, N) -> ground height m or null (decides the tree kind)
//       x, y: Float32Array offsets from the cell's south-west corner; h, w: height and crown width m;
//       type: Uint8Array 0 conifer / 1 broadleaf; rank, tint: Float32Array 0..1 (thinning order, colour)
//   coniferShare(E, N, z) -> 0..1                     chance of a conifer: mostly above ~900 m, in patches
//   rand(ix, iy, salt) -> [0, 1)                      the hash behind it all
//   cellMeets(cx, cy, bbox) -> bool                   does cell (cx, cy) touch the box [e0, n0, e1, n1]? (trees.js
//                                                     reseat: the cells a height edit reached)

export const CELL = 250;
export const MEADOW = 1, FIELDS = 2, FOREST = 3;
const SPACING = 8;                   // forest grid; one tree per grid point (93 %)
const FOREST_KEEP = 0.93;
const EDGE_SPACING = 20;             // single trees on meadows/fields
const EDGE_REACH = 10;               // … where forest is this close
const EDGE_KEEP = 0.45, LONE_KEEP = 0.03;

export function rand(ix, iy, salt = 0) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(salt + 0x9e3779b9 | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function noise(E, N, scale, salt) {
  const x = E / scale, y = N / scale, ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = rand(ix, iy, salt), b = rand(ix + 1, iy, salt), c = rand(ix, iy + 1, salt), d = rand(ix + 1, iy + 1, salt);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function coniferShare(E, N, z) {
  const stands = (noise(E, N, 450, 7) - 0.5) * 0.9 + (noise(E, N, 130, 8) - 0.5) * 0.3;
  return Math.max(0.04, Math.min(0.96, 0.22 + 0.62 * smooth(600, 1150, z) + stands));
}

// one tree at (E, N): size, kind and colour; trees get smaller towards the tree line
function grow(out, E, N, ix, iy, salt, zAt, lone) {
  const z = zAt(E, N) ?? 600;
  const conifer = rand(ix, iy, salt + 3) < coniferShare(E, N, z);
  const r = rand(ix, iy, salt + 4), alpine = Math.max(0.35, Math.min(1, 1 - (z - 1450) / 700));
  let h = (conifer ? 17 + 15 * r : 13 + 12 * r) * alpine;
  if (lone) h *= 0.85;
  const w = h * (conifer ? 0.34 : 0.62) * (0.85 + 0.3 * rand(ix, iy, salt + 5));
  out.push(E, N, h, w, conifer ? 0 : 1, rand(ix, iy, salt + 6), rand(ix, iy, salt + 7));
}

export function cellMeets(cx, cy, bbox) {
  if (!bbox || bbox.length < 4 || !bbox.every(Number.isFinite)) return false;
  const e0 = cx * CELL, n0 = cy * CELL;
  return bbox[0] <= e0 + CELL && e0 <= bbox[2] && bbox[1] <= n0 + CELL && n0 <= bbox[3];
}

export function scatterCell(cx, cy, classAt, zAt) {
  const e0 = cx * CELL, n0 = cy * CELL, out = [];
  for (let iy = Math.ceil(n0 / SPACING); iy * SPACING < n0 + CELL; iy++) {
    for (let ix = Math.ceil(e0 / SPACING); ix * SPACING < e0 + CELL; ix++) {
      if (rand(ix, iy, 1) >= FOREST_KEEP) continue;
      const E = (ix + 0.1 + 0.8 * rand(ix, iy, 11)) * SPACING, N = (iy + 0.1 + 0.8 * rand(ix, iy, 12)) * SPACING;
      if (E >= e0 + CELL || N >= n0 + CELL) continue;
      if (classAt(E, N) === FOREST) grow(out, E, N, ix, iy, 0, zAt, false);
    }
  }
  for (let iy = Math.ceil(n0 / EDGE_SPACING); iy * EDGE_SPACING < n0 + CELL; iy++) {
    for (let ix = Math.ceil(e0 / EDGE_SPACING); ix * EDGE_SPACING < e0 + CELL; ix++) {
      const r = rand(ix, iy, 21);
      if (r >= EDGE_KEEP) continue;
      const E = (ix + 0.1 + 0.8 * rand(ix, iy, 22)) * EDGE_SPACING, N = (iy + 0.1 + 0.8 * rand(ix, iy, 23)) * EDGE_SPACING;
      if (E >= e0 + CELL || N >= n0 + CELL) continue;
      const c = classAt(E, N);
      if (c !== MEADOW && c !== FIELDS) continue;
      const edge = [[EDGE_REACH, 0], [-EDGE_REACH, 0], [0, EDGE_REACH], [0, -EDGE_REACH]]
        .some(([dx, dy]) => classAt(E + dx, N + dy) === FOREST);
      if (edge || (c === MEADOW && r < LONE_KEEP)) grow(out, E, N, ix, iy, 100, zAt, !edge);
    }
  }
  const count = out.length / 7, res = {
    count, x: new Float32Array(count), y: new Float32Array(count), h: new Float32Array(count), w: new Float32Array(count),
    type: new Uint8Array(count), rank: new Float32Array(count), tint: new Float32Array(count),
  };
  for (let i = 0, o = 0; i < count; i++, o += 7) {
    res.x[i] = out[o] - e0; res.y[i] = out[o + 1] - n0; res.h[i] = out[o + 2]; res.w[i] = out[o + 3];
    res.type[i] = out[o + 4]; res.rank[i] = out[o + 5]; res.tint[i] = out[o + 6];
  }
  return res;
}
