// One vector drawing -> an SVG or a PDF (a list of drawings = its pages), both in true size (a drawing to scale keeps its scale when printed at 100 %).
// Pure (no page), node tests it (tests/test_prerez.py, tests/test_tisk.py). For mods and the core.
//
// A drawing is {w, h, title, items}: w, h in mm, the origin on the top left, y down. Items, drawn in order:
//   {pts: [[x, y] …], close?, fill?: "#rrggbb", stroke?: "#rrggbb", width? (mm, 0.2), dash?: [on, off] (mm), cls?}
//   {text, x, y (the baseline), size (mm, 3), fill?, anchor?: "start" | "middle" | "end", bold?, cls?}
//   {jpeg: Uint8Array, iw, ih (its pixels), x, y, w, h}      a picture; neighbours that must not show a seam overlap a little
//
// Contract:
//   svgOf(drawing, {px: false}) -> string     px: true = only a viewBox, no size (for the page; the box gives the size)
//   pdfOf(drawing | [drawing …]) -> Uint8Array   PDF 1.4 (the title is the first page's), the built-in Helvetica with č ć đ š ž; the print window
//                                                starts at true size
//   widthOf(text) -> the width of a text of size 1 (Helvetica)

const f = (v) => String(+(+v).toFixed(3));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };

export function svgOf(d, { px = false } = {}) {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(d.w)} ${f(d.h)}"${px ? "" : ` width="${f(d.w)}mm" height="${f(d.h)}mm"`} font-family="Helvetica, Arial, sans-serif">`,
    `<title>${esc(d.title || "")}</title>`];
  for (const it of d.items) {
    const cls = it.cls ? ` class="${esc(it.cls)}"` : "";
    if (it.text !== undefined) {
      out.push(`<text x="${f(it.x)}" y="${f(it.y)}" font-size="${f(it.size || 3)}" fill="${it.fill || "#000000"}"${it.anchor && it.anchor !== "start" ? ` text-anchor="${it.anchor}"` : ""}${it.bold ? ' font-weight="bold"' : ""}${cls}>${esc(it.text)}</text>`);
    } else if (it.jpeg) {
      out.push(`<image x="${f(it.x)}" y="${f(it.y)}" width="${f(it.w)}" height="${f(it.h)}" preserveAspectRatio="none" href="data:image/jpeg;base64,${b64(it.jpeg)}"/>`);
    } else if (it.pts.length > 1) {
      out.push(`<path d="M${it.pts.map((p) => `${f(p[0])} ${f(p[1])}`).join("L")}${it.close ? "Z" : ""}" fill="${it.fill || "none"}"${it.stroke ? ` stroke="${it.stroke}" stroke-width="${f(it.width || 0.2)}" stroke-linejoin="round"` : ""}${it.dash ? ` stroke-dasharray="${it.dash.map(f).join(" ")}"` : ""}${cls}/>`);
    }
  }
  out.push("</svg>");
  return out.join("\n");
}

// ------------------------------------------------------------------ PDF
// WinAnsi plus the letters it lacks, on its unused codes
const EXTRA = { "č": 0x81, "Č": 0x8d, "ć": 0x8f, "Ć": 0x90, "đ": 0x9d, "Đ": 0xad };
const DIFF = "/Differences [129 /ccaron 141 /Ccaron 143 /cacute 144 /Cacute 157 /dcroat 173 /Dcroat]";
const WIN = { "€": 0x80, "„": 0x84, "…": 0x85, "•": 0x95, "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "Š": 0x8a, "š": 0x9a, "Ž": 0x8e, "ž": 0x9e };

function pdfStr(text) {
  let s = "(";
  for (const ch of String(text).replace(/≈/g, "~").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/\u2212/g, "-")) {
    const c = ch.codePointAt(0);
    if (c >= 0x2190 || (c >= 0xfe00 && c <= 0xfe0f)) continue;                 // arrows, signs and emoji: left out
    const b = EXTRA[ch] || WIN[ch] || (c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff && c !== 0xad) ? EXTRA[ch] || WIN[ch] || c : 0x3f;
    s += b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : b > 0x7e ? `\\${b.toString(8).padStart(3, "0")}` : String.fromCharCode(b);
  }
  return `${s})`;
}

// text outside the page (the title) knows nothing of the fonts' codes: UTF-16
const pdfText = (text) => `<FEFF${Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>`;

