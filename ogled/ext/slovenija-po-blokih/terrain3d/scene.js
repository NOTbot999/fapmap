// The placed blocks in Slovenija 3D: near every block, farther off larger cubes, far away a dot; and the ground under them, which is the same for everybody.
//
// Contract:
//   const V = createScene(host, S, {ground = true}) -> {ray(clientX, clientY) -> {o: {E, N, z}, d: [e, n, h] of length 1} in true metres, pick(clientX, clientY) -> {x, y, z, face, block} | {x, y, ground: true, at: {E, N, z}, far (m)} | null, aim({x, y, z, colour | null} | null), onScreen({x, y, z}) -> [x, y], stop()}
//        ground false: the terrain is left as it is (»Dimensional fight« has a flat field of its own)
//   STEPS: [up to this distance (m), cells in a cube]
import { BufferAttribute, BufferGeometry, Color, EdgesGeometry, BoxGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, Points, PointsMaterial, Raycaster, Vector2 } from "/terrain3d/three.js";
import { pickGround } from "/terrain3d/pick.js";
import { terrainEdits } from "/terrain3d/tiles.js";
import { SIDE, boxOf, cellOf, cornerOf, heightIn } from "../core/grid.js";
import { light } from "../core/palette.js";
import { hit, shapeOf } from "./shape.js";

const ID = "slovenija-po-blokih", RIM = 8;
export const STEPS = [[120, 1], [500, 4], [4000, 16]], REACH = 150;

