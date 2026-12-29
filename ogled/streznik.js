// The app's server, in the browser (a service worker): the page of the app runs unchanged, this answers what app/server.py answers on a computer.
// Put together by tools/make_viewer.py, which also writes what the server said for a new user (stanje.json) and copies the page, the mods and the terrain.
//
// Rules: nothing is sent anywhere but to the map servers themselves (the same ones as in the app). What the person draws or sets is kept in this browser only
// (IndexedDB). What only the app can do is refused with words (NOT_HERE), never pretended.
const { wgs84ToD96, d96ToWgs84 } = (() => {
// Coordinates in the browser: WGS84 (lat/lon) <-> D96/TM (EPSG:3794, metres E/N).
// Transverse Mercator on GRS80 with the Krüger series to 6th order (Karney 2011), accurate to well under 1 mm
// inside Slovenia. The server does the same with pyproj (app/core/coords.py); tests check both agree within 1 mm.
//
// Contract:
//   wgs84ToD96(lat, lon)  -> {e, n}
//   d96ToWgs84(e, n)      -> {lat, lon}
//   convergence(lat, lon) -> degrees; grid north is this much east of true north (grid = true - convergence)
//   formatWgs84(lat, lon, digits=6), formatD96(e, n, digits=1) -> text for the screen

const A = 6378137.0;                 // GRS80
const F = 1 / 298.257222101;
const LON0 = 15.0;                   // D96/TM
const K0 = 0.9999;
const FE = 500000.0;
const FN = -5000000.0;

const DEG = Math.PI / 180;
const N = F / (2 - F);
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const N2 = N * N, N3 = N2 * N, N4 = N3 * N, N5 = N4 * N, N6 = N5 * N;
const AR = (A / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);      // rectifying radius

const ALPHA = [
  N / 2 - 2 * N2 / 3 + 5 * N3 / 16 + 41 * N4 / 180 - 127 * N5 / 288 + 7891 * N6 / 37800,
  13 * N2 / 48 - 3 * N3 / 5 + 557 * N4 / 1440 + 281 * N5 / 630 - 1983433 * N6 / 1935360,
  61 * N3 / 240 - 103 * N4 / 140 + 15061 * N5 / 26880 + 167603 * N6 / 181440,
  49561 * N4 / 161280 - 179 * N5 / 168 + 6601661 * N6 / 7257600,
  34729 * N5 / 80640 - 3418889 * N6 / 1995840,
  212378941 * N6 / 319334400,
];
const BETA = [
  N / 2 - 2 * N2 / 3 + 37 * N3 / 96 - N4 / 360 - 81 * N5 / 512 + 96199 * N6 / 604800,
  N2 / 48 + N3 / 15 - 437 * N4 / 1440 + 46 * N5 / 105 - 1118711 * N6 / 3870720,
  17 * N3 / 480 - 37 * N4 / 840 - 209 * N5 / 4480 + 5569 * N6 / 90720,
  4397 * N4 / 161280 - 11 * N5 / 504 - 830251 * N6 / 7257600,
  4583 * N5 / 161280 - 108847 * N6 / 3991680,
  20648693 * N6 / 638668800,
];

function finite(...xs) {
  for (const x of xs) if (typeof x !== "number" || !Number.isFinite(x)) throw new Error("coordinate is not a finite number");
}

// tau' (tangent of the conformal latitude) from tau (tangent of the geographic latitude)
function tauPrime(tau) {
  const sigma = Math.sinh(E * Math.atanh(E * tau / Math.hypot(1, tau)));
  return tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
}

function wgs84ToD96(lat, lon) {
  finite(lat, lon);
  const phi = lat * DEG;
  const dl = (lon - LON0) * DEG;
  const tp = tauPrime(Math.tan(phi));
  const xi1 = Math.atan2(tp, Math.cos(dl));
  const eta1 = Math.asinh(Math.sin(dl) / Math.hypot(tp, Math.cos(dl)));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 6; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  }
  return { e: FE + K0 * AR * eta, n: FN + K0 * AR * xi };
}

function d96ToWgs84(e, n) {
  finite(e, n);
  const xi = (n - FN) / (K0 * AR);
  const eta = (e - FE) / (K0 * AR);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 6; j++) {
    xi1 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sx = Math.sin(xi1), cx = Math.cos(xi1), she = Math.sinh(eta1);
  const tp = sx / Math.hypot(she, cx);                              // tau' of the point
  const dl = Math.atan2(she, cx);
  let tau = tp;                                                     // Newton: solve tauPrime(tau) = tp
  for (let i = 0; i < 6; i++) {
    const tpi = tauPrime(tau);
    const d = (tp - tpi) / Math.hypot(1, tpi) * (1 + (1 - E2) * tau * tau) / ((1 - E2) * Math.hypot(1, tau));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  return { lat: Math.atan(tau) / DEG, lon: LON0 + dl / DEG };
}

function convergence(lat, lon) {
  finite(lat, lon);
  const phi = lat * DEG;
  const dl = (lon - LON0) * DEG;
  const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const eta2 = (E2 / (1 - E2)) * c * c;
  const g = dl * s * (1 + (dl * dl * c * c / 3) * (1 + 3 * eta2 + 2 * eta2 * eta2)
                      + (Math.pow(dl, 4) * Math.pow(c, 4) / 15) * (2 - t * t));
  return g / DEG;
}

function formatWgs84(lat, lon, digits = 6) {
  return `${lat.toFixed(digits)}, ${lon.toFixed(digits)}`;
}

function formatD96(e, n, digits = 1) {
  return `E ${e.toFixed(digits)}, N ${n.toFixed(digits)}`;
}

return { wgs84ToD96, d96ToWgs84 };
})();
/* global wgs84ToD96 */
const BASE = new URL("./", self.location.href).pathname, HOME = self.location.origin;
const NOT_HERE = "Tega ogled v brskalniku ne zmore. Na voljo je v aplikaciji za Windows.";
const JSON_TYPE = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const say = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: JSON_TYPE });
const no = (status = 404, error = NOT_HERE) => say({ error }, status);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== HOME) return;                                   // a map server: the browser asks it by itself
  let p = u.pathname;
  if (p.startsWith(BASE)) p = `/${p.slice(BASE.length)}`;
  if (e.request.mode === "navigate" && !p.startsWith("/api/")) { if (p === "/" || p === "/index.html") e.waitUntil(opened().catch(() => {})); return; }
  e.respondWith((p.startsWith("/api/") ? api(p, u, e.request) : file(p)).catch((err) => (err?.name === "AbortError" ? Response.error() : no(503, "Ni povezave ali pa vir ne odgovarja."))));
});

