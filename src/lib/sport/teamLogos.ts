/** Feste ESPN-Kürzel für NHL und NFL (Logos auch ohne geladene Spielpläne) */
const NHL: Record<string, string> = {
  "Anaheim Ducks": "ana", "Boston Bruins": "bos", "Buffalo Sabres": "buf", "Calgary Flames": "cgy", "Carolina Hurricanes": "car",
  "Chicago Blackhawks": "chi", "Colorado Avalanche": "col", "Columbus Blue Jackets": "cbj", "Dallas Stars": "dal", "Detroit Red Wings": "det",
  "Edmonton Oilers": "edm", "Florida Panthers": "fla", "Los Angeles Kings": "la", "Minnesota Wild": "min", "Montreal Canadiens": "mtl",
  "Nashville Predators": "nsh", "New Jersey Devils": "nj", "New York Islanders": "nyi", "New York Rangers": "nyr", "Ottawa Senators": "ott",
  "Philadelphia Flyers": "phi", "Pittsburgh Penguins": "pit", "San Jose Sharks": "sj", "Seattle Kraken": "sea", "St. Louis Blues": "stl",
  "Tampa Bay Lightning": "tb", "Toronto Maple Leafs": "tor", "Utah Mammoth": "utah", "Utah Hockey Club": "utah", "Vancouver Canucks": "van",
  "Vegas Golden Knights": "vgk", "Washington Capitals": "wsh", "Winnipeg Jets": "wpg",
};
const NFL: Record<string, string> = {
  "Arizona Cardinals": "ari", "Atlanta Falcons": "atl", "Baltimore Ravens": "bal", "Buffalo Bills": "buf", "Carolina Panthers": "car",
  "Chicago Bears": "chi", "Cincinnati Bengals": "cin", "Cleveland Browns": "cle", "Dallas Cowboys": "dal", "Denver Broncos": "den",
  "Detroit Lions": "det", "Green Bay Packers": "gb", "Houston Texans": "hou", "Indianapolis Colts": "ind", "Jacksonville Jaguars": "jax",
  "Kansas City Chiefs": "kc", "Las Vegas Raiders": "lv", "Los Angeles Chargers": "lac", "Los Angeles Rams": "lar", "Miami Dolphins": "mia",
  "Minnesota Vikings": "min", "New England Patriots": "ne", "New Orleans Saints": "no", "New York Giants": "nyg", "New York Jets": "nyj",
  "Philadelphia Eagles": "phi", "Pittsburgh Steelers": "pit", "San Francisco 49ers": "sf", "Seattle Seahawks": "sea", "Tampa Bay Buccaneers": "tb",
  "Tennessee Titans": "ten", "Washington Commanders": "wsh",
};

export function fixedTeamLogo(sport: string, name: string): { abbr: string; logo: string } | undefined {
  const table = sport === "Eishockey" ? NHL : sport === "NFL" ? NFL : undefined;
  const code = table?.[name.trim()];
  if (!code) return undefined;
  return { abbr: code.toUpperCase(), logo: `https://a.espncdn.com/i/teamlogos/${sport === "NFL" ? "nfl" : "nhl"}/500/${code}.png` };
}
