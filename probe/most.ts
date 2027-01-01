import { readFileSync } from "node:fs";
(async () => {
  const d = JSON.parse(readFileSync("dashboard.json", "utf8"));
  const { rateItems } = await import("./src/lib/analyse/nba");
  const g = d.games.find((x: any) => x.status !== "completed" && ["WSH","WAS"].includes(x.awayTeam.abbreviation) || x.status !== "completed" && ["WSH","WAS"].includes(x.homeTeam.abbreviation)) ?? d.games.find((x: any) => x.status !== "completed");
  const H = g.homeTeam.name, A = g.awayTeam.name, match = `${H} - ${A}`;
  console.log("Spiel", g.awayTeam.abbreviation, "@", g.homeTeam.abbreviation, "Viertel-Daten:", d.teamStats.filter((t: any) => t.games.some((x: any) => x.quarters)).length, "Teams");
  const items = [
    { type: "game", market: "q1_winner", name: H, team: H, match, lines: [{ kind: "pick", value: 0, odds: 1.7 }] },
    { type: "game", market: "q1_result", name: "Unentschieden " + match, team: "Unentschieden", match, lines: [{ kind: "pick", value: 0, odds: 11 }] },
    { type: "game", market: "q1_handicap", name: A, team: A, match, lines: [{ kind: "pick", value: 3.5, odds: 1.9 }] },
    { type: "game", market: "q1_total", name: match, team: "", match, lines: [{ kind: "over", value: 56.5, odds: 1.85 }, { kind: "under", value: 56.5, odds: 1.85 }] },
    { type: "game", market: "h1_team_total", name: H, team: H, match, lines: [{ kind: "over", value: 58.5, odds: 1.85 }] },
    { type: "game", market: "h2_total", name: match, team: "", match, lines: [{ kind: "over", value: 112.5, odds: 1.85 }] },
  ];
  const { rows, missing } = rateItems(items as any, d);
  for (const r of rows) console.log(r.label, "| Chance", Math.round(r.chance * 100), "Modell", Math.round(r.model * 100), "Treffer", r.hit === undefined ? "-" : Math.round(r.hit * 100), "| Prognose", r.forecast?.toFixed(1), "| Wert", Math.round(r.value * 100));
  console.log("fehlt:", missing);
})();
