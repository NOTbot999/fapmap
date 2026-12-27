// Tunnel tubes of Slovenija 3D (🚇 Predori, 2026-12-11): pure code (no scene, no DOM), used by tunnels.js and in
// node (tests/test_tunneltube.py). Data: app/terrain/tunnels.py (the floor line with its heights, the drawn parts,
// the portals).
//
// The tube follows the floor line: a horseshoe (walls, then an elliptic arch) w wide and h high, the road (or the
// ballast and rails, or paving) on its floor; faces look inwards, so from inside you see the lining and from
// outside (Rentgen, see-through terrain) its back. At every portal a concrete collar FRAME m thick stands COLLAR m
// out of the hill. The terrain over the mouth is opened by the shaders (holes.js fapInPortal): inside the tube's
// outline (+ CUT_PAD) from the collar's face up to the portal's depth.
//
// Contract:
//   KIND = {ROAD, BALLAST, PAVING, WALL, FRAME}
//   arch(w, h) -> {hw, wall, ha}   half width, the walls' height, the arch's height (wall + ha = h)
//   ring(w, h, pad = 0, segs?) -> [[across (left +), up], …] from the left floor corner over the arch to the right one
//   inTube(across, up, shape, pad = 0) -> bool   inside the horseshoe (shape = arch(w, h)) grown by pad
//   portalShape(t, p) -> {e, n, z, de, dn, grade, from, to, hw, wall, ha}   the terrain cut of portal p of tunnel t
//   inPortal(c, E, N, h, exag = 1) -> bool   the same test as the shader (a terrain point at true height h)
//   portalUniforms(c, cE, cN) -> [[x, z, floor, grade], [dir x, dir z, from, to], [hw, wall, ha, floor margin]]
//   nearestPortals(list, E, N, max, maxDist) -> the closest cuts (list = portalShape objects; distance / size, so
//       big mouths win over small underpasses)
//   buildTunnels(list, {oE, oN}) -> {pos, nrm, fac, tun, n, bounds, portals: [portalShape], stats: {tunnels, portals,
//       segments}}   pos: x = E − oE, y = true height, z = −(N − oN); fac per vertex (u = metres along, v = across or
//       around, kind, off = metres above the floor line: keeps its true size under the height exaggeration);
//       tun per vertex (metres from the nearest portal of its part: darker deeper in; the tube's height; half width)

export const KIND = { ROAD: 0, BALLAST: 1, PAVING: 2, WALL: 3, FRAME: 4 };
export const LINING = 0.5;           // m, the lining (as tunnels.py)
export const COLLAR = 1.2;           // m the portal collar stands out of the hill
export const FRAME = 1.0;            // m, the collar's thickness around the lining
export const CUT_PAD = 0.3;          // m the terrain opening is bigger than the tube's outside
const FLOOR_MARGIN = 0.25;           // m: terrain this little above the floor stays (the road in front, noise)
const FOOT = new Set(["footway", "path", "cycleway", "pedestrian", "steps", "bridleway", "track"]);
const DEEP = 1000;                   // "far from any portal" (a part between two joints)

export function arch(w, h) {
  const hw = w / 2, ha = Math.min(hw, 0.72 * h);
  return { hw, wall: Math.max(0, h - ha), ha };
}

export function ring(w, h, pad = 0, segs = null) {
  const { hw, wall, ha } = arch(w, h), a = hw + pad, b = ha + pad;
  const n = segs ?? (w < 5 ? 8 : 12), out = [[a, 0], [a, wall]];
  for (let k = 1; k < n; k++) {
    const th = (Math.PI * k) / n;
    out.push([a * Math.cos(th), wall + b * Math.sin(th)]);
  }
  out.push([-a, wall], [-a, 0]);
  return out;
}

export function inTube(across, up, shape, pad = 0) {
  const a = shape.hw + pad, b = shape.ha + pad;
  if (Math.abs(across) > a || up < 0) return false;
  if (up <= shape.wall) return true;
  const q = across / a, t = (up - shape.wall) / b;
  return q * q + t * t <= 1;
}

export function portalShape(t, p) {
  const s = arch(t.w, t.h), pad = LINING + CUT_PAD;
  return { e: p.e, n: p.n, z: p.z, de: p.dir[0], dn: p.dir[1], grade: p.grade || 0, from: -COLLAR - 0.05,
    to: p.depth, hw: s.hw + pad, wall: s.wall, ha: s.ha + pad, name: t.name, id: t.id };
}

