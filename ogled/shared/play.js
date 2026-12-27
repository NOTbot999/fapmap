// What the games of the collection »Igrišče Slovenija« share (docs/NACRT_IGRISCE.md): one table of the best results, the same task for everybody on one day, keys.
//
// Contract:
//   today(date?) -> "2026-12-24";   scored(book, id, points, {low (fewer is better), day}) -> the new book (pure): {mods: {id: {best, games, days: {day: best of that day}}}}, the last 14 days
//   board(M, id, {low, show = (v) => text}) -> {el (for M.body), win(points, daily: false | true | the day (today()) when the game began) -> Promise<"best" | "good" | null (not saved)>, use(part): from now on the record of this part (a route, a valley) only, done(): Promise<bool> the task of today was already won}      kept in /api/store/igrisce/lestvica
//   pad(el, {ArrowLeft: "left", …}) -> Set of what is held now; the keys count only while `el` (a canvas) has the focus
//   holdBtn(text, set, name) -> a button that holds `name` in the set as long as it is pressed (finger, mouse, Enter or the space bar)
import { btn, h, clear, note, table, num, keeper } from "/shared/modkit.js";
const good = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function scored(book, id, points, { low = false, day = null } = {}) {
  const b = good(book), mods = good(b.mods), was = good(mods[id]), better = (a, c) => (!Number.isFinite(a) ? c : low ? Math.min(a, c) : Math.max(a, c)), days = { ...good(was.days) }; if (day) days[day] = better(days[day], points);
  for (const k of Object.keys(days).sort().slice(0, -14)) delete days[k]; return { ...b, mods: { ...mods, [id]: { best: better(was.best, points), games: (+was.games || 0) + 1, days } } };
}
let shared = null; const watchers = new Set();
export function board(M, id, { low = false, show = (v) => num(v) } = {}) {
  const { t, api } = M.host, W = (k, v) => t(`igrisce.${k}`, v), whole = id; shared ||= { keep: keeper(api, "igrisce", "lestvica"), book: null }; const el = h("div", { class: "mk-note" });
  const paint = () => { const m = good(good(good(shared.book).mods)[id]), d = good(m.days)[today()]; clear(el).append(Number.isFinite(m.best) ? `🏅 ${W("best", { v: show(m.best), n: num(+m.games || 0) })}${Number.isFinite(d) ? ` · ${W("day", { v: show(d) })}` : ""}` : W("none")); };
  watchers.add(paint); M.gone?.(() => watchers.delete(paint)); const came = shared.keep.load().then((b) => { shared.book ||= b; paint(); }); paint();
  return { el, use(part) { id = part ? `${whole}:${part}` : whole; paint(); }, async done() { await came; return Number.isFinite(good(good(good(good(shared.book).mods)[id]).days)[today()]); }, async win(points, daily = false) { const mine = id; await came; const was = good(good(good(shared.book).mods)[mine]).best, top = !Number.isFinite(was) || (low ? points < was : points > was), o = { low, day: typeof daily === "string" ? daily : daily ? today() : null }; shared.book = scored(shared.book, mine, points, o); watchers.forEach((f) => f()); const ok = await shared.keep.update((now) => scored(now, mine, points, o)); if (!ok) M.host.toast(W("unsaved")); return ok ? (top ? "best" : "good") : null; } };
}
export function pad(el, keys) {
  const held = new Set(), down = (e) => { const k = keys[e.code]; if (!k || e.ctrlKey || e.metaKey || e.altKey) return; held.add(k); e.preventDefault(); e.stopPropagation(); }, up = (e) => { if (keys[e.code]) held.delete(keys[e.code]); };
  el.tabIndex = 0; el.addEventListener("keydown", down); el.addEventListener("keyup", up); el.addEventListener("blur", () => { for (const k of Object.values(keys)) held.delete(k); }); el.addEventListener("pointerdown", () => el.focus({ preventScroll: true })); return held;
}
export function holdBtn(text, held, name) {
  const b = btn(text, () => {}), on = (e) => { held.add(name); b.setPointerCapture?.(e.pointerId); e.preventDefault(); }, off = () => held.delete(name); b.addEventListener("pointerdown", on); for (const k of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(k, off); b.addEventListener("keydown", (e) => { if (e.code === "Enter" || e.code === "Space") { held.add(name); e.preventDefault(); } }); for (const k of ["keyup", "blur"]) b.addEventListener(k, off); b.style.touchAction = "none"; b.style.userSelect = "none"; return b;
}