// a file of the page. A new Response without an address of its own: the modules of the app stand at "/…", so each is read once wherever the site lies
async function file(p) {
  const path = p.replace(/^(\/ext\/[^/]+\/)@\d+\//, "$1");         // a mod switched on again is asked at a fresh address
  const r = await fetch(BASE + path.slice(1), /\.(js|mjs|css|json|html)$/.test(path) && !path.startsWith("/tocke/") ? { cache: "no-cache" } : {});      // asked whether it changed: no old file beside a new one
  return new Response(r.body, { status: r.status, headers: r.headers });
}

// ------------------------------------------------------------------ what is kept in this browser
let base = null;
const db = () => (base ||= new Promise((ok, bad) => {
  const r = indexedDB.open("fapmap-ogled", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { base = null; bad(r.error); };
}));
async function kv(mode, fn) {
  const t = (await db()).transaction("kv", mode), r = fn(t.objectStore("kv"));
  return new Promise((ok, bad) => { t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => bad(t.error); });
}
const read = (k) => kv("readonly", (s) => s.get(k));
const write = (k, v) => kv("readwrite", (s) => (v === undefined ? s.delete(k) : s.put(v, k)));
let turn = Promise.resolve();
const alone = (fn) => { const r = turn.then(fn, fn); turn = r.catch(() => {}); return r; };       // read-change-write one after another (more tabs, quick clicks)

// ------------------------------------------------------------------ the mods: which are on
let told = null;
const said = () => (told ||= fetch(`${BASE}stanje.json`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { told = null; throw e; }));
// Kept: only what differs from the state of a new visitor, so that a mod the site switches on later comes to the old ones too. guests: opened in the window Modi without a
// tick; the app forgets them when it closes, here when the page is opened and no other window has it (opened()).
async function mods() {
  const S = await said(), m = (await read("mods")) || {}, off = new Set(m.removed || []), via = new Map(), guests = new Set(m.guests || []);
  const on = new Set([...S.start.filter((i) => !off.has(i)), ...(m.added || [])]);
  for (const e of S.extensions) for (const i of on.has(e.id) || guests.has(e.id) ? e.members : []) via.set(i, [...(via.get(i) || []), e.id]);
  const runs = (id) => on.has(id) || via.has(id) || guests.has(id);
  return { S, on, taken: new Set(m.taken || []), guests, via, runs };
}
const flags = (M, id) => ({ enabled: M.on.has(id), active: M.runs(id), loaded: M.runs(id), via: M.via.get(id) || [], guest: M.guests.has(id) && !M.on.has(id) });
const mine = (M, list) => list.filter((x) => !x.mod?.id || M.runs(x.mod.id));

function change(fn) {
  return alone(async () => {
    const M = await mods(), out = fn(M), start = new Set(M.S.start);
    await write("mods", { added: [...M.on].filter((i) => !start.has(i)), removed: M.S.start.filter((i) => !M.on.has(i)), taken: [...M.taken], guests: [...M.guests] });
    return out;
  });
}
async function opened() {
  if (!(await self.clients.matchAll({ type: "window", includeUncontrolled: true })).length) await change((M) => M.guests.clear());
}
function switchOne(id, on, shelf) {
  return change((M) => {
    const e = M.S.extensions.find((x) => x.id === id);
    if (!e) return no(404, "Ta mod ni v ogledu v brskalniku.");
    M.guests.delete(id);
    if (on) M.on.add(id); else M.on.delete(id);
    if (M.S.shelf.includes(id)) { if (shelf) M.taken.delete(id); else M.taken.add(id); }
    return say({ id, type: "extension", name: e.name, version: e.version, enabled: on, loaded: on, restart: false, reload: false, safe: false });
  });
}

// all the other public mods: the same list and pictures as on the page »Modi« of the site (make_site.py modi.json), read only when the window asks for them, so the map starts as fast as without them
const SITE = new URL("../", self.location.href), DOWNLOAD = new URL("prenos.html", SITE).href;
async function others(S) {
  const r = await fetch(new URL("modi.json", SITE), { cache: "no-cache" }).catch(() => null), here = new Set(S.mods.items.map((x) => x.id)), all = r?.ok ? (await r.json().catch(() => null))?.mods : null;
  return (Array.isArray(all) ? all : []).filter((m) => /^[a-z0-9-]{1,60}$/.test(m?.id) && !here.has(m.id)).map((m) => ({ id: m.id, name: m.name, version: m.version, type: "extension", source: "shelf", kind: m.kind, icon: m.icon, description: m.description,
    includes: m.includes || [], members: m.members || [], preview: m.picture ? `/api/workshop/picture/${m.id}?v=${m.version}-${m.picture.split(".").pop()}` : null, app_only: true }));
}

async function workshop(p, req, u) {
  const get = req.method === "GET", M = await mods(), id = /^\/api\/workshop\/(?:installed|packs|run)\/([a-z0-9-]+)$/.exec(p)?.[1];
  if (get && p === "/api/workshop/mods") {
    const away = (x) => M.S.shelf.includes(x.id) && !M.taken.has(x.id) && !M.runs(x.id);
    return say({ ...M.S.mods, online: false, viewer: { download: DOWNLOAD }, items: M.S.mods.items.filter((x) => !away(x)).map((x) => ({ ...x, ...flags(M, x.id), taken: M.taken.has(x.id) })), shelf: M.S.mods.shelf.filter(away) });
  }
  if (get && p === "/api/workshop/packs") return say({ safe: false, packs: M.S.packs.filter((x) => !M.runs(x.id)) });
  if (get && p === "/api/workshop/others") return say({ items: await others(M.S) });
  if (get && p.startsWith("/api/workshop/picture/")) {
    const i = p.split("/").pop();
    if (M.S.mods.items.some((x) => x.id === i)) return file(`/slike/${i}.jpg`);
    const kind = /-(jpg|webp)$/.exec(u.searchParams.get("v") || "")?.[1];
    return kind && /^[a-z0-9-]{1,60}$/.test(i) ? fetch(new URL(`slike/${i}.${kind}`, SITE)) : no(404, "Te slike ni.");
  }
  if (get && p === "/api/workshop/sets") return say({ sets: {}, base: M.S.sets });
  if (get && p === "/api/workshop/theme") return say({ theme: null });
  if (get && p === "/api/workshop/objects") return say({ objects: [] });
  if (p === "/api/workshop/autoupdate") return say({ online: false, updated: [], failed: [] });
  if (id && req.method === "PUT" && p.includes("/installed/")) { const b = await req.json(); return switchOne(id, b.enabled === true, b.shelf === true); }
  if (id && req.method === "DELETE") return switchOne(id, false, true);
  if (id && req.method === "POST" && p.includes("/packs/")) return switchOne(id, true);
  if (id && req.method === "POST" && p.includes("/run/")) {
    return change((N) => {
      const e = N.S.extensions.find((x) => x.id === id);
      if (!e) return no(404, "Ta mod ni v ogledu v brskalniku.");
      N.guests.add(id);
      return say({ id, type: "extension", version: e.version, enabled: N.on.has(id), loaded: true, restart: false, reload: false });
    });
  }
  if (p === "/api/workshop/all" && req.method === "POST") {
    const { enabled } = await req.json();
    return change((N) => {
      const list = N.S.extensions.filter((e) => (!N.S.shelf.includes(e.id) || N.taken.has(e.id)) && N.on.has(e.id) !== enabled);
      for (const e of list) if (enabled) N.on.add(e.id); else N.on.delete(e.id);
      const guest = enabled ? [] : N.S.extensions.filter((e) => N.guests.has(e.id) && !list.includes(e));
      if (!enabled) N.guests.clear();
      return say({ switched: [...list, ...guest].map((e) => ({ id: e.id, type: "extension", enabled, version: e.version })), restart: false, reload: false, safe: false, needs_newer: [] });
    });
  }
  return no(502, "Knjižnica modov je v aplikaciji. Tu so modi, ki tečejo v brskalniku.");      // as the app says it without the library's server
}

// ------------------------------------------------------------------ the person's settings, drawings, tracks
async function store(p, u, req) {
  if (p === "/api/store/ui/state/changes" && req.method === "POST") {
    const ch = await req.json();
    return alone(async () => {
      const now = (await read("store/ui/state")) || { format: "fapmap-ui-state", version: 1 };
      const settings = Object.fromEntries(Object.entries({ ...now.settings, ...ch.settings }).filter(([, v]) => v !== null));
      await write("store/ui/state", { ...now, ...ch, settings, rev: crypto.randomUUID() });
      return say({ ok: true });
    });
  }
  const m = /^\/api\/store\/([a-z0-9_-]{1,32})(?:\/([A-Za-z0-9_.-]{1,80}))?$/.exec(p);
  if (!m) return no(400, "Napačno ime.");
  const [, area, key] = m, k = `store/${area}/${key}`;
  if (!key) return say({ area, keys: (await kv("readonly", (s) => s.getAllKeys())).filter((x) => x.startsWith(`store/${area}/`)).map((x) => x.slice(area.length + 7)) });
  if (req.method === "GET") {
    const v = await read(k);
    return v !== undefined ? say(v) : u.searchParams.get("missing") === "null" ? say(null) : no(404, "not found");
  }
  if (req.method === "DELETE") return alone(async () => { const had = (await read(k)) !== undefined; await write(k); return say({ ok: true, deleted: had }); });
  if (req.method !== "PUT") return no(405);
  const v = await req.json();
  return alone(async () => {
    if (u.searchParams.has("rev")) {                               // only when nobody else has saved it meanwhile (app/core/store.py)
      const now = await read(k);
      if (now && !u.searchParams.get("rev").split(",").includes(String(now.rev ?? ""))) return no(409, "Medtem je bilo shranjeno drugje.");
    }
    await write(k, v);
    return say({ ok: true });
  });
}

// ------------------------------------------------------------------ pictures of maps
const near = (v, a, b) => Math.min(Math.max(v, a), b);
const HALF = 20037508.342789244;
const mercator = (z, x, y) => { const s = (2 * HALF) / 2 ** z; return [-HALF + x * s, HALF - (y + 1) * s, -HALF + (x + 1) * s, HALF - y * s]; };
const lonLat = (z, x, y) => [Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180 / Math.PI, (x / 2 ** z) * 360 - 180];
const corner = (z, x, y) => { const p = wgs84ToD96(...lonLat(z, x, y)); return [p.e, p.n]; };
function mapUrl(l, crs, box, w, h) {                                // one picture of a WMS or ArcGIS layer (app/core/tilecache.py tile_url)
  const p = l.params || {}, join = l.url.includes("?") ? "&" : "?";
  if (l.type === "wms") {
    const v = p.version || "1.1.1", q = new URLSearchParams({ SERVICE: "WMS", REQUEST: "GetMap", VERSION: v, LAYERS: p.layers || "", STYLES: p.styles || "", FORMAT: p.format || "image/png",
      TRANSPARENT: p.transparent === false ? "FALSE" : "TRUE", WIDTH: w, HEIGHT: h, [v === "1.3.0" ? "CRS" : "SRS"]: `EPSG:${crs}`, BBOX: box.map((x) => x.toFixed(3)).join(",") });
    if (p.time) q.set("TIME", p.time);
    return l.url + join + q;
  }
  const see = p.transparent !== false, defs = p.layerDefs && (typeof p.layerDefs === "string" ? p.layerDefs : JSON.stringify(p.layerDefs));
  const q = new URLSearchParams({ bbox: box.map((x) => x.toFixed(3)).join(","), bboxSR: crs, imageSR: crs, size: `${w},${h}`, f: "image", format: p.format || (see ? "png32" : "jpg"), transparent: see });
  if (p.layers) q.set("layers", p.layers);
  if (defs) q.set("layerDefs", defs);
  return l.url + join + q;
}
function xyzUrl(l, z, x, y) {
  const subs = String(l.params?.subdomains || "abc");
  return l.url.replace("{z}", z).replace("{x}", x).replace("{y}", y).replace("{s}", subs[(x + y) % subs.length]).replace("{r}", "");
}
// One picture of a map server. GURS leaves some questions hanging for 30 s and answers the same one at once when asked again. The app sends a second copy beside the first
// (app/core/tilecache.py HEDGE_*); a browser has only six connections to one server, so here the hanging one is dropped and asked anew, each time with more patience.
// Twice at most, and a service that failed three times in a row is left alone for a minute (as the app does).
const WAITS = [3000, 9000], REST = 60000, down = new Map(), gates = new Map(), AT_ONCE = 6;
const closed = new Set();                                          // servers that let their pictures be looked at only (no CORS)
async function gate(host) {                                         // six at once to one server, as a browser does; so the patience is for the server, not for our own queue
  const g = gates.get(host) || { n: 0, wait: [] };
  gates.set(host, g);
  if (g.n >= AT_ONCE) await new Promise((ok) => g.wait.push(ok)); else g.n++;
  return () => { const next = g.wait.shift(); if (next) next(); else g.n--; };
}
async function ask(url, signal) {
  const at = url.split("?")[0].replace(/\/\d.*$/, ""), d = down.get(at) || { n: 0, till: 0 };
  if (Date.now() < d.till) throw new Error("resting");
  down.set(at, d);
  try { const r = await asked(url, signal); d.n = 0; return r; } catch (e) {
    if (e.name !== "AbortError" && !(e instanceof TypeError) && ++d.n >= 3) { d.n = 0; d.till = Date.now() + REST; }
    throw e;
  }
}
async function asked(url, signal) {
  for (let i = 0; ; i++) {
    const leave = await gate(new URL(url).host);
    if (signal?.aborted) { leave(); throw new DOMException("aborted", "AbortError"); }
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAITS[i]), give = () => stop.abort();
    signal?.addEventListener("abort", give);
    try {
      const r = await fetch(url, { signal: stop.signal });
      if (r.status >= 500) throw new Error(String(r.status));
      const body = await r.blob();
      return new Response(body, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") || body.type } });
    } catch (e) {
      if (signal?.aborted) throw new DOMException("aborted", "AbortError");
      if (i === WAITS.length - 1 || (e instanceof TypeError)) throw i === WAITS.length - 1 ? new Error("no answer") : e;       // TypeError: no connection, or a server that does not let its pictures be read
    } finally { leave(); clearTimeout(timer); signal?.removeEventListener("abort", give); }
  }
}
async function layer(id) {
  const M = await mods();
  return mine(M, M.S.layers.layers).find((l) => l.id === id);
}
// The relief (layer lidar_hillshade) from the terrain that lies here: always when a pixel is FAR metres or more, closer only when GURS does not answer.
// at(col, row) -> [e, n] of a corner of the picture; w × w pixels
// Far away it comes ready: as pictures on the map (relief/, tools/viewer_terrain.py), in 3D from the far levels of the terrain.
const RELIEF = "lidar_hillshade", FAR = 8;
async function relief(at, w) {
  const I = await index(), c = [at(0, 0), at(w, 0), at(0, w), at(w, w)], step = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / w;
  const k = near(Math.floor(Math.log2(step * (step > 40 ? 1.2 : 1))), I.finest, Math.max(5, ...Object.keys(I.have).map(Number))), S = 1000 * 2 ** k, es = c.map((q) => q[0]), ns = c.map((q) => q[1]), have = new Map();
  for (let x = Math.floor((Math.min(...es) - step) / S); x <= Math.floor((Math.max(...es) + step) / S); x++) for (let y = Math.floor((Math.min(...ns) - step) / S); y <= Math.floor((Math.max(...ns) + step) / S); y++) {
    if (I.have[k]?.has(`${x}_${y}`)) have.set(`${x}_${y}`, await heights(k, x, y));
  }
  const m = w + 2, h = new Float32Array(m * m).fill(NaN);
  if (have.size) for (let r = 0; r < m; r++) for (let q = 0; q < m; q++) {
    const a = (q - 0.5) / w, b = (r - 0.5) / w;                       // between the four corners: a picture is small enough for that
    const e = (c[0][0] * (1 - a) + c[1][0] * a) * (1 - b) + (c[2][0] * (1 - a) + c[3][0] * a) * b, n = (c[0][1] * (1 - a) + c[1][1] * a) * (1 - b) + (c[2][1] * (1 - a) + c[3][1] * a) * b;
    const x = Math.floor(e / S), y = Math.floor(n / S), t = have.get(`${x}_${y}`);
    if (t) h[r * m + q] = between(t, (e - x * S) / 2 ** k, ((y + 1) * S - n) / 2 ** k);
  }
  const img = new ImageData(w, w);
  for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) {
    const i = (r + 1) * m + q + 1, dx = (h[i + 1] - h[i - 1]) / (2 * step), dy = (h[i - m] - h[i + m]) / (2 * step), o = (r * w + q) * 4;
    if (Number.isNaN(dx + dy)) continue;                              // no terrain there: see-through
    img.data[o] = img.data[o + 1] = img.data[o + 2] = 300 * Math.max(0, (dx * 0.5 - dy * 0.5 + 0.7071) / Math.hypot(dx, dy, 1));      // light from the north-west, 45° high
    img.data[o + 3] = 255;
  }
  const g = new OffscreenCanvas(w, w);
  g.getContext("2d").putImageData(img, 0, 0);
  return g;
}
async function tile(p, req) {
  const [, , , , id, z, x, y] = p.split("/"), l = await layer(id), n = [z, x, y].map(Number);
  if (!l || !n.every(Number.isInteger)) return no(404, "Tega sloja ni.");
  const own = async () => new Response(await (await relief((c, r) => corner(n[0], n[1] + c / 256, n[2] + r / 256), 256)).convertToBlob({ type: "image/webp", quality: 0.9 }), { headers: { "Content-Type": "image/webp" } });
  if (id === RELIEF && (2 * HALF * 0.69) / 2 ** n[0] / 256 >= FAR) {
    const r = (await said()).relief?.includes(n[0]) ? await fetch(`${BASE}relief/${n.join("/")}.webp`).catch(() => null) : null;
    return r?.ok ? new Response(r.body, { headers: { "Content-Type": "image/webp" } }) : own();
  }                // 0.69: metres on the ground at 46° in one of Mercator
  let url = l.type === "xyz" ? xyzUrl(l, ...n) : mapUrl(l, 3857, mercator(...n), 256, 256);
  if (l.type === "wms" && l.params?.crs === "EPSG:3794") {          // as the app: the box around the tile in D96
    const c = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => corner(n[0], n[1] + i, n[2] + j)), e = c.map((q) => q[0]), m = c.map((q) => q[1]);
    url = mapUrl(l, 3794, [Math.min(...e), Math.min(...m), Math.max(...e), Math.max(...m)], 256, 256);
  }
  const host = new URL(url).host, look = () => (req.mode === "cors" ? new Response(null) : fetch(url, { mode: "no-cors", signal: req.signal }));    // asked by fetch (layers.js _askAgain): "try the picture again"
  if (closed.has(host)) return look();
  try { return await ask(url, req.signal); } catch (e) {
    if (id === RELIEF && e.name !== "AbortError") return own();
    if (!(e instanceof TypeError) || req.mode === "cors") throw e;
    const r = await look();                                          // fails too when there is no connection
    closed.add(host);
    return r;
  }
}

