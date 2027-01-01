// The colour of the bar over each tool that stands in one window with others (user 28. 12. 2026: »opcija spremembe barve med glavnih imen oken, da se vidi kje je eno orodje in
// kje se drugo zaCne«): the panes of a divided window and its tabs. Chosen in Nastavitve → Okna (uisettings.js), one tool's own colour in ⋯ of its window (windows.js).
// Kept in settings.ui.bars = {mode, own: {"<view>:<window>": number}}.
//
// Contract (pure, tests/test_windows.py):
//   MODES = ["bright", "dark", "off"]; the first is the default
//   COLOURS = {bright: [hex …], dark: [hex …]}      the same eight hues in the same order; the text on each at least 4.5 : 1 (look.js readable)
//   cleanBars(raw) -> {mode, own}
//   barColours(raw, ids, last = new Map()) -> Map(id -> {n, back, ink}), empty when off      ids: the open tools of one view that share a window. No two get the same colour while there
//        are colours left (two that were both chosen may). last: id -> the number it had, kept here: a tool changes its colour only when another one has chosen it.
//        One tool alone has a colour only when it was chosen for it

import { readable } from "./look.js";

export const MODES = ["bright", "dark", "off"];
export const COLOURS = {
  bright: ["#fbbf24", "#38bdf8", "#f472b6", "#a3e635", "#fb923c", "#c4b5fd", "#2dd4bf", "#fca5a5"],
  dark: ["#854d0e", "#075985", "#9d174d", "#3f6212", "#9a3412", "#5b21b6", "#115e59", "#991b1b"],
};
const N = COLOURS.bright.length;

export function cleanBars(raw) {
  const own = {};
  for (const [id, n] of Object.entries(raw?.own && typeof raw.own === "object" ? raw.own : {})) if (Number.isInteger(n) && n >= 0 && n < N) own[id] = n;
  return { mode: MODES.includes(raw?.mode) ? raw.mode : MODES[0], own };
}

const wish = (id) => [...id].reduce((k, c) => (k * 31 + c.charCodeAt(0)) >>> 0, 7) % N;

export function barColours(raw, ids, last = new Map()) {
  const { mode, own } = cleanBars(raw), out = new Map(), used = new Set();
  if (mode === "off") return out;
  const give = (id, n) => { used.add(n); const back = COLOURS[mode][n]; out.set(id, { n, back, ink: readable(back) }); };
  for (const id of ids) if (id in own) give(id, own[id]);
  if (ids.length < 2) return out;
  const rest = [...ids].filter((id) => !out.has(id)).sort();
  for (const id of rest) if (last.has(id) && !used.has(last.get(id))) give(id, last.get(id));
  for (const id of rest) {
    if (out.has(id)) continue;
    let n = wish(id);
    for (let i = 0; i < N && used.has(n); i++) n = (n + 1) % N;
    give(id, n);
    last.set(id, n);
  }
  return out;
}
