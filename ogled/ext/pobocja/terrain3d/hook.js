// The mod »Nevarna pobočja« in Slovenija 3D (docs/EXTENSIONS.md, host "terrain3d"): the ⚠ rail button opens the panel (pobocja.js).
// 🤖 Franc drives it with "fapmap:mod-command" {id: "pobocja", cmd: open | close | snow | rock | soil | clear}.
//
// Contract: attach(host) -> {pobocja}

import { createPobocja } from "./pobocja.js";

export function attach(host) {
  const tool = createPobocja(host);
  // a part of ⛰ 3D teren → Teren (host.addPanelTool, 24. 12. 2026); an older app has only the button in the column
  const button = { id: "pobocja", text: "⚠", label: host.t("pobocja.title") };
  if (!host.addPanelTool?.({ ...button, tab: "terrain", open: () => tool.open(), close: () => tool.close() })) host.addRailButton({ ...button, onClick: () => tool.toggle() });
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== "pobocja") return;
    if (["snow", "rock", "soil"].includes(d.cmd)) tool.show(d.cmd);
    else if (["open", "close", "clear"].includes(d.cmd)) tool[d.cmd]();
  }, { signal: host.signal });
  if (host.test) globalThis.__pobocja = tool;
  return { pobocja: tool };
}

// off: the host undoes what it saw (web/shared/modscope.js), the rest is undone where it is made (host.own)
export function detach() { delete globalThis.__pobocja; }
