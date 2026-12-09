import { getDataStore } from "@/lib/cloudflare-store";
import { ESPN_SNAPSHOT_KEY, loadEspnBundle, type EspnBundle } from "./bundle";

/**
 * Auf Cloudflare: das fertige ESPN-Paket aus dem KV-Speicher (1 Abfrage statt Hunderten).
 * Lokal oder auf Vercel: wie bisher direkt von ESPN laden.
 */
export async function getEspnBundle(): Promise<EspnBundle> {
  const store = await getDataStore();
  if (!store) return loadEspnBundle();

  const bundle = (await store.get(ESPN_SNAPSHOT_KEY, "json")) as EspnBundle | null;
  if (!bundle) {
    throw new Error(
      "Noch keine ESPN-Daten vorhanden. Starte auf GitHub unter Actions den Workflow „ESPN-Daten“ einmal von Hand."
    );
  }
  return bundle;
}
