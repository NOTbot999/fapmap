// The common frame of the small mods (docs/IDEJE_100_MODOV.md, 24. 12. 2026). The windows, the saved choices, a click on the map
// and the lesson are made here, so a mod holds only what is its own. Each mod has its own line in one of the app's windows (mod.json
// "place", modplaces.js); the ten sets of them are collections (mods/zbirka-*, collections.js; until 25. 12. 2026 a set had one button here).
//
// Contract:
//   mapTool(ctx, {id, icon, key, make}) / terrainTool(host, {same}) -> entry      from a mod's hook (host "map" / "terrain3d")
//       (the windows of mods stay open beside each other on the map, and a click goes to the one that waits for it: map/modmap.js, map/view.js closeOthers, setTool)
//        key = the mod's part of the texts (sl.json): <key>.title, <key>.what (one line about it)
//        make(M) -> {open?(args), close?(), cmd?: {name: fn(args)}, clear?(), isClear?(), precious?()}   called at the first opening; fills M.body
//   Every window has the app's row ↶ ↷ 🗑 ↺ (steps.js; an older app has none), without a line in the mod:
//        ↶ ↷  the choices of the window that stand in M.body after make(): lists, sliders, ticks, numbers, dates, rows with one pressed button (choicesOf);
//             a typed text only when its input has dataset {choice: ""} (a title, a town; not a search); what comes into the window later is the mod's content, not a choice
//        🗑   the mod is made anew (make() is called again, the old one is closed for good) and gets its choices back; what it keeps (M.keep) stays.
//             (M.wiped: a kept place or tour is not drawn again until the window is opened the next time: home.js, tour.js.)
//             A mod for which this is too much, or that would only show its kept thing again, has its own clear() and isClear(); clear() -> false: it asks first, nothing is changed yet.
//             precious() -> true: the user made something here that is kept nowhere (pictures, a drawing): 🗑 and ↺ ask once more first and change nothing yet
//        ↺    🗑 and the first choices
//   M = {T(k, v), body, host, el, say(text, bad), layer (map: a Leaflet group, on the map only while the window is open),
//        canvas(options) (map: L.canvas, the mod's own drawing surface; the same one again after 🗑, Leaflet keeps every one it has seen), pick(text) -> Promise<[lat, lon] | null> (map; null = Escape, closed or another tool), lesson(), close(), isOpen(),
//        ready(promise) -> the promise: the window has its choices only after it (a list filled from the server); gone(fn): fn is called when the mod is made anew (listeners on the map, sound),
//        shared: {} that stays the same when the mod is made anew (a point chosen on the map that a choice needs);
//        drawn = true: something kept is drawn without a press (home.js, tour.js), so there is something for 🗑;  clock(tick(seconds), ms, onStop?) -> {start, stop, running}: runs only while the view is shown and the window open (stopped on closing),
//        keep (keep.js): {load(), save(part), update(fn(stored) -> obj), ok()}   /api/store/<id>/prefs; a page with ?test=1 keeps nothing}
//   "fapmap:mod-command" {id, cmd: "open" | "close" | a name of cmd, args} drives every tool (Franc, tests)
//   Switching a mod off (extensions.js) needs nothing in the mod: tool() closes its window, clocks and picking, calls gone(); its line goes
//        with it; precious() is asked before. A listener of the mod on window or document takes
//        {signal: M.host.signal}.
//   parts: btn, row, field, slider, choice, check, note, table, num(v, digits)
//   choicesOf(root, step?) -> {get() -> {number of the choice: value}, only those that differ from the first ones; set(choices, fresh): fresh = a window just made, only the given ones are written;
//        sync(more): what stands there now counts, with more also rows in which a button was pressed since}      otherwise only what the user changed counts, and what the mod moved at once because of it (a castle
//        and its height), not a slider that the mod moves by itself; when the user takes such a slider, step() is called with the place where it stood}
//   keeper(api, id, name = "prefs") -> a keep of its own (for what the mods of a collection share)
//   lessonHtml({title, parts, sources, words}) -> the text of a page for the teacher (pure, tested in node)

import { h, clear } from "/shell/dom.js";
import { placeRow, toSee, asksForThing } from "./places.js";
import { createKeep } from "/shared/keep.js";
import { real } from "/shared/modscope.js";

