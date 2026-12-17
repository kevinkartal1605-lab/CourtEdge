/** NFL-Paket bauen: npx tsx --tsconfig scripts/tsconfig.json scripts/build-nfl.ts nfl.json */
import { writeFileSync } from "node:fs";
import { applyPropLine } from "./propline";
import { buildNflSnapshot } from "../src/lib/nfl/build";

async function main() {
  const target = process.argv[2] ?? "nfl.json";
  const { requests, ...data } = await buildNflSnapshot();
  // Echte Quoten (PropLine/Tipico) statt ESPN, wenn ein Schlüssel da ist
  await applyPropLine(data.games as never[], "nfl", () => "americanfootball_nfl");
  const json = JSON.stringify(data);
  writeFileSync(target, json);
  const withQ = data.games.filter((g) => g.home.rates.q1Over95.games > 0).length;
  const withOdds = data.games.filter((g) => g.odds?.home || g.odds?.overUnder).length;
  console.log(`NFL-Paket fertig: ${data.games.length} anstehende Spiele (${withQ} mit Viertel-Daten, ${withOdds} mit Quoten), ${requests} Abfragen, ${(json.length / 1024).toFixed(0)} KB`);
  console.log(`Spieler: ${data.players?.length ?? 0}, Tabelle: ${data.standings?.length ?? 0} Teams, Prognosen: ${data.projections?.length ?? 0}`);
  const top = data.players?.[0];
  if (top) console.log(`  Top: ${top.name} (${top.position}, ${top.teamAbbreviation}) ${top.gamesPlayed} Spiele, Pass ${top.passYds}, Lauf ${top.rushYds}, Fang ${top.recYds}`);
  const wr = data.players?.find((p) => p.position === "WR");
  if (wr) console.log(`  WR: ${wr.name} ${wr.receptions} Catches, ${wr.recYds} Yds, letzte: ${wr.games.slice(0, 3).map((g) => `${g.receptions}/${g.recYds}`).join(" ")}`);
  for (const n of data.notes) console.log(`Hinweis: ${n}`);
  const s = data.games[0];
  if (s) {
    console.log(`Beispiel: ${s.away.team.name} @ ${s.home.team.name} (${s.date}, ${s.week ?? "?"}) Bilanz ${s.home.record ?? "?"}`);
    console.log(`  Heim letzte: ${s.home.games.slice(0, 5).map((g) => `${g.pointsFor}:${g.pointsAgainst}${g.overtime ? " OT" : ""} (HZ ${g.h1For ?? "?"}:${g.h1Against ?? "?"})`).join(" | ")}`);
    console.log(`  Quoten: ${JSON.stringify(s.odds ?? null)}`);
  }
  if ((data.standings?.length ?? 0) < 20 || (data.players?.length ?? 0) < 100) {
    console.error(`NFL-Paket unvollständig (${data.standings?.length ?? 0} Teams, ${data.players?.length ?? 0} Spieler) – wird nicht hochgeladen, die alten Daten bleiben.`);
    process.exit(1);
  }
  if (data.games.length === 0) {
    console.error("Keine anstehenden Spiele – Paket wird nicht hochgeladen.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("NFL-Paket fehlgeschlagen:", error);
  process.exit(1);
});
