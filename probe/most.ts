import { readFileSync } from "node:fs";
(async () => {
  const d = JSON.parse(readFileSync("dashboard.json", "utf8"));
  const out: string[] = [];
  for (const day of [0, 1]) {
    const dt = new Date(Date.now() + day * 86400e3).toISOString().slice(0, 10).replace(/-/g, "");
    const sb = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dt}`)).json();
    for (const e of sb.events ?? []) {
      const ou = e.competitions?.[0]?.odds?.[0]?.overUnder;
      const f = d.forecasts.find((x: any) => x.gameId === e.id);
      if (!f || !ou) continue;
      const t = f.teamPointsProjections ?? [];
      const adj = t.map((x: any) => `${x.teamAbbreviation} ${x.projectedPoints} (${(x.adjustments ?? []).map((a: any) => `${a.label} ${a.points ?? ""}`).join("; ")})`).join(" | ");
      out.push(`${e.shortName}: Markt ${ou} · unser ${f.projectedTotalPoints} · Diff ${(f.projectedTotalPoints - ou).toFixed(1)} · ${adj}`);
    }
  }
  console.log(out.join("\n"));
})();
