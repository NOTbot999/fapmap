// »Razglednica« on the map (host "map"): a place as a poster; its frame is web/shared/modkit.js. An app older than that frame gets a message instead of the tool.
export async function attach(host) {
  try {
    const [K, { make }] = await Promise.all([import("/shared/modkit.js"), import("./tool.js")]);
    if (!document.getElementById("rz-css")) document.head.append(Object.assign(document.createElement("link"), { id: "rz-css", rel: "stylesheet", href: "/ext/razglednica/map/razglednica.css" }));
    K.mapTool(host, { id: "razglednica", icon: "🌆", key: "razglednica", make, beside: true });
  } catch (e) { console.error("razglednica", e); host.toast(host.t("razglednica.old_app")); }
}
