import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";
import { DASHBOARD_SNAPSHOT_KEY, loadDashboardData } from "@/lib/nba/dashboard-bundle";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getDataStore();

  // Auf Cloudflare: fertiges Paket aus dem KV-Speicher direkt durchreichen (kaum Rechenzeit).
  if (store) {
    const stream = await store.get(DASHBOARD_SNAPSHOT_KEY, "stream");
    if (!stream) {
      return NextResponse.json(
        { error: "Noch keine NBA-Daten vorhanden. Starte auf GitHub unter Actions den Workflow „ESPN-Daten“." },
        { status: 503 }
      );
    }
    return new Response(stream as ReadableStream, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  // Lokal oder auf Vercel: wie früher direkt berechnen.
  return NextResponse.json(await loadDashboardData());
}
