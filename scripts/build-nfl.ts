/** NFL-Paket bauen: npx tsx --tsconfig scripts/tsconfig.json scripts/build-nfl.ts nfl.json */
import { writeFileSync } from "node:fs";
import { buildNflSnapshot } from "../src/lib/nfl/build";

async function main() {
  const target = process.argv[2] ?? "nfl.json";
  const { requests, ...data } = await buildNflSnapshot();
  const json = JSON.stringify(data);
  writeFileSync(target, json);
  const withQ = data.games.filter((g) => g.home.rates.q1Over95.games > 0).length;
  const withOdds = data.games.filter((g) => g.odds?.home || g.odds?.overUnder).length;
  console.log(`NFL-Paket fertig: ${data.games.length} anstehende Spiele (${withQ} mit Viertel-Daten, ${withOdds} mit Quoten), ${requests} Abfragen, ${(json.length / 1024).toFixed(0)} KB`);
  for (const n of data.notes) console.log(`Hinweis: ${n}`);
  const s = data.games[0];
  if (s) {
    console.log(`Beispiel: ${s.away.team.name} @ ${s.home.team.name} (${s.date}, ${s.week ?? "?"}) Bilanz ${s.home.record ?? "?"}`);
    console.log(`  Heim letzte: ${s.home.games.slice(0, 5).map((g) => `${g.pointsFor}:${g.pointsAgainst}${g.overtime ? " OT" : ""} (HZ ${g.h1For ?? "?"}:${g.h1Against ?? "?"})`).join(" | ")}`);
    console.log(`  Quoten: ${JSON.stringify(s.odds ?? null)}`);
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
