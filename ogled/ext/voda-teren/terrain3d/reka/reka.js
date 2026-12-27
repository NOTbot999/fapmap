// The tool »Reka« in Slovenija 3D (mod reka; user 21. 12. 2026: "simulate river flow and the rise of water as it hits
// the barrier and tries to find a new exit … simple form with lines, and heavy with blue water, the user chooses for
// his PC"). FOR LEARNING AND SHOWING ONLY, NOT FOR FLOOD PLANNING: the lidar shows a river's surface, not its bed, and
// the terrain far from the camera is coarse.
//
// The 🏞 rail button (or the tab »🏞 Reka« of »Urejevalnik 3D«) opens the panel:
//   how heavy:  〰 Črte (light: lines and still lakes, any PC) · 💧 Voda (medium grid) · 🌊 Voda+ (fine grid, a strong PC)
//   🧱 Napolni jez (1.3.0): a click behind a wall fills its lake at once (jez.js, lake.js), up to 40 km.
//   the area (1, 2 or 4 km), the flow (m³/s), then 🎯 a click on the river: the place the water comes from.
//   Črte: the way of the water out of the area, every dip on it filled to its rim (sim.js drainage); after a change of
//   the terrain (a barrier of Urejevalnik 3D, a crater of Udar) it is counted again and the old way stays grey.
//   Voda: blue water runs from the source in time (▶ / ⏸, ×1 … ×100 000); behind a barrier it rises until it spills over
//   the lowest place and runs on. A change of the terrain while it runs is taken in (the water stays).
//
// Contract: const R = createReka(host); R.open(into = null); R.close(); R.toggle()
//   The flowing water is counted in a worker (run.js), on heights of its own (heights.js).
//   test mode (host.test): globalThis.__reka = R with R.source({E, N}) -> Promise<state>, R.mode("lines"|"mid"|"heavy"),
//   R.run(on), R.simulate(seconds) -> Promise<state> (runs that much at once), R.clear(), R.state(), R.jez (jez.js)

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { terrainEdits } from "/terrain3d/tiles.js";
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Line, LineBasicMaterial, Mesh,
  MeshBasicMaterial } from "/terrain3d/three.js";
import { wgs84ToD96 } from "/shared/coords.js";
import { WET, closeUnknown, downstreamArea, drainage, lakesOn, tracePath } from "./sim.js";
import { createRunner } from "./run.js";
import { createHeights } from "./heights.js";
import { JEZ_SIZES, createJez } from "./jez.js";
import { flowFor, nearestWay, parseArso } from "./flows.js";
import { addWaterAttr, createWaterMaterial, sheetGeometry } from "../watermat.js";
import { createStore } from "../store.js";
import { helpButton, more } from "../fold.js";

const PREF = "fapmap.reka.prefs";
const load = () => { try { return JSON.parse(localStorage.getItem(PREF) || "null") || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem(PREF, JSON.stringify(v)); } catch { /* private mode */ } };
export const MODES = { lines: { side: 0 }, jez: { side: 0 }, mid: { side: 160 }, heavy: { side: 320 } };   // cells across (water)
const LINE_CELLS = 500;            // the lines' grid: at most 500 × 500 cells, never finer than 2 m
const SIZES = [1000, 2000, 4000];
const FLOWS = (m) => m === "mid" || m === "heavy";   // the ways with water that flows in time
const SPEEDS = [1, 10, 60, 300];   // quick buttons; any speed 1 … MAX_SPEED by the slider or the number (user 21. 12.)
const MAX_SPEED = 100000;
const okSpeed = (v) => Number.isFinite(v) && v >= 1 && v <= MAX_SPEED;
const toSlider = (v) => Math.round(1000 * Math.log10(v) / Math.log10(MAX_SPEED));   // 0 … 1000, logarithmic
// slider 0 … 1000 → speed, rounded to 2 significant digits (1, 2 … 9, 10, 11 … 99, 100, 110 …)
const fromSlider = (x) => { const v = 10 ** (x / 1000 * Math.log10(MAX_SPEED)); return v < 10 ? Math.round(v) : Math.round(v / 10 ** Math.floor(Math.log10(v) - 1)) * 10 ** Math.floor(Math.log10(v) - 1); };
const LIFT = 3;                    // m: the lines above the ground
const MAX_AREAS = 4;               // water: the first area and up to 3 more down the valley
const SNAP_M = 150;                // a click this close to an OSM waterway is on it
const ARSO = "https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml";   // the current flows (Vir: ARSO), every 30 min
const QFROM = ["now", "mean", "own"];
const FIRST = { mode: "lines", size: 2000, Q: 20, speed: 60, lines: true, chain: true, qFrom: "now", jezSize: "auto" };   // a new user
const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString("sl-SI");
// what the model counted: about two digits, depths to 0.1 m (as in Poplavni scenarij); more would only look exact
const near = (v) => { const x = Number((+v || 0).toPrecision(2)); return fmt(x, x > 0 && x < 10 ? (x < 1 ? 2 : 1) : 0); };
const ha = (m2) => (m2 > 0 && m2 < 100 ? "pod 0,01" : near(m2 / 10000));
const deep = (d) => (d < 0.1 ? "pod 0,1 m" : `${fmt(d, 1)} m`);
const km = (m) => (m >= 1000 ? `${fmt(m / 1000, 1)} km` : `${fmt(m)} m`);
const clock = (s) => { s = Math.floor(s); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return `${hh}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`; };

