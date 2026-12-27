// Videz of the whole app (user direction 2026-12-11, POPRAVKI "Manjkajo nastavitve in enoten dizajn"): see-through
// (prosojnost) and background blur (zameglitev) chosen separately for the buttons and for the tools, menus and
// panels, and a neon underglow under both in a few basic colours. Kept in the shared settings (settings.ui.look) and
// applied as CSS variables on <html>, so every view's CSS reads the same values (shell.css, map.css, terrain3d.css).
//
// Contract (pure parts tested in node, tests/test_look.py):
//   GLOWS                      {off: null, green: "#22c55e", …}  the underglow colours, in the order of the settings
//   LOOK_DEFAULTS              {btnOpacity: 92, btnBlur: 6, panelOpacity: 96, panelBlur: 8, glow: "off", fill: "off", ink: "dark"}
//   cleanLook(raw) -> a full look: opacities 30–100 (%), blurs 0–20 (px), glow and fill one of GLOWS (else the default)
//   (fill = "Neon ozadje": the colour of the buttons and the view pill; lookVars adds --look-btn-rgb, --look-btn-hover-rgb,
//    --look-btn-fg, --look-pill-bg, --look-pill-fg, --look-on-ring, and the colour of what is ON – a lit button, the
//    chosen view, switches and sliders – --look-active / --look-active-fg: the neon colour itself, so a red look has
//    red lit buttons and sliders, not the default green (user 2026-12-19, screenshot))
//   ink = "Črke na gumbih" (user 2026-12-24): "dark" = dark text on the colour itself, "white" = white text on a darker
//    shade of it; always at least 4.5 : 1 (white neon keeps dark text). --look-accent = the colour itself in both, for text
//    and icons on the dark panels; --look-active-dim = a shade of it for lit buttons that keep the light text (3D)
//    The choice is for what is ON and for the main buttons. With "Neon ozadje" the other buttons and the view pill keep
//    white letters on a darker shade (dark letters on the white neon) in both, so that a lit button stands out; at least
//    4.5 : 1 there too, also under the mouse, at the default see-through. A lower "prosojnost" is the user's own choice.
//   readable(hex) -> "#0f172a" | "#ffffff" (or "#000000" where neither reaches 4.5 : 1), whichever is easier to read on that colour (also "#rgb"; web/library/theme.js)
//   lookVars(look) -> {"--look-btn-op": "0.92", "--look-btn-blur": "6px", "--look-panel-op": …, "--look-panel-blur": …,
//                      "--look-glow": "#22c55e" | "transparent", "--look-glow-soft": "#22c55e66" | "transparent"}
//   applyLook(style, raw)      style = document.documentElement.style (or any {setProperty}); returns the clean look

export const GLOWS = {
  off: null, green: "#22c55e", blue: "#3b82f6", purple: "#a855f7", red: "#ef4444", orange: "#f97316", white: "#f8fafc",
};
export const LOOK_DEFAULTS = { btnOpacity: 92, btnBlur: 6, panelOpacity: 96, panelBlur: 8, glow: "off", fill: "off", ink: "dark" };
export const INKS = ["dark", "white"];
// "Neon ozadje" (user 2026-12-12): the buttons and the view pill take a neon colour (GLOWS) instead of the dark one
const DARK = [11, 18, 32];
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => Math.round(v * k + b[i] * (1 - k)));
const hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const lum = (c) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// c made darker from k on, until the text is read on it with at least this contrast
const shade = (c, text, min, k = 1, to = [0, 0, 0]) => { while (contrast(mix(c, to, k), rgbOf(text)) < min) k -= 0.01; return hexOf(mix(c, to, k)); };

export function readable(hex) {
  const c = rgbOf(hex.length === 4 ? hex.replace(/[^#]/g, "$&$&") : hex);
  const dark = contrast(c, rgbOf("#0f172a")), white = contrast(c, [255, 255, 255]);
  return Math.max(dark, white) < 4.5 ? "#000000" : dark >= white ? "#0f172a" : "#ffffff";
}

const clamp = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);

export function cleanLook(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const D = LOOK_DEFAULTS;
  return {
    btnOpacity: clamp(r.btnOpacity, 30, 100, D.btnOpacity),
    btnBlur: clamp(r.btnBlur, 0, 20, D.btnBlur),
    panelOpacity: clamp(r.panelOpacity, 30, 100, D.panelOpacity),
    panelBlur: clamp(r.panelBlur, 0, 20, D.panelBlur),
    glow: Object.prototype.hasOwnProperty.call(GLOWS, r.glow) ? r.glow : D.glow,
    fill: Object.prototype.hasOwnProperty.call(GLOWS, r.fill) ? r.fill : D.fill,
    ink: INKS.includes(r.ink) ? r.ink : D.ink,
  };
}

export function lookVars(raw) {
  const l = cleanLook(raw);
  const g = GLOWS[l.glow];
  return {
    "--look-btn-op": String(l.btnOpacity / 100),
    "--look-btn-blur": `${l.btnBlur}px`,
    "--look-panel-op": String(l.panelOpacity / 100),
    "--look-panel-blur": `${l.panelBlur}px`,
    "--look-glow": g || "transparent",
    "--look-glow-soft": g ? `${g}66` : "transparent",
    ...fillVars(GLOWS[l.fill]),
    ...activeVars(GLOWS[l.fill], l.ink),
  };
}

function fillVars(f) {
  if (!f) return { "--look-btn-rgb": "22 30 42", "--look-btn-hover-rgb": "40 52 70", "--look-btn-fg": "#e5e7eb",
    "--look-pill-bg": "var(--bar)", "--look-pill-fg": "var(--bar-text)", "--look-on-ring": "0 solid transparent" };
  const c = rgbOf(f), light = f === GLOWS.white;
  const fg = light ? "#0f172a" : "#ffffff", dim = (k, min) => (light ? mix(c, DARK, k) : rgbOf(shade(mix(c, DARK, k), fg, min)));      // the text is read on it
  const base = dim(0.72, 6.6), hover = dim(0.88, 5.4);      // more than 4.5: a light map shines through
  return { "--look-btn-rgb": base.join(" "), "--look-btn-hover-rgb": hover.join(" "), "--look-btn-fg": fg,
    "--look-pill-bg": `rgb(${base.join(" ")})`, "--look-pill-fg": fg, "--look-on-ring": `2px solid ${light ? "#0f172a" : "#ffffff"}` };
}

// what is ON and the main buttons: the background and its text. 5.4, not 4.5: a hovered button is a little lighter
function activeVars(f, ink) {
  const c = f || "#10b981", white = ink === "white" && f !== GLOWS.white;
  return { "--look-active": !white ? c : f ? shade(rgbOf(c), "#ffffff", 5.4) : "#047857",
    "--look-active-fg": white ? "#ffffff" : f ? "#0f172a" : "#06281d",
    "--look-accent": shade(rgbOf(c), "#111827", 4.5, 1, [255, 255, 255]), "--look-active-dim": shade(rgbOf(c), "#dde3ea", 4.5, 0.62) };
}

export function applyLook(style, raw) {
  for (const [k, v] of Object.entries(lookVars(raw))) style.setProperty(k, v);
  return cleanLook(raw);
}
