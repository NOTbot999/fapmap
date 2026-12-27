// Lakes with their own level in the tab 🌊 Gladina (Teren in voda 1.5.0; user 25. 12. 2026: "manjši vodni kvadrati kot v gladini, le da so postavljeni
// po nadmorski višini manjšega območja … bi delovali za zajezitev?"). A square of water would stand in the air at its sides, so it is a lake instead: a
// click in the valley, the water fills only what it really reaches from there and stops at the slopes, a wall of 🏖 Teren or a road's bank. The counting
// is the one of 🧱 Napolni jez (reka/jez.js, lake.js); here are several of them, each with a level of its own, kept in the user folder.
//
// The highest level is the lowest place of the rim (an orange mark shows it when the lake is full): any more would run over it. A lake without a chosen
// level is full, also after its wall was made higher. The changed ground is counted again; a lake far from the camera waits until the camera comes near.
// Every count is judged, not only that of a new lake: when the wall is gone the water would run on into some other hollow kilometres down the valley. Then
// there is no water, but the place and its level stay in the list until the wall is back.
//
// Contract:
//   const J = createLakes({view, host, T, onChange(), waves() -> bool})     T(key, vars): the texts "gladina.lake_…"
//   J.set([{id, E, N, level | null}])  J.list() -> the same (what is saved)   J.pick(on)  J.picking   J.count
//   J.build() -> the element of the panel (J.unbuild() when the panel closes)   J.tick(dt, open) -> bool (redraw)   J.under(E, N, z) -> in the water
//   J.state() -> [{id, level, busy, lost, top, bottom, area, volume …}] (reka/jez.js state; lost: the water does not stop there)   J.add({E, N}) -> Promise   J.dispose()
//   near(lake, {E, N, z}) -> close enough to be counted (pure)
//   lakesOf(saved) -> the lakes of a saved list that can be used;   joinLakes(was, mine, stored) -> store.js joinLists by place; two windows may give two
//          lakes the same number: the one that came later gets the next free one (pure)

import { h } from "/shell/dom.js";
import { BufferGeometry, Color, Line, LineBasicMaterial, LineLoop, Group } from "/terrain3d/three.js";
import { pickGround } from "/terrain3d/pick.js";
import { terrainEdits } from "/terrain3d/tiles.js";
import { createJez } from "../reka/jez.js";
import { createHeights } from "../reka/heights.js";
import { createRunner } from "../reka/run.js";
import { joinLists } from "../store.js";
import { createWaterMaterial } from "../watermat.js";
import { parseLevel } from "./level.js";
import { owned } from "./owned.js";

export const MAX_LAKES = 12, NEAR_M = 40000, LATE_S = 15;
const WAY_M = 500, WALL_WAY_M = 5000;      // a dip further down the valley than this is not what was clicked; a dam's lake may be further
export const near = (l, c) => Math.hypot(l.E - c.E, l.N - c.N, Math.max(0, c.z)) < NEAR_M;
const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString("sl-SI");
export const lakesOf = (saved) => (Array.isArray(saved) ? saved : []).filter((l) => Number.isFinite(l?.E) && Number.isFinite(l?.N)).map(({ id, E, N, level = null }) => ({ id, E, N, level }));
export function joinLakes(was, mine, stored) {
  const all = joinLists(was, mine, lakesOf(stored), (l) => `${l.E},${l.N}`), used = new Set();
  let top = Math.max(0, ...all.map((l) => l.id || 0));
  return all.map((l) => { const id = l.id > 0 && !used.has(l.id) ? l.id : ++top; used.add(id); return { ...l, id }; });
}

