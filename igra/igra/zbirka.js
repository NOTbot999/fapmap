// The game »Nariši Slovenijo«: the drawings that came by links (povezava.js), kept in this browser. Besides it only moje.js (the own finished games) and oddaja.js (the tokens) keep anything; this one writes only when the player who got a
// drawing presses a button for it (add, remove, clear). What is kept are the codes of the links, so what comes back out of the browser goes through the same check as a link from a stranger.
//
// Contract:
//   createZbirka(keys, box = () => localStorage) -> {open, all, has, knows, add, remove, clear}      keys: all keys of the game
//   open(code) -> {id, turn, day, things} | null      a link looked at; nothing is kept
//   all() -> [{id, day, things}]      the same drawing sent again later (the same id) is one drawing: what is newer in it takes the place of what is older
//   has(drawing) -> bool: nothing in it would be new.   knows(drawing) -> "": not yet | "newer": this one is newer than what is there | "older".   add(code, day) -> "ok" | "had" | "full" | "bad" | "shut" (the browser does not let anything be kept);   remove(id), clear() -> bool
//   file(drawings) -> the text of the file that the mod in the app reads (📥 Uvozi risbe, map/tool.js)
import { refs } from "./runde.js?v=51cf81296b";
import { LIMIT, checked } from "../map/model.js?v=51cf81296b";
import { read } from "./povezava.js?v=51cf81296b";
const PLACE = "fapmap.narisi.prejete", MOST = 4 * LIMIT.drawings;

export function createZbirka(keys, box = () => localStorage) {
  // (another tab may have added something: always read anew. A link that this game cannot read is left where it is, a newer game may)
  const kept = () => { try { const l = JSON.parse(box().getItem(PLACE)); return Array.isArray(l) ? l.filter((x) => typeof x?.code === "string").map((x) => ({ code: x.code, day: String(x.day ?? "") })) : []; } catch { return []; } };
  const keep = (l) => { try { if (l.length) box().setItem(PLACE, JSON.stringify(l)); else box().removeItem(PLACE); return true; } catch { return false; } };
  const known = (k) => keys.includes(k), whole = (l) => checked({ drawings: l }, known), open = (code, day = "") => { const d = read(code, keys), [x] = d ? whole([{ ...d, name: "", day, help: true }]) : []; return x ? { ...x, turn: d.turn } : null; };
  const opened = (l) => l.map((x) => ({ ...x, d: open(x.code, x.day) })).filter((x) => x.d);
  // what is newer over what is older; null: together they would be more than a drawing may be
  const both = (old, d) => whole([{ ...d, things: { ...old?.things, ...d.things } }])[0] || null;
  const all = () => {
    const by = new Map();
    for (const { d } of opened(kept()).sort((a, b) => a.d.turn - b.d.turn)) by.set(d.id, both(by.get(d.id), d) || by.get(d.id));
    return whole([...by.values()]);
  };
  const same = (d) => opened(kept()).filter((x) => x.d.id === d.id);
  const has = (d) => { const l = same(d).filter((x) => x.d.turn >= d.turn); return Object.keys(d.things).every((k) => l.some((x) => x.d.things[k])); };
  return {
    open, all, has, knows: (d) => { const l = same(d); return !l.length ? "" : l.every((x) => x.d.turn < d.turn) ? "newer" : "older"; },
    add(code, day) {
      const d = open(code, day); if (!d) return "bad";
      if (has(d)) return "had";
      // an older link of the same drawing goes when the new one has everything that was in it
      const old = new Set(same(d).filter((x) => x.d.turn <= d.turn && Object.keys(x.d.things).every((k) => d.things[k])).map((x) => x.code)), l = kept().filter((x) => !old.has(x.code)), ids = new Set(opened(l).map((x) => x.d.id));
      const now = all().find((x) => x.id === d.id), then = Object.values({ ...now?.things, ...d.things }).flat().reduce((n, q) => n + q.length / 2, 0);
      if (now && then > LIMIT.points) return "bad";          // (a link made to push out a drawing that is there)
      if (l.length >= MOST || (!ids.has(d.id) && ids.size >= LIMIT.drawings)) return "full";
      return keep([...l, { code, day }]) ? "ok" : "shut";
    },
    remove: (id) => keep(kept().filter((x) => read(x.code, keys)?.id !== id)), clear: () => keep([]),
  };
}
export const file = (drawings) => JSON.stringify({ format: "fapmap-narisi-slovenijo", version: 1, ref: refs(), drawings });
