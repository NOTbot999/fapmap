// Movable windows (user 2026-12-23: "naredi vsa okna premakljiva tako kot orodno vrstico", tabs, size, see-through).
// Every tool window, menu and panel of the map, Slovenija 3D and the mods gets a slim bar on top:
//   drag the bar           moves the window (a double click puts it back, as the grip of the button column, fab.js)
//   drop on another bar    joins the two: one window with a row of tabs under the bar (the bar still moves the whole);
//                          a tab dragged up or down out of its row is a window of its own again
//   the corner             the size
//   ⋯                      see-through (Prosojnost), all windows in one, take the tab out, put back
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
// and the bar dragged up or down sets how high the sheets are.
//
// Kept in settings.windows = {"<view>:<window>": {x, y (fractions), w, h (px), op (30–100 %), g (group)}, one: {view: true}};
// the windows of a group have the same place and size; with one[view] all share the record "<view>:*".
//
// Contract:
//   startWindows({root, state, t}) -> {sync(), resetAll(), setOne(view, on), isOne(view)}   once, from shell.js
//   openWindows()  the running one or null (uisettings.js: "Okna")
//   pure, tested in node (tests/test_windows.py): isWindowClass(classes), cleanRecord(raw), fractions(px, room, size),
//   pixels(fr, room, size), groupOf(all, id), joined(all, from, to, place), without(all, id)

import { h, clear } from "./dom.js";
import { icon } from "./icons.js";
import { arrange, release } from "./flow.js";
import { boxOf, pointOf, zoomOf } from "./uisize.js";
import { isPhone, onPhone } from "./phone.js";

const WINDOWS = ["t3-panel", "t3-export", "t3-measure", "t3-edit", "shared-menu", "ui-panel", "m-panel"];
const NOT = new Set(["b-panel"]);                 // parts of a page, not windows
export const MIN_W = 200, MIN_H = 110, BAR = 24, OP_MIN = 30;
const EDGE = 4;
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
  return out;
}

export const fractions = (px, room, size) => Math.min(1, Math.max(0, px / Math.max(1, room - size)));
export const pixels = (fr, room, size) => Math.round(Math.max(0, Math.min(1, fr)) * Math.max(0, room - size));
export const groupOf = (all, id) => cleanRecord(all?.[id]).g || id;

const members = (all, g) => [...new Set([g, ...Object.keys(all).filter((k) => groupOf(all, k) === g)])].filter((k) => groupOf(all, k) === g);

// the windows `from` (ids) join the group of `to`; place = the place and size of the joined window
export function joined(all, from, to, place) {
  const g = groupOf(all, to);
  let out = { ...all };
  for (const id of from) if (groupOf(out, id) !== g) out = without(out, id);      // closed windows left behind keep no old name
  for (const id of new Set([...members(out, g), to, ...from])) out[id] = { ...cleanRecord(place), g };
  return out;
}

// id leaves its group; the others stay together under a name that is not its own
export function without(all, id) {
  const g = groupOf(all, id), rest = members(all, g).filter((k) => k !== id), out = { ...all };
  const own = cleanRecord(all[id]);
  delete own.g;
  out[id] = own;
  const name = rest.length > 1 ? (g === id ? rest[0] : g) : null;
  for (const k of rest) { out[k] = cleanRecord(all[k]); if (name) out[k].g = name; else delete out[k].g; }
  return out;
}

// ------------------------------------------------------------------ the page
let running = null;
export const openWindows = () => running;

