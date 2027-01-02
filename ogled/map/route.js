// Navigation (key N; SPEC A "Navigation"): a route for walking, bike or car between A, B and stops, with length,
// time, climb and a lidar height profile. BRouter (walking: hiking-mountain, bike: trekking, road bike: fastbike,
// car: car-fast) with up to 3 alternatives; OSRM for the car when BRouter fails. The car also gets the way over gravel
// and forest roads, "kolovozi" (OSM highway=track): BRouter "car-vario" with use_offroad=1, marked ⚠ – every car
// profile leaves tracks out, even the solid ones (tracktype=grade1), so a car stopped 262 m short of B although a
// grade1 track leads there, and a 2 km way came out as a 37 km detour (user 2026-12-19). Its time is counted here
// from the way's tags (BRouter's time for tracks is far too long: 99 min for 2 km); the panel names the worst track. All ways are listed in the panel (Pot 1, 2, … with length and time; a click picks
// one), as in the old Franc Map, and drawn on the map, each in its own colour (a click picks it there too).
// Other DIRECTIONS (user 2026-12-19: "if the ways go far round, let them at least go in different directions"): BRouter's
// own alternatives were three nearly equal detours, so the 2nd and 3rd way are asked with a no-go circle on the far
// part of the ways before (diverse(): the point of a way farthest from A and B; nogos=lon,lat,radius), and a way that
// runs mostly over another one is left out. The last metres: when the road ends short of A or B (rough tracks grade
// 4–5 and paths are not for a car), that part is drawn dashed as a walk and the panel says how far it is. Walking time: web/shared/walk.js
// (4 km/h, climbs and descents; the heights are BRouter's). Points come from map clicks ("Izberi na karti"), the search box or the right-click menu.
// With four points and more: "Najboljši vrstni red" (order.js) puts the stops into the shortest order; "Točke iz risbe" takes
// the markers of a layer of Risanje as stops.
// The last route is kept in /api/store/map/route.
//
// Contract: createPanel(ctx) -> panel; panel.open({from: [lat, lon]} | {to: [lat, lon]} | undefined); panel.result

import { h, clear } from "../shell/dom.js";
import { makePanel, fmtLen, profile as lidarProfile, showProfile as profileIn, download } from "./panel.js";
import { parseCoords } from "./search.js";
import { toGPX } from "./geoio.js";
import { bestOrder, orderLength } from "./order.js";
import { hours, lineHours } from "../shared/walk.js";
import { placeRow, toSee } from "../shared/places.js";

const STORE = "/api/store/map/route";
const MOST_STOPS = 40;               // more points make an address the route server refuses
const LONGER = 1.4;                  // another road way at most this many times the shortest one (no far round-trips)
const PROFILES = [
  { id: "foot", em: "🥾", brouter: "hiking-mountain" }, { id: "bike", em: "🚲", brouter: "trekking" },
  { id: "road", em: "🚴", brouter: "fastbike" }, { id: "car", em: "🚗", brouter: "car-fast" },
];
// every way its own colour, on the map and as a dot in the list (grey was hard to see, user 2026-12-19)
const ALT_COLOURS = ["#2563eb", "#a855f7", "#06b6d4", "#16a34a", "#e11d48"];
const metres = (p, q) => Math.hypot((p[0] - q[0]) * 111320, (p[1] - q[1]) * 111320 * Math.cos((p[0] * Math.PI) / 180));
// the point of a way farthest from both ends (where a detour turns), or null
export function farPoint(pts, A, B) {
  let best = null;
  for (const p of pts) { const d = Math.min(metres(p, A), metres(p, B)); if (!best || d > best.d) best = { p, d }; }
  return best;
}
// how much of way a runs on way b (share of a's points within 60 m of b; every 4th point is enough)
export function overlap(a, b) {
  const s = a.filter((_, i) => i % 4 === 0);
  if (!s.length) return 0;
  let n = 0;
  for (const p of s) if (b.some((q) => Math.abs(q[0] - p[0]) < 0.0006 && metres(p, q) < 60)) n++;
  return n / s.length;
}
// a car's time over a way from BRouter's per-segment tags (messages: lon, lat, ele, distance, …, WayTags): km/h by
// road kind; tracks by how solid they are (grade1 solid gravel … grade5 soft ground). -> {seconds, worst, trackMeters}
const KMH = { motorway: 110, motorway_link: 60, trunk: 80, trunk_link: 50, primary: 70, primary_link: 40, secondary: 60,
  secondary_link: 40, tertiary: 50, tertiary_link: 35, unclassified: 35, residential: 30, living_street: 15, service: 20 };
