// Moving the camera: free flight and orbit.
//   right-drag = look around · WASD = move · Q/E = down/up · Shift = 5× faster · wheel = flight speed
//   touch: one finger moves, two zoom, move, turn and tilt (touch.js, OrbitControls; a mouse afterwards gets the free flight back)
//   Tab = orbit / free · N = noclip (fly under the terrain)
// The camera moves only while a key is really held: there is no speed that goes on by itself (no momentum; the
// flight speed is a number clamped to 2 … 5000 m/s, and the engine clamps a frame's time to 0.1 s).
// A key whose "keyup" never comes would make the camera fly on forever (user report 2026-12-11, like FAP MAP 2.0's
// Shift+W + right click), so every held key is released when:
//   - the window loses focus (blur, alt-tab), the page is hidden (visibilitychange, pagehide), or a frame finds
//     that the page has no focus any more (document.hasFocus(): a blur that was never sent);
//   - a right-click menu really opens anywhere (a "contextmenu" nobody prevented; over the 3D canvas it is
//     always prevented, so looking around with the right button while flying keeps the keys);
//   - the pointer leaves the window;
//   - a text field, a list (select) or another input gets the focus (its keys are typing, not flying);
//   - a dialog or menu opens: window event "fapmap:release-keys" (the "i" window sends it), or a modal dialog is
//     open when a key goes down (such keys are ignored);
//   - the view is hidden (view.js pause()).
// "keyup" is listened to in the capture phase, so no element that stops its propagation can swallow it, and a
// Shift that is not down any more (e.shiftKey false on any key or mouse event) is dropped.
//
// Contract:
//   const c = new Controls({engine, element, heightAt, onNoclip, onMode})
//   c.update(dt) -> true when the camera moved            (called every frame)
//   c.look(position, target, speed?)  c.setMode("free"|"orbit")  c.setNoclip(on)  c.releaseAll()
//   c.enabled = false while the view is hidden;  c.dispose()
//   KeyState (pure, for node tests): press(code, {enabled, typing, modal, repeat}) -> "tab"|"noclip"|"held"|null,
//   release(code), releaseAll(), syncModifiers({shiftKey}), move() -> {x, y, z, fast} or null, held(), size

import { Euler, Vector3 } from "./three.js";
import { pickGround } from "./pick.js";
import { TwoFingers } from "./touch.js";
import { OrbitControls } from "../vendor/three/examples/jsm/controls/OrbitControls.js";

const EYE = 1.7;                     // the camera never goes lower than this above ground (unless noclip)
const LOOK_SPEED = 0.0025;
const TOUCH_FAR = 300000;            // m
const FINGERS = { ONE: 1, TWO: 2 };  // three.js TOUCH.PAN, TOUCH.DOLLY_PAN
export const SPEED_MIN = 2, SPEED_MAX = 5000;
export const clampSpeed = (v) => (Number.isFinite(v) ? Math.max(SPEED_MIN, Math.min(SPEED_MAX, v)) : 120);
const SHIFTS = ["ShiftLeft", "ShiftRight"];

const isTyping = (a) => !!a && (a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable === true ||
  (a.tagName === "INPUT" && !["range", "checkbox", "radio", "button"].includes(a.type)));
const typing = () => typeof document !== "undefined" && isTyping(document.activeElement);
const modalOpen = () => {
  if (typeof document === "undefined") return false;
  try { return !!document.querySelector("dialog:modal"); } catch { return !!document.querySelector("dialog[open]"); }
};

// which keys are held; pure (no DOM), so node tests can drive it
export class KeyState {
  constructor() { this.keys = new Set(); }
  get size() { return this.keys.size; }
  has(code) { return this.keys.has(code); }
  held() { return [...this.keys].sort(); }

  // a key went down; returns what it did: "tab" (switch orbit / free), "noclip", "held", or null (ignored)
  press(code, { enabled = true, typing: typ = false, modal = false, repeat = false } = {}) {
    if (!enabled || typ || modal || !code) return null;
    if (code === "Tab") return "tab";
    if (code === "KeyN") return repeat ? null : "noclip";
    this.keys.add(code);
    return "held";
  }

  release(code) { this.keys.delete(code); }
  releaseAll() { this.keys.clear(); }

  // any key or mouse event tells whether Shift is still down: a Shift released elsewhere is dropped
  syncModifiers(e) {
    if (e && e.shiftKey === false) for (const k of SHIFTS) this.keys.delete(k);
  }

