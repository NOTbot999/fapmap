// »Opravila in meritve« on the map (host "map"); its window is made by web/shared/modkit.js. A command that came before the map was opened waits in
// globalThis.__opravilaCmd (shell/hook.js).
export async function attach(host) {
  try {
    const [K, { make }] = await Promise.all([import("/shared/modkit.js"), import("./tool.js")]);
    if (host.signal?.aborted) return;
    K.mapTool(host, { id: "opravila-meritve", icon: "☑️", key: "opravila", make });
    const run = (o) => window.dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id: "opravila-meritve", cmd: "add", args: { coords: o.coords } } }));
    for (const kind of ["line", "area"]) host.view.addShapeTool({ id: `opravila-${kind}`, kind, label: `☑️ ${host.t("opravila.task")}`, title: host.t("opravila.task_tip"), run });
    globalThis.__opravilaMap = true;
    const wait = globalThis.__opravilaCmd;
    globalThis.__opravilaCmd = null;
    if (wait) window.dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: wait }));
  } catch (e) { console.error("opravila-meritve", e); host.toast(host.t("opravila.old_app")); }
}
export function detach() { delete globalThis.__opravilaMap; }
