// Small form parts for the 3D panels (built with h(): text from data is never parsed as HTML).
import { h } from "../shell/dom.js";


export function slider({ label, min, max, step = 1, value, fmt = (v) => v, onInput, onChange }) {
  const out = h("span", { class: "val" }, fmt(value));
  const input = h("input", { type: "range", min, max, step, value });
  input.addEventListener("input", () => { out.textContent = fmt(+input.value); onInput?.(+input.value); });
  if (onChange) input.addEventListener("change", () => onChange(+input.value));
  const el = h("label", { class: "t3-row" }, h("span", { class: "lab" }, label, out), input);
  el.set = (v) => { input.value = v; out.textContent = fmt(v); };
  return el;
}

export function check({ label, value, onChange }) {
  const input = h("input", { type: "checkbox" });
  input.checked = !!value;
  input.addEventListener("change", () => onChange(input.checked));
  const el = h("label", { class: "t3-check" }, input, " ", label);
  el.set = (v) => { input.checked = !!v; };
  return el;
}

export function select({ label, options, value, onChange }) {
  const sel = h("select", {}, options.map(([v, text]) => h("option", { value: v }, text)));
  sel.value = String(value);
  sel.addEventListener("change", () => onChange(sel.value));
  const el = h("label", { class: "t3-row" }, h("span", { class: "lab" }, label), sel);
  el.set = (v) => { sel.value = String(v); };
  return el;
}

export const section = (title) => h("div", { class: "t3-sec" }, title);

// A collapsible section: a header button (▸ closed / ▾ open, Enter or Space toggles it) over a body.
// fold({title, open, onToggle(open)}, ...children) -> element with .setOpen(v) and .body
let foldN = 0;
export function fold({ title, open = false, onToggle }, ...children) {
  const id = `t3-fold-${++foldN}`;
  const arrow = h("span", { class: "arr", "aria-hidden": "true" });
  const head = h("button", { type: "button", class: "t3-sec t3-fold-head", "aria-controls": id }, arrow, title);
  const body = h("div", { class: "t3-fold-body", id, role: "group" }, ...children);
  const el = h("section", { class: "t3-fold" }, head, body);
  el.body = body;
  el.setOpen = (v) => {
    body.hidden = !v;
    head.setAttribute("aria-expanded", String(!!v));
    arrow.textContent = v ? "▾" : "▸";
    el.classList.toggle("open", !!v);
  };
  head.addEventListener("click", () => { const v = body.hidden; el.setOpen(v); onToggle?.(v); });
  el.setOpen(open);
  return el;
}
