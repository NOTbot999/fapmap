// 📋 Vklopljeno: everything that is on the map now, in one list (user 25. 12. 2026: »rabil bi gumb za brisanje oziroma reset.
// preveč točk in layerjev in oznak je trenutno in ne vem kje je kateri vklopljen«). It grew out of 📋 Legenda (user 14. 12. 2026:
// "Pogrešam legenda gumb v 2D in 3D zemljevidu"): the layers still carry their legend, the same as ⓘ in ▤ Sloji (menus.js).
// Every line has × (off the map) and its name opens the place where it was switched on; 🧹 clears all of it, ↶ brings the last
// step back. Nothing is ever deleted: drawings and tracks are only hidden, what a mod drew comes back when the mod is used.
// One window per view (2D map, Slovenija 3D); filter3d leaves out what 3D cannot show. It follows the changes while open.
//
// Contract: createLegend({api, bus, state, host, filter3d, onToggle(open), onCount(n), parts(), openMenu(kind, id)}) -> {toggle(), open(), close(), isOpen(), changed()}
//   parts() -> [{key, icon, name, where, off(), on(), open?()}]   what the view shows besides the shared layers and markers
//              (view.js: lidar findings, tracks, drawings, the route, the pin, what mods drew); where: the name of its place
//   changed()  something of parts() came or went: the number and, when open, the list
//   onCount(n) how many things are on, without the base map

import { h, clear } from "./dom.js";
import { layersById, legendInto } from "./menus.js";
import { t } from "../shared/texts.js";
import { runningNow } from "../shared/extensions.js";
import { allModsOff } from "../shared/modswitch.js";

