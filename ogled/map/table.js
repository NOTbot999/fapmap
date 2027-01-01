// A table on the map: Excel (.xlsx) and CSV files for "Uvozi …" of Risanje (draw.js). Every row with a place becomes a
// marker; the other columns go into its note. A column may split the rows into drawing layers, one colour for every
// value, so the layers' own show / hide is the filter. Everything is read in the browser; only addresses (when the user
// picks that column) are asked for, one by one and at most MAX_ASK, because the rules of Nominatim allow no bulk search.
//
// Contract:
//   isTable(name) -> is it a file for this module
//   readTable(file) -> Promise<[[text …] …]>   the rows of the first shown sheet, all as text (throws FileError)
//   parseCSV(text) -> rows;   guess(rows) -> {head, name, lat, lon, both, address, group}   column numbers, -1 = none
//   placeOf(row, cols) -> [lat, lon] | null    degrees or D96/TM, in either order
//   toLayers(rows, cols, places, {name, colours, other}) -> {layers: [{name, color, features}], skipped}
//   tableForm({rows, file, h, t, find, onDone, onCancel}) -> element     find(address) -> Promise<[lat, lon] | null>

import { FileError, okLL, readText } from "./geoio.js";
import { parseCoords } from "./search.js";

export const MAX_ROWS = 20000, MAX_ASK = 100, MAX_GROUPS = 12, MAX_COLS = 300;
const MAX_BYTES = 80e6;                                       // of one unpacked part of an .xlsx
export const isTable = (name) => /\.(csv|tsv|txt|xlsx|xls)$/i.test(name);

