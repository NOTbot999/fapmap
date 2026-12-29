// 🧩 Modi (SPEC 1.8, Part 2 F; the top-bar view "library", called Knjižnica before 2026-12-11 M-1): the workshop
// client and the mod menu (P8-1). Mods are small packages of different kinds: caves, 3D objects (buildings, trees,
// bridges …), map layers, markers and UI themes. Login / register with an invite; "Na strežniku" (browse the library:
// search, type, licence, sort by updated / newest / rating / name, only updates); "Nameščeni" (the installed mods:
// switch on / off, update, delete completely, rate with stars and a short review); "🕘 Zgodovina" (one compact row
// per mod ever installed, deleted ones too; its events, size, licence and author only when the row is clicked);
// item card (picture, description, licence, versions, author, rating, reviews); "Moje" (my uploads and their review
// state), uploads (a builder cave, a GLB object, a ready .fapobj) and the review queue for moderators and the owner.
// Every row shows its state at a glance (mods.js modState): ✅ Aktiven, ⏸ Izklopljen, 👻 Ni naložen (a faded "ghost"
// row with ⬇ Namesti while the server has it) or Ni več na strežniku, and "posodobitev x.y.z". When the library does
// not answer, "Nameščeni" and "Zgodovina" still work (mods keep working).
//
// Every picture stands in the frame of its kind (web/shared/modframe.js) and one search with groups of ticks serves the repository and the installed
// mods (facets.js, user 26. 12. 2026).
//
// The page talks only to the app server (/api/workshop/*); the app server calls the library and keeps the token.
// Contract (shell view): mount(el, {bus, state, api}); listens to bus "workshop:autoupdated" (the lists drop the done
// update); sends bus "workshop:installed" {id, version, enabled, type}
// after an install, an update, a switch on / off or a delete (version null), so Slovenija 3D, the map (layers,
// markers) and the theme reload (a switched-off mod is not served to them any more). A fresh install of a layer or
// marker mod switches it on in ▤ Sloji / 📍 Markerji; a delete takes it out of the shared state.
// Previews (2026-12-11): every row shows a small picture of the mod (mods.js previewSrc): the cover of its screenshots,
// else a picture the server drew (layer, markers, theme, collection). The card shows it large and all screenshots
// ("Slike", click = enlarge); the author, a moderator or the owner adds (as many as wanted, at most 80), replaces, orders and removes them
// and picks the cover (★), without a new version. Collections ("zbirka"): the card
// lists the members with their state (✅ / ⏸ / 👻); "Namesti zbirko" installs the collection and then its missing
// members one by one with a progress bar; switching it off / on switches its members; deleting it asks
// "Izbrišem tudi mode v zbirki?" (members another installed collection uses are kept by the app server).
// Packed collections ("pakirana zbirka", 2026-12-11): one mod holding its parts (layers, markers, 3D objects, caves):
// installed, switched, updated and deleted as one; the card lists "Pakirana zbirka – N delov" with each part's picture
// and type; its layers / markers are in ▤ Sloji / 📍 Markerji under "🧩 Modi › <name>".
//
// BeamNG-like mod manager (2026-12-13, the user: "opcija vklopa/izklopa moda … po načinu BeamNG.drive"):
//   🌐 Repozitorij   a grid of mod cards (picture in the frame of its kind, name, author, ★, downloads, size;
//                    facets.js), one search with groups of ticks and a sort; a click opens the detail page
//                    (gallery, description, versions and changes) with ⬇ Naroči (download, check, install; a subscribed
//                    mod updates itself: POST /api/workshop/autoupdate at start and every 30 minutes, shell.js) and Odjavi
//                    (removes it).
//   🗂 Moje zbirke, Vse   the same list with only the collections (each with its mods), and with everything
//   📦 Moji modi     every installed mod but the collections (and the extensions of the source folder) with an on / off switch, Vklopi vse /
//                    Izklopi vse, Posodobi vse, 📂 Namesti iz datoteke (also drag and drop of .fapobj / .fapext onto the
//                    view) and the same search (ticks: kind, modpack, state …); each row: its source
//                    (🌐 Repozitorij / 📄 Iz datoteke / 🛠 Iz izvorne mape), ⟳ naročen, size, what it adds (sloj, oznake,
//                    3D videz …) and its state (Aktiven, Izklopljen, Počiva – a conflict's loser, Velja ob naslednjem
//                    zagonu, Osveži stran). ⚠ Spori: two switched-on 3D looks – the user picks the winner. 🛡 Varni zagon:
//                    the banner in a safe start (no mod at all in this run) and the switch for the next start.
//   ✎ Uredi zbirke  the person puts mods into collections and makes their own (sets.js, 25. 12. 2026)
//   A switch takes effect at once (extensions.js modsChanged: a mod with code is taken down or started in this page, then
//   bus "workshop:installed": the map, Slovenija 3D and the theme reload). "Osveži stran" is offered only when a part of
//   an older mod may be left; a restart only for a new version whose older Python code already ran.
//   The author's tabs stay: ⬆ Oddaj (at least 3 pictures), ✍ Moje oddaje, 🕘 Zgodovina, 🛡 Pregled (moderators).

import { modLink } from "../shared/modlink.js";
import { h, clear } from "../shell/dom.js";
import { isPhone } from "../shell/phone.js";
import { dependsOn, loadExtensions, needsReload } from "../shared/extensions.js";
import { follow, loseWork, switchMod } from "../shared/modswitch.js";
import { firstLine, isSet, membersOf, stopsWith } from "../shared/modsets.js";
import { lookMaker } from "./lookmaker.js";
import { createSets } from "./sets.js";
import { dataHere, terrainRow, terrainSum } from "./terrainrow.js";
import { gb } from "../shared/terrainpacks.js";
import { createKeep } from "../shared/keep.js";
import { t as text, loadPartTexts } from "../shared/texts.js";
import { framed, KIND_COLOUR, kindOf } from "../shared/modframe.js";
import { GROUPS, packsOf, search as deepSearch, SORT_DIR, SORT_KEYS, sortRows } from "./facets.js";
import { modPage } from "./page.js";
import { REVIEW_MAX, TYPES, TYPE_ICON, cardPicture, cleanReview, collectionPlan, connMessage,
  fitSize, historyLine, managerSummary, memberSummary, modFile, modLayerIds,
  modState, moveShot, newer, previewSrc, ratingLine, rowState, shotsGate, sourceKey, starText, withoutMod } from "./mods.js";

const t = (k, v) => text(`library.${k}`, v);
const W = "/api/workshop";
const MOD = new Set(["moderator", "owner"]);

let ctx = null;
// what is installed, in three tabs: the mods, the collections, both together (user 25. 12. 2026)
// a mod that came with the app and waits in 🌐 Repozitorij: not switched on, and never taken from there (docs/NACRT_KNJIZNICA_MODOV.md)
const unasked = (r) => r.source === "shelf" || (r.ships === "shelf" && r.enabled === false && !r.taken && !r.guest);
// one that runs with a switched-on collection does not wait: it stands in 📦 Moji modi while the collection is on
const onShelf = (r) => unasked(r) && !(r.via || []).length;
const MINE = ["installed", "sets", "all"], onMine = () => MINE.includes(S.tab);
const S = { status: null, tab: "installed", items: [], sel: null,
  known: new Map(),                   // every mod that is here or came with the app, by its id (the pages of mods, the pictures of modpacks)
  trail: [], page: null, scroll: null,          // the pages of mods behind the one that is open, the one that is open, where the list stood
  q: "", hidden: false, updates: [], queueCount: 0, online: true, histOpen: new Set(),
  picks: {}, moreOf: new Set(),       // the ticks of the search (facets.js), and its groups that show every value
  sort: "name", dir: SORT_DIR.name,       // kept in library/prefs (ui.keep)
  mgr: { extensions: [], conflicts: [], safe: { on: false }, safe_next: false }, reloadNeeded: false };
const PICTURE_MAX = 4 * 1048576;          // the mod server's screenshot_mb (library/config.py); bigger ones are shrunk
const ui = {};

const role = () => S.status?.user?.role || null;
// the owner, or a person the owner authorised to give the permission to view caves (2026-12-23)
const grantsCaves = () => role() === "owner" || !!S.status?.user?.can_grant_caves;
const date = (s) => (s ? new Date(s * 1000).toLocaleDateString("sl-SI") : "–");
const dateTime = (s) => (s ? new Date(s * 1000).toLocaleString("sl-SI", { dateStyle: "short", timeStyle: "short" }) : "–");
const typeText = (typ) => `${TYPE_ICON[typ] || "📦"} ${t(`types.${typ}`) || typ}`;
const mb = (n) => (!n ? "–" : n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} GB` : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`);
const err = (e) => t("error", { msg: e?.message || String(e) });
const DATA_MODS = new Set(["layer", "markers", "theme", "look3d", "collection"]);

// a small picture of the mod in the frame of its kind (its icon when it has none)
// (a modpack: a small sign for each of its mods); size null = as big as its box
const kindsIn = (it) => membersOf(it).map((id, i) => { const r = S.known.get(id) || S.items.find((x) => x.id === id) || (it.members[i]?.type ? it.members[i] : null); return r ? kindOf(r) : null; });
const frameOf = (it, size) => framed(it, { src: previewSrc(it), kinds: isSet(it) ? kindsIn(it) : [],
  icon: it?.icon || TYPE_ICON[it?.type] || "📦", size: size || 100, tight: !size, title: t(`kinds.${kindOf(it)}`) });
function thumb(it) {
  return h("span", { class: "l-thumb framed" }, frameOf(it, 46));
}

// a status line with a progress bar (installing a collection)
function progress(msg, done, total) {
  say(msg);
  ui.msg.append(" ", h("progress", { class: "l-progress", max: String(total), value: String(done) }));
}

// the line is at the top of the page: for SAY_MS after a message it stays in sight also when the page is scrolled down
// (user 23. 12.: the buttons at the bottom of a long form "did nothing", their message was above the screen)
const SAY_MS = 10000;
let sayTimer = 0;
function say(msg, kind = "") {
  ui.msg.textContent = msg || "";
  ui.msg.className = `b-status ${kind}${msg ? " fresh" : ""}`;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => ui.msg.classList.remove("fresh"), SAY_MS);
}

async function guard(fn, el) {
  try { return await fn(); } catch (e) { say(err(e), "err"); if (el) el.disabled = false; return undefined; }
}

// ------------------------------------------------------------------ connection and login
async function loadStatus() {
  try { S.status = await ctx.api.get(`${W}/status`); } catch (e) { S.status = { url: "?", reachable: false, error: e.message }; }
  paintAccount();
  paintTabs();
  loadQueueCount();
}

function field(label, input, note) {
  return h("label", { class: "b-field" }, label, input, note ? h("small", {}, note) : null);
}

function paintAccount() {
  const st = S.status || {};
  clear(ui.account);
  clear(ui.conn);
  S.online = !!st.reachable;
  // ONE connection line (2026-12-11): the app starts a local mod server itself; if it still does not answer,
  // "Strežnik z modi ni dosegljiv. [Poskusi znova]" with the details folded away
  const cm = connMessage(st);
  if (cm.ok) ui.conn.append(h("p", { class: "l-conn ok", id: "l-conn" }, t("conn_ok", { url: cm.url })));
  else {
    const retry = h("button", { type: "button", class: "b-btn small", id: "l-retry", onclick: () => retryServer(retry) },
      t("conn_retry"));
    ui.conn.append(h("div", { class: "l-conn down", id: "l-conn", role: "status" },
      h("span", {}, t(cm.key)), " ", retry,
      h("details", { class: "l-conn-more" }, h("summary", {}, t("conn_details")),
        h("p", {}, t("conn_address", { url: cm.url || "?" })),
        cm.details.map((d) => h("p", { class: "l-conn-detail" }, d)),
        h("p", {}, t(cm.local ? "conn_hint_local" : "conn_hint_remote")),
        h("p", {}, t("offline_note")))));
  }
  const sum = document.getElementById("l-acct-sum");
  if (sum) sum.textContent = `👤 ${st.user ? st.user.name : t("login")}${cm.ok ? "" : " · ⚠"}`;
  ui.paintChips?.();
  if (st.user) {
    ui.account.append(h("p", { id: "l-user" }, t("logged_as", { name: st.user.name, role: t(`roles.${st.user.role}`) }), " ",
      h("button", { type: "button", class: "b-btn small", id: "l-logout", onclick: async () => {
        await guard(() => ctx.api.post(`${W}/logout`, {}));
        await loadStatus();
        refresh();
      } }, t("logout"))));
    if (!st.user.can_view_caves) ui.account.append(h("p", { class: "muted small", id: "l-no-caves" }, t("no_caves_right")));
    const old = h("input", { type: "password", autocomplete: "current-password" });
    const nw = h("input", { type: "password", autocomplete: "new-password" });
    ui.account.append(h("details", { class: "l-more" }, h("summary", {}, t("change_pw")),
      field(t("old_pw"), old), field(t("new_pw"), nw, t("password_rule")),
      h("button", { type: "button", class: "b-btn small", onclick: () => guard(async () => {
        await ctx.api.post(`${W}/password`, { old: old.value, new: nw.value });
        old.value = nw.value = "";
        say(t("pw_changed"), "ok");
      }) }, t("save"))));
  } else {
    const name = h("input", { type: "text", id: "l-name", autocomplete: "username" });
    const pw = h("input", { type: "password", id: "l-pw", autocomplete: "current-password",
      onkeydown: (e) => { if (e.key === "Enter") doLogin(); } });
    const doLogin = () => guard(async () => {
      await ctx.api.post(`${W}/login`, { name: name.value.trim(), password: pw.value });
      pw.value = "";
      say("");
      await loadStatus();
      refresh();
    });
    ui.account.append(h("p", { class: "muted small" }, t("not_logged")),
      h("div", { class: "l-login" }, field(t("name"), name), field(t("password"), pw),
        h("button", { type: "button", class: "b-btn primary", id: "l-login", onclick: doLogin }, t("login"))));
    const rn = h("input", { type: "text", autocomplete: "username" }), rp = h("input", { type: "password", autocomplete: "new-password" });
    const ri = h("input", { type: "text", id: "l-invite" });
    ui.account.append(h("details", { class: "l-more" }, h("summary", {}, t("register_title")),
      field(t("invite"), ri), field(t("name"), rn), field(t("password"), rp, t("password_rule")),
      h("button", { type: "button", class: "b-btn", onclick: () => guard(async () => {
        await ctx.api.post(`${W}/register`, { name: rn.value.trim(), password: rp.value, invite: ri.value.trim() });
        rp.value = "";
        await loadStatus();
        refresh();
      }) }, t("register"))));
  }
  const url = h("input", { type: "text", id: "l-url", value: st.url || "" });
  ui.account.append(h("details", { class: "l-more", open: (!st.reachable && !cm.local) || null }, h("summary", {}, t("address")),
    field("", url, t("address_note")),
    h("button", { type: "button", class: "b-btn small", id: "l-url-save", onclick: () => guard(async () => {
      S.status = await ctx.api.put(`${W}/settings`, { library_url: url.value.trim() });
      paintAccount();
      paintTabs();
      say(t("saved"), "ok");
      refresh();
    }) }, t("save"))));
}

