// Pure helpers for the collapsible sections and the tabs of the ⛰ 3D teren panel and the 🏗 Prikaz tab (no DOM, run
// in node by tests/test_panelfold.py). Which sections are open is kept in the view's settings as
// S.sections = {id: true/false}, the open tab as S.sections.tab; a section the user never touched uses its default.
//   sectionOpen(saved, id) -> bool        saved = S.sections (may be missing)
//   tabOf(saved) -> one of PANEL_TABS     the saved tab, else "terrain" (Teren)
//   caveMatches(name, query) -> bool      case- and accent-blind (č = c), every word of the query must occur
//   filterCaves(list, query) -> list      the caves whose name matches (all when the query is empty)
//   CAVE_SEARCH_MIN                       the search field over the cave list shows from this many caves on

export const PANEL_TABS = ["terrain", "env", "show", "under"];      // Teren, Okolje, Prikaz, Podzemlje (with a mod)
export const PANEL_SECTIONS = ["colours_more", "under"];             // the folds left in the panel (2026-12-19)
export const DEFAULT_OPEN = new Set(["under", "sunmore", "caves"]);           // sunmore: speed and date under "▶ Sonce v živo"
export const CAVE_SEARCH_MIN = 9;

export function sectionOpen(saved, id) {
  const v = saved && typeof saved === "object" ? saved[id] : undefined;
  return typeof v === "boolean" ? v : DEFAULT_OPEN.has(id);
}

export function tabOf(saved) {
  const v = saved && typeof saved === "object" ? saved.tab : undefined;
  return PANEL_TABS.includes(v) ? v : "terrain";
}

const plain = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function caveMatches(name, query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const n = plain(name);
  return words.every((w) => n.includes(w));
}

export const filterCaves = (list, query) => (list || []).filter((c) => caveMatches(c.name, query));