const HOLD = 8e6;                                                  // pixels: 32 MB
const held = new Map();                                             // the last pictures of maps, so that neighbouring patches do not ask twice
function picture(url, signal) {
  if (!held.has(url)) {
    const p = ask(url).then((r) => (r.ok && /^image/.test(r.headers.get("Content-Type") || "") ? r.blob() : null)).then((b) => b && createImageBitmap(b));
    held.set(url, p);
    p.then((b) => {
      if (!b) return held.delete(url);
      p.size = b.width * b.height;
      let all = 0;
      for (const q of held.values()) all += q.size || 0;
      for (const [k, q] of held) { if (all <= HOLD) break; if (q.size && q !== p) { held.delete(k); all -= q.size; } }
    }, () => held.delete(url));
  }
  if (signal?.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
  // a slow one is left out of this picture and is there when the page asks again (X-Cache: partial)
  return Promise.race([held.get(url).catch(() => null), new Promise((ok) => setTimeout(ok, 3500, null))]);
}
async function drawXyz(g, l, box, px, signal) {                      // Mercator tiles laid on a D96 patch; one tile is small enough for a straight (affine) turn
  const [e0, n0, e1, n1] = box, s = e1 - e0, at = lonLatOf((e0 + e1) / 2, (n0 + n1) / 2), native = l.zoom?.maxNative || l.zoom?.max || 19;
  const z = Math.max(0, Math.min(native, Math.round(Math.log2((2 * HALF * Math.cos(at.lat * Math.PI / 180)) / 256 / (s / px)))));
  const xs = [], ys = [];
  for (const [e, n] of [[e0, n0], [e1, n0], [e0, n1], [e1, n1]]) { const q = lonLatOf(e, n), r = q.lat * Math.PI / 180; xs.push((q.lon + 180) / 360 * 2 ** z); ys.push((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * 2 ** z); }
  const jobs = [];
  for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) jobs.push([x, y]);
  if (jobs.length > 64) return true;
  const pics = await Promise.all(jobs.map(([x, y]) => picture(xyzUrl(l, z, x, y), signal)));
  const to = ([e, n]) => [(e - e0) / s * px, (n1 - n) / s * px];
  jobs.forEach(([x, y], i) => {
    if (!pics[i]) return;
    const a = to(corner(z, x, y)), b = to(corner(z, x + 1, y)), c = to(corner(z, x, y + 1)), w = pics[i].width, h = pics[i].height;
    g.setTransform((b[0] - a[0]) / w, (b[1] - a[1]) / w, (c[0] - a[0]) / h, (c[1] - a[1]) / h, a[0], a[1]);
    g.drawImage(pics[i], 0, 0, w + 0.6, h + 0.6);                    // a little over the edge: no thin lines between the tiles
  });
  g.resetTransform();
  return pics.every(Boolean);
}
const lonLatOf = (e, n) => d96ToWgs84(e, n);                         // eslint-disable-line no-undef

function stronger(g, px, id, v) {                                    // the base over 100 %: more contrast (web/map/layers.js strongFilter, app/terrain/drape.py)
  const img = g.getImageData(0, 0, px, px), d = img.data, k = 1 + 0.8 * (Math.min(2, v) - 1), mid = 255 * (id.split("@")[0] === "gurs_dof" ? 0.33 : 0.75);
  for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = mid + (d[i] - mid) * k;
  g.putImageData(img, 0, 0);
}
async function drape(u, parts, signal) {
  const [e0, n0, s, px] = ["e0", "n0", "s", "px"].map((k) => Number(u.searchParams.get(k)));
  if (![e0, n0, s, px].every(Number.isFinite) || s <= 0 || s > 32000 || px < 64 || px > 1024) return no(400, "Napačen kos terena.");
  const box = [e0, n0, e0 + s, n0 + s], sheet = new OffscreenCanvas(px, px), g = sheet.getContext("2d");
  let whole = true, first = true;
  for (const [id, strength] of parts) {
    const l = await layer(id);
    if (!l) return no(404, "Tega sloja ni.");
    if (!strength) continue;
    const c = new OffscreenCanvas(px, px), q = c.getContext("2d");
    if (l.type === "xyz") whole = (await drawXyz(q, l, box, px, signal)) && whole;
    else if (l.type === "wms" || l.type === "arcgis_export") {
      const mine = () => relief((c, r) => [e0 + (c / px) * s, n0 + s - (r / px) * s], px), far = id === RELIEF && s / px >= FAR;
      let b = far ? await mine() : await picture(mapUrl(l, 3794, box, px, px), signal);
      if (!b && id === RELIEF) { b = await mine(); whole = false; }
      if (b) q.drawImage(b, 0, 0, px, px); else whole = whole && closed.has(new URL(l.url).host);
    }
    if (first && strength > 1) stronger(q, px, id, strength);
    first = false;
    g.globalAlpha = Math.min(1, strength);
    g.drawImage(c, 0, 0);
  }
  const blob = await sheet.convertToBlob({ type: "image/webp", quality: 0.86 });
  return new Response(blob, { headers: { "Content-Type": blob.type, "Cache-Control": "no-store", ...(whole ? {} : { "X-Cache": "partial" }) } });
}

// ------------------------------------------------------------------ the terrain
let tiles = null;
const index = () => (tiles ||= fetch(`${BASE}terrain/index.json`, { cache: "no-cache" }).then((r) => r.json()).then((j) => ({ ...j, have: Object.fromEntries(Object.entries(j.levels).map(([k, v]) => [k, new Set(v)])), finest: Math.min(...Object.keys(j.levels).map(Number)) })).catch((e) => { tiles = null; throw e; }));
const squeeze = async (bytes, how) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(how)).arrayBuffer());

