// Movable windows (user 2026-12-23: "naredi vsa okna premakljiva tako kot orodno vrstico", tabs, size, see-through).
// Every tool window, menu and panel of the map, Slovenija 3D and the mods gets a slim bar on top:
//   the name               on the left, always in the bar; the window's own title row with its × is hidden (behead) and its × is what the bar presses
//   drag the bar           moves the window (a double click puts it back, as the grip of the button column, fab.js)
//   drop on another bar    joins the two: one window, in its bar a tab with a name and a × for each (the free part of the bar moves the whole);
//                          a tab dragged up or down out of its row is a window of its own again
//   drop on another window a cross of five fields shows over it: the middle joins them as above, left / right / top / bottom put it beside
//                          (user 27. 12. 2026: »lahko ga daS gor dol levo ali desno obstojeCega orodja«); the shade shows where it will stand. The two are
//                          one window then, each pane with a bar of its own, ▭ _ ✕ at the top right for all; the line between them sets the share. A
//                          tool leaves by its tab (dragged out) or its ×, the rest takes the room. split.js: the tree of panes
//   the button column      the same cross without its middle: the column dropped on a window, or a window on it, stands at that side of it and goes with it
//                          (columnjoin.js); out again by its grip or ⋯. Ctrl + Shift + arrow in the bar does it too, the same arrow again takes it off
//   the corner             the size
//   colours                tools that stand in one window (panes, tabs) have bars of different colours: barcolours.js, chosen in Nastavitve and for one tool in ⋯
//   ⋯                      see-through (Prosojnost), the colour of the bar, all windows in one, divide with another window, take the tab out, put back
//   keys                   in the bar Ctrl + arrow puts the tool to that side of the window beside it in the ⋯ menu; on the line the arrows move it
//   ▭                      the size before the last one; pressed again: back (user 27. 12. 2026: »shrani prejSnjo/zadnjo«). A window that was never
//                          resized becomes large, or small when it is large
//   _                      only the bar stays; again, or a click on the name: back
//   ×                      closes the window with all its tabs
// A window that opens over another one (the mods' tools all open at the same place, the 3D tools at the same bottom
// corner) becomes its tab, until the
// user moves it away.
//
// The windows stay where their owners put them in the page: this file only sets their place and size and hides those
// behind a tab, so a mod needs no change (also the versions already installed). A window is an element with position
// absolute or fixed (or a .m-panel) and one of WINDOWS or a class "<short>-panel" of a mod; data-no-window leaves it out.
// The mods' event "fapmap:tool-panel" ("the others close", from the time when all shared one place) stops here. What the
// others still wait for on the terrain is cancelled instead (cancelPicks), so one click is never taken by two tools.
// Tools that cannot stand beside others (together()) still close them.
//
// A window that is wide enough shows its contents in columns: flow.js.
//
// All px here are the interface's own (uisize.js: with the text at 150 % one of them is 1.5 px of the window): boxOf(), pointOf().
//
// On a phone (phone.js, phone.css) every window is a sheet over the whole width, from the bottom up: no place or size of its own (the saved ones stay for a big screen), the open ones are tabs,
// and the bar dragged up or down sets how high the sheets are. No divided windows and no button column at a window there: the saved ones wait too.
//
// Kept in settings.windows = {"<view>:<window>": {x, y (fractions), w, h (px), op (30–100 %), g (group), alt: {w, h?, y?} the other size}, one: {view: true}};
// the windows of a group have the same place and size; with one[view] all share the record "<view>:*".
// split: {"<group>": tree} for a divided one; its h is without the bar on top. Where the panes do not fit (a narrow window), and while only the bar
// stands there, they are tabs (shape() says null).
//
// Contract:
//   startWindows({root, state, t}) -> {recolour(), sync(), resetAll(), setOne(view, on), isOne(view), asked(view)}   once, from shell.js
//     asked(view) -> done()   somebody asks for a tool that may be open already: when no window has opened until done(), those of which only the bar stands there are whole again
//   openWindows()  the running one or null (uisettings.js: "Okna", collections.js, map/view.js)
//   pure, tested in node (tests/test_windows.py): isWindowClass(classes), cleanRecord(raw), fractions(px, room, size),
//   pixels(fr, room, size), otherSize(rec, now, room), groupOf(all, id), joined(all, from, to, place), without(all, id),
//   withTree(all, g, tree)

import { keepScroll } from "./keepplace.js";
import { h, clear } from "./dom.js";
import { icon } from "./icons.js";
import { arrange, release } from "./flow.js";
import { boxOf, pointOf, zoomOf } from "./uisize.js";
import { joins, fabs } from "./fab.js";
import { joinColumn } from "./columnjoin.js";
import { SIDES, GAP, cleanTree, idsOf, dropIds, addIds, withAll, prune, setAt, needOf, gridOf, layout, dock } from "./split.js";
import { isPhone, onPhone } from "./phone.js";
import { COLOURS, barColours, cleanBars } from "./barcolours.js";

const WINDOWS = ["t3-panel", "t3-export", "t3-measure", "t3-edit", "shared-menu", "ui-panel", "m-panel"];
const NOT = new Set(["b-panel"]);                 // parts of a page, not windows
export const MIN_W = 200, MIN_H = 110, BAR = 30, OP_MIN = 30;
const EDGE = 4, FOOT = 12, PULL = 14;           // PULL: this near to an edge the window goes to it
const ARROWS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" };
// these take the same keys all the time (Ctrl+Z, G, R …, the arrows)
const KEYS = { kamera: "kc-panel", "urejevalnik-3d": "ur-panel", caveedit: "t3-edit" };

// ------------------------------------------------------------------ pure
export function isWindowClass(classes) {
  const c = [...classes];
  if (c.some((x) => /-embed$/.test(x) || NOT.has(x))) return null;
  return c.find((x) => WINDOWS.includes(x)) || c.find((x) => /^[a-z][a-z0-9]{1,3}-panel$/.test(x)) || null;
}

const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
export function cleanRecord(raw) {
  const r = raw && typeof raw === "object" ? raw : {}, out = {};
  const put = (k, v) => { if (v !== undefined) out[k] = v; };
  put("x", num(r.x, 0, 1)); put("y", num(r.y, 0, 1));
  put("w", num(r.w, MIN_W, 4000)); put("h", num(r.h, MIN_H, 4000)); put("op", num(r.op, OP_MIN, 100));
  if (typeof r.g === "string" && r.g) out.g = r.g;
  if (out.x === undefined || out.y === undefined) { delete out.x; delete out.y; }
  if (r.alt && num(r.alt.w, MIN_W, 4000)) {
    out.alt = { w: num(r.alt.w, MIN_W, 4000) };
    for (const [k, v] of [["h", num(r.alt.h, MIN_H, 4000)], ["y", num(r.alt.y, 0, 1)]]) if (v !== undefined) out.alt[k] = v;
  }
  return out;
}

// ▭: rec = the window's record with its place, now = {w, h} as it is seen, room = {w, h} of the view -> what changes in the record. No h: as high as its contents.
// x stays the same share of the free room, so a window at the right edge stays there; too high for where it stands: it goes up, and back down the next time
export function otherSize(rec, now, room) {
  const big = { w: Math.round(Math.max(MIN_W, Math.min(900, room.w * 0.6))), h: Math.round(Math.max(MIN_H, room.h * 0.8)) };
  const to = rec.alt || (now.w >= big.w * 0.9 ? { w: Math.round(Math.max(MIN_W, now.w * 0.55)), h: Math.round(Math.max(MIN_H, Math.min(now.h, room.h * 0.45))) } : big);
  const lowest = fractions(room.h - BAR - 12 - (to.h || 0), room.h, MIN_H), y = to.y ?? Math.min(rec.y, lowest);
  return { y, w: to.w, h: to.h, alt: { w: rec.w || Math.round(now.w), h: rec.h, ...(y !== rec.y ? { y: rec.y } : {}) } };
}

export const fractions = (px, room, size) => Math.min(1, Math.max(0, px / Math.max(1, room - size)));
export const pixels = (fr, room, size) => Math.round(Math.max(0, Math.min(1, fr)) * Math.max(0, room - size));
export const groupOf = (all, id) => cleanRecord(all?.[id]).g || id;

const members = (all, g) => [...new Set([g, ...Object.keys(all).filter((k) => groupOf(all, k) === g)])].filter((k) => groupOf(all, k) === g);

// the panes of a group; a tree that is only one pane is none
export function withTree(all, g, tree) {
  const { split, ...out } = all, next = { ...split };
  if (tree?.dir) next[g] = tree; else delete next[g];
  return Object.keys(next).length ? { ...out, split: next } : out;
}

