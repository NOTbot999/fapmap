// The tool »Peskovnik« in Slovenija 3D (mod peskovnik; user's idea 20. 12. 2026): shape the terrain like sand and
// see where water stays. The 🏖 rail button opens the panel: brushes ⬆ Dvigni, ⬇ Spusti, ▬ Poravnaj, 〰 Zgladi, the
// brush size and strength, ↶ Razveljavi, 🗑 Počisti vse, "Pokaži spremembe" and "💧 Voda v kotanjah". With a brush
// chosen, the left mouse button paints on the terrain (hold and drag; the right button still looks around); a ring
// shows the brush. The changes are an edit layer over the lidar (edits.js, web/terrain3d/tiles.js terrainEdits): the
// lidar stays as it is, the 3D terrain (and 💧 Kaplja, which reads the same tiles) sees the changed ground. The water
// fills every dip of the changed area to its lowest rim (fill.js). The changes are kept on this computer (they come
// back at the next start); trees, buildings and roads stay where they were.
// 2026-12-21 (user: "v peskovniku potrebujem več orodij, med njimi orodje za lažje postavljanje sten"): the brush has
// a shape (◯ mehak / ▢ trd: full almost to the rim), "▬ Poravnaj" may flatten to a chosen level (m n. v.; 🎯 reads it
// from a click on the terrain), and the point tools 🧱 Zid, ⛏ Jarek, ▭ Ploščad: left clicks put the points of a line
// (a polygon for the pad, drawn as you go), ✔ Naredi / Enter / a second click on the last point makes it, ⌫ takes the
// last point back, Esc stops. Wall and trench: width, height / depth, side slope, "ravna vrhnja" (a level top / floor).
// Pad: one level over the polygon (the mean ground at its points, or the chosen level) with a soft edge.
//
// One tool with »Urejevalnik 3D« (user 21. 12.: "peskovnik in 3D urejevalnik sta lahko skupno orodje"): both mods meet
// in globalThis.fapmap3dTools.tools (a Map). Peskovnik puts there {label, mount(el), unmount()}: the editor shows it as
// its tab »🏖 Teren« (the panel without its own head, inside the editor's), and the 🏖 rail button opens the editor
// at that tab when the editor is installed; alone, Peskovnik keeps its own panel, with a 🛠 button to the editor.
//
// Contract: const P = createPeskovnik(host); P.open(into = null); P.close(); P.toggle()
//   test mode (host.test): globalThis.__peskovnik = P with P.paint(op, [{E, N}], {r, amount}) -> bbox,
//   P.undo(), P.redo(), P.clear(), P.water(on), P.shown(on), P.state()

import { h } from "/shell/dom.js";
import { pickGround } from "/terrain3d/pick.js";
import { terrainEdits } from "/terrain3d/tiles.js";
import { BufferGeometry, Color, Group, Line, LineBasicMaterial, Mesh } from "/terrain3d/three.js";
import { createEdits, joinEdits } from "./edits.js";
import { createPonds, naturalOf, withoutLakes } from "./fill.js";
import { owned } from "../gladina/owned.js";
import { createStore } from "../store.js";
import { createWaterMaterial, sheetGeometry } from "../watermat.js";

const LAYER = "peskovnik";
const SAVE = "fapmap.peskovnik.edits";
const PREF = "fapmap.peskovnik.prefs";
const OPS = ["raise", "lower", "flatten", "smooth"];
const TOOLS = ["wall", "trench", "pad"];
const SIZES = [5, 10, 25, 50, 100, 200];
const FIRST = { r: 25, amount: 2, shown: true, water: true, shape: "soft", width: 4, height: 3, slope: 2, flat: false, level: null };   // a new user
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const DAB_MS = 60;
const POND_MS = 8, REST_MS = 10;      // the water is counted in pieces with a rest between them, so the picture goes on

