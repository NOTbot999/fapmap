// A new version of the app, said in the same way everywhere (user 1. 1. 2027: »Se zdaj nevidim update info, dodaj ga v nastavitve na vrhu«): the bar on top (shell.js), the
// card »Posodobitev« in ⚙ Nastavitve and in 🧩 Modi (web/library/view.js), and a dot on the buttons of both (shell.css, body.has-update). The public app asks the internet and
// offers the download, the private one looks into its folder of versions and opens the window of the mod »Posodobi« (the mod runs for it, its switch stays as it is).
//
// Contract:
//   startUpdates({api, bus, t, line(text)})      reads now and every 5 minutes (the server itself asks the internet less often, app/core/updates.py)
//   updateNow() -> /api/core/update as it was read last, or null;   onUpdate(fn) -> off()   fn() after every reading
//   versionName({version, made, commit}) -> "1.0.0-alpha4" or "1. jan. 2027, 18:52 (14b21f74)"      (pure)
//   newsOf(update) -> {list: [at most 3 lines], more: n}      (pure)   a note that says only the name of the version is no news
//   openUpdate()    what the big button does: the page with the download, the window of the mod, or, where the app can exchange itself ("self".ready, app/update/), the start of it.
//                   start, apply and back are sent only for a click; while it works the state is read every second
//   updateCard("top" | "foot", {keep}) -> element   keep: its panel is closed and opened again with the same element.   "top": full only while a newer version waits;  "foot": only while none does. It draws itself again
import { h, clear } from "./dom.js";
import { follow } from "../shared/modswitch.js";

const LOOK_MS = 5 * 60000, URL_ = "/api/core/update", MOD = "posodobi";
let ctx = null, now = null, busy = false;
const heard = new Set();

export const updateNow = () => now;
export const onUpdate = (fn) => { heard.add(fn); return () => heard.delete(fn); };
const when = (s) => new Date(s).toLocaleString("sl-SI", { dateStyle: "medium", timeStyle: "short" });
export const versionName = (v) => (v?.made ? `${when(v.made)}${v.commit ? ` (${v.commit.slice(0, 8)})` : ""}` : v?.version || "");
export function newsOf(u) {
  const all = (u?.news || String(u?.notes || "").split("\n")).map((x) => x.trim()).filter((x) => x && !/^FAP MAP( 3\.0)? \S+( \(.*različica\))?\.?$/.test(x));
  return { list: all.slice(0, 3), more: Math.max(0, all.length - 3) };
}

function take(r) {
  now = r;
  document.body.classList.toggle("has-update", !!r?.update);
  for (const fn of [...heard]) fn();
  if (WORK.includes(r?.self?.phase)) watch();
}
const look = async () => { const r = await ctx.api.get(URL_).catch(() => null); if (r) take(r); };

export async function openUpdate() {
  const u = now?.update;
  if (!u || busy) return;
  if (now.self?.ready) {
    if (["idle", "paused", "failed"].includes(now.self.phase)) await send("start", { version: u.version });
    ctx.bus.emit("view:open", { view: "library" });      // from the bar: its card stands on top there
    return;
  }
  if (!u.made) { if (u.download) window.open(u.download, "_blank", "noopener,noreferrer"); return; }
  busy = true;
  const { api, bus, t, line } = ctx;
  try {
    const q = { id: MOD, done: false };
    bus.emit("mod:open", q);                             // it runs already
    if (!q.done) {
      const rec = await api.post(`/api/workshop/run/${MOD}`, {});
      await follow([{ id: MOD, version: rec.version, enabled: true, type: "extension" }]);
      bus.emit("mod:open", q);
    }
    if (!q.done) line(t("update.open_failed"));
  } catch (e) { line(String(e?.message || e)); }
  busy = false;
}

async function checkNow(button) {
  button.disabled = true;
  button.textContent = ctx.t("update.checking");
  try { take(await ctx.api.post(`${URL_}/check`, {})); } catch (e) { ctx.line(String(e?.message || e)); take(now); }
}

