// The counting of »Časovni stroj« off the main thread (a module worker, analysis.js): the pictures are read, the change
// is found and painted, the areas counted. The view keeps flying while it works.
//
// in:  {job, w, h, cellM2, by: "pokrovnost" | "posnetek", old: rgba, now: rgba | null, lc: classes | null, bld: rgba | null}
// out: {job, result} (see count) or {job, error}

import { count } from "./count.js";

self.onmessage = (e) => {
  const m = e.data || {};
  try {
    const result = count(m);
    self.postMessage({ job: m.job, result }, [result.rgba.buffer]);
  } catch (err) {
    self.postMessage({ job: m.job, error: String(err?.message || err) });
  }
};
