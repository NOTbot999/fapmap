// Nastavitve (SPEC A "Settings"), kept in the shared state settings (so every view can read them):
//   on top the shared part drawn like FAP MAP 2.0 (web/shell/uisettings.js): Pogledi (the view pill), Gumbi na zaslonu,
//   Velikost gumbov, Videz (see-through, blur, neon underglow) – settings.ui and settings.fab.map (web/shell/fab.js)
//   settings.map               {coordFormat "dec"|"dms", baseOpacity};  settings.mapScale: the scale of the map (scalepanel.js)
// plus the network switch, the cache, the size limit of the kept old layer versions (/api/layers/versions), a layer
// health check (one tile of every raster layer through the app) and
// moving the old map's drawings and maps over (/api/map/old).
//
// Contract: createPanel(ctx) -> panel; panel.health() -> {ok, failed: [{id, name, why}]}

import { h, clear } from "../shell/dom.js";
import { makePanel, failed } from "./panel.js";
import { packHint } from "../shared/packs.js";
import { renderUiSettings } from "../shell/uisettings.js";
import { updateCard } from "../shell/update.js";
import { keepPlace } from "../shell/keepplace.js";
import { scaleSettings } from "./scalepanel.js";

export function createPanel(ctx) {
  const { t, api, view, state } = ctx;
  const T = (k, v) => t(`map.settings.${k}`, v);
  const panel = makePanel({ id: "settings", title: T("title") });
  let health = null, old = null, offline = false, kept = null;

  const S = () => ({ coordFormat: "dec", buttonScale: 100, hiddenButtons: [], ...(state.get("settings").map || {}) });
  const setMap = (patch) => { state.setSetting("map", { ...S(), ...patch }); render(); };
  const shared = h("div", { class: "ui-dark-box", id: "m-set-ui" });
  const scalePart = scaleSettings(ctx), updateFoot = updateCard("foot", { keep: true });
  const healthBox = h("div");                   // drawn by itself: the check goes on while the user types elsewhere
  // a click whose work fails says so
  const guard = (fn) => async (e) => { try { await fn(e); } catch (err) { failed(ctx)(err); } };
  ctx.bus?.on("map:network", (m) => { offline = !!m.offline; render(); });      // also switched in Brez povezave and on the map

  async function checkLayers() {
    const doc = await api.get("/api/layers");
    const list = doc.layers.filter((l) => l.proxy && ["xyz", "wms", "arcgis_export"].includes(l.type));
    health = { running: true, done: 0, total: list.length, failed: [] };
    renderHealth();
    const queue = [...list];
    const one = async () => {
      for (let l = queue.shift(); l; l = queue.shift()) {
        const z = Math.max(Math.min(13, l.zoom?.maxNative || 13), l.zoom?.min || 0), n = 2 ** z;
        const x = Math.floor((14.505 + 180) / 360 * n), lat = 46.05 * Math.PI / 180;
        const y = Math.floor((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n);
        try {
          const r = await fetch(`/api/layers/tile/${l.id}/${z}/${x}/${y}`);
          if (!r.ok) health.failed.push({ id: l.id, name: l.name, why: `${r.status} ${(await r.json().catch(() => ({}))).error || ""}` });
        } catch (e) { health.failed.push({ id: l.id, name: l.name, why: e.message }); }
        health.done++;
        renderHealth();
      }
    };
    await Promise.all([one(), one(), one(), one(), one(), one()]);
    health.running = false;
    api.put("/api/store/map/layer_health", { date: new Date().toISOString(), failed: health.failed }).catch(() => {});
    renderHealth();
    return health;
  }
  function renderHealth() {
    clear(healthBox).append(
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-set-health", disabled: health?.running, onclick: guard(checkLayers) }, T("health_run")),
        health ? h("small", { class: "muted", id: "m-set-health-out" }, health.running ? T("health_running", { done: health.done, total: health.total })
          : health.failed.length ? T("health_failed", { n: health.failed.length, total: health.total }) : T("health_ok", { total: health.total })) : null));
    if (health?.failed.length) healthBox.append(h("ul", { class: "m-list" }, health.failed.map((f) => h("li", {}, h("span", { class: "grow", title: f.why }, f.name), h("small", { class: "muted" }, f.why)))));
  }

  // ---- Promet v živo (NAP): the login is typed here by the user and kept only by the app server
  let nap = null, report = null, napPack = null;
  async function loadNap() { nap = await api.get("/api/map/nap/status").catch(() => null); render(); }
  function napSection() {
    if (!nap) return h("small", { class: "muted" }, "…");
    const user = h("input", { type: "text", id: "m-nap-user", placeholder: T("nap_user"), autocomplete: "off" });
    const pass = h("input", { type: "password", id: "m-nap-pass", placeholder: T("nap_pass"), autocomplete: "new-password" });
    const src = { env: T("nap_src_env"), file: T("nap_src_file"), old_app: T("nap_src_old"), relay: T("nap_src_relay") }[nap.source] || "";
    const codes = Object.entries(nap.datasets).map(([k, d]) => h("label", {}, `${d.name}${d.note ? ` – ${d.note}` : ""}`,
      h("input", { type: "text", dataset: { code: k }, value: d.code || "", placeholder: T("nap_code") }),
      d.error ? h("small", { class: "muted" }, `⚠ ${d.error}`) : null));
    const reportText = report ? (typeof report === "string" ? report : JSON.stringify(report)).replace(/<[^>]+>/g, " ").slice(0, 3000) : "";
    return h("div", { id: "m-nap" },
      h("p", {}, nap.configured ? `✅ ${T("nap_on", { user: nap.user || "", src })}` : `❌ ${T("nap_off")}`),
      nap.source === "env" ? null : h("div", {}, user, pass, h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn primary", id: "m-nap-save", onclick: guard(async () => {
          if (!user.value.trim() || !pass.value) { view.toast(T("nap_fill")); return; }
          nap = await api.post("/api/map/nap/credentials", { user: user.value.trim(), pass: pass.value });
          user.value = pass.value = "";
          view.toast(T("nap_saved")); render();
        }) }, T("nap_save")),
        nap.source === "file" ? h("button", { type: "button", class: "m-btn danger", onclick: guard(async () => {
          nap = await api.post("/api/map/nap/credentials", { user: "", pass: "" }); render();
        }) }, T("nap_remove")) : null),
      h("small", { class: "muted" }, T("nap_privacy"))),
      napPack ||= packHint(api, Object.keys(nap.datasets).map((k) => `nap_${k}`)),           // the layers are in the pack Promet – v živo
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-nap-layers", onclick: () => {
        const on = state.get("overlays"), have = new Set(on.map((o) => o.id));
        const add = Object.entries(nap.datasets).filter(([, d]) => d.on && d.kind !== "json" && d.configured).map(([k]) => `nap_${k}`)
          .filter((id) => !have.has(id) && view.layers.cfg(id));
        state.setLayers({ overlays: [...on, ...add.map((id) => ({ id, opacity: 0.9, visible: true }))] });
        view.toast(T("nap_layers_on", { n: add.length }));
      } }, T("nap_layers"))),
      h("details", { id: "m-nap-codes" }, h("summary", {}, T("nap_codes")), ...codes, h("button", { type: "button", class: "m-btn", onclick: guard(async () => {
        const c = {};
        const typed = [...panel.el.querySelectorAll("[data-code]")];
        typed.forEach((i) => { c[i.dataset.code] = i.value.trim(); });
        nap = await api.post("/api/map/nap/codes", { codes: c });
        typed.forEach((i) => { if (i.value.trim() === c[i.dataset.code]) i.defaultValue = i.value; });     // saved
        view.toast(T("nap_codes_saved")); render();
      }) }, T("nap_codes_save"))),
      nap.datasets.porocilo ? h("details", {}, h("summary", {}, T("nap_report")),
        h("button", { type: "button", class: "m-btn", onclick: async () => {
          try { const r = await fetch("/api/map/nap/data/porocilo"); report = await r.json(); if (!r.ok) report = report.error; } catch (e) { report = e.message; }
          render();
        } }, T("nap_report_load")), reportText ? h("p", { class: "muted", id: "m-nap-report" }, reportText) : null) : null);
  }

  // ---- old versions of layers: the size limit (0 = off)
  function versionsSection() {
    if (!kept) return h("small", { class: "muted" }, "…");
    const gb = (b) => (b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`).replace(".", ",");
    const input = h("input", { type: "number", id: "m-set-versions-gb", min: 0, max: 1000, step: 0.5, value: +(kept.max_mb / 1024).toFixed(2) });
    return h("div", { id: "m-set-versions" },
      h("small", { class: "muted" }, T("versions_note")),
      h("p", { id: "m-set-versions-used" }, kept.max_mb ? T("versions_used", { used: gb(kept.bytes), max: gb(kept.max_mb * 1048576), n: Object.keys(kept.layers || {}).length }) : T("versions_off")),
      h("label", {}, T("versions_max"), input),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-set-versions-save", onclick: async () => {
        const v = Math.round(Math.max(0, Math.min(1000, +input.value || 0)) * 1024);
        try { kept = await api.put("/api/layers/versions", { max_mb: v }); input.defaultValue = input.value; view.toast(T("versions_saved")); } catch (e) { view.toast(e.message); }
        render();
      } }, T("versions_save"))));
  }

  const render = () => { if (!panel.el.hidden) keepPlace(panel.body, draw); };
  function draw() {
    const s = S(), b = panel.body;
    // what is typed and not saved yet, the cursor and the open part with the codes stay
    const fields = () => [...b.querySelectorAll("input")].filter((i) => (i.id || i.dataset.code) && ["text", "password", "number"].includes(i.type));
    const name = (i) => i.id || i.dataset.code, before = fields(), at = before.find((i) => i === document.activeElement);
    const codesOpen = b.querySelector("#m-nap-codes")?.open;
    renderUiSettings(shared, { fab: view.fab, state, t, foot: false });
    renderHealth();
    clear(b).append(
      shared,
      h("h4", {}, T("display")),
      h("label", {}, T("coords"), h("select", { id: "m-set-coords", onchange: (e) => setMap({ coordFormat: e.target.value }) },
        h("option", { value: "dec", selected: s.coordFormat === "dec" }, T("coords_dec")),
        h("option", { value: "dms", selected: s.coordFormat === "dms" }, T("coords_dms")))),
      h("small", { class: "muted" }, T("units_note")),
      h("h4", {}, t("map.scale.title")), scalePart.el,
      h("h4", {}, T("network")),
      h("label", { class: "m-row" }, h("input", { type: "checkbox", id: "m-set-offline", checked: offline, onchange: guard(async (e) => {
        try { offline = (await api.put("/api/map/network", { offline: e.target.checked })).offline; } catch (err) { e.target.checked = offline; throw err; }
        render();
        view.bus.emit("map:network", { offline });
      }) }), " ", t("map.offline.offline_switch")),
      h("h4", {}, T("live_traffic")), napSection(),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", onclick: () => view.openPanel("offline") }, T("cache"))),
      h("h4", {}, T("versions")), versionsSection(),
      h("h4", {}, T("health")), healthBox,
      h("h4", {}, T("old")),
      old ? h("p", { class: "muted", id: "m-set-old" }, old.available ? T("old_found", { drawing: old.drawing, maps: old.maps, areas: old.offline_areas }) : T("old_none")) : "",
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn primary", id: "m-set-old-import", disabled: !old?.available, onclick: guard(async () => {
        const r = await api.post("/api/map/old/import", {});
        view.toast(T("old_done", { drawing: r.drawing, maps: r.maps, areas: r.offline_areas }) + (r.maps_kept ? ` ${T("old_kept", { n: r.maps_kept })}` : ""));
        (await view.ensurePanel("draw")).reload();
        old = await api.get("/api/map/old").catch(() => null);
        render();
      }) }, T("old_import"))), updateFoot);
    const codes = b.querySelector("#m-nap-codes");
    if (codes && codesOpen) codes.open = true;
    for (const i of fields()) {
      const was = before.find((x) => name(x) === name(i));
      if (was && was.value !== was.defaultValue) i.value = was.value;
      if (!was || was !== at) continue;
      i.focus();
      if (i.type !== "number") i.setSelectionRange(was.selectionStart, was.selectionEnd);
    }
  }

  const origOpen = panel.open;
  panel.open = async (arg) => {
    origOpen(arg);
    scalePart.draw();
    render();
    view.scale?.refresh();
    [old, offline, kept] = await Promise.all([api.get("/api/map/old").catch(() => null), api.get("/api/map/network").then((r) => r.offline).catch(() => false),
      api.get("/api/layers/versions").catch(() => null)]);
    render();
    loadNap();
  };
  panel.health = checkLayers;
  return panel;
}
