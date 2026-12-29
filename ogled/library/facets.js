// The search of 🧩 Modi (user 26. 12. 2026: »multi category search«, as on bolha and mimovrste): groups of tick boxes with the number of hits. Several
// values in a group = any of them; several groups = all of them; a group with nothing ticked does not limit. No page here (tests/test_mod_facets.py).
//
// Contract:
//   GROUPS                       the groups in order: kind, pack, state, source, rating, size, date, downloads, licence
//   valuesOf(group, row, ctx) -> [value]       ctx = {packs: Map(mod id -> [pack ids]), now (seconds), online}
//   packsOf(rows) -> {of: Map(mod id -> [pack ids]), names: Map(pack id -> name)}
//   matches(row, q, ctx) -> 0 no hit … 3 in the name      every word of q must be in the row (case and accents do not matter)
//   search(rows, {q, picks: {group: Set}, ctx}) -> {rows, counts: {group: Map(value -> n)}}     counts: what a tick would show with the other groups as
//                                they are; a value without a hit is there only when it is ticked
//   sortRows(rows, key, dir, {q, ctx}) -> a new array            SORT_KEYS, SORT_DIR[key] the direction a sort starts in
import { KINDS, kindOf } from "../shared/modframe.js";
import { isSet, membersOf } from "../shared/modsets.js";
import { newer, sourceKey } from "./mods.js";

export const GROUPS = ["where", "kind", "pack", "state", "source", "rating", "size", "date", "downloads", "licence"];
const ORDER = { kind: KINDS, state: ["on", "off", "none", "update"], rating: ["4", "3", "2", "1", "none"], size: ["s", "m", "l", "xl", "none"],
  date: ["week", "month", "year", "older", "none"], downloads: ["100", "10", "1", "0"] };
export const SORT_KEYS = ["match", "name", "popular", "rating", "added", "updated", "size"];
export const SORT_DIR = { match: "desc", name: "asc", popular: "desc", rating: "desc", added: "desc", updated: "desc", size: "desc" };
const DAY = 86400, KB = 1024;

export const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
const author = (r) => (typeof r.author === "object" ? r.author?.name : r.author) || "";
const when = (r) => Number(r.updated ?? r.installed_at) || 0;
const added = (r) => Number(r.added ?? r.created ?? r.installed_at ?? r.updated) || 0;
const stars = (r) => (r.rating?.count ? Number(r.rating.average) || 0 : 0);

export function packsOf(rows) {
  const of = new Map(), names = new Map();
  for (const r of rows || []) {
    if (!isSet(r)) continue;
    names.set(r.id, r.name || r.id);
    for (const id of new Set(membersOf(r))) of.set(id, [...(of.get(id) || []), r.id]);
  }
  return { of, names };
}

export function valuesOf(group, r, ctx = {}) {
  switch (group) {
    case "where": return r.where ? [r.where] : [];            // only in the viewer of the site: "here" | "app"
    case "kind": return [kindOf(r)];
    case "pack": return isSet(r) ? [r.id] : ctx.packs?.get(r.id) || [];
    case "state": {
      const here = !!(r.installed || r.local), out = [!here ? "none" : r.enabled === false && !(r.via || []).length && !r.guest ? "off" : "on"];
      if (here && (r.update || (r.latest && newer(r.latest, r.installed || r.version)))) out.push("update");
      return out;
    }
    case "source": return [r.source === "shelf" ? "shelf" : sourceKey(r)];
    case "rating": { const s = stars(r); return [s ? String(Math.min(4, Math.max(1, Math.floor(s)))) : "none"]; }
    case "size": { const n = Number(r.size) || 0; return [!n ? "none" : n < 100 * KB ? "s" : n < KB * KB ? "m" : n < 10 * KB * KB ? "l" : "xl"]; }
    case "date": {
      const t = when(r), days = ((ctx.now ?? Date.now() / 1000) - t) / DAY;
      return [!t ? "none" : days <= 7 ? "week" : days <= 31 ? "month" : days <= 366 ? "year" : "older"];
    }
    case "downloads": { const n = Number(r.downloads) || 0; return [n >= 100 ? "100" : n >= 10 ? "10" : n ? "1" : "0"]; }
    case "licence": return r.licences?.length ? r.licences : r.licence ? [r.licence] : [];
    default: return [];
  }
}

export function matches(r, q, ctx = {}) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const name = plain(r.name || r.id), packs = (ctx.packs?.get(r.id) || []).map((id) => ctx.names?.get(id) || id);
  const rest = plain([r.id, author(r), r.description, ...(r.includes || []), ...(r.tags || []), ...packs, ...membersOf(r),
    ...membersOf(r).map((id) => ctx.modNames?.get(id) || ""), ctx.kindNames?.[kindOf(r)] || ""].join(" "));
  if (!words.every((w) => name.includes(w) || rest.includes(w))) return 0;
  return words.every((w) => name.includes(w)) ? (name.startsWith(words[0]) ? 3 : 2) : 1;
}

export function search(rows, { q = "", picks = {}, ctx = {} } = {}) {
  const chosen = GROUPS.filter((g) => picks[g]?.size), counts = Object.fromEntries(GROUPS.map((g) => [g, new Map()])), out = [];
  for (const r of rows || []) {
    if (!matches(r, q, ctx)) continue;
    const vals = Object.fromEntries(GROUPS.map((g) => [g, valuesOf(g, r, ctx)]));
    const fails = chosen.filter((g) => !vals[g].some((v) => picks[g].has(v)));
    if (!fails.length) out.push(r);
    for (const g of GROUPS) {
      if (fails.length > 1 || (fails.length === 1 && fails[0] !== g)) continue;
      for (const v of vals[g]) counts[g].set(v, (counts[g].get(v) || 0) + 1);
    }
  }
  for (const g of GROUPS) {
    for (const v of picks[g] || []) if (!counts[g].has(v)) counts[g].set(v, 0);
    const o = ORDER[g], nm = (v) => ctx.names?.get(v) || v;
    counts[g] = new Map([...counts[g]].sort(([a], [b]) => (o ? o.indexOf(a) - o.indexOf(b) : String(nm(a)).localeCompare(String(nm(b)), "sl"))));
  }
  return { rows: out, counts };
}

export function sortRows(rows, key = "name", dir = SORT_DIR[key], { q = "", ctx = {} } = {}) {
  const nm = (r) => String(r.name || r.id || ""), byName = (a, b) => nm(a).localeCompare(nm(b), "sl", { sensitivity: "base" });
  const val = { match: (r) => matches(r, q, ctx), popular: (r) => Number(r.downloads) || 0, rating: stars, added, updated: when, size: (r) => Number(r.size) || 0 }[key];
  const sign = dir === "asc" ? 1 : -1;
  if (!val) return [...(rows || [])].sort((a, b) => sign * byName(a, b));
  return [...(rows || [])].map((r) => [val(r), r]).sort(([x, a], [y, b]) => (!x || !y ? !x - !y : sign * (x - y)) || byName(a, b)).map(([, r]) => r);
}
