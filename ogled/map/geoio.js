// Import and export of drawings and tracks: GeoJSON, KML and GPX (SPEC A "Import and export: KML, GeoJSON, GPX").
// Features use the drawing format (app/map/oldimport.py): {type: marker|line|area, coords, name, note, color}
// with marker coords = [lat, lon] and line/area coords = [[lat, lon], …] (+ optional ele per point in tracks).
//
// Contract:
//   toGeoJSON(features) -> text · toKML(features, title) -> text · toGPX(features, title) -> text
//   parse(text, fileName) -> {features, tracks, skipped, holes}   (GPX tracks are lines with times: tracks = [{name, pts: [{lat, lon, ele, time}]}];
//                            a track with pauses, several <trkseg>, comes as one track for every part)
//   readText(file) -> the text of a person's file in its own encoding (readable č, š, ž also from windows-1250)
//   HEX: a colour that may go into a style (the rest of a file's "color" is not trusted)
//   FileError(key), fileError(e, t) -> what is wrong with the file, in the page's words (web/map/sl.json map.files)
//   okLL([lat, lon]) -> a valid place in degrees
//   cleanFeature(f) -> f, f without its bad points, or null when it cannot be drawn

export const HEX = /^#[0-9a-fA-F]{3,8}$/;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

export function toGeoJSON(features) {
  const geom = (f) => (f.type === "marker" ? { type: "Point", coordinates: [f.coords[1], f.coords[0]] }
    : f.type === "line" ? { type: "LineString", coordinates: f.coords.map(([a, b]) => [b, a]) }
      : { type: "Polygon", coordinates: [[...f.coords, f.coords[0]].map(([a, b]) => [b, a])] });
  return JSON.stringify({ type: "FeatureCollection", features: features.map((f) => ({ type: "Feature", geometry: geom(f),
    properties: { name: f.name || "", note: f.note || "", color: f.color || "" } })) }, null, 1);
}

const kmlColor = (hex) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
  return m ? `ff${m[3]}${m[2]}${m[1]}`.toLowerCase() : "ff0b9ef5";
};

