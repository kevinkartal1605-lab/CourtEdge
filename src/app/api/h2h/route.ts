import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
// Saison 2026/27 heißt bei ESPN 2027; die Vorsaison wird für mehr Duelle mitgeladen.
const SEASONS = [2027, 2026];

type Meeting = {
  date: string; homeAbbreviation: string; awayAbbreviation: string;
  homeScore: number; awayScore: number; winner: string;
};

const cache = new Map<string, { at: number; data: Meeting[] }>();

async function loadMeetings(teamId: string, opponentId: string): Promise<Meeting[]> {
  const key = `${teamId}-${opponentId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;

  const meetings: Meeting[] = [];
  for (const season of SEASONS) {
    const response = await fetch(`${API}/teams/${encodeURIComponent(teamId)}/schedule?season=${season}`, {
      headers: { accept: "application/json" }, cache: "no-store",
    });
    if (!response.ok) continue;
    const data: any = await response.json();
    for (const event of Array.isArray(data?.events) ? data.events : []) {
      const competition = event?.competitions?.[0];
      if (!competition?.status?.type?.completed) continue;
      const competitors: any[] = Array.isArray(competition?.competitors) ? competition.competitors : [];
      if (!competitors.some((c) => String(c?.team?.id) === String(opponentId))) continue;
      const home = competitors.find((c) => c?.homeAway === "home");
      const away = competitors.find((c) => c?.homeAway === "away");
      const homeScore = Number(home?.score?.value ?? home?.score);
      const awayScore = Number(away?.score?.value ?? away?.score);
      if (!home || !away || !Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore + awayScore <= 0) continue;
      const homeAbbreviation = String(home.team?.abbreviation ?? "").toUpperCase();
      const awayAbbreviation = String(away.team?.abbreviation ?? "").toUpperCase();
      meetings.push({
        date: String(event?.date ?? competition?.date ?? ""),
        homeAbbreviation, awayAbbreviation, homeScore, awayScore,
        winner: homeScore > awayScore ? homeAbbreviation : awayAbbreviation,
      });
    }
  }
  meetings.sort((a, b) => b.date.localeCompare(a.date));
  const unique = meetings.filter((m, i) => meetings.findIndex((x) => x.date === m.date) === i).slice(0, 8);
  cache.set(key, { at: Date.now(), data: unique });
  return unique;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const team = url.searchParams.get("team");
  const opponent = url.searchParams.get("opponent");
  if (!team || !opponent) return NextResponse.json({ error: "team und opponent fehlen" }, { status: 400 });
  try {
    // Direkte Duelle ändern sich höchstens einmal pro Spiel: das Vercel-CDN darf
    // die Antwort 30 Minuten ausliefern, ohne die Funktion erneut zu starten.
    return NextResponse.json(
      { meetings: await loadMeetings(team, opponent) },
      { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } },
    );
  } catch (error) {
    console.error("Direkter Vergleich fehlgeschlagen:", error);
    return NextResponse.json({ meetings: [], error: "Direkter Vergleich nicht verfügbar" }, { status: 502 });
  }
}
