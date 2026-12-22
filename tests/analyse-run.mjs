// Test der Analyse-Rechnung mit echten Dashboard-Daten
import fs from "node:fs";
import { rateItems } from "./nba.ts";
const d = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const games = d.games.filter((g) => g.status !== "completed");
console.log("Spiele:", games.map((g) => `${g.awayTeam.abbreviation}@${g.homeTeam.abbreviation} (${g.awayTeam.city} ${g.awayTeam.name} / ${g.homeTeam.city} ${g.homeTeam.name})`).join(" | "));
const g = games[0];
const f = d.forecasts.find((x) => x.gameId === g.id);
const ps = f.playerProjections.slice(0, 3);
const items = [
  ...ps.map((p) => ({ type: "player", market: "points", name: p.playerName, lines: [{ kind: "plus", value: Math.round(p.pointsLine - 4), odds: 1.5 }, { kind: "plus", value: Math.round(p.pointsLine + 2), odds: 2.1 }] })),
  { type: "player", market: "threes", name: ps[0].playerName, lines: [{ kind: "plus", value: 2, odds: 1.7 }, { kind: "over", value: 2.5, odds: 2.4 }] },
  { type: "player", market: "pra", name: ps[1].playerName, lines: [{ kind: "over", value: 25.5, odds: 1.85 }, { kind: "under", value: 25.5, odds: 1.85 }] },
  { type: "player", market: "dd", name: ps[2].playerName, lines: [{ kind: "yes", value: 0, odds: 3.2 }, { kind: "no", value: 0, odds: 1.3 }] },
  { type: "game", market: "winner", name: `${g.homeTeam.city} ${g.homeTeam.name}`, lines: [{ kind: "pick", value: 0, odds: 1.7 }] },
  { type: "game", market: "winner", name: g.awayTeam.name, lines: [{ kind: "pick", value: 0, odds: 2.2 }] },
  { type: "game", market: "handicap", name: g.homeTeam.name, lines: [{ kind: "pick", value: -4.5, odds: 1.9 }] },
  { type: "game", market: "total", name: "", match: `${g.homeTeam.city} ${g.homeTeam.name} - ${g.awayTeam.city} ${g.awayTeam.name}`, lines: [{ kind: "over", value: 224.5, odds: 1.9 }, { kind: "under", value: 224.5, odds: 1.9 }] },
  { type: "game", market: "team_total", name: g.awayTeam.abbreviation, lines: [{ kind: "over", value: 110.5, odds: 1.85 }] },
  { type: "player", market: "steals", name: "Nobody", lines: [{ kind: "plus", value: 1, odds: 1.5 }] },
];
const { rows, missing } = rateItems(items, d);
for (const r of rows) console.log(`${r.label.padEnd(40)} Quote ${r.odds}  Chance ${(r.chance*100).toFixed(0)}%  Modell ${(r.model*100).toFixed(0)}%  Hist ${r.hits}/${r.games}  Prog ${r.forecast?.toFixed(1)}  Wert ${(r.value*100).toFixed(0)}%  ${r.suspect ? "SUSPEKT" : ""} | pick ${r.pick.market} ${r.pick.direction} ${r.pick.line} ${r.pick.teamAbbreviation ?? ""} | ${r.factors.slice(0,2).join("; ")}`);
console.log("Fehlend:", missing);
