// The map as one mod with code gets it (web/shared/modscope.js): the same objects, but what the mod puts on them is
// written down in its scope and goes when the mod is switched off: listeners, layers, controls, panes, popups, panels,
// folds, buttons, drawing tools, timers.
// What a mod drew can also be hidden without the mod knowing (📋 Vklopljeno, shell/legend.js): its layers wait beside the map, new
// ones too (trains that move, a result that comes later), until the person uses the mod again: its button, its panel, its tool.
// Several windows of mods can be open at once, so a click on the map reaches only the mod whose turn it is (view.js setTool, turnOf); without a tool that waits all hear it, as ever.
// Contract: mapForMod(ctx, ext, scope) -> the API of the host "map" for this mod (view.js _modCtx -> attachHooks)
//   scope.drawing = {on() -> has it something on the map, hide(), show()}

import { scopedBase, proxied, calls, registering } from "../shared/modscope.js";
import { playerFor } from "../shared/modparts.js";
import { stepsFor } from "../shared/modhistory.js";

export function mapForMod(ctx, ext, S) {
  const { map, view, L } = ctx;
  const layers = new WeakSet(), popups = new WeakSet();
  const renderers = new Set(Object.keys(map._paneRenderers || {}));
  // the last to go: panes (a layer in them needs them), and the canvases Leaflet made for a pane of the mod
  const panes = [];
  S.own(() => {
    for (const name of panes) {
      const r = map._paneRenderers?.[name];
      if (r && !renderers.has(name)) { r.remove(); delete map._paneRenderers[name]; }
      map._panes[name]?.remove();
      delete map._panes[name];
      delete map._paneRenderers?.[name];
    }
  });
  S.own(() => { const mine = []; map.eachLayer((l) => { if (layers.has(l)) mine.push(l); }); for (const l of mine) if (map.hasLayer(l)) map.removeLayer(l); });
  const top = new Set(), held = new Set();                   // its layers on the map, and those that wait while it is hidden
  let hid = false;
  const tidy = () => { for (const l of top) if (!map.hasLayer(l)) top.delete(l); };
  const veil = () => { for (const name of panes) { const p = map.getPane(name); if (p) p.style.visibility = hid ? "hidden" : ""; } };
  const hold = (l) => { held.add(l); l._mapToAdd = m; };     // so that its own remove() finds it here (Leaflet: this._map || this._mapToAdd)
  const put = (l) => { layers.add(l); if (hid) { hold(l); return; } if (top.size > 400) tidy(); map.addLayer(l); top.add(l); };
  // an empty group or point layer is nothing to see; a popup closes by itself
  const seen = (l) => !(L.Popup && l instanceof L.Popup) && (typeof l.eachLayer === "function" ? some(l) : typeof l.list === "function" ? l.list().length > 0 : true);
  const some = (g) => { let yes = false; g.eachLayer((c) => { if (!yes && seen(c)) yes = true; }); return yes; };
  const drawing = S.drawing = {
    on() { tidy(); return !hid && [...top].some(seen); },
    hide() { if (hid) return; tidy(); hid = true; for (const l of [...top]) { top.delete(l); map.removeLayer(l); hold(l); } veil(); },
    show() { if (!hid) return; hid = false; const back = [...held]; held.clear(); for (const l of back) { map.addLayer(l); top.add(l); } veil(); },
  };
  S.own(() => { held.clear(); top.clear(); });
  const using = (fn) => (typeof fn === "function" ? (...a) => { drawing.show(); return fn(...a); } : fn);
  const used = (p) => p?.el?.addEventListener?.("click", () => { drawing.show(); view.raiseTool?.(ext.id); }, { capture: true, signal: S.signal });      // a click in its open panel

  const pop = map._popup;
  S.own(() => { if (map._popup && map._popup !== pop && popups.has(map._popup)) map.closePopup(); });

  const CLICK = /^(pre|dbl)?click$|^contextmenu$/, gates = new WeakMap();
  const gate = (fn) => {
    if (typeof fn !== "function") return fn;
    if (!gates.has(fn)) gates.set(fn, function (...a) { const who = view.turnOf?.(a[0]) ?? null; return who === null || who === ext.id ? fn.apply(this, a) : undefined; });
    return gates.get(fn);
  };
  const turn = (a) => (typeof a[0] === "string" && a[0].split(/\s+/).every((x) => CLICK.test(x)) ? [a[0], gate(a[1]), ...a.slice(2)] : a);
  const ev = calls(S, (...a) => {
    map.on(...a);
    if (L.Control && a[0] === "unload" && a[2] instanceof L.Control) S.own(() => a[2].remove());      // control.addTo(map)
  }, (...a) => map.off(...a));
  const m = proxied(map, S, {
    on: (...a) => { ev.on(...turn(a)); return m; },
    addEventListener: (...a) => { ev.on(...turn(a)); return m; },
    once: (...b) => { const a = turn(b); if (S.live) { map.once(...a); S.own(() => map.off(...a)); } return m; },
    off: (...a) => { ev.off(...turn(a)); return m; },
    addLayer: (l) => { if (S.live) put(l); return m; },
    removeLayer: (l) => { if (!held.delete(l)) { top.delete(l); map.removeLayer(l); } return m; },
    hasLayer: (l) => held.has(l) || map.hasLayer(l),
    createPane: (name, box) => { if (!map.getPane(name)) panes.push(name); const p = map.createPane(name, box); if (hid) veil(); return p; },
    openPopup: (p, ...a) => { if (p && typeof p === "object") popups.add(p); map.openPopup(p, ...a); return m; },
  });

  const base = scopedBase(ctx, S);
  const panels = proxied(view.panels, S, {
    set: (name, p) => {
      if (!S.live) return panels;
      view.panels.set(name, p);
      if (p && typeof p === "object") p.ofMod = ext.id;
      used(p);
      S.own(() => {
        if (p.isOpen?.()) p.close?.();
        p.el?.remove();
        if (view.panels.get(name) === p) view.panels.delete(name);
      });
      return panels;
    },
  });
  const fab = proxied(view.fab, S, { add: (b) => { const el = view.fab.add({ ...b, onClick: using(b.onClick), mod: b.mod || ext.id, in: b.in || ext.place?.map }); S.own(() => view.fab.remove(b.id)); return el; } });
  let tool = false;                                          // the mod waits for a click on the map
  S.own(() => { if (tool) view.setTool(false, ext.id); });
  const v = proxied(view, S, {
    map: m, panels, fab, bus: base.bus, state: base.state, api: base.api, every: base.every, toast: base.toast,
    setTool: (on) => { tool = !!on; if (on) drawing.show(); return view.setTool(on, ext.id); },
    myTurn: () => [null, ext.id].includes(view.clickFor?.() ?? null),      // Esc is for the one whose turn it is (modkit.js pick)
    closeOthers: (p) => { if (p && typeof p === "object") p.ofMod = ext.id; return view.closeOthers(p); },
    addShapeTool: (x) => { const y = { ...x, run: using(x.run) }; view.addShapeTool(y); S.own(() => view.removeShapeTool(y)); },
  });
  return { ...ctx, ...base, map: m, view: v, player: playerFor(ext.id, S), steps: stepsFor(ext.id, ext.name || ext.id, S, ctx.steps),
    popup: (...a) => { const p = ctx.popup(...a); popups.add(p); return p; },
    addPanelTool: (x) => { const was = view.docks.has(x.id); if (x.panel) x.panel.ofMod = ext.id; used(x.panel); const ok = view.docks.add({ ...x, open: using(x.open), mod: ext.id }); if (!was) S.own(() => view.docks.remove(x.id)); return ok; } };
}
