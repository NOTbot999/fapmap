// The commands of »Časovni stroj« (🤖 Franc and any part of the page: window event "fapmap:mod-command"
// {id: "casovni-stroj", cmd, args}, hook.js; their words are in sl.json casovni.franc.commands).
//
// Contract: await runCommand(C, cmd, args) -> true when done, false when the command or its args are unknown
//   C: the 3D tool (casovni3d.js): open(), close(), panel() -> the shared panel (set, analyse, prefs)
//   pickYear(years, args) -> the year's id or null (pure; node test)

const MODES = ["cel", "zavesa", "preliv"];

export function pickYear(years, { id, year } = {}) {
  if (id) return years.some((y) => y.id === id) ? id : null;
  const n = parseInt(String(year ?? ""), 10);
  if (!Number.isFinite(n)) return null;
  const hit = years.find((y) => y.from === n) || years.find((y) => y.from <= n && n <= y.to)
    || [...years].sort((a, b) => Math.abs(a.mid - n) - Math.abs(b.mid - n))[0];
  return hit ? hit.id : null;
}

export async function runCommand(C, cmd, args = {}) {
  if (cmd === "close") { C.close(); return true; }
  if (!["open", "year", "mode", "count", "stories"].includes(cmd)) return false;
  await C.open();
  const P = C.panel();
  if (!P) return false;
  if (cmd === "year") {
    const id = pickYear(C.years(), args);
    if (!id) return false;
    P.set({ year: id });
  } else if (cmd === "mode") {
    if (!MODES.includes(args.mode)) return false;
    P.set({ mode: args.mode });
  } else if (cmd === "count") {
    const p = C.middle();
    if (!p) return false;
    await P.analyse(p);
  } else if (cmd === "stories") {
    P.set({ showStories: args.show !== false });
  }
  return true;
}
