// The mod »Časovni stroj« for the whole page (docs/EXTENSIONS.md, host "shell", loaded before any view): it draws
// the map layer kind "casovni-stroj" (the layer »🕰 Časovni stroj« that the mod's server part offers in ▤ Sloji):
// the panel and the old photos on the 2D map (maplayer.js). The core gives code mods no "map" host, so this is the
// documented way to the map (web/shared/sources.js addLayerKind).
//
// Contract: attach({bus, api, state}) -> undefined

import { t } from "/shared/texts.js";
import { addLayerKind } from "/shared/sources.js";
import { mapLayer } from "./maplayer.js";

export function attach({ api, state }) {
  addLayerKind("casovni-stroj", { map: (ctx, cfg) => mapLayer(ctx, { api, state, layerId: cfg.id, t }) });
}

export function detach() {}                        // the host takes the layer kind back
