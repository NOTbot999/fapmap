// Roof shapes and the merged mesh of one building tile (Slovenija 3D, phase 11 piece 2). Pure code (no scene, no
// DOM): it runs in buildings-worker.js, in the page as a fallback and in node (tests/test_buildroof.py).
//
// Roofs come from the footprint alone (the tiles hold no roof:shape): the minimum-area rectangle of the footprint
// gives the axis. Small long footprints get a gable along the long axis, near-squares a hipped roof, big or very tall
// ones a flat roof; footprints that fill their rectangle badly get a lower hipped or pyramid roof or a flat one. A
// roof is the lowest of a few planes over the rectangle (each plane rises from one side of it), so walls of any
// footprint (also concave) run up exactly to the roof, and gable ends close by themselves.
//
// Round footprints (2026-12-23: towers, silos, chapels; roundOf) get a cone: the same lowest-of-planes roof with
// CONE_SIDES planes that touch the circle, so the walls run up to it like to any other roof.
//
// Measured heights (phase 11 piece 10 part B): inside downloaded CLSS lidar sheets the server gives the roof height of
// a building (85th percentile of the nDMP inside the footprint, app/terrain/lidar3d.py). That is not the eaves: on a
// roof of rise R above the eaves the 85th percentile of its heights is about P85[kind] · R above them (a gable: heights
// spread evenly from eaves to ridge -> 0.85; a pyramid has most of its area low -> 0.61). So the eaves go to
// top − P85 · R, the roof is lowered when that would leave walls lower than MIN_WALL, and the roof then reaches about
// the measured height; a flat roof sits at it.
// Cadastre heights (STATUS Q16, app/terrain/kataster.py): elsewhere the server gives the highest point of a building
// from the GURS real estate cadastre (H2 − H3: the ridge). For those the eaves go a full rise below it (share 1, not
// P85), so the ridge reaches the cadastre height. Priority per building: lidar > cadastre > the tile's height.
//
// Contract:
//   roofPlan(pts, wallH, {shape, hash, top, ridge}) -> {kind, pitch, planes, rect, fit, area, aspect, overhang, ridge,
//                                                       rise, eaves}
//       pts = [[x, y], …] metres (x east, y north), wallH = wall height in metres, shape = OSM roof:shape or null;
//       top = measured roof height above the ground (or null): then wallH is ignored, the rise is kept so the walls
//       are at least MIN_WALL high, and eaves = the wall height that puts the roof at `top` (null without top);
//       rise = the highest point of the roof above the eaves; ridge = true: top is the ridge (cadastre), not the
//       85th percentile of the roof (lidar)
//   roundOf(pts) -> {c: [x, y], r} | null   a footprint drawn as a circle (at least 8 corners, all about r from c)
//   buildingInto(w, pts, g, z0, z1, opts)   appends one building (walls z0..z1 = eaves, roof above) to a MeshWriter;
//                                           g = ground height (window rows count from it) -> plan (plan.z1 = the eaves
//                                           used) or null; opts.top: measured roof height above g (z1 is then
//                                           g + plan.eaves, at least z0 + 1); opts.ridge: top is the ridge
//   new MeshWriter(cap); w.n vertices; w.result() -> {pos: Float32Array (x, h, -y), nrm: Int8Array, fac: Float32Array}
//   buildTile(buf, ground, {dE, dN, shapes, tops, ridges, coarse}) -> {pos, nrm, fac, n, stats,
//                                     bounds: [min xyz, max xyz], coarse: {pos, nrm, fac, n} when opts.coarse}
//       tops[b] = measured roof height of building b from the lidar, ridges[b] = its ridge height from the cadastre
//       (NaN / missing = none; the lidar wins, then the cadastre, then the tile's height); stats.lidar and
//       stats.kataster count them
//   coarseInto(w, plan, g, z0, z1)   appends the far version of a building (plan from buildingInto): a flat-topped
//                                    prism over the simplified footprint, up to the mean roof height (phase 11
//                                    piece 11: shown beyond ~1.5 km, see lod.js)
//   simplifyRing(pts, tol) -> pts    Douglas-Peucker on a closed ring (at least 3 points)
//   tileGround(buf, e0, n0, heightAt, st, budgetMs) -> st {ground, missing, count, done}: resumable ground heights
//       buf = tile bytes (app/terrain/buildings.py), ground[b] = ground height of building b (NaN = skip),
//       dE, dN = tile corner (x * 2000 - 1000) minus the mesh origin, shapes[b] = optional roof:shape
//   fac per vertex: (u, v, kind + hash / 2, height above the ground); walls: u along the wall, v = wall length;
//   roofs: u across the slope, v up the slope from the eaves; KIND = {WALL, SHED, TILES, FLAT, BRICK, TRIM, BOX}
//   toyInto(w, plan, g)   🏞 Maketa (2026-12-13): the small models of a model kit house, in their own mesh (shown only
//                         in the maketa look): chimneys on pitched roofs (BRICK, grey cap), eave and barge boards under
//                         the edges of roofs with an overhang (TRIM), a parapet round flat roofs (BOX) and a stair
//                         house on bigger flat roofs (BOX) -> number of models
//   buildTile(…, {toy: true}) also returns toy: {pos, nrm, fac, n} (the mesh of toyInto for every building)
//   buildTile also returns spans: Uint32Array(count · 6) = each building's vertices [start, end) in the full, the
//   coarse and the toy mesh (equal = none), and heights: Float32Array(count) = its highest point above the ground
//   (edits of single buildings, 2026-12-21: buildings.js hide / pick / extract)
//   buildOne(buf, bi, ground, {dE, dN, shapes, tops, ridges, types, toy}) -> {full: {pos, nrm, fac, n}, toy | null}
//                         | null: building bi alone, the same mesh as in buildTile
//   tileRings(buf, {dE, dN}) -> [[[x, y] …] per building]   the footprints of a tile
//   Building kinds (2026-12-21, the realistic look of »Realistična Slovenija«, app/terrain/buildtypes.py):
//   buildTile(…, {types}) with types[b] = the kind code of building b (REAL_TYPES; 0 = OSM says nothing: guessed from
//   size and height, guessType) puts the kind into the fac: kind + 8 · type + hash / 2 (the shader reads
//   mod(floor(z), 8) as the part and floor(floor(z) / 8) as the building kind; without types the kind is 0, as
//   before). An industrial building always gets hall walls (SHED).
//   guessType(area m², eaves height m) -> code

