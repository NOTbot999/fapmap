// The colours of the blocks. The number of a colour is what is kept: new ones are added at the end, none is moved or taken away.
// Contract: PALETTE = ["#rrggbb"];  COLOURS = [[r, g, b]];  light(0 … 255) -> 0 … 65535;  the names are in sl.json (bloki.colours), in the same order
export const PALETTE = ["#ffffff", "#c9ccd1", "#8a8f98", "#4a4e57", "#17181c", "#6d3a2a", "#a5673f", "#d9a679", "#f6d7b0", "#c0392b", "#e74c3c", "#ff8a5c", "#f39c12", "#f7d038", "#fff3a3", "#a3d65c",
  "#4caf50", "#1f7a3a", "#0f4d2a", "#20a39e", "#7fdbda", "#56b4e9", "#2979d0", "#1d3f8f", "#6a5acd", "#9b59b6", "#d291e0", "#e84393", "#ffb3d1", "#b04a3a", "#7a8b5c", "#5b7a99"];
// the same as light (0 … 65535), for the colours of points in 3D: the screen's numbers are not even steps of light
export const light = (v) => { const c = Math.max(0, Math.min(1, v / 255)); return Math.round(65535 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); };
export const COLOURS = PALETTE.map((p) => [1, 3, 5].map((i) => parseInt(p.slice(i, i + 2), 16)));
