// »Slovenija po blokih« in Slovenija 3D (host "terrain3d", docs/NACRT_BLOKI.md): the placed blocks are always drawn while the mod is on; the window for placing is the common frame of the small mods.
// Contract: attach(host) -> {stop()};  detach(value);  unsaved(value) -> text while something is not written yet
import { shared } from "../core/shared.js";
import { style } from "../core/style.js";
import { createScene } from "./scene.js";
import { make } from "./tool.js";

const ID = "slovenija-po-blokih";
export async function attach(host) {
  const { terrainTool } = await import("/shared/modkit.js");
  if (host.signal?.aborted) return null;
  style();
  const S = shared(host.api), V = createScene(host, S);
  if (host.test) globalThis.__bloki3d = { S, V };
  terrainTool(host, { id: ID, icon: "🟦", key: "bloki", make: (M) => { const t = make(M, S, V); M.gone(t.drop); return t; } });
  return { S, text: host.t("bloki.unsaved"), stop() { V.stop(); if (globalThis.__bloki3d?.V === V) delete globalThis.__bloki3d; } };
}
export async function detach(it) { it?.stop(); await it?.S.settled(); it?.S.stop(); }
export const unsaved = (it) => (it?.S.unsaved() ? it.text : "");
