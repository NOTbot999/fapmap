// Bridge decks of Slovenija 3D (phase 11 piece 3): pure code (no scene, no DOM), used by bridges.js and in node
// (tests/test_bridgedeck.py). Data: app/terrain/bridges.py.
//
// The deck runs along the OSM way at a height interpolated by length between its anchors (the terrain at both free
// ends, blended where bridge ways join), so it spans the valley instead of following it. Concrete deck slab with a
// curb and a railing on both sides, asphalt (with a dashed centre line), paving or ballast with rails on top; piers
// down into the terrain wherever the deck is more than MIN_CLEAR above it, every ~30 m (farther apart on very high
// viaducts).
//
// Contract:
//   anchorHeight(list, heightAt) -> sum(weight · height) or null while a height is missing; list = [[e, n, w], …]
//   deckHeights(b, heightAt) -> Float64Array of deck heights per vertex of b.pts, or null (terrain not ready); b.z = given heights (a mod's bridge)
//   buildWays([{pts, z, w, kind, type, tracks}], {oE, oN}) -> as buildBridges: only the surface with its shoulders, lying at the given heights
//   deckLook(b, hmax) -> {thick, curb, rail, pierEvery, surface}   sizes in metres, surface = KIND.*
//   piers(b, z, heightAt, hmax?) -> [{e, n, ground, top, dir: [dx, dy]}]   (top = deck underside)
//   buildBridges(list, heightAt, {oE, oN}) -> null while the terrain is not ready, else
//       {pos: Float32Array (x = E − oE, y = height, z = −(N − oN)), nrm: Float32Array, fac: Float32Array, n, bounds,
//        stats: {bridges, piers, segments}}
//   fac per vertex: (u = metres along the bridge, v = across / up, kind, off = metres relative to the deck line that
//   keep their true size under the height exaggeration); KIND = {ROAD, BALLAST, CONCRETE, RAILING, PIER, PAVING}

export const KIND = { ROAD: 0, BALLAST: 1, CONCRETE: 2, RAILING: 3, PIER: 4, PAVING: 5, GRAVEL: 6 };
export const MIN_CLEAR = 3;          // m between the deck and the ground for a pier
export const PIER_EVERY = 30;        // m, the usual pier spacing
const PIER_FOOT = 3;                 // m, piers reach this far into the ground (no gap on coarse terrain)
const FOOT_TYPES = new Set(["footway", "path", "cycleway", "pedestrian", "steps", "bridleway", "track"]);

export function anchorHeight(list, heightAt) {
  let s = 0, wsum = 0;
  for (const [e, n, w] of list) {
    const z = heightAt(e, n);
    if (z === null || z === undefined || !Number.isFinite(z)) return null;
    s += w * z;
    wsum += w;
  }
  return wsum > 0 ? s / wsum : null;
}

function cumulative(pts) {
  const s = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) s[i] = s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

export function deckHeights(b, heightAt) {
  if (b.z) return Float64Array.from(b.z);
  const pts = b.pts, s = cumulative(pts), z = new Float64Array(pts.length);
  const known = [];
  for (const [i, list] of b.anchors) {
    const h = anchorHeight(list, heightAt);
    if (h === null) return null;
    known.push([i, h]);
  }
  known.sort((a, c) => a[0] - c[0]);
  if (!known.length) return null;
  for (let i = 0; i < pts.length; i++) {
    let k = 0;
    while (k < known.length - 1 && known[k + 1][0] < i) k++;
    const [i0, h0] = known[k], [i1, h1] = known[Math.min(k + 1, known.length - 1)];
    if (i <= i0 || i1 === i0) z[i] = i <= i0 ? h0 : h1;
    else if (i >= i1) z[i] = h1;
    else z[i] = h0 + (h1 - h0) * (s[i] - s[i0]) / Math.max(1e-6, s[i1] - s[i0]);
  }
  return z;
}

export function deckLook(b, hmax = 0) {
  const foot = FOOT_TYPES.has(b.type), rail = b.kind === "railway";
  const thick = Math.min(4, Math.max(foot ? 0.5 : 0.9, 0.35 + 0.06 * b.w, hmax / 25));
  const every = Math.min(120, Math.max(PIER_EVERY, hmax * 1.2));
  return { thick, curb: foot ? 0.12 : rail ? 0.6 : 0.45, rail: foot ? 1.1 : 1.15, pierEvery: every,
    surface: rail ? KIND.BALLAST : foot || b.type === "service" ? KIND.PAVING : KIND.ROAD };
}

// a point at arc length t along the polyline: [e, n, deck z, dir e, dir n]
function at(pts, s, z, t) {
  let i = 1;
  while (i < pts.length - 1 && s[i] < t) i++;
  const a = pts[i - 1], c = pts[i], L = Math.max(1e-6, s[i] - s[i - 1]), f = Math.min(1, Math.max(0, (t - s[i - 1]) / L));
  return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, z[i - 1] + (z[i] - z[i - 1]) * f, (c[0] - a[0]) / L, (c[1] - a[1]) / L];
}