export function inPortal(c, E, N, h, exag = 1) {
  const rx = E - c.e, ry = N - c.n, along = rx * c.de + ry * c.dn;
  if (along < c.from || along > c.to) return false;
  const across = Math.abs(rx * c.dn - ry * c.de);
  if (across > c.hw) return false;
  const up = (h - c.z - c.grade * along) * exag;
  if (up < FLOOR_MARGIN) return false;
  if (up <= c.wall) return true;
  const q = across / c.hw, t = (up - c.wall) / c.ha;
  return q * q + t * t <= 1;
}

export function portalUniforms(c, cE, cN) {
  // scene axes: x = E − cE, z = −(N − cN); the direction's z flips with N. across = |r × d| is unchanged by the
  // flip of both, along = r · d too.
  return [[c.e - cE, -(c.n - cN), c.z, c.grade], [c.de, -c.dn, c.from, c.to], [c.hw, c.wall, c.ha, FLOOR_MARGIN]];
}

export function nearestPortals(list, E, N, max, maxDist = Infinity) {
  // a big mouth counts as nearer (a motorway's ~3 ×, a footway's ~1 ×): the slots do not all go to small underpasses
  const size = (c) => Math.min(4, Math.max(1, (c.hw || 0) / 2));
  return list.map((c) => [Math.hypot(c.e - E, c.n - N), c]).filter(([d]) => d <= maxDist)
    .map(([d, c]) => [d / size(c), c]).sort((a, b) => a[0] - b[0]).slice(0, max).map(([, c]) => c);
}

// ------------------------------------------------------------------ mesh
class Writer {
  constructor() { this.pos = []; this.nrm = []; this.fac = []; this.tun = []; }
  // quad a b c d with the normal turned towards `hint` (a direction [x, y, z]); f = [u, v, kind, off] per corner,
  // d = [dark, h, half width] per corner
  quad(p, f, hint, d) {
    const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    let order = [0, 1, 2, 0, 2, 3];
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { nx = -nx; ny = -ny; nz = -nz; order = [0, 2, 1, 0, 3, 2]; }
    for (const i of order) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nrm.push(nx, ny, nz);
      this.fac.push(...f[i]);
      this.tun.push(d[i][0], d[i][1], d[i][2]);
    }
  }
}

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

function floorKind(t) {
  return t.kind === "railway" ? KIND.BALLAST : FOOT.has(t.type) || t.type === "service" ? KIND.PAVING : KIND.ROAD;
}

