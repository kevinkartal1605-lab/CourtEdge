import { NextResponse } from "next/server";
// Ergebnisse (Analyse, Quoten) liefert das Vercel-CDN 10 Minuten aus, ohne die Funktion neu zu starten.
import { parlayCacheMinutes, parlayGet } from "@/lib/parlay-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const BASE = "https://parlay-api.com/v1";
const SPORT = "basketball_nba";

async function request(path: string) {
  // Zwischengespeichert in parlayGet: innerhalb des Zeitfensters keine neuen Credits
  const result = await parlayGet(`${BASE}${path}`);
  const h = result.headers;
  return {
    data: result.data,
    credits: result.credits,
    remaining: result.remaining,
    updated: result.fetchedAt,
    completeness: h.get("x-result-completeness"),
    asOf: h.get("x-data-as-of"),
    nextOffset: h.get("x-next-offset"),
    hasMore: h.get("x-result-has-more"),
    truncated: h.get("x-result-truncated"),
    degraded: h.get("x-result-degraded"),
    marketsServed: h.get("x-markets-served"),
    marketsUnservable: h.get("x-markets-unservable"),
  };
}

export async function GET() {
  if (!process.env.PARLAY_API_KEY) {
    return NextResponse.json({
      configured: false,
      message: "API-Schlüssel fehlt. Bitte PARLAY_API_KEY in Vercel hinterlegen.",
    }, { status: 503 });
  }

  try {
    const [games, props] = await Promise.all([
      request(`/sports/${SPORT}/odds?regions=eu&markets=h2h,spreads,totals,alternate_spreads,alternate_totals&oddsFormat=decimal`),
      request(`/sports/${SPORT}/props?bookmakers=bet365&grouped=true&limit=10000&offset=0`),
    ]);

    return NextResponse.json({
      configured: true,
      region: "eu",
      propBookmakers: ["bet365"],
      sport: SPORT,
      fetchedAt: new Date().toISOString(),
      cacheMinutes: parlayCacheMinutes(),
      games,
      props,
      disclaimer: "Es werden ausschließlich tatsächlich vom Feed gelieferte Quoten angezeigt. Nicht verfügbare Märkte oder Buchmacher werden nicht ergänzt oder geschätzt. Die EU-Region garantiert keine deutsche Zulassung oder persönliche Verfügbarkeit.",
    }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } });
  } catch (error) {
    console.error("CourtEdge odds fetch failed:", error);
    return NextResponse.json({
      configured: true,
      error: error instanceof Error ? error.message : "Quoten konnten nicht geladen werden.",
    }, { status: 502 });
  }
}