export { h, clear };
const LESSON = ["q", "do", "a", "teacher"];

// ------------------------------------------------------------------ parts of a window
export const num = (v, digits = 0) => v.toLocaleString("sl-SI", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const btn = (text, onclick, { on = false, primary = false, title = null, id = null, disabled = false } = {}) =>
  h("button", { type: "button", class: `mk-btn${on ? " on" : ""}${primary ? " primary" : ""}`, title, id, disabled, onclick }, text);
export const row = (...c) => h("div", { class: "mk-row" }, ...c);
export const note = (text, cls = "") => h("div", { class: `mk-note ${cls}` }, text);
export const field = (label, el) => h("label", { class: "mk-field" }, h("span", {}, label), el);
export function choice(options, value, onchange, label) {          // options [[value, text]]
  const el = h("select", { "aria-label": label, onchange: () => onchange(el.value) }, options.map(([v, text]) => h("option", { value: v }, text)));
  el.value = String(value);
  return el;
}
export function check(label, value, onchange) {
  const el = h("input", { type: "checkbox", onchange: () => onchange(el.checked) });
  el.checked = !!value;
  return Object.assign(h("label", { class: "mk-check" }, el, label), { input: el });
}
// A window drawn anew after something was saved: not while the user writes in a field of root or holds the mouse down there (the field would lose what is
// being typed, the button would be gone before the click); then as soon as that is over. draw() asks for it, draw.now() does it at once, draw.off() ends it
export function gently(root, paint) {
  let owed = false, down = false, over = false;
  const writing = () => { const a = document.activeElement; return root.contains(a) && a.matches("textarea, input:not([type=checkbox]):not([type=range]):not([type=file]):not([type=button])"); };
  const run = () => { if (owed && !down && !over && !writing()) { owed = false; paint(); } };
  const press = () => { down = true; }, free = () => { if (down) { down = false; setTimeout(run, 30); } }, left = () => setTimeout(run, 0);
  root.addEventListener("pointerdown", press); root.addEventListener("focusout", left);
  for (const k of ["pointerup", "pointercancel"]) window.addEventListener(k, free, true);
  return Object.assign(() => { owed = true; run(); }, { now: () => { owed = false; paint(); }, off() { over = true; for (const k of ["pointerup", "pointercancel"]) window.removeEventListener(k, free, true); } });
}
// rows [[cell, …]], pressed(i) makes the rows buttons (mouse and Enter)
export function table(head, rows, pressed = null) {
  return h("table", { class: "mk-table" }, head ? h("tr", {}, head.map((c) => h("th", {}, c))) : null, rows.map((r, i) =>
    h("tr", pressed ? { tabindex: 0, role: "button", onclick: () => pressed(i), onkeydown: (e) => { if (e.key === "Enter") pressed(i); } } : {}, r.map((c) => h("td", {}, c)))));
}
// a slider with its value written beside it; show(v) -> the text
export function slider({ label, min, max, step = 1, value, show = (v) => num(v), oninput = () => {}, onchange = () => {} }) {
  const out = h("output", {}), el = h("input", { type: "range", min, max, step, "aria-label": label });
  const set = (v) => { el.value = String(v); out.textContent = show(+el.value); };
  el.addEventListener("input", () => { out.textContent = show(+el.value); oninput(+el.value); });
  el.addEventListener("change", () => onchange(+el.value));
  set(value);
  return { el: h("label", { class: "mk-slider" }, h("span", {}, label, out), el), set, input: el, get value() { return +el.value; } };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function lessonHtml({ title, parts, sources = "", words }) {
  return `<!DOCTYPE html><html lang="sl"><meta charset="utf-8"><title>${esc(title)} – ${esc(words.lesson)}</title>
<style>@page{size:A4;margin:18mm}body{font:12pt/1.5 system-ui,sans-serif;max-width:170mm;margin:12mm auto;color:#111}h1{font-size:20pt}h2{font-size:13pt;margin:7mm 0 1mm}p{margin:0;white-space:pre-line}.line{border-bottom:1px solid #999;height:9mm}footer{margin-top:10mm;font-size:9pt;color:#444}</style>
<h1>${esc(title)}</h1>${parts.map(([name, text]) => `<h2>${esc(name)}</h2><p>${esc(text)}</p>`).join("")}
<h2>${esc(words.mine)}</h2>${'<div class="line"></div>'.repeat(5)}<footer>${esc(sources)} ${esc(words.made)}</footer></html>`;
}

export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ------------------------------------------------------------------ the choices of a window
const TYPED = ["date", "time", "month", "number", "text"], KINDS = ["range", "checkbox", ...TYPED];
export function choicesOf(root, step = () => {}) {
  const all = [];
  let mine = false;                                                  // the choices are being put back: not the user
  // the user takes a control: when the mod has moved it since, the place where it stood is a step of its own (↶ goes there, not to an older value)
  const hold = (c) => { if (!mine) c.stood = c.now(); };
  const moved = (c) => { if (!mine && c.stood !== undefined && c.stood !== c.value) { c.value = c.stood; step(); } c.stood = undefined; c.value = c.now(); };
  for (const el of root.querySelectorAll("select, input")) {
    const list = el.tagName === "SELECT", kind = list ? "list" : el.type;
    if (!list && (!KINDS.includes(kind) || (kind === "text" && el.dataset?.choice === undefined))) continue;
    const tick = kind === "checkbox", now = () => (tick ? el.checked : el.value), has = (v) => !list || [...el.options].some((o) => o.value === v);
    const c = { value: now(), first: now(), now, has, start: () => (has(c.first) ? c.first : el.options[0]?.value ?? c.first),        // (a list filled later has its first value only then)
      write(v) { if (!has(v)) return; if (tick) el.checked = v; else el.value = v; for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true })); } };
    for (const type of TYPED.includes(kind) ? ["change"] : ["input", "change"]) el.addEventListener(type, () => moved(c));      // half typed is not a choice yet
    for (const type of TYPED.includes(kind) ? ["focus"] : ["pointerdown", "keydown"]) el.addEventListener(type, () => hold(c));
    all.push(c);
  }
  // a row of buttons of which one is pressed
  const known = new Set(), rows = () => { for (const row of new Set([...root.querySelectorAll(".mk-btn.on")].map((b) => b.parentNode))) if (!known.has(row)) {
    const list = [...row.children].filter((b) => b.classList.contains("mk-btn")), on = (b) => b.classList.contains("on"), now = () => list.findIndex(on);
    if (list.length < 2 || list.filter(on).length !== 1) continue;
    const c = { value: now(), first: now(), now, has: () => true, start: () => c.first, write: (v) => list[v < 0 ? now() : v]?.click() };
    row.addEventListener("click", () => hold(c), true); row.addEventListener("click", () => moved(c));
    known.add(row); all.push(c);
  } };
  rows();
  // what the mod moves while it answers a change of the user belongs to the same step
  const stood = new WeakMap();
  for (const type of ["input", "change"]) {
    root.addEventListener?.(type, (e) => { if (!mine) stood.set(e, all.map((c) => c.now())); }, true);
    root.addEventListener?.(type, (e) => { stood.get(e)?.forEach((v, i) => { if (all[i].now() !== v) all[i].value = all[i].now(); }); });
  }
  return {
    sync(more = false) { if (more) rows(); for (const c of all) { c.value = c.now(); c.stood = undefined; } },
    get: () => Object.fromEntries(all.map((c, i) => [i, c.has(c.value) ? c.value : c.start(), c.start()]).filter(([, v, first]) => v !== first)),
    // twice: a choice may change another one; after it counts what was asked for, also where the mod allows less just now
    set(x, fresh = false) {
      const want = (c, i) => (i in x ? x[i] : c.start());
      mine = true;
      try { for (let k = 0; k < 2; k++) all.forEach((c, i) => { const v = want(c, i); if ((i in x || !fresh) && c.value !== v && c.now() !== v) c.write(v); }); } finally { mine = false; }
      all.forEach((c, i) => { c.value = want(c, i); c.stood = undefined; });
    },
  };
}