// "Poskusi znova": the app server starts the local mod server (POST /api/workshop/start) and says how it went
async function retryServer(btn) {
  btn.disabled = true;
  btn.textContent = t("conn_starting");
  try { S.status = await ctx.api.post(`${W}/start`, {}); } catch (e) { S.status = { ...(S.status || {}), reachable: false, error: e.message }; }
  paintAccount();
  paintTabs();
  if (S.status?.reachable) {
    refresh();
    loadQueueCount();
    checkUpdates();
  }
}

// ------------------------------------------------------------------ tabs and lists
function paintTabs() {
  clear(ui.tabs);
  const tabs = ["browse", ...MINE, "edit", "history", "mine", "upload", ...(MOD.has(role()) || grantsCaves() ? ["review"] : [])];
  if (!tabs.includes(S.tab)) S.tab = "browse";
  for (const id of tabs) {
    const badge = id === "review" && S.queueCount ? h("span", { class: "l-badge" }, String(S.queueCount))
      : id === "installed" && S.updates.length ? h("span", { class: "l-badge up" }, String(S.updates.length)) : null;
    ui.tabs.append(h("button", { type: "button", class: `l-tab${S.tab === id ? " on" : ""}`, id: `l-tab-${id}`,
      onclick: () => {
        // leaving Oddaj / Pregled: their forms do not stay on the right
        if (S.tab !== id && ["upload", "review"].includes(S.tab)) clear(ui.card);
        forget();
        if (id !== "upload") S.upCave = null;
        const same = onMine() && MINE.includes(id) && MINE.includes(S.read);      // the same mods, seen another way: at once, then read again
        S.tab = id; say(""); paintTabs();                  // a message of the last tab ("Hvala za oceno.") goes
        if (same) { paintList(); for (let el = ui.list; el; el = el.parentElement) el.scrollTop = 0; }
        refresh({ quiet: same });
      } }, t(`tabs.${id}`), badge));
  }
  const found = S.tab === "browse" || onMine();
  ui.find.hidden = ui.side.hidden = !found;
  ui.pane.classList.toggle("sided", found);
  ui.tools.hidden = !onMine();
  ui.paintChips();
  for (const b of ui.every) b.hidden = S.tab === "sets";                                     // they switch every mod
  showDetail(S.tab === "edit" ? "edit" : ["upload", "review"].includes(S.tab) ? "full" : S.sel ? "detail" : "");
}

// the body shows the list / grid, or the detail page (a mod's card, the upload forms, the review queue)
function showDetail(mode) {
  ui.body.classList.toggle("detail", mode === "detail");
  ui.body.classList.toggle("full", mode === "full");
  ui.pane.hidden = !!mode;
  ui.card.hidden = !mode || mode === "edit";
  if (mode === "edit") ui.sets.show(); else ui.sets.hide();
}

function back() {
  const to = S.trail.pop();
  if (to) { to(); return; }
  S.sel = S.page = null;
  showDetail("");
  clear(ui.card);
  paintList();
  for (const [el, y] of S.scroll || []) el.scrollTop = y;               // the list stands where it was
  S.scroll = null;
}

// no page of a mod is open any more
const forget = () => { S.sel = S.page = S.scroll = null; S.trail = []; };

// the page of a mod that is here (page.js); from: what is open now, ← Nazaj goes back to it
function page(id, from = null) {
  for (const r of S.items) if (!S.known.has(r.id)) S.known.set(r.id, { ...r, remote: true });        // what only the mod server has
  const it = S.known.get(id);
  if (!it) return;
  if (from) S.trail.push(from);
  else if (!S.page && !S.sel) { S.trail = []; S.scroll = scrolled(); }
  S.sel = S.page = id;
  showDetail("detail");
  const again = () => page(id), next = (x) => page(x, again);
  clear(ui.card).append(...modPage(it, { t, rows: S.known, frame: frameOf, src: previewSrc, kind: kindOf, size: (r) => mb(r.size), line: firstLine, act: pageActs, open: next, back, enlarge,
    from: S.trail.length ? "" : t(`tabs.${S.tab}`),
    more: (r) => (S.online && (r.remote || r.source === "repo") ? h("button", { type: "button", class: "b-btn small", id: "l-page-more", onclick: () => { S.trail.push(again); open(r.id, !r.remote); } }, t("page.more")) : null),
    extra: (r) => (isSet(r) && membersOf(r).some((x) => S.known.get(x)?.terrain) ? terrainSum(membersOf(r), { t }) : r.terrain && r.local ? terrainRow(r.id, { t, say, fail: (e) => say(err(e), "err") }) : null) }));
  for (let el = ui.card; el; el = el.parentElement) el.scrollTop = 0;
}
const scrolled = () => { const out = []; for (let el = ui.list; el; el = el.parentElement) if (el.scrollTop > 0) out.push([el, el.scrollTop]); return out; };

// in the viewer of the site (streznik.js): a mod that needs the app itself has no switch there, only the way to the app
const getApp = (small) => h("a", { class: `b-btn primary${small ? " small" : ""}`, href: S.viewer?.download, target: "_blank", rel: "noopener", title: t("repo.get_app_title"), onclick: (e) => e.stopPropagation() }, t("repo.get_app"));

// ➕ Dodaj of a mod that waits on the shelf, the switch of one that is here; small: in the list of a modpack's mods
function pageActs(it, small = false) {
  if (it.app_only) return [getApp(small)];
  const redraw = async () => { const id = S.page; await refresh({ quiet: true }); if (id && S.page === id) page(id); };
  if (it.remote) {
    return [!S.online ? null : it.needs_newer ? h("span", { class: "l-offline small" }, t("repo.needs_newer"))
      : h("button", { type: "button", class: `b-btn primary${small ? " small" : ""}`, dataset: { sub: it.id }, title: t("repo.subscribe_title"),
        onclick: async (e) => { e.stopPropagation(); e.target.disabled = true; if (await getMod(it, it.latest)) await redraw(); else e.target.disabled = false; } }, t("repo.subscribe"))];
  }
  if (onShelf(it)) {
    return [h("button", { type: "button", class: `b-btn primary${small ? " small" : ""}`, dataset: { add: it.id }, title: t(it.net ? "repo.net_title" : "repo.add_title"),
      onclick: async (e) => { e.stopPropagation(); e.target.disabled = true; if (await addShelf(it)) await redraw(); else e.target.disabled = false; } }, isSet(it) ? t("page.add_all", { n: membersOf(it).length }) : t("repo.add"))];
  }
  const st = rowState(it, !!S.mgr.safe?.on);
  return [it.source === "own" ? null : modSwitch(it), h("span", { class: `l-state ${["on", "via", "guest"].includes(st) ? "on" : st === "off" ? "off" : "wait"}`, dataset: { state: st } },
    t(`mgr.state.${st}`, { winner: S.known.get(it.resting)?.name || it.resting || "", list: (it.via || []).map((x) => S.known.get(x)?.name || x).join(", ") }))];
}

// quiet (the "Nameščeni" list after a switch, a removal or an update; user 21. 12.: "ko vklopiš/izklopiš mod se
// stran postavi na vrh … popravi da ostane na mestu"): the old list stays until the new one is read, then it is drawn
// in one go and the scrolling boxes above it keep their place (no "Nalagam …" in between, no jump to the top)
let refreshNo = 0;      // only the newest refresh draws (two quick switches: the older answer must not win)
async function refresh({ quiet = false } = {}) {
  const keep = quiet && onMine(), no = ++refreshNo, tab = S.tab; if (tab !== "browse") delete S.picks.where;      // (where a mod runs is asked only in the list of all)
  const boxes = [];
  if (keep) {
    for (let el = ui.list; el; el = el.parentElement) if (el.scrollTop > 0) boxes.push([el, el.scrollTop]);
  } else {
    clear(ui.list);
    ui.count.textContent = "";
    if (S.tab === "edit") return;                              // sets.js reads and draws it
    if (S.tab === "upload") { uploadForms(no); return; }
    if (S.tab === "review") { reviewQueue(no); return; }
    ui.list.append(h("li", { class: "muted" }, t("loading")));
  }
  await readList(no);
  if (no === refreshNo && S.tab === tab) for (const [el, y] of boxes) el.scrollTop = y;
}

// the mod server gave no answer just now (»Poskusi znova« asks again): the lists do not wait for it once more
const down = () => S.status?.reachable === false;

const localRows = (m) => [...m.items, ...(m.extensions || []), ...(m.preinstalled || [])].map((r) => ({ ...r, installed: r.version, installed_at: r.installed, local: true }));

// (a mod of the shelf that was taken once stands in both lists of the answer: the row of the one that is installed counts)
const know = (m) => { S.known = new Map([...(m.shelf || []), ...localRows(m).map((r) => (onShelf(r) ? { ...r, have: true } : r))].map((r) => [r.id, r])); };

// for modsets.js stopsWith: S.items of 🌐 Repozitorij lacks the mods that run with a collection; only what is installed: a collection
// that merely lies on the shelf or on the mod server runs nothing, so it holds none of its mods
const hereNow = () => [...S.known.values()].filter((r) => r.local);

// ➕ Dodaj: a mod that came with the app; one the person removed is installed again from the app's folder
async function addShelf(it) {
  if (it.have) return setEnabled(it, true);
  const r = await guard(() => ctx.api.post(`${W}/packs/${encodeURIComponent(it.id)}`, {}));
  if (!r) return false;
  const done = await follow([{ id: it.id, version: r.version, enabled: true, type: "extension" }]);
  say(t("switched_on", { name: it.name || it.id }) + codeNote(done, r), "ok");
  return true;
}

// its big files go with the mod: said before
// (with a modpack those of its mods that run only through it)
const heldBy = (id, but) => [...S.known.values()].some((s) => s.id !== but && !s.remote && isSet(s) && !onShelf(s) && membersOf(s).includes(id));      // (another modpack that the person keeps needs it)
const dataOf = (it, shelf = false) => [...(shelf && (heldBy(it.id) || it.via?.length) ? [] : [it.id]), ...membersOf(it).filter((id) => { const r = S.known.get(id); return r && !r.taken && r.enabled === false && unasked(r) && !heldBy(id, it.id); })].reduce((n, id) => n + dataHere(id), 0);
const dataGoes = (it, shelf) => !dataOf(it, shelf) || window.confirm(t("terrain.remove_sure", { name: it.name || it.id, size: gb(dataOf(it, shelf)) }));

async function backToShelf(it) {
  if (!dataGoes(it, true)) return false;
  const sure = await loseWork(stopsWith(hereNow(), it).map((id) => ({ id, enabled: false })));
  if (!sure) return false;
  const r = await guard(() => ctx.api.put(`${W}/installed/${encodeURIComponent(it.id)}`, { enabled: false, shelf: true }));
  if (!r) return false;
  await follow(stopsWith(hereNow(), it).map((id) => ({ id, version: r.version, enabled: false, type: "extension" })), sure);
  say(t("repo.backed", { name: it.name || it.id }), "ok");
  await refresh({ quiet: true });
  return true;
}

// the whole repository, page after page: the search and its counts look over all of it (facets.js)
const PAGE = 200, PAGES = 20;
async function readRepo(no) {
  const all = [];
  for (let i = 0; i < PAGES && no === refreshNo; i++) {
    const q = new URLSearchParams({ limit: String(PAGE), offset: String(i * PAGE), sort: "name" });
    if (S.hidden) q.set("status", "hidden");                 // the server gives it only to moderators and the owner
    const got = (await ctx.api.get(`${W}/items?${q}`)).items;
    all.push(...got);
    if (got.length < PAGE) break;
  }
  return [...new Map(all.map((it) => [it.id, it])).values()];
}

async function readList(no) {
  let items = [];
  try {
    if (S.tab === "history") {
      const r = await ctx.api.get(`${W}/history`);
      S.online = r.online;
      items = r.mods;
    } else if (onMine()) {
      const m = await ctx.api.get(`${W}/mods${down() ? "?local=1" : ""}`);
      if (no !== refreshNo) return;
      S.online = m.online;
      know(m);
      S.mgr = { extensions: m.extensions || [], conflicts: m.conflicts || [], safe: m.safe || { on: false }, safe_next: !!m.safe_next };
      items = localRows(m);
      S.updates = [...(m.online ? [] : S.updates.filter((u) => !u.net && items.some((r) => r.id === u.id))),
        ...items.filter((r) => r.update).map((r) => ({ id: r.id, name: r.name, installed: r.version, latest: r.latest, net: r.net }))];
      paintSafe();
      paintTabs();
    }
    else if (S.tab === "mine") {
      if (!S.status?.user) { clear(ui.list).append(h("li", { class: "muted" }, t("mine_login"))); return; }
      items = (await ctx.api.get(`${W}/items?mine=1&limit=200`)).items;
    } else {
      const [m, got] = await Promise.all([ctx.api.get(`${W}/mods?local=1`), (down() ? Promise.resolve(null) : readRepo(no)).catch((e) => { if (S.hidden) throw e; return null; })]);
      if (no !== refreshNo) return;
      S.repoDown = !got;
      know(m);
      const mine = localRows(m), own = new Map(mine.map((r) => [r.id, r]));
      S.mgr = { ...S.mgr, extensions: m.extensions || [] };
      // what came with the app stands beside what the mod server has; the kind and the members are known here
      items = (got || []).map((it) => { const r = own.get(it.id); return r ? { ...it, kind: r.kind, members: r.members, includes: r.includes } : it; });
      const there = new Set(items.map((it) => it.id));
      S.viewer = m.viewer || null;
      if (S.viewer) {                                        // everything public in one list, each with a word where it runs
        const far = (await ctx.api.get(`${W}/others`).catch(() => null))?.items || [];
        if (no !== refreshNo) return;
        items = [...mine.filter((r) => !onShelf(r)), ...far];
        items.forEach((it) => there.add(it.id));
      }
      if (!S.hidden) items.push(...[...mine.filter(onShelf).map((r) => ({ ...r, installed: null, local: false, have: true, source: "shelf" })), ...(m.shelf || [])].filter((r) => !there.has(r.id)));
    }
  } catch (e) {
    if (no !== refreshNo) return;                             // a newer refresh draws
    ui.count.textContent = "";
    // offline: the one line above already says so; the list only says it is not there (no second red box)
    const offline = !S.online || !S.status?.reachable;
    clear(ui.list).append(offline ? h("li", { class: "muted small", id: "l-list-offline" }, t(S.tab === "browse" ? "repo.offline" : "offline_list"))
      : h("li", { class: "b-status err" }, err(e)));
    return;
  }
  // an extension the app already loads from its source folder (mods\<id>): no install offered, a badge says so
  const dev = new Set([...(await loadExtensions()).filter((x) => x.source === "dev").map((x) => x.id),
    ...(S.mgr.extensions || []).map((x) => x.id)]);          // also one switched off (not in loadExtensions)
  if (no !== refreshNo) return;
  if (S.viewer && S.tab === "browse") items = items.map((it) => ({ ...it, where: it.app_only ? "app" : "here" }));
  S.items = items.map((it) => (it.type === "extension" && dev.has(it.id) ? { ...it, dev: true } : it));
  S.read = S.tab;
  paintList();
}

// the state of a mod at a glance: ✅ Aktiven / ⏸ Izklopljen / 👻 Ni naložen / Ni več na strežniku, + posodobitev
function stateBadges(it) {
  const s = modState(it);
  return [h("span", { class: `l-state ${s.key}`, dataset: { state: s.key } }, t(`badge.${s.key}`)),
    s.update ? h("span", { class: "l-tag up" }, t("update_badge", { version: s.update })) : null,
    s.gone && (s.key === "on" || s.key === "off") ? h("span", { class: "l-tag wait" }, t("gone_badge")) : null];
}

