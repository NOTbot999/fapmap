// »Mapa projekta« without the page: the shape of a project, and a project from a file made safe before anything of it is used.
//
// project = {format: "fapmap-projekt", version: 1, id, name, note, saved: ms, drawing: {…} | null, tracks: [{id, name, color, pts}], look: view | null, views: [view]}      look: the layers and the place at the last saving
// view = {name, base, overlays: [{id, visible, opacity}], poi: [id], at: {lat, lon} | null, zoom, view: "map" | "3d"}      as Franc keeps them (/api/store/franc/pogledi), with a name and zoom
//
// Contract:
//   cleanProject(x) -> project | null;   readFile(text) -> project (with a new id); throws Error("not_project" | "newer")
//   cleanView(v, name) -> view | null;   known(view, {layer(id), poi(id)}) -> {view: only what this app has, missing: n}
//   newId(now);   fileName(name);   sum(project) -> {id, name, note, saved, shapes, tracks: n, views}
//   newTracks(project's, kept) -> {add: [track], ids: [id of every track of the project]}      the same id with other points comes as a new track
export const FORMAT = "fapmap-projekt", VERSION = 1, EXT = ".fapprojekt", MAX_VIEWS = 50;
const text = (v, n, or = "") => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : or);
const place = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const ID = /^[A-Za-z0-9_-]{1,60}$/;

export const newId = (now = Date.now()) => `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const fileName = (name) => `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "projekt"}${EXT}`;

export function cleanView(v, name = "") {
  if (!v || typeof v !== "object" || typeof v.base !== "string") return null;
  return { name: text(name || v.name, 60, "?"), base: v.base.slice(0, 100), view: v.view === "3d" ? "3d" : "map", at: place(v.at) ? { lat: v.at.lat, lon: v.at.lon } : null, zoom: v.zoom >= 1 && v.zoom <= 22 ? v.zoom : 14,
    overlays: (Array.isArray(v.overlays) ? v.overlays : []).filter((o) => o && typeof o.id === "string").slice(0, 200).map((o) => ({ ...o, id: o.id.slice(0, 100), visible: o.visible !== false, ...(o.opacity >= 0 && o.opacity <= 1 ? { opacity: o.opacity } : { opacity: undefined }) })),
    poi: (Array.isArray(v.poi) ? v.poi : []).filter((x) => typeof x === "string").slice(0, 200) };
}
export function known(v, { layer, poi }) {
  const overlays = v.overlays.filter((o) => layer(o.id)), kinds = v.poi.filter((x) => poi(x)), base = layer(v.base) ? v.base : null;
  return { view: { ...v, base, overlays, poi: kinds }, missing: v.overlays.length - overlays.length + v.poi.length - kinds.length + (base ? 0 : 1) };
}
function cleanTrack(tr) {
  const pts = (Array.isArray(tr?.pts) ? tr.pts : []).filter(place).map((p) => ({ lat: p.lat, lon: p.lon, ...(Number.isFinite(p.ele) ? { ele: p.ele } : {}), ...(typeof p.time === "string" ? { time: p.time.slice(0, 40) } : {}) }));
  return pts.length > 1 ? { id: ID.test(tr.id || "") ? tr.id : "", name: text(tr.name, 120, "Sled"), color: /^#[0-9a-f]{6}$/i.test(tr.color || "") ? tr.color : "#e11d48", pts } : null;
}
export function cleanProject(x) {
  if (!x || typeof x !== "object" || x.format !== FORMAT || !(x.version <= VERSION)) return null;
  const views = (Array.isArray(x.views) ? x.views : []).map((v) => cleanView(v)).filter(Boolean).slice(0, MAX_VIEWS);
  return { format: FORMAT, version: VERSION, id: ID.test(x.id || "") ? x.id : newId(), name: text(x.name, 80, "Projekt"), note: text(x.note, 4000), saved: Number.isFinite(x.saved) ? x.saved : 0,
    drawing: x.drawing && Array.isArray(x.drawing.features) ? x.drawing : null, tracks: (Array.isArray(x.tracks) ? x.tracks : []).map(cleanTrack).filter(Boolean),
    look: cleanView(x.look) || views[0] || null, views };
}
export function readFile(s) {
  let x = null;
  try { x = JSON.parse(String(s).replace(/^\uFEFF/, "")); } catch { /* not ours */ }
  if (x?.format === FORMAT && x.version > VERSION) throw new Error("newer");
  const p = cleanProject(x);
  if (!p) throw new Error("not_project");
  return { ...p, id: newId() };                                      // never in the place of a project that is here
}
export const sum = (p) => ({ id: p.id, name: p.name, note: p.note, saved: p.saved, shapes: p.drawing?.features.length || 0, tracks: p.tracks.length, views: p.views });

const same = (a, b) => a.pts.length === b.pts.length && a.pts.every((p, i) => p.lat === b.pts[i].lat && p.lon === b.pts[i].lon);
export function newTracks(mine, kept) {
  const add = [], ids = [];
  for (const [i, tr] of mine.entries()) {
    const here = kept.find((k) => same(k, tr));
    if (here) { ids.push(here.id); continue; }
    const id = tr.id && !kept.some((k) => k.id === tr.id) && !ids.includes(tr.id) ? tr.id : `t_${newId()}${i}`;
    add.push({ ...tr, id }); ids.push(id);
  }
  return { add, ids };
}