// ------------------------------------------------------------------ one tool
const sandbox = () => new URLSearchParams(location.search).get("test") === "1";

// a test page keeps its choices only as long as the page lives
const page = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
export const keeper = (api, id, name = "prefs") => createKeep({ api, id, key: name, ...(sandbox() ? { sandbox: true, local: page() } : {}) });

function lesson(T, W, id, title) {
  const parts = LESSON.map((k) => [W(`part_${k}`), T(`lesson.${k}`)]);
  const answer = h("div", { hidden: true }, h("p", {}, h("b", {}, `${parts[2][0]}: `), parts[2][1]));
  const show = btn(W("answer_show"), () => { answer.hidden = !answer.hidden; show.textContent = W(answer.hidden ? "answer_show" : "answer_hide"); });
  return h("details", { class: "mk-lesson" }, h("summary", {}, `🎓 ${W("lesson")}`),
    ...parts.slice(0, 2).map(([name, text]) => h("p", {}, h("b", {}, `${name}: `), text)), answer,
    row(show, btn(W("sheet"), () => saveFile(`${id}-ucna-ura.html`, lessonHtml({ title, parts, sources: T("sources"), words: { lesson: W("lesson"), mine: W("mine"), made: W("made") } }), "text/html"), { title: W("sheet_title") })));
}

