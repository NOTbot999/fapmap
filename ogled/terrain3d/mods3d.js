// What the mods add to 🏗 Prikaz and 🕳 Podzemlje of the ⛰ 3D teren panel (user 24. 12. 2026: »mode dodaj v already there
// tools/buttons, le označi zraven njih da so mod«; before that a window of their own, 🧩 Modi v 3D). The switches stand under the
// app's own Stavbe, Mostovi, Predori, Drevesa, each with the mark 🧩 MOD:
//   a 3D look (Maketa železnice)   shown or not, its look and land colours; for the look in use also 🚂 Tiri (+ Slog tirov),
//                                  🛣 Ceste (both with the km drawn near you) and 🔍 Učinek miniature
//   the 3D objects of object mods  one switch with the number placed
//   a code mod (host.addMenuSwitch)   its switches: in Podzemlje when the mod has its section there (Jame), else in Prikaz
// The layers of the mods are in ▤ Sloji and their markers in 📍 Markerji. Nothing installed: nothing is added.
//
// Contract:
//   createMods3d({view, t}) -> {show, under, refresh, sync, addSwitch, removeSwitch, inUnder}
//       view: the Terrain3D view (state, S, set, applyLive, looks, lookState, layerDoc, bus, rails, roads, workshop)
//       show, under: the elements view.js puts into the two tabs
//   refresh()   draws them again;  sync()   the shared layers changed elsewhere: drawn again when a switch would differ
//   addSwitch({key, label, sub, ext, extName, options})   a code mod's switch (S[key]); with options [[value, text], …] a choice
//   removeSwitch(key)   the mod was switched off (modview.js)
//   inUnder(ext)   this mod has a section in Podzemlje

import { h, clear } from "../shell/dom.js";
import { check, select, slider } from "./ui.js";
import { modBadge } from "../shared/modplaces.js";
import { needsBox } from "../shared/modlink.js";

const pct = (v) => `${Math.round(v * 100)} %`;

