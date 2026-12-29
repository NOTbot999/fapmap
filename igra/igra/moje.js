// »Nariši Slovenijo«: what the player drew here. A finished game is kept in this browser, also when it is handed over to nobody, for the layer »Moje risbe« (shell/sloja.js; user 29. 12. 2026:
// »en samo moje risbe«). The page of the game and Online map stand on one address, so they see the same drawings. Nothing is sent anywhere; what comes out is checked as a drawing of a stranger is.
//
// Contract:
//   createMoje(box = () => localStorage) -> {all, add, remove, clear}
//   all() -> [{id, day, things}]  (model.js), the newest first
//   add({id, day, rounds: [{key, strokes}]}) -> "ok" | "none" (nothing was drawn) | "big" (more than a drawing may be, also made simpler) | "full" (no room: nothing old is thrown away for it) | "shut" (the browser keeps nothing);   the same id again takes the place of the old one
//   remove(id), clear() -> bool
import { LIMIT, checked, flat, kindOf, pairs, thin } from "../map/model.js?v=51cf81296b";
export const PLACE = "fapmap.narisi.moje", MOST = 100, ROOM = 1_500_000;          // (characters; the whole browser store of a page has some 5 million)

export function createMoje(box = () => localStorage) {
  const all = () => { try { return checked({ drawings: JSON.parse(box().getItem(PLACE)) }).map(({ id, day, things }) => ({ id, day, things })); } catch { return []; } };
  const keep = (l) => { try { if (l.length) box().setItem(PLACE, JSON.stringify(l)); else box().removeItem(PLACE); return true; } catch { return false; } };
  return {
    all,
    add({ id, day, rounds }) {
      let d = null, any = false;
      for (const tol of [25, 60, 120, 250, 500]) {                  // a drawing of very many lines is made simpler
        const things = {};
        for (const { key, strokes } of rounds) {
          const dot = kindOf(key) === "point", l = (dot ? strokes.slice(-1).map((q) => q.slice(0, 2)) : strokes.map((q) => flat(thin(pairs(q), tol)))).map((q) => q.map(Math.round)).filter((q) => q.length >= (dot ? 2 : 4)).slice(0, LIMIT.strokes);
          if (l.length) things[key] = l;
        }
        any ||= Object.keys(things).length > 0; [d] = checked({ drawings: [{ id, day, name: "", things }] });
        if (d || !any) break;
      }
      if (!d) return any ? "big" : "none";
      const l = [{ id: d.id, day: d.day, things: d.things }, ...all().filter((x) => x.id !== id)];
      if (l.length > MOST || JSON.stringify(l).length > ROOM) return "full";
      return keep(l) ? "ok" : "shut";
    },
    remove: (id) => keep(all().filter((x) => x.id !== id)), clear: () => keep([]),
  };
}
