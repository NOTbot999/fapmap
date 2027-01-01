// What a row of 🧩 Modi opens downwards (user 28. 12. 2026: »Tam so tudi opis in screenshots, mnenja in komentarji, ter tutorial/navodila za uporabo«): the tool itself or the
// slider of a layer, then the description, pictures, how to use it and the opinions. It is made when the row opens and thrown away when it closes.
//
// Contract:
//   openContent(row, env) -> {el, close(), reopen?(): the tool if it is closed, leaveFull?()}   env = {view: "map" | "3d" | "page", on, api, state, bus, t, trial: the tool works here (modparts.js IN_ROW), tool: docks.js rowTool() or null, out: {has(), set(bool)}: the tool has its own window,
//        places: [{text, at, go()}], turnOn(), openOld(): the mod's own window, goView(): to the view where it works, shrink()}
//   partsOf(api, id) -> {layers: [layer], cats: [marker category]}   what a mod adds to ▤ Sloji and 📍 Markerji
//   showParts({api, state}, id)              they are on the map (a mod switched on in its row is seen at once)
//   The slider writes the same state as ▤ Sloji (state.setLayers), so both always show the same.

import { h, clear } from "../shell/dom.js";
import { d96ToWgs84 } from "./coords.js";
import { IN_ROW, setRowPlace } from "./modparts.js";
import { record } from "./modhistory.js";
import { openMod } from "./modlink.js";
import { kindOf } from "./modframe.js";
import { pointSource } from "./sources.js";
import { legendInto } from "../shell/menus.js";
import { previewSrc } from "../library/mods.js";
import { plain } from "../library/facets.js";

const W = "/api/workshop";
export async function partsOf(api, id) {
  const [l, c] = await Promise.all([api.get("/api/layers"), api.get("/api/layers/poi")]);
  return { layers: (l.layers || []).filter((x) => x.mod?.id === id), cats: (c.categories || []).filter((x) => x.mod?.id === id || x.pack === id) };
}

const start = (l) => ({ id: l.id, opacity: l.overlay_opacity ?? l.opacity ?? 0.8, visible: true });      // as ▤ Sloji adds it (shell/menus.js)
const patchLayer = (state, id, v) => state.setLayers({ overlays: state.get("overlays").map((o) => (o.id === id ? { ...o, ...v } : o)) });
const putLayer = (state, l, on) => { const rest = state.get("overlays").filter((o) => o.id !== l.id); state.setLayers({ overlays: on ? [...rest, start(l)] : rest }); };
const putCat = (state, c, on) => { const rest = (state.get("poi") || []).filter((x) => x !== c.id); state.setPoi(on ? [...rest, c.id] : rest); };

export async function showParts({ api, state }, id) {
  const { layers, cats } = await partsOf(api, id);
  for (const l of layers) if (!state.get("overlays").some((o) => o.id === l.id && o.visible !== false)) putLayer(state, l, true);
  for (const c of cats) if (!(state.get("poi") || []).includes(c.id)) putCat(state, c, true);
}

function enlarge(src, name) {
  const close = () => { el.remove(); window.removeEventListener("keydown", key, true); }, key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  const el = h("div", { class: "mrow-zoom", role: "dialog", "aria-label": name, onclick: close }, h("img", { src, alt: name }));
  window.addEventListener("keydown", key, true);
  document.body.append(el);
}

