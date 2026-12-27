// 🧱 Napolni jez (Teren in voda 1.3.0; user 23. 12. 2026: "kako bi lahko bolj napolnil jez? 4 km je veliko premalo"):
// a click behind a wall fills the lake at once up to the lowest place of its rim; the level is then moved with a slider
// or played from empty. The area grows by itself (4 → 10 → 20 → 40 km) until a larger one
// changes nothing any more; then the lake is counted once more on a finer grid just around it (1.5.0: a small lake had 16 m squares).
//
// Contract: const J = createJez({view, eng, run, heights, material, onChange})
//   await J.fill({E, N}, size) -> J.state()   size: "auto" | metres (JEZ_SIZES)     J.level(share 0…1)
//   J.play(on)   J.refill() (the ground changed: the same place again, the same share)   J.clear()
//   J.state() -> null | {busy, late (the heights did not come: nothing is judged from what the view happens to have; refill() asks again), none, size, cell, share, level, top, bottom, volume, area, depth, cut, outside, playing, ms}
//   J.hold(m | null)   a level above sea level kept through a new count instead of the share (🌊 Gladina); null = up to the rim
//   J.depthAt(E, N) -> m of water there (0: none)     state also has low, rim {E, N}: the deepest place, the lowest place of the rim; way, wall (lake.js); whole: m² when it is full
//   J.tick(dt) -> true while it plays      J.src, J.grid (the click, the grid of the lake)

import { Mesh } from "/terrain3d/three.js";
import { sheetGeometry } from "../watermat.js";
import { curve } from "./lake.js";

export const JEZ_SIZES = [4000, 10000, 20000, 40000];
const CELLS = 1250;                       // cells across: 4 km at 4 m, 10 km at 8 m, 20 km at 16 m, 40 km at 32 m
const PLAY_S = 12;                        // s: a filling played from empty to the chosen level
const PAINT_MS = 60;
const SAME_M = 0.5;                       // m: a level this close is the same lake (a coarser grid differs a little more)