// the windows `from` (ids) join the group of `to`; place = the place and size of the joined window
export function joined(all, from, to, place) {
  const g = groupOf(all, to);
  let out = { ...all };
  for (const id of from) if (groupOf(out, id) !== g) out = without(out, id);      // closed windows left behind keep no old name
  for (const id of new Set([...members(out, g), to, ...from])) out[id] = { ...cleanRecord(place), g };
  const tree = cleanTree(out.split?.[g]);
  return tree ? withTree(out, g, addIds(tree, to, from)) : out;
}

// id leaves its group; the others stay together under a name that is not its own
export function without(all, id) {
  const g = groupOf(all, id), rest = members(all, g).filter((k) => k !== id), out = { ...all };
  const own = cleanRecord(all[id]);
  delete own.g;
  out[id] = own;
  const name = rest.length > 1 ? (g === id ? rest[0] : g) : null;
  for (const k of rest) { out[k] = cleanRecord(all[k]); if (name) out[k].g = name; else delete out[k].g; }
  const tree = cleanTree(all.split?.[g]);
  if (!tree) return out;
  const free = withTree(out, g, null);
  return name ? withTree(free, name, dropIds(tree, [id])) : free;
}

// ------------------------------------------------------------------ the page
let running = null;
export const openWindows = () => running;

