// Railway track ribbons of Slovenija 3D (🚂 Tiri, 2026-12-13): pure code (no scene, no DOM), used by rails.js and in
// node (tests/test_railtrack.py). Data: app/terrain/rails.py (pieces of OSM railway ways per 2 km tile).
//
// A piece is resampled every STEP m (and at every vertex of the way); each section has three vertices across the
// track (left edge, centre, right edge), each standing on the terrain at its own place (tiles.heightAt), so the
// ribbon leans with the embankment. A bridge piece stands on the deck instead (bridgedeck.js deckHeights: the same
// anchors and heights as the deck) and is kept narrower than the deck between its curbs.
// The texture runs along the track: u across 0..1 (left edge → right edge), v = metres along / repeat_m. aLat is the
// half width across at each vertex (signed, metres, east / north / up = 0): the shader widens the far track with it
// so that it stays at least a few pixels wide and pulls it towards the camera, never through the terrain (rails.js).
//
// Contract:
//   STEP, LIFT, CROWN
//   sections(pts, step = STEP) -> [{e, n, s (metres along), le, ln (left unit normal)}]
//   buildRails(list, heightAt, {oE, oN, width, repeat, step, widthOf, crown, pullOf}) -> null while the terrain is
//       not ready, else (widthOf(item) -> metres: a width per item, roads.js; crown: the centre's rise, default
//       CROWN; pullOf(item) -> a number per item written to every vertex as aPull: the draw order of roads)
//       {pos: Float32Array (x = E − oE, y = height, z = −(N − oN)), lat: Float32Array (x, 0, z), uv: Float32Array,
//        idx: Uint32Array, n (vertices), bounds: [x0, y0, z0, x1, y1, z1], sig: [heights for re-seating],
//        stats: {pieces, bridges, km}}
//   signature(list, heightAt) -> heights at the sample points of the list (null where the terrain is missing)

import { deckHeights } from "./bridgedeck.js";

export const STEP = 4;               // m between sections along the track
export const LIFT = 0.06;            // m above the terrain (the shader pulls the track towards the camera as well)
export const CROWN = 0.12;           // m the centre stands higher than the edges (a ballast bed): where the ribbons of
//                                      parallel tracks overlap (stations), a track's rails are always above the
//                                      neighbour's ballast edge, so nothing flickers there
const BRIDGE_CURB = 0.6;             // m kept free on each side of a bridge deck (curb and railing)
const TRACK_SPACING = 4.5;           // m between the centres of two tracks of one way (tracks=2)

function cumulative(pts) {
  const s = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) s[i] = s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

// left unit normals at the vertices of the polyline (mitred; the mitre limited to 2 ×)
function normals(pts) {
  const n = pts.length, out = [];
  const dir = (i) => {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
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

// drop repeated points (a zero-length segment has no direction)
function clean(pts) {
  const out = [];
  for (const p of pts) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.05) out.push(p);
  return out;
}

export function sections(pts, step = STEP) {
  pts = clean(pts);
  if (pts.length < 2) return [];
  const s = cumulative(pts), nrm = normals(pts), out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const L = s[i + 1] - s[i], k = Math.max(1, Math.ceil(L / step));
    for (let j = 0; j < k; j++) {
      const f = j / k, [ax, ay] = nrm[i];
      // the mitred normal at the way's vertex, the segment's own normal inside the segment (no twist)
      const seg = [-(pts[i + 1][1] - pts[i][1]) / L, (pts[i + 1][0] - pts[i][0]) / L];
      const le = j === 0 ? ax : seg[0], ln = j === 0 ? ay : seg[1];
      out.push({ e: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, n: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f,
        s: s[i] + L * f, le, ln });
    }
  }
  const last = nrm[pts.length - 1];
  out.push({ e: pts[pts.length - 1][0], n: pts[pts.length - 1][1], s: s[s.length - 1], le: last[0], ln: last[1] });
  return out;
}