export function createJez({ view, eng, run, heights, material, onChange }) {
  let cur = null, src = null, want = "auto", share = 1, busy = 0, asked = 0, played = null, painted = 0, progress = 0, held = null;
  const drop = () => { if (cur?.mesh) { eng.world.remove(cur.mesh); cur.mesh.geometry.dispose(); } cur = null; played = null; eng.markDirty(); };

  async function count(c, side) {
    const cell = Math.max(1, 2 ** Math.ceil(Math.log2(side / CELLS))), n = Math.round(side / cell) + 1;
    const E0 = Math.round((c.E - side / 2) / cell) * cell, N0 = Math.round((c.N - side / 2) / cell) * cell;
    if (!(await heights.need([E0, N0, E0 + side, N0 + side], cell, { onProgress: (p) => { progress = p; onChange(); } }))) return { late: true };
    const g = heights.read({ E0, N0, cell, nx: n, ny: n, z: new Float32Array(n * n) });
    const raised = new Uint8Array(n * n);
    for (const k of g.tops.keys()) raised[k] = 1;
    const { lake } = await run.ask({ type: "lake", grid: { nx: n, ny: n, cell, z: g.z, raised }, si: (src.E - E0) / cell, sj: (src.N - N0) / cell });
    return { g, lake, side };
  }

  async function fill(p, size = "auto") {
    const mine = ++asked, t0 = performance.now();
    src = { E: p.E, N: p.N }; want = size;
    busy++; progress = 0; onChange();
    try {
      // an area that ends in the rising valley lets the water out there, so the lake is only sure when the next larger
      // area gives the same level; then the smaller one (the finer grid) is shown
      let c = src, got = null;
      for (const side of size === "auto" ? JEZ_SIZES : JEZ_SIZES.filter((s) => s >= size).slice(0, 2)) {
        const next = await count(c, side);
        if (mine !== asked) return state();
        if (next.late) {
          if (got?.lake) break;
          drop(); cur = next;
          return state();                              // (finally: no longer busy, painted)
        }
        if (got?.lake && (!next.lake || (!got.lake.cut && next.lake.top < got.lake.top + SAME_M + 0.05 * next.g.cell))) break;
        if (got?.lake && size !== "auto") { got.lake.cut = true; break; }      // the chosen area is too small: said, not changed
        got = next;
        if (!got.lake) continue;                       // the wall may stand further down the valley
        // the next area lies around the lake found so far: it reaches on up the valley
        const { g, lake } = got;
        let i0 = g.nx, i1 = 0, j0 = g.ny, j1 = 0;
        for (const k of lake.cells) { const i = k % g.nx, j = (k / g.nx) | 0; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
        c = { E: g.E0 + ((i0 + i1) / 2) * g.cell, N: g.N0 + ((j0 + j1) / 2) * g.cell };
        got.around = { c, side: Math.max(400, 1.5 * Math.max(i1 - i0, j1 - j0) * g.cell) };
      }
      const { lake, around } = got;
      if (size === "auto" && lake && !lake.cut && around.side < got.side / 1.9) {
        const fine = await count(around.c, around.side);
        if (mine !== asked) return state();
        if (fine.lake && !fine.lake.cut && Math.abs(fine.lake.top - lake.top) < 1 + got.g.cell / 2) got = fine;
      }
      drop();
      cur = { ...got, ms: Math.round(performance.now() - t0) };
      if (cur.lake) show();
    } finally { busy--; onChange(); }
    return state();
  }

  function show() {
    const { g, lake } = cur, n = g.nx * g.ny, mask = new Uint8Array(n), lvl = new Float32Array(n), conn = new Float32Array(n).fill(Infinity);
    lake.cells.forEach((k, i) => { mask[k] = 1; lvl[k] = lake.top; conn[k] = lake.conn[i]; });
    cur.curve = curve(lake, g.z, g.cell);
    const f = eng.frame, { geometry, node } = sheetGeometry(g, lvl, mask, (E, N, z) => f.toLocal(E, N, z));
    cur.z = new Float32Array(node.length); cur.conn = new Float32Array(node.length);
    node.forEach((k, v) => { cur.z[v] = g.z[k] === g.z[k] ? g.z[k] : lake.top + 1; cur.conn[v] = mask[k] ? conn[k] : -Infinity; });
    cur.mesh = new Mesh(geometry, material);
    cur.mesh.renderOrder = 5; cur.mesh.frustumCulled = false; cur.mesh.name = "Jez";
    eng.world.add(cur.mesh);
    cur.at = conn;
    if (held !== null) share = shareOf(held);
    setLevel(levelOf(share));
  }
  const shareOf = (m) => Math.max(0, Math.min(1, (m - cur.lake.bottom) / Math.max(0.01, cur.lake.top - cur.lake.bottom)));
  const place = (k) => ({ E: cur.g.E0 + (k % cur.g.nx) * cur.g.cell, N: cur.g.N0 + ((k / cur.g.nx) | 0) * cur.g.cell });
  const levelOf = (s) => cur.lake.bottom + s * (cur.lake.top - cur.lake.bottom);
  // the whole sheet moves up and down; a node's depth is signed and the shader cuts the shore where it crosses 0
  function setLevel(L) {
    cur.level = L;
    const a = cur.mesh.geometry.attributes.aWater, w = a.array, { z, conn } = cur;
    for (let v = 0; v < z.length; v++) {
      const d = L - z[v];
      w[v * 3] = conn[v] === -Infinity ? Math.min(-0.02, d) : (d > 0 && conn[v] >= L ? -1 : d);
    }
    a.needsUpdate = true;
    cur.mesh.position.y = L - cur.lake.top;
    cur.mesh.visible = L > cur.lake.bottom;
    eng.markDirty();
  }

  function state() {
    if (!cur) return busy ? { busy: true, progress } : null;
    if (cur.late) return { busy: !!busy, progress, late: true };
    const base = { busy: !!busy, progress, size: cur.side, cell: cur.g.cell, ms: cur.ms, share };
    if (!cur.lake) return { ...base, none: true };
    const { top, bottom, cut, outside } = cur.lake, L = cur.level;
    return { ...base, level: L, top, bottom, depth: Math.max(0, L - bottom), volume: cur.curve.volume(L), area: cur.curve.area(L), cut, outside, playing: !!played, low: place(cur.lake.low), rim: place(cur.lake.rim), way: cur.lake.way, wall: cur.lake.wall, whole: cur.lake.cells.length * cur.g.cell ** 2 };
  }
  return {
    fill, state, clear() { asked++; src = null; drop(); onChange(); },
    refill() { return src ? fill(src, want) : Promise.resolve(null); },
    get src() { return src; },
    get grid() { return cur?.g || null; },
    level(s) { share = Math.max(0, Math.min(1, s)); played = null; if (cur?.lake) setLevel(levelOf(share)); onChange(); },
    hold(m) { held = m; share = m === null ? 1 : cur?.lake ? shareOf(m) : share; played = null; if (cur?.lake) setLevel(levelOf(share)); onChange(); },
    depthAt(E, N) {
      if (!cur?.lake) return 0;
      const { g, at, level: L } = cur, i = Math.round((E - g.E0) / g.cell), j = Math.round((N - g.N0) / g.cell), k = j * g.nx + i;
      return i >= 0 && j >= 0 && i < g.nx && j < g.ny && at[k] < L ? Math.max(0, L - g.z[k]) : 0;
    },
    play(on = true) { played = on && cur?.lake ? { t: 0, volume: cur.curve.volume(levelOf(share)) } : null; if (!on && cur?.lake) setLevel(levelOf(share)); eng.markDirty(); onChange(); },
    tick(dt) {
      if (!played) return false;
      played.t += dt;
      const now = performance.now(), part = Math.min(1, played.t / PLAY_S);
      if (part >= 1) { played = null; setLevel(levelOf(share)); onChange(); return false; }
      // a steady river: the volume grows evenly, so the level rises fast in the narrow bottom and slowly at the top
      if (now - painted > PAINT_MS) { painted = now; setLevel(cur.curve.level(part * played.volume)); onChange(); }
      return true;
    },
  };
}
