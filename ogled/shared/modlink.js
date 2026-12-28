// A link to a mod in 🧩 Modi (2026-12-21, user: "v modu pri gumbu za vklop napiši kateri mod ti manjka, podčrtan z
// modro (linkom do moda); če je mod že nameščen je ob njem kljukica, drugače pa x").
//
// Contract:
//   openMod(bus, {id, name})    opens 🧩 Modi: an installed mod in 📦 Moji modi (found by its name), else (also one on the shelf) the
//                               🌐 Repozitorij searched for its name (web/library/view.js takeModLink)
//   myMods(bus)                 🧩 Modi with 📦 Moji modi: every installed mod with its switch (the collections are in 🗂 Moje zbirke beside it)
//   editSets(bus)               🧩 Modi with ✎ Uredi zbirke (web/library/sets.js)
//   uploadCave(bus, id)          🧩 Modi with ⬆ Oddaj and that cave of Graditelj jam picked in its form (nothing is sent)
//   needLink(bus, {id, name, have}, h) -> <span class="mod-need">  "✓ name" / "✗ name", the name a blue underlined link
//   needsBox(needs, h) -> <span class="mod-needs">  the needs of a 3D look (look3d.needs [{id, name, for}]): "Potrebuje:"
//                               and a needLink each, ✓ when that extension is installed and switched on
//   modLink = {pending}          the request the library takes when it mounts (it may not be loaded yet)

import { bus as sharedBus } from "./bus.js";
import { loadExtensions } from "./extensions.js";
import { t } from "./texts.js";

export const modLink = { pending: null };

export function openMod(bus, { id, name } = {}) {
  modLink.pending = { id: String(id || ""), name: String(name || id || "") };
  bus?.emit("view:open", { view: "library" });
  bus?.emit("library:find", modLink.pending);
}

export function myMods(bus) {
  modLink.pending = { mine: true };
  bus.emit("view:open", { view: "library" });
  bus.emit("library:find", modLink.pending);
}

export function editSets(bus) {
  modLink.pending = { edit: true };
  bus.emit("view:open", { view: "library" });
  bus.emit("library:find", modLink.pending);
}

export function uploadCave(bus, id) {
  modLink.pending = { cave: String(id) };
  bus.emit("view:open", { view: "library" });
  bus.emit("library:find", modLink.pending);
}

export function needLink(bus, need, h) {
  const have = !!need.have;
  return h("span", { class: `mod-need ${have ? "have" : "miss"}`, dataset: { need: need.id } },
    h("span", { class: "mod-need-mark", "aria-label": t(have ? "modlink.have" : "modlink.miss") }, have ? "✓" : "✗"), " ",
    h("a", { href: "#library", class: "mod-need-link", title: t(have ? "modlink.open" : "modlink.find"),
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); openMod(bus, need); } }, need.name || need.id));
}

export function needsBox(needs, h, bus = sharedBus) {
  const box = h("span", { class: "mod-needs" });
  if (!Array.isArray(needs) || !needs.length) return box;
  loadExtensions().then((list) => {
    const on = new Set((list || []).map((e) => e.id));
    box.replaceChildren(h("small", {}, t("modlink.needs"), " "),
      ...needs.map((n) => needLink(bus, { ...n, have: on.has(n.id) }, h)),
      ...needs.filter((n) => n.for).slice(0, 1).map((n) => h("small", { class: "mod-need-for" }, `(${n.for})`)));
  });
  return box;
}
