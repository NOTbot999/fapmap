// »Slovenija po blokih« in Slovenija 3D: a block of 10 cm for a click, on the ground or on a side of another block. With a mouse a click places it; with a finger the first tap
// aims and the second one (or the button) places. A click on a place that is too far goes there first.
import { gameWindow } from "../core/window.js";
import { PALETTE } from "../core/palette.js";
import { mayPut } from "../core/rules.js";

const CLOSE = 60;                                                    // farther off a block is too small to be hit: the click goes nearer
export const AGAIN = 12;                                          // a second tap this near (px) means the place that is aimed at

export function make(M, S, V) {
  const { view } = M.host, F = view.eng.frame, canvas = view.eng.canvas;
  let open = false, aim = null, press = null, over = null, frame = 0, turn = 0, clicks = 0;
  // five metres from the place, turned about it
  async function near({ E, N, z = null }) {
    z ??= (await S.ground(Math.floor(E * 10), Math.floor(N * 10)) ?? NaN) / 10;
    if (!Number.isFinite(z) || !open) return;
    view.controls.setMode("orbit");
    view.controls.look(F.toWorld(E + 1.5, N - 4.4, z + 3.2), F.toWorld(E, N, z), 2);
  }
  const G = gameWindow(M, S, { where: "3d", place: () => aim && go(aim), home: (b) => near({ E: b.x / 10, N: b.y / 10, z: b.z / 10 }) });
  const show = () => V.aim(open && aim ? { ...aim, colour: G.mode === "put" ? PALETTE[G.colour] : null } : null);
  G.onChange = () => { point(null, false); };
  const point = (a, sure) => { aim = a; G.aimed(!!a && sure); show(); };

  // what the click at a place of the screen means: {x, y, z}, {far: at} or null
  async function target(px, py) {
    const p = V.pick(px, py);
    if (!p) return null;
    if (p.ground && p.far > CLOSE) return { far: p.at };
    if (p.block && p.t > CLOSE) return { far: { E: p.x / 10, N: p.y / 10, z: p.z / 10, block: true } };
    if (G.mode === "take") return p.block ? { x: p.x, y: p.y, z: p.z } : { empty: true };
    if (p.block) return { x: p.x + p.face[0], y: p.y + p.face[1], z: p.z + p.face[2] };
    const z = S.groundNow(p.x, p.y) ?? await S.ground(p.x, p.y);
    return z === null ? { none: true } : { x: p.x, y: p.y, z };
  }
  async function go(a) {
    const no = await S.act(G.mode, { x: a.x, y: a.y, z: a.z, c: G.colour });
    if (!open) return;
    G.say(no); G.refresh();
    if (!no) point(null, false);
  }
  async function click(e) {
    const n = ++clicks, a = await target(e.clientX, e.clientY);
    if (!open || n !== clicks || !a) return;
    if (a.far) { G.say("far", false); near({ E: a.far.E, N: a.far.N, z: a.far.block ? a.far.z : null }); return; }
    if (a.empty || a.none) { point(null, false); G.say(a.empty ? "empty" : S.troubled ? "ground" : "none"); return; }
    const at = aim && V.onScreen(aim), same = at && ((aim.x === a.x && aim.y === a.y && aim.z === a.z) || Math.hypot(at[0] - e.clientX, at[1] - e.clientY) < AGAIN);
    if (e.pointerType === "touch" && same) { go(aim); return; }
    if (e.pointerType === "touch") { G.say(""); point(a, true); return; }
    go(a);
  }
  // before the 3D view and its tools see it: while the game is open a short click is the game's
  const down = (e) => { over = null; press = e.isPrimary !== false && e.button === 0 ? [e.clientX, e.clientY, performance.now()] : null; };
  const up = (e) => {
    if (!press || e.button !== 0) return;
    const [x, y, t0] = press, room = e.pointerType === "touch" ? 12 : 5;
    press = null;
    if (e.fapHandled) return;                                      // measuring or picking a place took this click
    if (Math.hypot(e.clientX - x, e.clientY - y) > room || performance.now() - t0 > 600) return;
    e.fapHandled = true;
    click(e);
  };
  const hover = async () => {
    frame = 0;
    if (!over || !open) return;
    const at = over, n = ++turn, a = await target(at.clientX, at.clientY);
    if (n !== turn || !open || over !== at) return;
    const good = a && a.x !== undefined && (G.mode === "take" || S.groundNow(a.x, a.y) === undefined || !mayPut(S.W, { ...a, ground: S.groundNow(a.x, a.y) }));
    point(good ? a : null, false);
  };
  const move = (e) => { if (e.pointerType === "touch" || e.buttons) return; over = e; frame ||= requestAnimationFrame(hover); };
  const out = (e) => { over = null; if (e.pointerType !== "touch") point(null, false); };
  const LISTEN = [["pointerdown", down], ["pointerup", up], ["pointermove", move], ["pointerleave", out]];
  return {
    open() { open = true; for (const [k, f] of LISTEN) canvas.addEventListener(k, f, true); G.clock.start(); G.refresh(); },
    close() { open = false; turn++; clicks++; press = over = null; cancelAnimationFrame(frame); frame = 0; for (const [k, f] of LISTEN) canvas.removeEventListener(k, f, true); point(null, false); },
    isClear: () => !aim,
    clear() { point(null, false); G.say(""); },
    cmd: { home: G.home },
    drop() { G.stop(); },
  };
}
