// The counting of »Nevarna pobočja« beside the picture: {id, what, h, n, margin, sp, cover, careful} -> {id, cls, known (the slope could be told), blank (cells without a height), reach?} | {id, error}
import { avalanche, crop, erosion, rocks, seen, spread } from "./slopes.js";

self.onmessage = ({ data: d }) => {
  try {
    const got = d.what === "snow" ? avalanche(d.h, d.n, d.sp) : d.what === "rock" ? rocks(d.h, d.n, d.sp, d.careful) : erosion(d.h, d.n, d.sp, spread(d.cover, d.n, d.margin));
    const out = { cls: crop(got.cls, d.n, d.margin), known: crop(seen(d.h, d.n, d.sp), d.n, d.margin), blank: crop(d.h, d.n, d.margin).reduce((s, v) => s + (v !== v), 0), reach: got.reach && crop(got.reach, d.n, d.margin) };
    self.postMessage({ id: d.id, ...out }, [out.cls.buffer, out.known.buffer, ...(out.reach ? [out.reach.buffer] : [])]);
  } catch (e) { self.postMessage({ id: d.id, error: String(e?.message || e) }); }
};
