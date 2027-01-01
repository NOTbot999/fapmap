// The 3D view as one mod with code gets it (web/shared/modscope.js): the same objects, but what the mod puts on them is
// written down in its scope and goes when the mod is switched off: per-frame work, objects of the scene (with their memory
// on the graphics card), labels, buttons, folds, sections, menu switches, setting functions, actions, canvas listeners.
// The sun is borrowed: when the mod moves it, the view keeps the sun of before and puts it back at the end.
// Contract: viewForMod(api, ext, scope) -> the API of the host "terrain3d" for this mod (view.js _hostApi -> attachHooks)
// The camera and the canvas are given as they are (three's controls compare them): camera.add(…) is undone by the mod.

import { scopedBase, proxied, registering } from "../shared/modscope.js";
import { disposeObject } from "./dispose.js";
import { modBadge } from "../shared/modplaces.js";
import { playerFor } from "../shared/modparts.js";
import { stepsFor } from "../shared/modhistory.js";

export function viewForMod(api, ext, S) {
  const { view, engine: eng } = api;
  const base = scopedBase(api, S);
  S.own(() => view._sunBack?.(ext.id));                      // the sun it moved (view.js _sunLend); written first = done last, after the mod's own end
  const lend = (yes) => { if (yes && S.live) view._sunLend?.(ext.id); };
  const sun = {
    act: (name, arg) => { lend(name === "sunnow" || name === "sunat"); return view._act(name, arg); },
    set: (k, v) => { lend(k === "sun" || String(k).startsWith("sunPlay")); return view.set(k, v); },
    at: (ms) => { lend(Number.isFinite(ms)); return view._sunAt(ms); },
  };
  const tree = (node) => {
    const mine = new Set();                                  // only what is in the scene now
    S.own(() => { for (const o of mine) { node.remove(o); disposeObject(o); } mine.clear(); eng.markDirty(); });
    const p = proxied(node, S, {
      add: (...objs) => { for (const o of objs) { if (S.live) { mine.add(o); node.add(o); } else disposeObject(o); } return p; },
      remove: (...objs) => { for (const o of objs) mine.delete(o); node.remove(...objs); return p; },
    });
    return p;
  };
  const e = proxied(eng, S, { world: tree(eng.world), scene: tree(eng.scene),
    onTick: registering(S, (fn) => eng.onTick(fn)), onDraw: registering(S, (fn) => eng.onDraw(fn)) });

  const groups = new Set();
  S.own(() => { for (const id of groups) view.labels.removeGroup(id); });
  const labels = proxied(view.labels, S, {
    setGroup: (id, ...a) => { if (S.live) { groups.add(id); view.labels.setGroup(id, ...a); } },
    removeGroup: (id) => { groups.delete(id); view.labels.removeGroup(id); },
  });
  const button = (b) => { const el = view.fab.add({ ...b, mod: b.mod || ext.id, tab: b.tab || ext.place?.["3d"] }); S.own(() => view.fab.remove(b.id)); return el; };
  const tool = (x) => { const was = view.docks.isDocked(x.id), el = view.docks.add({ ...x, mod: ext.id }); if (!was) S.own(() => view.docks.remove(x.id)); return el; };
  const v = proxied(view, S, { eng: e, labels, bus: base.bus, state: base.state, api: base.api, toast: base.toast, set: sun.set, _act: sun.act, _sunAt: sun.at,
    fab: proxied(view.fab, S, { add: button }), docks: proxied(view.docks, S, { add: tool }) });
  const { ext: reg } = view;
  const listed = (map, key, fn) => { if (!map.has(key)) map.set(key, []); map.get(key).push(fn); S.own(() => map.set(key, map.get(key).filter((x) => x !== fn))); };
  return { ...api, ...base, view: v, engine: e, act: sun.act, set: sun.set, player: playerFor(ext.id, S), steps: stepsFor(ext.id, ext.name || ext.id, S, api.steps),
    defaults: (obj, migrate) => {
      api.defaults(obj, migrate);
      // switched on again in the same page: as the person left it
      S.own(() => { for (const k of Object.keys(obj)) { view.saved[k] = view.S[k]; reg.keys = reg.keys.filter((x) => x !== k); } });
    },
    onApply: (key, fn) => listed(reg.apply, key, fn),
    onAct: (name, fn) => { reg.acts.set(name, fn); S.own(() => { if (reg.acts.get(name) === fn) reg.acts.delete(name); }); },
    onLoaded: (fn) => { S.own(() => { reg.loaded = reg.loaded.filter((x) => x !== fn); }); api.onLoaded(fn); },
    onPickKey: (fn) => { api.onPickKey(fn); S.own(() => { if (reg.pickKey === fn) reg.pickKey = null; }); },
    addRailButton: button,
    addPanelTool: tool,
    addPanelSection: (opts) => {
      view.mods3d.inUnder(ext.id);
      const el = api.addPanelSection({ ...opts, title: [opts.title, " ", modBadge()] });
      S.own(() => view.panel.removeSection(el));
      return el;
    },
    addMenuSwitch: (opts) => { view.mods3d.addSwitch({ ...opts, ext: ext.id, extName: ext.name }); S.own(() => view.mods3d.removeSwitch(opts.key)); },
  };
}
