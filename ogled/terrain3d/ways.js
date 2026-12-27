// The bridges, tunnels, tracks and roads of Slovenija 3D come from OpenStreetMap and from the list of a mod (»Promet – mostovi in predori«: the
// bridges OpenStreetMap does not have, app/terrain/gaps.py). When that list comes or goes with the mod's switch, their tiles are loaded
// again at once, without a new load of the page. The server says which list it uses ("ways" of /api/terrain/status); the
// switch of any other mod changes nothing here.
//
// Contract:
//   onWays(reload)   reload() is called when the answers of /api/terrain/{bridges,tunnels,rails,roads} have changed (what tilejson.js
//                    keeps of them is forgotten before that)

import { bus } from "../shared/bus.js";
import { bgFetch } from "../shared/net.js";
import { tileJsonClear } from "./tilejson.js";

const parts = [];
let list = null, turn = 0;                 // list: the one the tiles on the screen are from; null = not known (then they are loaded again)

async function look(first) {
  const mine = ++turn;
  let now;
  try {
    const r = await bgFetch("/api/terrain/status", { priority: 1, group: "3d" });
    now = r.ok ? (await r.json()).ways : undefined;
  } catch { /* the app does not answer: asked again with the next switch */ }
  if (mine !== turn || now === undefined || now === list) return;
  list = now;
  if (first) return;
  for (const what of ["bridges", "tunnels", "rails", "roads"]) tileJsonClear(`/api/terrain/${what}/`);
  for (const reload of parts) reload();
}

export function onWays(reload) {
  parts.push(reload);
  if (parts.length > 1) return;
  bus.on("workshop:installed", () => { look(false); });
  look(true);
}
