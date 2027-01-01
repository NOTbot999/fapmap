// FAP račun (app/workshop/racun.py): the account of the private mods. It opens only when a code that works is pasted into the search (web/map/search.js);
// with an account there is also a button in 🧩 Modi. What a person types here goes only to the own app, as a body: never into an address, a log or storage.
//
// Contract:
//   looksSecret(text) -> bool           a whole, cut or mistyped code (the same rule as library/zaklep.py): it may not go to any other server
//   askCode(api, text) -> {hit, offline?, have?, name?}      never throws
//   openAccount({api, code?, hit?})       the window: hit "vabilo" asks for a name, "obnova" and "naprava" make this computer one more device of the account, else what is there
//   startAccount({api}, times?) -> stop() asks for news 25 s after the start and every 10 minutes (5 while a private mod is shown, 2 while it waits), only when there is an account
//   accountButton({api}) -> element       empty without an account

import { h, clear } from "../shell/dom.js";
import { t as text } from "./texts.js";
import { bus } from "./bus.js";
import { extensionNow, modsChanged, runningNow } from "./extensions.js";
import { showLine } from "../library/autoupdate.js";

const t = (k, v) => text(`racun.${k}`, v), A = "/api/racun";
const SECRET = /(?<![a-z0-9])fap\s*[-\u2010-\u2015\u2212_.]|(?<![a-z0-9])fap\s*(?:[a-z0-9]{4}\s+){2}|(?<![a-z0-9])fap[a-z0-9]{8}|(?:[a-z0-9]{4}[-\u2010-\u2015\u2212_]){3}[a-z0-9]|[a-z0-9]{24}|(?<![a-z0-9])(?:[a-z0-9]{4}\s+){5}[a-z0-9]/i;
export const looksSecret = (q) => SECRET.test(String(q ?? ""));

export async function askCode(api, code) {
  try { return await api.post(`${A}/koda`, { text: code }); } catch { return { hit: null, offline: true }; }
}

// the mods that came or went: the page follows, one line says so
async function follow(r) {
  if (!r.changed?.length) return;
  const mods = r.changed.filter((c) => c.why !== "device");
  if (mods.length) await modsChanged(mods);
  const names = (why) => r.changed.filter((c) => c.why === why).map((c) => c.name).join(", ");
  const said = [["new", "got"], ["gone", "lost"]].map(([why, k]) => names(why) && t(k, { list: names(why) })).filter(Boolean);
  if (names("device")) said.push(t("device_new", { list: names("device") }));
  if (said.length) showLine(said.join(" "), 12000);
}
let asking = null;
const refresh = (api) => (asking ??= api.post(`${A}/osvezi`, { open: shows() }).then(async (r) => { await follow(r); changed(r); return r; }).finally(() => { asking = null; }));
const seen = new Set();
const changed = (r) => { mine = new Set((r.mods || []).map((m) => m.id)); for (const fn of seen) fn(r); };

export function startAccount({ api }, { firstMs = 25000, everyMs = 600000, waitMs = 120000, openMs = 300000 } = {}) {
  let timer = 0, on = true;
  let warned = "";
  const run = async () => {
    let next = everyMs;
    // a copy made for another account does not run; it is said here, not in secret (app/workshop/racun.py strangers)
    try {
      const { mods, told } = await api.post(`${A}/tuji`, {});
      if (mods.length && mods.join() !== warned) { warned = mods.join(); showLine(`${t("stranger", { list: mods.join(", ") })}${told ? ` ${t("stranger_told")}` : ""}`, 30000); }
    } catch { /* later */ }
    try {
      const was = await api.get(A);
      if (was.have) { mine = new Set(was.mods.map((m) => m.id)); const r = await refresh(api); if (shows()) next = openMs; if (r.state === "caka" || r.failed?.length) next = waitMs; }
    } catch { /* later */ }
    if (on) timer = setTimeout(run, next);
  };
  // a new account waits for the owner: it is asked for sooner
  const sooner = (r) => { if (r.state === "caka") { clearTimeout(timer); timer = setTimeout(run, waitMs); } };
  seen.add(sooner);
  timer = setTimeout(run, firstMs);
  return () => { on = false; clearTimeout(timer); seen.delete(sooner); };
}

let inModi = null;
export function accountButton({ api }) {
  const el = h("p", { class: "racun-in", hidden: true }), b = h("button", { type: "button", class: "b-btn small", id: "racun-open", onclick: () => openAccount({ api }) });
  el.append(b);
  const show = (r) => { el.hidden = !r.have; b.textContent = r.have ? t("open", { number: r.number }) : ""; };
  seen.delete(inModi);                                     // the panel is drawn again and again
  seen.add(inModi = show);
  api.get(A).then(show).catch(() => {});
  return el;
}

