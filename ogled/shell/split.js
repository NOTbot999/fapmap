// The panes of a divided window (user 27. 12. 2026: »split window option. dva toola v istem pogledu«): pure, no page.
// windows.js keeps the windows of one group together; this file says which of them stand beside each other and where.
//
// A tree: a pane {ids: [windows, the tabs of this pane]} or a division {dir: "row" (a left, b right) | "col" (a above b), at: the share of a, a, b}.
// Closed windows stay in it, so the same tools opened again stand where they stood. Any number of panes and tabs in them.
// Boxes are {x, y, w, h} in px; the height of a pane has its bar in it.
//
// Contract (tests/test_split.py):
//   cleanTree(raw) -> tree | null;  idsOf(tree);  dropIds(tree, ids) -> tree | null;  addIds(tree, to, ids)   tabs of the pane of `to` (unknown: the first pane)
//   withAll(tree, ids)   also those that are not in it yet
//   prune(tree, keep(id)) -> only what is seen, every part with its `path` in the whole tree ("ab" = b of a) | null
//   setAt(tree, path, at);  needOf(tree) -> {w, h} the smallest it can be;  gridOf(tree) -> {w, h} panes beside / above each other
//   layout(seen, box) -> {panes: [{ids, path, x, y, w, h}], bars: [{path, dir, at, next (path of the first pane after it), from, size, x, y, w, h}]}
//   dock({tree, target, side, sub, shown, box, want, room, grow}) -> {tree, box, pane} | null when there is no room for it

export const GAP = 6, PANE_W = 240, PANE_H = 130;
export const SIDES = ["left", "right", "top", "bottom"];
const DEEP = 8, KEEP = { w: 340, h: 400 };           // so much of the pane that is there already has to stay; what it has above it is shared
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function cleanTree(raw, seen = new Set(), deep = 0) {
  if (!raw || typeof raw !== "object" || deep > DEEP) return null;
  if (Array.isArray(raw.ids)) {
    const ids = raw.ids.filter((id) => typeof id === "string" && id && !seen.has(id) && seen.add(id));
    return ids.length ? { ids } : null;
  }
  if (raw.dir !== "row" && raw.dir !== "col") return null;
  const a = cleanTree(raw.a, seen, deep + 1), b = cleanTree(raw.b, seen, deep + 1);
  return a && b ? { dir: raw.dir, at: Number.isFinite(raw.at) ? clamp(raw.at, 0.02, 0.98) : 0.5, a, b } : a || b;
}

export const idsOf = (tree) => (!tree ? [] : tree.dir ? [...idsOf(tree.a), ...idsOf(tree.b)] : tree.ids);

export function prune(tree, keep, path = "") {
  if (!tree) return null;
  if (!tree.dir) { const ids = tree.ids.filter(keep); return ids.length ? { ids, path } : null; }
  const a = prune(tree.a, keep, `${path}a`), b = prune(tree.b, keep, `${path}b`);
  return a && b ? { dir: tree.dir, at: tree.at, a, b, path } : a || b;
}

export const dropIds = (tree, ids) => cleanTree(prune(tree, (id) => !ids.includes(id)));

export function addIds(tree, to, ids) {
  const rest = dropIds(tree, ids.filter((id) => id !== to));
  if (!rest) return cleanTree({ ids });
  const goal = idsOf(rest).includes(to) ? to : idsOf(rest)[0];
  const put = (n) => (n.dir ? { ...n, a: put(n.a), b: put(n.b) } : n.ids.includes(goal) ? { ids: [...new Set([...n.ids, ...ids])] } : n);
  return put(rest);
}

// ids that stand nowhere yet are tabs of the first pane
export const withAll = (tree, ids) => addIds(tree, null, ids.filter((id) => !idsOf(tree).includes(id)));

export function setAt(tree, path, at) {
  if (!tree?.dir) return tree;
  if (!path) return { ...tree, at: clamp(at, 0.02, 0.98) };
  return { ...tree, [path[0]]: setAt(tree[path[0]], path.slice(1), at) };
}

export function needOf(tree) {
  if (!tree.dir) return { w: PANE_W, h: PANE_H };
  const a = needOf(tree.a), b = needOf(tree.b);
  return tree.dir === "row" ? { w: a.w + GAP + b.w, h: Math.max(a.h, b.h) } : { w: Math.max(a.w, b.w), h: a.h + GAP + b.h };
}

export function gridOf(tree) {
  if (!tree.dir) return { w: 1, h: 1 };
  const a = gridOf(tree.a), b = gridOf(tree.b);
  return tree.dir === "row" ? { w: a.w + b.w, h: Math.max(a.h, b.h) } : { w: Math.max(a.w, b.w), h: a.h + b.h };
}