// ⬇ Namesti on a ghost row (not on this PC, still on the server)
function ghostButton(it) {
  if (!modState(it).install || !S.online) return null;
  return h("button", { type: "button", class: "b-btn small primary l-get", dataset: { get: it.id }, onclick: async (e) => {
    e.stopPropagation();
    e.target.disabled = true;
    if (await getMod(it, it.latest)) refresh(); else e.target.disabled = false;
  } }, t("get"));
}

function paintHistory() {
  const sm = { total: S.items.length, on: 0, off: 0, none: 0 };
  for (const r of S.items) sm[r.state] = (sm[r.state] || 0) + 1;
  ui.list.append(h("li", { class: "l-updates", id: "l-hist-head" },
    h("div", { class: "muted small" }, t("hist.summary", sm)),
    !S.online ? h("div", { class: "muted small" }, t("hist.offline")) : null));
  if (!S.items.length) { ui.list.append(h("li", { class: "muted" }, t("hist.none"))); return; }
  ui.count.textContent = t("count", { n: S.items.length });
  for (const r of S.items) {
    const last = historyLine(r), open = S.histOpen.has(r.id), st = modState(r);
    const more = open ? h("div", { class: "l-hist-more", onclick: (e) => e.stopPropagation() },
      h("dl", { class: "c-data" }, [[t("type"), typeText(r.type)], [t("licence"), r.licence || "–"],
        [t("author"), r.author || "–"], [t("hist.size"), mb(r.size)],
        [t("version"), r.version ? (r.latest && r.latest !== r.version ? t("version_both", { installed: r.version, latest: r.latest }) : r.version)
          : r.latest ? t("hist.on_server", { version: r.latest }) : "–"]]
        .map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])),
      h("ol", { class: "l-events" }, r.events.map((e) => h("li", { dataset: { action: e.action } },
        h("b", {}, dateTime(e.at)), " ", t(`hist.${e.action}`) || e.action, " ", e.version || "",
        e.from ? ` (${t("hist.from", { version: e.from })})` : "", e.why === "theme" ? ` – ${t("hist.why_theme")}` : "",
        e.via ? ` – ${t("hist.via", { id: e.via })}` : ""))),
      r.events.length ? null : h("p", { class: "muted small" }, t("hist.before")),
      st.key !== "gone" && (S.online || st.key !== "ghost")
        ? h("button", { type: "button", class: "b-btn small", onclick: () => open_(r) }, t("hist.card")) : null) : null;
    ui.list.append(h("li", { class: `l-item l-hist${st.key === "ghost" || st.key === "gone" ? " ghost" : ""}${open ? " open" : ""}`,
      dataset: { id: r.id }, onclick: () => { S.histOpen[open ? "delete" : "add"](r.id); paintList(); } },
    h("span", { class: "l-caret" }, open ? "▾" : "▸"), " ",
    h("span", { class: "l-name" }, `${(r.icon || TYPE_ICON[r.type] || "📦")} ${r.name || r.id}`), " ",
    h("small", { class: "muted" }, `${t(`hist.${last.action}`) || last.action} ${last.version || ""} · ${dateTime(last.at)}`),
    h("div", { class: "l-tags" }, stateBadges(r), ghostButton(r)), more));
  }
}

function open_(r) {
  open(r.id, r.state !== "none");
}

function paintList() {
  clear(ui.list);
  ui.list.classList.toggle("l-grid", S.tab === "browse");
  if (S.tab === "history") { paintHistory(); return; }
  if (S.tab === "browse") { paintGrid(); return; }
  if (onMine()) { paintManager(); return; }
  const up = new Map(S.updates.map((u) => [u.id, u]));
  if (!S.items.length) {
    ui.list.append(h("li", { class: "muted" }, S.tab === "mine" ? t("mine_none") : t("none")));
    return;
  }
  ui.count.textContent = t("count", { n: S.items.length });
  for (const it of S.items) {
    const u = up.get(it.id);
    const row = u && !it.update ? { ...it, latest: u.latest, update: true } : it;
    const st = modState(row);
    const off = st.key === "off";
    const badges = [
      stateBadges(row), ghostButton(row),
      it.pending ? h("span", { class: "l-tag wait" }, t("pending_badge", { n: it.pending })) : null,
      it.status === "hidden" ? h("span", { class: "l-tag no" }, t("hidden_badge")) : null,
      it.screenshots_missing > 0 && it.type !== "extension" && !it.dev ? h("span", { class: "l-tag wait", title: t("shots.missing", { n: it.screenshots_missing,
        min: it.screenshots_missing + (it.screenshots_count || 0) }) }, t("shots.missing_badge")) : null,
    ];
    const rl = ratingLine(it.rating);
    const sw = null;
    ui.list.append(h("li", { class: `l-item${S.sel === it.id ? " on" : ""}${off ? " off" : ""}${st.key === "ghost" || st.key === "gone" ? " ghost" : ""}`,
      dataset: { id: it.id, state: st.key }, onclick: () => open(it.id, it.local) }, sw, thumb(it),
      h("span", { class: "l-name" }, `${(it.icon || TYPE_ICON[it.type] || "📦")} ${it.name || it.id}`), " ",
      h("small", { class: "muted" }, `${t(`types.${it.type}`)} · ${it.installed && onMine() ? it.installed : it.latest || it.version || it.latest_any || "–"}`),
      rl ? h("small", { class: "muted l-avg" }, ` · ${rl.avg} ★ (${rl.n})`) : null,
      h("div", { class: "l-tags" }, badges)));
  }
}

const hiddenWhy = (it) => (it.hide_note ? t("hidden_why", { note: it.hide_note }) : t("hidden_no_why"));

// ------------------------------------------------------------------ the search: one box, groups of ticks with the number of hits, a sort
const MORE = 6;                                             // so many values of a group are seen at once
const limited = () => !!S.q || GROUPS.some((g) => S.picks[g]?.size);

// the rows after the search, sorted; draws the ticks and the line above the list
function found(rows, known = S.items) {                    // known: the modpacks are looked for in all of them
  const { of, names } = packsOf(known);
  const c = { packs: of, names, modNames: new Map(known.map((r) => [r.id, r.name || r.id])), now: Date.now() / 1000,
    kindNames: Object.fromEntries(Object.keys(KIND_COLOUR).map((k) => [k, t(`kinds.${k}`)])) };
  const got = deepSearch(rows, { q: S.q, picks: S.picks, ctx: c });
  paintSide(got.counts, names);
  ui.count.textContent = !rows.length ? "" : limited() ? t("find.count_of", { n: got.rows.length, all: rows.length }) : t("count", { n: rows.length });
  ui.clear.hidden = !limited();
  const out = sortRows(got.rows, S.q && S.sort === "name" ? "match" : S.sort, S.q && S.sort === "name" ? "desc" : S.dir, { q: S.q, ctx: c });
  return S.q && S.viewer ? [...out.filter((r) => !r.app_only), ...out.filter((r) => r.app_only)] : out;      // in the browser: first what runs here
}

const valueText = (g, v, names) => (g === "pack" ? names.get(v) || v : g === "licence" ? v : g === "source" ? t(`mgr.src.${v}`) : g === "kind" ? t(`kinds.${v}`) : t(`find.${g}.${v}`));

function paintSide(counts, names) {
  const at = document.activeElement?.dataset?.facet, groups = [...ui.side.children].filter((d) => d.dataset?.group), shut = new Set(groups.filter((d) => !d.open).map((d) => d.dataset.group)), first = !groups.length;
  // folded: a narrow window begins so, what the person chooses is kept; how many ticks are on is said also then
  const fold = S.fold ?? matchMedia("(max-width: 860px)").matches, ticks = GROUPS.reduce((n, g) => n + (S.picks[g]?.size || 0), 0);
  ui.side.classList.toggle("shut", fold);
  clear(ui.side).append(h("div", { class: "l-side-head" }, h("b", {}, t("find.title"), ticks ? h("span", { class: "l-badge up", id: "l-ticks", title: t("find.chosen", { n: ticks }), "aria-label": t("find.chosen", { n: ticks }) }, String(ticks)) : null), ui.clear,
    h("button", { type: "button", class: "l-facet-more l-fold", id: "l-fold", dataset: { facet: "#fold" }, "aria-expanded": String(!fold), "aria-controls": "l-side", onclick: () => { S.fold = !fold; ui.keep.save({ fold: S.fold }); paintList(); } }, t(fold ? "find.unfold" : "find.fold"))));
  for (const g of GROUPS) {
    const vals = [...counts[g]], on = S.picks[g] || new Set();
    if (vals.length < 2 && !on.size) continue;              // nothing to choose from
    const all = S.moreOf.has(g), shown = all ? vals : vals.filter(([v], i) => i < MORE || on.has(v));
    const set = (list) => { S.picks[g] = new Set(list); paintList(); };
    ui.side.append(h("details", { class: "l-facet", dataset: { group: g }, open: (first ? !isPhone() && !["licence", "downloads", "date"].includes(g) : !shut.has(g)) || null },
      h("summary", {}, t(`find.group.${g}`), on.size ? h("span", { class: "l-badge up" }, String(on.size)) : null),
      h("div", { class: "l-facet-all" }, h("button", { type: "button", dataset: { facet: `${g}:*` }, onclick: () => set(vals.map(([v]) => v)) }, t("find.all")),
        h("button", { type: "button", dataset: { facet: `${g}:-` }, title: t("find.nothing_title"), onclick: () => set([]) }, t("find.nothing"))),
      shown.map(([v, n]) => h("label", { class: `l-facet-row${n ? "" : " empty"}` },
        h("input", { type: "checkbox", checked: on.has(v) || null, dataset: { facet: `${g}:${v}` }, onchange: (e) => set(e.target.checked ? [...on, v] : [...on].filter((x) => x !== v)) }),
        g === "kind" ? framed({ kind: v, type: v === "pack" ? "collection" : "", source: "own" }, { icon: "", size: 18 }) : null,
        h("span", { class: "l-facet-name" }, valueText(g, v, names)), h("span", { class: "l-facet-n" }, String(n)))),
      vals.length > MORE ? h("button", { type: "button", class: "l-facet-more", dataset: { facet: `${g}:+` }, onclick: () => { S.moreOf[all ? "delete" : "add"](g); paintList(); } },
        t(all ? "find.less" : "find.more", { n: vals.length - shown.length })) : null));
  }
  if (at) ui.side.querySelector(`[data-facet="${CSS.escape(at)}"]`)?.focus();
}

// ------------------------------------------------------------------ 🌐 Repozitorij: a grid of mod cards
// a click on a card: the page of the mod (page.js for what came with the app)
function look(it) {
  // (a modpack of the mod server has the same page, with a way to its card there: ratings, versions)
  if (it.source === "shelf" || (isSet(it) && membersOf(it).length)) page(it.id); else open(it.id, !!it.installed);
}

// in the viewer over three hundred tiles come at once: a picture is asked for only when its tile is nearly on the screen
let near = null;
function later(pic) {
  const im = pic.querySelector("svg image"), src = im?.getAttribute("href");
  if (!src || !window.IntersectionObserver) return;
  im.removeAttribute("href");
  pic.dataset.src = src;
  near ||= new IntersectionObserver((all) => { for (const x of all) if (x.isIntersecting) { near.unobserve(x.target); x.target.querySelector("svg image")?.setAttribute("href", x.target.dataset.src); } }, { rootMargin: "500px" });
  near.observe(pic);
}

function paintGrid() {
  const shown = found(S.items);
  if (S.viewer) ui.list.append(h("li", { class: "l-note", id: "l-only-here" }, t("repo.viewer_note", { all: S.items.length, here: S.items.filter((it) => it.where === "here").length })));
  else if (S.repoDown || (S.items.length && S.items.every((it) => it.source === "shelf"))) ui.list.append(h("li", { class: "l-note", id: "l-only-here" }, t(S.items.some((it) => it.net) ? "repo.only_here_net" : "repo.only_here")));
  if (!shown.length) { ui.list.append(h("li", { class: "muted l-empty" }, t(S.items.length ? "none" : S.hidden ? "hidden_none" : "repo.none"))); return; }
  const up = new Map(S.updates.map((u) => [u.id, u]));
  for (const it0 of shown) {
    const u = up.get(it0.id);
    const it = u && !it0.update ? { ...it0, latest: u.latest, update: true } : it0;
    const st = modState(it), rl = ratingLine(it.rating);
    const pic = h("span", { class: "l-tile-pic framed", style: `--k:${KIND_COLOUR[kindOf(it)]}` }, frameOf(it));
    if (S.viewer) later(pic);
    const ribbon = it.where ? h("span", { class: `l-ribbon ${it.where === "here" ? "on" : "dev"}` }, t(it.where === "here" ? "repo.runs_here" : "repo.app_only")) : it.source === "shelf" ? h("span", { class: "l-ribbon dev" }, it.net ? t("repo.net", { size: mb(it.size) }) : t("repo.here")) : it.dev ? h("span", { class: "l-ribbon dev" }, t("badge.dev"))
      : st.update ? h("span", { class: "l-ribbon up" }, t("update_badge", { version: st.update }))
        : it.installed ? h("span", { class: "l-ribbon on" }, it.source === "file" ? t("repo.installed_file") : t("repo.subscribed")) : null;
    const quick = it.app_only ? getApp(true) : it.source === "shelf" ? h("button", { type: "button", class: "b-btn small primary l-quick", dataset: { add: it.id }, title: t(it.net ? "repo.net_title" : "repo.add_title"),
      onclick: async (e) => { e.stopPropagation(); e.target.disabled = true; if (await addShelf(it)) refresh(); else e.target.disabled = false; } }, t("repo.add"))
      : it.dev || !S.online ? null
      : !it.installed && it.needs_newer ? h("div", { class: "l-offline small", dataset: { newer: it.id } }, t("repo.needs_newer"))
      : !it.installed ? h("button", { type: "button", class: "b-btn small primary l-quick", dataset: { sub: it.id }, title: t("repo.subscribe_title"),
        onclick: async (e) => { e.stopPropagation(); e.target.disabled = true; if (await getMod(it, it.latest)) refresh(); else e.target.disabled = false; } }, t("repo.subscribe"))
        : st.update ? h("button", { type: "button", class: "b-btn small primary l-quick", onclick: async (e) => {
          e.stopPropagation(); e.target.disabled = true; if (await getMod(it, st.update)) refresh(); else e.target.disabled = false; } }, t("repo.update", { version: st.update }))
          : null;
    const hid = it.status === "hidden";
    const hide = MOD.has(role()) && S.online ? h("button", { type: "button", class: "b-btn small l-quick", dataset: { hide: it.id }, onclick: async (e) => {
      e.stopPropagation(); e.target.disabled = true; if (await setHidden(it, !hid)) refresh(); else e.target.disabled = false; } }, t(hid ? "unhide" : "hide")) : null;
    ui.list.append(h("li", { class: `l-tile${it.installed ? " have" : ""}${S.sel === it.id ? " on" : ""}`, dataset: { id: it.id, type: it.type },
      tabindex: "0", onclick: () => look(it), onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) look(it); } },
    h("div", { class: "l-tile-top" }, pic, ribbon, h("span", { class: "l-tile-type" }, t(`kinds.${kindOf(it)}`))),
    h("div", { class: "l-tile-body" },
      h("div", { class: "l-tile-name" }, it.name || it.id),
      it.source === "shelf" || it.where ? null : h("div", { class: "l-tile-author muted small" }, it.author?.name || it.author || "–"),
      it.description ? h("div", { class: "l-tile-what small" }, firstLine(it)) : null,
      it.source === "shelf" || it.where ? null : h("div", { class: "l-tile-meta small" },              // no ratings and downloads of what came with the app
        h("span", { class: "l-gold", title: rl ? t("rating_value", rl) : t("rating_none") }, rl ? `★ ${rl.avg}` : "☆ –"),
        h("span", { title: t("repo.downloads_n") }, `⬇ ${(it.downloads || 0).toLocaleString("sl-SI")}`),
        h("span", { title: t("repo.size") }, mb(it.size))),
      hid ? h("div", { class: "l-offline small" }, `🚫 ${hiddenWhy(it)}`) : null,
      h("div", { class: "l-tile-acts" }, quick, hide))));
  }
}