function tool(place, { id, icon, key, make }) {
  const T = (k, v) => place.t(`${key}.${k}`, v), W = (k, v) => place.t(`modkit.${k}`, v), title = `${icon} ${T("title")}`;
  let inner = null, M = null, win = null, steps = null, picks = null, begun = false, touched = false, quiet = false, owed = null, asked = 0, reads = Promise.resolve();
  const msg = h("div", { class: "mk-msg", role: "status" }), keep = keeper(place.api, id);
  // (reads what is being written just now too: 🗑 makes the mod anew right after its last change)
  let writes = Promise.resolve();
  const wrote = (p) => { writes = Promise.allSettled([writes, p]); return p; };
  const own = {};                                                    // what stays the same when the mod is made anew
  const ready = (p) => { reads = Promise.allSettled([reads, p]); return p; };
  const kept = { ...keep, load: () => ready(writes.then(() => keep.load())), save: (part) => wrote(keep.save(part)), update: (fn) => wrote(keep.update(fn)) };
  // the kept choices are read and the mod has put them into its window
  const settled = () => reads.then(() => new Promise((ok) => { setTimeout(ok, 0); }));
  const put = (x, fresh) => { quiet = true; try { picks.set(x, fresh); } finally { quiet = false; } };
  // the choices of the window before 🗑; closed meanwhile: at the next opening
  const give = () => { if (!owed || !M?.isOpen()) return; const x = owed; owed = null; picks.sync(true); put(x, true); };
  const soon = () => { setTimeout(() => steps?.note(), 0); };           // when the mod has answered
  const used = () => { if (!M?.isOpen()) return; touched = true; soon(); };
  const build = () => {
    if (M) return;
    const body = h("div", { class: "mk-body" }), clocks = [], trash = [];
    let live = true, drawn = false;                                 // live false: made anew (🗑), nothing of this one counts any more
    if (!win) place.clicks?.(used);                                 // a mark on the map, a hill in 3D
    win ||= place.window({ id, title, onClose: () => M?.end() });
    const clock = (tick, ms, onStop = () => {}) => {
      let timer = 0, last = 0;
      const c = { get running() { return !!timer; },
        start() { if (timer || !live) return; last = performance.now(); timer = setInterval(() => { const now = performance.now(), dt = (now - last) / 1000; last = now; if (place.shown()) tick(Math.min(dt, 0.5)); }, ms); },
        stop() { if (!timer) return; clearInterval(timer); timer = 0; onStop(); } };
      clocks.push(c);
      return c;
    };
    const m = { T, body, shared: own, clock, host: place.host, el: win.el, keep: kept, ready, gone: (fn) => { trash.push(fn); }, lesson: () => lesson(T, W, id, title), get drawn() { return drawn; }, set drawn(v) { drawn = v; soon(); }, close: () => { if (live) win.close(); }, isOpen: () => live && win.isOpen(),
      say(text = "", bad = false) { if (!live) return; msg.textContent = text; msg.classList.toggle("bad", !!bad); },
      end() { m.stopPick?.(); clocks.forEach((c) => c.stop()); inner?.close?.(); m.layer?.remove(); },
      drop() {
        live = false; body.remove();
        for (const fn of trash) try { fn(); } catch (e) { console.error(id, e); }
        // a browser allows few 3D pictures at once: those of the old window go now, not when the garbage is collected
        for (const c of body.querySelectorAll("canvas[data-engine]")) c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      } };
    place.extend(m, id);
    const pick = m.pick;
    if (pick) m.pick = async (text, how) => { const p = live && !quiet ? await pick(text, how) : null; if (p && live) { touched = true; soon(); } return live ? p : null; };
    win.body.append(msg, body);
    // the app's own keys (M, L, R …) do not start while the user types here
    for (const type of ["keydown", "keyup"]) body.addEventListener(type, (e) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.key !== "Escape") e.stopPropagation(); });
    body.addEventListener("click", (e) => { if (!quiet && e.target.closest("button, canvas, tr[tabindex]") && !e.target.closest(".mk-lesson")) touched = true; }, true);
    body.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.target.closest(".mk-lesson")) touched = true; }, true);
    m.say();
    try { inner = make(m) || {}; } catch (e) { m.end(); m.drop(); win.drop(); win = steps = null; throw e; }
    M = m; picks = choicesOf(body, () => steps?.note());
    steps ||= place.host.steps?.({ get: () => picks.get(), first: {}, isClear: () => (inner?.isClear ? inner.isClear() : !touched && !M?.drawn), clear: wipe, set(x) { if (M) put(x); } });
  };
  async function wipe() {
    if (inner.precious?.() && Date.now() - asked > 8000) { asked = Date.now(); place.toast(W("precious")); return false; }      // (false: ↺ stops too)
    asked = 0;
    if (inner.clear) { if (inner.clear() === false) return false; }
    else {
      owed = picks.get();
      M.end(); M.drop(); M = inner = null;
      try { build(); } catch (e) { owed = null; failed(e); return; }
      M.wiped = true; M.layer?.addTo(place.host.map); inner.open?.({});
      await settled();
      give();
    }
    touched = false;
  }
  const failed = (e) => { console.error(id, e); place.toast(W("failed", { title: T("title") })); };
  const entry = { id, icon, title: T("title"), what: T("what"),
    open(args) {
      if (place.host.signal?.aborted) return null;
      try { build(); } catch (e) { failed(e); return null; }
      if (!M.isOpen()) { M.wiped = false; win.open(); M.layer?.addTo(place.host.map); inner.open?.(args || {}); settled().then(() => { if (!M) return; if (owed) give(); else if (!begun) picks.sync(true); begun = true; steps?.into(win.body); }); }
      return M;
    },
    close() { if (M?.isOpen()) M.close(); }, get isOpen() { return !!M?.isOpen(); }, get inner() { return inner; } };
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== id) return;
    if (d.cmd === "close") entry.close();
    else if (entry.open(d.cmd === "open" ? d.args : {}) && d.cmd !== "open" && inner.cmd?.[d.cmd]) { inner.cmd[d.cmd](d.args || {}); touched = true; picks.sync(); steps?.note(); }
  }, { signal: place.host.signal });
  place.button({ id, text: icon, label: `${entry.title}: ${entry.what}`, isOpen: () => entry.isOpen, onClick: () => (entry.isOpen ? entry.close() : entry.open()) });
  const { own: atEnd, scope } = place.host;
  if (scope) { scope.whole = true; scope.asks.push(() => (inner?.precious?.() ? title : "")); }
  atEnd?.(() => {                                                    // the mod is switched off
    if (M) { M.end(); M.drop(); }
    own.canvas?.remove?.();
    win?.drop();
    M = inner = win = steps = null;
    if (globalThis.__mk?.[id] === entry) delete globalThis.__mk[id];
  });
  if (sandbox()) (globalThis.__mk ||= {})[id] = entry;
  return entry;
}

