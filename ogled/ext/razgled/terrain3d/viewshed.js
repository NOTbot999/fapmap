// What can be seen from one place (mod »Razgled«, docs/PLAN_MODI.md 2): the classic GIS "viewshed" on the terrain.
// Pure numbers (the ground comes from heightAt), so node tests it; the page runs it in slices (step()) so the view
// keeps drawing while it counts.
//
// Rays go out from the observer in every direction; along a ray the ground is sampled outwards and a point is visible
// when the line from the eye to it is at least as steep as every line to the ground before it ("the highest angle
// so far"). The earth's curve and the bending of light are in: a point d metres away sits lower by
// d² / (2 R) · (1 − k) (R = 6 371 km, k = 0.13, the usual surveyors' value). Where the ground is not known (no terrain
// tile there yet) the point is "unknown" and does not change the horizon.
//
// Contract:
//   R_EARTH, K_REFRACTION
//   drop(d) -> metres                       how much lower a point d m away looks (curve and light together)
//   createViewshed({heightAt, E, N, eye, radius, rays = 720, samples = 300, target = 0})
//       eye: metres above the ground at the observer; target: metres above the ground at the seen point
//       -> V with V.step(budget = 20000) -> bool done (counts at most `budget` samples; call until true),
//          V.done, V.progress (0..1), V.result() ->
//          {E, N, z0, eye, radius, rays, samples, ground: Float32Array(rays*samples) (NaN = unknown),
//           seen: Uint8Array(rays*samples) (0 hidden, 1 seen, 2 unknown), dist(i) -> m,
//           share (0..1 of the known area that is seen, area-weighted), known (0..1 of the circle whose ground is known), farthest: {d, bearing} | null}
//   bearingOf(ray, rays) -> degrees from grid north, clockwise
//   VISIBLE, HIDDEN, UNKNOWN

export const R_EARTH = 6371000;
export const K_REFRACTION = 0.13;
export const HIDDEN = 0, VISIBLE = 1, UNKNOWN = 2;

export function drop(d) {
  return (d * d) / (2 * R_EARTH) * (1 - K_REFRACTION);
}

export function bearingOf(ray, rays) {
  return (ray / rays) * 360;
}

export function createViewshed({ heightAt, E, N, eye, radius, rays = 720, samples = 300, target = 0 }) {
  const g0 = heightAt(E, N);
  if (!Number.isFinite(g0)) throw new Error("no ground at the observer");
  const z0 = g0 + eye;
  const n = rays * samples;
  const ground = new Float32Array(n).fill(NaN);
  const seen = new Uint8Array(n).fill(UNKNOWN);
  const dist = (i) => ((i + 1) / samples) * radius;
  const dirs = [];
  for (let r = 0; r < rays; r++) {
    const a = (bearingOf(r, rays) * Math.PI) / 180;
    dirs.push([Math.sin(a), Math.cos(a)]);                // east, north of a bearing from north
  }
  let ray = 0, i = 0, best = -Infinity, doneCount = 0;
  const V = {
    done: false,
    get progress() { return doneCount / n; },
    step(budget = 20000) {
      let left = budget;
      while (!V.done && left-- > 0) {
        const d = dist(i), [dx, dy] = dirs[ray];
        const g = heightAt(E + dx * d, N + dy * d);
        const k = ray * samples + i;
        if (Number.isFinite(g)) {
          ground[k] = g;
          const z = g - drop(d);
          const ang = (z + target - z0) / d;               // the slope of the line from the eye (tan of the angle)
          seen[k] = ang >= best ? VISIBLE : HIDDEN;
          const groundAng = (z - z0) / d;                  // the ground itself is what blocks further points
          if (groundAng > best) best = groundAng;
        }
        doneCount++;
        if (++i >= samples) { i = 0; best = -Infinity; if (++ray >= rays) V.done = true; }
      }
      return V.done;
    },
    result() {
      let known = 0, vis = 0, all = 0, far = null;
      for (let r = 0; r < rays; r++) {
        for (let s = 0; s < samples; s++) {
          const k = r * samples + s;
          const w = dist(s);                               // a ring's area grows with the distance
          all += w;
          if (seen[k] === UNKNOWN) continue;
          known += w;
          if (seen[k] === VISIBLE) {
            vis += w;
            if (!far || dist(s) > far.d) far = { d: dist(s), bearing: bearingOf(r, rays) };
          }
        }
      }
      return { E, N, z0, eye, radius, rays, samples, ground, seen, dist, share: known ? vis / known : 0, known: known / all, farthest: far };
    },
  };
  return V;
}
