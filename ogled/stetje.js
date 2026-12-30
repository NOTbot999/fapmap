// What is opened most in the Online map: a layer, a kind of points, a mod or the 3D that the person switches on goes to the counter of visits by its name only (Umami; zagon.js starts this only where
// the page has the counter). Never: a search, a place, a drawing, a layer or a mod that did not come with the page (its name is somebody's own), caves. What was on before the page stood is not counted.
// Of a window it is also told how long it was seen, in four classes (user, 29. 12. 2026: which windows are opened and for how long): one event for one opening, when the window closes or the page goes away.
//
// Contract:
//   times({doc, find(id) -> name|undefined, opened(id), count(name, again), now(), sent: how many this visit has told before}) -> {look(), end()}     look(): called every second; end(): the page goes away. »Čas <10 s: NAME«, »Čas 10–60 s: NAME«, »Čas 1–5 min: NAME«, »Čas 5+ min: NAME«
//   watch({bus, state, win, tools, ready(), names(), count(name)}) -> Promise     tools.opened(id): called by zagon.js for every tool window of a mod (its listener must stand before the app's own, which stops the event); ready(): resolves once the page of the app stands; names() -> stanje.json; count(name): once in a visit (make_site.py fapmapStej)

const NOT = /cave|jam[aeo]?(-|$)/;                                                 // tocke-cave-safe …
const TOOLS = { route: "navigacija", tracks: "sledi-gpx", collab: "skupno-delo", lidar: "lidar-orodja" };      // the map's buttons of mods (web/map/toolmod.js TOOL_MODS)

// the app's own windows; the rest are mods, known by the id of the window or of the fold in a panel, a few of Slovenija 3D only by their class
const OWN = { layers: "Sloji", poi: "Markerji", draw: "Risanje in merjenje", settings: "Nastavitve", offline: "Brez povezave", compare: "Primerjava", okno: "Modi", "t3-panel": "3D teren", "t3-settings": "Nastavitve" };
export const CLASSES = { "di-panel": "dezna-igra", "gc-panel": "gladke-ceste", "gd-panel": "gradovi", "gr-panel": "geoloski-rentgen", "hi-panel": "hitrost", "jp-panel": "jadralni-padalec", "kc-panel": "kamera", "ng-panel": "nad-meglo",
  "nn-panel": "nocno-nebo", "ok-panel": "orientacija", "po-panel": "pobocja", "pp-panel": "poplavni-scenarij", "rz-panel": "razgled", "se-panel": "sence", "ur-panel": "urejevalnik-3d", "zp-panel": "zvocna-pokrajina",
  "zv-panel": "zivali-v-gozdu", "cts-panel": "casovni-stroj", "vl-panel": "vlaki", "t3-panel": "t3-panel" };
const PLACES = { ...TOOLS, razlika: "razlika-terenov" };                                    // windows with another id than their mod
export function windowId(el) {
  const own = el.dataset.dock || el.dataset.win || (/^(m-panel|modi-[a-z0-9]+|menu|t3-loose)-/.test(el.id) && el.id.replace(/^(m-panel|modi-(map|3d)|menu|t3-loose)-/, ""));
  const id = own || (el.id === "t3-settings" && el.id) || CLASSES[[...el.classList].find((c) => Object.hasOwn(CLASSES, c))] || "", bare = id.replace(/^(set|mod)[:-]/, "");
  return Object.hasOwn(PLACES, bare) ? PLACES[bare] : bare;
}
const lasted = (ms) => (ms < 1e4 ? "<10 s" : ms < 6e4 ? "10–60 s" : ms < 3e5 ? "1–5 min" : "5+ min");
const MOST = 20;                                                                  // of these in one visit: the counter takes 40 names in a visit (make_site.py STEJ), the openings need their part

export function times({ doc, find, opened, count, now, sent = 0 }) {
  const at = new Map(); let last = now();
  const tell = (id, w) => { if (!w.told && w.ms > 0 && sent < MOST) { sent++; count(`Čas ${lasted(w.ms)}: ${Array.from(find(id)).slice(0, 37).join("")}`, true); } w.told = true; };     // 50 characters is the most a name of an event may have
  function look() {
    const t = now(), step = Math.min(t - last, 3000), here = new Map(); last = t;                                // a computer that slept did not look
    if (doc.hidden) return;                                                       // the windows wait
    for (const el of doc.querySelectorAll(".fw-win, .m-dock.open, .t3-dock.open")) {
      if (el.hidden || el.closest(".fw-win[hidden]")) continue;
      const id = windowId(el); if (find(id) !== undefined) here.set(id, here.get(id) || el.checkVisibility?.({ visibilityProperty: true }) !== false);    // behind a tab or in the other view: open, but not seen
    }
    for (const [id, w] of at) if (!here.has(id)) { if (w.seen) w.ms += step; tell(id, w); at.delete(id); }
    for (const [id, seen] of here) {
      let w = at.get(id); if (!w && !seen) continue;
      if (!w) { at.set(id, w = { ms: 1, told: false }); opened(id); } else if (seen && w.seen) w.ms += step;
      w.seen = seen;
    }
  }
  return { look, end() { for (const [id, w] of at) tell(id, w); } };
}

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
  const find = (id) => mods.get(id) ?? (Object.hasOwn(OWN, id) ? OWN[id] : undefined);
  if (win.document) {
    let sent = 0; try { const s = JSON.parse(sessionStorage.getItem("fapmap.steto")); if (Date.now() - s.t < 432e5) sent = s.n.filter((n) => n.startsWith("Čas ")).length; } catch { /* the first of this visit */ }      // make_site.py STEJ keeps them; the page may have been loaded anew
    const clock = times({ sent, doc: win.document, find, opened: (id) => count(`Karta mod: ${find(id)}`), count, now: () => performance.now() });
    setInterval(clock.look, 1000);
    const end = () => { clock.look(); clock.end(); };
    win.document.addEventListener("visibilitychange", () => { if (win.document.hidden) clock.end(); });       // a phone often never says more than this
    win.addEventListener("pagehide", end);
  }
  win.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-fab-btn], [data-mod-entry], .modi-open, [data-member], .m-dock-head, .t3-fold-head");       // a button in the column, a line in a menu, a mod in the window Modi or in a collection, a fold in a panel
    if (b) { const id = b.dataset.fabBtn || b.dataset.modEntry || b.dataset.open || b.dataset.member || b.closest("[data-dock]")?.dataset.dock; mod(b.closest("[data-fab='map']") && TOOLS[id] || id); }
  }, true);
}
