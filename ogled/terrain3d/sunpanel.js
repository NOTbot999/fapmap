// The "▶ Sonce v živo" block under the Sonce slider (⛰ 3D teren → Sonce): play/pause, the simulated clock, the
// speed buttons and a date/time field. With the manual sun only the ▶ button and a note show; the clock, the speed
// buttons and the date field show once the real sun is on (playing or paused at a moment), the speed and the date in
// the sub-section "Hitrost, datum in ura" (open or closed as the user left it, S.sections.sunmore). It only reads S.sunPlay and calls set/act; the view runs the clock (sunplay.js).
// Contract: buildSunPlay({S, set, act, P}) -> element with .refresh() (play state, speed) and
//   .show({ms, azimuth, altitude, live}) (the clock line; called on every sun update)
//   act("sunnow")  jump to the real time now;  act("sunat", ms)  set the moment

import { h } from "../shell/dom.js";
import { addSpeed, slowSpeed, STEPS, SLOW } from "./sunplay.js";
import { toLj, ljInputValue, parseLjInput } from "./sunpos.js";
import { fold } from "./ui.js";
import { sectionOpen } from "./panelfold.js";

const num = (v) => String(v).replace(".", ",");
export function speedText(s, P) {
  if (s === 1) return P("sun_speed_real");
  return `${s < 0 ? "−" : ""}×${num(Math.abs(s))}${s < 0 ? ` ${P("sun_back")}` : ""}`;
}

export function buildSunPlay({ S, set, act, P }) {
  const speed = (v) => set("sunPlay.speed", v);
  const btn = (label, title, fn) => h("button", { type: "button", title, onclick: fn }, label);
  const play = h("button", { type: "button", class: "t3-sunplay-btn", onclick: () => set("sunPlay.on", !S.sunPlay.on) });
  const clock = h("div", { class: "t3-sunclock" });
  const where = h("small", { class: "note" });
  const speedOut = h("span", { class: "val" });
  const minus = STEPS.slice().reverse().map((d) => btn(`−×${d}`, P("sun_minus_title"), () => speed(addSpeed(S.sunPlay.speed, -d))));
  const plus = STEPS.map((d) => btn(`+×${d}`, P("sun_plus_title"), () => speed(addSpeed(S.sunPlay.speed, d))));
  const slow = SLOW.map((k) => btn(`×${num(k)}`, P("sun_slow_title"), () => speed(slowSpeed(S.sunPlay.speed, k))));
  const input = h("input", { type: "datetime-local", step: 60 });
  input.addEventListener("change", () => { const ms = parseLjInput(input.value); if (ms !== null) act("sunat", ms); });
  const more = fold({ title: P("sun_more"), open: sectionOpen(S.sections, "sunmore"), onToggle: (v) => set("sections.sunmore", v) },
    h("div", { class: "t3-row" }, h("span", { class: "lab" }, P("sun_speed"), speedOut)),
    h("div", { class: "t3-btns t3-sunspeed" }, minus),
    h("div", { class: "t3-btns t3-sunspeed" }, plus),
    h("div", { class: "t3-btns t3-sunspeed" }, slow,
      btn(P("sun_real"), P("sun_real_title"), () => speed(1)), btn(P("sun_now"), P("sun_now_title"), () => act("sunnow"))),
    h("label", { class: "t3-row" }, h("span", { class: "lab" }, P("sun_moment")), input));
  more.classList.add("t3-sunmore");
  const el = h("div", { class: "t3-sunplay" }, play, clock, where, more);
  let live = false;                                   // the light follows the simulated clock (last .show())

  el.refresh = () => {
    const on = !!S.sunPlay.on;
    play.textContent = on ? P("sun_pause") : P("sun_play");
    play.classList.toggle("on", on);
    speedOut.textContent = speedText(S.sunPlay.speed, P);
    clock.hidden = more.hidden = !(on || live);
  };
  el.show = ({ ms, azimuth, altitude, live: isLive }) => {
    live = !!isLive;
    el.refresh();
    const c = toLj(ms), p2 = (n) => String(n).padStart(2, "0");
    clock.textContent = `${c.d}. ${c.mo}. ${c.y}, ${p2(c.h)}:${p2(c.mi)} ${c.dst ? P("sun_summer") : P("sun_winter")}`;
    clock.classList.toggle("off", !live);
    where.textContent = !live ? P("sun_manual")
      : altitude > 0 ? P("sun_up").replace("{alt}", Math.round(altitude)).replace("{az}", Math.round(azimuth))
        : altitude > -6 ? P("sun_twilight") : P("sun_night");
    if (document.activeElement !== input) input.value = ljInputValue(ms);
  };
  el.refresh();
  return el;
}
