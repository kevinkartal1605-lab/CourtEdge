import { NextResponse } from "next/server";
import { LEAGUES } from "@/lib/football/build";

export const dynamic = "force-dynamic";

const BASE = "https://site.api.espn.com/apis/site/v2/sports";

export type LiveEvent = {
  id: string;
  league: string;
  leagueSlug: string;
  state: "pre" | "in" | "post";
  detail: string;
  date: string;
  home: { name: string; abbreviation: string; logo?: string; score?: number };
  away: { name: string; abbreviation: string; logo?: string; score?: number };
};

function parse(data: any, league: string, leagueSlug: string): LiveEvent[] {
  return (Array.isArray(data?.events) ? data.events : []).flatMap((e: any): LiveEvent[] => {
    const comp = e?.competitions?.[0];
    const cs = comp?.competitors ?? [];
    const h = cs.find((c: any) => c?.homeAway === "home");
    const a = cs.find((c: any) => c?.homeAway === "away");
    if (!h || !a) return [];
    const team = (c: any) => ({
      name: String(c?.team?.displayName ?? c?.team?.name ?? "?"),
      abbreviation: String(c?.team?.abbreviation ?? ""),
      logo: c?.team?.logo ?? c?.team?.logos?.[0]?.href,
      score: c?.score !== undefined && c?.score !== "" ? Number(c.score) : undefined,
    });
    const state = e?.status?.type?.state;
    return [{
      id: String(e.id),
      league,
      leagueSlug,
      state: state === "in" || state === "post" ? state : "pre",
      detail: String(e?.status?.type?.shortDetail ?? e?.status?.type?.detail ?? ""),
      date: String(e.date ?? ""),
      home: team(h),
      away: team(a),
    }];
  });
}

/** Heutige Spiele mit Live-Stand (Fußball: alle erfassten Ligen, sonst NHL/NFL) */
export async function GET(request: Request) {
  const sport = new URL(request.url).searchParams.get("sport") ?? "soccer";
  const sources =
    sport === "nhl" ? [{ path: "hockey/nhl", name: "NHL", slug: "nhl" }]
    : sport === "nfl" ? [{ path: "football/nfl", name: "NFL", slug: "nfl" }]
    : LEAGUES.map((l) => ({ path: `soccer/${l.slug}`, name: l.name, slug: l.slug }));

  const results = await Promise.all(sources.map(async (s) => {
    try {
      const res = await fetch(`${BASE}/${s.path}/scoreboard`, { headers: { Accept: "application/json" } });
      return res.ok ? parse(await res.json(), s.name, s.slug) : [];
    } catch {
      return [];
    }
  }));
  const events = results.flat().sort((x, y) => x.date.localeCompare(y.date));
  return NextResponse.json({ events, updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
