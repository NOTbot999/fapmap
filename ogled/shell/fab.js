// The right column of buttons in Zemljevid and Slovenija 3D, as in FAP MAP 2.0 (user direction 2026-12-11, picture
// posnetki/2026-12-11_meni_2_0_vzor.webp): a grip on top (drag the column anywhere in the view; a double click puts it
// back), the fold button (the column folds down to it), the settings gear, the views button (shows / hides the view
// pill of shell.js) and then the view's own buttons in the user's order. Each of those can be hidden, all are scaled
// by "Velikost gumbov"; order, hidden buttons, place and fold are kept per view in the shared settings:
//   settings.fab[viewId] = {order: [ids], hidden: [ids], pos: {x, y} (fractions of the view) | null, folded}
//   settings.ui.buttonScale = 50–300 (%), shared by every column
//   settings.ui.pillHidden  = true when the view pill is hidden (the views button lights up when it is shown)
// The views button can be hidden too: its id "views" sits in the hidden list like a view's button.
// First start (no saved column, no old keys): the grip, the fold arrow, the gear and the view's basic buttons (`shown`;
// the base app, docs/NACRT_OSNOVNA_APLIKACIJA.md, the user's "Da, začni" 2026-12-24; before, 2026-12-12, none of them);
// every other button is switched on in Nastavitve → Gumbi na zaslonu.
// A mod's button (fab.add with `mod`) is not in the column at first: its line stands in one of the app's own windows (user 24. 12.
// 2026, shared/modplaces.js). Nastavitve → Gumbi na zaslonu puts it here, marked MOD:
//   settings.fab[viewId].mods  = [ids] of the mods' buttons the user switched on
//   settings.fab[viewId].asked = [ids] of the app's own buttons shown once because a mod's tool stands in their window (need)
// Aa (uisize.js: the size of the text and of the whole interface) is a button like every other, the first of the list: hidden, moved and folded with them
// (user 27. 12. 2026: »ni bolj pomemben od nastavitev, navaden toggable gumb je«). The size is in Nastavitve too.
// On a phone (phone.js) the buttons are 48 px at 100 % and the column stays at the right edge: no grip, no saved place.
// Look (see-through, blur, neon underglow) comes from the CSS variables of look.js.
//
// Contract:
//   createFab({viewId, host, state, t, buttons, onSettings, legacy, shown}) -> fab
//     buttons: [{id, icon, label, onClick, text?}] (icon: a name of icons.js; text: a short emoji used when the icon
//              set has none); legacy(): {order, hidden} used once while the view has no saved column (old map keys)
//     shown: [ids] of the buttons on the screen at the first start
//   fab.el, fab.render(), fab.setOn(id, on), fab.setCount(id, n) (a small number on the button, 0 = none), fab.button(id) -> its element, fab.add(button)   (added later, e.g. 📏; button.after: the id it stands behind)
//     button.mod: the mod's id (or true) for a mod's button; createFab's onMod(button) is told of each, onGone(id) when it goes
//   fab.need(id): the button is shown (once; the user may hide it again)
//   fab.remove(id)     a mod switched off: its button goes, its place in the saved order stays
//   fab.list() -> [{id, label, iconEl, visible, mod}] in the user's order;  fab.setPrefs(patch);  fab.resetPos()
//   fab.setOrder(ids), fab.toggleHidden(id) (id "views": the views button), fab.viewsShown()
//   prefsOf(settings, viewId, ids, legacy?, shown?, mods?) -> {order, hidden, pos, folded, mods?, asked?}; mods: the ids of the mods' buttons   (pure, tested in node)
//   fab.setSets([{id, text, label, onClick}])   the buttons of the switched-on collections of mods (shared/collections.js), last, after a line; not in list():
//        their tick in 🧩 Modi shows and hides them; setOn and button know them as "set:<id>"
//   scaleOf(settings) -> 50–300;   plainLabel("Sloji (L)") -> "Sloji", plainLabel("Jame: seznam …") -> "Jame"

import { h, clear } from "./dom.js";
import { icon } from "./icons.js";
import { bareBefore } from "./firststate.js";
import { boxOf, pointOf, sizeButton } from "./uisize.js";
import { isPhone, onPhone } from "./phone.js";

export const scaleOf = (s) => Math.max(50, Math.min(300, Math.round(+(s?.ui?.buttonScale ?? s?.map?.buttonScale ?? 100) || 100)));
// the short name for the settings list: "Sloji (L)" -> "Sloji", "Jame: seznam 3D jam …" -> "Jame"
export const plainLabel = (label) => String(label || "").split(": ")[0].replace(/\s*\([^)]*\)\s*$/, "");

export const VIEWS_ID = "views";
export const SIZE_ID = "textsize";

