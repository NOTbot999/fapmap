// »Moji kraji« on the map (docs/EXTENSIONS.md, host "map"): the user's own places in one window, for each the weather now and ahead
// (Open-Meteo), what the nearest station measures, the nearest river gauge and the official warnings (ARSO). All read by web/shared/weather.js.
// A source that does not answer is »ni podatka«, never »ni opozoril«. Asked only while the window is open.
//
// Kept: /api/store/moji-kraji/kraji {rev, places: [{id, name, lat, lon, river: "" (the nearest) | station id | "none", quiet?: true (taken over by the app: its forecast is asked for after a press)}]}
// Contract: attach(ctx) -> {open(), close(), add(lat, lon)}; "fapmap:mod-command" {id: "moji-kraji", cmd: "open" | "close"}

import { h, clear } from "/shell/dom.js";
import { makePanel } from "/map/panel.js";
import { keptReader } from "/shared/kept.js";
import * as W from "/shared/weather.js";

const STORE = "/api/store/moji-kraji/kraji", MOST = 20;
const RIVER_KM = 20, STATION_KM = 30, FRESH = 3 * 3600000, AGAIN = 10 * 60000;
const SKY = [[0, "clear", "☀️"], [2, "partly", "⛅"], [3, "cloudy", "☁️"], [48, "fog", "🌫️"], [57, "drizzle", "🌦️"], [67, "rain", "🌧️"], [77, "snow", "🌨️"], [82, "showers", "🌧️"], [86, "snow", "🌨️"], [99, "storm", "⛈️"]];

