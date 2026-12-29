// »Nariši Slovenijo« for the whole page (host "shell", before any view): it draws the two layers that the mod offers in ▤ Sloji (py/narisi_slovenijo/api.py entries; sloja.js).
import { addLayerKind } from "/shared/sources.js";
import { mine, everybody } from "./sloja.js";

export function attach({ api, t }) {
  addLayerKind("narisi-moje", { map: (ctx, _cfg, opacity) => mine(ctx, { api, t: ctx.t || t }, opacity) });
  addLayerKind("narisi-vse", { map: (ctx, _cfg, opacity) => everybody(ctx, { t: ctx.t || t }, opacity) });
}
export function detach() {}                        // the host takes the layer kinds back
