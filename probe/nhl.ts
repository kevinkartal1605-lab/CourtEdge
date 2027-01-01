import { readFileSync } from "node:fs";
(async () => {
  const d = JSON.parse(readFileSync("out.json", "utf8"));
  const { hockeyScenarios, specChance } = await import("./src/lib/sport/scoreModel");
  const { over, under, atLeast, homeWins, awayWins, draw, both } = await import("./src/lib/sport/settle");
  for (const p of d.projections.slice(0, 4)) {
    const g = d.games.find((x: any) => x.eventId === p.eventId);
    const sc = hockeyScenarios(p.regHome, p.regAway, p.p1Share), sp = hockeyScenarios(p.regHome, p.regAway, p.p1Share, true);
    const f = (s: any, x = sc) => Math.round((specChance(s, x) ?? NaN) * 100);
    console.log(`${g.away.team.abbreviation} @ ${g.home.team.abbreviation}: λ ${p.regHome}/${p.regAway} · Sieg H ${f(homeWins())} G ${f(awayWins())} · 60 Min X ${f(draw("R"))} · Ü5,5 ${f(over("T", 5.5))} · Heim Ü1,5 ${f(over("H", 1.5))} · Beide ${f(both(atLeast("H", 1), atLeast("A", 1)))} · 1.D Ü0,5 ${f(over("P1T", 0.5), sp)} · Markt ${g.odds?.home ?? "-"}/${g.odds?.away ?? "-"} OU ${g.odds?.overUnder ?? "-"}`);
  }
})();
