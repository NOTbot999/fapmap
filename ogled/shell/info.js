// The "i" window: Dobrodošli (version, where data is, privacy) and Viri in licence (built from the layer file
// through GET /api/layers/sources, so it always lists every layer of this build).
//
// In the whole app it is a modal dialog over the view the user is in (user report 2026-12-11: as a view it stayed
// see-through over every tab): a dimmed backdrop, an opaque card, ✕, Esc and a click on the backdrop close it, Tab
// stays inside, and the focus goes back to where it was. The view underneath is not changed. Opening it releases
// the keys held in Slovenija 3D (window event "fapmap:release-keys"), so the camera never keeps flying.
// Only "?view=info" (one view, like the named exes) shows it as a page of its own.
//
// Contract:
//   openInfo(api, {tab: "welcome"|"sources"|"req"}?) -> the <dialog> (an open one is reused)   closeInfo()   isInfoOpen()
//   mount(el, {api})   the solo page ("?view=info")

import { t } from "../shared/texts.js";
import { h } from "./dom.js";

let api = null;
let dialog = null;

// the two tabs and their pages; the pages are drawn when first opened
function infoContent(startTab) {
  const body = h("div", { class: "info-body" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const pages = {
    welcome: { label: t("info.tab_welcome"), render: renderWelcome },
    sources: { label: t("info.tab_sources"), render: renderSources },
    req: { label: t("info.tab_req"), render: renderRequirements },
  };
  const rendered = {};
  async function open(name) {
    for (const b of tabs.children) {
      const on = b.dataset.tab === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
    for (const [k, p] of Object.entries(rendered)) p.hidden = k !== name;
    if (!rendered[name]) {
      const page = h("div", { class: "info-page", dataset: { page: name } });
      body.append(page);
      rendered[name] = page;
      await pages[name].render(page);
    }
  }
  for (const [name, p] of Object.entries(pages)) {
    tabs.append(h("button", { type: "button", role: "tab", class: "tab", dataset: { tab: name },
      onclick: () => open(name) }, p.label));
  }
  return { tabs, body, ready: open(pages[startTab] ? startTab : "welcome") };
}

const startTab = () => ({ "#viri": "sources", "#zahteve": "req" }[location.hash] || "welcome");

export async function mount(el, ctx) {
  api = ctx.api;
  el.classList.add("info-solo");
  const c = infoContent(startTab());
  el.append(h("div", { class: "info-wrap" }, c.tabs, c.body));
  await c.ready;
}

export const isInfoOpen = () => !!dialog?.open;

export function closeInfo() {
  const d = dialog;
  if (!d) return;
  if (d.open) d.close();
  d._finish?.();                       // at once (the "close" event comes a moment later)
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), " +
  "summary, [tabindex]:not([tabindex='-1'])";

export function openInfo(apiObj, { tab } = {}) {
  api = apiObj;
  window.dispatchEvent(new Event("fapmap:release-keys"));        // Slovenija 3D: no key stays held under the dialog
  if (dialog?.open) return dialog;
  const back = document.activeElement;                            // the focus goes back here on close
  const c = infoContent(tab || startTab());
  const close = h("button", { type: "button", class: "info-close", id: "info-close", title: t("update.close"),
    "aria-label": t("update.close"), onclick: () => closeInfo() }, "✕");
  const card = h("div", { class: "info-card" }, h("div", { class: "info-head" }, c.tabs, close),
    h("div", { class: "info-scroll" }, c.body));
  const d = h("dialog", { class: "info-dialog", id: "info-dialog", "aria-label": t("views.info_title") }, card);
  // a click on the dimmed backdrop (outside the card) closes; the card's own clicks (and a drag out of it) do not
  let downOut = false;
  d.addEventListener("mousedown", (e) => { downOut = e.target === d; });
  d.addEventListener("click", (e) => { if (e.target === d && downOut && dialog === d) closeInfo(); });
  d.addEventListener("keydown", (e) => {
    e.stopPropagation();                                          // keys typed here never reach the views below
    if (e.key === "Escape") { e.preventDefault(); if (dialog === d) closeInfo(); return; }
    if (e.key !== "Tab") return;                                  // Tab and Shift+Tab stay inside the dialog
    const all = [...d.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !d.contains(a))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !d.contains(a))) { e.preventDefault(); first.focus(); }
  });
  d.addEventListener("cancel", (e) => { e.preventDefault(); if (dialog === d) closeInfo(); });
  let done = false;
  d._finish = () => {
    if (done) return;
    done = true;
    if (dialog === d) dialog = null;
    d.remove();
    if (dialog) return;
    document.body.classList.remove("info-open");
    if (back && back.isConnected && typeof back.focus === "function") back.focus();
  };
  d.addEventListener("close", d._finish);
  dialog = d;
  document.body.append(d);
  document.body.classList.add("info-open");
  if (typeof d.showModal === "function") d.showModal();
  else d.setAttribute("open", "");                               // very old engines: still drawn on top (CSS)
  close.focus();
  return d;
}

// what the first page says in this build: only the full one has the caves and the old app's data (cave rule, 23. 12. 2026)
const PUBLIC_DATA = ["terrain", "buildings", "landcover"];
export function welcomeFor(build, data = {}) {
  const full = build === "full";
  return { text: full ? "info.welcome_text" : "info.welcome_public", dataText: full ? "info.data_text" : "info.data_public",
    data: Object.entries(data || {}).filter(([k]) => full || PUBLIC_DATA.includes(k)) };
}

async function renderWelcome(page) {
  const intro = h("p", {});
  page.append(h("h1", {}, t("info.welcome_title")), intro);
  let st = null;
  try { st = await api.get("/api/core/status"); } catch (err) { page.append(h("p", { class: "error" }, String(err))); }
  const w = welcomeFor(st?.build, st?.data);
  intro.textContent = t(w.text);
  if (st) {
    page.append(h("p", { class: "muted", id: "app-version" },
      t("info.version", { version: st.version, build: t(st.build === "public" ? "info.build_public" : "info.build_full") })));
    const list = h("ul", { class: "data-list" });
    for (const [k, ok] of w.data) {
      list.append(h("li", { class: ok ? "ok" : "missing" },
        h("span", { class: "dot", "aria-hidden": "true" }), t(`info.data_names.${k}`), " – ",
        h("strong", {}, ok ? t("info.data_found") : t("info.data_missing"))));
    }
    page.append(h("h2", {}, t("info.data_title")), h("p", {}, t(w.dataText)), list);
  }
  page.append(h("h2", {}, t("info.privacy_title")), h("p", {}, t("info.privacy_text")));
  page.append(h("h2", {}, t("info.guide_title")), h("p", {}, t("info.guide_text"), " ",
    // rel "opener": the guide's "← Nazaj v aplikacijo" closes its window and the app is there (web/vodic.js)
    h("a", { href: "/vodic.html", target: "_blank", rel: "opener", id: "guide-link" }, t("info.guide_link"))));
}

// minimum and recommended computer, Steam style (docs/SISTEMSKE_ZAHTEVE.md has how they were measured)
const REQ_ROWS = ["os", "cpu", "ram", "gpu", "browser", "disk", "net", "notes"];

function renderRequirements(page) {
  const head = (k) => h("th", {}, t(`info.req.col_${k}`), h("br"), h("small", { class: "muted" }, t(`info.req.sub_${k}`)));
  const tb = h("tbody");
  for (const r of REQ_ROWS) {
    tb.append(h("tr", { dataset: { req: r } }, h("th", { scope: "row" }, t(`info.req.rows.${r}.name`)),
      h("td", {}, t(`info.req.rows.${r}.min`)), h("td", {}, t(`info.req.rows.${r}.rec`))));
  }
  page.append(h("h1", {}, t("info.tab_req")), h("p", {}, t("info.req.intro")),
    h("table", { class: "sources req", id: "requirements" }, h("thead", {}, h("tr", {}, h("th"), head("min"), head("rec"))), tb),
    h("p", { class: "muted" }, t("info.req.measured")));
}

function publicBadge(v) {
  const key = { yes: "public_yes", no: "public_no", check: "public_check" }[v] || "public_check";
  return h("span", { class: `badge pub-${v}` }, t(`sources.${key}`));
}

function licenceCell(lic) {
  return lic.url
    ? h("a", { href: lic.url, target: "_blank", rel: "noopener noreferrer", title: lic.terms || "" }, lic.name)
    : h("span", { title: lic.terms || "" }, lic.name);
}

function table(items) {
  const tb = h("tbody");
  for (const x of items) {
    const text = [x.name, x.id, x.licence.name, x.licence.attribution, x.licence.source, x.licence.terms,
      x.description].join(" ").toLowerCase();
    tb.append(h("tr", { dataset: { id: x.id, search: text }, title: x.description || "" },
      h("td", {}, x.name, x.live ? h("span", { class: "badge live" }, t("sources.live")) : null),
      h("td", {}, licenceCell(x.licence)),
      h("td", {}, x.licence.attribution),
      h("td", { class: "src" }, x.licence.source),
      h("td", { class: "c" }, publicBadge(x.public)),
      h("td", { class: "c" }, x.in3d ? t("sources.yes") : t("sources.no"))));
  }
  return h("table", { class: "sources" },
    h("thead", {}, h("tr", {},
      h("th", {}, t("sources.col_name")), h("th", {}, t("sources.col_licence")),
      h("th", {}, t("sources.col_attribution")), h("th", {}, t("sources.col_source")),
      h("th", { class: "c" }, t("sources.col_public")), h("th", { class: "c" }, t("sources.col_3d")))),
    tb);
}

function group(id, name, items) {
  return h("details", { class: "group", open: true, dataset: { group: id } },
    h("summary", {}, name, h("span", { class: "n" }, String(items.length))), table(items));
}

async function renderSources(page) {
  let s;
  try {
    s = await api.get("/api/layers/sources");
  } catch (err) {
    page.append(h("p", { class: "error" }, t("sources.error", { error: err.message })));
    return;
  }
  const c = s.counts;
  page.append(h("h1", {}, t("info.tab_sources")), h("p", {}, t("sources.intro")));
  page.append(h("div", { class: "chips", id: "source-counts" },
    h("span", { class: "chip", dataset: { count: "layers" } }, t("sources.count_layers", { n: c.layers })),
    h("span", { class: "chip pub-yes" }, t("sources.count_public", { n: c.yes })),
    c.no ? h("span", { class: "chip pub-no" }, t("sources.count_no", { n: c.no })) : null,
    c.check ? h("span", { class: "chip pub-check" }, t("sources.count_check", { n: c.check })) : null,
    h("span", { class: "chip" }, t("sources.count_3d", { n: c.in3d })),
    h("span", { class: "chip" }, t("sources.count_live", { n: c.live })),
    h("span", { class: "chip" }, t("sources.count_poi", { n: c.poi }))));
  page.append(h("p", { class: "attributions" }, h("strong", {}, t("sources.attributions") + ": "),
    s.attributions.join(" · ")));

  const input = h("input", { type: "search", class: "search", placeholder: t("sources.search"),
    "aria-label": t("sources.search") });
  const matches = h("span", { class: "muted matches" });
  const clearBtn = h("button", { type: "button", onclick: () => { input.value = ""; filter(); input.focus(); } },
    t("sources.clear"));
  page.append(h("div", { class: "search-row" }, input, clearBtn, matches));

  const lists = h("div", { class: "lists" });
  lists.append(h("h2", {}, t("sources.layers_title")));
  for (const cat of s.categories) lists.append(group(cat.id, cat.name, cat.items));
  lists.append(h("h2", {}, t("sources.poi_title")));
  for (const g of s.poi_groups) lists.append(group(`poi-${g.id}`, g.name, g.items));
  if (s.other.length) {
    lists.append(h("h2", {}, t("sources.other_title")));
    lists.append(group("other", t("sources.other_title"), s.other.map((o) => ({ ...o, in3d: false, live: false }))));
  }
  page.append(lists);

  function filter() {
    const q = input.value.trim().toLowerCase();
    let n = 0;
    for (const tr of lists.querySelectorAll("tbody tr")) {
      const on = !q || tr.dataset.search.includes(q);
      tr.hidden = !on;
      if (on) n++;
    }
    for (const d of lists.querySelectorAll("details.group")) {
      d.hidden = !d.querySelector("tbody tr:not([hidden])");
      if (q) d.open = true;
    }
    matches.textContent = q ? t("sources.matches", { n }) : "";
  }
  input.addEventListener("input", filter);
}
