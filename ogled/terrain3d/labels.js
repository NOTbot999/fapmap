// Names over the 3D view (points of interest, cave register): HTML labels standing on the terrain.
// Collision avoidance: groups are drawn by rank (lower first) and a label that would overlap one already
// placed is not shown. Labels farther than their group's distance are not shown either; seen from high up the
// distance grows with the camera's height above the ground (up to 5×), so markers show from a flight too
// (user report 2026-12-08: no markers at 2900 m above the ground). At most MAX_SHOWN labels at once.
// Thinning (2026-12-14 test: 10 marker sets over Ljubljana covered the whole city with "Hidrant"): within a rank the
// nearest labels are placed first; a label farther than NEAR_PART of its group's distance shows only its icon
// (the name on hover); and the count follows the screen size (one label per SCREEN_PER_LABEL px²).
//
// Contract:
//   const L = new Labels({layer: element, engine, heightAt, onPick})
//   L.setGroup(id, items, {rank, dist, cls, icon})   items: [{E, N, name, z?, ...}] (z = height if no terrain)
//     item.color   "#rrggbb": the label's colour (▤ Vreme: a station's value, a wind arrow; CSS var --lc)
//     item.arrow   bearing in degrees (0 = north, clockwise): an arrow before the name, turned with the camera (wind)
//   L.setOpacity(id, op)   the whole group faded (an overlay's opacity slider)
//   L.removeGroup(id);  L.draw()  (after each drawn frame);  L.clear()
//   placeLabels(cands, taken, max) -> [{c, compact}]   the overlap and icon-only rule; taken is extended (pure)
//   pickVisible(cands, onScreen, wanted, maxLooked?) -> the first cands on screen (the budget of a drawing; pure)
//   onPick(item, group) is called when a label is clicked

const PAD = 4;
const MAX_SHOWN = 300;
const ALT_FACTOR = 3;                // seen from height h above the ground, a group's distance is at least 3·h
const NEAR_PART = 0.35;              // nearer than this part of the group's distance: icon and name; farther: icon only
const SCREEN_PER_LABEL = 7000;       // px² of the 3D view per label (1400 × 900 -> 180 labels)
const CAND_PER_LABEL = 6;            // candidates on screen per label still free (some overlap and are left out)
const MAX_LOOKED = 4000;             // at most this many candidates lifted and projected in one drawing

// The first candidates (in their order) that onScreen(c) accepts, until wanted of them or maxLooked looked at.
// Pure (node test).
export function pickVisible(cands, onScreen, wanted, maxLooked = MAX_LOOKED) {
  const out = [];
  for (let i = 0; i < cands.length && i < maxLooked && out.length < wanted; i++) if (onScreen(cands[i])) out.push(cands[i]);
  return out;
}

// The screen places of candidates already in order (the nearest first): a label is kept when its box overlaps no box
// in taken (taken is extended with it), until taken holds max; a far one (beyond NEAR_PART of its group's distance, with an
// icon) is compact, icon only. Pure (node test): cands [{g: {icon}, it: {name, sub?}, d, dist, x, y}], taken [[x0, y0,
// x1, y1]] -> [{c, compact}]
export function placeLabels(cands, taken, max) {
  const out = [];
  for (const c of cands) {
    if (taken.length >= max) break;
    const { g, it, d, dist, x, y } = c;
    const compact = !!g.icon && d > dist * NEAR_PART;
    const w = compact ? 26 : it.name.length * 7.5 + 26, h = compact ? 26 : it.sub ? 40 : 30;
    const box = [x - w / 2 - PAD, y - h - PAD, x + w / 2 + PAD, y];
    if (taken.some((r) => box[0] < r[2] && box[2] > r[0] && box[1] < r[3] && box[3] > r[1])) continue;
    taken.push(box);
    out.push({ c, compact });
  }
  return out;
}

export class Labels {
  constructor({ layer, engine, heightAt, onPick = () => {} }) {
    this.layer = layer;
    this.eng = engine;
    this.heightAt = heightAt;
    this.groups = new Map();
    this.order = [];
    layer.addEventListener("click", (e) => {
      const el = e.target.closest(".t3-label");
      const g = el && this.groups.get(el.dataset.g);
      const item = g?.items[+el.dataset.i];
      if (item) { e.stopPropagation(); onPick(item, g); }
    });
  }

  setGroup(id, items, { rank = 5, dist = 5000, cls = "", icon = "" } = {}) {
    this.removeGroup(id);
    const op = this.groups.get(id)?.op ?? 1;
    this.groups.set(id, { id, items, rank, dist, cls, icon, op, els: new Map() });
    this.order = [...this.groups.values()].sort((a, b) => a.rank - b.rank);
    this.eng.markDirty();
  }

  setOpacity(id, op) {
    const g = this.groups.get(id);
    if (g && g.op !== op) { g.op = op; this.eng.markDirty(); }
  }

