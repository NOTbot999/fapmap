// 🧩 Modi in Zemljevid and Slovenija 3D: the mods that are switched on and work in this view, each with its tool (user 28. 12. 2026, the confirmed sketch of the simple window:
// »Da, prava je«; Modi = switched on, 📦 Moji modi = on this computer, 🌐 Repozitorij = everything).
//   They stand in eight groups by what they are for (modgroups.js). ＋ Dodaj of a group opens 📦 Moji modi at the same group: what is switched off, or works only in the other
//   view, is there. A mod switched off here leaves the window; ↶ on top (all mods together, modhistory.js) brings it back.
//   ▼ opens a row downwards (modrow.js, modopen.js): the slider of a layer, the tool itself for the mods of IN_ROW (modparts.js), the button Odpri for the others; the description,
//   pictures, how to use it, opinions; its own ↶ ↷ (steps.js), ↻, 🗑.
//   × closes the window and the tools in its rows, _ leaves only the bar and the tools go on.
//   A collection is only a list of mods (mod.json "collection": {"members": [ids]}, or a collection of the library): it has no row, no window and no button, it is found in
//   🌐 Repozitorij. Its tick there runs its mods, and each of them stands in its own group and has its tool in its own place, as with its own tick.
//   A mod's tool stands where such tools stand already (▤ Sloji, 🧭 Navigacija, ⛰ 3D teren …), marked 🧩 MOD (modplaces.js, docks.js).
//   The row of a mod that runs through a collection says so (user 27. 12.: »Zakaj se ne prikazejo vklopljeni ko vklopim zbirko?«). A click on its switch opens a line there:
//   switch the collection off, or keep the mod also without it. The same line comes when the mod's own tick is taken away and a collection still runs it.
//   A mod without its tick runs for its window only (hushed, "guest" on the server) until the app ends or the tick is used.
//
// Contract:
//   createCollections({viewId: "map" | "3d", host, fab, docks(), bus, api, t, state, toast(text), openMenu("layers" | "poi")}) -> {
//     toggle()          the window Modi (the button 🧩 of the column)
//     hushed(mod)       true: it has no line or fold in the app's windows: a game (only here, with the button Odpri), or the mod runs only for its window
//     await reveal(id)  where its fold or line stands in this view (docks.js), in sight and marked -> false: it has none here
//     open(id)          the tool of a mod in this view -> false: nothing to open here
//     row(id)           the window Modi with the row of this mod open -> true;  false: it is switched off, or works only in the other view
//     toRow(mod)        the same for a mod whose tool works in its row (docks.js: a click on its old line) -> false: it does not
//     picking(on)       a tool waits for a click on the map: on a phone the window makes room
//     show(id)          the window of a mod: it starts it, or goes to the other view, when needed;  a collection: its page in 🌐 Repozitorij
//     ready }           resolves when the list of mods was read the first time

//   showIn("map" | "3d", id, how = "show")   the same from outside, as soon as that view is there (web/library/sets.js); "row": the row of the mod, open (web/library/view.js)

import { h, clear } from "../shell/dom.js";
import { openWindows } from "../shell/windows.js";
import { extensionNow, loadExtensions, syncMods } from "./extensions.js";
import { addMods, openMod } from "./modlink.js";
import { isOn, isSet, membersOf, placesOf, viaOf as setsThatRun, viewsOf } from "./modsets.js";
import { hasWindow, pointAt } from "./modplaces.js";
import { follow, howRemoved, loseWork, switchMod, takeAway } from "./modswitch.js";
import { kindOf } from "./modframe.js";
import { modRow } from "./modrow.js";
import { GROUPS, byGroup } from "./modgroups.js";
import { openContent, showParts } from "./modopen.js";
import { IN_ROW, onPart, playerOf } from "./modparts.js";
import { back, can, forward, onHistory, record, stepsOf } from "./modhistory.js";
import { onPacks, packsNow, readPacks, terrainNote } from "./terrainpacks.js";
import { isPhone } from "../shell/phone.js";

const HOOK = { map: "map", "3d": "terrain3d" }, OTHER = { map: "3d", "3d": "map" };
const views = new Map();                       // "map" | "3d" -> what createCollections gave: one view opens a mod of the other

export async function showIn(view, id, how = "show") {
  for (const until = Date.now() + 20000; !views.has(view) && Date.now() < until;) await new Promise((r) => setTimeout(r, 200));
  const v = views.get(view);
  await v?.ready;
  return !!v && v[how](id);
}