// the kind and the name as the person chooses them; the system in one general word, which can be left out. They are only filled in from what every
// browser says of itself; no name of the computer, no user and no number is read
const KINDS = ["racunalnik", "telefon", "tablica"];
function guess(ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) {
  const system = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return { system, kind: /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) || (system === "Android" && !/Mobile/.test(ua)) ? "tablica" : /Android|iPhone/.test(ua) ? "telefon" : "racunalnik" };
}
function deviceFields() {
  const g = guess(), kind = h("select", { id: "racun-kind" }, KINDS.map((k) => h("option", { value: k, selected: k === g.kind || null }, t(`kind_${k}`))));
  const name = h("input", { type: "text", id: "racun-device", maxlength: 40, autocomplete: "off", spellcheck: "false", value: `${t(`kind_${g.kind}`)} 1` });
  const system = h("select", { id: "racun-system" }, ["", "Windows", "macOS", "Linux", "Android", "iOS"].map((k) => h("option", { value: k, selected: k === g.system || null }, k || t("system_none"))));
  let own = false;
  name.addEventListener("input", () => { own = true; });
  kind.addEventListener("change", () => { if (!own) name.value = `${t(`kind_${kind.value}`)} 1`; });
  return { el: h("div", { class: "racun-dev" }, h("label", {}, t("kind"), kind), h("label", {}, t("system"), system), h("label", {}, t("device"), name)), focus: () => name.focus(), value: () => ({ device: name.value, kind: kind.value, system: system.value }) };
}

// is a private mod of the account shown now (its view, in a window that can be seen)
let mine = new Set();
const shows = () => { const v = document.querySelector("#topbar .view-btn.active")?.dataset.view; return document.visibilityState === "visible" && VIEW_OF(v); };
const VIEW_OF = (v) => runningNow().some(({ ext }) => mine.has(ext.id) && (ext.views || []).some((x) => x.id === v));

