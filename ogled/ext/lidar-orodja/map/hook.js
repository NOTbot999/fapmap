// The mod »Lidar: vrtače in strukture«: a tool of the map as a mod of its own (web/map/toolmod.js, the tool itself is web/map/lidar.js).
import { toolMod } from "/map/toolmod.js";

const tool = toolMod({ name: "lidar", icon: "lidar", load: () => import("/map/lidar.js") });
export const attach = tool.attach, detach = tool.detach, unsaved = tool.unsaved;
