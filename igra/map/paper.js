// The sheet of »Nariši Slovenijo«: a blank paper, drawn on with the mouse, a pen or a finger. Places are metres D96/TM. The mod (over the map) and the game (in the app and
// on the site) use the same one, so nothing here comes from the app.
//
// Contract:
//   const P = createPaper({parent, words: {sheet, in, out, whole}, onStroke(points), onUndo(), room?() -> {left, right, top, low} (px kept free), button? (class of the buttons), still? (a map to look at only: no buttons, no hand)});
//   P.show() / P.hide();   P.drop()
//   P.draw(fn)      fn({line(points, {colour, width, closed, dash, alpha, halo}), area(points, {colour, alpha, hatch}), dot(point, {colour, r, text, shape: "dot"|"peak"|"lake", ring}), circle(point, metres, {colour}), text(line, words, {colour, alpha})})
//        is what stands on the sheet; called again at every change of the view
//   P.pen = {on, dot, colour, dash}      on: the hand draws; dot: a click gives one point
//   P.paint();   P.look(box | null) shows a part of the sheet (null = all of it) and makes it the view of the button ⤢;   P.whole() goes back to it
//   P.sees(points) -> bool      all of them are in the shown part of the sheet
//   P.refit()      the free room (room) has changed: fits the sheet in again, if the player has not moved it
//   h(tag, {props, onclick …}, ...kids) -> element
//   STYLE[kind of a thing] = {colour, dash, shape, hatch}: a colour AND a pattern for everything, so nobody has to tell them apart by colour alone
// The wheel, + − and two fingers zoom; the right or the middle button (or the hand when the pen is off) and two fingers move the sheet.
export const FRAME = [370000, 28000, 630000, 198000];
export const STYLE = {
  reka: { colour: "#1f5fd0", dash: [] }, breg: { colour: "#1f5fd0", dash: [], hatch: 1 }, jezero: { colour: "#1f5fd0", shape: "lake" }, meja: { colour: "#d1242f", dash: [13, 6, 2, 6] },
  mesto: { colour: "#1a7f37", shape: "dot" }, vrh: { colour: "#d96b00", shape: "peak" }, gore: { colour: "#d96b00", dash: [2, 7], hatch: 2 }, obcina: { colour: "#7b3fa0", dash: [9, 7] },
};
export const styleOf = (key) => STYLE[key.split(":")[0]];

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null) continue; if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (k === "class") el.className = v; else if (["hidden", "disabled", "checked", "value"].includes(k)) el[k] = v; else el.setAttribute(k, v); }
  el.append(...kids.filter((x) => x !== null && x !== undefined)); return el;
}
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function createPaper({ parent, words, onStroke, onUndo, room: free = null, button = "mk-btn", still = false }) {
  const b = (text, title, onclick) => h("button", { type: "button", class: button, title, "aria-label": title, onclick }, text);
  const canvas = h("canvas", { ...(still ? {} : { tabindex: "0" }), role: "img", "aria-label": words.sheet }), el = h("div", { class: "nsl-paper", hidden: true }, canvas, still ? "" :
    h("div", { class: "nsl-zoom" }, b("+", words.in, () => zoom(1.4)), b("−", words.out, () => zoom(1 / 1.4)), b("⤢", words.whole, () => P.whole())));
  const g = canvas.getContext("2d"), fingers = new Map();
  let W = 0, H = 0, Z = 1, view = { k: 0.004, x: 0, y: 0 }, content = () => {}, held = null, two = null, own = true, home = FRAME;      // px of the window; Z: how much larger the user wants the text (Aa); own: the view follows the size of the window
  const px = ([e, n]) => [(e - view.x) * view.k, (view.y - n) * view.k], place = (x, y) => [view.x + x / view.k, view.y - y / view.k];
  // in the app the panel of the mod stands on the left, the buttons of the map on the right
  const margins = () => free?.() || (W > 800 * Z ? { left: 385 * Z, right: 75 * Z, top: 60 * Z, low: 20 } : { left: 12, right: 12, top: 60 * Z, low: 20 });
  function fitTo(box) {
    const { left, right, top, low } = margins(), w = Math.max(80, W - left - right), t = Math.max(80, H - top - low), k = Math.min(w / (box[2] - box[0]), t / (box[3] - box[1]));
    view = { k, x: (box[0] + box[2]) / 2 - (left + w / 2) / k, y: (box[1] + box[3]) / 2 + (top + t / 2) / k };
  }
  function size() {
    if (el.hidden) return;
    const r = el.getBoundingClientRect(), q = window.devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    // a panel beside the sheet that grows does not move what the player is looking at
    const at = W ? place(W / 2, H / 2) : null;
    W = r.width; H = r.height; Z = canvas.currentCSSZoom || 1; canvas.width = Math.round(W * q); canvas.height = Math.round(H * q); g.setTransform(q, 0, 0, q, 0, 0);
    if (own || !at) fitTo(home); else { view.x = at[0] - W / 2 / view.k; view.y = at[1] + H / 2 / view.k; }
    P.paint();
  }
  const limit = (k) => Math.max(0.0006, Math.min(0.4, k));
  function zoom(f, x = W / 2, y = H / 2) {
    const at = place(x, y), k = limit(view.k * f);
    view = { k, x: at[0] - x / k, y: at[1] + y / k }; own = false; P.paint();
  }
  const path = (p, closed) => { g.beginPath(); p.forEach((q, i) => { const [x, y] = px(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); if (closed) g.closePath(); };
  let taken = [];        // the boxes of the names already written in this picture
  const free4 = (x, y, w) => x > 4 && x + w < W - 4 && y > 14 * Z && y < H - 6 && !taken.some(([a, b, c, d]) => x < c + 3 && x + w > a - 3 && y - 12 * Z < d && y + 4 > b);
  const tools = {
    line(p, { colour = "#111", width = 2, closed = false, dash = [], alpha = 1, halo = 0 } = {}) {
      if (p.length < 2) return;
      g.save(); g.globalAlpha = alpha; g.lineJoin = g.lineCap = "round"; path(p, closed);
      if (halo) { g.strokeStyle = "#fff"; g.lineWidth = width + 2 * halo; g.stroke(); }
      g.strokeStyle = colour; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.restore();
    },
    // hatch: 1 lying lines (water), 2 leaning ones (mountains)
    area(p, { colour = "#111", alpha = 0.1, hatch = 0 } = {}) {
      if (p.length < 3) return;
      g.save(); g.globalAlpha = alpha; g.fillStyle = colour; path(p, true); g.fill();
      if (hatch) {
        const q = p.map(px), x0 = Math.max(0, Math.min(...q.map((a) => a[0]))), x1 = Math.min(W, Math.max(...q.map((a) => a[0]))), y0 = Math.max(0, Math.min(...q.map((a) => a[1]))), y1 = Math.min(H, Math.max(...q.map((a) => a[1])));
        g.clip(); g.globalAlpha = Math.min(1, alpha * 3); g.strokeStyle = colour; g.lineWidth = 1; g.beginPath();
        if (hatch === 1) for (let y = Math.ceil(y0 / 9) * 9; y < y1; y += 9) { g.moveTo(x0, y); g.lineTo(x1, y); }
        else for (let c = Math.ceil((x0 + y0) / 11) * 11; c < x1 + y1; c += 11) { g.moveTo(c - y0, y0); g.lineTo(c - y1, y1); }
        g.stroke();
      }
      g.restore();
    },
    dot(p, { colour = "#111", r = 5, text = "", alpha = 1, shape = "dot", ring = false } = {}) {
      const [x, y] = px(p);
      g.save(); g.globalAlpha = alpha; g.fillStyle = ring ? "#fff" : colour; g.strokeStyle = ring ? colour : "#fff"; g.lineWidth = ring ? 3 : 1.5; g.lineJoin = "round"; g.beginPath();
      if (shape === "peak") { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.2, y + r * 0.85); g.lineTo(x - r * 1.2, y + r * 0.85); g.closePath(); }
      else if (shape === "lake") g.ellipse(x, y, r * 1.45, r * 0.8, 0, 0, 7);
      else g.arc(x, y, r, 0, 7);
      g.fill(); g.stroke();
      if (text) {
        g.font = `600 ${12.5 * Z}px "Segoe UI", system-ui, sans-serif`; g.lineWidth = 3.5; g.strokeStyle = "#fff"; g.fillStyle = colour;
        const w = g.measureText(text).width, side = [[x + r + 6, y + 4], [x - r - 6 - w, y + 4], [x - w / 2, y - r - 7], [x - w / 2, y + r + 3 + 12 * Z]], [at, low] = side.find((q) => free4(...q, w)) || (x + r + 6 + w > W - 4 ? side[1] : side[0]);
        taken.push([at, low - 12 * Z, at + w, low + 4]); g.strokeText(text, at, low); g.fillText(text, at, low);
      }
      g.restore();
    },
    // the name of a line, beside its middle in the part that is seen, or farther along where no other name stands; no free place: no name
    text(line, words, { colour = "#111", alpha = 1 } = {}) {
      const on = line.map(px).filter(([x, y]) => x > 30 && x < W - 60 && y > 20 && y < H - 20);
      if (!on.length) return;
      g.save(); g.globalAlpha = alpha; g.font = `italic ${12.5 * Z}px "Segoe UI", system-ui, sans-serif`; g.lineWidth = 3.5; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.fillStyle = colour;
      const w = g.measureText(words).width, spots = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].map((q) => on[Math.floor(on.length * q)]), tries = [[7, -6], [7, 4 + 12 * Z]].flatMap(([a, b]) => spots.map(([x, y]) => [x + a, y + b])), at = tries.find((q) => free4(...q, w));
      if (at) { taken.push([at[0], at[1] - 12 * Z, at[0] + w, at[1] + 4]); g.strokeText(words, ...at); g.fillText(words, ...at); }
      g.restore();
    },
    circle(p, metres, { colour = "#111", alpha = 0.12 } = {}) {
      const [x, y] = px(p);
      g.save(); g.beginPath(); g.arc(x, y, metres * view.k, 0, 7); g.globalAlpha = alpha; g.fillStyle = colour; g.fill(); g.globalAlpha = 0.9; g.strokeStyle = colour; g.lineWidth = 1.5; g.setLineDash([5, 5]); g.stroke(); g.restore();
    },
  };
  // the squares of the kilometre net, as on a map sheet, and a bar that says how long they are
  function net(x0, y0, x1, y1) {
    const steps = [1000, 5000, 10000, 50000], step = steps.find((s) => s * view.k > 24) || 50000, bar = [1000, 2000, 5000, 10000, 20000, 50000].find((s) => s * view.k > 60) || 50000;
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); g.lineWidth = 1;
    // every second kind of squares is darker: a small map beside the sheet has only those, so a place can be carried over by them
    for (const [s, colour] of [[step, "#dbe6ea"], [steps[steps.indexOf(step) + 1] || step, "#b9cad1"]]) {
      g.strokeStyle = colour; g.beginPath();
      for (let e = Math.ceil(FRAME[0] / s) * s; e < FRAME[2]; e += s) { const x = Math.round(px([e, 0])[0]) + 0.5; if (x > 0 && x < W) { g.moveTo(x, y0); g.lineTo(x, y1); } }
      for (let n = Math.ceil(FRAME[1] / s) * s; n < FRAME[3]; n += s) { const y = Math.round(px([0, n])[1]) + 0.5; if (y > 0 && y < H) { g.moveTo(x0, y); g.lineTo(x1, y); } }
      g.stroke();
    }
    g.restore();
    return () => {
      const { left, low } = margins(), x = left + 6, y = H - Math.max(low, 8) - 6, w = bar * view.k;
      g.save(); g.strokeStyle = g.fillStyle = "#3c4f55"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 5); g.stroke(); g.font = `${12 * Z}px "Segoe UI", system-ui, sans-serif`; g.fillText(`${bar / 1000} km`, x + 5, y - 5); g.restore();
    };
  }
  const P = {
    el, pen: { on: true, dot: false, colour: "#111", dash: [] },
    show() { if (!el.hidden) return; el.hidden = false; parent.classList?.add("nsl-on"); size(); }, hide() { el.hidden = true; held = two = null; fingers.clear(); parent.classList?.remove("nsl-on"); },
    draw(fn) { content = fn; P.paint(); }, look(box) { home = box || FRAME; own = true; size(); }, whole() { own = true; if (W) fitTo(home); P.paint(); }, refit() { if (own) P.whole(); }, sees: (points) => points.every((p) => { const [x, y] = px(p); return x > 0 && x < W && y > 0 && y < H; }),
    paint() {
      if (el.hidden || !W) return;
      g.fillStyle = "#c3d0d4"; g.fillRect(0, 0, W, H);
      const [x0, y0] = px([FRAME[0], FRAME[3]]), [x1, y1] = px([FRAME[2], FRAME[1]]);
      g.fillStyle = "#fbfdfd"; g.fillRect(x0, y0, x1 - x0, y1 - y0); const bar = net(x0, y0, x1, y1); g.strokeStyle = "#9fb1b8"; g.lineWidth = 1; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      taken = []; content(tools);
      if (held?.points) tools.line(held.points, { colour: P.pen.colour, width: 4, dash: P.pen.dash });
      if (!still) bar();
    },
    drop() { P.hide(); watch?.disconnect(); el.remove(); },
  };
  const watch = globalThis.ResizeObserver ? new ResizeObserver(size) : null; watch?.observe(el);
  parent.append(el);
  if (still) return P;
  const spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const inside = ([e, n]) => [Math.max(FRAME[0], Math.min(FRAME[2], e)), Math.max(FRAME[1], Math.min(FRAME[3], n))];
  canvas.addEventListener("pointerdown", (e) => {
    // the watch tells of a new size only with the next picture on the screen: a place is never read by the old one
    const now = el.getBoundingClientRect(); if (now.width !== W || now.height !== H) size();
    const p = spot(e);
    if (e.pointerType === "touch") {
      fingers.set(e.pointerId, p);
      // a second finger: what the first one had begun was no stroke
      if (fingers.size === 2 && P.pen) { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch { /* gone already */ } held = null; const [a, c] = [...fingers.values()]; two = { at: place(...middle(a, c)), far: Math.max(20, apart(a, c)), k: view.k }; P.paint(); return; }
      if (fingers.size > 2) return;
    }
    if (held || two || !e.isPrimary) return;
    e.preventDefault(); canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer that is gone already */ }
    if (e.button || !P.pen.on) held = { id: e.pointerId, from: p, view: { ...view } };
    else if (P.pen.dot) held = { id: e.pointerId, dot: p };
    else { held = { id: e.pointerId, points: [inside(place(...p))], last: p }; P.paint(); }
    if (held.dot && e.pointerType !== "touch") { held = null; onStroke([inside(place(...p))]); }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, spot(e));
    if (two) { if (fingers.size < 2) return; const [a, c] = [...fingers.values()], [x, y] = middle(a, c), k = limit((two.k * apart(a, c)) / two.far); view = { k, x: two.at[0] - x / k, y: two.at[1] + y / k }; own = false; P.paint(); return; }
    if (held?.id !== e.pointerId || held.dot) return;
    if (!held.points) { const p = spot(e); view = { k: view.k, x: held.view.x - (p[0] - held.from[0]) / view.k, y: held.view.y + (p[1] - held.from[1]) / view.k }; own = false; P.paint(); return; }
    // a quick hand gives more places in one event
    const all = e.getCoalescedEvents?.() || [];
    for (const m of all.length ? all : [e]) { const p = spot(m); if (apart(p, held.last) < 1.5) continue; held.points.push(inside(place(...p))); held.last = p; }
    P.paint();
  });
  const end = (e) => {
    fingers.delete(e.pointerId);
    if (two) { if (!fingers.size) two = null; return; }
    if (held?.id !== e.pointerId) return;
    const { points, dot } = held; held = null;
    if (e.type === "pointercancel") P.paint();                       // the system took the finger away: not a stroke
    else if (dot) onStroke([inside(place(...spot(e)))]);              // a finger may still look for the place until it is lifted
    else if (points?.length > 1) onStroke(points); else P.paint();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, end);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (!held) zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0015)), ...spot(e)); }, { passive: false });
  canvas.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ") { e.preventDefault(); e.stopPropagation(); if (!held) onUndo(); } });
  return P;
}