export function prefsOf(settings, viewId, ids, legacy = null, shown = [], mods = []) {
  const saved = settings?.fab?.[viewId];
  const old = saved ? null : legacy ? legacy() : null;
  const base = saved || old || { hidden: [VIEWS_ID, ...ids].filter((id) => !shown.includes(id)) };     // first start
  const known = new Set(ids);
  const order = (Array.isArray(base.order) ? base.order : []).filter((id, i, a) => known.has(id) && a.indexOf(id) === i);
  for (const id of ids) {                    // a new button goes right after its neighbour in the default list
    if (order.includes(id)) continue;
    const i = ids.indexOf(id);
    const prev = ids.slice(0, i).reverse().find((x) => order.includes(x));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, id);
  }
  const hidden = (Array.isArray(base.hidden) ? base.hidden : []).filter((id, i, a) => (known.has(id) || id === VIEWS_ID) && a.indexOf(id) === i && !mods.includes(id));
  if (known.has(SIZE_ID) && !hidden.includes(SIZE_ID) && bareBefore(saved, viewId)) hidden.push(SIZE_ID);
  const own = Array.isArray(saved?.mods) ? saved.mods : [];
  hidden.push(...mods.filter((id) => !own.includes(id)));
  const p = saved?.pos;
  const pos = p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) } : null;
  return { order, hidden, pos, folded: !!saved?.folded, ...(own.length ? { mods: own } : {}), ...(Array.isArray(saved?.asked) ? { asked: saved.asked } : {}) };
}

