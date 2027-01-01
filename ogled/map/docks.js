// The mods' tools inside the map's own side panels (user 24. 12. 2026: »poizkusi čim več modov vgraditi v že obstoječe
// elemente«), the map's twin of web/terrain3d/docks.js: at the end of the panel it belongs to, marked 🧩 MOD, instead of a
// button in the column. Two kinds: a fold with the mod's own panel in it (add; the mod keeps its makePanel(), the fold only
// holds that panel's element) and a line that opens the mod's own window (entry; shared/modplaces.js says where).
//
// Contract:
//   createPanelDocks({ensure, get, t, need?, hushed?, float?, lit?, show?, toRow?}) -> {add, remove, has, hostOf, entry, leave, tools, stands, open, reveal, stood, rowTool, recheck}
//       toRow(mod) -> true: the tool works in its row of 🧩 Modi (modparts.js IN_ROW), a click on its line opened that row
//       rowTool(mod) -> {el, isOpen(), open(place), big(), close()} or null    the panel of a mod's line for that row: the same element moves into the place,
//       out into a window of its own (big) and, closed, back to where the mod put it
//       show(name) opens a core panel; await reveal(mod) -> true: its fold or line is in sight and marked for a moment; {menu: "layers" | "poi", id}: its line
//       stands in that menu (the caller opens it); false: it has none here.  stood(mod) -> has it one
//       ensure(name) -> promise of a core panel, get(name) -> the core panel or undefined; need(name): the button of that
//       panel must be in the column (a new user has only the basic ones, the tool would stand in a panel without a button)
//       hushed(mod) -> true: the mod runs only for its window (it is not switched on): it has no fold or line in the app's
//       panels; open(mod) shows its tool in a window of its own, put on float(). recheck(): a tick has changed, everything goes to its place
//       where(name): the panel that is there for it now (✏ Risanje while 🧭 Navigacija … is off, toolmod.js)
//   own(mod, {open(), isOpen()}) -> off()   a tool with its own button and panel, for open(mod)
//   open(mod) -> true when the mod has a tool here (now open); a button's own isOpen(), else lit(id), says that its window is open already
//   add({id, mod = id, panel, in, text, label, open(), wide = false}) -> true
//       wide: the tool needs a wide picture (the core panel is 720 px while it is open)
//       panel: the mod's makePanel(); in: "draw" | "route" | "tracks" | "lidar" | "settings" …; mod: the mod's id when it is another one
//   hostOf(panel) -> the core panel a docked panel lies in, or null
//   entry({id, mod, in?, text | icon, label, onClick})   the line of a mod's button, in a panel or in ▤ Sloji / 📍 Markerji
//   stands(id, name) -> has the tool a fold or a line in that panel (draw.js then leaves its button in the row Meri out)
//   tools("layers" | "poi") -> the buttons whose lines that menu draws (shell/menus.js)
//   Closing the core panel closes the tools in it.
//   remove(id), leave(id)   the fold, the line goes (a mod switched off: modmap.js, fab.remove); a panel in the fold is closed

import { h } from "../shell/dom.js";
import { plainLabel } from "../shell/fab.js";
import { modBadge, modEntry, placeOf, pointAt } from "../shared/modplaces.js";

const MENUS = ["layers", "poi"];

