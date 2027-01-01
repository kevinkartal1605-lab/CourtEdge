import { unstable_cache } from "next/cache";
import type { TeamSeasonStat } from "./types";

import type {
  NbaGame,
  Team,
  GameForecast,
  PlayerSeasonStat,
  PlayerProjection,
  PlayerGameStat,
  TeamPointsProjection,
  DataQuality,
  PlayerAvailability,
  ProjectionAdjustment,
  RestInfo,
  VenueSplit,
  PositionDefense,
  PositionGroup,
  ShotShare,
  WithoutSplit,
} from "./types";
import { POSITION_LABEL, buildPositionDefense, parseBoxGame, positionGroup, type BoxGame } from "./position-defense";
import {
  MISS_FRACTION,
  TEAM_REST_POINTS,
  absenceFreshness,
  computeRest,
  easternDayKey,
  injuryAppliesToGame,
  redistributeAbsences,
  restAdjustments,
  venueFactor,
  type Redistribution,
  type TeamMember,
} from "./context";
import { getMarketLines, playerKey } from "./market-lines";

const API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const STATS_API = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete";
export const GAMELOG_API = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes";

export const SEASON = 2027;
const LAST_GAMES = 15;
const TEAM_GAMES = 25;
const DEFENSE_REFERENCE = 115;

type CacheEntry<T> = {
  expires: number;
  promise: Promise<T>;
};

const memoryCache = new Map<string, CacheEntry<any>>();

function getCached<T>(
  key: string,
  duration: number,
  loader: () => Promise<T>
): Promise<T> {
  const existing = memoryCache.get(key);
  if (existing && existing.expires > Date.now()) return existing.promise;

  const promise = loader().catch((error) => {
    memoryCache.delete(key);
    throw error;
  });

  memoryCache.set(key, {
    expires: Date.now() + duration,
    promise,
  });

  return promise;
}

// ESPN-Antworten landen 10 Minuten im Next.js-Datencache. "no-store" würde die
// Startseite bei jedem Aufruf komplett neu berechnen lassen (alle Kader,
// Spielprotokolle und Prognosen) – das war der größte CPU-Verbraucher.
// Routen mit dynamic = "force-dynamic" (z. B. /api/daily-tips) laden weiterhin frisch.
const ESPN_REVALIDATE_SECONDS = 600;

async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, { next: { revalidate: ESPN_REVALIDATE_SECONDS } });
  if (!response.ok) throw new Error(`ESPN Fehler ${response.status}: ${url}`);
  return response.json();
}

function asArray(value: any): any[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}

function normalize(value: any): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeTeam(value: any): string {
  return String(value ?? "").trim().toUpperCase();
}