  // the wanted move: x right, y up, z back (camera space), fast = Shift; null when no move key is held
  move() {
    const k = this.keys;
    const x = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
    const y = (k.has("KeyE") ? 1 : 0) - (k.has("KeyQ") ? 1 : 0);
    const z = (k.has("KeyS") ? 1 : 0) - (k.has("KeyW") ? 1 : 0);
    if (!x && !y && !z) return null;
    return { x, y, z, fast: SHIFTS.some((s) => k.has(s)) };
  }
}

export class Controls {
  constructor({ engine, element, heightAt, onNoclip = () => {}, onMode = () => {} }) {
    this.eng = engine;
    this.cam = engine.camera;
    this.el = element;
    this.heightAt = heightAt;
    this.onNoclip = onNoclip;
    this.onMode = onMode;
    this.mode = "free";
    this.noclip = false;
    this.enabled = true;
    this.speed = 120;
    this.ks = new KeyState();
    this.keys = this.ks.keys;          // the held key codes (read by others)
    this.yaw = 0;
    this.pitch = 0;
    this.looking = false;
    this._eul = new Euler(0, 0, 0, "YXZ");
    this._v = new Vector3();
    const first = (e) => this._pointer(e);                            // before OrbitControls hears it
    element.addEventListener("pointerdown", first, true);
    this._off = [() => element.removeEventListener("pointerdown", first, true)];
    const finger = (e) => { if (e.pointerType === "touch" && this._touched) this.fingers[e.type === "pointermove" ? "move" : "up"](e); };
    for (const ev of ["pointermove", "pointerup", "pointercancel"]) {
      element.addEventListener(ev, finger, true);
      this._off.push(() => element.removeEventListener(ev, finger, true));
    }
    this.orbit = new OrbitControls(this.cam, element);
    this.orbit.touches = FINGERS;
    this.fingers = new TwoFingers(this.orbit, this.cam, () => element.clientHeight || 1);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.49;
    this.orbit.addEventListener("change", () => engine.markDirty());
    const on = (target, ev, fn, opts) => { target.addEventListener(ev, fn, opts); this._off.push(() => target.removeEventListener(ev, fn, opts)); };
    const release = () => this.releaseAll();
    on(element, "contextmenu", (e) => e.preventDefault());           // no browser menu over the 3D view
    // a right-click menu that really opens (nobody prevented it) takes the keyboard: its keyups never come here
    on(window, "contextmenu", (e) => { if (!e.defaultPrevented) release(); });
    on(element, "mousedown", (e) => { if (e.button === 2 && this.mode === "free") this.looking = true; });
    on(window, "mouseup", (e) => { if (e.button === 2) this.looking = false; });
    on(window, "mousemove", (e) => {
      this.ks.syncModifiers(e);
      if (!this.looking) return;
      if (e.buttons !== undefined && !(e.buttons & 2)) { this.looking = false; return; }   // mouseup was lost
      this.yaw -= e.movementX * LOOK_SPEED;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - e.movementY * LOOK_SPEED));
      engine.markDirty();
    });
    on(element, "wheel", (e) => {
      this._leaveTouch();
      if (this.mode !== "free") return;
      e.preventDefault();
      this.speed = clampSpeed(this.speed * (e.deltaY < 0 ? 1.2 : 0.83));
    }, { passive: false });
    on(window, "keydown", (e) => this._key(e, true));
    on(window, "keyup", (e) => this._key(e, false), true);            // capture: nothing can stop it on the way
    on(window, "blur", release);
    on(window, "pagehide", release);
    on(window, "fapmap:release-keys", release);
    on(document, "visibilitychange", () => { if (document.hidden) release(); });
    on(document, "mouseout", (e) => { if (!e.relatedTarget) release(); });   // the pointer left the window
    on(document, "focusin", (e) => { if (isTyping(e.target)) release(); });
  }

  _key(e, down) {
    if (!down) {
      this.ks.release(e.code);
      this.ks.syncModifiers(e);
      return;
    }
    this.ks.syncModifiers(e);
    const did = this.ks.press(e.code, { enabled: this.enabled, typing: typing(), modal: modalOpen(), repeat: e.repeat });
    if (did === "tab") { e.preventDefault(); this._leaveTouch(this.mode); this.setMode(this.mode === "free" ? "orbit" : "free"); return; }
    if (did === "noclip") { this.setNoclip(!this.noclip); return; }
    if (did) { this._leaveTouch(); this.eng.markDirty(); }
  }

  releaseAll() {
    this.ks.releaseAll();
    this.looking = false;
  }

  _pointer(e) {
    if (!this.enabled) return;
    if (!e.isPrimary) { if (e.pointerType === "touch" && this._touched) this.fingers.down(e); return; }
    if (e.pointerType !== "touch") {
      this._leaveTouch();
      return;
    }
    if (this.mode === "orbit" && !this.orbit.enabled) return;         // a mod's tool holds the picture still
    this.cam.updateMatrixWorld();                                      // moved since the last picture
    const r = this.el.getBoundingClientRect(), g = pickGround(this.eng, this.heightAt, r.left + r.width / 2, r.top + r.height / 2);
    if (!this._touched) this._before = this.mode;
    if (this.mode !== "orbit") this.setMode("orbit");
    if (g) this.orbit.target.copy(this.eng.frame.toWorld(g.E, g.N, g.z));
    this._touched = true;
    this.fingers.down(e);
    Object.assign(this.orbit, { screenSpacePanning: false, minDistance: 5, maxDistance: TOUCH_FAR });       // along the ground, never out of sight of Slovenia
  }

  // the mouse, a key, the wheel or a mod takes the camera again: as it was before the fingers
  _leaveTouch(mode = this._before) {
    if (!this._touched) return;
    this._touched = false;
    this.fingers.reset();
    Object.assign(this.orbit, { screenSpacePanning: true, minDistance: 0, maxDistance: Infinity });
    if (this.mode !== mode) this.setMode(mode);
  }

  setMode(m) {
    this.mode = m;
    this.orbit.enabled = m === "orbit";
    if (m === "orbit") {
      const d = new Vector3();
      this.cam.getWorldDirection(d);
      const alt = this._altitude();
      this.orbit.target.copy(this.cam.position).addScaledVector(d, Math.max(200, alt * 1.5));
      this.orbit.update();
    } else this._syncAngles();
    this.onMode(m);
    this.eng.markDirty();
  }

  setNoclip(on) {
    this.noclip = on;
    this.orbit.maxPolarAngle = on ? Math.PI : Math.PI * 0.49;
    this.onNoclip(on);
    this.eng.markDirty();
  }

  look(pos, target, speed) {
    this._leaveTouch();
    this.cam.position.copy(pos);
    this.cam.lookAt(target);
    this.orbit.target.copy(target);
    this._syncAngles();
    if (speed) this.speed = clampSpeed(speed);
    this.eng.markDirty();
  }

  _syncAngles() {
    this._leaveTouch();                               // a mod put the camera back (Kamera after a preview)
    const e = new Euler().setFromQuaternion(this.cam.quaternion, "YXZ");
    this.yaw = e.y;
    this.pitch = e.x;
  }

  _altitude() {
    const en = this.eng.frame.toEN(this.cam.position), g = this.heightAt(en.E, en.N);
    return g === null ? en.z : en.z - g;
  }

  update(dt) {
    // a key let go while the page had no focus never sends keyup (and a lost blur never came either)
    if (this.ks.size && typeof document !== "undefined" && typeof document.hasFocus === "function" && !document.hasFocus()) {
      this.releaseAll();
    }
    dt = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
    let moved = false;
    if (this.mode === "free") {
      this.cam.quaternion.setFromEuler(this._eul.set(this.pitch, this.yaw, 0, "YXZ"));
      const m = this.ks.move();
      if (m) {
        const v = this._v.set(m.x, 0, m.z);
        v.applyQuaternion(this.cam.quaternion);
        v.y += m.y;
        if (v.lengthSq()) this.cam.position.addScaledVector(v.normalize(), clampSpeed(this.speed) * (m.fast ? 5 : 1) * dt);
        moved = true;
      }
    } else this.orbit.update();
    const en = this.eng.frame.toEN(this.cam.position), g = this.heightAt(en.E, en.N);
    if (!this.noclip && g !== null && en.z < g + EYE) this.cam.position.y = (g + EYE) * this.eng.frame.exag;
    this.eng.fitDepth(g === null ? en.z : Math.abs(en.z - g));
    return moved || this.looking;
  }

  dispose() {
    this._off.forEach((f) => f());
    this.orbit.dispose();
  }
}
