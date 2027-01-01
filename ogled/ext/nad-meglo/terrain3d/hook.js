// The mod »Nad meglo« in Slovenija 3D (docs/EXTENSIONS.md, host "terrain3d"; docs/NACRT_22_MODOV.md 61): the ☁️ rail
// button opens the panel (nadmeglo.js). Nothing is asked from the internet and nothing is drawn until then.
// 🤖 Franc drives it with "fapmap:mod-command" {id: "nad-meglo", cmd: open | close | now | level {value} | density {value: %} | off}.
// The weather reader is a part of the core (web/shared/weather.js, 24. 12. 2026): an older app gets a message instead.
//
// Contract: attach(host) -> {nadmeglo: Promise<tool | null>}

export function attach(host) {
  const T = (k) => host.t(`nadmeglo.${k}`);
  let why = "old_app";
  const ready = import("/shared/weather.js").then(async (W) => {
    why = "broken";
    const { createNadMeglo } = await import("./nadmeglo.js");
    return host.signal?.aborted ? null : createNadMeglo(host, W);
  }).catch((err) => { if (!host.signal?.aborted) console.error("nad-meglo", err); return null; });
  const use = (fn) => ready.then((tool) => { if (tool) fn(tool); else host.toast(T(why)); });
  // a part of ⛰ 3D teren → Okolje (host.addPanelTool, 24. 12. 2026); an older app has only the button in the column
  const button = { id: "nad-meglo", text: "☁️", label: T("rail") };
  if (!host.addPanelTool?.({ ...button, tab: "env", near: "fog", open: () => use((n) => n.open()), close: () => use((n) => n.close()) })) host.addRailButton({ ...button, onClick: () => use((n) => n.toggle()) });
  window.addEventListener("fapmap:mod-command", (e) => {
    const d = e.detail || {};
    if (d.id !== "nad-meglo") return;
    const v = parseFloat(String(d.args?.value ?? "").replace(",", "."));
    if (d.cmd === "open") use((n) => n.open());
    else if (d.cmd === "close") use((n) => n.close());
    else if (d.cmd === "now") use((n) => { n.open({ ask: false }); n.now(); });
    else if (d.cmd === "level" && Number.isFinite(v)) use((n) => { n.open({ ask: false }); n.setHand(v); });
    else if (d.cmd === "density" && Number.isFinite(v)) use((n) => { n.setDensity(v); n.open(); });     // sets no fog itself: the estimate may be asked
    else if (d.cmd === "off") use((n) => n.show(false));
  }, { signal: host.signal });
  if (host.test) ready.then((n) => { globalThis.__nadmeglo = n; });
  return { nadmeglo: ready };
}

// off: the host undoes what it saw (web/shared/modscope.js), the rest is undone where it is made (host.own)
export function detach() { delete globalThis.__nadmeglo; }