export function startWindows({ root, state, t }) {
  if (running) return running;
  const T = (k, v) => t(`windows.${k}`, v);
  const wins = new Map();                         // element -> {el, id, view, bar, size, natural}
  const front = new Map();                        // "<group>" -> id of the tab in front
  const order = [];                               // elements, the last one is on top
  let all = readAll(), menu = null, queued = false, lastTool = null, drag = null;

  function readAll() { const s = state.get("settings")?.windows; return s && typeof s === "object" ? s : {}; }
  function save(next) { all = next; state.setSetting("windows", next); }
  const viewOf = (el) => el.closest(".view")?.dataset.view || "app";
  const roomOf = (el) => boxOf(el.closest(".view") || document.body);
  const isOne = (view) => !!all.one?.[view];
  const recId = (w) => (isOne(w.view) ? `${w.view}:*` : w.id);
  const rec = (w) => { const r = cleanRecord(all[recId(w)]); if (isPhone()) for (const k of ["x", "y", "w", "h"]) delete r[k]; return r; };
  const groupKey = (w) => (isPhone() ? `${w.view}:phone` : isOne(w.view) ? `${w.view}:*` : groupOf(all, w.id));
  const barOf = (w) => w.barH || BAR;             // higher with a row (or more) of tabs
  const open = (w) => w.el.isConnected && !w.el.hidden && !w.el.closest("[hidden]");
  const mates = (w) => [...wins.values()].filter((o) => o.view === w.view && open(o) && groupKey(o) === groupKey(w));

  function titleOf(w) {
    const b = w.el.querySelector("b, h2, h3, strong");
    const own = b ? [...b.childNodes].filter((n) => n.nodeType === 3 || !n.matches?.("button")).map((n) => n.textContent).join("") : "";
    const s = (own || w.el.getAttribute("aria-label") || w.title || w.id.split(":")[1]).replace(/\s+/g, " ").trim();
    return (w.title = s.length > 26 ? `${s.slice(0, 25)}…` : s);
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
    w.bar.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) reset(w); });
    w.size.addEventListener("pointerdown", (e) => sizeDown(w, e));
    el.addEventListener("pointerdown", (e) => { toFront(w); const b = e.target.closest?.("button"); if (b) toolUsed(w, b.closest(".t3-dock")?.dataset.dock); }, true);
    wins.set(el, w);
    watchSize.observe(el);
    el.classList.add("fw-win");
    w.wasOpen = false;
  }

  function forget(w) {
    watchSize.unobserve(w.el);
    release(w.el);
    w.bar.remove(); w.size.remove();
    w.el.classList.remove("fw-away");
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
    for (const m of list) {
      if (m.target.closest?.(".leaflet-container, .t3-labels, .fw-bar")) continue;       // busy parts without windows
      for (const n of m.addedNodes) { const k = wins.size; scan(n); if (wins.size !== k) changed = true; }
    }
    if (changed || [...wins.keys()].some((el) => !el.isConnected)) queue();     // the HUD changes many times a second
  }).observe(root, { childList: true, subtree: true });
  new MutationObserver((list) => {                // a window or its view is shown or hidden
    if (list.some((m) => [...wins.keys()].some((el) => m.target.contains(el)))) queue();
  }).observe(root, { attributes: true, attributeFilter: ["hidden"], subtree: true });

  // ---- place, size, tabs
  function sync() {
    for (const w of [...wins.values()]) if (!w.el.isConnected) { w.wasOpen = false; forget(w); }
    const fresh = [...wins.values()].filter((w) => open(w) && !w.wasOpen);
    for (const w of wins.values()) w.wasOpen = open(w);
    for (const w of fresh) {
      w.el.classList.remove("fw-away");
      front.set(groupKey(w), w.id);
      toFront(w);
    }
    for (const w of wins.values()) apply(w);
    for (const w of fresh) if (!isOne(w.view)) sameSpot(w);
  }

  // opened over another window: its tab
  function sameSpot(w) {
    if (isPhone()) return;                          // tabs there anyway, and nothing of the places is written
    if (rec(w).x !== undefined || rec(w).g || w.el.classList.contains("fw-away")) return;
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
    save(joined(all, ids, to.id, { ...rec(to), ...placeNow(to) }));
    front.set(groupKey(to), active.id);
    toFront(active);
    sync();
  }

  function placeNow(w) {
    if (isPhone()) return {};
    const r = boxOf(w.el), room = roomOf(w.el), have = rec(w);
    return { x: fractions(r.left - room.left, room.width, r.width), y: fractions(r.top - room.top - barOf(w), room.height, MIN_H),
      w: Math.round(have.w || r.width), ...(have.h ? { h: have.h } : {}) };
  }

  function apply(w) {
    const { el } = w, group = mates(w), r = rec(w), shown = open(w);
    let first = group.find((o) => o.id === front.get(groupKey(w)));
    if (!first && group.length) front.set(groupKey(w), (first = group[0]).id);
    const away = shown && group.length > 1 && first !== w;
    el.classList.toggle("fw-away", away);
    el.classList.toggle("fw-placed", r.x !== undefined);
    const s = el.style;
    if (r.x !== undefined && shown && !away) {
      const room = roomOf(el), par = el.offsetParent ? boxOf(el.offsetParent) : { left: 0, top: 0 };
      const wide = Math.min(r.w || el.offsetWidth, Math.max(MIN_W, room.width - 2 * EDGE));
      const left = Math.max(EDGE, Math.min(pixels(r.x, room.width, wide), room.width - wide - EDGE));
      const top = barOf(w) + pixels(r.y, room.height, MIN_H), most = Math.max(80, room.height - top - 12);
      s.left = `${Math.round(left + room.left - par.left)}px`;
      s.top = `${Math.round(top + room.top - par.top)}px`;
      s.width = `${Math.round(wide)}px`;
      s.height = r.h ? `${Math.round(Math.min(r.h, most))}px` : "auto";
      s.maxHeight = `${Math.round(most)}px`;
    } else if (r.x === undefined) for (const k of ["left", "top", "width", "height", "maxHeight"]) s[k] = "";
    s.opacity = r.op && r.op < 100 ? String(r.op / 100) : "";
    decorate(w, group);
  }

  // larger text (uisize.js): a window at its own place may be higher or wider than the view; it ends at the edge and scrolls
  function fitIn(w) {
    const { el } = w, s = el.style, sized = zoomOf(el) !== 1 && rec(w).x === undefined;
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
  function decorate(w, group = mates(w)) {
    const { el, bar, size } = w, shown = open(w) && !el.classList.contains("fw-away") && el.offsetWidth > 0;
    if (!shown) { bar.remove(); size.remove(); return; }
    if (bar.parentElement !== el.parentElement || !bar.isConnected) el.after(bar, size);
    fill(w, group);
    const tall = group.length > 1 ? tabsHigh(w) : BAR;
    if (tall !== barOf(w)) {
      w.barH = tall;
      el.style.setProperty("--fw-bar", `${tall}px`);
      apply(w);
      return;
    }
    arrange(el);
    fitIn(w);
    const left = el.offsetLeft, top = el.offsetTop;
    bar.style.cssText = `left:${left}px;top:${top - tall}px;height:${tall}px;width:${el.offsetWidth}px;opacity:${el.style.opacity || 1};z-index:${getComputedStyle(el).zIndex}`;
    size.style.cssText = `left:${left + el.offsetWidth - 16}px;top:${top + el.offsetHeight - 16}px;z-index:${getComputedStyle(el).zIndex}`;
  }

  const tabsHigh = (w) => {                       // the tabs go into more rows when they do not fit into one
    w.bar.style.width = `${w.el.offsetWidth}px`;
    return BAR + w.bar.querySelector(".fw-tabs").offsetHeight;
  };

  function fill(w, group) {
    const { bar } = w;
    const key = JSON.stringify(group.map((o) => [o.id, titleOf(o)]).concat(w.id));
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    clear(bar).append(h("div", { class: "fw-hold" }, h("span", { class: "fw-grip" }, icon("grip")),
      h("button", { type: "button", class: "fw-more", title: T("more"), "aria-label": T("more"), onclick: () => toggleMenu(w) }, "⋯")));
    if (group.length > 1) bar.append(h("div", { class: "fw-tabs", role: "tablist" }, group.map((o) => h("button", { type: "button", role: "tab",
      class: `fw-tab${o === w ? " on" : ""}`, "aria-selected": String(o === w), title: T("tab", { name: titleOf(o) }), dataset: { win: o.id },
      onclick: () => show(o) }, titleOf(o)))));
  }

  function show(w) {
    front.set(groupKey(w), w.id);
    toFront(w);
    for (const o of wins.values()) if (o.view === w.view) apply(o);
  }

  // The window used last is on top. In 3D they stay under what a mod lays over the view (a game, an enlarged map: 40 and
  // more), only a menu that reaches the button column (840) is over it, as before; on the map they are over the map.
  function overButtons(w) {
    const f = w.menu && w.el.closest(".view")?.querySelector(".fab-col")?.getBoundingClientRect(), r = f && w.el.getBoundingClientRect();
    return !!f && r.width > 0 && r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom;
  }
  function toFront(w) {
    const i = order.indexOf(w.el);
    if (i >= 0) order.splice(i, 1);
    order.push(w.el);
    let n = 0;
    for (const el of order) {
      const o = wins.get(el);
      if (!o) continue;
      n += 1;
      const z = String(o.view === "3d" && !overButtons(o) ? Math.min(38, 19 + n) : 844 + n);
      if (el.style.zIndex !== z) el.style.zIndex = z;
      const box = o.view === "3d" ? el.parentElement?.closest(".t3-view > *") : null;      // inside a layer of its mod (Kamera)
      if (box && box.style.zIndex !== z) box.style.zIndex = z;
      if (o.bar.isConnected) { o.bar.style.zIndex = el.style.zIndex; o.size.style.zIndex = el.style.zIndex; }
    }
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
  function setPlace(w, patch) {
    const id = recId(w), g = groupKey(w), next = { ...all };
    const ids = isOne(w.view) ? [id] : [...new Set([id, ...Object.keys(all).filter((k) => groupOf(all, k) === g)])];
    for (const k of ids) next[k] = { ...cleanRecord(all[k]), ...patch };
    all = next;
    apply(w);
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

  function barDown(w, e) {
    if (e.button !== 0 || e.target.closest(".fw-more") || drag) return;
    e.stopPropagation();
    const tab = e.target.closest(".fw-tab");
    e.preventDefault();                           // no text on the page gets selected
    toFront(w);
    if (isPhone()) { if (!tab) sheetDown(w, e); return; }
    const { x: x0, y: y0 } = pointOf(e, w.el);
    let me = w, r = boxOf(w.el), moved = false, target = null;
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
          r = boxOf(me.el);
        }
      }
      const room = roomOf(me.el), wide = me.el.offsetWidth;
      const off = tab ? { x: Math.min(60, wide / 2), y: BAR / 2 } : { x: x0 - r.left, y: y0 - (r.top - barOf(me)) };
      setPlace(me, { x: fractions(p.x - off.x - room.left, room.width, wide), y: fractions(p.y - off.y - room.top, room.height, MIN_H),
        w: rec(me).w || Math.round(wide) });
      const hit = [...wins.values()].find((o) => o.view === me.view && groupKey(o) !== groupKey(me) && o.bar.isConnected && inside(o.bar, ev));
      if (hit !== target) { target?.bar.classList.remove("fw-drop"); hit?.bar.classList.add("fw-drop"); target = hit || null; }
    }, () => {
      drag = null;
      document.body.classList.remove("fw-dragging");
      target?.bar.classList.remove("fw-drop");
      if (!moved) return;
      if (target?.el.isConnected) join(mates(me).map((o) => o.id), target, me);
      else { save(all); toFront(me); }
    });
  }
  function sheetDown(w, e) {                      // a phone: the height of the sheets
    const y0 = pointOf(e, w.el).y, high = w.el.offsetHeight;
    follow(e, (ev) => document.documentElement.style.setProperty("--sheet", `${Math.round(Math.max(MIN_H, high + y0 - pointOf(ev, w.el).y))}px`), () => {});
  }
  const outOfTabs = (tab, ev) => { const r = (tab.closest(".fw-tabs") || tab).getBoundingClientRect(); return ev.clientY < r.top - 16 || ev.clientY > r.bottom + 16; };
  const inside = (el, ev) => { const r = el.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top - 6 && ev.clientY <= r.bottom + 6; };

  function sizeDown(w, e) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    toFront(w);
    const r = boxOf(w.el), { x: x0, y: y0 } = pointOf(e, w.el), room = roomOf(w.el);
    let moved = false;
    document.body.classList.add("fw-dragging");
    follow(e, (ev) => {
      moved = true;
      const p = pointOf(ev, w.el), wide = Math.max(MIN_W, Math.min(r.width + p.x - x0, room.right - r.left - EDGE));
      setPlace(w, { x: fractions(r.left - room.left, room.width, wide), y: fractions(r.top - barOf(w) - room.top, room.height, MIN_H),
        w: Math.round(wide), h: Math.round(Math.max(MIN_H, r.height + p.y - y0)) });
    }, () => { document.body.classList.remove("fw-dragging"); if (moved) save(all); });
  }

  // the window leaves its tabs (all windows in one: the others stay together)
  function takeOut(w) {
    const others = mates(w).filter((o) => o !== w), place = { ...rec(w), ...placeNow(w) };
    let next = all;
    if (isOne(w.view)) {
      next = { ...all, one: { ...all.one, [w.view]: false } };
      for (const o of others) next[o.id] = { ...place, ...(others.length > 1 ? { g: others[0].id } : {}) };
      next[w.id] = place;
    } else next = without({ ...all, [w.id]: { ...cleanRecord(all[w.id]), ...place } }, w.id);
    save(next);
    if (others.length) front.set(groupKey(others[0]), others[0].id);
    front.set(groupKey(w), w.id);
    sync();
  }

  function reset(w) {                             // back to its own place, size and look; tabs stay together there
    const ids = isOne(w.view) ? [recId(w)] : Object.keys(all).filter((k) => groupOf(all, k) === groupKey(w)).concat(w.id);
    const next = { ...all };
    for (const k of ids) { const g = cleanRecord(all[k]).g; if (g) next[k] = { g }; else delete next[k]; }
    closeMenu();
    save(next);
    sync();
  }

  function setOne(view, on) {
    const w = [...order].reverse().map((el) => wins.get(el)).find((o) => o?.view === view && open(o) && !o.el.classList.contains("fw-away"));
    const next = { ...all, one: { ...all.one, [view]: !!on } };
    if (on && w && !all[`${view}:*`]) { next[`${view}:*`] = { ...rec(w), ...placeNow(w) }; delete next[`${view}:*`].g; }
    save(next);
    if (w) front.set(groupKey(w), w.id);
    if (on) sync(); else anew();
  }
  function anew() {                               // as if opened again: those at one place become tabs
    for (const w of wins.values()) w.wasOpen = false;
    sync();
  }

  function resetAll() {
    closeMenu();
    save({});
    anew();
  }

  // ---- ⋯
  function closeMenu() { menu?.el.remove(); menu = null; }
  function toggleMenu(w) {
    if (menu?.w === w) { closeMenu(); return; }
    closeMenu();
    const out = h("b", {}, `${rec(w).op || 100} %`);
    const range = h("input", { type: "range", min: OP_MIN, max: 100, step: 1, value: rec(w).op || 100, "aria-label": T("opacity"),
      oninput: (e) => { out.textContent = `${e.target.value} %`; setPlace(w, { op: +e.target.value }); }, onchange: () => save(all) });
    const one = h("input", { type: "checkbox", onchange: (e) => { const on = e.target.checked; closeMenu(); setOne(w.view, on); } });
    one.checked = isOne(w.view);
    const el = h("div", { class: "fw-menu", role: "dialog", "aria-label": T("more") },
      h("label", { class: "fw-line" }, h("span", {}, T("opacity")), out), range,
      isPhone() ? null : h("label", { class: "fw-check" }, one, T("one")),
      mates(w).length > 1 && !isPhone() ? h("button", { type: "button", onclick: () => { closeMenu(); takeOut(w); nudge(w); } }, T("take_out")) : null,
      h("button", { type: "button", onclick: () => reset(w) }, T("reset")),
      isPhone() ? null : h("small", {}, T("help")));
    el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeMenu(); });
    document.body.append(el);
    const z = zoomOf(el), b = boxOf(w.bar, z);
    el.style.left = `${Math.max(6, Math.min(b.right - el.offsetWidth, innerWidth / z - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.min(b.bottom + 2, innerHeight / z - el.offsetHeight - 6)}px`;
    menu = { el, w };
  }
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.el.contains(e.target) && !e.target.closest?.(".fw-more")) closeMenu(); }, true);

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
  return (running = { sync, resetAll, setOne, isOne });
}
