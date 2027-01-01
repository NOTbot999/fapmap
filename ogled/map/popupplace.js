// Where a map popup is seen whole: beside the button column, the open windows and the row of the views, wherever the user put them
// (user 27. 12. 2026: »Podatki na tem mestu« stayed hidden under the button column in the middle of the map). view.js moves the map by the difference.
//
// Contract (pure, tests/test_popup_place.py):
//   clearPlace(box, room, over, gap = 8) -> {x, y} the nearest place of the box where it is inside the room and touches nothing of `over` | null: there is none
//   shownProps(feature) -> [[key, value]] of a GetFeatureInfo answer worth showing; [] = the layer is only a picture
//     box {x, y, w, h}, room {l, t, r, b}, over [{l, t, r, b}], all in the px of the window

// what of a WMS answer says something to a person: a layer that is only a picture (shaded relief, orthophoto) answers with the colour of its
// pixel (GRAY_INDEX 175, RED_BAND …), and that is left out (28. 12. 2026)
const PIXEL = /^(gray_index|palette_index|(red|green|blue|alpha)_band|band_?\d+)$/i;
export const shownProps = (feature) => Object.entries(feature?.properties || {}).filter(([k, v]) => v !== null && v !== "" && !PIXEL.test(k));

export function clearPlace(box, room, over, gap = 8) {
  const { w, h } = box, maxX = room.r - w, maxY = room.b - h;
  if (maxX < room.l || maxY < room.t) return null;
  const inX = (x) => Math.min(maxX, Math.max(room.l, x)), inY = (y) => Math.min(maxY, Math.max(room.t, y));
  const near = over.filter((o) => o.r > o.l && o.b > o.t);
  const xs = [inX(box.x), ...near.flatMap((o) => [o.l - gap - w, o.r + gap])].filter((x) => x >= room.l && x <= maxX);
  const ys = [inY(box.y), ...near.flatMap((o) => [o.t - gap - h, o.b + gap])].filter((y) => y >= room.t && y <= maxY);
  let best = null, least = Infinity;
  for (const x of xs) for (const y of ys) {
    const far = Math.hypot(x - box.x, y - box.y);
    if (far < least && !near.some((o) => x < o.r + gap && x + w > o.l - gap && y < o.b + gap && y + h > o.t - gap)) { best = { x, y }; least = far; }
  }
  return best;
}