// ------------------------------------------------------------------ 📦 Moji modi: the manager
function paintManager() {
  const all = S.items.filter((r) => !onShelf(r)).filter((r) => S.tab === "all" || isSet(r) === (S.tab === "sets"));
  const sm = managerSummary(all);
  const head = h("li", { class: "l-mgr-head", id: "l-mods-head" },
    h("div", { class: "muted small", id: "l-mods-sum" }, t("mgr.summary", sm),
      sm.resting ? ` · ${t("mgr.resting_n", { n: sm.resting })}` : "", sm.updates ? ` · ${t("mgr.updates_n", { n: sm.updates })}` : ""),
    !S.online ? h("div", { class: "muted small" }, t("mods_offline")) : null);
  ui.list.append(head);
  if (S.reloadNeeded) {
    ui.list.append(h("li", { class: "l-note", id: "l-reload-note" }, t(S.reloadNeeded === "on" ? "mgr.reload_on" : "mgr.reload_note"), " ", reloadButton("l-reload")));
  }
  for (const c of S.mgr.conflicts || []) ui.list.append(conflictBox(c));
  const rows = found(all);
  if (!all.length) { ui.list.append(h("li", { class: "muted l-empty" }, t(S.tab === "sets" ? "mgr.none_sets" : "mgr.none"))); }
  else if (!rows.length) ui.list.append(h("li", { class: "muted l-empty" }, t("none")));
  for (const r of rows) ui.list.append(managerRow(r));
  ui.list.append(safePanel());
  const ub = document.getElementById("l-update-all");
  if (ub) {
    ub.textContent = S.updates.length ? t("mgr.update_all", { n: S.updates.length }) : t("mgr.check");
    ub.classList.toggle("primary", S.updates.length > 0);
    ub.disabled = !S.online && !S.updates.some((u) => u.net);
  }
}

function managerRow(r) {
  const safe = !!S.mgr.safe?.on;
  const st = rowState(r, safe);
  const src = sourceKey(r);
  const upd = r.update || (r.latest && newer(r.latest, r.version)) ? r.latest : null;
  const winner = r.resting ? (S.items.find((x) => x.id === r.resting)?.name || r.resting) : "";
  const adds = (r.adds || []).map((k) => t(`mgr.adds.${k}`) || k);
  const acts = h("div", { class: "l-row-acts", onclick: (e) => e.stopPropagation() },
    upd && (r.net || (S.online && src === "repo")) ? h("button", { type: "button", class: "b-btn small primary", dataset: { update: r.id },
      onclick: async (e) => { e.target.disabled = true; if (await (r.net ? fetchNewer(r) : install(r.id, upd, r.name))) refresh({ quiet: true }); else e.target.disabled = false; } },
    t("repo.update", { version: upd })) : null,
    // while a collection runs it, nothing would go away: no 🗑 (the collection is switched off or removed instead)
    r.ships === "shelf" ? (r.via || []).length ? null : h("button", { type: "button", class: "b-btn small danger", dataset: { shelve: r.id }, title: t("repo.back_title"),
      onclick: async (e) => { e.target.disabled = true; if (!(await backToShelf(r))) e.target.disabled = false; } }, t("mgr.remove"))
      : !["dev", "pre", "own"].includes(src) ? h("button", { type: "button", class: "b-btn small danger", dataset: { remove: r.id }, title: t("uninstall"),
      onclick: async (e) => { e.target.disabled = true; if (!(await removeMod(r))) e.target.disabled = false; } }, t("mgr.remove")) : null);
  return h("li", { class: `l-item l-mrow st-${st}${S.sel === r.id ? " on" : ""}`, dataset: { id: r.id, state: st, source: src },
    onclick: () => (src === "own" ? (S.tab = "edit", paintTabs()) : ["dev", "pre"].includes(src) || (isSet(r) && membersOf(r).length) ? page(r.id) : open(r.id, true)) },
  modSwitch(r), thumb(r),
  h("div", { class: "l-mrow-main" },
    h("div", {}, h("span", { class: "l-name" }, r.name || r.id), " ",
      h("small", { class: "muted" }, `${t(`kinds.${kindOf(r)}`)} · ${r.version || "–"}${r.size ? ` · ${mb(r.size)}` : ""}`)),
    h("div", { class: "l-tags" },
      h("span", { class: `l-state ${st === "on" || st === "via" || st === "guest" ? "on" : st === "off" ? "off" : "wait"}`, dataset: { state: st } },
        t(`mgr.state.${st}`, { winner, list: (r.via || []).map((id) => S.items.find((x) => x.id === id)?.name || id).join(", ") })),
      h("span", { class: `l-tag src-${src}`, title: t(`mgr.src_title.${src}`, { id: r.id }) }, t(`mgr.src.${src}`)),
      r.subscribed ? h("span", { class: "l-tag up", title: t("mgr.subscribed_title") }, t("mgr.subscribed")) : null,
      upd ? h("span", { class: "l-tag up" }, t("update_badge", { version: upd })) : null,
      r.gone ? h("span", { class: "l-tag wait" }, t("gone_badge")) : null,
      r.error ? h("span", { class: "l-tag no", title: r.error }, t("mgr.ext_err", { msg: String(r.error).slice(0, 60) })) : null),
    r.description ? h("div", { class: "small l-what" }, firstLine(r)) : null,
    r.includes?.length ? h("div", { class: "small l-includes", dataset: { includes: r.includes.length } },
      t("mgr.includes_label", { n: r.includes.length }), " ", r.includes.map((x) => h("span", { class: "l-tag inc" }, x))) : null,
    isSet(r) ? h("div", { class: "small l-includes", dataset: { members: r.id } }, t("mgr.members_label"), " ",
      membersOf(r).map((id) => { const x = S.items.find((y) => y.id === id); return h("span", { class: `l-tag ${x ? "inc" : "wait"}` }, x?.name || id); })) : null,
    isSet(r) && membersOf(r).some((id) => S.items.find((x) => x.id === id)?.terrain) ? terrainSum(membersOf(r), { t }) : null,
    r.terrain ? terrainRow(r.id, { t, say, fail: (e) => say(err(e), "err") }) : null,
    adds.length ? h("div", { class: "muted small l-adds" }, t("mgr.adds_label", { list: adds.join(", ") })) : null),
  acts);
}

// two switched-on 3D looks: only one is applied; the user picks the winner (the others rest)
function conflictBox(c) {
  const radios = c.ids.map((id) => h("input", { type: "radio", name: `win-${c.group}`, value: id, checked: id === c.winner || null, dataset: { winner: id },
    onchange: () => guard(async () => {
      const r = await ctx.api.put(`${W}/conflicts`, { group: c.group, winner: id });
      S.mgr = { ...S.mgr, conflicts: r.conflicts };
      ctx.bus.emit("workshop:installed", { id, version: "", enabled: true, type: c.group });
      say(t("mgr.winner_set", { name: c.names?.[id] || id }), "ok");
      refresh({ quiet: true });
      return true;
    }).then((ok) => { if (!ok) for (const x of radios) x.checked = x.value === c.winner; }) }));      // refused: the mark goes back
  return h("li", { class: "l-conflict", dataset: { group: c.group } }, h("b", {}, t("mgr.conflicts_title")), " ",
    t(`mgr.conflict_${c.group}`, { n: c.ids.length }),
    h("div", { class: "l-conflict-pick" }, c.ids.map((id, i) => h("label", { class: "l-check" }, radios[i], " ", c.names?.[id] || id))));
}

// 🛡 Varni zagon: what it is, and the switch for the next start
function safePanel() {
  const cb = h("input", { type: "checkbox", id: "l-safe-next", checked: S.mgr.safe_next || null, onchange: (e) => guard(async () => {
    const r = await ctx.api.put(`${W}/safe`, { next: e.target.checked });
    S.mgr.safe_next = r.safe_next;
    say(t(r.safe_next ? "mgr.safe_next_set" : "mgr.safe_next_off"), "ok");
    return true;
  }, e.target).then((ok) => { if (!ok) e.target.checked = !e.target.checked; }) });
  return h("li", { class: "l-safe-panel", id: "l-safe-panel" }, h("details", { open: S.mgr.safe?.on || S.mgr.safe_next || null },
    h("summary", {}, t("mgr.safe_title")), h("p", { class: "muted small" }, t("mgr.safe_note")),
    h("label", { class: "l-check" }, cb, " ", t("mgr.safe_next_on"))));
}

// the banner of a safe start (on every tab)
function paintSafe() {
  clear(ui.safe);
  ui.safe.hidden = !S.mgr.safe?.on;
  if (!S.mgr.safe?.on) return;
  ui.safe.append(h("span", {}, t("mgr.safe_banner")), " ",
    h("button", { type: "button", class: "b-btn small primary", id: "l-safe-leave", onclick: (e) => guard(async () => {
      e.target.disabled = true;
      const r = await ctx.api.post(`${W}/safe/leave`, {});
      S.mgr.safe = r.safe;
      await follow([{ id: "*", version: "", enabled: true, type: "all" }]);
      say(t(r.restart ? "mgr.safe_left_restart" : "mgr.safe_left"), "ok");
      paintSafe();
      refresh();
    }, e.target) }, t("mgr.safe_leave")));
}

// what really happened to the mods with code (syncMods) -> a sentence for the message line
function codeNote(done, rec = {}) {
  const left = done.off.filter((x) => !x.clean), bad = done.on.filter((x) => x.error);
  if (left.length) S.reloadNeeded = "off"; else if (done.kept.length) S.reloadNeeded = "on";
  return (left.length ? ` ${t("mgr.reload_note")}` : done.off.length && !done.on.length ? ` ${t("mgr.stopped")}` : "") +
    bad.map((x) => ` ${t("mgr.start_failed", { id: x.id, error: x.error })}`).join("") + (done.kept.length ? ` ${t("mgr.kept_note")}` : "") + (rec.restart ? ` ${t("mgr.restart_note")}` : "");
}

// the mods this one works with (mod.json "needs") and the ones that use it
async function needsNote(id, on) {
  const list = await loadExtensions(), names = (xs) => xs.map((x) => x.name || x.id).join(", ");
  if (!on) { const by = dependsOn(id); return by.length ? ` ${t("mgr.needed_by", { list: names(by) })}` : ""; }
  const miss = (list.find((e) => e.id === id)?.needs || []).filter((n) => !list.some((e) => e.id === n.id));
  return miss.length ? ` ${t("mgr.needs_more", { list: names(miss) })}` : "";
}

// "Vklopi vse" / "Izklopi vse"
async function switchAll(on) {
  if (!on && !window.confirm(t("mgr.all_off_confirm"))) return;
  const sure = on ? [] : await loseWork((await loadExtensions()).map((e) => ({ id: e.id, enabled: false })));
  if (!sure) return;
  const r = await guard(() => ctx.api.post(`${W}/all`, { enabled: on }));
  if (!r) return;
  const done = await follow(r.switched.map((m) => ({ id: m.id, version: m.version, enabled: m.enabled, type: m.type })), sure);
  const lacks = on && !r.restart && await lacking(r.switched);
  say(t(on ? "mgr.all_done_on" : "mgr.all_done_off", { n: r.switched.length }) + codeNote(done, r) +
    (r.safe ? ` ${t("mgr.safe_switch")}` : ""), "ok");
  if (lacks) sayReload();
  await refresh({ quiet: true });
}

// extensions switched on that did not come live into this page, whole or in part: a new load is offered
async function lacking(switched) {
  const none = await needsReload(switched.filter((m) => m.type === "extension" && m.enabled !== false).map((m) => m.id));
  if (none.length) S.reloadNeeded = "on";
  return none.length > 0;
}
const reloadButton = (id) => h("button", { type: "button", class: "b-btn small primary", id, onclick: () => location.reload() }, t("mgr.reload"));
function sayReload() { ui.msg.append(` ${t("mgr.reload_on")} `, reloadButton("l-reload-now")); }

// a mod from a file (.fapobj or a signed .fapext): the button, or dropped onto the view
async function installFile(f) {
  if (!f) return null;
  if (!modFile(f.name)) { say(t("mgr.drop_bad"), "err"); return null; }
  const known = (S.mgr.extensions || []).concat(S.items).find((x) => x.type === "extension" && f.name.startsWith(`${x.id}-`));
  const sure = known ? await loseWork([{ id: known.id, enabled: false }]) : [];
  if (!sure) return null;
  say(t("installing"));
  const rec = await guard(async () => {
    const r = await fetch(`${W}/install/file`, { method: "POST", headers: { "X-FAP": "1", "Content-Type": "application/octet-stream" },
      body: await f.arrayBuffer() });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
  });
  if (!rec) return null;
  switchOnLayers(rec, true);
  const done = await follow([{ id: rec.id, version: rec.version, enabled: rec.enabled, type: rec.type }], sure);
  say(rec.type === "extension" ? t("ext.installed", { name: rec.name, version: rec.version }) + codeNote(done, rec)
    : t("mgr.file_ok", { name: rec.name, version: rec.version }), "ok");
  if (!onMine()) forget();
  S.tab = isSet(rec) ? "sets" : "installed";                 // where the new one stands
  paintTabs();
  await refresh();
  return rec;
}

function fileButton() {
  const input = h("input", { type: "file", accept: ".fapobj,.fapext,.zip", hidden: true, id: "l-mod-file", onchange: async () => {
    await installFile(input.files[0]);
    input.value = "";
  } });
  return [input, h("button", { type: "button", class: "b-btn", id: "l-mod-file-btn", title: t("mgr.file_title"),
    onclick: () => input.click() }, t("mgr.file"))];
}

// drag a .fapobj / .fapext onto the view: installed like from the button
function dropZone(el) {
  const veil = h("div", { class: "l-drop", id: "l-drop", hidden: true }, h("div", {}, t("mgr.drop")));
  el.append(veil);
  let depth = 0;
  const files = (e) => [...(e.dataTransfer?.items || [])].some((x) => x.kind === "file");
  el.addEventListener("dragenter", (e) => { if (!files(e)) return; depth++; veil.hidden = false; e.preventDefault(); });
  el.addEventListener("dragover", (e) => { if (files(e)) e.preventDefault(); });
  el.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) veil.hidden = true; });
  el.addEventListener("drop", (e) => {
    if (!files(e)) return;
    e.preventDefault();
    depth = 0; veil.hidden = true;
    const f = e.dataTransfer.files[0];
    if (f) installFile(f);
  });
}