import { ShapeUtils, Vector2 } from "./three.js";

const CHIMNEY_M = 25;                // m: from here a tower six times as high as wide is a chimney
export const KIND = { WALL: 0, SHED: 1, TILES: 2, FLAT: 3, BRICK: 4, TRIM: 5, BOX: 6 };
export const REAL_TYPES = ["", "house", "apartments", "industrial", "farm", "church", "civic", "commercial", "garage", "hut",
  "castle", "ruins", "greenhouse"];
const T = Object.fromEntries(REAL_TYPES.map((k, i) => [k, i]));

export function guessType(area, height) {
  if (area < 28 && height < 4.5) return T.garage;
  if (height >= 13 || (area > 350 && height >= 9.5)) return T.apartments;
  if (area > 1400 || (area > 600 && height < 12)) return T.industrial;
  if (area > 220 && height < 7) return T.farm;
  return T.house;
}
const DEG = Math.PI / 180;
const FLAT_M2 = 600;          // bigger footprints: flat roof (industry, shops, blocks)
const HIP_M2 = 400;           // 400..600 m²: hipped and lower
const TALL_M = 20;            // higher walls: flat roof (blocks, towers)
const MAX_RISE = 7.5;         // m, the highest ridge above the eaves
const OVERHANG = 0.45;        // m, eaves stick out over the walls when the rectangle fits well
export const MIN_WALL = 2.2;  // m, the lowest walls under a measured roof
export const P85 = { gable: 0.85, skillion: 0.85, hipped: 0.75, pyramid: 0.61, cone: 0.61, flat: 0 };
const CONE_SIDES = 12;

// ------------------------------------------------------------------ small geometry
export function hash01(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function signedArea(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q[0] * r[1] - r[0] * q[1]; }
  return a / 2;
}

// drops repeated, closing and nearly collinear points; counter-clockwise
export function cleanRing(pts) {
  let out = [];
  for (const p of pts) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p);
  }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.05) out.pop();
  for (let pass = 0; pass < 3 && out.length > 3; pass++) {
    const keep = [];
    for (let i = 0, n = out.length; i < n; i++) {
      const a = keep.length ? keep[keep.length - 1] : out[(i - 1 + n) % n], b = out[i], c = out[(i + 1) % n];
      const cx = c[0] - a[0], cy = c[1] - a[1], len = Math.hypot(cx, cy);
      const d = len > 1e-9 ? Math.abs(cx * (b[1] - a[1]) - cy * (b[0] - a[0])) / len : 0;
      if (d > 0.03) keep.push(b);
    }
    if (keep.length === out.length || keep.length < 3) break;
    out = keep;
  }
  if (out.length >= 3 && signedArea(out) < 0) out.reverse();
  return out;
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// minimum-area rectangle: centre c, unit long axis a, unit cross axis b, long side L, short side W
export function minRect(pts) {
  const h = hull(pts);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-6) continue;
    const ex = (q[0] - p[0]) / len, ey = (q[1] - p[1]) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const r of h) {
      const u = r[0] * ex + r[1] * ey, v = -r[0] * ey + r[1] * ex;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area - 1e-9) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      best = { area, c: [um * ex - vm * ey, um * ey + vm * ex], e: [ex, ey], du: u1 - u0, dv: v1 - v0 };
    }
  }
  if (!best) return null;
  const { e, du, dv } = best;
  const long = du >= dv;
  return { c: best.c, a: long ? e : [-e[1], e[0]], b: long ? [-e[1], e[0]] : [-e[0], -e[1]],
    L: Math.max(du, dv), W: Math.min(du, dv), area: best.area };
}

