// The mod »Skupno delo«: a tool of the map as a mod of its own (web/map/toolmod.js, the tool itself is web/map/collab.js).
import { toolMod } from "/map/toolmod.js";

const tool = toolMod({ name: "collab", icon: "users", load: () => import("/map/collab.js") });
export const attach = tool.attach, detach = tool.detach, unsaved = tool.unsaved;