// a picture over the mod server's limit is made smaller here (canvas -> JPEG), so a full-screen screenshot works
async function fitPicture(file, max = PICTURE_MAX) {
  if (file.size <= max) return file;
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return file; }
  for (const [side, q] of [[2560, 0.9], [1920, 0.88], [1600, 0.85], [1280, 0.82], [1024, 0.8]]) {
    const { w, h: hh } = fitSize(bmp.width, bmp.height, side);
    const c = document.createElement("canvas");
    c.width = w; c.height = hh;
    c.getContext("2d").drawImage(bmp, 0, 0, w, hh);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= max) {
      say(t("shots.shrunk", { name: file.name, from: mb(file.size), to: mb(blob.size) }));
      return new File([blob], file.name.replace(/\.(png|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
    }
  }
  throw new Error(t("shots.too_big", { name: file.name, size: mb(file.size), max: mb(max) }));
}

async function checkUpdates() {
  const r = await guard(() => ctx.api.get(`${W}/updates`));
  if (!r) return;
  S.updates = [...r.updates, ...S.updates.filter((u) => u.net && !r.updates.some((x) => x.id === u.id))];
  const n = S.updates.length;                                 // with those the app fetches from the internet (net), as on the button »Posodobi vse«
  say(n ? t("updates_bar", { n }) : t("updates_none"), n ? "" : "ok");
  if (r.gone.length) say(`${ui.msg.textContent} ${t("updates_gone", { ids: r.gone.join(", ") })}`);
  paintTabs();
  if (onMine()) paintList();
}

// the on / off switch of an installed mod (in the "Nameščeni" list)
function modSwitch(it) {
  const on = it.enabled !== false;
  return h("label", { class: "l-switch", title: on ? t("switch_off_title") : t("switch_on_title"), onclick: (e) => e.stopPropagation() },
    h("input", { type: "checkbox", checked: on || null, dataset: { mod: it.id }, onchange: async (e) => {
      e.target.disabled = true;
      const ok = await setEnabled(it, e.target.checked);
      if (!ok) e.target.checked = !e.target.checked;
      e.target.disabled = false;
    } }), h("span", { class: "l-slider" }));
}

async function setEnabled(it, on) {
  const r = await guard(() => switchMod(ctx.api, it, on, { rows: hereNow(), saved: (rec) => {
    if (on) switchOnLayers({ ...it, ...rec, source: it.source, layer: it.layer, parts: it.parts || rec.parts }, true);
  } }));
  if (!r) return false;
  const { rec, switched, done } = r;
  const lacks = on && !rec.restart && await lacking([{ id: it.id, type: rec.type }, ...switched]);
  const extNote = codeNote(done, rec) + (rec.type === "extension" ? await needsNote(it.id, on) : "");
  say((rec.type === "collection" ? t(on ? "coll.switched_on" : "coll.switched_off", { name: it.name || it.id, n: switched.length })
    : t(on ? "switched_on" : "switched_off", { name: it.name || it.id })) +
    (rec.themes_off?.length ? ` ${t("theme_others_off", { n: rec.themes_off.length })}` : "") + extNote +
    (rec.safe ? ` ${t("mgr.safe_switch")}` : ""), "ok");
  if (lacks) sayReload();
  if (onMine()) await refresh({ quiet: true });
  else {
    for (const m of [{ id: it.id, enabled: on }, ...switched]) {
      for (const x of [S.items.find((y) => y.id === m.id), S.known.get(m.id)]) if (x) x.enabled = m.enabled;
    }
  }
  if (S.page) {                                                         // its page, or the one of its modpack
    const id = S.page;
    if (!onMine()) await refresh({ quiet: true });
    if (S.page === id) page(id);
  } else if (S.sel === it.id) open(it.id, it.local);
  return true;
}

async function removeMod(it) {
  const coll = it.type === "collection";
  if (dataOf(it) ? !dataGoes(it) : !window.confirm(t(coll ? "coll.delete_confirm" : "delete_mod_confirm", { name: it.name || it.id }))) return false;
  // a collection: "Izbrišem tudi mode v zbirki?" (OK = the members too, Cancel = only the collection)
  const withMembers = coll && (it.members || []).length > 0 && window.confirm(t("coll.delete_members", { n: it.members.length }));
  const goes = withMembers ? [it.id, ...membersOf(it)] : coll ? [it.id] : stopsWith(hereNow(), it);
  const sure = await loseWork(goes.map((id) => ({ id, enabled: false })));
  if (!sure) return false;
  const ok = await guard(async () => {
    const r = await ctx.api.del(`${W}/installed/${encodeURIComponent(it.id)}${withMembers ? "?members=1" : ""}`);
    // the map's shared state forgets the deleted mods' layers / markers (switched off they stay remembered)
    const gone = [{ id: it.id, type: r.type }, ...(r.members_deleted || [])];
    for (const m of gone) {
      const w = withoutMod(ctx.state.get("overlays"), ctx.state.get("poi"), m.id, m.id === it.id ? it.parts : null);
      if (w.changed) { ctx.state.setLayers({ overlays: w.overlays }); ctx.state.setPoi(w.poi); }
    }
    const done = await follow(gone.map((m) => ({ id: m.id, version: null, enabled: false, type: m.type })), sure);
    say(coll ? t("coll.deleted", { name: it.name || it.id, n: (r.members_deleted || []).length, kept: (r.members_kept || []).length })
      : t("uninstalled_ok", { name: it.name || it.id }) + codeNote(done), "ok");
    return true;
  });
  S.updates = S.updates.filter((u) => u.id !== it.id);
  if (S.tab === "browse" && S.online && S.sel === it.id) { await refresh(); open(it.id); }   // the card offers "Naroči" again
  else { forget(); showDetail(""); clear(ui.card); await refresh({ quiet: true }); }
  return !!ok;
}

async function updateAll(e) {
  e.target.disabled = true;
  for (const u of [...S.updates]) await (u.net ? fetchNewer(u) : install(u.id, u.latest, u.name));
  await refresh();                                            // first what is here now: the updated ones no longer wait
  if (S.online) await checkUpdates();
}

// ------------------------------------------------------------------ the item card
async function open(id, local = false) {
  if (!S.page && !S.sel) S.scroll = scrolled();
  S.sel = id;
  S.page = null;
  showDetail("detail");
  clear(ui.card).append(h("p", { class: "muted" }, t("loading")));
  let item;
  try {
    item = await ctx.api.get(`${W}/items/${encodeURIComponent(id)}`);
  } catch (e) {
    if (S.sel !== id) return;
    const gone = e.status === 404;                             // hidden, deleted or not for this viewer: not "no connection"
    if (!local) {
      clear(ui.card).append(h("div", { class: "l-backbar" }, h("button", { type: "button", class: "b-btn small", id: "l-back", onclick: () => { back(); refresh(); } }, t("repo.back"))),
        h("p", { class: gone ? "l-offline" : "b-status err", id: "l-not-there" }, gone ? t("not_there") : err(e)));
      return;
    }
    item = { ...S.items.find((x) => x.id === id), offline: true, ...(gone ? { gone } : {}) };   // the installed copy
  }
  if (S.sel !== id) return;
  if (S.items.find((x) => x.id === id)?.dev) item = { ...item, dev: true };
  card(item);
}

function card(it) {
  clear(ui.card);
  ui.card.append(h("div", { class: "l-backbar" }, h("button", { type: "button", class: "b-btn small", id: "l-back", onclick: back },
    t("repo.back")), h("span", { class: "muted small" }, t(`tabs.${S.tab}`))));
  const local = S.items.find((x) => x.id === it.id && x.local);
  if (local && it.installed) it = { ...it, source: local.source, subscribed: local.subscribed, adds: local.adds, active: local.active };
  const me = S.status?.user;
  const mine = me && it.author && it.author.id === me.id;
  // the mod's thumbnail at the top of the card, next to its name and state: the cover (★) or the drawn fallback,
  // else the installed copy's picture, else the type's icon
  const cp = cardPicture(it, S.items.find((x) => x.id === it.id) || null);
  const icon = () => h("span", { class: "l-preview none", id: "l-preview", "aria-hidden": "true" }, (it.icon || TYPE_ICON[it.type] || "📦"));
  const pic = h("figure", { class: `l-fig${DATA_MODS.has(it.type) ? " big" : ""}`, id: "l-card-thumb" },
    cp ? h("img", { class: "l-preview", id: "l-preview", alt: it.name, src: cp.src, title: t("shots.enlarge"),
      onclick: () => enlarge(cp.src, it.name), onerror: (e) => e.target.replaceWith(icon()) }) : icon(),
    cp?.cover ? h("figcaption", { class: "muted small" }, t("shots.is_cover"))
      : cp?.auto ? h("figcaption", { class: "muted small" }, t("preview_auto")) : null);
  const rl = ratingLine(it.rating);
  const rating = rl ? `${starText(it.rating.average)} ${t("rating_value", rl)}` : t("rating_none");
  const ver = it.installed && it.latest && it.latest !== it.installed
    ? t("version_both", { installed: it.installed, latest: it.latest }) : it.installed || it.latest || it.version || "–";
  const pos = it.position;
  const packed = isPacked(it);
  const rows = [
    [t("type"), packed ? `${TYPE_ICON.collection} ${t("pack.type")}` : typeText(it.type)], [t("author"), it.author?.name || it.author || "–"], [t("licence"), it.licence],
    [t("version"), ver], [t("updated"), date(it.updated || it.installed_at)], [t("rating"), rating],
    it.downloads != null ? [t("repo.downloads_n"), Number(it.downloads || 0).toLocaleString("sl-SI")] : null,
    it.size ? [t("repo.size"), mb(it.size)] : null,
    it.installed ? [t("state"), it.enabled === false ? t("state_off") : t("state_on")] : null,
    it.tags?.length ? [t("tags"), it.tags.join(", ")] : null,
    it.triangles ? [t("triangles"), it.triangles.toLocaleString("sl-SI")] : null,
    pos ? [t("place"), `${pos.lat.toFixed(pos.approx ? 2 : 5)}, ${pos.lon.toFixed(pos.approx ? 2 : 5)}${pos.approx ? " – " + t("place_approx") : ""}`] : null,
  ].filter(Boolean);
  const acts = h("div", { class: "b-toolbar l-acts" });
  const latest = it.latest;
  if (it.dev) acts.append(h("p", { class: "muted small", id: "l-dev-note" }, t("ext.dev_note", { id: it.id })));
  else if (!it.offline && latest && (!it.installed || it.update || newer(latest, it.installed))) {
    acts.append(h("button", { type: "button", class: "b-btn primary", id: "l-install", title: it.installed ? "" : t("repo.subscribe_title"),
      onclick: (e) => { e.target.disabled = true; getMod(it, latest).then(() => { refresh(); open(it.id, true); }); } },
    it.installed ? t("repo.update", { version: latest })
      : packed ? t("pack.install", { n: it.parts.length })
        : it.type === "collection" ? t("coll.install", { n: (it.members || []).length }) : t("repo.subscribe")));
  }
  const missing = it.type === "collection" && !packed && it.installed && !it.offline ? collectionPlan(it.members).todo.length : 0;
  if (missing) {
    acts.append(h("button", { type: "button", class: "b-btn primary", id: "l-install-missing", onclick: async (e) => {
      e.target.disabled = true;
      await installMembers(it, it.members || []);
      open(it.id);
    } }, t("coll.install_missing", { n: missing })));
  }
  if (it.installed) {
    const on = it.enabled !== false;
    acts.append(h("button", { type: "button", class: `b-btn${on ? "" : " primary"}`, id: "l-toggle", onclick: async (e) => {
      e.target.disabled = true;
      if (!(await setEnabled(it, !on))) e.target.disabled = false;
    } }, on ? t("switch_off") : t("switch_on")));
    const repo = (it.source || "repo") === "repo";
    acts.append(h("button", { type: "button", class: "b-btn danger", id: "l-uninstall", title: t("repo.unsubscribe_title"), onclick: async (e) => {
      e.target.disabled = true;
      if (!(await removeMod(it))) e.target.disabled = false;
    } }, repo ? t("repo.unsubscribe") : t("uninstall")));
    if (repo && !it.offline) {
      acts.append(h("label", { class: "l-check small l-auto", title: t("mgr.subscribed_title") },
        h("input", { type: "checkbox", id: "l-subscribed", checked: it.subscribed !== false || null, onchange: (e) => guard(async () => {
          await ctx.api.post(`${W}/subscribe/${encodeURIComponent(it.id)}`, { on: e.target.checked });
          const x = S.items.find((y) => y.id === it.id);
          if (x) x.subscribed = e.target.checked;
          say(t(e.target.checked ? "repo.auto_on" : "repo.auto_off", { name: it.name || it.id }), "ok");
          return true;
        }, e.target).then((ok) => { if (!ok) e.target.checked = !e.target.checked; }) }), " ", t("repo.auto")));
    }
    if (pos && on) acts.append(h("button", { type: "button", class: "b-btn", id: "l-3d", onclick: () => {
      ctx.bus.emit("view:open", { view: "3d", at: { lat: pos.lat, lon: pos.lon, title: it.name } });
    } }, t("show3d")));
  }
  ui.card.append(h("div", { class: "l-head" }, pic,
    h("div", {}, h("h2", { id: "l-title" }, `${(it.icon || TYPE_ICON[it.type] || "📦")} ${it.name || it.id}`),
      h("div", { class: "l-tags", id: "l-card-state" }, stateBadges(it)),
      h("dl", { class: "c-data" }, rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])))),
  it.status === "hidden" ? h("div", { class: "l-offline", id: "l-hidden-note", role: "status" }, h("b", {}, `🚫 ${t("hidden_card")}`), h("div", {}, hiddenWhy(it))) : "",
  it.description ? h("p", { class: "l-desc" }, it.description) : "", local?.terrain ? terrainRow(it.id, { t, say, fail: (e) => say(err(e), "err") }) : "", acts);
  if (!it.offline) shotsBox(it, mine || MOD.has(me?.role));
  if (packed) partsBox(it);
  else if (it.type === "collection") membersBox(it);
  if (it.offline) { ui.card.append(h("p", { class: "l-offline small" }, t(it.gone ? "card_gone" : "card_offline"))); return; }
  if (it.latest && it.status !== "hidden") rateBox(it, me, mine);      // a hidden mod takes no ratings
  // versions
  const vl = it.version_list || [];
  if (vl.length) {
    ui.card.append(h("h3", {}, t("repo.changelog")), h("table", { class: "l-versions" }, h("tbody", {}, vl.map((v) => h("tr", {},
      h("td", {}, h("b", {}, v.version)), h("td", {}, t(`status.${v.status}`) || v.status), h("td", {}, date(v.created)),
      h("td", {}, v.changes || "", v.review_note ? h("div", { class: "muted small" }, t("review_note", { note: v.review_note })) : null),
      h("td", {}, versionButtons(it, v, mine)))))));
  }
  // drawings of a cave (from the installed copy, or from the library)
  const extra = h("div", { class: "b-toolbar" });
  extra.append(h("button", { type: "button", class: "b-btn small", onclick: () => guard(async () => {
    const reason = window.prompt(t("report_prompt"));
    if (!reason) return;
    await ctx.api.post(`${W}/items/${it.id}/report`, { reason: reason.slice(0, 500) });
    say(t("reported"), "ok");
  }) }, t("report")));
  if (MOD.has(me?.role)) {
    const hidden = it.status === "hidden";
    extra.append(h("button", { type: "button", class: "b-btn small", id: "l-hide", onclick: async () => {
      if (!(await setHidden(it, !hidden))) return;
      if (S.tab !== "review") await refresh({ quiet: true });       // the list behind the page
      open(it.id, !!it.installed);
    } }, hidden ? t("unhide") : t("hide")));
  }
  if (mine || me?.role === "owner") {
    extra.append(h("button", { type: "button", class: "b-btn small danger", onclick: () => guard(async () => {
      if (!window.confirm(t("delete_confirm", { what: it.name }))) return;
      await ctx.api.del(`${W}/items/${it.id}`);
      say(t("deleted"), "ok");
      clear(ui.card);
      refresh();
    }) }, t("delete_item")));
  }
  ui.card.append(extra);
  if (it.type === "cave" && it.latest) drawings(it);
}

