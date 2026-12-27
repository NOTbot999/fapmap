// Pure helpers of the mod menu (🧩 Modi), no DOM, tested in node (tests/test_mods_ui.py).
//
//   newer(a, b) -> true when version a ("1.2.0") is higher than b (three numbers; a bad value is never newer)
//   starText(avg) -> "★★★★☆" (rounded to whole stars; "" without a rating)
//   ratingLine(rating) -> {avg: "4.5", n: 2} or null when nobody rated
//   summary(mods) -> {total, on, off, updates, gone}   for the "Nameščeni" header
//   cleanReview(text) -> the review text as sent: trimmed, at most REVIEW_MAX characters
//   TYPES, TYPE_ICON     every item type (3D objects, caves, and the data mods layer / markers / theme) and its icon
//   modState(item) -> {key: "on"|"off"|"ghost"|"gone", update: version|null, install: bool}
//                        what a row shows at a glance (2026-12-11): ✅ Aktiven (installed, on), ⏸ Izklopljen
//                        (installed, off), 👻 Ni naložen (a faded "ghost" row; install: the server still has it),
//                        Ni več na strežniku (gone, no button); update: a newer version on the server.
//                        item: a library item {installed, enabled, latest, update, gone} or a history row
//                        {state: on|off|none, version, latest, update, available: true|false|null}
//   modAppId(id) -> "mod_<id with _>"   the layer / marker category id of a data mod in ▤ Sloji / 📍 Markerji
//   modPartId(id, part) -> "mod_<id>__<part>"   a layer / marker part of a packed collection (2026-12-11)
//   modLayerIds(rec) -> {overlays: [ids], poi: [ids]}   the layer / marker ids a mod adds (a packed collection: its parts)
//   withoutMod(overlays, poi, id, parts?) -> {overlays, poi, changed}   the shared map state without a deleted mod
//                        (parts: a packed collection's parts, whose ids go too)
//   historyLine(row) -> {action, at, version}   the newest event of a history row
//   previewSrc(item) -> the address of a mod's preview picture, or null: a library file ("/api/files/12" ->
//                        "/api/workshop/files/12"), a screenshot ("/api/screenshots/3" -> "/api/workshop/screenshots/3") or, for an installed record (preview = a file name in its folder),
//                        "/api/workshop/installed/<id>/files/<name>?v=<version>" (works offline)
//                        or the picture of a mod with code, the address as the app server gives it ("/api/workshop/picture/<id>?v=…")
//   collectionPlan(members) -> {todo: [{id, name, version}], have, cannot}   installing a collection ("zbirka",
//                        2026-12-11): the members still to install (in order, at their install version), how many are
//                        installed already and how many cannot be installed now (no version on the server)
//   moveShot(ids, id, step) -> the screenshot ids with id moved by step (-1 / +1), or null when it cannot move
//   memberSummary(members) -> {total, on, off, ghost}   the state of a collection's members (modState of each)
//   connMessage(status) -> {ok, key, url, details: [texts], retry}   the ONE connection line of the account box
//                        (2026-12-11: the app starts a local mod server itself; when it still does not answer the
//                        page shows "Strežnik z modi ni dosegljiv. [Poskusi znova]" and folds the details away)
//   shotsGate({have, chosen, need, min}) -> {n, text: "Slike: N/3", ok, missing}   the picture counter of an upload
//                        form (2026-12-11: a new mod or a version sent for review needs >= 3 screenshots): n = the
//                        mod's screenshots on the server + the pictures chosen in the form; ok = n >= need ("Oddaj"
//                        is disabled until then); need defaults to min (3)
//   cardPicture(item, local) -> {src, auto, cover} or null   the thumbnail at the top of a mod's card: the cover (★)
//                        or the drawn fallback from the server, else the installed copy's picture (works offline)
// The BeamNG-like mod manager (2026-12-13; its search and sorts: facets.js):
//   sourceKey(row) -> "repo" | "file" | "dev" | "pre" | "own" (a collection the person made)   where an installed mod came from (badge; "pre": preinstalled)
//   rowState(row) -> "on" | "off" | "via" | "guest" | "resting" | "safe" | "restart"   what the switch of a "Moji modi" row means now
//                        (via: off, but it runs with a switched-on collection; guest: off, but opened in the window Modi; resting: on, but another mod won its conflict; safe: on, but this run is a safe start;
//                        restart: an extension that takes effect at the next start)
//   managerSummary(rows) -> {total, on, off, resting, updates, restart}
//   fitSize(w, h, maxSide) -> {w, h}   a picture scaled down (never up) so its longer side is at most maxSide
//   modFile(name) -> "fapobj" | "fapext" | null   what a chosen or dropped file is, by its name

