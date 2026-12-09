/**
 * Baut das ESPN-Paket für das Analyse-Lab und schreibt es als JSON-Datei.
 * Läuft in der GitHub Action "ESPN-Daten": npx tsx scripts/build-snapshot.ts snapshot.json
 */
import { writeFileSync } from "node:fs";
import { loadEspnBundle } from "../src/lib/nba/bundle";

async function main() {
  const target = process.argv[2] ?? "snapshot.json";
  const bundle = await loadEspnBundle();
  const json = JSON.stringify(bundle);
  writeFileSync(target, json);

  const projections = bundle.forecasts.reduce((sum, forecast) => sum + forecast.playerProjections.length, 0);
  console.log(
    `ESPN-Paket fertig: ${bundle.games.length} Spiele, ${bundle.playerCount} Kaderspieler, ` +
      `${projections} Spielerprognosen, ${(json.length / 1024).toFixed(0)} KB -> ${target}`
  );
}

main().catch((error) => {
  console.error("ESPN-Paket fehlgeschlagen:", error);
  process.exit(1);
});
