// The words of the game »Nariši Slovenijo«: one place for the app and the site. {n} is filled in by T("key", {n}).
export const WORDS = {
  title: "Nariši Slovenijo", lead: "Koliko Slovenije imaš v glavi? Prazen list, nekaj namigov in {n} rund: reke, meje, kraji, gore in občine. Po vsaki rundi vidiš natančnost in pokritost v %.",
  start: "Začni igro", go_on: "Nadaljuj igro", go_on_say: "Čaka te runda {n} od {m}. Zbranih točk: {p}.", start_new: "Začni novo", sure_new: "Res začnem novo?", level: "Težavnost",
  lahka: "Lahka", srednja: "Srednja", tezka: "Težka", lahka_say: "Več namigov, ocena prizanese", srednja_say: "Točke × 1,5", tezka_say: "Malo namigov, točke × 2",
  legend: "Pet flomastrov", l_reka: "reke in jezera", l_meja: "državna meja", l_mesto: "kraji", l_gore: "vrhovi in gorovja", l_obcina: "občine",
  k_reka: "Reka", k_meja: "Meja", k_mesto: "Kraj", k_vrh: "Vrh", k_jezero: "Jezero", k_gore: "Gorovje", k_obcina: "Občina", k_breg: "Obala jezera", round: "Runda {n} od {m}", total: "{n} točk",
  how_dot: "Tapni na list. Če zgrešiš, tapni še enkrat.", how_line: "Riši z miško ali prstom. Rišeš lahko v več potezah.", how_ring: "Obkroži območje. Zadnji del se zapre sam.", two: "Z dvema prstoma list povečaš in premakneš.",
  fade: "Prosojni namigi", carry: "Lego prenesi na list na oko. Kvadrati so na obeh enaki.", map: "Karta z namigi", map_big: "Karta z namigi: povečaj", map_small: "Karta z namigi: pomanjšaj", way: "Kje so namigi", way_list: "A: na listu", way_karta: "B: na drugi karti",
  rate: "Oceni", next: "Naslednja runda", finish: "Končaj igro", undo: "Razveljavi", wipe: "Počisti", tip: "Namig (−{n} %)", skip: "Ne vem", skip_sure: "Res preskočim?", nothing: "Najprej nariši svoj odgovor na list.", many: "Več potez ne gre na list. Razveljavi kakšno ali oceni.",
  hit: "Natančnost", cover: "Pokritost", got: "+{n}", got_say: "točk", off_dot: "Odmik: {n} km.", off_line: "Povprečni odmik: {n} km.", exact: "Točno v sredino.", skipped: "Tokrat brez točk. Prava rešitev je na listu.", mine: "tvoja risba", truth: "prava rešitev",
  sheet: "List za risanje", in: "Povečaj", out: "Pomanjšaj", whole: "Pokaži ves list", close: "Zapri igro",
  end: "Tvoja Slovenija", end_say: "od {m} točk", by_kind: "Po vrstah", again: "Nova igra", failed: "Podatki igre se niso naložili. Preveri povezavo z internetom.", retry: "Poskusi znova", loading: "Nalagam …",
  data_say: "Državna meja: GeoHub (CC BY 4.0). Obala in višine: Geodetska uprava RS (CC BY 4.0). Reke, kraji, vrhovi, jezera in občine: © sodelavci OpenStreetMap (ODbL).", licences: "Licence in avtorstvo:", data_open: "Odprta kopija podatkov (razkrije rešitve)",
};
// the pages of the licences: name -> address
export const LICENCES = { "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/", "OpenStreetMap": "https://www.openstreetmap.org/copyright", "ODbL": "https://opendatacommons.org/licenses/odbl/1-0/" };
export const T = (key, fill = {}) => (WORDS[key] ?? key).replace(/\{(\w+)\}/g, (_m, k) => fill[k] ?? "");
