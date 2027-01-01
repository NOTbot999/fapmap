// The mod »Časovni stroj« for the whole page (docs/EXTENSIONS.md, host "shell", loaded before any view): it draws
// the map layer kind "casovni-stroj" (the layer »🕰 Časovni stroj« that the mod's server part offers in ▤ Sloji):
// the panel and the old photos on the 2D map (maplayer.js). This is the documented way to
// draw a layer (web/shared/sources.js addLayerKind); map/hook.js gives it its turn for the clicks.
//
// Contract: attach({bus, api, state}) -> undefined

import { t } from "/shared/texts.js";
import { addLayerKind } from "/shared/sources.js";
import { mapLayer } from "./maplayer.js";

export function attach({ api, state }) {
  addLayerKind("casovni-stroj", { map: (ctx, cfg) => mapLayer(ctx, { api, state, layerId: cfg.id, t }) });
}

export function detach() {}                        // the host takes the layer kind back
