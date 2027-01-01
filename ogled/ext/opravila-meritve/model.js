// »Opravila in meritve« without the page: the tasks by their day, the table of what is drawn, and both as a file for Excel.
//
// task = {id, text, due: "2026-07-04" | "", done: ms | 0, lat, lon, on: {id, name} | null (the drawn item), note}
// row = {id, name, layer, kind: "line" | "area" | "circle", len (m; of an area its edge), area (m² | null), at: [lat, lon]}
//
// Contract:
//   dayOf(date) -> "2026-07-04" of this computer;   dayText("2026-07-04") -> "4. 7. 2026";   daysTo(due, today) -> whole days (negative: over)
//   groupOf(task, today) -> "over" | "today" | "week" | "later" | "free" | "done";   GROUPS in this order;   sorted(tasks, today)
//   waiting(tasks, today) -> the tasks a reminder tells about (over or today)
//   rowsOf(drawing, {length(pts), area(pts)}) -> [row];   sums(rows) -> {n, len (lines only), area};   byLayer(rows) -> [{layer, ...sums}]
//   nearestItem(drawing, [x, y], project([lat, lon]) -> [x, y], reach px) -> item | null      an area also when the click is inside
//   csv(head, rows) -> text for Excel: ; between, a comma in numbers, with a BOM; a text that looks like a formula stays a text
export const GROUPS = ["over", "today", "week", "later", "free", "done"];
const two = (n) => String(n).padStart(2, "0");
export const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const dayText = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? `${+m[3]}. ${+m[2]}. ${m[1]}` : ""; };
export const daysTo = (due, today) => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);

export function groupOf(x, today) {
  if (x.done) return "done";
  if (!dayText(x.due)) return "free";
  const d = daysTo(x.due, today);
  return d < 0 ? "over" : d === 0 ? "today" : d <= 7 ? "week" : "later";
}
const key = (x) => (dayText(x.due) ? x.due : "9");
export const sorted = (tasks, today) => [...tasks].sort((a, b) => GROUPS.indexOf(groupOf(a, today)) - GROUPS.indexOf(groupOf(b, today)) || (a.done || b.done ? b.done - a.done : key(a).localeCompare(key(b)) || a.text.localeCompare(b.text, "sl")));
export const waiting = (tasks, today) => sorted(tasks, today).filter((x) => ["over", "today"].includes(groupOf(x, today)));

const middle = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
export function placeOf(f) {
  if (f.type === "marker" || f.type === "circle") return f.coords;
  return f.type === "line" ? f.coords[Math.floor(f.coords.length / 2)] : middle(f.coords);
}
export function rowsOf(doc, { length, area }) {
  const names = new Map((doc?.layers || []).map((l) => [l.id, l.name])), first = doc?.layers?.[0]?.name || "";
  return (doc?.features || []).filter((f) => ["line", "area", "circle"].includes(f.type)).map((f) => ({ id: f.id, name: f.name || "", layer: names.get(f.layer) ?? first, kind: f.type, at: placeOf(f),
    len: f.type === "circle" ? 2 * Math.PI * f.radius : length(f.type === "area" ? [...f.coords, f.coords[0]] : f.coords), area: f.type === "area" ? area(f.coords) : f.type === "circle" ? Math.PI * f.radius ** 2 : null }));
}
export const sums = (rows) => ({ n: rows.length, len: rows.reduce((s, r) => s + (r.kind === "line" ? r.len : 0), 0), area: rows.reduce((s, r) => s + (r.area || 0), 0) });
export function byLayer(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.layer, [...(m.get(r.layer) || []), r]);
  return [...m].map(([layer, l]) => ({ layer, ...sums(l) }));
}

export function nearestItem(doc, [x, y], project, reach = 14) {
  let best = null, far = reach;
  const hidden = new Set((doc?.layers || []).filter((l) => l.visible === false).map((l) => l.id));
  for (const f of doc?.features || []) {
    if (hidden.has(f.layer)) continue;
    const p = (f.type === "marker" || f.type === "circle" ? [f.coords] : f.type === "area" ? [...f.coords, f.coords[0]] : f.coords).map(project);
    let d = p.length === 1 ? Math.hypot(p[0][0] - x, p[0][1] - y) : Infinity, ins = false;
    if (p.length === 1 && d < reach) d = Math.max(0, d - reach / 2);        // a point at the end of a line is meant when it is clicked
    for (let i = 1; i < p.length; i++) {
      const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      d = Math.min(d, Math.hypot(ax + t * dx - x, ay + t * dy - y));
      if ((ay > y) !== (p[i][1] > y) && x < (dx * (y - ay)) / dy + ax) ins = !ins;
    }
    if (f.type === "area" && ins) d = Math.min(d, reach * 0.9);          // a point or a line that lies in it is still nearer
    if (d < far) { far = d; best = f; }
  }
  return best;
}

export function csv(head, rows) {
  const cell = (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}
