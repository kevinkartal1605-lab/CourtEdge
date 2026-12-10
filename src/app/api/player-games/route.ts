import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";
import { loadPlayerGames, type PlayerGamesScope } from "@/lib/nba/player-games";

export const dynamic = "force-dynamic";

const CACHE_SECONDS = 3 * 60 * 60;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const playerId = url.searchParams.get("playerId") ?? "";
  const scopeParam = url.searchParams.get("scope") ?? "season";
  const scope: PlayerGamesScope = scopeParam === "3" || scopeParam === "all" ? scopeParam : "season";
  if (!/^\d{1,12}$/.test(playerId)) {
    return NextResponse.json({ error: "Ungültige Spieler-ID." }, { status: 400 });
  }

  // Auf Cloudflare 3 Stunden im KV-Speicher merken, damit erneutes Öffnen nichts abruft.
  const store = await getDataStore();
  const key = `player-games:${playerId}:${scope}`;
  if (store) {
    const cached = await store.get(key, "json").catch(() => null);
    if (cached) return NextResponse.json(cached, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const result = await loadPlayerGames(playerId, scope);
    if (store && result.games.length) {
      await store.put(key, JSON.stringify(result), { expirationTtl: CACHE_SECONDS }).catch(() => undefined);
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Spielprotokolle fehlgeschlagen:", error);
    return NextResponse.json({ error: "Spieldaten konnten nicht geladen werden." }, { status: 502 });
  }
}
