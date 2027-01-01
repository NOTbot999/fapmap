// The mods' tools inside the ⛰ 3D teren panel (user 24. 12. 2026: »mod lahko pokazal pod oknom 3D teren-okolje kot mod.
// poizkusi čim več modov vgraditi v že obstoječe elemente«), marked 🧩 MOD, in the tab they belong to, instead of a button in
// the column. Two kinds: a fold with the tool's panel in it (add: opening the fold opens the tool, closing it closes the tool;
// the tool keeps its own panel element, it only puts it into place(id) instead of on the view) and a line that opens the
// mod's own window (entry: every host.addRailButton of a mod; shared/modplaces.js says in which tab). A mod that asks for
// both under one id has only the fold.
//
// Contract:
//   createDocks({panel, t, show, hide?, need?, hushed?, float?, lit?, toRow?}) -> {add, remove, place, isDocked, entry, leave, open, reveal, stood, rowTool, recheck}      show(), hide(): opens, closes the 3D teren panel; need(): its button must be in the column
//       hushed(mod) -> true: the mod runs only for its window (it is not switched on): no fold or line in 3D teren, open(mod)
//       shows its tool in a window of its own on float(). recheck(): a tick has changed, everything goes to its place
//   open(mod) -> true when the mod has a tool here (now open); a button's own isOpen(), else lit(id), says that its window is open already
//   toRow(mod) -> true: the tool works in its row of 🧩 Modi (modparts.js IN_ROW), the click on its fold opened that row
//   rowTool(mod) -> {el, isOpen(), open(place), big(), close()} or null    the tool of a fold for that row: place(id) gives the row's place while it is open there
//   reveal(mod) -> true: 3D teren is open at its fold or line, marked for a moment; false: it has none.  stood(mod) -> has it one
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
import { modBadge, modEntry, placeOf, pointAt } from "../shared/modplaces.js";
import { rowPlace } from "../shared/modparts.js";

export function createDocks({ panel, t, show, hide = () => {}, need = () => {}, hushed = () => false, float = null, lit = () => false, toRow = () => false }) {
  const docks = new Map(), lines = new Map();
  const inFold = (d) => !!d.el.body.firstElementChild, isOpen = (d) => inFold(d) || !!d.away?.isConnected;      // away: its panel, in the row of 🧩 Modi or in a window of its own
  const paint = (d) => {
    d.el.setOpen(inFold(d));
    if (!d.loose) return;
    if (!inFold(d)) d.loose.remove(); else if (!d.loose.isConnected) float().append(d.loose);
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
      if (v && toRow(d.mod)) { paint(d); return; }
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

  function reveal(mod) {
    const d = [...docks.values(), ...lines.values()].find((x) => x.mod === mod);
    if (!d || hushed(mod)) return false;
    show();
    panel.showTab(d.tab);
    pointAt(d.el);
    return true;
  }

  function rowTool(mod) {
    const d = [...docks.values()].find((x) => x.mod === mod);
    if (!d) return null;
    return { get el() { return d.away?.isConnected ? d.away : null; }, isOpen: () => isOpen(d),
      open(at) {
        const was = d.away?.isConnected ? d.away : d.el.body.firstElementChild;      // open already, elsewhere: it comes here as it is
        if (was) { was.dataset.noWindow = ""; at.append(was); } else d.open();      // in the row it is no window (shell/windows.js)
        d.away = was || at.lastElementChild;
        if (d.away) d.away.dataset.noWindow = "";
        paint(d);
        return !!d.away;
      },
      big() { if (d.away) { delete d.away.dataset.noWindow; float().append(d.away); } },
      close() { if (isOpen(d)) d.close(); if (d.away) delete d.away.dataset.noWindow; d.away = null; paint(d); } };
  }

  function place(id) {
    const d = docks.get(id);
    if (!d) return null;
    if (rowPlace("3d", d.mod)) return rowPlace("3d", d.mod);
    d.placed = true;
    if (d.loose) { d.el.setOpen(true); float().append(d.loose); return d.el.body; }
    show();
    panel.showTab(d.tab);
    d.el.setOpen(true);
    requestAnimationFrame(() => { if (isOpen(d)) d.el.scrollIntoView({ block: "nearest" }); });
    return d.el.body;
  }

  new MutationObserver(() => {
    if (panel.hidden) for (const d of docks.values()) if (inFold(d) && !d.loose) d.close();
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

  return { add, remove, entry, leave, open, reveal, rowTool, stood: (mod) => [...docks.values(), ...lines.values()].some((d) => d.mod === mod), recheck: () => { docks.forEach(seat); lines.forEach(seatLine); }, place, isDocked: (id) => docks.has(id) };
}
