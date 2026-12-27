// The views in the top bar. A view whose module is null shows a "v pripravi" placeholder.
// Each view module must export mount(element, {bus, state, api}) and may export unmount(), show()/hide() (a hidden 3D
// view stops drawing) and, for a view of a mod, unsaved() -> text (what a switch-off would lose; asked before). Jame and Graditelj jam come from the mod Jame (order 30, 40). Extensions (code mods, docs/EXTENSIONS.md) add views at the start:
// addViews([{id, module, label, order}]) – VIEWS and VIEW_IDS are updated in place, sorted by "order"; removeViews(ext id)
// takes a mod's views out again when it is switched off (shell.js), so the bar of views and Nastavitve → Pogledi
// (user 2026-12-19) show only what is there.

export const VIEWS = [
  { id: "map", phase: 5, order: 10, module: "../map/view.js" },
  { id: "3d", phase: 3, order: 20, module: "../terrain3d/view.js" },
  { id: "library", phase: 8, order: 80, module: "../library/view.js" },
  { id: "info", phase: 1, order: 99, module: "./info.js" },
];

export const VIEW_IDS = VIEWS.map((v) => v.id);

export function addViews(list) {
  for (const v of list || []) {
    if (!v || !v.id || VIEW_IDS.includes(v.id)) continue;
    VIEWS.push({ ...v, order: Number.isFinite(v.order) ? v.order : 50 });
  }
  VIEWS.sort((a, b) => a.order - b.order);
  VIEW_IDS.splice(0, VIEW_IDS.length, ...VIEWS.map((v) => v.id));
}

export function removeViews(ext) {
  const gone = VIEWS.filter((v) => v.ext && v.ext === ext);
  for (const v of gone) VIEWS.splice(VIEWS.indexOf(v), 1);
  VIEW_IDS.splice(0, VIEW_IDS.length, ...VIEWS.map((v) => v.id));
  return gone;
}
