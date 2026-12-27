// The document of the mod »Vlaki« (GET /api/vlaki/data, © Slovenske železnice, NAP) for other mods.
//
// Contract:
//   askTrains() -> Promise<doc>      kept for this page; throws an Error with .status (404 = the mod Vlaki is not installed or has no timetable)
//   runs(doc, "yyyymmdd") -> Set of the services that run on that day (pure)
//   ymdOf(date) -> "yyyymmdd"
let kept = null;
export function askTrains() {
  return (kept ||= fetch("/api/vlaki/data").then(async (r) => { const d = r.ok ? await r.json() : null; if (!d?.trips) throw Object.assign(new Error(`vlaki ${r.status}`), { status: r.status }); return d; }).catch((e) => { kept = null; throw e; }));
}
export const ymdOf = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
export function runs(doc, ymd) { const t = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6))), k = (t.getUTCDay() + 6) % 7; return new Set(Object.entries(doc.services).filter(([, [days, a, b, plus, minus]]) => plus.includes(ymd) || (days[k] === "1" && ymd >= a && ymd <= b && !minus.includes(ymd))).map(([id]) => id)); }