export function createMods3d({ view, t }) {
  const M = (k, p) => t(`terrain3d.menu3d.${k}`, p);
  const show = h("div", { class: "t3-modparts", id: "t3-modparts" }), under = h("div", { class: "t3-modparts", id: "t3-modparts-under" });
  const ext = [], below = new Set();                // the switches of code mods; the mods with a section in Podzemlje
  const last = new Map();                           // layer id -> its row when it was switched off (slider, look)
  let sig = "", timer = 0;

  const S = () => view.S;
  const set = (k, v) => { view.set(k, v); render(); };
  const overlays = () => view.state.get("overlays");
  const setOverlays = (next) => view.state.setLayers({ overlays: next });
  const patch = (id, p) => setOverlays(overlays().map((x) => (x.id === id ? { ...x, ...p } : x)));
  const row = (id) => overlays().find((x) => x.id === id);
  const layerOn = (l) => { const o = row(l.id); return !!o && o.visible !== false; };
  const looks = () => (view.layerDoc?.layers || []).filter((l) => l.mod && l.type === "look3d");
  // what the switches show of the shared layers (not the sliders: a slider being dragged is never drawn again)
  const sigNow = () => JSON.stringify([view.lookLacks?.(), ...looks().map((l) => { const o = row(l.id); return o && [o.id, o.visible !== false, o.look !== false, !!o.extra]; })]);

  // a look in the shared overlays (the same list as ▤ Sloji) or not
  function setLook(l, yes) {
    const o = row(l.id), was = o || last.get(l.id);
    if (!yes && o) last.set(l.id, o);
    const rest = overlays().filter((x) => x.id !== l.id);
    setOverlays(yes ? [...rest, { id: l.id, opacity: was?.opacity ?? 0, visible: true, look: true }] : rest);
    render();
  }

  // km drawn near the camera; while nothing is drawn yet: still loading, or the data did not come (OpenStreetMap)
  const nearText = (k) => {
    const st = view[k]?.stats || {};
    return st.km > 0 ? M("near_km", { km: Math.round(st.km) }) : st.loading > 0 ? M("near_loading") : st.failed > 0 ? M("near_failed") : M("near_none");
  };
  const box = (label, sub, value, onChange, near = null) => check({ value, onChange, label: h("span", { class: "t3-swlab" }, ...label, " ", modBadge(), h("small", {}, sub, near && value ? [" ", h("i", { dataset: { near } }, nearText(near))] : "")) });
  const sub = (...parts) => h("div", { class: "t3-modsub" }, ...parts);

  // a 3D look (Maketa železnice); for the look in use also tracks, roads, miniature: they use its pictures
  function lookParts(l) {
    const s = S(), o = row(l.id), on = layerOn(l), parts = [];
    const lacks = view.lookLacks?.() || [], active = view.lookState?.id ? view.lookState.id === l.id : view.looks?.list?.[0]?.id === l.look;
    // the pack's own names (look3d.ui, e.g. Neon); the maketa's note only under its own name
    const btn = l.double?.button || M("maketa");
    parts.push(box(["🏞 ", l.name], btn === M("maketa") ? M("maketa_sub") : "", on, (v) => setLook(l, v)));
    if (on) {
      parts.push(sub(
        check({ label: btn, value: o.look !== false, onChange: (v) => { patch(l.id, { look: v }); render(); } }),
        l.double?.extra && o.look !== false ? check({ label: ["✨ ", l.double.extra], value: !!o.extra, onChange: (v) => { patch(l.id, { extra: v }); render(); } }) : "",
        slider({ label: l.double?.slider || M("land"), min: 0, max: 1, step: 0.05, value: o.opacity ?? 0, fmt: pct, onInput: (v) => patch(l.id, { opacity: v }) }),
        active && lacks.length ? h("div", { class: "note t3-lacks" }, M(`look_lacks_${lacks.join("_")}`), " ",
          h("button", { type: "button", class: "t3-lacks-on", onclick: () => { for (const k of lacks) view.set(k, true); render(); } }, M("look_lacks_on"))) : "",
        l.double?.needs?.length ? needsBox(l.double.needs, h, view.bus) : ""));
    }
    if (active) {
      const styles = view.looks?.trackStyles?.() || [];
      parts.push(box(["🚂 ", M("rails")], M("rails_sub"), !!s.rails, (v) => set("rails", v), "rails"));
      if (s.rails && styles.length > 1) parts.push(sub(select({ label: M("track_style"), options: styles.map((x) => [x.id, x.name]), value: s.trackStyle, onChange: (v) => set("trackStyle", v) })));
      parts.push(box(["🛣 ", M("roads")], M("roads_sub"), !!s.roads, (v) => set("roads", v), "roads"));
      if (view.looks?.miniature?.()) parts.push(box(["🔍 ", M("miniature")], M("miniature_sub"), s.miniature !== false, (v) => set("miniature", v)));
    }
    return parts;
  }

  // the 3D objects of installed object mods (buildings, trees, bridges …): one switch when there are any
  function objectParts() {
    const st = view.workshop?.stats;
    return st?.items ? [box(["🏗 ", M("workshop")], M("objects_n", { n: st.items, p: st.placements || 0 }), !!S().workshop, (v) => set("workshop", v))] : [];
  }

  // code mods (extensions, e.g. Jame): their switches
  const switches = (inUnderTab) => ext.filter((x) => below.has(x.ext) === inUnderTab).map((x) => (x.options
    ? sub(select({ label: x.label, options: x.options, value: S()[x.key], onChange: (v) => set(x.key, v) }))
    : box([x.label].flat(), x.sub, !!S()[x.key], (v) => set(x.key, v))));

  function tick() {
    if (!show.isConnected) { clearInterval(timer); timer = 0; return; }
    if (show.offsetParent) for (const el of show.querySelectorAll("[data-near]")) el.textContent = nearText(el.dataset.near);
  }

  function render() {
    sig = sigNow();
    clear(show).append(...looks().flatMap(lookParts), ...objectParts(), ...switches(false));
    clear(under).append(...switches(true));
    if (!timer && show.querySelector("[data-near]")) timer = setInterval(tick, 1500);
  }

  return {
    show, under, refresh: render,
    sync() { if (sigNow() !== sig) render(); },          // ▤ Sloji changed something
    inUnder(id) { below.add(id); render(); },
    addSwitch({ key, label, sub: note = "", ext: id = "", extName = "", options = null }) {
      if (!ext.some((x) => x.key === key)) ext.push({ key, label, sub: note, ext: id, extName, options });
      render();
    },
    removeSwitch(key) { const i = ext.findIndex((x) => x.key === key); if (i >= 0) { ext.splice(i, 1); render(); } },
  };
}
