// The page on a phone (user 27. 12. 2026: no mobile app, the web page is made to fit). A small screen that is touched gets the class "phone" on <html>;
// everything that looks different there is in phone.css and asks isPhone(). A computer, also with a small window, never has it.
//
// Contract:
//   isPhone()          a small touched screen, upright or on its side
//   hasTouch()         fingers are the main pointer (also a tablet)
//   startPhone()       once, from shell.js, before anything is drawn;  onPhone(fn): told when it changes (the phone is turned, a window grows)
const ask = (q) => (typeof matchMedia === "function" ? matchMedia(q) : null);
// A touched screen that also takes a pen can call itself "fine" (Android 14, web view 113, seen on 2. 1. 2027): it still knows several fingers and nothing that hovers. Only on Android: a laptop with a touch screen or a pen stays a computer.
const FINGERS = ["(pointer: coarse)", ...(globalThis.navigator?.maxTouchPoints > 1 && /Android/.test(navigator.userAgent) ? ["(hover: none)"] : [])];
const small = ask(FINGERS.flatMap((f) => [`${f} and (max-width: 700px)`, `${f} and (max-height: 500px)`]).join(", ")), coarse = ask(FINGERS.join(", "));

export const isPhone = () => !!small?.matches;
export const hasTouch = () => !!coarse?.matches;
export const onPhone = (fn) => small?.addEventListener("change", fn);

export function startPhone() {
  const mark = () => document.documentElement.classList.toggle("phone", isPhone());
  mark();
  onPhone(mark);
}