async function decode(buf) {                                         // FMDT v1 (app/terrain/fmdt.py)
  const dv = new DataView(buf), per = dv.getUint8(5) > 5 ? 10 : 100, n = dv.getUint16(6, true), from = dv.getInt32(16, true), len = dv.getUint32(24, true), h = new Float32Array(n * n);
  const d = new Int16Array((await squeeze(new Uint8Array(buf, 28, len), new DecompressionStream("deflate"))).buffer);
  for (let r = 0, start = 0; r < n; r++) { start += d[r * n]; for (let c = 0, v = start; c < n; c++) { if (c) v += d[r * n + c]; h[r * n + c] = (v + from) / per; } }
  if (dv.getUint8(20) & 1) { const m = await squeeze(new Uint8Array(buf, 28 + len), new DecompressionStream("deflate")); for (let i = 0; i < n * n; i++) if ((m[i >> 3] >> (7 - (i & 7))) & 1) h[i] = NaN; }
  return { n, h };
}
async function encode(level, x, y, n, h) {
  const d = new Int16Array(n * n), mask = new Uint8Array(Math.ceil((n * n) / 8));
  let first = NaN, holes = false;
  for (let i = 0; i < n * n && Number.isNaN(first); i++) first = h[i];
  if (Number.isNaN(first)) return null;
  const from = Math.round(first * 100);
  for (let r = 0, start = 0; r < n; r++) for (let c = 0, v = start; c < n; c++) {
    const i = r * n + c;
    let now = Number.isNaN(h[i]) ? v : Math.round(h[i] * 100) - from;
    if (Number.isNaN(h[i])) { mask[i >> 3] |= 128 >> (i & 7); holes = true; }
    now = Math.max(v - 32767, Math.min(v + 32767, now));
    d[i] = now - v;
    v = now;
    if (!c) start = now;
  }
  const body = await squeeze(d, new CompressionStream("deflate")), tail = holes ? await squeeze(mask, new CompressionStream("deflate")) : new Uint8Array(0), head = new DataView(new ArrayBuffer(28));
  [70, 77, 68, 84, 1, level].forEach((b, i) => head.setUint8(i, b));
  head.setUint16(6, n, true); head.setInt32(8, x, true); head.setInt32(12, y, true); head.setInt32(16, from, true); head.setUint8(20, holes ? 1 : 0); head.setUint32(24, body.length, true);
  return new Blob([head.buffer, body, tail]);
}
const open = new Map();
function heights(level, x, y) {
  const k = `${level}/${x}_${y}`;
  if (open.has(k)) { const t = open.get(k); open.delete(k); open.set(k, t); return t; }
  const t = fetch(`${BASE}terrain/tiles/${k}.fmdt`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(decode);
  open.set(k, t);
  if (open.size > 16) open.delete(open.keys().next().value);        // ~4 MB each
  t.catch(() => open.delete(k));
  return t;
}
function between(t, col, row) {
  const c = Math.min(Math.floor(col), t.n - 2), r = Math.min(Math.floor(row), t.n - 2), a = col - c, b = row - r, i = r * t.n + c, h = t.h;
  const top = a ? h[i] * (1 - a) + h[i + 1] * a : h[i];
  return b ? top * (1 - b) + (a ? h[i + t.n] * (1 - a) + h[i + t.n + 1] * a : h[i + t.n]) * b : top;
}
async function heightAt(e, n, finest = 0) {
  const I = await index();
  for (let k = Math.max(I.finest, finest); k <= 5; k++) {
    const S = 1000 * 2 ** k, x = Math.floor(e / S), y = Math.floor(n / S);
    if (!I.have[k]?.has(`${x}_${y}`)) continue;
    const v = between(await heights(k, x, y), (e - x * S) / 2 ** k, ((y + 1) * S - n) / 2 ** k);
    if (!Number.isNaN(v)) return { h: v, level: k };
  }
  return null;
}
async function terrainTile(level, x, y) {
  const I = await index();
  if (I.have[level]?.has(`${x}_${y}`)) return file(`/terrain/tiles/${level}/${x}_${y}.fmdt`);
  const d = 2 ** (I.finest - level), X = Math.floor(x / d), Y = Math.floor(y / d);
  if (level >= I.finest || !I.have[I.finest].has(`${X}_${Y}`)) return no(404, "no such tile");
  const t = await heights(I.finest, X, Y), n = t.n, h = new Float32Array(n * n), c0 = (x - X * d) * (n - 1) / d, r0 = ((Y + 1) * d - (y + 1)) * (n - 1) / d;       // finer than what is here: straight in between, as the server
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = between(t, c0 + c / d, r0 + r / d);
  const body = await encode(level, x, y, n, h);
  return body ? new Response(body, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } }) : no(404, "no such tile");
}
async function many(points, fn) {
  const out = new Array(points.length);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < points.length) { const i = next++; out[i] = await fn(points[i]); } }));
  return out;
}
async function classes(u) {                                          // the kinds of ground of a patch (app/terrain/landcover.py class_grid)
  const [e0, n0, s, px] = ["e0", "n0", "s", "px"].map((k) => Number(u.searchParams.get(k))), I = (await said()).landcover, out = new Uint8Array(px * px), step = s / px, seen = new Map();
  if (!I || !(px >= 128 && px <= 2048) || !(s >= 256 && s <= 300000)) return no(400, "Napačen kos terena.");
  const cells = Math.round(I.tile / I.res), have = new Set(I.tiles);
  for (let r = 0; r < px; r++) for (let c = 0; c < px; c++) {
    const e = e0 + (c + 0.5) * step, n = n0 + s - (r + 0.5) * step, x = Math.floor(e / I.tile), y = Math.floor(n / I.tile), k = `${x}_${y}`;
    if (!have.has(k)) continue;
    if (!seen.has(k)) seen.set(k, await pixels(k, cells));
    const t = seen.get(k);
    if (t) out[r * px + c] = t[Math.min(cells - 1, Math.floor(((y + 1) * I.tile - n) / I.res)) * cells + Math.min(cells - 1, Math.floor((e - x * I.tile) / I.res))];
  }
  return new Response(out, { headers: { "Content-Type": "application/octet-stream" } });
}
async function pixels(k, cells) {                                     // the picture's colours are the kinds (tools/make_viewer.py checks that)
  const r = await fetch(`${BASE}landcover/${k}.png`);
  if (!r.ok) return null;
  const pic = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), g = new OffscreenCanvas(cells, cells).getContext("2d", { willReadFrequently: true });
  g.drawImage(pic, 0, 0);
  const d = g.getImageData(0, 0, cells, cells).data, out = new Uint8Array(cells * cells), of = new Map((await said()).landcover.colours.map(([c, n]) => [c, n]));
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] ? of.get((d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2]) || 0 : 0;
  return out;
}