export function startWindows({ root, state, t }) {
  if (running) return running;
  const T = (k, v) => t(`windows.${k}`, v);
  const wins = new Map();                         // element -> {el, id, view, bar, size, natural}
  const used = new Map();                         // id -> when it was shown last: of the tabs of a pane the latest is in front
  const order = [];                               // elements, the last one is on top
  const small = new Set();                        // groups of which only the bar stands there (_); opened again they are whole
  let all = readAll(), menu = null, queued = false, lastTool = null, drag = null, dropped = 0, raised = 0, opened = 0, turn = 0;

  function readAll() { const s = state.get("settings")?.windows; return s && typeof s === "object" ? s : {}; }
  function save(next) { all = next; state.setSetting("windows", next); }
  const viewOf = (el) => el.closest(".view")?.dataset.view || "app";
  const viewRoom = (el) => boxOf(el.closest(".view") || document.body);
  const roomOf = (el) => {                        // without the button column when that is a bar at an edge of the view
    const r = viewRoom(el), view = el.closest(".view")?.dataset.view, s = view && column.strip(view);
    if (!s) return r;
    const left = r.left + s.left, top = r.top + s.top, width = r.width - s.left - s.right, height = r.height - s.top - s.bottom;
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
  };
  const pin = (w) => { if ((column.holds(w) || column.of(w.view)?.edge) && rec(w).x === undefined && w.bar.isConnected && !w.el.classList.contains("fw-min")) setPlace(w, placeNow(w)); };      // at its own place until now
  const isOne = (view) => !!all.one?.[view];
  const recId = (w) => (isOne(w.view) ? `${w.view}:*` : w.id);
  const rec = (w) => { const r = cleanRecord(all[recId(w)]); if (isPhone()) for (const k of ["x", "y", "w", "h"]) delete r[k]; return r; };
  const groupKey = (w) => (isPhone() ? `${w.view}:phone` : isOne(w.view) ? `${w.view}:*` : groupOf(all, w.id));
  const barOf = (w) => w.barH || BAR;             // higher with a row (or more) of tabs
  const open = (w) => w.el.isConnected && !w.el.hidden && !w.el.closest("[hidden]");
  const mates = (w) => [...wins.values()].filter((o) => o.view === w.view && open(o) && groupKey(o) === groupKey(w));

  const bring = (w) => used.set(w.id, (turn += 1));
  const frontOf = (list) => list.reduce((best, o) => ((used.get(o.id) || 0) > (used.get(best.id) || 0) ? o : best), list[0]);

  // ---- panes
  const treeOf = (key) => { const tree = cleanTree(all.split?.[key]); return tree?.dir ? tree : null; };
  const space = (w, e = column.insets(w)) => { const r = roomOf(w.el); return { w: r.width - 2 * EDGE - e.left - e.right, h: r.height - FOOT - e.top - e.bottom }; };      // without the room of the button column
  // the panes of w's window as they are seen now, or null: it is one pane with tabs
  function shape(w, group = mates(w)) {
    const tree = treeOf(groupKey(w));
    if (!tree || group.length < 2 || !group.includes(w) || small.has(groupKey(w)) || rec(w).x === undefined || group.some((o) => o.el.closest(".m-folded"))) return null;
    const ids = group.map((o) => o.id), seen = prune(withAll(tree, ids), (id) => ids.includes(id));
    if (!seen?.dir) return null;
    const need = needOf(seen), room = space(w);
    return need.w <= room.w && need.h <= room.h ? seen : null;
  }
  // the whole divided window, from the corner of the view
  function splitBox(w, seen) {
    const r = rec(w), need = needOf(seen), room = roomOf(w.el), e = column.insets(w), most = space(w, e);
    const wide = Math.round(Math.max(need.w, Math.min(r.w || need.w, most.w)));
    const y = Math.round(Math.max(e.top, Math.min(pixels(r.y, room.height, MIN_H), e.top + most.h - need.h)));
    return { x: Math.round(Math.max(EDGE + e.left, Math.min(pixels(r.x, room.width, wide), room.width - wide - EDGE - e.right))), y, w: wide, h: Math.round(Math.min(Math.max((r.h || 0) + BAR, need.h), e.top + most.h - y)) };
  }
  // a box {x, y, w, h} from the corner of the view, its bar in it -> the record
  const placeOf = (b, room) => ({ x: fractions(b.x, room.width, b.w), y: fractions(b.y, room.height, MIN_H), w: Math.round(b.w), h: Math.round(b.h - BAR) });
  const latest = () => [...order].reverse().map((el) => wins.get(el)).filter(Boolean);      // the window on top first
  const paneIn = (parts, w) => parts.panes.find((p) => p.ids.includes(w.id));
  function paneMates(w, group = mates(w)) {
    const seen = shape(w, group);
    if (!seen) return group;
    const { ids } = paneIn(layout(seen, splitBox(w, seen)), w);
    return group.filter((o) => ids.includes(o.id));
  }
  // the box of the whole window (own = only of its pane) with its bar, on the page
  function frame(w, own = false) {
    const seen = shape(w);
    // a tab behind another one has no size: the one in front says it
    if (!seen) { const o = frontOf(mates(w)) || w, r = boxOf(o.el), bar = barOf(o); return { left: r.left, top: r.top - bar, width: r.width, height: r.height + bar, bar }; }
    const whole = splitBox(w, seen), b = own ? paneIn(layout(seen, whole), w) : whole, room = roomOf(w.el);
    return { left: room.left + b.x, top: room.top + b.y, width: b.w, height: b.h, bar: BAR };
  }

  // ---- the button column at a window
  const column = joinColumn({ records: () => all, save: (next) => save(next), openIn: (view) => [...wins.values()].filter((o) => o.view === view && open(o)), frontOf, groupKey,
    keyOf: (id, view) => (isOne(view) ? `${view}:*` : groupOf(all, id)), frame: (w) => frame(w), roomOf, viewRoom, isOpen: (id, view) => isOne(view) ? [...wins.values()].some((o) => o.view === view && o.id === id && open(o)) : [...wins.values()].some((o) => o.id === id && open(o)),
    relayout: (view) => { for (const o of wins.values()) if (o.view === view && open(o)) { pin(o); apply(o); } }, applyAll: (w) => applyAll(w), setPlace: (w, p) => setPlace(w, { w: rec(w).w || Math.round(frame(w).width), ...p }),
    fractions, underViews: (w, b) => underViews(w, b), mates, minH: MIN_H });
  let held = null, heldWas = null, heldFrom = null, edge = null;      // the window under the dragged column: {to, plans, side}; what it was at before; the edge under the pointer: {side, box}
  const edgeShade = h("div", { class: "fw-shade", hidden: true });
  joins.start = (fab) => { heldWas = column.of(fab.viewId); heldFrom = null; column.leave(fab.viewId); fab.lay(false); return !!heldWas; };
  joins.move = (fab, ev) => {
    const p = pointOf(ev, fab.el);
    heldFrom ??= p;
    edge = column.atEdge(fab.viewId, p, heldWas?.edge && Math.hypot(p.x - heldFrom.x, p.y - heldFrom.y) < 30 ? heldWas.side : null);      // a bar stays at its edge until it is really taken away
    edgeShade.hidden = !edge;
    if (edge) {
      if (held) { held = null; showCross(null, null); }
      if (!edgeShade.isConnected) document.body.append(edgeShade);
      edgeShade.style.cssText = `left:${edge.box.left}px;top:${edge.box.top}px;width:${edge.box.width}px;height:${edge.box.height}px`;
      return;
    }
    const hit = latest().find((o) => o.view === fab.viewId && o.bar.isConnected && (inside(o.bar, ev) || inside(o.el, ev)));
    if (hit !== held?.to) { held = hit ? { to: hit, plans: column.plans(hit), beside: true } : null; showCross(null, held); }
    if (held) aim(held, ev);
  };
  joins.end = (fab, ev) => {
    const { to, plans, side } = held || {}, at = edge, was = heldWas;
    held = edge = heldWas = null;
    edgeShade.remove();
    showCross(null, null);
    if (ev?.type === "pointercancel" && was) { column.put(fab.viewId, was.edge ? { edge: was.side } : was); return true; }
    if (at && ev?.type !== "pointercancel") { column.dock(fab.viewId, at.side); return true; }
    return ev?.type !== "pointercancel" && !!side && open(to) && column.join(to, side, plans[side]);
  };

  function titleOf(w) {
    const b = w.el.querySelector("b, h2, h3, strong");
    const own = b ? [...b.childNodes].filter((n) => n.nodeType === 3 || !n.matches?.("button")).map((n) => n.textContent).join("") : "";
    const s = (own || w.el.getAttribute("aria-label") || w.title || w.id.split(":")[1]).replace(/\s+/g, " ").trim();
    return (w.title = s.length > 60 ? `${s.slice(0, 59)}…` : s);
  }

  // The owner's title row, by what it holds: the first <b>, <h2> … and the button × beside it, at the very top of the window. Nothing else in the
  // row: all of it is hidden; else only these two. No such row (or no ×): the window keeps what it has and × of the bar sends Escape.
  const isClose = (b) => b.matches(".ui-x") || /^[×✕✖]$/.test(b.textContent.trim());
  function behead(w) {
    const { el } = w, title = el.querySelector("b, h2, h3, strong"), first = (n) => [...n.parentElement.children].find((k) => !k.hidden && !k.matches("style, script")) === n;
    w.head = w.x = null;
    if (!title) return;
    let head = title;                             // up to where the × is in it too
    while (head !== el && ![...head.querySelectorAll("button")].some(isClose)) head = head.parentElement;
    const x = [...(head === el ? el.children : head.querySelectorAll("button"))].find((b) => b.tagName === "BUTTON" && isClose(b));
    if (head !== el && head.querySelector("input, select, textarea, details")) return;
    for (let n = head === el ? title : head; n !== el; n = n.parentElement) if (!first(n)) return;
    if (!x) return;
    w.x = x;
    w.head = head === el ? title : head;
    const others = head !== el && [...head.children].some((k) => !k.contains(x) && !k.contains(title) && !k.hidden && k.textContent.trim());
    const beside = [title, x].some((n) => n.parentElement !== head && n !== head && [...n.parentElement.children].some((k) => k !== title && k !== x && k.textContent.trim()));
    for (const n of head === el || others || beside ? [title, x] : [head]) n.classList.add("fw-gone");
  }

  function closeWin(w) {
    if (w.x?.isConnected === false) behead(w);
    if (w.bar.contains(document.activeElement) && open(w)) {      // the owner gives the focus back only when it was in the window
      if (!w.el.hasAttribute("tabindex")) w.el.tabIndex = -1;
      w.el.focus({ preventScroll: true });
    }
    if (w.x) w.x.click();
    else w.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  }
  function closeAll(w) {                          // the one in front goes last: the others do not come up in between
    for (const o of mates(w).filter((k) => k !== w).concat(w)) if (open(o)) closeWin(o);
  }

  // ---- finding them
  function add(el) {
    if (wins.has(el) || el.dataset.noWindow !== undefined) return;
    const cls = isWindowClass(el.classList);
    if (!cls || !el.isConnected) return;
    const pos = getComputedStyle(el).position;      // the app's own windows count also before their stylesheet is there
    if (!WINDOWS.includes(cls) && pos !== "absolute" && pos !== "fixed") return;
    for (let p = el.parentElement; p; p = p.parentElement) if (wins.has(p)) return;      // a part of another window
    const view = viewOf(el), w = { el, view, id: `${view}:${el.id || cls}`, title: "" };
    w.bar = h("div", { class: "fw-bar", title: T("bar") });
    w.size = h("div", { class: "fw-size", title: T("size") });
    w.menu = (parseInt(getComputedStyle(el).zIndex, 10) || 0) > 39;
    w.tool = !WINDOWS.includes(cls);
    w.bar.addEventListener("pointerdown", (e) => barDown(w, e));
    w.bar.addEventListener("dblclick", (e) => { if (!e.target.closest(".fw-btns, .fw-x") && (mates(w).length < 2 || !e.target.closest(".fw-tab")) && Date.now() - raised > 700) reset(w); });      // not the double click that made it whole
    w.bar.addEventListener("keydown", (e) => {     // as if it was pressed in the window
      if (e.ctrlKey && !e.altKey && ARROWS[e.key]) {
        e.preventDefault(); e.stopPropagation();
        if (e.shiftKey) { lockColumn(w, ARROWS[e.key]); return; }
        const id = e.target.closest(".fw-tab")?.dataset.win, me = paneMates(w).find((o) => o.id === id) || w;
        divide(me, partners(me)[0]?.w, ARROWS[e.key]);
        return;
      }
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (menu) closeMenu(); else w.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    w.size.addEventListener("pointerdown", (e) => sizeDown(w, e));
    el.addEventListener("pointerdown", (e) => { toFront(w); const b = e.target.closest?.("button"); if (b) toolUsed(w, b.closest(".t3-dock")?.dataset.dock); }, true);
    wins.set(el, w);
    watchSize.observe(el);
    el.classList.add("fw-win");
    behead(w);
    w.wasOpen = false;
  }

  function forget(w) {
    watchSize.unobserve(w.el);
    release(w.el);
    lookAtBars();
    w.bar.remove(); w.size.remove(); dropLines(w);
    w.el.classList.remove("fw-away", "fw-min");
    if (w.el.dataset.noWindow !== undefined) w.el.classList.remove(...[...w.el.classList].filter((c) => c.startsWith("fw-")));      // it lives on inside another window (a row of 🧩 Modi)
    wins.delete(w.el);
    const i = order.indexOf(w.el);
    if (i >= 0) order.splice(i, 1);
  }

  function scan(node) {
    if (node.nodeType !== 1) return;
    if (isWindowClass(node.classList)) add(node);
    else if (node.firstElementChild) for (const el of node.querySelectorAll("[class*='-panel'], .shared-menu, .t3-export, .t3-measure, .t3-edit")) add(el);
  }

  const queue = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; sync(); }); } };
  const watchSize = new ResizeObserver((list) => {
    for (const { target } of list) { const w = wins.get(target); if (w) decorate(w); else { sync(); return; } }
  });
  new MutationObserver((list) => {
    let changed = false;
    const heads = new Set();
    for (const m of list) {
      if (m.target.closest?.(".leaflet-container, .t3-labels, .fw-bar")) continue;       // busy parts without windows
      const own = m.addedNodes.length ? wins.get(m.target.closest?.(".fw-win")) : null;      // drawn again: its new title row, or only a new name
      if (own && (own.head ? !own.head.isConnected || own.head.contains(m.target) : own.el === m.target || own.el.firstElementChild?.contains(m.target))) heads.add(own);
      for (const n of m.addedNodes) { const k = wins.size; scan(n); if (wins.size !== k) changed = true; }
    }
    for (const w of heads) { if (!w.head?.isConnected || !w.x?.isConnected) behead(w); if (wins.has(w.el)) decorate(w); }
    if (changed || [...wins.keys()].some((el) => !el.isConnected || el.dataset.noWindow !== undefined)) queue();     // the HUD changes many times a second
  }).observe(root, { childList: true, subtree: true });
  new MutationObserver((list) => {                // a window or its view is shown or hidden
    if (list.some((m) => [...wins.keys()].some((el) => m.target.contains(el)))) queue();
  }).observe(root, { attributes: true, attributeFilter: ["hidden"], subtree: true });

  // ---- place, size, tabs
  // while it gets its place a window is for a moment as high as all that is in it: what is scrolled in the windows stays as it was
  const sync = () => keepScroll(root, look);
  function look() {
    const gone = new Set();
    for (const w of [...wins.values()]) if (!w.el.isConnected || w.el.dataset.noWindow !== undefined) { if (w.wasOpen && !w.el.isConnected) gone.add(w.id); forget(w); }
    const now = [...wins.values()].filter((w) => open(w) && !w.wasOpen), fresh = now.filter((w) => !gone.has(w.id));      // gone: its owner put a new element in its place
    for (const w of wins.values()) {              // only the view is hidden: the window stays as it is
      const off = w.el.closest("[hidden]"), view = w.el.closest(".view");
      if (!off || off === w.el || (view !== off && view?.contains(off))) w.wasOpen = open(w);
    }
    opened += fresh.length;
    for (const w of now) if (!fresh.includes(w)) toFront(w);
    for (const w of fresh) {
      w.el.classList.remove("fw-away");
      bring(w);
      small.delete(groupKey(w));
      toFront(w);
    }
    for (const w of wins.values()) apply(w);
    for (const w of wins.values()) settle(w);
    const own = fresh.filter((w) => rec(w).x === undefined);      // before pin() gives them a place
    for (const w of wins.values()) pin(w);
    for (const view of fabs.keys()) fabs.get(view).place();
    for (const w of own) if (!isOne(w.view)) sameSpot(w);
  }

  // opened over another window: its tab
  function sameSpot(w) {
    if (isPhone()) return;                          // tabs there anyway, and nothing of the places is written
    if (rec(w).g || w.el.classList.contains("fw-away")) return;
    const r = boxOf(w.el);
    if (!r.width) return;
    const under = [...wins.values()].find((o) => {
      if (o === w || o.view !== w.view || !open(o) || o.el.classList.contains("fw-away")) return false;
      const q = boxOf(o.el);
      const topSame = Math.abs(q.top - barOf(o) - (r.top - barOf(w))) < 40, bottomSame = Math.abs(q.bottom - r.bottom) < 40;
      return (topSame || bottomSame) && (Math.abs(q.left - r.left) < 40 || Math.abs(q.right - r.right) < 40);
    });
    if (under) join([w.id], under, w);
  }

  function join(ids, to, active) {
    small.delete(groupKey(to)); small.delete(groupKey(active));
    save(joined(all, ids, to.id, { ...rec(to), ...placeNow(to) }));
    bring(active);
    toFront(active);
    sync();
  }

  function placeNow(w) {
    if (isPhone()) return {};
    const r = frame(w), room = roomOf(w.el), have = rec(w);
    return { x: fractions(r.left - room.left, room.width, r.width), y: fractions(r.top - room.top, room.height, MIN_H),
      w: Math.round(have.w || r.width), ...(have.h ? { h: have.h } : {}) };
  }

  const apply = (w) => keepScroll(w.el, () => put(w));
  function put(w) {
    const { el } = w, r = rec(w), shown = open(w), every = mates(w), seen = shown ? shape(w, every) : null;
    const box = seen && splitBox(w, seen), parts = seen && layout(seen, box), pane = seen && paneIn(parts, w);
    const group = pane ? every.filter((o) => pane.ids.includes(o.id)) : every, first = frontOf(group);
    const away = shown && group.length > 1 && first !== w;
    el.classList.toggle("fw-away", away);
    el.classList.toggle("fw-placed", r.x !== undefined);
    el.classList.toggle("fw-min", shown && !away && small.has(groupKey(w)));
    const top = pane && pane.y === box.y, end = pane && pane.y + pane.h === box.y + box.h, left = pane && pane.x === box.x, right = pane && pane.x + pane.w === box.x + box.w;
    w.pane = pane && { ends: top && right, corner: end && right };
    for (const e of [el, w.bar]) for (const [c, on] of [["fw-pane", pane], ["fw-tl", top && left], ["fw-tr", top && right], ["fw-bl", end && left], ["fw-br", end && right]]) e.classList.toggle(c, !!on);
    w.lines = [];
    const s = el.style;
    if (pane && !away) {
      const room = roomOf(el), par = el.offsetParent ? boxOf(el.offsetParent) : { left: 0, top: 0 }, dx = room.left - par.left, dy = room.top - par.top;
      s.left = `${Math.round(pane.x + dx)}px`;
      s.top = `${Math.round(pane.y + barOf(w) + dy)}px`;
      s.width = `${pane.w}px`;
      s.height = s.maxHeight = `${Math.max(40, pane.h - barOf(w))}px`;
      w.lines = parts.bars.filter((b) => b.next === pane.path).map((b) => ({ ...b, x: Math.round(b.x + dx), y: Math.round(b.y + dy), start: b.from + (b.dir === "row" ? room.left : room.top) }));
    } else if (r.x !== undefined && shown && !away) {
      const room = roomOf(el), par = el.offsetParent ? boxOf(el.offsetParent) : { left: 0, top: 0 }, e = column.insets(w);
      const wide = Math.min(r.w || el.offsetWidth, Math.max(MIN_W, space(w, e).w));
      const left = Math.max(EDGE + e.left, Math.min(pixels(r.x, room.width, wide), room.width - wide - EDGE - e.right));
      const kept = Math.max(e.top, Math.min(pixels(r.y, room.height, MIN_H), room.height - FOOT * !!e.bottom - e.bottom - MIN_H));
      const y = Math.max(kept, drag ? 0 : clearOfViews(w, { x: left, y: kept, w: wide }));
      const top = barOf(w) + y, most = Math.max(80, room.height - top - FOOT - e.bottom);
      s.left = `${Math.round(left + room.left - par.left)}px`;
      s.top = `${Math.round(top + room.top - par.top)}px`;
      s.width = `${Math.round(wide)}px`;
      s.height = r.h ? `${Math.round(Math.min(r.h, most))}px` : "auto";
      s.maxHeight = `${Math.round(most)}px`;
    } else if (r.x === undefined) for (const k of ["left", "top", "width", "height", "maxHeight"]) s[k] = "";
    s.opacity = r.op && r.op < 100 ? String(r.op / 100) : "";
    decorate(w, group);
  }
  // all panes of a divided window, else only this one: the tabs behind it get their place when they are shown
  const applyAll = (w) => { for (const o of shape(w) ? mates(w) : [w]) apply(o); };

  // the row of the views floats over the windows: the bar of b (from the corner of the view) would lie under it -> where it begins below it, or 0
  function underViews(w, b) {
    const pill = document.querySelector(".pill-float .view-pill"), room = roomOf(w.el), q = pill && boxOf(pill, zoomOf(w.el));
    const x = b.x + room.left, y = b.y + room.top;
    return q?.width > 0 && x < q.left + q.width && x + b.w > q.left && y < q.top + q.height && y + BAR > q.top ? Math.round(q.top + q.height + 4 - room.top) : 0;
  }

  // a window at its own place, kept from a larger screen or dropped there: its title and its buttons are never under the views (the middle of a wide bar may be)
  function clearOfViews(w, b) {
    const ends = [{ ...b, w: Math.min(b.w, 130) }, { ...b, x: b.x + Math.max(0, b.w - 120), w: Math.min(b.w, 120) }];
    return Math.max(...ends.map((end) => underViews(w, end)));
  }

  // a divided window that was put back: its place is found from where its owner shows the one in front
  function settle(w) {
    const tree = treeOf(groupKey(w)), group = mates(w);
    if (!tree || rec(w).x !== undefined || group.length < 2 || w !== frontOf(group) || small.has(groupKey(w)) || !w.el.offsetWidth) return;
    const ids = group.map((o) => o.id), seen = prune(tree, (id) => ids.includes(id)), room = roomOf(w.el), most = space(w), f = frame(w);
    if (!seen?.dir || needOf(seen).w > most.w || needOf(seen).h > most.h) return;
    const grid = gridOf(seen), wide = Math.min(most.w, f.width * grid.w + GAP * (grid.w - 1)), full = Math.min(most.h, f.height * grid.h + GAP * (grid.h - 1));
    const atRight = room.right - f.left - f.width < f.left - room.left, left = (atRight ? f.left + f.width - wide : f.left) - room.left, first = Math.max(0, Math.min(f.top - room.top, most.h - full));
    const top = underViews(w, { x: left, y: first, w: wide }) || first, high = Math.max(needOf(seen).h, Math.min(full, most.h - top));
    putPlace(groupKey(w), placeOf({ x: left, y: top, w: wide, h: high }, room));
    save(all);
    for (const o of group) apply(o);
  }

  // larger text (uisize.js): a window at its own place may be higher or wider than the view; it ends at the edge and scrolls
  function fitIn(w) {
    const { el } = w;
    if (el.classList.contains("fw-min")) return;
    const s = el.style, sized = zoomOf(el) !== 1 && rec(w).x === undefined;
    if (!sized && !w.fitted) return;
    if (w.fitted && rec(w).x === undefined) s.maxHeight = "";
    if (w.fitted) s.maxWidth = "";
    w.fitted = sized;
    if (!sized) return;
    const room = roomOf(el), r = boxOf(el), over = (a, b) => Math.max(0, a - b);
    const high = over(r.bottom, room.bottom - EDGE) + over(room.top, r.top - barOf(w)), wide = over(r.right, room.right - EDGE) + over(room.left + EDGE, r.left);
    if (high >= 1) s.maxHeight = `${Math.max(80, Math.floor(r.height - high))}px`;
    if (wide >= 1) s.maxWidth = `${Math.max(MIN_W, Math.floor(r.width - wide))}px`;
  }

  // the bar and the corner: beside the window, so an owner that draws its window again does not lose them
  function decorate(w, group = paneMates(w)) {
    const { el, bar, size } = w, shown = open(w) && !el.classList.contains("fw-away") && el.offsetWidth > 0;
    lookAtBars();
    if (!shown) { bar.remove(); size.remove(); dropLines(w); return; }
    if (bar.parentElement !== el.parentElement || !bar.isConnected) el.after(bar, size);
    fill(w, group);
    const tall = tabsHigh(w), low = el.classList.contains("fw-min");
    if (tall !== barOf(w)) {
      w.barH = tall;
      el.style.setProperty("--fw-bar", `${tall}px`);
      apply(w);
      return;
    }
    if (!low) arrange(el);
    fitIn(w);
    bar.classList.toggle("fw-low", low);
    size.hidden = low || (!!w.pane && !w.pane.corner);
    const left = el.offsetLeft, top = el.offsetTop;
    bar.style.cssText = `left:${left}px;top:${top - tall}px;height:${tall}px;width:${el.offsetWidth}px;opacity:${el.style.opacity || 1};z-index:${getComputedStyle(el).zIndex}`;
    paintBar(w, group);
    size.style.cssText = `left:${left + el.offsetWidth - 16}px;top:${top + el.offsetHeight - 16}px;z-index:${getComputedStyle(el).zIndex}`;
    drawLines(w);
    if (column.holds(w)) fabs.get(w.view).place();
  }

  // ---- the lines between the panes: each belongs to the first pane after it
  function dropLines(w) { for (const el of w.lineEls?.values() || []) el.remove(); w.lineEls = null; }
  function drawLines(w) {
    const have = w.lineEls || new Map(), next = new Map();
    for (const b of w.lines || []) {
      const el = have.get(b.path) || line(w, b.path);
      have.delete(b.path);
      next.set(b.path, el);
      if (el.parentElement !== w.el.parentElement) w.bar.after(el);
      el.className = `fw-line-${b.dir}`;
      el.setAttribute("aria-orientation", b.dir === "row" ? "vertical" : "horizontal");
      el.setAttribute("aria-valuenow", String(Math.round(shareOf(w, b.path) * 100)));
      el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;opacity:${w.el.style.opacity || 1};z-index:${w.el.style.zIndex}`;
    }
    for (const el of have.values()) el.remove();
    w.lineEls = next;
  }
  const shareOf = (w, path) => [...path].reduce((n, k) => n?.[k], treeOf(groupKey(w)))?.at ?? 0.5;
  function line(w, path) {
    const share = (at, keep) => {
      const next = withTree(all, groupKey(w), setAt(treeOf(groupKey(w)), path, at));
      if (keep) save(next); else all = next;
      applyAll(w);
    };
    const el = h("div", { role: "separator", tabindex: 0, title: T("line"), "aria-label": T("line"), "aria-valuemin": 0, "aria-valuemax": 100 });
    el.addEventListener("pointerdown", (e) => {
      const b = w.lines.find((x) => x.path === path);
      if (e.button !== 0 || drag || !b) return;
      e.preventDefault(); e.stopPropagation();
      el.focus({ preventScroll: true });
      toFront(w);
      drag = { w };
      const at = (ev) => { const p = pointOf(ev, w.el); return ((b.dir === "row" ? p.x : p.y) - b.start - GAP / 2) / Math.max(1, b.size - GAP); };
      const off = at(e) - (b.at ?? at(e));
      let moved = false;
      document.body.classList.add("fw-dragging");
      follow(e, (ev) => { moved = true; share(at(ev) - off); }, () => { drag = null; document.body.classList.remove("fw-dragging"); if (moved) save(all); });
    });
    el.addEventListener("dblclick", (e) => { e.stopPropagation(); share(0.5, true); });
    el.addEventListener("keydown", (e) => {
      const b = w.lines.find((x) => x.path === path), step = b && { row: { ArrowLeft: -1, ArrowRight: 1 }, col: { ArrowUp: -1, ArrowDown: 1 } }[b.dir][e.key];
      if (!step || e.ctrlKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      share(b.at + step * 0.03, true);
    });
    return el;
  }

  // F11 and the buttons of mods at the top edge (data-top-button) go behind a window whose bar they would cover
  let looking = 0;
  function clearBars() {
    looking = 0;
    const bars = [...wins.values()].filter((w) => w.bar.isConnected).map((w) => w.bar.getBoundingClientRect()).filter((r) => r.width);
    for (const b of document.querySelectorAll(".f11-btn, [data-top-button]")) {
      const q = b.getBoundingClientRect();
      b.classList.toggle("fw-behind", q.width > 0 && bars.some((r) => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top));
    }
  }
  const lookAtBars = () => { looking = looking || requestAnimationFrame(clearBars); };

  const tabsHigh = (w) => {                       // the tabs go into more rows when they do not fit into one
    w.bar.style.width = `${w.el.offsetWidth}px`;
    return Math.max(BAR, w.bar.querySelector(".fw-tabs").offsetHeight + 1);
  };

  const bars = () => state.get("settings").ui?.bars;
  const setBars = (patch) => { const ui = state.get("settings").ui || {}; state.setSetting("ui", { ...ui, bars: { ...cleanBars(ui.bars), ...patch } }); };
  // all bars again, the settings have changed them (shell.js)
  const recolour = () => { for (const w of [...wins.values()]) if (open(w) && w.bar.isConnected) decorate(w); };
  // the tools of the mods in Slovenija 3D (modkit.js) all have the same window name: data-win tells them apart
  const hueId = (w) => (w.el.dataset.win && !w.el.id ? `${w.id}#${w.el.dataset.win}` : w.id), lastHue = new Map();
  function paintBar(w, group) {
    // chosen among all tools of the view that share a window, so two windows side by side differ too; a tool alone in its window has none (unless it was chosen for it)
    const { own } = cleanBars(bars()), alone = (o) => mates(o).length < 2 && !(hueId(o) in own);
    const hues = barColours(bars(), [...wins.values()].filter((o) => o.view === w.view && open(o) && !alone(o)).map(hueId), lastHue);
    const put = (el, c) => { el.classList.toggle("fw-coloured", !!c); el.style.setProperty("--fw-c", c?.back || ""); el.style.setProperty("--fw-ink", c?.ink || ""); };
    put(w.bar, hues.get(hueId(w)));
    [...w.bar.querySelectorAll(".fw-tab")].forEach((el, i) => put(el, group[i] && hues.get(hueId(group[i]))));
  }
  const dropHue = (ids) => { const own = { ...cleanBars(bars()).own }; let any = false; for (const id of ids) if (id in own) { delete own[id]; any = true; } if (any) setBars({ own }); };
  function fill(w, group) {
    const { bar } = w;
    const low = w.el.classList.contains("fw-min"), one = group.length < 2, ends = !w.pane || w.pane.ends;      // ▭ _ ✕ once, at the top right
    const key = JSON.stringify([group.map((o) => [o.id, titleOf(o)]), w.id, low, !!w.pane, ends, isPhone()]);
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    const held = document.activeElement?.dataset?.fw && bar.contains(document.activeElement) ? document.activeElement.dataset.fw : "";
    const tool = (fw, text, what, fn) => h("button", { type: "button", class: `fw-${fw}`, title: text, "aria-label": text, dataset: { fw }, onclick: fn }, what);
    clear(bar).append(h("div", { class: "fw-tabs", role: one ? null : "tablist" }, group.map((o) => {
      const name = titleOf(o);
      return h("div", { class: `fw-tab${o === w ? " on" : ""}${one ? " fw-only" : ""}`, dataset: { win: o.id } },
        h("button", { type: "button", class: "fw-name", role: one ? null : "tab", "aria-selected": one ? null : String(o === w), title: one && !w.pane ? `${name} · ${T("bar")}` : T("tab", { name }), dataset: { fw: `name:${o.id}` },
          onclick: () => { if (Date.now() - dropped > 60) show(o); } }, name),
        one && !w.pane ? null : tool("x", T("close_tab", { name }), icon("x"), () => closeTab(o)));
    })), h("span", { class: "fw-grip" }, icon("grip")), h("div", { class: "fw-btns" },
      tool("more", T("more"), "⋯", (e) => toggleMenu(w, !e.detail)), ends && !isPhone() && tool("shape", T("shape"), icon("shape"), () => reshape(w)),
      ends && tool("min", T(low ? "back" : "min"), icon("low"), () => minimise(w, !low)), ends && tool("close", T(one && !w.pane ? "close" : "close_all"), icon("x"), () => closeAll(w))));
    if (held) bar.querySelector(`[data-fw="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  }

  function minimise(w, on) {
    closeMenu();
    if (on) small.add(groupKey(w)); else small.delete(groupKey(w));
    for (const o of mates(w)) apply(o);
  }

  function reshape(w) {
    const { height, width } = roomOf(w.el), was = small.delete(groupKey(w));
    closeMenu();
    if (was) for (const o of mates(w)) apply(o);  // its real size is asked for
    const r = { ...rec(w), ...placeNow(w) }, now = frame(w);
    setPlace(w, { x: r.x, ...otherSize({ ...r, w: rec(w).w }, { w: now.width, h: now.height - now.bar }, { w: width, h: height }) });
    save(all);
  }

  function show(w) {
    if (small.delete(groupKey(w))) raised = Date.now();
    bring(w);
    toFront(w);
    for (const o of wins.values()) if (o.view === w.view) apply(o);
  }

  // The window used last is on top. In 3D they stay under what a mod lays over the view (a game, an enlarged map: 40 and
  // more), only a menu that reaches the button column (840) is over it, as before; on the map they are over the map.
  function overButtons(w) {
    const f = w.menu && w.el.closest(".view")?.querySelector(".fab-col")?.getBoundingClientRect(), r = f && w.el.getBoundingClientRect();
    return !!f && r.width > 0 && r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom;
  }
  function toFront(w) {                           // with all its panes
    for (const o of [...(shape(w) ? mates(w).filter((k) => k !== w) : []), w]) {
      const i = order.indexOf(o.el);
      if (i >= 0) order.splice(i, 1);
      order.push(o.el);
    }
    let n = 0;
    for (const el of order) {
      const o = wins.get(el);
      if (!o) continue;
      n += 1;
      const z = String(o.view === "3d" && !overButtons(o) ? Math.min(38, 19 + n) : 844 + n);
      if (el.style.zIndex !== z) el.style.zIndex = z;
      const box = o.view === "3d" ? el.parentElement?.closest(".t3-view > *") : null;      // inside a layer of its mod (Kamera)
      if (box && box.style.zIndex !== z) box.style.zIndex = z;
      if (o.bar.isConnected) { o.bar.style.zIndex = el.style.zIndex; o.size.style.zIndex = el.style.zIndex; for (const b of o.lineEls?.values() || []) b.style.zIndex = el.style.zIndex; }
    }
    column.raise();
  }

  // ---- one tool at a time takes the clicks on the terrain
  // the tools listen for Escape on window (capture) while they wait; nobody else may hear it (a drawing on the map, the
  // measured points, a followed train): sent to window itself and stopped after the capture listeners
  function cancelPicks() {
    const last = (e) => e.stopImmediatePropagation();
    window.addEventListener("keydown", last, true);
    try { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); } finally { window.removeEventListener("keydown", last, true); }
  }
  // Dežna igra does not hear Escape; two tools with the same keys would both act on one key press
  function together(id) {
    const isOpen = (cls) => [...wins.values()].some((w) => w.view === "3d" && open(w) && w.el.classList.contains(cls));
    return id !== "dezna-igra" && !isOpen("di-panel") && !Object.entries(KEYS).some(([k, cls]) => KEYS[id] && k !== id && isOpen(cls));
  }
  // dock: the mod whose tool stands inside ⛰ 3D teren (terrain3d/docks.js)
  function toolUsed(w, dock = "") {
    const id = dock ? `dock:${dock}` : w.id;
    if (w.view !== "3d" || !(w.tool || dock) || lastTool === id) return;
    if (lastTool) cancelPicks();
    lastTool = id;
  }
  window.addEventListener("fapmap:tool-panel", (e) => {
    lastTool = null;
    if (!together(e.detail)) return;
    e.stopImmediatePropagation();
    cancelPicks();
  }, true);

  // ---- moving
  function putPlace(g, patch, id = g) {           // id: a window that has no record yet
    const next = { ...all };
    for (const k of new Set([id, ...Object.keys(all).filter((k) => k.includes(":") && groupOf(all, k) === g)])) next[k] = { ...cleanRecord(all[k]), ...patch };
    all = next;
  }
  function setPlace(w, patch) {
    putPlace(groupKey(w), patch, recId(w));
    applyAll(w);
  }

  function follow(e, move, done) {                // pointer moves until the button is up, also outside the bar
    const id = e.pointerId;
    const mv = (ev) => { if (ev.pointerId === id) move(ev); };
    const up = (ev) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", mv, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      done(ev);
    };
    window.addEventListener("pointermove", mv, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  }

  // near an edge of the view (or of what is docked there) the window goes to it
  function magnet(w, b, room) {
    const e = column.insets(w), to = (v, list) => list.find((k) => Math.abs(v - k) <= PULL) ?? v;
    return { x: to(b.x, [e.left ? EDGE + e.left : 0, room.width - b.w - (e.right ? EDGE + e.right : 0)]), y: to(b.y, [e.top, room.height - FOOT - e.bottom - b.h]) };
  }

  function barDown(w, e) {
    if (e.button !== 0 || e.target.closest(".fw-btns, .fw-x") || drag) return;
    e.stopPropagation();
    const tab = mates(w).length > 1 ? e.target.closest(".fw-tab") : null;
    e.preventDefault();                           // no text on the page gets selected
    toFront(w);
    if (isPhone()) { if (!tab) sheetDown(w, e); return; }
    const { x: x0, y: y0 } = pointOf(e, w.el);
    let me = w, r = frame(w), moved = false, over = null;      // over: {to, plans, side} the window under the pointer
    drag = { w };
    follow(e, (ev) => {
      const p = pointOf(ev, me.el), dx = p.x - x0, dy = p.y - y0;
      if (!moved) {
        if (tab ? !outOfTabs(tab, ev) : Math.hypot(dx, dy) < 4) return;
        moved = true;
        document.body.classList.add("fw-dragging");
        if (tab) {
          me = [...wins.values()].find((o) => o.id === tab.dataset.win && o.view === w.view) || w;
          takeOut(me);
          r = frame(me);
        }
      }
      const room = roomOf(me.el), wide = r.width;
      const off = tab ? { x: Math.min(60, wide / 2), y: BAR / 2 } : { x: x0 - r.left, y: y0 - r.top };
      const { x, y } = magnet(me, { x: p.x - off.x - room.left, y: p.y - off.y - room.top, w: wide, h: r.height }, room);
      setPlace(me, { x: fractions(x, room.width, wide), y: fractions(y, room.height, MIN_H),
        w: rec(me).w || Math.round(wide) });
      const hit = latest().find((o) => o.view === me.view && groupKey(o) !== groupKey(me) && o.bar.isConnected && (inside(o.bar, ev) || inside(o.el, ev)));
      const aimed = !!over && !over.to.bar && inside(cross.el, ev);      // the cross is wider than the column
      const free = aimed || (!hit && fabs.has(me.view) && !column.taken(me.view) && inside(fabs.get(me.view).el, ev)) ? fabs.get(me.view) : null;
      if (free) { if (over?.to !== free) { over = { to: free, plans: column.plansAt(me), beside: true }; showCross(me, over); } }
      else if (hit !== over?.to) { over = hit ? { to: hit, plans: plansFor(me, mates(me).map((o) => o.id), hit) } : null; showCross(me, over); }
      if (over) aim(over, ev);
    }, (ev) => {
      drag = null;
      document.body.classList.remove("fw-dragging");
      showCross(me, null);
      if (!moved) return;
      dropped = Date.now();
      const { alt } = rec(me), { to, side, plans } = over || {};
      if (alt?.y !== undefined) setPlace(me, { alt: { w: alt.w, h: alt.h } });      // moved by hand: ▭ leaves it there
      if (!side || ev.type === "pointercancel" || (to.bar && !open(to))) { save(all); applyAll(me); toFront(me); }
      else if (!to.bar) column.join(me, side, plans[side]);
      else if (side === "center") join(mates(me).map((o) => o.id), to, me);
      else putBeside(me, plans[side]);
    });
  }
  function sheetDown(w, e) {                      // a phone: the height of the sheets
    const y0 = pointOf(e, w.el).y, high = w.el.offsetHeight;
    follow(e, (ev) => document.documentElement.style.setProperty("--sheet", `${Math.round(Math.max(MIN_H, high + y0 - pointOf(ev, w.el).y))}px`), () => {});
  }

  // ---- divided windows
  // what it would be when the windows `ids` (me and those with it) stand at each side of the pane of `to`: {side: {tree, place, pane}} without those there is no room for
  function plansFor(me, ids, to) {
    const key = groupKey(to), same = key === groupKey(me), out = {};
    if (small.has(key) || to.el.closest(".m-folded")) return out;
    const here = mates(to).map((o) => o.id), room = roomOf(to.el), f = frame(to), own = frame(me, same), old = treeOf(key);
    const come = { w: own.width, h: small.has(groupKey(me)) ? (rec(me).h || 370) + BAR : own.height };      // only its bar is seen: as high as it is when whole
    let tree = old ? withAll(old, here) : { ids: [...new Set([...(isOne(to.view) ? [] : members(all, key)), ...here])] };
    if (same) tree = dropIds(tree, ids);
    const mine = same ? null : treeOf(groupKey(me));
    const sub = (mine && cleanTree(prune(withAll(mine, ids), (id) => ids.includes(id)))) || { ids };
    const alone = same && shape(me) && paneMates(me).length < 2;      // it only changes its place in the window
    const box = { x: f.left - room.left, y: f.top - room.top, w: f.width, h: f.height }, e = column.holds(to) || same ? column.insets(to) : ids.length === mates(me).length ? column.insets(me) : column.insets(to);
    const high = room.height - FOOT - e.bottom, edges = [[EDGE + e.left, room.width - EDGE - e.right]];
    const col = to.el.closest(".view")?.querySelector(".fab-col"), c = col && boxOf(col, zoomOf(to.el));
    if (c?.width > 0 && !column.holds(to) && !column.holds(me)) {      // beside the button column when the window is beside it now: its ✕ would lie under the buttons
      if (f.left + f.width <= c.left + 8) edges.unshift([EDGE, c.left - room.left - 6]);
      else if (f.left >= c.left + c.width - 8) edges.unshift([c.left + c.width - room.left + 6, room.width - EDGE]);
    }
    // in the part of the view between the edges l and r, from y0 down
    const at = (side, [l, r], y0 = e.top) => {
      const p = dock({ tree, target: to.id, side, sub, shown: new Set(here.filter((id) => !ids.includes(id))), grow: !alone, want: come, room: { w: r - l, h: high - y0 },
        box: { x: Math.max(0, box.x - l), y: Math.max(0, box.y - y0), w: Math.min(box.w, r - l), h: Math.min(box.h, high - y0) } });
      if (p) for (const q of [p.box, p.pane]) { q.x += l; q.y += y0; }
      return p;
    };
    for (const side of SIDES) {
      let p = null, edge = null;
      for (edge of edges) if ((p = at(side, edge))) break;
      const y = p && underViews(to, p.box);
      if (y) p = at(side, edge, Math.max(y, e.top)) || p;
      if (p) out[side] = { to, ids, tree: p.tree, pane: { left: p.pane.x + room.left, top: p.pane.y + room.top, width: p.pane.w, height: p.pane.h },
        place: placeOf(p.box, room) };
    }
    return out;
  }

  function putBeside(me, plan) {
    const { to, ids, tree, place } = plan, key = groupKey(to);
    small.delete(groupKey(me));
    if (key !== groupKey(me) && ids.length < mates(me).length) column.rehome(me);
    if (key !== groupKey(me)) all = joined(all, ids, to.id, rec(to));
    putPlace(key, { ...place, alt: undefined }, recId(to));
    bring(me);
    save(withTree(all, key, tree));
    sync();
    toFront(me);
  }

  // the tool w to one side of the window `to`, from the menu and the keys
  function divide(w, to, side) {
    closeMenu();
    if (isPhone()) return false;
    if (small.delete(groupKey(w))) for (const o of mates(w)) apply(o);
    const plan = to && open(to) && plansFor(w, [w.id], to)[side];
    if (!plan) return false;
    putBeside(w, plan);
    w.bar.querySelector(`[data-fw="${CSS.escape(`name:${w.id}`)}"]`)?.focus({ preventScroll: true });
    return true;
  }
  // the windows it can stand beside: the other tabs of its own pane, then what was used last
  function partners(w) {
    const near = paneMates(w).filter((o) => o !== w), name = (list) => list.map(titleOf).join(", ");
    const rest = latest().filter((o) => o !== w && o.view === w.view && !near.includes(o) && o.bar.isConnected && !small.has(groupKey(o)));
    return [...(near.length ? [{ w: frontOf(near), name: name(near) }] : []), ...rest.map((o) => ({ w: o, name: name(paneMates(o)) }))];
  }

  // the cross over the window under the pointer and the shade of the place
  let cross = null;
  function showCross(me, over) {
    cross?.el.remove(); cross?.shade.remove();
    cross = null;
    for (const o of wins.values()) for (const e of [o.el, o.bar]) e.classList.toggle("fw-see", !!over && !!me && groupKey(o) === groupKey(me) && o.view === me.view);
    if (!over) return;
    const field = (side) => h("i", { class: `fw-to-${side}${side !== "center" && !over.plans[side] ? " off" : ""}`, dataset: { side } });
    const el = h("div", { class: "fw-cross", "aria-hidden": "true" }, (over.beside ? SIDES : ["center", ...SIDES]).map(field)), shade = h("div", { class: "fw-shade", hidden: true });
    document.body.append(shade, el);
    const f = over.to.bar ? frame(over.to, !over.beside) : boxOf(over.to.el), low = !over.beside && (over.to.el.classList.contains("fw-min") || !!over.to.el.closest(".m-folded"));
    el.hidden = low;                              // only its bar stands there: the bar itself is the field
    const w = el.offsetWidth, z = zoomOf(el);
    el.style.left = `${Math.max(4, Math.min(f.left + (f.width - w) / 2, innerWidth / z - w - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(f.top + (f.height - w) / 2, innerHeight / z - w - 4))}px`;
    cross = { el, shade };
  }
  // the button column has its place at the left or right: without a field it goes to the nearer of the two
  function nearer({ to, plans }, ev) {
    const f = to.bar ? frame(to) : boxOf(to.el), left = pointOf(ev, to.el).x < f.left + f.width / 2;
    return (left ? ["left", "right"] : ["right", "left"]).find((s) => plans[s]) || null;
  }
  function aim(over, ev) {
    const field = cross.el.hidden ? null : [...cross.el.children].find((i) => inside(i, ev, 3));
    const side = field ? (field.classList.contains("off") ? null : field.dataset.side) : !over.beside && inside(over.to.bar, ev) ? "center" : over.beside && !field ? nearer(over, ev) : null;
    if (side === over.side) return;
    over.side = side;
    for (const i of cross.el.children) i.classList.toggle("on", i.dataset.side === side);
    cross.shade.hidden = !side;
    if (!side) return;
    const p = side === "center" ? frame(over.to, true) : over.plans[side].pane;
    cross.shade.style.cssText = `left:${p.left}px;top:${p.top}px;width:${p.width}px;height:${p.height}px`;
  }

  // × of a tab: out of a divided window for good (✕ of the whole window and its owner's own way to close keep its place in it)
  function closeTab(o) {
    const key = groupKey(o), others = mates(o).filter((k) => k !== o);
    const leave = () => {
      const tree = treeOf(key);
      if (open(o) || groupKey(o) !== key || !tree || !idsOf(tree).includes(o.id)) return;
      const low = small.has(key);
      let next = isOne(o.view) ? withTree(all, key, dropIds(tree, [o.id])) : without(all, o.id);
      const { op } = cleanRecord(next[o.id]);
      if (!isOne(o.view)) next = { ...next, [o.id]: op ? { op } : {} };
      save(next);
      if (low && others.length) { small.delete(key); small.add(groupKey(others[0])); }      // the group may have another name now
      sync();
    };
    if (treeOf(key)) column.rehome(o);
    closeWin(o);
    if (open(o)) setTimeout(leave, 400); else leave();      // its owner may close it a moment later
  }

  const outOfTabs = (tab, ev) => !inside(tab.closest(".fw-tabs") || tab, ev, 16, tab.closest(".fw-pane") ? 40 : 1e5);      // out of a pane also to the side
  const inside = (el, ev, dy = 6, dx = 0) => { const r = el.getBoundingClientRect(); return r.width > 0 && ev.clientX >= r.left - dx && ev.clientX <= r.right + dx && ev.clientY >= r.top - dy && ev.clientY <= r.bottom + dy; };

  function sizeDown(w, e) {
    if (e.button !== 0 || drag) return;
    e.preventDefault(); e.stopPropagation();
    toFront(w);
    drag = { w };                                 // the settings are not read again until it is done
    const r = frame(w), { x: x0, y: y0 } = pointOf(e, w.el), room = roomOf(w.el), seen = shape(w);
    const least = seen ? needOf(seen) : { w: MIN_W, h: MIN_H + r.bar };
    const alt = { w: rec(w).w || Math.round(r.width), h: rec(w).h };      // the size until now: ▭ goes back to it
    let moved = false;
    document.body.classList.add("fw-dragging");
    follow(e, (ev) => {
      const p = pointOf(ev, w.el);
      if (!moved && Math.hypot(p.x - x0, p.y - y0) < 4) return;      // a click is not a new size
      moved = true;
      const wide = Math.max(least.w, Math.min(r.width + p.x - x0, room.right - r.left - EDGE - column.insets(w).right));
      setPlace(w, { x: fractions(r.left - room.left, room.width, wide), y: fractions(r.top - room.top, room.height, MIN_H),
        w: Math.round(wide), h: Math.round(Math.max(least.h, r.height + p.y - y0) - r.bar), alt });
    }, () => { drag = null; document.body.classList.remove("fw-dragging"); if (moved) save(all); });
  }

  // the window leaves its tabs (all windows in one: the others stay together)
  function takeOut(w) {
    column.rehome(w);
    const others = mates(w).filter((o) => o !== w), place = { ...rec(w), ...placeNow(w) }, mine = { ...place }, room = roomOf(w.el);
    if (shape(w)) {                               // as large as its pane was
      const f = frame(w, true);
      Object.assign(mine, placeOf({ x: f.left - room.left, y: f.top - room.top, w: f.width, h: f.height }, room), { alt: undefined });
    }
    let next = all;
    if (isOne(w.view)) {
      next = { ...all, one: { ...all.one, [w.view]: false } };
      for (const o of others) next[o.id] = { ...place, ...(others.length > 1 ? { g: others[0].id } : {}) };
      next[w.id] = mine;
      const tree = treeOf(groupKey(w)), stay = others.map((o) => o.id);
      if (tree) next = withTree(withTree(next, groupKey(w), null), stay[0], cleanTree(prune(tree, (id) => stay.includes(id))));
    } else next = without({ ...all, [w.id]: { ...cleanRecord(all[w.id]), ...mine } }, w.id);
    const low = small.delete(groupKey(w));       // the one that is taken out is whole, the others stay as they are
    save(next);
    if (low && others.length) small.add(groupKey(others[0]));
    bring(w);
    sync();
  }

  function reset(w) {                             // back to its own place, size and look; tabs stay together there
    const ids = isOne(w.view) ? [recId(w)] : Object.keys(all).filter((k) => groupOf(all, k) === groupKey(w)).concat(w.id);
    const next = { ...all };
    for (const k of ids) { const g = cleanRecord(all[k]).g; if (g) next[k] = { g }; else delete next[k]; }
    small.delete(groupKey(w));                    // whole again
    dropHue(mates(w).map(hueId));
    closeMenu();
    save(next);
    sync();
  }

  function setOne(view, on) {
    const w = latest().find((o) => o.view === view && open(o) && !o.el.classList.contains("fw-away"));
    let next = { ...all, one: { ...all.one, [view]: !!on } };
    if (on && w && !all[`${view}:*`]) { next[`${view}:*`] = { ...rec(w), ...placeNow(w) }; delete next[`${view}:*`].g; }
    const key = `${view}:*`, split = latest().find((o) => o.view === view && open(o) && treeOf(groupKey(o)));      // not only w: Nastavitve may be on top
    if (on && !isOne(view) && split) {            // a divided window stays divided …
      next = withTree({ ...next, [key]: { ...rec(split), ...placeNow(split), g: undefined } }, key, treeOf(groupKey(split)));
    } else if (!on && isOne(view) && treeOf(key)) {      // … also when the others leave it
      const tree = treeOf(key), [first, ...rest] = idsOf(tree);
      next = withTree(withTree(joined(without(next, first), rest, first, all[key]), key, null), first, tree);
    }
    for (const k of [...small]) if (k.startsWith(`${view}:`)) small.delete(k);
    save(next);
    if (w) bring(w);
    if (on) sync(); else anew();
  }
  function anew() {                               // as if opened again: those at one place become tabs
    for (const w of wins.values()) w.wasOpen = false;
    sync();
  }

  function resetAll() {
    closeMenu();
    dropHue(Object.keys(cleanBars(bars()).own));
    save({});
    anew();
  }

  // ---- ⋯
  function closeMenu() {
    const back = menu?.el.contains(document.activeElement) && menu.w.bar.querySelector(".fw-more");
    menu?.el.remove(); menu = null;
    if (back) back.focus({ preventScroll: true });
  }
  function sidesPart(w) {                         // »Razdeli z oknom«: which one, and the four sides
    const list = partners(w);
    if (!list.length) return h("small", {}, T("split_none"));
    const pick = h("select", { "aria-label": T("split"), onchange: () => can() }, list.map((p, i) => h("option", { value: i }, p.name)));
    const sides = SIDES.map((side) => h("button", { type: "button", title: T(`side_${side}`), "aria-label": T(`side_${side}`), dataset: { side },
      onclick: () => divide(w, list[pick.value || 0].w, side) }, icon(`side_${side}`), h("span", {}, T(side))));
    const can = () => { const plans = small.has(groupKey(w)) ? null : plansFor(w, [w.id], list[pick.value || 0].w); for (const b of sides) b.disabled = !!plans && !plans[b.dataset.side]; };
    can();
    return h("div", { class: "fw-split" }, h("span", {}, T("split")), pick, h("div", { class: "fw-sides" }, sides));
  }
  // »Orodna vrstica«: at which side of this window the button column stands
  function columnPart(w) {
    if (!fabs.get(w.view)?.el.offsetWidth) return null;
    const now = column.holds(w) ? column.of(w.view).side : "", plans = column.plans(w);
    return h("div", { class: "fw-split fw-column" }, h("span", {}, T("column")), h("div", { class: "fw-sides" }, SIDES.map((side) => h("button", { type: "button", title: T(`column_${side}`), "aria-label": T(`column_${side}`),
      "aria-pressed": String(side === now), disabled: !plans[side], dataset: { column: side }, onclick: () => { closeMenu(); if (side !== now) column.join(w, side); } }, icon(`side_${side}`), h("span", {}, T(side))))),
      now ? h("button", { type: "button", dataset: { column: "off" }, onclick: () => { closeMenu(); column.leave(w.view, true); } }, T("column_off")) : null);
  }
  function lockColumn(w, side) {
    if (isPhone() || !fabs.get(w.view)?.el.offsetWidth) return;
    if (column.holds(w) && column.of(w.view).side === side) column.leave(w.view, true); else column.join(w, side);
  }
  // the colour of this tool's bar: one of eight, or the app picks it
  function colourPart(w) {
    const { mode, own } = cleanBars(bars());
    if (mode === "off") return null;
    const el = h("div", { class: "fw-split fw-colours" }), pick = (n) => { const next = { ...cleanBars(bars()).own }; if (n === null) delete next[hueId(w)]; else next[hueId(w)] = n; setBars({ own: next }); draw(next[hueId(w)]); el.querySelector("[aria-pressed=true]")?.focus({ preventScroll: true }); };
    const draw = (now) => clear(el).append(h("span", {}, T("colour")), h("div", { class: "fw-sides" },
      h("button", { type: "button", "aria-pressed": String(now === undefined), dataset: { colour: "auto" }, onclick: () => pick(null) }, T("colour_auto")),
      COLOURS[mode].map((c, n) => h("button", { type: "button", class: "fw-colour", disabled: mates(w).some((o) => o !== w && own[hueId(o)] === n) || null, style: `background:${c}`, title: T(`colour_${n}`), "aria-label": T(`colour_${n}`), "aria-pressed": String(now === n), dataset: { colour: n }, onclick: () => pick(n) }))));
    draw(own[hueId(w)]);
    return el;
  }
  function toggleMenu(w, keys = false) {
    if (menu?.w === w) { closeMenu(); return; }
    closeMenu();
    const out = h("b", {}, `${rec(w).op || 100} %`);
    const range = h("input", { type: "range", min: OP_MIN, max: 100, step: 1, value: rec(w).op || 100, "aria-label": T("opacity"),
      oninput: (e) => { out.textContent = `${e.target.value} %`; setPlace(w, { op: +e.target.value }); }, onchange: () => save(all) });
    const one = h("input", { type: "checkbox", onchange: (e) => { const on = e.target.checked; closeMenu(); setOne(w.view, on); } });
    one.checked = isOne(w.view);
    const el = h("div", { class: "fw-menu", role: "dialog", "aria-label": T("more") },
      h("label", { class: "fw-line" }, h("span", {}, T("opacity")), out), range,
      colourPart(w),
      isPhone() ? null : h("label", { class: "fw-check" }, one, T("one")),
      ...(isPhone() ? [] : [sidesPart(w), columnPart(w)]),
      mates(w).length > 1 && !isPhone() ? h("button", { type: "button", onclick: () => { closeMenu(); takeOut(w); nudge(w); } }, T("take_out")) : null,
      h("button", { type: "button", onclick: () => reset(w) }, T("reset")),
      isPhone() ? null : h("small", {}, T("help")));
    el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeMenu(); });
    document.body.append(el);
    const z = zoomOf(el), b = boxOf(w.bar, z);
    el.style.left = `${Math.max(6, Math.min(b.right - el.offsetWidth, innerWidth / z - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.min(b.bottom + 2, innerHeight / z - el.offsetHeight - 6)}px`;
    menu = { el, w };
    if (keys) (el.querySelector("select") || el.querySelector("input")).focus();
  }
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.el.contains(e.target) && !e.target.closest?.(".fw-more")) closeMenu(); }, true);

  function asked(view) {
    const n = opened;
    return () => setTimeout(() => {
      if (opened !== n) return;
      for (const w of wins.values()) if (w.view === view && open(w)) small.delete(groupKey(w));
      for (const w of wins.values()) if (w.view === view) apply(w);
    }, 80);
  }

  function nudge(w) {                             // beside the window it came from, so both are seen
    const r = rec(w);
    setPlace(w, { x: r.x > 0.5 ? r.x - 0.25 : r.x + 0.25, y: r.y });
    save(all);
  }

  state.subscribe("settings", () => { const s = readAll(); if (s !== all && !drag) { all = s; queue(); } });
  onPhone(() => sync());
  watchSize.observe(root);
  scan(root);
  sync();
  return (running = { sync, recolour, resetAll, setOne, isOne, asked });
}
