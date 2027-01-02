// 🔍 Iskanje v Slovenija 3D (user 2026-12-14: "3D nima opcije za iskanje"): the same box as the map's search
// (web/map/search.js: places and addresses, D96 / WGS84 / DMS coordinates, the extensions' results such as the mod
// Jame's caves), opened from the rail button 🔍 or Ctrl+K while Slovenija 3D is shown; a result flies the camera there
// (view._goTo). The map's texts and styles (map.search.*, .m-search in /map/map.css) are loaded here when the map
// has not loaded them yet. In 3D the box searches no markers of the map (they are the map's Leaflet layers).
//
// Contract: createSearch3d(view) -> {open(), close(), toggle(), isOpen()}
//   view: the Terrain3D view (el, t, bus, api, state, _goTo)

import { h } from "../shell/dom.js";
import { loadPartTexts } from "../shared/texts.js";

export function createSearch3d(view, t) {
  let panel = null, loading = null;

  async function ensure() {
    if (panel) return panel;
    loading ||= (async () => {
      if (!document.querySelector("link[data-map-css]")) {
        document.head.append(h("link", { rel: "stylesheet", href: "/map/map.css", dataset: { mapCss: "1" } }));
      }
      await loadPartTexts("map", "/map/sl.json");
      const { createPanel } = await import("../map/search.js");
      const fetchJson = async (url, ttl = 86400) => {
        const r = await fetch(`/api/map/fetch?ttl=${Math.round(ttl)}&url=${encodeURIComponent(url)}`);
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
        return r.json();
      };
      const goTo = ({ lat, lon }) => view._goTo({ lat, lon });
      const p = createPanel({
        t, api: view.api, bus: view.bus,
        map: { fitBounds() {} },                       // 3D: the camera flies to the result's centre instead
        popup() {},                                    // 3D: the pin at the spot shows it
        view: { goTo, fetchJson, markers: { layers: new Map(), cats: new Map() } },
      });
      p.el.id = "t3-search";                           // not the map's ids (both boxes can be in the page)
      p.el.querySelector("input").id = "t3-search-input";
      p.el.querySelector("ul").id = "t3-search-results";
      p.el.classList.add("t3-search");
      view.el.append(p.el);
      panel = p;
      // it closes by itself too (Esc, a result was chosen): the rail button goes off
      new MutationObserver(() => view.fab?.setOn("search", p.isOpen())).observe(p.el, { attributes: true, attributeFilter: ["hidden"] });
      return p;
    })();
    return loading;
  }

  const api = {
    async open() { (await ensure()).open(); view.fab?.setOn("search", true); },
    close() { panel?.close(); view.fab?.setOn("search", false); },
    async toggle() { if (panel?.isOpen()) api.close(); else await api.open(); },
    isOpen: () => !!panel?.isOpen(),
  };
  // Ctrl+K while Slovenija 3D is shown (the map has its own)
  document.addEventListener("keydown", (e) => {
    if (view.state.get("view") !== "3d" || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
    e.preventDefault();
    api.open();
  });
  return api;
}
