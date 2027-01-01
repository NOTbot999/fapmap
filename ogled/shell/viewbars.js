// The two rows of buttons over the views: the views at the top (shell.js) and the camera of Slovenija 3D (terrain3d/panel.js). Both are
// shown, hidden and thinned out in the same way, in Nastavitve (uisettings.js); the gear there is never hidden, so a hidden row comes back.
//
// Contract (ui = state "settings".ui):
//   CAMS                       ids of the camera buttons, as in the row
//   barState(ui, bar) -> {off, hidden: Set}      bar = "views" | "cam"; off = the whole row is switched off
//   flipBar(ui, bar) / flipButton(ui, bar, id) -> the changed part of ui
//   camShown(ui) -> boolean    the camera row is seen: switched on and at least one of its buttons
//   camTop(ui) -> boolean      the camera row stands right under the row of views (ui.camTop), else at the bottom
//   fitCam(el, ui)             the camera row el (its buttons carry data-cam) as the settings say

const KEYS = { views: ["pillHidden", "hiddenViews"], cam: ["camHidden", "hiddenCams"] };
export const CAMS = ["free", "orbit", "noclip", "overview", "low"];

export function barState(ui, bar) {
  const [off, hidden] = KEYS[bar], ids = ui?.[hidden];
  return { off: !!ui?.[off], hidden: new Set(Array.isArray(ids) ? ids : []) };
}

export const flipBar = (ui, bar) => ({ [KEYS[bar][0]]: !barState(ui, bar).off });

export function flipButton(ui, bar, id) {
  const { hidden } = barState(ui, bar);
  if (!hidden.delete(id)) hidden.add(id);
  return { [KEYS[bar][1]]: [...hidden] };
}

export function camShown(ui) {
  const { off, hidden } = barState(ui, "cam");
  return !off && CAMS.some((id) => !hidden.has(id));
}

export const camTop = (ui) => ui?.camTop === true;

export function fitCam(el, ui) {
  const { hidden } = barState(ui, "cam");
  for (const b of el.children) b.hidden = hidden.has(b.dataset.cam);
  el.hidden = !camShown(ui);
  el.classList.toggle("top", camTop(ui));
}
