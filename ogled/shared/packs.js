// The layer packs that do not work now (docs/NACRT_OSNOVNA_APLIKACIJA.md, step 4, 2026-12-24): what is in them and switching one on, for the
// search in Sloji and Markerji (web/shell/menus.js). Franc asks the same addresses himself (mods/franc: he also runs in older apps).
//
// Contract:
//   await loadPacks(api) -> {safe, packs: [{id, name, icon, have, about, layers, markers}]}   never fails (none: an empty list)
//   hit(q, ...texts) -> one of the texts has q in it ("" fits all); capitals and carons do not count ("zeleznica" finds Železnica)
//   matchPacks(packs, q, "layers" | "markers", ok(entry)) -> [{pack, items, about}]   pure: the entries that fit; all of a pack when only its name
//        fits; about = the line of "Vsebuje" that fits when no entry does (a layer the pack makes in code)
//   await packOn(api, id) -> {restart, version, ...}   switches it on (installs it from the app's folder first), and tells the page
//   packHint(api, ids, onOn?) -> element for the window of a mod that shows layers of a pack (Časovni stroj, Poplavni scenarij): hidden while the app
//        has them all, else the packs they are in, each with a button that switches it on; onOn() when the last one came

import { h, clear } from "../shell/dom.js";
import { bus as sharedBus } from "./bus.js";
import { t } from "./texts.js";

const plain = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const hit = (q, ...texts) => !q || texts.some((x) => plain(x).includes(plain(q)));

export async function loadPacks(api) {
  try {
    const r = await api.get("/api/workshop/packs");
    return { safe: !!r?.safe, packs: Array.isArray(r?.packs) ? r.packs : [] };
  } catch { return { safe: false, packs: [] }; }
}

export function matchPacks(packs, q, key, ok = () => true) {
  const out = [];
  for (const pack of packs) {
    const all = (pack[key] || []).filter(ok);
    if (!all.length) continue;
    const items = all.filter((x) => hit(q, x.name, x.description, x.group, x.group_label));
    if (items.length) out.push({ pack, items, about: "" });
    else if (hit(q, pack.name)) out.push({ pack, items: all, about: "" });
    else {
      const about = key === "layers" && (pack.about || []).find((x) => hit(q, x));
      if (about) out.push({ pack, items: [], about });
    }
  }
  return out;
}

export async function packOn(api, id, bus = sharedBus) {
  const r = await api.post(`/api/workshop/packs/${encodeURIComponent(id)}`, {});
  bus.emit("workshop:installed", { id, version: r.version, enabled: true, type: r.type || "extension" });
  return r;
}

export function packHint(api, ids, onOn = () => {}, bus = sharedBus) {
  const el = h("div", { class: "pack-hint", hidden: true });
  let missing = false, busy = "", say = "", seen = false, asked = 0;
  async function look() {
    const my = ++asked, need = (await loadPacks(api)).packs.filter((p) => (p.layers || []).some((x) => ids.includes(x.id)));
    if (my !== asked) return;
    if (el.isConnected) seen = true;
    const came = missing && !need.length;
    missing = need.length > 0;
    el.hidden = !missing && !say;
    clear(el).append(...need.map((p) => h("div", { class: "pack-hint-row", dataset: { pack: p.id } }, h("span", {}, t("modlink.pack_needed", { name: `${p.icon || "🧩"} ${p.name}` })), " ",
      h("button", { type: "button", disabled: !!busy, onclick: () => on(p) }, t(busy === p.id ? "menus.pack_busy" : p.have ? "menus.pack_on" : "menus.pack_install")))),
    ...(say ? [h("div", { role: "status" }, say)] : []));
    if (came) onOn();
  }
  async function on(p) {
    busy = p.id; say = "";
    look();
    try { say = (await packOn(api, p.id, bus)).restart ? t("menus.pack_restart", { name: p.name }) : ""; }
    catch (e) { say = t("menus.pack_failed", { name: p.name, error: e.message }); }
    busy = "";
    look();
  }
  const off = bus.on("workshop:installed", () => { if (el.isConnected) seen = true; if (seen && !el.isConnected) off(); else look(); });    // 🧩 Modi or another window
  look();
  return el;
}