export function toKML(features, title = "FAP MAP") {
  const c = (pts) => pts.map(([la, lo]) => `${lo},${la},0`).join(" ");
  const pm = features.map((f) => {
    const style = `<Style><LineStyle><color>${kmlColor(f.color)}</color><width>3</width></LineStyle><PolyStyle><color>55${kmlColor(f.color).slice(2)}</color></PolyStyle></Style>`;
    const g = f.type === "marker" ? `<Point><coordinates>${f.coords[1]},${f.coords[0]},0</coordinates></Point>`
      : f.type === "line" ? `<LineString><coordinates>${c(f.coords)}</coordinates></LineString>`
        : `<Polygon><outerBoundaryIs><LinearRing><coordinates>${c([...f.coords, f.coords[0]])}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    return `<Placemark><name>${esc(f.name)}</name><description>${esc(f.note)}</description>${style}${g}</Placemark>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(title)}</name>\n${pm}\n</Document></kml>\n`;
}

// a fifth value that is true begins a new <trkseg>: a gap of the recording (trackway.js)
export function toGPX(features, title = "FAP MAP") {
  const pt = (tag, p) => `<${tag} lat="${p[0]}" lon="${p[1]}">${p[2] != null ? `<ele>${p[2]}</ele>` : ""}${p[3] ? `<time>${esc(p[3])}</time>` : ""}</${tag}>`;
  const wpts = features.filter((f) => f.type === "marker").map((f) => `<wpt lat="${f.coords[0]}" lon="${f.coords[1]}"><name>${esc(f.name)}</name>${f.note ? `<desc>${esc(f.note)}</desc>` : ""}</wpt>`);
  const trks = features.filter((f) => f.type !== "marker").map((f) => {
    const pts = f.type === "area" ? [...f.coords, f.coords[0]] : f.coords;
    return `<trk><name>${esc(f.name)}</name><trkseg>${pts.map((p, i) => (p[4] && i ? "</trkseg><trkseg>" : "") + pt("trkpt", p)).join("")}</trkseg></trk>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="FAP MAP 3.0" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(title)}</name></metadata>\n${[...wpts, ...trks].join("\n")}\n</gpx>\n`;
}

// The marks at the start (BOM), then the encoding the XML header names, then UTF-8; what is not UTF-8 is windows-1250
// (older Slovenian programs save GPX and KML in it, often without saying so).
export async function readText(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  const head = new TextDecoder("latin1").decode(b.subarray(0, 200)), named = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1];
  // a header that can be read byte by byte is not UTF-16, whatever it says; an unknown name is passed over
  if (named && !/^(utf-?(8|16)|ucs)/i.test(named)) { try { return new TextDecoder(named).decode(b); } catch { /* below */ } }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1250").decode(b); }
}

const text = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent?.trim() || "";

// a place on the earth: [lat, lon] in degrees (not null, text, NaN or metres of a national grid)
export const okLL = (c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180;

// A drawing item that can be drawn, or null: points without a valid place are left out; a line needs 2, an area 3
// (break test 22. 12. 2026: one bad point of an imported file stopped the whole drawing at every start).
export function cleanFeature(f) {
  if (!f || typeof f !== "object" || !["marker", "line", "area", "circle"].includes(f.type)) return null;
  if (f.type === "marker" || f.type === "circle") return okLL(f.coords) && (f.type === "marker" || f.radius > 0) ? f : null;
  if (!Array.isArray(f.coords)) return null;
  const good = f.coords.filter(okLL);
  if (good.length < (f.type === "area" ? 3 : 2)) return null;
  return good.length === f.coords.length ? f : { ...f, coords: good };
}

export class FileError extends Error {
  constructor(key) { super(key); this.key = key; }
}
export const fileError = (e, t) => (e instanceof FileError ? t(`map.files.${e.key}`) : e.message);

function readJSON(src) {
  try { return JSON.parse(src); } catch { throw new FileError("not_json"); }
}

// -> {features, tracks, skipped, holes}: skipped = items without a valid place; holes = holes of areas (the drawing has none)
export function parse(src, fileName = "") {
  const r = parseAny(src, fileName);
  const features = r.features.map(cleanFeature).filter(Boolean);
  const tracks = r.tracks.map((tr) => ({ ...tr, pts: tr.pts.filter((p) => okLL([p.lat, p.lon])) })).filter((tr) => tr.pts.length > 1);
  return { features, tracks, skipped: r.features.length - features.length + r.tracks.length - tracks.length, holes: r.holes || 0 };
}

function parseAny(src, fileName) {
  const name = fileName.toLowerCase();
  if (name.endsWith(".json") || name.endsWith(".geojson") || src.trim().startsWith("{")) return parseGeoJSON(readJSON(src));
  const doc = new DOMParser().parseFromString(src, "application/xml");
  if (doc.querySelector("parsererror")) throw new FileError("not_xml");
  if (doc.getElementsByTagName("gpx").length) return parseGPX(doc, fileName.replace(/\.[^.]+$/, ""));
  if (doc.getElementsByTagName("kml").length) return parseKML(doc);
  throw new FileError("unknown");
}

function parseGeoJSON(doc) {
  if (!doc || typeof doc !== "object") throw new FileError("not_geojson");
  const features = [];
  const list = doc.type === "FeatureCollection" ? doc.features : doc.type === "Feature" ? [doc] : [{ geometry: doc, properties: {} }];
  const arr = (x) => (Array.isArray(x) ? x : []);
  const ll = (c) => (Array.isArray(c) ? [c[1], c[0]] : null);
  let holes = 0;
  const ring = (pg) => { holes += Math.max(0, arr(pg).length - 1); return arr(arr(pg)[0]).slice(0, -1).map(ll); };
  for (const f of arr(list)) {
    if (!f) continue;
    const p = f.properties || {}, str = (v) => (typeof v === "string" || typeof v === "number" ? String(v) : "");   // a list or an object is not a name
    const base = { name: str(p.name) || str(p.title), note: str(p.note) || str(p.description), color: HEX.test(p.color) ? p.color : "#f59e0b" };
    const add = (type, coords) => features.push({ ...base, type, coords });
    const geometry = (g, depth = 0) => {
      if (!g) return;
      const c = g.coordinates;
      if (g.type === "Point") add("marker", ll(c));
      else if (g.type === "MultiPoint") arr(c).forEach((x) => add("marker", ll(x)));
      else if (g.type === "LineString") add("line", arr(c).map(ll));
      else if (g.type === "MultiLineString") arr(c).forEach((l) => add("line", arr(l).map(ll)));
      else if (g.type === "Polygon") add("area", ring(c));
      else if (g.type === "MultiPolygon") arr(c).forEach((pg) => add("area", ring(pg)));
      else if (g.type === "GeometryCollection" && depth < 8) arr(g.geometries).forEach((x) => geometry(x, depth + 1));
    };
    geometry(f.geometry);
  }
  return { features, tracks: [], holes };
}

function kmlCoords(s) {
  return s.trim().split(/\s+/).map((t) => t.split(",").map(Number)).filter((c) => c.length >= 2 && c.every(Number.isFinite)).map(([lo, la]) => [la, lo]);
}

function parseKML(doc) {
  const features = [];
  let holes = 0;
  for (const pm of doc.getElementsByTagName("Placemark")) {
    const base = { name: text(pm, "name"), note: text(pm, "description"), color: "#f59e0b" };
    const col = text(pm, "color");
    if (/^[0-9a-f]{8}$/i.test(col)) base.color = `#${col.slice(6, 8)}${col.slice(4, 6)}${col.slice(2, 4)}`;
    for (const p of pm.getElementsByTagName("Point")) { const c = kmlCoords(text(p, "coordinates"))[0]; if (c) features.push({ ...base, type: "marker", coords: c }); }
    for (const l of pm.getElementsByTagName("LineString")) { const c = kmlCoords(text(l, "coordinates")); if (c.length > 1) features.push({ ...base, type: "line", coords: c }); }
    for (const g of pm.getElementsByTagName("Polygon")) {
      const outer = g.getElementsByTagName("outerBoundaryIs")[0] || g;
      const c = kmlCoords(text(outer, "coordinates"));
      if (c.length > 3) { features.push({ ...base, type: "area", coords: c.slice(0, -1) }); holes += g.getElementsByTagName("innerBoundaryIs").length; }
    }
  }
  return { features, tracks: [], holes };
}

