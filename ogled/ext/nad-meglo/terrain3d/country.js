// Where the app has terrain (Slovenia), as a 3 km grid: the fog is not drawn over the empty space beyond the border.
// Made once from the app's own heights (GURS lidar), 23. 12. 2026. Pure; node tests it.
//
// Contract: GRID = {e0, n0, cell, nx, ny} (D96/TM)   hasGround(i, j) -> bool   i to the east, j to the north
//   share(i, j) -> 0 … 1   how much ground there is around the corner (a border without saw teeth)

const ROWS = [
  "",
  "",
  "48-50",
  "9-10 13-15 17-17 47-50 53-53",
  "7-17 22-23 26-27 39-41 46-53",
  "7-17 19-29 38-41 43-52",
  "7-30 36-51",
  "11-31 37-51",
  "11-12 14-31 35-51",
  "15-32 34-52",
  "16-32 34-54",
  "15-54",
  "14-53",
  "14-51",
  "13-51",
  "11-54",
  "9-56",
  "8-58 60-62",
  "8-62",
  "8-61",
  "9-62",
  "9-62",
  "9-62",
  "6-62",
  "5-62",
  "6-62",
  "6-61",
  "8-60",
  "9-59",
  "10-59",
  "10-60",
  "7-60",
  "4-64",
  "3-66",
  "3-68",
  "4-70",
  "5-71",
  "4-78",
  "7-32 34-78",
  "8-29 34-76",
  "11-24 36-76 85-85",
  "11-21 37-76 83-85",
  "11-17 39-77 80-83",
  "40-83",
  "40-82",
  "41-81",
  "42-81",
  "45-55 58-79",
  "58-80",
  "61-68 71-80",
  "65-66 70-79",
  "70-78",
  "70-77",
  "70-77",
  "69-78",
  "72-77",
  "",
  "",
  "",
].map((r) => r.split(" ").filter(Boolean).map((x) => x.split("-").map(Number)));      // from the south; the first and last node of each run

export const GRID = { e0: 368000, n0: 26000, cell: 3000, nx: 89, ny: ROWS.length };
export const hasGround = (i, j) => (ROWS[j] || []).some(([a, b]) => i >= a && i <= b);
export function share(i, j) {
  let sum = 0;
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (hasGround(i + x, j + y)) sum += (2 - Math.abs(x)) * (2 - Math.abs(y));
  return sum / 16;
}
