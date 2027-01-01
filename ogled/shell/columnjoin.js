// The button column (fab.js) joined to a window of windows.js (user 27. 12. 2026: »opcija vindow + button menu merge in unmerge ter locked together, z ze
// obstojecimi merge/split window opcijami«): the column stands at the left or right of the window and goes with it. Above and
// below it the buttons lie over the width of the window, in one line that scrolls, or in as many as the user stretched it to.
// The window has the place, the column follows: insets() is the room the window leaves for it, so the two never lie over each other and both stay in the view.
// The window is closed: the column stays where it was, and is at the window again when that opens.
//
// It can also be at an edge of the view itself, as a task bar (user 27. 12. 2026: »primagneteni na window border«): {edge: side}. strip(view) is what it takes there and
// windows.js leaves it out of the room of every window; --dock-left/-right/-top/-bottom on the view move what lies in the corners (scale, sources, 3D line).
//
// Kept in settings.windows.column = {"<view>": {id: "<a window of the group>", side, w: <px, how wide it lies while the window is closed>}}; the column's own place (settings.fab[view].pos) follows a moment later.
//
// Contract:
//   cleanJoin(raw) -> {id, side, w} | {id: "", side, edge: true} | null;  OTHER[side];  edges(side, size, roof) -> {left, top, right, bottom} px the window leaves free
//   landed(f, side, size, room, roof) -> the box of the window f when it leaves that room;  beside(f, side, size, room, roofAt) -> the box of the column there
//     roof = how far down the row of the views reaches (px from the top of the room), roofAt(x, width) -> the same for a column standing at x, 0 = beside it
//     boxes {left, top, width, height} on the page (own px), size = {w, h} of the column lying as it lies at that side        pure, tests/test_columnjoin.py
//   joinColumn(api) -> {of(view), insets(w), holds(w), place(view), plans(w), plansAt(w, view), join(w, side, plan?), leave(view, home), rehome(w), raise(),
//     strip(view), atEdge(view, p, stays) -> {side, box} when the pointer p is at an edge, dock(view, side), taken(view)}
//     api: what it needs of windows.js

import { fabs, joins } from "./fab.js";
import { boxOf, zoomOf } from "./uisize.js";
import { SIDES } from "./split.js";
import { isPhone } from "./phone.js";

export const OTHER = { left: "right", right: "left", top: "bottom", bottom: "top" };
const EDGE = 4, FOOT = 12, GAP = 2, LEAST = 110, SHARE = 0.45, NONE = { left: 0, top: 0, right: 0, bottom: 0 };
const lies = (side) => side === "top" || side === "bottom";      // as a row
const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));

export const cleanJoin = (raw) => (SIDES.includes(raw?.edge) ? { id: "", side: raw.edge, edge: true } : raw && typeof raw.id === "string" && raw.id && SIDES.includes(raw.side) ? { id: raw.id, side: raw.side, w: raw.w > 0 ? +raw.w : 330 } : null);
export const edges = (side, size, roof = 0) => ({ ...NONE, [side]: (lies(side) ? size.h : size.w) + GAP + (side === "top" ? roof : 0) });

export function landed(f, side, size, room, roof = 0) {
  const e = edges(side, size, roof), width = Math.min(f.width, room.width - 2 * EDGE - e.left - e.right), low = room.top + room.height - FOOT - e.bottom;
  const left = clamp(f.left, room.left + EDGE + e.left, room.left + room.width - EDGE - e.right - width), top = clamp(f.top, room.top + e.top, low - LEAST);
  return { left, top, width, height: Math.min(f.height, low - top) };
}

export function beside(f, side, size, room, roofAt = () => 0) {
  const right = room.left + room.width - EDGE, bottom = room.top + room.height - FOOT;
  const width = Math.min(size.w, room.width - 2 * EDGE), x = { left: f.left - GAP - width, right: f.left + f.width + GAP }[side] ?? f.left;
  const left = clamp(x, room.left + EDGE, right - width), first = room.top + (roofAt(left - room.left, width) || EDGE);
  const most = Math.min(size.h, bottom - first), rest = bottom - Math.max(first, f.top);
  const height = !lies(side) && rest < most && rest > most * 0.75 ? rest : most;      // a little too long: level with the window, it scrolls
  const y = { top: f.top - GAP - height, bottom: f.top + f.height + GAP }[side] ?? f.top;
  return { left, top: clamp(y, first, bottom - height), width, height };
}

