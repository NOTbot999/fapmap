// »NOVO« beside a mod for 7 days from the day it was public for the first time (user 1. 1. 2027). The same file serves the app and the public site.
//
// Contract:      row.first = seconds, from data/objave_modov.json (app/workshop/objave.py); without it a mod is never new
//   isNew(row, now = the clock, in seconds) -> bool      a clock that is wrong can only hide the sign
//   news(rows, membersOf, now, named?) -> the new ones, each thing once: a mod inside a new modpack that is in the rows too is told by the modpack;
//                                named(row): it was searched for by its own name, so it stands for itself
const WEEK = 7 * 86400, AHEAD = 86400;                       // so far before the first day a clock may be (time zones, a slow clock)

export function isNew(r, now = Date.now() / 1000) {
  const first = Number(r?.first);
  return first > 0 && now - first < WEEK && now - first > -AHEAD;
}

export function news(rows, membersOf, now = Date.now() / 1000, named = () => false) {
  const fresh = (rows || []).filter((r) => isNew(r, now)), inside = new Set(fresh.flatMap((r) => (membersOf(r) || []).filter((id) => id !== r.id)));
  return fresh.filter((r) => !inside.has(r.id) || named(r));
}
