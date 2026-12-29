// Tracks (key T; SPEC A "GPX tracks" and "My location and GPS track recording"): import GPX files, record your own
// track from the location of this computer or tablet, and see length, climb, time, speed and a height profile
// (heights from the file, or from the lidar when the file has none). Tracks are kept in /api/store/tracks/<id>.
// A running recording is kept as it goes (trackkeep.js); one that was cut off (window closed) is offered at the next start.
//
// Contract: createPanel(ctx) -> panel; panel.add({name, pts: [{lat, lon, ele?, time?}]}) -> id; panel.tracks();
//   panel.ready: a promise, the kept tracks are read (or the first try failed: said in a message, tried again);
//   panel.unread() -> some kept tracks could not be read yet; panel.onChange(fn): tracks were read, saved or deleted;
//   panel.recording() -> a track is being recorded or not saved yet (it is in tracks() when stopped and saved)

import { h, clear } from "../shell/dom.js";
import { makePanel, failed, fmtLen, profile as lidarProfile, showProfile, download, pickFile } from "./panel.js";
import { parse, readText, toGPX, okLL, fileError } from "./geoio.js";
import { recordingStore } from "./trackkeep.js";
import { counted, fresh, heights, join, mark, measure, segments, speedNow } from "./trackway.js";
import { createAwake, createRoad } from "./roadmode.js";

const RETRY_MS = 3000, RETRY_MAX_MS = 60000;

// A stored track as the panel can show it (break test 22. 12. 2026: one track without points kept the panel shut): only
// points with a place; one with fewer than two is listed so that it can be deleted, but not drawn. null = no track.
export function cleanTrack(tr, key) {
  if (!tr || typeof tr !== "object" || Array.isArray(tr)) return null;
  const pts = (Array.isArray(tr.pts) ? tr.pts : []).filter((p) => p && okLL([p.lat, p.lon]));
  return { ...tr, id: key, name: String(tr.name || ""), color: /^#[0-9a-f]{3,8}$/i.test(tr.color || "") ? tr.color : "#e11d48", pts };
}

const COLOURS = ["#e11d48", "#2563eb", "#7c3aed", "#0891b2", "#16a34a", "#ea580c"];

function stats(pts) {
  const m = measure(pts);
  return { ...m, speed: m.secs ? m.len / m.secs * 3.6 : null };
}
const fmtDur = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };

export function createPanel(ctx) {
  const { L, map, t, api, view } = ctx;
  const T = (k, v) => t(`map.tracks.${k}`, v);
  const layer = L.layerGroup().addTo(map);
  const kept = recordingStore({ api });
  const why = (e) => (e.status ? e.message : t("map.no_reply"));
  let list = [], sel = null;
  let rec = null;                             // {id, pts, watch, keep, stopped?, saving?}: stopped = not saved yet
  let unfinished = [];                        // recordings cut off by a closed window: [{id, pts}]
  let unread = false, wait = RETRY_MS, loadT = null, lookT = null, offered = false;
  const gone = new Set();                     // deleted here: a late answer does not bring it back
  const listeners = new Set(), tell = () => { for (const fn of listeners) fn(); };
  const panel = makePanel({ id: "tracks", title: T("title") });

  let over = false;                           // the mod was switched off
  // ---- »Način za pot« (roadmode.js)
  const R = (k, v) => T(`road.${k}`, v), awake = createAwake({ onChange: () => road.paint() });
  const road = createRoad({ T: R, stop: () => { if (rec && !rec.stopped) record(); }, onClose: () => { remember(); render(); }, read: () => {
    const pts = counted(rec?.pts || []), last = pts.at(-1), now = Date.now(), real = !!last && !last.loose, m = real ? measure(pts) : { len: 0, up: null, gaps: 0 };
    return { kept: rec?.keep.ok() ?? true, len: m.len, up: m.up, gaps: m.gaps, secs: Math.max(0, (now - (Date.parse(rec?.pts[0]?.time || "") || now)) / 1000), speed: speedNow(pts, now, rec?.speed), state: awake.state, late: real ? Math.max(0, (now - Date.parse(last.time)) / 1000) : null, loose: !!rec?.pts.at(-1)?.loose };
  } });
  // this tab knows its own recording: after a reload (a phone throws away a page it has not shown for a while) it goes on without a question
  const KEY = "fapmap-recording";
  const remember = () => { try { if (rec && !rec.stopped) sessionStorage.setItem(KEY, JSON.stringify({ id: rec.id, road: road.isOpen() })); else sessionStorage.removeItem(KEY); } catch { /* it is asked then */ } };
  const mine = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };
  function onRoad() { if (!rec && !record()) return; if (!rec || rec.stopped) return; awake.on(); road.open(); remember(); }
  const seen = () => { if (document.visibilityState === "visible" && rec && !rec.stopped && Date.now() - rec.heard > 15000) { navigator.geolocation.clearWatch(rec.watch); rec.listen(); } };
  document.addEventListener("visibilitychange", seen);
  async function load() {
    clearTimeout(loadT);
    if (over) return;
    let bad = false;
    try {
      const has = (id) => gone.has(id) || list.some((x) => x.id === id);
      const keys = ((await api.get("/api/store/tracks")).keys || []).filter((k) => !has(k));
      const read = await Promise.all(keys.map((k) => api.get(`/api/store/tracks/${k}`).then((d) => cleanTrack(d, k)).catch((e) => { if (e.status !== 404) bad = true; return null; })));
      list = [...list, ...read.filter((tr) => tr && !has(tr.id))].sort((a, b) => (a.id < b.id ? -1 : 1));      // what was added meanwhile stays
    } catch { bad = true; }
    if (over) return;
    if (bad) {
      if (!unread) view.toast(T("not_loaded"), 8000);
      loadT = setTimeout(load, wait);
      wait = Math.min(RETRY_MAX_MS, wait * 2);
    }
    unread = bad;
    draw(); render(); tell();
    await look(true);
  }

  // the recordings left behind; asked again while one may still run somewhere (trackkeep.js)
  async function look(start = false) {
    clearTimeout(lookT);
    if (over) return;
    let got = { found: [], wait: RETRY_MAX_MS };
    try { got = await kept.unfinished(rec ? null : mine().id); } catch { /* asked again */ }
    clearTimeout(lookT);
    if (over) return;
    if (got.wait) lookT = setTimeout(look, got.wait);
    const out = [];
    for (const u of got.found) {
      if (u.id === rec?.id) continue;
      if (u.pts.length > 1 && !holds(list.find((x) => x.id === trackId(u.id)), u)) out.push(unfinished.find((x) => x.id === u.id) || u);
      else kept.remove(u.id).catch(() => {});                  // nothing in it, or saved as a track before the window closed
    }
    unfinished = out;
    const own = mine(), u = own.id && !rec && unfinished.find((x) => x.id === own.id && fresh(x.pts, Date.now()));
    if (u) {
      await finish(u, "go_on");
      if (rec?.id === own.id) { view.toast(T("went_on"), 6000); if (own.road) onRoad(); }
    }
    render();
    if (unfinished.length && !offered) {
      offered = true;
      view.toast(T("unfinished_found"), 9000);
      if (start === true && !panel.isOpen()) view.openPanel("tracks");
    }
  }
  const lastAt = (tr) => Date.parse(counted(tr?.pts || []).at(-1)?.time || "");      // (inexact points are not in the saved track)
  const holds = (saved, u) => lastAt(saved) >= lastAt(u);      // is the whole recording in the saved track
  const trackId = (recId) => `t_${recId}`;                     // the same for every try: saved twice is still one track

  // one line for every part; between them, where nothing was recorded, a thin dotted one
  const lines = (pts) => { const s = segments(pts).map((x) => x.map((p) => [p.lat, p.lon])); return s.length > 1 ? s : s[0]; };
  const gaps = (pts) => pts.forEach((p, i) => { if (p.gap && i) L.polyline([[pts[i - 1].lat, pts[i - 1].lon], [p.lat, p.lon]], { color: "#6b7280", weight: 2, dashArray: "2,7", pane: "vectors" }).bindTooltip(T("gap"), { sticky: true }).addTo(layer); });
  function draw() {
    layer.clearLayers();
    for (const tr of list) {
      if (tr.hidden || tr.pts.length < 2) continue;
      gaps(tr.pts);
      L.polyline(lines(tr.pts), { color: tr.color, weight: tr.id === sel ? 6 : 4, pane: "vectors" })
        .bindTooltip(h("span", {}, tr.name), { sticky: true }).on("click", () => { sel = tr.id; draw(); render(); }).addTo(layer);
    }
    if (rec?.pts.length > 1) gaps(counted(rec.pts));
    if (rec?.pts.length > 1) L.polyline(lines(counted(rec.pts)), { color: "#dc2626", weight: 5, dashArray: "6,6", pane: "vectors" }).addTo(layer);
  }

  async function hideTrack(tr, hide) {
    tr.hidden = hide;
    draw(); render();
    try { await api.put(`/api/store/tracks/${tr.id}`, tr); } catch (e) {        // not kept: as it was before
      failed(ctx)(e);
      if (tr.hidden === hide) { tr.hidden = !hide; draw(); render(); }
    }
  }

  const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  async function add(tr, id = `t_${newId()}`) {
    const doc = { format: "fapmap-track", version: 1, id, name: tr.name || T("track"), color: COLOURS[list.length % COLOURS.length], pts: tr.pts, date: new Date().toISOString() };
    await api.put(`/api/store/tracks/${id}`, doc);
    list = [...list.filter((x) => x.id !== id), doc];
    sel = id;
    draw(); render(); tell();
    return id;
  }

  async function importGpx() {
    for (const f of await pickFile(".gpx,.kml,.geojson,.json")) {
      try {
        const { tracks, features } = parse(await readText(f), f.name);
        const lines = [...tracks, ...features.filter((x) => x.type === "line").map((x) => ({ name: x.name, pts: x.coords.map(([lat, lon]) => ({ lat, lon })) }))];
        if (!lines.length) { view.toast(T("no_tracks", { file: f.name })); continue; }
        for (const tr of lines) await add({ ...tr, name: tr.name || f.name });
      } catch (e) { view.toast(T("import_failed", { file: f.name, error: fileError(e, t) })); }
    }
    const tr = list.find((x) => x.id === sel);
    if (tr?.pts.length > 1) map.fitBounds(L.latLngBounds(tr.pts.map((p) => [p.lat, p.lon])), { padding: [40, 40] });
  }

  function record() {
    if (rec) {
      if (!rec.stopped) {
        navigator.geolocation.clearWatch(rec.watch);
        rec.stopped = true;
        awake.off(); road.close(); remember();
        rec.name = T("recorded", { date: new Date().toLocaleString("sl-SI") });
      }
      return rec.pts.length > 1 ? saveRecorded() : dropRecorded();
    }
    return begin(newId(), []);
  }

  function begin(id, pts) {
    if (!navigator.geolocation) { view.toast(t("map.locate.none")); return false; }
    const now = rec = { id, pts, keep: kept.keeper(id, pts, (e) => { if (!now.stopped) view.toast(T("not_kept", { error: why(e) }), 9000); }) };
    now.heard = Date.now();
    now.listen = () => { now.watch = navigator.geolocation.watchPosition((p) => {
      if (now.stopped) return;
      const q = { lat: p.coords.latitude, lon: p.coords.longitude, ele: p.coords.altitude ?? null, time: new Date(p.timestamp).toISOString() };
      pts.push({ ...q, ...mark(pts, q, p.coords.accuracy) });
      now.heard = Date.now(); now.speed = p.coords.speed;
      now.keep.changed();
      draw(); render(); road.paint();
    }, (e) => {
      if (now.stopped) return;
      view.toast(t("map.locate.denied"));
      if (e?.code === 1 && rec === now) record();              // not allowed: nothing will come, so it stops (what there is, is saved)
    }, { enableHighAccuracy: true }); };
    now.listen();
    remember();
    draw(); render();
    return true;
  }

  // the recording is let go only when it is a saved track; otherwise it stays here (and in the store) for another try
  async function saveRecorded() {
    const now = rec;
    if (now.saving) return;
    now.saving = true;
    render();
    try {
      await add({ name: now.name, pts: counted(now.pts) }, trackId(now.id));
    } catch (e) {
      now.saving = false;
      now.keep.flush();
      view.toast(T("not_saved", { error: why(e) }), 9000);
      render();
      return;
    }
    dropRecorded();
  }

  // say: the user threw it away, so a failure is told; a saved or empty one that stays is taken away later (look)
  function dropRecorded(say = false) {
    rec.keep.remove().catch((e) => { if (say) { view.toast(T("not_dropped", { error: why(e) }), 9000); look(); } });
    rec = null;
    remember();
    draw(); render(); tell();
  }

  // a recording cut off by a closed window: "save" as a track, "go_on" recording it, or "drop" it
  async function finish(u, what) {
    if (u.busy || (what === "drop" && !confirm(T("drop_q", { n: u.pts.length })))) return;
    u.busy = true;
    try {
      const now = await kept.open(u.id, mine().id);                       // another window may have taken it meanwhile
      const saved = now && what !== "drop" ? cleanTrack(await api.get(`/api/store/tracks/${trackId(now.id)}?missing=null`), trackId(now.id)) : null;
      if (!now) view.toast(T("unfinished_gone"));
      else if (holds(saved, now)) {                            // saved in another window: never written over with less
        if (!list.some((x) => x.id === saved.id)) list = [...list, saved];
        await kept.remove(now.id).catch(() => {});
        view.toast(T("unfinished_gone"));
      }
      else if (what === "go_on") { if (rec || !begin(now.id, now.pts)) return; rec.keep.flush(); }
      else {
        if (what === "save") await add({ name: T("recorded", { date: when(now) }), pts: counted(now.pts) }, trackId(now.id));
        await kept.remove(now.id).catch((e) => { if (what === "drop") throw e; });
      }
      unfinished = unfinished.filter((x) => x !== u);
    } catch (e) { view.toast(T(what === "save" ? "not_saved" : "unfinished_failed", { error: why(e) }), 9000); } finally { u.busy = false; }
    draw(); render(); tell();
  }
  const when = (u) => { const d = new Date(u.pts.at(-1)?.time || NaN); return Number.isNaN(+d) ? "" : d.toLocaleString("sl-SI"); };

  function render() {
    if (panel.el.hidden) return;
    const b = panel.body;
    clear(b).append(h("div", { class: "m-row" },
      h("button", { type: "button", class: "m-btn primary", id: "m-tracks-import", onclick: importGpx }, T("import")),
      h("button", { type: "button", class: `m-btn${rec ? " on" : ""}`, id: "m-tracks-record", disabled: !!rec?.saving, onclick: record },
        rec ? T(rec.saving ? "saving" : rec.stopped ? "save_again" : "stop", { n: rec.pts.length }) : `⏺ ${T("record")}`),
      rec?.stopped && !rec.saving && h("button", { type: "button", class: "m-btn", id: "m-tracks-drop", onclick: () => { if (confirm(T("drop_q", { n: rec.pts.length }))) dropRecorded(true); } }, T("drop"))),
      navigator.geolocation && !rec?.stopped && h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-tracks-road", onclick: onRoad }, `🌙 ${R("title")}`)),
      navigator.geolocation && !rec?.stopped && h("small", { class: "muted", id: "m-tracks-stay" }, R("stay")));
    for (const u of unfinished) {
      b.append(h("div", { class: "m-stat", dataset: { unfinished: u.id } }, T("unfinished", { date: when(u), n: u.pts.length })),
        h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn primary", onclick: () => finish(u, "save") }, T("save_track")),
          !rec && h("button", { type: "button", class: "m-btn", onclick: () => finish(u, "go_on") }, T("go_on")),
          h("button", { type: "button", class: "m-btn", onclick: () => finish(u, "drop") }, T("drop"))));
    }
    if (unread) b.append(h("small", { class: "muted", id: "m-tracks-unread", role: "status" }, T("not_loaded")));
    else if (!list.length) b.append(h("small", { class: "muted" }, T("none")));
    b.append(h("ul", { class: "m-list", id: "m-tracks-list" }, list.map((tr) => {
      const ok = tr.pts.length > 1, s = ok ? stats(tr.pts) : null;
      return h("li", { class: tr.id === sel ? "on" : "" },
        h("span", { class: "m-swatch", style: `background:${tr.color}` }),
        h("span", { class: "grow", onclick: () => { sel = tr.id; draw(); render(); } }, `${tr.name} `, h("small", { class: "muted" }, ok ? fmtLen(s.len) : T("no_points"))),
        ok && h("button", { type: "button", title: t("map.draw.zoom_to"), onclick: () => map.fitBounds(L.latLngBounds(tr.pts.map((p) => [p.lat, p.lon])), { padding: [40, 40] }) }, "⌖"),
        ok && h("button", { type: "button", title: t("map.draw.show_hide"), onclick: () => hideTrack(tr, !tr.hidden) }, tr.hidden ? "◌" : "◉"),
        ok && h("button", { type: "button", title: "GPX", onclick: () => download(`${tr.name}.gpx`, toGPX([{ type: "line", name: tr.name, coords: tr.pts.map((p) => (p.gap ? [p.lat, p.lon, p.ele, p.time, true] : [p.lat, p.lon, p.ele, p.time])) }], tr.name), "application/gpx+xml") }, "⤓"),
        h("button", { type: "button", title: t("map.draw.delete"), onclick: async () => {
          if (!confirm(T("delete_q", { name: tr.name }))) return;
          try { await api.del(`/api/store/tracks/${tr.id}`); } catch (e) { failed(ctx)(e); return; }
          gone.add(tr.id); list = list.filter((x) => x !== tr); draw(); render(); tell();
        } }, "🗑"));
    })));
    const tr = list.find((x) => x.id === sel);
    if (tr?.pts.length > 1) {
      const s = stats(tr.pts), prof = h("div");
      b.append(h("div", { class: "m-stat", id: "m-track-stats" }, h("b", {}, tr.name), h("br"),
        `${fmtLen(s.len)}${s.up != null ? ` · ↗ ${Math.round(s.up)} m ↘ ${Math.round(s.down)} m` : ""}${s.secs ? ` · ${fmtDur(s.secs)} · ${s.speed.toFixed(1).replace(".", ",")} km/h` : ""}${s.gaps ? ` · ${T("gaps", { n: s.gaps })}` : ""}`), prof);
      const own = tr.pts.every((p) => p.ele != null);
      const parts = segments(tr.pts), ground = (pts, n) => lidarProfile(api, pts.map((p) => [p.lat, p.lon]), n);
      showProfile(prof, t, parts.length < 2 ? () => (own ? heights(tr.pts) : ground(tr.pts, 500)) : async () => join(own ? parts.map(heights) : await Promise.all(parts.filter((x) => x.length > 1).map((x) => ground(x, Math.max(20, Math.round(500 / parts.length))))), own), own);
    }
  }

  const origOpen = panel.open;
  panel.open = (arg) => { origOpen(arg); render(); };
  panel.add = add;
  panel.tracks = () => list;
  // for 📋 Vklopljeno (view.js): the tracks on the map, and one of them hidden or shown
  panel.onMap = () => list.filter((tr) => !tr.hidden && tr.pts.length > 1).map((tr) => ({ key: tr.id, name: tr.name }));
  panel.show = (id, on) => { const tr = list.find((x) => x.id === id); return tr && hideTrack(tr, !on); };
  panel.unread = () => unread;
  panel.onChange = (fn) => { listeners.add(fn); };
  panel.ready = load();
  panel.recording = () => !!rec;
  panel.unsaved = () => (rec?.pts.length ? T("recording_unsaved") : "");
  // the mod goes off: what was recorded is in the store and is offered as a recording that was cut off (trackkeep.js)
  panel.stop = () => {
    over = true;
    clearTimeout(loadT); clearTimeout(lookT);
    awake.end(); document.removeEventListener("visibilitychange", seen); road.close();
    if (!rec) return;
    navigator.geolocation.clearWatch(rec.watch);
    rec.stopped = true;
    rec.keep.end();
    rec = null;
    remember();                               // (switched off by hand: it does not begin by itself again)
  };
  return panel;
}