async function terrain(p, u, req) {
  let m;
  if ((m = /^\/api\/terrain\/tile\/([0-8])\/(-?\d+)_(-?\d+)$/.exec(p))) return terrainTile(...m.slice(1).map(Number));
  if (p === "/api/terrain/height") {
    const at = [Number(u.searchParams.get("e")), Number(u.searchParams.get("n"))], h = await heightAt(...at);
    return h ? say({ e: at[0], n: at[1], ...h }) : no(404, "no terrain there");
  }
  if (p === "/api/terrain/heights") { const b = await req.json(); return say({ h: await many(b.points, async ([e, n]) => (await heightAt(e, n, b.finest || 0))?.h ?? null) }); }
  if (p === "/api/terrain/above") {
    const pts = (await req.json()).points, hs = await many(pts, ([e, n]) => heightAt(e, n)), over = pts.map((q, i) => (hs[i] ? q[2] - hs[i].h : null)).filter((v) => v !== null), n = over.filter((v) => v > 0).length;
    return say({ checked: over.length, above: n, share: over.length ? n / over.length : 0, max_m: Math.max(0, ...over) });
  }
  if (p === "/api/terrain/ortho") return drape(u, [["gurs_dof", 1]], req.signal);
  if (p === "/api/terrain/drape") return drape(u, (u.searchParams.get("layers") || "").split(",").filter(Boolean).map((x) => { const [id, o] = x.split(":"); return [id, o === undefined ? 1 : Number(o)]; }), req.signal);
  if (p === "/api/terrain/landcover/classes") return classes(u);
  if ((m = /^\/api\/terrain\/(landcover\/-?\d+_-?\d+\.png)$/.exec(p))) return file(`/${m[1]}`);
  if ((m = /^\/api\/terrain\/buildings\/(index|-?\d+_-?\d+\.bin)$/.exec(p))) return file(`/buildings/${m[1] === "index" ? "index.json" : m[1]}`);
  if ((m = /^\/api\/terrain\/(bridges|rails|roads|tunnels)\/-?\d+_-?\d+\.json$/.exec(p))) return say({ [m[1]]: [] });          // the app reads them from OpenStreetMap by a long question
  return no();
}

