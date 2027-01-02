// What a new user sees first (the user's own choice 25. 12. 2026, from their trial copy: a relief map over the whole window, three big see-through
// buttons in the middle and nothing else; the guide of guide.js explains the rest). Somebody who has ever used the app keeps everything as it is.
//
// Contract:
//   MAP_BASIC, BASIC_3D             the basic buttons of the map and of Slovenija 3D
//   FIRST                           {base, overlays, poi, settings, view: {center, zoom}}
//   seedFirst(state, api) -> Promise<bool>   true: this is a new user and the first look was set (saved with the next save of the state)
//   showBasic(state)                the basic buttons in the usual column on the right, in the usual size, and the row of views
//   fitPhone(state)                 on a phone the untouched first look gives way to the basic buttons at the edge (three big ones in the middle cover its map)
//   phoneRoad(api) -> Promise          before the mods are read: on a phone 👣 Sledi GPX with »Način za pot« is switched on once (before the mods are read); what the user switches off stays off
//   settleFirst(state)              the three big ones in the middle become the usual column as soon as the user switches on another button: more of them would cover the windows
//   bareBefore(column, viewId) -> bool   a saved column of alpha 2 that is still as the first look put it (Aa was no button of the list then, and not in sight)
//   guideWaits(state)               the guide was not finished or skipped yet

import { LOOK_DEFAULTS } from "./look.js";
import { isPhone } from "./phone.js";

export const MAP_BASIC = ["textsize", "layers", "poi", "legend", "search", "draw", "locate", "mods", "zoomin", "zoomout"];
export const BASIC_3D = ["textsize", "search", "layers", "poi", "legend", "panel", "mods", "overview"];
const FIRST_POS = { x: 0.5408, y: 0.3627 };
const VIEW = "/api/store/map/view", ROAD = "/api/store/phone/road";

// 🧭 Navigacija, 👣 Sledi GPX, the lidar tools and 👥 Skupno delo are mods (web/map/toolmod.js): not hidden here, or the button would not come when the user switches the mod on
export const FIRST = {
  base: "topo",
  overlays: [{ id: "lidar_hillshade", opacity: 0.45, visible: true }],
  poi: ["pipe", "toilets", "firstaid"],
  settings: {
    fab: { map: { hidden: [...MAP_BASIC, "compare", "offline", "home", "views"], pos: FIRST_POS, folded: false },
      "3d": { hidden: [...BASIC_3D, "low", "locate", "measure", "views"], asked: ["panel"], pos: FIRST_POS, folded: false } },
    ui: { hiddenViews: [], pillHidden: true, buttonScale: 300,
      look: { btnOpacity: 30, btnBlur: 0, panelOpacity: 86, panelBlur: 0, glow: "orange", fill: "green", ink: "dark" } },
    guide: { done: false },        // asked above: a mod in ⛰ 3D teren does not bring its button yet, showBasic does
  },
  view: { center: [46.12883, 14.81959], zoom: 10.5 },
};

const AREAS = ["map", "terrain3d", "tracks", "lidar"];      // work and settings of somebody who never changed a setting of ui/state

export async function seedFirst(state, api) {
  if (!state.isNew()) return false;
  // an area that cannot be read decides nothing
  try { for (const a of AREAS) if ((await api.get(`/api/store/${a}`)).keys.length) return false; } catch { return false; }
  const f = structuredClone(FIRST);
  state.setLayers({ base: f.base, overlays: f.overlays });
  state.setPoi(f.poi);
  for (const [k, v] of Object.entries(f.settings)) state.setSetting(k, v);
  // the place last: once it is there, the next start is no longer a first one
  try { await state.save(); await api.put(VIEW, f.view); } catch (e) { console.warn("first look not saved", e); }
  return true;
}

// a column without saved buttons has the basic ones already; a place and a size the user chose stay
export function showBasic(state) {
  const s = state.get("settings"), fab = { ...(s.fab || {}) }, ui = { ...(s.ui || {}), pillHidden: false };
  const first = (pos) => pos && pos.x === FIRST_POS.x && pos.y === FIRST_POS.y;
  for (const [view, basic] of [["map", MAP_BASIC], ["3d", BASIC_3D]]) {
    const c = fab[view];
    if (c) fab[view] = { ...c, hidden: (c.hidden || []).filter((id) => id !== "views" && !basic.includes(id)), pos: first(c.pos) ? null : c.pos ?? null, folded: false, foldedBar: false };
  }
  if (ui.buttonScale === FIRST.settings.ui.buttonScale) ui.buttonScale = 100;
  state.setSetting("fab", fab);
  state.setSetting("ui", ui);
}

const NOT_ON_PHONE = ["views", "textsize", "zoomin", "zoomout"];      // the row of views stays, two fingers zoom, Aa is in Nastavitve

export function fitPhone(state) {
  const s = state.get("settings"), pos = s.fab?.map?.pos;
  if (!isPhone() || s.ui?.buttonScale !== FIRST.settings.ui.buttonScale || pos?.x !== FIRST_POS.x || pos?.y !== FIRST_POS.y) return;
  showBasic(state);
  const fab = { ...state.get("settings").fab };
  for (const view of ["map", "3d"]) if (fab[view]) fab[view] = { ...fab[view], hidden: [...fab[view].hidden, ...NOT_ON_PHONE.filter((id) => view === "map" || !id.startsWith("zoom"))] };
  state.setSetting("fab", fab);
  const ui = state.get("settings").ui, { btnOpacity, panelOpacity } = LOOK_DEFAULTS;
  state.setSetting("ui", { ...ui, look: { ...ui.look, btnOpacity, panelOpacity } });      // small buttons on a bright map are not read through
}

// »Način za pot« is seen on a phone without looking for its mod (user 1. 1. 2027: »Da, takoj viden«). Only the button: the place is asked for and a track begins with a press in it.
// Somebody with saved tracks has had the mod before: when it is off, they switched it off themselves.
export async function phoneRoad(api) {
  if (!isPhone()) return;
  try {
    if (await api.get(`${ROAD}?missing=null`)) return;
    if (!(await api.get("/api/store/tracks")).keys.length) await api.put("/api/workshop/installed/sledi-gpx", { enabled: true });
    await api.put(ROAD, { asked: true });
  } catch (e) { console.warn("Sledi GPX not switched on", e); }        // asked again at the next start
}

export function settleFirst(state) {
  const first = FIRST.settings.fab, check = () => {
    const s = state.get("settings"), fab = s.fab || {};
    if (s.ui?.buttonScale !== FIRST.settings.ui.buttonScale) return;
    const middle = Object.keys(first).filter((v) => fab[v]?.pos?.x === FIRST_POS.x && fab[v].pos.y === FIRST_POS.y);
    if (!middle.some((v) => fab[v].mods?.length || first[v].hidden.some((id) => !fab[v].hidden?.includes(id)))) return;
    state.setSetting("ui", { ...s.ui, buttonScale: 100 });
    state.setSetting("fab", { ...fab, ...Object.fromEntries(middle.map((v) => [v, { ...fab[v], pos: null }])) });
  };
  check();
  state.subscribe("settings", check);
}

export function bareBefore(c, viewId) {
  const basic = { map: MAP_BASIC, "3d": BASIC_3D }[viewId], has = (id) => !!c?.hidden?.includes(id) || !!c?.order?.includes(id);
  return !!basic && !has("textsize") && c?.pos?.x === FIRST_POS.x && c.pos.y === FIRST_POS.y && basic.every((id) => id === "textsize" || c.hidden?.includes(id));
}

export const guideWaits = (state) => state.get("settings").guide?.done === false;
