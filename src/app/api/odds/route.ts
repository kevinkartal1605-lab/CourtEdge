import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const BASE = "https://parlay-api.com/v1";
const SPORT = "basketball_nba";

async function request(path: string) {
  const key = process.env.PARLAY_API_KEY;
  if (!key) throw new Error("PARLAY_API_KEY_MISSING");
  const response = await fetch(`${BASE}${path}`, {
    headers: { "X-API-Key": key, Accept: "application/json" },
    cache: "no-store",
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`PARLAY_API_${response.status}: ${body.slice(0, 300)}`);
  }
  return {
    data: body ? JSON.parse(body) : [],
    credits: response.headers.get("x-credits-cost"),
    remaining: response.headers.get("x-credits-remaining"),
    updated: response.headers.get("date"),
    completeness: response.headers.get("x-result-completeness"),
    asOf: response.headers.get("x-data-as-of"),
    nextOffset: response.headers.get("x-next-offset"),
    hasMore: response.headers.get("x-result-has-more"),
    truncated: response.headers.get("x-result-truncated"),
    degraded: response.headers.get("x-result-degraded"),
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
      request(`/sports/${SPORT}/odds?regions=eu&markets=h2h,spreads,totals&oddsFormat=decimal`),
      request(`/sports/${SPORT}/props?markets=player_points,player_rebounds,player_assists,player_threes,player_pra,player_pts_rebs,player_pts_asts,player_rebs_asts&grouped=true&limit=5000&offset=0`),
    ]);

    return NextResponse.json({
      configured: true,
      region: "eu",
      sport: SPORT,
      fetchedAt: new Date().toISOString(),
      games,
      props,
      disclaimer: "EU-Region ist keine Garantie für deutsche Zulassung oder persönliche Verfügbarkeit. Buchmacher und Aktualität müssen je Quelle geprüft werden.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("CourtEdge odds fetch failed:", error);
    return NextResponse.json({
      configured: true,
      error: error instanceof Error ? error.message : "Quoten konnten nicht geladen werden.",
    }, { status: 502 });
  }
}
