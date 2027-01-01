// The terrain that mods bring (Teren 4 m, Teren 1 m and its nine parts, user 25. 12. 2026): how far each download is, and the page follows when another
// terrain is in use. The server fetches in the background (app/terrain/packs.py); this only asks it, every second while something runs.
//
// Contract:
//   startPacks({bus, api, t, line})   once, by the shell: line(text) shows a short line when a download ends or fails; every change of the terrain in use
//                                     goes out as bus "lidar:uploads", so Slovenija 3D and whoever keeps heights loads them again
//   readPacks() -> the state {tag, own, follows, finest, best, online, folder, busy, items: {mod id: {state, name, on, level, done, total, speed, error, lying}}} | null (no answer)
//   packsNow() -> the last one read      packDo(id, "get" | "stop" | "drop") -> the new one; throws with the server's words
//   onPacks(fn(state)) -> off
//   sumOf(items, ids) -> {n: of these mods whose terrain is here, all: those with terrain to fetch, bytes: on the disk}   (pure, tested in node)
//   terrainNote(state, id, t) -> what the switch of this mod does now: its terrain is drawn, a finer one is, or it is not fetched yet; "" when there is
//                                     nothing to say. t: the shared texts (texts.js)   (pure, tested in node)
//   hiddenNote(state, id, t) -> only why its terrain is not seen (the person's own or a finer one is drawn), or ""
//   gb(bytes) -> "2,3 GB"        eta(row) -> seconds left, or null        ended(before, now) -> [{id, name, ok, error}]   (pure, tested in node)

const EVERY_MS = 1000, SOON_MS = 250, FIRST_MS = 6000;
const RUNS = new Set(["wait", "get", "check"]);
const fns = new Set();
let host = null, state = null, timer = 0, unseen = false, asked = 0, wanted = 0;      // unseen: a mod was switched before the first reading; wanted > asked: switched since the last question

export const gb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.max(n ? 1 : 0, Math.round(n / 1e6))} MB`);
export const eta = (r) => (r?.speed > 0 ? Math.round((r.total - r.done) / r.speed) : null);

export function sumOf(items, ids) {
  const rows = ids.map((id) => items?.[id]).filter((r) => r && r.state !== "app");
  return { n: rows.filter((r) => r.state === "have" || r.state === "own").length, all: rows.length, bytes: rows.reduce((a, r) => a + (r.state === "own" ? 0 : r.done || 0), 0) };
}

// follows: the person's own folder is drawn as precisely as the switches say (app/terrain/packs.py, user 28. 12. 2026). Where it does not (a safe start, terrain_url),
// every switch looks the same with a whole 1 m terrain: it has to be said.
export function hiddenNote(all, id, t) {
  const r = all?.items?.[id], own = all?.own ?? null, finest = all?.finest ?? null;
  if (!r) return "";
  const mine = !all.follows && (r.state === "own" || (r.state !== "app" && own !== null && own <= r.level));
  if (mine && (finest === null || finest >= own)) return t("terrain_mods.own", { m: 2 ** own });
  return finest !== null && finest < r.level ? t("terrain_mods.finer", { m: 2 ** finest }) : "";
}

export function terrainNote(all, id, t) {
  const r = all?.items?.[id];
  if (!r) return "";
  if (all.follows && r.on === false && ["own", "app", "have"].includes(r.state)) return "";
  const hidden = RUNS.has(r.state) ? "" : hiddenNote(all, id, t);
  if (hidden) return hidden;
  if (r.state === "app" || r.state === "have" || r.state === "own") {
    if (r.on === false || (r.state === "own" && all.best > r.level) || (r.state === "app" && (all.finest ?? null) === null)) return "";                      // a safe start; no terrain at all
    return t(`terrain_mods.${(all.best ?? r.level) < r.level ? "drawn_part" : r.state === "own" ? "drawn_own" : "drawn"}`, { m: 2 ** r.level });
  }
  return [t(`terrain_mods.${r.state}`, { done: gb(r.done), total: gb(r.total) }), r.error].filter(Boolean).join(" ");
}

export function ended(before, now) {
  const out = [];
  for (const [id, r] of Object.entries(now?.items || {})) {
    const was = before?.items?.[id];
    if (!was || !RUNS.has(was.state) || RUNS.has(r.state)) continue;
    if (r.state === "have") out.push({ id, name: r.name, ok: true, error: null });
    else if (r.error) out.push({ id, name: r.name, ok: false, error: r.error });
  }
  return out;
}

function took(next) {
  const before = state;
  state = next;
  if (before ? before.tag !== next.tag : unseen) host.bus.emit("lidar:uploads", { version: Date.now() });
  for (const x of ended(before, next)) host.line?.(host.t(x.ok ? "terrain_mods.done" : "terrain_mods.failed", { name: x.name || x.id, error: x.error || "" }));
  for (const fn of [...fns]) { try { fn(next); } catch (e) { console.error("terrain packs", e); } }
  again(wanted > asked ? SOON_MS : next.busy ? EVERY_MS : 0);
  return next;
}

function again(ms) {
  clearTimeout(timer);
  if (ms) timer = setTimeout(readPacks, ms);
}

export async function readPacks() {
  if (!host) return null;
  asked = wanted;
  try { return took(await host.api.get("/api/terrain/packs")); } catch { if (state?.busy) again(5 * EVERY_MS); return null; }
}

export const packsNow = () => state;

export async function packDo(id, what) {
  return took(await host.api.post(`/api/terrain/packs/${encodeURIComponent(id)}`, { do: what }));
}

export function onPacks(fn) {
  fns.add(fn);
  return () => fns.delete(fn);
}

export function startPacks(h) {
  host = h;
  again(FIRST_MS);                                        // the start of the app comes first
  h.bus.on("workshop:installed", ({ type } = {}) => { if (type === "extension" || type === "all") { unseen ||= !state; wanted++; again(SOON_MS); } });
}