// the highest deck above the ground (sampled every 10 m) decides the pier spacing and deck thickness
export function clearance(b, z, heightAt) {
  const s = cumulative(b.pts), L = s[s.length - 1];
  let hmax = 0;
  for (let t = 0; t <= L; t += 10) {
    const [e, n, d] = at(b.pts, s, z, t), g = heightAt(e, n);
    if (g !== null && g !== undefined) hmax = Math.max(hmax, d - g);
  }
  return hmax;
}

export function piers(b, z, heightAt, hmax = null) {
  const s = cumulative(b.pts), L = s[s.length - 1];
  hmax ??= clearance(b, z, heightAt);
  const look = deckLook(b, hmax), out = [];
  const k = Math.round(L / look.pierEvery);
  for (let i = 1; i < k; i++) {
    const [e, n, d, de, dn] = at(b.pts, s, z, (L * i) / k), g = heightAt(e, n);
    if (g === null || g === undefined || d - g <= MIN_CLEAR) continue;
    out.push({ e, n, ground: g, top: d - look.thick, dir: [de, dn] });
  }
  return out;
}

// ------------------------------------------------------------------ mesh
class Writer {
  constructor() { this.pos = []; this.nrm = []; this.fac = []; }
  get n() { return this.pos.length / 3; }
  // quad a b c d (counter-clockwise seen from the front); points [x, y, z], facs [u, v, kind, off]
  quad(p, f) {
    const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nrm.push(nx, ny, nz);
      this.fac.push(...f[i]);
    }
  }
}

// left normals of the polyline at every vertex (mitred, the mitre limited to 2 ×)
function sides(pts) {
  const n = pts.length, out = [];
  const dir = (i) => { const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  for (let i = 0; i < n; i++) {
    const a = dir(Math.max(0, i - 1)), c = dir(Math.min(n - 2, i));
    let tx = a[0] + c[0], ty = a[1] + c[1];
    const l = Math.hypot(tx, ty);
    if (l < 1e-6) { tx = c[0]; ty = c[1]; } else { tx /= l; ty /= l; }
    const cos = Math.max(0.5, tx * c[0] + ty * c[1]);
    out.push([-ty / cos, tx / cos]);
  }
  return out;
}

function addBridge(w, b, z, heightAt, oE, oN, stats) {
  const pts = b.pts, s = cumulative(pts), L = s[s.length - 1];
  if (L < 1) return;
  const hmax = clearance(b, z, heightAt), look = deckLook(b, hmax), side = sides(pts);
  const half = b.w / 2, T = look.thick, C = look.curb, R = look.rail, cw = Math.min(0.5, b.w * 0.1);
  const tracks = b.tracks || 1, shift = tracks % 2 ? 0 : 2.25;
  const P = (i, off, up, offFac = up) => {       // vertex i moved `off` m to the left and `up` m up
    const [e, n] = pts[i], [lx, ly] = side[i];
    return { p: [e + lx * off - oE, z[i] + up, -(n + ly * off - oN)], off: offFac };
  };
  const Q = (w4, quads) => { for (const [p, f] of quads) w4.quad(p, f); };
  for (let i = 0; i < pts.length - 1; i++) {
    const u0 = s[i], u1 = s[i + 1];
    const q = (a, b2, c, d, kind, va, vb) => [[a.p, b2.p, c.p, d.p],
      [[u0, va, kind, a.off], [u1, va, kind, b2.off], [u1, vb, kind, c.off], [u0, vb, kind, d.off]]];
    // top (from right to left so that it faces up), across offset in v (ballast: per track)
    const vs = look.surface === KIND.BALLAST ? shift : 0;
    Q(w, [q(P(i, -half + cw, 0), P(i + 1, -half + cw, 0), P(i + 1, half - cw, 0), P(i, half - cw, 0), look.surface, -half + cw + vs, half - cw + vs)]);
    // underside
    Q(w, [q(P(i, half, -T), P(i + 1, half, -T), P(i + 1, -half, -T), P(i, -half, -T), KIND.CONCRETE, -half, half)]);
    for (const sgn of [1, -1]) {                 // left (+) and right (−) edge
      const o = sgn * half, oi = sgn * (half - cw);
      const out = sgn > 0 ? [P(i + 1, o, -T), P(i, o, -T), P(i, o, C), P(i + 1, o, C)] : [P(i, o, -T), P(i + 1, o, -T), P(i + 1, o, C), P(i, o, C)];
      Q(w, [q(out[0], out[1], out[2], out[3], KIND.CONCRETE, -T, C)]);                       // outer face up to the curb
      const top = sgn > 0 ? [P(i + 1, oi, C), P(i, oi, C), P(i, o, C), P(i + 1, o, C)] : [P(i, oi, C), P(i + 1, oi, C), P(i + 1, o, C), P(i, o, C)];
      Q(w, [q(top[0], top[1], top[2], top[3], KIND.CONCRETE, 0, cw)]);                      // curb top
      const inn = sgn > 0 ? [P(i, oi, 0), P(i + 1, oi, 0), P(i + 1, oi, C), P(i, oi, C)] : [P(i + 1, oi, 0), P(i, oi, 0), P(i, oi, C), P(i + 1, oi, C)];
      Q(w, [q(inn[0], inn[1], inn[2], inn[3], KIND.CONCRETE, 0, C)]);                        // curb inside
      const r = o - sgn * cw / 2;
      Q(w, [q(P(i, r, C), P(i + 1, r, C), P(i + 1, r, R), P(i, r, R), KIND.RAILING, C - R, 0)]); // railing, v = 0 on top
    }
    stats.segments++;
  }
  // end caps
  for (const [i, sgn] of [[0, -1], [pts.length - 1, 1]]) {
    const a = P(i, half, -T), c = P(i, -half, -T), d = P(i, -half, 0), e = P(i, half, 0);
    const u = s[i], f = (v, off) => [u, v, KIND.CONCRETE, off];
    if (sgn < 0) w.quad([a.p, c.p, d.p, e.p], [f(-T, -T), f(-T, -T), f(0, 0), f(0, 0)]);
    else w.quad([c.p, a.p, e.p, d.p], [f(-T, -T), f(-T, -T), f(0, 0), f(0, 0)]);
  }
  // piers: a wall across the deck (70 % of its width), thicker when high
  for (const p of piers(b, z, heightAt, hmax)) {
    const hgt = p.top - p.ground, a = Math.min(4, Math.max(1, 0.8 + 0.025 * hgt)) / 2, c = Math.max(0.8, b.w * 0.35);
    const [dx, dy] = p.dir, lx = -dy, ly = dx, bot = p.ground - PIER_FOOT, top = p.top;
    const corner = (sa, sc, y) => [p.e + dx * a * sa + lx * c * sc - oE, y, -(p.n + dy * a * sa + ly * c * sc - oN)];
    const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];               // counter-clockwise seen from above
    for (let k = 0; k < 4; k++) {
      const [sa0, sc0] = ring[k], [sa1, sc1] = ring[(k + 1) % 4], wid = k % 2 ? 2 * c : 2 * a;
      w.quad([corner(sa0, sc0, bot), corner(sa1, sc1, bot), corner(sa1, sc1, top), corner(sa0, sc0, top)],
        [[0, bot - top, KIND.PIER, 0], [wid, bot - top, KIND.PIER, 0], [wid, 0, KIND.PIER, -look.thick], [0, 0, KIND.PIER, -look.thick]]);
    }
    stats.piers++;
  }
  stats.bridges++;
}

