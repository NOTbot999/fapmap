// »Mapa projekta«: the window on the map. A project is one document in the user's folder (/api/store/projekti/<id>); saving puts the drawing, the shown tracks and the
// view of now into it, opening brings them back. The drawing goes through ✏ Risanje (panel.openDoc), the tracks through 🥾 Sledi (panel.add, panel.show).
//
// Contract: make(M) -> {open(), close(), cmd: {}, state()}      state() for the tests: {n, now, sel, busy, changed}
import { btn, row, note, choice, gently, saveFile, h, clear } from "/shared/modkit.js";
import { EXT, FORMAT, VERSION, cleanProject, cleanView, fileName, known, newId, newTracks, readFile, sum } from "../model.js";

const AREA = "/api/store/projekti", FRANC = "/api/store/franc/pogledi?missing=null";
const when = (ms) => (ms ? new Date(ms).toLocaleString("sl-SI", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

export function make(M) {
  const { T, host } = M, { map, api, view, bus, state: app } = host;
  let live = true, list = [], sel = null, now = null, busy = false, unread = false, queue = Promise.resolve();      // now: the id of the project opened or saved last
  M.gone(() => { live = false; later.off(); });
  const name = h("input", { type: "text", maxlength: 80, placeholder: T("name_new"), "aria-label": T("name_new"), id: "pr-name", style: "flex:1;min-width:0", onkeydown: (e) => { if (e.key === "Enter") create(); } });
  const newB = btn(T("create"), create, { primary: true, id: "pr-new" }), fileB = btn(T("from_file"), () => file.click(), { id: "pr-from" });
  const file = h("input", { type: "file", accept: `${EXT},.json`, hidden: true, onchange: () => { const f = file.files[0]; file.value = ""; if (f) fromFile(f); } });
  const box = h("div", {}), later = gently(box, () => draw());
  M.body.append(note(T("intro")), row(name, newB), row(fileB, file), box, note(T("kept")));

  // one after another; a small change of a project (small) waits for its turn, a second big one is not taken while the first runs
  const work = (fn, small = false) => {
    if (busy && !small) return;
    if (!small) { busy = true; later(); }
    queue = queue.then(fn).catch((e) => { if (live) M.say(T("failed", { error: e.message }), true); }).then(() => { if (!small) busy = false; if (live) later(); });
  };
  async function read() {
    unread = false;
    const keys = (await api.get(AREA).catch((e) => { if (e.status === 404) return {}; throw e; })).keys || [];
    const all = await Promise.all(keys.map((k) => api.get(`${AREA}/${encodeURIComponent(k)}`).then((d) => cleanProject(d) || (unread = true, null), () => { unread = true; return null; })));
    if (live) list = all.filter(Boolean).map(sum).sort((a, b) => b.saved - a.saved);
  }
  const whole = async (id) => { const p = cleanProject(await api.get(`${AREA}/${id}`)); if (!p) throw new Error(T("damaged")); return p; };
  const store = async (p) => { const { rev, ...doc } = p; await api.put(`${AREA}/${p.id}`, doc); await read(); };

  const viewNow = (label) => { const c = map.getCenter(); return cleanView({ base: app.get("base"), overlays: app.get("overlays"), poi: app.get("poi"), at: { lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6) }, zoom: map.getZoom(), view: "map" }, label); };
  async function contents() {
    const d = await view.ensurePanel("draw"), t = await view.ensurePanel("tracks").catch(() => null);
    await Promise.all([d.ready, t?.ready]);
    if (d.unread()) throw new Error(T("drawing_unread"));
    if (t?.unread?.()) throw new Error(T("tracks_unread"));
    return { drawing: structuredClone(d.doc), tracks: t && t.tracks().filter((x) => !x.hidden && x.pts.length > 1).map(({ id, name: n, color, pts }) => ({ id, name: n, color, pts })) };
  }

  function create() {
    work(async () => {
      const label = name.value.trim() || T("name_n", { n: list.length + 1 }), c = await contents();
      const p = cleanProject({ format: FORMAT, version: VERSION, id: newId(), name: label, note: "", saved: Date.now(), drawing: c.drawing, tracks: c.tracks || [], look: viewNow(T("look")), views: [] });
      await store(p);
      if (!live) return;
      name.value = ""; sel = p.id; now = p.id;
      M.say(T("created", { name: p.name, shapes: p.drawing.features.length, tracks: p.tracks.length }));
    });
  }
  // the project gets what is on the map now; its views, name and note stay
  const save = (id) => work(async () => {
    const p = await whole(id);
    if (now !== id && !confirm(T("save_other", { name: p.name }))) return;
    const c = await contents();
    if (!c.tracks) c.tracks = p.tracks;                              // 🥾 Sledi is switched off: what the project has stays
    if (((!c.drawing.features.length && p.drawing?.features.length) || (!c.tracks.length && p.tracks.length)) && !confirm(T("save_empty", { name: p.name }))) return;
    Object.assign(p, c, { saved: Date.now(), look: viewNow(T("look")) });
    await store(p);
    now = id;
    if (live) M.say(T("saved", { name: p.name }));
  });
  const edit = (id, fn, said) => work(async () => { const p = await whole(id); if (fn(p) === false) return; await store(p); if (live && said) M.say(said); }, true);

  const open = (id) => work(async () => {
    const p = await whole(id), d = await view.ensurePanel("draw");
    await d.ready;
    if (d.unread()) throw new Error(T("drawing_unread"));
    // the drawing shown may be the kept one of the project opened before; only what is on the disk now counts
    const before = now && now !== id ? await api.get(`${AREA}/${now}`).then(cleanProject, () => null) : null, last = before?.drawing ? [before.drawing] : [];
    if (p.drawing && !(d.sameAs(p.drawing)) && !(await d.openDoc(p.drawing, last, p.name))) return;
    now = id; sel = id;
    const lost = [];
    if (p.tracks.length) {
      const t = await view.ensurePanel("tracks").catch(() => null);
      await t?.ready;
      if (!t || t.unread?.()) lost.push(T("tracks_not"));
      else {
        const { add, ids } = newTracks(p.tracks, t.tracks());
        try {
          for (const { id: tid, ...tr } of add) await t.add(tr, tid);
          for (const x of [...t.tracks()]) if (!!x.hidden === ids.includes(x.id)) await t.show(x.id, ids.includes(x.id));
        } catch (e) { console.warn("mapa-projekta", e); lost.push(T("tracks_not")); }
      }
    }
    if (!live) return;
    const m = p.look ? show(p.look) : 0;
    if (m) lost.push(T("missing", { n: m }));
    M.say([T("opened", { name: p.name }), ...lost].join(" "), !!lost.length);
  });
  function show(v) {
    const { view: k, missing } = known(v, { layer: (id) => view.layers.cfg(id), poi: (id) => view.markers.cats.has(id) });
    app.setLayers({ base: k.base || app.get("base"), overlays: k.overlays });
    app.setPoi(k.poi);
    if (k.at && k.view === "3d") bus.emit("view:open", { view: "3d", at: k.at });
    else if (k.at) map.setView([k.at.lat, k.at.lon], k.zoom);
    return missing;
  }

  const addView = (id) => { const p = list.find((x) => x.id === id), label = prompt(T("view_name"), T("view_n", { n: p.views.length + 1 })); if (label?.trim()) edit(id, (x) => { x.views.push(viewNow(label.trim())); }, T("view_added")); };
  async function francViews(id, at) {
    const all = await api.get(FRANC).catch(() => undefined), names = Object.keys(all || {}).filter((k) => cleanView(all[k], k));
    if (!live) return;
    if (all === undefined) { M.say(T("franc_unread"), true); return; }
    if (!names.length) { M.say(T("franc_none")); return; }
    clear(at).append(choice([["", T("franc_which")], ...names.map((n) => [n, n])], "", (n) => { if (n) edit(id, (x) => { x.views.push(cleanView(all[n], n)); }, T("view_added")); }, T("franc_which")));
  }
  const toFile = (id) => work(async () => { const p = await whole(id); saveFile(fileName(p.name), JSON.stringify(p), "application/json"); M.say(T("file_saved")); });
  const fromFile = (f) => work(async () => {
    let p;
    try { p = readFile(await f.text()); } catch (e) { M.say(T(e.message === "newer" ? "newer" : "not_project", { file: f.name }), true); return; }
    await store(p);
    if (live) { sel = p.id; M.say(T("file_read", { name: p.name })); }
  });
  const remove = (p) => { if (confirm(T("remove_ask", { name: p.name }))) work(async () => { await api.del(`${AREA}/${p.id}`); if (now === p.id) now = null; await read(); if (live) M.say(T("removed", { name: p.name })); }); };

  function draw() {
    for (const b of [newB, fileB]) b.disabled = busy;
    if (sel && !list.some((p) => p.id === sel)) sel = null;
    clear(box).append(...(unread ? [note(T("unread"))] : []), ...(list.length ? list.map(one) : [note(T("empty"))]));
  }
  function one(p) {
    const on = p.id === sel, head = h("div", { class: `mk-item${on ? " on" : ""}`, dataset: { project: p.id } },
      h("button", { type: "button", "aria-expanded": String(on), style: "all:unset;cursor:pointer;flex:1;min-width:0", onclick: () => { sel = on ? null : p.id; draw(); } }, h("b", {}, `${now === p.id ? "▶ " : ""}${p.name}`), h("small", {}, T("sum", { shapes: p.shapes, tracks: p.tracks, views: p.views.length, at: when(p.saved) }))),
      btn(T("open"), () => open(p.id), { disabled: busy, primary: now !== p.id }));
    if (!on) return head;
    const title = h("input", { type: "text", value: p.name, maxlength: 80, "aria-label": T("name"), style: "width:100%;box-sizing:border-box", onchange: () => { const v = title.value.trim(); if (v) edit(p.id, (x) => { x.name = v; }); } });
    const about = h("textarea", { rows: 2, maxlength: 4000, placeholder: T("note"), "aria-label": T("note"), style: "width:100%;box-sizing:border-box;margin-top:6px", onchange: () => edit(p.id, (x) => { x.note = about.value; }) });
    about.value = p.note;
    const pick = h("div", {});
    return h("div", { style: "margin-bottom:12px" }, head, title, about,
      row(btn(T("save"), () => save(p.id), { primary: now === p.id, id: "pr-save", title: T("save_tip"), disabled: busy }), btn(T("to_file"), () => toFile(p.id), { id: "pr-file", disabled: busy }), btn(T("remove"), () => remove(p), { id: "pr-remove", disabled: busy })),
      h("div", { style: "margin-top:8px" }, h("b", {}, T("views"))),
      ...p.views.map((v, i) => row(h("button", { type: "button", class: "mk-item", style: "flex:1", dataset: { view: i }, onclick: () => { const m = show(v); M.say(m ? T("missing", { n: m }) : T("view_shown", { name: v.name }), !!m); } }, `🔖 ${v.name}`), btn("✕", () => edit(p.id, (x) => { x.views = x.views.filter((q, j) => j !== i || JSON.stringify(q) !== JSON.stringify(v)); }), { title: T("view_remove"), disabled: busy }))),
      row(btn(T("view_add"), () => addView(p.id), { id: "pr-view", disabled: busy }), btn(T("view_franc"), () => francViews(p.id, pick), { id: "pr-franc", disabled: busy })), pick);
  }
  return {
    open: () => M.ready(read().then(() => { if (live) draw(); }, (e) => { if (live) { M.say(T("failed", { error: e.message }), true); draw(); } })), close() {},
    clear: () => { sel = null; name.value = ""; M.say(); draw(); }, isClear: () => !sel && !name.value,
    precious: () => busy, cmd: {},
    state: () => ({ n: list.length, now, sel, busy }),
  };
}