const axisOf = (node) => (node.dir === "row" ? "w" : "h");
// how the length of a division is shared: never less than a part needs
function parts(node, size) {
  const k = axisOf(node), all = size - GAP;
  const a = Math.round(clamp(all * node.at, Math.min(needOf(node.a)[k], all / 2), Math.max(all - needOf(node.b)[k], all / 2)));
  return [a, all - a];
}

const firstPath = (n) => (n.dir ? firstPath(n.a) : n.path);
export function layout(seen, box, out = { panes: [], bars: [] }) {
  if (!seen.dir) { out.panes.push({ ids: seen.ids, path: seen.path, ...box }); return out; }
  const row = seen.dir === "row", [a, b] = parts(seen, row ? box.w : box.h);
  layout(seen.a, row ? { ...box, w: a } : { ...box, h: a }, out);
  out.bars.push({ path: seen.path, dir: seen.dir, next: firstPath(seen.b), at: a / Math.max(1, a + b), from: row ? box.x : box.y, size: row ? box.w : box.h,
    ...(row ? { x: box.x + a, y: box.y, w: GAP, h: box.h } : { x: box.x, y: box.y + a, w: box.w, h: GAP }) });
  layout(seen.b, row ? { ...box, x: box.x + a + GAP, w: b } : { ...box, y: box.y + a + GAP, h: b }, out);
  return out;
}

// `sub` goes to one side of the pane of `target`. size = the seen part now, more = px the whole window grows by along the side:
// all of them go to that pane, the others keep their px
function insert(node, target, side, sub, shown, size, want, more) {
  const dir = side === "left" || side === "right" ? "row" : "col", k = dir === "row" ? "w" : "h";
  if (!node.dir) {
    const share = want ? want[k] / (want[k] + Math.min(KEEP[k], size[k])) : 0.5, before = side === "left" || side === "top";
    return before ? { dir, at: share, a: sub, b: node } : { dir, at: 1 - share, a: node, b: sub };
  }
  const inA = idsOf(node.a).includes(target), child = inA ? "a" : "b";
  const both = [node.a, node.b].every((n) => idsOf(n).some((id) => shown.has(id)));
  if (!both) return { ...node, [child]: insert(node[child], target, side, sub, shown, size, want, more) };
  const own = axisOf(node), [a, b] = parts(node, size[own]);
  const next = { ...node, [child]: insert(node[child], target, side, sub, shown, { ...size, [own]: inA ? a : b }, want, more) };
  if (node.dir === dir && more) next.at = (a + (inA ? more : 0)) / (a + b + more);
  return next;
}

// What comes of it when `sub` (a pane or a tree) is put to `side` of the pane with the window `target`.
//   shown = Set of the windows seen now; box = the window now, room = {w, h} it may take, both from the same corner; want = {w, h} of what comes
//   grow: the window grows by what comes as far as there is room (then they share it), less when the pane is large already; without it the pane is divided in two halves
export function dock({ tree, target, side, sub, shown, box, want, room, grow = true }) {
  if (!tree || !sub || !SIDES.includes(side) || !idsOf(tree).includes(target)) return null;
  const row = side === "left" || side === "right", k = row ? "w" : "h", other = row ? "h" : "w";
  const size = { w: box.w, h: box.h };
  if (grow && !tree.dir) size[other] = Math.max(size[other], Math.min(want[other], room[other] - (row ? box.y : box.x)));
  const there = layout(prune(tree, (id) => shown.has(id)), { x: 0, y: 0, ...size }).panes.find((p) => p.ids.includes(target))[k];
  const more = grow ? clamp(want[k] + GAP + Math.min(KEEP[k], there) - there, 0, Math.max(0, room[k] - size[k])) : 0;
  const next = insert(tree, target, side, sub, shown, size, grow ? want : null, more), come = new Set(idsOf(sub));
  const seen = prune(next, (id) => shown.has(id) || come.has(id)), need = needOf(seen);
  if (need.w > room.w || need.h > room.h) return null;
  const w = clamp(size.w + (row ? more : 0), need.w, room.w), h = clamp(size.h + (row ? 0 : more), need.h, room.h);
  const at = { x: Math.max(0, Math.min(side === "left" ? box.x - (w - box.w) : box.x, room.w - w)), y: Math.max(0, Math.min(side === "top" ? box.y - (h - box.h) : box.y, room.h - h)), w, h };
  const mine = layout(seen, at).panes.filter((p) => p.ids.some((id) => come.has(id)));
  const x = Math.min(...mine.map((p) => p.x)), y = Math.min(...mine.map((p) => p.y));
  return { tree: next, box: at, pane: { x, y, w: Math.max(...mine.map((p) => p.x + p.w)) - x, h: Math.max(...mine.map((p) => p.y + p.h)) - y } };
}
