// The mod »Razgled« in Slovenija 3D (docs/EXTENSIONS.md, host "terrain3d"; docs/PLAN_MODI.md 2): the 🔭 rail button
// opens the viewshed tool (razgled.js). Nothing changes in the view until a place is picked.
//
// Contract: attach(host) -> {razgled}; listens to "fapmap:mod-command" {id: "razgled", cmd: open | close} (🤖 Franc)

import { createRazgled } from "./razgled.js";

export function attach(host) {
  const razgled = createRazgled(host);
  // a part of ⛰ 3D teren → Teren (host.addPanelTool, 24. 12. 2026); an older app has only the button in the column
  const button = { id: "razgled", text: "🔭", label: host.t("razgled.rail") };
  if (!host.addPanelTool?.({ ...button, tab: "terrain", open: () => razgled.open(), close: () => razgled.close() })) host.addRailButton({ ...button, onClick: () => razgled.toggle() });
  window.addEventListener("fapmap:mod-command", (e) => {
    const { id, cmd } = e.detail || {};
    if (id === "razgled" && ["open", "close"].includes(cmd)) razgled[cmd]();
  }, { signal: host.signal });
  if (host.test) globalThis.__razgled = razgled;
  return { razgled };
}

// off: the host undoes what it saw (web/shared/modscope.js), the rest is undone where it is made (host.own)
export function detach() { delete globalThis.__razgled; }
