// »Hrib na polici« on the map (host "map"): a mod of the collection Atelje Slovenija (docs/IDEJE_100_MODOV.md 4); its frame is web/shared/modkit.js.
// An app older than that frame gets a message instead of the tool.
export async function attach(host) {
  try {
    const [K, { make }] = await Promise.all([import("/shared/modkit.js"), import("./tool.js")]);
    const T = (k) => host.t(`hribnapolici.${k}`);
    let inner = null;
    const tool = K.mapTool(host, { id: "hrib-na-polici", icon: "🖨️", key: "hribnapolici", make: (M) => (inner = make(M)) });
    host.view.addShapeTool?.({ id: "hrib-na-polici", kind: "area", label: `🖨️ ${T("title")}`, title: T("area_tip"), run: ({ coords }) => { tool.open(); inner?.area(coords); } });
  } catch (e) { console.error("hrib-na-polici", e); host.toast(host.t("hribnapolici.old_app")); }
}
