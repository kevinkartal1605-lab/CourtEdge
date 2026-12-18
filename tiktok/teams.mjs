/**
 * Team-Kürzel → Teamname (Spitzname), damit der Sprecher „Lakers gegen Timberwolves“
 * sagt statt „LAL gegen MIN“. Kürzel wie bei ESPN, mit üblichen Varianten.
 */
const NBA = {
  ATL: "Hawks", BOS: "Celtics", BKN: "Nets", BRK: "Nets", CHA: "Hornets", CHO: "Hornets", CHI: "Bulls", CLE: "Cavaliers",
  DAL: "Mavericks", DEN: "Nuggets", DET: "Pistons", GS: "Warriors", GSW: "Warriors", HOU: "Rockets", IND: "Pacers",
  LAC: "Clippers", LAL: "Lakers", MEM: "Grizzlies", MIA: "Heat", MIL: "Bucks", MIN: "Timberwolves", NO: "Pelicans",
  NOP: "Pelicans", NY: "Knicks", NYK: "Knicks", OKC: "Thunder", ORL: "Magic", PHI: "76ers", PHX: "Suns", PHO: "Suns",
  POR: "Trail Blazers", SAC: "Kings", SA: "Spurs", SAS: "Spurs", TOR: "Raptors", UTA: "Jazz", UTAH: "Jazz", WAS: "Wizards", WSH: "Wizards",
};
const NHL = {
  ANA: "Ducks", BOS: "Bruins", BUF: "Sabres", CGY: "Flames", CAR: "Hurricanes", CHI: "Blackhawks", COL: "Avalanche",
  CBJ: "Blue Jackets", DAL: "Stars", DET: "Red Wings", EDM: "Oilers", FLA: "Panthers", LA: "Kings", LAK: "Kings",
  MIN: "Wild", MTL: "Canadiens", NSH: "Predators", NJ: "Devils", NJD: "Devils", NYI: "Islanders", NYR: "Rangers",
  OTT: "Senators", PHI: "Flyers", PIT: "Penguins", SJ: "Sharks", SJS: "Sharks", SEA: "Kraken", STL: "Blues",
  TB: "Lightning", TBL: "Lightning", TOR: "Maple Leafs", UTA: "Mammoth", UTAH: "Mammoth", VAN: "Canucks",
  VGK: "Golden Knights", WSH: "Capitals", WPG: "Jets",
};
const NFL = {
  ARI: "Cardinals", ATL: "Falcons", BAL: "Ravens", BUF: "Bills", CAR: "Panthers", CHI: "Bears", CIN: "Bengals",
  CLE: "Browns", DAL: "Cowboys", DEN: "Broncos", DET: "Lions", GB: "Packers", HOU: "Texans", IND: "Colts",
  JAX: "Jaguars", KC: "Chiefs", LV: "Raiders", LAC: "Chargers", LAR: "Rams", MIA: "Dolphins", MIN: "Vikings",
  NE: "Patriots", NO: "Saints", NYG: "Giants", NYJ: "Jets", PHI: "Eagles", PIT: "Steelers", SF: "49ers",
  SEA: "Seahawks", TB: "Buccaneers", TEN: "Titans", WSH: "Commanders", WAS: "Commanders",
};
const BY_SPORT = { NBA, EISHOCKEY: NHL, NFL };

/** Kürzel → Name (unbekannte bleiben, wie sie sind) */
export const teamName = (sport, abbr) => BY_SPORT[sport]?.[abbr.toUpperCase()] ?? abbr;

/** „LAL vs. MIN“ / „ANA @ MIN“ → „Lakers – Timberwolves“; sonst unverändert */
export function gameTitle(sport, text) {
  const m = text.match(/^(\S+)\s+(?:vs\.?|@|–)\s+(\S+)$/i);
  if (!m || !BY_SPORT[sport]) return text;
  const [a, b] = [teamName(sport, m[1]), teamName(sport, m[2])];
  return a === m[1] && b === m[2] ? text : `${a} – ${b}`;
}

/** Zum Vorlesen: Zahlen-Namen so, wie man sie sagt */
export const spokenName = (text) => text.replace(/\b76ers\b/g, "Sixers").replace(/\b49ers\b/g, "Niners");
