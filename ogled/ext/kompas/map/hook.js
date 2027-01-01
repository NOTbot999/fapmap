// The mod »Kompas« on the map (host "map"): the map lies with true north up, so there is only a small mark; if the map ever turns
// (map.getBearing and its event "rotate"), the mark turns with it. The switch and the size stand in ⚙ Nastavitve.
// Contract: attach(ctx) -> {el}
import { h } from "/shell/dom.js";
import { makePanel } from "/map/panel.js";
import { prefs, settings } from "../shared/prefs.js";
import { style, under } from "../shared/place.js";

const ARROW = (s) => `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="rgb(12 20 32 / .8)" stroke="#f2f6fb" stroke-opacity=".35"/>
  <path d="M20 4.5l5 9.5h-10z" fill="#ff8a4c"/><text x="20" y="30.5" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="16" font-weight="700" fill="#f2f6fb">${s}</text></svg>`;

export function attach(ctx) {
  const { view, map, t } = ctx, P = prefs(ctx), host = view.el || map.getContainer().parentElement;
  const el = h("div", { class: "kompas-north", id: "kompas-north", role: "img", "aria-label": t("kompas.north"), hidden: true });
  el.innerHTML = ARROW(t("kompas.sides").split(" ")[0]);
  style();
  host.append(el);
  const spot = under(host, el, ctx.signal), arrow = el.firstElementChild;
  const show = () => { el.hidden = !P.S.on; el.style.width = el.style.height = `${Math.round(34 * P.S.size / 100)}px`; spot.place(); };
  const rotate = () => { arrow.style.transform = `rotate(${map.getBearing?.() || 0}deg)`; };
  map.on("rotate", rotate);
  rotate();

  const panel = makePanel({ id: "kompas", title: t("kompas.title") }), set = settings(P, t), offs = [P.watch(show), set.off];
  panel.body.append(set.el);
  view.panelHost.append(panel.el);
  view.panels.set("kompas", panel);
  const button = { id: "kompas", text: "🧭", label: t("kompas.title") };
  if (!ctx.addPanelTool?.({ ...button, panel, in: "settings", open: () => panel.open() })) view.fab.add({ ...button, onClick: () => (panel.isOpen() ? panel.close() : panel.open()) });      // an older app: a button of its own
  ctx.own(() => { for (const off of offs) off(); });
  show();
  return { el };
}
export function detach() {}
