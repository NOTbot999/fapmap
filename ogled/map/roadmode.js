// »Način za pot« (user 29. 12. 2026): while a track is recorded on a phone the screen stays on, nearly black, with large numbers. A web page gets no places when the phone is locked
// or another app is in front, so the screen has to stay on; what was missed anyway is marked as a gap (trackway.js).
//
// Contract:
//   createAwake({nav, doc, onChange}) -> {on(), off(), state}      state: "off" | "on" | "none" (this browser cannot) | "refused" (battery saver); asked again when the page is seen again
//   createRoad({T, read, stop, onClose}) -> {open(), close(), paint(), isOpen()}
//        read() -> {len, up, secs, speed, gaps, state, kept: false = the points cannot be stored now, late: s since the last good place | null, loose: the newest place is too inexact}
//        stop() is called only after the second button; leaving the screen does not stop the recording
import { h, clear } from "../shell/dom.js";

export function createAwake({ nav = navigator, doc = document, onChange = () => {} } = {}) {
  let want = false, lock = null, asking = false, state = "off";
  const say = (s) => { if (s !== state) { state = s; onChange(s); } };
  async function ask() {
    if (!want || lock || asking || doc.visibilityState !== "visible") return;
    if (!nav.wakeLock?.request) { say("none"); return; }
    asking = true;
    try {
      const got = await nav.wakeLock.request("screen");
      if (!want) { got.release().catch(() => {}); return; }
      lock = got; say("on");
      got.addEventListener("release", () => { if (lock === got) { lock = null; if (want) { say("refused"); ask(); } } });
    } catch { say("refused"); } finally { asking = false; }
  }
  doc.addEventListener("visibilitychange", ask);
  return { on() { want = true; return ask(); }, off() { want = false; const l = lock; lock = null; l?.release().catch(() => {}); say("off"); }, get state() { return state; }, end() { this.off(); doc.removeEventListener("visibilitychange", ask); } };
}

const two = (n) => String(n).padStart(2, "0"), dec = (v, n) => v.toFixed(n).replace(".", ",");
export const clock = (s) => `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(Math.floor(s) % 60)}`;
export const way = (m) => (m < 1000 ? [String(Math.round(m)), "m"] : [dec(m / 1000, 2), "km"]);

export function createRoad({ T, read, stop, onClose = () => {} }) {
  let el = null, timer = null, asked = null, put = {};
  const big = (id, name) => { const v = h("b", { id: `road-${id}` }), u = h("small", {}); put[id] = (a, b = "") => { v.textContent = a; u.textContent = b; }; return h("div", { class: "road-n" }, h("span", {}, name), h("div", {}, v, " ", u)); };
  const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (asked) question(false); else road.close(); } };
  function question(on) {
    clearTimeout(asked); asked = on ? setTimeout(() => question(false), 10000) : null;
    const box = el.querySelector(".road-acts");
    clear(box).append(...(on
      ? [h("p", { id: "road-q" }, T("stop_q")), h("button", { type: "button", class: "road-b bad", id: "road-yes", disabled: true, onclick: () => { road.close(); stop(); } }, T("stop_yes")), h("button", { type: "button", class: "road-b main", id: "road-no", onclick: () => question(false) }, T("stop_no"))]
      : [h("button", { type: "button", class: "road-b main", id: "road-back", onclick: () => road.close() }, T("back")), h("button", { type: "button", class: "road-b", id: "road-stop", onclick: () => question(true) }, T("stop"))]));
    box.querySelector(on ? "#road-no" : "#road-back").focus();
    // a double tap: »no« lies where »stop« was, and »yes« takes no touch at first
    if (on) setTimeout(() => { const yes = el?.querySelector("#road-yes"); if (yes) yes.disabled = false; }, 800);
  }
  const road = {
    isOpen: () => !!el,
    open() {
      if (el) return;
      el = h("section", { class: "road", id: "road", role: "dialog", "aria-modal": "true", "aria-label": T("title") },
        h("div", { class: "road-say", id: "road-say", role: "status" }),
        h("div", { class: "road-ns" }, big("len", T("len")), big("time", T("time")), big("speed", T("speed")), big("up", T("up"))),
        h("div", { class: "road-acts" }));
      document.body.append(el);
      if (el.showPopover) { el.popover = "manual"; el.showPopover(); }
      el.addEventListener("keydown", esc);
      question(false); road.paint(); timer = setInterval(road.paint, 1000);
    },
    paint() {
      if (!el) return;
      const r = read();
      put.len(...way(r.len)); put.time(clock(r.secs)); put.speed(r.speed == null ? "–" : dec(r.speed, 1), "km/h"); put.up(r.up == null ? "–" : String(Math.round(r.up)), "m");
      const words = [r.kept ? "" : T("not_kept"), r.late == null ? T("waiting") : r.loose ? T("loose") : r.late > 20 ? T("late", { s: Math.round(r.late) }) : T("going"), r.gaps ? T("gaps", { n: r.gaps }) : "", r.state === "none" ? T("no_lock") : r.state === "refused" ? T("lock_off") : ""].filter(Boolean).join(" ");
      const say = el.querySelector("#road-say"); say.classList.toggle("bad", !r.kept); if (say.textContent !== words) say.textContent = words;
    },
    close() { if (!el) return; clearInterval(timer); clearTimeout(asked); asked = null; el.remove(); el = null; put = {}; onClose(); },
  };
  return road;
}