const TRACK_KMH = { grade1: 30, grade2: 20, grade3: 12, grade4: 7, grade5: 5 };
export function gravelTime(messages) {
  if (!Array.isArray(messages) || messages.length < 2) return {};
  const head = messages[0], iD = head.indexOf("Distance"), iT = head.indexOf("WayTags");
  if (iD < 0 || iT < 0) return {};
  let seconds = 0, worst = null, trackMeters = 0;
  for (const row of messages.slice(1)) {
    const d = +row[iD] || 0, tags = String(row[iT] || "");
    const hw = (tags.match(/highway=(\w+)/) || [])[1] || "", tt = (tags.match(/tracktype=(grade\d)/) || [])[1] || "";
    let kmh = KMH[hw] || 20;
    if (hw === "track") {
      kmh = TRACK_KMH[tt] || 10;
      trackMeters += d;
      const g = tt || "grade3";
      if (!worst || g > worst) worst = g;
    }
    seconds += d / (kmh / 3.6);
  }
  return { seconds, worst, trackMeters };
}

// why no way came, in words that say what to do: no connection, no way for this kind of travel, or the service did not manage it now
export function whyNot(e, T) {
  if (e?.status === 504 || e?.status === 502 && /no network/.test(e.message)) return T("failed_offline");
  if (e && !e.status && !(e instanceof TypeError || e instanceof SyntaxError) || /island|no track|not mapped/i.test(e?.body || "")) return T("failed_no_way");
  return T("failed_busy");
}

// {seconds, descend (m | null: the heights are not known, then only the climb counts)} of a walk over a way of brouter()
export function walkTime({ pts, z = [], meters, ascend }) {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + metres(pts[i - 1], pts[i]));
  const k = meters / s[s.length - 1] || 1, t = z.length === pts.length ? lineHours(s.map((v) => v * k), z) : null, ends = z.filter(Number.isFinite);
  return t === null ? { seconds: hours(meters, ascend || 0, 0) * 3600, descend: null } : { seconds: t * 3600, descend: Math.max(0, (ascend || 0) - (ends[ends.length - 1] - ends[0])) };
}
const fmtDur = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };

