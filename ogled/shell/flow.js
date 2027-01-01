// The contents of a wide window in columns (user 2026-12-23: "pametno urejanje … premakni jih v mrežo", not stretched).
// windows.js calls arrange() whenever a window is drawn or changes its size. A window wide enough for two columns gets
// its parts (sections, rows, cards) beside each other, read down the first column, then the next; a narrow one looks as
// its owner made it. Nothing is moved in the page: the parent becomes a grid with 1 px rows and every part gets its
// place in it, so it works for the panels of the mods as they are. data-no-flow on an element leaves it out,
// data-flow-col="300" says how wide a column of its parts has to be (the rows of 🧩 Modi).
// Tiles (layer pictures, colour cards, objects) keep their size and only change how many are in a row: shell.css "fw-win".
//
// Contract: arrange(win) lays the window out (cheap when nothing changed); release(win) puts it back.
//   pure, tested in node (tests/test_windows.py): columnsIn(width, col), balance(heights, n) -> column of each part

import { boxOf } from "./uisize.js";

export const COL = 250, COL_LIST = 175, GAP = 14;
const SETTLE = 1000;                             // ms: new contents are still being drawn, pictures come

export const columnsIn = (width, col) => Math.max(1, Math.floor((width + GAP) / (col + GAP)));

// parts in their order into at most n columns, the longest column as short as it can be
export function balance(heights, n) {
  const put = (max) => {
    const out = [];
    let c = 0, sum = 0;
    for (const x of heights) {
      if (sum > 0 && sum + x > max) { c += 1; sum = 0; }
      sum += x;
      out.push(c);
    }
    return out;
  };
  if (!heights.length) return [];
  let lo = Math.max(1, ...heights), hi = Math.max(lo, heights.reduce((a, x) => a + x, 0));
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (put(mid).at(-1) < n) hi = mid; else lo = mid;
  }
  return put(put(lo).at(-1) < n ? lo : hi);
}

const now = new WeakMap();                        // window -> {box, path, sig, n, cols, kids}
const ACTIVE = "button, input, select, textarea, a, details, canvas, img";
const kindOf = (el) => `${el.tagName}.${(el.getAttribute("class") || "").split(/\s+/)[0]}`;
const inFlow = (el) => {
  if (el.hidden) return false;
  const s = getComputedStyle(el);
  return s.display !== "none" && s.position !== "absolute" && s.position !== "fixed";
};
const partsOf = (el) => [...el.children].filter(inFlow);

function canFlow(el, parts) {
  if (["DETAILS", "FIELDSET", "TABLE", "SVG", "SELECT"].includes(el.tagName.toUpperCase()) || el.dataset.noFlow !== undefined) return false;
  const s = getComputedStyle(el);
  if (!(["block", "flow-root", "list-item"].includes(s.display) || (s.display === "flex" && s.flexDirection === "column"))) return false;
  if ([...el.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())) return false;
  if (parts.length < 3) return false;
  const inline = parts.map((p) => /^(inline|contents)/.test(getComputedStyle(p).display));
  return !parts.some((p, i) => i && inline[i] && inline[i - 1] && p.offsetTop < parts[i - 1].offsetTop + parts[i - 1].offsetHeight - 2);   // side by side
}

// how many parts stay on top over all columns: the window's title with ✕, tabs, what sticks there
const titled = (el) => el.classList.contains("fw-win") && !el.querySelector(":scope > .fw-gone");      // not when the title is in the bar (windows.js)
function topOf(parts, isWindow) {
  let top = isWindow ? 1 : 0;
  while (top < parts.length - 1 && (parts[top].matches("[role=tablist], [class*='-tabs']") || getComputedStyle(parts[top]).position === "sticky")) top += 1;
  return top;
}

// the element whose parts go into columns: the window itself, or the body that takes most of it
function boxIn(el, path) {
  path.push(el);
  const parts = partsOf(el), top = topOf(parts, titled(el));
  const high = parts.map((p, i) => (i < top ? 0 : p.offsetHeight)), sum = high.reduce((a, x) => a + x, 0);
  const i = high.findIndex((x) => x > sum * 0.55);
  if (i >= 0) {
    const deeper = [], box = boxIn(parts[i], deeper);
    if (box) { path.push(...deeper); return box; }
  }
  return canFlow(el, parts) ? el : null;
}

const watchKids = globalThis.ResizeObserver && new ResizeObserver((list) => {
  const seen = new Set();
  for (const { target } of list) { const win = target.closest(".fw-win"); if (win && now.has(win)) seen.add(win); }
  for (const win of seen) refresh(win);
});

// its contents changed: another part may take most of it now. Looked at as its owner made it, without the columns: the
// same contents always give the same answer, so this cannot go round and round
function refresh(win) {
  const f = now.get(win);
  if (!f) return;
  f.box?.classList.remove("fw-flow");
  const box = boxIn(win, []);
  if (box !== f.box) release(win);
  else if (f.n > 1) f.box?.classList.add("fw-flow");
  arrange(win);
}

export function release(win) {
  const f = now.get(win);
  if (!f) return;
  now.delete(win);
  drop(f);
}
function drop(f) {
  f.watch?.disconnect();
  for (const k of f.kids) { watchKids.unobserve(k); k.style.gridArea = ""; }
  f.box?.classList.remove("fw-flow");
  f.box?.style.removeProperty("--fw-n");
}

