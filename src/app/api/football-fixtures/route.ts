import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

/** Kleine Spielliste der nächsten Tage (Fußball, ?sport=nhl oder ?sport=nfl) – Kostenschätzung + Betano-Abgleich in der Analyse */
export const dynamic = "force-dynamic";

const KEYS: Record<string, string> = { football: "football-fixtures", nhl: "nhl-fixtures", nfl: "nfl-fixtures" };

export async function GET(request: Request) {
  const sport = new URL(request.url).searchParams.get("sport") ?? "football";
  const key = KEYS[sport];
  const store = await getDataStore();
  const text = store && key ? await store.get(key, "text") : null;
  if (!text) return NextResponse.json({ games: [], players: [] }, { headers: { "Cache-Control": "no-store" } });
  return new Response(text as string, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=300" } });
}
