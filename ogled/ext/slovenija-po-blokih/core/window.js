// The window of the game, the same on the map and in Slovenija 3D: what is saved, the colours, place or take away, and for trying a faster clock.
//
// Contract:
//   gameWindow(M, S, {place(), home(last), where}) -> {colour, mode: "put" | "take", say(reason | "", bad), aimed(on), home(), refresh(), stop()}      M = modkit's M
//     place() is called by the button »Postavi tukaj« (touch: the first tap aims, the second one or this button places);  home(last): show the last placed block
//     where = "map" | "3d": the words that differ
import { h } from "/shell/dom.js";
import { btn, choice, field, note, row } from "/shared/modkit.js";
import { FULL } from "./rules.js";
import { PALETTE } from "./palette.js";

export function gameWindow(M, S, { place, home, where }) {
  const T = M.T, names = T("colours").split(","), st = { colour: M.shared.colour ?? 9, mode: M.shared.mode ?? "put" }, api = st;
  const count = h("div", { class: "mk-big bloki-count", role: "timer" }), next = h("div", { class: "mk-note bloki-next" }), total = note("");
  const put = btn(T(`place_${where}`), () => place(), { primary: true });
  put.hidden = true;
  const swatch = PALETTE.map((p, i) => h("button", { type: "button", class: "mk-btn bloki-colour", title: names[i], "aria-label": names[i], style: `background:${p}`, onclick: () => { st.colour = M.shared.colour = i; if (st.mode !== "put") modes[0].click(); mark(); st.onChange?.(); } }));
  const modes = ["put", "take"].map((m) => btn(T(`mode_${m}`), () => { st.mode = M.shared.mode = m; mark(); st.onChange?.(); }));
  const mark = () => { swatch.forEach((b, i) => { b.classList.toggle("on", i === st.colour); b.setAttribute("aria-pressed", String(i === st.colour)); }); modes.forEach((b, i) => { const on = ["put", "take"][i] === st.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); put.textContent = T(st.mode === "put" ? `place_${where}` : "take_here"); };
  const speed = choice([[60000, T("every_60")], [10000, T("every_10")], [1000, T("every_1")], [0, T("every_0")]], 60000, (v) => { S.every(+v).then(refresh); speed.blur(); }, T("speed"));
  const back = btn(T("home"), () => S.last && home(S.last));
  let told = "";
  function refresh() {
    const c = S.clock();
    if (!S.started) { count.textContent = T("reading"); next.textContent = S.failing ? T("reading_failed") : ""; total.textContent = ""; back.disabled = true; return; }
    if (document.activeElement !== speed && speed.value !== String(c.every)) speed.value = String(c.every);
    count.textContent = c.every ? T("saved", { n: c.n, full: FULL }) : T("free");
    const s = Math.ceil(c.left / 1000);
    next.textContent = !c.every ? T("free_note") : c.n >= FULL ? T("full") : T("next", { t: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` });
    total.textContent = T("total", { n: S.count }) + (S.failing ? ` ${T("failing")}` : "");
    total.classList.toggle("warn", S.failing);
    if (told === "wait" && c.n > 0) api.say("");
    back.disabled = !S.last;
  }
  M.body.append(count, next, h("div", { class: "bloki-colours", role: "group", "aria-label": T("colour") }, swatch), row(...modes), row(put), note(T(`how_${where}`)), row(back), total,
    h("details", { class: "bloki-try" }, h("summary", {}, T("try")), field(T("speed"), speed), note(T("try_note"))));
  mark(); refresh();
  const off = S.on(refresh), clock = M.clock(refresh, 500);
  Object.assign(api, { refresh, clock,
    say(why, bad = true) { told = why; M.say(why ? T(`no.${why}`) : "", bad && !!why); },
    aimed(on) { put.hidden = !on; },
    home: () => S.ready.then(() => { if (S.last && M.isOpen()) home(S.last); }),
    stop() { off(); } });
  return api;
}