const SHOULDER = 0.7, DROP = 0.45;    // m: beside the surface, and how much lower its outer edge is
function addWay(w, b, oE, oN, stats) {
  const pts = b.pts, s = cumulative(pts), side = sides(pts), half = b.w / 2;
  const top = b.kind === "railway" ? KIND.BALLAST : b.type === "track" ? KIND.GRAVEL : FOOT_TYPES.has(b.type) || b.type === "service" ? KIND.PAVING : KIND.ROAD;
  const shift = top === KIND.BALLAST && (b.tracks || 1) % 2 === 0 ? 2.25 : 0, edge = top === KIND.BALLAST ? KIND.GRAVEL : KIND.CONCRETE;
  const P = (i, off, up) => [pts[i][0] + side[i][0] * off - oE, b.z[i] + up, -(pts[i][1] + side[i][1] * off - oN)];
  for (let i = 0; i < pts.length - 1; i++) {
    const strip = (o0, y0, o1, y1, kind, v0, v1) => w.quad([P(i, o0, y0), P(i + 1, o0, y0), P(i + 1, o1, y1), P(i, o1, y1)],
      [[s[i], v0, kind, y0], [s[i + 1], v0, kind, y0], [s[i + 1], v1, kind, y1], [s[i], v1, kind, y1]]);
    strip(-half - SHOULDER, -DROP, -half, 0, edge, 0, SHOULDER);
    strip(-half, 0, half, 0, top, -half + shift, half + shift);
    strip(half, 0, half + SHOULDER, -DROP, edge, 0, SHOULDER);
    stats.segments++;
  }
}

export function buildWays(list, { oE = 0, oN = 0 } = {}) {
  const w = new Writer(), stats = { segments: 0 };
  for (const b of list) if (b.pts?.length > 1) addWay(w, b, oE, oN, stats);
  return packed(w, stats);
}

export function buildBridges(list, heightAt, { oE = 0, oN = 0 } = {}) {
  const w = new Writer(), stats = { bridges: 0, piers: 0, segments: 0 };
  for (const b of list) {
    if (!b.pts || b.pts.length < 2) continue;
    const z = deckHeights(b, heightAt);
    if (!z) return null;
    addBridge(w, b, z, heightAt, oE, oN, stats);
  }
  return packed(w, stats);
}

function packed(w, stats) {
  const pos = new Float32Array(w.pos), n = pos.length / 3;
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = pos[i * 3 + k];
    if (v < bounds[k]) bounds[k] = v;
    if (v > bounds[k + 3]) bounds[k + 3] = v;
  }
  return { pos, nrm: new Float32Array(w.nrm), fac: new Float32Array(w.fac), n, bounds, stats };
}
