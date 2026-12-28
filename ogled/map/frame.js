// The calm frame around Slovenia (25. 12. 2026, user: "Work on look next"): the GURS photo and the lidar shading end at the
// border, and the tile cache fills the rest with white boxes, so the first view of the app was a patchwork on white and
// grey. While such a base map is shown from far, everything outside the border has one colour, with a thin border line, and
// the sea, which both sources leave white, is blue. From far the photo's colours are evened out (its sheets are from
// different years and seasons): fully up to zoom FAR, then less and less, from zoom TRUE the colours are the photo's own.
// Near (from zoom NEAR) and on base maps that go on over the border nothing is covered.
//
// Contract:
//   createFrame({ L, map, api }) -> F
//   F.base(id)     the base map now shown ("gurs_dof", "lidar_hillshade@2026-12-11" …)
//   F.shown        is the frame on the map
//   F.check()      looks again: something else took it off the map or put it back (solo, view.js soloOff)
//   farness(zoom) -> 0 (the photo's own colours) ... 1 (evened out)
// CSS (map.css): .m-framed (the colour around), .m-far with --m-far 0 ... 1 (the evened photo), panes "frametint" (one hue over the photo) and "frame"

import { askBorder } from "./border.js";

const NEAR = 13, FAR = 9, TRUE = 12;
const ENDS_AT_BORDER = new Set(["gurs_dof", "lidar_hillshade"]);
const WORLD = [[25, -25], [65, -25], [65, 55], [25, 55]];

export const farness = (zoom) => Math.max(0, Math.min(1, (TRUE - zoom) / (TRUE - FAR)));

export function createFrame({ L, map, api }) {
  const el = map.getContainer();
  map.createPane("frametint").style.zIndex = 240;              // both over the base map, under every layer
  map.createPane("frame").style.zIndex = 250;
  let id = "", shape = null, asked = false;
  const F = {
    shown: false,
    base(next) { id = String(next || "").split("@")[0]; update(); },
    check: update,
  };
  function update() {
    const want = ENDS_AT_BORDER.has(id) && map.getZoom() < NEAR;
    const far = id === "gurs_dof" ? farness(map.getZoom()) : 0;
    el.classList.toggle("m-far", far > 0);
    el.style.setProperty("--m-far", far.toFixed(2));
    if (want && !shape) { load(); return; }
    F.shown = want;
    if (shape && want !== map.hasLayer(shape)) { if (want) shape.addTo(map); else shape.remove(); }
    el.classList.toggle("m-framed", want);
  }
  function load() {
    if (asked) return;
    asked = true;
    askBorder(api).then((d) => {
      const renderers = {};
      const part = (pane, rings, className) => L.polygon(rings, { pane, className, interactive: false, smoothFactor: 0.5,
        renderer: renderers[pane] ??= L.svg({ pane, padding: 1 }) });
      shape = L.layerGroup([part("frametint", d.rings, "m-frame-tint"), part("frame", [d.sea], "m-frame-sea"), part("frame", [WORLD, ...d.rings], "m-frame")]);
      update();
    }).catch(() => { asked = false; });                         // no border: the map stays as it was, asked again later
  }
  map.on("zoomend", update);
  return F;
}
