// What the OpenStreetMap tags of a marker mean, in Slovenian: the ONE table for the map, Slovenija 3D, first aid and mods (user 27. 12. 2026:
// »lahko info dobimo bolj podroben oz lazje razumljiv / pregleden in na vecje«). Nothing is guessed: a value that is not in the table is shown
// as it is written, a key that is not in the table is made readable and comes last; nothing is left out.
//
// Contract (pure, tests/test_osm_tags.py; drawn by markinfo.js):
//   kindName(tags) -> "Parkirišče" | "" : what the place is, in singular
//   tagRows(tags, name?, whole?) -> {signs: [{icon, word, no?, note?}], rows: [{icon, label, value, href?, none?}], more: [{label, value, href?}]}
//       signs: what a picture says well enough (no: crossed out, note: the price);  none: "ni podatka" (only fee and places of a car park);  more: the rest, less important
//       whole: the caller's title says neither the name nor the kind, so they are rows too (data of mods)
//   infoRows(text) -> the same from "key: value · key: value" (point files, marker mods) or null when the text is something else
//   SIGNS = [{key, icon ("svg:name" = web/shell/icons.js), yes, no, yesIf, noIf}]     the signs and their words, also for the legend
//   labelled(label, value) -> a row with the icon and the link of that label, for the rows of firstaidinfo.js (its "Vrsta" is a kind of help, not of a car park)
//   NO_DATA = "ni podatka"
// The words stand here and not in sl.json: they are a table of data (value -> word), tested in node without a page, as in map/firstaidinfo.js.
//   accessWord(v), hoursText(v), dateText(v) -> the words for one value
//   rowsText({signs, rows, more}) -> "Brezplačno\nPodlaga: asfalt\n…" (to copy)

const one = (o) => Object.assign(Object.create(null), o);          // a value like "constructor" is not in it
const YES_NO = one({ yes: "da", no: "ne" });

export const NO_DATA = "ni podatka";
const NONE = "jih ni";

const ACCESS = one({ yes: "za vse", public: "za vse", permissive: "za vse, dokler lastnik dovoli", customers: "za stranke", private: "zasebno", no: "ni dovoljen",
  permit: "z dovoljenjem", residents: "za stanovalce", employees: "za zaposlene", members: "za člane", visitors: "za obiskovalce", destination: "samo za obisk tega kraja",
  agricultural: "za kmetijska vozila", forestry: "za gozdarska vozila", delivery: "za dostavo", restricted: "omejeno" });
export const accessWord = (v) => ACCESS[String(v || "").trim().toLowerCase()] || "";

const SURFACE = one({ asphalt: "asfalt", concrete: "beton", "concrete:plates": "betonske plošče", "concrete:lanes": "betonska kolesnica", paving_stones: "tlakovci", sett: "kamnite kocke",
  cobblestone: "tlak iz kamna", "grass_paver": "travne plošče", paved: "utrjena", unpaved: "neutrjena", gravel: "gramoz", fine_gravel: "droben gramoz", pebblestone: "prodniki", compacted: "utrjen makadam",
  ground: "zemlja", dirt: "zemlja", earth: "zemlja", grass: "trava", sand: "pesek", clay: "glina", mud: "blato", rock: "skala", stone: "kamen", wood: "les", metal: "kovina", rubber: "guma",
  tartan: "tartan", artificial_turf: "umetna trava", acrylic: "akril", plastic: "plastika", woodchips: "lesni sekanci" });
const MATERIAL = one({ wood: "les", stone: "kamen", concrete: "beton", reinforced_concrete: "armiran beton", metal: "kovina", steel: "jeklo", stainless_steel: "nerjavno jeklo", plastic: "plastika",
  glass: "steklo", brick: "opeka", dry_stone: "suhi zid", iron: "železo" });

const list = (words) => (v) => { const p = v.split(";").map((x) => x.trim()).filter(Boolean); return p.map((x) => words[x.toLowerCase()] || x).join(", "); };
const words = (o) => list(one(o));
const count = (v) => (/^\d+$/.test(v) ? String(+v) : v);
const metres = (v) => (/^\d+([.,]\d+)?( ?m)?$/.test(v) ? `${v.replace(/ ?m$/, "").replace(".", ",")} m` : v);

// "Mo-Fr 08:00-16:00; Sa off" -> "pon–pet 8.00–16.00; sob zaprto"; anything with other words in it stays as it was written
const DAY = one({ Mo: "pon", Tu: "tor", We: "sre", Th: "čet", Fr: "pet", Sa: "sob", Su: "ned", PH: "prazniki", SH: "šolske počitnice", off: "zaprto", closed: "zaprto", open: "odprto", sunrise: "sončni vzhod",
  sunset: "sončni zahod", dawn: "zora", dusk: "mrak", Jan: "jan.", Feb: "feb.", Mar: "mar.", Apr: "apr.", May: "maj", Jun: "jun.", Jul: "jul.", Aug: "avg.", Sep: "sep.", Oct: "okt.", Nov: "nov.", Dec: "dec." });
const HOUR = /\b([0-3]?\d):([0-5]\d)\b/g;
const isHours = (s) => /\d:\d|\b(off|closed|sunrise|sunset)\b/.test(s) && !/[^\w\s:;,+\-–]|_/.test(s) && (s.match(/[A-Za-z]+/g) || []).every((w) => DAY[w]);
export function hoursText(v) {
  const s = String(v || "").trim();
  if (/^24\/7$/.test(s)) return "vedno (24/7)";
  if (!isHours(s)) return s;
  return s.replace(HOUR, (_, a, b) => `${+a > 24 ? +a - 24 : +a}.${b}`)          // 18:00-26:00 ends at two in the morning
    .replace(/[A-Za-z]+/g, (w) => DAY[w]).replace(/\s*[-–]\s*/g, "–").replace(/\s*;\s*/g, "; ").replace(/\s*,\s*/g, ", ").replace(/[;\s]+$/, "");
}
export function dateText(v) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(v || "").trim());
  return m && +m[2] >= 1 && +m[2] <= 12 && (!m[3] || (+m[3] >= 1 && +m[3] <= 31)) ? `${m[3] ? `${+m[3]}. ` : ""}${+m[2]}. ${m[1]}` : String(v || "").trim();
}
const feeWord = one({ yes: "plačljivo", no: "brezplačno" });
const feeWhen = (v) => { const m = /^stay ([<>]=?) (\d+) ?(min|h|hour)\w*$/.exec(v); return m ? `${m[1][0] === ">" ? "nad" : "do"} ${m[2]} ${m[3] === "min" ? "min" : "h"}` : isHours(v) ? hoursText(v).replace(/zaprto/g, "brez plačila") : v; };
// fee and fee:conditional ("yes @ (Mo-Fr 07:00-19:00); no @ stay < 30 minutes"): a car park that costs something at times is never told to be free
function feeText(v, tags) {
  const parts = (tags["fee:conditional"] || "").split(/;\s*(?=(?:yes|no)\s*@)/).filter(Boolean).map((p) => { const m = /^(yes|no)\s*@\s*\(?(.*?)\)?$/.exec(p.trim()); return m ? `${feeWord[m[1]]}: ${feeWhen(m[2])}` : p.trim(); });
  const base = !v ? "" : feeWord[v] || (isHours(v) ? `plačljivo: ${feeWhen(v)}` : v);
  return parts.length ? [base === "brezplačno" ? "ne vedno brezplačno" : base, ...parts].filter(Boolean).join("; ") : base;
}
const places = (v) => (v === "yes" ? "so" : v === "no" || v === "0" ? NONE : count(v));