function parseGPX(doc, file) {
  const features = [], tracks = [];
  const deg = (el, k) => (el.getAttribute(k)?.trim() ? +el.getAttribute(k) : NaN);       // missing or empty is not 0°
  for (const w of doc.getElementsByTagName("wpt")) {
    features.push({ type: "marker", coords: [deg(w, "lat"), deg(w, "lon")], name: text(w, "name"), note: text(w, "desc"), color: "#f59e0b" });
  }
  const readPts = (els) => [...els].map((p) => ({ lat: deg(p, "lat"), lon: deg(p, "lon"),
    ele: text(p, "ele") ? +text(p, "ele") : null, time: text(p, "time") || null })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  for (const trk of doc.getElementsByTagName("trk")) {
    // the parts of a track with a pause stay apart: no line, length or speed across the gap
    const name = text(trk, "name"), parts = [...trk.getElementsByTagName("trkseg")].map((s) => readPts(s.getElementsByTagName("trkpt"))).filter((p) => p.length > 1);
    if (parts.length > 1) parts.forEach((pts, i) => tracks.push({ name: `${name || file} (${i + 1}/${parts.length})`.trim(), pts }));
    else {
      const pts = parts[0] || readPts(trk.getElementsByTagName("trkpt"));
      if (pts.length > 1) tracks.push({ name, pts });
    }
  }
  for (const rte of doc.getElementsByTagName("rte")) {
    const pts = readPts(rte.getElementsByTagName("rtept"));
    if (pts.length > 1) tracks.push({ name: text(rte, "name"), pts });
  }
  return { features, tracks };
}