// height = s · (half − (p − c)·d): zero on the rectangle side in direction d, rising inwards; as A x + B y + C
function edgePlane(c, d, half, s) {
  return [-s * d[0], -s * d[1], s * (half + c[0] * d[0] + c[1] * d[1])];
}

export function roofHeight(planes, x, y) {
  let h = Infinity;
  for (const [A, B, C] of planes) h = Math.min(h, A * x + B * y + C);
  return h;
}

const SHAPES = { flat: "flat", gabled: "gable", gable: "gable", saltbox: "gable", hipped: "hipped", half_hipped: "hipped",
  "half-hipped": "hipped", side_hipped: "hipped", gambrel: "gable", mansard: "hipped", pyramidal: "pyramid", dome: "pyramid",
  onion: "pyramid", cone: "pyramid", skillion: "skillion", lean_to: "skillion", round: "gable" };

// ------------------------------------------------------------------ choosing the roof
export function roundOf(pts) {
  const n = pts.length;
  if (n < 8) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const c = [(x0 + x1) / 2, (y0 + y1) / 2];
  let r = 0;
  for (const [x, y] of pts) r += Math.hypot(x - c[0], y - c[1]) / n;
  const off = Math.max(0.25, 0.07 * r);
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n];
    if (Math.abs(Math.hypot(ax - c[0], ay - c[1]) - r) > off || Math.hypot(bx - ax, by - ay) > 0.9 * r) return null;
  }
  return r > 1 ? { c, r } : null;
}

export function roofPlan(pts, wallH, { shape = null, hash = 0.5, top = null, ridge = false } = {}) {
  const area = Math.abs(signedArea(pts));
  const rect = minRect(pts);
  const measured = Number.isFinite(top) ? top : null;
  if (measured !== null) wallH = measured;
  const plan = { kind: "flat", pitch: 0, planes: [[0, 0, 0]], rect, area, fit: 0, aspect: 1, overhang: 0, ridge: null,
    rise: 0, eaves: measured };
  if (!rect || rect.W < 0.5 || area < 1) return plan;
  plan.fit = area / rect.area;
  plan.aspect = rect.L / rect.W;
  let kind = SHAPES[String(shape || "").toLowerCase()] || null, pitch;
  if (!kind) {
    if (wallH > TALL_M || area > FLAT_M2 || area < 8) kind = "flat";
    else if (plan.fit < 0.7) kind = area < 200 ? "pyramid" : "flat";
    else if (plan.fit < 0.85 || area > HIP_M2) kind = "hipped";
    else kind = plan.aspect >= 1.3 || (plan.aspect >= 1.15 && hash < 0.5) ? "gable" : "hipped";
  }
  const round = kind === "hipped" || kind === "pyramid" ? roundOf(pts) : null;
  if (round) kind = "cone";
  if (kind === "flat") return plan;
  pitch = kind === "gable" ? 35 + 5 * hash : kind === "skillion" ? 12 + 6 * hash : 30 + 5 * hash;
  if (!shape && (plan.fit < 0.85 || area > HIP_M2)) pitch = 24 + 4 * hash;          // odd shapes, big houses: lower
  const half = rect.W / 2, rise = kind === "skillion" ? rect.W : half;
  let t = Math.tan(pitch * DEG);
  if (t * rise > MAX_RISE) { t = MAX_RISE / rise; pitch = Math.atan(t) / DEG; }
  const share = ridge ? 1 : P85[kind];               // where `top` sits between the eaves (0) and the ridge (1)
  if (measured !== null) {                            // a measured roof: walls of at least MIN_WALL under it
    const most = (measured - MIN_WALL) / share;
    if (most < 0.4) return plan;                      // too low for a pitched roof: flat at the measured height
    if (t * rise > most) { t = most / rise; pitch = Math.atan(t) / DEG; }
  }
  const { c, a, b } = rect, na = [-a[0], -a[1]], nb = [-b[0], -b[1]];
  if (kind === "skillion") plan.planes = [edgePlane(c, b, half, t)];
  else if (kind === "cone") {
    plan.planes = Array.from({ length: CONE_SIDES }, (_, i) => {
      const f = (i / CONE_SIDES) * 2 * Math.PI;
      return edgePlane(round.c, [Math.cos(f), Math.sin(f)], half, t);
    });
  }
  else {
    plan.planes = [edgePlane(c, b, half, t), edgePlane(c, nb, half, t)];
    if (kind === "hipped") plan.planes.push(edgePlane(c, a, rect.L / 2, t), edgePlane(c, na, rect.L / 2, t));
    if (kind === "pyramid") { const tp = t * rect.W / rect.L; plan.planes.push(edgePlane(c, a, rect.L / 2, tp), edgePlane(c, na, rect.L / 2, tp)); }
  }
  if (kind === "gable") {
    const hl = rect.L / 2;
    plan.ridge = [c[0] - a[0] * hl, c[1] - a[1] * hl, c[0] + a[0] * hl, c[1] + a[1] * hl, t * half];
  } else if (kind === "hipped") {
    const hl = Math.max(0, rect.L / 2 - half);
    plan.ridge = [c[0] - a[0] * hl, c[1] - a[1] * hl, c[0] + a[0] * hl, c[1] + a[1] * hl, t * half];
  }
  Object.assign(plan, { kind, pitch, overhang: plan.fit >= 0.92 && kind !== "pyramid" && kind !== "cone" ? OVERHANG : 0, rise: t * rise });
  if (measured !== null) plan.eaves = measured - share * plan.rise;
  return plan;
}

