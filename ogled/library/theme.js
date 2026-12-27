// The active UI theme mod ("videz", 2026-12-11): only colours of the app's own CSS variables and one font size.
// The library checks a theme (library/modtypes.py), the app checks it again before it serves it
// (GET /api/workshop/theme), and this page checks it a third time here: only names on the allow-list, only "#rgb" /
// "#rrggbb" colours and a font size of 11–22 px ever reach setProperty(). A theme cannot carry CSS text, JavaScript,
// HTML or addresses, so it cannot run, load or hide anything. Off (or no theme) = every property removed = the
// default look of shell.css.
//
// Contract (pure parts tested in node, tests/test_mods_ui.py):
//   THEME_COLOURS                         the CSS variables a theme may set (without "--")
//   cleanTheme(theme) -> {vars: {"--bg": "#111827", …}, fontSize: "16px" | null} | null   (null: nothing valid)
//   applyTheme(rootStyle, theme)          rootStyle = document.documentElement.style (or any {setProperty,
//                                         removeProperty}); removes what an earlier theme set, then sets the new one
//   loadTheme(api, rootStyle)             GET /api/workshop/theme and apply it (errors: the default look)

import { readable } from "../shell/look.js";

export const THEME_COLOURS = ["bar", "bar-text", "accent", "bg", "card", "text", "muted", "line", "ok", "no", "check"];
const COLOUR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
let applied = [];

export function cleanTheme(theme) {
  if (!theme || typeof theme !== "object") return null;
  const vars = {};
  const cols = theme.colours && typeof theme.colours === "object" ? theme.colours : {};
  for (const [k, v] of Object.entries(cols)) {
    const name = String(k).replace(/^--/, "");
    if (THEME_COLOURS.includes(name) && typeof v === "string" && COLOUR.test(v)) vars[`--${name}`] = v.toLowerCase();
  }
  const fs = theme.font_size_px;
  const fontSize = typeof fs === "number" && Number.isFinite(fs) && fs >= 11 && fs <= 22 ? `${fs}px` : null;
  return Object.keys(vars).length || fontSize ? { vars, fontSize } : null;
}

export function applyTheme(style, theme) {
  for (const p of applied) style.removeProperty(p);
  applied = [];
  const c = cleanTheme(theme);
  if (!c) return null;
  for (const [k, v] of Object.entries(c.vars)) { style.setProperty(k, v); applied.push(k); }
  if (c.vars["--accent"]) { style.setProperty("--accent-fg", readable(c.vars["--accent"])); applied.push("--accent-fg"); }   // text on it
  if (c.fontSize) { style.setProperty("font-size", c.fontSize); applied.push("font-size"); }
  return c;
}

export async function loadTheme(api, style) {
  let th = null;
  try { th = (await api.get("/api/workshop/theme")).theme; } catch { th = null; }
  return applyTheme(style, th);
}
