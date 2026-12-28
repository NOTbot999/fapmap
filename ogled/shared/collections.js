// 🧩 Modi in Zemljevid and Slovenija 3D (user 25. 12. 2026, by the user's own sketch): the window with the collections and the
// mods that are switched on, each with its tick, and the buttons of the ticked collections at the end of the column.
//   Only what is on (user 28. 12. 2026: »modi=vklopljeni modi, moji modi = nameSceni modi, repozitorij = vsi modi v online library«; before that every
//   installed mod stood here): here a mod is switched off and is gone from the list at once, it is switched on in 📦 Moji modi (the button on top), a collection in 🗂 Moje zbirke.
//   A collection is a list of mods (mod.json "collection": {"members": [ids]}, or a collection of the library). Its tick runs them and
//   puts its button into the column. The button opens the list of its mods, or, with a script (terrain3d hook: host.collectionWindow), its own window.
//   A mod's own tick puts its tool where such tools stand already (▤ Sloji, 🧭 Navigacija, ⛰ 3D teren …), marked 🧩 MOD (modplaces.js, docks.js).
//   A mod that runs only for a collection is not there (hushed), only behind the collection's button. Its tick is filled all the same, in another colour
//   and with the names of the collections (user 27. 12.: »Zakaj se ne prikazejo vklopljeni ko vklopim zbirko?«). A click on such a tick opens a line in its card:
//   switch the collection off, or keep the mod also without it. The same line comes when the mod's own tick is taken away and a collection still runs it.
//   A click on the name opens the mod's window (or the list of a collection), the square is the tick (user 25. 12.: »klik na mod ga odpre/prikaZe njegovo
//   okno, kvadratek pa vklopi«). A mod without its tick runs for that window only (hushed, "guest" on the server) until the app ends or the tick is used.
//
// Contract:
//   createCollections({viewId: "map" | "3d", host, fab, docks(), bus, api, t, toast(text), openMenu("layers" | "poi")}) -> {
//     toggle()          the window Modi (the button 🧩 of the column)
//     hushed(mod)       true: the mod runs only for a collection or only for its window
//     open(id)          the tool of a mod, or a collection, in this view -> false: nothing to open here
//     script(id, {tabs: [mod ids], note}) -> drop()      the window of a collection: one tab per mod. A tool puts itself into it with
//                       globalThis.fapmap3dTools.tools.set(mod, {label, mount(el), unmount()})
//     show(id)          the window of a mod or a collection as a click on its name in 🧩 Modi: it starts it, or goes to the other view, when needed
//     ready }           resolves when the list of mods was read the first time

//   showIn("map" | "3d", id)   the same from outside, as soon as that view is there (web/library/sets.js)

import { h, clear } from "../shell/dom.js";
import { extensionNow, loadExtensions } from "./extensions.js";
import { editSets, myMods, openMod } from "./modlink.js";
import { firstLine, isOn, isSet, membersOf, setsOf, viaOf as setsThatRun, whereOf } from "./modsets.js";
import { hasWindow } from "./modplaces.js";
import { follow, loseWork, switchMod } from "./modswitch.js";
import { onPacks, packsNow, readPacks, terrainNote } from "./terrainpacks.js";

const HOOK = { map: "map", "3d": "terrain3d" }, OTHER = { map: "3d", "3d": "map" };
const views = new Map();                       // "map" | "3d" -> what createCollections gave: one view opens a mod of the other

export async function showIn(view, id) {
  for (const until = Date.now() + 20000; !views.has(view) && Date.now() < until;) await new Promise((r) => setTimeout(r, 200));
  const v = views.get(view);
  await v?.ready;
  return !!v && v.show(id);
}

