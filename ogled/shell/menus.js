// The shared Sloji (layers) and Markerji (markers, points of interest) menus. They change the shared state, which
// sends "layers:changed" / "poi:changed" on the bus, so the map and the 3D view show the same things.
// Layers (SPEC A "Layer panel"): base map (with pictures), active layers (show/hide, opacity, legend, drag to
// reorder: the top of the list is drawn on top), favourites, all layers by category with a search that counts the
// matches and a clear button, list or picture view. A layer's description is only its tooltip (user 25. 12. 2026: "dovolj je v mod
// library"). Markers: the kinds in groups with "Vklopi vse / Izklopi vse" (no big buttons of sets any more, user 25. 12. 2026).
// Favourites and the view mode are kept in the shared settings ("layers": {favourites, view, showLegends}).
// Old versions of a layer (app/core/versions.py; managed on the map): under ⓘ of an active layer and "Različice podlage"
// under the base maps: the dated versions (show one as a layer "<id>@<version>", ◐ compare it with the map, delete),
// "Shrani različico zdaj" (the view at a few zooms and the offline areas) and "Preveri vir zdaj".
//
// Slovenija 3D (versions3d): "🕘 Različica: zdaj / 2026-…" under the base and each active draped layer that has kept
// versions; the choice is the 3D view's own (its settings), the map is not changed.
//
// Contract: openMenu(kind: "layers"|"poi", {state, api, t, filter3d, anchor, map, mapView, versions3d, stay}) -> toggles this menu (stay: an open one stays open)
//   an open menu follows what others change (📋 Vklopljeno: ×, 🧹, ↶; Franc; a mod): follow
//   filter3d: list only what can be shown in 3D ("in3d": true; no computed layers but those an extension drapes ("ext3d"); live ones only the weather)
//   map: the map view (adds the base map versions); mapView: the map view object (versions)
// "Vidnost podlage" (0–200 %, over 100 % = more contrast, settings.map.baseOpacity) is shared by the map and Slovenija 3D: at 0 only the active
// layers show (user request 2026-12-13: "da lahko vidiš samo enega ali več sub layerjev brez osnovne plasti").
// The layers and markers of the packs that are switched off (packs.js, 2026-12-24) come after the search results, each with its pack
// and the button »Vklopi paket« / »Namesti paket« (greyed: what this view cannot show); a click on the layer itself switches both on. Without a search one line says how many there are.
//   tools() -> [buttons of mods whose line stands in this menu] (web/map/docks.js)
//   versions3d: {kept() -> {layer id: [{name, date, kind}]}, get(id) -> version name or "", set(id, name|"")}

import { legendBox } from "../shared/markinfo.js";
import { h, clear } from "./dom.js";
import { t, has } from "../shared/texts.js";
import { needsBox, openMod } from "../shared/modlink.js";
import { hit, loadPacks, matchPacks, packOn } from "../shared/packs.js";
import { modBadge as badge, modEntry } from "../shared/modplaces.js";
import { bus } from "../shared/bus.js";
import { zoomOf } from "./uisize.js";
import { layerInfo } from "../shared/sources.js";

const open = new Map();                               // kind -> {el, at: the view it stands in, reload, follow}; both kinds may be open (tabs, windows.js)
const PREVIEW = { z: 13, x: 4426, y: 2913 };          // a tile over Ljubljana for the picture view
const VERSION_ID = /^([a-z0-9_]{1,64})@(\d{4}-\d{2}-\d{2}(?:-m)?)$/;
const versionOf = (id) => { const m = VERSION_ID.exec(id || ""); return m ? { of: m[1], version: m[2] } : null; };

