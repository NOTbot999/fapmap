// Where the water of »Reka« is counted (Teren in voda 1.3.0): in a module Web Worker, so the picture never waits for the
// water; when the browser cannot make one, the same work on the page in short pieces.
//
// The page keeps the areas (which one lies where, their pictures); here are only their simulations (sim.js) and the way
// the water passes from one to the next, and the lake of a dam (lake.js).
//
// Contract:
//   const R = createRunner(); await R.ask(msg) -> the answer; R.inWorker; R.budget (ms of counting per request)
//   messages: {type: "add", id, parent (id | null), grid: {nx, ny, cell, z}, Q, src, walls} · {type: "drop", id} ·
//     {type: "ground", id, z} · {type: "source", id, src} · {type: "flow", id, Q} · {type: "clear"} -> {}
//     {type: "advance", seconds, budgetMs, picture: bool} -> {got (s, the slowest area), areas: [{id, time, volume, outQ,
//        Q, maxDepth, wet, exitK, exitQ, d?, vx?, vy?}]}
//     {type: "lake", grid, si, sj} -> {lake: findLake's answer}
//   createTasks() -> {handle(msg) -> {answer, transfer}}   (the worker's side; node tests it)

import { createSim } from "./sim.js";
import { findLake } from "./lake.js";

export function createTasks() {
  const areas = new Map();                               // in the order they were opened: a parent before its child
  function advance({ seconds, budgetMs, picture }) {
    const out = [], transfer = [];
    let got = seconds;
    const per = budgetMs / Math.max(1, areas.size);
    for (const [id, a] of areas) {
      const { sim } = a, up = areas.get(a.parent);
      if (up) sim.Q = up.sim.outQ;
      if (seconds > 0) got = Math.min(got, sim.advance(seconds, per));
      const s = { id, time: sim.time, volume: sim.volume, outQ: sim.outQ, Q: sim.Q, maxDepth: sim.maxDepth, wet: sim.wet, exitK: sim.exitK ?? -1, exitQ: sim.exitQ || 0 };
      if (picture) {
        const n = sim.d.length;
        s.d = sim.d.slice(); s.vx = new Float32Array(n); s.vy = new Float32Array(n);
        for (let k = 0; k < n; k++) if (s.d[k] > 0) { const [x, y] = sim.velocity(k); s.vx[k] = x; s.vy[k] = y; }
        transfer.push(s.d.buffer, s.vx.buffer, s.vy.buffer);
      }
      out.push(s);
    }
    return { answer: { got, areas: out }, transfer };
  }
  const tasks = {
    add(m) { areas.set(m.id, { parent: m.parent, sim: createSim(m.grid, { Q: m.Q, src: m.src, walls: m.walls, sparse: true }), z: m.grid.z }); },
    drop(m) { areas.delete(m.id); },
    clear() { areas.clear(); },
    ground(m) { areas.get(m.id)?.z.set(m.z); },
    source(m) { areas.get(m.id)?.sim.setSource(...m.src); },
    flow(m) { const a = areas.get(m.id); if (a) a.sim.Q = m.Q; },
    advance,
    lake(m) { const lake = findLake(m.grid, m.si, m.sj); return { answer: { lake }, transfer: lake ? [lake.cells.buffer, lake.conn.buffer] : [] }; },
  };
  return { handle: (m) => tasks[m.type](m) || { answer: {}, transfer: [] } };
}

export function createRunner() {
  let worker = null, seq = 0, tasks = null;
  const waits = new Map(), log = [];                     // log: what a page that takes over must be told again
  const onPage = (m) => { tasks ||= createTasks(); return tasks.handle(m).answer; };
  const page = (m) => new Promise((done, fail) => setTimeout(() => { try { done(onPage(m)); } catch (err) { fail(err); } }, 0));
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { const w = waits.get(data.seq); waits.delete(data.seq); if (data.error) w?.fail(new Error(data.error)); else w?.done(data.answer); };
    const mine = worker;
    worker.onerror = (e) => {
      if (worker !== mine) return;                                   // ended by close()
      // a worker that did not load: the page counts from now on, from the areas as they were opened
      console.error("voda-teren: worker", e.message || e);
      worker?.terminate(); worker = null;
      for (const m of log) onPage(m);
      for (const [, w] of waits) (w.kept ? Promise.resolve({}) : page(w.m)).then(w.done, w.fail);
      waits.clear();
    };
  } catch { worker = null; }
  const KEPT = new Set(["add", "drop", "ground", "source", "flow"]);
  return {
    get inWorker() { return !!worker; },
    get budget() { return worker ? 40 : 14; },
    ask(m) {
      if (!worker) return page(m);
      const kept = KEPT.has(m.type);
      if (m.type === "clear") log.length = 0;
      else if (kept) {
        if (m.type === "drop") for (let i = log.length - 1; i >= 0; i--) { if (log[i].id === m.id) log.splice(i, 1); }
        else {
          const old = m.type === "add" ? -1 : log.findIndex((x) => x.type === m.type && x.id === m.id);
          if (old >= 0) log.splice(old, 1);
          log.push(m);
        }
      }
      return new Promise((done, fail) => { const s = ++seq; waits.set(s, { done, fail, m, kept: kept || m.type === "clear" }); worker.postMessage({ ...m, seq: s }); });
    },
    close() { worker?.terminate(); worker = null; tasks = null; log.length = 0; for (const w of waits.values()) w.fail(new Error("closed")); waits.clear(); },
  };
}
