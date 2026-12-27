// Where a screen point meets the ground: the view ray is marched until it crosses the terrain surface
// (also from below, in noclip), then refined by bisection.
// Contract: pickGround(engine, heightAt, clientX, clientY) -> {E, N, z} or null

import { Raycaster, Vector2, Vector3 } from "./three.js";

const MAX_DIST = 400000;          // the start view of all Slovenia stands more than 100 km away

export function pickGround(engine, heightAt, x, y) {
  const rect = engine.canvas.getBoundingClientRect();
  const rc = new Raycaster();
  rc.setFromCamera(new Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), engine.camera);
  const o = rc.ray.origin, d = rc.ray.direction, p = new Vector3(), f = engine.frame;
  const below = (t) => {
    p.copy(o).addScaledVector(d, t);
    const en = f.toEN(p), g = heightAt(en.E, en.N);
    return g === null ? null : en.z < g;
  };
  const start = !!below(0);
  let prev = 0;
  for (let t = 0.5; t < MAX_DIST; t += Math.max(0.5, t * 0.005)) {
    const b = below(t);
    if (b !== null && b !== start) {
      let lo = prev, hi = t;
      for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (!!below(m) === start) lo = m; else hi = m; }
      p.copy(o).addScaledVector(d, hi);
      return f.toEN(p);
    }
    prev = t;
  }
  return null;
}