export async function openMenu(kind, opts) {
  const at = opts.anchor || document.body, was = open.get(kind);
  window.dispatchEvent(new Event("fapmap:release-keys"));   // Slovenija 3D: a menu opening never leaves a key held
  if (opts.stay && was?.at === at) return;             // asked to be there (📋 Vklopljeno), not to go
  if (was) closeMenu(kind);
  if (was?.at === at) return;                          // left open in the other view (map, Slovenija 3D): it opens here
  const load = () => Promise.all([opts.api.get(kind === "layers" ? "/api/layers" : "/api/layers/poi"), loadPacks(opts.api)]);
  let doc = null, packs = null;
  try { [doc, packs] = await load(); } catch (err) { console.error(`menu ${kind}`, err); }
  const el = h("div", { class: `shared-menu menu-${kind}`, role: "dialog", "aria-label": opts.t(`menus.${kind}`), id: `menu-${kind}` });
  closeMenu(kind);                                      // asked for twice while the list was loading
  const ui = { q: "", kind, el, openInfo: new Set(), packs };
  // what the menu itself changes it draws itself (mine): a slider that is being moved stays the same element
  const mine = (set) => (x) => { ui.mine = true; try { set(x); } finally { ui.mine = false; } };
  const own = { ...opts, state: { ...opts.state, setLayers: mine((x) => opts.state.setLayers(x)), setPoi: mine((x) => opts.state.setPoi(x)) } };
  const paint = () => (kind === "layers" ? layers(doc, ui, own, render) : pois(doc, ui, own, render));
  // After a click it stays where the person was: the thing that was clicked (data-at says which it is, also when rows came above it) keeps its place on the screen and the
  // focus, and a fold that was open stays open. Another search or another look (list, pictures) begins at the top.
  const look = () => own.state.get("settings")?.layers?.view || "list";
  const render = () => {
    const list = el.querySelector?.(".menu-list"), now = document.activeElement, same = !!list && ui.drawn === `${ui.q}|${look()}`;
    const key = same && el.contains(now) && (now.dataset?.at || now.id), find = () => [...el.querySelectorAll("[data-at], [id]")].find((e) => (e.dataset.at || e.id) === key);
    const top = same ? list.scrollTop : 0, y = key ? now.getBoundingClientRect().top : 0;
    const folds = new Set(same && !ui.q ? [...el.querySelectorAll("details[data-fold][open]")].map((d) => d.dataset.fold) : []);
    const high = new Map(list ? [...el.querySelectorAll(".menu-act[data-id]")].map((r) => [r.dataset.id, r.querySelector(".menu-legend")?.offsetHeight || 0]) : []);
    paint();
    ui.drawn = `${ui.q}|${look()}`;
    if (!same) return;
    for (const d of el.querySelectorAll("details[data-fold]")) if (folds.has(d.dataset.fold)) d.open = true;
    for (const r of el.querySelectorAll(".menu-act[data-id]")) { const g = r.querySelector(".menu-legend"); if (g && !g.hidden && high.get(r.dataset.id)) g.style.minHeight = `${high.get(r.dataset.id)}px`; }      // its picture comes a moment later
    const box = el.querySelector(".menu-list"), it = key && find();
    box.scrollTop = top;
    if (!it) return;
    if (it !== document.activeElement) it.focus({ preventScroll: true });
    box.scrollTop += (it.getBoundingClientRect().top - y) / zoomOf(box);
  };

  // changed elsewhere: drawn again a moment later (once for many changes), where the person was in it; while a slider is held, when it is let go
  const follow = () => {
    if (ui.mine || !doc) return;
    clearTimeout(ui.soon);
    ui.soon = setTimeout(() => {
      if (open.get(kind)?.el !== el) return;
      if (ui.held) { ui.late = true; return; }
      const $ = (q) => el.querySelector(q), top = $(".menu-list").scrollTop, opened = [...el.querySelectorAll("details")].map((d) => d.open);
      const s = $(".menu-search"), typed = s && document.activeElement === s ? [s.selectionStart, s.selectionEnd] : null;
      render();
      el.querySelectorAll("details").forEach((d, i) => { if (opened[i]) d.open = true; });
      $(".menu-list").scrollTop = top;
      if (typed) { $(".menu-search").focus(); $(".menu-search").setSelectionRange(...typed); }
    }, 60);
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.target.type !== "range") return;
    ui.held = true;
    const free = () => {
      for (const ev of ["pointerup", "pointercancel"]) window.removeEventListener(ev, free);
      ui.held = false;
      if (ui.late) { ui.late = false; follow(); }
    };
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, free);
  });
  // the lists again, e.g. when a pack came; want: the id to switch on then
  ui.reload = async (want = null) => {
    [doc, ui.packs] = await load();
    if (want) ui.want = want;
    if (open.get(kind)?.el === el) render();
  };
  if (doc) render();
  else {
    el.append(head(ui, opts.t(`menus.${kind}`)), h("div", { class: "menu-list" }, h("p", { role: "alert" }, opts.t("menus.failed")),
      h("button", { type: "button", class: "menu-small", onclick: () => { closeMenu(kind); openMenu(kind, opts); } }, opts.t("menus.retry"))));
  }
  at.append(el);
  // a mod came or went (🧩 Modi): an open menu lists what there is now; a failed read leaves the list as it was
  open.set(kind, { el, at, follow, reload: doc ? () => ui.reload().catch((err) => console.error(`menu ${kind}`, err)) : () => {} });
}
bus.on("workshop:installed", () => { for (const m of open.values()) m.reload(); });
bus.on("layers:changed", () => open.get("layers")?.follow());
bus.on("poi:changed", () => open.get("poi")?.follow());

export function closeMenu(kind) {
  for (const k of kind ? [kind] : [...open.keys()]) { open.get(k)?.el.remove(); open.delete(k); }
}

// Slovenija 3D: a layer it can show – draped by the server, a 3D look, or a live weather layer (weather3d.js: "in3d"
// true on the live layers of the category "vreme"; the other live layers stay map-only with "in3d" false)
// + a computed layer an extension drapes itself ("ext3d": true; any code mod)
const drapable = (l) => l.in3d && (l.type !== "computed" || l.ext3d === true);

function head(ui, title, extra = []) {
  return h("div", { class: "menu-head" }, h("b", {}, title), ...extra,
    h("button", { type: "button", class: "x", title: "Zapri", onclick: () => closeMenu(ui.kind) }, "×"));
}

function searchBox(ui, placeholder, count, total, render) {
  const input = h("input", { type: "search", class: "menu-search", placeholder, value: ui.q, autocomplete: "off", spellcheck: "false" });
  input.addEventListener("input", () => {
    ui.q = input.value;
    const pos = input.selectionStart;
    render();
    const again = ui.el.querySelector(".menu-search");
    again.focus();
    again.setSelectionRange(pos, pos);
    again.closest?.(".menu-searchrow")?.scrollIntoView?.({ block: "nearest" });
  });
  return h("div", { class: "menu-searchrow" }, input,
    ui.q ? h("span", { class: "menu-count", id: "menu-count" }, `${count} / ${total}`) : null,
    ui.q ? h("button", { type: "button", class: "menu-clear", title: "Počisti iskanje", onclick: () => { ui.q = ""; render(); } }, "×") : null);
}

