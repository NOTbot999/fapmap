// Point sources and search providers that extensions add (docs/EXTENSIONS.md): the map markers (web/map/markers.js),
// the 3D labels (web/terrain3d/poi.js) and the map search (web/map/search.js) ask here for a marker category's
// "source" they do not know themselves (the mod Jame: "caves", the cave register) and for more search results.
// Extensions register in their "shell" hook, before any view is shown.
//
// Contract:
//   addPointSource(name, {points: async (category) -> [{e, n, name, sub?, info?: string | [string], fill?, r?,
//                         card?}], popupRows?(point, {h, t}) -> [element], popupButtons?(point, {h, t, bus}) -> [element]})
//   pointSource(name) -> the source or undefined
//   pointsChanged(name)   the source has other points now (a choice in the mod's window): the map and Slovenija 3D ask points() again;
//                         onPoints(fn(name)) -> off()   for the two that draw them
//   addSearch({items: async () -> [{id, name, key?, cadastre?, e?, n?, icon?, sub?}], go(item, {bus, t, h, view, popup})})
//   searchProviders() -> [provider]
//   addLayerKind(kind, {map(ctx, cfg, opacity) -> Leaflet layer})   a "computed" layer kind an extension draws on the
//                         map (layers.js; any code mod)
//   layerKind(kind) -> the kind or undefined
//   addLayerInfo(layerId, {at?({lat, lon, e, n}) -> element | null, legend?(slot, {say, view: "map" | "3d"}) -> Promise})   what a mod tells about its own layer (1. 1. 2027):
//                         at: a click on the map while the layer is shown, a part of the "Podatki na tem mestu" popup; the element may fill itself later and then
//                         sends the bubbling event "fapmap:grown". The same function given for several layers is asked once.
//                         legend: instead of the legend in the layer file (▤ Sloji ⓘ, 📋 Vklopljeno); it may keep slot up to date while slot.isConnected
//   layerInfo(layerId) -> it or undefined
//   What a mod adds during its attach() goes with the mod when it is switched off (modscope.js)
//   A source's points() may return an array with a .message (text): the map and 3D show it once (e.g. a missing key)

import { current } from "./modscope.js";

const sources = new Map();
const searches = [];
const kinds = new Map();
const infos = new Map();
const drawers = new Set();

function keep(map, name, x) {
  map.set(name, x);
  current()?.own(() => { if (map.get(name) === x) map.delete(name); });
}

export function addLayerKind(kind, k) {
  if (typeof kind === "string" && k && typeof k.map === "function") keep(kinds, kind, k);
}

export function layerKind(kind) {
  return kinds.get(kind);
}

export function addLayerInfo(id, x) {
  if (typeof id === "string" && x && (typeof x.at === "function" || typeof x.legend === "function")) keep(infos, id, x);
}

export const layerInfo = (id) => infos.get(id);

export function addPointSource(name, src) {
  if (typeof name === "string" && src && typeof src.points === "function") keep(sources, name, src);
}

export function pointSource(name) {
  return sources.get(name);
}

export const pointsChanged = (name) => { for (const fn of [...drawers]) fn(name); };
export const onPoints = (fn) => { drawers.add(fn); return () => drawers.delete(fn); };

export function addSearch(provider) {
  if (!provider || typeof provider.items !== "function" || typeof provider.go !== "function") return;
  searches.push(provider);
  current()?.own(() => { const i = searches.indexOf(provider); if (i >= 0) searches.splice(i, 1); });
}

export function searchProviders() {
  return [...searches];
}
