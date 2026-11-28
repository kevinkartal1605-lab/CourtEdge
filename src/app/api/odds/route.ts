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

function onlyBet365Points(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(onlyBet365Points).filter(Boolean);
  if (!value || typeof value !== "object") return value;
  const row = value as Record<string, unknown>;
  if (Array.isArray(row.books)) {
    const books = row.books.filter((book) => {
      if (!book || typeof book !== "object") return false;
      const b = book as Record<string, unknown>;
      return String(b.bookmaker ?? b.key ?? b.title ?? "").toLowerCase() === "bet365";
    });
    return books.length ? { ...row, books } : null;
  }
  if (row.player || row.market_key) {
    const book = String(row.bookmaker ?? row.bookmaker_title ?? "").toLowerCase();
    return book === "bet365" && row.market_key === "player_points" ? row : null;
  }
  const copy: Record<string, unknown> = { ...row };
  for (const key of ["data", "results", "rows", "props", "items"]) {
    if (Array.isArray(row[key])) copy[key] = onlyBet365Points(row[key]);
  }
  return copy;
}

export async function GET() {
  if (!process.env.PARLAY_API_KEY) {
    return NextResponse.json({
      configured: false,
      message: "API-Schlüssel fehlt. Bitte PARLAY_API_KEY in Vercel hinterlegen.",
    }, { status: 503 });
  }

  try {
    const props = await request(`/sports/${SPORT}/props?markets=player_points&grouped=true&limit=5000&offset=0`);
    props.data = onlyBet365Points(props.data);

    return NextResponse.json({
      configured: true,
      sport: SPORT,
      bookmaker: "bet365",
      markets: ["player_points"],
      fetchedAt: new Date().toISOString(),
      props,
      disclaimer: "Angezeigt werden ausschließlich bet365-Quoten für Spielerpunkte. Verfügbarkeit und Aktualität richten sich nach dem API-Feed.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("CourtEdge bet365 player points fetch failed:", error);
    return NextResponse.json({
      configured: true,
      error: error instanceof Error ? error.message : "Spielerpunkte-Quoten konnten nicht geladen werden.",
    }, { status: 502 });
  }
}