// ---- the app exchanges itself
const WORK = ["looking", "downloading", "preparing", "closing"];
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`).replace(".", ",");
let watching = false;
async function watch() {
  if (watching) return;
  watching = true;
  while (WORK.includes(now?.self?.phase)) { await wait(1000); await look(); }
  watching = false;
}
async function send(what, body = {}) {
  try { await ctx.api.post(`${URL_}/${what}`, body); } catch (e) { ctx.line(String(e?.message || e)); }
  await look();
}
// the program is exchanged when every window is closed; then it opens again by itself
async function leaveWith(what, body) {
  await send(what, body);
  if (now?.self?.phase !== "closing") return;
  [...document.querySelectorAll(".up-top")].find((e) => e.offsetWidth)?.scrollIntoView?.({ block: "nearest" });      // asked for at the foot of the page, said on top
  await wait(1200);
  window.close();                                        // asks about unsaved work, as the × of the window does
}

// what stands in the card while it can do so; text() and bar are changed in place, the buttons stay
function selfPart(u, t) {
  const s = now.self, p = s.phase, T = (k, v) => t(`update.self.${k}`, v), b = (k, run, cls = "up-check") => h("button", { type: "button", class: cls, dataset: { up: k }, onclick: run }, T(k));
  const start = () => send("start", { version: u?.version || s.version }), stop = [b("pause", () => send("pause")), b("cancel", () => send("cancel"))];
  if (p === "looking" || p === "downloading" || p === "preparing") return [h("p", { class: "up-doing", role: "status" }, T(p)), h("progress", { class: "up-bar", max: "1", value: "0" }), h("small", { class: "up-size" }), ...(p === "preparing" ? [] : stop)];
  if (p === "paused") return [h("p", { role: "status" }, s.full ? T("full", { size: size(s.total || 0) }) : T("paused", { done: size(s.done || 0), total: size(s.total || 0) })), b("go_on", start, "up-go"), b("cancel", () => send("cancel"))];
  if (p === "ready") return [h("p", { role: "status" }, T("ready")), b("apply", () => leaveWith("apply", { version: s.version }), "up-go"), b("cancel", () => send("cancel"))];
  if (p === "closing") return [h("p", { role: "status" }, T("closing")), b("again", () => leaveWith("apply", { version: s.version }))];
  if (p === "failed") return [h("p", { class: "up-bad", role: "alert" }, s.error), b("retry", start, "up-go"), u?.download ? h("a", { href: u.download, target: "_blank", rel: "noopener noreferrer" }, T("page")) : ""];
  return u ? [b("start", start, "up-go"), s.size ? h("small", {}, T("size", { size: size(s.size) })) : ""] : [];
}
function tick(el) {
  const s = now?.self, bar = el.querySelector?.(".up-bar");
  if (!bar || !s) return;
  const share = s.phase === "downloading" && s.total ? s.done / s.total : s.share || 0;
  bar.value = share;
  el.querySelector(".up-size").textContent = s.phase === "downloading" && s.total ? `${size(s.done)} / ${size(s.total)}` : `${Math.round(share * 100)} %`;
}
// one click asks, the second one does it
function backPart(t) {
  const s = now.self, v = s?.previous?.version, el = h("p", { class: "up-back" });
  if (!v || s.phase !== "idle") return "";
  const ask = () => { el.replaceChildren(h("button", { type: "button", class: "up-check", dataset: { up: "back" }, onclick: () => { el.replaceChildren(h("span", {}, t("update.self.back_sure", { version: v })), " ", h("button", { type: "button", class: "up-check", dataset: { up: "back_yes" }, onclick: () => leaveWith("back") }, t("update.self.back_yes")), " ", h("button", { type: "button", class: "up-check", onclick: ask }, t("update.self.no"))); } }, t("update.self.back", { version: v }))); };
  ask();
  return el;
}

export function updateCard(place, { keep = false } = {}) {
  const el = h("section", { class: `up-card up-${place}` });
  let drawn = "";
  function draw() {
    const u = now?.update, t = ctx?.t, key = JSON.stringify([now?.enabled, now?.offline, now?.error, now?.good, now?.current, u, now?.self && { ...now.self, done: 0, share: 0 }]);
    if (key === drawn && !el.querySelector?.("[disabled]")) { tick(el); return; }          // the same: what has the focus keeps it
    drawn = key;
    const own = now?.self?.ready && !u?.made, works = own && now.self.phase !== "idle";
    const at = ["up-check", "up-go"].find((c) => el.contains?.(document.activeElement) && document.activeElement.classList.contains(c));
    clear(el);
    el.hidden = !now?.enabled || (place === "top") !== !!(u || works);
    if (el.hidden) return;
    const check = h("button", { type: "button", class: "up-check", onclick: (e) => checkNow(e.currentTarget) }, t("update.check"));
    const bad = now.offline ? t("update.offline") : now.error ? t("update.error") : "";
    const last = now.good ? t("update.checked", { at: when(now.good) }) : "";
    if (now.self?.last) el.append(h("p", { class: now.self.last.ok ? "up-said" : "up-said up-bad", role: "status" }, now.self.last.text, " ", h("button", { type: "button", class: "up-check", dataset: { up: "seen" }, onclick: () => send("seen") }, t("update.self.seen"))));
    if (!u && works) el.append(h("h4", {}, `⬆ ${t("update.card")}`), ...selfPart(null, t));
    else if (u) {
      const { list, more } = newsOf(u);
      el.append(h("h4", {}, `⬆ ${t("update.card")}`), h("p", { class: "up-to" }, h("span", {}, versionName(now.current) || t("update.unknown")), " → ", h("b", {}, versionName(u))),
        list.length ? h("ul", {}, list.map((x) => h("li", {}, x)), more ? h("li", { class: "up-more" }, t("update.and_more", { n: more })) : "") : "",
        ...(own ? selfPart(u, t) : [now.self?.why ? h("small", {}, now.self.why) : "", u.made || u.download ? h("button", { type: "button", class: "up-go", onclick: openUpdate }, u.made ? t("update.install") : t("update.download")) : ""]));
    } else {
      // »the newest« only when the last look told so
      el.append(h("p", { role: "status" }, bad || (now.good ? t("update.newest", { version: versionName(now.current) || t("update.unknown") }) : t("update.not_yet")), " ", last ? h("small", {}, last) : ""), now.offline ? "" : check);
    }
    if (u && bad) el.append(h("small", {}, bad));
    if (own || now.self?.previous) el.append(backPart(t));
    tick(el);
    if (at) (el.querySelector(`.${at}`) || el.querySelector("button"))?.focus();
  }
  const off = onUpdate(() => (el.isConnected || keep || !el.dataset.seen ? draw() : off()));
  draw();
  setTimeout(() => { el.dataset.seen = "1"; }, 0);           // from then on: no longer on the page = no longer drawn
  return el;
}

export function startUpdates(context) {
  ctx = context;
  const { bus } = ctx;
  setInterval(look, LOOK_MS);
  bus.on("map:network", look);                          // »Brez povezave« on or off
  return look();
}
