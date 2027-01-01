// ✎ Uredi zbirke, a tab of 🧩 Modi (user 25. 12. 2026, with a picture of the owner's tool for mods: »add this kind of view … to original app, for users to edit
// their mods and collections/modpacks«): every mod on the left, the collections as coloured boxes on the right, the mods in no collection below, by where
// their tool stands. A mod is dragged from one box to another (with Ctrl: it stays in both), or picked with a click and put there with the buttons below. The same
// row opens the picked mod, switches it on or off, or shows it in 📦 Moji modi (update, delete, rate). Every change is saved at once in the user's folder and
// the app follows; an update of a collection does not touch it. A collection goes to a friend as a small file (the list of its mods, not the mods).
//
// Contract: const E = createSets({api, bus, t, toMods(row), frame(row, size), views: {get, set}, states: {get, set}, place(row)}) -> {el, show(), hide(), stale()}    t: the texts of the library
//   frame: the picture of a mod in the frame of its kind; views: ▦ ☰ ▣ as in the other tabs (listviews.js): a mod is a small picture with its name, only its name, or both with its description
//   states: the ticks of »Stanje« (view.js); every mod has the sign of its state (place: for listviews.js) and the legend above counts them, as in the other tabs
//   setplan.js has the rules; the server: GET / PUT /api/workshop/sets (app/workshop/modstate.py "sets")

import { h, clear } from "../shell/dom.js";
import { openMod } from "../shared/modlink.js";
import { legend, placeSign, viewButtons } from "./listviews.js";
import { placeOf } from "./facets.js";
import { firstLine, isSet, whereOf } from "../shared/modsets.js";
import { follow, loseWork, switchMod } from "../shared/modswitch.js";
import { t as text } from "../shared/texts.js";
import { MAX, changesOf, listOf, packOf, put, readPack, runsOf, trimmed } from "./setplan.js";