export function createScene(host, S, { ground = true } = {}) {
  const { view } = host, eng = view.eng, F = eng.frame, all = new Group(), shown = new Map(), stale = new Set();
  const paint = new MeshLambertMaterial({ vertexColors: true });
  let changed = true, wait = 0, dots = null, dotKeys = "", dead = false;
  all.name = ID;
  eng.world.add(all);

  // ---- the ground: in and around a piece with blocks the finer terrain follows the 8 m heights (docs/NACRT_BLOKI.md). A layer for each piece, so that a new one
  // touches only its own place. Where another mod shapes the same ground, the one that was put there later counts
  const rim = (key) => { const b = boxOf(key); return [b[0] - RIM, b[1] - RIM, b[2] + RIM, b[3] + RIM]; };
  const flat = new Set(), late = new Set();
  let again = 0, pause = 400;
  // the 8 m tile is on its way: once more when it is here, only there
  const later = (key) => {
    late.add(key);
    again ||= setTimeout(() => {
      again = 0;
      const keys = [...late].filter((k) => flat.has(k)), here = keys.filter((k) => { const [x, y] = cornerOf(k); return S.tileAt(x, y) !== undefined; });
      late.clear(); pause = here.length ? 400 : Math.min(15000, pause * 2);
      for (const k of keys) if (!here.includes(k)) later(k);
      redo(here);
    }, pause);
  };
  const layerOf = (key) => ({ bbox: rim(key), apply({ k: level, E0, N1, sp, n, h }) {
    if (level >= 3) return;
    const [e0, n0, e1, n1] = boxOf(key), c0 = Math.max(0, Math.ceil((e0 - RIM - E0) / sp)), c1 = Math.min(n - 1, Math.floor((e1 + RIM - E0) / sp)), r0 = Math.max(0, Math.ceil((N1 - n1 - RIM) / sp)), r1 = Math.min(n - 1, Math.floor((N1 - n0 + RIM) / sp));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const E = E0 + c * sp, N = N1 - r * sp, w = 1 - Math.hypot(Math.max(e0 - E, 0, E - e1), Math.max(n0 - N, 0, N - n1)) / RIM;
      if (w <= 0) continue;
      const t = S.tileAt(...cellOf(E, N));
      if (t === undefined) { later(key); return; }
      const z = t && heightIn(t, E, N);
      if (z !== null) h[r * n + c] += (z - h[r * n + c]) * w;
    }
  } });
  // the places of these pieces are shaped anew, those near each other together
  function redo(keys) {
    const near = new Map();
    for (const key of keys) { const b = rim(key), id = `${Math.floor(b[0] / 500)}_${Math.floor(b[1] / 500)}`, a = near.get(id); near.set(id, a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b); }
    for (const b of near.values()) terrainEdits.changed(b);
  }
  function level() {
    if (dead || !ground) return;
    const now = [];
    for (const key of S.list.keys()) if (!flat.has(key)) { flat.add(key); terrainEdits.set(`${ID}:${key}`, layerOf(key)); now.push(key); }
    for (const key of [...flat]) if (!S.list.has(key)) { flat.delete(key); terrainEdits.layers.delete(`${ID}:${key}`); now.push(key); }
    if (now.length) redo(now);
  }

  // ---- the blocks
  const free = (key) => { const m = shown.get(key); if (m) { all.remove(m); m.geometry.dispose(); shown.delete(key); changed = true; } };
  function build(key, step) {
    const blocks = S.W.blocks(key), [x0, y0] = cornerOf(key);
    free(key); stale.delete(key);
    if (!blocks.length) return;
    let z0 = Infinity;
    for (const b of blocks) if (b.z < z0) z0 = b.z;
    const s = shapeOf(blocks, (x, y, z) => !!S.W.get(x, y, z), step, [x0, y0, z0]), g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(s.pos, 3)); g.setAttribute("normal", new BufferAttribute(s.nor, 3, true)); g.setAttribute("color", new BufferAttribute(s.col, 3, true)); g.setIndex(new BufferAttribute(s.idx, 1));
    g.computeBoundingSphere();
    const m = new Mesh(g, paint);
    m.position.copy(F.toLocal(x0 / 10, y0 / 10, z0 / 10)); m.userData = { step, faces: s.faces };
    all.add(m); shown.set(key, m); changed = true;
  }
  function dot(keys) {
    const now = keys.map((k) => `${k}:${S.list.get(k).join()}`).join(" ");
    if (now === dotKeys) return;
    dotKeys = now; changed = true;
    if (dots) { all.remove(dots); dots.geometry.dispose(); dots.material.dispose(); dots = null; }
    if (!keys.length) return;
    const g = new BufferGeometry(), at = keys.map((k) => { const b = boxOf(k), s = S.list.get(k); return F.toLocal((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, s[4] / 10 + 3); }), o = at[0];
    g.setAttribute("position", new BufferAttribute(Float32Array.from(at.flatMap((p) => [p.x - o.x, p.y - o.y, p.z - o.z])), 3));
    g.setAttribute("color", new BufferAttribute(Uint16Array.from(keys.flatMap((k) => S.list.get(k).slice(1, 4).map(light))), 3, true));
    dots = new Points(g, new PointsMaterial({ size: 9, sizeAttenuation: false, vertexColors: true, fog: false }));
    dots.position.copy(o); dots.frustumCulled = false;
    all.add(dots);
  }
  const offTick = eng.onTick((dt) => {
    wait -= dt;
    if (wait <= 0) {
      wait = 0.2;
      const c = F.toEN(eng.camera.position), far = [], jobs = [];
      for (const [key, s] of S.list) {
        const b = boxOf(key), d = Math.hypot(Math.max(b[0] - c.E, 0, c.E - b[2]), Math.max(b[1] - c.N, 0, c.N - b[3]), c.z - s[4] / 10), step = STEPS.find(([m]) => d <= m)?.[1];
        if (!step) { far.push(key); free(key); continue; }
        if (!S.W.has(key)) { S.want([key]); continue; }
        // a little room at the limits, so that it does not change to and fro
        const m = shown.get(key), was = m?.userData.step, stays = was && was !== step && !stale.has(key) && Math.abs(d - (STEPS.find(([, q]) => q === Math.min(was, step))[0])) < 8;
        if (!m || stale.has(key) || (was !== step && !stays)) jobs.push([d, key, step]);
      }
      for (const key of [...shown.keys()]) if (!S.list.has(key)) free(key);
      dot(far);
      jobs.sort((a, b) => a[0] - b[0]);
      if (jobs.length) { build(jobs[0][1], jobs[0][2]); if (jobs.length > 1) wait = 0; }
    }
    const was = changed; changed = false;
    return was;
  });
  const off = S.on((key, b) => {
    if (key) {
      const [cx, cy] = key.split("_").map(Number), [x0, y0] = cornerOf(key), x = b ? b.x - x0 : -1, y = b ? b.y - y0 : -1;
      stale.add(key);
      // the piece beside has a face more or less only when the block lies at its edge
      for (const [k, edge] of [[`${cx + 1}_${cy}`, x === SIDE - 1], [`${cx - 1}_${cy}`, x === 0], [`${cx}_${cy + 1}`, y === SIDE - 1], [`${cx}_${cy - 1}`, y === 0]]) if (shown.has(k) && (!b || edge)) stale.add(k);
    }
    level(); wait = 0; eng.markDirty();
  });
  S.ready.then(() => { level(); eng.markDirty(); });

  // ---- where it is aimed at
  const ghost = new Group(), box = new BoxGeometry(0.102, 0.102, 0.102), skin = new MeshBasicMaterial({ transparent: true, opacity: 0.55, depthTest: false }), edge = new LineBasicMaterial({ depthTest: false, transparent: true });
  const lines = new LineSegments(new EdgesGeometry(box), edge), body = new Mesh(box, skin);
  ghost.add(body, lines); ghost.visible = false; body.renderOrder = 50; lines.renderOrder = 51;
  eng.world.add(ghost);

  function ray(px, py) {
    const r = eng.canvas.getBoundingClientRect(), rc = new Raycaster();
    rc.setFromCamera(new Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1), eng.camera);
    // the scene's heights may be exaggerated: the ray is taken in true metres
    const o = F.toEN(rc.ray.origin), q = rc.ray.direction, k = Math.hypot(q.x, q.z, q.y / F.exag), d = [q.x / k, -q.z / k, q.y / F.exag / k];
    return { o, d };
  }

  return {
    ray,
    pick(px, py) {
      const { o, d } = ray(px, py);
      const g = pickGround(eng, view.heightAt, px, py), far = g ? Math.hypot(g.E - o.E, g.N - o.N, g.z - o.z) : Infinity;
      const b = hit((x, y, z) => !!S.W.get(x, y, z), [o.E, o.N, o.z], d, Math.min(REACH, far + 0.3));
      if (b) return { ...b, block: S.W.get(b.x, b.y, b.z) };
      if (!g) return null;
      const [x, y] = cellOf(g.E, g.N);
      return { x, y, ground: true, at: g, far };
    },
    aim(a) {
      ghost.visible = !!a;
      if (a) {
        ghost.position.copy(F.toLocal((a.x + 0.5) / 10, (a.y + 0.5) / 10, (a.z + 0.5) / 10));
        body.visible = !!a.colour; if (a.colour) skin.color = new Color(a.colour); edge.color = new Color(a.colour ? "#ffffff" : "#ff5a4a");
      }
      eng.markDirty();
    },
    // where the middle of a block is on the screen, px of the window
    onScreen({ x, y, z }) { const r = eng.canvas.getBoundingClientRect(), p = F.toWorld((x + 0.5) / 10, (y + 0.5) / 10, (z + 0.5) / 10).project(eng.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; },
    get stats() { return { pieces: shown.size, steps: [...shown.values()].map((m) => m.userData.step), faces: [...shown.values()].reduce((s, m) => s + m.userData.faces, 0), dots: dots ? dots.geometry.attributes.position.count : 0, ghost: ghost.visible ? ghost.position.toArray() : null }; },
    stop() {
      dead = true; clearTimeout(again); off(); offTick?.();
      for (const k of flat) terrainEdits.layers.delete(`${ID}:${k}`);
      redo([...flat]); flat.clear();
      for (const k of [...shown.keys()]) free(k);
      dot([]); eng.world.remove(all, ghost);
      for (const x of [paint, box, skin, edge, lines.geometry]) x.dispose();
      eng.markDirty();
    },
  };
}
