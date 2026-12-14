import { NextResponse } from "next/server";
import { fetchGamelog, fetchLiveStats, fetchSchedule } from "@/lib/favorites/espn";
import type { FavSport } from "@/lib/favorites/stats";

export const dynamic = "force-dynamic";

/** Daten für eine Favoriten-Karte: letzte Spiele, nächstes Spiel, Live-Werte */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const sport = q.get("sport") as FavSport;
  const kind = q.get("kind");
  const id = q.get("id") ?? "";
  const teamId = q.get("teamId") ?? "";
  const league = q.get("league") ?? undefined;
  if (!["nba", "soccer", "nhl", "nfl"].includes(sport) || !/^[A-Za-z0-9]{1,12}$/.test(id) || (teamId && !/^[A-Za-z0-9]{1,12}$/.test(teamId))) {
    return NextResponse.json({ error: "Ungültige Angaben" }, { status: 400 });
  }
  if (league && !/^[a-z0-9._]{2,30}$/.test(league)) return NextResponse.json({ error: "Ungültige Liga" }, { status: 400 });

  const schedTeam = kind === "team" ? id : teamId;
  const [games, schedule] = await Promise.all([
    kind === "team" ? Promise.resolve([]) : fetchGamelog(sport, id, league),
    schedTeam ? fetchSchedule(sport, schedTeam, league) : Promise.resolve([]),
  ]);
  const now = Date.now();
  const live = schedule.find((g) => g.state === "in");
  const next = live ?? schedule.find((g) => g.state === "pre" && new Date(g.date).getTime() > now - 4 * 3600000);
  const results = schedule.filter((g) => g.state === "post").reverse().slice(0, 15);
  let liveStats: Record<string, number> | null = null;
  if (live && kind !== "team") liveStats = (await fetchLiveStats(sport, live.eventId, league))?.players[id] ?? null;

  return NextResponse.json({ games: games.slice(0, 15), results, next: next ?? null, liveStats },
    { headers: { "Cache-Control": live ? "no-store" : "public, max-age=300" } });
}