// ------------------------------------------------------------------ the rest
const HOSTS = ["brouter.de", "router.project-osrm.org", "api.open-meteo.com", "ipi.eprostor.gov.si", "gis.arso.gov.si", "meteo.arso.gov.si", "www.arso.gov.si", "geohub.gov.si"];
const places = new Map();
let line = Promise.resolve(), asked1 = 0;
async function outside(u, req) {
  const url = new URL(u.searchParams.get("url"));
  if (url.hostname === "nominatim.openstreetmap.org") {             // its rules: never while typing (stanje.json "places": this page asks after Enter), one question a second
    if (!(await said()).places) return say([]);
    if (!places.has(url.href)) {
      const mine = (line = line.then(() => new Promise((ok) => setTimeout(ok, Math.max(0, asked1 + 1100 - Date.now())))).then(() => { asked1 = Date.now(); }));
      await mine;
      if (req.signal.aborted) throw new DOMException("aborted", "AbortError");
      const r = await fetch(url);
      if (!r.ok) return no(502, "Iskanje krajev zdaj ne odgovarja.");
      places.set(url.href, await r.json());
    }
    return say(places.get(url.href));
  }
  if (url.protocol !== "https:" || !HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) return no(400);
  return fetch(url, { signal: req.signal });
}

const DIRS = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"], REACH = 30000;
let aid = null;
const aidPoints = () => (aid ||= fetch(`${BASE}tocke/prva-pomoc.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => d.points).catch((e) => { aid = null; throw e; }));
async function firstaid(p, u) {                                      // app/map/firstaid.py, from the shipped points only
  const kinds = u.searchParams.get("kinds")?.split(","), all = await aidPoints();
  if (p.endsWith("/points")) {
    const [w, s, e, n] = (u.searchParams.get("bbox") || "").split(",").map(Number);
    if (![w, s, e, n].every(Number.isFinite)) return no(400, "bbox must be w,s,e,n");
    return say({ points: all.filter((q) => q.lon >= w && q.lon <= e && q.lat >= s && q.lat <= n && (!kinds || kinds.includes(q.kind))), blocks: 1, missing: 0, skipped: 0, stale: false, fetched: 0 });
  }
  const at = [Number(u.searchParams.get("lat")), Number(u.searchParams.get("lon"))], count = near(Number(u.searchParams.get("n")) || 5, 1, 20), want = kinds || ["kit", "aed"], rad = Math.PI / 180;
  if (!(at[0] >= 45 && at[0] <= 47.3 && at[1] >= 13 && at[1] <= 17)) return no(400, "the point must be in or near Slovenia");
  const items = all.filter((q) => want.includes(q.kind)).map((q) => {
    const a = at[0] * rad, b = q.lat * rad, l = (q.lon - at[1]) * rad, k = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(l / 2) ** 2;
    const deg = (Math.atan2(Math.sin(l) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(l)) / rad + 360) % 360;
    return { ...q, dist_m: Math.round(2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(k))) * 10) / 10, bearing: Math.round(deg), dir: DIRS[Math.floor((deg + 22.5) / 45) % 8] };
  }).filter((q) => q.dist_m <= REACH).sort((a, b) => a.dist_m - b.dist_m).slice(0, count);
  return say({ from: at, kinds: want, items, radius_m: REACH, blocks: 1, missing: 0, stale: false, partial: false });
}

async function api(p, u, req) {
  if (p.startsWith("/api/store/")) return store(p, u, req);
  if (p.startsWith("/api/workshop/")) return workshop(p, req, u);
  if (p.startsWith("/api/layers/tile/")) return tile(p, req);
  const S = await said();
  if (req.method === "GET" && Object.hasOwn(S.answers, p)) return say(S.answers[p]);
  if (p.startsWith("/api/terrain/")) return terrain(p, u, req);
  if (/^\/api\/map\/firstaid\/(points|nearest)$/.test(p)) return firstaid(p, u);
  if (p === "/api/map/fetch") return outside(u, req);
  if (p === "/api/map/network") return say({ offline: false });
  if (/^\/api\/map\/(poi|points)\/[a-z0-9_]+$/.test(p) && req.method === "GET") return S.points.includes(p) ? file(`/tocke${p.slice(8)}.json`) : no();
  if (p === "/api/core/extensions" || p === "/api/layers" || p === "/api/layers/poi") {
    const M = await mods();
    if (p === "/api/layers") return say({ ...S.layers, layers: mine(M, S.layers.layers) });
    if (p === "/api/layers/poi") return say({ ...S.poi, categories: mine(M, S.poi.categories) });
    return say({ extensions: S.extensions.map((e) => ({ ...e, ...flags(M, e.id), ticked: M.on.has(e.id), off: !M.runs(e.id) })) });
  }
  return no(req.method === "GET" ? 404 : 409);
}
// 2c56c3136237242a