// ------------------------------------------------------------------ mesh writer
export class MeshWriter {
  constructor(cap = 8192) {
    this.n = 0;
    this.pos = new Float32Array(cap * 3);
    this.nrm = new Int8Array(cap * 3);
    this.fac = new Float32Array(cap * 4);
  }

  _room(k) {
    if ((this.n + k) * 3 <= this.pos.length) return;
    const cap = Math.max(this.pos.length / 3 * 2, this.n + k);
    const grow = (old, per, T) => { const a = new T(cap * per); a.set(old.subarray(0, this.n * per)); return a; };
    this.pos = grow(this.pos, 3, Float32Array);
    this.nrm = grow(this.nrm, 3, Int8Array);
    this.fac = grow(this.fac, 4, Float32Array);
  }

  // one triangle; p = [x, y, h, u, v] (x east, y north), kh = kind + hash / 2, g = ground; up = roof (faces up)
  tri(p, q, r, kh, g, up = false) {
    let ax = q[0] - p[0], ay = q[2] - p[2], az = -(q[1] - p[1]);
    let bx = r[0] - p[0], by = r[2] - p[2], bz = -(r[1] - p[1]);
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-9)) return;
    if (up && ny < 0) { const s = q; q = r; r = s; nx = -nx; ny = -ny; nz = -nz; }
    this._room(3);
    const k = 127 / len;
    for (const v of [p, q, r]) {
      const i = this.n++;
      this.pos[i * 3] = v[0]; this.pos[i * 3 + 1] = v[2]; this.pos[i * 3 + 2] = -v[1];
      this.nrm[i * 3] = Math.round(nx * k); this.nrm[i * 3 + 1] = Math.round(ny * k); this.nrm[i * 3 + 2] = Math.round(nz * k);
      this.fac[i * 4] = v[3]; this.fac[i * 4 + 1] = v[4]; this.fac[i * 4 + 2] = kh; this.fac[i * 4 + 3] = v[2] - g;
    }
  }

  result() {
    return { pos: this.pos.slice(0, this.n * 3), nrm: this.nrm.slice(0, this.n * 3), fac: this.fac.slice(0, this.n * 4), n: this.n };
  }
}

