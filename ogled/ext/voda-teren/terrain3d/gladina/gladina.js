// The tool »Gladina« in Slovenija 3D (mod gladina, docs/PLAN_MODI.md 1): a water surface at a chosen height above sea
// level over the whole terrain around the camera. The 🌊 rail button opens the panel: the level (slider, typed
// number, the sea presets, "Pri kameri"), ⏫ Dvigaj (the water rises by itself), show / waves switches, and a line
// about the ground under the camera (dry or how deep under water). Closing the panel keeps the water as it is while
// "Pokaži vodo" is on; switching that off (or the mod off in 🧩 Modi) removes it. Nothing is written into the terrain.
// Together with other mods (user 2026-12-19): while the water is shown, view.waterLevel is its level (null otherwise;
// 💧 Kaplja stops its drops there, docs/EXTENSIONS.md) and the terrain writes depth also when it is see-through
// (⛰ Prosojnost terena: before, the water under the ground showed through every hill). Under the water the view gets a
// blue tint. Only one tool panel of the mods is open at a time (window event "fapmap:tool-panel" with the panel's id).
// Gladina 1.1.0 (user's idea 20. 12.): another mod may ask for the water with the window event "fapmap:gladina"
// {level, rise}: the water is shown at that level and, with rise, starts rising (💧 Kaplja 1.1.0: a drop reached the sea).
//
// 1.5.0 of »Teren in voda«: under it lakes with a level of their own, from a click in a valley (jezera.js): also behind a wall or a road's bank.
// The lakes are the user's work: 🗑 and ↺ ask before they take them away, and two windows of the app never delete each other's (store.js kept).
//
// Contract: const G = createGladina(host); G.open(); G.close(); G.toggle()
//   test mode (host.test): globalThis.__gladina = G with G.state() -> {level, show, waves, rising, speed, info}
//   and G.setLevel(m), G.show(on), G.startRise(speed), G.stopRise()
//   joinWater(was, mine, stored) -> what to store: the choices and the lakes changed here since `was`, the rest as it is stored now

import { h, clear } from "/shell/dom.js";
import * as L from "./level.js";
import { createWater } from "./water.js";
import { createStore } from "../store.js";
import { createLakes, joinLakes, lakesOf } from "./jezera.js";

const PREF = "fapmap.gladina.prefs";
const FIRST = { level: 10, show: false, waves: true, speed: 10, lakes: [] };      // the choices of a new user
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF) || "{}") || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch { /* private mode */ } };
const num = (v) => (Number.isFinite(v) ? (Math.round(v * 10) / 10).toString().replace(".", ",") : "–");

export function joinWater(was, mine, stored) {
  const out = { ...stored, ...mine };
  for (const k of ["level", "show", "waves", "speed"]) if (was && mine[k] === was[k] && stored?.[k] !== undefined) out[k] = stored[k];
  return { ...out, lakes: joinLakes(was?.lakes, mine.lakes, stored?.lakes) };
}

