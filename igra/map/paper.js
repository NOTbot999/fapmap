// The sheet of »Nariši Slovenijo«: a blank paper, drawn on with the mouse, a pen or a finger. Places are metres D96/TM. The mod (over the map) and the game (in the app and
// on the site) use the same one, so nothing here comes from the app.
//
// Contract:
//   const P = createPaper({parent, words: {sheet, in, out, whole, hand?, net?}, onStroke(points), onUndo(), onStrong?(on), room?(box: the part of the sheet that is to be shown | null) -> {left, right, top, low, foot = low} (px kept free; foot: below the sheet, low: below the scale), button? (class of the buttons), still? (a map to look at only: no buttons, no hand),
//     ground?(g, {px, k, W, H, q}) -> bool|(() => void)      draws what lies under everything (a real map); true: there is no paper over it; a function: called when the paper is there, for a map on a part of it});
//   P.show() / P.hide();   P.drop()
//   P.draw(fn)      fn({line(points, {colour, width, closed, dash, alpha, halo}), area(points, {colour, alpha, hatch}), dot(point, {colour, r, text, shape: "dot"|"peak"|"lake", ring, shy (no name where there is no free place for it)}), circle(point, metres, {colour}), brush(points, {colour, width}) (see P.pen), text(line, words, {colour, alpha}), zoomed (how much larger than at the start of the round),
//     keep(point, {r, text})      the place of a dot and its name that are drawn later: no other name is put there})
//        is what stands on the sheet; called again at every change of the view
//   P.pen = {on, dot, colour, dash, width}      width: a see-through brush of so many pixels, always the same however large the sheet is, with its thin middle line, which is what is kept;   on: the hand draws; dot: a click gives one point
//   P.paint();   P.look(box | null) the sheet is this part of the country (null = all of it): drawn on and seen by the button ⤢;   P.near(box) shows this part of the sheet, which stays the same;   P.close -> that part, while it is shown;   P.whole() goes back to all of it
//   P.sees(points) -> bool      all of them are in the shown part of the sheet (measured anew: the panel beside it may just have grown);   P.part() -> [e0, n0, e1, n1]      the part of the sheet that is shown now
//   P.strong(on)      the net of squares is drawn strongly, over a real map too (the button words.net does the same and tells onStrong)
//   P.settle()      a line that is being drawn is finished as it is (its end may never come)
//   P.refit()      the free room (room) has changed: fits the sheet in again, if the player has not moved it
//   h(tag, {props, onclick …}, ...kids) -> element
//   STYLE[kind of a thing] = {colour, dash, shape, hatch}: a colour AND a pattern for everything that stands on the sheet together, so nobody has to tell them apart by colour alone (the brush has only the colour: it draws one thing)
// The wheel, + − and two fingers zoom. The sheet is moved by two fingers, the right or the middle button, and by one finger or the left button where nothing is drawn with it: when a dot is asked
// (a tap is the dot), when the pen is off, and when the button with the arrows (words.hand) is pressed.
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
const between = (v, a, b) => Math.max(a, Math.min(b, v));
const ARROWS = "M12 2 L15 6 H13 V11 H18 V9 L22 12 L18 15 V13 H13 V18 H15 L12 22 L9 18 H11 V13 H6 V15 L2 12 L6 9 V11 H11 V6 H9 Z";
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function createPaper({ parent, words, onStroke, onUndo, onStrong = null, room: free = null, button = "mk-btn", still = false, ground = null }) {
  const b = (text, title, onclick) => h("button", { type: "button", class: button, title, "aria-label": title, onclick }, text);
  const hand = words.hand && !still ? b("", words.hand, () => { moving = !moving; P.paint(); }) : null;
  const squares = words.net && !still ? b("", words.net, () => { P.strong(!strong); onStrong?.(strong); }) : null;
  const draws = (el, path, props) => { const pic = document.createElementNS("http://www.w3.org/2000/svg", "svg"), d = document.createElementNS("http://www.w3.org/2000/svg", "path"); pic.setAttribute("viewBox", "0 0 24 24"); pic.setAttribute("aria-hidden", "true"); for (const [k, v] of Object.entries({ d: path, ...props })) d.setAttribute(k, v); pic.append(d); el.append(pic); };
  if (hand) draws(hand, ARROWS, { fill: "currentColor" });
  if (squares) { draws(squares, "M3 3H21V21H3Z M9 3V21 M15 3V21 M3 9H21 M3 15H21", { fill: "none", stroke: "currentColor", "stroke-width": "1.8" }); squares.setAttribute("aria-pressed", "false"); }
  const canvas = h("canvas", { ...(still ? {} : { tabindex: "0" }), role: "img", "aria-label": words.sheet }), el = h("div", { class: "nsl-paper", hidden: true }, canvas, still ? "" :
    h("div", { class: "nsl-zoom" }, hand, squares, b("+", words.in, () => zoom(1.4)), b("−", words.out, () => zoom(1 / 1.4)), b("⤢", words.whole, () => P.whole())));
  const g = canvas.getContext("2d"), fingers = new Map();
  let W = 0, H = 0, Z = 1, view = { k: 0.004, x: 0, y: 0 }, content = () => {}, held = null, two = null, own = true, home = FRAME, close = null, fit = 0.004, moving = false, strong = false;      // px of the window; Z: how much larger the user wants the text (Aa); own: the view follows the size of the window; home: the sheet; close: the part of it that is shown; fit: its size when all of it is seen; moving: the button with the arrows; strong: the net is easy to see
  const px = ([e, n]) => [(e - view.x) * view.k, (view.y - n) * view.k], place = (x, y) => [view.x + x / view.k, view.y - y / view.k];
  // in the app the panel of the mod stands on the left, the buttons of the map on the right
  const margins = (part) => free?.(part) || (W > 800 * Z ? { left: 385 * Z, right: 75 * Z, top: 60 * Z, low: 20 } : { left: 12, right: 12, top: 60 * Z, low: 20 });
  function fitTo(box) {
    const { left, right, top, low, foot = low } = margins(box === home ? null : box), w = Math.max(80, W - left - right), t = Math.max(80, H - top - foot), k = Math.min(w / (box[2] - box[0]), t / (box[3] - box[1]));
    view = { k, x: (box[0] + box[2]) / 2 - (left + w / 2) / k, y: (box[1] + box[3]) / 2 + (top + t / 2) / k };
    return k;
  }
  const fitIn = () => { fit = fitTo(home); if (close) fitTo(close); };
  const measure = () => { const was = view; fit = fitTo(home); view = was; };          // how small the whole sheet is now, for who has his own view
  function size() {
    if (el.hidden) return;
    const r = el.getBoundingClientRect(), q = window.devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    // a panel beside the sheet that grows does not move what the player is looking at
    const at = W ? place(W / 2, H / 2) : null;
    W = r.width; H = r.height; Z = canvas.currentCSSZoom || 1; canvas.width = Math.round(W * q); canvas.height = Math.round(H * q); g.setTransform(q, 0, 0, q, 0, 0);
    if (own || !at) fitIn(); else { measure(); view.x = at[0] - W / 2 / view.k; view.y = at[1] + H / 2 / view.k; }
    P.paint();
  }
  const limit = (k) => Math.max(fit * 0.6, Math.min(0.4, k));
  // the middle of the window stays over the sheet: nobody loses it by moving
  function see(v) { view = v; own = false; const [e, n] = place(W / 2, H / 2); view.x += between(e, home[0], home[2]) - e; view.y += between(n, home[1], home[3]) - n; soon(); }
  function zoom(f, x = W / 2, y = H / 2) {
    const at = place(x, y), k = limit(view.k * f);
    see({ k, x: at[0] - x / k, y: at[1] + y / k });
  }
  const path = (p, closed) => { g.beginPath(); p.forEach((q, i) => { const [x, y] = px(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); if (closed) g.closePath(); };
  let taken = [];        // the boxes of the names already written in this picture
  const kept = new Map(), NAME = () => `600 ${12.5 * Z}px "Segoe UI", system-ui, sans-serif`;
  const spotOf = (x, y, r, w, shy = still) => { const side = [[x + r + 6, y + 4], [x - r - 6 - w, y + 4], [x - w / 2, y - r - 7], [x - w / 2, y + r + 3 + 12 * Z]]; return side.find((q) => free4(...q, w)) || (shy ? null : x + r + 6 + w > edge[2] - 4 ? side[1] : side[0]); };
  let edge = [0, 0, 0, 0];          // where names may stand: the window, on paper the sheet
  const free4 = (x, y, w) => x > edge[0] + 4 && x + w < edge[2] - 4 && y > edge[1] + 14 * Z && y < edge[3] - 6 && !taken.some(([a, b, c, d]) => x < c + 3 && x + w > a - 3 && y - 12 * Z < d && y + 4 > b);
  const tools = {
    brush(p, { colour, width }) { tools.line(p, { colour, width, alpha: 0.45 }); tools.line(p, { colour, width: 1.6, halo: 0.8 }); },
    line(p, { colour = "#111", width = 2, closed = false, dash = [], alpha = 1, halo = 0, rim = "#fff" } = {}) {
      if (p.length < 2) return;
      g.save(); g.globalAlpha = alpha; g.lineJoin = g.lineCap = "round"; path(p, closed);
      if (halo) { g.strokeStyle = rim; g.lineWidth = width + 2 * halo; g.stroke(); }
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
    keep(p, { r = 5, text = "" } = {}) {
      const [x, y] = px(p); taken.push([x - r - 2, y - r - 2, x + r + 2, y + r + 2]);
      if (text) { g.save(); g.font = NAME(); const w = g.measureText(text).width, s = spotOf(x, y, r, w); g.restore(); if (s) { kept.set(text, s); taken.push([s[0], s[1] - 12 * Z, s[0] + w, s[1] + 4]); } }
    },
    dot(p, { colour = "#111", r = 5, text = "", alpha = 1, shape = "dot", ring = false, rim = "", shy = still } = {}) {
      const [x, y] = px(p);
      g.save(); g.globalAlpha = alpha; g.fillStyle = ring ? "#fff" : colour; g.strokeStyle = rim || (ring ? colour : "#fff"); g.lineWidth = ring || rim ? 3 : 1.5; g.lineJoin = "round"; g.beginPath();
      if (shape === "peak") { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.2, y + r * 0.85); g.lineTo(x - r * 1.2, y + r * 0.85); g.closePath(); }
      else if (shape === "lake") g.ellipse(x, y, r * 1.45, r * 0.8, 0, 0, 7);
      else g.arc(x, y, r, 0, 7);
      g.fill(); g.stroke();
      if (text) {
        g.font = NAME(); g.lineWidth = 3.5; g.strokeStyle = "#fff"; g.fillStyle = rim || colour;
        const w = g.measureText(text).width, spot = kept.get(text) || spotOf(x, y, r, w, shy);
        if (!spot) { g.restore(); return; }          // (shy, and everywhere on the small map: no name rather than one over another)
        const [at, low] = spot; taken.push([at, low - 12 * Z, at + w, low + 4]); g.strokeText(text, at, low); g.fillText(text, at, low);
      }
      g.restore();
    },
    // the name of a line, beside its middle in the part that is seen, or farther along where no other name stands; no free place: no name
    text(line, words, { colour = "#111", alpha = 1 } = {}) {
      const on = line.map(px).filter(([x, y]) => x > edge[0] + 30 && x < edge[2] - 60 && y > edge[1] + 20 && y < edge[3] - 20);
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
  function net(x0, y0, x1, y1, bare) {
    const steps = [1000, 5000, 10000, 50000], step = steps.find((s) => s * view.k > 24) || 50000, bar = [1000, 2000, 5000, 10000, 20000, 50000].find((s) => s * view.k > (W < 400 * Z ? 36 : 60) * Z) || 50000;          // (on a narrow phone a short one: the buttons stand beside it)
    if (!bare || strong) { g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    // every second kind of squares is darker: a small map beside the sheet has only those, so a place can be carried over by them
    for (const [s, faint, plain, width] of [[step, "#dbe6ea", "#8fa9b3", 1], [steps[steps.indexOf(step) + 1] || step, "#b9cad1", "#4f707d", 2]]) {
      g.beginPath();
      for (let e = Math.ceil(home[0] / s) * s; e < home[2]; e += s) { const x = Math.round(px([e, 0])[0]) + 0.5; if (x > 0 && x < W) { g.moveTo(x, y0); g.lineTo(x, y1); } }
      for (let n = Math.ceil(home[1] / s) * s; n < home[3]; n += s) { const y = Math.round(px([0, n])[1]) + 0.5; if (y > 0 && y < H) { g.moveTo(x0, y); g.lineTo(x1, y); } }
      if (bare) { g.strokeStyle = "rgb(255 255 255 / .55)"; g.lineWidth = width + 2; g.stroke(); }          // (light under dark: seen on a dark wood and on a light field)
      g.strokeStyle = !strong ? faint : bare ? "rgb(20 35 29 / .7)" : plain; g.lineWidth = strong ? width : 1; g.stroke();
    }
    g.restore(); }
    return () => {
      const { left, low } = margins(), x = left + 6, y = H - Math.max(low, 8) - 6, w = bar * view.k;
      g.save(); if (ground) { g.fillStyle = "rgb(251 253 253 / .82)"; g.fillRect(x - 5, y - 12 * Z - 9, w + 10, 12 * Z + 15); } g.strokeStyle = g.fillStyle = "#3c4f55"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 5); g.stroke(); g.font = `${12 * Z}px "Segoe UI", system-ui, sans-serif`; g.fillText(`${bar / 1000} km`, x + 5, y - 5); g.restore();
    };
  }
  // a finger tells of more places than the screen shows pictures: the sheet is drawn once for each picture, so the page stays quick
  // While a line grows nothing else changes: all the rest is kept as one picture (still_)
  let due = 0, all = false, still_ = null; const soon = (line = false) => { all ||= !line; due ||= requestAnimationFrame(() => { const whole = all; due = 0; all = false; if (el.hidden) return; if (whole || !still_ || !held?.points) P.paint(); else { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(still_, 0, 0); g.restore(); growing(); } }); };
  const growing = () => { const [x0, y0] = px([home[0], home[3]]), [x1, y1] = px([home[2], home[1]]); g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); for (const l of pieces(held)) if (P.pen.width) tools.brush(l, P.pen); else tools.line(l, { colour: P.pen.colour, width: 4, dash: P.pen.dash }); g.restore(); };
  const forget = () => { held = two = null; fingers.clear(); };
  const P = {
    el, soon, pen: { on: true, dot: false, colour: "#111", dash: [] },
    show() { if (!el.hidden) return; el.hidden = false; parent.classList?.add("nsl-on"); size(); }, hide() { el.hidden = true; forget(); parent.classList?.remove("nsl-on"); },
    draw(fn) { content = fn; P.paint(); }, look(box) { home = box || FRAME; close = null; own = true; moving = false; forget(); size(); }, get close() { return own ? close : null; }, near(box) { close = box; own = true; if (W) fitIn(); P.paint(); }, whole() { P.near(null); }, refit() { if (own) P.near(close); }, part() { const [e0, n1] = place(0, 0), [e1, n0] = place(W, H); return [Math.max(e0, home[0]), Math.max(n0, home[1]), Math.min(e1, home[2]), Math.min(n1, home[3])]; }, sees: (points) => size() || points.every((p) => { const [x, y] = px(p); return x > 0 && x < W && y > 0 && y < H; }),
    paint() {
      if (el.hidden || !W) return;
      g.fillStyle = "#c3d0d4"; g.fillRect(0, 0, W, H);
      const [x0, y0] = px([home[0], home[3]]), [x1, y1] = px([home[2], home[1]]), under = ground?.(g, { px, k: view.k, W, H, q: window.devicePixelRatio || 1 }), bare = under === true;
      edge = bare ? [0, 0, W, H] : [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)]; tools.zoomed = view.k / fit; g.save();
      if (!bare) { g.fillStyle = "#fbfdfd"; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); if (typeof under === "function") under(); }
      const bar = net(x0, y0, x1, y1, bare); taken = []; kept.clear(); content(tools);
      g.restore(); if (bare) { g.strokeStyle = "rgb(20 35 29 / .5)"; g.lineWidth = 4; g.strokeRect(x0, y0, x1 - x0, y1 - y0); } g.strokeStyle = bare ? "#fff" : "#5d7680"; g.lineWidth = bare ? 1.8 : 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      if (hand) { hand.hidden = !P.pen.on || P.pen.dot; hand.setAttribute("aria-pressed", String(moving)); }
      if (!still) { bar(); canvas.style.cursor = !P.pen.on || (moving && !P.pen.dot) ? "grab" : ""; }
      if (held?.points) { still_ ||= document.createElement("canvas"); if (still_.width !== canvas.width || still_.height !== canvas.height) { still_.width = canvas.width; still_.height = canvas.height; } still_.getContext("2d").drawImage(canvas, 0, 0); growing(); } else still_ = null;
    },
    strong(on) { strong = on; squares?.setAttribute("aria-pressed", String(on)); P.paint(); },
    settle() { const l = pieces(held); held = null; l.forEach((q) => onStroke(q)); },
    drop() { P.hide(); watch?.disconnect(); el.remove(); },
  };
  const watch = globalThis.ResizeObserver ? new ResizeObserver(size) : null; watch?.observe(el);
  parent.append(el);
  if (still) return P;
  const spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const inside = ([e, n]) => [between(e, home[0], home[2]), between(n, home[1], home[3])], within = ([e, n]) => e >= home[0] && e <= home[2] && n >= home[1] && n <= home[3];
  // where the way from a place on the sheet to one beside it goes over the edge; what a hand has drawn so far, in as many pieces as it was on the sheet
  const crossing = (a, b) => { const t = Math.min(1, ...[0, 1].map((i) => (b[i] > home[i + 2] ? (home[i + 2] - a[i]) / (b[i] - a[i]) : b[i] < home[i] ? (home[i] - a[i]) / (b[i] - a[i]) : 1))); return inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); };
  const pieces = (h) => (h?.points ? [...h.done, h.points].filter((l) => l.length > 1) : []);
  const grip = (id, type, p) => ({ id, type, from: p, view: { ...view } });
  const pair = () => { const [a, c] = [...fingers.values()]; two = { at: place(...middle(a, c)), far: Math.max(20, apart(a, c)), k: view.k, zooms: false }; };
  // beside the field there is nothing to draw on
  const beside = (p) => { const [x0, y0] = px([home[0], home[3]]), [x1, y1] = px([home[2], home[1]]); return p[0] < x0 - 12 || p[0] > x1 + 12 || p[1] < y0 - 12 || p[1] > y1 + 12; };
  canvas.addEventListener("pointerdown", (e) => {
    // The end of a touch or a click does not always come: a gesture of the system or of the browser, or the driver of a pen, takes the pointer away without a word. Whoever is remembered from before
    // is then nobody any more. The browser knows: a primary pointer is the only one of its kind, and one that is still down is held by the sheet.
    for (const id of [...fingers.keys()]) if ((e.isPrimary && e.pointerType === "touch") || !canvas.hasPointerCapture(id)) fingers.delete(id);
    if (fingers.size < 2) two = null;
    if (held && ((e.isPrimary && held.type === e.pointerType) || !canvas.hasPointerCapture(held.id))) P.settle();
    // the watch tells of a new size only with the next picture on the screen: a place is never read by the old one
    const now = el.getBoundingClientRect(); if (now.width !== W || now.height !== H) size();
    const p = spot(e);
    if (e.pointerType === "touch") {
      fingers.set(e.pointerId, p);
      // a second finger: what the first one had begun was no stroke
      if (fingers.size === 2) { e.preventDefault(); keep(e); held = null; pair(); P.paint(); return; }
      if (fingers.size > 2) return;
    }
    if (held || two) return;
    e.preventDefault(); canvas.focus({ preventScroll: true }); keep(e);
    if (e.button || !P.pen.on || (moving && !P.pen.dot) || beside(p)) held = grip(e.pointerId, e.pointerType, p);
    else if (P.pen.dot) held = { id: e.pointerId, type: e.pointerType, dot: p };
    else { held = { id: e.pointerId, type: e.pointerType, at: place(...p), out: !within(place(...p)), points: within(place(...p)) ? [place(...p)] : [], done: [], last: p }; P.paint(); }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, spot(e));
    if (two) {
      if (fingers.size < 2) return;
      // two fingers that move together are never quite as far apart as before: the sheet grows only when it is meant
      const [a, c] = [...fingers.values()], [x, y] = middle(a, c), far = apart(a, c);
      if (!two.zooms && Math.abs(Math.log(far / two.far)) > 0.16) { two.zooms = true; two.far = far; }
      const k = two.zooms ? limit((two.k * far) / two.far) : two.k; see({ k, x: two.at[0] - x / k, y: two.at[1] + y / k }); return;
    }
    if (held?.id !== e.pointerId) return;
    if (!e.buttons && e.pointerType !== "touch") { end(e); return; }          // let go somewhere where the sheet did not hear of it
    const at = spot(e);
    if (held.dot) { if (apart(at, held.dot) < (e.pointerType === "mouse" ? 6 : 12)) return; held = grip(e.pointerId, e.pointerType, at); }          // it moves: not a dot, the sheet goes along
    if (!held.points) { see({ k: view.k, x: held.view.x - (at[0] - held.from[0]) / view.k, y: held.view.y + (at[1] - held.from[1]) / view.k }); return; }
    // a quick hand gives more places in one event
    const all = e.getCoalescedEvents?.() || [];
    for (const m of all.length ? all : [e]) { const p = spot(m); if (apart(p, held.last) < 1.5) continue; held.last = p;
      // over the edge of the sheet the line ends, and begins anew where the hand comes back
      const q = place(...p), out = !within(q);
      if (!out) held.points.push(...(held.out ? [crossing(q, held.at)] : []), q);
      else if (!held.out) { held.done.push([...held.points, crossing(held.at, q)]); held.points = []; }
      held.out = out; held.at = q;
    }
    soon(true);
  });
  const keep = (e) => { try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer that is gone already */ } };
  const end = (e) => {
    fingers.delete(e.pointerId);
    // one of two fingers is lifted: the other one goes on moving the sheet
    if (two) { if (fingers.size < 2) { two = null; const [last] = fingers; if (last) held = grip(last[0], "touch", last[1]); } else pair(); return; }
    if (held?.id !== e.pointerId) return;
    const { dot } = held, lines = pieces(held); held = null;
    if (e.type === "pointercancel") P.paint();                       // the system took the finger away: not a stroke
    else if (dot) onStroke([inside(place(...dot))]);
    else if (lines.length) lines.forEach((l) => onStroke(l)); else P.paint();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, end);
  // The browser is to make nothing of its own out of a touch here: after a quick line it took the hand for a flick, and swallowed the next tap on a button
  canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (!held) zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0015)), ...spot(e)); }, { passive: false });
  canvas.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ") { e.preventDefault(); e.stopPropagation(); if (!held) onUndo(); } });
  return P;
}
