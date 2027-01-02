// The eight groups of mods by what they are for, and the kind of a mod in one word (user 28. 12. 2026, the confirmed sketch of the simple window: »Da, prava je«). The windows 🧩 Modi
// (collections.js) and 📦 Moji modi (web/library/view.js) both use them. A collection is in no group: it stands only in 🌐 Repozitorij.
// A new mod: add its id to one group below (tests/test_collections.py says which one is missing); a mod that is not known here goes by its kind.
//
// Contract, no page here:
//   GROUPS = [{id, icon, ids: Set}]      the order of the windows; the name: texts "modi.groups.<id>"
//   PARTS = [{id, of: group, icon, ids: Set}]      a smaller choice inside a group
//   groupOf(row) -> the id of its group
//   byGroup(rows) -> Map(group id -> [rows])      every group, also an empty one
//   techOf(row) -> "js" (it has code) | "layer" | "point" | "terrain" | "object" | "look" | "cave"      what is written under its name: texts "modi.tech.<it>"

import { kindOf } from "./modframe.js";

export const GROUPS = [
  { id: "izlet", icon: "🥾", ids: `
    navigacija sledi-gpx sloj-hiking-routes sloj-cycling-routes sloj-mtb-waymarked sloj-equestrian-waymarked sloj-slopes-waymarked baterija-do-vrha fotografije izlet-brez-avta kocka-izletov
    kompas moje-poti na-sanke nad-meglo obzorje-v-zep pametna-pot petnajst-minut pobocja pregledano razgled risi-s-hojo sonce-na-zvoniku tocka-obrata trak-poti umik-nevihta zadnji-zarek dobimo-se-vmes
    kam-s-klopco iskalna-akcija srce-v-dosegu varno-v-solo tocke-waterfall tocke-lake tocke-spring tocke-beach tocke-camp tocke-cave-safe tocke-park tocke-pitch tocke-fitness gradovi
    tocke-castle tocke-ruins tocke-museum tocke-church tocke-chapel tocke-cross tocke-mosque tocke-synagogue tocke-cemetery tocke-atm tocke-post-office    ` },
  { id: "zemlja", icon: "🧾", ids: `
    parcela parcele-naprodaj iskalnik moji-kraji izkaznica-kraja strmi-travnik tovornjak senca-nove-hise moje-okno soncna-streha vrt-po-meri prazen-prostor moj-predlog veselica zasadi-senco
    cuvaj-kraja voda-gasilci sloj-javne-parcele sloj-gurs-bonitete sloj-gurs-buildings sloj-gurs-dejanska-raba sloj-pis-dpn sloj-pis-eup sloj-pis-nrp sloj-pis-reg sloj-pis-v-pripravi
    sloj-pis-zakljuceni sloj-gurs-namenska-raba sloj-rpe-gradbene-parcele sloj-rpe-hs-tocke sloj-rpe-ulice sloj-gurs-drzavna-meja sloj-gurs-katastrske-obcine sloj-rpe-obcine sloj-rpe-naselja
    sloj-rpe-krajevne-skupnosti sloj-rpe-kohezijske-regije sloj-rpe-postni sloj-rpe-solski sloj-rpe-stat-regije sloj-rpe-upravne-enote elektrarne sloj-gji-elektrika sloj-gji-kanalizacija
    sloj-gji-komunikacije sloj-gji-nafta sloj-openinframap-water tocke-transmitter` },
  { id: "narava", icon: "🌿", ids: `
    sloj-arso-poplave sloj-wx-radar sloj-wx-clouds sloj-wx-temp sloj-wx-wind sloj-arso-meteo sloj-arso-voda sloj-arso-zrak sloj-arso-hidroloske-postaje sloj-poplave-2023 sloj-arso-vode-povrsine
    sloj-vodovarstvena sloj-geozs-plazovi sloj-ogk sloj-arso-erozija sloj-arso-tla-pedoloski sloj-arso-naravne-vrednote sloj-arso-nv-obmocja sloj-arso-nv-tocke sloj-arso-natura2000-plg sloj-arso-epo-plg
    sloj-arso-zavarovana-obmocja sloj-gurs-gozdno-gosp sloj-osm-pokrovnost drevesa gozd-se-vraca jezero-mraza nocno-nebo zivali-v-gozdu zvocna-pokrajina
    sloj-sneg sloj-svetlobno sloj-pozari sloj-globine-morja potresi` },
  { id: "promet", icon: "🚆", ids: `
    vlaki sloj-nap-dogodki sloj-nap-dela sloj-nap-kamere sloj-nap-meja sloj-nap-stevci sloj-nap-veter sloj-nap-pocivalisca sloj-live-flights sloj-gji-ceste sloj-ceste-podrobno
    sloj-gji-parkirisca sloj-gji-letalisca sloj-gji-zicnice sloj-osm-transit sloj-third-dev-axis sloj-railway-lines sloj-gji-zeleznice sloj-openrailway-maxspeed sloj-openrailway-signals
    sloj-ukrivljenost-tirov tocke-bus-station tocke-train-station tocke-aerodrome tocke-helipad tocke-motorway-jct tocke-tunnel tocke-speed-camera ledeni-klanec parkiraj-v-senci zadnji-vlak
    ena-cesta-manj promet-videz promet-mostovi` },
  { id: "teren", icon: "⛰", ids: `
    sence voda-teren kaplja gladina reka peskovnik urejevalnik-3d udar poplavni-scenarij predmeti-3d predmet-avtobusna-postaja predmet-bazna-postaja predmet-bencinska predmet-bivak predmet-blok
    predmet-brv predmet-bunker predmet-cebelnjak predmet-cerkev predmet-cestna-svetilka predmet-crke-male predmet-crke-velike predmet-daljnovod-110 predmet-drog-nn predmet-drvarnica
    predmet-garaza predmet-gasilski-dom predmet-grajski-stolp predmet-gugalnica predmet-hlev predmet-info-tabla predmet-kamniti-most predmet-kapelica predmet-kasca predmet-klop predmet-klopotec
    predmet-kmecka-hisa predmet-kontejner predmet-kosarka predmet-kozolec predmet-lesena-koca predmet-mlin predmet-moderna-hisa predmet-nogometni-gol predmet-oddajnik predmet-ograja
    predmet-ostrnica predmet-pastirski-stan predmet-piknik-miza predmet-planinska-koca predmet-rastlinjak predmet-razgledni-stolp predmet-senik predmet-silos predmet-smerokaz
    predmet-soncna-elektrarna predmet-spomenik predmet-stevilke predmet-svetilnik predmet-telegrafski-drog predmet-toplar predmet-trafo-postaja predmet-vikend predmet-visoka-preza
    predmet-vodni-stolp predmet-vodnjak predmet-vrtna-uta predmet-zicnica-steber predmet-zidanica predmet-znaki realisticna-slovenija ceste gladke-ceste gradnja-cest geoloski-rentgen kamera
    nalaganje-slojev hitrost strip-s-terena teren-1m teren-1m-dolenjska teren-1m-goriska teren-1m-julijske teren-1m-koroska teren-1m-ljubljana teren-1m-obala teren-1m-pomurje teren-1m-posavje
    teren-1m-savinjska teren-4m teren-8m` },
  { id: "igre", icon: "🎲", ids: `
    dimensional-fight slovenija-po-blokih narisi-slovenijo obramba-doline osvoji-obcine fliper-dolin golf-triglav-morje karavana-soli kretnicar postni-dron skrivalnice snezna-kepa tihotapci
    jadralni-padalec orientacija parkour dezna-igra ena-stvar-laze izdajalska-senca kjesem obris primer-zaprt slisim-profil soba-brez-sten stara-navodila splavar mestna-lisica netopir postrv
    selivka semenka velikan visina-110 planet-slovenija` },
  { id: "ucenje", icon: "🎓", ids: `
    casovni-stroj arheolog-z-lidarjem grmade-na-gorah mlin-na-potoku moje-leto od-kod-je-ta-kamen pismo-potuje proga-ki-je-ni-vec rimski-inzenir sprehod-skozi-cas dvesto-let-drevo zakaj-tu-mesto
    sloj-mk-arheo sloj-zvkds-rkd-obmocja imena-govorijo dvojcek-kraja od-kod-je-slika kako-recete-pri-vas merilo-cudes naredi-goro osoncje-doma potres-v-pocasnem stevilke-kot-gore
    zemlja-je-okrogla zrak-se-redci druga-prestolnica drugacna-teznost ledena-doba obrnjena-slovenija podnebni-dvojcek slovenija-brez-ljudi ugasni-luci vsi-na-kup oci-drugega` },
  { id: "karte", icon: "🗺", ids: `
    risalnik tisk karta-splet prerez razlika-terenov lidar-orodja  opravila-meritve mapa-projekta skupno-delo franc abeceda-iz-zraka hrib-na-polici knjiga-ki-se-odpre kocka-na-kocko papirna-vas
    pesem-grebena plakat-mojega-kraja razglednica vezenina sloj-dof-2022-2024 sloj-gurs-orthophoto sloj-gurs-orthophoto-025 sloj-clss-hillshade sloj-lidar-2011-2015 sloj-arso-lidar-fishnet sloj-geohub-dtk25
    sloj-geohub-dtk25-color sloj-geohub-dtk25-sit sloj-gurs-dtk25 sloj-gurs-dtk50 sloj-arso-topo-overlay sloj-ol-topo sloj-grid-d96-1km sloj-gurs-geodetske-tocke-gps sloj-ol-osm sloj-osm-fap
    sloj-humanitarian-osm sloj-satelit-2016 sloji-od-dalec arma-vizual zdravje  ` },
].map((g) => ({ ...g, ids: new Set(g.ids.split(/\s+/).filter(Boolean)) }));

