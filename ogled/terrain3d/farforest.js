// 🌲 Daljni gozd (NAVODILA_DALJNI_GOZD.md, user 2026-12-19): past the trees' FAR the forest is not empty – a band
// from FAR to FAR_BG gets big far trees where the land cover is forest. Each 500 × 500 m cell (BG_CELL) is split
// into SUB × SUB squares; a square counts as forest when most of its samples are class FOREST. Each forest square gets
// PER_SQ far trees at fixed (repeatable) places; trees.js draws the trees of the band as one InstancedMesh of the near
// trees' billboards, a little darker, with its own budget MAX_BG_INSTANCES (apart from the trees' MAX_INSTANCES).
// Pure code, tested in node (tests/test_farforest.py).
//
// Contract:
//   BG_CELL, SUB, PER_SQ, FAR_BG (default band end, m), FAR_BG_MAX (the slider's end), MAX_BG_INSTANCES, FOREST
//   forestMask(cx, cy, classAt) -> Uint8Array(SUB * SUB), 1 = forest   (row by row from the south-west square)
//   bgTrees(cx, cy, mask) -> [{e, n, w, h, type (0 conifer, 1 broadleaf), tint 0..1}] the far trees of a cell
//   cellsNear(E, N, reach) -> [[x, y, d]] cells whose nearest point is within reach (m) of (E, N), nearest first
//   inBand(d, far, farBg) -> true when a square at horizontal distance d is drawn (far ≤ d < farBg; farBg 0 = off)

export const BG_CELL = 500;
export const SUB = 4;                          // 125 m squares
export const FAR_BG = 5000;
export const FAR_BG_MAX = 8000;
export const PER_SQ = 10;                     // far trees per forest square (about 40 m apart)
export const MAX_BG_INSTANCES = 80000;
export const FOREST = 3;

const SAMPLES = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]];

export function forestMask(cx, cy, classAt) {
  const out = new Uint8Array(SUB * SUB), s = BG_CELL / SUB;
  for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
    let n = 0;
    for (const [a, b] of SAMPLES) if (classAt(cx * BG_CELL + (i + a) * s, cy * BG_CELL + (j + b) * s) === FOREST) n++;
    out[j * SUB + i] = n >= 3 ? 1 : 0;
  }
  return out;
}

// a repeatable number 0..1 from a few integers (the same trees every time)
function hash(a, b, c) {
  let x = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function bgTrees(cx, cy, mask) {
  const out = [], s = BG_CELL / SUB;
  for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
    if (!mask[j * SUB + i]) continue;
    for (let k = 0; k < PER_SQ; k++) {
      const q = (j * SUB + i) * PER_SQ + k, r = (m) => hash(cx * 7 + m, cy * 13 + m * 31, q);
      const size = 0.8 + 0.4 * r(3);
      out.push({ e: cx * BG_CELL + (i + r(1)) * s, n: cy * BG_CELL + (j + r(2)) * s,
        w: 17 * size, h: 27 * size, type: r(4) < 0.55 ? 0 : 1, tint: r(5) });
    }
  }
  return out;
}

export function cellsNear(E, N, reach) {
  const r = Math.ceil(reach / BG_CELL), x0 = Math.floor(E / BG_CELL), y0 = Math.floor(N / BG_CELL), out = [];
  for (let x = x0 - r; x <= x0 + r; x++) for (let y = y0 - r; y <= y0 + r; y++) {
    const dx = Math.max(x * BG_CELL - E, 0, E - (x + 1) * BG_CELL), dy = Math.max(y * BG_CELL - N, 0, N - (y + 1) * BG_CELL);
    const d = Math.hypot(dx, dy);
    if (d <= reach) out.push([x, y, d]);
  }
  return out.sort((a, b) => a[2] - b[2]);
}

export function inBand(d, far, farBg) {
  return farBg > far && d >= far && d < farBg;
}
