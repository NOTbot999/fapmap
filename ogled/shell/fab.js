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
// The buttons stand in ONE line that scrolls (user 28. 12. 2026: »scrolable, ne stacked, razen če jo uporabnik raztegne«): wheel, drag, finger, and an arrow at each end
// where there are more. The handle at the inner side stretches it to more lines (a column: more columns), a double click makes it one again:
//   settings.fab[viewId].lines, .linesPhone = how many lines (1 when missing), a phone has its own
// The grip, the fold arrow and the gear stay where they are, .fab-list beside or under them scrolls.
// Folded at an edge of the view it is only the button »☰ Pokaži gumbe« and no bar (user 28. 12. 2026: »gumbi so izginili«: a small ☰ in the corner of an empty
// bar was not seen). That fold has its own key, settings.fab[viewId].foldedBar, so a bar folded before is open again; .folded is of the column.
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
//   fabs: Map(viewId -> fab);  joins: what windows.js / columnjoin.js hear of a column: place(viewId) -> true when it stands at a window, start(fab), move(fab, event),
//     end(fab, event) -> true when it was put to a window (the grip is dragged).  For them: fab.lay(row), fab.size(row, width) -> {w, h} of all its buttons, a row is `width` px wide and has as many lines as it needs,
//     stretched(): the handle changed the number of lines (uisettings.js draws its own again)
//     fab.stand({left, top, width, height}) -> moved?, fab.keepPos() (where it stands becomes its own place);
//     fab.edge() -> "" | "window" | the edge of the view it is at, fab.dock(side | null)
//   fab.lines() -> how many lines, fab.mostLines() -> how many it can use here, fab.setLines(n)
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
export const fabs = new Map();
export const joins = { place: null, start: null, move: null, end: null, stretched: null };
export const SIZE_ID = "textsize";
const SHARE = 0.45, PAD = 8;                    // of the view for a stretched bar; .fab-list: 4 px around the buttons
const AWAY = { left: "right", right: "left", top: "bottom", bottom: "top" };
const wholeLines = (n) => (Number.isInteger(n) && n > 1 ? Math.min(n, 20) : 1);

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
  return { order, hidden, pos, folded: !!saved?.folded, ...(saved?.foldedBar === true ? { foldedBar: true } : {}), ...Object.fromEntries(["lines", "linesPhone"].filter((k) => wholeLines(saved?.[k]) > 1).map((k) => [k, wholeLines(saved[k])])), ...(own.length ? { mods: own } : {}), ...(Array.isArray(saved?.asked) ? { asked: saved.asked } : {}) };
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

  const grip = h("div", { class: "fab-grip", title: T("fab_grip"), "aria-label": T("fab_grip") }, icon("grip"));
  const fold = h("button", { type: "button", class: "fab fab-fold", onclick: (e) => { const dragged = slid && e.detail > 0; slid = false; if (dragged) return; const k = foldKey(); setPrefs({ [k]: !prefs()[k] }); } });
  // a drag that starts on the arrow (it lies beside the grip) and ends on it is no click: it never folds
  let press = null, slid = false;
  fold.addEventListener("pointerdown", (e) => { press = pointOf(e, el); slid = false; });
  fold.addEventListener("pointermove", (e) => { if (press && e.buttons) { const p = pointOf(e, el); if (Math.hypot(p.x - press.x, p.y - press.y) > 5) slid = true; } });
  fold.addEventListener("pointerleave", () => { if (press) slid = true; });
  for (const ev of ["pointerup", "pointercancel"]) fold.addEventListener(ev, () => { press = null; });      // a finger that is lifted leaves too, before its click
  const atEdge = () => !isPhone() && !!settings().windows?.column?.[viewId]?.edge, foldKey = () => (atEdge() ? "foldedBar" : "folded");      // of the settings: known before windows.js places it
  const gear = h("button", { type: "button", class: "fab fab-gear", id: `fab-${viewId}-settings`, title: T("settings"), "aria-label": T("settings"),
    onclick: () => onSettings?.() }, icon("settings"));
  const views = h("button", { type: "button", class: "fab fab-views", id: `fab-${viewId}-views`, title: T("views_btn"), "aria-label": T("views_btn"),
    onclick: () => { const ui = settings().ui || {}; state.setSetting("ui", { ...ui, pillHidden: !ui.pillHidden }); } }, icon("views"));

  // ---- the buttons that scroll, the arrows at its ends, the handle that stretches it
  const rack = h("div", { class: "fab-list" });
  const arrow = (end, dir) => h("button", { type: "button", class: `fab-more fab-more-${end}`, tabindex: "-1", title: T(`fab_more_${end}`), "aria-label": T(`fab_more_${end}`), hidden: true, onclick: () => page(dir) }, icon("chevron"));
  const before = arrow("start", -1), after = arrow("end", 1);
  const box = h("div", { class: "fab-box" }, rack, before, after);
  const handle = h("div", { class: "fab-stretch", role: "separator", tabindex: "0", title: T("fab_stretch"), "aria-label": T("fab_stretch"), hidden: true });
  const linesKey = () => (isPhone() ? "linesPhone" : "lines");
  const isRow = () => el.classList.contains("fab-row"), across = () => isRow() && lines === 1;
  let lines = 1, saved = 1, count = 0, one = 42, gap = 8, pull = null, pan = null, panned = false;

  function page(dir) {
    const by = dir * Math.max(one, (across() ? rack.clientWidth : rack.clientHeight) * 0.8);
    rack.scrollBy(across() ? { left: by, behavior: "smooth" } : { top: by, behavior: "smooth" });
  }
  // the arrows where there is more; the handle while there is something to stretch or to put back
  function marks() {
    const x = across(), at = x ? rack.scrollLeft : rack.scrollTop, rest = (x ? rack.scrollWidth - rack.clientWidth : rack.scrollHeight - rack.clientHeight) - at;
    before.hidden = !(at > 2); after.hidden = !(rest > 2);
    rack.classList.toggle("more-start", !before.hidden); rack.classList.toggle("more-end", !after.hidden);
    if (!pull) handle.hidden = el.classList.contains("folded") || (lines === 1 && before.hidden && after.hidden);
  }
  // the side it grows to: away from its edge or window, a free column into the view
  function grows() {
    const { edge, side } = el.dataset;
    if (edge) return AWAY[edge];
    if (side) return side;
    if (!el.offsetWidth) return "left";
    const w = boxOf(host), r = boxOf(el);
    return r.left + r.width / 2 > w.left + w.width / 2 ? "left" : "right";
  }
  // of the view, for a stretched bar; a smaller screen shows fewer lines than are saved, and the saved ones again when it is bigger
  const wide = () => { const w = boxOf(host); return Math.max(1, Math.floor(((isRow() ? w.height : w.width) * SHARE - 12 + gap) / (one + gap))); };
  // the grip, the arrow and the gear leave no room for two buttons beside them: those go into the next line
  const narrow = (row, width) => el.classList.toggle("fab-narrow", !!row && !el.classList.contains("folded") && width < one * 4.05 + gap * 4 + 12);
  function showLines() {
    if (!pull) lines = Math.max(1, Math.min(saved, wide(), count));
    narrow(isRow(), el.offsetWidth);
    el.classList.toggle("fab-many", lines > 1);
    el.style.setProperty("--fab-lines", String(lines));
    host.style?.setProperty?.("--fab-size", `${isRow() || el.classList.contains("folded") ? one : lines * one + (lines - 1) * gap}px`);      // the panels keep clear of the whole column
    handle.dataset.to = grows();
    handle.setAttribute("aria-orientation", isRow() ? "horizontal" : "vertical");
    handle.setAttribute("aria-valuenow", String(lines));
  }
  function mostLines() {
    const w = boxOf(host), step = one + gap;
    const room = isRow() ? rack.clientWidth || w.width : (parseFloat(el.style.maxHeight) || w.height) - (el.offsetHeight - rack.offsetHeight);
    const per = Math.max(1, Math.floor((room - PAD + gap) / step));
    return Math.max(1, Math.min(20, Math.ceil(count / per), wide()));
  }
  const setLines = (n) => setPrefs({ [linesKey()]: n < lines ? Math.max(1, n) : Math.min(Math.max(lines, mostLines()), n) });
  handle.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    pull = { at: pointOf(e, el), was: lines, most: Math.max(lines, mostLines()), to: grows() };
    try { handle.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
  });
  handle.addEventListener("pointermove", (e) => {
    if (!pull) return;
    if (!(e.buttons & 1)) { letGo(e); return; }
    const p = pointOf(e, el), d = { left: pull.at.x - p.x, right: p.x - pull.at.x, top: pull.at.y - p.y, bottom: p.y - pull.at.y }[pull.to];
    const n = Math.max(1, Math.min(pull.most, pull.was + Math.round(d / (one + gap))));
    if (n !== lines) { lines = n; place(); }
  });
  const letGo = (e) => {
    if (!pull) return;
    const { was } = pull, n = lines;
    pull = null;
    if (e.type === "pointerup" && n !== was) setPrefs({ [linesKey()]: n }); else lines = was;
    missed = false;
    render();
    if (n !== was) joins.stretched?.();
  };
  handle.addEventListener("pointerup", letGo);
  handle.addEventListener("pointercancel", letGo);
  handle.addEventListener("lostpointercapture", letGo);
  handle.addEventListener("dblclick", () => { setLines(1); joins.stretched?.(); });
  handle.addEventListener("keydown", (e) => {
    const side = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" }[e.key], to = grows();
    if (side !== to && side !== AWAY[to]) return;
    e.preventDefault(); e.stopPropagation();
    setLines(lines + (side === to ? 1 : -1));
    joins.stretched?.();
  });
  rack.addEventListener("scroll", marks);
  el.addEventListener("wheel", (e) => {
    if (e.ctrlKey) return;
    e.stopPropagation();                         // not the map under it
    if (!across() || rack.scrollWidth <= rack.clientWidth) return;
    e.preventDefault();
    rack.scrollLeft += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? rack.clientWidth : 1);
  }, { passive: false });
  // a mouse drags the buttons along (a finger scrolls by itself); the button under it is not pressed then
  const panMove = (e) => {
    if (!(e.buttons & 1)) { panEnd(); return; }
    const p = pointOf(e, el), dx = p.x - pan.at.x, dy = p.y - pan.at.y;
    if (!panned) {
      if (Math.abs(across() ? dx : dy) < 6 || (before.hidden && after.hidden)) return;
      panned = true;
      el.classList.add("panning");
      try { rack.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    }
    if (across()) rack.scrollLeft = pan.x - dx; else rack.scrollTop = pan.y - dy;
  };
  const panEnd = () => {
    pan = null;
    el.classList.remove("panning");
    for (const [k, fn] of [["pointermove", panMove], ["pointerup", panEnd], ["pointercancel", panEnd]]) document.removeEventListener(k, fn, true);
    setTimeout(() => { panned = false; }, 0);     // the click of this very release comes before
  };
  rack.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button || pan) return;
    pan = { at: pointOf(e, el), x: rack.scrollLeft, y: rack.scrollTop };
    for (const [k, fn] of [["pointermove", panMove], ["pointerup", panEnd], ["pointercancel", panEnd]]) document.addEventListener(k, fn, true);
  });
  rack.addEventListener("click", (e) => { if (panned) { e.preventDefault(); e.stopPropagation(); } }, true);

  function setPrefs(patch) {
    const all = settings().fab || {}, was = all[viewId] || {}, next = { ...prefs(), ...patch };
    // the buttons of mods that are switched off (or not attached yet) keep their place and stay hidden
    const known = new Set([VIEWS_ID, ...ids()]), saved = Array.isArray(was.order) ? was.order : [];
    next.hidden = [...next.hidden, ...(Array.isArray(was.hidden) ? was.hidden : []).filter((id) => !known.has(id) && !next.hidden.includes(id))];
    next.order = [...next.order];
    saved.forEach((id, i) => { if (!known.has(id) && !next.order.includes(id)) next.order.splice(next.order.indexOf(saved[i - 1]) + 1, 0, id); });
    state.setSetting("fab", { ...all, [viewId]: next });
  }

  // only when something else stands there: what is focused stays focused
  const filled = new Map();
  function fill(node, parts) {
    const was = filled.get(node);
    if (was?.length === parts.length && was.every((x, i) => x === parts[i])) return;
    filled.set(node, parts);
    clear(node).append(...parts);
  }

  let drag = null, missed = false;                // missed: something changed while it was dragged (drawn again only after: the grip holds the pointer)
  function render() {
    if (drag || pull) { missed = true; return; }
    const p = prefs(), s = settings(), k = scaleOf(s) / 100, shut = !!p[foldKey()];
    one = Math.round(Math.max(30, (isPhone() ? 48 : 42) * k)); gap = Math.round(8 * Math.min(k, 1.5)); saved = wholeLines(p[linesKey()]);
    count = (p.hidden.includes(VIEWS_ID) ? 0 : 1) + p.order.filter((id) => !p.hidden.includes(id) && els.has(id)).length;
    el.style.setProperty("--fab-size", `${one}px`);
    el.style.setProperty("--fab-icon", `${Math.round(20 * k)}px`);
    el.style.setProperty("--fab-gap", `${gap}px`);
    el.classList.toggle("folded", shut);
    clear(fold).append(icon(shut ? "menu" : "chevronUp"), h("span", { class: "fab-word" }, shut ? T("fab_unfold") : ""));
    fold.title = shut ? T("fab_unfold") : T("fab_fold");
    fold.setAttribute("aria-label", fold.title);
    fold.setAttribute("aria-expanded", String(!shut));
    views.classList.toggle("on", !s.ui?.pillHidden);
    const parts = [];
    if (!shut) {
      if (!p.hidden.includes(VIEWS_ID)) parts.push(views);
      for (const id of p.order) if (!p.hidden.includes(id) && els.has(id)) parts.push(els.get(id));
    }
    const at = [rack.scrollLeft, rack.scrollTop];
    fill(rack, parts);
    fill(el, shut ? [grip, fold] : [grip, fold, gear, box, handle]);
    place();
    [rack.scrollLeft, rack.scrollTop] = at;
    marks();
  }

  // ---- place: right top by default, else the saved fractions of the view; always inside the view
  function setXY(x, y) {
    const w = boxOf(host), least = el.classList.contains("folded") ? 20 : el.offsetHeight - rack.offsetHeight + 2 * (one + gap);      // two buttons stay to be seen
    el.style.left = `${Math.round(Math.min(Math.max(4, x), Math.max(4, w.width - el.offsetWidth - 4)))}px`;
    el.style.top = `${Math.round(Math.min(Math.max(4, y), Math.max(4, w.height - 40 - least)))}px`;
    el.style.right = "auto";
  }
  function place() {
    if (el.classList.contains("dragging") || !el.isConnected) return;
    showLines();
    if (!joins.place?.(viewId)) stay();
    showLines();                                  // it may lie or stand otherwise now
    marks();
  }
  function stay() {
    const p = isPhone() ? null : prefs().pos, w = boxOf(host);
    if (p && w.width) setXY(p.x * Math.max(1, w.width - el.offsetWidth), p.y * w.height);
    else { el.style.left = ""; el.style.top = ""; el.style.right = ""; }
    fit(w);
  }
  function fit(w) { el.style.maxHeight = `${Math.max(120, (w.height || 600) - el.offsetTop - 40)}px`; }
  // ---- at a window (columnjoin.js)
  const lay = (row, edge = "", side = "") => { el.classList.toggle("fab-row", !!row); el.classList.toggle("fab-edge", !!edge); el.dataset.edge = edge; el.dataset.side = side; if (!row) el.style.width = ""; if (!edge) el.style.height = ""; showLines(); };
  // as a row it fills `width`; folded it is only as wide as its two
  const widthOf = (row, width) => (row && !el.classList.contains("folded") ? `${width}px` : "");
  function sizeAs(row, width) {
    const s = el.style, is = el.classList.contains("fab-row"), at = [rack.scrollLeft, rack.scrollTop], was = [s.width, s.maxHeight, s.height], tight = el.classList.contains("fab-narrow");
    el.classList.toggle("fab-row", !!row);
    narrow(row, width);
    s.setProperty("--fab-h", "9999px");           // as high as it wants; stand() tells how high it may be
    s.height = "";
    s.width = widthOf(row, width); s.maxHeight = "none";
    const out = { w: el.offsetWidth, h: el.offsetHeight };
    el.classList.toggle("fab-row", is); el.classList.toggle("fab-narrow", tight);
    [s.width, s.maxHeight, s.height] = was; [rack.scrollLeft, rack.scrollTop] = at;
    return out;
  }
  function stand({ left, top, width, height }, fill = false) {
    const s = el.style, was = `${s.left} ${s.top} ${s.width}`;
    s.left = `${Math.round(left)}px`; s.top = `${Math.round(top)}px`; s.right = "auto";
    s.width = widthOf(el.classList.contains("fab-row"), width); s.maxHeight = `${Math.ceil(height)}px`; s.height = fill ? s.maxHeight : "";
    s.setProperty("--fab-h", s.maxHeight);
    if (fill && el.classList.contains("fab-row")) s.width = `${width}px`;      // a bar over the whole edge, also when it is folded
    return was !== `${s.left} ${s.top} ${s.width}`;
  }
  function keepPos() {
    const w = boxOf(host), r = boxOf(el), was = prefs().pos;
    if (!r.width || !w.width) return;
    const pos = { x: Math.min(1, Math.max(0, (r.left - w.left) / Math.max(1, w.width - r.width))), y: Math.min(1, Math.max(0, (r.top - w.top) / w.height)) };
    if (!was || Math.abs(was.x - pos.x) + Math.abs(was.y - pos.y) > 0.002) setPrefs({ pos });
  }
  function resetPos() { setPrefs({ pos: null }); }

  let lastTap = 0;
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now - lastTap < 350) { lastTap = 0; joins.start?.(fab); resetPos(); return; }
    lastTap = now;
    const r = boxOf(el), at = pointOf(e, el);
    drag = { dx: at.x - r.left, dy: at.y - r.top, x: at.x, y: at.y, moved: false };
    try { grip.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    el.classList.add("dragging");
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const w = boxOf(host), at = pointOf(e, el);
    if (!drag.moved && Math.hypot(at.x - drag.x, at.y - drag.y) < 4) return;
    if (!drag.moved && joins.start?.(fab)) { drag.dx = Math.min(drag.dx, 18); drag.dy = Math.min(drag.dy, 8); }      // off its window: the grip stays under the pointer
    drag.moved = true;
    setXY(at.x - w.left - drag.dx, at.y - w.top - drag.dy);
    fit(w);
    joins.move?.(fab, e);
  });
  const end = (e) => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    el.classList.remove("dragging");
    if (moved && !joins.end?.(fab, e)) keepPos();
    if (missed) { missed = false; render(); }
    place();
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
  new ResizeObserver(() => place()).observe(host);
  new ResizeObserver(marks).observe(rack);
  state.subscribe("settings", () => render());
  onPhone(() => render());

  const fab = {
    viewId, el, render, resetPos, setPrefs, place, lay, size: sizeAs, stand, keepPos, mostLines, setLines, lines: () => lines,
    setOn(id, on) { (id === "settings" ? gear : els.get(id))?.classList.toggle("on", !!on); },
    setCount(id, n) { const b = els.get(id); if (b) { if (n) b.dataset.count = n > 99 ? "99+" : String(n); else delete b.dataset.count; } },
    button: (id) => (id === "settings" ? gear : id === "views" ? views : els.get(id)),
    add(b) { if (els.has(b.id)) return els.get(b.id); const i = b.after ? list.findIndex((x) => x.id === b.after) : -1; if (i < 0) list.push(b); else list.splice(i + 1, 0, b); const btn = makeButton(b); render(); if (b.mod) onMod?.(b); return btn; },
    remove(id) { const i = list.findIndex((x) => x.id === id); if (i < 0) return; list.splice(i, 1); els.delete(id); render(); onGone?.(id); },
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
    isMoved: () => !!prefs().pos || !!joins.at?.(viewId),
    edge: () => joins.at?.(viewId) || "",
    dock: (side) => joins.dock?.(viewId, side),
    viewsShown: () => !prefs().hidden.includes(VIEWS_ID),
  };
  fabs.set(viewId, fab);
  render();
  return fab;
}
