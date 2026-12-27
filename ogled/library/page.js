// The page of a mod that is on this computer (came with the app or installed), opened by a click on its card (user 26. 12. 2026: »modpack ko klikneš naj se
// odpre: na vrhu ime, spodaj slike, pod njim pa seznam modov, ki so v njem«, »gumb nazaj iz modpacka«): ← Nazaj, the name, the pictures, a few words with
// ➕ Dodaj or the switch, and for a modpack its mods, each with a page of its own.
//
// Contract:
//   modPage(it, {t, rows: Map(id -> row), frame(row, size), src(row), act(row), size(row), open(id), back, from, enlarge(src, name), extra(row), more(row)}) -> [elements]
//   gallery(rows, {frame, src, open}) -> the pictures of several mods beside each other, each with its name
//   memberRows(it, rows) -> the rows of its mods, {id, name: id, unknown: true} for one that is not here
import { h } from "../shell/dom.js";
import { isSet, membersOf } from "../shared/modsets.js";

export function memberRows(it, rows) {
  return membersOf(it).map((id) => rows.get(id) || { id, name: id, unknown: true });
}

export function gallery(list, { frame, src, open }) {
  return h("div", { class: "l-gal", id: "l-gal" }, list.map((r) => {
    const s = src(r), inner = () => h("span", { class: "l-gal-none framed" }, frame(r, 84));
    return h("button", { type: "button", class: "l-gal-one", dataset: { pic: r.id }, disabled: r.unknown || null, onclick: () => open(r.id) },
      s ? h("img", { src: s, alt: "", loading: "lazy", onerror: (e) => e.target.replaceWith(inner()) }) : inner(),
      h("span", { class: "l-gal-name" }, r.name || r.id));
  }));
}

export function modPage(it, o) {
  const { t, rows, frame, src } = o, set = isSet(it), list = set ? memberRows(it, rows) : [], s = src(it);
  const facts = [t(`kinds.${o.kind(it)}`), it.version ? `${t("version")} ${it.version}` : null, it.size ? o.size(it) : null].filter(Boolean).join(" · ");
  const kinds = new Map();
  for (const r of list) if (!r.unknown) kinds.set(o.kind(r), (kinds.get(o.kind(r)) || 0) + 1);
  return [
    h("div", { class: "l-backbar" }, h("button", { type: "button", class: "b-btn", id: "l-back", onclick: o.back }, t("repo.back")), h("span", { class: "muted small" }, o.from)),
    h("div", { class: "l-page-head" }, h("span", { class: "framed" }, frame(it, 64)), h("div", {}, h("h2", { id: "l-title" }, it.name || it.id), h("div", { class: "muted small" }, facts))),
    set ? gallery(list, o)
      : s ? h("img", { class: "l-page-pic", id: "l-preview", src: s, alt: it.name || it.id, title: t("shots.enlarge"), onclick: () => o.enlarge(s, it.name || it.id), onerror: (e) => e.target.remove() }) : null,
    it.description ? h("p", { class: "l-desc" }, it.description) : null,
    (it.includes || []).length ? h("div", { class: "small l-includes" }, t("mgr.includes_label"), " ", it.includes.map((x) => h("span", { class: "l-tag inc" }, x))) : null,
    it.licence ? h("p", { class: "muted small", id: "l-page-licence" }, `${t("licence")}: ${it.licence}`) : null,
    h("div", { class: "b-toolbar l-acts", id: "l-page-acts" }, o.act(it), o.more?.(it) || null), o.extra?.(it) || null,
    set ? h("section", { class: "l-members", id: "l-members" }, h("h3", {}, t("page.mods", { n: list.length })),
      h("p", { class: "muted small" }, t("page.hint")),
      h("ul", { class: "l-mlist l-page-list" }, list.map((r) => h("li", { class: `l-member${r.unknown ? " ghost" : ""}`, dataset: { id: r.id }, tabindex: r.unknown ? null : "0",
        onclick: () => r.unknown || o.open(r.id), onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget && !r.unknown) o.open(r.id); } },
      h("span", { class: "l-mthumb framed" }, frame(r, 46)),
      h("div", { class: "l-mtext" }, h("span", { class: "l-name" }, r.name || r.id), h("small", { class: "muted" }, ` ${r.unknown ? t("page.unknown") : t(`kinds.${o.kind(r)}`)}`),
        r.description ? h("div", { class: "small l-what" }, o.line(r)) : null),
      r.unknown ? null : h("div", { class: "l-row-acts" }, o.act(r, true)))))) : null,
  ].filter(Boolean);
}
