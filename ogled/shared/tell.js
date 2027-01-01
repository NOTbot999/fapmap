// A mod has something to tell the user: Franc says it when he is there (window event "fapmap:say", docs/EXTENSIONS.md), else a small window at the bottom right.
// More of these windows stand one above the other.
//
// Contract: const said = tell({from: "<mod id>", text, buttons: [{label, run}], view?})      a click on a button closes it and runs run()
//           said.close()      takes it away wherever it is
import { h } from "/shell/dom.js";

const STACK = "fap-tell";
function stack() {
  let el = document.getElementById(STACK);
  if (!el) document.body.append(el = h("div", { id: STACK, style: "position:fixed;right:16px;bottom:48px;z-index:9000;display:flex;flex-direction:column;gap:10px;align-items:flex-end;pointer-events:none" }));
  return el;
}
export function tell({ from, text, buttons, view }) {
  let box = null, over = false;
  const gone = () => { const s = box?.parentElement; box?.remove(); box = null; if (s && !s.firstChild) s.remove(); };
  function here() {
    if (over || box) return;
    box = h("div", { role: "status", dataset: { tell: from }, style: "max-width:360px;padding:12px 14px;border-radius:12px;background:#132032f2;color:#fff;box-shadow:0 4px 18px #0008;font:14px/1.4 system-ui;pointer-events:auto" }, h("div", {}, text),
      h("div", { style: "display:flex;gap:8px;margin-top:10px;flex-wrap:wrap" }, ...buttons.map((b) => h("button", { type: "button", class: "m-btn", onclick: () => { over = true; gone(); b.run?.(); } }, b.label))));
    stack().append(box);
  }
  const asked = { from, text, buttons, ...(view ? { view } : {}), back: here };
  const e = new CustomEvent("fapmap:say", { detail: asked, cancelable: true });
  window.dispatchEvent(e);
  if (!e.defaultPrevented) here();
  return { close() { over = true; asked.close?.(); gone(); } };
}
