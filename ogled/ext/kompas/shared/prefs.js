// The two choices of the compass, the same for the 3D view and the map, and the small panel with them.
//
// Contract:
//   prefs(host) -> {S: {on, size}, set(part), watch(fn) -> off()}    one for the page; size in percent; fn runs after every change and after the load
//   settings(P, t) -> {el, off()}      the switch, the size and the note
import { h } from "/shell/dom.js";
import { createKeep } from "/shared/keep.js";

export const FIRST = { on: true, size: 100 }, SIZE = { min: 70, max: 160, step: 10 };
let one = null, users = 0;                               // forgotten when the last view lets go of it: switched on again, the mod has a new api

export function prefs(host) {
  users++;
  host.signal?.addEventListener("abort", () => { if (!--users) one = null; });
  if (one) return one;
  const keep = createKeep({ api: host.api, id: "kompas", sandbox: !!host.test }), S = { ...FIRST }, fns = new Set(), mine = new Set();
  const tell = () => { for (const fn of [...fns]) fn(S); };
  const take = (p) => {
    if (typeof p.on === "boolean") S.on = p.on;
    if (Number.isFinite(p.size)) S.size = Math.max(SIZE.min, Math.min(SIZE.max, p.size));
  };
  keep.load().then((p) => { take(Object.fromEntries(Object.entries(p).filter(([k]) => !mine.has(k)))); tell(); });      // what was chosen meanwhile stays
  return one = { S, set(part, save = true) { for (const k of Object.keys(part)) mine.add(k); take(part); tell(); if (save) keep.save(part); }, watch(fn) { fns.add(fn); return () => fns.delete(fn); } };
}

export function settings(P, t) {
  const on = h("input", { type: "checkbox", id: "kompas-on", onchange: () => P.set({ on: on.checked }) }), out = h("output", {});
  const size = h("input", { type: "range", ...SIZE, "aria-label": t("kompas.size"), oninput: () => P.set({ size: +size.value }, false), onchange: () => P.set({ size: +size.value }) });
  const paint = () => { on.checked = P.S.on; size.value = String(P.S.size); out.textContent = `${P.S.size} %`; };
  paint();
  const el = h("div", { class: "kompas-set" }, h("label", {}, on, t("kompas.show")), h("label", {}, h("span", {}, t("kompas.size")), size, out), h("p", {}, t("kompas.note")));
  return { el, off: P.watch(paint) };
}