// what the search finds in the packs that are off; without a search one line with their number   -> element or null
const PACK_ROWS = 8;
function packsBox(ui, { api, t, filter3d }, key, ok, render) {
  const { safe, packs } = ui.packs, link = (text, go) => h("a", { href: "#library", class: "mod-need-link", onclick: (e) => { e.preventDefault(); go(); } }, text);
  const say = ui.say ? h("div", { class: "menu-pack-say", role: "status" }, ui.say) : null;
  if (safe) return ui.q ? h("div", { class: "menu-packs" }, h("small", { class: "muted" }, t("menus.packs_safe"))) : null;
  if (!ui.q) {
    const n = packs.reduce((s, p) => s + (p[key] || []).filter(ok).length, 0);
    return n || say ? h("div", { class: "menu-packs", id: "menu-packs-more" }, say, n ? h("small", { class: "muted" }, t(`menus.packs_more_${key}`, { n }), " ",
      link("🧩 Modi", () => bus.emit("view:open", { view: "library" })), ".") : null) : null;
  }
  const switchOn = async (pack, id) => {
    ui.busy = pack.id; ui.say = ""; render();
    try {
      const r = await packOn(api, pack.id);
      ui.say = r.restart ? t("menus.pack_restart", { name: pack.name }) : "";
      ui.busy = null;
      await ui.reload(r.restart ? null : id);
    } catch (e) { ui.busy = null; ui.say = t("menus.pack_failed", { name: pack.name, error: e.message }); render(); }
  };
  const found = matchPacks(packs, ui.q, key);
  if (!found.length) return say ? h("div", { class: "menu-packs" }, say) : null;
  return h("div", { class: "menu-packs", id: "menu-packs" }, h("div", { class: "menu-title" }, t("menus.packs")), say,
    found.map(({ pack, items, about }) => h("div", { class: "menu-pack", dataset: { pack: pack.id } },
      h("div", { class: "menu-pack-head" }, h("b", {}, `${pack.icon || "🧩"} ${pack.name}`),
        h("button", { type: "button", class: "menu-small menu-pack-on", disabled: !!ui.busy, onclick: () => switchOn(pack, null) },
          t(ui.busy === pack.id ? "menus.pack_busy" : pack.have ? "menus.pack_on" : "menus.pack_install"))),
      about ? h("small", { class: "muted" }, about) : null,
      items.slice(0, PACK_ROWS).map((x) => !ok(x) ? h("div", { class: "menu-item muted", title: x.description }, x.emoji ? `${x.emoji} ` : "", x.name, " ", h("small", {}, t(filter3d ? "menus.only_map" : "menus.only_3d")))
        : h("button", { type: "button", class: "menu-pack-item", dataset: { entry: x.id }, disabled: !!ui.busy,
        title: [t("menus.pack_on_item", { name: pack.name }), x.description].filter(Boolean).join("\n"), onclick: () => switchOn(pack, x.id) }, "＋ ", x.emoji ? `${x.emoji} ` : "", x.name)),
      items.length > PACK_ROWS ? h("small", { class: "muted" }, t("update.and_more", { n: items.length - PACK_ROWS })) : null)));
}

// nothing found, in the app or in its packs: the mod server may have it
const noHits = (ui, t) => h("div", { class: "menu-none" }, h("small", { class: "muted" }, t("menus.none"), " "),
  h("a", { href: "#library", class: "mod-need-link", onclick: (e) => { e.preventDefault(); openMod(bus, { name: ui.q }); } }, t("menus.find_mod", { q: ui.q })));

function previewImg(l) {
  const up = Math.max(0, PREVIEW.z - (l.zoom?.maxNative || PREVIEW.z));      // a coarse source: the tile above it
  return h("img", { src: `/api/layers/tile/${l.id}/${PREVIEW.z - up}/${PREVIEW.x >> up}/${PREVIEW.y >> up}`, alt: "", loading: "lazy", decoding: "async",
    onerror: (e) => { e.target.style.visibility = "hidden"; } });
}

// the legend of one layer into slot (also the 📋 Legenda window, legend.js)
// say = false: a source without a legend leaves the slot empty (📋 Vklopljeno: the layer has its own line)
// view: "map" or "3d", for a legend that follows what is on the screen
export function legendInto(api, id, slot, say = true, view = undefined) { return legend(api, versionOf(id)?.of || id, slot, say, view); }

// the layers by their id; an old version that is on ("<id>@<version>") is a layer of its own (also for 📋 Vklopljeno)
export function layersById(layers, overlays) {
  const by = new Map(layers.map((l) => [l.id, l]));
  for (const o of overlays) {
    const v = versionOf(o.id), of = v && by.get(v.of);
    if (of) by.set(o.id, { ...of, id: o.id, name: `${of.name} – različica ${v.version}`, description: `Stara različica sloja (${v.version})` });
  }
  return by;
}

const COLOUR = /^#[0-9a-f]{3,8}$/i;
// a group's name for people: the source's own technical names (LIDAR_bloki_D96) only when they have a text
const groupName = (g) => (/^\w+_\w+$/.test(g || "") ? (has(`menus.legend_groups.${g}`) ? t(`menus.legend_groups.${g}`) : "") : (g || "").trim());

async function legend(api, id, slot, say = true, view = undefined) {
  const own = layerInfo(id)?.legend;                       // a mod tells it itself (the units of a map that are on the screen)
  if (own) {
    try { await own(slot, { say, view }); return; } catch (e) { console.error("legend", id, e); }
  }
  try {
    const leg = await api.get(`/api/layers/legend/${id}`);
    clear(slot);
    if (leg.text) slot.append(h("div", { class: "menu-legend-text" }, leg.text));
    const items = leg.items || [], many = new Set(items.map((it) => it.group)).size > 1;
    let last = null;
    for (const it of items) {
      // several groups: the name of each over its items; an item without a label is told by its group
      if (many && it.label && it.group !== last && groupName(it.group)) slot.append(h("div", { class: "menu-legend-group" }, groupName(it.group)));
      last = it.group;
      const text = it.label || groupName(it.group);
      slot.append(h("div", { class: "menu-legend-item" }, it.image ? h("img", { src: `/api/layers/legend/${id}/${it.image}`, alt: "" }) : null,
        !it.image && COLOUR.test(it.colour || "") ? h("span", { class: "legend-swatch", style: `background:${it.colour}` }) : null,
        text ? h("span", {}, text) : null));
    }
    if (say && !slot.childElementCount) slot.append(h("small", { class: "muted" }, "Ta vir nima legende."));
  } catch (e) {
    if (!say && e.status) { clear(slot); return; }
    clear(slot).append(h("small", { class: "muted" }, e.status ? "Ta vir nima legende." : "Legende ni bilo mogoče prebrati: aplikacija ne odgovarja."));
  }
}