export function createPeskovnik(host) {
  const { view } = host;
  const T = (k, v) => host.t(`peskovnik.${k}`, v);
  const S = createStore({ api: host.api, sandbox: !!host.test, signal: host.signal });   // the user folder (store.js); localStorage was lost
  const K = S.kept("teren", { old: SAVE, join: joinEdits });
  const p0 = load(PREF) || {};
  const st = { op: null, r: SIZES.includes(p0.r) ? p0.r : FIRST.r, amount: p0.amount > 0 ? p0.amount : FIRST.amount, shown: p0.shown !== false,
    water: p0.water !== false, saved: true, unread: false, pond: null, shape: p0.shape === "hard" ? "hard" : "soft", level: null, picking: false,
    tool: null, pts: [], width: p0.width > 0 ? p0.width : FIRST.width, height: p0.height > 0 ? p0.height : FIRST.height,
    slope: p0.slope >= 0 ? p0.slope : FIRST.slope, flat: !!p0.flat };
  const edits = createEdits(), ponds = createPonds(edits);
  let root = null, els = {}, ring = null, pondMesh = null, painting = null, lastDab = 0, guide = null, sharing = false, counting = null, pondT = 0, aroundT = 0;

  if (!document.querySelector("link[data-peskovnik]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/voda-teren/terrain3d/teren/peskovnik.css", dataset: { peskovnik: "1" } }));
  }
  const keepPrefs = () => S.putSoon("teren-prefs", { r: st.r, amount: st.amount, shown: st.shown, water: st.water, shape: st.shape,
    width: st.width, height: st.height, slope: st.slope, flat: st.flat });

  // ------------------------------------------------------------------ the edit layer of the 3D terrain
  function share(bbox, same = false) {                 // same: only shown or hidden, the changes are as they were
    if (st.shown && edits.bbox()) terrainEdits.set(LAYER, { bbox: edits.bbox(), apply: (tile) => edits.apply(tile), each: edits.each });
    else terrainEdits.layers.delete(LAYER);
    if (!bbox) return;
    if (!same) ponds.changed(bbox);
    sharing = true;
    try { terrainEdits.changed(bbox); } finally { sharing = false; }
  }
  const all = () => edits.toJSON(), told = (ok) => { st.saved = ok; paint(); };
  const saveSoon = () => K.saveSoon(all, 400, told);

  // ------------------------------------------------------------------ water: the dips the changes make, filled (fill.js), on the ground as
  // the other mods left it (a road's dam); only the places that changed are counted, in pieces, and the old water stays until the new one is here
  const pond = createWaterMaterial(view.eng);     // the water of »Teren in voda« (watermat.js)
  const pondMat = pond.material;
  view.eng.onTick?.((dt) => (pondMesh && root ? pond.tick(dt) : false));   // the waves move while the panel is open
  function dropPond() {
    if (pondMesh) { view.eng.world.remove(pondMesh); for (const m of pondMesh.children) m.geometry.dispose(); pondMesh = null; }
    st.pond = null;
  }
  function stopCounting() { clearTimeout(pondT); counting = null; }
  function water() {
    stopCounting();
    if (!st.water || !st.shown || !edits.bbox()) { dropPond(); view.eng.markDirty(); paint(); return; }
    const own = !!view.tiles?.tiles?.get;         // else (a view without tiles) the heights have the other mods' changes already
    counting = ponds.count(naturalOf(view.tiles, (E, N) => { const z = view.heightAt(E, N); return z == null ? null : z - edits.delta(E, N); }),
      { others: own ? [...terrainEdits.layers].filter(([id]) => id !== LAYER).map(([, l]) => l) : [], level: (E, N) => view.tiles?.levelAt?.(E, N) ?? 9 });
    pondT = setTimeout(countOn, 0);
  }
  function countOn(whole = false) {
    clearTimeout(pondT);
    try {
      for (const t0 = performance.now(); counting;) {
        const { done, value } = counting.next();
        if (done) { counting = null; showPond(value); } else if (whole !== true && performance.now() - t0 > POND_MS) { pondT = setTimeout(countOn, REST_MS); return; }
      }
    } catch (err) { counting = null; console.error("voda-teren: water of the changed places", err); }
  }
  function showPond(counted) {
    dropPond();
    const w = withoutLakes(counted, owned.lows);
    st.pond = { area: Math.round(w.area), volume: Math.round(w.volume), lakes: w.lakes.length };
    if (w.lakes.length) {
      const f = view.eng.frame;
      pondMesh = new Group();
      pondMesh.name = "Peskovnik voda";
      for (const { g, lvl, mask } of w.lakes) {
        const m = new Mesh(sheetGeometry(g, lvl, mask, (E, N, z) => f.toLocal(E, N, z)).geometry, pondMat);
        m.renderOrder = 5;
        pondMesh.add(m);
      }
      view.eng.world.add(pondMesh);
    }
    view.eng.markDirty();
    paint();
  }

  const ownedOff = owned.on(() => { if (edits.bbox()) water(); });      // 🌊 Gladina took a lake or gave it back
  // another mod changed the ground near a changed place (a road was built): its water is counted again
  const listener = { _reedit(b) { if (!sharing && ponds.changed(b, true)) { clearTimeout(aroundT); aroundT = setTimeout(water, 700); } } };
  terrainEdits.stores.add(listener);

  // ------------------------------------------------------------------ painting
  const ringMat = new LineBasicMaterial({ color: new Color(0xffe066), depthTest: false, transparent: true });
  function showRing(p) {
    if (ring) { view.eng.world.remove(ring); ring.geometry.dispose(); ring = null; }
    if (p && st.op) {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * 2 * Math.PI, E = p.E + st.r * Math.sin(a), N = p.N + st.r * Math.cos(a);
        pts.push(view.eng.frame.toLocal(E, N, (view.heightAt(E, N) ?? p.z ?? 0) + 1));
      }
      ring = new Line(new BufferGeometry().setFromPoints(pts), ringMat);
      ring.renderOrder = 9; ring.frustumCulled = false;
      view.eng.world.add(ring);
    }
    view.eng.markDirty();
  }
  function dab(p) {
    if (!st.shown) { st.shown = true; keepPrefs(); }
    const b = edits.brush(painting.op, { E: p.E, N: p.N, r: st.r, amount: st.amount, level: painting.level, shape: st.shape }, view.heightAt);
    if (b) share(b);
    if (edits.full && !painting.told) { painting.told = true; host.toast(T("full")); }      // once a stroke
  }
  const at = (e) => pickGround(view.eng, view.heightAt, e.clientX, e.clientY);
  const onDown = (e) => {
    if (e.button !== 0 || (!st.op && !st.tool && !st.picking)) return;
    const p = at(e);
    if (!p) return;
    e.stopPropagation(); e.preventDefault();
    if (st.picking) {                                   // 🎯 the level of "Poravnaj" from a click
      st.picking = false;
      st.level = Math.round((view.heightAt(p.E, p.N) ?? p.z) * 10) / 10;
      listen(!!(st.op || st.tool)); paint();
      return;
    }
    if (st.tool) {
      const last = st.pts[st.pts.length - 1];
      if (last && Math.hypot(last.E - p.E, last.N - p.N) < 1.5) { makeShape(); return; }   // a second click: done
      st.pts.push({ E: p.E, N: p.N });
      drawGuide(null); paint();
      return;
    }
    stopCounting();                                     // it goes on after the stroke
    painting = { op: st.op, level: st.op === "flatten" && Number.isFinite(st.level) ? st.level : view.heightAt(p.E, p.N) };
    edits.begin();
    dab(p); lastDab = performance.now();
  };
  const onMove = (e) => {
    if (st.tool) { if (st.pts.length) { const q = at(e); if (q) drawGuide(q); } return; }
    if (!st.op) return;
    const p = at(e);
    showRing(p);
    if (!painting || !p) return;
    e.stopPropagation();
    const now = performance.now();
    if (now - lastDab >= DAB_MS) { lastDab = now; dab(p); }
  };
  function endStroke() {
    if (!painting) return;
    painting = null;
    edits.end();
    saveSoon();
    water();
  }
  const onUp = (e) => {
    if (!painting || e.button !== 0) return;
    e.stopPropagation();
    endStroke();
  };
  const onKey = (e) => {
    if (!root) return;
    // Esc (also the one the windows send when another tool opens, shell/windows.js) puts everything down: a brush that stayed on shaped the ground under the next tool's clicks
    if (e.key === "Escape" && (st.op || st.picking)) { endStroke(); st.op = null; st.picking = false; clearTool(); listen(false); paint(); if (e.isTrusted) { e.preventDefault(); e.stopPropagation(); } return; }
    if (!st.tool) return;
    const tag = (e.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    if (e.key === "Enter") makeShape();
    else if (e.key === "Escape") setTool(null);
    else if (e.key === "Backspace") { st.pts.pop(); drawGuide(null); paint(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  function listen(on) {
    const c = view.eng.canvas;
    window.removeEventListener("keydown", onKey, true);
    if (on) window.addEventListener("keydown", onKey, true);
    c.removeEventListener("pointerdown", onDown, true);
    c.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    if (on) {
      c.addEventListener("pointerdown", onDown, true);
      c.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
    }
    c.classList.toggle("pk-painting", !!on);
    if (!on) showRing(null);
  }
  function setOp(op) { st.op = st.op === op ? null : op; if (st.op) clearTool(); listen(!!(st.op || st.tool)); paint(); }

  // ------------------------------------------------------------------ point tools: wall, trench, pad
  const guideMat = new LineBasicMaterial({ color: new Color(0xffd23a), depthTest: false, transparent: true });
  function drawGuide(extra) {
    if (guide) { view.eng.world.remove(guide); guide.geometry.dispose(); guide = null; }
    const pts = [...st.pts, ...(extra ? [extra] : [])];
    if (st.tool === "pad" && pts.length > 2) pts.push(pts[0]);
    if (pts.length > 1) {
      const f = view.eng.frame;
      const line = [];
      for (let k = 0; k < pts.length - 1; k++) {                 // follow the ground between the points
        const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b.E - a.E, b.N - a.N) / 5));
        for (let q = 0; q <= n; q++) {
          const E = a.E + ((b.E - a.E) * q) / n, N = a.N + ((b.N - a.N) * q) / n;
          line.push(f.toLocal(E, N, (view.heightAt(E, N) ?? 0) + 1));
        }
      }
      guide = new Line(new BufferGeometry().setFromPoints(line), guideMat);
      guide.renderOrder = 9; guide.frustumCulled = false;
      view.eng.world.add(guide);
    }
    view.eng.markDirty();
  }
  function clearTool() { st.tool = null; st.pts = []; drawGuide(null); }
  function setTool(tool) {
    const next = st.tool === tool ? null : tool;
    clearTool();
    st.tool = next;
    if (next) { st.op = null; showRing(null); }
    listen(!!(st.op || st.tool)); paint();
  }
  function shapeLine(tool, pts, opts = {}) {
    if (!st.shown) { st.shown = true; keepPrefs(); }
    edits.begin();
    const b = edits.shapeTool(tool, pts, { width: st.width, height: st.height, slope: st.slope, flat: st.flat,
      level: tool === "pad" && Number.isFinite(st.level) ? st.level : null, ...opts }, view.heightAt);
    edits.end();
    if (b) { share(b); saveSoon(); water(); }
    if (edits.full) host.toast(T("full")); else if (!b) host.toast(T("shape_none"));
    return b;
  }
  function makeShape() {
    if (!st.tool) return null;
    if (st.pts.length < (st.tool === "pad" ? 3 : 2)) { host.toast(T(st.tool === "pad" ? "need_3" : "need_2")); return null; }
    const b = shapeLine(st.tool, st.pts);
    st.pts = []; drawGuide(null); paint();
    return b;
  }

  // ------------------------------------------------------------------ actions (also for the tests)
  function paintLine(op, points, { r = st.r, amount = st.amount } = {}) {
    const keep = { r: st.r, amount: st.amount };
    st.r = r; st.amount = amount;
    painting = { op, level: view.heightAt(points[0].E, points[0].N) };
    edits.begin();
    let box = null;
    for (const p of points) {
      const b = edits.brush(op, { E: p.E, N: p.N, r, amount, level: painting.level }, view.heightAt);
      if (b) { share(b); box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b; }
    }
    edits.end(); painting = null;
    Object.assign(st, keep);
    saveSoon(); water();
    return box;
  }
  const went = (b) => { if (b) { share(b); saveSoon(); water(); } paint(); return b; };
  const undo = () => went(edits.undo()), redo = () => went(edits.redo());
  function clearAll() {
    if (edits.bbox() && root && !confirm(T("clear_ask"))) return null;
    const b = edits.clear();
    share(b);
    K.save(all).then(told);
    water();
    return b;
  }
  function shown(on) { st.shown = !!on; keepPrefs(); share(edits.bbox(), true); water(); }
  function setWater(on) { st.water = !!on; keepPrefs(); water(); }

  // ↶ ↷ 🗑 ↺ (the app's row, web/shared/steps.js; an older app has none): ↶ ↷ go through the strokes on the terrain (own),
  // 🗑 puts the tool and its points away; the changed terrain has its own »Počisti vse«, which asks
  function setChoices(x) {
    const was = { shown: st.shown, water: st.water };
    Object.assign(st, x);
    keepPrefs();
    if (was.shown !== st.shown) share(edits.bbox(), true);
    if (was.shown !== st.shown || was.water !== st.water) water();
    paint();
  }
  const steps = host.steps?.({ get: () => Object.fromEntries(Object.keys(FIRST).map((k) => [k, st[k]])), set: setChoices, first: FIRST,
    own: { undo: () => undo(), redo: () => redo(), can: () => ({ undo: edits.canUndo, redo: edits.canRedo }) },
    clear: () => { st.op = null; st.picking = false; clearTool(); listen(false); paint(); }, isClear: () => !st.op && !st.tool && !st.picking });

  // ------------------------------------------------------------------ the panel
  const num = (v) => (Math.round(v * 10) / 10).toString().replace(".", ",");
  function paint() {
    if (!root) return;
    steps?.note();
    els.ops.forEach(([op, b]) => b.classList.toggle("on", st.op === op));
    els.sizes.forEach(([v, b]) => b.classList.toggle("on", v === st.r));
    els.amount.value = String(st.amount);
    els.amountLab.textContent = T("amount_now", { m: num(st.amount) });
    els.msg.textContent = st.picking ? T("hint_pick") : st.tool ? T(`hint_${st.tool}`, { n: st.pts.length }) : st.op ? T(`hint_${st.op}`) : T("hint_none");
    els.shapes.forEach(([k, b]) => b.classList.toggle("on", st.shape === k));
    els.tools.forEach(([k, b]) => b.classList.toggle("on", st.tool === k));
    els.levelRow.hidden = !(st.op === "flatten" || st.tool === "pad");
    els.level.value = Number.isFinite(st.level) ? String(st.level) : "";
    els.toolBox.hidden = !st.tool;
    els.flatRow.hidden = st.tool === "pad";
    els.heightLab.textContent = st.tool === "trench" ? T("depth") : T("height");
    els.width.value = String(st.width); els.height.value = String(st.height); els.slope.value = String(st.slope);
    els.flat.checked = st.flat;
    els.make.disabled = st.pts.length < (st.tool === "pad" ? 3 : 2);
    els.back.disabled = !st.pts.length;
    els.undo.disabled = !edits.canUndo;
    els.shown.checked = st.shown; els.water.checked = st.water;
    const s = edits.stats();
    els.info.textContent = s.chunks ? T("info", { a: s.area < 1e4 ? `${Math.round(s.area)} m²` : `${num(s.area / 1e4)} ha`, lo: num(s.min), hi: num(s.max) }) : T("info_none");
    els.pond.textContent = st.pond && st.pond.lakes ? T("pond", { a: st.pond.area < 1e4 ? `${st.pond.area} m²` : `${num(st.pond.area / 1e4)} ha`, v: st.pond.volume }) : "";
    els.saved.textContent = st.unread ? T("unread") : st.saved ? "" : T("not_saved");
  }

  function build(embedded = false) {
    const btn = (text, onclick, title = null, cls = "pk-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
    els.ops = OPS.map((op) => [op, btn(T(`op_${op}`), () => setOp(op), T(`op_${op}_title`), "pk-btn pk-main")]);
    els.sizes = SIZES.map((v) => [v, btn(`${v} m`, () => { st.r = v; keepPrefs(); paint(); })]);
    els.amount = h("input", { type: "range", min: "0.2", max: "20", step: "0.2", class: "pk-range",
      oninput: () => { st.amount = Number(els.amount.value); keepPrefs(); paint(); } });
    els.amountLab = h("span", { class: "pk-muted" });
    els.undo = btn(T("undo"), () => undo());
    els.shown = h("input", { type: "checkbox", onchange: () => shown(els.shown.checked) });
    els.water = h("input", { type: "checkbox", onchange: () => setWater(els.water.checked) });
    els.msg = h("div", { class: "pk-msg" });
    els.info = h("div", { class: "pk-muted" });
    els.pond = h("div", { class: "pk-pond" });
    els.saved = h("div", { class: "pk-msg" });
    els.shapes = ["soft", "hard"].map((k) => [k, btn(T(`shape_${k}`), () => { st.shape = k; keepPrefs(); paint(); }, T(`shape_${k}_title`))]);
    els.tools = TOOLS.map((k) => [k, btn(T(`tool_${k}`), () => setTool(k), T(`tool_${k}_title`), "pk-btn pk-main")]);
    els.level = h("input", { type: "number", class: "pk-num", step: "0.1", min: "-100", max: "3000", placeholder: T("level_auto"),
      onchange: () => { const v = parseFloat(els.level.value.replace(",", ".")); st.level = Number.isFinite(v) ? v : null; paint(); } });
    els.levelRow = h("div", { class: "pk-row" }, h("span", { class: "pk-muted" }, T("level")), els.level,
      btn(T("level_pick"), () => { st.picking = true; listen(true); paint(); }, T("level_pick_title")),
      btn("✕", () => { st.level = null; paint(); }, T("level_clear")));
    const numIn = (k, min, max, step) => h("input", { type: "number", class: "pk-num pk-small", min: String(min), max: String(max), step: String(step),
      onchange: (e) => { const v = parseFloat(String(e.target.value).replace(",", ".")); if (Number.isFinite(v)) st[k] = Math.min(max, Math.max(min, v)); keepPrefs(); paint(); } });
    els.width = numIn("width", 1, 100, 0.5); els.height = numIn("height", 0.5, 200, 0.5); els.slope = numIn("slope", 0, 100, 0.5);
    const pair = (name, input) => h("label", { class: "pk-check" }, name, input);      // the name stays with its field when the row breaks
    els.heightLab = h("span", { class: "pk-muted" });
    els.flat = h("input", { type: "checkbox", onchange: () => { st.flat = els.flat.checked; keepPrefs(); } });
    els.flatRow = h("label", { class: "pk-check", title: T("flat_title") }, els.flat, T("flat"));
    els.make = btn(T("make"), () => makeShape(), null, "pk-btn pk-main");
    els.back = btn(T("back"), () => { st.pts.pop(); drawGuide(null); paint(); });
    els.toolBox = h("div", { class: "pk-out" },
      h("div", { class: "pk-row" }, pair(h("span", { class: "pk-muted" }, T("width")), els.width), pair(els.heightLab, els.height)),
      h("div", { class: "pk-row" }, pair(h("span", { class: "pk-muted" }, T("slope")), els.slope), els.flatRow),
      h("div", { class: "pk-row" }, els.make, els.back, btn(T("cancel"), () => setTool(null))));
    const editor = tools.get("urejevalnik-3d");
    root = h("div", { class: embedded ? "pk-panel pk-embed" : "pk-panel" },
      embedded ? null : h("div", { class: "pk-head" }, h("b", {}, T("title")),
        h("span", {}, editor ? btn(T("to_editor"), () => { close(); editor.open("peskovnik"); }, T("to_editor_title")) : null,
          btn("✕", () => close(), T("close"), "pk-btn pk-x"))),
      h("div", { class: "pk-row" }, ...els.ops.map(([, b]) => b)),
      h("div", { class: "pk-row" }, h("span", { class: "pk-muted" }, T("shape")), ...els.shapes.map(([, b]) => b)),
      h("label", { class: "pk-lab" }, T("tools")),
      h("div", { class: "pk-row" }, ...els.tools.map(([, b]) => b)),
      els.msg,
      els.levelRow,
      els.toolBox,
      h("label", { class: "pk-lab" }, T("size")),
      h("div", { class: "pk-row" }, ...els.sizes.map(([, b]) => b)),
      h("label", { class: "pk-lab" }, T("amount")),
      h("div", { class: "pk-row" }, els.amount, els.amountLab),
      h("div", { class: "pk-row" }, steps ? null : els.undo, btn(T("clear"), () => clearAll())),
      h("div", { class: "pk-row" }, h("label", { class: "pk-check" }, els.shown, T("shown")),
        h("label", { class: "pk-check", title: T("water_title") }, els.water, T("water"))),
      els.info, els.pond, els.saved,
      h("p", { class: "pk-help" }, T("help")));
    paint();
    steps?.into(root);
    return root;
  }

  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "peskovnik") close(); }, { signal: host.signal });
  function open(into = null) {
    if (root) close();
    if (into) { into.append(build(true)); return; }
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "peskovnik" }));
    view.el.append(build());
  }
  function close() { if (!root) return; endStroke(); st.op = null; st.picking = false; clearTool(); listen(false); root.remove(); root = null; els = {}; }

  const tools = (globalThis.fapmap3dTools ||= { tools: new Map() }).tools;
  tools.set("peskovnik", { label: T("tab"), mount: (el) => open(el), unmount: () => close() });
  // the mod is switched off: the lidar as it was; the person's changes stay saved
  host.own?.(() => {
    ownedOff(); terrainEdits.stores.delete(listener);
    close(); stopCounting(); clearTimeout(aroundT); dropPond(); tools.delete("peskovnik");
    S.flush();
    if (terrainEdits.layers.has(LAYER)) terrainEdits.remove(LAYER);
  });

  // the changes of the last time come back (the terrain tiles take them as they arrive)
  // (since »Teren in voda« 1.0.0 in the user folder; Peskovnik's localStorage copy is taken over once)
  S.get("teren-prefs", { old: PREF }).then((p) => {
    if (!p || typeof p !== "object") return;
    if (SIZES.includes(p.r)) st.r = p.r;
    for (const k of ["amount", "width", "height"]) if (p[k] > 0) st[k] = p[k];
    if (p.slope >= 0) st.slope = p.slope;
    st.shown = p.shown !== false; st.water = p.water !== false; st.shape = p.shape === "hard" ? "hard" : "soft"; st.flat = !!p.flat;
    paint();
  });
  // (while the user folder does not answer nothing is saved, so the saved changes stay; it is asked again until it does)
  K.load(() => { st.unread = true; paint(); }).then((doc) => {
    if (host.signal?.aborted) return;
    st.unread = false; st.saved = true;
    endStroke();
    // what was changed here before they came, and the strokes of the old mod Peskovnik (made while this one was off), are put on them and saved
    const old = S.old(SAVE), more = [old, edits.toJSON()].filter((d) => Object.keys(d?.chunks || {}).length);
    let b = edits.load(doc);
    K.took(edits.toJSON());
    for (const d of more) b = edits.load(joinEdits(null, d, edits.toJSON())) || b;
    if (more.length) K.save(all).then((ok) => { if (ok && old) S.forget(SAVE); told(ok); }); else S.forget(SAVE);
    if (b) { share(b); if (host.onLoaded) host.onLoaded(() => setTimeout(water, 1500)); else water(); }
    paint();
  }).catch((err) => console.error("voda-teren: the terrain changes were not read", err));
  host.onLoaded?.(() => { if (edits.bbox()) setTimeout(water, 3000); });

  return {
    open, close, toggle: () => (root ? close() : open()), embedded: () => !!root?.classList.contains("pk-embed"),
    paint: paintLine, shape: (tool, pts, opts) => shapeLine(tool, pts, opts), undo, redo, clear: clearAll, water: setWater, shown,
    state: () => (countOn(true), { op: st.op, r: st.r, amount: st.amount, shown: st.shown, water: st.water, bbox: edits.bbox(), stats: edits.stats(),
      pond: st.pond, canUndo: edits.canUndo, layer: terrainEdits.layers.has(LAYER) }),
  };
}
