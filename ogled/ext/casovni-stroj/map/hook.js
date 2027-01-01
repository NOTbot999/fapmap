// The mod »Časovni stroj« on the host "map": only its place in the row of those who wait for a click on the map (web/map/modmap.js: the click goes to the
// one whose turn it is). The layer itself is drawn by shell/maplayer.js, which gets the whole map of the page and would hear the clicks of other mods.
//
// Contract: attach(ctx), detach();  host.ctx = the ctx of the host "map" for this mod | null (an older app, or the map is not built yet)
export const host = { ctx: null };
export function attach(ctx) { host.ctx = ctx; }
export function detach() { host.ctx = null; }