let open = null;
export async function openAccount({ api, code = "", hit = "", name = "", have = false }) {
  open?.close();
  window.dispatchEvent(new Event("fapmap:release-keys"));
  const body = h("div", {}), bad = h("p", { class: "racun-bad", role: "alert" });
  const d = open = h("dialog", { class: "racun", id: "racun", "aria-labelledby": "racun-title" }, h("h2", { id: "racun-title" }, t("title")), body, bad);
  d.addEventListener("keydown", (e) => e.stopPropagation());                 // letters are not the keys of the map
  const shown = (r) => { if (r && !hit) state(r); };
  d.addEventListener("close", () => { seen.delete(shown); d.remove(); if (open === d) open = null; });
  document.body.append(d);
  d.showModal();
  let busy = false;
  const btn = (label, fn, attrs = {}) => h("button", { type: "button", class: "b-btn", onclick: fn, ...attrs }, label);
  const close = () => btn(t("close"), () => d.close());
  async function run(fn) {
    if (busy) return;
    busy = true; bad.textContent = "";
    const was = [...d.querySelectorAll("button")].filter((b) => !b.disabled);
    for (const b of was) b.disabled = true;
    try { await fn(); } catch (e) { bad.textContent = e?.message || t("failed"); }
    for (const b of was) b.disabled = false;
    busy = false;
  }
  // a second click does it
  function sure(label, words, fn, cls = "b-btn danger") {
    let asked = false;
    const b = btn(label, () => { if (!asked) { asked = true; b.textContent = words; return; } run(fn); }, { class: cls });
    return b;
  }
  const codeBox = (c) => {
    const copy = btn(t("copy"), async () => { try { await navigator.clipboard.writeText(c); copy.textContent = t("copied"); } catch { copy.textContent = t("copy_failed"); } });
    return h("div", { class: "racun-code" }, h("p", {}, h("strong", {}, t("recovery"))), h("code", { id: "racun-code" }, c), h("p", { class: "muted" }, t("recovery_note")), copy);
  };

  function form() {
    const who = h("input", { type: "text", id: "racun-name", maxlength: 40, autocomplete: "off", spellcheck: "false", value: name || null });
    const sur = h("input", { type: "text", id: "racun-surname", maxlength: 60, autocomplete: "off", spellcheck: "false" });
    const dev = deviceFields();
    const f = h("form", { onsubmit: (e) => { e.preventDefault(); run(async () => {
      const r = await api.post(A, { text: code, name: who.value, surname: sur.value, ...dev.value() });
      hit = ""; code = "";
      changed(r);
      state(r, have ? "" : (await api.post(`${A}/obnovitvena`, {})).code);
    }); } },
      h("p", {}, t(have ? "intro_have" : "intro")),
      h("label", {}, t("name"), who), h("label", {}, t("surname"), sur, h("small", { class: "muted" }, t("surname_note"))),
      have ? null : dev.el,
      h("p", { class: "muted" }, t("private")), h("p", { class: "muted", id: "racun-watch" }, t("watch")),
      h("div", { class: "racun-row" }, h("button", { type: "submit", class: "b-btn primary", id: "racun-go" }, t("go")), btn(t("cancel"), () => d.close())));
    clear(body).append(f);
    who.focus();
  }
  function join() {
    const dev = deviceFields();
    clear(body).append(h("form", { onsubmit: (e) => { e.preventDefault(); run(async () => {
      await api.post(`${A}/naprava`, { text: code, ...dev.value() });
      hit = ""; code = "";
      state(await refresh(api));
    }); } }, h("p", {}, t("join")), dev.el, h("p", { class: "muted", id: "racun-watch" }, t("watch")),
      h("div", { class: "racun-row" }, h("button", { type: "submit", class: "b-btn primary", id: "racun-join" }, t("join_go")), btn(t("cancel"), () => d.close()))));
    dev.focus();
  }
  const when = (s) => { const x = new Date(`${s}Z`); return isNaN(x) ? "" : x.toLocaleString("sl", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }); };
  function devices(r) {
    const place = h("div", {});
    return h("div", { class: "racun-devices", id: "racun-devices" }, h("p", {}, h("strong", {}, t("devices", { n: r.devices.length }))),
      h("ul", {}, r.devices.map((x) => h("li", {}, h("span", {}, x.name, h("span", { class: "muted" }, ` · ${t(`kind_${x.kind}`)}${x.system ? ` (${x.system})` : ""} · ${x.mine ? t("device_mine") : t("device_seen", { when: when(x.seen) })}`)),
        x.mine ? null : sure(t("device_remove"), t("device_remove_sure"), async () => { const y = await api.del(`${A}/naprava/${x.id}`); await follow(y); state(y); said(y); }, "b-btn small")))),
      place,
      r.devices.length < 3 ? btn(t("device_add"), () => run(async () => {
        const c = await api.post(`${A}/dodaj`, {});
        clear(place).append(h("div", { class: "racun-code" }, h("code", { id: "racun-add-code" }, c.code), h("p", { class: "muted" }, t("device_add_note", { n: c.minutes }))));
      }), { id: "racun-add" }) : h("p", { class: "muted" }, t("device_full")));
  }
  function state(r, fresh = "") {
    if (!r.have) { clear(body).append(h("p", {}, t("gone")), h("div", { class: "racun-row" }, close())); return; }
    const kept = fresh || body.querySelector("#racun-code")?.textContent || "", place = h("div", {});      // news from the receiver do not hide the code
    if (kept) place.append(codeBox(kept));
    // (the bar with the views is hidden in a new app: without this button nobody finds what has just come)
    const go = (m) => { const v = m.state === "ok" && r.state === "da" && extensionNow(m.id)?.views?.[0]; return v ? btn(t("mod_open"), () => { d.close(); bus.emit("view:open", { view: v.id }); }, { class: "b-btn small" }) : null; };
    const mods = (r.mods || []).map((m) => h("li", {}, `${m.name} ${m.version || ""}`, m.state === "ok" ? null : h("span", { class: "muted" }, ` · ${t(`mod_${m.state}`)}`), " ", go(m),
      m.state === "removed" && r.state === "da" ? btn(t("mod_again"), () => run(async () => { const x = await api.post(`${A}/namesti/${m.id}`, {}); await follow(x); state(x); said(x); }), { class: "b-btn small" }) : null));
    clear(body).append(...[
      h("p", { class: "racun-number", id: "racun-number" }, r.number), r.name ? h("p", {}, r.name) : null,
      h("p", { id: "racun-state", role: "status" }, t(r.moved ? "state_moved" : r.lost ? "state_lost" : `state_${r.state}`)),
      mods.length ? h("ul", { id: "racun-mods" }, mods) : null, place, r.moved || !r.devices?.length ? null : devices(r),
      h("div", { class: "racun-row" }, r.moved ? null : btn(t("refresh"), () => run(async () => { const x = await refresh(api); state(x); said(x); }), { id: "racun-refresh" }),
        kept ? null : btn(t("recovery_show"), () => run(async () => { place.append(codeBox((await api.post(`${A}/obnovitvena`, {})).code)); }), { id: "racun-recovery" }),
        sure(t("delete"), t("delete_sure"), async () => { const x = await api.del(A); await follow(x); changed({ have: false }); clear(body).append(h("p", { id: "racun-state" }, t("deleted")), h("div", { class: "racun-row" }, close())); }), close())].filter(Boolean));
  }
  const said = (r) => { bad.textContent = r.failed?.length ? r.failed.map((x) => `${x.id}: ${x.error}`).join(" ") : r.online || r.moved ? "" : t("offline"); };

  if (hit === "vabilo") form();
  else if (hit === "obnova" || hit === "naprava") join();
  else { hit = ""; await run(async () => state(await api.get(A))); }
  seen.add(shown);
}
