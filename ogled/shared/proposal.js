// »Moj predlog«: one list for all the mods of the collection »Mesto za ljudi« (docs/NACRT_MESTO.md). It stays on this computer; the user prints it or sends the PDF.
//
// Contract:
//   proposalOf(M) -> {el (for M.body), add({title, lines: [text …], canvas?}) -> Promise<bool>}      M of modkit.js; kept in /api/store/mesto/predlog, at most 12 entries
//   wrap(text, wide (in units of the size of the letters)) -> [line …] (pure)
//   sheets(items: [{title, lines, pic: {jpeg, iw, ih} | null}], {head, foot(page, of)}) -> [drawing of vector.js …] (pure)      A4, two entries on a sheet when they fit
import { btn, row, note, h, clear, keeper, saveFile } from "/shared/modkit.js";
import { pdfOf, widthOf } from "/shared/vector.js";

export const MOST = 12;
export function wrap(text, wide) {
  const out = []; for (const part of String(text).split("\n")) { let line = ""; for (let w of part.split(/\s+/).filter(Boolean)) { while (widthOf(w) > wide) { let n = w.length - 1; while (n > 1 && widthOf(w.slice(0, n)) > wide) n--; if (line) { out.push(line); line = ""; } out.push(w.slice(0, n)); w = w.slice(n); } if (line && widthOf(`${line} ${w}`) > wide) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w; } out.push(line); } return out;
}
export function sheets(items, { head, foot }) {
  const W = 210, X = 18, WIDE = W - 2 * X, TOP = 30, END = 280, pages = [[]]; let y = TOP;
  for (const it of items) {
    const title = wrap(it.title, WIDE / 5), lines = it.lines.flatMap((l) => wrap(l, WIDE / 3.8)); let pw = 0, ph = 0; if (it.pic) { pw = Math.min(WIDE, 112 * it.pic.iw / it.pic.ih); ph = pw * it.pic.ih / it.pic.iw; }
    const high = title.length * 6.5 + (ph ? ph + 6 : 0) + lines.length * 5 + 10; if (y > TOP && y + high > END) { pages.push([]); y = TOP; }
    for (const t of title) { pages.at(-1).push({ text: t, x: X, y, size: 5, bold: true }); y += 6.5; }
    if (ph) { pages.at(-1).push({ jpeg: it.pic.jpeg, iw: it.pic.iw, ih: it.pic.ih, x: X, y: y - 2, w: pw, h: ph }); y += ph + 4; }
    for (const l of lines) { if (y > END) { pages.push([]); y = TOP; } pages.at(-1).push({ text: l, x: X, y, size: 3.8 }); y += 5; } y += 10;
  }
  return pages.map((items_, p) => ({ w: W, h: 297, title: head, items: [{ text: head, x: X, y: 17, size: 6.5, bold: true }, { pts: [[X, 20], [W - X, 20]], stroke: "#111827", width: 0.4 }, ...items_, { text: foot(p + 1, pages.length), x: X, y: 290, size: 2.6, fill: "#475569" }] }));
}
const bytes = (url) => Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0)), listOf = (b) => (Array.isArray(b?.items) ? b.items.filter((i) => i && typeof i.title === "string" && Array.isArray(i.lines)) : []);
let shared = null; const watchers = new Set();
export function proposalOf(M) {
  const { t, api, toast } = M.host, W = (k, v) => t(`mesto.${k}`, v); shared ||= { keep: keeper(api, "mesto", "predlog"), items: null };
  const line = h("summary", {}), body = h("div", {}), el = h("details", { class: "mk-lesson" }, line, body);
  const change = async (fn) => { const now = shared.items || []; shared.items = fn(now); watchers.forEach((f) => f()); const ok = await shared.keep.update((b) => ({ ...(b && typeof b === "object" && !Array.isArray(b) ? b : {}), items: fn(listOf(b)) })); if (!ok) toast(W("unsaved")); return ok; };
  function paint() {
    const list = shared.items || []; line.textContent = `📌 ${W("list", { n: list.length })}`; clear(body); if (!list.length) { body.append(note(W("empty"))); return; }
    for (const it of list) body.append(h("div", { style: "display:flex;gap:8px;align-items:center;margin:6px 0" }, it.pic ? h("img", { src: it.pic, alt: "", style: "width:64px;height:48px;object-fit:cover;border-radius:6px;flex:none" }) : null, h("div", { style: "flex:1;min-width:0" }, h("b", {}, it.title)), btn("🗑", () => change((l) => l.filter((q) => q.id !== it.id)), { title: W("remove") })));
    body.append(row(btn(W("pdf"), () => save(), { primary: true })), note(W("send")));
  }
  function save() { const items = (shared.items || []).map((it) => { let pic = null; try { if (it.pic) pic = { jpeg: bytes(it.pic), iw: it.iw, ih: it.ih }; } catch (e) { console.warn("mesto", e); } return { title: it.title, lines: it.lines, pic }; }); saveFile("moj-predlog.pdf", pdfOf(sheets(items, { head: W("head"), foot: (p, n) => W("foot", { p, n }) })), "application/pdf"); }
  watchers.add(paint); M.gone?.(() => watchers.delete(paint)); shared.keep.load().then((b) => { shared.items ||= listOf(b); paint(); }); paint();
  return { el, async add({ title, lines, canvas = null }) {
    if ((shared.items || []).length >= MOST) { M.say(W("full", { n: MOST }), true); return false; } const it = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title, lines: lines.filter(Boolean) };
    if (canvas) { const k = Math.min(1, 1100 / canvas.width), c = document.createElement("canvas"); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, 0, 0, c.width, c.height); it.pic = c.toDataURL("image/jpeg", 0.82); it.iw = c.width; it.ih = c.height; }
    const ok = await change((l) => [...l.filter((q) => q.id !== it.id), it]); if (ok) toast(W("added")); el.open = true; return ok;
  } };
}