export const REVIEW_MAX = 500;

function parts(v) {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v ?? ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function newer(a, b) {
  const x = parts(a), y = parts(b);
  if (!x) return false;
  if (!y) return true;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function starText(avg) {
  const n = Number(avg);
  if (!Number.isFinite(n) || n <= 0) return "";
  const full = Math.max(0, Math.min(5, Math.round(n)));
  return "★".repeat(full) + "☆".repeat(5 - full);
}

export function ratingLine(rating) {
  if (!rating || !rating.count || rating.average == null) return null;
  return { avg: Number(rating.average).toFixed(1), n: rating.count };
}

export function summary(mods) {
  const s = { total: 0, on: 0, off: 0, updates: 0, gone: 0 };
  for (const m of mods || []) {
    s.total++;
    if (m.enabled === false) s.off++; else s.on++;
    if (m.update) s.updates++;
    if (m.gone) s.gone++;
  }
  return s;
}

export function cleanReview(text) {
  return String(text ?? "").trim().slice(0, REVIEW_MAX);
}

export const TYPES = ["cave", "building", "tree", "viaduct", "bridge", "house_plan", "other", "layer", "markers", "theme",
  "look3d", "collection", "extension"];
export const TYPE_ICON = { cave: "🕳", building: "🏠", tree: "🌳", viaduct: "🌉", bridge: "🌉", house_plan: "📐",
  other: "📦", layer: "🗺", markers: "📍", theme: "🎨", look3d: "🚂", collection: "📚",
  extension: "🔌" };

export function modState(it) {
  const x = it || {};
  const installed = x.state ? x.state !== "none" : !!x.installed;
  const gone = !!x.gone || x.available === false;
  if (x.dev) return { key: "dev", update: null, install: false, gone: false };   // an extension from the source folder
  if (installed) {
    const have = x.installed || x.version;
    const update = x.latest && (x.update || newer(x.latest, have)) ? x.latest : null;
    const off = x.state ? x.state === "off" : x.enabled === false;
    return { key: off ? "off" : "on", update, install: false, gone };
  }
  return { key: gone ? "gone" : "ghost", update: null, install: !gone && !!x.latest && x.available !== null, gone };
}

export function modAppId(id) {
  return `mod_${String(id ?? "").replace(/-/g, "_")}`;
}

export function modPartId(id, part) {
  return `${modAppId(id)}__${String(part ?? "").replace(/-/g, "_")}`;
}

export function modLayerIds(rec) {
  const out = { overlays: [], poi: [] };
  if (!rec) return out;
  if (rec.source === "pre") {                                                // a preinstalled mod: its built-in layer
    if (rec.layer) out.overlays.push(rec.layer);
    return out;
  }
  if (rec.type === "layer" || rec.type === "look3d") out.overlays.push(modAppId(rec.id));   // a look: its double layer
  if (rec.type === "markers") out.poi.push(modAppId(rec.id));
  for (const p of rec.parts || []) {
    if (p?.type === "layer") out.overlays.push(modPartId(rec.id, p.id));
    if (p?.type === "markers") out.poi.push(modPartId(rec.id, p.id));
  }
  return out;
}

export function withoutMod(overlays, poi, id, parts = null) {
  const gone = new Set([modAppId(id), ...(parts || []).map((p) => modPartId(id, p?.id))]);
  const ov = (overlays || []).filter((o) => !gone.has(o?.id));
  const pc = (poi || []).filter((c) => !gone.has(c));
  return { overlays: ov, poi: pc, changed: ov.length !== (overlays || []).length || pc.length !== (poi || []).length };
}

export function historyLine(row) {
  return row?.last || row?.events?.[0] || { action: "", at: null, version: "" };
}

const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.\-]{0,79}$/;

export function previewSrc(it, base = "/api/workshop") {
  const p = it?.preview;
  if (typeof p !== "string" || !p) return null;
  if (/^\/api\/workshop\/picture\/[a-z0-9-]{1,60}\?v=[\w.-]{1,60}$/.test(p)) return p;          // the picture in a mod with code (preview.jpg)
  const m = /^\/api\/(files|screenshots)\/(\d{1,12})$/.exec(p);
  if (m) return `${base}/${m[1]}/${m[2]}`;
  if (FILE_NAME.test(p) && it.id) {
    const v = it.installed || it.version;
    return `${base}/installed/${encodeURIComponent(it.id)}/files/${encodeURIComponent(p)}${v ? `?v=${encodeURIComponent(v)}` : ""}`;
  }
  return null;
}

export function collectionPlan(members) {
  const plan = { todo: [], have: 0, cannot: 0 };
  for (const m of members || []) {
    if (!m || !m.id) continue;
    if (m.installed) plan.have++;
    else if (m.install || m.latest) plan.todo.push({ id: m.id, name: m.name || m.id, version: m.install || m.latest });
    else plan.cannot++;
  }
  return plan;
}

export function memberSummary(members) {
  const s = { total: 0, on: 0, off: 0, ghost: 0 };
  for (const m of members || []) {
    s.total++;
    const k = modState(m).key;
    if (k === "on" || k === "off") s[k]++; else s.ghost++;
  }
  return s;
}

export function moveShot(ids, id, step) {
  const a = [...(ids || [])], i = a.indexOf(id), j = i + step;
  if (i < 0 || j < 0 || j >= a.length) return null;
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}

export function shotsGate({ have = 0, chosen = 0, need, min = 3 } = {}) {
  const num = (x, d) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Math.floor(Number(x)) : d);
  const m = num(min, 3), nd = num(need, m), n = num(have, 0) + num(chosen, 0);
  return { n, text: `Slike: ${n}/${m}`, ok: n >= nd, missing: Math.max(0, nd - n) };
}

