// One count of »Časovni stroj« (pure; run by worker.js, or on the main thread when there is no worker; node test):
// the old picture against today, as areas and a picture of the change.
//
// count({w, h, cellM2, by, old, now, lc, bld}) -> {before, after, afterPhoto, change, rgba, gray, by, covered}
//   old: rgba of the old orthophoto; now: rgba of today's orthophoto (or null); lc: land cover class numbers (or
//   null); bld: rgba of the GURS buildings layer (or null)
//   by "pokrovnost": today = land cover + buildings (the plan's way); where the land cover knows nothing (OSM has
//      no land use there, e.g. many town blocks and parks) today's photo fills in, so the whole square is counted;
//      without any land cover here today's photo alone. by "posnetek": today = today's photo read the same way as
//      the old one (a fairer comparison of the two pictures)
//   where the old picture has nothing (it does not cover the whole square), nothing is counted on either side;
//      covered = the share of the square it covers (0 … 1); 0 -> Error "no photo here"
//   before/after/afterPhoto = areas() in ha; change = changeAreas() in ha; rgba = the change painted (w·h·4)

import { classifyImage, fromLandcover, areas, change, changeAreas, paint, CLS } from "./classify.js";

const anyKnown = (cls) => { for (let i = 0; i < cls.length; i++) if (cls[i] !== CLS.NONE) return true; return false; };

export function count({ w, h, cellM2, by = "pokrovnost", old, now = null, lc = null, bld = null }) {
  if (!old || old.length < w * h * 4) throw new Error("no old picture");
  const o = classifyImage(old, w, h);
  const photo = now && now.length >= w * h * 4 ? classifyImage(now, w, h).cls : null;
  const map = lc && lc.length >= w * h ? fromLandcover(lc, bld && bld.length >= w * h * 4 ? bld : null) : null;
  const mapOk = map && anyKnown(map);
  let after = null, used = by;
  if (by === "posnetek" && photo) after = photo;
  else if (mapOk) {
    after = map;
    used = "pokrovnost";
    if (photo) for (let i = 0; i < after.length; i++) if (after[i] === CLS.NONE) after[i] = photo[i];
  } else if (photo) { after = photo; used = "posnetek"; }
  if (!after) throw new Error("nothing to compare with");
  let seen = 0;
  for (let i = 0; i < w * h; i++) {
    if (o.cls[i] !== CLS.NONE) { seen++; continue; }
    after[i] = CLS.NONE;
    if (photo) photo[i] = CLS.NONE;
  }
  if (!seen) throw new Error("no photo here");
  const chg = change(o.cls, after);
  return {
    before: areas(o.cls, cellM2), after: areas(after, cellM2),
    afterPhoto: photo ? areas(photo, cellM2) : null,
    change: changeAreas(chg, cellM2), rgba: paint(chg, new Uint8ClampedArray(w * h * 4)), gray: o.gray, by: used, covered: seen / (w * h),
  };
}