// ------------------------------------------------------------------ one building
// convex polygon ∩ {A x + B y + C <= 0}
function clipHalf(poly, A, B, C) {
  const out = [];
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const fp = A * p[0] + B * p[1] + C, fq = A * q[0] + B * q[1] + C;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

function triangulate(pts) {
  try {
    return ShapeUtils.triangulateShape(pts.map(([x, y]) => new Vector2(x, y)), []);
  } catch {
    return [];
  }
}

// the roof over convex polygon `poly`: one piece per plane, where that plane is the lowest
function roofPieces(w, poly, plan, z1, kh, g) {
  const P = plan.planes;
  for (let i = 0; i < P.length; i++) {
    let piece = poly;
    for (let j = 0; j < P.length && piece.length >= 3; j++) {
      if (j === i) continue;
      const A = P[i][0] - P[j][0], B = P[i][1] - P[j][1], C = P[i][2] - P[j][2];
      if (Math.abs(A) + Math.abs(B) < 1e-12) { if (C > 0 || (C === 0 && j < i)) piece = []; continue; }
      piece = clipHalf(piece, A, B, C);
    }
    if (piece.length < 3) continue;
    const [pa, pb, pc] = P[i], s = Math.hypot(pa, pb);
    const dx = s > 1e-9 ? pa / s : 1, dy = s > 1e-9 ? pb / s : 0, toSlope = s > 1e-9 ? Math.sqrt(1 + s * s) / s : 1;
    const vert = ([x, y]) => {
      const h = Math.max(-2, pa * x + pb * y + pc);
      return s > 1e-9 ? [x, y, z1 + h, -x * dy + y * dx, h * toSlope] : [x, y, z1 + h, x, y];
    };
    const vs = piece.map(vert);
    for (let k = 1; k + 1 < vs.length; k++) w.tri(vs[0], vs[k], vs[k + 1], kh, g, true);
  }
}

export function buildingInto(w, ring, g, z0, z1, { shape = null, hash = null, top = null, ridge = false, type = null } = {}) {
  const pts = cleanRing(ring);
  if (pts.length < 3 || Math.abs(signedArea(pts)) < 0.5) return null;
  const hs = hash ?? hash01(Math.round(pts[0][0] * 10), Math.round(pts[0][1] * 10));
  const plan = roofPlan(pts, z1 - g, { shape, hash: hs, top, ridge });
  if (plan.eaves !== null && plan.eaves !== undefined) z1 = Math.max(z0 + 1, g + plan.eaves);
  plan.z1 = z1;
  const ty = type === null ? 0 : type || guessType(plan.area, z1 - g);
  const P = plan.planes, wallKind = (plan.kind === "flat" && plan.area > FLAT_M2 && z1 - g < 12) || ty === T.industrial ? KIND.SHED : KIND.WALL;
  const chimney = z1 - g >= CHIMNEY_M && plan.rect && z1 - g >= 6 * plan.rect.L;       // no windows on a chimney or a mast
  const kw = (chimney ? KIND.BOX : wallKind) + 8 * ty + hs / 2, kr = (plan.kind === "flat" ? KIND.FLAT : KIND.TILES) + 8 * ty + hs / 2;
  plan.type = ty;
  Object.assign(plan, { pts, kw, kr });
  const roofAt = (x, y) => Math.max(0, roofHeight(P, x, y));
  // walls, split where the roof above them changes plane
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ts = [0, 1];
    if (P.length > 1) {
      for (let p = 0; p < P.length; p++) for (let q = p + 1; q < P.length; q++) {
        const fa = (P[p][0] - P[q][0]) * a[0] + (P[p][1] - P[q][1]) * a[1] + P[p][2] - P[q][2];
        const fb = (P[p][0] - P[q][0]) * b[0] + (P[p][1] - P[q][1]) * b[1] + P[p][2] - P[q][2];
        if (fa !== fb) { const t = fa / (fa - fb); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
      }
      ts.sort((x, y) => x - y);
    }
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k], t1 = ts[k + 1];
      if (t1 - t0 < 1e-5) continue;
      const x0 = a[0] + (b[0] - a[0]) * t0, y0 = a[1] + (b[1] - a[1]) * t0;
      const x1 = a[0] + (b[0] - a[0]) * t1, y1 = a[1] + (b[1] - a[1]) * t1;
      const h0 = z1 + roofAt(x0, y0), h1 = z1 + roofAt(x1, y1), u0 = len * t0, u1 = len * t1;
      const A0 = [x0, y0, z0, u0, len], B0 = [x1, y1, z0, u1, len], B1 = [x1, y1, h1, u1, len], A1 = [x0, y0, h0, u0, len];
      w.tri(A0, B0, B1, kw, g);
      w.tri(A0, B1, A1, kw, g);
    }
  }
  // roof: over the rectangle grown by the overhang, or over the footprint itself
  if (plan.overhang > 0) {
    const { c, a, b } = plan.rect, hl = plan.rect.L / 2 + plan.overhang, hw = plan.rect.W / 2 + plan.overhang;
    const corner = (su, sv) => [c[0] + a[0] * hl * su + b[0] * hw * sv, c[1] + a[1] * hl * su + b[1] * hw * sv];
    roofPieces(w, [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], plan, z1, kr, g);
  } else {
    for (const [i, j, k] of triangulate(pts)) roofPieces(w, [pts[i], pts[j], pts[k]], plan, z1, kr, g);
  }
  return plan;
}

