// The home of the collection »Sonce in dom« (docs/NACRT_SONCE_IN_DOM.md): one place, chosen once, for all its mods. It stays on this computer.
//
// Contract:
//   homeOf(M, load) -> {el (a row for M.body), start(), pick(), at: () => {lat, lon} | null, go(lat, lon)}      M of modkit.js (map)
//        warn(land of around(), houses of houses()): says that many heights are only guessed, or that the land over the border is missing (cleared with every new home)
//        load({lat, lon}) is called for the kept home (start) and for every new one, also when another mod of the collection has changed it (at its next start)
//        The places the user has saved elsewhere (Moji kraji, the markers of Risanje) stand under the button, one press makes one of them the home;
//        with no home chosen yet, they are shown open and a place named »Dom«, »Doma« or »Hiša« stands first (user 29. 12. 2026: the mod did not know the saved home).
//        It is never taken without a press: some mods then ask servers about its surroundings
//   savedPlaces(api, unnamed) -> Promise<[{name, lat, lon}]>;   isHome(name) -> bool (pure)
//   places outside Slovenia's terrain are the business of load
import { btn, row, h, keeper } from "/shared/modkit.js";

let shared = null;
const fine = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
export const isHome = (name) => /^(moj |naš )?(dom|doma|domov|hiša|hisa|home)$/i.test(String(name || "").trim());
export async function savedPlaces(api, unnamed = "") {
  const [a, b] = await Promise.all([["moji-kraji", "kraji"], ["map", "drawing"]].map(([id, key]) => keeper(api, id, key).load().catch(() => null)));
  const all = [...(Array.isArray(a?.places) ? a.places : []).map((p) => ({ name: p?.name, lat: p?.lat, lon: p?.lon })), ...(Array.isArray(b?.features) ? b.features : []).filter((f) => f?.type === "marker").map((f) => ({ name: f.name, lat: f.coords?.[0], lon: f.coords?.[1] }))];
  return all.filter(fine).map((p) => ({ ...p, name: String(p.name || "").trim() || unnamed })).sort((p, q) => isHome(q.name) - isHome(p.name)).slice(0, 30);
}
export function homeOf(M, load) {
  const { t, api } = M.host, W = (k) => t(`soncedom.${k}`);
  shared ||= { keep: keeper(api, "sonce-in-dom", "dom"), at: undefined };
  let mine = null;
  const warning = h("div", { class: "mk-note", hidden: true }), known = h("details", { class: "mk-note", hidden: true });
  function warn(land, houses) {
    const n = houses ? houses.filter((b) => b.guess).length : 0, out = [n > 2 && n > houses.length * 0.25 ? t("soncedom.guess", { n, all: houses.length }) : "", land?.gone > 0.04 ? W("border") : ""].filter(Boolean);
    warning.textContent = out.length ? `⚠️ ${out.join(" ")}` : ""; warning.hidden = !out.length;
  }
  const show = (p) => { mine = p; warn(); load(p); };
  async function go(lat, lon) {
    shared.at = { lat, lon };
    show(shared.at);
    if (!(await shared.keep.update((now) => ({ ...(now && typeof now === "object" ? now : {}), lat, lon })))) M.host.toast(W("unsaved"));
  }
  async function pick() { const p = await M.pick(W("picking")); if (p) await go(...p); }
  // the places saved elsewhere, read at every opening: one may be new
  async function others() {
    const list = await savedPlaces(api, W("mark")); known.hidden = !list.length;
    known.replaceChildren(h("summary", { style: "cursor:pointer" }, t("soncedom.saved", { n: list.length })), row(...list.map((p) => btn(`${isHome(p.name) ? "🏠" : "📌"} ${p.name}`, () => { known.open = false; go(p.lat, p.lon); }, { primary: isHome(p.name) }))));
    return list;
  }
  async function start() {
    const list = others().catch((e) => { console.warn("home", e); return []; });
    if (shared.at === undefined) { const k = await shared.keep.load(); if (shared.at === undefined) shared.at = fine(k) ? { lat: k.lat, lon: k.lon } : null; }
    const some = shared.at ? [] : await list;
    if (!M.isOpen()) return;
    if (!shared.at) { known.open = some.length > 0; M.say(`${W("first")}${some.length ? ` ${W("offer")}` : ""}`); return; }
    if (M.wiped) { M.say(W("hidden")); return; }                    // 🗑 (modkit.js)
    if (!mine || mine.lat !== shared.at.lat || mine.lon !== shared.at.lon) { M.drawn = true; show(shared.at); }
  }
  return { warn, el: h("div", {}, row(btn(W("choose"), pick, { primary: true, id: `${M.el.id || "sd"}-home` })), known, warning), start, pick, go, at: () => mine, forget() { mine = null; } };
}
