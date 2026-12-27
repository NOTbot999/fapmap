// The mod »Navigacija«: a tool of the map as a mod of its own (web/map/toolmod.js, the tool itself is web/map/route.js).
import { toolMod } from "/map/toolmod.js";

const tool = toolMod({ name: "route", icon: "route", load: () => import("/map/route.js") });
export const attach = tool.attach, detach = tool.detach, unsaved = tool.unsaved;