// ---- old versions of a layer (map only)
const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleString("sl-SI", { dateStyle: "short", timeStyle: "short" }) : "še ne");

async function versionsInfo(opts, id, slot, render) {
  const { api, state, mapView } = opts;
  const lid = versionOf(id)?.of || id;
  let info;
  try { info = await api.get(`/api/layers/versions/${lid}`); } catch (e) {
    slot.append(h("p", { role: "alert" }, opts.t("menus.versions_failed", { error: e.message })));
    return;
  }
  const box = h("div", { class: "menu-versions", id: `menu-versions-${lid}` }, h("div", { class: "menu-ver-title" }, "Različice"));
  slot.append(box);
  if (!info.allowed) {
    box.append(h("small", { class: "muted" }, "Stare različice se za ta sloj ne hranijo (licenca ali pogoji ponudnika tega ne dovoljujejo)."));
    return;
  }
  if (!info.enabled) {
    box.append(h("small", { class: "muted" }, "Hranjenje različic je izklopljeno (Zemljevid → ⚙ Nastavitve → Različice slojev)."));
    return;
  }
  const toast = (m) => mapView?.toast?.(m);
  const shown = new Set(state.get("overlays").map((o) => o.id));
  const show = (vid, yes) => {
    const rest = state.get("overlays").filter((o) => o.id !== vid);
    state.setLayers({ overlays: yes ? [...rest, { id: vid, opacity: 1, visible: true }] : rest });
    render();
  };
  for (const v of info.versions) {
    const vid = `${lid}@${v.name}`;
    box.append(h("div", { class: "menu-ver", dataset: { version: v.name } },
      h("span", { class: "grow", title: `${v.tiles} ploščic, ${(v.bytes / 1048576).toFixed(1).replace(".", ",")} MB` },
        h("b", {}, v.date), v.kind === "manual" ? " · ročno shranjena" : " · pred posodobitvijo vira", h("small", { class: "muted" }, ` (${v.tiles})`)),
      h("button", { type: "button", class: `menu-small ${shown.has(vid) ? "on" : ""}`, title: "Pokaži to različico kot sloj", onclick: () => show(vid, !shown.has(vid)) },
        shown.has(vid) ? "Skrij" : "Pokaži"),
      mapView ? h("button", { type: "button", class: "menu-small", title: "Primerjaj s trenutnim stanjem (◐)", onclick: () => {
        const base = state.get("base"), on = state.get("overlays");
        if (base !== lid && !on.some((o) => o.id === lid)) state.setLayers({ overlays: [...on, { id: lid, opacity: 1, visible: true }] });
        closeMenu();
        mapView.openPanel("compare", vid);
      } }, "◐") : null,
      h("button", { type: "button", class: "menu-small", title: "Izbriši to različico", onclick: async () => {
        if (!confirm(`Izbrišem različico ${v.date}${v.kind === "manual" ? " (ročno)" : ""}? Ploščic te različice ne bo več.`)) return;
        try { await api.del(`/api/layers/versions/${lid}/${v.name}`); } catch (e) { toast(opts.t("menus.version_not_deleted", { error: e.message })); return; }
        if (shown.has(vid)) show(vid, false); else render();
      } }, "×")));
  }
  if (!info.versions.length) box.append(h("small", { class: "muted" }, "Še ni različic. Ko se vir na spletu posodobi, aplikacija staro stanje shrani sama."));
  box.append(h("small", { class: "muted" }, `Vir nazadnje preverjen: ${fmtDate(info.checked)}`));
  const row = h("div", { class: "menu-ver-btns" });
  if (mapView?.map) {
    row.append(h("button", { type: "button", class: "menu-small", id: `menu-ver-save-${lid}`, title: "Trenutni pogled (nekaj povečav) in območja brez povezave, kar je že v predpomnilniku", onclick: async () => {
      const m = mapView.map, b = m.getBounds(), z = Math.round(m.getZoom());
      const bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((x) => +x.toFixed(6));
      bbox[0] = Math.max(bbox[0], -85); bbox[2] = Math.min(bbox[2], 85); bbox[1] = Math.max(bbox[1], -180); bbox[3] = Math.min(bbox[3], 180);
      try {
        const r = await api.post(`/api/layers/versions/${lid}/save`, { boxes: [{ bbox, zmin: Math.max(0, z - 3), zmax: Math.min(20, z + 1) }], offline_areas: true });
        toast(r.tiles ? `Shranjena različica ${r.name} (${r.tiles} ploščic).` : "V predpomnilniku ni ploščic tega sloja za to območje – najprej ga poglej na karti.");
      } catch (e) { toast(`Različice ni bilo mogoče shraniti: ${e.message}`); }
      render();
    } }, "Shrani različico zdaj"));
  }
  row.append(h("button", { type: "button", class: "menu-small", title: "Primerja nekaj stalnih ploščic s tistimi z zadnjega preverjanja", onclick: async () => {
    try {
      const r = await api.post(`/api/layers/versions/${lid}/check`, {});
      toast(!r.ok ? "Vir se ni odzval – poskusi pozneje." : r.changed ? `Vir je posodobljen: staro stanje se shranjuje kot različica ${r.version}.` : "Vir je nespremenjen.");
    } catch (e) { toast(`Preverjanje ni uspelo: ${e.message}`); }
    render();
  } }, "Preveri vir zdaj"));
  box.append(row);
}

