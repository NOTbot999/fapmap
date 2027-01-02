// The home of the collection »Sonce in dom« (docs/NACRT_SONCE_IN_DOM.md): one place, chosen once, for all its mods. It stays on this computer.
//
// Contract:
//   homeOf(M, load) -> {el (a row for M.body), start(), pick(), at: () => {lat, lon} | null, go(lat, lon)}      M of modkit.js (map)
//        warn(land of around(), houses of houses()): says that many heights are only guessed, or that the land over the border is missing (cleared with every new home)
//        load({lat, lon}) is called for the kept home (start) and for every new one, also when another mod of the collection has changed it (at its next start)
//        The saved places of the user (places.js) stand under the button, one press makes one of them the home. None is taken without a press: some mods then ask servers about its surroundings
//   savedPlaces(api), isHome(name)   places.js
//   places outside Slovenia's terrain are the business of load
import { btn, row, h, keeper } from "/shared/modkit.js";
import { placeRow, savedPlaces, isHome } from "/shared/places.js";

export { savedPlaces, isHome };

let shared = null;
const fine = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
export function homeOf(M, load) {
  const { t, api } = M.host, W = (k) => t(`soncedom.${k}`);
  shared ||= { keep: keeper(api, "sonce-in-dom", "dom"), at: undefined };
  let mine = null;
  const warning = h("div", { class: "mk-note", hidden: true }), known = placeRow({ api, t, toast: (m) => M.host.toast(m) }, (p) => go(p.lat, p.lon));
  M.gone(() => known.end());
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
  async function pick() { const p = await M.pick(W("picking"), { places: false }); if (p) await go(...p); }
  async function start() {
    const list = known.refresh();
    if (shared.at === undefined) { const k = await shared.keep.load(); if (shared.at === undefined) shared.at = fine(k) ? { lat: k.lat, lon: k.lon } : null; }
    const some = shared.at ? [] : await list;
    if (!M.isOpen()) return;
    if (!shared.at) { M.say(`${W("first")}${some.length ? ` ${W("offer")}` : ""}`); return; }
    if (M.wiped) { M.say(W("hidden")); return; }                    // 🗑 (modkit.js)
    if (!mine || mine.lat !== shared.at.lat || mine.lon !== shared.at.lon) { M.drawn = true; show(shared.at); }
  }
  return { warn, el: h("div", {}, row(btn(W("choose"), pick, { primary: true, id: `${M.el.id || "sd"}-home` })), known.el, warning), start, pick, go, at: () => mine, forget() { mine = null; } };
}
