// The compass strip of Slovenija 3D: one small canvas, painted only after a drawn frame of the 3D view and only when the direction has changed;
// while the camera rests nothing is drawn.
//
// Contract: createStrip(host, P) -> {el, paint(force), heading() -> degrees from true north, painted -> how many times it was drawn}
//   LOOK holds everything about how it looks, draw(ctx, w, h, heading, names) only paints: another look later is another LOOK or draw
import { h } from "/shell/dom.js";
import { gridHeading, marks, norm, sideOf, trueHeading, turn } from "../shared/heading.js";
import { style, under } from "../shared/place.js";

const WIDE = 560, HIGH = 46, SIDE = 64, PX = 3.6, LEAST = 0.04;                  // SIDE: room for the buttons at both edges; PX: per degree; LEAST: a smaller turn is not seen
export const LOOK = { band: "12, 20, 32", ink: "#f2f6fb", soft: "#b9c6d6", north: "#ff8a4c", needle: "#34d399", font: '"Segoe UI", system-ui, sans-serif' };

export function draw(c, w, high, heading, names, k = 1) {
  const mid = w / 2, line = high - 9 * k, band = c.createLinearGradient(0, 0, w, 0);
  for (const [at, a] of [[0, 0], [0.22, 0.62], [0.5, 0.78], [0.78, 0.62], [1, 0]]) band.addColorStop(at, `rgba(${LOOK.band}, ${a})`);
  c.clearRect(0, 0, w, high);
  c.fillStyle = band; c.fillRect(0, 0, w, high);
  c.textAlign = "center"; c.textBaseline = "alphabetic"; c.lineCap = "round";
  for (const m of marks(heading, mid / (PX * k))) {
    const x = mid + m.at * PX * k, main = m.side !== null && m.side % 2 === 0;
    c.globalAlpha = Math.max(0, Math.min(1, (1 - Math.abs(m.at * PX * k) / mid) * 2.6));      // both ends fade away
    c.strokeStyle = c.fillStyle = m.side === 0 ? LOOK.north : m.side === null ? LOOK.soft : LOOK.ink;
    c.lineWidth = (main ? 2 : 1.2) * k;
    c.beginPath(); c.moveTo(x, line); c.lineTo(x, line + (m.side === null ? 4 : 7) * k); c.stroke();
    c.font = m.side === null ? `${11 * k}px ${LOOK.font}` : `${main ? 700 : 600} ${(main ? 17 : 13) * k}px ${LOOK.font}`;
    c.fillText(m.side === null ? String(m.deg) : names[m.side], x, line - 4 * k);
  }
  c.globalAlpha = 1;
  c.fillStyle = LOOK.needle;                                                    // the middle: the number and a small arrow down to the scale
  c.font = `700 ${12 * k}px ${LOOK.font}`;
  c.fillText(`${Math.round(heading) % 360}°`, mid + 2 * k, 12 * k);
  c.beginPath(); c.moveTo(mid - 4 * k, high); c.lineTo(mid + 4 * k, high); c.lineTo(mid, high - 6 * k); c.closePath(); c.fill();
}

export function createStrip(host, P) {
  const { view } = host, eng = host.engine || view.eng, names = host.t("kompas.sides").split(" ");
  const canvas = h("canvas", {}), el = h("div", { class: "kompas-strip", id: "kompas-strip", role: "img", hidden: true }, canvas), c = canvas.getContext("2d");
  let last = null, w = 0, high = 0, ratio = 1, k = 1, painted = 0, said = null;
  style();
  view.el.append(el);
  const spot = under(view.el, el, host.signal);
  const heading = () => { const cam = eng.camera, p = eng.frame.toEN(cam.position); return trueHeading(gridHeading(cam.quaternion), p.E, p.N); };

  function paint(force = false) {
    if (el.hidden || !w) return;
    const now = heading();
    if (!force && last !== null && Math.abs(turn(last, now)) < LEAST) return;
    last = now; painted++;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(c, w, high, now, names, k);
    const text = `${Math.round(now) % 360} ${sideOf(now)}`;
    if (text !== said) { said = text; el.setAttribute("aria-label", host.t("kompas.strip", { deg: Math.round(norm(now)) % 360, side: names[sideOf(now)] })); }
  }
  function size() {
    el.hidden = !P.S.on;
    const room = view.el.clientWidth;
    if (room) {
      k = P.S.size / 100;
      w = Math.round(Math.max(150, Math.min(WIDE * k, room - 2 * SIDE))); high = Math.round(HIGH * k);
      ratio = Math.min(3, globalThis.devicePixelRatio || 1);
      el.style.width = `${w}px`; el.style.height = `${high}px`;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(high * ratio);
    }
    spot.place();
    paint(true);
  }
  const seen = new ResizeObserver(size);
  seen.observe(view.el);
  const offs = [P.watch(size), eng.onDraw(() => paint())];
  host.signal?.addEventListener("abort", () => { seen.disconnect(); for (const off of offs) off?.(); });
  size();
  return { el, paint, heading, get painted() { return painted; } };
}
