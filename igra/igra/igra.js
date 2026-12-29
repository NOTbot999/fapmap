// The game »Nariši Slovenijo«: rounds on the sheet of the mod (../map/paper.js), measured by its model (../map/model.js). One code for the app (../map/tool.js opens it) and for the
// site (site/igra/index.html). A game lives as long as the page does. A drawing leaves the page only when the player presses a button: »Oddaj risbo« hands a finished game over to the common layer (oddaja.js), and where
// that is not there or does not work, a link takes it to somebody else (povezava.js); who gets one can add it to the drawings kept in this browser (zbirka.js, only after a press of the button).
//
// Contract:
//   const G = await mount(el, {data (address of podatki.json), close() (a button ✕, optional), both (true: in every round the player may choose where the help stands, for trying it out),
//        link ({address of the game, sent() -> the code of a drawing in the address of this page | null, done(): it was looked at}, optional: without it no links are made nor opened),
//        drawings (address of the server that takes the drawings, optional: without it there is no »Oddaj risbo«)});
//   G.state() -> what is on the screen (never an answer);   G.look() (the address of the page has another drawing);   G.drop()
// The answer of a round is read from the data only when the round is over (P.truth in runde.js). A game is {v, game, data, seed, level, points, rounds: [{task, key, strokes, tips, ms, hit,
// cover, mark, off, points}]}: enough for a server to count it again (recount in runde.js), docs/NACRT_LESTVICA.md.
import { FRAME, createPaper, h, styleOf } from "../map/paper.js?v=51cf81296b";
import { joined, kindOf, length, pairs, together } from "../map/model.js?v=51cf81296b";
import { FIXED, refs, LEVELS, ROUNDS, TIPS, aids, around, base, geometry, open, plan, small, tells, tipCost, worth } from "./runde.js?v=51cf81296b";
import { KARTE, RIM, createKarte } from "./karte.js?v=51cf81296b";
import { LICENCES, T } from "./besede.js?v=51cf81296b";
import { LONGEST, newId, written } from "./povezava.js?v=51cf81296b";
import { createZbirka, file } from "./zbirka.js?v=51cf81296b";
import { createOddaja, dayOf } from "./oddaja.js?v=51cf81296b";
import { createMoje } from "./moje.js?v=51cf81296b";

const GAME = "1.4", STROKES = 60, KINDS = ["meja", "reka", "gore", "mesto"], CHART = { gore: "relief", vrh: "relief" }, TRUE = "#ffd60a", INK = "#14231d", PEN = { jezero: "reka", breg: "reka", vrh: "gore" }, pen = (key) => { const k = key.split(":")[0]; return PEN[k] || k; };
const newSeed = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join("");
const num = (v, d = 0) => new Intl.NumberFormat("sl-SI", { maximumFractionDigits: d, minimumFractionDigits: d }).format(v), km = (m) => num(m / 1000, m < 9950 ? 1 : 0);
const svg = (tag, props, ...kids) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...kids); return el; };


// a felt-tip pen that lies on the sheet, its point to the left at (x, y)
const felt = (x, y) => svg("g", { transform: `translate(${x} ${y})`, class: "ns-felt" }, svg("path", { d: "M0 0 L16 -7 V7 Z", class: "ns-tip" }), svg("path", { d: "M16 -10 h10 v20 h-10 Z", class: "ns-neck" }), svg("path", { d: "M26 -14 h118 a5 5 0 0 1 5 5 v18 a5 5 0 0 1 -5 5 h-118 Z", class: "ns-body" }), svg("path", { d: "M52 -14 h12 v28 h-12 Z", class: "ns-band" }));
const SAMPLE = {
  reka: ["M8 40 C40 12 62 62 98 38 S150 16 190 36 S262 58 300 32", 300, 32], meja: ["M8 34 L40 22 L66 40 L104 26 L138 42 L176 24 L214 36 L236 32", 236, 32], mesto: ["", 180, 32], gore: ["M8 48 L42 14 L66 40 L92 20 L124 48 L160 16 L196 48 L262 32", 262, 32],
};
function legend() {
  return h("ul", { class: "ns-pens", "aria-label": T("legend") }, ...KINDS.map((k) => {
    const [d, x, y] = SAMPLE[k], pic = svg("svg", { viewBox: "0 0 460 64", "aria-hidden": "true" });
    if (d) pic.append(svg("path", { d, class: "ns-stroke" })); else for (const cx of [26, 84, 142]) pic.append(svg("circle", { cx, cy: 32, r: 9, class: "ns-spot" }));
    pic.append(felt(x, y));
    return h("li", { "data-pen": k }, pic, h("span", {}, T(`l_${k}`)));
  }));
}

