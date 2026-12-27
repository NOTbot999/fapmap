// Less text in the panels of »Teren in voda« (user 21. 12.: "okno je nepregledno"): rare choices fold away under
// "Več možnosti ▾", long explanations hide behind a "?" button.
//
// Contract:
//   more(label, ...children) -> <details class="vt-more">   closed at first; remembers nothing
//   helpButton(label) -> {button, box}   the "?" button and the box it shows / hides (put your help into box)

import { h } from "/shell/dom.js";

if (typeof document !== "undefined" && !document.querySelector("style[data-vt-fold]")) {
  document.head.append(h("style", { dataset: { vtFold: "1" } }, `
.vt-more { margin: 6px 0; border-top: 1px solid rgba(255,255,255,0.12); padding-top: 4px; }
.vt-more > summary { cursor: pointer; font-size: 12px; opacity: 0.85; list-style: none; padding: 2px 0; }
.vt-more > summary::-webkit-details-marker { display: none; }
.vt-more[open] > summary { opacity: 1; }
.vt-help-btn { font: inherit; font-weight: 700; width: 26px; height: 26px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.3);
  background: rgba(255,255,255,0.08); color: inherit; cursor: pointer; padding: 0; }
.vt-help-btn.on { background: rgba(52,183,255,0.35); border-color: #34b7ff; }
.vt-help { font-size: 11px; line-height: 1.45; opacity: 0.9; margin: 6px 0; padding: 6px 8px; border-radius: 8px;
  background: rgba(255,255,255,0.06); }
.vt-help[hidden] { display: none; }
`));
}

export function more(label, ...children) {
  return h("details", { class: "vt-more" }, h("summary", {}, `${label} ▾`), ...children.filter(Boolean));
}

export function helpButton(label = "Pomoč") {
  const box = h("div", { class: "vt-help", hidden: true });
  const button = h("button", { type: "button", class: "vt-help-btn", title: label, "aria-expanded": "false",
    onclick: () => { box.hidden = !box.hidden; button.classList.toggle("on", !box.hidden); button.setAttribute("aria-expanded", String(!box.hidden)); } }, "?");
  return { button, box };
}