export function parseCSV(src) {
  const s = src.replace(/^\uFEFF/, "");
  // the separator that stands most often outside quotes in the first lines ("sep=;" of Excel is obeyed)
  const own = /^sep=(.)\r?\n/i.exec(s), body = own ? s.slice(own[0].length) : s;
  const first = body.slice(0, 5000).replace(/"[^"]*"/g, "").split(/\r?\n/).slice(0, 10).filter(Boolean);
  const count = (c) => { const n = first.map((l) => l.split(c).length - 1); return n.length && Math.min(...n) > 0 ? 1e6 + n[0] : Math.max(0, ...n); };
  const sep = own ? own[1] : ["\t", ";", ","].reduce((a, c) => (count(c) > count(a) ? c : a));
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

// ---------------------------------------------------------------- .xlsx: a zip of XML files
async function unzip(buf) {
  const v = new DataView(buf), u16 = (p) => v.getUint16(p, true), u32 = (p) => v.getUint32(p, true);
  let end = buf.byteLength - 22;
  while (end >= 0 && end > buf.byteLength - 65600 && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50) throw new FileError("not_xlsx");
  const files = new Map();
  for (let p = u32(end + 16), n = u16(end + 10); n > 0 && u32(p) === 0x02014b50; n--) {
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, u16(p + 28)));
    files.set(name.replace(/^\//, ""), { how: u16(p + 10), packed: u32(p + 20), size: u32(p + 24), at: u32(p + 42) });
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    if (f.size > MAX_BYTES) throw new FileError("too_big");
    const part = new Uint8Array(buf, f.at + 30 + u16(f.at + 26) + u16(f.at + 28), f.packed);
    if (f.how === 0) return new TextDecoder().decode(part);
    return new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}

const kids = (el, tag) => [...el.getElementsByTagNameNS("*", tag)];
const colOf = (ref) => [.../^[A-Z]+/i.exec(ref)?.[0].toUpperCase() || ""].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const dateText = (n) => {                                     // Excel counts days from 30. 12. 1899
  const d = new Date(Math.round((n - 25569) * 86400) * 1000), two = (x) => String(x).padStart(2, "0");
  const day = `${d.getUTCDate()}. ${d.getUTCMonth() + 1}. ${d.getUTCFullYear()}`, time = `${d.getUTCHours()}:${two(d.getUTCMinutes())}`;
  return n < 1 ? time : n % 1 ? `${day} ${time}` : day;
};

async function readXlsx(buf) {
  const read = await unzip(buf);
  const xml = async (name) => { const s = await read(name); return s && new DOMParser().parseFromString(s, "application/xml"); };
  const book = await xml("xl/workbook.xml");
  if (!book) throw new FileError("not_xlsx");
  const sheets = kids(book, "sheet"), sheet = sheets.find((s) => !/hidden/i.test(s.getAttribute("state") || "")) || sheets[0];
  const rid = sheet && [...sheet.attributes].find((a) => a.localName === "id" && a.name.includes(":"))?.value;
  const rel = kids(await xml("xl/_rels/workbook.xml.rels") || book, "Relationship").find((r) => r.getAttribute("Id") === rid)?.getAttribute("Target");
  const doc = rel && await xml(rel.startsWith("/") ? rel.slice(1) : `xl/${rel}`);
  if (!doc) throw new FileError("not_xlsx");
  const texts = (el) => kids(el, "t").filter((t) => t.parentNode.localName !== "rPh").map((t) => t.textContent).join("");
  const shared = kids(await xml("xl/sharedStrings.xml") || book, "si").map(texts);
  const styles = await xml("xl/styles.xml"), own = new Map(styles ? kids(styles, "numFmt").map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode") || ""]) : []);
  const isDate = (styles ? kids(kids(styles, "cellXfs")[0] || styles, "xf") : []).map((x) => {
    const id = x.getAttribute("numFmtId") || "0", code = own.get(id);
    return code != null ? /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")) : (+id >= 14 && +id <= 22) || (+id >= 45 && +id <= 47);
  });
  const rows = [];
  for (const r of kids(doc, "row")) {
    const row = [];
    for (const c of kids(r, "c")) {
      const at = colOf(c.getAttribute("r") || ""), type = c.getAttribute("t"), v = kids(c, "v")[0]?.textContent ?? "";
      const val = type === "s" ? shared[+v] ?? "" : type === "inlineStr" ? texts(c) : type === "e" ? "" : type === "b" ? (v === "1" ? "da" : "ne")
        : type !== "str" && type !== "d" && v !== "" && isDate[+(c.getAttribute("s") || 0)] ? dateText(+v) : v;
      const k = at < 0 ? row.length : at, s = val.trim();
      if (k < MAX_COLS && (s || at < 0)) row[k] = s;                 // an empty cell far to the right only has a colour or a frame
    }
    const full = Array.from(row, (x) => x ?? "");
    if (full.some(Boolean)) rows.push(full);
    if (rows.length > MAX_ROWS + 1) break;
  }
  return rows;
}

export async function readTable(file) {
  if (/\.xls$/i.test(file.name)) throw new FileError("old_xls");
  const rows = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseCSV(await readText(file));
  if (rows.length > MAX_ROWS + 1) throw new FileError("too_big");
  const n = Math.min(MAX_COLS, rows.reduce((m, r) => Math.max(m, r.length), 0));
  return rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? ""));
}

// ---------------------------------------------------------------- which column is what
const plain = (s) => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const num = (s) => {
  let x = String(s).replace(/[\s°]/g, "");
  if (x.includes(".") && x.includes(",")) x = x.lastIndexOf(",") > x.lastIndexOf(".") ? x.replace(/\./g, "") : x.replace(/,/g, "");      // 462.123,5
  return x === "" ? NaN : Number(x.replace(",", "."));
};
const HEADS = {
  lat: /^(lat|latitude|y|n|north|sever|gps ?lat|geografska sirina|g\.? ?sirina|sirina|n \(.*|y \(.*)$/,
  lon: /^(lon|lng|long|longitude|x|e|east|vzhod|gps ?lon|geografska dolzina|g\.? ?dolzina|dolzina|e \(.*|x \(.*)$/,
  both: /^(koordinate?|coordinates?|gps|lokacija|location|lat ?[,/] ?lon)$/,
  address: /^(naslov|address|ulica( in .*)?|kraj|lokacija|location)$/,
  name: /^(ime|naziv|name|title|naslov|opis|oznaka)$/,
};

export function placeOf(row, cols) {
  if (cols.both >= 0) { const c = parseCoords(row[cols.both] || ""); if (c) return [c.lat, c.lon]; }
  if (cols.lat < 0 || cols.lon < 0) return null;
  const a = num(row[cols.lat]), b = num(row[cols.lon]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || (!a && !b)) return null;
  const c = parseCoords(`${a} ${b}`);                         // inside Slovenia and around it, D96 too, in either order
  return c ? [c.lat, c.lon] : okLL([a, b]) ? [a, b] : null;
}

export function guess(rows) {
  const top = (rows[0] || []).map(plain), data = rows.slice(1, 40), cols = { head: true, name: -1, lat: -1, lon: -1, both: -1, address: -1, group: -1 };
  const find = (re, not = []) => top.findIndex((x, i) => re.test(x) && !not.includes(i));
  cols.head = !top.some((x) => Number.isFinite(num(x)) || parseCoords(x));                // a number or a place in the first row: it is data
  if (cols.head) {
    cols.lat = find(HEADS.lat); cols.lon = find(HEADS.lon);
    if (cols.lat < 0 || cols.lon < 0) cols.lat = cols.lon = -1;
  }
  const from = cols.head ? data : rows.slice(0, 40), n = top.length, share = (f) => from.length && from.filter(f).length >= 0.6 * from.length;
  if (cols.lat >= 0 && !share((r) => placeOf(r, cols))) cols.lat = cols.lon = -1;
  if (cols.lat < 0) for (let i = 0; i < n && cols.both < 0; i++) if (share((r) => parseCoords(r[i] || ""))) cols.both = i;
  // two neighbouring columns of numbers that make a place in this country
  if (cols.lat < 0 && cols.both < 0) for (let i = 0; i + 1 < n && cols.lat < 0; i++) if (share((r) => { const a = num(r[i]), b = num(r[i + 1]); return Number.isFinite(a) && Number.isFinite(b) && parseCoords(`${a} ${b}`); })) { cols.lat = i; cols.lon = i + 1; }
  const taken = [cols.lat, cols.lon, cols.both], found = cols.lat >= 0 || cols.both >= 0;
  if (!found && cols.head) cols.address = find(HEADS.address);
  if (cols.head) cols.name = find(HEADS.name, [...taken, cols.address]);
  if (cols.name < 0) cols.name = top.findIndex((_, i) => !taken.includes(i) && share((r) => r[i] && !Number.isFinite(num(r[i]))));
  return cols;
}

// places: row number -> [lat, lon] found for its address
export function toLayers(rows, cols, places, { name, colours, other }) {
  const head = cols.head ? rows[0] : [], used = new Set([cols.name, cols.lat, cols.lon, cols.both]), data = rows.slice(cols.head ? 1 : 0);
  const counts = new Map();
  if (cols.group >= 0) for (const r of data) counts.set(r[cols.group], (counts.get(r[cols.group]) || 0) + 1);
  const shown = [...counts].sort((a, b) => b[1] - a[1]), many = shown.length > MAX_GROUPS;
  const own = new Set(shown.slice(0, many ? MAX_GROUPS - 1 : MAX_GROUPS).map(([v]) => v));
  const layers = new Map();
  let skipped = 0;
  data.forEach((r, i) => {
    const at = placeOf(r, cols) || places.get(i);
    if (!at) { skipped++; return; }
    const key = cols.group < 0 ? "" : own.has(r[cols.group]) ? r[cols.group] : null;
    if (!layers.has(key)) layers.set(key, { name: cols.group < 0 ? name : `${name}: ${key === null ? other : key || "–"}`, color: colours[layers.size % colours.length], features: [] });
    const note = r.map((v, k) => (v && !used.has(k) ? (head[k] ? `${head[k]}: ${v}` : v) : "")).filter(Boolean).join("\n");
    const ly = layers.get(key);
    ly.features.push({ type: "marker", coords: at, name: (cols.name >= 0 && r[cols.name]) || `${name} ${i + 1}`, note, color: ly.color });
  });
  return { layers: [...layers.values()], skipped };
}

// ---------------------------------------------------------------- the form in the panel of Risanje
const COLOURS = ["#e11d48", "#2563eb", "#16a34a", "#f59e0b", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5", "#0d9488", "#6b7280"];

export function tableForm({ rows, file, h, t, find, onDone, onCancel }) {
  const T = (k, v) => t(`map.table.${k}`, v), cols = guess(rows), name = file.replace(/\.[^.]+$/, "");
  let asking = false, stop = false;
  const el = h("div", { id: "m-table", class: "m-table" }), info = h("p", { class: "muted", role: "status" });
  const label = (i) => (cols.head && rows[0][i] ? rows[0][i] : T("column", { n: i + 1 }));
  const data = () => rows.slice(cols.head ? 1 : 0);
  const without = () => (cols.address < 0 ? [] : [...new Set(data().filter((r) => !placeOf(r, cols) && r[cols.address]).map((r) => r[cols.address]))]);
  const pick = (key, none) => h("label", {}, T(key), h("select", { id: `m-table-${key}`, disabled: asking, onchange: (e) => { cols[key] = +e.target.value; tell(); } },
    h("option", { value: -1, selected: cols[key] < 0 }, none || T("none")), rows[0].map((_, i) => h("option", { value: i, selected: cols[key] === i }, label(i)))));
  const go = h("button", { type: "button", class: "m-btn primary", id: "m-table-go", onclick: run }, T("go"));

  function tell() {
    const placed = data().filter((r) => placeOf(r, cols)).length, ask = without().length;
    info.textContent = T("ready", { n: placed, all: data().length }) + (ask ? ` ${T(ask > MAX_ASK ? "ask_many" : "ask", { n: Math.min(ask, MAX_ASK), all: ask })}` : "");
    go.disabled = asking || (!placed && !ask);
  }

  async function run() {
    const ask = without().slice(0, MAX_ASK), got = new Map();
    asking = true; stop = false; draw();
    let failed = 0;
    for (let i = 0; i < ask.length && !stop; i++) {
      info.textContent = T("asking", { i: i + 1, n: ask.length });
      try { const p = await find(ask[i]); if (p) got.set(ask[i], p); } catch { if (++failed >= 3) break; }          // no answer three times: offline
    }
    asking = false;
    if (stop) { draw(); return; }
    const places = new Map();
    data().forEach((r, i) => { const p = cols.address >= 0 && got.get(r[cols.address]); if (p) places.set(i, p); });
    const out = toLayers(rows, cols, places, { name, colours: COLOURS, other: T("other") });
    if (!out.layers.length) { draw(); info.textContent = T(failed ? "no_answer" : "nothing"); return; }
    onDone({ ...out, failed });
  }

  function draw() {
    el.replaceChildren(h("b", {}, T("title", { file })),
      h("label", { class: "m-check" }, h("input", { type: "checkbox", id: "m-table-head", checked: cols.head, disabled: asking, onchange: (e) => { cols.head = e.target.checked; draw(); } }), T("head")),
      pick("name"), pick("lat"), pick("lon"), pick("both"), pick("address"), pick("group", T("one_layer")), info,
      h("div", { class: "m-row" }, go, h("button", { type: "button", class: "m-btn", id: "m-table-cancel", onclick: () => { if (asking) stop = true; else onCancel(); } }, T("cancel"))));
    tell();
  }
  draw();
  el.stop = () => { stop = true; };
  return el;
}
