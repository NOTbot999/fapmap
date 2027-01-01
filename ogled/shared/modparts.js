// What a running mod gives to its own row in the window 🧩 Modi (user 28. 12. 2026: »pod njim pa v oknu dejanski window moda. vse opravljas iz tam«):
// the place its tool goes into, and the buttons of its player. No page here; the row asks (collections.js, modopen.js), the docks and the mods answer.
//
// Contract:
//   IN_ROW                                   the mods whose tool works in the row (the trial of 28. 12. 2026: five; the others open where they always did)
//   setRowPlace(view, id, el | null)         view "map" | "3d": the open row of a mod offers its place, or takes it back
//   rowPlace(view, id) -> element or null    where the tool of the mod goes now (docks.js of both views, map/view.js closeOthers)
//   setPlayer(id, {play(), pause(), prev?(), next?(), speeds?: [numbers], setSpeed?(v), state() -> {playing, speed, off?}}) -> drop()
//        a mod gets it as host.player(…) -> {note(), drop()}: note() says that the state has changed. An older app has no host.player
//   playerOf(id) -> the player or null
//   onPart(fn) -> off()                      fn(id): a player came, went or changed

export const IN_ROW = new Set(["sloj-arso-poplave", "tocke-waterfall", "parcela", "vlaki", "obramba-doline"]);

const places = new Map(), players = new Map(), ears = new Set();
const tell = (id) => { for (const fn of [...ears]) fn(id); };

export function setRowPlace(view, id, el) { if (el) places.set(`${view}:${id}`, el); else places.delete(`${view}:${id}`); }
export const rowPlace = (view, id) => places.get(`${view}:${id}`) || null;

export function setPlayer(id, player) {
  players.set(id, player);
  tell(id);
  return () => { if (players.get(id) === player) { players.delete(id); tell(id); } };
}
export const playerOf = (id) => players.get(id) || null;
export function onPart(fn) { ears.add(fn); return () => ears.delete(fn); }

// host.player of a mod: it goes when the mod is switched off
export const playerFor = (id, S) => (def) => { const drop = setPlayer(id, def); S.own(drop); return { drop, note: () => { if (players.get(id) === def) tell(id); } }; };
