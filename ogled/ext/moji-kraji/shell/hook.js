// The mod »Moji kraji« for the whole page (docs/EXTENSIONS.md, host "shell"): a command "open" that comes before the map was
// first opened opens the map and waits in globalThis.__mojiKrajiCmd until the map part (map/hook.js) takes it.
//
// Contract: attach({bus}) -> undefined

export function attach({ bus, signal }) {
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== "moji-kraji" || globalThis.__mojiKrajiMap) return;
    globalThis.__mojiKrajiCmd = d.cmd === "open" ? { cmd: "open", args: d.args || {} } : null;
    if (d.cmd === "open") bus.emit("view:open", { view: "map" });
  }, { signal });                                      // off with the mod (docs/EXTENSIONS.md)
}

export function detach() { delete globalThis.__mojiKrajiCmd; }