export function createPanel(ctx) {
  const { L, map, t, api, view, bus } = ctx;
  const T = (k, v) => t(`map.route.${k}`, v);
  const layer = L.layerGroup().addTo(map), wpLayer = L.layerGroup().addTo(map);
  // rows[i] belongs to wps[i] and goes with it when stops are added, removed or turned round: {text: what is typed and not found yet, ask: the search under way}
  let rows = [{}, {}], painting = false;
  let wps = [null, null], prof = "foot", result = null, picking = null, busy = false, err = "", seq = 0, end = "last", before = null, drawn = null;
  const panel = makePanel({ id: "route", title: T("title"), onClose: () => stopPick() });

  let touched = false;                  // a point was set before the saved way came (»Pot do sem« starts this tool)
  api.get(STORE).then((r) => { if (r?.wps && !touched) { all(r.wps); prof = r.profile || prof; end = ["last", "any", "start"].includes(r.end) ? r.end : end; drawWps(); if (ready()) compute({ fit: false }); } }).catch(() => {});
  const all = (list) => { wps = list; rows = list.map(() => ({})); };
  const put = (i, at) => { wps[i] = at; Object.assign(rows[i], { text: undefined, ask: undefined, none: undefined, name: undefined }); };                 // a new place: what was typed or asked there no longer counts
  const persist = () => api.put(STORE, { wps, profile: prof, end }).catch(() => {});
  const ready = () => wps.filter(Boolean).length >= 2;
  const label = (i) => (i === 0 ? "A" : i === wps.length - 1 ? "B" : String(i));

  function drawWps() {
    wpLayer.clearLayers();
    wps.forEach((w, i) => {
      if (!w) return;
      const row = rows[i];                                 // (a stop added meanwhile moves the others)
      const col = i === 0 ? "#16a34a" : i === wps.length - 1 ? "#dc2626" : "#f59e0b";
      L.marker(w, { draggable: true, pane: "top", icon: L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 11],
        html: `<div class="m-st" style="width:22px;height:22px;background:${col};font-size:11px">${label(i)}</div>` }) })
        .on("dragend", (e) => { const ll = e.target.getLatLng(), k = rows.indexOf(row); if (k < 0) return; put(k, [ll.lat, ll.lng]); changed(); }).addTo(wpLayer);
    });
  }

  function empty() { const was = wps; stopPick(); all([null, null]); result = null; layer.clearLayers(); changed(); return () => { all(was); changed(); }; }      // -> brings it back
  function changed(keep = false) { touched = true; if (!keep) before = null; persist(); drawWps(); if (ready()) compute(); else { seq++; busy = false; result = null; layer.clearLayers(); tell(); render(); } }

  // the stops in the shortest order; a round starts and ends in A
  function order() {
    const pts = wps.filter(Boolean), was = [...wps], round = pts.length > 2 && metres(pts[0], pts[pts.length - 1]) < 1;      // already a round: the end is A again
    const stops = round ? pts.slice(0, -1) : pts, how = round ? "start" : end, o = bestOrder(stops, how);
    const long = orderLength(stops, stops.map((_, i) => i), how), short = orderLength(stops, o, how);
    if (o.every((x, i) => x === i) && how !== "start") { view.toast(T("order_same")); return; }
    const best = o.map((i) => stops[i]);
    if (how === "start") best.push([...best[0]]);
    stopPick();
    all(best);
    changed(true);
    before = was;
    render();
    view.toast(T(long - short > 1 ? "order_done" : "order_same", { len: fmtLen(Math.max(0, long - short)) }));
  }
  async function fromDrawing() {
    if (drawn) { drawn = null; render(); return; }
    const p = await view.ensurePanel("draw");
    await p.ready;
    if (p.unread()) { view.toast(T("drawing_unread")); return; }
    const d = p.doc;
    drawn = (d?.layers || []).map((l) => ({ name: l.name, pts: d.features.filter((f) => f.type === "marker" && f.layer === l.id).map((f) => [f.coords[0], f.coords[1]]) })).filter((l) => l.pts.length);
    render();
  }
  function addStops(pts) {
    const had = wps.filter(Boolean), stops = [...had, ...pts.filter((p) => !had.some((q) => metres(p, q) < 1))];
    if (stops.length > MOST_STOPS) view.toast(T("too_many", { n: MOST_STOPS }));
    const list = stops.slice(0, MOST_STOPS);
    while (list.length < 2) list.push(null);
    stopPick();
    all(list);
    drawn = null;
    changed();
  }

  // from Slovenija 3D (route3d.js): pick a way, set A / B there, open this panel on the map
  bus?.on("route:pick", ({ i }) => { if (result && result.alts[i]) pick(i); });
  bus?.on("route:set", ({ which, lat, lon }) => { put(which === "A" ? 0 : wps.length - 1, [lat, lon]); changed(); });
  bus?.on("route:edit", () => panel.open());

  async function brouter(points, profileName, alt, extra = {}, nogos = [], params = "") {
    const lonlats = points.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join("|");
    const ng = nogos.length ? `&nogos=${nogos.map((n) => `${n[1].toFixed(5)},${n[0].toFixed(5)},${Math.round(n[2])}`).join("|")}` : "";
    const geo = await view.fetchJson(`https://brouter.de/brouter?lonlats=${lonlats}&profile=${profileName}&alternativeidx=${alt}&format=geojson${ng}${params}`, 30 * 86400);
    const f = geo?.features?.[0];
    if (!f) throw new Error(T("no_route"));
    const out = { pts: f.geometry.coordinates.map((c) => [c[1], c[0]]), z: f.geometry.coordinates.map((c) => c[2]), meters: +f.properties["track-length"] || 0,
      seconds: +f.properties["total-time"] || 0, ascend: +f.properties["filtered ascend"] || null, ...extra };
    // any car way that uses tracks (also one pushed off the roads by a no-go circle) gets the time counted here
    if (profileName.startsWith("car")) {
      const g = gravelTime(f.properties.messages);
      const slow = out.seconds > 0 && out.meters / out.seconds < 15 / 3.6;     // BRouter's own penalty (access, surface)
      if (extra.gravel || g.trackMeters > 50 || slow) Object.assign(out, g.seconds ? g : {}, { gravel: true });
    }
    return out;
  }

  async function osrm(points) {
    const d = await view.fetchJson(`https://router.project-osrm.org/route/v1/driving/${points.map((p) => `${p[1]},${p[0]}`).join(";")}?overview=full&geometries=geojson`, 30 * 86400);
    const r = d.routes?.[0];
    if (!r) throw new Error(T("no_route"));
    return { pts: r.geometry.coordinates.map((c) => [c[1], c[0]]), meters: r.distance, seconds: r.duration, ascend: null };
  }

  // fit: false = the last route put back at the start: the map stays where it is
  async function compute({ fit = true } = {}) {
    const my = ++seq, mode = prof;             // an answer for older points or another profile is thrown away
    const pts = wps.filter(Boolean), p = PROFILES.find((x) => x.id === mode);
    busy = true; err = ""; render();
    const gravelAsk = mode === "car" ? brouter(pts, "car-vario", 0, { gravel: true }, [], "&profile:use_offroad=1").catch((e) => ({ error: e })) : null;
    let alts = await diverse(pts, p.brouter);
    if (gravelAsk) alts.push(await gravelAsk);                                     // also over gravel and forest roads
    if (my !== seq) return;
    const firstErr = alts.find((a) => a.error)?.error;
    alts = alts.filter((a) => !a.error && a.pts.length > 1);
    alts = alts.filter((a, i) => alts.findIndex((b) => Math.abs(b.meters - a.meters) < 30) === i);
    alts = alts.filter((a, i) => !alts.slice(0, i).some((b) => overlap(a.pts, b.pts) > 0.85));   // not the same way again
    // the gravel way only when it is really other than the road ways (clearly shorter); listed after them
    // and no way far round: other directions, but at most LONGER × the shortest road way (user 2026-12-19)
    let road = alts.filter((a) => !a.gravel);
    if (road.length) { const best = Math.min(...road.map((r) => r.meters)); road = road.filter((r) => r.meters <= LONGER * best); }
    alts = road.concat(alts.filter((a) => a.gravel && (!road.length || a.meters < 0.8 * Math.min(...road.map((r) => r.meters)))));
    if (!alts.length && mode === "car") { try { alts = [await osrm(pts)]; } catch { /* nothing more to try */ } }
    if (my !== seq) return;
    busy = false;
    if (!alts.length) { result = null; layer.clearLayers(); tell(); err = whyNot(firstErr, T); render(); return; }
    for (const a of alts) if (mode === "foot") Object.assign(a, walkTime(a));
    result = { alts, sel: 0 };
    lastMetres(pts, alts);
    drawRoute();
    if (fit) map.fitBounds(L.latLngBounds(alts[0].pts), { padding: [60, 60], maxZoom: 16 });
    render();
  }

  // the 2nd and 3rd way: a no-go circle where the ways before went farthest from A and B (other directions)
  async function diverse(pts, profileName) {
    if (pts.length !== 2) return [await brouter(pts, profileName, 0).catch((e) => ({ error: e }))];
    const out = [], nogos = [];
    for (let k = 0; k < 3; k++) {
      const a = await brouter(pts, profileName, 0, {}, nogos).catch((e) => ({ error: e }));
      if (a.error) { if (!k) out.push(a); break; }
      out.push(a);
      const far = farPoint(a.pts, pts[0], pts[1]);
      if (!far || far.d < 400) break;                       // the way stays near A and B: nothing to turn away from
      nogos.push([far.p[0], far.p[1], Math.min(3000, far.d * 0.45)]);
    }
    return out;
  }

  // the walk from where the road ends to A / B (a car cannot use rough tracks and paths): computed once per way
  async function lastMetres(pts, alts) {
    const A = pts[0], B = pts[pts.length - 1];
    await Promise.all(alts.map(async (a) => {
      a.walks = [];
      for (const [from, to] of [[A, a.pts[0]], [a.pts[a.pts.length - 1], B]]) {
        const gap = metres(from, to);
        if (gap < 40) continue;
        if (gap > 1500) { a.walks.push({ pts: [from, to], meters: gap, straight: true }); continue; }   // not "the last metres"
        // a walk that goes far round (no path there) is not the "last metres": then just the straight gap
        let w = null;
        try { w = await brouter([from, to], "hiking-mountain", 0); } catch { /* the straight gap below */ }
        a.walks.push(w && w.meters <= 2 * gap + 300 ? { pts: w.pts, meters: w.meters } : { pts: [from, to], meters: gap, straight: true });
      }
    }));
    if (result?.alts === alts) { drawRoute(); render(); }
  }

  // 🧭 the ways for Slovenija 3D (web/terrain3d/route3d.js): the same colours, the chosen one, the walks, A and B
  function tell() {
    const pts = wps.filter(Boolean);
    bus?.emit("route:shown", result ? { sel: result.sel, A: pts[0], B: pts[pts.length - 1],
      alts: result.alts.map((a, i) => ({ pts: a.pts, colour: ALT_COLOURS[i % ALT_COLOURS.length], gravel: !!a.gravel, name: altName(i),
        len: fmtLen(a.meters), time: fmtDur(a.seconds), walks: (a.walks || []).map((w) => w.pts) })) } : { alts: [], A: pts[0] || null, B: pts.length > 1 ? pts[pts.length - 1] : null });
  }

  function drawRoute() {
    layer.clearLayers();
    tell();
    if (!result) return;
    result.alts.forEach((a, i) => {
      if (i === result.sel) return;
      L.polyline(a.pts, { color: ALT_COLOURS[i % ALT_COLOURS.length], weight: 4, opacity: 0.75, pane: "vectors", dashArray: a.gravel ? "8 6" : null })
        .on("click", () => pick(i))
        .bindTooltip(`${altName(i)} · ${fmtLen(a.meters)} · ${fmtDur(a.seconds)}`, { sticky: true }).addTo(layer);
    });
    const a = result.alts[result.sel];
    L.polyline(a.pts, { color: "#fff", weight: 9, opacity: 0.8, pane: "vectors" }).addTo(layer);
    L.polyline(a.pts, { color: ALT_COLOURS[result.sel % ALT_COLOURS.length], weight: 6, pane: "vectors", dashArray: a.gravel ? "10 6" : null }).addTo(layer);
    for (const w of a.walks || []) {                           // where the road ends short of A / B: on foot
      L.polyline(w.pts, { color: "#f59e0b", weight: 4, dashArray: "2 7", lineCap: "round", pane: "vectors" })
        .bindTooltip(T("walk_part", { len: fmtLen(w.meters) }), { sticky: true }).addTo(layer);
    }
  }

  const altName = (i) => (result.alts[i].gravel ? T("gravel_way_n", { n: i + 1 }) : T("way_n", { n: i + 1 }));
  function pick(i) { result.sel = i; drawRoute(); render(); }

  // put in by render(), which makes its place anew every time (opened, the walks known); the heights are asked for once per way
  function showProfile() {
    const a = result.alts[result.sel], host = panel.el.querySelector("#m-route-profile");
    profileIn(host, t, () => (a.heights ??= lidarProfile(api, a.pts, 500).catch((e) => { a.heights = null; throw e; })));
  }

  let pickFn = null, saved = null;                           // saved: the places of the user, under the stop that waits for a click
  function startPick(i) {
    stopPick();
    const row = picking = rows[i];
    view.setTool(true);
    const take = (ll) => { const k = rows.indexOf(row); stopPick(); if (k < 0) { render(); return; } put(k, ll); changed(); };
    pickFn = (e) => take([e.latlng.lat, e.latlng.lng]);
    saved = placeRow({ api, t, toast: (m) => view.toast(m) }, (p) => { toSee(map, p); take([p.lat, p.lon]); }, { cls: "m" });
    map.on("click", pickFn);
    render();
  }
  function stopPick() {
    if (pickFn) map.off("click", pickFn);
    pickFn = null;
    saved?.end(); saved = null;
    if (picking) { picking = null; view.setTool(false); }
  }

  // the text typed for a stop: a place found is put where that stop is by then; an emptied field takes the point away
  async function typed(row, again = false) {
    if (painting || row.text === undefined || row.ask !== undefined) return;
    const q = row.text.trim(), at = () => rows.indexOf(row), c = parseCoords(q);
    if (at() < 0 || (!again && row.none === q)) return;
    if (!q) { if (wps[at()]) { put(at(), null); changed(); } return; }
    if (c) { put(at(), [c.lat, c.lon]); changed(); return; }
    const my = row.ask = {};
    let r = null;
    try { r = await view.fetchJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&countrycodes=si&accept-language=sl`, 30 * 86400); } catch { /* told as not found */ }
    if (row.ask !== my || at() < 0) return;                       // typed on, picked elsewhere or the stop is gone
    row.ask = undefined;
    if (r?.[0]) { put(at(), [+r[0].lat, +r[0].lon]); row.name = q; changed(); } else {
      row.none = q; view.toast(T("not_found", { q }));
      if (Array.isArray(r) && wps[at()]) { wps[at()] = null; changed(); }              // the old point does not belong to the text that stands there now (no answer at all: it stays)
    }
  }

  // the window is drawn anew also while the user types (the way is found, the walks are known): the text, the field and the cursor stay
  function render() {
    if (panel.el.hidden) return;
    const f = document.activeElement, row = f?.id?.startsWith?.("m-route-wp-") ? f.row : null, sel = row && [f.selectionStart, f.selectionEnd];
    painting = true;
    try { paint(); } finally { painting = false; }
    const el = row && panel.el.querySelector(`#m-route-wp-${rows.indexOf(row)}`);
    if (el) { el.focus(); if (sel) el.setSelectionRange?.(...sel); }
  }
  function paint() {
    const b = panel.body;
    clear(b).append(h("div", { class: "m-row" }, PROFILES.map((p) => h("button", { type: "button", class: `m-btn${p.id === prof ? " on" : ""}`,
      id: `m-route-${p.id}`, title: T(`p_${p.id}`), onclick: () => { prof = p.id; persist(); if (ready()) compute(); else render(); } }, `${p.em} ${T(`p_${p.id}`)}`))));
    wps.forEach((w, i) => {
      const row = rows[i], input = h("input", { type: "text", id: `m-route-wp-${i}`, placeholder: T("point_hint"), value: row.text ?? (w ? row.name || `${w[0].toFixed(5)}, ${w[1].toFixed(5)}` : ""),
        oninput: (e) => { touched = true; Object.assign(row, { text: e.target.value, ask: undefined, none: undefined }); },
        // left for a button: that is pressed first (drawing anew would take it away from under the mouse)
        onblur: (e) => { if (e.relatedTarget?.tagName === "BUTTON") setTimeout(() => typed(row), 300); else typed(row); }, onkeydown: (e) => { if (e.key === "Enter") typed(row, true); } });
      input.row = row;
      b.append(h("div", { class: "m-row" }, h("b", {}, label(i)), input,
        h("button", { type: "button", class: `m-btn${picking === row ? " on" : ""}`, title: T("pick"), onclick: () => startPick(rows.indexOf(row)) }, "⌖"),
        wps.length > 2 ? h("button", { type: "button", class: "m-btn", onclick: () => { if (picking === row) stopPick(); const k = rows.indexOf(row); wps.splice(k, 1); rows.splice(k, 1); changed(); } }, "×") : null));
      if (picking === row && saved) b.append(saved.el);
    });
    b.append(h("div", { class: "m-row" },
      h("button", { type: "button", class: "m-btn", onclick: () => { wps.splice(wps.length - 1, 0, null); rows.splice(rows.length - 1, 0, {}); render(); } }, `+ ${T("stop")}`),
      h("button", { type: "button", class: "m-btn", onclick: () => { wps.reverse(); rows.reverse(); changed(); } }, `⇅ ${T("reverse")}`),
      h("button", { type: "button", class: "m-btn", onclick: () => { before = null; empty(); } }, T("clear")),
      h("button", { type: "button", class: "m-btn", id: "m-route-drawing", onclick: fromDrawing }, `📍 ${T("from_drawing")}`)));
    if (drawn) b.append(h("div", { class: "m-row", id: "m-route-layers" }, drawn.length ? drawn.map((l) => h("button", { type: "button", class: "m-btn", onclick: () => addStops(l.pts) }, `${l.name} (${l.pts.length})`)) : h("small", { class: "muted" }, T("no_drawn"))));
    if (wps.filter(Boolean).length > 3 || before) b.append(h("div", { class: "m-row", id: "m-route-order" },
      h("select", { id: "m-route-end", title: T("end_title"), "aria-label": T("end_title"), onchange: (e) => { end = e.target.value; persist(); } }, ["last", "any", "start"].map((k) => h("option", { value: k, selected: k === end }, T(`end_${k}`)))),
      h("button", { type: "button", class: "m-btn primary", id: "m-route-best", title: T("order_tip"), onclick: order }, T("order")),
      before ? h("button", { type: "button", class: "m-btn", id: "m-route-before", onclick: () => { stopPick(); all(before); changed(); } }, `↶ ${T("order_back")}`) : null));
    if (busy) b.append(h("p", { class: "muted" }, T("computing")));
    if (err) b.append(h("p", { class: "muted", id: "m-route-error" }, err));
    if (result) {
      const a = result.alts[result.sel];
      b.append(h("div", { class: "m-row m-stat", id: "m-route-result" }, h("b", {}, fmtLen(a.meters)), h("span", {}, fmtDur(a.seconds)),
        a.ascend != null ? h("span", {}, `↗ ${Math.round(a.ascend)} m`) : null, a.descend ? h("span", {}, `↘ ${Math.round(a.descend)} m`) : null),
      ...(a.descend === null ? [h("p", { class: "muted" }, T("no_descent"))] : []),
      ...(result.alts.length > 1 ? [h("div", { class: "m-route-alts", id: "m-route-alts" }, h("small", { class: "muted" }, T("alts_title")),
        result.alts.map((x, i) => h("button", { type: "button", class: `m-route-alt${i === result.sel ? " on" : ""}`, dataset: { alt: i },
          onclick: () => pick(i) }, h("i", { class: "m-route-dot", style: `background:${ALT_COLOURS[i % ALT_COLOURS.length]}` }),
          h("span", { class: "grow" }, altName(i)), h("b", {}, fmtLen(x.meters)), h("span", {}, fmtDur(x.seconds)))))] : []),
      ...(a.gravel ? [h("p", { class: "m-route-warn" }, T("gravel_warn"),
        a.worst ? [" ", T("gravel_worst", { grade: a.worst.replace("grade", ""), len: fmtLen(a.trackMeters || 0) })] : null)] : []),
      ...((a.walks || []).length ? [h("p", { class: "m-route-walk", id: "m-route-walk" },
        T("walk_note", { len: fmtLen(a.walks.reduce((s, w) => s + w.meters, 0)) }))] : []),
      h("div", { id: "m-route-profile" }),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", onclick: () => download("pot.gpx", toGPX([{ type: "line", name: "Pot", coords: a.pts }], "Pot"), "application/gpx+xml") }, T("export_gpx")),
        h("button", { type: "button", class: "m-btn", onclick: async () => {
          const d = await view.openPanel("draw");
          d?.addFeature({ type: "line", coords: a.pts, name: T("as_drawing_name", { len: fmtLen(a.meters) }) });
        } }, T("to_drawing"))));
      showProfile();
    }
  }

  const origOpen = panel.open;
  panel.open = (arg) => {
    origOpen(arg);
    if (arg?.from) put(0, arg.from);
    if (arg?.to) put(wps.length - 1, arg.to);
    render();
    if (arg?.from || arg?.to) changed();
  };
  Object.defineProperty(panel, "result", { get: () => result });
  panel.used = () => wps.some(Boolean);                     // for 📋 Vklopljeno (view.js)
  panel.empty = empty;
  panel.stop = () => { seq++; stopPick(); result = null; bus?.emit("route:shown", { alts: [], A: null, B: null }); };      // the mod goes off: nothing on the terrain either, the saved way stays
  return panel;
}