// "Slike": the mod's screenshots (click = large); the author / a moderator / the owner manages them
function shotsBox(it, manage) {
  const shots = it.screenshots || [];
  if (!shots.length && !manage) return;
  const ids = shots.map((x) => x.id);
  const after = (r) => { if (r) { say(t("shots.saved"), "ok"); open(it.id, it.local); if (S.tab !== "upload") refresh(); } };
  const send = (file0, q = "") => guard(async () => {
    const file = await fitPicture(file0);
    const r = await fetch(`${W}/items/${encodeURIComponent(it.id)}/screenshots?name=${encodeURIComponent(file.name)}${q}`,
      { method: "POST", headers: { "X-FAP": "1", "Content-Type": file.type || "image/png" }, body: await file.arrayBuffer() });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
  });
  const picker = (onfile, multiple = false) => h("input", { type: "file", accept: ".png,.jpg,.jpeg,image/png,image/jpeg",
    multiple: multiple || null, hidden: true, onchange: async (e) => {
      let last = null;
      for (const f of [...e.target.files]) last = (await onfile(f)) || last;
      after(last);
    } });
  const box = h("section", { class: "l-shots", id: "l-shots" }, h("h3", {}, t("shots.title", { n: shots.length })));
  const row = h("div", { class: "l-shotrow" });
  for (const x of shots) {
    const tools = !manage ? null : h("div", { class: "l-shottools", onclick: (e) => e.stopPropagation() },
      h("button", { type: "button", class: `b-btn small${x.cover ? " primary" : ""}`, title: t("shots.cover"), dataset: { cover: String(x.id) },
        onclick: async () => after(await guard(() => ctx.api.put(`${W}/items/${it.id}/screenshots`, { cover: x.id }))) }, "★"),
      h("button", { type: "button", class: "b-btn small", title: t("shots.left"), disabled: ids[0] === x.id || null,
        onclick: async () => after(await guard(() => ctx.api.put(`${W}/items/${it.id}/screenshots`, { order: moveShot(ids, x.id, -1) }))) }, "◀"),
      h("button", { type: "button", class: "b-btn small", title: t("shots.right"), disabled: ids[ids.length - 1] === x.id || null,
        onclick: async () => after(await guard(() => ctx.api.put(`${W}/items/${it.id}/screenshots`, { order: moveShot(ids, x.id, 1) }))) }, "▶"),
      (() => { const inp = picker((f) => send(f, `&replace=${x.id}`));
        return h("button", { type: "button", class: "b-btn small", title: t("shots.replace"), onclick: () => inp.click() }, "↺", inp); })(),
      h("button", { type: "button", class: "b-btn small danger", disabled: shots.length <= (it.screenshots_min ?? 1) || null,
        title: shots.length <= (it.screenshots_min ?? 1) ? t("shots.last") : t("shots.remove"), onclick: async () => {
        if (!window.confirm(t("shots.remove_confirm"))) return;
        after(await guard(() => ctx.api.del(`${W}/items/${it.id}/screenshots/${x.id}`)));
      } }, "🗑"));
    row.append(h("figure", { class: `l-shot${x.cover ? " cover" : ""}`, dataset: { shot: String(x.id) } },
      h("img", { src: previewSrc({ preview: x.url }), alt: x.name || "", loading: "lazy", title: t("shots.enlarge"),
        onclick: () => enlarge(previewSrc({ preview: x.url }), x.name) }),
      x.cover ? h("figcaption", { class: "small" }, t("shots.is_cover")) : null, tools));
  }
  box.append(row);
  if (!shots.length) box.append(h("p", { class: "muted small" }, t("shots.none")));
  if (manage && it.screenshots_missing > 0) {          // an older mod, from before the rule of 3 (it keeps working)
    box.append(h("p", { class: "l-missing small", id: "l-shots-missing" },
      t("shots.missing", { n: it.screenshots_missing, min: it.screenshots_min_submit || 3 })));
  }
  if (manage) {
    const inp = picker((f) => send(f), true);
    box.append(h("p", { class: "muted small" }, t("shots.note")),
      h("button", { type: "button", class: "b-btn small", id: "l-shot-add", disabled: shots.length >= (it.screenshots_max || 80) || null,
        onclick: () => inp.click() }, t("shots.add")), inp);
  }
  ui.card.append(box);
}

// a screenshot large, over the page (click or Esc closes it)
function enlarge(src, name) {
  const close = () => { d.remove(); document.removeEventListener("keydown", esc); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  const d = h("div", { class: "l-lightbox", id: "l-lightbox", role: "dialog", "aria-label": name || "", onclick: close },
    h("img", { src, alt: name || "" }));
  document.addEventListener("keydown", esc);
  document.body.append(d);
}

// a packed collection: one mod with several parts (from the library, or offline from the installed record)
function isPacked(it) {
  return it?.type === "collection" && (it.packed || Array.isArray(it.parts) && it.parts.length > 0);
}

function partsBox(it) {
  const parts = it.parts || [];
  const local = it.offline || !it.packed;
  ui.card.append(h("section", { class: "l-members l-parts", id: "l-parts" },
    h("h3", {}, t("pack.title", { n: parts.length })),
    h("ul", { class: "l-mlist" }, parts.map((p) => {
      const src = local ? previewSrc({ id: it.id, preview: p.preview, installed: it.installed || it.version }) : previewSrc(p);
      const icon = h("span", { class: "l-mthumb none", "aria-hidden": "true" }, (p.icon || TYPE_ICON[p.type] || "📦"));
      return h("li", { class: "l-member", dataset: { part: p.id, type: p.type } },
        src ? h("img", { class: "l-mthumb", src, alt: "", loading: "lazy", onerror: (e) => e.target.replaceWith(icon) }) : icon,
        h("div", { class: "l-mtext" }, h("span", { class: "l-name" }, `${(p.icon || TYPE_ICON[p.type] || "📦")} ${p.name || p.id}`),
          h("small", { class: "muted" }, ` ${t(`types.${p.type}`) || p.type}`)));
    })),
    h("p", { class: "muted small" }, t("pack.hint"))));
}

// the members of a collection with their state (from the library; offline from the installed records)
function membersBox(it) {
  let members = it.members || [];
  if (it.offline) {
    members = members.map((m) => (typeof m === "string" ? m : m.id)).map((id) => {
      const r = S.items.find((x) => x.id === id && x.local);
      return r ? { ...r, installed: r.version } : { id, name: id, latest: null };
    });
  }
  const sm = memberSummary(members);
  ui.card.append(h("section", { class: "l-members", id: "l-members" },
    h("h3", {}, t("coll.members", { n: members.length })),
    h("p", { class: "muted small" }, members.length ? t("coll.summary", sm) : t("coll.members_none")),
    h("ul", { class: "l-mlist" }, members.map((m) => {
      const st = modState(m);
      return h("li", { class: `l-member${st.key === "ghost" || st.key === "gone" ? " ghost" : ""}`,
        dataset: { id: m.id, state: st.key }, title: t("open_item"), onclick: () => open(m.id, !!m.installed) },
      h("span", { class: "l-mthumb framed" }, frameOf(m, 46)),
      h("div", { class: "l-mtext" }, h("span", { class: "l-name" }, `${(m.icon || TYPE_ICON[m.type] || "📦")} ${m.name || m.id}`),
        h("small", { class: "muted" }, ` ${m.type ? t(`types.${m.type}`) : ""}${m.version ? ` · ${t("coll.pinned", { version: m.version })}` : ""}`),
        h("div", { class: "l-tags" }, stateBadges(m))));
    })),
    h("p", { class: "muted small" }, t("coll.hint"))));
}

function versionButtons(it, v, mine) {
  const out = [];
  const review = (action) => guard(async () => {
    let note = "";
    if (action === "reject") { note = window.prompt(t("reject_prompt")); if (!note) return; }
    await ctx.api.post(`${W}/items/${it.id}/versions/${v.version}/review`, { action, note });
    await loadQueueCount();
    open(it.id);
  });
  if (MOD.has(role()) && v.status !== "approved") out.push(h("button", { type: "button", class: "b-btn small primary", onclick: () => review("approve") }, t("approve")));
  if (MOD.has(role()) && v.status !== "rejected") out.push(h("button", { type: "button", class: "b-btn small", onclick: () => review("reject") }, t("reject")));
  if (mine || MOD.has(role())) {
    out.push(h("button", { type: "button", class: "b-btn small danger", onclick: () => guard(async () => {
      if (!window.confirm(t("delete_confirm", { what: `${it.name} ${v.version}` }))) return;
      const r = await ctx.api.del(`${W}/items/${it.id}/versions/${v.version}`);
      say(t("deleted"), "ok");
      if (r.item_deleted) { clear(ui.card); refresh(); } else open(it.id);
    }) }, t("delete_version")));
  }
  return out;
}

// "Oceni": 1–5 stars and an optional short review (logged in, not the author), the average and the reviews of others
function rateBox(it, me, mine) {
  const box = h("section", { class: "l-rate", id: "l-rate" }, h("h3", {}, t("rate_title")));
  ui.card.append(box);
  if (!me) box.append(h("p", { class: "muted small" }, t("rate_login")));
  else if (mine) box.append(h("p", { class: "muted small" }, t("rate_own")));
  else {
    let pick = it.rating?.mine || 0;
    const btns = [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: `l-star${pick >= n ? " on" : ""}`, title: String(n),
      dataset: { star: String(n) }, onclick: () => { pick = n; btns.forEach((b, i) => b.classList.toggle("on", i < n)); } }, "★"));
    const txt = h("textarea", { rows: 2, maxlength: String(REVIEW_MAX), id: "l-review", placeholder: t("review_ph") });
    txt.value = it.rating?.mine_review || "";
    box.append(h("p", {}, t("rate"), " ", h("span", { class: "l-stars" }, btns)), txt,
      h("button", { type: "button", class: "b-btn small primary", id: "l-rate-send", onclick: (e) => guard(async () => {
        if (!pick) { say(t("rate_pick"), "err"); return; }
        e.target.disabled = true;
        await ctx.api.post(`${W}/items/${it.id}/rating`, { stars: pick, review: cleanReview(txt.value) });
        say(t("rated"), "ok");
        if (onMine() || S.tab === "browse") refresh();      // the average in the list too
        open(it.id, it.local);
      }, e.target) }, t("rate_send")));
  }
  const list = h("div", { class: "l-reviews", id: "l-reviews" });
  box.append(list);
  ctx.api.get(`${W}/items/${encodeURIComponent(it.id)}/ratings`).then((r) => {
    if (S.sel !== it.id) return;
    if (!r.reviews.length) { list.append(h("p", { class: "muted small" }, t("reviews_none"))); return; }
    for (const x of r.reviews) {
      list.append(h("div", { class: "l-review" }, h("b", {}, x.user), " ", h("span", { class: "l-gold" }, starText(x.stars)),
        h("small", { class: "muted" }, ` ${date(x.created)}`), h("div", {}, x.review)));
    }
  }).catch(() => {});
}

async function drawings(it) {
  let v;
  try { v = await ctx.api.get(`${W}/items/${it.id}/versions/${it.latest}`); } catch { return; }
  const pics = (v.files || []).filter((f) => f.role === "drawing");
  if (!pics.length || S.sel !== it.id) return;
  ui.card.append(h("h3", {}, t("drawings")), h("div", { class: "l-drawings" },
    pics.map((f) => h("img", { src: `${W}/files/${f.id}`, alt: f.name, title: f.name }))));
}

// ⬇ for any mod: a collection installs its members too
function getMod(it, version) {
  return it.type === "collection" && !isPacked(it) ? installCollection(it.id, version, it.name) : install(it.id, version, it.name);
}

async function installCollection(id, version, name) {
  say(t("coll.installing", { name: name || id }));
  const rec = await install(id, version, name, null, true);
  if (!rec) return null;
  await installMembers(rec, rec.members || []);
  return rec;
}

// the members still missing, one by one, with progress; "via" = the collection in 🕘 Zgodovina
async function installMembers(coll, members) {
  const plan = collectionPlan(members);
  let added = 0, failed = 0;
  for (const [i, m] of plan.todo.entries()) {
    progress(t("coll.progress", { coll: coll.name || coll.id, n: i + 1, total: plan.todo.length, name: m.name }), i, plan.todo.length);
    if (await install(m.id, m.version, m.name, coll.id, true)) added++; else failed++;
  }
  say(t("coll.done", { name: coll.name || coll.id, added, had: plan.have }) +
    (failed ? ` ${t("coll.failed", { n: failed })}` : "") + (plan.cannot ? ` ${t("coll.cannot", { n: plan.cannot })}` : ""),
  failed ? "err" : "ok");
  return { added, failed };
}

// a newer version from the plain list of mods (app/workshop/catalog.py), without the mod server
async function fetchNewer(it) {
  const sure = await loseWork([{ id: it.id, enabled: false }]);
  if (!sure) return null;
  say(t("installing"));
  const rec = await guard(() => ctx.api.post(`${W}/packs/${encodeURIComponent(it.id)}/update`, {}));
  if (!rec) return null;
  S.updates = S.updates.filter((u) => u.id !== it.id);
  paintTabs();
  const done = await follow([{ id: rec.id, version: rec.version, enabled: rec.enabled, type: rec.type }], sure);
  say(t("ext.installed", { name: rec.name || it.name, version: rec.version }) + codeNote(done, rec), "ok");
  return rec;
}

async function install(id, version, name, via = null, quiet = false) {
  const sure = quiet ? [] : await loseWork([{ id, enabled: false }]);                // an update puts the running one down
  if (!sure) return null;
  if (!quiet) say(t("installing"));
  const fresh = !S.items.find((x) => x.id === id && (x.installed || (x.state && x.state !== "none")));
  // "Naroči": installed from the repository and subscribed (it updates itself when a newer approved version appears)
  const body = { item: id, version, subscribe: true, ...(via ? { collection: via } : {}) };
  const rec = await guard(() => ctx.api.post(`${W}/install`, body));
  if (!rec) return null;
  S.updates = S.updates.filter((u) => u.id !== id);
  paintTabs();
  switchOnLayers(rec, fresh);
  const done = await follow([{ id: rec.id, version: rec.version, enabled: rec.enabled, type: rec.type }], sure);
  if (!quiet && rec.type === "extension") say(t("ext.installed", { name: name || rec.name, version: rec.version }) + codeNote(done, rec), "ok");
  else if (!quiet) {
    say(isPacked(rec) ? t("pack.installed", { name: name || rec.name, version: rec.version, n: rec.parts.length })
      : t(`installed_ok_${["layer", "markers", "theme", "look3d"].includes(rec.type) ? rec.type : "3d"}`,
        { name: name || rec.name, version: rec.version }), "ok");
  }
  return rec;
}

