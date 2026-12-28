// What is opened most in the Online map: a layer, a kind of points, a mod or the 3D that the person switches on goes to the counter of visits by its name only (Umami; zagon.js starts this only where
// the page has the counter). Never: a search, a place, a drawing, a layer or a mod that did not come with the page (its name is somebody's own), caves. What was on before the page stood is not counted.
//
// Contract:
//   watch({bus, state, win, tools, ready(), names(), count(name)}) -> Promise     tools.opened(id): called by zagon.js for every tool window of a mod (its listener must stand before the app's own, which stops the event); ready(): resolves once the page of the app stands; names() -> stanje.json; count(name): once in a visit (make_site.py fapmapStej)

const NOT = /cave|jam[aeo]?(-|$)/;                                                 // tocke-cave-safe …
const TOOLS = { route: "navigacija", tracks: "sledi-gpx", collab: "skupno-delo", lidar: "lidar-orodja" };      // the map's buttons of mods (web/map/toolmod.js TOOL_MODS)

export async function watch({ bus, state, win, tools, ready, names, count }) {
  const view3d = (e) => { if (e?.view === "3d") count("Karta 3D"); };
  bus.on("view:open", view3d);
  view3d(bus.last("view:open"));                                                  // the page may have opened with it
  await ready();
  const doc = await names(), by = (list) => new Map(list.filter((x) => !NOT.test(x.id)).map((x) => [x.id, x.name]));
  const layers = by(doc.layers.layers), points = by(doc.poi.categories), mods = by(doc.extensions);
  const say = (kind, list, id) => { if (list.has(id)) count(`Karta ${kind}: ${list.get(id)}`); };
  const on = () => new Set([state.get("base"), ...state.get("overlays").filter((o) => o.visible !== false).map((o) => o.id)]), marks = () => new Set(state.get("poi"));
  const news = (now, kind, list) => { const seen = now(); return () => { for (const id of now()) if (!seen.has(id)) { seen.add(id); say(kind, list, id); } }; };      // taken away and put back is not opened
  bus.on("layers:changed", news(on, "sloj", layers));
  bus.on("poi:changed", news(marks, "točke", points));
  const mod = (id) => say("mod", mods, String(id).replace(/^(set|mod)[:-]/, ""));      // the window or the button of a collection: set:<id>, set-<id>, mod-<id>
  bus.on("workshop:installed", (e) => {                                            // several at once: only when one of them goes on (»Vklopi vse« is not a choice of one)
    const on1 = (e.switched || [e]).filter((x) => x.enabled && x.version !== null);
    if (on1.length === 1) mod(on1[0].id);
  });
  bus.on("mod:open", (e) => mod(e.id));
  tools.opened = mod;
  win.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-fab-btn], [data-mod-entry], .modi-open, [data-member], .m-dock-head, .t3-fold-head");       // a button in the column, a line in a menu, a mod in the window Modi or in a collection, a fold in a panel
    if (b) { const id = b.dataset.fabBtn || b.dataset.modEntry || b.dataset.open || b.dataset.member || b.closest("[data-dock]")?.dataset.dock; mod(b.closest("[data-fab='map']") && TOOLS[id] || id); }
  }, true);
}
