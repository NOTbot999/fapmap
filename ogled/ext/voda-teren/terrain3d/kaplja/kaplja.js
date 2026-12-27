// The tool »Kaplja« in Slovenija 3D (mod kaplja, docs/PLAN_MODI.md 4): where does a raindrop run? The 💧 rail button
// opens the panel: 💧 one drop (a click on the terrain), 🌧 rain (many drops on a disc around the click) or ✏ rain on
// an area drawn on the terrain (clicks add corners; ✔, Enter or a double click lets it rain), and the paths are drawn
// on the terrain with moving drops. How many drops fall is set as drops on 1 m² (user 2026-12-20), at most MAX_DROPS
// (each path loads lidar of its own: more would take too long). The panel says how long the path is, how far down it goes and
// where it stops (the sea, a pit or lake, the edge of the loaded terrain); for rain also into how many places the
// drops gather (the watershed seen by its drops). Paths stay until 🧹 Počisti; they are counted in slices, so the
// view keeps drawing.
// Kaplja 1.1.0 (user's idea 20. 12.): »Polni kotanje« – every dip a drop fills is drawn as a pond at the level of its
// lowest rim, and big dips (karst fields, up to FILL_CELLS) are filled too, so the drop runs on from pond to pond to the
// sea; »Nato dvigni morje« – when a drop reaches the sea, the mod 🌊 Gladina (1.1.0, if installed) shows the sea and
// lets it rise (window event "fapmap:gladina" {level: 0, rise: true}).
// Teren in voda 1.4.0 (user 23. 12.): »Skozi prepuste« – the water goes under roads and railways (pipes.js); a drop of a
// rain that runs into the way of an earlier one goes on along it, so the ways meet in one stream.
//
// Contract: const K = createKaplja(host); K.open(); K.close(); K.toggle()
//   test mode (host.test): globalThis.__kaplja = K with K.drop({E, N}) -> Promise<summary>,
//   K.rain({E, N, radius, n}) -> Promise<summary>, K.rainArea({poly: [{E, N}], n}) -> Promise<summary>,
//   K.density(perM2), K.fill(on), K.pipes(on), K.seaRise(on), K.clear(), K.state()   (n left out: from the density)

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { createFlow, spread, spreadIn, polyArea, dropsFor, FLOOD_CELLS, FILL_CELLS, FAR_STEP } from "./flow.js";
import { createFine } from "./fine.js";
import { createPipes } from "./pipes.js";
import { simplify } from "./line.js";
import { createStreams } from "./streams.js";
import { createStore } from "../store.js";
import { helpButton, more } from "../fold.js";

const PREF = "fapmap.kaplja.prefs";
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch { /* private mode */ } };
const fmt = (v, d = 0) => v.toFixed(d).replace(".", ",");
const km = (m) => (m < 1000 ? `${Math.round(m)} m` : `${fmt(m / 1000, m < 10000 ? 1 : 0)} km`);
const RAIN_R = [500, 1500, 4000];
const STEPS = [0.2, 0.5, 1, 2, 5, 15, 50];   // metres a step (user 2026-12-20: "od 50 m do 20 cm"); 2 m follows roads and ditches
// so many metres of way go with the chosen step on 1 m lidar, then 50 m steps (user 23. 12.: "prvih 10/20 km 20 cm korak, naprej pa 50m")
const FINE = { drop: 20000, rain: 10000 };
// short steps cost time (0,2 m: ~300 000 steps on 60 km): fewer drops a rain, and a drawn line keeps a point a metre or so
const maxDrops = (step) => (step >= 2 ? MAX_DROPS : step >= 1 ? 400 : step >= 0.5 ? 150 : 50);
const stepName = (v) => (v < 1 ? `${Math.round(v * 100)} cm` : `${v} m`);
const stepHint = (v) => (v < 1 ? "step_fine" : v <= 2 ? "step_road" : v <= 5 ? "step_mid" : v <= 15 ? "step_fast" : "step_rough");
const MAX_DROPS = 1000;
const DENSITY = 0.00001;           // drops on 1 m²: 1 on 10 ha – 71 on the 1,5 km disc
const FIRST = { radius: 1500, moving: true, starts: true, density: DENSITY, step: 2, fill: true, pipes: true, seaRise: true };   // a new user
const area = (m2) => (m2 < 10 ? `${fmt(m2, m2 < 1 ? 2 : 1)} m²` : m2 < 10000 ? `${Math.round(m2)} m²` : m2 < 1e6 ? `${fmt(m2 / 10000, m2 < 1e5 ? 1 : 0)} ha` : `${fmt(m2 / 1e6, m2 < 1e7 ? 2 : 1)} km²`);
const parseNum = (v) => Number(String(v).trim().replace(",", "."));