export function createCollections({ viewId, host, fab, docks, bus, api, t, state, toast, openMenu }) {
  const other = OTHER[viewId];
  let before = null;                                                    // {off} while the mods from before »only ten stay on« can be switched back (app/workshop/ten.py)
  let rows = new Map(), again = 0, win = null, busy = 0, notYet = "modi.loading";      // notYet: why there is no whole list yet, "" when there is
  const all = () => [...rows.values()];
  const byName = (a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), "sl", { sensitivity: "base" });
  const iconOf = (r) => r.icon || "🧩";
  // asked of the page's own list: it knows a mod before the mod puts its tool anywhere
  const hushed = (mod) => { const e = extensionNow(mod); return !!e && (e.kind === "game" || (e.ticked === false && !!e.guest && !(e.via || []).length)); };
  const runs = (r) => !!r && (r.enabled !== false || !!r.guest || (r.via || []).length > 0);

  // the running mods are known at once (before they put their tools anywhere), the whole list a little later
  const early = loadExtensions().then((exts) => { if (!again) rows = new Map(exts.map((e) => [e.id, { ...e, hooks: Object.keys(e.hooks || {}), enabled: e.ticked }])); });

  let newest = null;
  const refresh = () => (newest = reread());                             // done when the newest reading is done -> true: the list is new
  async function reread() {
    const no = ++again;
    if (notYet) { notYet = "modi.loading"; paint(); }                     // asked again after an error
    let r;
    try { r = await api.get("/api/workshop/mods?local=1"); } catch (e) { console.error("collections", e); if (no !== again) return newest; if (notYet) { notYet = "modi.no_list"; paint(); } return false; }
    if (no !== again) return newest;                                   // a newer one is under way
    notYet = "";
    before = r.before || null;
    if (say.textContent === t("modi.no_list")) say.textContent = "";      // it came after all
    rows = new Map([...(r.preinstalled || []), ...r.items, ...(r.extensions || [])].map((x) => [x.id, x]));
    for (const id of [...cards.keys()]) if (!rows.has(id)) { shut(id); cards.get(id).remove(); cards.delete(id); }
    docks().recheck();
    lines();
    paint();
    lit();
    return true;
  }
  const ready = early.then(refresh);
  let soon = null;
  for (const ev of ["workshop:installed", "workshop:autoupdated"]) bus.on(ev, () => { clearTimeout(soon); soon = setTimeout(refresh, 60); });

  // a mod that another one replaces (»Teren in voda« has the tools of Gladina, Kaplja …) but that is switched on itself: a line for its own tool
  const tools = () => (viewId === "3d" ? globalThis.fapmap3dTools?.tools : null);
  const own = new Map();                                                // mod id -> its button (docks.js: a stand-in, the mod's real one takes its place)
  function lines() {
    for (const r of all()) {
      const on = viewId === "3d" && isOn(all(), r) && r.replaced_by && r.hooks?.includes("terrain3d");
      if (on) {
        if (!own.has(r.id)) own.set(r.id, { id: r.id, mod: r.id, standIn: true, tab: r.place?.["3d"], text: iconOf(r), label: r.name, onClick: () => useTool(r) });
        docks().entry(own.get(r.id));                                   // nothing happens where the mod has its own line
      } else if (own.has(r.id)) { docks().leave(r.id, own.get(r.id)); own.delete(r.id); }
      if (!runs(r) && !tools()?.has(r.id)) single.get(r.id)?.close();      // »Teren in voda« has the tools of mods that do not run
    }
  }
  const single = new Map();
  function oneTool(r) {
    if (!single.has(r.id)) single.set(r.id, toolWindow(r));
    single.get(r.id).toggle();
  }
  // a tool that keeps its own window (the editor of »Teren in voda«) opens that one
  function useTool(r) {
    const tool = tools()?.get(r.id);
    if (!tool || tool.mount) oneTool(r); else (tool.toggle || tool.open)();
  }

  // ------------------------------------------------------------------ opening
  function open(id) {
    const r = rows.get(id);
    if (toRow(id)) return true;
    if (docks().open(id)) return true;
    const tool = r && tools()?.get(id);
    if (tool?.mount) { if (!single.get(id)?.isOpen()) oneTool(r); return true; }
    if (tool?.open) { tool.open(); return true; }
    return false;
  }
  // the other view is loaded and opens it as soon as its mods are there
  let going = "";
  function goTo(view, id, how = "open") {
    if (going === id) return;                                           // a double click
    going = id;
    const done = () => { if (going === id) going = ""; };
    bus.emit("view:open", { view });
    const until = Date.now() + 20000;
    const look = async () => {
      const there = views.get(view);
      await there?.ready;
      if (await there?.[how](id)) { done(); return; }
      if (Date.now() < until) { setTimeout(look, 250); return; }
      done();
      if (!there?.open(id)) toast(t("modi.not_there", { name: rows.get(id)?.name || id }));
    };
    look();
  }

  const tell = (text) => { if (win) say.textContent = text; else toast(text); };

  // without its tick: it runs for its window only
  async function runNow(r) {
    try {
      const sure = await loseWork([r.id, ...membersOf(r)].map((id) => ({ id, enabled: true })));      // it may take the place of another one
      if (!sure) return false;
      const rec = await api.post(`/api/workshop/run/${encodeURIComponent(r.id)}`, {});
      const done = await follow([{ id: r.id, version: rec.version, enabled: true, type: "extension" }], sure);
      await refresh();
      const bad = done.on.find((x) => x.error);
      if (bad) tell(t("modi.failed", { name: rows.get(bad.id)?.name || bad.id, error: bad.error }));
      else if (!rec.loaded) tell(t("modi.restart"));
      return bad?.id !== r.id && rec.loaded;                            // one mod of a collection that fails does not stop the others
    } catch (e) { tell(String(e?.message || e)); return false; }
  }

  // what a click on a mod or a collection opens -> false: nothing (it is said why)
  async function show(id) {
    const done = openWindows()?.asked(viewId), ok = await showIt(id);
    if (ok) done?.();
    return ok;
  }
  async function showIt(id) {
    const r = rows.get(id), adds = r?.adds || [], about = () => { openMod(bus, { id, name: r?.name || id }); return true; };
    if (!r) return about();
    if (isSet(r)) return about();
    const asked = { id, done: false }, here = () => open(id) || (bus.emit("mod:open", asked), asked.done);      // a mod of both views (Franc) answers itself
    if (here()) return true;                                            // also a tool that »Teren in voda« has for it
    if (!runs(r)) {
      if (!hasWindow(r) && !adds.includes("view")) return about();      // no window of its own: what it is
      if (!(await runNow(r))) return false;
      if (here()) return true;
    }
    if (kindOf(r) === "game" && r.hooks?.includes(HOOK[viewId])) { goTo(viewId, id); return true; }      // it is on, its hook comes in a moment: opened as soon as it is there
    const view = extensionNow(id)?.views?.[0]?.id;
    if (view) bus.emit("view:open", { view });
    else if (hasWindow(r) && r.hooks.includes(HOOK[other])) goTo(other, id);
    else if (adds.includes("layer")) openMenu("layers");
    else if (adds.includes("markers")) openMenu("poi");
    else return about();
    return true;
  }

  // ------------------------------------------------------------------ windows
  const closeButton = (close) => h("button", { type: "button", class: "ui-x", title: t("modi.close"), "aria-label": t("modi.close"), onclick: close }, "×");
  function frame(id, title, close, ...body) {
    const el = h("section", { class: "ui-panel modi-win", id: `modi-${viewId}-${id}`, role: "dialog", "aria-label": title }, h("div", { class: "ui-panel-head" }, h("b", {}, title), closeButton(close)), h("div", { class: "ui-panel-body" }, ...body));
    el.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.target.closest?.(".mrow-tool, .mrow-acts")) { e.stopPropagation(); close(); } });      // in a tool Esc is of the tool
    host.append(el);
    return el;
  }
  function leave(el, back) {                                            // the focus goes back to the button that opened it
    const inside = el.contains(document.activeElement);
    el.remove();
    if (inside) back?.focus?.({ preventScroll: true });
  }
  // where the focus goes when a new window closes: a card of 🧩 Modi goes with that window, so to its button
  const opener = () => (win?.el.contains(document.activeElement) ? win.back : document.activeElement);
  // Esc closes a window that was just opened, also before anything in it was clicked
  function focusOn(el) {
    el.tabIndex = -1;
    el.style.outline = "none";
    el.focus({ preventScroll: true });
  }
  function lit() {
    fab.setOn("mods", !!win);
  }

  // the tool of a mod that has no line of its own here (oneTool)
  function toolWindow(r) {
    let el = null, back = null, seen = null;
    const holder = h("div", { class: "modi-tool" });
    const w = { isOpen: () => !!el, toggle: () => (el ? w.close() : w.open()),
      open() {
        window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: `mod-${r.id}` }));
        tools()?.get("urejevalnik-3d")?.close?.();                      // »Teren in voda« has the same tools in its own window
        back = opener();
        el = frame(`mod-${r.id}`, `${iconOf(r)} ${r.name}`, w.close, holder);
        tools().get(r.id).mount(holder);
        // taken by another window of the same tool, or closed by itself (Esc)
        seen = new MutationObserver(() => { if (!holder.firstElementChild) w.close(); });
        seen.observe(holder, { childList: true });
      },
      close() { if (!el) return; const was = el; el = null; seen.disconnect(); if (holder.firstElementChild) tools()?.get(r.id)?.unmount?.(); clear(holder); leave(was, back); } };
    return w;
  }

  // ------------------------------------------------------------------ 🧩 Modi
  const say = h("p", { class: "modi-say", role: "status" }), top = h("div", { class: "modi-top" }), listed = h("div", { class: "modi-rows", dataset: { flowCol: "300" } });
  const common = h("div", { class: "modi-common" });
  let ask = "";                                                         // the mod whose row says that a collection runs it
  const cards = new Map();                                              // id -> its row (modrow.js), kept while the mod is here
  const outs = new Set();                                               // the tools that were made big: they stay in their own window when their row is made again
  const opened = new Set(), contents = new Map();                       // the open rows; id -> {key, close()} of modopen.js, only while the window is there
  // the switch of a mod: in its row, or only a value when there is no row on the screen
  const boxOf = (id) => cards.get(id)?.sw || { checked: isOn(all(), rows.get(id) || { id }), disabled: false };

  const viaOf = (r) => setsThatRun(all(), r);
  const nameOf = (id) => rows.get(id)?.name || id;
  const viaText = (via) => t(via.length > 1 ? "modi.via_more" : "modi.via", { list: via.map(nameOf).join(", ") });
  // the answer to a click on a mod that runs with a collection
  function heldLine(r) {
    const via = viaOf(r), go = (text, fn, hint) => h("button", { type: "button", class: "modi-act", title: hint, onclick: (e) => { for (const b of e.currentTarget.parentElement.querySelectorAll("button")) b.disabled = true; fn(); } }, text);
    const flip = (x, on) => { const b = boxOf(x.id); question(null); b.checked = on; tick(x, b).then((ok) => { if ([cards.get(x.id)?.sw, win?.el, document.body].includes(document.activeElement)) focusRow(r.id); if (ok) stillRuns(r.id); }); };      // the focus stays with this mod
    return h("div", { class: "modi-held", role: "status" }, h("p", {}, t(via.length > 1 ? "modi.held_more" : "modi.held", { list: via.map(nameOf).join(", ") })),
      ...via.map((id) => rows.get(id)).filter(Boolean).map((s) => go(t("modi.held_off", { name: s.name || s.id }), () => flip(s, false), t("modi.held_off_hint"))),
      r.enabled === false ? go(t("modi.held_keep"), () => flip(r, true), t("modi.held_keep_hint")) : null,
      go(t("modi.held_leave"), () => { setTimeout(() => { question(null); focusRow(r.id); }, 300); }));      // the second click of a double click must not land on the next card
  }
  const swOf = (id) => { const s = cards.get(id)?.sw; return win && s?.isConnected ? s : null; };
  const focusRow = (id) => (swOf(id) || win?.el)?.focus({ preventScroll: true });
  function picked(r, box) {
    if (r.enabled === false && viaOf(r).length) { box.checked = true; question(r); return; }       // a double click must not close it again
    question(null);
    const off = !box.checked;
    tick(r, box).then((ok) => { if (ok && off && !ask) stillRuns(r.id); });
  }
  // switched off, but a collection runs it on: said at once, or the click would look as if it did nothing
  function stillRuns(id) {
    const r = rows.get(id);
    if (r && r.enabled === false && viaOf(r).length) question(r);
  }
  // the line at once and in sight, also while another mod is being switched (paint waits then)
  function question(r) {
    ask = r?.id || "";
    if (!win) return;
    for (const [id, c] of cards) if (id !== ask) c.ask();
    if (!r) return;
    const line = heldLine(r);
    cards.get(r.id)?.ask(line);
    line.scrollIntoView({ block: "nearest" });
  }

  const waiting = new Set();                                            // the mods being switched: their ticks wait until the list is new (a second click would be about the old one)
  async function tick(r, box, again = false) {                          // -> true: the list is new;  again: ↶ ↷ does it, nothing new is written down
    waiting.add(r.id);
    box.disabled = true;
    busy++;
    say.textContent = "";
    let kept = false, gone = "";
    // the server has it: what no longer runs leaves the list at once, before the page has let go of it and the new list is read (seconds in Slovenija 3D)
    const saved = (rec) => {
      kept = true;
      for (const m of [{ id: r.id, enabled: box.checked }, ...(rec.members_switched || [])]) if (rows.has(m.id)) rows.set(m.id, { ...rows.get(m.id), enabled: m.enabled });
      // its mods run through it from now on (or no longer): shown at once, or a click in these seconds would be about the old state
      if (r.type === "extension" && isSet(r)) for (const id of membersOf(r)) if (rows.has(id)) { const m = rows.get(id), rest = (m.via || []).filter((x) => x !== r.id); rows.set(id, { ...m, via: box.checked ? [...rest, r.id] : rest }); }
      if (box.checked === isOn(all(), rows.get(r.id) || r)) say.textContent = gone = t(box.checked ? "modi.now_on" : "modi.now_off", { name: nameOf(r.id) });
      paint(true);
      if (win && document.activeElement === document.body) win.el.focus({ preventScroll: true });
    };
    const told = (text) => { say.textContent = [gone, text].filter(Boolean).join(" "); };
    try {
      const done = await switchMod(api, r, box.checked, { rows: all(), saved });
      if (!done) box.checked = !box.checked;                           // the person kept the unsaved work
      else {
        const bad = done.done.on.find((x) => x.error), on = box.checked;
        if (!again) record({ id: r.id, text: `${nameOf(r.id)}: ${t(on ? "modi.did_on" : "modi.did_off")}`, undo: () => turn(r.id, !on), redo: () => turn(r.id, on) });
        if (on && !again && IN_ROW.has(r.id)) showParts({ api, state }, r.id).catch((e) => console.error("modopen", e));
        if (bad) told(t("modi.failed", { name: rows.get(bad.id)?.name || bad.id, error: bad.error }));
        else if (done.rec.safe) told(box.checked ? t("modi.safe") : "");
        else if (done.rec.restart) told(t("modi.restart"));
        else if (done.done.off.some((x) => !x.clean) || done.done.kept.length) told(t(on ? "modi.reload_again" : "modi.reload"));
      }
    } catch (e) {
      if (!kept) box.checked = !box.checked;
      told(String(e?.message || e));
    } finally { busy--; }
    const ok = await Promise.race([refresh(), new Promise((done) => setTimeout(done, 8000))]).catch(() => false);      // no answer: the ticks are not locked for good
    waiting.delete(r.id);
    if (!ok) {                                                          // the switch itself is known (box), only the new list is not
      if (rows.has(r.id)) rows.set(r.id, { ...rows.get(r.id), enabled: box.checked });
      say.textContent ||= t("modi.no_list");
      paint();
    }
    box.disabled = false;
    if (cards.has(r.id)) cards.get(r.id).sw.disabled = false;
    paint();
    if (win && [document.body, win.el].includes(document.activeElement)) (swOf(r.id) || win.el).focus({ preventScroll: true });      // a disabled box loses the focus
    return !!ok;
  }
  // ↶ ↷ of a switch -> false: it did not happen
  async function turn(id, on) {
    while (waiting.has(id)) await new Promise((next) => setTimeout(next, 60));      // still being switched (the new list takes seconds): the click is not lost
    const r = rows.get(id), b = boxOf(id);
    if (!r) return null;
    b.checked = on;
    await tick(r, b, true);
    return (rows.get(id)?.enabled !== false) === on;
  }

  // ------------------------------------------------------------------ a row and what it opens
  function acts(r) {
    const gone = howRemoved(r), off = waiting.has(r.id), out = [], open = opened.has(r.id);
    if (kindOf(r) === "game") out.push({ id: "open", icon: "▶", text: t("modi.act.open"), hint: t("modi.act.open"), off, run: () => (toRow(r.id) ? null : openCard(r.id)) });      // a game stands nowhere else
    if (!open) return out;                                              // a closed row is only its name, kind and switch
    const p = playerOf(r.id), s = stepsOf(r.id);
    if (p) {
      const st = p.state();
      if (p.prev) out.push({ id: "prev", icon: "⏮", hint: t("modi.act.prev"), run: () => p.prev() });
      out.push({ id: "play", icon: st.playing ? "⏸" : "▶", hint: t(st.playing ? "modi.act.pause" : "modi.act.play"), on: st.playing, run: () => (p.state().playing ? p.pause() : p.play()) });
      if (p.next) out.push({ id: "next", icon: "⏭", hint: t("modi.act.next"), run: () => p.next() });
      if (p.speeds?.length) out.push({ id: "speed", icon: "⏩", text: `×${st.speed}`, hint: t("modi.act.speed"), run: () => p.setSpeed(p.speeds[(p.speeds.indexOf(p.state().speed) + 1) % p.speeds.length]) });
    }
    if (s?.used) for (const k of ["undo", "redo"]) out.push({ id: k, icon: k === "undo" ? "↶" : "↷", hint: t(`modi.act.${k}`), off: !s.hasOwn && !s.can()[k], end: true, run: () => s[k]() });      // (strokes on the map do not tell: then the button is always there)
    if (extensionNow(r.id)) out.push({ id: "again", icon: "↻", hint: t("modi.act.again"), off, end: true, run: (b) => restart(r, b) });
    if (gone) out.push({ id: "remove", icon: "🗑", hint: t("modi.act.remove"), danger: true, off, end: true, run: (b) => takeOff(rows.get(r.id) || r, gone, b) });
    return out;
  }
  function props(r) {
    const via = r.enabled !== false ? [] : viaOf(r);
    return { row: r, on: isOn(all(), r), open: opened.has(r.id), title: r.name || r.id, via: via.length ? viaText(via) : "", note: (r.terrain && terrainNote(packsNow(), r.id, t)) || "", error: r.error ? String(r.error).slice(0, 120) : "", busy: opening === r.id,
      toggle: () => flipOpen(r.id), flip: (b) => { b.checked = !b.checked; picked(rows.get(r.id) || r, b); }, acts: acts(r) };
  }
  function rowOf(r) {
    if (!cards.has(r.id)) cards.set(r.id, modRow(r.id));
    const el = cards.get(r.id), p = props(r);
    if (waiting.has(r.id)) el.sw.disabled = true;
    el.paint(p);
    const c = contents.get(r.id), key = p.open ? JSON.stringify([p.on, r.version, p.via]) : "";
    if (c && c.key !== key) shut(r.id);
    if (p.open && !contents.has(r.id)) {
      const made = openContent(r, { view: viewId, away: other, on: p.on, api, state, bus, t, tool: IN_ROW.has(r.id) && p.on ? docks().rowTool?.(r.id) || lateTool(r.id) : null,
        out: { has: () => outs.has(r.id), set: (v) => { if (v) outs.add(r.id); else outs.delete(r.id); } }, places: p.on ? placesFor(r) : [], turnOn: () => p.flip(el.sw), openOld: () => openCard(r.id), shrink: () => { flipOpen(r.id); focusRow(r.id); el.scrollIntoView({ block: "nearest" }); } });
      contents.set(r.id, { ...made, key });
      el.body.append(made.el);
      el.body.hidden = false;
    }
    return el;
  }
  // the mod is on, its hook puts the line in a moment later: asked each time
  const lateTool = (id) => { const now = () => docks().rowTool?.(id); return { get el() { return now()?.el || null; }, isOpen: () => !!now()?.isOpen(), open: (at) => !!now()?.open(at), big: () => now()?.big(), close: () => now()?.close() }; };
  function shut(id) {
    const c = contents.get(id), el = cards.get(id);
    contents.delete(id);
    c?.close();
    if (el) { clear(el.body); el.body.hidden = true; }
  }
  function flipOpen(id) {
    if (!opened.delete(id)) opened.add(id);
    paint();
  }
  // the window with this row open and in sight
  function row(id) {
    const r = rows.get(id);
    if (!r || isSet(r) || !isOn(all(), r) || !viewsOf(r).includes(viewId)) return false;
    if (!win) toggle();
    opened.add(id);
    paint(true);
    const el = cards.get(id);
    requestAnimationFrame(() => el?.scrollIntoView({ block: "start" }));
    openWindows()?.sync?.();
    return !!el?.isConnected;
  }
  function toRow(id) {
    if (!IN_ROW.has(id) || !row(id)) return false;
    contents.get(id)?.reopen?.();                                       // closed with its own ×
    return true;
  }
  const picking = (on) => { if (on) for (const c of contents.values()) c.leaveFull?.(); win?.el.classList.toggle("modi-picking", on && isPhone()); };

  // where it stands, each a click that goes there
  const MENU = { layers: "layers", poi: "poi" };
  function placesFor(r) {
    return placesOf(r, t).filter((p) => p.at !== "modi").map((p) => {
      // it runs, but has put no line or fold there: it works on the map itself, so no window is named
      if (p.view && p.at !== "column" && p.at && extensionNow(r.id) && views.get(p.view)?.stood(r.id) === false) return { at: p.view, text: t(`modi.view.${p.view}`) };
      const go = p.view && p.view !== viewId ? () => { goTo(p.view, r.id, "reveal"); return true; }
        : p.view ? async () => (await reveal(r.id)) || show(r.id)
          : MENU[p.at] ? () => { openMenu(MENU[p.at]); return true; }
            : p.at === "view" ? () => show(r.id) : null;                  // a look, or it works in the background: nowhere to go
      return { at: p.at, text: p.text, hint: t("modi.go"), go: go && (() => leaveFor(go)) };
    });
  }
  // the place it is shown in takes this window's place
  async function leaveFor(go) {
    const mine = win;
    say.textContent = "";
    if ((await go()) && win && win === mine) toggle();
  }
  async function reveal(id) {
    const at = await docks().reveal(id);
    if (!at?.menu) return !!at;
    openMenu(at.menu);
    for (const until = Date.now() + 3000; Date.now() < until;) {        // the menu reads its lists first
      const line = host.querySelector(`[data-mod-entry="${CSS.escape(at.id)}"]`);
      if (line) { pointAt(line); break; }
      await new Promise((done) => setTimeout(done, 100));
    }
    return true;
  }

  // ↻ and 🗑: the rows wait as with the switch; what the person has saved in the mod stays
  async function doing(r, b, work) {
    if (waiting.has(r.id)) return;
    waiting.add(r.id);
    b.disabled = true;
    if (cards.has(r.id)) cards.get(r.id).sw.disabled = true;
    say.textContent = "";
    try { say.textContent = await work(); } catch (e) { say.textContent = String(e?.message || e); }
    await Promise.race([refresh(), new Promise((done) => setTimeout(done, 8000))]).catch(() => {});
    waiting.delete(r.id);
    shut(r.id);                                                         // its tool is a new one
    if (cards.has(r.id)) cards.get(r.id).sw.disabled = false;
    paint();
    if (win && [document.body, win.el].includes(document.activeElement)) (swOf(r.id) && cards.get(r.id).act(b.dataset.act) || swOf(r.id) || win.el).focus({ preventScroll: true });
  }
  const restart = (r, b) => doing(r, b, async () => {
    const sure = await loseWork([{ id: r.id, enabled: false }]);
    if (!sure) return "";
    const done = await syncMods({ asked: sure, again: [r.id] }), bad = done.on.find((x) => x.id === r.id && x.error), name = nameOf(r.id);
    if (bad || !done.on.some((x) => x.id === r.id)) return t("modi.failed", { name, error: bad?.error || "?" });
    return [t("modi.again_done", { name }), done.off.some((x) => !x.clean) ? t("modi.reload_again") : ""].filter(Boolean).join(" ");
  });
  function takeOff(r, how, b) {
    if (r.terrain) { openMod(bus, { id: r.id, name: r.name || r.id }); return; }       // with its big files: 📦 Moji modi says how much goes
    if (!window.confirm(t(how === "shelf" ? "modi.remove_shelf" : "modi.remove_sure", { name: r.name || r.id }))) return;
    doing(r, b, async () => {
      const name = nameOf(r.id), x = await takeAway(api, state, r, { rows: all(), how });
      if (!x) return "";
      if (how === "shelf") rows.set(r.id, { ...r, enabled: false }); else rows.delete(r.id);
      paint();
      return [t(how === "shelf" ? "modi.removed_shelf" : "modi.removed", { name }), x.done.off.some((y) => !y.clean) || x.done.kept.length ? t("modi.reload") : ""].filter(Boolean).join(" ");
    });
  }

  let opening = "";                                                     // the row whose mod is starting its own window: a second click waits
  async function openCard(id) {
    if (opening) return;
    opening = id;
    paint();
    say.textContent = "";
    const mine = win;
    try { if ((await show(id)) && win && win === mine) toggle(); }       // it opened: its window takes this one's place
    finally { opening = ""; paint(); }
  }

  function paintCommon() {
    const c = can();
    common.hidden = !c.undo && !c.redo;
    const b = (id, icon, ok, run) => h("button", { type: "button", class: "mrow-act i", title: t(`modi.all_${id}`), "aria-label": t(`modi.all_${id}`), dataset: { all: id }, disabled: !ok || null, onclick: async () => { const e = await run(); if (e) say.textContent = t(`modi.all_${id}_done`, { what: e.text }); common.querySelector(`[data-all="${id}"]:enabled`)?.focus({ preventScroll: true }); } }, icon);
    clear(common).append(b("undo", "↶", c.undo, back), b("redo", "↷", c.redo, forward), h("span", {}, c.last ? t("modi.last", { what: c.last }) : ""));
  }
  onHistory(() => { if (win) { paintCommon(); paint(); } });
  onPacks(() => { if (win) paint(); });
  onPart((id) => { if (win && cards.get(id)?.isConnected && rows.has(id)) rowOf(rows.get(id)); });

  // after the update that left only ten mods on: what happened, and the old list with one click
  let bringing = false;
  function oldList() {
    return h("div", { class: "modi-before", role: "note" }, h("p", {}, t("modi.before", { n: before.off })),
      h("button", { type: "button", class: "mrow-act", title: t("modi.before_hint"), dataset: { before: "1" }, disabled: bringing || null, onclick: bringBack }, `↶ ${t(bringing ? "modi.before_busy" : "modi.before_back")}`));
  }
  async function bringBack() {
    bringing = true;
    busy++;
    say.textContent = "";
    paint(true);
    let text = "";
    try {
      const r = await api.post("/api/workshop/before", {}), done = await follow(r.switched);
      text = [t("modi.before_done"), r.restart ? t("modi.restart") : done.off.some((x) => !x.clean) || done.kept.length ? t("modi.reload") : ""].filter(Boolean).join(" ");
    } catch (e) { text = String(e?.message || e); } finally { busy--; bringing = false; }
    await refresh();
    say.textContent = text;
    if (win && document.activeElement === document.body) win.el.focus({ preventScroll: true });
  }

  const heads = new Map();
  function headOf(g, n) {
    if (!heads.has(g.id)) {
      const name = t(`modi.groups.${g.id}`), hint = t("modi.add_hint", { name });
      heads.set(g.id, h("header", { class: "modi-head", dataset: { group: g.id } }, h("h4", {}, `${g.icon} ${name}`),
        h("button", { type: "button", class: "modi-add", title: hint, "aria-label": hint, dataset: { addTo: g.id }, onclick: () => addMods(bus, g.id) }, t("modi.add"))));
    }
    heads.get(g.id).classList.toggle("none", !n);
    return heads.get(g.id);
  }

  function paint(force = false) {
    if (!win || (busy && !force)) return;
    const y = win.body.scrollTop, mine = all().filter((r) => !isSet(r) && isOn(all(), r) && viewsOf(r).includes(viewId)).sort(byName);
    clear(top);
    if (!notYet) win.el.querySelector(".ui-panel-head b").textContent = `🧩 ${t("modi.title")} (${mine.length})`;
    if (notYet) { common.hidden = true; top.append(h("p", { class: "modi-note", role: "status" }, t(notYet))); return; }
    paintCommon();
    if (before) top.append(oldList());
    const groups = byGroup(mine), want = GROUPS.flatMap((g) => [headOf(g, groups.get(g.id).length), ...groups.get(g.id).map(rowOf)]);
    // only what has to move moves: a tool in an open row is not disturbed. A row that goes closes its tool
    const keep = new Set(want), focus = document.activeElement;
    for (const el of [...listed.children]) if (!keep.has(el)) { if (el.dataset.card) shut(el.dataset.card); el.remove(); }
    const still = (el) => el?.classList.contains("open") && el.isConnected;
    want.forEach((el, i) => {
      while (still(el) && listed.children[i] && listed.children[i] !== el && !still(listed.children[i])) listed.children[i].remove();      // an open row stays, the others go around it
      if (listed.children[i] !== el) listed.insertBefore(el, listed.children[i] || null);
    });
    win.body.scrollTop = y;
    if (focus && focus !== document.activeElement && win.el.contains(focus)) focus.focus({ preventScroll: true });
  }

  function toggle() {
    if (win) {
      for (const id of [...contents.keys()]) shut(id);                  // with the tools in them
      leave(win.el, win.back);
      win = null;
      lit();
      return;
    }
    const back_ = document.activeElement;
    const el = frame("okno", `🧩 ${t("modi.title")}`, toggle, say, common, top, listed);
    win = { el, back: back_, body: el.querySelector(".ui-panel-body") };
    ask = "";
    focusOn(el);
    paint();
    refresh();
    if (!packsNow()) readPacks();
    lit();
  }

  const me = { toggle, hushed, open, row, toRow, picking, reveal, stood: (id) => docks()?.stood(id), show, ready };
  views.set(viewId, me);
  return me;
}