// deck height along a bridge at arc length t (between the vertices of the way)
function deckAt(pts, s, z, t) {
  let i = 1;
  while (i < pts.length - 1 && s[i] < t) i++;
  const L = Math.max(1e-6, s[i] - s[i - 1]), f = Math.min(1, Math.max(0, (t - s[i - 1]) / L));
  return z[i - 1] + (z[i] - z[i - 1]) * f;
}

export function signature(list, heightAt) {
  const out = [];
  for (const r of list) {
    if (r.bridge || !r.pts || r.pts.length < 2) continue;
    const p = r.pts, m = p[Math.floor(p.length / 2)];
    for (const q of [p[0], m, p[p.length - 1]]) out.push(heightAt(q[0], q[1]));
  }
  return out;
}

export function buildRails(list, heightAt, { oE = 0, oN = 0, width = 6, repeat = 2.4, step = STEP, widthOf = null,
  crown = CROWN, pullOf = null } = {}) {
  const pos = [], lat = [], uv = [], idx = [], pull = pullOf ? [] : null;
  const stats = { pieces: 0, bridges: 0, km: 0 };
  for (const r of list) {
    if (!r.pts || r.pts.length < 2) continue;
    const secs = sections(r.pts, step);
    if (secs.length < 2) continue;
    let deck = null, s = null;
    if (r.bridge) {
      deck = deckHeights({ pts: r.pts, anchors: r.anchors || [] }, heightAt);
      if (!deck) return null;
      s = cumulative(r.pts);
    }
    const tracks = Math.max(1, Math.min(4, r.tracks || 1));
    let half = (widthOf ? widthOf(r) : width) / 2;
    const pv = pullOf ? pullOf(r) : 0;
    if (r.bridge) half = Math.max(0.8, Math.min(half, ((r.w || width) / tracks) / 2 - BRIDGE_CURB / tracks));
    for (let k = 0; k < tracks; k++) {
      const shift = (k - (tracks - 1) / 2) * TRACK_SPACING;
      const base = pos.length / 3;
      for (const c of secs) {
        const cz = r.bridge ? deckAt(r.pts, s, deck, c.s) : null;
        for (let a = -1; a <= 1; a++) {
          const off = shift + a * half, e = c.e + c.le * off, n = c.n + c.ln * off;
          let z;
          if (r.bridge) z = cz + 0.04 + (a === 0 ? crown / 2 : 0);
          else {
            z = heightAt(e, n);
            if (z === null || z === undefined || !Number.isFinite(z)) return null;
            z += LIFT + (a === 0 ? crown : 0);
          }
          if (pull) pull.push(pv);
          pos.push(e - oE, z, -(n - oN));
          lat.push(c.le * a * half, 0, -c.ln * a * half);
          uv.push((a + 1) / 2, c.s / repeat);
        }
      }
      for (let i = 0; i < secs.length - 1; i++) {
        const a0 = base + i * 3, b0 = a0 + 3;
        // left (0) … right (2); counter-clockwise seen from above: the left normal points to the left of the
        // direction of travel, so (left, right, next right) runs clockwise in E/N, counter-clockwise in x / −z
        idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1, a0 + 1, b0 + 1, a0 + 2, a0 + 2, b0 + 1, b0 + 2);
      }
    }
    stats.pieces++;
    if (r.bridge) stats.bridges++;
    stats.km += secs[secs.length - 1].s / 1000;
  }
  const P = new Float32Array(pos), n = P.length / 3;
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = P[i * 3 + k];
    if (v < bounds[k]) bounds[k] = v;
    if (v > bounds[k + 3]) bounds[k + 3] = v;
  }
  stats.km = Math.round(stats.km * 100) / 100;
  return { pos: P, lat: new Float32Array(lat), uv: new Float32Array(uv), idx: new Uint32Array(idx), n, bounds,
    sig: signature(list, heightAt), stats, ...(pull ? { pull: new Float32Array(pull) } : {}) };
}
