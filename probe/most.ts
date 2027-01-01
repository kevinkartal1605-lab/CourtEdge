import { readFileSync } from "node:fs";
(async () => {
  const d = JSON.parse(readFileSync("dashboard.json", "utf8"));
  const { rateItems } = await import("./src/lib/analyse/nba");
  const g = d.games.find((x: any) => x.status !== "completed" && ["WSH","WAS"].includes(x.awayTeam.abbreviation)) ?? d.games.find((x: any) => x.status !== "completed");
  const f = d.forecasts.find((x: any) => x.gameId === g.id);
  console.log("Spiel", g.awayTeam.abbreviation, "@", g.homeTeam.abbreviation);
  for (const m of ["most_points", "most_reb", "most_ast"]) {
    const items = f.playerProjections.map((p: any) => ({ type: "player", market: m, name: p.playerName, lines: [{ kind: "yes", value: 0, odds: 2 }] }));
    const { rows } = rateItems(items, d);
    const top = rows.filter((r: any) => r.game.id === g.id).sort((a: any, b: any) => b.chance - a.chance).slice(0, 6);
    console.log(m, top.map((r: any) => `${r.subject} ${Math.round(r.chance * 100)}% (fair ${ (1 / r.chance).toFixed(2)})`).join(" | "));
  }
})();
