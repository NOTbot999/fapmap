// 🧭 Navigacija, 👣 Sledi GPX, 👥 Skupno delo and the lidar tools as mods (user 26. 12. 2026: »izklopljena orodja/gumbi naj postanejo modi«). Their code stays
// here in web/map (other mods use parts of it), the mods only put it on the map: the panel is made with the mod's own scope (modmap.js),
// so with the mod everything goes from the map: the button, what is drawn, the listeners. What the user saved stays.
//
// Contract:
//   TOOL_MODS = {route | tracks | collab | lidar: the id of its mod}
//   toolOn(name) -> is this panel there for use: true for every other panel of the map
//   toolMod({name, icon, load() -> module with createPanel, button = true (false: no button on the map, it is opened from elsewhere)}) -> {attach(host) -> panel, detach(panel), unsaved(panel) -> text | undefined}
//     panel.stop?()     ends timers and what runs outside the map (GPS, a hosted session)
//     panel.unsaved?()  what would be lost, as a text

import { extensionNow } from "../shared/extensions.js";
import { hasPart } from "./lidarpart.js";

export const TOOL_MODS = { route: "navigacija", tracks: "sledi-gpx", collab: "skupno-delo", lidar: "lidar-orodja" };
export const toolOn = (name) => !TOOL_MODS[name] || (!!extensionNow(TOOL_MODS[name]) && (name !== "lidar" || hasPart()));      // »Lidar« alone has no button: it opens from Slovenija 3D
const AFTER = { route: "draw", tracks: "route", lidar: "offline", collab: "lidar" };      // their places in the column of buttons

export function toolMod({ name, icon, load, button = true }) {
  return {
    async attach(host) {
      const { createPanel } = await load(), { view, t } = host;
      if (host.scope && !host.scope.live) return null;                    // switched off while it was loading
      const panel = createPanel(host);
      view.panels.set(name, panel);
      await view.ensurePanel(name);                                       // its element into the map
      const open = () => view.openPanel(name);
      if (button) view.fab.add({ id: name, icon, label: t(`map.rail.${name}`), elId: `m-btn-${name}`, column: true, after: AFTER[name], onClick: open });
      host.own(view.docks.own(TOOL_MODS[name], { open, isOpen: () => panel.isOpen() }));
      view.docks.recheck();                                               // the tools of other mods that belong into this panel
      host.own(() => setTimeout(() => view.docks.recheck()));
      return panel;
    },
    detach(panel) { panel?.stop?.(); },
    unsaved: (panel) => panel?.unsaved?.(),
  };
}
