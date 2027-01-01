// »Mapa projekta« on the map (host "map"); its window is made by web/shared/modkit.js.
export async function attach(host) {
  try {
    const [K, { make }] = await Promise.all([import("/shared/modkit.js"), import("./tool.js")]);
    if (host.signal?.aborted) return;
    K.mapTool(host, { id: "mapa-projekta", icon: "🗂️", key: "projekt", make });
  } catch (e) { console.error("mapa-projekta", e); host.toast(host.t("projekt.old_app")); }
}
export function detach() {}
