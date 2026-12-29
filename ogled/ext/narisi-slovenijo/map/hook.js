// »Nariši Slovenijo« on the map (host "map"): a mod of the collection Igrišče Slovenija; its frame is web/shared/modkit.js.
// An app older than that frame gets a message instead of the tool.
export async function attach(host) {
  try {
    // the free sheet and the common layer need the server of the app; in the viewer of the site there are the two layers (shell/hook.js) and the game on its own page
    if ((await host.api.get("/api/workshop/mods?local=1").catch(() => null))?.viewer) return;
    const [K, { make }] = await Promise.all([import("/shared/modkit.js"), import("./tool.js")]);
    if (!document.querySelector("link[data-narisi-slovenijo]")) document.head.append(K.h("link", { rel: "stylesheet", href: new URL("./risba.css", import.meta.url).href, dataset: { narisiSlovenijo: "1" } }));
    K.mapTool(host, { id: "narisi-slovenijo", icon: "✏️", key: "narisislovenijo", make });
  } catch (e) { console.error("narisi-slovenijo", e); host.toast(host.t("narisislovenijo.old_app")); }
}
