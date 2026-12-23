import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

/** Kleine Liste der Fußballspiele der nächsten Tage (für Kostenschätzung + Betano-Abgleich in der Analyse) */
export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getDataStore();
  const text = store ? await store.get("football-fixtures", "text") : null;
  if (!text) return NextResponse.json({ games: [], players: [] }, { headers: { "Cache-Control": "no-store" } });
  return new Response(text as string, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=300" } });
}
