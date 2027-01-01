import { readFileSync } from "node:fs";
(async () => {
const sport = process.argv[2] as "Fußball" | "Eishockey" | "NFL";
const data = JSON.parse(readFileSync("out.json", "utf8"));
(globalThis as any).fetch = async () => ({ ok: true, json: async () => data });
const { buildSportTipModel } = await import("../src/components/sport/sportTip");
const { over, under, playerLineSpec } = await import("../src/lib/sport/settle");
const games = sport === "Fußball" ? data.matches : data.games;
const g = games[0];
const home = g.home.team, away = g.away.team;
const key = sport === "Fußball" ? "soccer" : sport === "Eishockey" ? "nhl" : "nfl";
const pl = data.players.find((p: any) => p.teamId === away.id && p.games.some((x: any) => x.without)) ?? data.players.find((p: any) => p.teamId === away.id);
const stat = sport === "Fußball" ? "shots" : sport === "Eishockey" ? "points" : "rushRec";
const legs = [
  { id: "a", sport, eventId: g.eventId, date: g.date, matchLabel: `${home.name} – ${away.name}`, label: `${home.name} Handicap: +1,5`, market: `${home.name} Handicap`, pick: "+1,5", spec: over("D", -1.5), odds: 1.5, rate: 70 },
  { id: "b", sport, eventId: g.eventId, date: g.date, matchLabel: "x", label: "Tore Gesamt: Über 2,5", market: "Gesamt", pick: "Über 2,5", spec: over("T", 2.5), rate: 60 },
  { id: "c", sport, eventId: g.eventId, date: g.date, matchLabel: "x", label: `${pl?.name} Über 1,5`, market: "Stat", pick: "Über 1,5", unit: "", spec: playerLineSpec(key, pl?.id, stat, "OVER", 1.5), playerId: pl?.id, rate: 55 },
];
for (const leg of legs) {
  const m = await buildSportTipModel(leg as any);
  if (!m) { console.log("KEIN MODELL", leg.label); continue; }
  console.log(`\n== ${m.name} | ${m.what} | ${m.hits}/${m.n} | Duell ${m.duel?.val ?? "-"} | ${m.away}@${m.home}`);
  for (const r of m.reasons) console.log("  -", r.seg.map((s: any) => typeof s === "string" ? s : s.b).join(""));
  console.log("  Kacheln:", m.games.map((t) => `${t.val}${t.ok ? "✓" : "✗"} ${t.ha} ${t.opp} ${t.date}${t.without ? " ohne " + t.without : ""}${m.logos[t.opp] ? "" : " (kein Logo)"}`).join(" | "));
}

})();
