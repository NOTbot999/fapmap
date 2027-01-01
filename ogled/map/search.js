// Search (Ctrl+K or 🔍): one floating, semi-transparent box at the top centre (SPEC A "Search"). Finds
//   coordinates: decimal "46.2, 14.9", DMS 46°16'11"N 14°55'52"E, D96/TM "e, n" (or "n, e");
//   results of the extensions (web/shared/sources.js addSearch; the mod Jame: caves by name or cadastre number);
//   without them the show caves and closed caves from OpenStreetMap (poi.json source "safecaves");
//   loaded markers by name; places and addresses (Nominatim, Slovenia first) ONLY after Enter or a click on the row "🔎":
//   the rules of that server forbid asking while the user types (operations.osmfoundation.org/policies/nominatim).
// A text that looks like a code of an account (web/shared/racun.js) goes only to the own app: one that works opens its window, any other gives what a search
// without a hit gives, and is never asked for on the internet.
// ↑/↓ choose, Enter goes to the chosen one (nothing chosen: asks for the places and goes to the first result), Esc closes.
//
// Contract: createPanel(ctx) -> panel {el, open(), close(), isOpen(), escape()};  parseCoords(text) -> {lat, lon} | null;
//           matchScore(name, q) -> 3 same, 2 starts with, 1 a word starts with, 0 inside (both normalised; ranking)

import { h, clear } from "../shell/dom.js";
import { d96ToWgs84, wgs84ToD96 } from "../shared/coords.js";
import { pointSource, searchProviders } from "../shared/sources.js";
import { askCode, looksSecret, openAccount } from "../shared/racun.js";

const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const PER_CAT = 4, MAX_POINTS = 10;      // search: markers of one set / all markers in the list

// how well a name matches what was typed (both normalised): 3 the same, 2 starts with it, 1 a word starts with it, 0 inside
export function matchScore(name, q) {
  if (name === q) return 3;
  if (name.startsWith(q)) return 2;
  return name.includes(` ${q}`) || name.includes(`-${q}`) ? 1 : 0;
}

