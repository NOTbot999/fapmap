// The years of »Časovni stroj« (mod casovni-stroj): which old pictures of Slovenia the slider offers, and where they
// come from. Pure (node test): no page modules.
//
// The pictures are the GURS orthophotos the app already has as layers (data/layers/layers.json, group
// "ortofoto_leta": DOF050 by year, CC BY 4.0, through the app's own proxy and cache). They are read from /api/layers
// at start, so a layer GURS adds later is offered without a new mod; FALLBACK is used only when the list cannot be read.
// The Franciscan cadastre (1818–1828) is not an open source (checked 21. 12. 2026: the GeoHub service
// MK_FRANC_KATASTER answers "Token Required", Arhiv RS gives only preview copies, better ones by order): the slider
// shows it as the first notch that cannot be picked, with the reason (FRANC).
//
// Contract:
//   yearsFrom(layersDoc) -> [{id, label, from, to, mid}]   oldest first; today's photo (gurs_dof) is not one of them:
//                          "zdaj" is what the view shows anyway
//   FALLBACK, FRANC, SOURCES, NOW_ID
//   nearestYear(years, id) -> index of id, or the oldest (0) when id is unknown (a time machine starts in the past)

export const NOW_ID = "gurs_dof";
export const GROUP = "ortofoto_leta";

export const FALLBACK = [
  ["dof_1990_1994", "1990–1996", 1990, 1996], ["dof_1997_2000", "1997–2000", 1997, 2000],
  ["dof_2001_2005", "2001–2005", 2001, 2005], ["dof_2006", "2006", 2006, 2006],
  ["dof_2009_2011", "2009–2011", 2009, 2011], ["dof_2014_2015", "2013–2015", 2013, 2015],
  ["dof_2016", "2016", 2016, 2016], ["dof_2018_2021", "2018–2021", 2018, 2021], ["dof_2019", "2019", 2019, 2019],
  ["dof_2022_2024", "2022–2024", 2022, 2024],
].map(([id, label, from, to]) => ({ id, label, from, to, mid: (from + to) / 2 }));

// the years a label or a WMS time range names: "1990–1996", "2006", time "1990-01-01T…/1996-12-31T…"
export function spanOf(layer) {
  const time = String(layer?.params?.time || "");
  let m = /^(\d{4})-\d\d-\d\dT[^/]*\/(\d{4})-/.exec(time);
  if (m) return [+m[1], +m[2]];
  m = /(\d{4})\s*[–-]\s*(\d{4})/.exec(String(layer?.group_label || layer?.name || ""));
  if (m) return [+m[1], +m[2]];
  m = /(\d{4})/.exec(String(layer?.group_label || layer?.name || ""));
  return m ? [+m[1], +m[1]] : null;
}

export function yearsFrom(doc) {
  const out = [];
  const seen = new Set();
  for (const l of doc?.layers || []) {
    if (l?.group !== GROUP || l.id === NOW_ID || seen.has(l.id) || typeof l.id !== "string") continue;
    if (l.in3d === false) continue;
    const span = spanOf(l);
    if (!span) continue;
    seen.add(l.id);
    const label = span[0] === span[1] ? String(span[0]) : `${span[0]}–${span[1]}`;
    out.push({ id: l.id, label, from: span[0], to: span[1], mid: (span[0] + span[1]) / 2 });
  }
  out.sort((a, b) => a.mid - b.mid || a.from - b.from);
  return out.length >= 2 ? out : FALLBACK.slice();
}

export function nearestYear(years, id) {
  const i = years.findIndex((y) => y.id === id);
  return i >= 0 ? i : 0;
}

// the Franciscan cadastre: shown, never offered (see above)
export const FRANC = { label: "1818–1828", open: false };

// what the mod shows and from where (also mod.json "sources", Info → Viri in licence)
export const SOURCES = [
  { name: "GURS – zgodovinski ortofoto DOF050 (1990–2021)", licence: "CC BY 4.0", by: "© GURS", url: "https://creativecommons.org/licenses/by/4.0/" },
  { name: "GURS – najnovejši ortofoto (2022–2024)", licence: "CC BY 4.0", by: "© GURS", url: "https://creativecommons.org/licenses/by/4.0/" },
  { name: "GURS – stavbe (kataster stavb)", licence: "CC BY 4.0", by: "© GURS", url: "https://creativecommons.org/licenses/by/4.0/" },
  { name: "OpenStreetMap – pokrovnost tal (v aplikaciji)", licence: "ODbL", by: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
  { name: "Franciscejski kataster (Arhiv RS) – ni odprt vir, v modu ga ni", licence: "—", by: "Arhiv RS", url: "" },
];