// ------------------------------------------------------------------ maketa models
function insidePoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// a box over the rectangle centre (cx, cy) ± a·hl ± b·hw (a = unit axis, b = a turned left), sides kSide, top kTop
// (kSide null: only the top, a flat slab)
function boxInto(w, cx, cy, a, hl, hw, zb, zt, kSide, kTop, g) {
  const b = [-a[1], a[0]];
  const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => [cx + a[0] * hl * su + b[0] * hw * sv, cy + a[1] * hl * su + b[1] * hw * sv]);
  for (let i = 0; i < 4 && kSide !== null; i++) {
    const p = P[i], q = P[(i + 1) % 4], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const A0 = [p[0], p[1], zb, 0, len], B0 = [q[0], q[1], zb, len, len], B1 = [q[0], q[1], zt, len, len], A1 = [p[0], p[1], zt, 0, len];
    w.tri(A0, B0, B1, kSide, g);
    w.tri(A0, B1, A1, kSide, g);
  }
  const T = P.map(([x, y]) => [x, y, zt, x, y]);
  w.tri(T[0], T[1], T[2], kTop, g, true);
  w.tri(T[0], T[2], T[3], kTop, g, true);
}

// a vertical strip along p -> q from the heights hp / hq down by `drop` (up by -drop)
function stripInto(w, p, q, hp, hq, drop, kh, g) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (len < 0.05) return;
  const A0 = [p[0], p[1], hp - drop, 0, len], B0 = [q[0], q[1], hq - drop, len, len];
  const B1 = [q[0], q[1], hq, len, len], A1 = [p[0], p[1], hp, 0, len];
  w.tri(A0, B0, B1, kh, g);
  w.tri(A0, B1, A1, kh, g);
}

export function toyInto(w, plan, g) {
  if (!plan?.pts || !plan.rect) return 0;
  const { pts, rect, planes: P } = plan, z1 = plan.z1, hs = plan.kw % 1 * 2;
  const trim = KIND.TRIM + hs / 2, brick = KIND.BRICK + hs / 2, flat = KIND.FLAT + hs / 2;
  const { c, a, b } = rect;
  let made = 0;
  if (plan.kind === "flat") {
    if (plan.area < 40) return 0;
    const ring = simplifyRing(pts, 0.6);
    for (let i = 0, n = ring.length; i < n; i++) stripInto(w, ring[i], ring[(i + 1) % n], z1 + 0.45, z1 + 0.45, 0.47, KIND.BOX + hs / 2, g);
    made++;
    if (plan.area >= 150 && rect.W >= 6 && plan.fit >= 0.6 && insidePoly(pts, c[0], c[1])) {
      const hl = 1.5 + 0.4 * hs, hw = 1.2;
      boxInto(w, c[0] + a[0] * rect.L * 0.15, c[1] + a[1] * rect.L * 0.15, a, hl, hw, z1, z1 + 2.4, KIND.BOX + hs / 2, flat, g);
      made++;
    }
    return made;
  }
  const roofAt = (x, y) => z1 + Math.max(-2, roofHeight(P, x, y));
  if (plan.overhang > 0) {                           // eave and barge boards: the roof gets a visible edge
    const hl = rect.L / 2 + plan.overhang, hw = rect.W / 2 + plan.overhang;
    const corner = (su, sv) => [c[0] + a[0] * hl * su + b[0] * hw * sv, c[1] + a[1] * hl * su + b[1] * hw * sv];
    const C = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (let i = 0; i < 4; i++) {
      const p = C[i], q = C[(i + 1) % 4], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const hp = roofAt(...p), hm = roofAt(...m), hq = roofAt(...q);
      if (Math.abs(hm - (hp + hq) / 2) < 0.02) stripInto(w, p, q, hp + 0.03, hq + 0.03, 0.26, trim, g);   // a straight edge
      else {                                                                                       // up to a gable
        stripInto(w, p, m, hp + 0.03, hm + 0.03, 0.26, trim, g);
        stripInto(w, m, q, hm + 0.03, hq + 0.03, 0.26, trim, g);
      }
    }
    made++;
  }
  if ((plan.kind === "gable" || plan.kind === "hipped") && plan.ridge && plan.area >= 30 && plan.area <= 900 && rect.W >= 4) {
    const top = z1 + plan.ridge[4] + 0.7 + 0.4 * hs;
    const reach = plan.kind === "gable" ? rect.L / 2 - 1.2 : Math.max(0, rect.L / 2 - rect.W / 2 - 0.3);
    const offs = rect.L > 16 && reach > 3 ? [-0.6 * reach, 0.6 * reach] : [(hs - 0.5) * 0.8 * reach];
    const side = hs < 0.5 ? 1 : -1;
    for (const o of offs) {
      const x = c[0] + a[0] * o + b[0] * 0.7 * side, y = c[1] + a[1] * o + b[1] * 0.7 * side;
      if (!insidePoly(pts, x, y)) continue;
      boxInto(w, x, y, a, 0.42, 0.36, roofAt(x, y) - 0.6, top, brick, flat, g);
      boxInto(w, x, y, a, 0.55, 0.49, top, top + 0.06, null, flat, g);              // the cap
      made++;
    }
  }
  return made;
}

