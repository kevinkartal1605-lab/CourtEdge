import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getDataStore();
  if (!store) {
    return NextResponse.json({ error: "Die Eishockey-Daten gibt es nur in der Cloudflare-Version." }, { status: 503 });
  }
  const stream = await store.get("nhl-snapshot", "stream");
  if (!stream) {
    return NextResponse.json(
      { error: "Noch keine Eishockey-Daten vorhanden. Starte auf GitHub unter Actions den Workflow „Eishockey-Daten“." },
      { status: 503 }
    );
  }
  return new Response(stream as ReadableStream, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
