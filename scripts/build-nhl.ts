/** NHL-Paket bauen: npx tsx --tsconfig scripts/tsconfig.json scripts/build-nhl.ts nhl.json */
import { writeFileSync } from "node:fs";
import { applyPropLine } from "./propline";
import { buildNhlSnapshot } from "../src/lib/nhl/build";

async function main() {
  const target = process.argv[2] ?? "nhl.json";
  const { requests, ...data } = await buildNhlSnapshot();
  // Echte Quoten (PropLine/Tipico) statt ESPN, wenn ein Schlüssel da ist
  await applyPropLine(data.games as never[], "nhl", () => "icehockey_nhl");
  const json = JSON.stringify(data);
  writeFileSync(target, json);
  const withP1 = data.games.filter((g) => g.home.rates.p1Over05.games > 0).length;
  const withOdds = data.games.filter((g) => g.odds?.home).length;
  console.log(`NHL-Paket fertig: ${data.games.length} anstehende Spiele (${withP1} mit Drittel-Daten, ${withOdds} mit Quoten), ${requests} Abfragen, ${(json.length / 1024).toFixed(0)} KB`);
  for (const n of data.notes) console.log(`Hinweis: ${n}`);
  console.log(`Spieler: ${data.players?.length ?? 0}, Tabelle: ${data.standings?.length ?? 0} Teams, Prognosen: ${data.projections?.length ?? 0}`);
  const p0 = data.players?.[0];
  if (p0) console.log(`  Top-Spieler: ${p0.name} (${p0.teamAbbreviation}) ${p0.gamesPlayed} Sp., ${p0.goals} T, ${p0.assists} A, ${p0.points} P, ${p0.shots} Schüsse; letztes Spiel ${JSON.stringify(p0.games[0])}`);
  const pr = data.projections?.[0];
  if (pr) console.log(`  Prognose: ${JSON.stringify(pr)}`);
  const s = data.games[0];
  if (s) {
    console.log(`Beispiel: ${s.away.team.name} @ ${s.home.team.name} (${s.date}) Bilanz ${s.home.record ?? "?"}`);
    console.log(`  Heim letzte: ${s.home.games.slice(0, 5).map((g) => `${g.goalsFor}:${g.goalsAgainst}${g.decidedIn ? " " + g.decidedIn : ""} (1.D ${g.p1For ?? "?"}:${g.p1Against ?? "?"})`).join(" | ")}`);
    console.log(`  Quoten: ${JSON.stringify(s.odds ?? null)}`);
  }
  if ((data.standings?.length ?? 0) < 20 || (data.players?.length ?? 0) < 100) {
    console.error(`NHL-Paket unvollständig (${data.standings?.length ?? 0} Teams, ${data.players?.length ?? 0} Spieler) – wird nicht hochgeladen, die alten Daten bleiben.`);
    process.exit(1);
  }
  if (data.games.length === 0) {
    console.error("Keine anstehenden Spiele – Paket wird nicht hochgeladen.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("NHL-Paket fehlgeschlagen:", error);
  process.exit(1);
});
