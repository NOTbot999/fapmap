// The row of one mod in the window 🧩 Modi (user 28. 12. 2026, the approved sketches): picture, name, under it only the kind of the mod (JavaScript, sloj, točke, teren), the switch
// and ▼ that opens it downwards. The buttons, and through which collection it runs, come with the open row; only a game has its button always. It only draws: what a click does, and what is known
// about the mod, comes from its owner (collections.js). The same element stays while the list is drawn again, so a tool in it is never disturbed.
//
// Contract:
//   modRow(id) -> <article class="mrow"> with
//     .paint({row, on, open, title, via, note, error, busy, toggle(), flip(button), acts: [{id, icon, text, hint, run(button), danger, off, on, end}]})
//           note: a line that is always seen (the terrain: how precise it is drawn);  row: a record of GET /api/workshop/mods; acts: small buttons, end = on the right side
//     .sw         the switch: .checked and .disabled as of a tick box
//     .act(id)    the button of an action, or null
//     .ask(...nodes)   a question under the buttons; without nodes it goes
//     .body       the place under the row for what it opens (modopen.js)
//   techLine(row, ...more) -> the line under the name: the kind of the mod, and more words (📦 Moji modi uses it too)

import { h, clear } from "../shell/dom.js";
import { framed, kindOf } from "./modframe.js";
import { previewSrc } from "../library/mods.js";
import { techOf } from "./modgroups.js";
import { t } from "./texts.js";

// the pictures of hundreds of rows come when a row comes into sight
const soon = globalThis.IntersectionObserver ? new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { soon.unobserve(e.target); e.target.draw?.(); } }, { rootMargin: "300px" }) : null;
const later = (el, draw) => { if (!soon) { draw(); return; } el.draw = draw; soon.observe(el); };

export const techLine = (row, ...more) => h("small", { class: "mrow-tech" }, h("span", { class: `mrow-kind ${techOf(row)}`, dataset: { tech: techOf(row) } }, t(`modi.tech.${techOf(row)}`)), ...more.filter(Boolean).map((x) => h("span", {}, x)));

export function modRow(id) {
  let p = null, seen = "", drawn = "";
  const pic = h("span", { class: "mrow-pic", "aria-hidden": "true" }), words = h("span", { class: "mrow-text" });
  const name = h("button", { type: "button", class: "mrow-name", dataset: { open: id }, onclick: () => p.toggle() }, words);
  const sw = h("button", { type: "button", class: "mrow-sw", role: "switch", dataset: { sw: id }, onclick: () => p.flip(sw) });
  const arrow = h("button", { type: "button", class: "mrow-arrow", dataset: { arrow: id }, onclick: () => p.toggle() });
  const acts = h("div", { class: "mrow-acts" }), ask = h("div", { class: "mrow-ask", hidden: true }), body = h("div", { class: "mrow-body", hidden: true });
  const el = h("article", { class: "mrow", dataset: { card: id, noFlow: "" } }, h("div", { class: "mrow-top" }, pic, name, sw, arrow), acts, ask, body);
  let on = false;
  Object.defineProperty(sw, "checked", { get: () => on, set(v) { on = !!v; sw.setAttribute("aria-checked", String(on)); } });

  el.paint = (next) => {
    p = next;
    const { row } = p, src = previewSrc(row), now = JSON.stringify([p.on, p.open, p.title, techOf(row), p.via, p.note, p.error, p.busy, row.icon, src, p.acts.map((a) => [a.id, a.icon, a.text, !!a.off, !!a.on])]);
    if (!sw.disabled) sw.checked = p.on;
    if (now === seen) return;
    seen = now;
    const held = el.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    el.className = `mrow${p.on ? " on" : " off"}${p.open ? " open" : ""}`;
    el.dataset.kind = kindOf(row);
    if (p.busy) name.setAttribute("aria-busy", "true"); else name.removeAttribute("aria-busy");
    clear(words).append(...[h("b", {}, p.title), techLine(row), p.note ? h("small", {}, p.note) : null, p.via && p.open ? h("small", { class: "mrow-via" }, p.via) : null, p.error ? h("small", { class: "bad" }, p.error) : null].filter(Boolean));
    for (const [b, k] of [[name, "more"], [arrow, "more"]]) { b.setAttribute("aria-expanded", String(p.open)); b.title = t(`modi.${p.open ? "less" : k}`); }
    arrow.textContent = p.open ? "▲" : "▼";
    arrow.setAttribute("aria-label", `${arrow.title}: ${p.title}`);
    sw.setAttribute("aria-label", p.title);
    sw.title = t(`modi.switch_${p.on ? "off" : "on"}`, { name: p.title });
    const button = (a) => h("button", { type: "button", class: `mrow-act${a.icon && !a.text ? " i" : ""}${a.danger ? " danger" : ""}${a.on ? " on" : ""}`, title: a.hint || null, "aria-label": `${a.hint || a.text}: ${p.title}`, dataset: { act: a.id, mod: id }, disabled: a.off || null,
      onclick: (e) => p.acts.find((x) => x.id === a.id)?.run(e.currentTarget) }, [a.icon, a.text].filter(Boolean).join(" "));
    const left = p.acts.filter((a) => !a.end), right = p.acts.filter((a) => a.end);
    clear(acts).append(...[left.length ? h("span", { class: "mrow-grp" }, left.map(button)) : null, right.length ? h("span", { class: "mrow-grp end" }, right.map(button)) : null].filter(Boolean));
    acts.hidden = !p.acts.length;
    const look = JSON.stringify([src, row.icon, el.dataset.kind]);
    if (look !== drawn) {
      drawn = look;
      later(pic, () => clear(pic).append(framed(p.row, { src: previewSrc(p.row), icon: p.row.icon || "🧩", size: 40 })));
    }
    if (held) el.act(held)?.focus({ preventScroll: true });
  };
  el.sw = sw;
  el.body = body;
  el.ask = (...nodes) => { clear(ask).append(...nodes.filter(Boolean)); ask.hidden = !ask.childNodes.length; };
  el.act = (k) => [...acts.querySelectorAll("button")].find((b) => b.dataset.act === k) || null;
  return el;
}
