// The mod »Časovni stroj« in Slovenija 3D (docs/EXTENSIONS.md, host "terrain3d"): the 🕰 rail button opens the panel
// (casovni3d.js). Until it is opened the view is as always; saved »zgodbe kraja« show as 📖 labels.
//
// Contract: attach(host) -> {casovni}

import { createCasovni3d } from "./casovni3d.js";
import { runCommand } from "./commands.js";

export function attach(host) {
  const casovni = createCasovni3d(host);
  host.addPanelTool?.({ id: "casovni-stroj", text: "🕰", label: host.t("casovni.rail"), tab: "show", open: () => casovni.toggle(), close: () => casovni.close() });       // a row in ⛰ 3D teren that opens its own window
  host.addRailButton({ id: "casovni-stroj", text: "🕰", label: host.t("casovni.rail"), onClick: () => casovni.toggle() });
  // 🤖 Franc (or any part of the page) drives the mod: window event "fapmap:mod-command" {id: "casovni-stroj", cmd, args}
  // (the one form of all mods, DOGOVOR_FRANC_UKAZI 22. 12.; words in sl.json casovni.franc). open / close; year, mode,
  // count, stories (commands.js). The 3D view must be on screen for the panel: when it is mounted but hidden, the hook
  // asks for it and runs the command once its canvas has a size
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== "casovni-stroj") return;
    const run = () => runCommand(casovni, d.cmd, d.args || {});
    const shown = () => host.view.eng?.canvas?.clientWidth > 0;
    if (d.cmd === "close" || shown()) { run(); return; }
    host.bus?.emit("view:open", { view: "3d" });
    let n = 0;
    const wait = () => (host.signal?.aborted ? null : shown() ? run() : ++n < 180 ? requestAnimationFrame(wait) : null);
    requestAnimationFrame(wait);
  }, { signal: host.signal });
  if (host.test) globalThis.__casovniStroj = casovni;
  return { casovni };
}

// off: the host undoes what it saw (web/shared/modscope.js), the rest is undone where it is made (host.own)
export function detach() { delete globalThis.__casovniStroj; }