const COLOURS = ["#b3261e", "#0a4fc4", "#7a4300", "#00695c", "#7b1fa2", "#a3195b", "#2e5d12", "#00627a", "#8a3b12", "#4b3fb5"];
const URL_SETS = "/api/workshop/sets";
const plain = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function createSets({ api, bus, t: lib, toMods, frame, views, states, place }) {
  const t = (k, v) => lib(`edit.${k}`, v);
  let rows = new Map(), base = {}, sets = {}, past = [], query = "", alone = false, shown = false, old = true, saving = Promise.resolve(), reading = 0;
  let stored = {}, undo = [];                                          // what the server has; sets and past = the same with the changes that still wait (waiting)
  const waiting = [];
  const picks = new Set();
  const nameOf = (id) => rows.get(id)?.name || shelf.get(id)?.name || known.get(id) || id;
  let fresh = false;                                                   // just opened: the ticks of another tab are looked at
  let shelf = new Map();                                               // the mods that wait in 🌐 Repozitorij
  const at = (id) => rows.get(id) || shelf.get(id);
  const known = new Map();                                             // names of mods that are not installed, from a file
  const all = () => listOf(base, sets), seen = () => all().filter((s) => !s.hidden);
  const mods = () => [...rows.values()].filter((r) => r.type === "extension" && !isSet(r));
  const byName = (a, b) => nameOf(a.id || a).localeCompare(nameOf(b.id || b), "sl", { sensitivity: "base" });
  const btn = (label, onclick, more = {}) => h("button", { type: "button", class: "b-btn", onclick, ...more }, label);

  const ui = { msg: h("p", { class: "b-status", role: "status" }), left: h("div", { class: "se-chips se-all" }), count: h("span", {}), sets: h("div", { class: "se-cols" }), rest: h("div", { class: "se-cols" }),
    gone: h("p", { class: "se-gone" }), foot: h("div", { class: "se-foot", hidden: true }) };
  const search = h("input", { type: "search", class: "search", placeholder: t("search"), "aria-label": t("search"), oninput: () => { query = plain(search.value.trim()); paint(); } });
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => { const f = file.files[0]; file.value = ""; if (f) fromFile(await f.text()); } });
  ui.undo = btn(t("undo"), () => { if (past.length) save(null); }, { disabled: true });
  ui.changes = btn("", () => changesDialog());
  ui.none = h("button", { type: "button", class: "se-none", "aria-pressed": "false", onclick: () => { alone = !alone; ui.none.setAttribute("aria-pressed", String(alone)); paint(); } }, t("none"));
  ui.views = viewButtons({ t: lib, get: views.get, set: (v) => { views.set(v); paint(); } });
  ui.legend = legend({ t: lib, get: states.get, set: (list) => { states.set(list); paint(); }, go() {} });
  const left = h("section", { class: "se-box se-left", style: "--c:#39414d" }, h("div", { class: "se-head" }, h("h3", {}, t("all")), ui.count, ui.none), ui.left);
  dropInto(left, null);
  const el = h("div", { class: "se-root", hidden: true },
    h("div", { class: "se-bar" }, search, ui.undo, btn(t("new"), () => nameDialog(null)), btn(t("from_file"), () => file.click(), { title: t("from_file_title") }), ui.changes, file, ui.views.el),
    h("p", { class: "muted small" }, t("how")),
    ui.legend.el, ui.msg,
    h("div", { class: "se-main" }, left, h("div", {}, h("h3", { class: "se-title" }, t("sets")), ui.sets, ui.gone, h("h3", { class: "se-title" }, t("single")), ui.rest)),
    ui.foot);
  const say = (s, bad = false) => { ui.msg.textContent = s; ui.msg.classList.toggle("err", bad); };

  async function read() {
    const no = ++reading;
    try {
      const [m, s] = await Promise.all([api.get("/api/workshop/mods?local=1"), api.get(URL_SETS)]);
      if (no !== reading) return;
      pics.clear();
      rows = new Map([...m.items, ...(m.extensions || [])].map((r) => [r.id, { ...r, local: true }]));
      shelf = new Map((m.shelf || []).filter((r) => !rows.has(r.id)).map((r) => [r.id, r]));
      base = s.base; stored = s.sets; old = false;
      for (const p of [...picks]) if (!rows.has(p.slice(p.indexOf("|") + 1))) picks.delete(p);
      redraw();
    } catch (e) { if (no === reading) say(String(e?.message || e), true); }
  }

  // ------------------------------------------------------------------ saving
  // One after another, in the order they were made; the page shows them all at once. make(sets) -> {set id: the whole saved change of it, or null}, make = null: ↶.
  // It is asked again when its turn comes, with what is saved by then: a quick second change never carries a state without the first (found 25. 12. 2026)
  function save(make) {
    waiting.push(make); redraw();
    return (saving = saving.then(() => write(make)).catch((e) => { say(String(e?.message || e), true); return false; }));
  }
  // undo = [{set id: its saved change before, or null}], the newest last
  function step(now, make) {
    const change = make ? make(now.sets) : now.undo.at(-1) || {}, ids = Object.keys(change), next = { ...now.sets };
    for (const id of ids) if (change[id]) next[id] = change[id]; else delete next[id];
    const was = Object.fromEntries(ids.map((id) => [id, now.sets[id] || null]));
    return { change, sets: next, undo: !make ? now.undo.slice(0, -1) : ids.length ? [...now.undo, was] : now.undo };
  }
  function redraw() { ({ sets, undo: past } = waiting.reduce((now, make) => step(now, make), { sets: stored, undo })); paint(); }
  async function write(make) {
    const next = step({ sets: stored, undo }, make), ids = Object.keys(next.change);
    let sure = null;
    try {
      if (!ids.length) return true;
      // what starts and stops with it: a mod with unsaved work is asked about before anything is saved
      const list = [...rows.values()], a = runsOf(listOf(base, stored), list), b = runsOf(listOf(base, next.sets), list);
      sure = await loseWork([...[...a].filter((id) => !b.has(id)).map((id) => ({ id, enabled: false })), ...[...b].filter((id) => !a.has(id)).map((id) => ({ id, enabled: true }))]);
      if (!sure) return false;
      ({ base, sets: stored } = await api.put(URL_SETS, { changes: next.change }));
      undo = next.undo;
      reading++;                                                       // a list asked for before this does not know it
    } finally { waiting.shift(); redraw(); }                           // saved, refused or taken back: from here on the page shows what the server has
    say("");
    const done = await follow(ids.map((id) => ({ id, version: rows.get(id)?.version || "1.0.0", enabled: true, type: "extension" })), sure);
    const bad = done.on.find((x) => x.error);
    if (bad) say(text("modi.failed", { name: nameOf(bad.id), error: bad.error }), true);
    await read();
    return true;
  }
  const edit = (id, part) => (now) => { const s = listOf(base, now).find((x) => x.id === id); return s ? { [id]: trimmed(base, id, { ...s, ...part }) } : {}; };

  function act(list, to, out) {
    const got = Object.values(put(all(), list, to, out));
    if (got.some((members) => members.length > MAX)) { say(t("full", { n: MAX }), true); return; }
    picks.clear();
    if (got.length) save((now) => Object.assign({}, ...Object.entries(put(listOf(base, now), list, to, out)).map(([id, members]) => edit(id, { members })(now)))); else paint();
  }

  // ------------------------------------------------------------------ the picture
  // the pictures of the mods are drawn once and moved into the next drawing (a mod stands in more places): a letter in the search or a pick draws hundreds of chips anew
  const pics = new Map(), used = new Map();                             // id -> [pictures]; id -> how many of them stand in this drawing
  function picture(id) {
    const have = pics.get(id) || pics.set(id, []).get(id), n = used.get(id) || 0;
    used.set(id, n + 1);
    return have[n] ||= h("span", { class: "framed" }, frame(at(id) || { id, type: "extension" }, 44));
  }
  function chip(id, from, own = false) {
    const key = `${from}|${id}`, r = at(id);
    const x = h("button", { type: "button", class: `se-chip${own ? " moved" : ""}${r ? "" : " missing"}`, "aria-pressed": String(picks.has(key)), draggable: "true", dataset: { pick: key },
      title: r ? firstLine(r) : t("missing"), onclick: () => { picks.has(key) ? picks.delete(key) : picks.add(key); paint(); } },
      r ? placeSign(place(r), lib) : views.get() === "cards" ? h("span", {}) : null,
      ...(views.get() === "list" ? [r?.icon ? `${r.icon} ` : "", nameOf(id)]
        : [picture(id), h("span", { class: "se-name" }, nameOf(id), views.get() === "cards" && r ? h("small", {}, firstLine(r)) : null)]));
    x.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", key); e.dataTransfer.effectAllowed = "copyMove"; });
    return x;
  }
  function dropInto(box, to) {                                          // to: a set's id, null = out of the collection it came from
    box.addEventListener("dragover", (e) => { e.preventDefault(); box.classList.add("over"); });
    box.addEventListener("dragleave", (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove("over"); });
    box.addEventListener("drop", (e) => {
      e.preventDefault(); box.classList.remove("over");
      const key = e.dataTransfer.getData("text/plain");
      if (key.includes("|") && (rows.has(key.slice(key.indexOf("|") + 1)) || !to)) act(picks.has(key) ? [...picks] : [key], to, !to || !e.ctrlKey);
    });
    return box;
  }

  function setBox(s, colour, hit) {
    const row = rows.get(s.id), list = [...s.members].sort(byName).filter(hit), b = base[s.id];
    if (!list.length && (query ? !plain(s.name).includes(query) : states.get().size && s.members.length)) return null;      // (an empty collection stays: it waits for its first mod)
    const tick = h("input", { type: "checkbox", class: "modi-tick", checked: row && row.enabled !== false || null, disabled: !row || null, "aria-label": `${s.name}: ${text("modi.show_all")}`, title: text("modi.show_all"), onchange: () => switchRow(row, tick) });
    const act_ = picks.size ? h("button", { type: "button", class: "se-here", "aria-label": t("add_to", { name: s.name }), onclick: () => act([...picks], s.id, false) }, t("add"))
      : h("button", { type: "button", "aria-label": `${t("edit")}: ${s.name}`, onclick: () => nameDialog(s) }, t("edit"));
    return dropInto(h("section", { class: "se-box", style: `--c:${colour}`, dataset: { set: s.id } }, h("div", { class: "se-head" }, h("h3", {}, `${s.icon} ${s.name}`), h("span", {}, String(s.members.length)), act_, tick),
      h("div", { class: "se-chips" }, ...(s.members.length ? list.map((id) => chip(id, s.id, !!b && !b.members.includes(id))) : [h("p", { class: "se-empty" }, t("empty"))]))), s.id);
  }

  function paint() {
    if (!shown) return;
    ui.views.paint();
    used.clear();
    el.dataset.view = views.get();
    const sets_ = seen(), hidden = all().filter((s) => s.hidden), named = (id) => !query || plain(`${nameOf(id)} ${at(id)?.description || ""}`).includes(query);
    const only = ["none", "off", "on"].filter((v) => states.get().has(v)), hit = (id) => named(id) && (!only.length || (at(id) && only.includes(placeOf(at(id)))));
    const inSets = new Map();
    for (const s of sets_) for (const m of s.members) inSets.set(m, (inSets.get(m) || 0) + 1);
    const focus = document.activeElement?.dataset?.pick, y = ui.left.scrollTop;
    const list = mods().sort(byName);
    const l = list.filter((r) => hit(r.id) && (!alone || !inSets.has(r.id)));
    const n = new Map();
    for (const r of [...list, ...[...shelf.values()].filter((x) => inSets.has(x.id))]) if (named(r.id) && (!alone || !inSets.has(r.id))) { const p = placeOf(r); n.set(p, (n.get(p) || 0) + 1); }
    if (fresh && !old) { fresh = false; const on = [...states.get()], left = on.filter((v) => n.has(v)); if (left.length < on.length) { states.set(left); paint(); return; } }      // as in the other tabs: a tick that nothing here has would hide everything
    ui.legend.paint(n);
    ui.count.textContent = String(l.length);
    clear(ui.left).append(...(l.length ? l.map((r) => {
      const n = inSets.get(r.id) || 0, x = chip(r.id, "");
      if (n) x.append(h("small", {}, t(n > 1 ? "in_n" : "in_1", { n })));
      return x;
    }) : [h("p", { class: "se-empty" }, t("no_hit"))]));
    ui.left.scrollTop = y;
    clear(ui.sets).append(...sets_.map((s, i) => setBox(s, COLOURS[i % COLOURS.length], hit)).filter(Boolean));
    const places = new Map();
    for (const r of list) if (!inSets.has(r.id) && hit(r.id)) { const at = whereOf(r, text).split(" · ")[0]; (places.get(at) || places.set(at, []).get(at)).push(r.id); }
    clear(ui.rest).append(...[...places].sort(([a], [b]) => a.localeCompare(b, "sl")).map(([at, ids]) => dropInto(h("section", { class: "se-box", style: "--c:#30353c" },
      h("div", { class: "se-head" }, h("h3", {}, at), h("span", {}, String(ids.length))), h("div", { class: "se-chips" }, ...ids.map((id) => chip(id, "")))), null)));
    if (!places.size) ui.rest.append(h("p", { class: "se-empty" }, t(query ? "no_hit" : "no_single")));
    clear(ui.gone).append(...(hidden.length ? [`${t("hidden")} `, ...hidden.flatMap((s) => [h("button", { type: "button", class: "modi-link", onclick: () => save(edit(s.id, { hidden: false })) }, t("unhide", { name: s.name })), " "])] : []));
    ui.undo.disabled = !past.length;
    ui.changes.textContent = t("changes", { n: changesOf(base, sets).length });
    foot(sets_);
    if (focus) el.querySelector(`[data-pick="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ the picked mods
  let target = "";
  function foot(sets_) {
    ui.foot.hidden = !picks.size;
    if (!picks.size) return;
    const ids = [...new Set([...picks].map((p) => p.slice(p.indexOf("|") + 1)))], one = ids.length === 1 ? ids[0] : "", r = rows.get(one);
    const into = one ? sets_.filter((s) => s.members.includes(one)).map((s) => s.name) : [];
    const to = h("select", { "aria-label": t("where"), onchange: () => { target = to.value; } }, ...sets_.map((s) => h("option", { value: s.id, selected: s.id === target || null }, `${s.icon} ${s.name}`)));
    target = to.value;
    const inSet = [...picks].some((p) => !p.startsWith("|"));
    const tick = r ? btn(t(r.enabled !== false ? "off" : "on"), () => switchRow(r)) : null;
    clear(ui.foot).append(h("p", {}, h("b", {}, one ? nameOf(one) : t("picked", { n: ids.length })), one ? ` – ${into.length ? t("is_in", { list: into.join(", ") }) : t("in_none")} ${r ? firstLine(r) : t("missing")}` : ""),
      h("div", { class: "se-row" }, ...(sets_.length ? [to, btn(t("add"), () => act([...picks], to.value, false), { class: "b-btn primary" }), inSet ? btn(t("move"), () => act([...picks], to.value, true)) : null] : []),
        inSet ? btn(t("take_out"), () => act([...picks], null, true)) : null, r ? btn(t("open"), () => openIt(r)) : null, tick, one ? btn(t("more"), () => { if (r) toMods(r); else openMod(bus, { id: one, name: nameOf(one) }); }) : null,
        btn(t("clear"), () => { picks.clear(); paint(); })));
  }
  // its window stands in the map or in Slovenija 3D (web/shared/collections.js opens it there)
  function openIt(r) {
    const view = (r.hooks || []).includes("map") ? "map" : (r.hooks || []).includes("terrain3d") ? "3d" : "";
    if (!view) { toMods(r); return; }
    bus.emit("view:open", { view });
    import("../shared/collections.js").then((c) => c.showIn(view, r.id));
  }
  async function switchRow(r, box = null) {
    const on = r.enabled === false;
    if (box) box.disabled = true;
    try {
      const done = await switchMod(api, r, on, { rows: [...rows.values()] });
      if (done) { const bad = done.done.on.find((x) => x.error); say(bad ? text("modi.failed", { name: nameOf(bad.id), error: bad.error }) : done.rec.safe ? text("modi.safe") : done.rec.restart ? text("modi.restart") : "", !!bad); }
    } catch (e) { say(String(e?.message || e), true); }
    await read();
  }

  // ------------------------------------------------------------------ dialogs
  function dialog(title, ...body) {
    const d = h("dialog", { class: "se-dialog", "aria-label": title }, h("h3", {}, title), ...body);
    d.addEventListener("close", () => d.remove());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    el.append(d);
    d.showModal();
    return d;
  }
  // a collection of the person's own; done -> was it saved
  function add(set) {
    const id = `moja-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    return { id, done: save(() => ({ [id]: { own: true, ...set } })) };
  }

  function nameDialog(s) {
    const name = h("input", { type: "text", maxlength: "40", value: s?.name || "", required: true, "aria-label": t("name"), placeholder: t("name") }), icon = h("input", { type: "text", maxlength: "8", value: s?.icon || "📦", class: "se-icon", "aria-label": t("icon"), title: t("icon") });
    const go = () => { const n = name.value.trim().replace(/\s+/g, " "); if (!n) { name.focus(); return; } d.close(); const i = icon.value.trim() || s?.icon || "📦";
      if (s) save(edit(s.id, { name: n, icon: i })); else { target = add({ name: n, icon: i, members: [] }).id; } };
    let sure = false;
    const away = s ? btn(t(s.own ? "delete" : "hide"), () => {
      if (s.own && !sure) { sure = true; away.textContent = t("delete_sure"); return; }
      d.close(); save(s.own ? () => ({ [s.id]: null }) : edit(s.id, { hidden: true }));
    }, { class: "b-btn danger", title: t(s.own ? "delete_title" : "hide_title") }) : null;
    const form = h("form", { onsubmit: (e) => { e.preventDefault(); go(); } }, h("div", { class: "se-row" }, icon, name), h("div", { class: "se-row" }, h("button", { type: "submit", class: "b-btn primary" }, t("save")), btn(t("cancel"), () => d.close())));
    const d = dialog(t(s ? "edit_title" : "new"), form, s ? h("div", { class: "se-row se-more" },
      btn(t("to_file"), () => { d.close(); toFile(s); }, { title: t("to_file_title") }),
      btn(t("copy"), () => { d.close(); add({ name: t("copy_name", { name: s.name }).slice(0, 40), icon: s.icon, members: [...s.members] }); }, { title: t("copy_title") }),
      s.changed ? btn(t("reset_one"), () => { d.close(); save(() => ({ [s.id]: null })); }, { title: t("reset_one_title") }) : null, away) : null);
    name.focus(); name.select();
  }

  const line = (c) => t(`change.${c.kind}`, { set: c.set, was: c.was || "", mod: c.mod ? nameOf(c.mod) : "" });
  function changesDialog() {
    const list = changesOf(base, sets).map(line), back = Object.keys(sets).filter((id) => !sets[id].own);
    let sure = false;
    const reset = btn(t("reset"), () => { if (!sure) { sure = true; reset.textContent = t("reset_sure"); return; } d.close(); save(() => Object.fromEntries(back.map((id) => [id, null]))); }, { class: "b-btn danger", disabled: !back.length || null, title: t("reset_title") });
    const copy = btn(t("copy_list"), async () => { try { await navigator.clipboard.writeText(list.join("\n")); copy.textContent = t("copied"); } catch { copy.textContent = t("copy_failed"); } }, { disabled: !list.length || null });
    const d = dialog(t("changes_title"), list.length ? h("ol", {}, ...list.map((x) => h("li", {}, x))) : h("p", {}, t("no_changes")), h("div", { class: "se-row" }, copy, reset, btn(t("close"), () => d.close())));
  }

  // ------------------------------------------------------------------ a collection as a file
  function toFile(s) {
    const a = h("a", { href: URL.createObjectURL(new Blob([packOf(s, nameOf)], { type: "application/json" })), download: `${plain(s.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "zbirka"}.zbirka.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say(t("file_saved", { file: a.download }));
  }
  async function fromFile(content) {
    const p = readPack(content);
    if (!p) { say(t("bad_file"), true); return; }
    for (const m of p.members) known.set(m.id, m.name);
    const none = p.members.filter((m) => !rows.has(m.id));
    if (await add({ name: p.name, icon: p.icon, members: p.members.map((m) => m.id) }).done) say(t(none.length ? "file_read_missing" : "file_read", { name: p.name, n: p.members.length, list: none.map((m) => m.name).join(", ") }));
  }

  return { el, show() { shown = fresh = true; el.hidden = false; paint(); if (old) read(); }, hide() { shown = false; el.hidden = true; }, stale() { old = true; if (shown && el.offsetParent) read(); } };
}
