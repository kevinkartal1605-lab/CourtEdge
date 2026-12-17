/**
 * Baut das Fußball-Paket (GitHub Action "Fußball-Daten"):
 * npx tsx --tsconfig scripts/tsconfig.json scripts/build-football.ts football.json
 */
import { writeFileSync } from "node:fs";
import { applyPropLine, SOCCER_KEYS } from "./propline";
import { buildFootballSnapshot } from "../src/lib/football/build";

async function main() {
  const target = process.argv[2] ?? "football.json";
  const started = Date.now();
  const snapshot = await buildFootballSnapshot();
  // Echte Quoten (PropLine/Tipico) statt ESPN, wenn ein Schlüssel da ist
  await applyPropLine(snapshot.matches as never[], "soccer", (g: { league?: { slug: string } }) => SOCCER_KEYS[g.league?.slug ?? ""]);
  const { requests, ...data } = snapshot;
  const json = JSON.stringify(data);
  writeFileSync(target, json);
  const withHistory = data.matches.filter((m) => m.home.matches.length >= 5 && m.away.matches.length >= 5).length;
  const withHt = data.matches.filter((m) => m.home.rates.halfOver05.games > 0).length;
  const withCorners = data.matches.filter((m) => m.home.avgCornersFor !== null).length;
  console.log(`Fußball-Paket fertig in ${Math.round((Date.now() - started) / 1000)} s, ${requests} Abfragen`);
  console.log(`${data.matches.length} anstehende Spiele, davon ${withHistory} mit ≥5 Formspielen je Team, ${withHt} mit Halbzeitdaten, ${withCorners} mit Ecken`);
  console.log(`Größe: ${(json.length / 1024).toFixed(0)} KB`);
  for (const ld of data.leagueData ?? []) {
    console.log(`Liga ${ld.league.name}: ${ld.standings.length} Tabellenplätze, Spitze ${ld.standings[0]?.team.name ?? "-"} (${ld.standings[0]?.points ?? "-"} P.), Torschütze ${ld.scorers[0]?.name ?? "-"} (${ld.scorers[0]?.goals ?? 0})`);
  }
  const pl = data.players ?? [];
  console.log(`Spieler mit Spielprotokoll: ${pl.length}; Beispiel: ${pl[0] ? `${pl[0].name} ${pl[0].gamesPlayed} Sp. ${pl[0].goals} T ${pl[0].assists} A ${pl[0].shots} S; ${JSON.stringify(pl[0].games[0])}` : "-"}`);
  console.log(`Teams mit Saisondaten: ${Object.keys(data.teams ?? {}).length}`);
  for (const n of data.notes) console.log(`Hinweis: ${n}`);
  const sample = data.matches[0];
  if (sample) {
    console.log(`Beispiel: ${sample.league.name} ${sample.home.team.name} – ${sample.away.team.name} (${sample.date})`);
    console.log(`  Heim letzte: ${sample.home.matches.slice(0, 5).map((m) => `${m.goalsFor}:${m.goalsAgainst} HZ ${m.htFor ?? "?"}:${m.htAgainst ?? "?"} E ${m.cornersFor ?? "?"}`).join(" | ")}`);
    console.log(`  Quoten: ${JSON.stringify(sample.odds ?? null)}`);
  }
  // Qualitätsprüfung: Hat ESPN gebremst, ist das Paket lückenhaft – dann das alte behalten
  const withTables = (data.leagueData ?? []).filter((l) => l.standings.length > 0).length;
  if (withTables < 5 || (data.players?.length ?? 0) < 50) {
    console.error(`Paket unvollständig (${withTables} Ligen mit Tabelle, ${data.players?.length ?? 0} Spieler) – wird nicht hochgeladen, die alten Daten bleiben.`);
    process.exit(1);
  }
  if (data.matches.length === 0) {
    console.error("Keine anstehenden Spiele gefunden – Paket wird nicht hochgeladen.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("Fußball-Paket fehlgeschlagen:", error);
  process.exit(1);
});
