/**
 * Spielprotokolle eines Spielers über mehrere Saisons (für das Vs-Feld im Spielerprofil).
 * ESPN liefert pro Saison eine Abfrage; jedes Spiel enthält Gegner, Ergebnis und Statistiken.
 */
import { GAMELOG_API, SEASON, getEvents, getGameMinutes, getGameStat, getStatNames } from "./provider";

export type PlayerGameRow = {
  eventId: string;
  date: string;
  season: number;
  opponent: string;
  opponentAbbreviation: string;
  homeAway: "home" | "away" | "";
  result: "W" | "L" | "";
  score: string;
  minutes: number | null;
  points: number;
  rebounds: number;
  assists: number;
};

export type PlayerGamesScope = "season" | "3" | "all";

export type PlayerGamesResult = {
  playerId: string;
  scope: PlayerGamesScope;
  seasonsLoaded: number[];
  seasonsAvailable: number[];
  games: PlayerGameRow[];
  /** Hinweise, falls einzelne Saisons nicht geladen werden konnten */
  problems?: string[];
};

const problems: string[] = [];

// ESPN blockt "site.web.api.espn.com" von Cloudflare aus (HTTP 403), "site.api.espn.com" nicht.
// Darum zuerst site.api, der andere Server nur als Ausweichweg.
const GAMELOG_HOSTS = [
  "https://site.api.espn.com/apis/common/v3/sports/basketball/nba/athletes",
  GAMELOG_API,
];

async function fetchSeason(playerId: string, season: number): Promise<any | null> {
  for (const host of GAMELOG_HOSTS) {
    try {
      const response = await fetch(`${host}/${playerId}/gamelog?season=${season}&seasontype=2`, {
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; CourtEdge/1.0)" },
      });
      if (response.ok) return await response.json();
      problems.push(`${season} (${new URL(host).hostname}): HTTP ${response.status}`);
    } catch (error) {
      problems.push(`${season} (${new URL(host).hostname}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return null;
}

/** Saisons, für die ESPN ein Spielprotokoll anbietet (neueste zuerst). */
function availableSeasons(data: any): number[] {
  const filters = Array.isArray(data?.filters) ? data.filters : [];
  const seasonFilter = filters.find((f: any) => String(f?.name ?? "").toLowerCase() === "season");
  const values = (Array.isArray(seasonFilter?.options) ? seasonFilter.options : [])
    .map((o: any) => Number(o?.value))
    .filter((n: number) => Number.isFinite(n) && n > 1990 && n <= SEASON);
  const unique = Array.from(new Set<number>(values)).sort((a, b) => b - a);
  return unique.length ? unique : [SEASON];
}

function parseSeason(data: any, season: number): PlayerGameRow[] {
  if (!data) return [];
  const names = getStatNames(data);
  if (!names.length) return [];

  return getEvents(data).flatMap((event: any): PlayerGameRow[] => {
    const points = getGameStat(event, names, ["PTS", "points", "totalPoints"]);
    const rebounds = getGameStat(event, names, ["REB", "rebounds", "totalRebounds"]);
    const assists = getGameStat(event, names, ["AST", "assists", "totalAssists"]);
    if (points === null || rebounds === null || assists === null) return [];

    const atVs = String(event?.atVs ?? event?.homeAway ?? "").toLowerCase();
    const result = String(event?.gameResult ?? "").toUpperCase();
    return [{
      eventId: String(event.eventId ?? event.id ?? ""),
      date: String(event.gameDate ?? event.date ?? ""),
      season,
      opponent: String(event?.opponent?.displayName ?? event?.opponent?.name ?? event?.opponent?.abbreviation ?? "Unbekannt"),
      opponentAbbreviation: String(event?.opponent?.abbreviation ?? "").toUpperCase(),
      homeAway: atVs === "@" || atVs === "away" ? "away" : atVs === "vs" || atVs === "home" ? "home" : "",
      result: result === "W" || result === "L" ? result : "",
      score: String(event?.score ?? ""),
      minutes: getGameMinutes(event, names),
      points,
      rebounds,
      assists,
    }];
  });
}

export async function loadPlayerGames(playerId: string, scope: PlayerGamesScope): Promise<PlayerGamesResult> {
  problems.length = 0;
  const current = await fetchSeason(playerId, SEASON);
  const seasonsAvailable = availableSeasons(current);
  const wanted =
    scope === "season" ? [SEASON] :
    scope === "3" ? seasonsAvailable.slice(0, 3) :
    seasonsAvailable.slice(0, 25);

  const older = wanted.filter((s) => s !== SEASON);
  const olderData = await Promise.all(older.map((s) => fetchSeason(playerId, s)));

  const games = [
    ...parseSeason(current, SEASON),
    ...older.flatMap((s, i) => parseSeason(olderData[i], s)),
  ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  if (current && !games.length) {
    problems.push(`Antwort ohne Spiele (Schlüssel: ${Object.keys(current).slice(0, 12).join(", ")})`);
  }
  return { playerId, scope, seasonsLoaded: [SEASON, ...older].filter((s) => wanted.includes(s)), seasonsAvailable, games, problems: [...problems] };
}