export function joinColumn({ records, save, openIn, frontOf, keyOf, groupKey, frame, roomOf, viewRoom, relayout, isOpen, applyAll, setPlace, fractions, underViews, mates, minH }) {
  const tall = new Map(), late = new Map(), strips = new Map();
  const of = (view) => (isPhone() ? null : cleanJoin(records().column?.[view]));      // a phone: the column stays at its edge, the saved place waits for a big screen
  const put = (view, rec) => { const { [view]: _, ...rest } = records().column || {}; save({ ...records(), column: rec ? { ...rest, [view]: rec } : rest }); };
  const holds = (w) => { const j = of(w.view); return !!j && !j.edge && fabs.has(w.view) && groupKey(w) === keyOf(j.id, w.view); };
  const holder = (view) => { const list = openIn(view).filter(holds); return list.length ? frontOf(list) : null; };
  const roofAt = (w) => (x, width) => underViews(w, { x, y: 0, w: width });
  const roof = (w) => roofAt(w)(0, roomOf(w.el).width);
  // it takes at most SHARE of the height above or below a window, more lines scroll
  function sizeAt(w, side, width) {
    const room = roomOf(w.el), size = fabs.get(w.view).size(lies(side), Math.round(Math.min(width, room.width - 2 * EDGE)));
    return lies(side) ? { w: size.w, h: Math.min(size.h, Math.round(room.height * SHARE)) } : size;
  }
  // how many lines it has follows from the width of the window, so place() measures them and has the window laid out again when they change
  const insets = (w) => {
    if (!holds(w)) return NONE;
    const { side } = of(w.view), size = lies(side) ? { w: 1, h: tall.get(w.view) || 0 } : sizeAt(w, side, 0);
    return size.w ? edges(side, size, side === "top" ? roof(w) : 0) : NONE;
  };

  function keep(view) {                           // where it stands is its own place too: for a start without the window
    clearTimeout(late.get(view));
    late.delete(view);
    if (isPhone()) return;
    fabs.get(view)?.keepPos();
    const j = of(view), w = j && lies(j.side) && holder(view), width = w && Math.round(frame(w).width);
    if (width && !j.edge && Math.abs(width - j.w) > 1) put(view, { ...j, w: width });
  }

  // -> true: it stands at its window
  function place(view) {
    const fab = fabs.get(view), j = of(view), w = j && holder(view);
    if (!fab) return false;
    if (late.has(view) && !w) keep(view);
    if (j?.edge) return placeEdge(view, j.side);
    clearEdge(view);
    if (w && !isOpen(j.id, view)) put(view, { ...j, id: w.id });      // its window was closed and others of the group stay
    fab.lay(!!j && lies(j.side), "", j?.side);
    if (!w) { if (!j) fab.el.style.zIndex = ""; else if (lies(j.side)) fab.el.style.width = fab.el.classList.contains("folded") ? "" : `${j.w}px`; tall.delete(view); return false; }
    const size = sizeAt(w, j.side, frame(w).width), room = roomOf(w.el), now = lies(j.side) ? size.h : size.w;
    if (!size.w || !room.width) return false;
    if (tall.get(view) !== now) { tall.set(view, now); applyAll(w); }      // other buttons, another size: the window makes room
    const b = beside(frame(w), j.side, size, room, roofAt(w)), par = fab.el.offsetParent ? boxOf(fab.el.offsetParent) : { left: 0, top: 0 };
    const moved = fab.stand({ left: b.left - par.left, top: b.top - par.top, width: b.width, height: b.height });
    fab.el.style.zIndex = w.el.style.zIndex;
    if (moved) { clearTimeout(late.get(view)); late.set(view, setTimeout(() => keep(view), 400)); }
    return true;
  }

  // ---- at an edge of the view
  const strip = (view) => strips.get(view) || NONE;
  // the same on the page, for what stands over every view (the shepherd): of the view that is seen
  const tellPage = () => { const seen = [...fabs.values()].find((f) => f.el.offsetWidth)?.viewId; for (const s of SIDES) document.documentElement.style.setProperty(`--bar-${s}`, `${strip(seen)[s]}px`); };
  const setStrip = (view, side, px) => {
    const el = fabs.get(view).el.closest(".view"), old = strip(view);
    if (side ? old[side] === px : !strips.has(view)) return;
    if (side) strips.set(view, { ...NONE, [side]: px }); else strips.delete(view);
    for (const s of SIDES) { if (s === side) el?.style.setProperty(`--dock-${s}`, `${px}px`); else el?.style.removeProperty(`--dock-${s}`); }
    relayout(view);
  };
  // below the row of the views and the buttons in the corner, above the line at the bottom of the map
  function edgeBox(view, side) {
    const { el, size } = fabs.get(view), room = viewRoom(el), z = zoomOf(el), foot = el.closest(".view")?.querySelector(".m-bar"), low = foot?.offsetHeight ? Math.min(room.bottom, boxOf(foot, z).top) : room.bottom;
    const s = size(lies(side), Math.round(room.width)), width = lies(side) ? Math.round(room.width) : s.w, left = side === "right" ? room.right - width : room.left;
    const over = [...document.querySelectorAll(".pill-float .view-pill, .f11-btn, .psd-btn, .zap-btn")].map((o) => boxOf(o, z)).filter((b) => b.width && b.left < left + width && b.right > left && b.top < room.top + room.height / 4);
    const first = Math.ceil(Math.max(room.top, ...over.map((b) => b.bottom + 4)));
    if (!lies(side)) return { left, top: first, width, height: Math.floor(low - first) };
    const height = Math.min(s.h, Math.round(room.height * SHARE));
    return { left, top: side === "top" ? first : Math.floor(low - height), width, height };
  }
  function placeEdge(view, side) {
    const fab = fabs.get(view), { el } = fab, room = viewRoom(el);
    if (!room.width || !el.offsetWidth) { tellPage(); return false; }
    fab.lay(lies(side), side);
    el.style.zIndex = "";
    const b = edgeBox(view, side);
    if (el.classList.contains("folded")) { const s = fab.size(lies(side), 0); b.width = s.w; b.height = Math.min(b.height, s.h); }      // only its button; the place of the bar stays free for it
    const par = el.offsetParent ? boxOf(el.offsetParent) : { left: 0, top: 0 };
    fab.stand({ left: b.left - par.left, top: b.top - par.top, width: b.width, height: b.height }, true);
    setStrip(view, side, Math.ceil({ left: b.width, right: b.width, top: b.top + b.height - room.top, bottom: room.bottom - b.top }[side]));
    tellPage();
    return true;
  }
  function clearEdge(view) { if (strips.has(view)) setStrip(view, null); tellPage(); }
  // left and right are its place: they reach further in than top and bottom
  function atEdge(view, p, stays = null) {
    const r = viewRoom(fabs.get(view).el), side = stays || (p.x < r.left + 28 ? "left" : p.x > r.right - 28 ? "right" : p.y < r.top + 14 ? "top" : p.y > r.bottom - 36 ? "bottom" : null);
    return side && { side, box: edgeBox(view, side) };
  }
  function dock(view, side) {
    leave(view);
    if (side) put(view, { edge: side });
    fabs.get(view)?.place();
  }
  const taken = (view) => !!of(view)?.edge || !!holder(view);

  // the window f with the column at `side`: where both are seen, not under the row of the views
  function plan(w, f, side) {
    const size = sizeAt(w, side, f.width), room = roomOf(w.el);
    let win = landed(f, side, size, room, roof(w)), col = beside(win, side, size, room, roofAt(w));
    const y = underViews(w, { x: win.left - room.left, y: win.top - room.top, w: win.width }), under = Math.max(y && y + room.top - win.top, side === "bottom" ? 0 : col.top - win.top);
    if (under > 0) { win = landed({ ...f, top: win.top + under }, side, size, room, roof(w)); col = beside(win, side, size, room, roofAt(w)); }
    const fits = win.width >= 200 && size.w > 0;
    return fits && { side, win, col };
  }
  const plansBy = (fn) => Object.fromEntries(SIDES.map((s) => [s, fn(s)]).filter(([, p]) => p));
  // the column comes to the window w: {side: {side, win, col, pane}}
  const plans = (w) => plansBy((s) => { const p = plan(w, frame(w), s); return p && { ...p, pane: p.col }; });
  // the window w comes to the free column; the side is where the window stands
  const plansAt = (w) => plansBy((s) => {
    const c = boxOf(fabs.get(w.view).el), f = frame(w), size = sizeAt(w, OTHER[s], f.width);
    const at = { left: { left: c.left - GAP - f.width, top: c.top }, right: { left: c.right + GAP, top: c.top }, top: { left: c.left, top: c.top - GAP - f.height }, bottom: { left: c.left, top: c.top + size.h + GAP } }[s];
    const p = plan(w, { ...f, ...at }, OTHER[s]);
    return p && { ...p, pane: p.win };
  });

  function join(w, side, p = plans(w)[side]) {
    if (!p) return false;
    const room = roomOf(w.el);
    put(w.view, { id: w.id, side: p.side, w: Math.round(p.win.width) });
    tall.set(w.view, lies(p.side) ? p.col.height : p.col.width);
    setPlace(w, { x: fractions(p.win.left - room.left, room.width, p.win.width), y: fractions(p.win.top - room.top, room.height, minH) });
    save(records());
    place(w.view);
    raise();
    return true;
  }
  function leave(view, home) {
    const j = of(view), w = j && holder(view);
    if (!j) return;
    tall.delete(view); clearTimeout(late.get(view)); late.delete(view);
    put(view, null);
    clearEdge(view);
    if (w) applyAll(w);
    if (home) fabs.get(view)?.resetPos();
  }
  // w goes out of its group: the column stays with the others
  function rehome(w) {
    const j = of(w.view), other = mates(w).find((o) => o !== w);
    if (j?.id === w.id && other) put(w.view, { ...j, id: other.id });
  }
  function raise() { for (const view of fabs.keys()) { const w = of(view) && holder(view); if (w) fabs.get(view).el.style.zIndex = w.el.style.zIndex; } }

  Object.assign(joins, { place, dock, at: (view) => { const j = of(view); return j?.edge ? j.side : j ? "window" : ""; } });
  return { strip, atEdge, dock, taken, put, of, insets, holds, place, plans, plansAt, join, leave, rehome, raise };
}
