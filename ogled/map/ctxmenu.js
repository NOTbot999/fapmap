// Right-click menu on the map (SPEC A): Kaj je tukaj?, Pot od tukaj / do sem, Najbližja prva pomoč, 3D teren tukaj,
// Dodaj oznako, Meri od tukaj, Deli z ekipo, Kopiraj WGS84 / D96/TM. Esc or a click elsewhere closes it.
// Contract: openContextMenu(ctx, leafletMouseEvent)

import { h } from "../shell/dom.js";
import { wgs84ToD96 } from "../shared/coords.js";
import { boxOf, scale } from "../shell/uisize.js";
import { toolOn } from "./toolmod.js";

let current = null;

export function openContextMenu(ctx, e) {
  current?.remove();
  const { t, view, bus } = ctx, ll = e.latlng, { e: E, n: N } = wgs84ToD96(ll.lat, ll.lng);
  const wgs = `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`, d96 = `${E.toFixed(1)} ${N.toFixed(1)}`;
  const act = (id, label, fn) => h("button", { type: "button", id: `m-ctx-${id}`, onclick: () => { close(); fn(); } }, label);
  const menu = h("div", { class: "m-ctx", id: "m-ctx" },
    h("div", { class: "m-ctx-head" }, `${view.fmtLatLon(ll.lat, ll.lng)}`, h("br"), `D96/TM e ${E.toFixed(0)} n ${N.toFixed(0)}`),
    act("here", t("map.ctx.whats_here"), () => view.whatsHere(ll)),
    act("from", t("map.ctx.route_from"), () => view.openPanel("route", { from: [ll.lat, ll.lng] })),
    act("to", t("map.ctx.route_to"), () => view.openPanel("route", { to: [ll.lat, ll.lng] })),
    act("firstaid", t("map.ctx.firstaid"), () => view.openPanel("firstaid", { from: [ll.lat, ll.lng] })),
    act("3d", t("map.ctx.here3d"), () => { bus.emit("pin", { lat: ll.lat, lon: ll.lng, e: E, n: N, from: "map" }); bus.emit("view:open", { view: "3d", at: { e: E, n: N } }); }),
    act("mark", t("map.ctx.add_marker"), () => view.openPanel("draw", { marker: [ll.lat, ll.lng] })),
    act("measure", t("map.ctx.measure_from"), () => view.openPanel("draw", { measure: "line", from: [ll.lat, ll.lng] })),
    toolOn("collab") && act("team", t("map.ctx.share_team"), async () => {
      const c = await view.ensurePanel("collab");
      if (!c.sendPin(ll.lat, ll.lng)) view.copy(`FAP MAP: ${wgs} (D96/TM ${d96})`);
      else view.toast(t("map.collab.pin_sent"));
    }),
    act("wgs", t("map.ctx.copy_wgs", { v: wgs }), () => view.copy(wgs)),
    act("d96", t("map.ctx.copy_d96", { v: d96 }), () => view.copy(d96)));
  const box = boxOf(view.el), k = scale(), p = e.containerPoint, at = (x, room) => (k === 1 ? Math.min(x, room) : Math.max(0, Math.min(x / k, room)));   // the map's px into the menu's own
  menu.style.left = `${at(p.x, box.width - 230)}px`;
  menu.style.top = `${at(p.y, box.height - 360)}px`;
  view.el.querySelector(".m-wrap").append(menu);
  current = menu;
  const close = () => {
    menu.remove();
    if (current === menu) current = null;
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", esc, true);
  };
  const outside = (ev) => { if (!menu.contains(ev.target)) close(); };
  const esc = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); close(); } };
  setTimeout(() => {
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", esc, true);
  });
}