export function createPanelDocks({ ensure, get, t, need = () => {}, hushed = () => false, float = null, lit = () => false, where = (name) => name, show = () => {}, toRow = () => false }) {
  const docks = new Map(), lines = new Map(), owns = new Map();

  // the place for the mods' tools at the end of a core panel (made once)
  async function boxOf(name) {
    const host = await ensure(name);
    let box = host.el.querySelector(":scope > .m-docks");
    if (!box) {
      host.el.append(box = h("div", { class: "m-docks" }));
      new MutationObserver(() => { if (!host.isOpen()) for (const d of docks.values()) if (d.name === name && !d.loose) d.panel.close(); })
        .observe(host.el, { attributes: true, attributeFilter: ["hidden"] });
    }
    return { host, box };
  }

  function add({ id, mod = id, panel, in: name, text = "", label, open, wide = false }) {
    if (docks.has(id)) return true;
    const head = h("button", { type: "button", class: "m-dock-head", "aria-expanded": "false", title: `${label} – ${t("map.dock_title")}`,
      onclick: () => { if (panel.isOpen()) panel.close(); else open(); } }, h("span", {}, `${text} ${plainLabel(label)}`.trim()), modBadge());
    const el = h("section", { class: `m-dock${wide ? " wide" : ""}`, dataset: { dock: id } }, head, panel.el);
    const d = { id, mod, name: where(name), want: name, panel, el, open, title: `${text} ${plainLabel(label)}`.trim(), seen: null, loose: null };
    docks.set(id, d);
    leave(id);                                                    // one place per tool: the fold, not a line as well
    const paint = d.paint = () => { const on = panel.isOpen(); el.classList.toggle("open", on); head.setAttribute("aria-expanded", String(on)); if (d.loose) d.loose.hidden = !on; };
    d.seen = new MutationObserver(() => {
      paint();
      if (panel.isOpen() && !d.loose) requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
    });
    d.seen.observe(panel.el, { attributes: true, attributeFilter: ["hidden"] });
    paint();
    seat(d);
    if (name === "draw") get(name)?.refresh?.();                  // its button in the row Meri goes
    return true;
  }

  // the fold stands in its panel, or (hushed) in a window of its own that is seen while the tool is open
  function seat(d) {
    if (float && hushed(d.mod)) {
      if (d.loose) return;
      d.loose = h("section", { class: "m-panel m-loose", id: `m-loose-${d.id}` }, h("h3", {}, d.title,
        h("button", { type: "button", title: t("modi.close"), "aria-label": t("modi.close"), onclick: () => d.panel.close() }, "×")), d.el);
      float().append(d.loose);
      d.paint();
      return;
    }
    const was = d.loose;
    d.loose = null;
    d.name = where(d.want);
    need(d.name);
    boxOf(d.name).then(({ host, box }) => {
      if (docks.get(d.id) !== d || d.loose) return;       // the mod was switched off meanwhile
      if (d.el.parentElement !== box) box.append(d.el);
      was?.remove();
      if (d.panel.isOpen() && !host.isOpen()) host.open();        // a command opened the tool before its place was there
    }).catch((e) => console.error("docks", d.id, e));
  }

  function seatLine(d) {
    if (hushed(d.mod)) { d.el?.remove(); return; }
    d.name = where(d.want);
    need(d.name);
    if (MENUS.includes(d.name)) return;                           // the menu is drawn anew each time and asks tools()
    d.el ||= modEntry({ ...d.button, onClick: d.click }, () => get(d.name)?.close());       // the mod's own window comes instead (the search is no side panel)
    boxOf(d.name).then(({ box }) => { if (lines.get(d.button.id) === d && !hushed(d.mod) && d.el.parentElement !== box) box.append(d.el); })
      .catch((e) => console.error("docks", d.button.id, e));
  }

  function entry(b) {
    if (lines.has(b.id) || docks.has(b.id)) return;
    const want = placeOf("map", b.id, b.in), d = { name: where(want), want, mod: b.mod, button: b, el: null, click: (e) => { if (!toRow(b.mod)) b.onClick?.(e); } };
    lines.set(b.id, d);
    seatLine(d);
  }

  // a tool of the app that is a mod with a button and a panel of its own (toolmod.js)
  function own(mod, tool) {
    owns.set(mod, tool);
    return () => { if (owns.get(mod) === tool) owns.delete(mod); };
  }

  function open(mod) {
    if (owns.has(mod)) { if (!owns.get(mod).isOpen()) owns.get(mod).open(); return true; }
    for (const d of docks.values()) if (d.mod === mod) { if (!d.panel.isOpen()) d.open(); return true; }
    for (const d of lines.values()) if (d.mod === mod) { if (!(d.button.isOpen?.() ?? lit(d.button.id))) d.button.onClick?.(); return true; }
    return false;
  }

  async function reveal(mod) {
    const d = [...docks.values(), ...lines.values()].find((x) => x.mod === mod);
    if (!d || hushed(mod)) return false;
    if (MENUS.includes(d.name)) return { menu: d.name, id: d.button?.id || d.id };
    await boxOf(d.name);                                          // (its place is made before the panel is seen)
    await show(d.name);
    pointAt(d.el);
    return true;
  }

  function rowTool(mod) {
    const d = [...lines.values()].find((x) => x.mod === mod);
    if (!d) return null;
    const panel = () => get(d.button.id), home = (p) => { delete p.el.dataset.noWindow; if (float && p.el.parentElement !== float()) float().append(p.el); };
    const tool = {
      get el() { return panel()?.el || null; },
      isOpen: () => !!panel()?.isOpen(),
      open(place) {
        if (panel()?.el) { panel().el.dataset.noWindow = ""; place.append(panel().el); }      // before it opens: no window for a moment
        if (!tool.isOpen()) d.button.onClick?.();
        const p = panel();
        if (!p?.isOpen()) { if (p) home(p); return false; }
        p.el.dataset.noWindow = "";
        if (p.el.parentElement !== place) place.append(p.el);
        return true;
      },
      big() { const p = panel(); if (p) home(p); },
      close() { const p = panel(); if (!p) return; p.close(); home(p); } };
    return tool;
  }

  function leave(id) {
    lines.get(id)?.el?.remove();
    lines.delete(id);
  }

  function remove(id) {
    const d = docks.get(id);
    if (!d) return;
    docks.delete(id);
    d.panel.close();
    d.seen?.disconnect();
    d.el.remove();
    d.loose?.remove();
  }

  return { add, remove, entry, leave, open, own, reveal, rowTool, stood: (mod) => [...docks.values(), ...lines.values()].some((d) => d.mod === mod), recheck: () => { docks.forEach(seat); lines.forEach(seatLine); }, has: (id) => docks.has(id), stands: (id, name) => (docks.get(id) || lines.get(id))?.name === name,
    tools: (menu) => [...lines.values()].filter((d) => d.name === menu && !hushed(d.mod)).map((d) => ({ ...d.button, onClick: d.click })),
    hostOf: (panel) => { for (const d of docks.values()) if (d.panel === panel) return d.loose ? null : get(d.name) || null; return null; } };
}
