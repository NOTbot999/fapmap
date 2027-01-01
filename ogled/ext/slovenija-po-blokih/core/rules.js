// The rules of »Slovenija po blokih«: what may be done and how often. Without the page, so that a server can run the very same file later.
//
// Contract:
//   mayPut(W, {x, y, z, ground, me}) -> null (it may) | "none" (no terrain) | "under" | "high" | "taken" | "alone" (touches nothing)
//   mayPaint(W, {x, y, me}) -> the block that a pixel of the map gives a new colour, or a reason: "other"      null: the column is empty
//   mayTake(W, {x, y, z, me}) -> null | "empty" | "other"
//   The clock: {n, at} = n blocks saved at the time `at` (ms). settle(clock, now, every) -> {n, at} now;  spend(...) -> the clock after one block, or null (none left)
//   left(clock, now, every) -> ms to the next one, 0 when full      every = ms for one block (0 = no waiting, only for trying)
export const EVERY = 60000, FULL = 30, HIGH = 1000;                 // HIGH: blocks above the ground (100 m)

const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export function mayPut(W, { x, y, z, ground }) {
  if (!Number.isInteger(ground)) return "none";
  if (z < ground) return "under";
  if (z > ground + HIGH) return "high";
  if (W.get(x, y, z)) return "taken";
  return z === ground || AROUND.some(([a, b, c]) => W.get(x + a, y + b, z + c)) ? null : "alone";
}
export function mayPaint(W, { x, y, me }) {
  const z = W.top(x, y), b = z === null ? null : W.get(x, y, z);
  return !b ? null : b.w === me ? b : "other";
}
export function mayTake(W, { x, y, z, me }) { const b = W.get(x, y, z); return !b ? "empty" : b.w === me ? null : "other"; }

export function settle(clock, now, every = EVERY) {
  const ok = Number.isFinite(clock?.n) && Number.isFinite(clock?.at), n = ok ? Math.max(0, Math.min(FULL, Math.floor(clock.n))) : FULL;
  const at = ok ? Math.min(clock.at, now) : now;                    // the computer's clock was set back: nothing is lost and nothing gained
  if (n >= FULL || !every) return { n, at: now };
  const got = Math.floor((now - at) / every);
  return n + got >= FULL ? { n: FULL, at: now } : { n: n + got, at: at + got * every };
}
export function spend(clock, now, every = EVERY) {
  const c = settle(clock, now, every);
  if (!every) return c;
  return c.n > 0 ? { n: c.n - 1, at: c.at } : null;
}
export function left(clock, now, every = EVERY) {
  const c = settle(clock, now, every);
  return c.n >= FULL || !every ? 0 : every - (now - c.at);
}