// a layer or marker set from an installed mod (🧩 Modi, user 2026-12-14: "naj bo mod jasno viden in označen kot
// mod"): a small purple 🧩 MOD badge next to its name
// (a built-in layer that is a mod in spirit, e.g. Pokrovnost tal, has mod.preinstalled: "🧩 MOD · prednameščen")
const modBadge = (x) => (x?.mod ? badge(x.mod.preinstalled ? "Prednameščen mod (del aplikacije, a deluje kot mod)"
  : `Iz moda: ${x.mod.id} ${x.mod.version || ""}`.trim(), x.mod.preinstalled ? "🧩 MOD · prednameščen" : undefined) : null);

// the mods' tools whose line stands in this menu (opts.tools(), shared/modplaces.js); a click closes the menu
function toolsBox(ui, opts) {
  const list = (opts.tools?.() || []).filter((b) => hit(ui.q, b.label));
  return list.length ? h("div", { class: "menu-tools", id: `menu-tools-${ui.kind}` }, list.map((b) => modEntry(b, () => closeMenu(ui.kind)))) : null;
}

function layers(doc, ui, opts, render) {
  const { state, api, t, filter3d, map } = opts;
  const el = ui.el;
  const S = state.get("settings"), L = { favourites: [], view: "list", showLegends: false, ...(S.layers || {}) };
  const saveL = (patch) => state.setSetting("layers", { ...L, ...patch });
  const usable = doc.layers.filter((l) => (filter3d ? drapable(l) : l.in2d !== false));
  const byId = layersById(doc.layers, state.get("overlays"));      // 3D drapes the old versions too
  // layer groups (layers.json "layer_groups", 16. 12.): several layers as one row – Ortofoto po letih, Vodovod &
  // Kanalizacija, Naravne vrednote; the member (year, kind) is picked in the row. A base map with "overlay_category"
  // (LIDAR, GURS ortofoto) is also offered as an active layer there.
  const groupsById = new Map((doc.layer_groups || []).map((g) => [g.id, g]));
  const groupOf = (l) => (l?.group && groupsById.get(l.group)) || null;
  const membersOf = (g) => usable.filter((l) => l.group === g.id);
  const catOf = (l) => groupOf(l)?.category || (l.role === "base" ? l.overlay_category : l.category);
  const nameOf = (l) => { const g = groupOf(l); return g ? `${g.name} · ${l.group_label}` : l.name; };
  const asOverlay = (l) => l.role === "overlay" || !!l.overlay_category;
  // Slovenija 3D: which kept version of a draped layer is shown (the 3D view's own choice)
  const picker3d = (lid) => {
    const vs = opts.versions3d?.kept()?.[lid];
    if (!vs?.length) return null;
    const cur = opts.versions3d.get(lid);
    const sel = h("select", { class: "menu-ver3d-sel", id: `menu-ver3d-${lid}`, title: "Prikaži staro različico tega sloja v 3D (shranjena, ko se je vir posodobil)",
      onchange: (e) => { opts.versions3d.set(lid, e.target.value); render(); } },
    h("option", { value: "", selected: !cur }, "zdaj"),
    vs.map((v) => h("option", { value: v.name, selected: v.name === cur }, `${v.date}${v.kind === "manual" ? " (ročno)" : ""}`)));
    return h("label", { class: `menu-row menu-ver3d ${cur ? "on" : ""}` }, "🕘 Različica: ", sel);
  };
  // a "double layer" (a 3D look mod, 2026-12-13): one row, one eye, one × – an on / off button (the look itself, o.look)
  // and a slider (its land colours, o.opacity); the two always go together
  const doubleRow = (o, l) => {
    const lookOn = o.look !== false;
    const pct = h("span", {}, `${Math.round((o.opacity ?? 0) * 100)} %`);
    return h("div", { class: "menu-double" },
      h("button", { type: "button", class: `menu-small menu-double-btn ${lookOn ? "on" : ""}`, id: `menu-double-${o.id}`,
        title: l.double.buttonTitle || "", "aria-pressed": String(lookOn), onclick: () => {
          setOverlays(state.get("overlays").map((x) => (x.id === o.id ? { ...x, look: x.look === false } : x))); render();
        } }, `${lookOn ? "◉" : "◌"} ${l.double.button}`),
      // the second button (look3d.extra, e.g. Zima → Božič): on top of the look, only while the look is on
      l.double.extra ? h("button", { type: "button", class: `menu-small menu-double-btn ${lookOn && o.extra ? "on" : ""}`,
        id: `menu-double-extra-${o.id}`, disabled: !lookOn, "aria-pressed": String(lookOn && !!o.extra), onclick: () => {
          setOverlays(state.get("overlays").map((x) => (x.id === o.id ? { ...x, extra: !x.extra } : x))); render();
        } }, `${lookOn && o.extra ? "◉" : "◌"} ${l.double.extra}`) : "",
      h("label", { class: "menu-op", title: l.double.sliderTitle || "" }, l.double.slider, " ",
        h("input", { type: "range", min: 0, max: 1, step: 0.05, value: o.opacity ?? 0, id: `menu-double-op-${o.id}`,
          oninput: (e) => { setOverlays(state.get("overlays").map((x) => (x.id === o.id ? { ...x, opacity: +e.target.value } : x))); pct.textContent = `${Math.round(e.target.value * 100)} %`; } }),
        pct),
      l.double.needs?.length ? needsBox(l.double.needs, h) : "");
  };
  const base = state.get("base"), overlays = state.get("overlays");
  const on = new Map(overlays.map((o) => [o.id, o]));
  // a click changes what is on at that moment, not what was on when the menu was drawn (sliders, other parts)
  const setOverlays = (next) => state.setLayers({ overlays: next });
  const toggle = (l, yes) => {
    const g = groupOf(l), drop = g && !g.multi ? new Set(membersOf(g).map((m) => m.id)) : new Set([l.id]);
    const next = state.get("overlays").filter((o) => !drop.has(o.id));   // a group: at most one of its members at a time (not "multi")
    if (yes) next.push({ id: l.id, opacity: l.overlay_opacity ?? l.opacity ?? 0.8, visible: true });
    setOverlays(next);
    render();
  };
  if (ui.want) {                                       // a layer of a pack that was switched on from the search
    const l = byId.get(ui.want);
    ui.want = null;
    if (l && !asOverlay(l)) { state.setLayers({ base: l.id }); render(); return; }
    if (l) { toggle(l, true); return; }
  }
  // the member picker of a group's row: another year / kind in the same place, with the same opacity
  const memberPick = (o, l) => {
    const g = groupOf(l), ms = g ? membersOf(g) : [];
    if (ms.length < 2 || g.multi) return null;
    return h("label", { class: "menu-row menu-group-pick" }, `${g.id === "ortofoto_leta" ? "Leto" : "Izbira"}: `,
      h("select", { id: `menu-group-${g.id}`, onchange: (e) => {
        const nid = e.target.value;
        setOverlays(state.get("overlays").filter((x) => x.id !== nid).map((x) => (x.id === o.id ? { ...x, id: nid } : x)));
        render();
      } }, ms.map((m) => h("option", { value: m.id, selected: m.id === o.id }, m.group_label))));
  };
  const thumbs = L.view === "thumbs";
  clear(el).append(head(ui, t("menus.layers"), [
    h("span", { class: "menu-seg" },
      h("button", { type: "button", class: thumbs ? "" : "on", title: "Seznam", onclick: () => { saveL({ view: "list" }); setTimeout(render); } }, "☰"),
      h("button", { type: "button", class: thumbs ? "on" : "", title: "Slike", onclick: () => { saveL({ view: "thumbs" }); setTimeout(render); } }, "▦"))]));
  const body = h("div", { class: "menu-list" });
  el.append(body);

  // base map
  const bases = usable.filter((l) => l.role === "base");
  body.append(h("div", { class: "menu-section" }, h("div", { class: "menu-title" }, t("menus.base")),
    h("div", { class: "menu-bases" }, bases.map((l) => h("button", { type: "button", class: `menu-base ${l.id === base ? "on" : ""}`,
      id: `menu-base-${l.id}`, title: l.description, onclick: () => { state.setLayers({ base: l.id }); render(); } },
    previewImg(l), h("span", {}, l.name)))),
    baseOpacityRow(),
    map ? baseVersions() : null, filter3d ? picker3d(base) : null));

  function baseOpacityRow() {
    const v = S.map?.baseOpacity ?? 1;
    const out = h("span", { class: "menu-pct", id: "menu-base-opacity-val" }, `${Math.round(v * 100)} %`);
    const set = (x) => state.setSetting("map", { ...(state.get("settings").map || {}), baseOpacity: x });
    return h("label", { class: "menu-row", title: "0 % = brez podlage: vidiš samo aktivne sloje. 100 % = običajno. Nad 100 % = močnejša slika (več kontrasta)" }, "Vidnost podlage ",
      h("input", { type: "range", min: 0, max: 2, step: 0.05, value: v, id: "menu-base-opacity",
        oninput: (e) => { out.textContent = `${Math.round(e.target.value * 100)} %`; set(+e.target.value); } }), out);
  }

  function baseVersions() {
    const slot = h("div", { class: "menu-legend", hidden: !ui.baseVer });
    if (ui.baseVer) versionsInfo(opts, base, slot, render);
    return h("div", {}, h("button", { type: "button", class: "menu-small", id: "menu-base-versions", onclick: () => { ui.baseVer = !ui.baseVer; render(); } },
      ui.baseVer ? "Skrij različice podlage" : "🕘 Različice podlage"), slot);
  }

  // active layers: top of the list = drawn on top
  const info = (id, slot) => legend(api, versionOf(id)?.of || id, slot, true, filter3d ? "3d" : "map").then(() => { slot.style.minHeight = ""; if (map) versionsInfo(opts, id, slot, render); });
  const active = [...overlays].reverse().filter((o) => byId.has(o.id) && (filter3d ? drapable(byId.get(o.id)) : byId.get(o.id).in2d !== false));
  const act = h("div", { class: "menu-active", id: "menu-active" });
  for (const o of active) {
    const l = byId.get(o.id), slot = h("div", { class: "menu-legend" });
    const row = h("div", { class: "menu-act", draggable: "true", dataset: { id: o.id } },
      h("div", { class: "menu-act-row" },
        h("span", { class: "grip", title: "Povleci za vrstni red" }, "⋮⋮"),
        h("button", { type: "button", class: `menu-eye ${o.visible === false ? "" : "on"}`, dataset: { at: `eye:${o.id}` }, title: "Pokaži / skrij", onclick: () => {
          setOverlays(state.get("overlays").map((x) => (x.id === o.id ? { ...x, visible: x.visible === false } : x))); render();
        } }, o.visible === false ? "◌" : "◉"),
        h("span", { class: "menu-act-name", title: l.description }, modBadge(l), nameOf(l)),
        h("button", { type: "button", title: map ? "Legenda in različice" : "Legenda", dataset: { at: `info:${o.id}` }, onclick: () => {
          slot.hidden = !slot.hidden;
          ui.openInfo[slot.hidden ? "delete" : "add"](o.id);
          if (!slot.hidden) info(o.id, slot);
        } }, "ⓘ"),
        h("button", { type: "button", title: "Odstrani", dataset: { at: `off:${o.id}` }, onclick: () => toggle(l, false) }, "×")),
      l.double ? doubleRow(o, l) : h("label", { class: "menu-op" }, h("input", { type: "range", dataset: { at: `op:${o.id}` }, min: 0, max: 1, step: 0.05, value: o.opacity ?? 1,
        oninput: (e) => { setOverlays(state.get("overlays").map((x) => (x.id === o.id ? { ...x, opacity: +e.target.value } : x))); e.target.nextSibling.textContent = `${Math.round(e.target.value * 100)} %`; } }),
      h("span", {}, `${Math.round((o.opacity ?? 1) * 100)} %`)), memberPick(o, l), filter3d ? picker3d(o.id) : null, slot);
    slot.hidden = !ui.openInfo.has(o.id);              // legends of all layers: the 📋 Legenda button (legend.js)
    if (!slot.hidden) info(o.id, slot);
    act.append(row);
  }
  let dragId = null;
  act.addEventListener("pointerdown", (e) => { const r = e.target.closest(".menu-act"); if (r) r.draggable = !e.target.closest("input, button"); });
  act.addEventListener("dragstart", (e) => { dragId = e.target.closest(".menu-act")?.dataset.id; e.dataTransfer.effectAllowed = "move"; });
  act.addEventListener("dragover", (e) => e.preventDefault());
  act.addEventListener("drop", (e) => {
    e.preventDefault();
    const target = e.target.closest(".menu-act")?.dataset.id;
    if (!dragId || !target || dragId === target) return;
    const shown = active.map((o) => o.id).filter((id) => id !== dragId);
    shown.splice(shown.indexOf(target), 0, dragId);
    const order = shown.reverse();
    const now = state.get("overlays");
    setOverlays([...now.filter((o) => !order.includes(o.id)), ...order.map((id) => now.find((o) => o.id === id)).filter(Boolean)]);
    render();
  });
  body.append(h("div", { class: "menu-section" }, h("div", { class: "menu-title" }, `Aktivni sloji (${active.length})`,
    active.length ? h("span", {},
      h("button", { type: "button", class: "menu-small", id: "menu-clear-active", onclick: () => {      // only what is listed here: the other view's layers stay
        setOverlays(state.get("overlays").filter((o) => !active.some((a) => a.id === o.id))); render();
      } }, "Počisti")) : null),
  active.length ? act : h("small", { class: "muted" }, "Ni vklopljenih slojev. Izberi jih spodaj; vrstni red spremeniš z vlečenjem.")));

  // favourites and all layers
  const rowOf = (l, sec) => {
    // a group's row stands for all its members: on while one of them is, the first (newest / all) when switched on
    const g = groupOf(l), ms = g ? membersOf(g) : [l];
    const isOn = ms.some((m) => on.has(m.id)), name = g ? g.name : l.name, what = g ? g.description : l.description;
    const desc = g && !g.multi ? [what, `${ms.length} ${g.id === "ortofoto_leta" ? "let" : "izbir"}: ${ms.map((m) => m.group_label).join(", ")}`].filter(Boolean).join("\n") : what;
    // a "multi" group (ARSO postaje): the row switches all off / the first on, and each member has its own box
    const box = h("input", { type: "checkbox", dataset: { at: `${sec}:${l.id}` }, checked: isOn, onchange: (e) => {
      if (g?.multi && !e.target.checked) { const ids = new Set(ms.map((m) => m.id)); setOverlays(state.get("overlays").filter((o) => !ids.has(o.id))); render(); return; }
      toggle(ms[0], e.target.checked);
    } });
    const parts = g?.multi && !thumbs ? h("div", { class: "menu-group-parts" }, ms.map((m) => h("label", { class: "menu-small-check", dataset: { member: m.id } },
      h("input", { type: "checkbox", dataset: { at: `${sec}:${l.id}:${m.id}` }, checked: on.has(m.id), onchange: (e) => toggle(m, e.target.checked) }), " ", m.group_label))) : null;
    const star = h("button", { type: "button", class: `menu-star ${L.favourites.includes(l.id) ? "on" : ""}`, title: "Priljubljen", dataset: { at: `${sec}:star:${l.id}` }, onclick: () => {
      saveL({ favourites: L.favourites.includes(l.id) ? L.favourites.filter((x) => x !== l.id) : [...L.favourites, l.id] }); setTimeout(render);
    } }, "★");
    if (thumbs) {
      return h("div", { class: `menu-card ${isOn ? "on" : ""}`, title: desc, onclick: (e) => { if (!e.target.closest("button")) toggle(ms[0], !isOn); } },
        ["xyz", "wms", "arcgis_export"].includes(l.type) && l.proxy ? previewImg(l) : h("div", { class: "menu-card-icon" }, l.type === "live" ? "⚡" : "▦"),
        star, h("span", {}, modBadge(l), name));
    }
    return h("div", { class: "menu-item-row", dataset: g ? { group: g.id } : {} }, h("label", { class: "menu-item", title: desc }, box, " ", modBadge(l), name), star, parts);
  };
  const wrap = (ls, sec) => (thumbs ? h("div", { class: "menu-grid" }, ls.map((l) => rowOf(l, sec))) : ls.map((l) => rowOf(l, sec)));
  // one row per group (its first member stands for it)
  const firstOf = (l) => { const g = groupOf(l); return g ? membersOf(g)[0] : l; };
  const once = (ls) => [...new Set(ls.map(firstOf))];
  const favs = once(L.favourites.map((id) => byId.get(id)).filter((l) => l && asOverlay(l) && usable.includes(l)));
  if (favs.length && !ui.q) body.append(h("div", { class: "menu-section" }, h("div", { class: "menu-title" }, "Priljubljeni"), wrap(favs, "fav")));
  const overlaysAll = once(usable.filter(asOverlay));
  const matches = overlaysAll.filter((l) => {
    const g = groupOf(l);
    return g ? hit(ui.q, g.name, g.description, ...membersOf(g).flatMap((m) => [m.name, m.group_label])) : hit(ui.q, l.name, l.description);
  });
  body.append(h("div", { class: "menu-section" }, h("div", { class: "menu-title" }, "Vsi sloji"),
    searchBox(ui, t("menus.layers_search"), matches.length, overlaysAll.length, render)));
  const tools = toolsBox(ui, opts);
  if (tools) body.append(tools);
  // the mods' layers stand among the app's own, in their category, marked 🧩 MOD (user 24. 12. 2026; before that also in a group
  // 🧩 Modi); that group (category "mods") holds only a layer mod that has no category of its own
  // a mod layer this view cannot show (a 3D look on the 2D map): listed too, greyed, with where it works
  const modElse = doc.layers.filter((l) => l.mod && !l.mod.preinstalled && !usable.includes(l) && hit(ui.q, l.name, l.description));
  const elseRow = (l) => h("div", { class: "menu-item muted", title: l.description, dataset: { modElse: l.id } }, modBadge(l), l.name, " ",
    h("small", {}, t(filter3d ? "menus.only_map" : "menus.only_3d")));
  for (const c of doc.categories) {
    const ls = matches.filter((l) => catOf(l) === c.id), other = modElse.filter((l) => catOf(l) === c.id);
    if (!ls.length && !other.length) continue;
    const n = ls.filter((l) => (groupOf(l) ? membersOf(groupOf(l)) : [l]).some((m) => on.has(m.id))).length;
    body.append(h("details", { open: ui.q || n ? true : null, dataset: { fold: c.id } }, h("summary", { dataset: { at: `fold:${c.id}` } }, c.name, " ", h("small", {}, n ? `${n}/${ls.length}` : String(ls.length + other.length))), wrap(ls, "all"), ...other.map(elseRow)));
  }
  const more = packsBox(ui, opts, "layers", (l) => (filter3d ? drapable(l) : l.in2d !== false), render);
  if (more) body.append(more);
  if (!matches.length && !modElse.length && !tools && !more && ui.q) body.append(noHits(ui, t));
}