const age = (at) => { const m = Math.max(1, Math.round((Date.now() - at) / 60000)); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} dni`; };

export function attach(ctx) {
  const { L, map, t, api, bus, view } = ctx, T = (k, v) => t(`moji_kraji.${k}`, v);
  const test = new URLSearchParams(location.search).get("test") === "1";        // a test page never touches the user's places
  const num = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d || 0).toLocaleString("sl-SI", { minimumFractionDigits: d, maximumFractionDigits: d });
  const dist = (v) => num(v, v < 10 ? 1 : 0);
  const clock = (ms) => new Date(ms).toLocaleTimeString("sl-SI", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Ljubljana" });
  const day = (ms) => new Date(ms).toLocaleDateString("sl-SI", { weekday: "short", timeZone: "Europe/Ljubljana" });
  const when = (ms) => (Math.abs(ms - Date.now()) < 18 * 3600000 && day(ms) === day(Date.now()) ? clock(ms) : `${day(ms)} ${clock(ms)}`);
  const sky = (code) => SKY.find((s) => code != null && code <= s[0]) || [0, "unknown", "❔"];
  if (!document.querySelector("link[data-moji-kraji]")) document.head.append(h("link", { rel: "stylesheet", href: new URL("./kraji.css", import.meta.url).href, dataset: { mojiKraji: "1" } }));

  let places = [], loaded = null, ready = false, failed = "", picking = false, job = 0, data = null, stop = null;
  const onMap = L.layerGroup();
  const panel = makePanel({ id: "moji-kraji", title: T("title"), onClose: () => { stopPick(); job++; stop?.(); stop = null; onMap.remove(); } });
  const pickBtn = h("button", { type: "button", class: "m-btn primary", id: "mk-pick", onclick: () => (picking ? stopPick() : startPick()) }, T("pick"));
  const marksBtn = h("button", { type: "button", class: "m-btn", id: "mk-marks", onclick: showMarks }, T("marks"));
  const again = h("button", { type: "button", class: "m-btn", id: "mk-again", title: T("again"), "aria-label": T("again"), onclick: () => ask(true) }, "↻");
  const offered = h("div", { class: "muted", id: "mk-offered", hidden: true }, T("offered")), names = h("datalist", { id: "mk-names" }, h("option", { value: "Dom" }), h("option", { value: "Služba" }));
  const marks = h("div", { id: "mk-marks-list" }), sum = h("div", { role: "status", id: "mk-sum" }), out = h("div", { id: "mk-out" });
  panel.body.dataset.noFlow = "";
  panel.body.append(h("div", { class: "m-row" }, pickBtn, marksBtn, again), marks, offered, sum, out, h("div", { class: "muted", style: { marginTop: "10px", fontSize: "12px" } }, T("source")), names);
  view.panelHost.append(panel.el);
  view.panels.set("moji-kraji", panel);
  const miss = (text) => h("div", { class: "mk-miss" }, text), note = (text) => h("div", { class: "muted" }, text);

  // ↶ ↷ 🗑 ↺: the chosen river gauges (none = the nearest); 🗑 folds the list of marks and ends the picking, the places always stay.
  // ↺ leaves the gauges (first names none): they are saved with the places; ↶ ↷ go through the choices
  const steps = ctx.steps?.({ first: {}, partial: true, get: () => Object.fromEntries(places.filter((p) => p.river).map((p) => [p.id, p.river])),
    set: (rivers) => { change((l) => l.map((p) => ({ ...p, river: rivers[p.id] || "" }))); render(); },
    clear: () => { stopPick(); clear(marks); }, isClear: () => !picking && !marks.firstChild });

  // ------------------------------------------------------------------ the places
  const clean = (d) => (Array.isArray(d?.places) ? d.places : []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).slice(0, MOST)
    .map((p) => ({ id: String(p.id), name: String(p.name || ""), lat: p.lat, lon: p.lon, river: String(p.river || ""), ...(p.quiet ? { quiet: true } : {}) }));
  let base = [], rev = "", waiting = [], saving = null;        // base = the list as it is stored, waiting = the changes not stored yet
  const read = async () => { const d = await api.get(`${STORE}?missing=null`); base = clean(d); rev = String(d?.rev || ""); };
  // the app offers these places in all mods that ask for one (web/shared/places.js); the home chosen there before comes into the list first
  const shared = () => import("/shared/places.js").then((P) => { offered.hidden = false; return P.adoptHome(api); }).catch(() => {});
  window.addEventListener("fapmap:places", (e) => {
    if (e.detail === "moji-kraji" || test || !ready || saving || waiting.length) return;
    read().then(() => { places = base; if (panel.isOpen()) refresh(); }).catch(() => {});
  }, { signal: ctx.signal });
  function load() {
    loaded ||= (test ? Promise.resolve() : shared().then(read)).then(() => { places = base; ready = true; failed = ""; steps?.into(panel.body); }, (e) => { loaded = null; failed = e.message; throw e; });
    return loaded;
  }
  // a change is a function list -> list, so that it can be made again on the list another window has stored meanwhile
  function change(fn) {
    places = fn(places);
    if (test) return;
    waiting.push(fn);
    saving ||= store().catch((e) => view.toast(T("not_saved", { error: e.message }))).finally(() => { saving = null; });
  }
  async function store() {
    let other = false;
    for (let tries = 0; waiting.length;) {
      const n = waiting.length, list = waiting.reduce((l, f) => f(l), base).slice(0, MOST), next = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try { await api.put(`${STORE}?rev=${encodeURIComponent(rev)}`, { rev: next, places: list }); } catch (e) {
        if (e.status !== 409 || ++tries > 3) throw e;
        await read(); other = true;
        continue;
      }
      base = list; rev = next; waiting.splice(0, n);
    }
    window.dispatchEvent(new CustomEvent("fapmap:places", { detail: "moji-kraji" }));
    if (other) { places = base; refresh(); }
  }
  const edit = (id, what) => change((l) => l.map((x) => (x.id === id ? { ...x, ...what } : x)));
  async function add(lat, lon, name) {
    show();
    try { await load(); } catch (e) { view.toast(T("not_read", { error: e.message })); return; }          // never write over a list that was not read
    if (places.length >= MOST) { view.toast(T("full", { n: MOST })); return; }
    const p = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name || T("place_n", { n: places.length + 1 }), lat: +lat.toFixed(6), lon: +lon.toFixed(6), river: "" };
    change((l) => [...l, p]);
    render();
    if (!name) {
      ctx.fetchJson(`https://nominatim.openstreetmap.org/reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&format=json&addressdetails=1&zoom=14&accept-language=sl`, 30 * 86400).then((r) => {
        const a = r?.address || {}, found = a.hamlet || a.village || a.suburb || a.town || a.city || a.municipality;
        const box = out.querySelector(`[data-id="${p.id}"] input`);
        if (!found || places.find((x) => x.id === p.id)?.name !== p.name || (box && box.value !== p.name)) return;      // the user has written a name meanwhile
        edit(p.id, { name: found });
        if (box) box.value = found;
        named();
      }).catch(() => {});
    }
    await refresh();
  }
  async function showMarks() {
    if (marks.firstChild) { clear(marks); return; }
    let doc = null;
    try { doc = test ? null : await api.get("/api/store/map/drawing?missing=null"); } catch (e) { clear(marks).append(miss(T("not_read", { error: e.message }))); return; }
    const mine = (doc?.features || []).filter((f) => f?.type === "marker" && Number.isFinite(f.coords?.[0]) && Number.isFinite(f.coords?.[1]));
    clear(marks).append(mine.length ? h("div", { class: "m-row", style: { flexWrap: "wrap" } }, ...mine.slice(0, 40).map((f) =>
      h("button", { type: "button", class: "m-btn", onclick: (e) => { e.currentTarget.disabled = true; add(f.coords[0], f.coords[1], f.name || T("mark")); } }, `➕ ${f.name || T("mark")}`))) : note(T("no_marks")));
    steps?.note();
  }

  // ------------------------------------------------------------------ picking on the map
  const onPick = (e) => { stopPick(); add(e.latlng.lat, e.latlng.lng); };
  const onEsc = (e) => { if (e.key === "Escape" && !e.cancelBubble && (view.myTurn?.() ?? true)) { e.stopPropagation(); stopPick(); } };      // other mods may wait for a click too: one Esc ends one of them (cancelBubble: another has taken it)
  function startPick() {
    view.panels.get("draw")?.cancel?.();               // one tool at a time
    picking = true; pickBtn.textContent = T("pick_stop"); pickBtn.classList.add("on");
    view.setTool(true); map.on("click", onPick);
    window.addEventListener("keydown", onEsc, true);
    view.toast(T("pick_hint"));
  }
  function stopPick() {
    if (!picking) return;
    picking = false; pickBtn.textContent = T("pick"); pickBtn.classList.remove("on");
    view.setTool(false); map.off("click", onPick);
    window.removeEventListener("keydown", onEsc, true);
    steps?.note();
  }

  // ------------------------------------------------------------------ the data: each source by itself, shown when it comes
  async function refresh(now = false) {
    const mine = ++job, sent = places.filter((p) => !p.quiet), key = sent.map((p) => `${p.lat},${p.lon}`).join(";");
    if (!places.length) { render(); return; }
    data = { ...(data?.key === key ? data : { ...data, forecast: undefined }), key };
    render();
    const ttl = now ? 30 : 600, put = (k, v) => { if (mine === job) { data[k] = v; render(); } };
    const ask = await keptReader(ctx, api);
    if (mine !== job) return;
    // since: when the oldest of the answers was given; a kept one without a word may be up to its ttl old
    let fresh = !ask.offline, since = Infinity;
    const get = async (url, keep) => { const r = await ask(url, keep); if (r.saved || !r.at) fresh = false; else since = Math.min(since, r.at); return r; };
    const lost = () => { fresh = false; return null; };
    const texts = (urls, parse) => Promise.all(urls.map((u) => get(u, ttl).then((r) => ({ v: parse(r.text), saved: r.saved })).catch(lost)));
    await Promise.all([
      !sent.length ? null : get(W.forecastUrl(sent), now ? 300 : 1800).then((r) => { const d = [JSON.parse(r.text)].flat(); if (mine === job) Object.assign(data, { saved: r.saved, seen: r.at }); put("forecast", d.length === sent.length ? d : lost()); }).catch(() => put("forecast", lost())),
      texts(W.ARSO_URLS, W.parseArso).then((r) => put("stations", r.some((x) => x?.v.length) ? W.mergeStations(r[0]?.v || [], r[1]?.v || []) : lost())),
      texts([W.RIVERS_URL], W.parseRivers).then(([r]) => put("rivers", r?.v.length ? r.v : lost())),
      texts(W.WARNING_URLS, W.parseWarnings).then((r) => put("warnings", r.map((x) => (x?.v ? { ...x.v, saved: x.saved } : lost())))),
    ]);
    if (mine === job) { data.at = fresh && Number.isFinite(since) ? since : null; render(); }
  }

  // ------------------------------------------------------------------ the window
  const nth = (p) => places.filter((x) => !x.quiet).indexOf(p);          // its place in the forecast
  function weather(p) {
    if (p.quiet) return [note(T("quiet")), h("button", { type: "button", class: "m-btn", onclick: () => { change((l) => l.map(({ quiet, ...x }) => (x.id === p.id || !quiet ? x : { ...x, quiet }))); refresh(); } }, T("quiet_ask"))];
    if (data?.forecast === undefined) return [note(T("loading"))];
    const f = data.forecast && W.parseForecast(data.forecast, Date.now())[nth(p)];
    if (!f) return [miss(T("no_forecast"))];
    const s = sky(f.now.code), n = f.next, st = data.stations && W.nearest(data.stations, p.lat, p.lon).find((x) => x.t != null && x.at != null && Date.now() - x.at < FRESH);
    return [
      data.saved ? miss(data.seen ? T("forecast_age", { age: age(data.seen) }) : T("forecast_saved")) : "",
      h("div", { class: "mk-now" }, `${s[2]} `, h("b", {}, `${num(f.now.t)} °C`), ` ${T(`sky_${s[1]}`)}${f.now.wind == null ? "" : ` · ${T("wind", { w: num(f.now.wind) })}`}`),
      h("div", {}, T("next", { min: num(n.min), max: num(n.max), rain: num(n.rain ?? 0, 1), gust: num(n.gust ?? 0) })),
      n.storm ? miss(T("storm", { at: when(n.storm) })) : "",
      h("div", { class: "mk-days" }, ...f.days.slice(0, 3).map((d) => h("span", { title: T(`sky_${sky(d.code)[1]}`) }, `${day(d.at)} ${sky(d.code)[2]}`, h("br"), `${num(d.min)} / ${num(d.max)} °C`, h("br"), `${num(d.rain ?? 0, 1)} mm`))),
      data.stations === undefined ? "" : st && st.km <= STATION_KM ? note(T("measured", { name: st.name, km: dist(st.km), alt: num(st.alt ?? 0), t: num(st.t, 1), at: when(st.at) })) : note(T("no_station")),
    ];
  }
  function river(p) {
    if (data?.rivers === undefined) return [];
    if (!data.rivers) return [miss(T("no_rivers"))];
    const near = W.nearest(data.rivers, p.lat, p.lon), list = near.filter((r) => r.km <= RIVER_KM).slice(0, 8), own = near.find((r) => r.id === p.river);
    if (own && !list.includes(own)) list.push(own);
    if (!list.length) return [note(T("no_river_near", { km: RIVER_KM }))];
    const r = p.river === "none" ? null : own || list[0];
    const pick = h("select", { "aria-label": T("river_pick"), onchange: (e) => { edit(p.id, { river: e.target.value }); e.target.blur(); render(); } },
      ...list.map((x) => h("option", { value: x.id }, `${x.river} – ${x.name} (${dist(x.km)} km)`)), h("option", { value: "none" }, T("river_none")));
    pick.value = r ? r.id : "none";
    const old = r && (r.at == null || Date.now() - r.at > FRESH);
    return [h("div", {}, "🌊 ", pick), ...(r ? [h("div", {}, [r.flow == null ? "" : T("flow", { v: num(r.flow, r.flow < 10 ? 1 : 0) }), r.level == null ? "" : T("level", { v: num(r.level) }), r.temp == null ? "" : T("water_t", { v: num(r.temp, 1) }), r.usual].filter(Boolean).join(" · ") || T("no_value")),
      old ? miss(T("river_old", { at: r.at == null ? "?" : new Date(r.at).toLocaleString("sl-SI") })) : r.high ? h("div", { class: `mk-warn l${r.high + 1}` }, T("river_high", { n: r.high })) : r.high === null ? note(T(r.marked ? "river_no_flow" : "river_no_marks")) : ""] : [])];
  }
  const alerts = (p) => (data?.warnings ? W.warningsAt(data.warnings, p.lat, p.lon, Date.now()) : null);
  function warnings(a) {
    if (!a) return [note(T("loading_warnings"))];
    if (a.state === "outside") return [note(T("outside"))];
    if (a.state === "unknown") return [miss(T("no_warnings_data"))];
    if (a.partial || a.old) return [a.partial ? miss(T("warnings_part")) : "", a.old ? miss(T("warnings_old", { at: new Date(a.sent).toLocaleString("sl-SI") })) : "", ...a.items.map(warn)];
    return a.items.length ? a.items.map(warn) : [note(T("no_warnings", { area: a.area, at: when(a.sent) }))];
  }
  const warn = (w) => h("div", { class: `mk-warn l${w.level}` }, h("b", {}, T("warning", { what: w.what, n: w.level })), h("div", {}, `${T("from_to", { from: when(w.from), to: when(w.to) })} ${T("area", { area: w.area })}`), w.text ? h("div", {}, w.text) : "");
  const highRiver = (p) => { const r = data?.rivers && p.river !== "none" && (data.rivers.find((x) => x.id === p.river) || W.nearest(data.rivers, p.lat, p.lon).find((x) => x.km <= RIVER_KM)); return r && r.at != null && Date.now() - r.at <= FRESH ? r.high || 0 : 0; };

  // the cards are not made anew while the user writes, chooses or presses a button in them: that would take it from under his hands
  let pressing = false, late = false;
  const catchUp = () => setTimeout(() => { if (late) render(); });
  out.addEventListener("focusout", catchUp);
  out.addEventListener("pointerdown", () => { pressing = true; });
  for (const e of ["pointerup", "pointercancel"]) window.addEventListener(e, () => { if (pressing) setTimeout(() => { pressing = false; catchUp(); }); }, { signal: ctx.signal });
  function render() {
    late = pressing || (out.contains(document.activeElement) && ["INPUT", "SELECT"].includes(document.activeElement.tagName));
    if (late) { summary(); return; }
    if (!ready) { clear(out).append(failed ? miss(T("not_read", { error: failed })) : note(T("loading_places"))); sum.textContent = ""; return; }
    const held = out.contains(document.activeElement) ? [document.activeElement.closest("[data-id]")?.dataset.id, document.activeElement.getAttribute("aria-label")] : null;
    clear(out).append(...(places.length ? places.map((p) => {
      const a = alerts(p), worst = level(p);
      const name = h("input", { type: "text", maxlength: "60", list: "mk-names", value: p.name, "aria-label": T("name"), onchange: (e) => { const v = e.target.value.trim() || p.name; e.target.value = v; edit(p.id, { name: v }); named(); } });
      name.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") name.blur(); });
      return h("section", { class: `mk-card mk-l${worst}`, dataset: { id: p.id }, "aria-label": p.name },
        h("div", { class: "mk-head" }, name,
          h("button", { type: "button", class: "m-btn", title: T("go"), "aria-label": T("go"), dataset: { savedPlaces: "1" }, onclick: () => map.setView([p.lat, p.lon], Math.max(map.getZoom(), 14)) }, "📍"),
          h("button", { type: "button", class: "m-btn", title: T("delete"), "aria-label": T("delete"), onclick: () => { if (!confirm(T("delete_q", { name: p.name }))) return; change((l) => l.filter((x) => x.id !== p.id)); refresh(); } }, "🗑")),
        ...warnings(a), ...weather(p), h("div", { class: "mk-river" }, ...river(p)));
    }) : [note(T("empty"))]));
    if (held) [...out.querySelectorAll(`[data-id="${held[0]}"] [aria-label]`)].find((x) => x.getAttribute("aria-label") === held[1])?.focus({ preventScroll: true });
    summary();
    drawMap();
  }
  const level = (p) => Math.max(alerts(p)?.items[0]?.level || 1, highRiver(p) ? highRiver(p) + 1 : 1);
  function summary() {
    if (!places.length || !data?.warnings) { sum.textContent = ""; return; }
    const bad = places.filter((p) => level(p) > 1).map((p) => p.name);
    const silent = places.some((p) => { const a = alerts(p); return a.state !== "known" || a.old || a.partial; });      // »none« only when it is known for every place
    sum.textContent = [bad.length ? T("sum_bad", { names: bad.join(", ") }) : silent ? "" : T("sum_ok"), silent ? T("sum_silent") : "", data.at ? T("asked", { at: clock(data.at) }) : ""].filter(Boolean).join(" ");
  }
  function named() {
    for (const p of places) out.querySelector(`[data-id="${p.id}"]`)?.setAttribute("aria-label", p.name);
    summary(); drawMap();
  }
  function drawMap() {
    onMap.clearLayers();
    const sent = places.filter((p) => !p.quiet), f = data?.forecast && data.forecast.length === sent.length ? W.parseForecast(data.forecast, Date.now()) : [];
    places.forEach((p, _n, _l, i = nth(p)) => L.marker([p.lat, p.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: "", iconSize: [0, 0], html: h("div", { class: "mk-pin" }, `${p.name}${f[i] ? ` ${sky(f[i].now.code)[2]} ${num(f[i].now.t)}°` : ""}`) }) }).addTo(onMap));
  }

  // ------------------------------------------------------------------ open, close, commands
  function show() {
    if (panel.isOpen()) return;
    view.closeOthers(panel);
    panel.open();
    onMap.addTo(map);
    stop?.();
    stop = ctx.every(() => { if (panel.isOpen()) ask(); }, AGAIN);
  }
  async function open() {
    show();
    await ask();
  }
  // the list first (again, when it could not be read), then the weather
  async function ask(now = false) {
    render();
    try { await load(); } catch { render(); return; }
    await refresh(now);
  }
  view.fab.add({ id: "moji-kraji", text: "🏡", label: T("title"), onClick: () => (panel.isOpen() ? panel.close() : open()) });
  // »Kaj je tukaj?« (#m-here, web/map/view.js)
  map.on("popupopen", ({ popup }) => {
    const btns = popup.getElement()?.querySelector("#m-here .m-pop-btns");
    if (!btns || btns.querySelector(".mk-here")) return;
    const ll = popup.getLatLng();
    btns.append(h("button", { type: "button", class: "m-btn mk-here", onclick: (e) => { e.stopPropagation(); map.closePopup(popup); add(ll.lat, ll.lng); } }, `🏡 ${T("here")}`));
  });
  const COMMANDS = { open: () => { bus.emit("view:open", { view: "map" }); open(); }, close: () => panel.close() };
  const run = (d) => { if (Object.hasOwn(COMMANDS, d.cmd)) COMMANDS[d.cmd](); };
  window.addEventListener("fapmap:mod-command", (e) => { if (e.detail?.id === "moji-kraji") run(e.detail); }, { signal: ctx.signal });
  globalThis.__mojiKrajiMap = true;                    // from now on commands come here (shell/hook.js keeps an earlier one)
  if (globalThis.__mojiKrajiCmd) run(globalThis.__mojiKrajiCmd);
  globalThis.__mojiKrajiCmd = null;
  return { open, add, close: () => panel.close() };
}

// switched off: the panel, its layers and listeners go with the scope of the app (docs/EXTENSIONS.md)
export function detach() {
  delete globalThis.__mojiKrajiMap;
  for (const b of document.querySelectorAll(".mk-here")) b.remove();              // its button in an open popup
}