// the places the drops of a rain end in: ends closer than `near` metres are one place
export function gather(ends, near = 150) {
  const groups = [];
  for (const e of ends) {
    const g = groups.find((x) => Math.hypot(x.E - e.E, x.N - e.N) < near);
    if (g) g.n++; else groups.push({ E: e.E, N: e.N, z: e.z, end: e.end, n: 1 });
  }
  return groups.sort((a, b) => b.n - a.n);
}

export function createKaplja(host) {
  const { view } = host;
  const T = (k, v) => host.t(`kaplja.${k}`, v);
  const p0 = loadPrefs();
  const st = { mode: "drop", radius: RAIN_R.includes(p0.radius) ? p0.radius : FIRST.radius, moving: p0.moving !== false, starts: p0.starts !== false,
    density: p0.density > 0 ? p0.density : FIRST.density, step: STEPS.includes(p0.step) ? p0.step : FIRST.step, fill: p0.fill !== false,
    pipes: p0.pipes !== false, seaRise: p0.seaRise !== false, draft: [], picking: false, busy: false, summary: null };
  let root = null, els = {}, streams = null, job = 0, ticking = false;

  if (!document.querySelector("link[data-kaplja]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/voda-teren/terrain3d/kaplja/kaplja.css", dataset: { kaplja: "1" } }));
  }
  // the choices: in the user folder (store.js; Kaplja 1.1's localStorage copy taken over once)
  const S = createStore({ api: host.api, sandbox: !!host.test, signal: host.signal });
  const choices = () => ({ radius: st.radius, moving: st.moving, starts: st.starts, density: st.density, step: st.step,
    fill: st.fill, pipes: st.pipes, seaRise: st.seaRise });
  const keep = () => { const v = choices(); savePrefs(v); S.putSoon("kaplja-prefs", v); };
  // ↶ ↷ 🗑 ↺ (the app's row, web/shared/steps.js; an older app has none): the drawn ways are not counted again
  function setChoices(x) {
    Object.assign(st, x);
    keep();
    if (streams) { streams.moving(st.moving); streams.starts(st.starts); streams.lakes(st.fill); }
    if (root) { els.moving.checked = st.moving; els.starts.checked = st.starts; els.fill.checked = st.fill; els.pipes.checked = st.pipes; els.sea.checked = st.seaRise; }
    paint();
  }
  const steps = host.steps?.({ get: choices, set: setChoices, first: FIRST, clear: () => { if (st.draft.length) setPicking(false); clear(); },
    isClear: () => !st.busy && !st.summary && !st.lastArea && !st.draft.length && !streams?.count });
  S.get("kaplja-prefs", { old: PREF }).then((p) => {
    if (!p || typeof p !== "object") return;
    if (RAIN_R.includes(p.radius)) st.radius = p.radius;
    if (p.density > 0) st.density = p.density;
    if (STEPS.includes(p.step)) st.step = p.step;
    st.moving = p.moving !== false; st.starts = p.starts !== false; st.fill = p.fill !== false; st.pipes = p.pipes !== false; st.seaRise = p.seaRise !== false;
    if (streams) { streams.moving(st.moving); streams.starts?.(st.starts); }
    if (root) paint();
  });
  const getStreams = () => {
    if (!streams) {
      streams = createStreams(view.eng, (E, N) => view.heightAt(E, N));
      streams.moving(st.moving);
      streams.starts(st.starts);
    }
    if (!ticking) { ticking = true; view.eng.onTick((dt) => (streams ? streams.tick(dt) : false)); }
    return streams;
  };

  // ------------------------------------------------------------------ picking
  let downAt = null;
  const onDown = (e) => { if (st.picking && e.button === 0) downAt = { x: e.clientX, y: e.clientY }; };
  const onUp = (e) => {
    if (!st.picking || !downAt || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 5) return;
    const p = pickGround(view.eng, view.heightAt, e.clientX, e.clientY);
    if (!p) { host.toast(T("no_ground")); return; }
    e.stopPropagation();
    if (st.mode === "area") { st.draft.push({ E: p.E, N: p.N }); showDraft(); paint(); return; }
    setPicking(false);
    if (st.mode === "rain") rain({ E: p.E, N: p.N }); else drop({ E: p.E, N: p.N });
  };
  const onDbl = (e) => { if (st.picking && st.mode === "area") { e.stopPropagation(); e.preventDefault(); finishArea(); } };
  const onKey = (e) => {
    if (!st.picking) return;
    if (e.key === "Escape") { e.stopPropagation(); setPicking(false); }
    else if (st.mode === "area" && e.key === "Enter") { e.stopPropagation(); finishArea(); }
    else if (st.mode === "area" && e.key === "Backspace" && st.draft.length) { e.stopPropagation(); e.preventDefault(); st.draft.pop(); showDraft(); paint(); }
  };
  function setPicking(on, mode = st.mode) {
    st.picking = !!on;
    st.mode = mode;
    const c = view.eng.canvas;
    c.removeEventListener("pointerdown", onDown, true);
    c.removeEventListener("pointerup", onUp, true);
    c.removeEventListener("dblclick", onDbl, true);
    window.removeEventListener("keydown", onKey, true);
    if (!(st.picking && st.mode === "area") && st.draft.length) { st.draft = []; streams?.area(st.lastArea || null); }
    if (st.picking) {
      if (st.mode === "area") { st.draft = []; showDraft(); }
      c.addEventListener("pointerdown", onDown, true);
      c.addEventListener("pointerup", onUp, true);
      c.addEventListener("dblclick", onDbl, true);
      window.addEventListener("keydown", onKey, true);
    }
    c.classList.toggle("kp-picking", st.picking);
    paint();
  }

  // ------------------------------------------------------------------ the rain's outline
  // corners -> points along the edges every ~5 m at the view's ground height (the line lies on the terrain)
  function outline(corners, closed = true) {
    const out = [], list = closed ? [...corners, corners[0]] : corners;
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1], k = Math.max(1, Math.ceil(Math.hypot(b.E - a.E, b.N - a.N) / 5));
      for (let j = 0; j < k; j++) out.push({ E: a.E + ((b.E - a.E) * j) / k, N: a.N + ((b.N - a.N) * j) / k });
    }
    out.push(list[list.length - 1]);
    let z = 0;
    return out.map((q) => { const h = view.heightAt(q.E, q.N); if (Number.isFinite(h)) z = h; return { ...q, z }; });
  }
  const circle = (E, N, r) => Array.from({ length: 96 }, (_, i) => ({ E: E + r * Math.sin((i / 96) * 2 * Math.PI), N: N + r * Math.cos((i / 96) * 2 * Math.PI) }));
  function showDraft() {
    const S = getStreams();
    S.area(st.draft.length > 1 ? outline(st.draft, st.draft.length > 2) : null);
  }
  // corners closer than 2 m to the one before are one (a double click puts two)
  const clean = (poly) => poly.filter((q, i) => !i || Math.hypot(q.E - poly[i - 1].E, q.N - poly[i - 1].N) > 2);
  function finishArea() {
    const poly = clean(st.draft);
    if (poly.length < 3) { host.toast(T("area_few")); return; }
    st.draft = [];
    setPicking(false, "area");
    rainArea({ poly });
  }

  // ------------------------------------------------------------------ counting (one path at a time)
  // Each path runs over fine lidar heights of its own (fine.js: 1 m for the fine part, then 4 m), loaded only along
  // the path, and drawn at those heights (streams.js keeps the line visible over the view's coarser terrain).
  const fine = createFine((E, N) => view.heightAt(E, N));
  let pipes = null;
  // the ways counted in one go, by the squares they cross: a drop that comes to one goes on along it
  function createWays() {
    const size = Math.max(2, st.step), squares = new Map(), wide = new Map();
    const key = (E, N, s = size) => Math.round(E / s) * 2097152 + Math.round(N / s);
    return {
      add(path) { path.points.forEach((q, index) => {
        if (q.pipe && path.points[index + 1]?.pipe) return;      // under the road: a drop above it does not meet it
        const k = key(q.E, q.N); if (!squares.has(k)) squares.set(k, { path, index });
        const f = key(q.E, q.N, FAR_STEP), was = wide.get(f); if (!was || was.path === path) wide.set(f, { path, index });     // where it leaves the square
      }); },
      at(E, N, z, far) {
        // 1 m of play: the earlier way may lie on 1 m lidar here, this one on 4 m
        if (far) { const w = wide.get(key(E, N, FAR_STEP)); return w && z > w.path.points[w.index].z - 1 ? w : null; }
        const w = squares.get(key(E, N)); const dz = w ? z - w.path.points[w.index].z : NaN;
        return dz > -0.2 && dz < Math.max(1.5, size / 2) ? w : null; },
    };
  }
  async function runPaths(starts, maxLen) {
    const near = starts.length > 1 ? FINE.rain : FINE.drop;
    const my = ++job;
    st.busy = true;
    paint();
    const S = getStreams(), done = [], ways = createWays();
    fine.again();
    if (st.pipes && (!pipes || pipes.missing)) pipes = createPipes();      // offline last time: asked again
    for (let i = 0; i < starts.length; i++) {
      if (my !== job) return null;
      const { E, N } = starts[i];
      const p = await fine.trace(E, N, (heightAt) => createFlow(heightAt, E, N, { step: st.step, fine: near, maxLen, water: view.waterLevel ?? null,   // 🌊 Gladina
        lakes: st.fill, floodCells: st.fill ? FILL_CELLS : FLOOD_CELLS, pipes: st.pipes ? pipes : null, joinAt: ways.at }), () => my === job, near);
      if (!p || my !== job) return null;
      if (p.points.length > 1 || p.join) {
        const points = simplify(p.points.map((q) => (q.ground ? { ...q, z: q.ground } : q)), st.step < 1 ? 0.1 : 0.3), to = p.join?.path.drawn;
        const join = to ? { drawn: to, point: Math.max(0, to.points.findIndex((q) => q.i >= p.join.index)) } : null;
        p.drawn = S.add({ ...p, points, join });
        if (p.drawn) ways.add(p);
        done.push(p);
      }
      if (els.bar) els.bar.style.width = `${Math.round(((i + 1) / starts.length) * 100)}%`;
      if (els.count) els.count.textContent = T("counting", { i: i + 1, n: starts.length });
      await new Promise((r) => setTimeout(r, 0));       // the view keeps drawing between paths
    }
    if (my !== job) return null;
    st.busy = false;
    // the water reached the sea: 🌊 Gladina (if installed) shows the sea and lets it rise from 0 m
    if (st.seaRise && done.some((p) => p.end === "sea")) window.dispatchEvent(new CustomEvent("fapmap:gladina", { detail: { level: 0, rise: true } }));
    return done;
  }
  // the ponds of the paths drawn so far: how many, the biggest
  function pondNote() {
    const list = streams ? streams.ponds : [];
    if (!list.length) return null;
    const big = list.reduce((a, b) => (b.area > a.area ? b : a));
    return { n: list.length, area: Math.round(big.area), depth: Math.round((big.level - big.bottom) * 10) / 10 };
  }

  // the culverts the ways went through; a rain counts each once (only the drops' own parts)
  function pipeNote(done) {
    let n = 0, guess = 0;
    for (const p of done) {
      p.points.forEach((q, i) => { if (q.pipe && !p.points[i + 1]?.pipe) { n++; if (q.pipe === "guess") guess++; } });
    }
    return n || (st.pipes && pipes?.missing) ? { n, guess, missing: pipes.missing } : null;
  }
  const pipeLines = (p) => (p ? [h("div", { class: "kp-muted" }, T("pipes_n", { n: p.n, g: p.guess })),
    p.missing ? h("div", { class: "kp-muted" }, T("pipes_missing")) : null] : []);

  // a drop that fills the dips runs on from field to field (the karst): it may go much farther
  const maxLen = () => (st.fill ? 400000 : 150000);

  async function drop({ E, N }) {
    const done = await runPaths([{ E, N }], maxLen());
    if (!done) return null;
    const p = done[0];
    st.summary = p ? { kind: "drop", length: Math.round(p.length), drop: Math.round(p.drop), end: p.end,
      z: Math.round(p.last.z), start: Math.round(p.points[0].z), ponds: pondNote(), pipes: pipeNote(done), max: maxLen() } : { kind: "drop", none: true };
    paint();
    return st.summary;
  }

  async function rainOn(starts, where, capped) {
    const done = await runPaths(starts, maxLen());
    if (!done) return null;
    const ends = done.map((p) => ({ ...p.last, end: p.end }));
    const groups = gather(ends);
    st.summary = { kind: "rain", drops: done.length, places: groups.length, top: groups[0] ? groups[0].n : 0,
      topEnd: groups[0]?.end || null, sea: ends.filter((e) => e.end === "sea" || e.end === "water").length, ...where, capped, max: maxDrops(st.step),
      ponds: pondNote(), pipes: pipeNote(done) };
    paint();
    return st.summary;
  }

  async function rain({ E, N, radius = st.radius, n = null }) {
    const c = n ? { n, capped: false } : dropsFor(Math.PI * radius * radius, st.density, maxDrops(st.step));
    st.lastArea = outline(circle(E, N, radius));
    getStreams().area(st.lastArea);
    return rainOn(spread(E, N, radius, c.n), { radius, area: Math.round(Math.PI * radius * radius) }, c.capped);
  }

  async function rainArea({ poly, n = null }) {
    const a = polyArea(poly);
    const c = n ? { n, capped: false } : dropsFor(a, st.density, maxDrops(st.step));
    st.lastArea = outline(poly);
    getStreams().area(st.lastArea);
    return rainOn(spreadIn(poly, c.n).slice(0, maxDrops(st.step)), { area: Math.round(a) }, c.capped);
  }

  function density(v) {
    const x = parseNum(v);
    if (!(x > 0) || x > 100) return false;
    st.density = x; keep(); paint();
    return true;
  }

  function fill(on) { st.fill = !!on; keep(); if (els.fill) els.fill.checked = st.fill; streams?.lakes(st.fill); }
  function throughPipes(on) { st.pipes = !!on; keep(); if (els.pipes) els.pipes.checked = st.pipes; }
  function seaRise(on) { st.seaRise = !!on; keep(); if (els.sea) els.sea.checked = st.seaRise; }

  function clear() {
    job++;
    st.busy = false; st.summary = null; st.lastArea = null;
    streams?.clear();
    if (st.picking && st.mode === "area") showDraft();
    paint();
  }

  // ------------------------------------------------------------------ the panel
  function paint() {
    if (!root) return;
    steps?.note();
    els.one.classList.toggle("on", st.picking && st.mode === "drop");
    els.rain.classList.toggle("on", st.picking && st.mode === "rain");
    els.draw.classList.toggle("on", st.picking && st.mode === "area");
    els.msg.textContent = st.picking ? T(`pick_${st.mode}`) : "";
    const drawing = st.picking && st.mode === "area";
    els.drawRow.style.display = drawing ? "" : "none";
    els.go.disabled = clean(st.draft).length < 3;
    els.corners.textContent = drawing ? T("area_now", { k: st.draft.length,
      a: st.draft.length > 2 ? area(polyArea(clean(st.draft))) : "–" }) : "";
    els.radii.forEach(([v, b]) => b.classList.toggle("on", v === st.radius));
    els.steps.forEach(([v, b]) => b.classList.toggle("on", v === st.step));
    els.stepHint.textContent = T(stepHint(st.step)) + " " + T("step_max", { n: maxDrops(st.step) });
    if (document.activeElement !== els.dens) els.dens.value = String(st.density).replace(".", ",");
    const a = drawing && clean(st.draft).length > 2 ? polyArea(clean(st.draft)) : Math.PI * st.radius * st.radius;
    const c = dropsFor(a, st.density, maxDrops(st.step));
    els.densHint.textContent = T("density_hint", { one: area(1 / st.density), n: c.n,
      where: drawing ? T("on_drawn") : T("on_disc", { r: km(st.radius) }) }) + (c.capped ? " " + T("capped", { max: maxDrops(st.step) }) : "");
    els.progress.style.display = st.busy ? "" : "none";
    els.count.style.display = st.busy ? "" : "none";
    const s = st.summary;
    els.out.textContent = "";
    els.out.style.display = s ? "" : "none";
    if (!s) return;
    if (s.kind === "drop") {
      if (s.none) { els.out.append(h("div", {}, T("flat"))); return; }
      els.out.append(...[
        h("div", { class: "kp-big" }, T(`end_${s.end}`, { max: km(s.max || 150000) })),
        h("div", {}, T("path", { len: km(s.length), drop: s.drop })),
        h("div", { class: "kp-muted" }, T("heights", { a: s.start, b: s.z })),
        s.ponds ? h("div", { class: "kp-muted" }, T("ponds", { n: s.ponds.n, a: area(s.ponds.area), d: fmt(s.ponds.depth, 1) })) : null,
        ...pipeLines(s.pipes)].filter(Boolean));
    } else {
      els.out.append(...[
        h("div", { class: "kp-big" }, T("rain_done", { n: s.drops,
          where: s.radius ? T("on_disc", { r: km(s.radius) }) : T("on_area", { a: area(s.area) }) })),
        s.capped ? h("div", { class: "kp-muted" }, T("capped", { max: s.max })) : null,
        h("div", {}, s.places === 1 ? T("rain_one") : T("rain_places", { p: s.places, top: s.top })),
        s.sea ? h("div", { class: "kp-muted" }, T("rain_sea", { n: s.sea })) : null,
        s.ponds ? h("div", { class: "kp-muted" }, T("ponds", { n: s.ponds.n, a: area(s.ponds.area), d: fmt(s.ponds.depth, 1) })) : null,
        ...pipeLines(s.pipes)].filter(Boolean));
    }
  }

  function build(embedded = false) {
    const btn = (text, onclick, title = null, cls = "kp-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
    els.one = btn(T("one"), () => setPicking(!(st.picking && st.mode === "drop"), "drop"), T("one_title"), "kp-btn kp-main");
    els.rain = btn(T("rain"), () => setPicking(!(st.picking && st.mode === "rain"), "rain"), T("rain_title"), "kp-btn kp-main");
    els.draw = btn(T("draw"), () => setPicking(!(st.picking && st.mode === "area"), "area"), T("draw_title"), "kp-btn kp-main");
    els.go = btn(T("area_go"), () => finishArea(), T("area_go_title"));
    els.corners = h("span", { class: "kp-muted" });
    els.drawRow = h("div", { class: "kp-row" }, els.go, btn(T("area_undo"), () => { st.draft.pop(); showDraft(); paint(); }), els.corners);
    els.steps = STEPS.map((v) => [v, btn(stepName(v), () => { st.step = v; keep(); paint(); })]);
    els.stepHint = h("div", { class: "kp-muted" });
    els.radii = RAIN_R.map((v) => [v, btn(km(v), () => { st.radius = v; keep(); paint(); })]);
    els.dens = h("input", { class: "kp-num", type: "text", inputmode: "decimal", title: T("density_title"),
      onchange: () => { if (!density(els.dens.value)) { host.toast(T("density_bad")); paint(); } } });
    els.densHint = h("div", { class: "kp-muted" });
    els.count = h("div", { class: "kp-muted" });
    els.moving = h("input", { type: "checkbox", onchange: () => { st.moving = els.moving.checked; keep(); streams?.moving(st.moving); } });
    els.moving.checked = st.moving;
    els.starts = h("input", { type: "checkbox", onchange: () => { st.starts = els.starts.checked; keep(); streams?.starts(st.starts); } });
    els.starts.checked = st.starts;
    els.fill = h("input", { type: "checkbox", onchange: () => fill(els.fill.checked) });
    els.fill.checked = st.fill;
    els.pipes = h("input", { type: "checkbox", onchange: () => throughPipes(els.pipes.checked) });
    els.pipes.checked = st.pipes;
    els.sea = h("input", { type: "checkbox", onchange: () => seaRise(els.sea.checked) });
    els.sea.checked = st.seaRise;
    els.msg = h("div", { class: "kp-msg" });
    els.bar = h("div", { class: "kp-bar-in" });
    els.progress = h("div", { class: "kp-bar" }, els.bar);
    els.out = h("div", { class: "kp-out" });
    // short (user 21. 12.: "nepregledno"): the three ways on top, the settings under »Več možnosti«, help and legend behind "?"
    const help = helpButton(T("help_button"));
    help.box.append(h("div", { class: "kp-legend" },
      h("span", {}, h("i", { class: "kp-dot kp-sea" }), T("leg_sea")),
      view.waterLevel != null ? h("span", {}, h("i", { class: "kp-dot kp-water" }), T("leg_water")) : null,
      h("span", {}, h("i", { class: "kp-dot kp-pit" }), T("leg_pit")),
      h("span", {}, h("i", { class: "kp-dot kp-edge" }), T("leg_edge")),
      h("span", {}, h("i", { class: "kp-dot kp-pipe" }), T("leg_pipe")),
      h("span", {}, h("i", { class: "kp-dot kp-guess" }), T("leg_guess"))), h("p", {}, T("help")));
    root = h("div", { class: embedded ? "kp-panel kp-embed" : "kp-panel" },
      embedded ? null : h("div", { class: "kp-head" }, h("b", {}, T("title")), btn("✕", () => close(), T("close"), "kp-btn kp-x")),
      h("div", { class: "kp-row" }, els.one, els.rain, els.draw),
      els.msg, els.drawRow,
      els.progress, els.count, els.out,
      more(T("more"),
        h("label", { class: "kp-lab" }, T("step")),
        h("div", { class: "kp-row" }, ...els.steps.map(([, b]) => b)),
        els.stepHint,
        h("label", { class: "kp-lab" }, T("rain_radius")),
        h("div", { class: "kp-row" }, ...els.radii.map(([, b]) => b)),
        h("label", { class: "kp-lab" }, T("density")),
        h("div", { class: "kp-row" }, els.dens, h("span", {}, T("per_m2"))),
        els.densHint,
        h("div", { class: "kp-row" }, h("label", { class: "kp-check" }, els.moving, T("moving")),
          h("label", { class: "kp-check", title: T("starts_title") }, els.starts, T("starts"))),
        h("div", { class: "kp-row" }, h("label", { class: "kp-check", title: T("fill_title") }, els.fill, T("fill")),
          h("label", { class: "kp-check", title: T("sea_title") }, els.sea, T("sea"))),
        h("div", { class: "kp-row" }, h("label", { class: "kp-check", title: T("pipes_title") }, els.pipes, T("pipes")))),
      h("div", { class: "kp-row" }, steps ? null : btn(T("clear"), () => clear()), help.button),
      help.box);
    paint();
    steps?.into(root);
    return root;
  }

  // only one tool panel of the mods at a time (they sit at the same place): another one opened -> this one closes
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "kaplja") close(); }, { signal: host.signal });
  // »Teren in voda«: the tab »💧 Kaplja« of the one panel (globalThis.fapmap3dTools) mounts it into the panel
  const tools = (globalThis.fapmap3dTools ||= { tools: new Map() }).tools;
  tools.set("kaplja", { label: T("tab"), mount: (el) => open(el), unmount: () => close() });
  function open(into = null) {
    if (root) close();
    if (into) { into.append(build(true)); return; }
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "kaplja" }));
    view.el.append(build());
  }
  function close() { if (!root) return; setPicking(false); root.remove(); root = null; els = {}; }
  host.own?.(() => { job++; close(); streams?.dispose(); streams = null; fine.dispose(); tools.delete("kaplja"); });      // the mod is switched off

  return {
    open, close, toggle: () => (root ? close() : open()), drop, rain, rainArea, density, fill, pipes: throughPipes, seaRise, clear,
    state: () => ({ mode: st.mode, step: st.step, radius: st.radius, moving: st.moving, starts: st.starts, density: st.density, draft: st.draft.length,
      picking: st.picking, busy: st.busy, summary: st.summary, paths: streams ? streams.count : 0, fill: st.fill, pipes: st.pipes, seaRise: st.seaRise,
      ponds: streams ? streams.ponds : [],
      ends: streams ? streams.ends : [], fine: { ...fine.stats } }),
  };
}
