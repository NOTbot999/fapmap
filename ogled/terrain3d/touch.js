// Fingers in Slovenija 3D (user 27. 12. 2026: »en prst premika, dva približujeta in premikata oz. sučeta«), on top of OrbitControls, which moves and zooms:
//   one finger     moves the terrain along the ground
//   two fingers    pinch = nearer / farther, together = move, a twist = turn around the ground in the middle of the picture;
//                  both straight up or down together = tilt. Which of the two it is, is decided once per touch, by the first START px (kindOf): tilt only when both
//                  fingers go the same way, mostly up or down, and their distance and direction stay; so moving with two fingers works sideways and with a pinch
//                  or a twist (straight up and down one finger moves).
// Contract:
//   new TwoFingers(orbit, camera, height())   .down(e) .move(e) .up(e) of touch pointers, each BEFORE OrbitControls hears it;  .reset()
//   kindOf([a0, b0], [a, b]) -> "tilt" | "move" | null (not known yet);  a, b = {x, y}                       pure, tests/test_phone.py

import { Vector3 } from "./three.js";

const START = 10, TWIST = 0.1;                       // px; radians before a twist counts, so that a pinch does not turn the picture
const UP = new Vector3(0, 1, 0);
const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const turned = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const apart = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export function kindOf([a0, b0], [a, b]) {
  const da = { x: a.x - a0.x, y: a.y - a0.y }, db = { x: b.x - b0.x, y: b.y - b0.y }, la = Math.hypot(da.x, da.y), lb = Math.hypot(db.x, db.y);
  if (Math.max(la, lb) < START) return null;
  const steep = (d) => Math.abs(d.y) > 1.7 * Math.abs(d.x), same = da.y * db.y > 0 && Math.min(la, lb) > 0.4 * Math.max(la, lb);
  if (same && steep(da) && steep(db) && Math.abs(apart(a, b) - apart(a0, b0)) < START) return "tilt";
  return Math.min(la, lb) < 2 && Math.max(la, lb) < 2 * START ? null : "move";         // the events of the two fingers come one after the other
}

export class TwoFingers {
  constructor(orbit, camera, height) {
    Object.assign(this, { orbit, camera, height, at: new Map(), first: null, kind: null });
  }

  _free(on) { this.orbit.enablePan = this.orbit.enableZoom = on; }

  down(e) {
    if (e.isPrimary) this.reset();
    this.at.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.kind = null;
    this.first = this.at.size === 2 ? [...this.at.values()] : null;
    this._free(true);                                 // OrbitControls starts its own state with this touch
  }

  move(e) {
    if (!this.at.has(e.pointerId)) return;
    const was = [...this.at.values()];
    this.at.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!this.first) return;
    const now = [...this.at.values()];
    if (!this.kind) {
      this.kind = kindOf(this.first, now);
      this._free(this.kind === "move");
      this.twist = 0;
      this.turns = false;
      return;
    }
    if (this.kind === "tilt") this._turn(0, -((now[0].y + now[1].y - was[0].y - was[1].y) / 2) * Math.PI / this.height());
    else {
      const d = turned(angle(...now) - angle(...was));
      this.twist += d;
      if (this.turns) this._turn(d, 0);
      else this.turns = Math.abs(this.twist) > TWIST;
    }
  }

  up(e) {
    if (!this.at.delete(e.pointerId)) return;
    this.first = this.kind = null;                    // a finger left: the other one waits (OrbitControls ends with the first), so nothing jumps
    this._free(true);
  }

  reset() { this.at.clear(); this.first = this.kind = null; this._free(true); }

  // the camera around the middle: to the side and up or down; OrbitControls reads its place anew
  _turn(side, down) {
    const o = this.orbit, v = this.camera.position.clone().sub(o.target), r = v.length();
    if (!r) return;
    const phi = Math.min(o.maxPolarAngle, Math.max(0.02, Math.acos(Math.min(1, Math.max(-1, v.y / r))) + down)), theta = Math.atan2(v.x, v.z) + side;
    this.camera.position.copy(o.target).add(v.setFromSphericalCoords(r, phi, theta));
    this.camera.up.copy(UP);
    o.update();
  }
}