// ------------------------------------------------------------------ the map
const mapWindow = (ctx, view) => ({ id, title, onClose }) => {
    const body = h("div", { class: "m-panel-body" });
    const el = h("section", { class: "m-panel mk-win", id: `m-panel-${id}`, hidden: true }, h("h3", {}, title, h("button", { type: "button", title: ctx.t("modkit.close_esc"), onclick: () => p.close() }, "×")), body);
    const p = { el, body, exclusive: true, isOpen: () => !el.hidden, close() { if (!el.hidden) { el.hidden = true; onClose(); } },
      open() { view.closeOthers(p); el.hidden = false; },
      drop() { el.remove(); view.panels.delete(id); } };
    view.panelHost.append(el);
    view.panels.set(id, p);
    return p;
  };
function mapPlace(ctx, all) {
  const { L, map, view } = ctx;
  const extend = (M, id) => {
    M.layer = L.featureGroup();
    let stop = null;
    M.stopPick = () => stop?.(null);
    M.canvas = (o) => (M.shared.canvas ||= L.canvas(o));
    M.isPicking = () => !!all.pick;                              // a layer of the mod lets the click through to the map then
    // a saved place of the user may be pressed instead of the map (places.js)
    M.pick = (text, { places = !asksForThing(id) } = {}) => new Promise((resolve) => {
      M.stopPick();
      all.pick?.cancel?.();                                   // another tool that is open beside this one still waited for its click
      if (view.toolActive()) view.panels.get("draw")?.cancel?.();
      M.say(text);
      view.setTool(true);
      const saved = places ? placeRow(ctx, (p) => { toSee(map, p); stop?.([p.lat, p.lon]); }) : null;
      const same = saved ? [...M.body.querySelectorAll("[data-saved-places]")].filter((x) => !x.hidden) : [];      // the row of the home (home.js): not two of them
      for (const x of same) x.hidden = true;
      if (saved) M.body.before(saved.el);
      const click = (e) => stop([e.latlng.lat, e.latlng.lng]);
      const key = (e) => { if (e.key === "Escape" && !e.cancelBubble && (view.myTurn?.() ?? true)) { e.stopPropagation(); stop(null); } };
      const mine = all.pick = { cancel: () => stop?.(null) };                              // one pick at a time on the map, whichever mod asked
      stop = (at) => {
        stop = null; saved?.end(); for (const x of same) x.hidden = false; map.off("click", click); window.removeEventListener("keydown", key, true); M.say();
        // cancelled or closed: at once, before another tool takes the map; after a click: when the map's own handlers of it are done
        const free = () => { if (all.pick === mine) { all.pick = null; view.setTool(false); } };
        if (at) setTimeout(free, 0); else free();
        resolve(at);
      };
      map.on("click", click);
      window.addEventListener("keydown", key, true);
    });
  };
  const clicks = (fn) => map.getContainer?.().addEventListener("click", (e) => { if (!e.target.closest?.(".leaflet-control") && !map.dragging?.moved?.()) fn(); }, { capture: true, signal: ctx.signal });
  return { host: ctx, clicks, shown: () => view.shown, t: ctx.t, api: ctx.api, toast: ctx.toast, window: mapWindow(ctx, view), extend, button: (b) => view.fab.add(b) };
}