  removeGroup(id) {
    const g = this.groups.get(id);
    if (!g) return;
    for (const el of g.els.values()) el.remove();
    this.groups.delete(id);
    this.order = this.order.filter((x) => x !== g);
    this.eng.markDirty();
  }

  clear() { for (const id of [...this.groups.keys()]) this.removeGroup(id); }

  _el(g, i, item) {
    let el = g.els.get(i);
    if (!el) {
      el = document.createElement("div");
      el.className = `t3-label ${g.cls}`;
      el.dataset.g = g.id;
      el.dataset.i = i;
      const b = document.createElement("b");
      if (g.icon) {
        const ic = document.createElement("span");
        ic.className = "ic";
        ic.textContent = `${g.icon} `;
        b.append(ic);
      }
      if (item.color) el.style.setProperty("--lc", item.color);
      if (item.arrow != null) {
        const a = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        a.setAttribute("viewBox", "0 0 24 24");
        a.setAttribute("class", "arr");
        a.innerHTML = '<path d="M12 3 7 11h3.5v10h3V11H17Z" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/>';
        b.append(a);
      }
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = item.name;
      b.append(n);
      b.title = item.name;
      el.append(b);
      if (item.sub) {
        const s = document.createElement("small");
        s.textContent = item.sub;
        el.append(s);
      }
      this.layer.append(el);
      g.els.set(i, el);
    }
    return el;
  }

  // an arrow pointing along a bearing on the ground, as seen on the screen: a point 1 km farther that way, projected
  _turn(el, it, ground, x, y) {
    const cam = this.eng.camera, W = this.layer.clientWidth, H = this.layer.clientHeight, r = it.arrow * Math.PI / 180;
    const v = this.eng.frame.toWorld(it.E + Math.sin(r) * 1000, it.N + Math.cos(r) * 1000, ground + 2).project(cam);
    const deg = Math.atan2((1 - v.y) / 2 * H - y, (v.x + 1) / 2 * W - x) * 180 / Math.PI + 90;
    el.style.setProperty("--rot", `${deg.toFixed(0)}deg`);
  }

  draw() {
    const cam = this.eng.camera, f = this.eng.frame, W = this.layer.clientWidth, H = this.layer.clientHeight;
    const at = f.toEN(cam.position), taken = [], shown = new Set();
    const alt = Math.max(0, at.z - (this.heightAt(at.E, at.N) ?? at.z));
    const max = Math.min(MAX_SHOWN, Math.max(40, Math.round((W * H) / SCREEN_PER_LABEL)));
    for (let k = 0; k < this.order.length && taken.length < max; k++) {
      const rank = this.order[k].rank, cands = [];
      for (; k < this.order.length && this.order[k].rank === rank; k++) {         // the groups of one rank together
        const g = this.order[k];
        const dist = Math.min(g.dist * 5, Math.max(g.dist, alt * ALT_FACTOR));
        for (let i = 0; i < g.items.length; i++) {
          const it = g.items[i];
          if (Math.abs(it.E - at.E) > dist || Math.abs(it.N - at.N) > dist) continue;     // cheap test first
          cands.push({ g, i, it, dist, d2: Math.hypot(it.E - at.E, it.N - at.N) });
        }
      }
      k--;
      // a dense set (the hydrants of a city: thousands in range) is not all lifted onto the terrain and projected:
      // the nearest on the ground are looked at until enough of them are on screen (pickVisible), then the nearest
      // in 3D are placed first
      cands.sort((a, b) => a.d2 - b.d2);
      const onScreen = (c) => {
        const ground = c.ground = this.heightAt(c.it.E, c.it.N) ?? c.it.z;
        if (ground === null || ground === undefined) return false;
        const v = f.toWorld(c.it.E, c.it.N, ground + 2);
        c.d = v.distanceTo(cam.position);
        if (c.d > c.dist) return false;
        v.project(cam);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return false;
        c.x = ((v.x + 1) / 2) * W; c.y = ((1 - v.y) / 2) * H;
        return true;
      };
      const placed = pickVisible(cands, onScreen, (max - taken.length) * CAND_PER_LABEL).sort((a, b) => a.d - b.d);
      for (const { c, compact } of placeLabels(placed, taken, max)) {
        const { g, i, it, d, dist, x, y } = c;
        const el = this._el(g, i, it);
        if (el.classList.contains("compact") !== compact) el.classList.toggle("compact", compact);
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        el.style.opacity = String((d > dist * 0.7 ? 0.7 : 1) * g.op);
        if (it.arrow != null) this._turn(el, it, c.ground ?? 0, x, y);
        shown.add(el);
      }
    }
    for (const g of this.groups.values()) {
      for (const el of g.els.values()) {
        const on = shown.has(el);
        if (el.hidden === on) el.hidden = !on;
      }
    }
  }
}
