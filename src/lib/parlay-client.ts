/**
 * Zentraler, sparsamer Zugriff auf ParlayAPI.
 *
 * Jede Abfrage kostet Credits. Deshalb:
 * - Ergebnisse werden serverseitig zwischengespeichert (Standard 20 Minuten, PARLAY_CACHE_MINUTES),
 *   im Speicher der Funktion und zusätzlich im Vercel-Datencache, damit auch neue Instanzen sie nutzen.
 * - Gleichzeitige identische Anfragen werden zusammengelegt.
 * Innerhalb des Zeitfensters verbrauchen weitere Aufrufe (andere Geräte, Neuladen, "Aktualisieren") keine Credits.
 */
import { parlayErrorMessage } from "./parlay-errors";
import { getDataStore } from "./cloudflare-store";

export type ParlayResponse = {
  data: unknown;
  credits: string | null;
  remaining: string | null;
  headers: Headers;
  fetchedAt: string;
};

const CACHE_MINUTES = Math.max(1, Number(process.env.PARLAY_CACHE_MINUTES) || 20);
const TTL_MS = CACHE_MINUTES * 60 * 1000;

const memory = new Map<string, { expiresAt: number; value: ParlayResponse }>();
const inflight = new Map<string, Promise<ParlayResponse>>();

export function parlayCacheMinutes(): number {
  return CACHE_MINUTES;
}

export async function parlayGet(url: string, options: { withKey?: boolean; ttlMs?: number } = {}): Promise<ParlayResponse> {
  const ttl = options.ttlMs ?? TTL_MS;
  const cached = memory.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const pending = inflight.get(url);
  if (pending) return pending;

  const request = (async () => {
    // Auf Cloudflare: Ergebnis im KV-Speicher teilen, damit neue Instanzen keine Credits verbrauchen.
    const store = await getDataStore();
    const storeKey = "parlay:" + url;
    if (store) {
      const stored = (await store.get(storeKey, "json").catch(() => null)) as
        | (Omit<ParlayResponse, "headers"> & { expiresAt: number })
        | null;
      if (stored && stored.expiresAt > Date.now()) {
        const value: ParlayResponse = { ...stored, headers: new Headers() };
        memory.set(url, { value, expiresAt: stored.expiresAt });
        return value;
      }
    }

    const key = process.env.PARLAY_API_KEY;
    if (options.withKey !== false && !key) throw new Error("PARLAY_API_KEY fehlt.");
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.withKey !== false && key) headers["X-API-Key"] = key;

    const response = await fetch(url, {
      headers,
      // Vercel-Datencache: teilt das Ergebnis zwischen allen Instanzen
      next: { revalidate: Math.round(ttl / 1000) },
    });
    const body = await response.text();
    if (!response.ok) {
      console.error(`ParlayAPI HTTP ${response.status} (${url.split("?")[0]}): ${body.slice(0, 300)}`);
      throw new Error(parlayErrorMessage(response.status, body));
    }
    const value: ParlayResponse = {
      data: body ? JSON.parse(body) : [],
      credits: response.headers.get("x-credits-cost"),
      remaining: response.headers.get("x-credits-remaining"),
      headers: response.headers,
      fetchedAt: response.headers.get("date") ?? new Date().toUTCString(),
    };
    const expiresAt = Date.now() + ttl;
    memory.set(url, { value, expiresAt });
    if (store) {
      const { headers: _headers, ...storable } = value;
      await store
        .put(storeKey, JSON.stringify({ ...storable, expiresAt }), {
          expirationTtl: Math.max(60, Math.round(ttl / 1000)),
        })
        .catch((error) => console.error("KV-Speicher für ParlayAPI fehlgeschlagen:", error));
    }
    return value;
  })();

  inflight.set(url, request);
  try {
    return await request;
  } finally {
    inflight.delete(url);
  }
}