export function createCollections({ viewId, host, fab, docks, bus, api, t, toast, openMenu }) {
  const other = OTHER[viewId];
  let rows = new Map(), again = 0, win = null, list = null, query = "", busy = 0, notYet = "modi.loading";      // notYet: why there is no whole list yet, "" when there is
  const scripts = new Map();
  const all = () => [...rows.values()];
  const sets = () => all().filter((r) => isSet(r) && r.enabled !== false && !r.error).sort(byName);
  const byName = (a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), "sl", { sensitivity: "base" });
  const iconOf = (r) => r.icon || (isSet(r) ? membersOf(r).map((id) => rows.get(id)?.icon).find(Boolean) || "📚" : "🧩");
  // asked of the page's own list: it knows a mod before the mod puts its tool anywhere
  const hushed = (mod) => { const e = extensionNow(mod); return !!e && e.ticked === false && runs({ ...e, enabled: false }); };
  const runs = (r) => !!r && (r.enabled !== false || !!r.guest || (r.via || []).length > 0);
  const away = (r) => (r?.hooks || []).includes(HOOK[other]) && !(r.hooks || []).includes(HOOK[viewId]);      // it lives in the other view only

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
    if (say.textContent === t("modi.no_list")) say.textContent = "";      // it came after all
    rows = new Map([...(r.preinstalled || []), ...r.items, ...(r.extensions || [])].map((x) => [x.id, x]));
    fab.setSets(sets().map((s) => ({ id: s.id, text: iconOf(s), label: s.name || s.id, onClick: () => openSet(s.id) })));
    for (const [id, w] of scripts) if (!rows.has(id)) w.close();
    if (list && !rows.has(list.id)) list.close();
    docks().recheck();
    lines();
    paint();
    list?.paint();
    lit();
    return true;
  }
  const ready = early.then(refresh);
  let soon = null;
  for (const ev of ["workshop:installed", "workshop:autoupdated"]) bus.on(ev, () => { clearTimeout(soon); soon = setTimeout(refresh, 60); });

  // a mod that another one replaces (»Teren in voda« has the tools of Gladina, Kaplja …) but that is ticked itself: a line for its own tool
  const tools = () => (viewId === "3d" ? globalThis.fapmap3dTools?.tools : null);
  const own = new Map();                                                // mod id -> its button (docks.js: a stand-in, the mod's real one takes its place)
  function lines() {
    for (const r of all()) {
      const on = viewId === "3d" && r.enabled !== false && r.replaced_by && r.hooks?.includes("terrain3d");
      if (on) {
        if (!own.has(r.id)) own.set(r.id, { id: r.id, mod: r.id, standIn: true, tab: r.place?.["3d"], text: iconOf(r), label: r.name, onClick: () => useTool(r) });
        docks().entry(own.get(r.id));                                   // nothing happens where the mod has its own line
      } else if (own.has(r.id)) { docks().leave(r.id, own.get(r.id)); own.delete(r.id); }
      if (!runs(r) && !tools()?.has(r.id)) single.get(r.id)?.close();      // »Teren in voda« has the tools of mods that do not run
    }
  }
  const single = new Map();
  function oneTool(r) {
    if (!single.has(r.id)) single.set(r.id, toolWindow(`mod-${r.id}`, () => `${iconOf(r)} ${r.name}`, { tabs: [r.id] }));
    single.get(r.id).toggle();
  }
  // a tool that keeps its own window (the editor of »Teren in voda«) opens that one
  function useTool(r) {
    const tool = tools()?.get(r.id);
    if (!tool || tool.mount) oneTool(r); else (tool.toggle || tool.open)();
  }

  // ------------------------------------------------------------------ opening
  function open(id, last = false) {
    const r = rows.get(id);
    if (r && isSet(r)) {
      if (r.error || (!last && unready(r))) return false;
      openSet(id, true, true);
      return true;
    }
    if (docks().open(id)) return true;
    const tool = r && tools()?.get(id);
    if (tool?.mount) { if (!single.get(id)?.isOpen()) oneTool(r); return true; }
    if (tool?.open) { tool.open(); return true; }
    return false;
  }
  // its script has not run yet (the mods are attached one after another): the list would come instead of its window
  const unready = (r) => !scripts.has(r.id) && (r.hooks || []).includes(HOOK[viewId]);

  function openSet(id, stay = false, now = false) {
    const r = rows.get(id), w = scripts.get(id);
    if (w) { if (!(stay && w.isOpen())) w.toggle(); return; }
    if (away(r)) { goTo(other, id); return; }
    if (list?.id === id) { if (!stay) list.close(); return; }
    if (!now && unready(r)) { goTo(viewId, id); return; }
    list?.close();
    list = listWindow(r);
    focusOn(list.el);
    lit();
  }

  // the other view is loaded and opens it as soon as its mods are there
  let going = "";
  function goTo(view, id) {
    if (going === id) return;                                           // a double click
    going = id;
    const done = () => { if (going === id) going = ""; };
    bus.emit("view:open", { view });
    const until = Date.now() + 20000;
    const look = async () => {
      const there = views.get(view);
      await there?.ready;
      if (there?.open(id)) { done(); return; }
      if (Date.now() < until) { setTimeout(look, 250); return; }
      done();
      if (!there?.open(id, true)) toast(t("modi.not_there", { name: rows.get(id)?.name || id }));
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
    const r = rows.get(id), adds = r?.adds || [], about = () => { openMod(bus, { id, name: r?.name || id }); return true; };
    if (!r) return about();
    if (isSet(r)) {
      if (hasWindow(r) && !runs(r) && !(await runNow(r))) return false;
      openSet(id, true);
      return true;
    }
    const asked = { id, done: false }, here = () => open(id) || (bus.emit("mod:open", asked), asked.done);      // a mod of both views (Franc) answers itself
    if (here()) return true;                                            // also a tool that »Teren in voda« has for it
    if (!runs(r)) {
      if (!hasWindow(r) && !adds.includes("view")) return about();      // no window of its own: what it is
      if (!(await runNow(r))) return false;
      if (here()) return true;
    }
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
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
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
    for (const s of sets()) fab.setOn(`set:${s.id}`, scripts.has(s.id) ? scripts.get(s.id).isOpen() : list?.id === s.id);
    fab.setOn("mods", !!win);
  }

  // a collection without a script: its mods, a click opens one
  function listWindow(row) {
    const box = h("div", { class: "modi-list" });
    const back = opener();
    const w = { id: row.id, el: null, close() { leave(w.el, back); if (list === w) list = null; lit(); },
      paint() {
        const members = membersOf(rows.get(row.id)).map((id) => [id, rows.get(id)]).sort((a, b) => byName(a[1] || { id: a[0] }, b[1] || { id: b[0] }));
        clear(box).append(...members.map(([id, r]) => {
          return h("button", { type: "button", class: `modi-member${r ? "" : " missing"}`, dataset: { member: id }, onclick: () => { if (r && !away(r)) w.close(); show(id); } },
            h("span", { class: "modi-icon", "aria-hidden": "true" }, r ? iconOf(r) : "✗"),
            h("span", {}, h("b", {}, r?.name || id), away(r) ? h("i", { class: "modi-away" }, t(`modi.view.${other}`)) : null, h("small", {}, r ? firstLine(r) : t("modi.missing"))));
        }));
      } };
    w.el = frame(`set-${row.id}`, `${iconOf(row)} ${row.name}`, w.close, box);
    w.paint();
    return w;
  }

  // the tools of several mods in one window, a tab each; with one mod: no tabs
  function toolWindow(id, title, { tabs, note = "" }) {
    let el = null, back = null, at = tabs[0], shown = null, seen = null;
    const holder = h("div", { class: "modi-tool" }), row = h("div", { class: "modi-tabs", hidden: tabs.length < 2 });
    const unmount = () => { seen?.disconnect(); if (shown) tools()?.get(shown)?.unmount?.(); shown = null; clear(holder); };
    function pick(mod) {
      unmount();
      at = mod;
      for (const b of row.childNodes) { b.classList.toggle("on", b.dataset.tab === at); b.setAttribute("aria-pressed", String(b.dataset.tab === at)); }
      const tool = tools()?.get(mod);
      if (!tool?.mount) {
        // not there, or an older version of it that knows only its own window
        const r = rows.get(mod), name = r?.name || mod, there = runs(r);
        holder.append(h("p", {}, t(there ? "modi.own_window" : "modi.no_tool", { name }), " ", h("button", { type: "button", class: "modi-link",
          onclick: () => { if (!there || !docks().open(mod)) openMod(bus, { id: mod, name }); } }, t(there ? "modi.open" : "modi.find"))));
        return;
      }
      tool.mount(holder);
      shown = mod;
      // taken by another window of the same tool, or closed by itself (Esc)
      seen = new MutationObserver(() => { if (!holder.firstElementChild) { shown = null; w.close(); } });
      seen.observe(holder, { childList: true });
    }
    const w = { isOpen: () => !!el, toggle: () => (el ? w.close() : w.open()),
      open() {
        window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: id }));
        tools()?.get("urejevalnik-3d")?.close?.();                      // »Teren in voda« has the same tools in its own window
        back = opener();
        clear(row).append(...tabs.map((x) => h("button", { type: "button", class: "modi-tab", dataset: { tab: x }, onclick: () => pick(x) },
          rows.has(x) ? `${iconOf(rows.get(x))} ${rows.get(x).name}` : tools()?.get(x)?.label || x)));
        el = frame(id, title(), w.close, row, note ? h("p", { class: "modi-note" }, note) : null, holder);
        pick(at);
        lit();
      },
      close() { if (!el) return; const was = el; el = null; unmount(); leave(was, back); lit(); } };
    return w;
  }

  function script(id, def) {
    const w = toolWindow(`set-${id}`, () => { const r = rows.get(id); return r ? `${iconOf(r)} ${r.name}` : id; }, def);
    scripts.set(id, w);
    lit();
    return () => { w.close(); if (scripts.get(id) === w) scripts.delete(id); };
  }

  // ------------------------------------------------------------------ 🧩 Modi
  const say = h("p", { class: "modi-say", role: "status" }), top = h("div", {}), rest = h("div", {});
  const search = h("input", { type: "search", class: "modi-search", placeholder: t("modi.search"), "aria-label": t("modi.search"), oninput: () => { query = search.value.trim().toLowerCase(); paint(); } });
  let ask = "";                                                         // the mod whose card says that a collection runs it
  const boxes = new Map();                                              // id -> the tick, so that a switch does not rebuild the list under the pointer

  const viaOf = (r) => setsThatRun(all(), r);
  const nameOf = (id) => rows.get(id)?.name || id;
  const viaText = (via) => t(via.length > 1 ? "modi.via_more" : "modi.via", { list: via.map(nameOf).join(", ") });
  // the answer to a click on a mod that runs with a collection
  function heldLine(r) {
    const via = viaOf(r), go = (text, fn, hint) => h("button", { type: "button", class: "modi-act", title: hint, onclick: (e) => { for (const b of e.currentTarget.parentElement.querySelectorAll("button")) b.disabled = true; fn(); } }, text);
    const flip = (x, on) => { const b = boxes.get(x.id) || h("input", { type: "checkbox" }); ask = "";      /* the search may hide the card of the collection */ b.checked = on; tick(x, b).then((ok) => { if ([boxes.get(x.id), win?.el, document.body].includes(document.activeElement)) boxes.get(r.id)?.focus({ preventScroll: true }); if (ok) stillRuns(r.id); }); };      // the focus stays with this mod
    return h("div", { class: "modi-held", role: "status" }, h("p", {}, t(via.length > 1 ? "modi.held_more" : "modi.held", { list: via.map(nameOf).join(", ") })),
      ...via.map((id) => rows.get(id)).filter(Boolean).map((s) => go(t("modi.held_off", { name: s.name || s.id }), () => flip(s, false), t("modi.held_off_hint"))),
      r.enabled === false ? go(t("modi.held_keep"), () => flip(r, true), t("modi.held_keep_hint")) : null,
      go(t("modi.held_leave"), () => { ask = ""; setTimeout(() => { paint(); if (!ask) boxes.get(r.id)?.focus({ preventScroll: true }); }, 300); }));      // the second click of a double click must not land on the next card
  }
  function picked(r, box) {
    if (r.enabled === false && viaOf(r).length) { box.checked = true; question(r); return; }       // a double click must not close it again
    ask = "";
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
    ask = r.id;
    if (!win) return;
    for (const old of win.body.querySelectorAll(".modi-held")) old.remove();
    const line = heldLine(r);
    boxes.get(r.id)?.closest(".modi-card")?.append(line);
    line.scrollIntoView({ block: "nearest" });
  }

  const waiting = new Set();                                            // the mods being switched: their ticks wait until the list is new (a second click would be about the old one)
  async function tick(r, box) {                                         // -> true: the list is new
    waiting.add(r.id);
    box.disabled = true;
    busy++;
    say.textContent = "";
    let kept = false, gone = "";
    // the server has it: what no longer runs leaves the list at once, before the page has let go of it and the new list is read (seconds in Slovenija 3D)
    const saved = (rec) => {
      kept = true;
      for (const m of [{ id: r.id, enabled: box.checked }, ...(rec.members_switched || [])]) if (rows.has(m.id)) rows.set(m.id, { ...rows.get(m.id), enabled: m.enabled });
      if (box.checked) return;
      if (!isOn(all(), rows.get(r.id) || r)) say.textContent = gone = t(isSet(r) ? "modi.gone_set" : "modi.gone", { name: nameOf(r.id) });
      paint(true);
      if (win && document.activeElement === document.body) win.el.focus({ preventScroll: true });
    };
    const told = (text) => { say.textContent = [gone, text].filter(Boolean).join(" "); };
    try {
      const done = await switchMod(api, r, box.checked, { rows: all(), saved });
      if (!done) box.checked = !box.checked;                           // the person kept the unsaved work
      else {
        const bad = done.done.on.find((x) => x.error);
        if (bad) told(t("modi.failed", { name: rows.get(bad.id)?.name || bad.id, error: bad.error }));
        else if (done.rec.safe) told(box.checked ? t("modi.safe") : "");
        else if (done.rec.restart) told(t("modi.restart"));
        else if (done.done.off.some((x) => !x.clean) || done.done.kept.length) told(t("modi.reload"));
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
    if (boxes.has(r.id)) boxes.get(r.id).disabled = false;
    if (win && [document.body, win.el].includes(document.activeElement)) (boxes.get(r.id) || win.el).focus({ preventScroll: true });      // a disabled box loses the focus
    return !!ok;
  }

  // a mod with terrain has no place in a window: what its switch does now. Only the words change while a download runs, not the list under the pointer
  const terrainWords = (id) => terrainNote(packsNow(), id, t) || whereOf(rows.get(id) || {}, t);
  const terrainLine = (r) => h("span", { dataset: { terrainNote: r.id } }, terrainWords(r.id));
  onPacks(() => { for (const el of win?.el.querySelectorAll("[data-terrain-note]") || []) { const s = terrainWords(el.dataset.terrainNote); if (el.textContent !== s) el.textContent = s; } });

  function card(r, sub) {
    const via = r.enabled !== false ? [] : viaOf(r), off = t("modi.switch_off", { name: r.name || r.id }), hint = via.length ? viaText(via) : off, name = `${iconOf(r)} ${r.name || r.id}`;
    const box = h("input", { type: "checkbox", class: `modi-tick${via.length ? " via" : ""}`, checked: true, disabled: waiting.has(r.id) || null, "aria-label": via.length ? `${r.name || r.id}: ${hint}` : hint, dataset: { mod: r.id }, onchange: () => picked(r, box) });
    boxes.set(r.id, box);
    const head = h("button", { type: "button", class: "modi-open", title: t("modi.open_mod", { name: r.name || r.id }), dataset: { open: r.id }, "aria-busy": opening === r.id ? "true" : null, onclick: () => openCard(r.id) },
      h("b", {}, name), via.length ? h("small", { class: "modi-via" }, viaText(via)) : null, h("small", {}, sub), r.error ? h("small", { class: "bad" }, String(r.error).slice(0, 120)) : null);
    return h("div", { class: "modi-card on", dataset: { card: r.id } }, head, h("label", { class: "modi-pick", title: hint }, box),
      ask === r.id && viaOf(r).length ? heldLine(r) : null);
  }

  let opening = "";                                                     // the card whose mod is starting: a second click waits
  async function openCard(id) {
    if (opening) return;
    opening = id;
    boxes.get(id)?.closest(".modi-card").querySelector(".modi-open").setAttribute("aria-busy", "true");
    say.textContent = "";
    const mine = win;
    try { if ((await show(id)) && win && win === mine) toggle(); }       // it opened: its window takes this one's place
    finally { opening = ""; win?.el.querySelector(".modi-open[aria-busy]")?.removeAttribute("aria-busy"); }
  }

  function paint(force = false) {
    if (!win || (busy && !force)) return;
    const y = win.body.scrollTop, at = document.activeElement?.dataset || {}, now = all();
    const on = now.filter((r) => isOn(now, r)).sort(byName), hit = (r) => !query || `${r.name} ${r.id} ${r.description || ""}`.toLowerCase().includes(query);
    const mine = on.filter((r) => isSet(r) && hit(r)), mods = on.filter((r) => !isSet(r) && hit(r)), titled = (text, cards) => (cards.length ? [h("h4", {}, text), ...cards] : []);
    boxes.clear();
    search.hidden = !!notYet || !on.length;
    if (notYet || !(mine.length + mods.length)) { clear(top).append(h("p", { class: "modi-note", role: "status" }, t(notYet || (on.length ? "modi.no_hit" : "modi.none")))); clear(rest); return; }
    clear(top).append(...titled(t("modi.sets"), mine.map((r) => card(r, membersOf(r).map((id) => rows.get(id)?.name || id).join(" · ")))));
    clear(rest).append(...titled(t("modi.all"), mods.map((r) => {
      const into = viaOf(r).length && r.enabled === false ? [] : setsOf(on, r.id).map((s) => s.name);      // the line above says it already
      const parts = [r.terrain ? terrainLine(r) : whereOf(r, t), into.length ? t(into.length > 1 ? "modi.in_sets" : "modi.in_set", { list: into.join(", ") }) : ""].filter(Boolean);
      return card(r, parts.flatMap((x, i) => (i ? [" · ", x] : [x])));
    })));
    win.body.scrollTop = y;
    if (at.mod) boxes.get(at.mod)?.focus({ preventScroll: true });
    else if (at.open) win.body.querySelector(`[data-open="${CSS.escape(at.open)}"]`)?.focus({ preventScroll: true });
  }

  function toggle() {
    if (win) { leave(win.el, win.back); win = null; lit(); return; }
    const back = document.activeElement;
    const el = frame("okno", `🧩 ${t("modi.title")}`, toggle, say, h("p", { class: "modi-note" }, t("modi.how")), h("button", { type: "button", class: "modi-edit", onclick: () => myMods(bus) }, t("modi.mine")), search, top, rest,
      h("button", { type: "button", class: "modi-link", onclick: () => editSets(bus) }, t("modi.edit")));
    win = { el, back, body: el.querySelector(".ui-panel-body") };
    ask = "";
    focusOn(el);
    paint();
    refresh();
    if (!packsNow()) readPacks();
    lit();
  }

  const me = { toggle, hushed, open, show, script, ready };
  views.set(viewId, me);
  return me;
}