// a new layer / marker mod (or a packed collection's layer / marker parts), a 3D look (its double layer, the look on)
// or a preinstalled mod is switched on in ▤ Sloji / 📍 Markerji at once – also when it is switched on again in Moji
// modi (user 2026-12-14: a switched-on mod showed nothing in 3D until its boxes were ticked)
function switchOnLayers(rec, fresh) {
  if (!fresh || !rec) return;
  const ids = modLayerIds(rec);
  const ov = ctx.state.get("overlays"), add = ids.overlays.filter((x) => !ov.some((o) => o.id === x));
  const shown = ov.map((o) => (ids.overlays.includes(o.id) && o.visible === false ? { ...o, visible: true } : o));
  if (add.length || shown.some((o, i) => o !== ov[i])) {
    ctx.state.setLayers({ overlays: [...shown, ...add.map((x) => (rec.type === "look3d"
      ? { id: x, opacity: 0, visible: true, look: true } : { id: x, opacity: 0.8, visible: true }))] });
  }
  const pc = ctx.state.get("poi"), addP = ids.poi.filter((x) => !pc.includes(x));
  if (addP.length) ctx.state.setPoi([...pc, ...addP]);
}

// ------------------------------------------------------------------ uploads
async function uploadForms(no) {
  clear(ui.card);
  // 🏞 Nov videz 3D (lookmaker.js): also without a login (Namesti zase, Prenesi); Oddaj needs one
  const maker = () => lookMaker({ api: ctx.api, bus: ctx.bus, say, field, loggedIn: !!S.status?.user,
    canPublish: !!S.status?.user && role() !== "member", licences: S.status?.health?.licences || ["CC0-1.0", "CC-BY-4.0"],
    onSent: (r, tell) => { tell(r.status === "pending" ? t("sent_pending", r) : t("sent_approved", r), "ok"); loadQueueCount(); } });
  if (!S.status?.user) {
    ui.card.append(h("p", { class: "muted" }, t("upload_login")), maker());
    const acct = document.getElementById("l-acct");
    if (acct) acct.open = true;
    return;
  }
  // STATUS Q8: CC0, CC-BY, CC-BY-SA, ODbL; CC-BY is chosen at the start
  const lic = S.status.health?.licences || ["CC-BY-4.0"], licDefault = S.status.health?.default_licence || "CC-BY-4.0";
  const licSel = () => h("select", {}, lic.map((l) => h("option", { value: l, selected: l === licDefault || null }, l)));
  const publish = () => (role() === "member" ? null : h("label", { class: "b-field l-check" },
    h("input", { type: "checkbox", checked: true }), t("publish_now")));
  const sent = (r) => {
    say(r.status === "pending" ? t("sent_pending", r) : t("sent_approved", r), "ok");
    loadQueueCount();
  };
  // pictures (2026-12-11): a new mod or a version sent for review needs >= 3 screenshots; the counter "Slike: N/3"
  // counts the mod's screenshots on the server and the ones chosen here; "Oddaj" stays disabled until there are enough
  // (the server checks again; drawn pictures never count)
  const minShots = S.status.health?.limits?.screenshots_min_submit ?? 3;
  const shotsInput = () => h("input", { type: "file", accept: ".png,.jpg,.jpeg,image/png,image/jpeg", multiple: true });
  const gate = () => {
    const st = { have: 0, need: minShots, chosen: 0, busy: false, btn: null, seq: 0 };
    const label = h("span", { class: "l-shotcount small" });
    const paint = () => {
      const g = shotsGate({ have: st.have, chosen: st.chosen, need: st.need, min: minShots });
      label.textContent = g.text + (g.ok ? "" : ` – ${t("shots.need", { n: g.missing })}`);
      label.classList.toggle("bad", !g.ok);
      label.dataset.ok = g.ok ? "1" : "0";
      if (st.btn) st.btn.disabled = !g.ok || st.busy;
    };
    const need = async (id, publish) => {
      const n = ++st.seq;
      let r = { have: 0, need: minShots };
      if (id) {
        try { r = await ctx.api.get(`${W}/upload/need?id=${encodeURIComponent(id)}&publish=${publish ? 1 : 0}`); } catch { /* as new */ }
      }
      if (n !== st.seq) return;
      st.have = r.have || 0;
      st.need = r.need ?? minShots;
      paint();
    };
    return { label, st, paint, need };
  };
  const pubOn = (pub) => (pub ? pub.querySelector("input").checked : role() !== "member");

  // 1) a cave from the builder: only with the mod Jame (docs/EXTENSIONS.md; without it there is no builder)
  const jame = (await loadExtensions()).some((x) => x.id === "jame");
  let caves = [];
  if (jame) try { caves = (await ctx.api.get("/api/builder/caves")).caves || []; } catch { /* none */ }
  if (no !== refreshNo || S.tab !== "upload") return;          // another tab, or the forms were asked for again meanwhile
  if (jame) {
    const cSel = h("select", { id: "l-up-cave" }, caves.map((c) => h("option", { value: c.id }, c.name || c.id)));
    if (caves.some((c) => c.id === S.upCave)) cSel.value = S.upCave;        // sent here by Graditelj jam (modlink.js uploadCave)
    const cVer = h("input", { type: "text", value: "1.0.0", class: "b-mid", id: "l-up-cave-ver" });
    const cChg = h("input", { type: "text" }), cDesc = h("textarea", { rows: 2 }), cLic = licSel(), cPub = publish();
    const cShots = shotsInput(), cGate = gate();
    cGate.st.btn = h("button", { type: "button", class: "b-btn primary", id: "l-up-cave-send", onclick: async (e) => {
      cGate.st.busy = true;
      await guard(async () => {
        e.target.disabled = true;
        say(t("sending"));
        sent(await ctx.api.post(`${W}/upload/cave`, { cave: cSel.value, version: cVer.value.trim(), changes: cChg.value,
          description: cDesc.value, licence: cLic.value, publish: cPub ? cPub.querySelector("input").checked : true,
          screenshots: await Promise.all([...cShots.files].map(async (f) => base64(await fitPicture(f)))) }));
      }, e.target);
      cGate.st.busy = false;
      cGate.need(cSel.value, pubOn(cPub));
    } }, t("send"));
    const cNeed = () => cGate.need(cSel.value, pubOn(cPub));
    cSel.addEventListener("change", () => { S.upCave = null; cNeed(); });
    cPub?.querySelector("input").addEventListener("change", cNeed);
    cShots.addEventListener("change", () => { cGate.st.chosen = cShots.files.length; cGate.paint(); });
    ui.card.append(h("section", { class: "b-card", id: "l-up-cave-box" }, h("h2", {}, t("upload_cave_title")),
      h("p", { class: "muted small" }, t("upload_cave_note")),
      caves.length ? [field(t("cave"), cSel), h("div", { class: "l-row" }, field(t("version"), cVer), field(t("licence"), cLic)),
        field(t("changes"), cChg), field(t("description"), cDesc), field(t("shots.form", { min: minShots }), cShots, t("shots.form_note")),
        cPub, h("div", { class: "b-toolbar" }, cGate.st.btn, cGate.label)]
        : h("p", { class: "muted" }, t("no_caves"))));
    if (caves.length) cNeed(); else cGate.paint();
  }

  // 2) a 3D object: GLB + one place
  const o = { id: h("input", { type: "text", id: "l-up-id" }), name: h("input", { type: "text", id: "l-up-name" }),
    type: h("select", { id: "l-up-type" }, TYPES.filter((x) => x !== "cave" && x !== "extension" && !DATA_MODS.has(x)).map((x) => h("option", { value: x }, t(`types.${x}`)))),
    ver: h("input", { type: "text", value: "1.0.0", class: "b-mid" }), lic: licSel(), chg: h("input", { type: "text" }),
    desc: h("textarea", { rows: 2 }), tags: h("input", { type: "text" }),
    glb: h("input", { type: "file", accept: ".glb", id: "l-up-glb" }), shots: shotsInput(),
    where: h("input", { type: "text", placeholder: t("where_ph"), id: "l-up-where" }),
    hmode: h("select", {}, h("option", { value: "terrain" }, t("h_terrain")), h("option", { value: "absolute" }, t("h_absolute"))),
    h: h("input", { type: "number", value: "0", step: "any", class: "b-mid" }),
    heading: h("input", { type: "number", value: "0", step: "any", class: "b-mid" }),
    scale: h("input", { type: "number", value: "1", step: "any", class: "b-mid" }), pub: publish(), gate: gate() };
  o.gate.st.btn = h("button", { type: "button", class: "b-btn primary", id: "l-up-object-send", onclick: async (e) => {
    o.gate.st.busy = true;
    await guard(async () => {
      const place = parseWhere(o.where.value);
      if (!place) { say(t("where_bad"), "err"); return; }
      if (!o.glb.files[0]) { say(t("choose_file"), "err"); return; }
      e.target.disabled = true;
      say(t("sending"));
      const body = { id: o.id.value.trim(), name: o.name.value.trim(), type: o.type.value, version: o.ver.value.trim(),
        licence: o.lic.value, changes: o.chg.value, description: o.desc.value, tags: o.tags.value,
        placement: { ...place, h_mode: o.hmode.value, h: Number(o.h.value) || 0, heading_deg: Number(o.heading.value) || 0,
          scale: Number(o.scale.value) || 1 },
        glb: await base64(o.glb.files[0]), preview: null, screenshots: await Promise.all([...o.shots.files].map(async (f) => base64(await fitPicture(f)))),
        publish: o.pub ? o.pub.querySelector("input").checked : true };
      sent(await ctx.api.post(`${W}/upload/object`, body));
    }, e.target);
    o.gate.st.busy = false;
    oNeed();
  } }, t("send"));
  const oNeed = () => o.gate.need(o.id.value.trim(), pubOn(o.pub));
  ui.card.append(h("section", { class: "b-card", id: "l-up-object-box" }, h("h2", {}, t("upload_object_title")),
    h("p", { class: "muted small" }, t("upload_object_note")),
    h("div", { class: "l-row" }, field(t("name"), o.name), field(t("id"), o.id)),
    h("div", { class: "l-row" }, field(t("type"), o.type), field(t("version"), o.ver), field(t("licence"), o.lic)),
    field(t("glb"), o.glb), field(t("shots.form", { min: minShots }), o.shots, t("shots.form_note")),
    h("div", { class: "l-row" }, field(t("where"), o.where), field(t("h_mode"), o.hmode), field("h (m)", o.h)),
    h("div", { class: "l-row" }, field(t("heading"), o.heading), field(t("scale"), o.scale)),
    field(t("tags"), o.tags), field(t("changes"), o.chg), field(t("description"), o.desc), o.pub,
    h("div", { class: "b-toolbar" }, o.gate.st.btn, o.gate.label)));
  o.name.addEventListener("input", () => {           // a suggested id from the name
    if (o.id.dataset.touched) return;
    o.id.value = o.name.value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  });
  o.id.addEventListener("input", () => { o.id.dataset.touched = "1"; });
  o.id.addEventListener("change", oNeed);
  o.name.addEventListener("change", oNeed);
  o.pub?.querySelector("input").addEventListener("change", oNeed);
  o.shots.addEventListener("change", () => { o.gate.st.chosen = o.shots.files.length; o.gate.paint(); });
  oNeed();

  // 3) a ready package
  // a ready package: its own pictures (preview + object.json "screenshots") are counted by the app (.../package/check)
  const pf = h("input", { type: "file", accept: ".fapobj,.zip,.fapext", id: "l-up-pkg" }), pPub = publish(), pGate = gate();
  const pq = () => (pPub && !pPub.querySelector("input").checked ? "?publish=0" : "");
  const zipPost = async (path) => {
    const r = await fetch(`${W}${path}${pq()}`, { method: "POST", headers: { "X-FAP": "1", "Content-Type": "application/zip" },
      body: await pf.files[0].arrayBuffer() });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
  };
  const pCheck = async () => {
    const n = ++pGate.st.seq;
    let r = { have: 0, need: minShots, pictures: 0 };
    if (pf.files[0]) r = (await guard(() => zipPost("/upload/package/check"))) || r;
    if (n !== pGate.st.seq) return;
    Object.assign(pGate.st, { have: r.have || 0, need: r.need ?? minShots, chosen: r.pictures || 0 });
    pGate.paint();
  };
  pGate.st.btn = h("button", { type: "button", class: "b-btn primary", id: "l-up-pkg-send", onclick: async (e) => {
    pGate.st.busy = true;
    await guard(async () => {
      if (!pf.files[0]) { say(t("choose_file"), "err"); return; }
      e.target.disabled = true;
      say(t("sending"));
      sent(await zipPost("/upload/package"));
    }, e.target);
    pGate.st.busy = false;
    pCheck();
  } }, t("send"));
  pf.addEventListener("change", pCheck);
  pPub?.querySelector("input").addEventListener("change", pCheck);
  ui.card.append(h("section", { class: "b-card" }, h("h2", {}, t("upload_package_title")),
    h("p", { class: "muted small" }, t("upload_package_note")), field(t("package"), pf),
    h("p", { class: "muted small" }, t("shots.package_note", { min: minShots })), pPub,
    h("div", { class: "b-toolbar" }, pGate.st.btn, pGate.label)));
  pGate.paint();
  ui.card.append(maker());
}

// "46.37712, 14.19534" (lat, lon) or "438099, 137805" (E, N in D96/TM)
export function parseWhere(s) {
  const m = String(s || "").replace(/;/g, ",").match(/^\s*(-?\d+(?:[.,]\d+)?)\s*[, ]\s*(-?\d+(?:[.,]\d+)?)\s*$/);
  if (!m) {
    const p = String(s || "").split(",").map((x) => x.trim());
    if (p.length !== 2) return null;
    return parseWhere(p.join(" "));
  }
  const a = Number(m[1].replace(",", ".")), b = Number(m[2].replace(",", "."));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a > 45 && a < 47.2 && b > 13 && b < 16.7) return { lat: a, lon: b };
  if (a > 370000 && a < 630000 && b > 20000 && b < 200000) return { e: a, n: b };
  return null;
}

function base64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

// ------------------------------------------------------------------ review (moderator, owner)
async function loadQueueCount() {
  if (!MOD.has(role())) { S.queueCount = 0; ui.paintChips?.(); return null; }
  try {
    const q = await ctx.api.get(`${W}/queue`);
    S.queueCount = q.count || 0;
    S.hiddenCount = q.hidden;                                 // an older mod server does not count them
    paintTabs();
    ui.paintChips?.();
    return q;
  } catch { return null; }
}

// a moderator or the owner takes a mod out of the library (it stays on the server) or puts it back -> true when done
async function setHidden(it, hide) {
  const note = hide ? window.prompt(t("hide_prompt")) : "";
  if (note === null) return false;                            // Prekliči
  return !!(await guard(async () => {
    await ctx.api.post(`${W}/items/${encodeURIComponent(it.id)}/review`, { action: hide ? "hide" : "unhide", note: note.slice(0, 1000) });
    say(t(hide ? "hide_done" : "unhide_done", { name: it.name || it.id }), "ok");
    await loadQueueCount();
    return true;
  }));
}