// a part of a group: games at which one learns (user 29. 12. 2026: »Izobraževalne«): places, history, nature, maps. The name: texts "modi.groups.<id>"
export const PARTS = [
  { id: "ucne", of: "igre", icon: "💡", ids: `
    narisi-slovenijo osvoji-obcine kjesem obris slisim-profil izdajalska-senca orientacija dezna-igra karavana-soli tihotapci splavar netopir postrv selivka semenka visina-110` },
].map((g) => ({ ...g, ids: new Set(g.ids.split(/\s+/).filter(Boolean)) }));

const AT = new Map(GROUPS.flatMap((g) => [...g.ids].map((id) => [id, g.id])));
const BY_KIND = { game: "igre", terrain: "teren", object: "teren", point: "izlet", cave: "izlet" };

export function groupOf(row) {
  const hooks = row?.hooks || [];
  return AT.get(row?.id) || BY_KIND[kindOf(row)] || (hooks.includes("terrain3d") && !hooks.includes("map") ? "teren" : "karte");
}

export function byGroup(rows) {
  const out = new Map(GROUPS.map((g) => [g.id, []]));
  for (const r of rows) out.get(groupOf(r)).push(r);
  return out;
}

export function techOf(row) {
  const kind = kindOf(row), code = (row?.hooks || []).length > 0;
  if (kind === "layer" || kind === "terrain" || (kind === "point" && !code)) return kind;
  return code || !["object", "look", "cave", "point"].includes(kind) ? "js" : kind;
}
