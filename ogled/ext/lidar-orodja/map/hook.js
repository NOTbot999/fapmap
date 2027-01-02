// The mod »Lidar: svoj in podrobni«: a tool of the map as a mod of its own (web/map/toolmod.js, the tool itself is web/map/lidar.js). No button on the map: it opens
// from Slovenija 3D → ⛰ 3D teren → 🏗 Prikaz, where the other settings of the terrain are (the user 1. 1. 2027); a mod with a part in it (lidarpart.js) gives it one.
import { toolMod } from "/map/toolmod.js";

const tool = toolMod({ name: "lidar", button: false, load: () => import("/map/lidar.js") });
export const attach = tool.attach, detach = tool.detach, unsaved = tool.unsaved;
