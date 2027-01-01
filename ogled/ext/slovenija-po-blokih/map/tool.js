// »Slovenija po blokih« on the map: a pixel of 10 × 10 cm for a click. With a mouse a click places it; with a finger the first tap aims and the second one (or the button) places.
import { d96ToWgs84 } from "/shared/coords.js";
import { gameWindow } from "../core/window.js";
import { PALETTE } from "../core/palette.js";
import { keyOf } from "../core/grid.js";
import { PLACE } from "./layer.js";

const AGAIN = 12;                                                    // a second tap this near (px) means the pixel that is aimed at
const DEEP = 24;                                                     // the map goes this near while the window is open (otherwise to 21)

export function make(M, S, V) {
  const { map, view } = M.host, box = map.getContainer(), usual = map.getMaxZoom(), raised = new Map();
  let open = false, aim = null, moved = 0;
  const G = gameWindow(M, S, { where: "map", place: () => aim && go(aim), home: (b) => { const w = d96ToWgs84((b.x + 0.5) / 10, (b.y + 0.5) / 10); map.setView([w.lat, w.lon], 23, { animate: false }); } });
  const colour = () => (G.mode === "put" ? PALETTE[G.colour] : null);
  const show = () => { V.aim(open ? (aim ? { x: aim[0], y: aim[1], colour: colour() } : false) : null); };
  G.onChange = show;
  const point = (c, sure) => { aim = c; G.aimed(!!c && sure); show(); };

  async function go([x, y]) {
    const take = G.mode === "take";
    if (take && !(S.started && await S.piece(keyOf(x, y)))) { G.say("unread"); return; }
    const z = take ? S.W.top(x, y) : undefined;
    if (take && z === null) { G.say("empty"); return; }
    const no = await S.act(take ? "take" : "paint", { x, y, z, c: G.colour });
    if (!open) return;
    G.say(no); G.refresh();
    if (!no) point(null, false);
  }
  let finger = false;
  const down = (e) => { finger = e.pointerType === "touch"; };
  const click = (e) => {
    if (map.getZoom() < PLACE) { map.setView(e.latlng, finger ? DEEP : 23, { animate: false }); G.say(""); return; }
    const c = V.cellAt(e.latlng), at = aim && V.onScreen(aim), same = at && ((aim[0] === c[0] && aim[1] === c[1]) || Math.hypot(at[0] - e.containerPoint.x, at[1] - e.containerPoint.y) < AGAIN);
    if (finger && same) { go(aim); return; }
    if (finger) { G.say(""); point(c, true); return; }
    go(c);
  };
  const move = (e) => { if (finger || map.getZoom() < PLACE) return; point(V.cellAt(e.latlng), false); };
  const out = () => { if (!finger) point(null, false); };
  const zoomed = () => { if (map.getZoom() < PLACE) point(null, false); };
  // the pictures of the layers stop at 21: while the game is open they are drawn larger
  const raise = (l) => { const o = l.options; if (o && o.tileSize && o.maxZoom >= usual && o.maxZoom < DEEP && !raised.has(l)) { raised.set(l, [o.maxZoom, o.maxNativeZoom]); o.maxNativeZoom ??= o.maxZoom; o.maxZoom = DEEP; } };
  const added = (e) => raise(e.layer);
  return {
    open() {
      open = true; map.setMaxZoom(DEEP); map.eachLayer(raise); map.on("layeradd", added);
      view.setTool(true);
      box.addEventListener("pointerdown", down, true); map.on("click", click); map.on("mousemove", move); map.on("mouseout", out); map.on("zoomend", zoomed);
      G.clock.start(); G.refresh(); show();
    },
    close() {
      open = false; aim = null; G.aimed(false); V.aim(null);
      box.removeEventListener("pointerdown", down, true); map.off("click", click); map.off("mousemove", move); map.off("mouseout", out); map.off("zoomend", zoomed); map.off("layeradd", added);
      view.setTool(false);
      if (map.getZoom() > usual) map.setZoom(usual, { animate: false });
      for (const [l, [max, native]] of raised) { l.options.maxZoom = max; if (native === undefined) delete l.options.maxNativeZoom; else l.options.maxNativeZoom = native; }
      raised.clear(); map.setMaxZoom(usual);
    },
    isClear: () => !aim,
    clear() { point(null, false); G.say(""); },
    cmd: { home: G.home },
    drop() { G.stop(); },
  };
}