export function createLegend({ api, bus, state, host, filter3d = false, onToggle = () => {}, onCount = () => {}, parts = () => [], openMenu = null }) {
  let el = null, doc = null, poi = null, seq = 0, counted = 0, drawn = "", mods = 0, running = 0, note = "";
  const steps = [];                          // what ↶ does: each brings one × or 🧹 back

  const off = (o) => o.visible !== false;
  const fits = (l) => l && (filter3d ? l.in3d !== false : l.in2d !== false);

  // what is on now: [{key, kind, icon, name, layer?, off(), on(), open()}], the base apart
  function items() {
    const byId = layersById(doc?.layers || [], state.get("overlays") || []), cats = new Map((poi?.categories || []).map((c) => [c.id, c]));
    const layers = [...(state.get("overlays") || [])].reverse().filter(off).filter((o) => fits(byId.get(o.id))).map((o) => ({ key: `layer:${o.id}`, kind: "layers",
      name: byId.get(o.id).name, layer: byId.get(o.id), off: () => dropLayers([o.id]), open: openMenu && (() => openMenu("layers", o.id)) }));
    const marks = (state.get("poi") || []).filter((id) => cats.has(id)).map((id) => ({ key: `poi:${id}`, kind: "poi", icon: cats.get(id).emoji || "📍",
      name: cats.get(id).name, off: () => dropPoi([id]), open: openMenu && (() => openMenu("poi", id)) }));
    return [...layers, ...marks, ...parts().map((p) => ({ ...p, kind: "parts" }))];
  }

  function dropLayers(ids) {
    const was = state.get("overlays"), gone = was.filter((o) => ids.includes(o.id));
    if (!gone.length) return () => {};
    state.setLayers({ overlays: was.filter((o) => !ids.includes(o.id)) });
    // back to its place; what was switched on meanwhile stays
    return () => { const now = state.get("overlays"); state.setLayers({ overlays: [...was.map((o) => now.find((x) => x.id === o.id) || (gone.includes(o) ? o : null)).filter(Boolean), ...now.filter((o) => !was.some((x) => x.id === o.id))] }); };
  }
  function dropPoi(ids) {
    const was = state.get("poi"), gone = was.filter((c) => ids.includes(c));
    if (!gone.length) return () => {};
    state.setPoi(was.filter((c) => !ids.includes(c)));
    return () => state.setPoi([...new Set([...state.get("poi"), ...gone])]);
  }

  async function take(list) {
    if (!list.length) return;
    const ids = (kind) => list.filter((i) => i.kind === kind).map((i) => i.key.slice(i.key.indexOf(":") + 1));
    const back = [dropLayers(ids("layers")), dropPoi(ids("poi"))];
    for (const p of list.filter((i) => i.kind === "parts")) { try { await p.off(); back.push(p.on); } catch (e) { console.error("shown", p.key, e); } }
    steps.push({ n: list.length, back });
    note = t(list.length > 1 ? "shown.cleared" : "shown.cleared_one", { n: list.length, name: list[0].name });
    changed(true);
  }
  async function undo() {
    const s = steps.pop();
    if (!s) return;
    for (const fn of s.back) { try { await fn?.(); } catch (e) { console.error("shown", e); } }
    note = "";
    changed(true);
  }

  async function modsOff() {
    if (!window.confirm(t("shown.mods_confirm", { n: running }))) return;
    try { const r = await allModsOff(api); if (r) note = t("shown.mods_done", { n: r.n }) + (r.kept.length ? ` ${t("shown.mods_kept", { list: r.kept.join(", ") })}` : ""); } catch (e) { note = String(e?.message || e); }
    changed(true);
  }

  // the lists of layers and markers, read once until a mod comes or goes; a failed read is not kept: asked again at the next change or click
  async function read() {
    const none = () => null;
    if (!doc) doc = await api.get("/api/layers").catch(none);
    if (!poi && (state.get("poi") || []).length) poi = await api.get("/api/layers/poi").catch(none);
  }

  async function render(force = false) {
    const my = ++seq;
    await read();
    if (my !== seq) return;
    const run = runningNow();
    running = run.length;
    mods = run.filter(({ ext }) => ext.ticked !== false || ext.via?.length).length;      // not the guests: opened once in 🧩 Modi, never switched on
    const list = items();
    if (list.length !== counted) onCount(counted = list.length);
    if (!el) return;
    const byId = new Map((doc?.layers || []).map((l) => [l.id, l])), base = byId.get(state.get("base"));
    const look = JSON.stringify([!!doc, state.get("base"), list.map((i) => [i.key, i.name]), note, steps.length, mods, running]);
    if (!force && look === drawn) return;                                  // the same as on the screen: the legends are not asked again
    drawn = look;
    const box = h("div", { class: "menu-list" }), scroll = el.querySelector?.(".menu-list")?.scrollTop || 0;
    clear(el).append(
      h("div", { class: "menu-head" }, h("b", {}, `📋 ${t("shown.title")}`),
        h("button", { type: "button", class: "x", title: t("shown.close"), "aria-label": t("shown.close"), onclick: () => api_.close() }, "×")),
      h("div", { class: "shown-tools" },
        h("button", { type: "button", class: "menu-small shown-clear", disabled: !list.length, title: t("shown.clear_title"), onclick: () => take(items()) }, `🧹 ${t("shown.clear")}`),
        steps.length ? h("button", { type: "button", class: "menu-small shown-back", title: t("shown.back_title"), onclick: () => undo() }, `↶ ${t("shown.back")}`) : null),
      ...(note ? [h("p", { class: "shown-note", role: "status" }, note)] : []),
      box);
    if (!doc) {
      box.append(h("p", { role: "alert" }, t("menus.failed")), h("button", { type: "button", class: "menu-small", onclick: () => render(true) }, t("menus.retry")));
      return;
    }
    if (!list.length) box.append(h("small", { class: "muted" }, t("shown.none")));
    for (const [kind, title] of [["layers", t("menus.layers")], ["poi", t("menus.poi")], ["parts", t("shown.others")]]) {
      const some = list.filter((i) => i.kind === kind);
      if (some.length) box.append(h("div", { class: "menu-section shown-group", dataset: { group: kind } }, h("div", { class: "menu-title" }, `${title} (${some.length})`), some.map(row)));
    }
    if (fits(base)) box.append(h("div", { class: "menu-section shown-group", dataset: { group: "base" } }, h("div", { class: "menu-title" }, t("shown.base")), h("div", { class: "shown-base" }, base.name)));
    if (running) box.append(h("div", { class: "shown-mods" }, h("span", {}, `🧩 ${t("shown.mods", { n: mods })}`),
      h("button", { type: "button", class: "menu-small", title: t("shown.mods_title"), onclick: () => modsOff() }, t("shown.mods_off"))));
    // the legends last: the list of what is on stays short, whatever the layers explain
    const told = [...list.filter((i) => i.layer).map((i) => i.layer), ...(fits(base) ? [base] : [])];
    if (told.length) box.append(h("div", { class: "menu-section shown-legends" }, h("div", { class: "menu-title" }, t("shown.legend")), told.map(legendOf)));
    box.scrollTop = scroll;
  }

  function row(i) {
    const name = `${i.icon ? `${i.icon} ` : ""}${i.name}`;
    const line = h("div", { class: "shown-row", dataset: { shown: i.key } },
      i.open ? h("button", { type: "button", class: "shown-name", title: t("shown.open", { name: i.name }), onclick: () => i.open() }, h("span", {}, name), i.where ? h("small", {}, i.where) : null)
        : h("span", { class: "shown-name" }, h("span", {}, name), i.where ? h("small", {}, i.where) : null),
      h("button", { type: "button", class: "shown-off", title: t("shown.off", { name: i.name }), "aria-label": t("shown.off", { name: i.name }), onclick: () => take([i]) }, "×"));
    return line;
  }

  // a source without a legend has no line here; a drawn layer (a mod's GeoJSON) has no picture: its line colour is its legend
  function legendOf(layer) {
    const colour = layer.style?.colour || layer.style?.color;
    const slot = h("div", { class: "menu-legend" }, colour ? h("div", { class: "menu-legend-item" }, h("span", { class: "legend-swatch", style: `background:${colour}` })) : h("small", { class: "muted" }, "…"));
    const row = h("div", { class: "legend-row", dataset: { id: layer.id } }, h("div", { class: "shown-base" }, layer.name), slot);
    if (!colour) legendInto(api, layer.id, slot, false, filter3d ? "3d" : "map").then(() => { if (slot.childElementCount) return; const all = row.parentElement; row.remove(); if (all && !all.querySelector(".legend-row")) all.remove(); });
    return row;
  }

  let soon = null;
  function changed(now = false) {
    clearTimeout(soon);
    if (now) render(); else soon = setTimeout(render, 250);
  }

  const api_ = {
    isOpen: () => !!el,
    changed: () => changed(),
    open() {
      if (el) return;
      el = h("div", { class: "shared-menu legend-panel", id: "legend-panel", role: "dialog", "aria-label": t("shown.title") });
      (host || document.body).append(el);
      onToggle(true);
      render(true);
    },
    close() { el?.remove(); el = null; note = ""; drawn = ""; onToggle(false); },
    toggle() { if (el) api_.close(); else api_.open(); },
  };
  for (const ev of ["layers:changed", "poi:changed"]) bus.on(ev, () => changed(true));
  bus.on("workshop:installed", () => { doc = poi = null; changed(); });     // a mod's layer came or went
  changed();
  return api_;
}