// ------------------------------------------------------------------ the far version
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function simplifyRing(pts, tol) {
  const n = pts.length;
  if (n <= 4) return pts;
  let far = 0, best = -1;                          // split the ring at point 0 and the point farthest from it
  for (let i = 1; i < n; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > best) { best = d; far = i; } }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [i, j] = stack.pop(), a = pts[i], b = pts[j % n];
    let m = -1, dm = tol;
    for (let k = i + 1; k < j; k++) { const d = segDist(pts[k], a, b); if (d > dm) { dm = d; m = k; } }
    if (m >= 0) { keep[m] = 1; stack.push([i, m], [m, j]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 3 ? out : pts;
}

export function coarseInto(w, plan, g, z0, z1) {
  const pts = simplifyRing(plan.pts, 0.8);
  const c = plan.rect?.c;
  const rise = plan.kind === "flat" || !c ? 0 : Math.max(0, roofHeight(plan.planes, c[0], c[1]));
  const top = z1 + rise * 0.5;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const A0 = [a[0], a[1], z0, 0, len], B0 = [b[0], b[1], z0, len, len], B1 = [b[0], b[1], top, len, len], A1 = [a[0], a[1], top, 0, len];
    w.tri(A0, B0, B1, plan.kw, g);
    w.tri(A0, B1, A1, plan.kw, g);
  }
  const tris = triangulate(pts);
  for (const [i, j, k] of tris) {
    const v = (p) => [p[0], p[1], top, p[0], p[1]];
    w.tri(v(pts[i]), v(pts[j]), v(pts[k]), plan.kr, g, true);
  }
}

// ------------------------------------------------------------------ one tile
export function buildTile(buf, ground, { dE = 0, dN = 0, shapes = null, tops = null, ridges = null, coarse = false, toy = false, types = null } = {}) {
  const dv = new DataView(buf), count = dv.getUint32(0, true);
  const w = new MeshWriter(Math.max(4096, count * 60)), wc = coarse ? new MeshWriter(Math.max(4096, count * 30)) : null;
  const wt = toy ? new MeshWriter(Math.max(4096, count * 60)) : null;
  const stats = { buildings: 0, gable: 0, hipped: 0, pyramid: 0, skillion: 0, cone: 0, flat: 0, lidar: 0, kataster: 0, toy: 0 };
  // each building's vertices in the three meshes (start, end) and its highest point above the ground (edits of
  // single buildings, buildings.js hide / pick)
  const spans = new Uint32Array(count * 6), heights = new Float32Array(count);
  const opts = { dE, dN, shapes, tops, ridges, types };
  let o = 4;
  for (let bi = 0; bi < count; bi++) {
    spans[bi * 6] = w.n; spans[bi * 6 + 2] = wc ? wc.n : 0; spans[bi * 6 + 4] = wt ? wt.n : 0;
    o = oneInto(dv, o, bi, ground, opts, w, wc, wt, stats);
    spans[bi * 6 + 1] = w.n; spans[bi * 6 + 3] = wc ? wc.n : 0; spans[bi * 6 + 5] = wt ? wt.n : 0;
    let hm = 0;
    for (let i = spans[bi * 6]; i < w.n; i++) if (w.fac[i * 4 + 3] > hm) hm = w.fac[i * 4 + 3];
    heights[bi] = hm;
  }
  const r = w.result(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.pos.length; i += 3) for (let c = 0; c < 3; c++) {
    const v = r.pos[i + c];
    if (v < lo[c]) lo[c] = v;
    if (v > hi[c]) hi[c] = v;
  }
  return { ...r, stats, spans, heights, bounds: r.n ? [...lo, ...hi] : null, ...(wc ? { coarse: wc.result() } : {}), ...(wt ? { toy: wt.result() } : {}) };
}

