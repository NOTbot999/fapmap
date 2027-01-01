// The mod »Kompas« in Slovenija 3D (host "terrain3d"): the strip at the top (strip.js); its switch and size stand in ⛰ 3D teren → Prikaz.
// Contract: attach(host) -> {strip}
import { prefs, settings } from "../shared/prefs.js";
import { createStrip } from "./strip.js";

export function attach(host) {
  const P = prefs(host), strip = createStrip(host, P);
  let panel = null;
  const close = () => { panel?.off(); panel?.el.remove(); panel = null; };
  const open = () => { if (panel) return; panel = settings(P, host.t); (host.panelPlace?.("kompas") || host.view?.el)?.append(panel.el); };
  const button = { id: "kompas", text: "🧭", label: host.t("kompas.title") };
  if (!host.addPanelTool?.({ ...button, tab: "show", open, close })) host.addRailButton({ ...button, onClick: () => (panel ? close() : open()) });      // an older app: a button of its own
  host.own(close);
  if (host.test) globalThis.__kompas3d = strip;
  return { strip };
}
export function detach() { delete globalThis.__kompas3d; }
