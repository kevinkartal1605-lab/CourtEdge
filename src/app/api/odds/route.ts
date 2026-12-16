import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

export const dynamic = "force-dynamic";

/** Echte NBA-Quoten (PropLine-Paket aus dem KV-Speicher, alle 2 Std. von GitHub aktualisiert) */
export async function GET() {
  const store = await getDataStore();
  const data = store ? await store.get("nba-odds", "json").catch(() => null) : null;
  return NextResponse.json(data ?? { updatedAt: null, games: [] }, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