const phoneLink = (v) => { const n = v.split(";")[0].replace(/^(\s*(?:\+|00)\d[^(]*)\(0\)/, "$1").replace(/[^\d+]/g, ""); return /^\+?\d{3,15}$/.test(n) ? `tel:${n}` : null; };
const webLink = (v) => { const u = v.split(";")[0].trim(), w = /^https?:\/\//i.test(u) ? u : /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(u) ? `https://${u}` : ""; try { return w ? new URL(w).href : null; } catch { return null; } };
const webText = (v) => v.split(";")[0].trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "") || v;
const shortWeb = (v) => { const s = webText(v); return s.length > 30 && s.includes("/") ? s.split("/")[0] : s; };
const mailLink = (v) => (/^[^\s@;?&]+@[^\s@;?&]+$/.test(v) ? `mailto:${v}` : null);

// [keys (the first that is there counts), icon, label, words or function, link] in the order of the window
const FIELDS = [
  ["fee", "💶", "Plačilo", feeText],
  ["charge", "💶", "Cena", (v) => v.replace(/(\d)\.(\d)/g, "$1,$2").replace(/\/ ?hours?$/i, "/h").replace(/\/ ?day$/i, "/dan")],
  ["parking", "🅿️", "Vrsta", words({ surface: "na prostem", street_side: "ob cesti", lane: "na vozišču ob robu ceste", layby: "odstavno mesto ob cesti", on_kerb: "na pločniku ob cesti", half_on_kerb: "delno na pločniku ob cesti",
    shoulder: "na bankini", underground: "podzemno", "multi-storey": "garažna hiša", garage: "garaža", garage_boxes: "garažni boksi", carports: "pod nadstreškom", rooftop: "na strehi" })],
  ["access", "🚪", "Dostop", (v) => (v === "unknown" ? "" : accessWord(v) || v)],
  ["surface", "🛣️", "Podlaga", list(SURFACE)],
  ["capacity", "🔢", "Število mest", count],
  ["capacity:disabled", "♿", "Mesta za invalide", places],
  ["capacity:charging", "🔌", "Mesta s polnilnico", places],
  ["capacity:parent", "👶", "Mesta za družine", places],
  ["maxstay", "⏱️", "Najdlje", (v) => v.replace(/^(\d+) ?(h|hours?)$/i, "$1 h").replace(/^(\d+) ?(min|minutes?)$/i, "$1 min")],
  ["maxheight", "↕️", "Največja višina", (v) => ({ default: "ni znaka", below_default: "nizko, brez številke", none: "brez omejitve" })[v] || metres(v)],
  ["orientation", "🚗", "Postavitev vozil", words({ parallel: "vzporedno", perpendicular: "pravokotno", diagonal: "poševno" })],
  ["park_ride", "🚌", "Parkiraj in se pelji", words(YES_NO)],
  ["supervised", "👁️", "Nadzor", words(YES_NO)],
  ["opening_hours", "🕒", "Odprto", hoursText],
  ["drinking_water", "🚰", "Pitna voda", words({ yes: "da", no: "ni pitna", treated: "da, prečiščena", untreated: "neprečiščena" })],
  ["phone contact:phone emergency:phone contact:mobile mobile", "📞", "Telefon", (v) => v.replace(/\s*;\s*/g, ", "), phoneLink],
  ["website contact:website url", "🌐", "Spletna stran", shortWeb, webLink],
  ["email contact:email", "✉️", "E-pošta", null, mailLink],
  ["ele", "⛰️", "Nadmorska višina", metres],
  ["emergency", "🚑", "Urgenca", (v) => YES_NO[v] || ""],
  ["dispensing", "💊", "Zdravila na recept", words(YES_NO)],
  ["wheelchair", "♿", "Za invalide", words({ yes: "dostopno", designated: "prilagojeno", limited: "delno dostopno", no: "ni dostopno" })],
  ["toilets", "🚻", "Stranišče", words(YES_NO)],
  ["toilets:disposal", "🚽", "Vrsta stranišča", words({ flush: "na splakovanje", pitlatrine: "na štrbunk", chemical: "kemično", dry_toilet: "suho" })],
  ["changing_table", "🍼", "Previjalna miza", words({ ...YES_NO, limited: "delno" })],
  ["shower", "🚿", "Tuš", words({ ...YES_NO, hot: "topel", cold: "hladen" })],
  ["seats", "💺", "Sedežev", count],
  ["beds", "🛏️", "Postelj", count],
  ["rooms", "🛏️", "Sob", count],
  ["stars", "⭐", "Zvezdic", count],
  ["backrest", "🪑", "Naslonjalo", words(YES_NO)],
  ["bench", "🪑", "Klop", words(YES_NO)],
  ["shelter", "⛱️", "Streha", words(YES_NO)],
  ["covered", "⛱️", "Pokrito", words(YES_NO)],
  ["bin", "🗑️", "Koš za smeti", words(YES_NO)],
  ["lit", "💡", "Osvetljeno", words({ ...YES_NO, "24/7": "vedno", automatic: "samodejno" })],
  ["cuisine", "🍽️", "Hrana", words({ regional: "domača", local: "domača", pizza: "pice", buschenschank: "vinotoč", coffee_shop: "kava", burger: "burgerji", kebab: "kebab", italian: "italijanska", chinese: "kitajska",
    ice_cream: "sladoled", fish: "ribe", seafood: "morska hrana", grill: "žar", barbecue: "žar", sandwich: "sendviči", balkan: "balkanska", mexican: "mehiška", japanese: "japonska", asian: "azijska", international: "mednarodna",
    slovenian: "slovenska", steak_house: "zrezki", pasta: "testenine", vegetarian: "vegetarijanska", indian: "indijska", sushi: "suši" })],
  ["outdoor_seating", "☀️", "Sedenje zunaj", words({ ...YES_NO, terrace: "na terasi", garden: "na vrtu", pedestrian_zone: "na ulici", sidewalk: "na pločniku", veranda: "na verandi", balcony: "na balkonu" })],
  ["indoor_seating", "🪑", "Sedenje znotraj", words(YES_NO)],
  ["takeaway", "🥡", "Hrana za s sabo", words({ ...YES_NO, only: "samo za s sabo" })],
  ["delivery", "🛵", "Dostava", words(YES_NO)],
  ["smoking", "🚬", "Kajenje", words({ no: "prepovedano", yes: "dovoljeno", outside: "samo zunaj", separated: "v ločenem prostoru", isolated: "v ločenem prostoru" })],
  ["internet_access", "📶", "Internet", words({ yes: "da", no: "ne", wlan: "wi-fi", wired: "po kablu", terminal: "računalnik za goste" })],
  ["sport", "🏅", "Šport", words({ soccer: "nogomet", tennis: "tenis", basketball: "košarka", multi: "več športov", fitness: "fitnes", beachvolleyball: "odbojka na mivki", boules: "balinanje", volleyball: "odbojka", handball: "rokomet",
    equestrian: "konji", athletics: "atletika", free_flying: "jadralno padalstvo", table_tennis: "namizni tenis", skateboard: "rolkanje", climbing: "plezanje", bowls: "balinanje", baseball: "bejzbol", swimming: "plavanje", golf: "golf", archery: "lokostrelstvo",
    shooting: "streljanje", ice_hockey: "hokej", running: "tek", cycling: "kolesarjenje", bmx: "kolo bmx", padel: "padel", ski_jumping: "smučarski skoki", model_aerodrome: "modelarstvo", roller_skating: "kotalkanje", dog_agility: "agility za pse", horse_racing: "konjske dirke", badminton: "badminton", futsal: "mali nogomet" })],
  ["religion", "🙏", "Vera", words({ christian: "krščanska", muslim: "muslimanska", jewish: "judovska", buddhist: "budistična", hindu: "hinduistična", none: "brez" })],
  ["denomination", "🙏", "Veroizpoved", words({ roman_catholic: "rimskokatoliška", catholic: "katoliška", greek_catholic: "grkokatoliška", lutheran: "evangeličanska", evangelical: "evangelijska", protestant: "protestantska",
    reformed: "reformirana", orthodox: "pravoslavna", serbian_orthodox: "srbska pravoslavna", jehovahs_witness: "Jehovove priče", pentecostal: "binkoštna", baptist: "baptistična" })],
  ["water", "💧", "Vrsta vode", words({ pond: "ribnik ali mlaka", river: "reka", lake: "jezero", reservoir: "zadrževalnik", basin: "zadrževalni bazen", wastewater: "odpadna voda", oxbow: "mrtvica", canal: "kanal", stream: "potok", fishpond: "ribnik" })],
  ["intermittent", "🏜️", "Včasih presahne", words(YES_NO)],
  ["seasonal", "📅", "Samo del leta", words(YES_NO)],
  ["crossing", "🚸", "Vrsta prehoda", words({ uncontrolled: "brez semaforja", marked: "označen", zebra: "zebra", traffic_signals: "s semaforjem", unmarked: "neoznačen", separate: "ločen" })],
  ["tactile_paving", "🦯", "Talne oznake za slepe", words({ ...YES_NO, incorrect: "napačne" })],
  ["maxspeed", "🚦", "Omejitev hitrosti", (v) => (/^\d+$/.test(v) ? `${v} km/h` : v)],
  ["shelter_type", "⛺", "Vrsta zavetja", words({ public_transport: "postaja", weather_shelter: "zavetje pred vremenom", picnic_shelter: "za piknik", gazebo: "paviljon", basic_hut: "preprosta koča", lean_to: "nadstrešek", rock_shelter: "previs" })],
  ["tower:type", "🗼", "Vrsta stolpa", words({ communication: "oddajnik", observation: "razgledni", bell_tower: "zvonik", defensive: "obrambni", watchtower: "stražni" })],
  ["material", "🧱", "Iz česa je", list(MATERIAL)],
  ["height", "📏", "Višina", metres],
  ["operator", "🏢", "Upravlja"],
  ["brand", "🏷️", "Znamka"],
  ["network", "🕸️", "Omrežje"],
  ["ref", "#️⃣", "Oznaka"],
  ["defibrillator:location:sl defibrillator:location", "📍", "Kje"],
  ["indoor", "🏠", "V stavbi", words({ ...YES_NO, room: "v prostoru" })],
  ["level", "🔢", "Nadstropje", (v) => (v === "0" ? "pritličje" : v)],
  ["description:sl description", "📝", "Opis"],
  ["alt_name:sl alt_name", "🏷️", "Drugo ime"],
  ["start_date construction_date", "🏗️", "Zgrajeno", dateText],
  ["check_date survey:date", "✅", "Preverjeno", dateText],
].map(([keys, icon, label, say, link]) => ({ keys: keys.split(" "), icon, label, say, link }));

const FUEL = one({ diesel: "dizel", octane_95: "95", octane_98: "98", octane_100: "100", lpg: "avtoplin", cng: "zemeljski plin", adblue: "AdBlue", electricity: "elektrika", HGV_diesel: "dizel za tovornjake", biodiesel: "biodizel", e10: "E10" });
const PAY = one({ cash: "gotovina", coins: "kovanci", notes: "bankovci", credit_cards: "kreditna kartica", debit_cards: "bančna kartica", cards: "kartica", contactless: "brezstično", mastercard: "Mastercard", visa: "Visa", maestro: "Maestro",
  app: "aplikacija", sms: "SMS" });
const GROUPS = [["fuel:", "⛽", "Gorivo", FUEL], ["payment:", "💳", "Plačaš lahko", PAY]];

// what the place is: these tags become its name, not a row
const KIND = {
  amenity: one({ parking: "Parkirišče", bench: "Klop", place_of_worship: "Verski objekt", restaurant: "Restavracija", drinking_water: "Pipa s pitno vodo", cafe: "Kavarna", shelter: "Zavetje", school: "Šola", bar: "Bar", pub: "Pivnica",
    fire_station: "Gasilski dom", toilets: "Stranišče", atm: "Bankomat", fuel: "Bencinska črpalka", kindergarten: "Vrtec", post_office: "Pošta", bank: "Banka", pharmacy: "Lekarna", doctors: "Ambulanta", clinic: "Klinika", hospital: "Bolnišnica",
    police: "Policija", ice_cream: "Sladoled", bus_station: "Avtobusna postaja", grave_yard: "Pokopališče", watering_place: "Napajališče", fountain: "Vodnjak", charging_station: "Polnilnica", fast_food: "Hitra hrana" }),
  tourism: one({ viewpoint: "Razgledišče", museum: "Muzej", alpine_hut: "Planinska koča", wilderness_hut: "Bivak", camp_site: "Kamp", caravan_site: "Postajališče za avtodome", guest_house: "Penzion", hotel: "Hotel", hostel: "Hostel", apartment: "Apartma",
    attraction: "Znamenitost", artwork: "Umetniško delo", picnic_site: "Prostor za piknik" }),
  natural: one({ peak: "Vrh", water: "Vodna površina", spring: "Izvir", beach: "Plaža", saddle: "Preval" }),
  historic: one({ wayside_shrine: "Kapelica ali znamenje", wayside_cross: "Križ ob poti", ruins: "Ruševine", castle: "Grad ali dvorec", bunker: "Bunker", memorial: "Spomenik", monument: "Spomenik", boundary_stone: "Mejni kamen", battlefield: "Bojišče" }),
  leisure: one({ pitch: "Igrišče", playground: "Otroško igrišče", park: "Park", garden: "Vrt", fitness_station: "Fitnes na prostem" }),
  shop: one({ supermarket: "Trgovina z živili", convenience: "Manjša trgovina", grocery: "Trgovina z živili", general: "Trgovina", bakery: "Pekarna", pastry: "Slaščičarna", kiosk: "Kiosk" }),
  emergency: one({ defibrillator: "Defibrilator (AED)", fire_hydrant: "Hidrant" }),
  highway: one({ crossing: "Prehod za pešce", bus_stop: "Avtobusna postaja", speed_camera: "Merilnik hitrosti", rest_area: "Počivališče", motorway_junction: "Priključek na avtocesto" }),
  railway: one({ station: "Železniška postaja", halt: "Železniško postajališče" }),
  aeroway: one({ helipad: "Heliport", aerodrome: "Letališče" }),
  waterway: one({ waterfall: "Slap" }),
  man_made: one({ mast: "Antenski stolp", tower: "Stolp", water_tap: "Pipa", drinking_fountain: "Pitnik", water_well: "Vodnjak", watermill: "Mlin na vodo" }),
  landuse: one({ cemetery: "Pokopališče" }),
};
const CHURCH = one({ church: "Cerkev", cathedral: "Stolnica", chapel: "Kapela" });
const kindOf = (tags) => { if (tags.amenity === "place_of_worship") { const n = CHURCH[tags.building]; if (n) return ["amenity", n]; } for (const k of Object.keys(KIND)) { const n = KIND[k][tags[k]]; if (n) return [k, n]; } return null; };
export const kindName = (tags) => kindOf(tags || {})?.[1] || "";

// [tag, sign, what it says, what it says crossed out, values for yes, values for no]; any other value of the tag is a row with words
export const SIGNS = [
  ["fee", "💶", "Plačljivo", "Brezplačno"],
  ["access", "👥", "Za vse", "", "yes public"],
  ["access", "🔒", "Zasebno", "", "private"],
  ["access", "🚪", "", "Vstop ni dovoljen", "", "no"],
  ["wheelchair", "♿", "Za voziček", "Ni za voziček", "yes designated"],
  ["female", "🚺", "Za ženske", "Ni za ženske"],
  ["male", "🚹", "Za moške", "Ni za moške"],
  ["unisex", "👫", "Skupno za vse", "Ni skupno"],
  ["drinking_water", "🚰", "Pitna voda", "Voda ni pitna"],
  ["bottle", "svg:bottle", "Polnjenje steklenice", "Ni za polnjenje steklenice"],
  ["toilets", "🚻", "Stranišče", "Brez stranišča"],
  ["changing_table", "🚼", "Previjalna miza", "Brez previjalne mize"],
  ["shower", "🚿", "Tuš", "Brez tuša"],
  ["bench", "🪑", "Klop", "Brez klopi"],
  ["shelter", "☂️", "Streha", "Brez strehe"],
  ["bin", "🗑️", "Koš za smeti", "Brez koša"],
  ["lit", "💡", "Osvetljeno", "Ni osvetljeno"],
  ["outdoor_seating", "⛱️", "Sedenje zunaj", "Brez sedenja zunaj"],
  ["takeaway", "🥡", "Hrana za s sabo", "Brez hrane za s sabo"],
  ["delivery", "🛵", "Dostava", "Brez dostave"],
  ["smoking", "🚬", "Kajenje dovoljeno", "Kajenje prepovedano"],
  ["internet_access", "📶", "Wi-fi", "", "wlan"],
  ["internet_access", "📶", "Internet", "Brez interneta"],
  ["atm", "🏧", "Bankomat", "Brez bankomata"],
  ["air_conditioning", "❄️", "Klima", "Brez klime"],
  ["dog", "🐕", "Psi dovoljeni", "Psi niso dovoljeni"],
  ["dispensing", "💊", "Zdravila na recept", "Brez zdravil na recept"],
  ["emergency", "🚑", "Urgenca", "Brez urgence"],
  ["tactile_paving", "🦯", "Talne oznake za slepe", "Brez talnih oznak za slepe"],
  ["traffic_signals:sound", "🔊", "Zvočni signal za slepe", "Brez zvočnega signala"],
].map(([key, icon, yes, no, yesIf = "yes", noIf = "no"]) => ({ key, icon, yes, no, yesIf: yesIf.split(" "), noIf: noIf.split(" ") }));

// tags without a row of their own among FIELDS: a Slovenian name (and words), they come after the rows
const LABELS = one({
  "drinking_water:legal": ["Uradno pitna voda"], "toilets:wheelchair": ["Stranišče za voziček", { yes: "da", designated: "prilagojeno", limited: "delno" }], "toilets:handwashing": ["Umivalnik"], "toilets:paper_supplied": ["Toaletni papir"],
  gender_segregated: ["Ločeno za ženske in moške"], "toilets:position": ["Školjka", { seated: "sedeča", urinal: "pisoar", squat: "na počep" }], fountain: ["Vrsta pitnika", { bubbler: "curek za pitje", drinking: "pitnik", water_tap: "pipa", bottle_refill: "za steklenice", stone_block: "kamnit", decorative: "okrasni" }],
  pump: ["Črpalka", { manual: "ročna" }], "crossing:markings": ["Oznake na cesti", { zebra: "zebra", dots: "pike", dashes: "črtice", yes: "so", no: "jih ni", surface: "druga podlaga", lines: "črte", ladder: "lestev" }], crossing_ref: ["Oznaka prehoda"],
  "crossing:island": ["Otok na sredini"], "crossing:signals": ["Semafor"], button_operated: ["Gumb za pešce"], "traffic_signals:vibration": ["Tresenje gumba za slepe"], traffic_calming: ["Umirjanje prometa", { table: "dvignjena ploščad", hump: "grbina", bump: "ozka grbina", island: "otok" }],
  kerb: ["Robnik", { lowered: "spuščen", flush: "poravnan", raised: "dvignjen", no: "brez", rolled: "zaobljen" }], bicycle: ["Kolo", { yes: "dovoljeno", designated: "kolesarska pot", no: "prepovedano", dismount: "sestopi" }], foot: ["Pešci", { yes: "dovoljeno", designated: "pešpot", no: "prepovedano", use_sidepath: "po poti ob cesti" }],
  segregated: ["Ločeno za kolo in pešce"], bus: ["Avtobus"], train: ["Vlak"], public_transport: ["Javni prevoz", { platform: "postajališče", station: "postaja", stop_position: "mesto ustavljanja" }], departures_board: ["Vozni red", { timetable: "na papirju", realtime: "zaslon v živo", yes: "je", no: "ga ni" }],
  armrest: ["Naslon za roke"], colour: ["Barva", { brown: "rjava", white: "bela", green: "zelena", red: "rdeča", yellow: "rumena", blue: "modra", grey: "siva", gray: "siva", black: "črna", orange: "oranžna" }], direction: ["Smer"], hoops: ["Košev"], self_service: ["Samopostrežno"], cash_in: ["Polog gotovine"], drive_through: ["Z avtom do okenca"],
  compressed_air: ["Zrak za gume"], highchair: ["Otroški stol"], reservation: ["Rezervacija", { required: "obvezna", recommended: "priporočena", yes: "mogoča", no: "ni mogoča" }], "diet:vegetarian": ["Vegetarijanska hrana", { only: "samo", limited: "malo" }], "diet:vegan": ["Veganska hrana", { only: "samo", limited: "malo" }],
  "internet_access:fee": ["Plačilo za internet", { customers: "zastonj za goste" }], fireplace: ["Ognjišče"], tents: ["Šotori"], caravans: ["Prikolice"], toll: ["Cestnina"], tunnel: ["Predor"], layer: ["Raven (pod ali nad cesto)"], lanes: ["Pasov"], oneway: ["Enosmerno"], smoothness: ["Gladkost", { excellent: "odlična", good: "dobra", intermediate: "srednja", bad: "slaba" }],
  "church:type": ["Vrsta cerkve", { parish: "župnijska", filial: "podružnična", chapel: "kapela", cemetery: "pokopališka" }], parish: ["Župnija"], diocese: ["Škofija"], deanery: ["Dekanija"], "summit:register": ["Vpisna knjiga"], inscription: ["Napis"], museum: ["Vrsta muzeja", { history: "zgodovinski", open_air: "na prostem", local: "krajevni", person: "o osebi" }],
  "garden:type": ["Vrsta vrta", { residential: "ob hiši", urban: "mestni", private: "zasebni", botanical: "botanični" }], building: ["Stavba", { church: "cerkev", chapel: "kapela", wayside_shrine: "kapelica", house: "hiša", retail: "trgovska", school: "šola", commercial: "poslovna", public: "javna" }], "building:levels": ["Nadstropij"], ruins: ["Ruševina"], salt: ["Slana voda"],
  healthcare: ["Zdravstvo", { pharmacy: "lekarna", doctor: "zdravnik", hospital: "bolnišnica", clinic: "klinika", centre: "zdravstveni dom" }], "healthcare:speciality": ["Področje", { general: "splošno", paediatrics: "pediatrija", dermatology: "kožne bolezni", pharmacy: "lekarna" }], education: ["Izobraževanje", { school: "šola", kindergarten: "vrtec", music_school: "glasbena šola" }],
  "communication:mobile_phone": ["Mobilno omrežje"], "tower:construction": ["Gradnja stolpa", { lattice: "palična", freestanding: "samostoječa", guyed_lattice: "palična z vrvmi" }], area: ["Je površina"], short_name: ["Kratko ime"], old_name: ["Staro ime"], official_name: ["Uradno ime"], loc_name: ["Domače ime"], int_name: ["Mednarodno ime"], branch: ["Poslovalnica"],
  old_operator: ["Prejšnji upravljavec"], "operator:type": ["Lastništvo", { public: "javno", private: "zasebno", business: "podjetje", government: "državno" }], fax: ["Faks"], "contact:fax": ["Faks"], "contact:facebook": ["Facebook"], facebook: ["Facebook"], "contact:instagram": ["Instagram"], image: ["Slika"], "wheelchair:description": ["Za invalide, opis"], "addr:country": ["Država", { SI: "Slovenija", AT: "Avstrija", HR: "Hrvaška", IT: "Italija", HU: "Madžarska" }],
  "addr:village": ["Vas"], "addr:place": ["Kraj"], "addr:city": ["Kraj"], "addr:postcode": ["Pošta"], "addr:street": ["Ulica"], "addr:housenumber": ["Hišna številka"], "ref:vatin": ["Davčna številka"], name: ["Ime"], location: ["Kje"], amenity: ["Vrsta kraja"], tourism: ["Turizem"], natural: ["Narava"], historic: ["Zgodovina"], leisure: ["Prosti čas"], shop: ["Trgovina"], highway: ["Cesta", { footway: "pešpot", path: "steza", track: "kolovoz", service: "dovozna", residential: "v naselju", cycleway: "kolesarska", pedestrian: "za pešce", steps: "stopnice", motorway: "avtocesta", trunk: "hitra cesta", primary: "glavna", secondary: "regionalna", tertiary: "lokalna", proposed: "načrtovana", platform: "postajališče" }], man_made: ["Objekt"], landuse: ["Raba tal"], type: ["Vrsta zapisa"],
});
// what the shipped points still showed in English on 1. 1. 2027 (»Changing table fee«)
const ROOF = { gabled: "dvokapna", flat: "ravna", hipped: "štirikapna", "half-hipped": "s čopom", saltbox: "neenako dvokapna", pyramidal: "piramidna", skillion: "enokapna", round: "zaobljena", dome: "kupola", onion: "čebulasta" }, WHO = { customers: "za stranke", private: "zasebno", designated: "namenjeno", permissive: "če lastnik dovoli", destination: "samo za obisk tega kraja" };
Object.assign(LABELS, {
  "changing_table:fee": ["Plačilo previjalne mize"], "changing_table:location": ["Kje je previjalna miza", { wheelchair_toilet: "v stranišču za invalide", female_toilet: "v ženskem stranišču", male_toilet: "v moškem stranišču", unisex_toilet: "v skupnem stranišču", dedicated_room: "v posebnem prostoru", room: "v prostoru", sales_area: "v trgovini" }], "changing_table:access": ["Dostop do previjalne mize", WHO],
  "changing_table:description": ["Previjalna miza, opis"], "changing_table:wheelchair": ["Previjalna miza za invalide"], "changing_table:features": ["Oprema previjalne mize"], "changing_table:count": ["Previjalnih miz"],
  "toilets:fee": ["Plačilo stranišča"], "toilets:access": ["Dostop do stranišča", WHO], "toilets:changing_table": ["Previjalna miza v stranišču"], "toilets:num_chambers": ["Število kabin"], "toilets:hot_water": ["Topla voda v stranišču"], "toilets:menstrual_products": ["Higienski pripomočki"],
  "capacity:women": ["Mesta za ženske"], "capacity:bus": ["Mesta za avtobuse"], "capacity:hgv": ["Mesta za tovornjake"], "capacity:motorcycle": ["Mesta za motorje"], "capacity:caravan": ["Mesta za prikolice"], "parking:condition:both": ["Pogoji parkiranja", { free: "brezplačno", residents: "za stanovalce", employee: "za zaposlene", ticket: "z listkom" }],
  "parking:orientation": ["Postavitev vozil", { parallel: "vzporedno", perpendicular: "pravokotno", diagonal: "poševno" }], "maxstay:conditional": ["Najdlje, po urah"], "charge:conditional": ["Cena, po urah"], "maxheight:signed": ["Znak za višino"],
  "roof:shape": ["Oblika strehe", ROOF], "roof:levels": ["Nadstropij v strehi"], "roof:material": ["Streha iz", { roof_tiles: "opečni strešniki", metal: "kovina", thatch: "slama", concrete: "beton", slate: "skrilavec", wood: "les", glass: "steklo" }], "roof:colour": ["Barva strehe"],
  "building:material": ["Gradivo stavbe", { plaster: "omet", stone: "kamen", wood: "les", concrete: "beton", brick: "opeka", glass: "steklo", metal: "kovina" }], "building:part": ["Del stavbe", { church: "cerkev", chapel: "kapela", roof: "streha" }], "building:colour": ["Barva stavbe", { white: "bela", yellow: "rumena", orange: "oranžna", grey: "siva", gray: "siva", brown: "rjava", red: "rdeča" }],
  "historic:civilization": ["Obdobje", { modern: "novi vek", medieval: "srednji vek", "middle-ages": "srednji vek", roman: "rimsko", italian: "italijansko", prehistoric: "prazgodovina" }], castle_type: ["Vrsta gradu", { defensive: "obrambni", stately: "dvorec", manor: "graščina", castle: "grad", fortress: "trdnjava", palace: "palača" }],
  "addr:full": ["Naslov"], "addr:housename": ["Ime hiše"], "addr:floor": ["Nadstropje"], "addr:street:sl": ["Ulica (sl)"], "addr:street:hu": ["Ulica (hu)"], "addr:city:sl": ["Kraj (sl)"], "addr:city:hu": ["Kraj (hu)"], "addr:village:sl": ["Vas (sl)"], "addr:village:hu": ["Vas (hu)"],
  bar: ["Bar", { wine_bar: "vinski bar" }], barrier: ["Ovira", { fence: "ograja", wall: "zid", city_wall: "mestno obzidje", kerb: "robnik", hedge: "živa meja" }], full_name: ["Polno ime"], long_name: ["Dolgo ime"], tracktype: ["Trdnost kolovoza", { grade1: "1 (trd)", grade2: "2", grade3: "3", grade4: "4", grade5: "5 (mehak)" }],
  service: ["Vrsta dovoza", { driveway: "dovoz", parking_aisle: "pot na parkirišču", "drive-through": "z avtom do okenca", alley: "prehod med hišami" }], tidal: ["Plimovanje"], width: ["Širina (m)"], prominence: ["Relativna višina (m)"], power_supply: ["Elektrika"], heritage: ["Zaščitena dediščina"], "heritage:operator": ["Varuje"], "summit:cross": ["Križ na vrhu"],
  "currency:EUR": ["Plačilo v evrih"], "communication:television": ["Televizijski oddajnik"], "communication:radio": ["Radijski oddajnik"], "communication:5g": ["Omrežje 5G"], "communication:gsm-r": ["Železniško omrežje"], "communication:microwave": ["Mikrovalovna zveza"], frequency: ["Frekvenca"],
  "website:menu": ["Jedilnik"], "website:parish": ["Stran župnije"], "parish:website": ["Stran župnije"], "internet_access:ssid": ["Ime omrežja wi-fi"], "defibrillator:location:en": ["Kje (en)"], horse: ["Konji", WHO], motor_vehicle: ["Motorna vozila", WHO], motorcar: ["Avto", WHO], motorhome: ["Avtodomi", WHO], hgv: ["Tovornjaki", WHO], boat: ["Čolni", WHO], motorroad: ["Cesta za motorna vozila"],
  cold_water: ["Hladna voda"], hot_water: ["Vroča voda"], warm_water: ["Topla voda"], iced_water: ["Ledena voda"], room_temperature_water: ["Voda sobne temperature"], brewery: ["Pivo", { various: "več vrst" }], microbrewery: ["Lastna pivovarna"], "drink:espresso": ["Espresso"], "coffee:brand": ["Znamka kave"], organic: ["Ekološko", { only: "samo" }], agritourism: ["Turistična kmetija"],
  school: ["Vrsta šole", { elementary: "osnovna", primary: "osnovna", secondary: "srednja", special_education_needs: "s prilagojenim programom" }], preschool: ["Predšolska"], sanitary_dump_station: ["Izpust za avtodome", WHO], cabins: ["Hišice", { only: "samo" }], static_caravans: ["Stalne prikolice"], camp_site: ["Oprema kampa", { serviced: "opremljen", standard: "običajen", basic: "preprost", deluxe: "bogat", glamping: "glamping" }], nudism: ["Nudizem", { permissive: "dovoljen", customary: "v navadi", designated: "namenjeno" }],
  "diet:gluten_free": ["Hrana brez glutena", { only: "samo", limited: "malo" }], "diet:meat": ["Mesne jedi"], "diet:halal": ["Hrana halal", { only: "samo" }], "diet:lactose_free": ["Hrana brez laktoze"], "opening_hours:kitchen": ["Kuhinja odprta", null], "opening_hours:signed": ["Ure na vratih"], service_times: ["Maše in obredi"], min_age: ["Najmanjša starost"],
  passenger_information_display: ["Prikaz prihodov", { timetable: "vozni red" }], fitness_station: ["Naprava", { horizontal_bar: "drog", horizontal_ladder: "lestev", parallel_bars: "bradlja", box: "zaboj", "sit-up": "klop za trebušnjake", "push-up": "za sklece" }], "playground:theme": ["Igrala"], cemetery: ["Vrsta pokopališča", { war_cemetery: "vojaško", pet: "za živali", grave: "grob" }],
  athletics: ["Atletika", { long_jump: "skok v daljino", shot_put: "suvanje krogle", running: "tek", sprint: "šprint", pole_vault: "skok s palico", high_jump: "skok v višino" }], sac_scale: ["Težavnost poti", { hiking: "lahka", mountain_hiking: "zahtevna planinska", demanding_mountain_hiking: "zelo zahtevna", alpine_hiking: "alpinistična", demanding_alpine_hiking: "zahtevna alpinistična", difficult_alpine_hiking: "zelo zahtevna alpinistična" }], incline: ["Naklon", { up: "navzgor", down: "navzdol" }],
  path: ["Del poti", { crossing: "prehod", sidewalk: "pločnik" }], footway: ["Del poti za pešce", { sidewalk: "pločnik", crossing: "prehod" }], cycleway: ["Kolesarska steza", { crossing: "prehod", track: "ločena", lane: "na cesti" }], sidewalk: ["Pločnik", { both: "na obeh straneh", separate: "ločen", right: "desno", left: "levo" }], proposed: ["Načrtovano", { motorway: "avtocesta", trunk: "hitra cesta", primary: "glavna cesta" }], construction: ["V gradnji", { motorway: "avtocesta", trunk: "hitra cesta" }], destination: ["Smer proti"],
  "free_flying:site": ["Letalno mesto", { takeoff: "vzletišče", landing: "pristanek", toplanding: "pristanek na vrhu" }], "free_flying:takeoff": ["Vzletišče"], grades: ["Težavnosti"], support: ["Pritrjeno na", { wall: "zid", wall_mounted: "zid", pole: "drog", ground: "tla" }], valves: ["Ventili"], automated: ["Samodejno"], noname: ["Brez imena"], checkpoint: ["Kontrolna točka", { hiking: "pohodniška" }], "checkpoint:type": ["Na kontrolni točki", { stamp: "žig" }], "tunnel:name": ["Ime predora"],
  reservoir_type: ["Vrsta zadrževalnika", { water_storage: "za vodo", sewage: "za odplake" }], basin: ["Vrsta bazena", { retention: "zadrževalni", detention: "suhi zadrževalnik", waste_water: "za odpadno vodo", stormwater: "za deževnico" }], military: ["Vojaško", { barracks: "vojašnica", shelter: "zaklonišče", bunker: "bunker", trench: "jarek" }], architect: ["Arhitekt"], artist_name: ["Avtor"], artwork_type: ["Vrsta umetnine", { relief: "relief", statue: "kip", sculpture: "skulptura", figurine: "kipec", mural: "stenska slika" }],
  fence_type: ["Vrsta ograje", { chain_link: "žična mreža", chain: "veriga", wire: "žica", bars: "palice", wood: "lesena" }], fishing: ["Ribolov", { permit: "z dovolilnico", licence: "z dovolilnico" }], restaurant: ["Restavracija"], post_office: ["Pošta", { bureau: "poslovalnica", post_partner: "pogodbena pošta" }], office: ["Pisarna", { parish: "župnijska", government: "državna", physician: "zdravnik" }], disused: ["Opuščeno"], lane_markings: ["Črte na cesti"], subject: ["Kaj prikazuje"], insurance: ["Zavarovanja"], ferry: ["Trajekt"], subway: ["Podzemna železnica"], tram: ["Tramvaj"],
  "phone:mobile": ["Mobilni telefon"], local_ref: ["Oznaka na postaji"], int_ref: ["Mednarodna oznaka"], "railway:ref": ["Oznaka postaje"], old_ref: ["Stara oznaka"], designation: ["Uradna vrsta"], distance: ["Razdalja (km)"], railway: ["Železnica", { abandoned: "opuščena", roundhouse: "strojna lopa" }], worship: ["Čaščenje", { stations_of_the_cross: "križev pot" }], aquaculture: ["Gojenje", { fish: "ribe" }],
});
const MORE_WORDS = { building: { roof: "nadstrešek", religious: "verska", kindergarten: "vrtec", fire_station: "gasilski dom", ruins: "ruševina", hospital: "bolnišnica", cabin: "koča", parking: "garažna hiša", terrace: "vrstna hiša", castle: "grad", garage: "garaža", industrial: "industrijska", residential: "stanovanjska", toilets: "stranišča", carport: "nadstrešek za avto", supermarket: "trgovina", apartments: "stanovanjski blok", hotel: "hotel", civic: "javna", farm: "kmetija" },
  highway: { unclassified: "manjša javna", motorway_link: "priključek avtoceste", trunk_link: "priključek hitre ceste", living_street: "umirjen promet", primary_link: "priključek" }, landuse: { grass: "trava", education: "izobraževanje", reservoir: "zadrževalnik", aquaculture: "ribogojstvo", forest: "gozd", recreation_ground: "za rekreacijo" }, location: { underground: "pod zemljo", overground: "nad zemljo", indoor: "v stavbi", outdoor: "zunaj" },
  direction: { both: "obe", forward: "naprej", backward: "nazaj" }, ruins: { castle: "grad", military: "vojaška", church: "cerkev", building: "stavba" }, type: { multipolygon: "območje", site: "območje", building: "stavba" }, "tower:construction": { dish: "krožnik" }, crossing_ref: { zebra: "zebra", tiger: "s kolesarsko stezo", toucan: "za kolo in pešce" }, man_made: { cross: "križ", reservoir_covered: "pokrit vodohran" }, "operator:type": { community: "skupnost" } };
for (const k of Object.keys(MORE_WORDS)) LABELS[k][1] = { ...LABELS[k][1], ...MORE_WORDS[k] };
for (const k of Object.keys(LABELS)) if (LABELS[k][1]) LABELS[k][1] = one(LABELS[k][1]);

const readable = (k) => { const s = k.replace(/[_:]+/g, " ").trim(); return s ? s[0].toUpperCase() + s.slice(1) : k; };
const labelOf = (k) => LABELS[k]?.[0] || FIELDS.find((f) => f.keys.includes(k))?.label || readable(k);
const wiki = (host, page) => webLink(`https://${host}/wiki/${encodeURIComponent(page.replace(/ /g, "_")).replace(/%(2F|3A|2C)/g, (m) => decodeURIComponent(m))}`);

// a tag that has no row of its own: {label, value, href?}; the key and the value are only made readable
function rest(k, v) {
  let m, label = labelOf(k), href = /^https?:\/\//i.test(v) ? webLink(v) : null;
  if ((m = /^(?:(.+):)?wikidata$/.exec(k))) { label = m[1] ? `Wikidata (${labelOf(m[1]).toLowerCase()})` : "Wikidata"; if (/^Q\d+$/.test(v)) href = wiki("www.wikidata.org", v); }
  else if ((m = /^(?:(.+):)?wikipedia$/.exec(k))) { label = m[1] ? `Wikipedija (${labelOf(m[1]).toLowerCase()})` : "Wikipedija"; const p = /^([a-z-]{2,12}):(.+)$/.exec(v); if (p) href = wiki(`${p[1]}.wikipedia.org`, p[2]); }
  else if (k === "wikimedia_commons") { label = "Slike (Commons)"; href = wiki("commons.wikimedia.org", v); }
  else if ((m = /^name:(.+)$/.exec(k))) label = `Ime (${m[1]})`;
  else if ((m = /^check_date:(.+)$/.exec(k))) label = `Preverjeno (${labelOf(m[1]).toLowerCase()})`;
  else if ((m = /^(fuel|payment):(.+)$/.exec(k))) label = `${m[1] === "fuel" ? "Gorivo" : "Plačilo"}: ${readable(m[2])}`;
  const say = LABELS[k]?.[1], one1 = (x) => say?.[x] || KIND[k]?.[x]?.toLowerCase() || YES_NO[x] || (/^[a-z]+(_[a-z]+)+$/.test(x) ? x.replace(/_/g, " ") : dateText(x));
  const value = href ? v : v.split(";").map((x) => one1(x.trim())).filter(Boolean).join(", ") || v;
  return { label, value: href && v.startsWith("http") ? shortWeb(v) : value, ...(href ? { href } : {}) };
}

const str = (v) => String(v ?? "").trim();

export function labelled(label, value) {
  const f = label === "Vrsta" ? { icon: "⛑️" } : FIELDS.find((x) => x.label === label), href = f?.link?.(str(value));
  return { icon: f?.icon || "▫️", label, value: str(value), ...(href ? { href } : {}) };
}

export function tagRows(all, name = "", whole = false) {
  const tags = Object.fromEntries(Object.entries(all || {}).map(([k, v]) => [k, str(v)]).filter(([, v]) => v)), used = new Set(), signs = [], rows = [], more = [];
  const kind = kindOf(tags), parking = tags.amenity === "parking" && !whole;
  if (kind && !whole) used.add(kind[0]);
  if (!whole && (tags.shop === "yes" || tags.building === "yes")) for (const k of ["shop", "building"]) if (tags[k] === "yes") used.add(k);      // says nothing
  for (const x of SIGNS) {
    const v = tags[x.key], no = x.noIf.includes(v);
    if (!v || !(no ? x.no : x.yesIf.includes(v) && x.yes) || (x.key === "fee" && tags["fee:conditional"])) continue;      // a fee with conditions needs words
    const price = x.key === "fee" && !no && tags.charge ? FIELDS.find((f) => f.keys[0] === "charge").say(tags.charge) : "", note = price.length <= 14 ? price : "";
    used.add(x.key);
    if (note) used.add("charge");
    const word = no ? x.no : x.yes;
    if (!signs.some((s) => s.word === word)) signs.push({ icon: x.icon, word, ...(no ? { no } : {}), ...(note ? { note } : {}) });
  }
  const none = (icon, label) => rows.push({ icon, label, value: NO_DATA, none: true });
  const together = () => {                                    // rows made of several tags: fuels, payment, the address
    for (const [head, icon, label, names] of GROUPS) {
      const has = [], not = [];
      for (const k of Object.keys(tags)) {
        const n = k.startsWith(head) && names[k.slice(head.length)];
        if (n && /^(yes|only|no)$/.test(tags[k])) { used.add(k); (tags[k] === "no" ? not : has).push(n); }
      }
      if (has.length) rows.push({ icon, label, value: has.join(", ") });
      if (not.length) more.push({ label: `${label} – ne`, value: not.join(", ") });
    }
    const street = tags["addr:street"] || tags["addr:place"] || "", nr = tags["addr:housenumber"] || "", town = [tags["addr:postcode"], tags["addr:city"]].filter(Boolean).join(" ");
    if (street || (nr && town)) {
      const place = street || tags["addr:city"] || "";
      rows.push({ icon: "🏠", label: "Naslov", value: [`${place} ${nr}`.trim(), street ? town : tags["addr:postcode"]].filter(Boolean).join(", ") });
      for (const k of ["addr:street", "addr:place", "addr:housenumber", "addr:postcode", "addr:city"]) if (k !== "addr:place" || street === tags[k]) used.add(k);
    }
  };
  for (const f of FIELDS) {
    if (f.keys[0] === "operator") together();
    const k = f.keys.find((x) => tags[x] && !used.has(x));
    const fee = f.keys[0] === "fee", say = (v) => (f.say ? f.say(v, tags) : v), value = k || (fee && tags["fee:conditional"]) ? say(tags[k] || "") : "";
    if (value && fee) used.add("fee:conditional");
    if (value && k) for (const x of f.keys) if (tags[x] && !used.has(x)) {             // the same number twice is one row, another one is told below
      used.add(x);
      const bare = (v) => (f.link ? f.link(v) || v : v);
      if (bare(tags[x]) !== bare(tags[k])) { const href = f.link?.(tags[x]); more.push({ label: f.label, value: say(tags[x]), ...(href ? { href } : {}) }); }
    }
    if (value && k && f.say === shortWeb) for (const v of tags[k].split(";").slice(1).map((x) => x.trim()).filter(Boolean)) { const href = f.link(v); more.push({ label: f.label, value: shortWeb(v), ...(href ? { href } : {}) }); }      // more than one page
    if (k && (k === "brand" || k === "operator") && tags[k] === (name || tags.name) && !whole) continue;                     // the title says it
    if (!value) { if (parking && ((fee && !tags.charge && !tags.fee) || (f.keys[0] === "capacity" && !tags.capacity))) none(f.icon, f.label); continue; }
    const href = k && f.link?.(tags[k]), row = { icon: f.icon, label: f.label, value, ...(href ? { href } : {}) };
    rows.push(row);
  }
  const last = [];                                            // names that say what they are first, codes and keys nobody translated after them
  for (const [k, v] of Object.entries(tags)) {
    if (used.has(k) || (k === "name" && !whole) || (/^name:/.test(k) && v === (name || tags.name))) continue;
    (LABELS[k] || /^name:/.test(k) ? more : last).push(rest(k, v));
  }
  return { signs, rows, more: [...more, ...last] };
}

export function infoRows(text) {
  const tags = {};
  for (const part of String(text || "").split(" · ")) {
    const m = /^([\p{L}\d_:.-]+): (.+)$/su.exec(part.trim());
    if (!m || m[1] in tags) return null;
    tags[m[1]] = m[2];
  }
  return tagRows(tags, "", true);
}

export const rowsText = ({ signs = [], rows = [], more = [] }) => [...signs.map((s) => (s.note ? `${s.word}: ${s.note}` : s.word)), ...[...rows, ...more].map((r) => `${r.label}: ${r.value}`)].join("\n");