function addTunnel(w, t, oE, oN, stats, cuts) {
  const ax = t.axis;
  if (!ax || ax.length < 2) return;
  const pts = ax.map((p) => [p[0], p[1]]), side = sides(pts), s = [0];
  for (let i = 1; i < ax.length; i++) s.push(s[i - 1] + Math.hypot(ax[i][0] - ax[i - 1][0], ax[i][1] - ax[i - 1][1]));
  const shape = arch(t.w, t.h), rg = ring(t.w, t.h), H = t.h, fk = floorKind(t);
  const vs = fk === KIND.BALLAST && (t.tracks || 1) % 2 === 0 ? 2.25 : 0;      // two tracks lie beside the middle
  const per = [0];                                   // perimeter coordinate of the ring points
  for (let k = 1; k < rg.length; k++) per.push(per[k - 1] + Math.hypot(rg[k][0] - rg[k - 1][0], rg[k][1] - rg[k - 1][1]));
  const P = (i, across, up) => {
    const [e, n] = pts[i], [lx, ly] = side[i];
    return [e + lx * across - oE, ax[i][2] + up, -(n + ly * across - oN)];
  };
  const portals = t.portals || [];
  for (const [i0, i1] of t.parts || [[0, ax.length - 1]]) {
    const mine = portals.filter((p) => p.i === i0 || p.i === i1).map((p) => s[p.i]);
    const dark = (i) => (mine.length ? Math.min(...mine.map((v) => Math.abs(s[i] - v))) : DEEP);
    for (let i = i0; i < i1; i++) {
      const u0 = s[i], u1 = s[i + 1], d0 = [dark(i), H, shape.hw], d1 = [dark(i + 1), H, shape.hw];
      const [mx, my] = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      const zc = (ax[i][2] + ax[i + 1][2]) / 2 + H / 2;
      for (let k = 0; k < rg.length - 1; k++) {
        const [a0, b0] = rg[k], [a1, b1] = rg[k + 1];
        const p = [P(i, a0, b0), P(i + 1, a0, b0), P(i + 1, a1, b1), P(i, a1, b1)];
        const c = P(i, (a0 + a1) / 2, (b0 + b1) / 2), toAxis = [mx - oE - c[0], zc - c[1], -(my - oN) - c[2]];
        w.quad(p, [[u0, per[k], KIND.WALL, b0], [u1, per[k], KIND.WALL, b0], [u1, per[k + 1], KIND.WALL, b1], [u0, per[k + 1], KIND.WALL, b1]],
          toAxis, [d0, d1, d1, d0]);
      }
      const hw = shape.hw;                           // the floor, v = across (lane lines, tracks)
      w.quad([P(i, hw, 0), P(i + 1, hw, 0), P(i + 1, -hw, 0), P(i, -hw, 0)],
        [[u0, hw + vs, fk, 0], [u1, hw + vs, fk, 0], [u1, -hw + vs, fk, 0], [u0, -hw + vs, fk, 0]], [0, 1, 0], [d0, d1, d1, d0]);
      stats.segments++;
    }
  }
  // portal collars: the lining and the frame from the portal COLLAR m outwards, and the frame's face
  const outer = ring(t.w, t.h, LINING + FRAME).map(([a, b], k, all) => [a, k === 0 || k === all.length - 1 ? -0.6 : b]);
  for (const p of portals) {
    const i = p.i, [lx, ly] = side[i], de = p.dir[0], dn = p.dir[1], g = p.grade || 0;
    const Q = (along, across, up) => [ax[i][0] + de * along + lx * across - oE, ax[i][2] + g * along + up, -(ax[i][1] + dn * along + ly * across - oN)];
    const out = [-de, 0, dn], zero = [0, H, shape.hw], C = -COLLAR;
    for (let k = 0; k < rg.length - 1; k++) {
      const [a0, b0] = rg[k], [a1, b1] = rg[k + 1], [c0, e0] = outer[k], [c1, e1] = outer[k + 1];
      const f = (u, v, off) => [u, v, KIND.FRAME, off];
      const inC = Q(0, (a0 + a1) / 2, (b0 + b1) / 2), mid = Q(0, 0, H / 2);
      w.quad([Q(0, a0, b0), Q(C, a0, b0), Q(C, a1, b1), Q(0, a1, b1)], [f(0, per[k], b0), f(C, per[k], b0), f(C, per[k + 1], b1), f(0, per[k + 1], b1)],
        [mid[0] - inC[0], mid[1] - inC[1], mid[2] - inC[2]], [zero, zero, zero, zero]);                        // reveal (inside)
      const oC = Q(0, (c0 + c1) / 2, (e0 + e1) / 2);
      w.quad([Q(0, c0, e0), Q(C, c0, e0), Q(C, c1, e1), Q(0, c1, e1)], [f(0, per[k], e0), f(C, per[k], e0), f(C, per[k + 1], e1), f(0, per[k + 1], e1)],
        [oC[0] - mid[0], oC[1] - mid[1], oC[2] - mid[2]], [zero, zero, zero, zero]);                           // outside
      w.quad([Q(C, a0, b0), Q(C, c0, e0), Q(C, c1, e1), Q(C, a1, b1)], [f(a0, b0, b0), f(c0, e0, e0), f(c1, e1, e1), f(a1, b1, b1)],
        out, [zero, zero, zero, zero]);                                                                           // face
    }
    w.quad([Q(0, shape.hw, 0), Q(C, shape.hw, 0), Q(C, -shape.hw, 0), Q(0, -shape.hw, 0)],
      [[0, shape.hw + vs, fk, 0], [C, shape.hw + vs, fk, 0], [C, -shape.hw + vs, fk, 0], [0, -shape.hw + vs, fk, 0]], [0, 1, 0], [zero, zero, zero, zero]);
    cuts.push(portalShape(t, p));
    stats.portals++;
  }
  stats.tunnels++;
}

export function buildTunnels(list, { oE = 0, oN = 0 } = {}) {
  const w = new Writer(), stats = { tunnels: 0, portals: 0, segments: 0 }, cuts = [];
  for (const t of list) addTunnel(w, t, oE, oN, stats, cuts);
  const pos = new Float32Array(w.pos), n = pos.length / 3;
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = pos[i * 3 + k];
    if (v < bounds[k]) bounds[k] = v;
    if (v > bounds[k + 3]) bounds[k + 3] = v;
  }
  return { pos, nrm: new Float32Array(w.nrm), fac: new Float32Array(w.fac), tun: new Float32Array(w.tun), n, bounds,
    portals: cuts, stats };
}
