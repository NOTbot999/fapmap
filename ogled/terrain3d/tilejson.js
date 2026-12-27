// JSON tiles of the 3D layers (bridges, tunnels) loaded once per address (engine-core step 1: the speed probe saw
// the browser ask the same bridge / tunnel tile up to 20 times in one flight, as tiles were dropped behind the camera
// and wanted again). An answer is kept here (the most recently used KEEP addresses), so a tile wanted again is built
// from memory; an address already on its way is shared. An answer marked "stale" (the server's old copy, offline or
// Overpass busy) is not kept, so a fresh one is asked next time.
//
// Contract:
//   tileJson(url, opts) -> Promise<parsed JSON>   opts go to bgFetch (web/shared/net.js); rejects on an error or 202
//   tileJsonClear(prefix = "")                     forgets the kept answers whose address starts with prefix; one still on its way is
//                                                  given to those who wait for it, but not kept
//   tileJsonStats() -> {kept, going}

import { bgFetch } from "../shared/net.js";

const KEEP = 400;
const kept = new Map();              // url -> parsed answer (Map order = least recently used first)
const going = new Map();             // url -> Promise

export function tileJson(url, opts) {
  if (kept.has(url)) {
    const v = kept.get(url);
    kept.delete(url);
    kept.set(url, v);
    return Promise.resolve(v);
  }
  let p = going.get(url);
  if (!p) {
    p = (async () => {
      const r = await bgFetch(url, opts);
      if (!r.ok || r.status === 202) throw new Error(String(r.status));
      const j = await r.json();
      if (!j?.stale && going.get(url) === p) {
        kept.set(url, j);
        while (kept.size > KEEP) kept.delete(kept.keys().next().value);
      }
      return j;
    })().finally(() => { if (going.get(url) === p) going.delete(url); });
    going.set(url, p);
  }
  return p;
}

export function tileJsonClear(prefix = "") {
  for (const m of [kept, going]) for (const url of [...m.keys()]) if (url.startsWith(prefix)) m.delete(url);
}

export function tileJsonStats() { return { kept: kept.size, going: going.size }; }