export async function mount(root, { data, close = null, both = false, wgs = null, link = null, drawings = "" }) {
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let P = null, G = null, phase = "", ask = null, seen = null, A = null, last = null, since = 0, shown = 1, frame = 0, live = true, screen = "home", chosen = "lahka", sure = "", way = "list", picked = null, big = false, recent = [], ratedAt = 0, B = null, rim = null, ground = "satelit", chart = null, repaint = null;      // B: what stands on every sheet; rim: the map around the frame; ground: the map under the solution
  root.classList.add("ns");
  const top = h("header", { class: "ns-top" }), page = h("div", { class: "ns-page" }), task = h("section", { class: "ns-task" }), side = h("section", { class: "ns-help" }), act = h("section", { class: "ns-act" }), desk = h("div", { class: "ns-desk" }), play = h("div", { class: "ns-play", hidden: true }, task, desk, side, act), said = h("p", { class: "ns-said", role: "status" });
  desk.append(said); root.replaceChildren(top, play, page);
  let hush = 0; const say = (text = "") => { said.textContent = text; said.hidden = !text; clearTimeout(hush); if (text) hush = setTimeout(() => say(), 5000); };
  const button = (text, onclick, cls = "") => h("button", { type: "button", class: `ns-btn ${cls}`, onclick }, text);
  // everything drawn since the page was opened, over all the games: the player's own map of Slovenia. It stays on the sheet and can be saved after a game; a thing is on it once, as it was drawn best (measured the same in all three games); nothing is kept by the page
  const layer = []; let myId = null, turn = 0, zbirka = null;          // myId: the number of this drawing in the links that are sent, turn: how many times it was changed
  let oddaja = null, covered = null, done = null; const hands = new Map();          // covered: how many drawings there are of every thing (a promise), done: the last finished game, hands: a finished game -> its drawing for the server and how far it came
  const karte = createKarte(new URL("karte2/", new URL(data, location.href)), () => { paper.soon(); repaint?.(); }), by = h("p", { class: "ns-by" });
  // the real map: around the frame while it is drawn on, under everything when the round is over
  const traced = () => phase === "draw" && !!LEVELS[G.level].under, chartNow = () => chart || CHART[P.kind(G.open.task)] || "nema";
  const mapNow = () => (screen !== "play" || !G ? null : traced() ? chartNow() : phase === "seen" && ground !== "list" ? ground : rim), grown = (b) => { const d = (b[2] - b[0]) * RIM; return [b[0] - d, b[1] - d, b[2] + d, b[3] + d]; };
  let over = false;          // the real map has come and lies under everything: it is drawn over (lahka), or the round is over. Until then the white sheet stays
  const paper = createPaper({ parent: desk, button: "ns-small", ground(g, v) {
    const m = mapNow(), full = traced() || (phase === "seen" && ground !== "list"), who = (drawn) => { const t = drawn ? KARTE[m].by : ""; if (by.textContent !== t) by.textContent = t; return drawn; };
    over = full && !!m && karte.draw(g, v, m); const under = over ? ground : "list"; if (root.dataset.ground !== under) root.dataset.ground = under;
    if (full || !m) { who(over); return over; }
    // a map around the frame, which itself stays white; one with names only close to it
    return () => { if (!who(karte.draw(g, v, m, KARTE[m].names ? grown(A.box) : null))) return; const [x0, y0] = v.px([A.box[0], A.box[3]]), [x1, y1] = v.px([A.box[2], A.box[1]]); g.fillStyle = "#fbfdfd"; g.fillRect(x0, y0, x1 - x0, y1 - y0); };
  }, words: { sheet: T("sheet"), in: T("in"), out: T("out"), whole: T("whole"), hand: T("hand"), net: T("net") }, room, onStrong(on) { map.strong(on); where.classList.toggle("strong", on); }, onUndo: () => undo(), onStroke(points) {
    if (phase !== "draw") return;
    if (G.open.strokes.length >= STROKES) { say(T("many")); paper.paint(); return; }
    if (kindOf(keyLike()) === "point") G.open.strokes = [small(points)]; else G.open.strokes.push(small(points));
    say(); buttons(); paper.paint();
  } });
  // which part of the sheet is seen when it is made larger: the outline of the country (what is asked of it is left out), the frame, and the part that is shown
  const outline = svg("path", { class: "land" }), field = svg("rect", { class: "field" }), shownPart = svg("rect", { class: "now" }), named = h("span", {}), where = h("p", { class: "ns-where" }, svg("svg", { viewBox: "0 0 260 170", "aria-hidden": "true" }, svg("path", { class: "net", d: "M30 0V170M80 0V170M130 0V170M180 0V170M230 0V170M0 48H260M0 98H260M0 148H260" }), outline, field, shownPart), named);          // (net: the lines at every 50 km, the same as on the sheet)
  const onMap = ([e, n]) => [((e - FRAME[0]) / 1000).toFixed(1), ((FRAME[3] - n) / 1000).toFixed(1)], put = (el, [e0, n0, e1, n1]) => { const [x, y] = onMap([e0, n1]); for (const [k, v] of Object.entries({ x, y, width: Math.max(1, (e1 - e0) / 1000), height: Math.max(1, (n1 - n0) / 1000) })) el.setAttribute(k, v); };
  function place() {
    where.hidden = phase !== "draw"; if (where.hidden) return;
    named.textContent = T("w_part"); const land = B.border;
    where.classList.toggle("bare", !land.length); outline.setAttribute("d", land.map((l) => `M${l.filter((_, i) => i % 3 === 0 || i === l.length - 1).map((p) => onMap(p).join(" ")).join("L")}`).join("")); put(field, A.box || FRAME);
  }
  desk.append(by, where);
  const fade = h("input", { type: "range", min: 10, max: 100, step: 5, value: 80, oninput: () => paper.paint() });
  const card = h("button", { type: "button", class: "ns-map", onclick: () => enlarge(!big) }), map = createPaper({ parent: card, still: true, words: { sheet: T("map") }, room: () => ({ left: 5, right: 5, top: 5, low: 5 }) });
  const keyLike = () => (P.kind(G.open.task) === "meja" && !whole() ? "meja:x" : P.kind(G.open.task) === "meja" ? "meja" : `${P.kind(G.open.task)}:x`), whole = () => P.tasks.find((t) => t.id === G.open.task).whole;

  // ------------------------------------------------------------ the pages around the game
  function show(name) { if (screen === "came" && name !== "came") link.done(); screen = name; repaint = null; play.hidden = name !== "play"; page.hidden = name === "play"; root.dataset.screen = name; if (name === "play") paper.show(); else { paper.hide(); map.hide(); } say(); sure = ""; }
  function head() {
    const done = G && screen === "play" ? G.rounds : [], now = done.length - (phase === "draw" ? 0 : 1), bars = h("div", { class: "ns-strip", role: "img", "aria-label": G ? T("round", { n: now + 1, m: ROUNDS }) : "" });
    if (screen === "play") for (let i = 0; i < ROUNDS; i++) bars.append(h("i", { "data-pen": done[i] ? pen(done[i].key) : null, class: i === now ? "now" : null, style: `--m:${done[i]?.mark ?? 0}%` }));
    top.replaceChildren(h("button", { type: "button", class: "ns-name", onclick: () => (G?.rounds.length >= ROUNDS ? end() : home()) }, T("title")), bars, screen === "play" ? h("b", { class: "ns-total" }, T("total", { n: num(G.points) })) : "", close ? h("button", { type: "button", class: "ns-x", title: T("close"), "aria-label": T("close"), onclick: () => close() }, "✕") : "");
    top.classList.toggle("quiet", screen !== "play");
  }

  function leave(to) { if (G?.open && screen === "play") G.open.ms += Date.now() - since; phase = ""; show(to); head(); }
  function home() {
    if (G && G.rounds.length >= ROUNDS) G = null;
    const old = G;
    if (old) chosen = old.level;
    leave("home");
    const pick = h("fieldset", { class: "ns-levels" }, h("legend", {}, T("level")), ...Object.keys(LEVELS).map((k) => h("label", {}, h("input", { type: "radio", name: "ns-level", value: k, checked: k === chosen, onchange: () => { chosen = k; } }), h("b", {}, T(k)), h("small", {}, T(`${k}_say`)))));
    const given = h("div", { class: "ns-given" }, ...gave()); covered = oddaja?.cover() ?? null;          // (the browser asks the server again only after five minutes)
    const fresh = button(T(old ? "start_new" : "start"), () => { if (old && sure !== "new") { sure = "new"; fresh.textContent = T("sure_new"); return; } begin(fresh); }, old ? "quiet" : "main");
    page.replaceChildren(h("div", { class: "ns-hero" }, h("div", { class: "ns-hello" }, h("h1", {}, T("title")), h("p", { class: "ns-lead" }, T("lead", { n: ROUNDS })),
      old ? h("p", {}, T("go_on_say", { n: old.rounds.length + 1, m: ROUNDS, p: num(old.points) })) : null, old ? h("div", { class: "ns-row" }, button(T("go_on"), () => round(), "main")) : null,
      pick, h("div", { class: "ns-row" }, fresh), layer.length ? h("p", {}, T("layer_say", { n: layer.length })) : null, layer.length ? h("div", { class: "ns-row" }, ...saves(() => picture(h("canvas"), 1300, null, layer, true))) : null, done && hands.get(done)?.how !== "ok" ? handing(done) : null, mineAll(), given, zbirka?.all().length ? h("div", { class: "ns-row" }, button(T("joint"), () => joint(), "quiet")) : null), legend()), h("p", { class: "ns-data" }, T("data_say"), " ", h("a", { href: new URL("podatki-odprti.json?v=51cf81296b", new URL(data, location.href)).href, target: "_blank", rel: "noopener" }, T("data_open")), h("br"), T("licences"), ...Object.entries(LICENCES).flatMap(([name, href]) => [" ", h("a", { href, target: "_blank", rel: "noopener" }, name)])));
    page.scrollTop = 0;
  }

  // ------------------------------------------------------------ a round
  // (what has the fewest drawings is asked first; a server that does not answer holds nobody up for more than two seconds)
  async function begin(pressed) {
    let counts = null;
    if (covered) { pressed.textContent = T("loading"); pressed.disabled = true; counts = await Promise.race([covered, new Promise((r) => { setTimeout(r, 2000, null); })]); if (!live || screen !== "home" || !pressed.isConnected) return; }          // (meanwhile the player may have gone on with the old game)
    const seed = newSeed(), ids = plan(P, { seed, level: chosen, recent, counts });
    recent = [...ids].reverse().concat(recent).slice(0, 60);          // the next game of this visit asks other things
    G = { v: 1, game: GAME, data: P.id, seed, level: chosen, points: 0, rounds: [], plan: ids, open: null };
    round();
  }
  function round() {
    const i = G.rounds.length, id = G.plan[i];
    if (G.open?.task !== id) G.open = { task: id, strokes: [], tips: 0, ms: 0 };
    ask = P.ask(id); A = aids(P, id, { seed: G.seed, round: i, level: G.level, later: G.plan.slice(i + 1) }); B = base(P, id, { level: G.level, later: G.plan.slice(i + 1) }); rim = around(P, id, { seed: G.seed, round: i, level: G.level, later: G.plan.slice(i + 1) }); karte.again(); seen = null; phase = "draw"; since = Date.now(); last = null; way = (LEVELS[G.level].rivers && picked) || "list"; big = false;
    show("play"); head();
    const kind = P.kind(id), point = kindOf(keyLike()) === "point", line = kindOf(keyLike()) === "line" || whole(), s = styleOf(kind);
    play.dataset.pen = pen(kind); play.classList.remove("seen");
    const choice = (w) => h("button", { type: "button", "aria-pressed": String(way === w), onclick: () => { picked = way = w; choose.replaceChildren(choice("list"), choice("karta")); help(); paper.refit(); paper.paint(); } }, T(`way_${w}`)), choose = h("div", { class: "ns-choose", role: "group", "aria-label": T("way") });
    if (both && LEVELS[G.level].rivers) choose.append(choice("list"), choice("karta"));
    task.replaceChildren(h("p", { class: "ns-kind" }, svg("svg", { viewBox: "-3 -16 156 32", "aria-hidden": "true" }, felt(0, 0)), T(`k_${kind}`)), h("h2", { tabindex: "-1" }, ask.name), h("p", { class: "ns-ask" }, ask.say), h("p", { class: "ns-how" }, T(traced() ? (kind === "meja" ? "under_border" : point ? "under_dot" : line ? "under_line" : "under_ring") : point ? "how_dot" : line ? "how_line" : "how_ring"), A.box ? ` ${T("in_frame")}` : "", point ? ` ${T("move")}` : ""), i < 2 && matchMedia("(pointer: coarse)").matches ? h("p", { class: "ns-two" }, T("two")) : "", both && LEVELS[G.level].rivers ? choose : "");
    paper.pen = { on: true, dot: point, colour: s.colour, width: 10 };
    buttons(); place(); help(); paper.look(null); paper.draw(sheet); task.querySelector("h2").focus({ preventScroll: true });
  }
  // where the help stands: on the sheet itself, see-through, or on a small second map from which the place is carried over by eye
  function help() {
    play.dataset.way = way; side.hidden = phase !== "draw";
    if (phase !== "draw") { map.hide(); return; }
    // the sheet is always the whole country; the frame on it is shown large with one press
    const go = A.box ? h("button", { type: "button", class: "ns-near", "aria-pressed": String(!!paper.close), onclick: () => paper.near(paper.close ? null : A.box) }, T("near")) : "";
    if (way === "list") {
      const names = A.marks.length || A.rivers.length ? h("label", { class: "ns-fade" }, T("fade"), fade) : "", under = (m) => h("button", { type: "button", "aria-pressed": String(chartNow() === m), onclick: () => { chart = m; karte.again(); help(); side.querySelector("[aria-pressed=true]").focus({ preventScroll: true }); paper.paint(); } }, T(`g_${m}`));
      map.hide(); side.hidden = !names && !traced() && !go; side.replaceChildren(traced() || go ? h("div", { class: "ns-choose" }, go, traced() ? h("div", { class: "ns-choose", role: "group", "aria-label": T("ground") }, ...LEVELS[G.level].under.map(under)) : "") : "", names); return;
    }
    const box = A.box || FRAME;
    card.style.setProperty("--shape", (box[2] - box[0]) / (box[3] - box[1])); side.replaceChildren(h("p", { class: "ns-carry" }, T("carry")), go, card);
    map.show(); map.look(A.box); map.draw((g) => { always(g, 1); const names = card.clientWidth > 210; aid(g, 1, names); tipsOn(g, names); }); enlarge(big);
  }
  function enlarge(on) { big = on; card.classList.toggle("big", on); card.setAttribute("aria-expanded", String(on)); card.setAttribute("aria-label", T(on ? "map_small" : "map_big")); paper.refit(); }
  // what lies over a corner of the desk (the outline of the country, the small map) never covers the sheet or the frame that is shown large: it is fitted in under it or beside it, where it stays larger. And it stands above the buttons,
  // for a line that begins under a button cannot be drawn; only a very low screen has no place for that
  function room(part) {
    const d = desk.getBoundingClientRect(), box = part || FRAME, shape = (box[2] - box[0]) / (box[3] - box[1]), size = (f) => Math.min(d.width - f.left - f.right, (d.height - f.top - f.foot) * shape), larger = (a, b) => (size(a) >= size(b) ? a : b);
    // who made the map stands beside the scale; on a narrow desk below it, in a row of its own
    const z = desk.currentCSSZoom || 1, tight = d.width < 780 * z && (phase === "seen" || traced() || !!rim), low = (tight ? 24 : 10) * z; desk.classList.toggle("tight", tight);
    const above = fitted((tight ? 76 : 62) * z), over_ = fitted(low); return size(above) > size(over_) * 0.75 ? above : over_;
    function fitted(foot) {
      const free = { left: 10, right: 10, top: 10, low, foot };
      if (phase !== "draw") return free;
      const w = where.getBoundingClientRect(), f = part ? larger({ ...free, top: w.bottom - d.top + 6 }, { ...free, right: d.right - w.left + 6 }) : free;          // (the outline stands there only while a part of the sheet is seen)
      if (way !== "karta" || side.hidden) return f;
      const c = card.getBoundingClientRect(); if (!c.width || c.right <= d.left + 1 || c.top >= d.bottom) return f;
      const m = larger({ ...f, top: Math.max(f.top, c.bottom - d.top + 8) }, { ...f, left: c.right - d.left + 8 });
      return size(m) > size(f) * 0.4 ? m : f;          // (made large on a phone it takes the whole desk until it is tapped again)
    }
  }
  function undo() { if (phase !== "draw" || !G.open.strokes.length) return; G.open.strokes.pop(); buttons(); paper.paint(); }
  function tip() { if (phase !== "draw" || G.open.tips >= TIPS.length) return; G.open.tips++; buttons(); if (way === "karta" && card.clientWidth < 210) enlarge(true); map.paint(); paper.paint(); }
  const tips = () => Array.from({ length: G.open.tips }, (_, i) => P.tip(G.open.task, i));
  function buttons() {
    if (phase !== "draw") return;
    const n = G.open.strokes.length, t = G.open.tips, held = act.contains(document.activeElement) ? document.activeElement : null, stay = held?.matches(":focus-visible") && held.dataset.do; sure = "";
    const skip = button(T("skip"), () => { if (sure !== "skip") { sure = "skip"; skip.textContent = T("skip_sure"); return; } rate(true); }, "quiet");
    act.replaceChildren(h("div", { class: "ns-row" }, button(T("rate"), () => rate(), "main"), skip), h("div", { class: "ns-row" }, h("button", { type: "button", class: "ns-btn quiet", "data-do": "undo", disabled: !n, onclick: undo }, T("undo")),
      kindOf(keyLike()) === "point" ? null : h("button", { type: "button", class: "ns-btn quiet", "data-do": "wipe", disabled: !n, onclick: () => { G.open.strokes = []; buttons(); paper.paint(); } }, T("wipe")),
      t < TIPS.length ? h("button", { type: "button", class: "ns-btn quiet", "data-do": "tip", onclick: tip }, T("tip", { n: Math.round(tipCost(G.level, t) * 100) })) : null), ...tips().map((x) => h("p", { class: "ns-tiptext" }, x.say)));
    // the pressed button was made anew: who goes by keys stays on it while it can be pressed, everybody else is back at the task, where Enter and Ctrl+Z work
    if (held) (act.querySelector(`[data-do="${stay}"]:enabled`) || task.querySelector("h2")).focus({ preventScroll: true });
  }
  function rate(skip = false) {
    if (phase !== "draw") return;
    if (!skip) paper.settle();
    const { task: id, strokes, tips: used } = G.open;
    if (!skip && !strokes.length) { say(T("nothing")); return; }
    const w = worth(P, id, G.level, skip ? [] : strokes, used); seen = P.truth(id); phase = "seen"; play.classList.add("seen"); last = w; ratedAt = performance.now();
    G.rounds.push({ task: id, key: w.key, strokes: skip ? [] : strokes, tips: used, ms: Math.min(864e5, G.open.ms + Date.now() - since), hit: w.hit, cover: w.cover, mark: w.mark, off: w.off === null ? null : Math.round(w.off), points: w.points });
    if (strokes.length && !skip) { const x = { task: id, key: w.key, name: ask.name, level: G.level, hit: w.hit, cover: w.cover, mark: worth(P, id, "srednja", strokes, 0).mark, strokes }, old = layer.findIndex((y) => y.task === id); if (old < 0 || x.mark >= layer[old].mark) { turn++; if (old < 0) layer.push(x); else layer[old] = x; } }
    G.points += w.points; G.open = null; say(); head(); place(); help(); paper.pen = { ...paper.pen, on: false };
    const bar = (name, v) => h("div", { class: "ns-bar" }, h("span", {}, T(name)), h("i", { style: `--m:${v}%` }), h("b", {}, `${v} %`));
    const text = skip ? T("skipped") : w.off === null ? "" : w.cover === null && w.off < 1000 ? T("exact") : T(w.cover === null ? "off_dot" : "off_line", { n: km(w.off) });
    const on = button(T(G.rounds.length < ROUNDS ? "next" : "finish"), () => next(), "main");
    const under = (m) => h("button", { type: "button", "aria-pressed": String(ground === m), onclick: () => { ground = m; karte.again(); grounds.replaceChildren(...["satelit", "osm", "list"].map(under)); grounds.querySelector("[aria-pressed=true]").focus({ preventScroll: true }); paper.paint(); } }, T(`g_${m}`)), grounds = h("div", { class: "ns-choose", role: "group", "aria-label": T("ground") });
    grounds.append(...["satelit", "osm", "list"].map(under));
    act.replaceChildren(h("div", { class: "ns-row" }, on, h("p", { class: "ns-got" }, h("b", {}, T("got", { n: num(w.points) })), " ", T("got_say"))), skip ? "" : bar("hit", w.hit), skip || w.cover === null ? "" : bar("cover", w.cover), h("p", { class: "ns-off", role: "status" }, text, " ", seen.fact),
      h("p", { class: "ns-key" }, h("span", { class: "mine" }, T("mine")), h("span", { class: "truth" }, T("truth"))), grounds);
    if (paper.sees([...seen.line, ...G.rounds.at(-1).strokes.flatMap(pairs)])) paper.refit(); else paper.whole();          // a player who came close still sees the whole answer
    on.focus({ preventScroll: true });
    if (calm()) { shown = 1; paper.paint(); return; }
    const from = performance.now(); shown = 0; cancelAnimationFrame(frame);
    const grow = (t) => { shown = Math.max(0, Math.min(1, (t - from) / 700)); paper.paint(); if (shown < 1 && phase === "seen" && live) frame = requestAnimationFrame(grow); };
    frame = requestAnimationFrame(grow);
  }
  // (the button for the next round comes to the place of »Oceni«: the second half of a double click is not meant for it)
  function next() { if (phase !== "seen" || performance.now() - ratedAt < 400) return; if (G.rounds.length >= ROUNDS) end(); else round(); }

  // ------------------------------------------------------------ what stands on the sheet: quiet things to find one's way, the player's lines, and at the end the true ones
  // the country itself: its border, the rivers and the lakes. The rivers get names when the sheet is made larger
  function always(g, alpha) {
    for (const l of B.lakes) g.area(l, { colour: "#5f8db8", alpha: 0.55 * alpha });
    for (const r of B.rivers) g.line(r.line, { colour: "#8fb3d1", width: 1.6, alpha });
    for (const l of B.border) g.line(l, { colour: "#4c5f66", width: 2, alpha });
  }
  function aid(g, alpha, names) {
    for (const p of A.hills) g.area(p, { colour: "#8a7348", alpha: 0.28 * alpha });
    for (const r of A.rivers) g.line(r.line, { colour: "#5f8db8", width: 2, alpha });
    for (const m of A.dots) g.dot(m.at, { colour: "#5b6b66", r: 3.5, shape: styleOf(m.kind).shape, alpha });          // (many of its kind without a name, the asked one among them)
    for (const m of A.marks) g.keep(m.at);
    for (const m of A.marks) g.dot(m.at, { colour: "#33433e", r: m.kind === "vrh" ? 4.5 : 4, text: names ? m.name : "", shape: styleOf(m.kind).shape, alpha, shy: true });
    if (names && phase === "draw") for (const r of A.rivers) g.text(r.line, r.name, { colour: "#2f5b83", alpha });
  }
  // the other rivers have names when the sheet is made larger
  function called(g, alpha) { if (g.zoomed >= LEVELS[G.level].names) for (const r of B.rivers) if (r.name && !layer.some((x) => x.name === r.name) && !(way === "list" && A.rivers.some((x) => x.name === r.name))) g.text(r.line, r.name, { colour: "#5d7f9e", alpha }); }
  function tipsOn(g, names) {
    const { colour } = styleOf(P.kind(G.open.task));
    for (const t of tips()) { if (t.ring) g.circle(t.ring, t.ring[2], { colour }); for (const [e, n, name] of t.dots || []) g.dot([e, n], { colour, r: 6, ring: true, text: (names && name) || "" }); }
  }
  // what was drawn in the rounds and games before stays on the sheet, only not what would give away what is asked now or later
  function before(g, id) {
    const later = G.plan.slice(G.rounds.length + (phase === "draw" ? 1 : 0));
    const told = (n) => A.marks.some((m) => m.name === n) || A.rivers.some((r) => r.name === n);
    const alpha = phase === "seen" ? 0.35 : 0.75;
    for (const x of layer) {
      if (tells(P, id, { later }, x)) continue;
      const s = styleOf(x.key), l = x.strokes.map(pairs);
      if (x.key.startsWith("meja")) { for (const q of l) g.line(q, { colour: s.colour, width: 1.5, dash: s.dash, alpha: 0.3 }); continue; }          // (the true border stands there too: one's own only faintly)
      if (kindOf(x.key) === "point") g.dot(l[0][0], { colour: s.colour, r: 5, shape: s.shape, alpha, text: told(x.name) ? "" : x.name }); else { for (const q of l) g.line(q, { colour: s.colour, width: 2.5, dash: s.dash, alpha, halo: over ? 1.5 : 0 }); if (!told(x.name)) g.text(l[0], x.name, { colour: s.colour, alpha }); }
    }
  }
  function sheet(g) {
    if (!G || screen !== "play") return;
    const now = phase === "seen" ? G.rounds.at(-1) : G.open, key = phase === "seen" ? now.key : keyLike(), s = styleOf(key), shape = kindOf(key), strokes = now.strokes.map(pairs);
    // on a real map nothing of the sheet is needed, only the two lines side by side
    const true_ = over ? { colour: TRUE, width: 3.5, halo: 1.8, rim: INK } : { colour: INK, width: 2, halo: 1.5 };
    if (phase === "draw") { const all = g.zoomed < 1.15; where.classList.toggle("off", all); side.querySelector(".ns-near")?.setAttribute("aria-pressed", String(!!paper.close)); if (!all) put(shownPart, paper.part()); }
    if (phase === "seen" && !over && shape === "point") { if (strokes[0]) g.keep(strokes[0][0], { r: 8 }); g.keep(seen.line[0], { r: 7, text: ask.name }); }          // the names around leave the solution its place
    if (!over) always(g, phase === "seen" ? 0.6 : 1); else if (phase === "draw") for (const l of B.border) g.line(l, { colour: INK, width: 1.6, alpha: 0.7, halo: 1.2 });          // (the maps that are drawn over have no border)
    if (phase === "draw" && A.box) { const [e0, n0, e1, n1] = A.box; g.line([[e0, n0], [e1, n0], [e1, n1], [e0, n1]], { closed: true, colour: INK, width: 1.6, dash: [9, 5], halo: over || rim ? 1.6 : 0 }); }
    if (phase === "draw" || !over) before(g, now.task);
    if (phase === "seen") { if (!over) aid(g, 0.45, true); } else if (way === "list") { aid(g, fade.value / 100, true); tipsOn(g, true); called(g, fade.value / 100); } else called(g, 1);
    if (shape === "point") {
      const mine = strokes[0]?.[0];
      if (phase === "seen") { const to = seen.line[0]; if (mine) g.line([mine, [mine[0] + (to[0] - mine[0]) * shown, mine[1] + (to[1] - mine[1]) * shown]], { colour: over ? "#fff" : INK, width: 2, dash: [5, 5] }); if (mine) g.dot(mine, { colour: s.colour, r: 8, shape: s.shape }); if (!mine || shown === 1) g.dot(to, over ? { colour: TRUE, rim: INK, r: 8, text: ask.name } : { colour: INK, r: 7, ring: true, text: ask.name }); }
      else if (mine) g.dot(mine, { colour: s.colour, r: 8, shape: s.shape });
      return;
    }
    if (shape === "ring" && key !== "meja" && strokes.length) g.area(strokes.length === 1 ? strokes[0] : joinedOnce(now.strokes), { colour: s.colour, alpha: 0.13, hatch: s.hatch });
    for (const q of strokes) g.brush(q, { colour: s.colour, width: 10 });
    if (phase === "seen") { const l = shape === "ring" ? [...seen.line, seen.line[0]] : seen.line; g.line(shown < 1 ? part(l, shown) : l, true_); }
  }
  const part = (l, t) => { const all = length(l) * t; let s = 0; for (let i = 1; i < l.length; i++) { s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (s > all) return l.slice(0, i); } return l; };
  let joinedFor = null, joinedLine = null;
  const joinedOnce = (strokes) => { if (joinedFor !== strokes || joinedLine?.n !== strokes.length) { joinedFor = strokes; joinedLine = Object.assign(joined(strokes.map(pairs)), { n: strokes.length }); } return joinedLine; };

  // ------------------------------------------------------------ the end
  // the player's own map: everything of all the games, on white or on a real map; or other things in the same way ([{key, name, strokes, closed}]). The picture is always the whole sheet, as large as every other one; the one that is saved (plain) has lines of one pixel, all alike, and the five fixed points, so that drawings can be laid over each other
  function picture(canvas, wide, under = null, things = layer, plain = false) {
    const k = wide / (FRAME[2] - FRAME[0]), g = canvas.getContext("2d"), at = ([e, n]) => [(e - FRAME[0]) * k, (FRAME[3] - n) * k], f = wide / 640;
    canvas.width = wide; canvas.height = Math.round((FRAME[3] - FRAME[1]) * k); g.fillStyle = under ? "#c3d0d4" : "#fbfdfd"; g.fillRect(0, 0, canvas.width, canvas.height); g.lineJoin = g.lineCap = "round";
    const drawn = under && karte.draw(g, { px: at, k, W: canvas.width, H: canvas.height, q: 1 }, under);
    const draw = (p, closed) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...at(q)) : g.moveTo(...at(q)))); if (closed) g.closePath(); };
    if (!drawn) { g.strokeStyle = "#b9c6ca"; g.lineWidth = 1.2 * f; draw(P.border(), true); g.stroke(); }
    for (const x of things) {
      const s = styleOf(x.key);
      for (const q of x.strokes.map(pairs)) {
        if (plain && q.length > 1) { g.setLineDash([]); g.strokeStyle = s.colour; g.lineWidth = 1; draw(q, x.closed); g.stroke(); continue; }
        if (q.length > 1) { if (drawn) { g.setLineDash([]); g.strokeStyle = "#fff"; g.lineWidth = 4.4 * f; draw(q, x.closed); g.stroke(); } g.setLineDash((s.dash || []).map((v) => v * 0.7 * f)); g.strokeStyle = s.colour; g.lineWidth = 2.6 * f; draw(q, x.closed); g.stroke(); continue; }
        const [cx, cy] = at(q[0]), r = 4.2 * f; g.setLineDash([]); g.beginPath(); if (s.shape === "peak") { g.moveTo(cx, cy - r * 1.2); g.lineTo(cx + r * 1.2, cy + r * 0.9); g.lineTo(cx - r * 1.2, cy + r * 0.9); g.closePath(); } else if (s.shape === "lake") g.ellipse(cx, cy, r * 1.4, r * 0.8, 0, 0, 7); else g.arc(cx, cy, r, 0, 7);
        g.fillStyle = s.colour; g.strokeStyle = "#fff"; g.lineWidth = 1.2 * f; g.stroke(); g.fill();
        g.font = `600 ${8.5 * f}px "Segoe UI", system-ui, sans-serif`; g.lineWidth = 2.4 * f; g.strokeText(x.name, cx + r + 3 * f, cy + 3 * f); g.fillText(x.name, cx + r + 3 * f, cy + 3 * f);
      }
    }
    for (const { name, at: p } of plain ? FIXED : []) {
      const [x, y] = at(p), r = 3.6 * f; g.setLineDash([]);
      for (const [w, c] of [[3.6, "#fff"], [1.3, INK]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.moveTo(x - 1.7 * r, y); g.lineTo(x + 1.7 * r, y); g.moveTo(x, y - 1.7 * r); g.lineTo(x, y + 1.7 * r); g.lineWidth = w * f; g.strokeStyle = c; g.stroke(); }
      g.font = `600 ${7.5 * f}px "Segoe UI", system-ui, sans-serif`; g.lineWidth = 2.2 * f; g.strokeStyle = "#fff"; g.fillStyle = INK; g.strokeText(name, x + 2 * r, y - r); g.fillText(name, x + 2 * r, y - r);
    }
    // the picture goes out into the world: who made what lies under the drawing stands on it
    const who = drawn ? KARTE[under].by : T("outline_by"); g.setLineDash([]); g.font = `${7 * f}px "Segoe UI", system-ui, sans-serif`; g.lineWidth = 2 * f; g.strokeStyle = "#fff"; g.fillStyle = "#3c4f55"; g.strokeText(who, 6 * f, canvas.height - 6 * f); g.fillText(who, 6 * f, canvas.height - 6 * f);
    return canvas;
  }
  // the same as a file that any map can read (GeoJSON, WGS84); it says what was drawn and how well, nothing about who drew it
  function geojson(things = layer, says = (x) => ({ tezavnost: T(x.level), natancnost: x.hit, pokritost: x.cover })) {
    const at = ([e, n]) => { const { lat, lon } = wgs(e, n); return [+lon.toFixed(6), +lat.toFixed(6)]; };
    return { type: "FeatureCollection", name: T("title"), poravnava: refs(at), features: things.map((x) => ({ x, geometry: geometry(x.key, x.strokes, at) })).filter((f) => f.geometry).map(({ x, geometry: shape }) => ({ type: "Feature", properties: { ime: x.name, vrsta: T(`k_${x.key.split(":")[0]}`), barva: styleOf(x.key).colour, ...says(x) }, geometry: shape })) };
  }
  function save(name, blob) { const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
  const saves = (canvas, name = "moja-slovenija", layer_ = () => geojson()) => [button(T("save_pic"), () => canvas().toBlob((b) => b && save(`${name}.png`, b)), "quiet"), wgs ? button(T("save_layer"), () => save(`${name}.geojson`, new Blob([JSON.stringify(layer_())], { type: "application/geo+json" })), "quiet") : ""];
  // a map of drawn things with the choice of what lies under it
  function board(name, things) {
    const pic = h("canvas", { class: "ns-pic", role: "img", "aria-label": name }); let under = "list";
    const who = h("p", { class: "ns-off" }), redraw = () => { picture(pic, 1300, under === "list" ? null : under, things); who.textContent = under === "list" ? T("outline_by") : KARTE[under].by; }, choose = h("div", { class: "ns-choose", role: "group", "aria-label": T("ground") });
    const pick = (m) => h("button", { type: "button", "aria-pressed": String(under === m), onclick: () => { under = m; karte.again(); fill(); choose.querySelector("[aria-pressed=true]").focus({ preventScroll: true }); redraw(); } }, T(`g_${m}`)), fill = () => choose.replaceChildren(...["list", "satelit", "osm"].map(pick));
    fill(); repaint = redraw; redraw();
    return { out: () => picture(h("canvas"), 1300, under === "list" ? null : under, things, true), parts: [h("h1", {}, name), pic, choose, who] };
  }
  // a finished game stays in this browser, for the layer »Moje risbe« of Online map (moje.js); looked at again it is still one drawing
  const moje = createMoje(), ids = new WeakMap();
  function kept(game) {
    // kept once: one that the player has deleted since, here or on the map, does not come back when the page of the end is seen again
    const again = ids.has(game); if (!again) ids.set(game, newId());
    const id = ids.get(game), how = !again ? moje.add({ id, day: dayOf(Date.now()), rounds: game.rounds }) : moje.all().some((x) => x.id === id) ? "ok" : "none", say = h("span", {}, T(`mine_${how}`));
    if (how === "none") return null;
    const p = h("p", { class: "ns-off", role: "status" }, say); if (how === "ok") p.append(" ", twice(T("mine_drop"), T("drop_sure"), () => { const gone = moje.remove(id); p.replaceChildren(T(gone ? "mine_dropped" : "shut")); }));
    return p;
  }
  function mineAll() {
    const n = moje.all().length; if (!n) return null;
    const p = h("p", { class: "ns-off", role: "status" }, T("mine_n", { n }), " ", twice(T("mine_clear"), T("clear_sure"), () => { p.replaceChildren(T(moje.clear() ? "mine_dropped" : "shut")); })); return p;
  }
  function end() {
    phase = ""; done = G; show("end"); head();
    const by = new Map(), most = ROUNDS * 100 * LEVELS[G.level].times, { out, parts } = board(T("end"), layer);
    for (const x of G.rounds) by.set(pen(x.key), [...(by.get(pen(x.key)) || []), x.mark]);
    page.replaceChildren(h("div", { class: "ns-end" }, h("div", {}, ...parts),
      h("div", {}, h("p", { class: "ns-sum" }, h("b", {}, num(G.points)), " ", T("end_say", { m: num(most) })), h("p", {}, T("layer_say", { n: layer.length })), h("div", { class: "ns-row" }, button(T("again"), () => home(), "main"), ...(layer.length ? saves(out) : [])), kept(G), handing(G),
        h("h2", {}, T("by_kind")), h("div", { class: "ns-kinds" }, ...KINDS.filter((k) => by.has(k)).map((k) => { const v = Math.round(by.get(k).reduce((s, x) => s + x, 0) / by.get(k).length); return h("div", { class: "ns-bar", "data-pen": k }, h("span", {}, T(`l_${k}`)), h("i", { style: `--m:${v}%` }), h("b", {}, `${v} %`)); })))));
    page.scrollTop = 0; page.querySelector(".main").focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ a finished game goes to the common layer
  // one press, no account, no name; the link is there only where that is not, or does not work. How far a game came belongs to the game, not to the page: the answer may come when another page is on the screen
  function handing(game) {
    if (!oddaja) return sending();
    if (!hands.has(game)) hands.set(game, { ...oddaja.make(game), how: "", words: "", kept: true, busy: false });
    const d = hands.get(game); if (!d.doc) return null;
    const act_ = h("div", { class: "ns-row" }), said_ = h("p", { class: "ns-sent", role: "status" }), else_ = h("div", { class: "ns-send" }), box = h("div", { class: "ns-send" }, act_, h("p", { class: "ns-off" }, T("hand_say"), " ", h("a", { href: `${drawings}/zasebnost`, target: "_blank", rel: "noopener" }, T("hand_more"))), said_, else_);
    d.box = box; d.fill = (news = heard(d)) => {
      const held = box.contains(document.activeElement);
      act_.replaceChildren(!d.busy && d.how === "ok" ? takeBack(d.token, "", (gone) => taken(d.token, gone, false)) : !d.busy && d.how === "no" ? "" : giver(d));
      const link_ = !d.busy && (d.how === "later" || d.how === "no") ? sending() : null; else_.replaceChildren(...(link_ ? [h("p", { class: "ns-off" }, T("hand_link")), link_] : []));
      said_.textContent = news; if (held) act_.querySelector("button")?.focus({ preventScroll: true });
    };
    d.fill(); return box;
  }
  const heard = (d) => (d.busy ? "" : { "": "", ok: T("hand_ok") + (d.kept ? "" : ` ${T("hand_shut")}`), later: d.words || T("hand_later"), no: d.words || T("hand_no"), new: d.words }[d.how]);
  const giver = (d, of = "") => { const text = T(d.leaves ? "hand_busy_back" : d.busy ? "hand_busy" : d.how === "later" ? "retry" : "give"), b = button(text, () => give(d), "quiet"); if (of) b.setAttribute("aria-label", `${text}: ${of}`); return b; };
  // (leaves: it is just being taken back; sent now, it would stay on the server without anybody knowing)
  async function give(d) {
    if (d.busy || d.leaves) return; d.busy = true; d.fill(); relist();
    Object.assign(d, await oddaja.send(d)); d.busy = false; if (live) { d.fill(); relist(d.box.isConnected ? "" : heard(d)); }          // (an older game has no box: the list says it)
  }
  const handed = (token) => [...hands].find(([, x]) => x.token === token) || [];
  const takeBack = (token, of, then) => { let busy = false; const b = twice(T("back"), T("back_sure"), async () => { if (busy) return; busy = true; b.textContent = T("hand_busy_back"); const [, d] = handed(token); if (d) { d.leaves = true; if (!d.box.contains(b)) d.fill(); } for (const x of b.parentElement.querySelectorAll("button")) if (x !== b) x.disabled = true; const gone = await oddaja.withdraw(token); busy = false; if (d) d.leaves = false; if (live) then(gone); }, of); return b; };
  // taken back, from the box of the game or from the list: the game can be handed over again, as a new drawing
  function taken(token, gone, list) {
    const [game, d] = handed(token), news = T(gone ? "back_ok" : "back_no");
    if (d && gone) Object.assign(d, oddaja.make(game), { how: "", words: "" });
    d?.fill(list ? undefined : news); relist(list ? news : "");
  }
  // what was handed over from this browser, also on another day: it can be taken back. And what did not come through on this visit can be sent again
  function relist(news = "") {
    const at = page.querySelector(".ns-given"); if (!at) return;
    const held = at.contains(document.activeElement), open_ = !!at.querySelector("details")?.open; at.replaceChildren(...gave(news, open_)); if (held) (at.querySelector("summary") || page.querySelector(".main") || page.querySelector(".ns-btn")).focus({ preventScroll: true });
  }
  function gave(news = "", open_ = false) {
    const all = oddaja?.all() || []; if (!all.length && !news) return [];
    const told = h("p", { class: "ns-sent", role: "status" }); setTimeout(() => { told.textContent = news; }, 60);          // (a status is read when it changes)
    const row = (x) => { const [game, d] = handed(x.token), text = T("hand_row", { day: dayText(x.day), level: T(x.level), n: x.n }) + (x.sent ? "" : `, ${T("hand_unsure")}`);
      return h("li", { class: "ns-row" }, h("span", {}, text), d && game !== done && (d.busy || d.how === "later") ? giver(d, text) : null, takeBack(x.token, text, (gone) => taken(x.token, gone, true))); };
    return [told, all.length ? h("details", { class: "ns-list", open: open_ ? "" : null }, h("summary", {}, T("hand_list", { n: all.length })), h("ul", {}, ...all.map(row))) : ""];
  }

  // ------------------------------------------------------------ drawings that go from one to another in a link
  // on a phone its own window for sharing opens, elsewhere the link is copied; where neither is allowed it stands there to be copied by hand
  function sending() {
    if (!link || !layer.length) return null;
    const out = h("div", { class: "ns-sent", role: "status" });
    return h("div", { class: "ns-send" }, h("div", { class: "ns-row" }, button(T("send"), async () => {
      const { code, left } = written([...layer].sort((a, b) => b.mark - a.mark), { id: (myId ||= newId()), turn, room: LONGEST - link.address.length - 3 }), url = `${link.address}#r=${code}`, more = left ? h("p", {}, T("send_left", { n: left })) : "";
      if (!code) { out.replaceChildren(h("p", {}, T("send_none"))); return; }
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: T("title"), url }); out.replaceChildren(more); return; } catch (e) { if (e.name === "AbortError") { out.replaceChildren(); return; } } }
      try { await navigator.clipboard.writeText(url); out.replaceChildren(h("p", {}, T("send_copied")), more); }
      catch { const field = h("input", { type: "text", readonly: true, value: url, "aria-label": T("send_link"), onfocus: () => field.select() }); out.replaceChildren(h("p", {}, T("send_by_hand")), field, more); field.focus(); }
    })), h("p", { class: "ns-off" }, T("send_say")), out);
  }
  const dayText = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString("sl-SI") : "?");
  const today = () => dayOf(Date.now());
  const saveMod = (drawings) => button(T("save_mod"), () => save("prejete-risbe.json", new Blob([file(drawings)], { type: "application/json" })), "quiet");
  // a button that asks once more before it does what cannot be taken back
  // (the second half of a double click is not the answer)
  const twice = (text, sure_, run, of = "") => { let asked = 0; const b = button(text, () => { if (!asked) { asked = performance.now(); b.textContent = sure_; if (of) b.setAttribute("aria-label", `${sure_} ${of}`); } else if (performance.now() - asked > 400) run(); }, "quiet"); if (of) b.setAttribute("aria-label", `${text}: ${of}`); return b; };
  // the drawing in the address of the page: looked at, and kept only when the player says so
  function look() {
    const code = link?.sent() ?? null; if (code === null) return false;
    leave("came");
    const d = zbirka.open(code, today()), go = button(T("came_play"), () => home(), d ? "quiet" : "main");
    if (!d) { page.replaceChildren(h("div", { class: "ns-hello" }, h("h1", {}, T("came_none")), h("p", { class: "ns-lead", role: "alert" }, T("came_bad")), h("div", { class: "ns-row" }, go))); return true; }
    const things = Object.entries(d.things).map(([key, strokes]) => ({ key, name: P.named(key), strokes })), out = h("div", { class: "ns-sent", role: "status" }), had = zbirka.has(d);
    const add = button(T(had ? "joint" : "came_add"), () => { const done = zbirka.add(code, today()); if (done === "ok" || done === "had") joint(done === "ok" ? T("added") : ""); else out.replaceChildren(h("p", {}, T({ full: "full", bad: "came_bad" }[done] || "shut")), h("div", { class: "ns-row" }, saveMod([d]))); }, "main");
    page.replaceChildren(h("div", { class: "ns-end" }, h("div", {}, ...board(T("came"), things).parts), h("div", {}, h("p", { class: "ns-lead" }, T("came_say", { n: things.length })), h("div", { class: "ns-row" }, add, had ? "" : button(T("came_refuse"), () => joint(T("refused")), "quiet")), out, h("p", { class: "ns-off" }, T(had ? "came_had" : { newer: "came_newer", older: "came_older" }[zbirka.knows(d)] || "came_keep")), h("div", { class: "ns-row" }, go))));
    page.scrollTop = 0; add.focus({ preventScroll: true });
    return true;
  }
  // one Slovenia of all drawings that were added
  function joint(news = "", { counted = false, list = false } = {}) {
    leave("joint");
    const all = zbirka.all(); if (!counted && all.reduce((n, d) => n + Object.keys(d.things).length, 0) > 300) { page.replaceChildren(h("p", { class: "ns-lead", role: "status" }, T("loading"))); setTimeout(() => { if (live && screen === "joint") joint(news, { counted: true, list }); }, 50); return; }          // (hundreds of drawings take a second or more)
    const back = button(T("again"), () => home(), all.length ? "quiet" : "main"), told = h("p", { class: "ns-news", role: "status" }), title = () => { const t = page.querySelector("h1"); t.tabIndex = -1; t.focus({ preventScroll: true }); setTimeout(() => { told.textContent = news; }, 60); };          // (a status is read when it changes, not when it comes with the page)
    if (!all.length) { page.replaceChildren(h("div", { class: "ns-hello" }, h("h1", {}, T("joint")), news ? told : "", h("p", { class: "ns-lead" }, T("joint_none")), h("div", { class: "ns-row" }, back))); title(); return; }
    const things = Object.entries(together(all).things).map(([key, { n, line }]) => ({ key, n, name: P.named(key), strokes: [key === "meja" ? [...line, line[0], line[1]] : line], closed: kindOf(key) === "ring" })), { out, parts } = board(T("joint"), things);
    const rows = all.map((d) => { const row = T("joint_row", { day: dayText(d.day), n: Object.keys(d.things).length }); return h("li", { class: "ns-row" }, h("span", {}, row), twice(T("drop"), T("drop_sure"), () => joint(zbirka.remove(d.id) ? T("dropped") : T("shut"), { list: true }), row)); });
    page.replaceChildren(h("div", { class: "ns-end" }, h("div", {}, ...parts), h("div", {}, told, h("p", {}, T("joint_say", { n: all.length, m: things.length })), h("div", { class: "ns-row" }, ...saves(out, "skupna-slovenija", () => geojson(things, (x) => ({ risb: x.n }))), saveMod(all)), h("p", { class: "ns-off" }, T("joint_keep")), h("div", { class: "ns-row" }, back),
      h("details", { class: "ns-list", open: list ? "" : null }, h("summary", {}, T("joint_list")), h("ul", {}, ...rows), twice(T("clear"), T("clear_sure"), () => joint(zbirka.clear() ? T("cleared") : T("shut")))))));
    if (!list) page.scrollTop = 0; told.hidden = !news; title();
  }

  // ------------------------------------------------------------ the start
  const keys = (e) => {
    if (e.key === "Enter" && e.repeat) { e.preventDefault(); return; }          // a key that is held down goes neither through the rounds nor past the end
    if (screen !== "play") return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ") { e.preventDefault(); undo(); return; }
    if (e.key === "Escape" && big) { enlarge(false); return; }
    if (e.key !== "Enter" || e.target.closest?.("button, a, input")) return;
    e.preventDefault(); if (phase === "draw") rate(); else next();
  };
  root.addEventListener("keydown", keys);
  const drop = () => { live = false; clearTimeout(hush); cancelAnimationFrame(frame); root.removeEventListener("keydown", keys); paper.drop(); map.drop(); root.replaceChildren(); root.classList.remove("ns"); };
  async function load(again = false) {
    page.replaceChildren(h("p", { class: "ns-lead", role: "status" }, T("loading")));
    try { const r = await fetch(data, again ? { cache: "reload" } : {}); if (!r.ok) throw new Error(`HTTP ${r.status}`); P = open(await r.json()); if (link) zbirka = createZbirka(P.keys()); if (drawings) oddaja = createOddaja(drawings, P.keys()); if (live && !look()) home(); }
    catch (e) { console.error("narisi-slovenijo", e); if (live) { page.replaceChildren(h("div", { class: "ns-hello" }, h("p", { class: "ns-lead", role: "alert" }, T("failed")), h("div", { class: "ns-row" }, button(T("retry"), () => load(true), "main")))); if (again) page.querySelector(".main").focus(); } }
  }
  head(); await load();          // (with ✕: the way out is there also when the data does not come)
  return { drop, look: () => { if (P && live) look(); }, state: () => ({ screen, phase, way, big, round: G ? G.rounds.length : 0, points: G?.points ?? 0, level: G?.level ?? chosen, strokes: G?.open?.strokes.length ?? 0, tips: G?.open?.tips ?? 0, last: last && { hit: last.hit, cover: last.cover, points: last.points }, layer: layer.length, handed: hands.get(G ?? done)?.how ?? null }) };
}
