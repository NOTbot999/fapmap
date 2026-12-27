// What the mods of the collection »Detektiv pokrajine« share (docs/NACRT_DETEKTIV.md): puzzles that are the same for everybody on one
// day, and one notebook with the points and badges of all ten mods.
//
// Contract:
//   rng(seed) -> () => 0 … 1;  daySeed(date?, salt?) -> a seed from the day of the user's calendar;  pickOne(list, rand);  shuffle(list, rand) -> a new list
//   compass(de, dn) -> 0 … 7 (north, north-east …);  arrow(de, dn) -> "⬆️" …;  plain(text) -> small letters without č š ž (for comparing names)
//   badge(solved) -> "" | "🥉" | "🥈" | "🥇";  rank(points) -> 0 … 3;  added(book, id, points) -> the new book     (pure)
//   notebook(M, id) -> {el (for M.body), win(points) -> Promise<bool saved>}      M of modkit.js; kept in /api/store/detektiv/knjizica
//   data(name) -> Promise<the JSON of /shared/data/<name>.json> (read once)
import { h, clear, note, table, num, keeper } from "/shared/modkit.js";

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function daySeed(date = new Date(), salt = "") {
  let s = 2166136261;
  for (const ch of `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${salt}`) s = Math.imul(s ^ ch.codePointAt(0), 16777619);
  return s >>> 0;
}
export const pickOne = (list, rand) => list[Math.floor(rand() * list.length)];
export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const compass = (de, dn) => Math.round(((Math.atan2(de, dn) * 180 / Math.PI + 360) % 360) / 45) % 8;
export const arrow = (de, dn) => ["⬆️", "↗️", "➡️", "↘️", "⬇️", "↙️", "⬅️", "↖️"][compass(de, dn)];
export const plain = (s) => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const badge = (n) => (n >= 20 ? "🥇" : n >= 5 ? "🥈" : n >= 1 ? "🥉" : "");
export const rank = (p) => (p >= 5000 ? 3 : p >= 1500 ? 2 : p >= 300 ? 1 : 0);
const good = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
export function added(book, id, points) {
  const b = good(book), mods = good(b.mods), was = good(mods[id]);
  return { ...b, mods: { ...mods, [id]: { solved: (+was.solved || 0) + 1, points: (+was.points || 0) + Math.max(0, Math.round(points)) } } };
}

const MODS = ["primer-zaprt", "izdajalska-senca", "ena-stvar-laze", "od-kod-je-slika", "obris", "dvojcek-kraja", "slisim-profil", "stara-navodila", "soba-brez-sten", "imena-govorijo"];
let shared = null;                                             // one notebook for all open windows; in a test page it lives only as long as the page
const watchers = new Set();
export function notebook(M, id) {
  const { t, api } = M.host, W = (k, v) => t(`detektiv.${k}`, v);
  shared ||= { keep: keeper(api, "detektiv", "knjizica"), book: null };
  const line = h("summary", {}, W("book")), body = h("div", {}), el = h("details", { class: "mk-lesson" }, line, body), list = MODS.map((k) => [k, W(`mods.${k}`)]);
  const paint = () => {
    const mods = good(good(shared.book).mods), rows = list.map(([k, name]) => [k, name, good(mods[k])]), points = rows.reduce((s, r) => s + (+r[2].points || 0), 0);
    line.textContent = `${W("book")}: ${W("sum", { points: num(points), n: rows.filter((r) => r[2].solved).length, all: rows.length })}`;
    clear(body).append(note(W("rank", { r: W(`rank${rank(points)}`) })), table([W("mod"), W("solved"), W("points")], rows.map(([, name, m]) => [`${badge(+m.solved || 0)} ${name}`, num(+m.solved || 0), num(+m.points || 0)])), note(W("badges")));
  };
  watchers.add(paint); M.gone?.(() => watchers.delete(paint));
  const came = shared.keep.load().then((b) => { shared.book ||= b; paint(); });
  paint();
  return { el, async win(points) {
    await came;
    shared.book = added(shared.book, id, points);
    watchers.forEach((f) => f());
    const saved = await shared.keep.update((now) => added(now, id, points));
    if (!saved) M.host.toast(W("unsaved"));
    return saved;
  } };
}

const files = new Map();
export function data(name) {
  if (!files.has(name)) files.set(name, fetch(name.startsWith("/") ? name : `/shared/data/${name}.json`).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); }).catch((e) => { files.delete(name); throw e; }));
  return files.get(name);
}