function average(values: number[]): number | null {
  const valid = values.filter(Number.isFinite);
  return valid.length
    ? valid.reduce((sum, value) => sum + value, 0) / valid.length
    : null;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * ESPN-Datum (YYYYMMDD) des NBA-Spieltags + offset.
 * Grundlage ist der Spieltag in US-Ostküstenzeit, nicht UTC: Ab 1 Uhr deutscher
 * Zeit ist in UTC schon der nächste Tag, während die Abendspiele in den USA noch
 * laufen. Mit dem UTC-Datum fielen genau diese Spiele aus der Liste.
 */
function getDate(offset: number): string {
  const today = easternDayKey(new Date()) ?? new Date().toISOString().slice(0, 10);
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

function getPlayerTeam(athlete: any, entry: any): string {
  const candidates = [
    athlete?.team?.abbreviation,
    athlete?.teamAbbreviation,
    athlete?.teamShortName,
    entry?.team?.abbreviation,
    entry?.teamAbbreviation,
    entry?.teamShortName,
  ];

  for (const candidate of candidates) {
    const value = normalizeTeam(candidate);
    if (value.length >= 2 && value.length <= 3) return value;
  }
  return "";
}

function findCategory(categories: any[], categoryName: string): any | undefined {
  return categories.find((category) =>
    normalize(category?.name) === normalize(categoryName) ||
    normalize(category?.displayName) === normalize(categoryName)
  );
}

function findStat(
  definitions: any[],
  playerCategories: any[],
  categoryName: string,
  possibleNames: string[]
): number | null {
  const definition = findCategory(definitions, categoryName);
  const playerCategory = findCategory(playerCategories, categoryName);
  if (!definition || !playerCategory) return null;

  const labels = [
    ...asArray(definition.displayNames),
    ...asArray(definition.labels),
    ...asArray(definition.names),
  ].map(normalize);

  const values = asArray(playerCategory.values);

  for (const possibleName of possibleNames) {
    const index = labels.indexOf(normalize(possibleName));
    if (index >= 0 && index < values.length) {
      const value = Number(values[index]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function getAverage(
  definitions: any[],
  categories: any[],
  category: string,
  names: string[],
  fallback: number
): number {
  return findStat(definitions, categories, category, names) ?? fallback;
}

function getOptionalAverage(
  definitions: any[],
  categories: any[],
  category: string,
  names: string[]
): number | undefined {
  return findStat(definitions, categories, category, names) ?? undefined;
}

function getShootingStats(
  definitions: any[],
  categories: any[],
  gamesPlayed: number
) {
  const category = "offensive";
  const divisor = gamesPlayed > 0 ? gamesPlayed : 1;

  const perGame = (names: string[]): number | undefined => {
    const value = getOptionalAverage(definitions, categories, category, names);
    return value === undefined ? undefined : value / divisor;
  };

  return {
    fieldGoalsMadePerGame: perGame(["field goals made", "fgm"]),
    fieldGoalsAttemptedPerGame: perGame(["field goals attempted", "fga"]),
    fieldGoalPercentage: getOptionalAverage(definitions, categories, category, [
      "field goal percentage", "field goal pct", "fg%",
    ]),
    threePointersMadePerGame: perGame([
      "3-point field goals made", "three pointers made", "3pm",
    ]),
    threePointersAttemptedPerGame: perGame([
      "3-point field goals attempted", "three pointers attempted", "3pa",
    ]),
    threePointPercentage: getOptionalAverage(definitions, categories, category, [
      "3-point field goal percentage", "three point percentage", "3p%",
    ]),
    freeThrowsMadePerGame: perGame(["free throws made", "ftm"]),
    freeThrowsAttemptedPerGame: perGame(["free throws attempted", "fta"]),
    freeThrowPercentage: getOptionalAverage(definitions, categories, category, [
      "free throw percentage", "free throw pct", "ft%",
    ]),
  };
}

/* SPIELPLAN */

async function loadUpcomingGames(): Promise<NbaGame[]> {
  // Der aktuelle Spieltag enthält geplante, laufende und bereits beendete Spiele.
  // Für die folgenden sechs Tage werden weiterhin nur geplante Spiele geladen.
  const results = await Promise.all(
    Array.from({ length: 7 }, async (_, index) => {
      const data = await fetchJson(`${API}/scoreboard?dates=${getDate(index)}`);
      return asArray(data.events).map((event: any) => ({ event, dateOffset: index }));
    })
  );

  const games = results.flat().flatMap(({ event, dateOffset }): NbaGame[] => {
    const competition = event?.competitions?.[0];
    const statusType = event?.status?.type ?? competition?.status?.type;
    const state = String(statusType?.state ?? "").toLowerCase();
    const completed = statusType?.completed === true || state === "post";

    let gameStatus: NbaGame["status"];
    if (completed) {
      gameStatus = "completed";
    } else if (state === "in") {
      gameStatus = "live";
    } else if (state === "pre") {
      gameStatus = "scheduled";
    } else {
      return [];
    }

    // LIVE- und BEENDET-Spiele nur für den aktuellen Spieltag behalten.
    if (dateOffset > 0 && gameStatus !== "scheduled") return [];

    const competitors = asArray(competition?.competitors);
    const home = competitors.find((team: any) => team.homeAway === "home");
    const away = competitors.find((team: any) => team.homeAway === "away");

    if (!home?.team || !away?.team) return [];

    const convertTeam = (team: any): Team => ({
      id: String(team.id),
      abbreviation: normalizeTeam(team.abbreviation),
      name: team.displayName,
      city: team.location ?? "",
    });

    return [{
      id: String(event.id),
      date: String(event.date ?? ""),
      homeTeam: convertTeam(home.team),
      awayTeam: convertTeam(away.team),
      source: "live",
      status: gameStatus,
    }];
  });

  return Array.from(new Map(games.map((game) => [game.id, game])).values());
}

export async function getUpcomingGames(): Promise<NbaGame[]> {
  return getCached("upcoming-games", 2 * 60 * 1000, loadUpcomingGames);
}

/* SPIELER-SAISONSTATISTIKEN UND TEAM-KADER */

function collectRosterPlayers(value: any): any[] {
  if (Array.isArray(value)) {
    return value.flatMap(collectRosterPlayers);
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  if (
    value.id &&
    (value.displayName || value.fullName || value.name)
  ) {
    return [value];
  }

  if (Array.isArray(value.items)) {
    return value.items.flatMap(collectRosterPlayers);
  }

  if (Array.isArray(value.athletes)) {
    return value.athletes.flatMap(collectRosterPlayers);
  }

  return [];
}

async function loadTeamRoster(
  team: Team
): Promise<PlayerSeasonStat[]> {
  try {
    const data = await fetchJson(
      `${API}/teams/${team.id}/roster`
    );

    const athletes = collectRosterPlayers(data.athletes);

    const players: PlayerSeasonStat[] = athletes.map(
      (athlete: any) => ({
        id: String(athlete.id),
        playerName: String(
          athlete.displayName ??
          athlete.fullName ??
          athlete.name ??
          "Unbekannter Spieler"
        ),
        teamAbbreviation: normalizeTeam(team.abbreviation),
        position: athlete.position?.abbreviation
          ? String(athlete.position.abbreviation)
          : undefined,
        pointsPerGame: 0,
        reboundsPerGame: 0,
        assistsPerGame: 0,
        minutesPerGame: 0,
        gamesPlayed: 0,
      })
    );

    return Array.from(
      new Map(players.map((player) => [player.id, player])).values()
    );
  } catch (error) {
    console.error(
      `ESPN Kader nicht verfügbar: ${team.abbreviation}`,
      error
    );

    return [];
  }
}

// Die ESPN-Ligastatistik ist ~8 MB groß und passt nicht in den normalen
// fetch-Cache (max. 2 MB). Deshalb nur die ausgewerteten Spielerwerte
// speichern (1 Stunde, Vercel-Datencache) – spart viel Rechenzeit.
const loadSeasonStatEntriesCached = unstable_cache(
  async (): Promise<Array<[string, PlayerSeasonStat]>> => {
    const map = await loadSeasonStatMapUncached();
    if (map.size === 0) throw new Error("Keine Saisonwerte von ESPN");
    return Array.from(map.entries());
  },
  ["league-season-stats-v1"],
  { revalidate: 60 * 60 }
);

async function loadSeasonStatMap(): Promise<Map<string, PlayerSeasonStat>> {
  try {
    return new Map(await loadSeasonStatEntriesCached());
  } catch {
    return loadSeasonStatMapUncached();
  }
}

async function loadSeasonStatMapUncached(): Promise<
  Map<string, PlayerSeasonStat>
> {
  const result = new Map<string, PlayerSeasonStat>();

  try {
    const data = await fetchJson(
      // isqualified=false: auch Spieler unter der ESPN-Mindestzahl an Spielen/Minuten
      // (sonst fehlen z. B. Bankspieler und Rückkehrer nach Verletzung und stehen auf 0,0)
      `${STATS_API}?season=${SEASON}&seasontype=2&limit=1000&isqualified=false`
    );

    const definitions = asArray(data.categories);
    const athletes = asArray(data.athletes);

    for (const entry of athletes) {
      const athlete = entry.athlete ?? entry;
      const categories = asArray(
        entry.categories ?? athlete.categories
      );

      if (!athlete?.id || !athlete.displayName) continue;

      const points = getAverage(
        definitions,
        categories,
        "offensive",
        ["points per game", "avgPoints"],
        0
      );

      const rebounds = getAverage(
        definitions,
        categories,
        "general",
        ["rebounds per game", "avgRebounds"],
        0
      );

      const assists = getAverage(
        definitions,
        categories,
        "offensive",
        ["assists per game", "avgAssists"],
        0
      );

      const minutes = getAverage(
        definitions,
        categories,
        "general",
        ["minutes per game", "avgMinutes"],
        0
      );

      const games = getAverage(
        definitions,
        categories,
        "general",
        ["games played", "gamesPlayed"],
        0
      );

      const player: PlayerSeasonStat = {
        id: String(athlete.id),
        playerName: athlete.displayName,
        teamAbbreviation: getPlayerTeam(athlete, entry),
        pointsPerGame: points,
        reboundsPerGame: rebounds,
        assistsPerGame: assists,
        minutesPerGame: minutes,
        gamesPlayed: games,
        ...getShootingStats(definitions, categories, games),
      };

      result.set(player.id, player);
    }

    console.log("ESPN Saisonstatistiken geladen:", result.size);
  } catch (error) {
    console.warn(
      "ESPN Saisonstatistiken momentan nicht verfügbar:",
      error
    );
  }

  return result;
}

async function loadPlayerSeasonStats(
  games: NbaGame[]
): Promise<PlayerSeasonStat[]> {
  const teams = Array.from(
    new Map(
      games
        .flatMap((game) => [game.homeTeam, game.awayTeam])
        .map((team) => [team.id, team])
    ).values()
  );

  if (teams.length === 0) {
    console.warn("Keine Teams für die Kaderabfrage vorhanden.");
    return [];
  }

  const rosters = await Promise.all(
    teams.map((team) => loadTeamRoster(team))
  );

  const rosterPlayers = rosters.flat();
  const seasonStats = await loadSeasonStatMap();

  const players: PlayerSeasonStat[] = rosterPlayers.map(
    (rosterPlayer) => {
      const stats = seasonStats.get(rosterPlayer.id);

      if (!stats) {
        return rosterPlayer;
      }

      return {
        ...rosterPlayer,
        pointsPerGame: stats.pointsPerGame,
        reboundsPerGame: stats.reboundsPerGame,
        assistsPerGame: stats.assistsPerGame,
        minutesPerGame: stats.minutesPerGame,
        gamesPlayed: stats.gamesPlayed,

        fieldGoalsMadePerGame:
          stats.fieldGoalsMadePerGame,
        fieldGoalsAttemptedPerGame:
          stats.fieldGoalsAttemptedPerGame,
        fieldGoalPercentage:
          stats.fieldGoalPercentage,

        threePointersMadePerGame:
          stats.threePointersMadePerGame,
        threePointersAttemptedPerGame:
          stats.threePointersAttemptedPerGame,
        threePointPercentage:
          stats.threePointPercentage,

        freeThrowsMadePerGame:
          stats.freeThrowsMadePerGame,
        freeThrowsAttemptedPerGame:
          stats.freeThrowsAttemptedPerGame,
        freeThrowPercentage:
          stats.freeThrowPercentage,
      };
    }
  );

  const uniquePlayers = Array.from(
    new Map(players.map((player) => [player.id, player])).values()
  );

  console.log("ESPN Teams mit Kaderabfrage:", teams.length);
  console.log("ESPN Kaderspieler insgesamt:", uniquePlayers.length);
  console.log(
    "Spieler mit Saisonstatistiken:",
    uniquePlayers.filter((player) => player.gamesPlayed > 0).length
  );
  console.log(
    "Spieler ohne Saisonstatistiken:",
    uniquePlayers.filter((player) => player.gamesPlayed <= 0).length
  );

  return uniquePlayers;
}

export async function getPlayerSeasonStats(
  games: NbaGame[] = []
): Promise<PlayerSeasonStat[]> {
  const teamKey = games
    .flatMap((game) => [
      game.homeTeam.id,
      game.awayTeam.id,
    ])
    .sort()
    .join("-");

  return getCached(
    `player-season-stats-${teamKey || "no-teams"}`,
    30 * 60 * 1000,
    () => loadPlayerSeasonStats(games)
  );
}

/* SPIELER-GAMELOG */

async function getPlayerGameLog(playerId: string): Promise<any> {
  return getCached(
    `gamelog-${playerId}`,
    30 * 60 * 1000,
    () => fetchJson(`${GAMELOG_API}/${playerId}/gamelog?season=${SEASON}&seasontype=2`)
  );
}

export function getStatNames(data: any): string[] {
  const candidates = [
    data?.names,
    data?.displayNames,
    data?.labels,
    data?.statistics?.names,
    data?.statistics?.displayNames,
  ];

  for (const candidate of candidates) {
    const names = asArray(candidate).map(String);
    if (names.length > 0) return names;
  }
  return [];
}

export function getEvents(data: any): any[] {
  const directCandidates = [
    data?.events,
    data?.eventGroups,
    data?.statistics?.events,
  ];

  for (const candidate of directCandidates) {
    const events = asArray(candidate).filter(
      (event) => event && typeof event === "object" &&
        (event.stats || event.statistics)
    );
    if (events.length > 0) return events;
  }

  const seasonTypes = asArray(data?.seasonTypes);
  const regularSeason = seasonTypes.find((season: any) =>
    normalize(season?.displayName ?? season?.name).includes("regularseason")
  );

  const selectedSeasons = regularSeason ? [regularSeason] : seasonTypes;
  const nestedEvents: any[] = [];
  // Das Gamelog enthält unter data.events bereits Datum, Gegner und Heim/Auswärts
  // ("atVs") je Spiel. Damit entfällt die Einzelabfrage pro Spiel.
  const metadataById: Record<string, any> =
    data?.events && typeof data.events === "object" && !Array.isArray(data.events)
      ? data.events
      : {};

  for (const season of selectedSeasons) {
    for (const category of asArray(season?.categories)) {
      for (const event of asArray(category?.events)) {
        if (event && typeof event === "object" && (event.stats || event.statistics)) {
          const metadata = metadataById[String(event.eventId ?? event.id ?? "")] ?? {};
          nestedEvents.push({
            ...metadata,
            ...event,
            categoryName: category.displayName ?? category.name ?? "",
          });
        }
      }
    }
  }

  return Array.from(
    new Map(nestedEvents.map((event) => [
      String(event.eventId ?? event.id ?? JSON.stringify(event)),
      event,
    ])).values()
  );
}

function findStatIndex(names: string[], possibleNames: string[]): number {
  const normalizedNames = names.map(normalize);
  for (const name of possibleNames) {
    const index = normalizedNames.indexOf(normalize(name));
    if (index >= 0) return index;
  }
  return -1;
}

export function getGameStat(
  event: any,
  names: string[],
  possibleNames: string[]
): number | null {
  const index = findStatIndex(names, possibleNames);
  const candidates = [event?.stats, event?.statistics, event?.statistics?.stats];

  for (const candidate of candidates) {
    if (Array.isArray(candidate) && index >= 0) {
      const value = Number(candidate[index]);
      if (Number.isFinite(value) && value >= 0) return value;
    }

    if (candidate && typeof candidate === "object") {
      for (const key of Object.keys(candidate)) {
        if (possibleNames.some((name) => normalize(name) === normalize(key))) {
          const value = Number(candidate[key]);
          if (Number.isFinite(value) && value >= 0) return value;
        }
      }
    }
  }
  return null;
}

export function getGameMinutes(event: any, names: string[]): number | null {
  const numeric = getGameStat(event, names, ["MIN", "minutes", "min"]);
  if (numeric !== null) return numeric;

  const index = findStatIndex(names, ["MIN", "minutes", "min"]);
  for (const candidate of [event?.stats, event?.statistics?.stats]) {
    if (!Array.isArray(candidate) || index < 0) continue;
    const match = /^(\d+):(\d{1,2})$/.exec(String(candidate[index] ?? ""));
    if (match) return Number(match[1]) + Number(match[2]) / 60;
  }
  return null;
}

function getGameShootingStats(event: any, names: string[]) {
  const read = (aliases: string[]) => getGameStat(event, names, aliases);

  // Das ESPN-Spielprotokoll liefert Treffer/Versuche als ein Feld „5-14“
  // (z. B. "fieldGoalsMade-fieldGoalsAttempted") statt als zwei Zahlen.
  const readPair = (aliases: string[]): [number | null, number | null] => {
    const index = findStatIndex(names, aliases);
    for (const candidate of [event?.stats, event?.statistics, event?.statistics?.stats]) {
      if (!Array.isArray(candidate) || index < 0) continue;
      const match = /^(\d+)-(\d+)$/.exec(String(candidate[index] ?? "").trim());
      if (match) return [Number(match[1]), Number(match[2])];
    }
    return [null, null];
  };
  const fgPair = readPair(["fieldGoalsMade-fieldGoalsAttempted", "FG"]);
  const threePair = readPair(["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"]);
  const ftPair = readPair(["freeThrowsMade-freeThrowsAttempted", "FT"]);

  const fgMade = read(["FGM", "field goals made", "fieldGoalsMade"]) ?? fgPair[0];
  const fgAttempted = read(["FGA", "field goals attempted", "fieldGoalsAttempted"]) ?? fgPair[1];
  const threeMade = read(["3PM", "3PTM", "three pointers made", "threePointFieldGoalsMade"]) ?? threePair[0];
  const threeAttempted = read(["3PA", "3PTA", "three pointers attempted", "threePointFieldGoalsAttempted"]) ?? threePair[1];
  const ftMade = read(["FTM", "free throws made", "freeThrowsMade"]) ?? ftPair[0];
  const ftAttempted = read(["FTA", "free throws attempted", "freeThrowsAttempted"]) ?? ftPair[1];
  const fgPct = read(["FG%", "field goal percentage", "fieldGoalPct"]);
  const threePct = read(["3P%", "3PT%", "three point percentage", "threePointPct"]);
  const ftPct = read(["FT%", "free throw percentage", "freeThrowPct"]);

  const percentage = (
    made: number | null,
    attempted: number | null,
    supplied: number | null
  ) => {
    if (made !== null && attempted !== null && attempted > 0) {
      return round1((made / attempted) * 100);
    }
    return supplied ?? undefined;
  };

  return {
    fieldGoalsMadePerGame: fgMade ?? undefined,
    fieldGoalsAttemptedPerGame: fgAttempted ?? undefined,
    fieldGoalPercentage: percentage(fgMade, fgAttempted, fgPct),
    threePointersMadePerGame: threeMade ?? undefined,
    threePointersAttemptedPerGame: threeAttempted ?? undefined,
    threePointPercentage: percentage(threeMade, threeAttempted, threePct),
    freeThrowsMadePerGame: ftMade ?? undefined,
    freeThrowsAttemptedPerGame: ftAttempted ?? undefined,
    freeThrowPercentage: percentage(ftMade, ftAttempted, ftPct),
  };
}

function formatGameDate(value: string): string {
  if (!value) return "–";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "–";

  return date.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });
}

/* SPIELMETADATEN */

function parseProbability(value: any): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace("%", "").replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

async function getEventMetadata(eventId: string): Promise<any> {
  if (!eventId) return {};

  return getCached(`event-${eventId}`, 6 * 60 * 60 * 1000, async () => {
    try {
      const data = await fetchJson(`${API}/summary?event=${eventId}`);
      const competition = data?.header?.competitions?.[0];
      const competitors = asArray(competition?.competitors);

      return {
        date: competition?.date ?? "",
        competitors: competitors.map((item: any) => ({
          name: item.team?.displayName ?? "",
          abbreviation: item.team?.abbreviation ?? "",
          homeAway: item.homeAway ?? "",
        })),
        homeProbability: parseProbability(data?.predictor?.homeTeam?.gameProjection),
        awayProbability: parseProbability(data?.predictor?.awayTeam?.gameProjection),
      };
    } catch (error) {
      console.warn("ESPN Spieldetails nicht verfügbar:", eventId, error);
      return {};
    }
  });
}

function getOpponent(event: any): string {
  const opponent = event?.opponent;
  if (typeof opponent === "string") return opponent;

  return opponent?.displayName ??
    opponent?.name ??
    opponent?.abbreviation ??
    event?.opponentName ??
    "Unbekannt";
}

function inferNbaAbbreviation(value: any): string {
  const key = normalize(value);
  const aliases: Record<string, string> = {
    atlanta: "ATL", atlantahawks: "ATL",
    boston: "BOS", bostonceltics: "BOS",
    brooklyn: "BKN", brooklynnets: "BKN",
    newyork: "NYK", newyorkknicks: "NYK", nyknicks: "NYK",
    philadelphia: "PHI", philadelphia76ers: "PHI", sixers: "PHI",
    toronto: "TOR", torontoraptors: "TOR",
    chicago: "CHI", chicagobulls: "CHI",
    cleveland: "CLE", clevelandcavaliers: "CLE",
    detroit: "DET", detroitpistons: "DET",
    indiana: "IND", indianapacers: "IND",
    milwaukee: "MIL", milwaukeebucks: "MIL",
    charlotte: "CHA", charlottehornets: "CHA",
    miami: "MIA", miamiheat: "MIA",
    orlando: "ORL", orlandomagic: "ORL",
    washington: "WAS", washingtonwizards: "WAS",
    denver: "DEN", denvernuggets: "DEN",
    minnesota: "MIN", minnesotatimberwolves: "MIN",
    oklahoma: "OKC", oklahomacity: "OKC", oklahomacitythunder: "OKC",
    portland: "POR", portlandtrailblazers: "POR",
    utah: "UTA", utahjazz: "UTA",
    goldenstate: "GSW", goldenstatewarriors: "GSW",
    laclippers: "LAC", losangelesclippers: "LAC",
    lalakers: "LAL", losangeleslakers: "LAL",
    phoenix: "PHX", phoenixsuns: "PHX",
    sacramento: "SAC", sacramentokings: "SAC",
    dallas: "DAL", dallasmavericks: "DAL",
    houston: "HOU", houstonrockets: "HOU",
    memphis: "MEM", memphisgrizzlies: "MEM",
    neworleans: "NOP", neworleanspelicans: "NOP",
    sanantonio: "SAS", sanantoniospurs: "SAS",
  };
  return aliases[key] ?? "";
}

function getHomeAway(event: any): string {
  return String(event?.homeAway ?? event?.atVs ?? event?.location ?? "").toLowerCase();
}

/* SPIELERPROGNOSEN */

async function createPlayerProjection(
  player: PlayerSeasonStat
): Promise<PlayerProjection | null> {
  try {
    // Ohne Saisonspiele keine belastbare Punkteprognose.
    if (player.gamesPlayed <= 0) return null;

    const data = await getPlayerGameLog(player.id);
    const events = getEvents(data);
    const names = getStatNames(data);

    if (!events.length || !names.length) {
      console.warn("ESPN Gamelog ohne verwertbare Daten:", player.playerName);
      return null;
    }

    const rawGames = events.map((event: any) => {
      const points = getGameStat(event, names, ["PTS", "points", "totalPoints"]);
      const rebounds = getGameStat(event, names, ["REB", "rebounds", "totalRebounds"]);
      const assists = getGameStat(event, names, ["AST", "assists", "totalAssists"]);

      if (points === null || rebounds === null || assists === null) return null;

      return {
        eventId: String(event.eventId ?? event.id ?? ""),
        date: String(event.date ?? event.gameDate ?? event.eventDate ?? ""),
        opponent: getOpponent(event),
        opponentAbbreviation: String(event?.opponent?.abbreviation ?? event?.opponent?.shortName ?? event?.opponentAbbreviation ?? "").toUpperCase(),
        points,
        rebounds,
        assists,
        minutes: getGameMinutes(event, names),
        homeAway: getHomeAway(event),
        ...getGameShootingStats(event, names),
      };
    }).filter((game: any) => game !== null);

    const playerTeam = normalizeTeam(player.teamAbbreviation);

    const gamesWithMetadata = await Promise.all(
      rawGames.map(async (game: any) => {
        const needsMetadata = !game.date ||
          game.opponent === "Unbekannt" ||
          !game.opponentAbbreviation ||
          !game.homeAway;

        if (!needsMetadata || !game.eventId) return game;

        const metadata = await getEventMetadata(game.eventId);
        const competitors = asArray(metadata.competitors);

        const playerSide = competitors.find(
          (team: any) => normalizeTeam(team.abbreviation) === playerTeam
        );

        const opponent = competitors.find(
          (team: any) => normalizeTeam(team.abbreviation) !== playerTeam
        );

        return {
          ...game,
          date: game.date || metadata.date || "",
          opponent: opponent?.name || game.opponent || "Unbekannt",
          opponentAbbreviation:
            game.opponentAbbreviation ||
            opponent?.abbreviation ||
            inferNbaAbbreviation(opponent?.name || game.opponent),
          homeAway: game.homeAway || playerSide?.homeAway || "",
        };
      })
    );

    gamesWithMetadata.sort((a: any, b: any) => b.date.localeCompare(a.date));

    const lastGames = gamesWithMetadata.slice(0, LAST_GAMES);
    if (!lastGames.length) return null;

    const last5Games = lastGames.slice(0, 5);
    const last10Games = lastGames.slice(0, 10);

    const last5Average = average(last5Games.map((game: any) => game.points));
    const last10Average = average(last10Games.map((game: any) => game.points));
    const last15Average = average(lastGames.map((game: any) => game.points));
    const reboundsLast15Average = average(lastGames.map((game: any) => game.rebounds));
    const assistsLast15Average = average(lastGames.map((game: any) => game.assists));

    if (
      last5Average === null ||
      last10Average === null ||
      last15Average === null ||
      reboundsLast15Average === null ||
      assistsLast15Average === null
    ) return null;

    const recentGames: PlayerGameStat[] = lastGames.map((game: any) => ({
      date: formatGameDate(game.date),
      opponent: game.opponent,
      opponentAbbreviation:
        game.opponentAbbreviation || inferNbaAbbreviation(game.opponent) || undefined,
      homeAway:
        ["home", "vs", "v"].includes(String(game.homeAway).toLowerCase())
          ? "home"
          : ["away", "@"].includes(String(game.homeAway).toLowerCase())
            ? "away"
            : undefined,
      points: game.points,
      rebounds: game.rebounds,
      assists: game.assists,
      minutes: typeof game.minutes === "number" && Number.isFinite(game.minutes) ? Math.round(game.minutes) : undefined,
      fieldGoalsMadePerGame: game.fieldGoalsMadePerGame,
      fieldGoalsAttemptedPerGame: game.fieldGoalsAttemptedPerGame,
      fieldGoalPercentage: game.fieldGoalPercentage,
      threePointersMadePerGame: game.threePointersMadePerGame,
      threePointersAttemptedPerGame: game.threePointersAttemptedPerGame,
      threePointPercentage: game.threePointPercentage,
      freeThrowsMadePerGame: game.freeThrowsMadePerGame,
      freeThrowsAttemptedPerGame: game.freeThrowsAttemptedPerGame,
      freeThrowPercentage: game.freeThrowPercentage,
    }));

    const homeValues = lastGames
      .filter((game: any) => ["home", "vs", "v"].includes(game.homeAway))
      .map((game: any) => game.points);

    const awayValues = lastGames
      .filter((game: any) => ["away", "@"].includes(game.homeAway))
      .map((game: any) => game.points);

    const homeAverage = average(homeValues);
    const awayAverage = average(awayValues);

    const recentMinutes = last5Games
      .map((game: any) => game.minutes)
      .filter((value: any): value is number =>
        typeof value === "number" && Number.isFinite(value) && value > 0
      );

    const minutesAverage = average(recentMinutes);

    // Gewichte aus dem Saison-Test (Jan. 2027, ~4.400 Spieler-Spiele): Der Saisonschnitt
    // sagt mehr voraus als die letzten 5 Spiele – zu viel Form machte die Prognose unruhig.
    const expectedMinutes =
      minutesAverage !== null && recentMinutes.length >= 3
        ? player.minutesPerGame * 0.7 + minutesAverage * 0.3
        : player.minutesPerGame;

    const sampleFactor = clamp(lastGames.length / 15, 0, 1);

    const recentForm = (last5Average + last10Average + last15Average) / 3;

    const recentWeight = 0.15 + sampleFactor * 0.15;
    const seasonWeight = 1 - recentWeight;

    const minutesFactor =
      player.minutesPerGame > 0 && expectedMinutes > 0
        ? clamp(expectedMinutes / player.minutesPerGame, 0.85, 1.15)
        : 1;

    const projectedPoints =
      (player.pointsPerGame * seasonWeight + recentForm * recentWeight) *
      minutesFactor;

    // Rebounds und Assists nach derselben Logik wie Punkte (vorher nur
    // der reine 15-Spiele-Schnitt ohne Form, Minuten oder Spielkontext).
    const statForm = (key: "rebounds" | "assists"): number => {
      const l5 = average(last5Games.map((game: any) => game[key])) ?? 0;
      const l10 = average(last10Games.map((game: any) => game[key])) ?? l5;
      const l15 = average(lastGames.map((game: any) => game[key])) ?? l10;
      return (l5 + l10 + l15) / 3;
    };
    const projectedRebounds =
      (player.reboundsPerGame * seasonWeight + statForm("rebounds") * recentWeight) *
      minutesFactor;
    const projectedAssists =
      (player.assistsPerGame * seasonWeight + statForm("assists") * recentWeight) *
      minutesFactor;

    // Heim/Auswärts über die ganze Saison statt nur die letzten 15 Spiele.
    const venueOf = (value: any): "home" | "away" | undefined => {
      const text = String(value ?? "").toLowerCase();
      if (["home", "vs", "v"].includes(text)) return "home";
      if (["away", "@"].includes(text)) return "away";
      return undefined;
    };
    const splitFor = (venue: "home" | "away"): VenueSplit | null => {
      const list = gamesWithMetadata.filter((game: any) => venueOf(game.homeAway) === venue);
      if (!list.length) return null;
      return {
        games: list.length,
        points: round1(average(list.map((game: any) => game.points)) ?? 0),
        rebounds: round1(average(list.map((game: any) => game.rebounds)) ?? 0),
        assists: round1(average(list.map((game: any) => game.assists)) ?? 0),
      };
    };

    const difference = last5Average - last15Average;

    const trend: "up" | "down" | "stable" =
      difference >= 2 ? "up" : difference <= -2 ? "down" : "stable";

    const dataQuality: DataQuality =
      lastGames.length >= 12 ? "high" :
      lastGames.length >= 7 ? "medium" : "low";

    const uncertaintyRange = 2;

    // Typische Schwankung der Punkte (Standardabweichung über die Saison),
    // bei wenigen Spielen zu einem Erfahrungswert hin gezogen:
    // ca. 2 + 20 % des Schnitts (25 Pkt. -> ±7, 10 Pkt. -> ±4).
    const seasonValues = gamesWithMetadata.map((game: any) => Number(game.points)).filter(Number.isFinite);
    const seasonMean = average(seasonValues) ?? projectedPoints;
    const variance = seasonValues.length > 1
      ? seasonValues.reduce((sum: number, value: number) => sum + (value - seasonMean) ** 2, 0) / (seasonValues.length - 1)
      : 0;
    const priorSpread = 2 + 0.2 * Math.max(seasonMean, projectedPoints);
    const pointsSpread = Math.sqrt(
      (seasonValues.length * variance + 8 * priorSpread ** 2) / (seasonValues.length + 8)
    );

    return {
      id: player.id,
      playerName: player.playerName,
      teamAbbreviation: player.teamAbbreviation,
      pointsLine: round1(Math.max(0, projectedPoints)),
      seasonAverage: player.pointsPerGame,
      last5Average: round1(last5Average),
      last10Average: round1(last10Average),
      last15Average: round1(last15Average),
      reboundsSeasonAverage: player.reboundsPerGame,
      reboundsLast15Average: round1(reboundsLast15Average),
      assistsSeasonAverage: player.assistsPerGame,
      assistsLast15Average: round1(assistsLast15Average),
      fieldGoalsMadePerGame: player.fieldGoalsMadePerGame,
      fieldGoalsAttemptedPerGame: player.fieldGoalsAttemptedPerGame,
      fieldGoalPercentage: player.fieldGoalPercentage,
      threePointersMadePerGame: player.threePointersMadePerGame,
      threePointersAttemptedPerGame: player.threePointersAttemptedPerGame,
      threePointPercentage: player.threePointPercentage,
      freeThrowsMadePerGame: player.freeThrowsMadePerGame,
      freeThrowsAttemptedPerGame: player.freeThrowsAttemptedPerGame,
      freeThrowPercentage: player.freeThrowPercentage,
      last15Games: lastGames.length,
      recentGames,
      seasonPoints: gamesWithMetadata.map((game: any) => game.points),
      homeAverage,
      awayAverage,
      trend,
      minutesPerGame: player.minutesPerGame,
      expectedMinutes: round1(expectedMinutes),
      gamesPlayed: player.gamesPlayed,
      opponentPointsAllowedAverage: undefined,
      opponentDefenseFactor: undefined,
      uncertaintyRange,
      dataQuality,
      reboundsLine: round1(Math.max(0, projectedRebounds)),
      assistsLine: round1(Math.max(0, projectedAssists)),
      venueSplits: { home: splitFor("home"), away: splitFor("away") },
      lastPlayedDate: gamesWithMetadata[0]?.date || undefined,
      position: player.position,
      pointsSpread: round1(pointsSpread),
      playedGames: gamesWithMetadata
        // gleiche Reihenfolge wie seasonPoints/recentGames (neueste zuerst)
        .map((game: any) => ({ d: easternDayKey(game.date) ?? "", o: normalizeTeam(game.opponentAbbreviation ?? ""), m: typeof game.minutes === "number" && Number.isFinite(game.minutes) ? game.minutes : undefined })),
    };
  } catch (error) {
    console.error(`Spieler-Gamelog nicht verfügbar: ${player.playerName}`, error);
    return null;
  }
}

/* TEAM-PUNKTE-ANALYSE */

type TeamGameResult = {
  date: string;
  pointsScored: number;
  pointsAllowed: number;
  homeAway: "home" | "away";
  opponentId: string;
  opponentName: string;
  opponentAbbreviation: string;
};

type TeamScheduleAnalysis = {
  teamId: string;
  teamAbbreviation: string;
  games: TeamGameResult[];
  /** Alle beendeten Spiele der Saison (ISO), neueste zuerst */
  completedDates: string[];
  pointsScoredAverage: number;
  pointsAllowedAverage: number;
  homeAverage: number | null;
  awayAverage: number | null;
};

function getTeamScheduleRaw(team: Team): Promise<any> {
  return getCached(`team-schedule-raw-${team.id}`, 30 * 60 * 1000, () =>
    fetchJson(`${API}/teams/${team.id}/schedule?season=${SEASON}`)
  );
}

/** Alle Spieltermine eines Teams (gespielt und geplant) für die Ruhetage. */
async function getTeamGameDates(team: Team): Promise<string[]> {
  try {
    const data = await getTeamScheduleRaw(team);
    return asArray(data.events).flatMap((event: any) => {
      const status = event?.competitions?.[0]?.status?.type ?? event?.status?.type;
      const name = String(status?.name ?? "").toUpperCase();
      if (name.includes("POSTPONED") || name.includes("CANCELED") || name.includes("CANCELLED")) return [];
      const date = String(event?.date ?? event?.competitions?.[0]?.date ?? "");
      return date ? [date] : [];
    });
  } catch (error) {
    console.warn(`ESPN Spielplan für Ruhetage nicht verfügbar: ${team.abbreviation}`, error);
    return [];
  }
}

async function loadTeamScheduleAnalysis(
  team: Team
): Promise<TeamScheduleAnalysis | null> {
  try {
    const data = await getTeamScheduleRaw(team);

    const events = asArray(data.events);

    const completedGames: TeamGameResult[] = events.flatMap((event: any) => {
      const competition = event?.competitions?.[0];
      const competitors = asArray(competition?.competitors);

      if (
        competition?.status?.type?.completed === false ||
        event?.status?.type?.completed === false
      ) return [];

      const own = competitors.find(
        (item: any) => String(item.team?.id) === String(team.id)
      );

      const opponent = competitors.find(
        (item: any) => String(item.team?.id) !== String(team.id)
      );

      if (!own || !opponent) return [];

      const pointsScored = Number(own.score?.value ?? own.score);
      const pointsAllowed = Number(opponent.score?.value ?? opponent.score);

      if (
        !Number.isFinite(pointsScored) ||
        !Number.isFinite(pointsAllowed) ||
        pointsScored <= 0 ||
        pointsAllowed <= 0
      ) return [];

      return [{
        date: String(event.date ?? competition.date ?? ""),
        pointsScored,
        pointsAllowed,
        homeAway: own.homeAway === "home" ? "home" as const : "away" as const,
        opponentId: String(opponent.team?.id ?? ""),
        opponentName: String(opponent.team?.displayName ?? opponent.team?.name ?? opponent.team?.abbreviation ?? "Unbekannt"),
        opponentAbbreviation: String(opponent.team?.abbreviation ?? ""),
      }];
    });

    completedGames.sort((a, b) => b.date.localeCompare(a.date));

    // Teams: 25 Spiele (Saison-Test: etwas genauer als 15)
    const recentGames = completedGames.slice(0, TEAM_GAMES);
    if (!recentGames.length) return null;

    const pointsScoredAverage = average(
      recentGames.map((game) => game.pointsScored)
    );

    const pointsAllowedAverage = average(
      recentGames.map((game) => game.pointsAllowed)
    );

    if (pointsScoredAverage === null || pointsAllowedAverage === null) {
      return null;
    }

    return {
      teamId: team.id,
      teamAbbreviation: team.abbreviation,
      games: recentGames,
      completedDates: completedGames.map((game) => game.date),
      pointsScoredAverage,
      pointsAllowedAverage,
      homeAverage: average(
        recentGames
          .filter((game) => game.homeAway === "home")
          .map((game) => game.pointsScored)
      ),
      awayAverage: average(
        recentGames
          .filter((game) => game.homeAway === "away")
          .map((game) => game.pointsScored)
      ),
    };
  } catch (error) {
    console.error(`ESPN Team-Spielplan fehlgeschlagen: ${team.abbreviation}`, error);
    return null;
  }
}

async function getTeamScheduleAnalysis(
  team: Team
): Promise<TeamScheduleAnalysis | null> {
  return getCached(
    `team-schedule-${team.id}`,
    30 * 60 * 1000,
    () => loadTeamScheduleAnalysis(team)
  );
}

/**
 * Punkte je Viertel aus dem ESPN-Spielplan (Scoreboard, ein Abruf pro Tag) für die letzten
 * QUARTER_DAYS Tage. Schlüssel: Team-ID + Spieltag (US-Ostküste), Wert: Viertel beider Teams.
 */
const QUARTER_DAYS = 40;
async function getQuarterScores(): Promise<Map<string, { own: number[]; opp: number[]; ot: boolean }>> {
  return getCached("quarter-scores", 60 * 60 * 1000, async () => {
    const out = new Map<string, { own: number[]; opp: number[]; ot: boolean }>();
    const days = Array.from({ length: QUARTER_DAYS }, (_, i) => {
      const d = new Date(Date.now() - (i + 1) * 86400e3);
      return easternDayKey(d.toISOString()) ?? d.toISOString().slice(0, 10);
    });
    await mapWithLimit([...new Set(days)], 6, async (day: string) => {
      try {
        const data = await fetchJson(`${API}/scoreboard?dates=${day.replace(/-/g, "")}`);
        for (const event of asArray(data?.events)) {
          const comp = event?.competitions?.[0];
          if (!comp?.status?.type?.completed) continue;
          const sides = asArray(comp.competitors).map((c: any) => ({
            id: String(c?.team?.id ?? ""),
            q: asArray(c?.linescores).map((l: any) => Number(l?.value ?? l?.displayValue)),
          }));
          if (sides.length !== 2 || sides.some((x: { q: number[] }) => x.q.length < 4 || x.q.slice(0, 4).some((v) => !Number.isFinite(v)))) continue;
          const key = easternDayKey(String(event.date ?? comp.date ?? "")) ?? day;
          for (const [a, b] of [[sides[0], sides[1]], [sides[1], sides[0]]]) {
            out.set(`${a.id}|${key}`, { own: a.q.slice(0, 4), opp: b.q.slice(0, 4), ot: a.q.length > 4 });
          }
        }
      } catch (error) {
        console.warn("ESPN Viertel nicht verfügbar:", day, error);
      }
    });
    console.log("Spiele mit Vierteln:", out.size / 2);
    return out;
  });
}

export async function getTeamSeasonStats(): Promise<TeamSeasonStat[]> {
  return getCached("all-team-season-stats", 30 * 60 * 1000, async () => {
    const quarters = await getQuarterScores().catch(() => new Map<string, { own: number[]; opp: number[]; ot: boolean }>());
    const data = await fetchJson(`${API}/teams?limit=100`);
    const rawTeams = asArray(data?.sports?.[0]?.leagues?.[0]?.teams);
    const teams: Team[] = rawTeams.flatMap((entry: any) => {
      const item = entry?.team;
      if (!item?.id || !item?.abbreviation) return [];
      return [{
        id: String(item.id),
        abbreviation: String(item.abbreviation),
        name: String(item.displayName ?? item.name ?? item.abbreviation),
        city: String(item.location ?? ""),
      }];
    });

    const loaded = await mapWithLimit(teams, 6, async (team: Team) => {
      const analysis = await getTeamScheduleAnalysis(team);
      if (!analysis) return null;
      return {
        team,
        games: analysis.games.map((game) => ({
          date: game.date,
          opponentId: game.opponentId,
          opponentName: game.opponentName,
          opponentAbbreviation: game.opponentAbbreviation,
          pointsScored: game.pointsScored,
          pointsAllowed: game.pointsAllowed,
          homeAway: game.homeAway,
          result: game.pointsScored > game.pointsAllowed ? "W" as const : "L" as const,
          ...(() => {
            const q = quarters.get(`${team.id}|${easternDayKey(game.date) ?? ""}`);
            return q ? { quarters: q.own, oppQuarters: q.opp, ...(q.ot ? { overtime: true } : {}) } : {};
          })(),
        })),
        pointsScoredAverage: analysis.pointsScoredAverage,
        pointsAllowedAverage: analysis.pointsAllowedAverage,
        homeAverage: analysis.homeAverage,
        awayAverage: analysis.awayAverage,
      };
    });
    return loaded.filter((item): item is NonNullable<typeof item> => item !== null);
  });
}

async function createTeamPointsProjection(
  team: Team,
  opponent: Team,
  isHome: boolean
): Promise<TeamPointsProjection | null> {
  const [teamAnalysis, opponentAnalysis] = await Promise.all([
    getTeamScheduleAnalysis(team),
    getTeamScheduleAnalysis(opponent),
  ]);

  if (!teamAnalysis || !opponentAnalysis) return null;

  const ownSplitGames = teamAnalysis.games.filter(
    (game) => game.homeAway === (isHome ? "home" : "away")
  );

  const opponentSplitGames = opponentAnalysis.games.filter(
    (game) => game.homeAway === (isHome ? "away" : "home")
  );

  const ownSplitAverage = average(
    ownSplitGames.map((game) => game.pointsScored)
  );

  const opponentSplitAllowed = average(
    opponentSplitGames.map((game) => game.pointsAllowed)
  );

  const ownSplitWeight = clamp(ownSplitGames.length / 8, 0, 0.65);
  const opponentSplitWeight = clamp(opponentSplitGames.length / 8, 0, 0.65);

  const ownExpected =
    teamAnalysis.pointsScoredAverage * (1 - ownSplitWeight) +
    (ownSplitAverage ?? teamAnalysis.pointsScoredAverage) * ownSplitWeight;

  const opponentExpectedAllowed =
    opponentAnalysis.pointsAllowedAverage * (1 - opponentSplitWeight) +
    (opponentSplitAllowed ?? opponentAnalysis.pointsAllowedAverage) *
      opponentSplitWeight;

  const recentAverage =
    average(teamAnalysis.games.slice(0, 5).map((game) => game.pointsScored)) ??
    ownExpected;

  const opponentRecentAllowed =
    average(
      opponentAnalysis.games.slice(0, 5).map((game) => game.pointsAllowed)
    ) ?? opponentExpectedAllowed;

  // Saison-Test: 25 Spiele und etwas mehr Gewicht auf die letzten 5 (20 %) waren am genauesten
  const projectedPoints =
    ownExpected * 0.3 +
    opponentExpectedAllowed * 0.3 +
    recentAverage * 0.2 +
    opponentRecentAllowed * 0.2;

  const difference = recentAverage - teamAnalysis.pointsScoredAverage;

  const trend: "up" | "down" | "stable" =
    difference >= 3 ? "up" : difference <= -3 ? "down" : "stable";

  return {
    teamId: team.id,
    teamAbbreviation: team.abbreviation,
    opponentAbbreviation: opponent.abbreviation,
    projectedPoints: round1(projectedPoints),
    pointsScoredAverage: teamAnalysis.pointsScoredAverage,
    pointsAllowedAverage: teamAnalysis.pointsAllowedAverage,
    recentGames: teamAnalysis.games.length,
    recentPoints: teamAnalysis.games.map((game) => game.pointsScored),
    homeAverage: teamAnalysis.homeAverage,
    awayAverage: teamAnalysis.awayAverage,
    trend,
  };
}

async function createGameTeamPointsProjections(
  game: NbaGame
): Promise<TeamPointsProjection[]> {
  const [homeProjection, awayProjection] = await Promise.all([
    createTeamPointsProjection(game.homeTeam, game.awayTeam, true),
    createTeamPointsProjection(game.awayTeam, game.homeTeam, false),
  ]);

  return [homeProjection, awayProjection].filter(
    (item): item is TeamPointsProjection => item !== null
  );
}

/* PARALLELE VERARBEITUNG */

async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  callback: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await callback(items[index]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      () => worker()
    )
  );

  return results;
}

/* DEFENSE VS. POSITION */

/** Saisonwerte aller Spieler der Liga (für Gegenspieler aus fremden Teams). */
function getLeagueSeasonMap(): Promise<Map<string, PlayerSeasonStat>> {
  return getCached("league-season-map", 30 * 60 * 1000, loadSeasonStatMap);
}

/**
 * Boxscore eines beendeten Spiels. Ändert sich nicht mehr – deshalb lange
 * zwischenspeichern (Next-Datencache 7 Tage, Speicher 12 Stunden).
 */
// Rechenzeit sparen: Der ESPN-Boxscore ist ~400 KB groß. Er wird nur EINMAL pro
// Spiel geladen und ausgewertet; gespeichert wird nur die kleine Auswertung –
// dauerhaft im Vercel-Datencache, auch über Kaltstarts und neue Versionen hinweg.
const loadBoxGameCached = unstable_cache(
  async (eventId: string): Promise<BoxGame | null> => {
    const response = await fetch(`${API}/summary?event=${eventId}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseBoxGame(eventId, await response.json());
  },
  ["espn-box-game-v1"],
  { revalidate: 30 * 24 * 60 * 60 }
);

function getBoxGame(eventId: string): Promise<BoxGame | null> {
  return getCached(`box-${eventId}`, 12 * 60 * 60 * 1000, async () => {
    try {
      return await loadBoxGameCached(eventId);
    } catch (error) {
      console.warn("ESPN Boxscore nicht verfügbar:", eventId, error);
      return null;
    }
  });
}

const POSITION_DEFENSE_GAMES = 10;

async function loadPositionDefense(team: Team): Promise<PositionDefense[]> {
  try {
    const [schedule, seasonMap] = await Promise.all([getTeamScheduleRaw(team), getLeagueSeasonMap()]);
    const completed = asArray(schedule.events)
      .filter((event: any) => (event?.competitions?.[0]?.status?.type ?? event?.status?.type)?.completed === true)
      .map((event: any) => ({ id: String(event?.id ?? ""), date: String(event?.date ?? "") }))
      .filter((event) => event.id)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, POSITION_DEFENSE_GAMES);
    const boxes = (await mapWithLimit(completed, 4, (event) => getBoxGame(event.id)))
      .filter((box): box is BoxGame => box !== null);
    return buildPositionDefense(String(team.id), team.abbreviation.toUpperCase(), boxes, seasonMap);
  } catch (error) {
    console.warn(`Defense vs. Position nicht verfügbar: ${team.abbreviation}`, error);
    return [];
  }
}

// Fertige Defense-vs.-Position-Werte je Team 6 Stunden im Vercel-Datencache halten
const loadPositionDefenseCached = unstable_cache(
  async (team: Team) => {
    const result = await loadPositionDefense(team);
    // Fehlschläge nicht 6 Stunden lang speichern
    if (!result.some((item) => item.sample > 0)) throw new Error(`Keine Defense-Daten für ${team.abbreviation}`);
    return result;
  },
  ["position-defense-v1"],
  { revalidate: 6 * 60 * 60 }
);

function getPositionDefense(team: Team): Promise<PositionDefense[]> {
  return getCached(`position-defense-${team.id}`, 3 * 60 * 60 * 1000, () => loadPositionDefenseCached(team).catch(() => [] as PositionDefense[]));
}

/** Wurfanteil jedes Spielers im Team aus den letzten 10 Spielen. */
function computeShotShares(projections: PlayerProjection[]): Map<string, ShotShare> {
  const attemptsOf = (projection: PlayerProjection) => {
    const values = projection.recentGames
      .slice(0, 10)
      .map((game) => game.fieldGoalsAttemptedPerGame)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    // Spiele ohne Einsatz fehlen im Spielprotokoll; der Schnitt gilt pro Einsatz.
    return values.length >= 3 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const rows = projections
    .map((projection) => ({ projection, attempts: attemptsOf(projection) }))
    .filter((row): row is { projection: PlayerProjection; attempts: number } => row.attempts !== null)
    .sort((a, b) => b.attempts - a.attempts);
  const total = rows.reduce((sum, row) => sum + row.attempts, 0);
  const result = new Map<string, ShotShare>();
  if (total <= 0) return result;
  const leaders = rows.slice(0, 4).map((row) => ({ name: row.projection.playerName, attempts: round1(row.attempts) }));
  rows.forEach((row, index) => {
    result.set(row.projection.id, {
      attempts: round1(row.attempts),
      share: Math.round((row.attempts / total) * 1000) / 1000,
      rank: index + 1,
      teamSize: rows.length,
      leaders,
    });
  });
  return result;
}

/* SPIELBEZOGENE SPIELERANPASSUNG */

type GameContext = {
  ownRest?: RestInfo;
  opponentRest?: RestInfo;
  /** Zusätzliche Produktion durch fehlende Mitspieler */
  gain?: Redistribution;
  /** Wie der Gegner zuletzt gegen die Position dieses Spielers verteidigt hat */
  positionDefense?: PositionDefense;
};

const normalizePlayerName = (value: string) =>
  normalize(value).replace(/jr|sr|ii|iii|iv/g, "");

function findInjuryRecord(
  playerId: string,
  playerName: string,
  injuries: InjuryRecord[]
): InjuryRecord | undefined {
  return injuries.find(
    (item) =>
      String(item.playerId) === String(playerId) ||
      normalizePlayerName(item.playerName) === normalizePlayerName(playerName)
  );
}

function formatPointsChange(value: number): string {
  const rounded = round1(value);
  return `${rounded > 0 ? "+" : ""}${rounded.toLocaleString("de-DE")}`;
}

/** Abschlag, falls er trotz Status spielt */
const PLAYING_PENALTY: Record<string, number> = { DOUBTFUL: 0.08, QUESTIONABLE: 0.03, GTD: 0.03, PROBABLE: 0, AVAILABLE: 0, OUT: 0 };

function adjustPlayerForGame(
  projection: PlayerProjection,
  game: NbaGame,
  baseTeamPoints: TeamPointsProjection[],
  injuries: InjuryRecord[],
  context: GameContext
): PlayerProjection {
  const teamAbbr = normalizeTeam(projection.teamAbbreviation);
  const isHome = teamAbbr === normalizeTeam(game.homeTeam.abbreviation);
  const venue: "home" | "away" = isHome ? "home" : "away";

  // Wichtig: die Team-Prognose OHNE Ruhetage/Ausfälle verwenden, sonst würden
  // diese Effekte über den Team-Faktor ein zweites Mal eingerechnet.
  const ownTeamProjection = baseTeamPoints.find(
    (item) => normalizeTeam(item.teamAbbreviation) === teamAbbr
  );
  const opponentTeamProjection = baseTeamPoints.find(
    (item) => normalizeTeam(item.teamAbbreviation) !== teamAbbr
  );

  const adjustments: ProjectionAdjustment[] = [];
  const factor = { points: 1, rebounds: 1, assists: 1 };
  const applyAll = (value: number) => {
    factor.points *= value;
    factor.rebounds *= value;
    factor.assists *= value;
  };

  // 1. Eigener Verletzungsstatus
  // Prognose gilt für den Fall, dass er spielt: Spielt er nicht, wird eine Spielerwette
  // meist erstattet. Früher wurde z. B. „fraglich“ pauschal mit −25 % gerechnet – das
  // erzeugte falsche Unter-Tipps. Jetzt nur ein kleiner Abschlag (angeschlagen,
  // evtl. weniger Minuten); das Ausfallrisiko steht als Warnung beim Tipp.
  const injuryRecord = findInjuryRecord(projection.id, projection.playerName, injuries);
  const ownMiss = injuryRecord?.status === "OUT" ? 1 : 0;
  const ownPenalty = injuryRecord ? PLAYING_PENALTY[injuryRecord.status] : 0;
  if (ownMiss > 0 || ownPenalty > 0) {
    const cut = ownMiss > 0 ? 1 : ownPenalty;
    applyAll(1 - cut);
    adjustments.push({
      kind: "injury",
      label: ownMiss > 0 ? "Fällt aus (OUT)" : `Angeschlagen: ${injuryRecord!.status}`,
      percent: -cut * 100,
    });
  }

  // 2. Team-Offensive im Matchup (Basis-Prognose ohne Kontext)
  if (ownTeamProjection && ownTeamProjection.pointsScoredAverage > 0) {
    const teamFactor =
      ownTeamProjection.projectedPoints / ownTeamProjection.pointsScoredAverage;
    const value = clamp(1 + (teamFactor - 1) * 0.65, 0.9, 1.1);
    factor.points *= value;
    if (Math.abs(value - 1) >= 0.005) {
      adjustments.push({ kind: "team", label: "Team-Offensive im Matchup", percent: (value - 1) * 100 });
    }
  }

  // 3. Heim/Auswärts (Saison-Split je Statistik, bei wenigen Spielen gedämpft)
  const split = projection.venueSplits?.[venue];
  const other = projection.venueSplits?.[isHome ? "away" : "home"];
  const overallOf = (stat: "points" | "rebounds" | "assists") => {
    const games = (split?.games ?? 0) + (other?.games ?? 0);
    if (!games) return 0;
    return ((split?.[stat] ?? 0) * (split?.games ?? 0) + (other?.[stat] ?? 0) * (other?.games ?? 0)) / games;
  };
  const venuePoints = venueFactor(split, overallOf("points"), "points");
  factor.points *= venuePoints;
  factor.rebounds *= venueFactor(split, overallOf("rebounds"), "rebounds");
  factor.assists *= venueFactor(split, overallOf("assists"), "assists");
  if (Math.abs(venuePoints - 1) >= 0.005) {
    adjustments.push({
      kind: "venue",
      label: `${isHome ? "Heimspiel" : "Auswärtsspiel"} (${split?.points.toLocaleString("de-DE")} Pkt. in ${split?.games} Spielen)`,
      percent: (venuePoints - 1) * 100,
    });
  }

  // 4. Gegner-Defense (nur Punkte)
  // Bevorzugt „Defense vs. Position“ (wie haben Spieler dieser Position zuletzt
  // gegen den Gegner gepunktet, gemessen an ihrem eigenen Schnitt). Die
  // Team-Gegenpunkte sind nur der Ersatz, wenn dafür zu wenig Daten da sind.
  let opponentPointsAllowedAverage: number | undefined;
  let opponentDefenseFactor: number | undefined;
  const positionDefense = context.positionDefense;
  if (opponentTeamProjection && opponentTeamProjection.pointsAllowedAverage > 0) {
    opponentPointsAllowedAverage = opponentTeamProjection.pointsAllowedAverage;
  }
  if (positionDefense && positionDefense.sample >= 8) {
    opponentDefenseFactor = positionDefense.factor;
    factor.points *= opponentDefenseFactor;
    if (Math.abs(opponentDefenseFactor - 1) >= 0.005) {
      const delta = positionDefense.averageDelta;
      adjustments.push({
        kind: "defense",
        label: `${POSITION_LABEL[positionDefense.group]} gegen ${positionDefense.defenseTeam}: ${delta >= 0 ? "+" : ""}${delta.toLocaleString("de-DE")} Pkt. zum eigenen Schnitt (${positionDefense.sample} Gegenspieler)`,
        percent: (opponentDefenseFactor - 1) * 100,
      });
    }
  } else if (opponentTeamProjection && opponentTeamProjection.pointsAllowedAverage > 0) {
    opponentDefenseFactor = clamp(
      1 + (opponentTeamProjection.pointsAllowedAverage - DEFENSE_REFERENCE) / 500,
      0.94,
      1.06
    );
    factor.points *= opponentDefenseFactor;
    if (Math.abs(opponentDefenseFactor - 1) >= 0.005) {
      adjustments.push({
        kind: "defense",
        label: opponentDefenseFactor > 1 ? "Schwache Gegner-Defense" : "Starke Gegner-Defense",
        percent: (opponentDefenseFactor - 1) * 100,
      });
    }
  }

  // 5. Ruhetage / Back-to-Back (eigenes Team und Gegner)
  const rest = restAdjustments(context.ownRest, context.opponentRest);
  for (const item of rest) {
    applyAll(1 + (item.percent ?? 0) / 100);
    adjustments.push(item);
  }

  // 6. Mehr Rolle, weil Mitspieler fehlen (nur so weit, wie es noch nicht
  //    in den letzten Spielen steckt – siehe absenceFreshness).
  const gain = context.gain;
  const available = 1 - ownMiss;
  const gainPoints = (gain?.points ?? 0) * available;
  if (gain && gainPoints >= 0.1) {
    const names = [...gain.sources]
      .sort((a, b) => b.points - a.points)
      .slice(0, 2)
      .map((source) => source.status && source.status !== "OUT" ? `${source.name} (${source.status})` : source.name);
    const more = gain.sources.length > 2 ? ` +${gain.sources.length - 2}` : "";
    adjustments.push({
      kind: "teammate-out",
      label: `Ohne ${names.join(", ")}${more}`,
      points: gainPoints,
    });
  }

  const baseRebounds = projection.reboundsLine ?? projection.reboundsLast15Average;
  const baseAssists = projection.assistsLine ?? projection.assistsLast15Average;
  const pointsLine = Math.max(0, projection.pointsLine * factor.points + gainPoints);
  const reboundsLine = Math.max(0, baseRebounds * factor.rebounds + (gain?.rebounds ?? 0) * available);
  const assistsLine = Math.max(0, baseAssists * factor.assists + (gain?.assists ?? 0) * available);
  const expectedMinutes = Math.max(
    0,
    projection.expectedMinutes * (1 - ownMiss) + (gain?.minutes ?? 0) * available
  );
  if (gain && gain.minutes * available >= 1) {
    adjustments.push({
      kind: "minutes",
      label: `Mehr Spielzeit: ${formatPointsChange(gain.minutes * available)} Min.`,
    });
  }

  // Nach tatsächlicher Wirkung in Punkten sortieren.
  const impact = (item: ProjectionAdjustment) =>
    item.points !== undefined
      ? Math.abs(item.points)
      : Math.abs(((item.percent ?? 0) / 100) * projection.pointsLine);
  adjustments.sort((a, b) => impact(b) - impact(a));

  const injury: PlayerAvailability | undefined = injuryRecord
    ? {
        playerId: injuryRecord.playerId,
        playerName: injuryRecord.playerName,
        teamAbbreviation: injuryRecord.teamAbbreviation,
        status: injuryRecord.status,
        reason: injuryRecord.reason,
        updatedAt: injuryRecord.updatedAt,
        source: injuryRecord.source,
        injuryType: injuryRecord.injuryType,
        injuryDetail: injuryRecord.injuryDetail,
        injurySide: injuryRecord.injurySide,
        returnDate: injuryRecord.returnDate,
        expectedMinutes: round1(projection.expectedMinutes * (1 - ownMiss)),
      }
    : undefined;

  const uncertaintyAdjustment =
    (injuryRecord?.status === "DOUBTFUL" ? 5 :
      injuryRecord?.status === "QUESTIONABLE" || injuryRecord?.status === "GTD" ? 3 :
      injuryRecord?.status === "PROBABLE" ? 1 : 0) +
    // Neue Rolle ohne Stammspieler ist schwerer vorherzusagen.
    (gainPoints >= 2 ? 1 : 0);

  return {
    ...projection,
    pointsLine: round1(pointsLine),
    reboundsLine: round1(reboundsLine),
    assistsLine: round1(assistsLine),
    expectedMinutes: round1(expectedMinutes),
    uncertaintyRange: projection.uncertaintyRange + uncertaintyAdjustment,
    injury,
    venue,
    rest: context.ownRest,
    opponentRest: context.opponentRest,
    adjustments,
    opponentPointsAllowedAverage,
    opponentAbbreviation: opponentTeamProjection?.teamAbbreviation
      ?? (isHome ? game.awayTeam.abbreviation : game.homeTeam.abbreviation),
    positionGroup: positionGroup(projection.position),
    opponentDefenseFactor:
      opponentDefenseFactor === undefined
        ? undefined
        : Math.round(opponentDefenseFactor * 1000) / 1000,
  };
}

/* NBA VERLETZUNGSSTATUS – ESPN TEAM INJURY FEED */
type InjuryRecord = {
  playerId: string;
  playerName: string;
  teamAbbreviation: string;
  status: "OUT" | "DOUBTFUL" | "QUESTIONABLE" | "PROBABLE" | "AVAILABLE" | "GTD";
  reason?: string;
  updatedAt?: string;
  source: string;
  /** Strukturierte ESPN-Angaben, z. B. "Knee" / "Soreness" / "Left" / "2026-12-05" */
  injuryType?: string;
  injuryDetail?: string;
  injurySide?: string;
  returnDate?: string;
};

function normalizeInjuryStatus(value: any): InjuryRecord["status"] | null {
  const raw = typeof value === "string" ? value : value?.name ?? value?.displayName ?? value?.description ?? value?.status;
  const status = normalize(raw);
  if (!status) return null;
  if (status.includes("out") || status.includes("inactive")) return "OUT";
  if (status.includes("doubtful")) return "DOUBTFUL";
  if (status.includes("questionable")) return "QUESTIONABLE";
  if (status.includes("probable")) return "PROBABLE";
  if (status.includes("available") || status.includes("active")) return "AVAILABLE";
  if (status.includes("gametime") || status === "gtd" || status.includes("daytoday")) return "GTD";
  return null;
}

function parseInjuryRows(data: any, fallbackTeam?: Team): InjuryRecord[] {
  const rows = Array.isArray(data?.injuries)
    ? data.injuries
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.athletes)
        ? data.athletes
        : [];

  const records: InjuryRecord[] = [];

  for (const row of rows) {
    const athlete = row?.athlete ?? row?.player ?? row;
    const athleteId = athlete?.id ?? row?.athleteId ?? row?.id;
    const playerName = athlete?.displayName ?? athlete?.fullName ??
      athlete?.name ?? row?.displayName ?? row?.fullName;

    const teamObject = athlete?.team ?? row?.team ?? {};
    const teamAbbreviation = normalizeTeam(
      teamObject?.abbreviation ??
      athlete?.teamAbbreviation ??
      row?.teamAbbreviation ??
      fallbackTeam?.abbreviation
    );

    const details = Array.isArray(row?.injuries) && row.injuries.length
      ? row.injuries
      : [row];

    for (const detail of details) {
      const status = normalizeInjuryStatus(
        detail?.status ??
        detail?.details?.fantasyStatus ??
        detail?.details?.status ??
        detail?.type?.description ??
        detail?.type?.name ??
        detail?.description ??
        athlete?.status ??
        row?.status
      );

      if (!athleteId || !playerName || !teamAbbreviation || !status) continue;

      records.push({
        playerId: String(athleteId),
        playerName: String(playerName),
        teamAbbreviation,
        status,
        reason: String(
          detail?.longComment ??
          detail?.shortComment ??
          detail?.details?.detail ??
          detail?.details?.type ??
          detail?.details?.location ??
          detail?.description ??
          ""
        ) || undefined,
        updatedAt: String(
          detail?.date ?? detail?.lastUpdated ?? detail?.details?.date ?? ""
        ) || undefined,
        source: "ESPN",
        injuryType: detail?.details?.type ? String(detail.details.type) : undefined,
        injuryDetail: detail?.details?.detail ? String(detail.details.detail) : undefined,
        injurySide: detail?.details?.side ? String(detail.details.side) : undefined,
        returnDate: detail?.details?.returnDate ? String(detail.details.returnDate) : undefined,
      });
    }
  }

  return Array.from(
    new Map(
      records.map((record) => [`${record.teamAbbreviation}-${record.playerId}`, record])
    ).values()
  );
}

function parseLeagueInjuries(data: any): Map<string, InjuryRecord[]> | null {
  const rows = Array.isArray(data?.injuries)
    ? data.injuries
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.athletes)
        ? data.athletes
        : null;

  if (!rows) return null;

  const result = new Map<string, InjuryRecord[]>();

  for (const entry of rows) {
    // ESPN league feed groups entries by team. In this response shape the
    // group itself may only contain id/displayName/injuries; the abbreviation
    // is nested on each injury's athlete.team object.
    if (Array.isArray(entry?.injuries)) {
      const firstInjury = entry.injuries.find((item: any) => item?.athlete?.team?.abbreviation || item?.team?.abbreviation);
      const nestedTeam = firstInjury?.athlete?.team ?? firstInjury?.team ?? {};
      const teamObject = entry?.team ?? nestedTeam;
      const abbreviation = normalizeTeam(
        teamObject?.abbreviation ??
        entry?.abbreviation ??
        firstInjury?.athlete?.teamAbbreviation ??
        firstInjury?.teamAbbreviation
      );

      if (!abbreviation) continue;

      const fallbackTeam: Team = {
        id: String(teamObject?.id ?? entry?.id ?? ""),
        abbreviation,
        name: String(teamObject?.displayName ?? teamObject?.name ?? entry?.displayName ?? abbreviation),
        city: "",
      };
      const groupedRecords = parseInjuryRows({ injuries: entry.injuries }, fallbackTeam);
      result.set(abbreviation, [
        ...(result.get(abbreviation) ?? []),
        ...groupedRecords,
      ]);
      continue;
    }

    // Also support feeds that return one injury record per top-level row.
    const athlete = entry?.athlete ?? entry?.player ?? entry;
    const teamObject = athlete?.team ?? entry?.team ?? {};
    const abbreviation = normalizeTeam(
      teamObject?.abbreviation ??
      athlete?.teamAbbreviation ??
      entry?.teamAbbreviation
    );

    if (!abbreviation) continue;

    const records = parseInjuryRows(
      { injuries: [entry] },
      {
        id: String(teamObject?.id ?? ""),
        abbreviation,
        name: String(teamObject?.displayName ?? teamObject?.name ?? abbreviation),
        city: "",
      }
    );

    result.set(abbreviation, [
      ...(result.get(abbreviation) ?? []),
      ...records,
    ]);
  }

  for (const [abbreviation, records] of result) {
    result.set(
      abbreviation,
      Array.from(
        new Map(records.map((record) => [
          `${record.teamAbbreviation}-${record.playerId}`,
          record,
        ])).values()
      )
    );
  }

  return result;
}

async function loadLeagueInjuries(): Promise<Map<string, InjuryRecord[]> | null> {
  return getCached("league-injuries", 5 * 60 * 1000, async () => {
    try {
      const data = await fetchJson(`${API}/injuries`);
      const parsed = parseLeagueInjuries(data);

      if (!parsed) {
        console.warn(
          "ESPN Liga-Injury-Feed: unbekanntes Format. Top-Level-Felder:",
          Object.keys(data ?? {})
        );
        return null;
      }

      const total = Array.from(parsed.values()).reduce(
        (sum, records) => sum + records.length,
        0
      );
      console.log(
        "ESPN Liga-Injury-Feed geladen:",
        total,
        "Meldungen in",
        parsed.size,
        "Teams"
      );
      return parsed;
    } catch (error) {
      console.warn("ESPN Liga-Injury-Feed nicht verfügbar:", error);
      return null;
    }
  });
}

async function loadTeamInjuries(team: Team): Promise<InjuryRecord[]> {
  return getCached(`injuries-${team.id}`, 5 * 60 * 1000, async () => {
    const leagueInjuries = await loadLeagueInjuries();
    const abbreviation = normalizeTeam(team.abbreviation);
    const leagueRecords = leagueInjuries?.get(abbreviation) ?? [];

    if (leagueRecords.length > 0) {
      console.log(
        `ESPN Liga-Injury-Feed ${abbreviation}:`,
        leagueRecords.length,
        "Meldungen"
      );
      return leagueRecords;
    }

    try {
      const data = await fetchJson(`${API}/teams/${team.id}/injuries`);
      const records = parseInjuryRows(data, team);
      console.log(
        `ESPN Team-Injury-Feed ${abbreviation}:`,
        records.length,
        "Meldungen"
      );
      return records;
    } catch (error) {
      console.warn(
        `ESPN Verletzungsbericht nicht verfügbar: ${abbreviation}`,
        error
      );
      return [];
    }
  });
}


/* MIT/OHNE MITSPIELER */

/** Starker Mitspieler (mind. 5 Spiele): einer der 3 besten Punktesammler mit 14+ Pkt. oder jeder mit 18+ Pkt. */
function keyPlayersOf(members: PlayerProjection[]): PlayerProjection[] {
  return members
    .filter((p) => (p.gamesPlayed ?? 0) >= 5 && (p.seasonAverage ?? 0) >= 14)
    .sort((a, b) => (b.seasonAverage ?? 0) - (a.seasonAverage ?? 0))
    .filter((p, i) => i < 3 || (p.seasonAverage ?? 0) >= 18);
}

/**
 * Markiert in den letzten Spielen jedes Spielers, welche wichtigen Mitspieler gefehlt haben,
 * und rechnet seinen Punkteschnitt mit/ohne sie. Ein Spiel zählt für das Team, wenn ein
 * zweiter Spieler des Teams am selben Tag gegen denselben Gegner gespielt hat – so werden
 * Spiele bei einem früheren Team (nach einem Trade) nicht mitgezählt.
 */
function addWithoutTeammates(projections: PlayerProjection[]): void {
  const byTeam = new Map<string, PlayerProjection[]>();
  for (const p of projections) {
    const team = normalizeTeam(p.teamAbbreviation);
    byTeam.set(team, [...(byTeam.get(team) ?? []), p]);
  }
  const key = (g: { d: string; o: string }) => `${g.d}|${g.o}`;
  for (const members of byTeam.values()) {
    const count = new Map<string, number>();
    for (const p of members) for (const g of new Set((p.playedGames ?? []).filter((x) => x.d).map(key))) count.set(g, (count.get(g) ?? 0) + 1);
    const teamGame = (g: { d: string; o: string }) => !!g.d && (count.get(key(g)) ?? 0) >= 2;
    const keys = keyPlayersOf(members).map((k) => {
      const own = (k.playedGames ?? []).filter(teamGame);
      return { p: k, days: new Set(own.map((g) => g.d)), first: own.length ? own[own.length - 1].d : "" };
    }).filter((k) => k.first);
    if (!keys.length) continue;
    for (const p of members) {
      const games = p.playedGames ?? [];
      const mates = keys.filter((k) => k.p.id !== p.id);
      const missing = (g: { d: string; o: string }) =>
        teamGame(g) ? mates.filter((k) => g.d >= k.first && !k.days.has(g.d)) : [];
      p.recentGames.forEach((rg, i) => {
        const g = games[i];
        if (!g) return;
        const out = missing(g).map((k) => lastNameOf(k.p.playerName));
        if (out.length) rg.without = out;
      });
      const splits: WithoutSplit[] = [];
      for (const k of mates) {
        const w: number[] = [], wo: number[] = [], wm: number[] = [], wom: number[] = [];
        games.forEach((g, i) => {
          const pts = p.seasonPoints[i];
          if (!teamGame(g) || g.d < k.first || !Number.isFinite(pts)) return;
          const has = k.days.has(g.d);
          (has ? w : wo).push(pts);
          if (g.m !== undefined && g.m > 0) (has ? wm : wom).push(g.m);
        });
        // Auch starke Mitspieler, die (fast) nie gefehlt haben – die Anzeige sagt dann „zu wenig Spiele“
        if (w.length >= 2) {
          splits.push({
            id: k.p.id, name: k.p.playerName,
            games: wo.length, points: wo.length ? round1(average(wo) ?? 0) : 0,
            withGames: w.length, withPoints: round1(average(w) ?? 0),
            ...(wom.length ? { minutes: round1(average(wom) ?? 0) } : {}),
            ...(wm.length ? { withMinutes: round1(average(wm) ?? 0) } : {}),
          });
        }
      }
      if (splits.length) p.withoutSplits = splits.sort((a, b) => b.games - a.games).slice(0, 5);
    }
  }
}

function lastNameOf(name: string): string {
  const parts = name.split(" ");
  return parts.length > 1 ? parts.slice(1).join(" ") : name;
}

/* SPIELPROGNOSEN */

/** Ruhetage beider Teams aus dem kompletten Spielplan (+ Spiele der nächsten Tage). */
async function getGameRest(game: NbaGame, allGames: NbaGame[]): Promise<{ home: RestInfo; away: RestInfo }> {
  const datesFor = async (team: Team) => {
    const schedule = await getTeamGameDates(team);
    const upcoming = allGames
      .filter((item) => item.homeTeam.id === team.id || item.awayTeam.id === team.id)
      .map((item) => item.date ?? "")
      .filter(Boolean);
    return [...schedule, ...upcoming];
  };
  const [homeDates, awayDates] = await Promise.all([
    datesFor(game.homeTeam),
    datesFor(game.awayTeam),
  ]);
  return {
    home: computeRest(game.date, homeDates),
    away: computeRest(game.date, awayDates),
  };
}

/**
 * Wer fehlt bei diesem Team, und wie viel davon ist "neu"?
 * Liefert die Kaderliste für redistributeAbsences.
 */
async function buildTeamMembers(
  team: Team,
  teamProjections: PlayerProjection[],
  teamPlayers: PlayerSeasonStat[],
  injuries: InjuryRecord[]
): Promise<TeamMember[]> {
  const analysis = await getTeamScheduleAnalysis(team);
  const completedDays = (analysis?.completedDates ?? [])
    .map((date) => easternDayKey(date))
    .filter((day): day is string => day !== null);

  const freshnessFor = (lastPlayedDate: string | undefined): number => {
    const lastDay = easternDayKey(lastPlayedDate);
    if (!lastDay) return 0.5; // unbekannt: halb zählen
    const missed = completedDays.filter((day) => day > lastDay).length;
    return absenceFreshness(Math.min(missed, 15), missed, completedDays.length);
  };

  const members: TeamMember[] = teamProjections.map((projection) => {
    const record = findInjuryRecord(projection.id, projection.playerName, injuries);
    const missFraction = record ? MISS_FRACTION[record.status] : 0;
    return {
      id: projection.id,
      name: projection.playerName,
      position: projection.position,
      points: projection.pointsLine,
      rebounds: projection.reboundsLine ?? projection.reboundsLast15Average,
      assists: projection.assistsLine ?? projection.assistsLast15Average,
      minutes: projection.expectedMinutes,
      missFraction,
      freshness: missFraction > 0 ? freshnessFor(projection.lastPlayedDate) : 0,
      status: record?.status,
    };
  });

  // Verletzte ohne eigene Prognose (Spielprotokoll fehlt) über die Saisonwerte.
  const known = new Set(members.map((member) => member.id));
  for (const player of teamPlayers) {
    if (known.has(player.id) || player.gamesPlayed <= 0) continue;
    const record = findInjuryRecord(player.id, player.playerName, injuries);
    if (!record || MISS_FRACTION[record.status] <= 0) continue;
    members.push({
      id: player.id,
      name: player.playerName,
      position: player.position,
      points: player.pointsPerGame,
      rebounds: player.reboundsPerGame,
      assists: player.assistsPerGame,
      minutes: player.minutesPerGame,
      missFraction: MISS_FRACTION[record.status],
      freshness: 0.5,
      status: record.status,
    });
  }

  return members;
}

function applyTeamContext(
  base: TeamPointsProjection,
  ownRest: RestInfo,
  opponentRest: RestInfo,
  injuryLoss: number,
  absentNames: string[]
): TeamPointsProjection {
  const adjustments: ProjectionAdjustment[] = [];
  let projected = base.projectedPoints;

  if (ownRest.backToBack) {
    projected += TEAM_REST_POINTS.ownBackToBack;
    adjustments.push({ kind: "rest", label: "Back-to-Back", points: TEAM_REST_POINTS.ownBackToBack });
  }
  if (opponentRest.backToBack && TEAM_REST_POINTS.opponentBackToBack) {
    projected += TEAM_REST_POINTS.opponentBackToBack;
    adjustments.push({ kind: "opponent-rest", label: "Gegner auf Back-to-Back", points: TEAM_REST_POINTS.opponentBackToBack });
  }
  if (injuryLoss >= 0.3) {
    projected -= injuryLoss;
    adjustments.push({
      kind: "teammate-out",
      label: absentNames.length
        ? `Ausfälle: ${absentNames.slice(0, 3).join(", ")}${absentNames.length > 3 ? ` +${absentNames.length - 3}` : ""}`
        : "Ausfälle von Rotationsspielern",
      points: -injuryLoss,
    });
  }

  return {
    ...base,
    projectedPoints: round1(Math.max(0, projected)),
    rest: ownRest,
    adjustments,
  };
}

export async function getGameForecasts(
  games: NbaGame[],
  players: PlayerSeasonStat[] = []
): Promise<GameForecast[]> {
  const relevantTeams = new Set(
    games.flatMap((game) => [
      normalizeTeam(game.homeTeam.abbreviation),
      normalizeTeam(game.awayTeam.abbreviation),
    ])
  );

  const relevantPlayers = players.filter(
    (player) => relevantTeams.has(normalizeTeam(player.teamAbbreviation))
  );

  console.log("Spieler für 15-Spiele-Analyse:", relevantPlayers.length);

  const results = await mapWithLimit(
    relevantPlayers,
    8,
    createPlayerProjection
  );

  const projections = results.filter(
    (item): item is PlayerProjection => item !== null
  );

  console.log("Gültige Spielerprotokolle:", projections.length);
  addWithoutTeammates(projections);

  // Marktlinien der Buchmacher (nur mit ODDS_API_KEY, sonst leer).
  const marketLines = await getMarketLines(games);
  if (marketLines.size) console.log("Spiele mit Marktlinien:", marketLines.size);

  return Promise.all(
    games.map(async (game): Promise<GameForecast> => {
      const metadata = await getEventMetadata(game.id);
      const homeProbability = metadata.homeProbability ?? 0;
      const awayProbability = metadata.awayProbability ?? 0;

      let baseTeamPoints: TeamPointsProjection[] = [];

      try {
        baseTeamPoints = await createGameTeamPointsProjections(game);
      } catch (error) {
        console.error("Teampunkte-Prognose fehlgeschlagen:", game.id, error);
      }

      const home = normalizeTeam(game.homeTeam.abbreviation);
      const away = normalizeTeam(game.awayTeam.abbreviation);

      const [allInjuries, rest, homeDefense, awayDefense] = await Promise.all([
        Promise.all([
          loadTeamInjuries(game.homeTeam),
          loadTeamInjuries(game.awayTeam),
        ]).then((lists) => lists.flat()),
        getGameRest(game, games),
        getPositionDefense(game.homeTeam),
        getPositionDefense(game.awayTeam),
      ]);

      // Für spätere Spieltage: wer laut ESPN bis dahin zurück ist, zählt nicht.
      const injuries = allInjuries.filter((record) =>
        injuryAppliesToGame(record.returnDate, game.date)
      );

      const sides = [
        { team: game.homeTeam, abbr: home, ownRest: rest.home, opponentRest: rest.away, opponentDefense: awayDefense },
        { team: game.awayTeam, abbr: away, ownRest: rest.away, opponentRest: rest.home, opponentDefense: homeDefense },
      ];

      const playerProjections: PlayerProjection[] = [];
      const teamPointsProjections: TeamPointsProjection[] = [];

      for (const side of sides) {
        const teamProjections = projections.filter(
          (player) => normalizeTeam(player.teamAbbreviation) === side.abbr
        );
        const teamPlayers = players.filter(
          (player) => normalizeTeam(player.teamAbbreviation) === side.abbr
        );
        const teamInjuries = injuries.filter(
          (record) => normalizeTeam(record.teamAbbreviation) === side.abbr
        );

        const members = await buildTeamMembers(side.team, teamProjections, teamPlayers, teamInjuries);
        const { gains, teamLoss } = redistributeAbsences(members);
        const shotShares = computeShotShares(teamProjections);

        for (const projection of teamProjections) {
          const group: PositionGroup | undefined = positionGroup(projection.position);
          const adjusted = adjustPlayerForGame(projection, game, baseTeamPoints, injuries, {
            ownRest: side.ownRest,
            opponentRest: side.opponentRest,
            gain: gains.get(projection.id),
            positionDefense: group ? side.opponentDefense.find((item) => item.group === group) : undefined,
          });
          const share = shotShares.get(projection.id);
          if (share) adjusted.shotShare = share;
          if (projection.withoutSplits?.length) {
            adjusted.withoutSplits = projection.withoutSplits.map((split) => {
              const record = findInjuryRecord(split.id, split.name, teamInjuries);
              return record && MISS_FRACTION[record.status] >= 0.5 ? { ...split, today: record.status } : split;
            });
          }
          delete adjusted.playedGames;
          playerProjections.push(adjusted);
        }

        const baseTeam = baseTeamPoints.find(
          (item) => normalizeTeam(item.teamAbbreviation) === side.abbr
        );
        if (baseTeam) {
          const absentNames = members
            .filter((member) => member.missFraction >= 0.5 && member.freshness > 0.2 && member.points >= 5)
            .sort((a, b) => b.points - a.points)
            .map((member) => member.name);
          teamPointsProjections.push(
            applyTeamContext(baseTeam, side.ownRest, side.opponentRest, teamLoss, absentNames)
          );
        }
      }

      const gameMarket = marketLines.get(game.id);
      if (gameMarket) {
        for (const projection of playerProjections) {
          const market = gameMarket.get(playerKey(projection.playerName));
          if (market) projection.market = market;
        }
      }

      playerProjections.sort((a, b) => b.pointsLine - a.pointsLine);

      // Reihenfolge wie bisher: Heim zuerst.
      const homeFirst = (item: TeamPointsProjection) =>
        normalizeTeam(item.teamAbbreviation) === home ? 0 : 1;
      teamPointsProjections.sort((a, b) => homeFirst(a) - homeFirst(b));

      return {
        gameId: game.id,
        homeWinProbability: homeProbability,
        awayWinProbability: awayProbability,
        playerProjections,
        teamPointsProjections,
        injuries,
        rest,
        positionDefense: [...homeDefense, ...awayDefense],
        projectedTotalPoints: teamPointsProjections.length >= 2
          ? round1(teamPointsProjections.reduce((sum, item) => sum + item.projectedPoints, 0))
          : undefined,
      };
    })
  );
}
