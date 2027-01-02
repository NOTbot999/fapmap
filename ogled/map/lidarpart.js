// A part of another mod in the window »Lidar« (lidar.js). The window comes and goes with its own mod, the part with the other one, in any order.
//
// Contract:
//   providePart(make) -> leave()     make(win) -> part; win = {el, area() -> {e0, n0, e1, n1} | null, fit(area), render(), open()}
//     part = {maxSide, rectHint, tooBig(w, h) -> text, top(body), middle(body, {area, big, was}), bottom(body), keep?(body) -> was: what stays over a new drawing,
//             refresh() -> Promise, stop(),
//             half: {label, busy() -> bool, own(upload), clss(area)} | null      the button at every own file and downloaded area}
//   hasPart() -> is there one now: with it the window has its button in the column of the map (the other mod puts it there)
//   joinPart(use(make | null)) -> leave()     the window: called at once and at every change

let make = null;
const windows = new Set();

export function providePart(fn) {
  make = fn;
  for (const use of windows) use(make);
  return () => { if (make !== fn) return; make = null; for (const use of windows) use(null); };
}

export const hasPart = () => !!make;

export function joinPart(use) {
  windows.add(use);
  use(make);
  return () => { windows.delete(use); use(null); };
}