export function createFab({ viewId, host, state, t, buttons, onSettings, legacy = null, shown = [], onMod = null, onGone = null }) {
  const T = (k) => t(`ui.${k}`);
  const list = [{ id: SIZE_ID, text: "Aa", label: T("size_title"), make: () => sizeButton({ state, t, cls: "fab" }) }, ...buttons];
  const els = new Map();
  const el = h("div", { class: "fab-col", dataset: { fab: viewId } });
  const settings = () => state.get("settings");
  const ids = () => list.map((b) => b.id);
  const prefs = () => prefsOf(settings(), viewId, ids(), legacy, shown, list.filter((b) => b.mod).map((b) => b.id));

  function makeButton(b) {
    const label = b.label;
    const btn = b.make?.() || h("button", { type: "button", class: "fab", id: b.elId || `fab-${viewId}-${b.id}`, title: label, "aria-label": label,
      dataset: { fabBtn: b.id }, onclick: (e) => b.onClick?.(e) });
    if (b.make) { btn.id = `fab-${viewId}-${b.id}`; btn.dataset.fabBtn = b.id; }
    else btn.append(b.icon ? icon(b.icon) : h("span", { class: "fab-emoji" }, b.text || "•"), b.mod ? h("i", { class: "fab-mod", "aria-hidden": "true" }, "MOD") : "");
    els.set(b.id, btn);
    return btn;
  }
  list.forEach(makeButton);
  let sets = [];

  const grip = h("div", { class: "fab-grip", title: T("fab_grip"), "aria-label": T("fab_grip") }, icon("grip"));
  const fold = h("button", { type: "button", class: "fab fab-fold", onclick: () => setPrefs({ folded: !prefs().folded }) });
  const gear = h("button", { type: "button", class: "fab fab-gear", id: `fab-${viewId}-settings`, title: T("settings"), "aria-label": T("settings"),
    onclick: () => onSettings?.() }, icon("settings"));
  const views = h("button", { type: "button", class: "fab fab-views", id: `fab-${viewId}-views`, title: T("views_btn"), "aria-label": T("views_btn"),
    onclick: () => { const ui = settings().ui || {}; state.setSetting("ui", { ...ui, pillHidden: !ui.pillHidden }); } }, icon("views"));

  function setPrefs(patch) {
    const all = settings().fab || {}, was = all[viewId] || {}, next = { ...prefs(), ...patch };
    // the buttons of mods that are switched off (or not attached yet) keep their place and stay hidden
    const known = new Set([VIEWS_ID, ...ids()]), saved = Array.isArray(was.order) ? was.order : [];
    next.hidden = [...next.hidden, ...(Array.isArray(was.hidden) ? was.hidden : []).filter((id) => !known.has(id) && !next.hidden.includes(id))];
    next.order = [...next.order];
    saved.forEach((id, i) => { if (!known.has(id) && !next.order.includes(id)) next.order.splice(next.order.indexOf(saved[i - 1]) + 1, 0, id); });
    state.setSetting("fab", { ...all, [viewId]: next });
  }

  function render() {
    const p = prefs(), s = settings();
    const k = scaleOf(s) / 100, one = isPhone() ? 48 : 42;
    for (const x of [el, host]) x.style?.setProperty?.("--fab-size", `${Math.round(Math.max(30, one * k))}px`);      // host: the panels keep clear of the column
    el.style.setProperty("--fab-icon", `${Math.round(20 * k)}px`);
    el.style.setProperty("--fab-gap", `${Math.round(8 * Math.min(k, 1.5))}px`);
    el.classList.toggle("folded", p.folded);
    clear(fold).append(icon(p.folded ? "menu" : "chevronUp"));
    fold.title = p.folded ? T("fab_unfold") : T("fab_fold");
    fold.setAttribute("aria-label", fold.title);
    fold.setAttribute("aria-expanded", String(!p.folded));
    views.classList.toggle("on", !s.ui?.pillHidden);
    const parts = p.folded ? [grip, fold] : [grip, fold, gear];
    if (!p.folded) {
      if (!p.hidden.includes(VIEWS_ID)) parts.push(views);
      for (const id of p.order) if (!p.hidden.includes(id) && els.has(id)) parts.push(els.get(id));
      if (sets.length) parts.push(h("div", { class: "fab-sep", "aria-hidden": "true" }), ...sets.map((b) => els.get(b.id)));
    }
    clear(el).append(...parts);
    place();
  }

  // ---- place: right top by default, else the saved fractions of the view; always inside the view
  function setXY(x, y) {
    const w = boxOf(host);
    el.style.left = `${Math.round(Math.min(Math.max(4, x), Math.max(4, w.width - el.offsetWidth - 4)))}px`;
    el.style.top = `${Math.round(Math.min(Math.max(4, y), Math.max(4, w.height - 60)))}px`;
    el.style.right = "auto";
  }
  function place() {
    if (el.classList.contains("dragging") || !el.isConnected) return;
    const p = isPhone() ? null : prefs().pos, w = boxOf(host);
    if (p && w.width) setXY(p.x * Math.max(1, w.width - el.offsetWidth), p.y * w.height);
    else { el.style.left = ""; el.style.top = ""; el.style.right = ""; }
    el.style.maxHeight = `${Math.max(120, (w.height || 600) - el.offsetTop - 40)}px`;
  }
  function resetPos() { setPrefs({ pos: null }); }

  let drag = null, lastTap = 0;
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now - lastTap < 350) { lastTap = 0; resetPos(); return; }
    lastTap = now;
    const r = boxOf(el), at = pointOf(e, el);
    drag = { dx: at.x - r.left, dy: at.y - r.top, moved: false };
    try { grip.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    el.classList.add("dragging");
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const w = boxOf(host), at = pointOf(e, el);
    drag.moved = true;
    setXY(at.x - w.left - drag.dx, at.y - w.top - drag.dy);
  });
  const end = () => {
    if (!drag) return;
    el.classList.remove("dragging");
    if (drag.moved) {
      const w = boxOf(host), r = boxOf(el);
      setPrefs({ pos: { x: (r.left - w.left) / Math.max(1, w.width - r.width), y: (r.top - w.top) / Math.max(1, w.height) } });
    }
    drag = null;
    place();
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
  new ResizeObserver(() => place()).observe(host);
  state.subscribe("settings", () => render());
  onPhone(() => render());

  const fab = {
    el, render, resetPos, setPrefs,
    setOn(id, on) { (id === "settings" ? gear : els.get(id))?.classList.toggle("on", !!on); },
    setCount(id, n) { const b = els.get(id); if (b) { if (n) b.dataset.count = n > 99 ? "99+" : String(n); else delete b.dataset.count; } },
    button: (id) => (id === "settings" ? gear : id === "views" ? views : els.get(id)),
    add(b) { if (els.has(b.id)) return els.get(b.id); const i = b.after ? list.findIndex((x) => x.id === b.after) : -1; if (i < 0) list.push(b); else list.splice(i + 1, 0, b); const btn = makeButton(b); render(); if (b.mod) onMod?.(b); return btn; },
    remove(id) { const i = list.findIndex((x) => x.id === id); if (i < 0) return; list.splice(i, 1); els.delete(id); render(); onGone?.(id); },
    setSets(next) {
      const same = (a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.text === b[i].text && x.label === b[i].label);
      const now = next.map((b) => ({ ...b, id: `set:${b.id}`, elId: `fab-${viewId}-set-${b.id}` }));
      if (same(sets, now)) return;
      for (const b of sets) els.delete(b.id);
      sets = now;
      sets.forEach(makeButton);
      render();
    },
    need(id) {
      const p = prefs(), asked = p.asked || [];
      if (p.hidden.includes(id) && !asked.includes(id)) setPrefs({ hidden: p.hidden.filter((x) => x !== id), asked: [...asked, id] });
    },
    list() {
      const p = prefs();
      return p.order.map((id) => { const b = list.find((x) => x.id === id); return { id, label: plainLabel(b.label), icon: b.icon, text: b.text, mod: !!b.mod, visible: !p.hidden.includes(id) }; });
    },
    setOrder(order) { setPrefs({ order }); },
    toggleHidden(id) {
      const p = prefs(), own = p.mods || [];
      if (list.find((b) => b.id === id)?.mod) { setPrefs({ mods: own.includes(id) ? own.filter((x) => x !== id) : [...own, id] }); return; }
      setPrefs({ hidden: p.hidden.includes(id) ? p.hidden.filter((x) => x !== id) : [...p.hidden, id] });
    },
    isMoved: () => !!prefs().pos,
    viewsShown: () => !prefs().hidden.includes(VIEWS_ID),
  };
  render();
  return fab;
}