async function reviewQueue(no) {
  clear(ui.card);
  if (!MOD.has(role())) { if (grantsCaves()) usersCard(); return; }      // an authorised person: only the accounts
  const q = await loadQueueCount();
  if (!q || no !== refreshNo) return;
  ui.list.append(...(q.pending.length ? q.pending.map((p) => h("li", { class: "l-item", dataset: { id: p.slug }, onclick: () => open(p.slug) },
    h("span", { class: "l-name" }, p.name), " ", h("small", { class: "muted" }, `${t(`types.${p.type}`)} · ${p.version} · ${p.uploaded_by}`)))
    : [h("li", { class: "muted" }, t("queue_none"))]));
  const box = h("section", { class: "b-card", id: "l-queue" }, h("h2", {}, t("queue_title")));
  for (const p of q.pending) {
    box.append(h("div", { class: "l-qrow" }, h("b", {}, p.name), ` ${p.version} – ${p.uploaded_by}, ${date(p.created)} `,
      p.changes ? h("span", { class: "muted" }, `(${p.changes}) `) : null,
      h("button", { type: "button", class: "b-btn small", onclick: () => open(p.slug) }, t("open_item")), " ",
      h("button", { type: "button", class: "b-btn small primary", dataset: { approve: p.slug }, onclick: () => guard(async () => {
        await ctx.api.post(`${W}/items/${p.slug}/versions/${p.version}/review`, { action: "approve", note: "" });
        refresh();
      }) }, t("approve")), " ",
      h("button", { type: "button", class: "b-btn small", onclick: () => guard(async () => {
        const note = window.prompt(t("reject_prompt"));
        if (!note) return;
        await ctx.api.post(`${W}/items/${p.slug}/versions/${p.version}/review`, { action: "reject", note });
        refresh();
      }) }, t("reject"))));
  }
  if (!q.pending.length) box.append(h("p", { class: "muted" }, t("queue_none")));
  box.append(h("h2", {}, t("reports_title")));
  for (const r of q.reports) {
    box.append(h("div", { class: "l-qrow" }, h("b", {}, r.name), ` – ${r.reason} (${r.reported_by || "?"}, ${date(r.created)}) `,
      h("button", { type: "button", class: "b-btn small", onclick: () => open(r.slug) }, t("open_item")), " ",
      h("button", { type: "button", class: "b-btn small", onclick: () => guard(async () => {
        await ctx.api.post(`${W}/reports/${r.id}`, { action: "close", note: "" });
        refresh();
      }) }, t("close_report"))));
  }
  if (!q.reports.length) box.append(h("p", { class: "muted" }, t("reports_none")));
  ui.card.append(box);
  if (role() === "owner") {
    const roleSel = h("select", {}, ["member", "contributor", "moderator"].map((r) => h("option", { value: r }, t(`roles.${r}`))));
    const code = h("p", { class: "l-code", id: "l-invite-code" });
    ui.card.append(h("section", { class: "b-card" }, h("h2", {}, t("invite_title")), field(t("invite_role"), roleSel),
      h("button", { type: "button", class: "b-btn", id: "l-invite-make", onclick: () => guard(async () => {
        const r = await ctx.api.post(`${W}/invites`, { role: roleSel.value, days: 14 });
        code.textContent = t("invite_code", { code: r.code });
      }) }, t("invite_make")), code));
    usersCard();
    previewsCard();
  } else if (grantsCaves()) usersCard();
}

// the owner makes the missing preview pictures of older mods (the mod server does it in its background)
function previewsCard() {
  const line = h("p", { class: "muted small", id: "l-previews-state" });
  const show = (r) => {
    line.textContent = r.running ? t("previews_running")
      : r.finished ? t("previews_done", { made: r.made || 0, skipped: r.skipped || 0, failed: r.failed || 0 }) : "";
    return r.running;
  };
  const poll = async () => {
    const r = await guard(() => ctx.api.get(`${W}/previews`));
    if (r && show(r) && document.body.contains(line)) setTimeout(poll, 2000);
  };
  ui.card.append(h("section", { class: "b-card", id: "l-previews" }, h("h2", {}, t("previews_title")),
    h("p", { class: "muted small" }, t("previews_note")),
    h("button", { type: "button", class: "b-btn", id: "l-previews-make", onclick: (e) => guard(async () => {
      e.target.disabled = true;
      const r = await ctx.api.post(`${W}/previews`, {});
      if (show(r)) setTimeout(poll, 1500);
      e.target.disabled = false;
    }, e.target) }, t("previews_make")), line));
  poll();
}

// the owner or an authorised person ("pooblaščenec") gives or takes back the permission to view caves ("ogled jam") per
// account; only the owner makes an authorised person (the second box)
async function usersCard() {
  const box = h("section", { class: "b-card", id: "l-users" }, h("h2", {}, t("users_title")),
    h("p", { class: "muted small" }, t("users_note")),
    h("p", { class: "muted small" }, t(role() === "owner" ? "users_grant_note" : "users_grant_me")));
  ui.card.append(box);
  const r = await guard(() => ctx.api.get(`${W}/users`));
  if (!r) return;
  const row = (u) => {
    const owner = u.role === "owner", byRole = !owner && (u.caves_by_role || u.role === "moderator");
    const grants = !owner && !!u.can_grant_caves;
    // one box = one field of the account; a refused change puts the tick back
    const check = (field, on, locked, data, saved) => h("input", { type: "checkbox", checked: on || null,
      disabled: locked || null, dataset: data, onchange: (e) => guard(async () => {
        e.target.disabled = true;
        await ctx.api.post(`${W}/users/${u.id}`, { [field]: e.target.checked });
        say(saved(e.target.checked), "ok");
        e.target.disabled = false;
        return true;
      }, e.target).then((ok) => {
        if (!ok) { e.target.checked = !e.target.checked; return; }
        if (field === "can_grant_caves") {               // it also gives "ogled jam": the row is drawn again
          u.can_grant_caves = e.target.checked;
          u.can_view_caves = u.can_grant_caves || !!u.caves_granted;
          el.replaceWith(row(u));
        } else u.caves_granted = u.can_view_caves = e.target.checked;
      }) });
    const cb = check("can_view_caves", u.can_view_caves || byRole || grants, owner || byRole || grants, { user: String(u.id) },
      (on) => t("users_saved", { name: u.name, state: on ? t("users_on") : t("users_off") }));
    // an older mod server does not know the field (it would answer ok and store nothing): no box then
    const gb = role() !== "owner" || owner || !("can_grant_caves" in u) ? null : check("can_grant_caves", grants, false, { grant: String(u.id) },
      (on) => t(on ? "users_grant_on" : "users_grant_off", { name: u.name }));
    const el = h("div", { class: "l-qrow" }, h("label", { class: "l-check" }, cb, " ", t("users_caves")), " ",
      h("b", {}, u.name), ` – ${t(`roles.${u.role}`)}`, owner ? h("span", { class: "muted" }, ` (${t("users_owner")})`) : null,
      byRole ? h("span", { class: "muted", dataset: { byRole: "1" } }, ` (${t("users_by_role")})`) : null,
      grants && !byRole ? h("span", { class: "muted" }, ` (${t("users_by_grant")})`) : null,
      u.disabled ? h("span", { class: "muted" }, ` (${t("users_disabled")})`) : null,
      gb ? [" ", h("label", { class: "l-check" }, gb, " ", t("users_grant"))] : null);
    return el;
  };
  box.append(...r.users.map(row));
}

// ------------------------------------------------------------------ the view
export async function mount(el, context) {
  ctx = context;
  ctx.bus.on("library:find", () => { if (ui.list) takeModLink(); });
  // a subscribed mod updated itself: the lists no longer offer that update (2026-12-14 test)
  ctx.bus.on("workshop:autoupdated", ({ updated = [], line = "" } = {}) => {
    const done = new Set(updated.map((u) => u.id));
    S.updates = S.updates.filter((u) => !done.has(u.id));
    if (ui.msg) say(line, "ok");
    if (ui.list && !["upload", "review", "edit"].includes(S.tab)) refresh();      // their forms would be made again, empty
  });
  // a pack switched on from the search in Sloji, Markerji or by Franc while this view was hidden: its switch here follows
  ctx.bus.on("workshop:installed", () => { if (el.hidden) S.stale = true; ui.sets?.stale(); });
  if (!document.querySelector("link[data-library-css]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/library/library.css", dataset: { libraryCss: "1" } }));
  }
  ui.keep = createKeep({ api: ctx.api, id: "library" });
  const reading = ui.keep.load();
  await loadPartTexts("library", "/library/sl.json");
  const kept = await reading;                                 // before anything can be clicked: the choices of the last time
  if (typeof kept.fold === "boolean") S.fold = kept.fold;
  if (SORT_KEYS.includes(kept.sort)) { S.sort = kept.sort; S.dir = kept.dir === "asc" || kept.dir === "desc" ? kept.dir : SORT_DIR[S.sort]; }
  ui.account = h("div", { class: "l-account", id: "l-account" });
  ui.conn = h("div", { class: "l-connbox", id: "l-connbox" });
  ui.tabs = h("div", { class: "l-tabs", id: "l-tabs" });
  ui.safe = h("div", { class: "l-safe", id: "l-safe", role: "status", hidden: true });
  // one search for 🌐 Repozitorij and the tabs of what is installed (facets.js)
  let timer = null;
  const search = h("input", { type: "search", class: "search", id: "l-search", placeholder: t("find.box"), "aria-label": t("find.box"),
    oninput: () => { clearTimeout(timer); timer = setTimeout(() => { S.q = search.value.trim(); paintList(); }, 150); } });
  const dir = h("button", { type: "button", class: "b-btn", id: "l-sortdir", onclick: () => { S.dir = S.dir === "asc" ? "desc" : "asc"; sorted(); } });
  const sort = h("select", { id: "l-sort", title: t("sort_title"), "aria-label": t("sort_title"), onchange: () => { S.sort = sort.value; S.dir = SORT_DIR[S.sort]; sorted(); } },
    SORT_KEYS.map((x) => h("option", { value: x, selected: x === S.sort || null }, t(`find.sort.${x}`))));
  const paintDir = () => { dir.textContent = S.dir === "asc" ? "↑" : "↓"; dir.title = t(`mgr.sort_${S.dir}`); dir.setAttribute("aria-label", dir.title); };
  let saves = 0;
  const sorted = () => {
    const no = ++saves;                                       // (only the newest save speaks: it takes along what an earlier one could not write)
    ui.keep.save({ sort: S.sort, dir: S.dir }).then((ok) => { if (!ok && no === saves) say(t("sort_not_saved"), "err"); });
    paintDir(); paintList();
  };
  paintDir();
  ui.clear = h("button", { type: "button", class: "l-facet-more", id: "l-clear", hidden: true, onclick: () => { S.q = search.value = ""; S.picks = {}; paintList(); } }, t("find.clear"));
  // the hidden mods of the mod server: moderators and the owner, in the repository
  const hid = h("button", { type: "button", class: "l-chip", id: "l-hidden", title: t("hidden_title"), hidden: true, onclick: () => { S.hidden = !S.hidden; ui.paintChips(); refresh(); } });
  ui.paintChips = () => {
    if (!MOD.has(role())) S.hidden = false;
    hid.hidden = !MOD.has(role()) || S.tab !== "browse";
    hid.classList.toggle("on", S.hidden);
    hid.setAttribute("aria-pressed", String(S.hidden));
    hid.textContent = `${t("hidden_chip")}${S.hiddenCount == null ? "" : ` (${S.hiddenCount})`}`;
  };
  ui.find = h("div", { class: "l-find", id: "l-find" }, search, h("span", { class: "l-msort" }, sort, dir), hid);
  ui.side = h("aside", { class: "l-side", id: "l-side", "aria-label": t("find.title") });
  ui.every = [true, false].map((on) => h("button", { type: "button", class: "b-btn", id: on ? "l-all-on" : "l-all-off", onclick: () => switchAll(on) }, t(on ? "mgr.all_on" : "mgr.all_off")));
  ui.tools = h("div", { class: "l-tools", id: "l-tools", hidden: true },
    h("div", { class: "b-toolbar l-tools-row" },
      ...ui.every,
      h("button", { type: "button", class: "b-btn", id: "l-update-all", onclick: (e) => (S.updates.length ? updateAll(e) : refresh({ quiet: true }).then(checkUpdates)) },
        t("mgr.check")),
      fileButton()));
  ui.count = h("p", { class: "muted small", id: "l-count" });
  ui.list = h("ul", { class: "c-list l-list", id: "l-list" });
  ui.card = h("section", { class: "c-card b-card l-card", id: "l-card", hidden: true });
  ui.msg = h("p", { class: "b-status", id: "l-msg", role: "status" });
  ui.pane = h("div", { class: "l-pane", id: "l-pane" }, ui.find, ui.tools, ui.side, h("div", { class: "l-main" }, ui.count, ui.list));
  // ✎ Uredi zbirke: the picked mod in 📦 Moji modi (or, a collection, in 🗂 Moje zbirke), found by its name
  ui.sets = createSets({ api: ctx.api, bus: ctx.bus, t, toMods: (r) => { modLink.pending = { id: r.id, name: r.name || r.id }; takeModLink(); } });
  ui.body = h("div", { class: "l-body", id: "l-body" }, ui.pane, ui.card, ui.sets.el);
  const root = h("div", { class: "l-root", id: "l-root" },
    h("header", { class: "l-top b-card" },
      h("div", { class: "l-top-title" }, h("h2", { id: "l-mods-title" }, t("title")), h("p", { class: "muted small" }, t("intro"))),
      ui.conn, h("details", { class: "l-acct", id: "l-acct" }, h("summary", { id: "l-acct-sum" }, "👤"), ui.account)),
    ui.safe, ui.tabs, ui.msg, ui.body);
  el.append(root);
  dropZone(root);
  ui.conn.append(h("p", { class: "muted small", id: "l-starting" }, t("conn_starting")));   // a local server may start now
  await loadStatus();
  if ((await ctx.api.get(`${W}/mods?local=1`).catch(() => null))?.viewer) { S.tab = "browse"; paintTabs(); }
  // the manager first (BeamNG: "Mods"); with nothing installed and the repository online: the repository
  await refresh();
  if (!S.items.length && S.status?.reachable && S.tab === "installed") { S.tab = "browse"; paintTabs(); await refresh(); }
  loadQueueCount();
  if (S.status?.reachable) checkUpdates();
  takeModLink();
}

// a link to a mod from another view (web/shared/modlink.js): installed -> 📦 Moji modi with its name in the search,
// else (also one that waits on the shelf) 🌐 Repozitorij searched for it
async function takeModLink() {
  const want = modLink.pending;
  if (!want) return;
  if (want.edit) { modLink.pending = null; S.tab = "edit"; forget(); paintTabs(); return; }
  modLink.pending = null;
  forget();
  if (want.mine) {                                               // all of them: no search or filter of before
    S.tab = "installed"; S.q = ""; S.picks = {};
    const box = document.getElementById("l-search");
    if (box) box.value = "";
    clear(ui.card); paintTabs(); await refresh(); return;
  }
  if (want.cave) { S.tab = "upload"; S.upCave = want.cave; clear(ui.card); paintTabs(); await refresh(); return; }
  if (!onMine()) { S.tab = "installed"; paintTabs(); await refresh(); }
  const mine = (S.items || []).find((it) => it.id === want.id && !onShelf(it));      // one that waits in 🌐 Repozitorij is not shown in 📦 Moji modi
  if (mine) {
    S.tab = isSet(mine) ? "sets" : "installed";
    paintTabs();
    S.q = want.name; S.picks = {};
    const box = document.getElementById("l-search");
    if (box) box.value = want.name;
    paintList();
    return;
  }
  S.tab = "browse"; S.q = want.name; S.picks = {};
  const box = document.getElementById("l-search");
  if (box) box.value = want.name;
  paintTabs();
  await refresh();
}

export function show() {
  if (!ctx) return;
  loadQueueCount();
  if (S.stale && ui.list && onMine()) { S.stale = false; refresh({ quiet: true }); }
  if (S.tab === "edit") ui.sets.show();
}
export function hide() {}
