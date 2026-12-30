import { NextResponse } from "next/server";

/** BB EU (Euroleague, Eurocup): fertige Daten aus dem KV-Speicher, unverändert durchgereicht (spart Rechenzeit). */
export const dynamic = "force-dynamic";

type KV = { get(key: string, type: "text"): Promise<string | null> };

export async function GET(req: Request) {
  const withNcaa = new URL(req.url).searchParams.get("with") === "ncaa";
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = (await getCloudflareContext({ async: true })).env as { DATA?: KV };
    const text = await env.DATA?.get("bbeu-data", "text");
    if (!text) return NextResponse.json({ error: "Noch keine Daten" }, { status: 404 });
    let body = text;
    if (withNcaa) {
      // NCAA liegt getrennt (groß) – als Wettbewerb „C“ anhängen, nur Text zusammensetzen (kein JSON.parse, spart CPU)
      const ncaa = await env.DATA?.get("ncaa-data", "text");
      if (ncaa && ncaa.length > 2 && body.endsWith("}}")) {
        const i = body.lastIndexOf("}}");
        const inner = body.slice(0, i + 1); // bis zum Ende von comps-Inhalt
        body = `${inner.slice(0, -1)}${inner.endsWith("{}") ? "" : ","}"C":${ncaa}}}`;
      }
    }
    return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ error: "Kein Speicher" }, { status: 503 });
  }
}