// Helvetica's own widths of the common letters (thousandths of the size), enough to centre or right-align a label
const WIDE = { " ": 278, ".": 278, ",": 278, ":": 278, "/": 278, i: 222, j: 222, l: 222, t: 278, f: 278, r: 333, "(": 333, ")": 333, "-": 333, m: 833, w: 722, M: 833,
  c: 500, k: 500, s: 500, v: 500, x: 500, y: 500, z: 500, "č": 500, "š": 500, "ž": 500, "·": 278 };
export const widthOf = (s) => [...String(s)].reduce((n, c) => n + (WIDE[c] ?? (c >= "A" && c <= "Z" ? 690 : 556)), 0) / 1000;

const K = 72 / 25.4;
function pageOps(d) {
  const X = (x) => f(x * K), Y = (y) => f((d.h - y) * K);
  const rgb = (c) => [1, 3, 5].map((i) => f(parseInt(c.slice(i, i + 2), 16) / 255)).join(" ");
  const ops = ["1 j"], pics = d.items.filter((it) => it.jpeg);
  for (const it of d.items) {
    if (it.text !== undefined) {
      const size = (it.size || 3) * K, w = widthOf(it.text) * (it.size || 3) * (it.bold ? 1.06 : 1);
      const x = it.x - (it.anchor === "end" ? w : it.anchor === "middle" ? w / 2 : 0);
      ops.push(`BT ${rgb(it.fill || "#000000")} rg /${it.bold ? "F2" : "F1"} ${f(size)} Tf ${X(x)} ${Y(it.y)} Td ${pdfStr(it.text)} Tj ET`);
    } else if (it.jpeg) {
      ops.push(`q ${f(it.w * K)} 0 0 ${f(it.h * K)} ${X(it.x)} ${Y(it.y + it.h)} cm /I${pics.indexOf(it)} Do Q`);
    } else if (it.pts.length > 1 && (it.fill || it.stroke)) {
      if (it.fill) ops.push(`${rgb(it.fill)} rg`);
      if (it.stroke) ops.push(`${rgb(it.stroke)} RG ${f((it.width || 0.2) * K)} w [${(it.dash || []).map((v) => f(v * K)).join(" ")}] 0 d`);
      ops.push(it.pts.map((p, i) => `${X(p[0])} ${Y(p[1])} ${i ? "l" : "m"}`).join(" ") + (it.close ? " h" : "") + (it.fill && it.stroke ? " B" : it.fill ? " f" : " S"));
    }
  }
  return { body: ops.join("\n"), pics };
}
export function pdfOf(drawings) {
  const pages = (Array.isArray(drawings) ? drawings : [drawings]).map((d) => ({ d, ...pageOps(d) }));
  const font = (n) => `<< /Type /Font /Subtype /Type1 /BaseFont /${n} /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding ${DIFF} >> >>`;
  // 1 the catalogue, 2 the pages, 3 4 the fonts, 5 the title, then for every page: itself, what is on it, its pictures
  let next = 6;
  for (const p of pages) { p.no = next; next += 2 + p.pics.length; }
  const parts = [], at = [];
  let size = 0;
  // everything but the pictures is ASCII (pdfStr escapes the rest): length = bytes
  const put = (x) => { const bytes = typeof x === "string" ? Uint8Array.from(x, (c) => c.charCodeAt(0)) : x; parts.push(bytes); size += bytes.length; };
  const obj = (o) => { at.push(size); put(`${at.length} 0 obj\n${o}\nendobj\n`); };
  put("%PDF-1.4\n");
  obj("<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  obj(`<< /Type /Pages /Kids [${pages.map((p) => `${p.no} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  obj(font("Helvetica")); obj(font("Helvetica-Bold"));
  obj(`<< /Title ${pdfText(pages[0].d.title || "")} /Producer (FAP MAP 3.0) >>`);
  for (const { d, body, pics, no } of pages) {
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(d.w * K)} ${f(d.h * K)}] /Contents ${no + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${pics.length ? ` /XObject << ${pics.map((_p, i) => `/I${i} ${no + 2 + i} 0 R`).join(" ")} >>` : ""} >> >>`);
    obj(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    for (const p of pics) {
      at.push(size);
      put(`${at.length} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.iw} /Height ${p.ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      put(p.jpeg); put("\nendstream\nendobj\n");
    }
  }
  const xref = size;
  put(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}