// ------------------------------------------------------------------ Slovenija 3D
const terrainWindow = (host) => ({ id, title, onClose }) => {
    const body = h("div", {}), el = h("div", { class: "mk-panel", dataset: { win: id } },
      h("div", { class: "mk-head" }, h("b", {}, title), btn("✕", () => p.close(), { title: host.t("modkit.close") })), body);
    const p = { el, body, isOpen: () => el.isConnected, close() { if (el.isConnected) { el.remove(); onClose(); } }, drop() { el.remove(); },
      open() { window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: id })); host.view.el.append(el); } };
    return p;
  };
const terrainPlace = (host) => {
  return { host, clicks: (fn) => host.view.el.addEventListener("click", (e) => { if (e.target.tagName === "CANVAS") fn(); }, { capture: true, signal: host.signal }), shown: () => !document.hidden && !host.view.el.closest("[hidden]"), t: host.t, api: host.api, toast: host.toast, window: terrainWindow(host), extend() {}, button: (b) => host.addRailButton(b) };
};

// what the mods of a view share (one pick at a time) belongs to the view itself, not to the mod that came first
const shared = new WeakMap();
const at = (host, make) => {
  if (!document.querySelector("link[data-modkit]")) document.head.append(h("link", { rel: "stylesheet", href: "/shared/modkit.css", dataset: { modkit: "1" } }));
  const view = real(host.view);
  if (!shared.has(view)) shared.set(view, { pick: null });
  return make(host, shared.get(view));
};
export const mapTool = (ctx, def) => tool(at(ctx, mapPlace), def);
export const terrainTool = (host, def) => tool(at(host, terrainPlace), def);
