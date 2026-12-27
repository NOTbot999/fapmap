// The lakes of 🌊 Gladina (jezera.js) that the tab 🏖 Teren must not fill a second time (its »Voda v kotanjah« is always full to the rim, so it would hide
// a lake with a lower level).
// Contract: owned.lows -> [{E, N}] the lowest place of each lake    owned.set(lows)    owned.on(fn) -> off()    fn() after a change

const fns = new Set();
export const owned = {
  lows: [],
  set(lows) {
    if (JSON.stringify(lows) === JSON.stringify(this.lows)) return;
    this.lows = lows;
    for (const f of fns) f();
  },
  on(fn) { fns.add(fn); return () => fns.delete(fn); },
};
