// »Slovenija po blokih« on the map (host "map", docs/NACRT_BLOKI.md): the placed pixels are always drawn while the mod is on; the window for placing is the common frame of the small mods.
// Contract: attach(ctx) -> {stop()};  detach(value);  unsaved(value) -> text while something is not written yet
import { shared } from "../core/shared.js";
import { style } from "../core/style.js";
import { createLayer } from "./layer.js";
import { make } from "./tool.js";

const ID = "slovenija-po-blokih";
export async function attach(ctx) {
  const { mapTool } = await import("/shared/modkit.js");
  if (ctx.signal?.aborted) return null;
  style();
  const S = shared(ctx.api), V = createLayer(ctx, S);
  mapTool(ctx, { id: ID, icon: "🟦", key: "bloki", make: (M) => { const t = make(M, S, V); M.gone(t.drop); return t; } });
  return { S, text: ctx.t("bloki.unsaved"), stop() { V.stop(); } };
}
export async function detach(it) { it?.stop(); await it?.S.settled(); it?.S.stop(); }
export const unsaved = (it) => (it?.S.unsaved() ? it.text : "");