export function cardPicture(it, local = null) {
  const src = previewSrc(it);
  if (src) return { src, auto: !!it.preview_auto, cover: /^\/api\/screenshots\//.test(it.preview) };
  const ls = local ? previewSrc(local) : null;
  return ls ? { src: ls, auto: !!local.preview_auto, cover: false } : null;
}

// the one connection line: ok, or "not reachable" with a retry button and the technical details folded away
export function connMessage(st) {
  const s = st && typeof st === "object" ? st : {};
  const url = typeof s.url === "string" ? s.url : "";
  if (s.reachable) return { ok: true, key: "conn_ok", url, details: [], retry: false };
  const details = [];
  for (const d of [s.error, s.autostart?.error]) {
    if (typeof d === "string" && d.trim() && !details.includes(d.trim())) details.push(d.trim());
  }
  return { ok: false, key: "conn_down", url, details, retry: true, local: !!s.local, tried: !!s.autostart?.tried };
}

export function sourceKey(row) {
  const s = row?.source;
  return s === "file" || s === "dev" || s === "pre" || s === "own" ? s : "repo";
}

export function rowState(row, safe = false) {
  const r = row || {};
  if (r.enabled === false) return safe ? "off" : (r.via || []).length ? "via" : r.guest ? "guest" : "off";
  if (r.restart) return "restart";
  if (safe) return "safe";
  if (r.resting) return "resting";
  return "on";
}

export function managerSummary(rows) {
  const s = { total: 0, on: 0, off: 0, resting: 0, updates: 0, restart: 0 };
  for (const r of rows || []) {
    s.total++;
    if (r.enabled === false) s.off++; else s.on++;
    if (r.enabled !== false && r.resting) s.resting++;
    if (r.update || (r.latest && newer(r.latest, r.version))) s.updates++;
    if (r.restart) s.restart++;
  }
  return s;
}

export function fitSize(w, h, maxSide) {
  const W = Math.max(1, Math.round(Number(w) || 1)), H = Math.max(1, Math.round(Number(h) || 1));
  const m = Math.max(1, Math.round(Number(maxSide) || 1));
  const k = Math.min(1, m / Math.max(W, H));
  return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)) };
}

export function modFile(name) {
  const m = /\.(fapobj|fapext|zip)$/i.exec(String(name || ""));
  if (!m) return null;
  return m[1].toLowerCase() === "fapext" ? "fapext" : "fapobj";
}