export function createLakes({ view, host, T, onChange, waves }) {
  const eng = view.eng, lakes = [], mark = new Group();
  let run = null, heights = null, water = null, box = null, msg = null, note = "", picking = false, again = null, line = Promise.resolve(), clock = 0;
  mark.name = "Rob jezera";
  eng.world.add(mark);
  const orange = new LineBasicMaterial({ color: new Color(0xff8a1f), depthTest: false, transparent: true });
  const tools = () => { run ||= createRunner(); heights ||= createHeights(view, host.bus); water ||= createWaterMaterial(eng); };
  const camera = () => eng.frame.toEN(eng.camera.position);
  const list = () => lakes.map(({ id, E, N, level }) => ({ id, E, N, level }));

  function make({ id, E, N, level = null }) {
    tools();
    const l = { id, E, N, level, asked: false, due: false, bad: false, late: false, wait: 0, twin: 0, els: null };
    l.jez = createJez({ view, eng, run, heights, material: water.material, onChange: () => paint(l) });
    l.jez.hold(level);
    lakes.push(l);
    return l;
  }
  // one after another: each may read a hundred square kilometres of heights
  const fill = (l) => {
    l.asked = l.due = true;
    return (line = line.then(() => (lakes.includes(l) ? l.jez.fill({ E: l.E, N: l.N }) : null)).then((s) => {
      l.due = l.bad = false; l.twin = 0;
      l.late = !!s?.late;                                  // the heights did not come: asked again after a while, not judged
      if (l.late) { l.asked = false; l.wait = LATE_S; paint(l); return s; }
      // of two lakes in one hollow the one counted first stays; those that still wait hold an old result
      l.twin = (s?.low && lakes.find((o) => o !== l && !o.due && same(o.jez.state()?.low, s.low, s.cell))?.id) || 0;
      l.bad = !s || s.none || puddle(s) || s.way > (s.wall ? WALL_WAY_M : WAY_M) || !!l.twin;
      if (l.bad) l.jez.clear();
      changed();
      return s;
    }, (err) => { l.due = false; console.error("voda-teren: jezero", err); return null; }));
  };

  // what the other tools see: the dips of 🏖 Teren leave these lakes alone (owned.js)
  function changed() {
    owned.set(lakes.map((l) => l.jez.state()?.low).filter(Boolean));
    marks();
    eng.markDirty();
  }
  function drop(l) { l.jez.clear(); lakes.splice(lakes.indexOf(l), 1); }

  function set(next) {
    for (const l of [...lakes]) if (!next.some((x) => x.id === l.id && x.E === l.E && x.N === l.N)) drop(l);
    for (const x of next.slice(0, MAX_LAKES)) {
      const l = lakes.find((o) => o.id === x.id);
      if (!l) make(x); else if (l.level !== (x.level ?? null)) level(l, x.level ?? null);
    }
    lakes.sort((a, b) => a.id - b.id);
    changed(); redraw();
  }
  function level(l, m) { l.level = m; l.jez.hold(m); marks(); paint(l); }

  const puddle = (s) => !s.wall && s.top - s.bottom < 2 && s.whole < 5000;      // an open valley has many of these: not the lake that was meant
  const same = (a, b, cell) => !!a && Math.hypot(a.E - b.E, a.N - b.N) < 40 + 2 * cell;
  async function add(p) {
    if (lakes.length >= MAX_LAKES) { say(T("lake_many", { n: MAX_LAKES })); return null; }
    const l = make({ id: 1 + Math.max(0, ...lakes.map((o) => o.id)), E: Math.round(p.E * 10) / 10, N: Math.round(p.N * 10) / 10 });
    say(""); redraw();
    const s = await fill(l);
    if (!lakes.includes(l)) return null;
    if (l.late) { drop(l); changed(); redraw(); say(T("lake_late")); return null; }
    if (!s || l.bad) { drop(l); changed(); redraw(); say(l.twin ? T("lake_twin", { n: l.twin }) : T("lake_none")); return null; }
    onChange();
    return l;
  }

  // ------------------------------------------------------------------ the click
  let downAt = null;
  const onDown = (e) => { if (e.button === 0) downAt = [e.clientX, e.clientY]; };
  const onUp = (e) => {
    if (!downAt || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    downAt = null;
    if (moved > 5) return;                                      // the view was turned
    e.stopPropagation();
    const p = pickGround(eng, view.heightAt, e.clientX, e.clientY);
    if (!p) { say(T("no_ground")); return; }
    pick(false);
    add(p);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); pick(false); } };
  function pick(on) {
    if (picking === !!on) return;
    picking = !!on;
    const c = eng.canvas, f = picking ? "addEventListener" : "removeEventListener";
    c[f]("pointerdown", onDown, true); c[f]("pointerup", onUp, true); window[f]("keydown", onKey, true);
    c.classList.toggle("gl-picking", picking);
    say(picking ? T("lake_click") : "");
    redraw();
  }

  // ------------------------------------------------------------------ the lowest place of the rim, while the panel is open
  function marks() {
    for (const o of [...mark.children]) { mark.remove(o); o.geometry.dispose(); }
    if (!box) return;
    for (const l of lakes) {
      const s = l.jez.state();
      if (!s?.rim || s.none || s.level < s.top - 0.05) continue;
      const { E, N } = s.rim, at = (e, n, z) => eng.frame.toLocal(e, n, z), r = Math.max(8, s.cell * 2), ring = [];
      for (let i = 0; i < 40; i++) { const a = (i / 40) * 2 * Math.PI; ring.push(at(E + r * Math.cos(a), N + r * Math.sin(a), s.top + 0.5)); }
      const o = [new LineLoop(new BufferGeometry().setFromPoints(ring), orange), new Line(new BufferGeometry().setFromPoints([at(E, N, s.top), at(E, N, s.top + 40)]), orange)];
      for (const x of o) { x.renderOrder = 9; x.frustumCulled = false; mark.add(x); }
    }
  }

  // ------------------------------------------------------------------ the panel
  const say = (text) => { note = text; if (msg) { msg.textContent = text; msg.hidden = !text; } };
  const vol = (v) => (v >= 1e6 ? T("lake_mio", { v: fmt(v / 1e6, v < 1e7 ? 1 : 0) }) : `${fmt(Math.round(v / 100) * 100)} m³`);
  const area = (a) => (a >= 1e4 ? `${fmt(a / 1e4, a < 1e5 ? 1 : 0)} ha` : `${fmt(a)} m²`);
  function row(l) {
    const btn = (text, onclick, title, cls = "gl-btn") => h("button", { type: "button", class: cls, title, onclick }, text), e = (l.els = {});
    const put = (m) => { const s = l.jez.state(); level(l, s?.top != null && m >= s.top - 0.005 ? null : m); if (s?.top != null && m > s.top + 0.05) { l.over = true; paint(l); } onChange(); };
    e.num = h("input", { class: "gl-num gl-mini", type: "text", inputmode: "decimal", onchange: () => { const v = parseLevel(e.num.value); if (v !== null) put(v); else paint(l); },
      onkeydown: (ev) => { if (ev.key === "Enter") e.num.blur(); ev.stopPropagation(); }, onkeyup: (ev) => ev.stopPropagation() });
    e.bar = h("input", { class: "gl-slider", type: "range", min: "0", max: "1000", step: "1", title: T("lake_bar"),
      oninput: () => { const s = l.jez.state(), v = Number(e.bar.value) / 1000; l.over = false; if (s?.top != null) level(l, v >= 1 ? null : Math.round((s.bottom + v * (s.top - s.bottom)) * 10) / 10); }, onchange: () => onChange() });
    e.info = h("div", { class: "gl-small" }); e.more = h("div", { class: "gl-small" });
    e.full = btn(T("lake_full"), () => { l.over = false; level(l, null); onChange(); }, T("lake_full_title"));
    return h("div", { class: "gl-lake" },
      h("div", { class: "gl-row" }, h("b", {}, T("lake_n", { n: l.id })), e.num, h("span", { class: "gl-unit" }, T("unit")), h("span", { class: "gl-gap" }), e.full,
        btn("✕", () => { drop(l); changed(); redraw(); onChange(); }, T("lake_drop"), "gl-btn gl-x")), e.bar, e.info, e.more);
  }
  function paint(l) {
    const e = l.els, s = l.jez.state();
    if (!box || !e) return;
    const ok = s?.top != null;
    e.bar.disabled = e.num.disabled = e.full.disabled = !ok;
    if (ok) {
      if (document.activeElement !== e.num) e.num.value = fmt(s.level, 1);
      e.bar.value = String(Math.round((1000 * (s.level - s.bottom)) / Math.max(0.01, s.top - s.bottom)));
      e.full.classList.toggle("on", l.level === null);
    }
    const full = ok && s.level > s.top - 0.05;
    e.info.textContent = !l.asked ? (l.late ? T("lake_late") : T("lake_far")) : s?.busy ? T("lake_busy", { p: Math.round((s.progress || 0) * 100) }) : !ok ? (l.twin ? T("lake_twin", { n: l.twin }) : T("lake_lost"))
      : `${area(s.area)} · ${vol(s.volume)} · ${T("lake_deep", { d: fmt(s.depth, 1) })}`;
    e.more.textContent = !ok || s.busy ? "" : [l.over && full ? T("lake_over", { z: fmt(s.top, 1) }) : full ? T("lake_rim", { z: fmt(s.top, 1) }) : "",
        s.cut ? T("lake_cut") : "", s.outside ? T("lake_outside") : ""].filter(Boolean).join(" ");
  }
  function redraw() {
    if (!box) return;
    box.replaceChildren(h("div", { class: "gl-row" }, h("button", { type: "button", class: `gl-btn gl-main${picking ? " on" : ""}`, title: T("lake_new_title"), onclick: () => pick(!picking) }, T("lake_new"))),
      (msg = h("div", { class: "gl-info", hidden: !note }, note)), ...lakes.map(row));
    lakes.forEach(paint);
  }
  function build() { box = h("div", { class: "gl-lakes" }); redraw(); marks(); return box; }
  function unbuild() { pick(false); box = msg = null; note = ""; for (const l of lakes) l.els = null; marks(); }

  // the ground changed (a wall, a road, a crater): the lakes there are counted again
  const listener = { _reedit(b) {
    const hit = lakes.filter((l) => l.asked && meets(l, b));
    if (!hit.length) return;
    for (const l of hit) l.stale = true;
    clearTimeout(again);
    again = setTimeout(() => { for (const l of lakes) if (l.stale) { l.stale = false; fill(l); } }, 700);
  } };
  const meets = (l, b) => {
    const g = l.jez.grid, s = g ? (g.nx - 1) * g.cell : 0, a = g ? [g.E0, g.N0, g.E0 + s, g.N0 + s] : [l.E - 5000, l.N - 5000, l.E + 5000, l.N + 5000];
    return !(b[2] < a[0] || b[0] > a[2] || b[3] < a[1] || b[1] > a[3]);
  };
  terrainEdits.stores.add(listener);

  return {
    set, list, add, pick, build, unbuild,
    get count() { return lakes.length; },
    get picking() { return picking; },
    state: () => lakes.map((l) => ({ id: l.id, wanted: l.level, asked: l.asked, lost: l.bad, ...l.jez.state() })),
    level(id, m) { const l = lakes.find((o) => o.id === id); if (l) { level(l, m); onChange(); } },
    under(E, N, z) { return lakes.some((l) => { const s = l.jez.state(); return s?.level != null && z < s.level && l.jez.depthAt(E, N) > 0; }); },
    tick(dt, open) {
      if ((clock += dt) > 1) { clock = 0; const c = camera(); for (const l of lakes) if (!l.asked && near(l, c) && !(l.wait-- > 0)) fill(l); }
      return !!(open && lakes.length && waves() && water?.tick(dt));
    },
    dispose() {
      pick(false); clearTimeout(again); terrainEdits.stores.delete(listener);
      for (const l of [...lakes]) drop(l);
      owned.set([]);
      box = null; marks(); eng.world.remove(mark); orange.dispose();
      water?.dispose(); run?.close(); heights?.dispose();
      water = run = heights = null;
    },
  };
}
