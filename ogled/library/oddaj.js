// 🧩 Modi → ⬆ Oddaj → »Oddaj sloj ali markerje« (docs/NACRT_ODDAJA.md): a submission without an account. The app checks it
// (app/workshop/oddaja.py, the rules of library/oddaja.py) and sends it to the receiver; the owner looks at it before anything is published.
//
// Contract: oddajCard({api, field}) -> element (a .b-card section). It is one and the same until the page is loaded again, so what
// was typed stays when another tab is opened meanwhile. What comes back from the app is only ever written as text.

import { h, clear } from "../shell/dom.js";
import { t as text } from "../shared/texts.js";
import { loadLeaflet } from "../map/leaflet.js";

const t = (k, v) => text(`library.oddaj.${k}`, v);
const W = "/api/workshop/oddaja";
const MAX_FILE = 8 * 1048576;                 // before the cleaning, which shortens long numbers
const SIGNS_MAX = 400;                        // more markers than this are drawn as dots
const SLOVENIA = [[45.4, 13.35], [46.9, 16.65]];

let card = null;

export function oddajCard({ api, field }) {
  if (card?.api !== api) card = { api, ...make(api, field) };
  card.shown();
  return card.el;
}

function make(api, field) {
  let file = null, seq = 0, timer = 0, map = null, drawn = null, look = null, reads = 0, busy = false, open = false;
  const bad = {}, inputs = {};
  // a field with the place for its error; name = as in the answer of the app
  const row = (name, label, input, note, more = null) => {
    bad[name] = h("span", { class: "od-bad", id: `od-bad-${name}`, role: "alert" });
    inputs[name] = input;
    input.setAttribute("aria-describedby", `od-bad-${name}`);
    const el = field(label, input, note);
    el.append(...[more, bad[name]].filter(Boolean));
    return el;
  };
  const input = (id, attrs = {}) => h("input", { type: "text", id: `od-${id}`, autocomplete: "off", ...attrs });
  const pick = (value, on) => h("label", {}, h("input", { type: "radio", name: "od-kind", value, id: `od-kind-${value}`, checked: on || null, onchange: () => kindChanged() }), t(value));

  const kinds = { sloj: pick("sloj", true), markerji: pick("markerji") };
  const kind = () => (kinds.markerji.querySelector("input").checked ? "markerji" : "sloj");
  const source = h("select", { id: "od-source", onchange: () => kindChanged() }, ["geojson", "xyz", "wms"].map((s) => h("option", { value: s }, t(s))));
  const from = () => (kind() === "markerji" ? "geojson" : source.value);
  const name = input("name", { maxlength: 60, placeholder: t("name_ph") }), about = h("textarea", { id: "od-about", rows: 2, maxlength: 500 });
  const picked = h("small", {}), chooser = h("input", { type: "file", id: "od-file", accept: ".geojson,.json,application/geo+json,application/json", onchange: () => readFile() });
  const paste = h("textarea", { id: "od-paste", rows: 3, spellcheck: "false", oninput: () => { dropFile(); later(); } });
  const url = input("url", { inputmode: "url", oninput: () => later() }), layers = input("layers", { oninput: () => later() });
  const attribution = input("attribution", { maxlength: 300, placeholder: t("attribution_ph") }), attributionName = document.createTextNode("");
  const emoji = input("emoji", { maxlength: 8, value: "📍", oninput: () => draw() }), colour = h("input", { type: "color", id: "od-colour", value: "#2563eb", oninput: () => draw() });
  const nick = input("nick", { maxlength: 30 }), licence = h("select", { id: "od-licence" });
  const rights = h("input", { type: "checkbox", id: "od-rights" });
  const say = h("p", { class: "b-status", id: "od-say", role: "status" }), go = h("button", { type: "button", class: "b-btn primary", id: "od-send", onclick: () => send() }, t("send"));
  const kindNote = h("p", { class: "muted small" }), closed = h("p", { class: "l-offline", id: "od-closed", hidden: true }, t("closed"));
  const mapEl = h("div", { class: "od-map", id: "od-map" }), preNote = h("p", { class: "muted small", id: "od-preview-note", role: "status" });
  const preGo = h("button", { type: "button", class: "b-btn", id: "od-preview-go", onclick: () => drawUrl() }, t("preview_url"));
  const preview = h("div", { id: "od-preview", hidden: true }, h("h3", {}, t("preview")), preNote, preGo, mapEl);
  const sent = h("details", { id: "od-sent", hidden: true });

  const fileRow = row("body", t("file"), chooser, undefined, picked);
  const el = h("section", { class: "b-card", id: "od" }, h("h2", {}, t("title")), h("p", { class: "muted small" }, t("intro"), " ", h("strong", {}, t("caves"))), closed,
    h("fieldset", { class: "od-pick" }, h("legend", {}, t("kind")), kinds.sloj, kinds.markerji), kindNote,
    row("name", t("name"), name), row("about", t("about"), about));
  const sourceRow = row("source", t("source"), source), pasteRow = field(t("paste"), paste), urlRow = row("url", t("url"), url), layersRow = row("layers", t("layers"), layers);
  const emojiRow = row("emoji", t("emoji"), emoji), colourRow = row("colour", t("colour"), colour);
  const rightsRow = h("label", { class: "b-field l-check" }, rights, t("rights"));
  bad.rights = h("span", { class: "od-bad", id: "od-bad-rights", role: "alert" }); inputs.rights = rights;
  el.append(sourceRow, fileRow, pasteRow, urlRow, layersRow, h("div", { class: "l-row" }, emojiRow, colourRow), preview, row("attribution", attributionName, attribution),
    h("div", { class: "l-row" }, row("nick", t("nick"), nick, t("nick_note")), row("licence", t("licence"), licence)), rightsRow, bad.rights,
    h("div", { class: "b-toolbar" }, go, say), h("details", { class: "l-more" }, h("summary", {}, t("more")), h("p", { class: "muted small" }, t("more_text"))), sent);
  for (const [k, i] of Object.entries(inputs)) i.addEventListener(i.type === "checkbox" || i.tagName === "SELECT" ? "change" : "input", () => mark(k, ""));

  function mark(k, words) {
    if (!bad[k]) return;
    bad[k].textContent = words || "";
    inputs[k].setAttribute("aria-invalid", String(!!words));
  }
  function tell(words, cls = "") { say.textContent = words; say.className = `b-status ${cls}`; }

  function kindChanged() {
    const layer = kind() === "sloj", s = from(), data = s === "geojson";
    kindNote.textContent = t(layer ? "sloj_note" : "markerji_note");
    sourceRow.hidden = !layer;
    fileRow.hidden = pasteRow.hidden = colourRow.hidden = !data;
    urlRow.hidden = data; layersRow.hidden = s !== "wms"; emojiRow.hidden = layer;
    url.placeholder = data ? "" : t(`url_${s}_ph`);
    attributionName.textContent = t(layer ? "attribution" : "attribution_opt");
    for (const k of ["body", "url", "layers", "attribution"]) mark(k, "");
    later(0);
  }

  function dropFile() { reads++; file = null; chooser.value = ""; picked.textContent = ""; }
  async function readFile() {
    const f = chooser.files[0], no = ++reads;
    paste.value = ""; picked.textContent = ""; mark("body", ""); file = { name: f?.name || "", text: "" };
    if (!f) { file = null; later(0); return; }
    preview.hidden = true;
    if (f.size > MAX_FILE) { mark("body", t("file_big")); return; }
    let got;
    const mine = file;
    try { got = await (mine.wait = f.text()); } catch { if (no === reads) mark("body", t("file_bad")); return; } finally { mine.wait = null; }
    if (no !== reads) return;                                    // another file was chosen meanwhile
    file.text = got;
    picked.textContent = t("file_is", { name: f.name });
    later(0);
  }

  const doc = () => {
    const s = from(), meta = { attribution: attribution.value };
    if (kind() === "sloj") meta.source = s; else meta.emoji = emoji.value;
    if (s === "geojson") meta.colour = colour.value; else { meta.url = url.value; if (s === "wms") meta.layers = layers.value; }
    return { kind: kind(), name: name.value, about: about.value, nick: nick.value, licence: licence.value, rights: rights.checked, meta, body: s === "geojson" ? (file ? file.text : paste.value) : "" };
  };

  // the content is checked while it is being chosen, the rest when it is sent
  function later(ms = 600) { clearTimeout(timer); seq++; preview.hidden = true; look = null; timer = setTimeout(check, ms); }
  async function check() {
    const d = doc(), s = from(), no = ++seq;
    if (file?.wait || (s === "geojson" ? !d.body.trim() && !file : !d.meta.url.trim())) return;
    if (s === "wms" && !d.meta.layers.trim()) return;
    if (d.body.length > 100000 && !busy) tell(t("checking"));
    let r;
    try { r = await api.post(`${W}/preveri`, d); } catch (e) { if (no === seq) tell(e.message, "err"); return; }
    if (no !== seq) return;
    if (say.textContent === t("checking")) tell("");           // never the answer to the sending
    for (const k of ["body", "url", "layers"]) mark(k, r.problems[k]);
    if (r.problems.body || r.problems.url || r.problems.layers) return;
    look = s === "geojson" ? { data: JSON.parse(r.body), n: r.n } : { url: r.url, wms: s === "wms" ? d.meta.layers.trim() : "" };
    await draw(true);
  }

  async function theMap() {
    const L = await loadLeaflet();
    if (!map) {
      map = L.map(mapEl, { preferCanvas: true, minZoom: 6, maxZoom: 18, scrollWheelZoom: false });
      map.attributionControl.setPrefix("");
      L.tileLayer("/api/layers/tile/osm/{z}/{x}/{y}", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
      map.fitBounds(SLOVENIA);
    }
    map.invalidateSize();
    return L;
  }

  async function draw(fit = false) {
    const mine = look;
    if (!mine) return;
    preview.hidden = false;
    preGo.hidden = !mine.url;
    if (mine.url) {
      mapEl.hidden = true;
      preNote.textContent = t("preview_url_note", { host: new URL(mine.url.replace("{s}", "a")).host });
      return;
    }
    mapEl.hidden = false;
    preNote.textContent = t("preview_n", { n: mine.n });
    const L = await theMap();
    if (mine !== look) return;
    drawn?.remove();
    const c = colour.value, marks = kind() === "markerji", sign = emoji.value.trim() || "📍";
    drawn = L.geoJSON(mine.data, { style: { color: c, weight: 2, opacity: 0.9, fillColor: c, fillOpacity: 0.25 },
      pointToLayer: (_f, ll) => (marks && mine.n <= SIGNS_MAX ? L.marker(ll, { icon: L.divIcon({ className: "od-emoji", html: h("span", {}, sign), iconSize: [24, 24] }) })
        : L.circleMarker(ll, { radius: 5, color: c, fillColor: c, fillOpacity: 0.6, weight: 2 })),
      onEachFeature: (f, l) => { const p = f.properties || {}, s = [p.name || p.ime, p.description || p.opis].filter(Boolean); if (s.length) l.bindPopup(() => h("div", {}, s.map((x) => h("div", {}, String(x))))); } }).addTo(map);
    if (fit) { const b = drawn.getBounds(); map.fitBounds(b.isValid() ? b.pad(0.1) : SLOVENIA, { maxZoom: 15, animate: false }); }
  }

  // a layer of somebody's server: only after a click
  async function drawUrl() {
    const mine = look;
    if (!mine?.url) return;
    mapEl.hidden = false;
    const L = await theMap();
    if (mine !== look) return;
    drawn?.remove();
    const more = { maxZoom: 18, opacity: 0.8 }, host = preNote.textContent;
    const l = drawn = mine.wms ? L.tileLayer.wms(mine.url, { ...more, layers: mine.wms, format: "image/png", transparent: true, version: "1.3.0" }) : L.tileLayer(mine.url, more);
    let good = 0;
    l.on("tileload", () => { if (l === drawn && !good++) preNote.textContent = t("preview_url_ok"); });
    l.on("load", () => { if (l === drawn && !good) preNote.textContent = `${t("preview_url_bad")} ${host}`; });
    l.addTo(map);
  }

  async function send() {
    if (busy) return;
    busy = go.disabled = true;
    tell(t("sending"));
    try {
      if (file?.wait) await file.wait.then(() => new Promise((r) => setTimeout(r, 0)), () => {});      // still being read
      const d = doc(), was = JSON.stringify(d), r = await api.post(W, d);
      for (const k of Object.keys(bad)) mark(k, r.problems?.[k]);
      if (r.problems) {
        tell(r.problems.kind || t("fix"), "err");
        const first = Object.keys(bad).filter((k) => r.problems[k]).map((k) => inputs[k]).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1))[0];
        first?.focus();
        return;
      }
      tell(t("sent"), "ok");
      if (was === JSON.stringify(doc())) { clearTimeout(timer); seq++; dropFile(); paste.value = url.value = layers.value = name.value = about.value = ""; rights.checked = false; look = null; preview.hidden = true; }
      paintSent(r.sent);
    } catch (e) { tell(e.message, "err"); refresh(); } finally { busy = false; go.disabled = !open; }
  }

  function paintSent(rows) {
    const was = sent.open;
    clear(sent);
    sent.hidden = !rows.length;
    sent.open = was;
    sent.append(h("summary", {}, t("mine", { n: rows.length })), h("ul", { class: "od-sent" }, rows.map((r) => {
      let sure = false;
      const b = h("button", { type: "button", class: "b-btn small", dataset: { back: r.id }, onclick: async () => {
        if (!sure) { sure = true; b.textContent = t("back_sure"); return; }
        b.disabled = true;
        try { const a = await api.del(`${W}/${r.id}`); paintSent(a.sent); tell(t(a.gone ? "back_gone" : "back_done"), "ok"); } catch (e) { tell(e.message, "err"); b.disabled = false; }
      } }, t("back"));
      const [y, m, d] = String(r.day).split("-").map(Number);
      return h("li", {}, h("span", {}, `${r.name} (${t(r.kind)}, ${d}. ${m}. ${y})`, r.sure ? null : h("span", { class: "od-bad" }, ` ${t("unsure")}`)), b);
    })));
  }

  async function refresh() {
    let s;
    try { s = await api.get(W); } catch (e) { tell(e.message, "err"); return; }
    open = s.open;
    closed.hidden = open;
    go.disabled = busy || !open;
    if (!licence.options?.length) for (const l of s.licences || []) licence.append(h("option", { value: l, selected: l === "CC-BY-4.0" || null }, t(`lic.${l.replace(".", "_")}`)));
    paintSent(s.sent || []);
  }

  kindChanged();
  return { el, shown() { refresh(); if (map) setTimeout(() => map.invalidateSize(), 0); } };
}
