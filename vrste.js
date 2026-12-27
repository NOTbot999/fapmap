// The kinds of mods, in the order of the site. One list for the front page and the library.
export const VRSTE = [["pack", "Zbirke", "več modov skupaj"], ["layer", "Sloji", "karte in podatki"], ["point", "Točke", "kraji na karti"], ["tool", "Orodja in igre", "delajo nekaj novega"], ["terrain", "Teren", "podrobnejši 3D"], ["object", "3D-predmeti", "za postavljanje"], ["look", "Videz", "barve in slog"]];
export const IME = Object.fromEntries(VRSTE.map(([k, n]) => [k, n]));
