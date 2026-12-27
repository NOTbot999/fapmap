// The mods' tools inside the ⛰ 3D teren panel (user 24. 12. 2026: »mod lahko pokazal pod oknom 3D teren-okolje kot mod.
// poizkusi čim več modov vgraditi v že obstoječe elemente«), marked 🧩 MOD, in the tab they belong to, instead of a button in
// the column. Two kinds: a fold with the tool's panel in it (add: opening the fold opens the tool, closing it closes the tool;
// the tool keeps its own panel element, it only puts it into place(id) instead of on the view) and a line that opens the
// mod's own window (entry: every host.addRailButton of a mod; shared/modplaces.js says in which tab). A mod that asks for
// both under one id has only the fold.
//
// Contract:
//   createDocks({panel, t, show, hide?, need?, hushed?, float?, lit?}) -> {add, remove, place, isDocked, entry, leave, open, recheck}      show(), hide(): opens, closes the 3D teren panel; need(): its button must be in the column
//       hushed(mod) -> true: the mod runs only for a collection or for its window (its own tick in 🧩 Modi is off): no fold or line in 3D teren, open(mod)
//       shows its tool in a window of its own on float(). recheck(): a tick has changed, everything goes to its place
//   open(mod) -> true when the mod has a tool here (now open); a button's own isOpen(), else lit(id), says that its window is open already
//   add({id, mod = id, tab, near?, text, label, open(), close()}) -> the fold      id = the mod's id (once; a second call: the same fold)
//       tab "terrain" | "env" | "show"; near: the part of the tab it stands under (panel.dockPlace), else the tab's end
//   place(id) -> the element the tool's panel goes into, now in sight (panel, tab and fold open), or null (not docked)
//   entry({id, mod, tab?, near?, text | icon, label, onClick, standIn?})   the line of a mod's button. standIn: put there for a mod whose tool another
//       one has now (shared/collections.js); the mod's own line takes its place. leave(id, button): only that button's line
//   Closing the 3D teren panel closes the tools in it (nobody waits for a click unseen), as closing a map panel does.
//   They stay closed: a tool that came back by itself could close the one just asked for, or a running game.
//   remove(id), leave(id)   the tool is closed and its fold goes, the line goes (a mod switched off: modview.js, fab.remove)

import { h } from "../shell/dom.js";
import { plainLabel } from "../shell/fab.js";
import { scale } from "../shell/uisize.js";
import { fold } from "./ui.js";
import { modBadge, modEntry, placeOf } from "../shared/modplaces.js";

export function createDocks({ panel, t, show, hide = () => {}, need = () => {}, hushed = () => false, float = null, lit = () => false }) {
  const docks = new Map(), lines = new Map();
  const isOpen = (d) => !!d.el.body.firstElementChild;
  const paint = (d) => {
    d.el.setOpen(isOpen(d));
    if (!d.loose) return;
    if (!isOpen(d)) d.loose.remove(); else if (!d.loose.isConnected) float().append(d.loose);
  };

  // the fold stands in its tab, or (hushed) in a window of its own that is there while the tool is open
  function seat(d) {
    if (float && hushed(d.mod)) {
      if (d.loose) return;
      d.loose = h("section", { class: "ui-panel t3-loose", id: `t3-loose-${d.id}` }, h("div", { class: "ui-panel-head" }, h("b", {}, d.title),
        h("button", { type: "button", class: "ui-x", title: t("modi.close"), "aria-label": t("modi.close"), onclick: () => d.close() }, "×")), h("div", { class: "ui-panel-body" }, d.el));
    } else {
      const place = panel.dockPlace(d.tab, d.near);
      if (d.el.parentElement !== place) place.append(d.el);
      d.loose?.remove();
      d.loose = null;
      need();
    }
    paint(d);
  }

  function seatLine(d) {
    if (hushed(d.mod)) { d.el.remove(); return; }
    const place = panel.dockPlace(d.tab, d.near);
    if (d.el.parentElement !== place) place.append(d.el);
    need();
  }

  function add({ id, mod = id, tab, near = "", text = "", label, open, close }) {
    if (docks.has(id)) return docks.get(id).el;
    const title = h("span", { class: "t3-dock-name", title: `${label} – ${t("terrain3d.panel.dock_title")}` }, `${text} ${plainLabel(label)}`.trim(), modBadge());
    const el = fold({ title, onToggle: (v) => {
      if (v) open(); else close();
      if (v && !d.placed && !d.loose && window.innerWidth / scale() < 760) hide();     // a tool with its own window: on a phone the panel would lie over it
      paint(d);
    } });
    const d = { id, mod, tab, near, el, open, close, title: `${text} ${plainLabel(label)}`.trim(), placed: false, loose: null };
    leave(id);                                                    // one place per tool: the fold, not a line as well
    el.classList.add("t3-dock");
    el.dataset.dock = id;
    docks.set(id, d);
    seat(d);
    // the tool may close itself, or put its panel in a little later (a module still loading)
    d.seen = new MutationObserver(() => paint(d));
    d.seen.observe(el.body, { childList: true });
    return el;
  }

  function entry(b) {
    const tab = placeOf("3d", b.id, b.tab);
    if (lines.get(b.id)?.button.standIn && !b.standIn) leave(b.id);      // the mod's own line instead of the one put there for it
    if (!tab || lines.has(b.id) || docks.has(b.id)) return;
    const el = modEntry(b, () => { if (window.innerWidth / scale() < 760) hide(); });      // on a phone the panel would lie over the tool's window
    const d = { mod: b.mod, el, tab, near: b.near || "", button: b };
    lines.set(b.id, d);
    seatLine(d);
  }

  function open(mod) {
    for (const d of docks.values()) if (d.mod === mod) { if (!isOpen(d)) d.open(); return true; }
    for (const d of lines.values()) if (d.mod === mod) { if (!(d.button.isOpen?.() ?? lit(d.button.id))) d.button.onClick?.(); return true; }
    return false;
  }

  function place(id) {
    const d = docks.get(id);
    if (!d) return null;
    d.placed = true;
    if (d.loose) { d.el.setOpen(true); float().append(d.loose); return d.el.body; }
    show();
    panel.showTab(d.tab);
    d.el.setOpen(true);
    requestAnimationFrame(() => { if (isOpen(d)) d.el.scrollIntoView({ block: "nearest" }); });
    return d.el.body;
  }

  new MutationObserver(() => {
    if (panel.hidden) for (const d of docks.values()) if (isOpen(d) && !d.loose) d.close();
  }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  function leave(id, button = null) {
    if (button && lines.get(id)?.button !== button) return;
    lines.get(id)?.el.remove();
    lines.delete(id);
  }

  function remove(id) {
    const d = docks.get(id);
    if (!d) return;
    docks.delete(id);
    d.seen.disconnect();
    try { if (isOpen(d)) d.close(); } finally { d.el.remove(); d.loose?.remove(); }
  }

  return { add, remove, entry, leave, open, recheck: () => { docks.forEach(seat); lines.forEach(seatLine); }, place, isDocked: (id) => docks.has(id) };
}
