// The viewshed drawn on the terrain (mod »Razgled»): one see-through mesh in the world group (true heights), a ring
// of quads between neighbouring rays and samples; seen ground green, hidden ground (optional) a faint red, unknown
// ground left out. The mesh floats a little over the ground (more far away, where the terrain is coarser) and is
// drawn with a depth offset, so it lies on the hills without flickering. The observer is a white pole with a ball.
//
// Contract: const S = createShade(eng)   S.draw(result, {hidden: bool})   S.clear()   S.dispose()

import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Mesh, MeshBasicMaterial, Group, Line,
  LineBasicMaterial, SphereGeometry, Color } from "/terrain3d/three.js";
import { VISIBLE, HIDDEN } from "./viewshed.js";

const SEEN = [0.24, 0.95, 0.48, 0.42], HID = [0.95, 0.25, 0.3, 0.2], NONE = [0, 0, 0, 0];

export function createShade(eng) {
  const group = new Group();
  group.name = "Razgled";
  eng.world.add(group);
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const poleMat = new LineBasicMaterial({ color: 0xffffff });
  const ballMat = new MeshBasicMaterial({ color: new Color(0xffe08a) });
  let parts = [];

  function clear() {
    for (const o of parts) { group.remove(o); o.geometry?.dispose(); }
    parts = [];
    eng.markDirty();
  }

  function draw(res, { hidden = false } = {}) {
    clear();
    const f = eng.frame, { rays, samples } = res;
    const pos = new Float32Array(rays * samples * 3), col = new Float32Array(rays * samples * 4);
    for (let r = 0; r < rays; r++) {
      const a = (r / rays) * 2 * Math.PI, dx = Math.sin(a), dy = Math.cos(a);
      for (let s = 0; s < samples; s++) {
        const k = r * samples + s, d = res.dist(s), g = res.ground[k];
        const z = Number.isFinite(g) ? g + 2 + d * 0.0012 : res.z0;
        const p = f.toLocal(res.E + dx * d, res.N + dy * d, z);
        pos.set([p.x, p.y, p.z], k * 3);
        const c = res.seen[k] === VISIBLE ? SEEN : res.seen[k] === HIDDEN && hidden ? HID : NONE;
        col.set(c, k * 4);
      }
    }
    const idx = [];
    for (let r = 0; r < rays; r++) {
      const r2 = (r + 1) % rays;
      for (let s = 0; s + 1 < samples; s++) {
        const a = r * samples + s, b = r2 * samples + s;
        const visible = (k) => col[k * 4 + 3] > 0;
        if (!visible(a) && !visible(b) && !visible(a + 1) && !visible(b + 1)) continue;   // nothing to draw here
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new Float32BufferAttribute(col, 4));
    geo.setIndex(new Uint32BufferAttribute(idx, 1));
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    // the observer: a pole from the ground to the eye and a ball at the eye
    const base = f.toLocal(res.E, res.N, res.z0 - res.eye), top = f.toLocal(res.E, res.N, res.z0 + Math.max(15, res.eye));
    const pole = new Line(new BufferGeometry().setFromPoints([base, top]), poleMat);
    const ball = new Mesh(new SphereGeometry(Math.max(4, res.radius / 900), 16, 12), ballMat);
    ball.position.copy(f.toLocal(res.E, res.N, res.z0));
    for (const o of [mesh, pole, ball]) { group.add(o); parts.push(o); }
    eng.markDirty();
  }

  return {
    draw, clear,
    dispose() { clear(); eng.world.remove(group); mat.dispose(); poleMat.dispose(); ballMat.dispose(); },
  };
}
