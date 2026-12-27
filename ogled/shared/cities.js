// The Slovene names of cities abroad (pure). GeoNames writes them in English or in the local language.
//
// Contract:
//   slovene(name) -> the Slovene name, or the same name when there is none
const NAMES = { Vienna: "Dunaj", Rome: "Rim", Milan: "Milano", Venice: "Benetke", Florence: "Firence", Trieste: "Trst", Turin: "Torino", Naples: "Neapelj", Athens: "Atene", Belgrade: "Beograd", Bucharest: "Bukarešta", Budapest: "Budimpešta",
  Prague: "Praga", Munich: "München", Warsaw: "Varšava", Genoa: "Genova", Cologne: "Köln", Paris: "Pariz", Lisbon: "Lizbona", "Geneva": "Ženeva", "Genève": "Ženeva", Graz: "Gradec", "Klagenfurt am Wörthersee": "Celovec", Villach: "Beljak", Udine: "Videm",
  Rijeka: "Reka", "Thessaloníki": "Solun", Thessaloniki: "Solun", Sofia: "Sofija", Istanbul: "Carigrad", Kyiv: "Kijev", Nice: "Nica", Seville: "Sevilla", Brussels: "Bruselj", Padua: "Padova", Mantua: "Mantova", Copenhagen: "København", Gorizia: "Gorica", Monfalcone: "Tržič (Monfalcone)", "Wiener Neustadt": "Dunajsko Novo mesto", "Szombathely": "Sombotel", "Nagykanizsa": "Velika Kaniža", "Cividale del Friuli": "Čedad" };
export const slovene = (name) => NAMES[name] || name;
