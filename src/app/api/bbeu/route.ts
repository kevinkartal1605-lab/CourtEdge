import { NextResponse } from "next/server";

/** BB EU (Euroleague, Eurocup): fertige Daten aus dem KV-Speicher, unverändert durchgereicht (spart Rechenzeit). */
export const dynamic = "force-dynamic";

type KV = { get(key: string, type: "text"): Promise<string | null> };

export async function GET() {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = (await getCloudflareContext({ async: true })).env as { DATA?: KV };
    const text = await env.DATA?.get("bbeu-data", "text");
    if (!text) return NextResponse.json({ error: "Noch keine Daten" }, { status: 404 });
    return new Response(text, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ error: "Kein Speicher" }, { status: 503 });
  }
}