function isList(parts) {                          // many alike (a legend, a list of names): the most common kind, or null
  const count = new Map();
  for (const p of parts) count.set(kindOf(p), (count.get(kindOf(p)) || 0) + 1);
  const [kind, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [];
  return n > 4 && n >= parts.length * 0.7 ? kind : null;
}

// many tiles need the whole width: more of them in a row, not a long column (a section to open stays in its column)
function isTiles(p) {
  return p.tagName !== "DETAILS" && [p, ...p.children].some((el) => {
    if (el.childElementCount < 9) return false;
    const s = getComputedStyle(el);
    return s.display === "grid" || (s.display === "flex" && s.flexWrap === "wrap");
  });
}

// a title or a label stays with what is under it, a bare slider with its scale
function goesWithNext(p, next) {
  if (!next) return false;
  if (p.matches("input[type=range]")) return next.offsetHeight <= 24 && !next.matches(ACTIVE) && !next.querySelector(ACTIVE);
  return p.offsetHeight <= 30 && !p.matches(ACTIVE) && !p.querySelector(ACTIVE);
}

export function arrange(win) {
  let f = now.get(win);
  if (win.clientWidth < 2 * COL_LIST) { release(win); return; }
  if (!f || (f.box && (!f.box.isConnected || !win.contains(f.box)))) {
    if (f) release(win);
    const path = [], box = boxIn(win, path);
    f = { box, path, sig: "", n: 0, cols: [], kids: [], seen: new WeakSet() };
    now.set(win, f);
    // its owner draws it anew or shows a part: before the next picture on the screen (a change deeper inside only
    // changes heights: watchKids)
    f.watch = new MutationObserver(() => refresh(win));
    for (const el of box ? path : [win, ...win.children]) f.watch.observe(el, { childList: true });
    if (!box) for (const el of (f.kids = [...win.children])) watchKids.observe(el);      // nothing in it yet
  }
  const { box } = f;
  if (!box) return;
  const parts = partsOf(box), list = isList(parts), cs = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const n = columnsIn(width, Number(box.dataset.flowCol) || (list ? COL_LIST : COL));
  for (const k of f.kids) if (!parts.includes(k)) { watchKids.unobserve(k); k.style.gridArea = ""; }
  for (const k of parts) if (!f.kids.includes(k)) watchKids.observe(k);
  f.kids = parts;
  for (const k of box.children) if (!f.seen.has(k)) { f.seen.add(k); f.watch.observe(k, { attributes: true, attributeFilter: ["hidden", "class", "style"] }); }
  if (n < 2 || parts.length < 3) {
    if (f.n > 1) { box.classList.remove("fw-flow"); for (const k of parts) k.style.gridArea = ""; }
    f.n = 1;
    f.watch.takeRecords();
    return;
  }
  if (!box.classList.contains("fw-flow")) {
    f.rowGap = cs.display === "flex" ? parseFloat(cs.rowGap) || 0 : 0;
    box.classList.add("fw-flow");
  }
  if (f.n !== n) box.style.setProperty("--fw-n", n);

  // on top over all columns, also the title of a list
  let top = 0;
  if (list) while (top < parts.length && kindOf(parts[top]) !== list) top += 1;
  else top = topOf(parts, box === win && titled(win));
  const units = [];
  for (let i = top; i < parts.length; i += 1) {
    const u = [parts[i]];
    while (!list && goesWithNext(parts[i], parts[i + 1])) u.push(parts[(i += 1)]);
    units.push(u);
  }
  const high = new Map(parts.map((p) => {
    const s = getComputedStyle(p);
    return [p, Math.ceil(boxOf(p).height + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0) + f.rowGap)];
  }));
  const wide = units.map((u) => !list && isTiles(u.at(-1)));
  const sig = `${n}|${units.map((u, i) => (wide[i] ? "=" : "") + u.map(kindOf).join("+")).join(",")}`;
  if (sig !== f.sig) f.since = performance.now();
  if (sig !== f.sig || performance.now() - f.since < SETTLE) {      // later (a section opened or closed) the rest stays in its column
    f.sig = sig;
    f.cols = [];
    for (let i = 0; i < units.length;) {          // the parts between two wide ones share the columns
      if (wide[i]) { f.cols.push(-1); i += 1; continue; }
      let j = i;
      while (j < units.length && !wide[j]) j += 1;
      f.cols.push(...balance(units.slice(i, j).map((u) => u.reduce((a, p) => a + high.get(p), 0)), n));
      i = j;
    }
  }
  f.n = n;
  let row = 1;
  const sticky = [];
  for (const p of parts.slice(0, top)) {
    if (getComputedStyle(p).position === "sticky") sticky.push([p, row]);
    place(p, `${row} / 1 / span ${Math.max(1, high.get(p))} / -1`);
    row += high.get(p);
  }
  const ends = new Array(n).fill(row);
  units.forEach((u, i) => {
    const c = f.cols[i];
    if (c < 0) {
      row = Math.max(...ends);
      for (const p of u) { place(p, `${row} / 1 / span ${Math.max(1, high.get(p))} / -1`); row += high.get(p); }
      ends.fill(row);
      return;
    }
    for (const p of u) { place(p, `${ends[c]} / ${c + 1} / span ${Math.max(1, high.get(p))} / ${c + 2}`); ends[c] += high.get(p); }
  });
  const last = Math.max(...ends);
  for (const [p, r] of sticky) place(p, `${r} / 1 / ${Math.max(last, r + 1)} / -1`);      // it sticks inside its own area only
  f.watch.takeRecords();                          // the places just set are not a change by the owner
}
const place = (el, area) => { if (el.dataset.fwArea !== area || !el.style.gridArea) { el.dataset.fwArea = area; el.style.gridArea = area; } };