function pois(doc, ui, opts, render) {
  const { state, t, filter3d } = opts, el = ui.el;
  if (ui.want) {                                       // a kind of a pack that was switched on from the search
    if (doc.categories.some((c) => c.id === ui.want)) state.setPoi([...new Set([...state.get("poi"), ui.want])]);
    ui.want = null;
  }
  const on = new Set(state.get("poi"));
  const usable = doc.categories.filter((c) => !filter3d || c.in3d);
  const matches = usable.filter((c) => hit(ui.q, c.name, doc.groups.find((g) => g.id === c.group)?.name));
  clear(el).append(head(ui, t("menus.poi")));
  const body = h("div", { class: "menu-list" }, searchBox(ui, t("menus.poi_search"), matches.length, usable.length, render));
  el.append(body);
  const set = (next) => { state.setPoi([...next]); render(); };
  const tools = toolsBox(ui, opts);
  if (tools) body.append(tools);
  for (const g of doc.groups) {
    const cs = matches.filter((c) => c.group === g.id);
    if (!cs.length) continue;
    const n = cs.filter((c) => on.has(c.id)).length;
    body.append(h("details", { open: ui.q || n ? true : null, dataset: { fold: g.id } }, h("summary", { dataset: { at: `fold:${g.id}` } }, g.name, " ", h("small", {}, n ? `${n}/${cs.length}` : String(cs.length))),
      h("div", { class: "menu-group-btns" },
        h("button", { type: "button", class: "menu-small", dataset: { at: `all:${g.id}` }, onclick: () => set(new Set([...state.get("poi"), ...cs.map((c) => c.id)])) }, "Vklopi vse"),
        h("button", { type: "button", class: "menu-small", dataset: { at: `none:${g.id}` }, onclick: () => set(state.get("poi").filter((id) => !cs.some((c) => c.id === id))) }, "Izklopi vse")),
      cs.map((c) => h("label", { class: "menu-item", id: `menu-poi-${c.id}`, title: c.description || null }, h("input", { type: "checkbox", dataset: { at: `poi:${c.id}` }, checked: on.has(c.id), onchange: (e) => {
        const next = new Set(state.get("poi"));
        if (e.target.checked) next.add(c.id); else next.delete(c.id);
        set(next);
      } }), " ", modBadge(c), c.emoji || "", " ", c.name))));
  }
  const more = packsBox(ui, opts, "markers", (c) => !filter3d || c.in3d, render);
  if (more) body.append(more);
  if (!matches.length && !tools && !more && ui.q) body.append(noHits(ui, t));
  if (!ui.q) body.append(legendBox(h, ui.signs, (on) => { ui.signs = on; }));      // what the signs in a marker's window mean; it stays open while the kinds are ticked
}