// one building of the tile bytes at offset o (building bi) into the writers -> the offset of the next building
function oneInto(dv, o, bi, ground, { dE, dN, shapes, tops, ridges, types }, w, wc, wt, stats) {
  const top = dv.getUint16(o, true) / 10, base = dv.getUint16(o + 2, true) / 10, k = dv.getUint16(o + 4, true);
  o += 6;
  const g = ground[bi];
  if (!Number.isFinite(g)) return o + k * 4;
  const ring = new Array(k);
  for (let i = 0; i < k; i++, o += 4) ring[i] = [dE + dv.getUint16(o, true) / 10, dN + dv.getUint16(o + 2, true) / 10];
  const z0 = g + base, z1 = g + Math.max(top, base + 1), m = tops?.[bi], r = ridges?.[bi];
  const lidar = Number.isFinite(m) && m > base, cad = !lidar && Number.isFinite(r) && r > base;
  const measured = lidar ? m : cad ? r : null;
  const plan = buildingInto(w, ring, g, z0, z1, { shape: shapes?.[bi] ?? null, top: measured, ridge: cad,
    type: types ? (types[bi] || 0) : null });
  if (plan) {
    if (stats) { stats.buildings++; stats[plan.kind]++; if (lidar) stats.lidar++; if (cad) stats.kataster++; }
    if (wc) coarseInto(wc, plan, g, z0, plan.z1);
    if (wt) { const n = toyInto(wt, plan, g); if (stats) stats.toy += n; }
  }
  return o;
}

// the footprints of a tile: rings[bi] = [[x, y] …] (metres from the mesh origin, x east, y north; tile bytes as
// buildTile)
export function tileRings(buf, { dE = 0, dN = 0 } = {}) {
  const dv = new DataView(buf), count = dv.getUint32(0, true), out = new Array(count);
  let o = 4;
  for (let bi = 0; bi < count; bi++) {
    const k = dv.getUint16(o + 4, true);
    o += 6;
    const ring = new Array(k);
    for (let i = 0; i < k; i++, o += 4) ring[i] = [dE + dv.getUint16(o, true) / 10, dN + dv.getUint16(o + 2, true) / 10];
    out[bi] = ring;
  }
  return out;
}

// one building of a tile alone (buildings.js extract): {full: {pos, nrm, fac, n}, toy: {…} | null} in the mesh
// coordinates of buildTile, or null (no such building, no ground)
export function buildOne(buf, bi, ground, { toy = false, ...opts } = {}) {
  const dv = new DataView(buf), count = dv.getUint32(0, true);
  if (!(bi >= 0 && bi < count) || !Number.isFinite(ground[bi])) return null;
  let o = 4;
  for (let i = 0; i < bi; i++) o += 6 + dv.getUint16(o + 4, true) * 4;
  const w = new MeshWriter(512), wt = toy ? new MeshWriter(256) : null;
  oneInto(dv, o, bi, ground, { dE: 0, dN: 0, shapes: null, tops: null, ridges: null, types: null, ...opts }, w, null, wt, null);
  if (!w.n) return null;
  return { full: w.result(), toy: wt?.n ? wt.result() : null };
}

// ground height of every building of a tile (the lowest terrain point under its corners), NaN where the terrain is
// not loaded yet. Resumable: pass the returned state back in until st.done (each call stops after budgetMs).
export function tileGround(buf, e0, n0, heightAt, st = null, budgetMs = Infinity) {
  const dv = new DataView(buf);
  if (!st) { const count = dv.getUint32(0, true); st = { ground: new Float32Array(count), missing: 0, count, bi: 0, o: 4, done: false }; }
  const t0 = performance.now(), ground = st.ground;
  let o = st.o, bi = st.bi;
  for (; bi < st.count; bi++) {
    if ((bi & 63) === 0 && bi > st.bi && performance.now() - t0 > budgetMs) break;
    const k = dv.getUint16(o + 4, true);
    o += 6;
    let g = Infinity;
    for (let i = 0; i < k; i++, o += 4) {
      if (g === null) continue;
      const z = heightAt(e0 + dv.getUint16(o, true) / 10, n0 + dv.getUint16(o + 2, true) / 10);
      g = z === null || z === undefined ? null : Math.min(g, z);
    }
    if (g === null || !Number.isFinite(g)) { ground[bi] = NaN; st.missing++; } else ground[bi] = g;
  }
  Object.assign(st, { o, bi, done: bi >= st.count });
  return st;
}
