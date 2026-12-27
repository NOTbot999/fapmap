// The mod »Sledi GPX«: a tool of the map as a mod of its own (web/map/toolmod.js, the tool itself is web/map/tracks.js).
import { toolMod } from "/map/toolmod.js";

const tool = toolMod({ name: "tracks", icon: "footprints", load: () => import("/map/tracks.js") });
export const attach = tool.attach, detach = tool.detach, unsaved = tool.unsaved;
