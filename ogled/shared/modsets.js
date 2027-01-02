// What a row of 🧩 Modi says about collections of mods, without a page (library/mods.js, collections.js, modswitch.js; tests/test_collections.py).
// A row = a record of GET /api/workshop/mods; a collection is a mod with members, or one of the library (type "collection").
//
// Contract:
//   isSet(row), membersOf(row) -> [ids], setsOf(rows, id) -> [rows of the collections that have it]
//   stopsWith(rows, row) -> [ids] of the mods that stop running when this one is switched off: itself and the members of a collection that
//                       are not ticked (or opened, guest) themselves and are in no other ticked collection
//   isOn(rows, row) -> it is switched on: by its own tick, or by a ticked collection that has it (viaOf). Only opened for now (guest): no; in a safe start
//                       collections run nothing (no via), so only what is ticked itself
//   viaOf(rows, row) -> [ids of the ticked collections that run it]; none for a collection and for a mod that failed
//   firstLine(row) -> the first sentence of its description, short
//   placesOf(row, t) -> [{view: "map" | "3d" | "", at, text}]   each place of it: at = the panel or menu of the map ("draw", "layers" …), the tab of ⛰ 3D teren, or what the mod adds; "modi": a game, only in 🧩 Modi
//   viewsOf(row) -> ["map", "3d"] or one of them: where it works
//   whereOf(row, t) -> "⛰ 3D teren → Okolje · ▤ Sloji": where a mod's tool stands (modplaces.js)

import { placeOf } from "./modplaces.js";
import { hasPart } from "../map/lidarpart.js";

export const isSet = (row) => row?.type === "collection" || !!row?.set || (row?.members || []).length > 0;      // set: also one the person emptied
export const membersOf = (row) => (row?.members || []).map((m) => m?.id || m);
export const setsOf = (rows, id) => rows.filter((r) => isSet(r) && membersOf(r).includes(id));
export function stopsWith(rows, row) {
  const held = (id) => setsOf(rows, id).some((s) => s.id !== row.id && s.type !== "collection" && s.enabled !== false);
  const stays = (id) => { const r = rows.find((x) => x.id === id); return r?.enabled !== false || !!r.guest; };      // or opened by itself
  const lib = row.type === "collection";                       // of the library: its tick is also the tick of its mods
  return [row.id, ...membersOf(row)].filter((id, i) => !held(id) && (i === 0 || lib || !stays(id)));
}
export const viaOf = (rows, row) => (isSet(row) || row.error ? [] : (row.via || []).filter((id) => rows.some((r) => r.id === id && r.enabled !== false)));
export const isOn = (rows, row) => row.enabled !== false || viaOf(rows, row).length > 0;
export const firstLine = (row) => {
  const s = String(row?.description || "").trim().split(/(?<=[.!?])\s+(?=\p{Lu})/u)[0].replace(/\.$/, "");
  return s.length > 90 ? `${s.slice(0, 89).replace(/\s+\S*$/, "")} …` : s;
};

export function placesOf(row, t) {
  const hooks = row.hooks || [], adds = row.adds || [], out = [];
  if (row.kind === "game") return [{ view: "", at: "modi", text: t("modi.at.modi") }];
  if (hooks.includes("map")) { const want = placeOf("map", row.id, row.place?.map), at = want === "lidar" && !hasPart() ? "draw" : want; out.push({ view: "map", at, text: t(`modi.at.${at}`) }); }
  if (hooks.includes("terrain3d")) {
    const tab = placeOf("3d", row.id, row.place?.["3d"]);
    out.push({ view: "3d", at: tab || "", text: tab ? `${t("modi.at.3d")} → ${t(`modi.tab.${tab}`)}` : t("modi.at.3d") });
  }
  for (const k of ["layer", "markers", "view", "theme", "look3d", "object"]) if (adds.includes(k)) { const at = k === "layer" && row.kind === "point" ? "poi" : { layer: "layers", markers: "poi" }[k] || k;      // (points of a pack stand in 📍 Markerji)
    out.push({ view: "", at, text: t(`modi.at.${at}`) }); }
  const one = out.filter((p, i) => out.findIndex((x) => x.text === p.text) === i);
  return one.length ? one : [{ view: "", at: "app", text: t("modi.at.app") }];
}
// a layer, points, a look of the app and what works behind the scenes are in both views. VIEWS: what the hooks of a mod do not say (a server part only for Slovenija 3D; points
// and a layer that come from the server and are on the map too)
const VIEWS = { "promet-mostovi": ["3d"], gradovi: ["map", "3d"], "casovni-stroj": ["map", "3d"] };
export function viewsOf(row) {
  const hooks = row.hooks || [], adds = row.adds || [];
  if (VIEWS[row.id]) return VIEWS[row.id];
  if (adds.some((k) => ["layer", "markers", "view", "theme"].includes(k)) || (row.members || []).length) return ["map", "3d"];
  const out = [hooks.includes("map") ? "map" : "", hooks.includes("terrain3d") || ["object", "terrain"].includes(row.kind) || adds.some((k) => ["look3d", "object"].includes(k)) ? "3d" : ""].filter(Boolean);
  return out.length ? out : ["map", "3d"];
}
export const whereOf = (row, t) => placesOf(row, t).map((p) => p.text).join(" · ");