export function createGladina(host) {
  const { view } = host;
  const T = (k, v) => host.t(`gladina.${k}`, v);
  const S = createStore({ api: host.api, sandbox: !!host.test, signal: host.signal }), K = S.kept("gladina", { old: PREF, join: joinWater });   // the user folder (store.js)
  const p0 = loadPrefs();
  const st = {
    level: L.clampLevel(p0.level ?? FIRST.level), show: p0.show === true, waves: p0.waves !== false,
    speed: L.SPEEDS.includes(p0.speed) ? p0.speed : FIRST.speed, rising: false, read: false, unread: false, saved: true,
  };
  let water = null, root = null, els = {}, infoTick = 0, lastInfo = "", riseAt = null, depthOn = false;
  const tint = h("div", { class: "gl-under", hidden: true });
  view.el.append(tint);
  // another mod's tool panel opened: this one closes (they all sit at the same place)
  window.addEventListener("fapmap:tool-panel", (e) => { if (e.detail !== "gladina") close(); }, { signal: host.signal });

  // what the other mods see: the level while the water is shown; the terrain hides the water under it
  function share() {
    view.waterLevel = st.show ? st.level : null;
    const on = st.show || lakes.count > 0;
    if (on !== depthOn) { depthOn = on; view.terrain?.setDepthAlways?.(depthOn); }
    view.eng.markDirty();
  }

  if (!document.querySelector("link[data-gladina]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/voda-teren/terrain3d/gladina/gladina.css", dataset: { gladina: "1" } }));
  }

  const lakes = createLakes({ view, host, T, waves: () => st.waves, onChange: () => { share(); keep(); steps?.note?.(); } });
  let last = null;                       // switched off: what there was (a save may still wait, and the lakes are gone from the view then, not from the user)
  const choices = () => last || { level: st.level, show: st.show, waves: st.waves, speed: st.speed, lakes: lakes.list() };
  const keep = () => { K.saveSoon(choices, 400, told); if (host.test) savePrefs(choices()); };
  function told(ok) { st.saved = ok; paintKept(); }
  function paintKept() { if (els.kept) { els.kept.textContent = st.unread ? T("unread") : st.saved ? "" : T("not_saved"); els.kept.hidden = !els.kept.textContent; } }

  function ensureWater() {
    if (water) return water;
    water = createWater(view.eng);
    water.setLevel(st.level);
    water.waves(st.waves);
    return water;
  }
  view.eng.onTick((dt) => {
      let changed = false;
      if (st.rising) {
        const now = performance.now(), wall = (now - (riseAt ?? now)) / 1000;   // real time: a slow frame rate
        riseAt = now;                                                           // does not slow the water down
        const next = L.rise(st.level, st.speed, wall);
        if (next !== st.level) { setLevel(next, false); changed = true; }
        if (next >= L.MAX) stopRise();
      }
      if (water && water.tick(dt)) changed = true;
      if (lakes.tick(dt, !!root)) changed = true;
      const cam = view.eng.frame.toEN(view.eng.camera.position), under = (st.show && cam.z < st.level) || (lakes.count > 0 && lakes.under(cam.E, cam.N, cam.z));
      if (tint.hidden === under) { tint.hidden = !under; }
      if (root && (infoTick += dt) > 0.25) { infoTick = 0; showInfo(); }
      return changed;
  });

  function info() {
    const cam = view.eng.frame.toEN(view.eng.camera.position);
    return L.describe(st.level, view.heightAt(cam.E, cam.N), cam.z);
  }

  function showInfo() {
    if (!els.info) return;
    const d = info();
    const lines = [];
    if (d.ground === null) lines.push(T("no_ground"));
    else {
      lines.push(T("cam_ground", { z: num(d.ground) }));
      lines.push(d.flooded ? T("cam_flooded", { d: num(d.depth) }) : T("cam_dry", { d: num(-d.depth) }));
    }
    if (st.show && d.under) lines.push(T("cam_under"));
    const text = lines.join(" ");
    if (text === lastInfo) return;
    lastInfo = text;
    els.info.textContent = text;
    els.info.classList.toggle("gl-wet", d.flooded);
  }

  function setLevel(m, save = true) {
    st.level = L.clampLevel(m);
    if (water) water.setLevel(st.level);
    share();
    if (els.slider) els.slider.value = String(L.levelToSlider(st.level));
    if (els.input && document.activeElement !== els.input) els.input.value = num(st.level);
    if (save) keep();
    showInfo();
  }

  function show(on) {
    st.show = !!on;
    ensureWater().visible(st.show);
    share();
    if (els.show) els.show.checked = st.show;
    if (!st.show) stopRise();
    keep();
    showInfo();
  }

  // ↶ ↷ 🗑 ↺ (the app's row, web/shared/steps.js; an older app has none)
  function setChoices(x) {
    stopRise();
    st.speed = x.speed; st.waves = x.waves;
    water?.waves(st.waves);
    if (els.waves) els.waves.checked = st.waves;
    setLevel(x.level, false);
    lakes.set(x.lakes || []);
    show(x.show);                                    // saves too
    paintRise();
  }
  // the water is a choice as well (Pokaži vodo), so ↶ brings it back after 🗑; the lakes are the user's work: they go only after a question, »ne« leaves everything
  function clearWater() {
    if (lakes.count && !confirm(T("clear_ask", { n: lakes.count }))) return false;
    lakes.set([]); show(false);
  }
  const steps = host.steps?.({ get: choices, set: setChoices, first: FIRST, clear: clearWater, isClear: () => !st.show && !lakes.count });

  function startRise(speed) {
    if (speed) st.speed = speed;
    if (!st.show) show(true);
    st.rising = true;
    riseAt = null;
    paintRise();
    view.eng.markDirty();
  }

  function stopRise() {
    if (!st.rising) return;
    st.rising = false;
    keep();
    paintRise();
  }

  function paintRise() {
    if (!els.rise) return;
    els.rise.textContent = st.rising ? T("stop") : T("rise");
    els.rise.classList.toggle("on", st.rising);
    for (const [s, b] of els.speeds || []) b.classList.toggle("on", s === st.speed);
  }

  function build(embedded = false) {
    const btn = (text, onclick, title = null, cls = "gl-btn") => h("button", { class: cls, type: "button", onclick, title }, text);
    els.slider = h("input", {
      class: "gl-slider", type: "range", min: "0", max: "1", step: "0.0005", value: String(L.levelToSlider(st.level)),
      oninput: () => { stopRise(); show(true); setLevel(L.sliderToLevel(Number(els.slider.value))); },
    });
    els.input = h("input", {
      class: "gl-num", type: "text", inputmode: "decimal", value: num(st.level),
      onchange: () => { const v = L.parseLevel(els.input.value); if (v !== null) { stopRise(); show(true); setLevel(v); } },
      onkeydown: (e) => { if (e.key === "Enter") els.input.blur(); e.stopPropagation(); },
      onkeyup: (e) => e.stopPropagation(),
    });
    els.show = h("input", { type: "checkbox", onchange: () => show(els.show.checked) });
    els.show.checked = st.show;
    els.waves = h("input", { type: "checkbox", onchange: () => { st.waves = els.waves.checked; ensureWater().waves(st.waves); keep(); } });
    els.waves.checked = st.waves;
    els.rise = btn(T("rise"), () => (st.rising ? stopRise() : startRise()), null, "gl-btn gl-main");
    els.speeds = L.SPEEDS.map((s) => [s, btn(T("per_s", { v: s }), () => { st.speed = s; keep(); paintRise(); })]);
    els.info = h("div", { class: "gl-info" });
    els.kept = h("div", { class: "gl-info", hidden: true });
    root = h("div", { class: embedded ? "gl-panel gl-embed" : "gl-panel" },
      embedded ? null : h("div", { class: "gl-head" }, h("b", {}, T("title")), btn("✕", () => close(), T("close"), "gl-btn gl-x")),
      h("label", { class: "gl-lab" }, T("level")),
      h("div", { class: "gl-row" }, els.input, h("span", { class: "gl-unit" }, T("unit"))),
      els.slider,
      h("div", { class: "gl-row" }, h("span", { class: "gl-small" }, T("presets")),
        ...L.PRESETS.map((p) => btn(T(p.id), () => { stopRise(); show(true); setLevel(p.level); })),
        btn(T("here"), () => {
          const d = info();
          if (d.ground !== null) { stopRise(); show(true); setLevel(d.ground); } else host.toast(T("no_ground"));
        }, T("here_title"))),
      h("div", { class: "gl-row" }, els.rise, h("span", { class: "gl-small" }, T("speed")), ...els.speeds.map(([, b]) => b)),
      h("div", { class: "gl-row" },
        h("label", { class: "gl-check" }, els.show, T("show")),
        h("label", { class: "gl-check" }, els.waves, T("waves"))),
      els.info,
      h("div", { class: "gl-title" }, T("lakes")), els.kept, lakes.build(),
      h("p", { class: "gl-help" }, T("help")));
    paintRise(); paintKept();
    if (st.read) steps?.into(root);                  // ↶ begins with what was saved: before that the list of lakes is empty
    return root;
  }

  // »Teren in voda«: the tab »🌊 Gladina« of the one panel (globalThis.fapmap3dTools) mounts it into the panel
  const tools = (globalThis.fapmap3dTools ||= { tools: new Map() }).tools;
  tools.set("gladina", { label: T("tab"), mount: (el) => open(el), unmount: () => close() });
  function open(into = null) {
    if (root) close();
    if (into) { into.append(build(true)); ensureWater().visible(st.show); lastInfo = ''; showInfo(); return; }
    window.dispatchEvent(new CustomEvent("fapmap:tool-panel", { detail: "gladina" }));
    ensureWater().visible(st.show);
    view.el.append(build());
    lastInfo = "";
    showInfo();
  }

  function close() {
    if (!root) return;
    root.remove();
    lakes.unbuild();
    root = null;
    els = {};
  }
  // the mod is switched off: the water goes, the kept choice (shown or not) stays
  host.own?.(() => {
    last = choices();
    S.flush();
    close(); tools.delete("gladina");
    lakes.dispose();
    tint.remove();
    water?.dispose(); water = null;
    view.waterLevel = null;
    if (depthOn) { depthOn = false; view.terrain?.setDepthAlways?.(false); }
  });

  const G = {
    open, close, toggle: () => (root ? close() : open()),
    lakes, state: () => ({ ...st, info: info() }), setLevel: (m) => { show(true); setLevel(m); }, show, startRise, stopRise,
  };
  if (st.show) { ensureWater().visible(true); share(); }  // the water stays from the last time
  // the user folder: the water of the last start (Gladina 1.1's localStorage copy taken over once). While it does not answer nothing is saved and it is asked
  // again; what was changed or made here before it came stays, on top of what was saved
  const start = choices();
  K.took(start);
  K.load(() => { st.unread = true; paintKept(); }).then((p) => {
    if (host.signal?.aborted) return;
    const old = S.old(PREF), saved = p || old, again = !!old || !st.saved;         // again: something is not saved yet
    st.read = true; st.unread = false; st.saved = true; paintKept();
    if (saved && typeof saved === "object") {
      const had = lakesOf(saved.lakes), x = joinWater(start, choices(), { ...saved, lakes: had });
      st.waves = x.waves !== false; if (L.SPEEDS.includes(x.speed)) st.speed = x.speed;
      if (Number.isFinite(x.level)) setLevel(L.clampLevel(x.level), false);
      if (water) water.waves(st.waves);
      if (els.waves) els.waves.checked = st.waves;
      lakes.set(x.lakes);
      if (p) K.took({ ...start, ...p, lakes: lakes.list().filter((l) => had.some((o) => o.E === l.E && o.N === l.N)) });
      if (x.show === true || st.show) show(x.show === true); else share();
      paintRise();
    }
    if (root) steps?.into(root);
    if (again) K.save(choices).then((ok) => { if (ok) S.forget(PREF); told(ok); });
  }).catch((err) => console.error("voda-teren: the saved water was not read", err));
  window.addEventListener("fapmap:gladina", (e) => {
    const d = e.detail || {};
    if (Number.isFinite(d.level)) { stopRise(); show(true); setLevel(d.level); }
    if (d.rise) startRise();
  }, { signal: host.signal });
  return G;
}