export function openContent(row, env) {
  const { t, api, state, bus } = env, el = h("div", { class: "mrow-open" }), ends = [], name = row.name || row.id;
  let live = true, toolOf = {};
  const act = (text, run, hint) => h("button", { type: "button", class: "mrow-act", title: hint || null, onclick: run }, text), note = (text) => h("p", { class: "modi-note" }, text);
  const box = h("div", { class: "mrow-tool" });

  // ---- a layer or points: shown or not, and how see-through
  async function parts() {
    box.append(note(t("modi.loading_part")));
    let list;
    try { list = await partsOf(api, row.id); } catch (e) { console.error("modopen", e); if (live) clear(box).append(note(t("modi.no_part"))); return; }
    if (!live) return;
    clear(box);
    // shown again as it was: how see-through and in which place among the layers
    const putBack = (l) => { let was = null; return (on) => {
      const now = state.get("overlays"), i = now.findIndex((o) => o.id === l.id);
      if (!on && i >= 0) was = { i, o: now[i] };
      if (on && was && i < 0) state.setLayers({ overlays: now.toSpliced(was.i, 0, { ...was.o, visible: true }) }); else putLayer(state, l, on);
    }; };
    const syncs = [], shown = (text, get, put) => {
      const b = h("input", { type: "checkbox", onchange: () => { const on = b.checked; put(on); record({ id: row.id, text: `${name}: ${t(on ? "modi.shown" : "modi.hidden")}`, undo: () => put(!on), redo: () => put(on) }); } });
      syncs.push(() => { b.checked = get(); });
      return h("label", { class: "mrow-check" }, b, " ", text);
    };
    for (const l of list.layers) {
      const now = () => state.get("overlays").find((o) => o.id === l.id), pct = h("output", {});
      let was = null;
      const line = h("input", { type: "range", min: 0, max: 1, step: 0.05, "aria-label": `${t("modi.opacity")}: ${l.name}`, dataset: { opacity: l.id },
        oninput: () => { was ??= now()?.opacity ?? 1; patchLayer(state, l.id, { opacity: +line.value }); },
        onchange: () => { const from = was, to = +line.value; was = null; if (from === null || from === to) return;
          record({ id: row.id, text: `${name}: ${t("modi.opacity").toLowerCase()} ${Math.round(to * 100)} %`, undo: () => patchLayer(state, l.id, { opacity: from }), redo: () => patchLayer(state, l.id, { opacity: to }) }); } });
      const slider = h("label", { class: "mrow-slider" }, h("span", {}, t("modi.opacity"), pct), line);
      syncs.push(() => { const o = now(); slider.hidden = !o; if (o) { if (document.activeElement !== line || was === null) line.value = o.opacity ?? 1; pct.textContent = `${Math.round((o.opacity ?? 1) * 100)} %`; } });
      box.append(shown(list.layers.length > 1 ? l.name : t("modi.on_map"), () => !!now() && now().visible !== false, putBack(l)), slider);
      const colours = h("div", { class: "menu-legend" });                // what its colours mean; a layer without a legend adds nothing
      box.append(colours);
      legendInto(api, l.id, colours, false);
    }
    for (const c of list.cats) box.append(shown(list.cats.length > 1 ? c.name : t("modi.on_map"), () => (state.get("poi") || []).includes(c.id), (on) => putCat(state, c, on)), ...(env.view === "page" ? [] : [points(c)]));
    const sync = () => { for (const fn of syncs) fn(); };
    ends.push(bus.on("layers:changed", sync), bus.on("poi:changed", sync));
    sync();
  }
  // the points by name, a click goes there
  function points(c) {
    const list = h("div", { class: "mrow-points" }), q = h("input", { type: "search", class: "modi-search", placeholder: t("modi.find_point"), "aria-label": t("modi.find_point"), oninput: () => draw() });
    let all = [];
    const draw = () => {
      const w = plain(q.value.trim()), hits = all.filter((p) => plain(p[2]).includes(w));
      clear(list).append(...hits.slice(0, 8).map((p) => act(p[2], () => bus.emit("view:open", { view: env.view, at: { ...d96ToWgs84(p[0], p[1]), title: p[2], zoom: 15 } }))),
        ...(hits.length > 8 ? [note(t("modi.more_points", { n: hits.length - 8 }))] : hits.length ? [] : [note(t("modi.no_point"))]));
    };
    // a mod may own the category (Gradovi in razvaline): its points come from its source, as on the map (map/markers.js)
    const own = pointSource(c.source), read = own ? Promise.resolve(own.points(c)).then((x) => ({ points: x.map((p) => [p.e, p.n, p.name]) })) : api.get(`/api/map/poi/${encodeURIComponent(c.id)}`);
    read.then((d) => {
      if (!live) return;
      all = (d.points || []).filter((p) => p[2] && p[2] !== c.name).sort((a, b) => /^\d/.test(a[2]) - /^\d/.test(b[2]) || a[2].localeCompare(b[2], "sl", { numeric: true }));      // »1. slap« says little: after the names
      draw();
    }).catch((e) => { console.error("modopen", e); list.append(note(t("modi.no_part"))); });
    return h("div", {}, q, list);
  }

  // ---- the tool itself
  function tool() {
    const place = h("div", { class: "mrow-place-of", dataset: { rowTool: row.id } }), bar = h("div", { class: "mrow-bar" });
    let out = false, full = null, wait = 0;
    const inside = () => !!env.tool?.el && place.contains(env.tool.el);
    const paint = () => {
      if (!live) return;
      const open = !!env.tool?.isOpen(), at = open && inside() ? "in" : open ? "out" : "shut";
      if (!open && full) leaveFull();
      if (bar.dataset.at === at) return;
      bar.dataset.at = at;
      place.hidden = at !== "in";
      clear(bar).append(...(at === "in" ? [act(`⤢ ${t("modi.big")}`, big, t("modi.big_hint")), act(`⛶ ${t("modi.full")}`, toFull, t("modi.full_hint"))]
        : at === "out" ? [note(t("modi.is_big")), act(`↩ ${t("modi.back_in")}`, enter)] : [act(t("modi.open_tool"), enter)]));
    };
    function enter() {
      out = false;
      env.out.set(false);
      leaveFull();
      setRowPlace(env.view, row.id, place);
      let ok = false;
      try { ok = !!env.tool?.open(place); } catch (e) { console.error("modopen", row.id, e); }
      paint();
      return ok;
    }
    function big() { out = true; env.out.set(true); setRowPlace(env.view, row.id, null); env.tool.big(); setTimeout(paint, 0); }
    // over the whole page with CSS (requestFullscreen does not work for an element on every phone)
    function toFull() {
      const what = place;
      full = h("div", { class: "mrow-full", role: "dialog", "aria-label": name }, h("div", { class: "mrow-full-head" }, h("b", {}, `${row.icon || "🧩"} ${name}`), act(`✕ ${t("modi.leave_full")}`, () => leaveFull())));
      full.home = what.parentNode; full.next = what.nextSibling;
      full.append(what);
      full.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); leaveFull(); } }, true);
      (env.root || document.body).append(full);
      full.querySelector("button").focus();
    }
    function leaveFull() {
      if (!full) return;
      const f = full;
      full = null;
      f.home.insertBefore(place, bar.parentNode === f.home ? bar : null);
      f.remove();
    }
    const seen = new MutationObserver(() => { clearTimeout(wait); wait = setTimeout(paint, 0); });
    seen.observe(place, { childList: true, attributes: true, attributeFilter: ["hidden"], subtree: true });
    const timer = setInterval(paint, 1000);                              // a window of its own is closed elsewhere
    box.append(place, bar);
    ends.push(() => { seen.disconnect(); clearInterval(timer); leaveFull(); setRowPlace(env.view, row.id, null); if (!out || !env.tool?.isOpen()) env.tool?.close(); });
    toolOf = { leaveFull: () => leaveFull(), reopen: () => { if (!env.tool?.isOpen()) enter(); } };
    ends.push(bus.on("view:open", () => leaveFull()));                   // the place it leads to is under the full screen
    // when the row stands in the page; its hook may be a moment behind the switch
    const from = Date.now(), first = () => { if (!live) return; if (env.out.has() && env.tool?.isOpen()) { out = true; paint(); return; } if (place.isConnected && env.tool && enter()) return; if (Date.now() - from < 6000) setTimeout(first, 200); else paint(); };
    setTimeout(first, 0);
  }

  const places = () => (env.places.length ? h("div", { class: "mrow-where" }, env.places.map((p) => (p.go ? h("button", { type: "button", class: "mrow-place", title: p.hint || null, dataset: { place: p.at || "" }, onclick: p.go }, p.text) : h("span", { class: "mrow-place" }, p.text)))) : null);
  // points (row.kind) are shown and found in the row, all of them; a layer still opens ▤ Sloji, but for the trial
  const plainLayer = (row.adds || []).includes("layer") && !(row.hooks || []).length;
  if (env.view === "page" && env.on && !plainLayer) box.append(act(t("modi.open_in", { view: t(`modi.view.${env.away}`) }), env.goView));
  else if (!env.on) box.append(note(t("modi.is_off")), act(t("modi.turn_on"), env.turnOn));
  else if (plainLayer && (IN_ROW.has(row.id) || row.kind === "point")) { parts(); if (env.view !== "page" && env.places.length) el.append(places()); }
  else if (IN_ROW.has(row.id)) tool();
  else if (kindOf(row) === "game") { /* its button Odpri is in the row */ }
  else box.append(act(t("modi.act.open"), env.openOld, t("modi.open_mod", { name })), places() || "");
  if (box.childNodes.length) el.prepend(box);

  // ---- about it
  const part = (key, sign, open, ...nodes) => h("details", { class: "mrow-more", open: open || null, dataset: { part: key } }, h("summary", {}, `${sign} ${t(`modi.part.${key}`)}`), ...nodes);
  const src = previewSrc(row);
  el.append(part("about", "📖", true, h("p", {}, row.description || t("modi.no_text")), row.includes?.length ? h("ul", {}, row.includes.map((x) => h("li", {}, x))) : ""));
  if (src) el.append(part("pictures", "🖼", env.view === "page", h("button", { type: "button", class: "mrow-shotbig", title: t("modi.enlarge"), onclick: () => enlarge(src, name) }, h("img", { src, alt: name, loading: "lazy" }))));
  if (IN_ROW.has(row.id)) el.append(part("guide", "🎓", false, h("ol", {}, t(`modi.guide.${row.id}`).split("\n").map((x) => h("li", {}, x)))));
  const said = h("div", {}), more = part("opinions", "⭐", false, said, act(t("modi.rate"), () => openMod(bus, { id: row.id, name }), t("modi.rate_hint")));
  more.addEventListener("toggle", () => {
    if (!more.open || said.childNodes.length) return;
    said.append(note(t("modi.loading_part")));
    api.get(`${W}/items/${encodeURIComponent(row.id)}/ratings`).then((r) => {
      const all = r.reviews || [];
      clear(said).append(...(all.length ? all.map((x) => h("div", { class: "mrow-opinion" }, h("b", {}, x.user), ` ${"★".repeat(x.stars)}${"☆".repeat(5 - x.stars)}`, h("div", {}, x.review))) : [note(t("modi.no_opinion"))]));
    }).catch(() => { clear(said).append(note(t("modi.opinions_net"))); });
  });
  el.append(more);
  el.append(h("button", { type: "button", class: "mrow-act mrow-up", onclick: env.shrink }, `▲ ${t("modi.less")}`));
  return { el, ...toolOf, close() { if (!live) return; live = false; for (const fn of ends) try { fn?.(); } catch (e) { console.error("modopen", row.id, e); } el.remove(); } };
}