export function parseCoords(text) {
  const s = text.trim().replace(/[()]/g, "");
  const dms = /(\d{1,2})[°\s]+(\d{1,2})['′\s]+(\d{1,2}(?:[.,]\d+)?)["″]?\s*([NS])[\s,;]+(\d{1,3})[°\s]+(\d{1,2})['′\s]+(\d{1,2}(?:[.,]\d+)?)["″]?\s*([EW])/i.exec(s);
  if (dms) {
    const v = (d, m, sec, hemi) => (+d + +m / 60 + +sec.replace(",", ".") / 3600) * (/[SW]/i.test(hemi) ? -1 : 1);
    return { lat: v(dms[1], dms[2], dms[3], dms[4]), lon: v(dms[5], dms[6], dms[7], dms[8]) };
  }
  // the app's own D96/TM text ("D96/TM e 462000 n 101000", status bar, search results) can be pasted back
  let parts = s.replace(/D96(?:\/TM)?/gi, " ").replace(/\b[en]\s*[=:]?\s*(?=\d)/gi, " ").replace(/,\s+/g, " ").replace(/;/g, " ").split(/\s+/).filter(Boolean);
  if (parts.length === 1 && parts[0].includes(",")) parts = parts[0].split(",");
  const nums = parts.map((x) => Number(x.replace(",", ".")));
  if (nums.length !== 2 || !nums.every(Number.isFinite)) return null;
  const [a, b] = nums;
  if (a > 44 && a < 48 && b > 12 && b < 18) return { lat: a, lon: b };
  if (b > 44 && b < 48 && a > 12 && a < 18) return { lat: b, lon: a };
  const d96 = (e, n) => (e > 350000 && e < 650000 && n > 0 && n < 220000 ? d96ToWgs84(e, n) : null);
  return d96(a, b) || d96(b, a);
}

export function createPanel(ctx) {
  const { t, view, map, api } = ctx;
  const input = h("input", { type: "search", id: "m-search-input", placeholder: t("map.search.placeholder"), autocomplete: "off", spellcheck: "false" });
  const list = h("ul", { id: "m-search-results" });
  const el = h("div", { class: "m-search", id: "m-search", hidden: true }, input, list);
  let items = [], sel = 0, caves = null, cavesUntil = 0, reading = null, changes = 0, places = null, seq = 0,
    enter = false, chosen = false, asking = false, mouse = "";
  // enter = pressed before a result was there; chosen = the user moved to a row; places = asks for the places of this text (null: asked); asking = no answer yet

  async function safeCaves() {             // public build: show caves and closed caves (OSM), never wild caves
    const cat = [...(view.markers?.cats?.values() || [])].find((c) => c.source === "safecaves");
    if (!cat) return [];
    try {
      const doc = await api.bg(`/api/map/poi/${encodeURIComponent(cat.id)}`, { priority: 2 });
      return doc.points.map(([e, n, name, sub, info]) => ({ kind: "safe", id: `osm-${e}-${n}`, name, sub, info, e, n, emoji: cat.emoji }));
    } catch {
      return null;                                     // OpenStreetMap did not answer
    }
  }

  // everybody waits for the same whole list, kept for a minute (a deleted cave says nothing); when a source fails, the
  // list from before stays until the next try
  async function loadCaves() {
    if (caves && performance.now() < cavesUntil) return caves;
    return (reading ??= readCaves().finally(() => { reading = null; }));
  }
  // the cave events belong to the mod Jame: without it (the public package) the bus does not know them and would throw
  const known = ctx.bus?.events || [];
  for (const ev of ["cave:saved", "cave:placed", "workshop:installed"].filter((x) => known.includes(x))) ctx.bus.on(ev, () => { changes++; cavesUntil = 0; });

  async function readCaves() {
    const at = changes, out = [];
    let failed = false;
    const providers = searchProviders();            // the extensions' results (the mod Jame: register, my and old caves)
    for (const pr of providers) {
      try { out.push(...(await pr.items()).map((x) => ({ ...x, provider: pr }))); } catch (err) { console.warn(err); failed = true; }
    }
    if (!providers.length) {
      const safe = await safeCaves();
      if (safe) out.push(...safe); else failed = true;
    }
    for (const c of out) c.key = norm(c.name);
    if (!failed || !caves?.length) caves = out;
    cavesUntil = at !== changes ? 0 : performance.now() + 60000;      // a cave was saved meanwhile: read again
    return caves;
  }

  function render() {
    clear(list);
    items.forEach((it, i) => list.append(h("li", { class: i === sel ? "on" : "", onclick: () => go(it), onmousemove: (e) => { const m = `${e.screenX},${e.screenY}`; if (m === mouse) return; mouse = m; sel = i; chosen ||= !asking; mark(); } },
      h("span", {}, it.icon || "📍"), h("span", {}, it.label), it.sub ? h("small", {}, it.sub) : null)));
  }
  const pickable = (it) => !!it && (it.lat != null || !!it.cave);
  function goFirst() { if (enter && pickable(items[0])) { enter = false; go(items[0]); return true; } return false; }
  function mark() { [...list.children].forEach((li, i) => li.classList.toggle("on", i === sel)); }

  function go(it) {
    if (it.ask) { places?.(); return; }
    if (!pickable(it)) return;                        // a row that only says something
    close();
    if (it.cave) {
      const c = it.cave;
      if (c.kind === "safe") {
        const { lat, lon } = d96ToWgs84(c.e, c.n);
        view.goTo({ lat, lon, zoom: 16 });
        ctx.popup([lat, lon], h("div", { class: "m-pop m-pop-big" }, h("b", {}, c.name), h("div", {}, c.sub), h("div", { class: "m-pop-info" }, c.info),
          h("div", { class: "m-pop-btns" }, h("button", { type: "button", class: "m-btn", onclick: () => ctx.bus.emit("view:open", { view: "3d", at: { e: c.e, n: c.n } }) }, t("map.ctx.here3d")))));
        return;
      }
      c.provider?.go(c, { bus: ctx.bus, t, h, view, popup: ctx.popup });   // the extension shows its own result
      return;
    }
    if (it.bbox) map.fitBounds([[it.bbox[0], it.bbox[2]], [it.bbox[1], it.bbox[3]]], { maxZoom: 17 });
    view.goTo({ lat: it.lat, lon: it.lon, zoom: it.bbox ? undefined : it.zoom || 16 });
  }

  // the same rows as for a place that is not found
  async function secret(q, my) {
    const row = { icon: "🔎", label: t("map.search.ask", { q: q.trim() }), ask: true };
    items = [row];
    sel = 0;
    let known = askCode(api, q);
    const ask = places = async () => {
      places = null;
      asking = true;
      Object.assign(row, { icon: "🔎", label: t("map.search.asking") });
      render();
      const r = await (known ??= askCode(api, q));
      if (my !== seq || r.hit) return;
      asking = false;
      if (r.offline) { Object.assign(row, { icon: "⚠", label: t("map.search.offline") }); places = ask; known = null; } else items = [{ icon: "∅", label: t("map.search.none") }];
      render();
    };
    render();
    if (enter) places();
    const r = await known;
    if (my !== seq || !r.hit) return;
    seq++;
    input.value = "";
    items = [];
    places = null;
    asking = false;
    render();
    close();
    openAccount({ api, code: q, ...r });
  }

  async function search(q) {
    const my = ++seq;
    items = [];
    places = null;
    chosen = asking = false;
    if (looksSecret(q)) return secret(q, my);
    const c = parseCoords(q);
    if (c) {
      const { e, n } = wgs84ToD96(c.lat, c.lon);
      items.push({ icon: "⌖", label: `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}`, sub: `D96/TM e ${e.toFixed(0)} n ${n.toFixed(0)}`, lat: c.lat, lon: c.lon, zoom: 16 });
    }
    const nq = norm(q);
    const top = items.length;                         // the coordinates (if any) stay first
    if (nq.length >= 2) {
      const cs = await loadCaves();
      if (my !== seq) return;                         // items belongs to a newer search now
      const hits = cs.filter((x) => String(x.cadastre ?? "") === nq || x.key.includes(nq))
        .sort((a, b) => (b.key.startsWith(nq) - a.key.startsWith(nq)) || a.key.length - b.key.length).slice(0, 8);
      for (const x of hits) items.push({ icon: x.icon || x.emoji || "🕳", label: x.name, sub: x.sub, cave: x });
      const safeListed = cs.some((x) => x.kind === "safe");
      // markers: the best matches first and at most PER_CAT of one set (2026-12-14 test: "Postojna" gave 17
      // defibrillators before the town itself)
      const pts = [];
      for (const [id, s] of view.markers.layers) {
        const cat = view.markers.cats.get(id);
        if (!s.layer || pointSource(cat?.source)?.searched || (cat?.source === "safecaves" && safeListed)) continue;
        const mine = [];
        for (const p of s.layer._pts || []) {
          const k = p.name ? norm(p.name) : "";
          if (k.includes(nq)) mine.push({ score: matchScore(k, nq), item: { icon: cat.emoji, label: p.name, sub: cat.name, lat: p.lat, lon: p.lng } });
        }
        mine.sort((a, b) => b.score - a.score);
        pts.push(...mine.slice(0, PER_CAT));
      }
      pts.sort((a, b) => b.score - a.score);
      items.push(...pts.slice(0, MAX_POINTS).map((x) => x.item));
    }
    if (my !== seq) return;
    sel = 0;
    if (nq.length < 2 || c) { render(); goFirst(); return; }          // else the places first: a town goes before its caves
    const row = { icon: "🔎", label: t("map.search.ask", { q: q.trim() }), ask: true };
    items.push(row);
    const ask = places = async () => {
      places = null;
      asking = true;
      Object.assign(row, { icon: "🔎", label: t("map.search.asking") });
      render();
      try {
        const res = await view.fetchJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=8&addressdetails=1&countrycodes=si,hr,at,it,hu&viewbox=13.3,46.9,16.7,45.4&accept-language=sl`, 30 * 86400);
        if (my !== seq) return;
        const found = res.map((r) => {
          const parts = r.display_name.split(",");
          return { icon: "🏠", label: parts.slice(0, 2).join(","), sub: parts.slice(2, 4).join(",").trim(),
            lat: +r.lat, lon: +r.lon, bbox: r.boundingbox?.map(Number), score: matchScore(norm(parts[0]), nq) };
        });
        const kept = chosen && items[sel] !== row ? items[sel] : null;       // chosen with the arrows meanwhile: it stays, and nothing moves by itself
        items.splice(items.indexOf(row), 1);
        // a place whose name starts with the words typed goes before the caves and markers; the rest after them
        items.splice(top, 0, ...found.filter((x) => x.score >= 2));
        items.push(...found.filter((x) => x.score < 2));
        if (!items.length) items.push({ icon: "∅", label: t("map.search.none") });
        sel = Math.max(0, items.indexOf(kept));
        chosen = !!kept;
        if (kept) enter = false;
      } catch {
        if (my !== seq) return;
        Object.assign(row, { icon: "⚠", label: t("map.search.offline") });
        places = ask;                                 // Enter or a click on the row tries again
      }
      asking = false;
      render();
      goFirst();
    };
    render();
    if (enter) await places();
  }

  input.addEventListener("input", () => { enter = false; search(input.value); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); chosen = true; sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); const it = items[sel]; if (it && !it.ask && (chosen || !(places || asking))) go(it); else { enter = !!input.value.trim(); places?.(); } }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });

  function close() { el.hidden = true; enter = false; }
  return {
    el, exclusive: false,
    open() { el.hidden = false; chosen = false; sel = 0; mark(); input.focus(); input.select(); },
    close, escape: close, isOpen: () => !el.hidden,
    search: (q) => { input.value = q; return search(q); }, items: () => items.filter((x) => !x.ask),
  };
}
