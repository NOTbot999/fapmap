// Pure helpers of "⛑ Prva pomoč" (firstaid.js, terrain3d/poi.js): the kinds, readable texts of the OpenStreetMap
// tags, distances and directions, and the server's block grid (app/map/firstaid.py: blocks of 0.2°). No DOM, so the
// tests run them in node (tests/test_firstaid_ui.py).
//
// Contract:
//   KINDS {kit, aed, post, hospital, doctors} -> {label, glyph (drawn on the map icon), text (in labels), fill};  NEAR_KINDS ("kit,aed"), ALL_KINDS
//   shownKinds(all) -> the kinds of the empty map "Samo prva pomoč" (kits, AED, posts; + hospitals, doctors when all)
//   ONLY_MIN_ZOOM: from this zoom the empty map loads points (as the layer: the 12 blocks nearest the middle of the view,
//               one block per question; the server's cache and limits stay)
//   blocksIn(w, s, e, n) -> [[bx, by]] · blockBbox(bx, by) -> "w,s,e,n" (the server's points?bbox= for one block)
//   accessText(v) -> "javno" | "zasebno" | "omejeno (…)" | v · whereText(tags) · hoursText(v)
//   fmtDist(m) -> "350 m" / "1,2 km" · arrow(deg) -> "↗" · DIR_WORDS {S: "proti severu", …}
//   detailRows(point) -> [[label, value]] for the popup · detail(point) -> {signs, rows, more}: these rows and everything else the tags say (shared/osmtags.js) · osmUrl(id) -> openstreetmap.org link · title(point)

import { accessWord, dateText, hoursText, labelled, tagRows } from "../shared/osmtags.js";
export { hoursText };

export const KINDS = {
  kit: { label: "Kovček prve pomoči", glyph: "✚", text: "✚", fill: "#16a34a" },
  aed: { label: "Defibrilator (AED)", glyph: "❤⚡", text: "❤️⚡", fill: "#dc2626" },
  post: { label: "Točka prve pomoči", glyph: "⛑", text: "⛑️", fill: "#0d9488" },
  hospital: { label: "Bolnišnica", glyph: "H", text: "🏥", fill: "#2563eb" },
  doctors: { label: "Zdravnik, ambulanta", glyph: "Dr", text: "🩺", fill: "#0891b2" },
};
export const NEAR_KINDS = "kit,aed";
export const ALL_KINDS = "kit,aed,post,hospital,doctors";
export const ONLY_MIN_ZOOM = 11;

export function shownKinds(all) {
  return all ? ALL_KINDS.split(",") : ["kit", "aed", "post"];
}
export const PER_DEG = 5;                     // blocks per degree (0.2° blocks), as in app/map/firstaid.py

const r9 = (v) => Math.round(v * 1e9) / 1e9;

export function blocksIn(w, s, e, n) {
  const x0 = Math.floor(r9(w * PER_DEG)), y0 = Math.floor(r9(s * PER_DEG));
  const x1 = Math.max(x0, Math.ceil(r9(e * PER_DEG)) - 1), y1 = Math.max(y0, Math.ceil(r9(n * PER_DEG)) - 1);
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}

export function blockBbox(bx, by) {
  return [bx / PER_DEG, by / PER_DEG, (bx + 1) / PER_DEG, (by + 1) / PER_DEG].map((v) => v.toFixed(4)).join(",");
}

const ACCESS = { yes: "javno", public: "javno", permissive: "javno", private: "zasebno", no: "zasebno", restricted: "omejeno", designated: "omejeno", destination: "omejeno" };

export function accessText(v) {
  const k = String(v || "").trim().toLowerCase();
  if (!k) return "";
  return ACCESS[k] || `omejeno (${accessWord(k) || String(v).trim()})`;
}

export function whereText(tags = {}) {
  const parts = [];
  const spot = tags["defibrillator:location:sl"] || tags["defibrillator:location"] || tags.location;
  if (spot) parts.push(spot);
  const indoor = String(tags.indoor || "").toLowerCase();
  if (indoor === "yes" || indoor === "room" || indoor === "area") parts.push("v stavbi");
  else if (indoor === "no") parts.push("zunaj");
  const level = String(tags.level ?? "").trim();
  if (level) parts.push(level === "0" ? "pritličje" : /^-?\d+$/.test(level) && +level < 0 ? `klet (${level})` : `nadstropje ${level}`);
  return parts.join(" · ");
}

export function fmtDist(m) {
  if (!Number.isFinite(m)) return "";
  if (m < 1000) return `${m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1).replace(".", ",") : Math.round(km)} km`;
}

const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
export function arrow(deg) { return ARROWS[Math.floor((((deg % 360) + 360) % 360 + 22.5) / 45) % 8]; }

export const DIR_WORDS = { S: "proti severu", SV: "proti severovzhodu", V: "proti vzhodu", JV: "proti jugovzhodu",
  J: "proti jugu", JZ: "proti jugozahodu", Z: "proti zahodu", SZ: "proti severozahodu" };

export function title(p) { return p.name || KINDS[p.kind]?.label || "Prva pomoč"; }

export function detailRows(p) {
  const tg = p.tags || {}, rows = [];
  const add = (label, value) => { if (value) rows.push([label, value]); };
  add("Vrsta", KINDS[p.kind]?.label);
  add("Dostop", accessText(tg.access));
  add("Kje", whereText(tg));
  add("Odprto", hoursText(tg.opening_hours));
  add("Upravlja", tg.operator);
  add("Telefon", tg.phone || tg["contact:phone"] || tg["emergency:phone"]);
  add("Opis", tg["description:sl"] || tg.description);
  add("Preverjeno", dateText(tg.check_date || tg["survey:date"]));
  return rows;
}

const first = (tg, ...keys) => keys.find((k) => tg[k]);
const KIND_TAG = /^(defibrillator|first_aid_kit|first_aid)$/;
export function detail(p) {
  const tg = p.tags || {};
  const said = new Set(["name", "access", first(tg, "defibrillator:location:sl", "defibrillator:location", "location"), "indoor", "level", "opening_hours", "operator", "amenity", "healthcare", KIND_TAG.test(tg.emergency) ? "emergency" : "",
    first(tg, "phone", "contact:phone", "emergency:phone"), first(tg, "description:sl", "description"), first(tg, "check_date", "survey:date")]);
  const other = tagRows(Object.fromEntries(Object.entries(tg).filter(([k]) => !said.has(k))), p.name);
  return { signs: other.signs, rows: [...detailRows(p).map(([a, b]) => labelled(a, b)), ...other.rows], more: other.more };
}

export function osmUrl(id) {
  const m = /^([nwr])(\d+)$/.exec(String(id || ""));
  return m ? `https://www.openstreetmap.org/${{ n: "node", w: "way", r: "relation" }[m[1]]}/${m[2]}` : "";
}
