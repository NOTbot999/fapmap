// The 3D smoke test (tests/test_smoke3d.py, the user 22. 12. 2026: »dodaj v auto test«): with ?test=1&smoke=1 the
// page checks by itself that Slovenija 3D really draws and that the mods open, and sends the result to the server
// (PUT /api/debug/perf/result, on only while the server counters are on, as the speed flight web/terrain3d/perfflight.js).
//
//   collectErrors()          from the view's start: every window error, unhandled rejection and console.error
//   runSmoke(view, {mods})   -> {terrain, pixels, mods: {id: {loaded, error, opened, errors}}, fps, errors, env}
//
// What is checked:
//   terrain   patches of terrain on screen (the probe's screen(): shown > 0), within 240 s (a busy PC without a GPU)
//   pixels    a frame read back right after it is drawn: not one flat colour (WebGL draws the ground, not a blank)
//   mods      each id: the server lists it loaded without error; fapmap:mod-command {id, cmd: "open"} adds visible
//             nodes to the page and no new error; then "close"
//   fps       frames drawn per second over 4 s with every frame drawn (as while the camera moves)
// After every step the page sends {progress: name}: on a busy computer the drawing without a GPU takes minutes, and the
// test waits on as long as steps come.
// Nothing is written to the user folder (?test=1: the mods keep their choices in the page only).

const errors = [];
let collecting = false;
const text = (x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === "string" ? x : (() => {
  try { return JSON.stringify(x); } catch { return String(x); }
})());

export function collectErrors() {
  if (collecting) return;
  collecting = true;
  addEventListener("error", (e) => errors.push({ kind: "error", text: text(e.error || e.message), at: e.filename || "" }));
  addEventListener("unhandledrejection", (e) => errors.push({ kind: "rejection", text: text(e.reason) }));
  const orig = console.error.bind(console);
  console.error = (...a) => { errors.push({ kind: "console", text: a.map(text).join(" ").slice(0, 500) }); orig(...a); };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

// a frame read back in the same task it is drawn in (the drawing buffer is not kept): a grid of 16 × 9 points
function readFrame(eng) {
  const gl = eng.renderer.getContext();
  eng.renderer.render(eng.scene, eng.camera);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(4);
  const colours = new Set();
  let dark = 0, n = 0;
  for (let j = 1; j <= 9; j++) {
    for (let i = 1; i <= 16; i++) {
      gl.readPixels(Math.floor((w * i) / 17), Math.floor((h * j) / 10), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      colours.add(`${px[0] >> 3},${px[1] >> 3},${px[2] >> 3}`);
      if (px[0] + px[1] + px[2] < 15) dark++;
      n++;
    }
  }
  return { width: w, height: h, points: n, colours: colours.size, dark };
}

// visible nodes in the page (a panel that opens adds some)
const visibleNodes = () => {
  let n = 0;
  for (const el of document.body.querySelectorAll("*")) if (el.offsetParent !== null || el.getClientRects().length) n++;
  return n;
};

const put = (doc) => fetch("/api/debug/perf/result", { method: "PUT", headers: { "Content-Type": "application/json", "X-FAP": "1" },
  body: JSON.stringify(doc) });

export async function runSmoke(view, { mods = [], send = true } = {}) {
  const step = (progress) => (send ? put({ progress }).catch(() => {}) : null);
  await step("start");
  const eng = view.eng, out = { mods: {}, env: {} };
  const t0 = performance.now();
  // 1. terrain on screen
  for (;;) {
    await frame();
    const sc = view.probe ? view.probe.screen() : { shown: view.terrain?.group?.children?.length || 0 };
    if (sc.shown > 0 || performance.now() - t0 > 240000) { out.terrain = { shown: sc.shown, ms: Math.round(performance.now() - t0) }; break; }
  }
  await sleep(3000);                                   // the first images arrive
  out.pixels = readFrame(eng);
  await step("terrain");
  // 2. the mods: listed loaded by the server, then open and close each
  let listed = [];
  try { listed = (await (await fetch("/api/core/extensions", { cache: "no-store" })).json()).extensions || []; } catch { /* none */ }
  for (const id of mods) {
    const x = listed.find((e) => e.id === id);
    const r = { listed: !!x, loaded: !!x?.loaded, error: x?.error || null, off: !!x?.off };
    const before = errors.length, nodes = visibleNodes();
    try {
      dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id, cmd: "open", args: {} } }));
      await sleep(2500);
      for (let k = 0; k < 5; k++) await frame();
      r.addedNodes = visibleNodes() - nodes;
      dispatchEvent(new CustomEvent("fapmap:mod-command", { detail: { id, cmd: "close", args: {} } }));
      await sleep(800);
    } catch (err) {
      errors.push({ kind: "smoke", text: `${id}: ${text(err)}` });
    }
    r.opened = r.addedNodes > 0;
    r.errors = errors.slice(before).map((e) => e.text);
    out.mods[id] = r;
    await step(id);
  }
  // 3. frames per second with every frame drawn (as while the camera moves)
  let frames = 0;
  const info = eng.renderer.info.render, d0 = info.frame, s0 = performance.now();   // info.frame: frames really drawn
  while (performance.now() - s0 < 4000) {
    eng.markDirty();
    await frame();
    frames++;
  }
  const secs = (performance.now() - s0) / 1000;
  const drawn = info.frame - d0;
  out.fps = { drawn, drawnPerSecond: Math.round((drawn / secs) * 10) / 10, rafPerSecond: Math.round((frames / secs) * 10) / 10,
    engineFps: eng.fps, seconds: Math.round(secs * 10) / 10 };
  out.pixelsAfter = readFrame(eng);
  out.errors = errors.slice();
  const gl = eng.renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  out.env = { window: { w: innerWidth, h: innerHeight }, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    webgl2: typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext, userAgent: navigator.userAgent };
  out.seconds = Math.round((performance.now() - t0) / 100) / 10;
  globalThis.__fapSmoke = out;
  if (send) {
    try {
      await put({ smoke: out });
    } catch (err) { console.warn("smoke result not sent", err); }
  }
  return out;
}