export function createReka(host) {
  const { view } = host;
  const eng = view.eng;
  const T = (k, v) => host.t(`reka.${k}`, v);
  const p0 = load();
  const st = { mode: MODES[p0.mode] ? p0.mode : FIRST.mode, size: SIZES.includes(p0.size) ? p0.size : FIRST.size,
    Q: Number.isFinite(p0.Q) ? p0.Q : FIRST.Q, speed: okSpeed(p0.speed) ? p0.speed : FIRST.speed, lines: p0.lines !== false,
    picking: false, running: false, src: null, lagging: false, chain: p0.chain !== false,
    jezSize: FIRST.jezSize, loading: 0,
    qFrom: QFROM.includes(p0.qFrom) ? p0.qFrom : FIRST.qFrom, river: null, looking: false, unasked: false };
  // the choices: in the user folder (store.js; Reka 1.0.0's localStorage copy taken over once)
  const S = createStore({ api: host.api, sandbox: !!host.test, signal: host.signal });
  const all = (x) => ({ mode: x.mode, size: x.size, Q: x.Q, speed: x.speed, lines: x.lines, chain: x.chain, qFrom: x.qFrom, jezSize: x.jezSize });
  const save = () => { const v = all(st);
    keep(v); S.putSoon("reka-prefs", v); };
  S.get("reka-prefs", { old: PREF }).then((p) => {
    if (!p || typeof p !== "object") return;
    if (MODES[p.mode]) st.mode = p.mode;
    if (SIZES.includes(p.size)) st.size = p.size;
    if (Number.isFinite(p.Q) && p.Q > 0) st.Q = p.Q;
    if (okSpeed(p.speed)) st.speed = p.speed;
    st.lines = p.lines !== false; st.chain = p.chain !== false;
    if (QFROM.includes(p.qFrom)) st.qFrom = p.qFrom;
    if (JEZ_SIZES.includes(p.jezSize)) st.jezSize = p.jezSize;
    paint();
  });
  let root = null, els = {};
  let lines = null;                  // {grid, dr, path, lakes, exitAt, objs: [three objects], old: Line|null}
  let water = null;                  // {areas: [{grid, sim, mesh, box, parent, child}], side, cell, drawn}
  let riverObj = null;               // the chosen river's way, drawn light blue
  let raf = 0;
  const run = createRunner(), heights = createHeights(view, host.bus);
  let nextId = 1;
  const tell = (m) => run.ask(m).catch((err) => console.error("voda-teren: reka", err));

  if (!document.querySelector("link[data-reka]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/voda-teren/terrain3d/reka/reka.css", dataset: { reka: "1" } }));
  }
  const f = () => eng.frame;
  const local = (E, N, z) => f().toLocal(E, N, z);

  // ------------------------------------------------------------------ three objects
  const pathMat = new LineBasicMaterial({ color: new Color(0x3ec5ff), transparent: true, opacity: 0.98, depthTest: false });
  const oldMat = new LineBasicMaterial({ color: new Color(0x9aa3ad), transparent: true, opacity: 0.8, depthTest: false });
  const wmat = createWaterMaterial(eng);           // the water's look (watermat.js), also of the lines' lakes
  const riverMat = new LineBasicMaterial({ color: new Color(0x8fe3ff), transparent: true, opacity: 0.9, depthTest: false });
  const boxMat = new LineBasicMaterial({ color: new Color(0xfff27a), transparent: true, opacity: 0.6, depthTest: false });
  const add = (o, order = 6) => { o.renderOrder = order; o.frustumCulled = false; eng.world.add(o); return o; };
  const drop = (o) => { if (!o) return; eng.world.remove(o); o.geometry?.dispose(); };

  function lineOf(points, mat) {
    return new Line(new BufferGeometry().setFromPoints(points.map((p) => local(p.E, p.N, p.z + LIFT))), mat);
  }
  function boxLine(g) {
    const s = (g.nx - 1) * g.cell, pts = [];
    const edge = (e0, n0, e1, n1) => { for (let t = 0; t <= 40; t++) { const E = e0 + ((e1 - e0) * t) / 40, N = n0 + ((n1 - n0) * t) / 40; pts.push({ E, N, z: view.heightAt(E, N) ?? 0 }); } };
    edge(g.E0, g.N0, g.E0 + s, g.N0); edge(g.E0 + s, g.N0, g.E0 + s, g.N0 + s); edge(g.E0 + s, g.N0 + s, g.E0, g.N0 + s); edge(g.E0, g.N0 + s, g.E0, g.N0);
    return lineOf(pts, boxMat);
  }
  function lakeMesh(g, dr, lakes) {
    if (!lakes.length) return null;
    const mask = new Uint8Array(g.z.length);
    for (const l of lakes) for (const k of l) mask[k] = 1;
    return new Mesh(sheetGeometry(g, dr.lvl, mask, local, { lift: 0.1 }).geometry, wmat.material);
  }

  // ------------------------------------------------------------------ 〰 lines
  const lineCell = () => Math.max(2, st.size / LINE_CELLS);
  function gridAt(E0, N0, side, cell) {
    const n = Math.max(3, Math.round(side / cell) + 1);
    return readGround({ E0, N0, cell, nx: n, ny: n, z: new Float32Array(n * n) });
  }
  const readGround = (g) => closeUnknown(heights.read(g));
  // the heights around the source come first (from the user's disk: a moment)
  async function groundFor(p) {
    const s = st.size / 2;
    st.loading++; paint();
    try { await heights.need([p.E - s, p.N - s, p.E + s, p.N + s], lineCell(), { waitMs: 8000 }); } finally { st.loading--; paint(); }
  }
  function countLines(keepOld) {
    if (!st.src) return;
    const side = st.size, cell = lineCell();
    const t0 = performance.now();
    let g = lines?.grid;
    if (!g || !keepOld) g = gridAt(st.src.E - side / 2, st.src.N - side / 2, side, cell);
    else readGround(g);
    const dr = drainage(g);
    const si = (st.src.E - g.E0) / g.cell, sj = (st.src.N - g.N0) / g.cell;
    const path = tracePath(g, dr, si, sj);
    const lakes = lakesOn(g, dr, path.cells);
    const pts = path.cells.map((k) => ({ E: g.E0 + (k % g.nx) * g.cell, N: g.N0 + ((k / g.nx) | 0) * g.cell, z: dr.lvl[k] }));
    const oldPts = keepOld && lines ? lines.pts : null;
    clearLines();
    const objs = [];
    if (oldPts && oldPts.length > 1 && changedWay(oldPts, pts)) objs.push(add(lineOf(oldPts, oldMat), 7));
    if (st.lines || st.mode === "lines") {
      if (pts.length > 1) objs.push(add(lineOf(pts, pathMat), 8));
      if (st.mode === "lines") { const m = lakeMesh(g, dr, lakes); if (m) objs.push(add(m, 5)); }
    }
    objs.push(add(boxLine(g), 4));
    const lakeCells = lakes.reduce((a, l) => a + l.length, 0);
    let vol = 0;
    for (const l of lakes) for (const k of l) vol += (dr.lvl[k] - g.z[k]) * g.cell * g.cell;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].E - pts[i - 1].E, pts[i].N - pts[i - 1].N);
    lines = { grid: g, dr, pts, objs, ms: Math.round(performance.now() - t0), len, exit: path.exit, lakes: lakes.length,
      lakeArea: lakeCells * g.cell * g.cell, lakeVol: vol, drop: pts.length ? pts[0].z - pts[pts.length - 1].z : 0, moved: !!(oldPts && changedWay(oldPts, pts)) };
    eng.markDirty();
  }
  // is the new way really other than the old one (a point of it more than 3 cells from the old way)?
  function changedWay(a, b) {
    const tol = 3 * (lines?.grid.cell || 4);
    const near = (p, list) => list.some((q) => Math.abs(q.E - p.E) <= tol && Math.abs(q.N - p.N) <= tol);
    const step = Math.max(1, Math.floor(b.length / 200));
    for (let i = 0; i < b.length; i += step) if (!near(b[i], a)) return true;
    return false;
  }
  function clearLines() { if (lines) for (const o of lines.objs) drop(o); if (lines) lines.objs = []; }

  // ------------------------------------------------------------------ 💧 water, down the valley
  // (Teren in voda 1.0.0, user 21. 12.: "ko zagradim, da gladina naraste in se nato razlije prek najnižje točke naprej v
  // naslednjo"): an area is a square grid of shallow water; when water leaves it over its edge, the next area of the
  // same size opens there, reaching downstream, and gets that outflow as its source – a chain of up to MAX_AREAS areas
  // down the valley. Every area keeps running (a barrier in the first one still fills and spills into the next).
  // the waves move while the water runs or the panel is open (else the view draws only when something changes)
  eng.onTick?.((dt) => {
    if (water?.unseen) paintWater();                 // the 3D view is back: what the water did meanwhile, once
    const playing = jez.tick(dt);
    return playing || (water && (st.running || root)) || (lines?.objs.length && root) || (jez.src && root) ? wmat.tick(dt) : false;
  });
  function newArea(E0, N0, side, cell, src, Q, parent, walls = []) {
    const g = gridAt(E0, N0, side, cell), n = g.nx * g.ny, at = [(src.E - g.E0) / cell, (src.N - g.N0) / cell];
    // the page's picture of the simulation (run.js counts it): the depths and speeds of the last answer
    const sim = { d: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), time: 0, volume: 0, outQ: 0, Q, maxDepth: 0, wet: 0,
      exitK: -1, exitQ: 0, src: at, velocity: (k) => [sim.vx[k], sim.vy[k]] };
    const a = { id: nextId++, grid: g, sim, parent, child: null, mesh: null, box: add(boxLine(g), 4) };
    tell({ type: "add", id: a.id, parent: parent?.id ?? null, grid: { nx: g.nx, ny: g.ny, cell, z: g.z }, Q, src: at, walls });
    buildMesh(a);
    const s = (g.nx - 1) * cell;                     // an area down the valley may lie where no heights are loaded yet
    heights.need([g.E0, g.N0, g.E0 + s, g.N0 + s], cell).then(() => { if (water?.areas.includes(a)) groundAgain(a); });
    return a;
  }
  function groundAgain(a) {
    readGround(a.grid);
    tell({ type: "ground", id: a.id, z: a.grid.z });
    paintArea(a); eng.markDirty();
  }
  function startWater() {
    stopWater();
    if (!st.src) return;
    const side = st.size, n = MODES[st.mode].side, cell = side / n;
    // the first area leans downstream: a third of the area on along the river (an OSM waterway is drawn in the way it
    // flows), else along the way of the lines (on a flat river surface of the lidar that can wander upstream)
    let cE = st.src.E, cN = st.src.N;
    let way = lines?.pts || [];
    const rp = st.river?.pts;
    if (rp?.length > 1) {
      let at = 0;
      rp.forEach((q, i) => { if (Math.hypot(q[0] - st.src.E, q[1] - st.src.N) < Math.hypot(rp[at][0] - st.src.E, rp[at][1] - st.src.N)) at = i; });
      way = rp.slice(at).map(([E, N]) => ({ E, N }));
    }
    const far = way.find((p) => Math.hypot(p.E - st.src.E, p.N - st.src.N) > side / 3) || way[way.length - 1];
    // the edges upstream are closed: a lake behind a barrier fills back up the valley, it does not drain out over the
    // edge the river comes from (and the chain of areas only goes down the valley)
    let walls = [];
    if (far && Math.hypot(far.E - st.src.E, far.N - st.src.N) > 50) {
      const L = Math.hypot(far.E - st.src.E, far.N - st.src.N), uE = (far.E - st.src.E) / L, uN = (far.N - st.src.N) / L;
      cE += uE * side / 4; cN += uN * side / 4;
      walls = [uE > 0.38 ? "W" : uE < -0.38 ? "E" : null, uN > 0.38 ? "S" : uN < -0.38 ? "N" : null].filter(Boolean);
    }
    water = { areas: [], drawn: 0, side, cell };
    water.areas.push(newArea(cE - side / 2, cN - side / 2, side, cell, st.src, st.Q, null, walls));
    st.running = true;
    loop();
  }
  function buildMesh(a) {
    const g = a.grid, nv = g.nx * g.ny;
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(nv * 3), 3));
    addWaterAttr(geo, nv);
    geo.setIndex(new BufferAttribute(new Uint32Array((g.nx - 1) * (g.ny - 1) * 6), 1));
    a.mesh = add(new Mesh(geo, wmat.material), 5);
    paintArea(a);
  }
  // the water surface: the squares with a wet corner; a dry corner next to wet ones lies at their level with depth 0,
  // so the terrain cuts the shore where the land rises (a smooth edge, no grid squares) – watermat.js
  function paintArea(a) {
    const g = a.grid, { nx, ny, cell, z, tops } = g, d = a.sim.d;
    const o = local(g.E0, g.N0, 0);
    const geo = a.mesh.geometry, pos = geo.attributes.position.array, aw = geo.attributes.aWater.array;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, w = d[k], v = k * 3;
      pos[v] = o.x + i * cell; pos[v + 2] = o.z - j * cell;
      // shown smoothed over the 3 × 3 cells around: in shallow water over rough ground wet and nearly dry
      // cells lie side by side, and the sheet, its colour and its see-through should not show that as a checker
      let hs = 0, hc = 0, ds = 0, hm = Infinity;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const q = jj * nx + ii;
        ds += d[q];
        if (d[q] > WET) { const s = z[q] + d[q]; hs += s; hc++; if (s < hm) hm = s; }
      }
      if (hc) {
        const [ue, un] = w > WET ? a.sim.velocity(k) : [0, 0];
        // a dry node lies as low as the lowest water beside it, never on its own ground: the sheet stays level to the
        // shore and the terrain cuts it (until 1.3.0 it climbed the bank or the wall, user 23. 12.: "voda je narisana
        // uphill"); its depth is below 0 by how high its ground is over the water (watermat.js cuts where it crosses 0)
        if (w > WET) { pos[v + 1] = Math.max(z[k] + WET, hs / hc) + 0.05; aw[v] = Math.max(ds / 9, WET); }
        else {
          pos[v + 1] = hm + 0.05; aw[v] = Math.min(-0.02, hm - z[k]);
          const top = tops?.get(k);                 // a wall: the sheet ends on its top line, not behind it
          if (top) { pos[v] = o.x + top[0] - g.E0; pos[v + 2] = o.z - (top[1] - g.N0); }
        }
        aw[v + 1] = ue; aw[v + 2] = un;
      } else {
        pos[v + 1] = z[k] - 0.5; aw[v] = -1; aw[v + 1] = 0; aw[v + 2] = 0;
      }
    }
    const idx = geo.index.array;
    let p = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const q = j * nx + i, b = q + 1, c = q + nx, e = c + 1;
      if (d[q] > WET || d[b] > WET || d[c] > WET || d[e] > WET) {
        idx[p] = q; idx[p + 1] = b; idx[p + 2] = c; idx[p + 3] = b; idx[p + 4] = e; idx[p + 5] = c; p += 6;   // counter-clockwise from above: the face looks up (lit)
      }
    }
    geo.setDrawRange(0, p);
    geo.index.needsUpdate = true;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aWater.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  function paintWater() { if (!water) return; water.unseen = false; for (const a of water.areas) paintArea(a); eng.markDirty(); }
  // run every area `seconds` on (run.js, in the worker); open the next area where water leaves one
  // -> the slowest area's simulated seconds: the speed really reached
  async function advanceAll(seconds, budgetMs, picture = true) {
    const w = water, { got, areas } = await run.ask({ type: "advance", seconds, budgetMs, picture });
    if (water !== w) return 0;                       // stopped or started again meanwhile
    for (const s of areas) { const a = w.areas.find((x) => x.id === s.id); if (a) Object.assign(a.sim, s); }
    // the exit moved (a new barrier, another saddle): the next area takes the water where it now leaves, or, when that
    // is outside it, it and the areas after it are dropped and open again at the new exit
    for (const a of [...water.areas]) {
      if (!a.child || a.sim.exitK < 0 || !water.areas.includes(a.child)) continue;
      const g = a.grid, k = a.sim.exitK, E = g.E0 + (k % g.nx) * g.cell, N = g.N0 + ((k / g.nx) | 0) * g.cell;
      const c = a.child, cg = c.grid, i = (E - cg.E0) / cg.cell, j = (N - cg.N0) / cg.cell;
      if (i > 1 && j > 1 && i < cg.nx - 2 && j < cg.ny - 2) {
        if (Math.hypot(i - c.sim.src[0], j - c.sim.src[1]) > 2) { c.sim.src = [i, j]; tell({ type: "source", id: c.id, src: [i, j] }); }
      } else dropChain(c);
    }
    if (st.chain) {
      for (const a of [...water.areas]) {
        if (a.child || water.areas.length >= MAX_AREAS || a.sim.exitK < 0 || a.sim.time < 60) continue;
        if (a.sim.outQ < Math.max(0.05, 0.1 * (a.sim.Q || 0))) continue;
        const nxt = downstreamArea(a.grid, a.sim.exitK);
        a.child = newArea(nxt.E0, nxt.N0, water.side, water.cell, nxt.src, a.sim.outQ, a, nxt.walls);
        water.areas.push(a.child);
      }
    }
    return got;
  }
  let turn = 0;                                      // only the newest loop runs
  function loop() {
    const mine = ++turn;
    cancelAnimationFrame(raf);
    let last = performance.now(), simSum = 0, realSum = 0;
    st.actual = null;
    const tick = async () => {
      if (!water || !st.running || mine !== turn) return;
      const now = performance.now(), real = Math.min(0.15, (now - last) / 1000), ask = real * st.speed, draw = now - water.drawn > 120;
      last = now;
      let got = 0;
      try { got = await advanceAll(ask, run.budget, draw); } catch (err) { console.error("voda-teren: reka", err); st.running = false; paint(); return; }
      if (!water || !st.running || mine !== turn) return;
      st.lagging = got < ask * 0.8;
      // the speed really reached, over about a second (a high chosen speed is often more than the PC can run)
      simSum += got; realSum += real;
      if (realSum >= 1) { st.actual = simSum / realSum; simSum = 0; realSum = 0; }
      // another view in front: the water runs on, only its picture waits (the first frame shown again draws it, above)
      if (draw) { if (eng.canvas.getClientRects().length) paintWater(); else water.unseen = true; water.drawn = now; paintStats(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function dropChain(a) {
    if (a.child) dropChain(a.child);
    if (a.parent) a.parent.child = null;
    drop(a.mesh); drop(a.box);
    tell({ type: "drop", id: a.id });
    water.areas = water.areas.filter((x) => x !== a);
  }
  function stopWater() {
    cancelAnimationFrame(raf);
    st.running = false;
    if (water) { for (const a of water.areas) { drop(a.mesh); drop(a.box); } tell({ type: "clear" }); }
    water = null;
    eng.markDirty();
  }
  // all the areas together, for the panel and the tests
  function waterSum() {
    const A = water.areas, cell2 = water.cell ** 2;
    return { time: A[0].sim.time, volume: A.reduce((s, a) => s + a.sim.volume, 0), wet: A.reduce((s, a) => s + a.sim.wet, 0),
      area: A.reduce((s, a) => s + a.sim.wet * cell2, 0), maxDepth: Math.max(...A.map((a) => a.sim.maxDepth)),
      outQ: A.filter((a) => !a.child).reduce((s, a) => s + a.sim.outQ, 0), Q: A[0].sim.Q, areas: A.length };
  }

  // ------------------------------------------------------------------ the terrain changed (a barrier, a crater)
  let again = 0, pending = new Set();
  const inside = (g, bbox) => { const s = (g.nx - 1) * g.cell; return !(bbox[2] < g.E0 || bbox[0] > g.E0 + s || bbox[3] < g.N0 || bbox[1] > g.N0 + s); };
  let jezAgain = 0;
  const listener = { _reedit(bbox) {
    if (jez.src && (!jez.grid || inside(jez.grid, bbox))) {
      clearTimeout(jezAgain); jezAgain = setTimeout(() => jez.refill(), 700);
    }
    const hit = (water?.areas || []).filter((a) => inside(a.grid, bbox));
    if (!hit.length && !(lines && inside(lines.grid, bbox))) return;
    for (const a of hit) pending.add(a);                // every area hit during the wait is read again
    clearTimeout(again);
    again = setTimeout(() => {
      const areas = [...pending].filter((a) => water?.areas.includes(a));
      pending = new Set();
      for (const a of areas) groundAgain(a);
      if (lines) countLines(true);
      eng.markDirty();
      paintStats();
    }, 700);
  } };
  terrainEdits.stores.add(listener);

  // ------------------------------------------------------------------ the river at the click: name and flow (flows.js)
  let stationList = null, arsoNow = null, arsoAt = 0;
  async function stations() {
    if (stationList) return stationList;
    try {
      const r = await fetch("/ext/voda-teren/terrain3d/reka/flows.json");
      const doc = r.ok ? await r.json() : { stations: [] };
      stationList = (doc.stations || []).map((x) => { const { e, n } = wgs84ToD96(x.lat, x.lon); return { ...x, E: e, N: n }; });
    } catch (err) { console.error("voda-teren: flows", err); stationList = []; }
    return stationList;
  }
  async function liveFlows() {                     // ARSO's current flows through the app (CSP: only its own server)
    if (arsoNow && Date.now() - arsoAt < 30 * 60e3) return arsoNow;
    try {
      const r = await fetch(`/api/map/fetch?url=${encodeURIComponent(ARSO)}&ttl=1800`);
      if (r.ok) { const m = parseArso(await r.text()); if (m.size) { arsoNow = m; arsoAt = Date.now(); } }
    } catch { /* offline: the mean flows only */ }
    return arsoNow;
  }
  // the OSM waterways of the 2 km tiles around (app/terrain/roads.py): {ways, whole}; whole = false when a tile did not come
  async function waysNear(E, N) {
    const T2 = 2000, tile = (v) => Math.floor((v + T2 / 2) / T2), seen = new Set(), ways = [];
    let whole = true;
    for (const [dE, dN] of [[0, 0], [SNAP_M, 0], [-SNAP_M, 0], [0, SNAP_M], [0, -SNAP_M]]) {
      const key = `${tile(E + dE)}_${tile(N + dN)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let came = false;
      for (let i = 0; i < 6; i++) {
        let r = null;
        try { r = await fetch(`/api/terrain/roads/${key}.json`); } catch { break; }
        if (r.status === 202) { await new Promise((ok) => setTimeout(ok, 1000)); continue; }
        if (r.ok) { ways.push(...((await r.json()).roads || []).filter((w) => w.kind === "water")); came = true; }
        break;
      }
      whole &&= came;
    }
    return { ways, whole };
  }
  async function riverAt(p) {                      // null: there is no river; throws when the rivers could not be asked
    const { ways, whole } = await waysNear(p.E, p.N), nw = nearestWay(ways, p.E, p.N);
    if (!nw || nw.dist > SNAP_M) { if (whole) return null; throw new Error("the rivers of OpenStreetMap did not come"); }
    const [list, now] = await Promise.all([stations(), liveFlows()]);
    const flow = flowFor({ E: nw.at.E, N: nw.at.N, name: nw.way.name, type: nw.way.type }, list, now);
    return { name: nw.way.name || "", type: nw.way.type, at: nw.at, flow, pts: nw.way.pts };
  }
  function qOf(river) {
    const f = river?.flow;
    if (!f || st.qFrom === "own") return st.Q;
    const q = st.qFrom === "now" ? (f.now ?? f.mean ?? f.Q) : (f.mean ?? f.Q);
    return Math.max(0.05, Math.min(5000, +q.toPrecision(3)));
  }
  function drawRiver() {
    drop(riverObj); riverObj = null;
    const pts = st.river?.pts;
    if (!pts || pts.length < 2) return;
    riverObj = add(lineOf(pts.map(([E, N]) => ({ E, N, z: view.heightAt(E, N) ?? 0 })), riverMat), 7);
  }
  function flowNow() { if (water) { water.areas[0].sim.Q = st.Q; tell({ type: "flow", id: water.areas[0].id, Q: st.Q }); } }
  function setQFrom(q) {
    if (!QFROM.includes(q)) return;
    st.qFrom = q; save();
    if (st.river) { st.Q = qOf(st.river); flowNow(); }
    paint();
  }

  // ------------------------------------------------------------------ 🧱 the lake of a dam (jez.js)
  const jez = createJez({ view, eng, run, heights, material: wmat.material, onChange: () => { if (st.mode === "jez") paintStats(); } });

  // ------------------------------------------------------------------ a source
  let asked = 0;                                    // two quick clicks: only the last one counts
  async function setSource(p, { snap = true, river: known = null } = {}) {
    const mine = ++asked;
    st.src = { E: p.E, N: p.N };
    if (snap) st.unasked = false;
    st.river = known;                                 // another way of showing: the same river
    if (known && st.mode !== "jez") st.src = { E: known.at.E, N: known.at.N };
    if (st.mode === "jez") {                         // the lake at once; the river's name and flow come after it
      stopWater(); lines = (clearLines(), null); drawRiver();
      jez.fill(p, st.jezSize).catch((err) => console.error("voda-teren: jez", err));
    } else jez.clear();
    if (snap) {
      st.looking = true; paint();
      let unasked = false;
      const river = await riverAt(p).catch((err) => { console.warn("voda-teren: rivers", err); unasked = true; return null; });
      if (mine !== asked) return state();
      st.looking = false; st.unasked = unasked;
      if (river) { st.river = river; if (st.mode !== "jez") st.src = { E: river.at.E, N: river.at.N }; st.Q = qOf(river); }
    }
    if (st.mode === "jez") { paint(); return state(); }
    await groundFor(st.src);
    if (mine !== asked || !st.src) return state();
    drawRiver();
    stopWater();
    lines = (clearLines(), null);
    countLines(false);
    if (FLOWS(st.mode)) startWater();
    paint();
    return state();
  }
  function clearAll() {
    asked++; st.looking = st.unasked = false;        // an answer still on its way draws nothing any more
    jez.clear(); stopWater(); clearLines(); lines = null; st.src = null; st.river = null; drawRiver(); paint(); eng.markDirty();
  }
  // ↶ ↷ 🗑 ↺ (the app's row, web/shared/steps.js; an older app has none). The flow is a choice only when the user typed it
  // (own): from ARSO's data it belongs to the river. What is drawn is counted again as after the panel's own buttons
  const choices = (x) => ({ ...all(x), Q: x.qFrom === "own" ? x.Q : null });
  function setChoices(x) {
    const was = all(st), { Q, ...rest } = x;
    Object.assign(st, rest);
    st.Q = Q ?? (st.river ? qOf(st.river) : FIRST.Q);
    save(); flowNow();
    // not waited for: the row stays usable while the heights load (setSource takes only the last call)
    if (st.src && (was.mode !== st.mode || (was.size !== st.size && st.mode !== "jez"))) setSource(st.src, { snap: st.looking, river: st.river });
    else if (st.src && st.mode === "jez" && was.jezSize !== st.jezSize) jez.fill(jez.src || st.src, st.jezSize);
    else if (lines && was.lines !== st.lines) countLines(true);
    paint();
  }
  const steps = host.steps?.({ get: () => choices(st), set: setChoices, first: choices(FIRST), clear: () => clearAll(), isClear: () => !st.src });
  function setMode(m) {
    if (!MODES[m] || m === st.mode) return;
    st.mode = m; save();
    if (st.src) return setSource(st.src, { snap: st.looking, river: st.river }).then(() => state());
    paint();
  }

  // ------------------------------------------------------------------ the mouse
  const onDown = (e) => {
    if (!st.picking || e.button !== 0) return;
    const p = pickGround(eng, view.heightAt, e.clientX, e.clientY);
    if (!p) return;
    e.stopPropagation(); e.preventDefault();
    setPicking(false);
    setSource(p);
  };
  const onKey = (e) => { if (st.picking && e.key === "Escape") { setPicking(false); e.stopPropagation(); } };
  function setPicking(on) {
    st.picking = !!on;
    const c = eng.canvas;
    c.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("keydown", onKey, true);
    if (st.picking) { c.addEventListener("pointerdown", onDown, true); window.addEventListener("keydown", onKey, true); }
    c.classList.toggle("rk-picking", st.picking);
    paint();
  }

  // ------------------------------------------------------------------ the panel
  const btn = (text, onclick, title = null, cls = "rk-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
  function paintStats() {
    if (!root) return;
    const out = [];
    if (!st.src) out.push(h("div", { class: "rk-muted" }, T("no_source")));
    if (st.looking) out.push(h("div", { class: "rk-muted" }, T("looking")));
    if (st.src && !st.looking) out.push(riverInfo());
    if (st.loading) out.push(h("div", { class: "rk-muted" }, T("loading")));
    if (st.mode === "jez") out.push(...jezInfo());
    if (lines) {
      out.push(h("div", {}, T(lines.exit ? "way_out" : "way_stuck", { len: km(lines.len), drop: fmt(lines.drop, 1) })));
      if (lines.lakes) out.push(h("div", {}, T("lakes", { n: lines.lakes, area: ha(lines.lakeArea), vol: near(lines.lakeVol) })));
      if (lines.moved) out.push(h("div", { class: "rk-new" }, T("moved")));
    }
    if (water) {
      const s = waterSum();
      out.push(h("div", { class: "rk-big" }, T("sim_time", { t: clock(s.time) }) + (st.running ? "" : " · " + T("paused"))));
      out.push(h("div", {}, T("sim_water", { vol: near(s.volume), area: ha(s.area), max: deep(s.maxDepth) })));
      out.push(h("div", {}, T("sim_flow", { q: fmt(s.Q, 1), out: fmt(s.outQ, 1) })));
      if (st.running && st.lagging) out.push(h("div", { class: "rk-warn-s" }, T("lagging")));
      if (st.running && st.actual != null && st.actual < st.speed * 0.8)
        out.push(h("div", { class: "rk-warn-s" }, T("actual", { a: fmt(st.actual < 10 ? st.actual : Math.round(st.actual / 10) * 10, st.actual < 10 ? 1 : 0), s: fmt(st.speed) })));
    }
    els.stats.replaceChildren(...out);
    paintJez();
    if (els.run) { els.run.textContent = st.running ? T("pause") : T("play"); els.run.disabled = !water; }
  }
  // the river and its flow: "〰 Sava · Litija: povprečno ≈ 145 m³/s · zdaj 710 m³/s (veliki pretok)"
  function riverInfo() {
    const r = st.river;
    if (!r) return st.unasked ? h("div", { class: "rk-warn-s" }, T("rivers_unasked")) : h("div", { class: "rk-muted" }, T("no_river"));
    const f = r.flow, parts = [];
    const name = r.name || T(`type_${r.type}`) || r.type;
    if (f.station) parts.push(T("at_station", { place: f.station.place, river: f.station.river, km: km(f.dist) }));
    if (f.mean != null) parts.push(T("q_mean_v", { q: fmt(f.mean, f.mean < 10 ? 1 : 0) }));
    if (f.now != null) parts.push(T("q_now_v", { q: fmt(f.now, f.now < 10 ? 2 : 0), state: f.state ? ` (${f.state})` : "" }));
    if (f.how === "estimate") parts.push(T("q_est_v", { q: fmt(f.Q, 2) }));
    return h("div", { class: "rk-river" }, h("b", {}, `〰 ${name}`), " · ", parts.join(" · "),
      f.now != null || f.station ? h("span", { class: "rk-src" }, ` · ${T("src_arso")}`) : null);
  }
  // days and hours of filling: "3 dni 4 h", "5 h 20 min"
  const lasts = (s) => (s >= 100 * 86400 ? T("days", { d: fmt(s / 86400) }) : s >= 86400 ? T("days_h", { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600) })
    : T("h_min", { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }));
  const water3 = (v) => (v >= 1e6 ? `${near(v / 1e6)} ${T("mio_m3")}` : `${near(v)} m³`);
  function jezInfo() {
    const j = jez.state();
    if (!j) return [];
    if (j.busy) return [h("div", { class: "rk-muted" }, T("jez_busy", { p: Math.round((j.progress || 0) * 100) }))];
    if (j.late) return [h("div", { class: "rk-warn-s" }, T("jez_late"))];
    if (j.none) return [h("div", { class: "rk-warn-s" }, T("jez_none"))];
    const out = [h("div", { class: "rk-big" }, T("jez_level", { l: fmt(j.level, 1), d: fmt(j.depth, 1) })),
      h("div", {}, T("jez_water", { vol: water3(j.volume), area: ha(j.area) })),
      h("div", {}, T("jez_time", { t: lasts(j.volume / Math.max(0.01, st.Q)), q: fmt(st.Q, 1) }))];
    if (j.cut) out.push(h("div", { class: "rk-warn-s" }, T(j.size >= JEZ_SIZES[JEZ_SIZES.length - 1] ? "jez_cut_max" : "jez_cut", { s: km(j.size) })));
    if (j.outside) out.push(h("div", { class: "rk-warn-s" }, T("jez_outside")));
    out.push(h("div", { class: "rk-muted" }, T("jez_grid", { s: km(j.size), c: j.cell })));
    return out;
  }
  function paintJez() {
    const j = jez.state(), ok = j?.level != null && !j.busy;
    els.jezBar.disabled = els.jezPlay.disabled = els.jezTop.disabled = !ok;
    if (ok) els.jezBar.value = String(Math.round(1000 * (j.playing ? (j.level - j.bottom) / Math.max(0.01, j.top - j.bottom) : j.share)));
    els.jezPlay.textContent = j?.playing ? T("jez_stop") : T("jez_play");
  }
  function paint() {
    if (!root) return;
    steps?.note();
    els.qFrom.forEach(([q, b]) => b.classList.toggle("on", st.qFrom === q));
    els.chain.checked = st.chain;
    els.modes.forEach(([m, b]) => b.classList.toggle("on", st.mode === m));
    els.sizes.forEach(([s, b]) => b.classList.toggle("on", st.size === s));
    els.speeds.forEach(([s, b]) => b.classList.toggle("on", st.speed === s));
    els.speedBar.value = String(toSlider(st.speed));
    if (document.activeElement !== els.speedNum) els.speedNum.value = String(st.speed);
    els.simRow.hidden = !FLOWS(st.mode);
    els.jezRow.hidden = els.jezArea.hidden = st.mode !== "jez";
    els.flowArea.hidden = st.mode === "jez";
    els.jezSizes.forEach(([s, b]) => b.classList.toggle("on", st.jezSize === s));
    els.pick.classList.toggle("on", st.picking);
    els.pick.textContent = st.picking ? T("picking") : st.mode === "jez" ? T("jez_pick") : (st.src ? T("pick_again") : T("pick"));
    els.pick.title = T(st.mode === "jez" ? "jez_pick_title" : "pick_title");
    els.q.value = String(st.Q);
    els.lines.checked = st.lines;
    els.modeHint.textContent = T(`hint_${st.mode}`);
    paintStats();
  }
  function build(embedded) {
    els.modes = [["jez", T("mode_jez")], ["lines", T("mode_lines")], ["mid", T("mode_mid")], ["heavy", T("mode_heavy")]]
      .map(([m, l]) => [m, btn(l, () => setMode(m), T(`hint_${m}`), "rk-btn rk-main")]);
    els.sizes = SIZES.map((s) => [s, btn(km(s), () => { st.size = s; save(); if (st.src) setSource(st.src); else paint(); })]);
    els.speeds = SPEEDS.map((s) => [s, btn(`×${s}`, () => { st.speed = s; save(); paint(); })]);
    els.speedBar = h("input", { type: "range", class: "rk-bar", min: "0", max: "1000", step: "1", title: T("speed_bar_title"),
      oninput: () => { st.speed = Math.min(MAX_SPEED, Math.max(1, fromSlider(+els.speedBar.value))); els.speedNum.value = String(st.speed); els.speeds.forEach(([s, b]) => b.classList.toggle("on", st.speed === s)); save(); },
      onchange: () => { save(); paint(); } });
    els.speedNum = h("input", { type: "number", class: "rk-num rk-speed", min: "1", max: String(MAX_SPEED), step: "1", title: T("speed_bar_title"),
      onchange: () => { const v = Math.round(parseFloat(String(els.speedNum.value).replace(",", "."))); if (Number.isFinite(v)) { st.speed = Math.min(MAX_SPEED, Math.max(1, v)); save(); } els.speedNum.value = String(st.speed); paint(); } });
    els.q = h("input", { type: "number", class: "rk-num", min: "0.1", max: "5000", step: "1", value: String(st.Q),
      onchange: () => { const v = parseFloat(String(els.q.value).replace(",", ".")); if (Number.isFinite(v) && v > 0) { st.Q = Math.min(5000, v); st.qFrom = "own"; save(); flowNow(); } paint(); } });
    els.pick = btn(T("pick"), () => setPicking(!st.picking), T("pick_title"), "rk-btn rk-go");
    els.run = btn(T("pause"), () => { if (!water) return; st.running = !st.running; if (st.running) loop(); paint(); });
    els.lines = h("input", { type: "checkbox", onchange: () => { st.lines = els.lines.checked; save(); if (lines) countLines(true); } });
    els.modeHint = h("div", { class: "rk-muted" });
    els.qFrom = QFROM.map((q) => [q, btn(T(`q_${q}`), () => setQFrom(q), T(`q_${q}_title`))]);
    els.chain = h("input", { type: "checkbox", onchange: () => { st.chain = els.chain.checked; save(); } });
    els.stats = h("div", { class: "rk-out" });
    els.jezBar = h("input", { type: "range", class: "rk-bar", min: "0", max: "1000", step: "1", value: "1000", title: T("jez_bar_title"),
      oninput: () => jez.level(+els.jezBar.value / 1000) });
    els.jezPlay = btn(T("jez_play"), () => jez.play(!jez.state()?.playing), T("jez_play_title"));
    els.jezTop = btn(T("jez_top"), () => jez.level(1), T("jez_top_title"));
    els.jezRow = h("div", {}, h("label", { class: "rk-lab" }, T("jez_bar")), h("div", { class: "rk-row" }, els.jezBar, els.jezTop), h("div", { class: "rk-row" }, els.jezPlay));
    els.jezSizes = ["auto", ...JEZ_SIZES].map((s) => [s, btn(s === "auto" ? T("jez_auto") : km(s), () => { st.jezSize = s; save(); if (st.src && st.mode === "jez") jez.fill(jez.src || st.src, s); paint(); },
      s === "auto" ? T("jez_auto_title") : null)]);
    els.jezArea = h("div", { class: "rk-row" }, ...els.jezSizes.map(([, b]) => b));
    els.flowArea = h("div", { class: "rk-row" }, ...els.sizes.map(([, b]) => b));
    els.simRow = h("div", {},
      h("label", { class: "rk-check", title: T("chain_title") }, els.chain, T("chain")),
      h("div", { class: "rk-row" }, els.run, btn(T("restart"), () => { if (water) { startWater(); paint(); } }, T("restart_title"))),
      h("label", { class: "rk-lab" }, T("speed")), h("div", { class: "rk-row" }, ...els.speeds.map(([, b]) => b)),
      h("div", { class: "rk-row" }, els.speedBar, h("span", { class: "rk-small" }, "×"), els.speedNum));
    // short (user 21. 12.: "nepregledno"): the warning in one line, rare choices under »Več možnosti«, help behind "?"
    const help = helpButton(T("help_button"));
    help.box.append(h("p", {}, T("warning")), h("p", {}, T("help")));
    root = h("div", { class: embedded ? "rk-panel rk-embed" : "rk-panel" },
      embedded ? null : h("div", { class: "rk-head" }, h("b", {}, T("title")), btn("✕", () => close(), T("close"), "rk-btn rk-x")),
      h("div", { class: "rk-warn" }, T("warning_short")),
      h("label", { class: "rk-lab" }, T("how_heavy")), h("div", { class: "rk-row" }, ...els.modes.map(([, b]) => b)), els.modeHint,
      h("div", { class: "rk-row" }, els.pick),
      els.jezRow, els.simRow, els.stats,
      more(T("more"),
        h("label", { class: "rk-lab" }, T("area")), els.jezArea, els.flowArea,
        h("div", { class: "rk-row" }, h("span", { class: "rk-small" }, T("q_from")), ...els.qFrom.map(([, b]) => b)),
        h("div", { class: "rk-row" }, h("label", {}, T("flow"), els.q), h("label", { class: "rk-check", title: T("lines_title") }, els.lines, T("show_lines"))),
        h("div", { class: "rk-row" }, btn(T("recount"), () => { if (water) for (const a of water.areas) groundAgain(a); if (st.mode === "jez") jez.refill(); if (lines) countLines(true); paint(); }, T("recount_title")))),
      h("div", { class: "rk-row" }, steps ? null : btn(T("clear"), () => clearAll()), help.button),
      help.box);
    paint();
    steps?.into(root);
    return root;
  }
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "reka") close(); }, { signal: host.signal });
  function open(into = null) {
    if (root) close();
    if (into) { into.append(build(true)); return; }
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "reka" }));
    view.el.append(build(false));
  }
  function close() { if (!root) return; setPicking(false); root.remove(); root = null; els = {}; }   // the water keeps running

  const tools = (globalThis.fapmap3dTools ||= { tools: new Map() }).tools;
  tools.set("reka", { label: T("tab"), mount: (el) => open(el), unmount: () => close() });
  host.own?.(() => {                                   // the mod is switched off
    close(); clearAll(); clearTimeout(again); clearTimeout(jezAgain);
    terrainEdits.stores.delete(listener); tools.delete("reka"); run.close(); heights.dispose();
  });

  function state() {
    return { open: !!root, mode: st.mode, size: st.size, Q: st.Q, src: st.src, running: st.running,
      jez: jez.state(), worker: run.inWorker, actual: st.actual ?? null,
      lines: lines ? { len: Math.round(lines.len), exit: lines.exit, lakes: lines.lakes, lakeVol: Math.round(lines.lakeVol), moved: lines.moved, ms: lines.ms, cells: lines.grid.nx } : null,
      river: st.river ? { name: st.river.name, type: st.river.type, mean: st.river.flow.mean, now: st.river.flow.now, how: st.river.flow.how,
        station: st.river.flow.station ? `${st.river.flow.station.river} – ${st.river.flow.station.place}` : null } : null,
      water: water ? (() => { const w = waterSum(); return { time: Math.round(w.time), volume: Math.round(w.volume), wet: w.wet,
        maxDepth: +w.maxDepth.toFixed(2), outQ: +w.outQ.toFixed(2), Q: w.Q, areas: w.areas, cells: water.areas[0].grid.nx, cell: water.cell }; })() : null };
  }
  return {
    open, close, toggle: () => (root ? close() : open()),
    source: (p) => setSource(p), mode: setMode, clear: clearAll, state,
    run: (on) => { if (!water) return; st.running = !!on; if (on) loop(); paint(); },
    simulate: async (seconds, chunk = 30) => {
      for (let left = seconds; water && left > 0; left -= chunk) await advanceAll(Math.min(chunk, left), 1e9, left <= chunk);
      paintWater(); paint(); return state();
    },
    jez,
    chain: (on) => { st.chain = !!on; save(); paint(); }, qFrom: setQFrom, river: () => st.river, areas: () => water?.areas || [],
  };
}
