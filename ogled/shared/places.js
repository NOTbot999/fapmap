// The user's saved places (Dom, Služba, any name): one choice for every mod that asks for a place (user 1. 1. 2027). They are the list of »Moji kraji«
// (/api/store/moji-kraji/kraji, mods/moji-kraji): added, renamed and deleted only there; elsewhere one is pressed instead of a click on the map.
// They stay on this computer: no mod gets one before it is pressed, and the way of a note (mods/zapiski koraki.js) never tells them (data-saved-places).
//
// Contract:
//   savedPlaces(api) -> Promise<[{name, lat, lon}]>   at most MOST, Dom and Služba first; never throws (a list that could not be read: [] with .failed)
//   isHome(name) -> bool (pure);  inOrder(list) (pure)
//   adoptHome(api) -> Promise   once: the home of the collection »Sonce in dom« (or a marker named »Dom«) becomes a place of Moji kraji; what is deleted there later stays deleted.
//        quiet: nobody asked for its weather yet, so Moji kraji does not send it to the forecast before a press
//   placeRow({api, t, toast}, take({name, lat, lon}), {cls}) -> {el, list: Promise of the places, refresh(), end()}   the buttons and ✎, drawn again when the list changes
//        cls: "mk" in the windows of modkit.js, "m" in the other windows of the map
//   toSee(map, p)   the picture goes there when the place is out of it;   asksForThing(id) -> true: the mod asks for a road, a peak, a guess …, no saved place helps
//   window event "fapmap:places": the list was changed (detail: by whom)
import { h, keeper } from "/shared/modkit.js";

export const MOST = 5;
const LIST = "moji-kraji", FULL = 20, NEAR_M = 80;
const THINGS = new Set(["ena-cesta-manj", "snezna-kepa", "grmade-na-gorah", "mlin-na-potoku", "obramba-doline", "drugacna-teznost", "visina-110", "golf-triglav-morje", "izdajalska-senca", "stara-navodila",
  "mestna-lisica", "iskalna-akcija", "fotografije", "moje-poti", "opravila-meritve", "varno-v-solo", "zasadi-senco", "sonce-na-zvoniku"]);
export const asksForThing = (id) => THINGS.has(id);

const fine = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
const meters = (a, b) => Math.hypot((a.lat - b.lat) * 111200, (a.lon - b.lon) * 77500);
export const isHome = (name) => /^(moj |naš )?(dom|doma|domov|hiša|hisa|home)$/i.test(String(name || "").trim());
const isWork = (name) => /^(moja )?(služba|sluzba|v službi|pisarna|delo)$/i.test(String(name || "").trim());
const rank = (p) => (isHome(p.name) ? 0 : isWork(p.name) ? 1 : 2);
const icon = (p) => ["🏠", "💼", "📌"][rank(p)];
export const inOrder = (list) => (Array.isArray(list) ? list : []).filter(fine).map((p) => ({ name: String(p.name || "").trim() || "?", lat: p.lat, lon: p.lon })).sort((a, b) => rank(a) - rank(b)).slice(0, MOST);

async function adopt(api) {
  const home = keeper(api, "sonce-in-dom", "dom"), kept = await home.load();
  if (!home.ok()) return false;
  if (kept.taken) return true;
  let from = fine(kept) ? kept : null;
  if (!from) {
    const map = keeper(api, "map", "drawing"), doc = await map.load();
    if (!map.ok()) return false;
    const mark = (Array.isArray(doc.features) ? doc.features : []).find((f) => f?.type === "marker" && isHome(f.name));
    from = mark ? { lat: mark.coords?.[0], lon: mark.coords?.[1] } : null;
  }
  if (fine(from)) {
    const list = keeper(api, LIST, "kraji"), of = (doc) => (Array.isArray(doc.places) ? doc.places : []);
    const missing = (doc) => of(doc).length < FULL && !of(doc).some((p) => isHome(p?.name) || (fine(p) && meters(p, from) < NEAR_M));
    const now = await list.load();
    if (!list.ok()) return false;
    if (of(now).length >= FULL && !of(now).some((p) => isHome(p?.name))) return true;      // no room: again at the next start
    const added = missing(now), ok = !added || await list.update((doc) => (missing(doc) ? { ...doc, places: [{ id: `${Date.now().toString(36)}dom`, name: "Dom", lat: +from.lat.toFixed(6), lon: +from.lon.toFixed(6), river: "", quiet: true }, ...of(doc)] } : doc));
    if (!ok) return false;
    if (added) window.dispatchEvent(new CustomEvent("fapmap:places", { detail: "home" }));
  }
  return home.save({ taken: true });
}
let adopting = null;
export const adoptHome = (api) => (adopting ||= adopt(api).catch((e) => { console.warn("places", e); return false; }).then((ok) => { if (!ok) adopting = null; }));

export async function savedPlaces(api) {
  await adoptHome(api);
  const list = keeper(api, LIST, "kraji"), all = inOrder((await list.load()).places);
  return list.ok() ? all : Object.assign([], { failed: true });
}

// Moji kraji may be switched off: it runs until the app ends then, its tick in 🧩 Modi stays as it is (as view.js _startTool)
async function edit({ api, t, toast }) {
  try {
    const X = await import("/shared/extensions.js");
    if (!X.extensionNow(LIST)) {
      const rec = await api.post(`/api/workshop/run/${LIST}`, {});
      await X.modsChanged([{ id: LIST, version: rec.version, enabled: true, type: "extension" }]);
    }
    await X.attachNow(LIST, "map");
    window.dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id: LIST, cmd: "open", args: {} } }));
  } catch (e) { console.error("places", e); toast?.(t("places.no_edit")); }
}

export function placeRow(ctx, take, { cls = "mk" } = {}) {
  const T = (k, v) => ctx.t(`places.${k}`, v), b = (text, title, onclick) => h("button", { type: "button", class: `${cls}-btn`, title, onclick }, text);
  const el = h("div", { class: `${cls}-row`, role: "group", "aria-label": T("title"), style: { flexWrap: "wrap" }, dataset: { savedPlaces: "1" } });
  let turn = 0, live = true;
  const row = { el, list: null,
    refresh() {
      const my = ++turn;
      return (row.list = savedPlaces(ctx.api).then((all) => {
        if (live && my === turn) el.replaceChildren(...all.map((p) => b(`${icon(p)} ${p.name}`, T("take"), () => take(p))), b(all.length || all.failed ? `✎ ${T("edit")}` : `➕ ${T("first")}`, T("edit_tip"), () => edit(ctx)));
        return all;
      }));
    },
    end() { live = false; window.removeEventListener("fapmap:places", row.refresh); el.remove(); } };
  window.addEventListener("fapmap:places", row.refresh);
  row.refresh();
  return row;
}

export function toSee(map, p) {
  if (map.getBounds?.()?.contains?.([p.lat, p.lon]) === false) map.setView([p.lat, p.lon], map.getZoom(), { animate: false });
}
