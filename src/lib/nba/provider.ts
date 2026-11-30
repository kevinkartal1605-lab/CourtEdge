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
} from "./types";

const API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const STATS_API = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete";
const GAMELOG_API = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes";

const SEASON = 2027;
const LAST_GAMES = 15;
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
// Routen mit dynamic = "force-dynamic" laden weiterhin frisch.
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

function getDate(offset: number): string {
  const now = new Date();
  const date = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + offset
  ));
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

async function loadSeasonStatMap(): Promise<
  Map<string, PlayerSeasonStat>
> {
  const result = new Map<string, PlayerSeasonStat>();

  try {
    const data = await fetchJson(
      `${STATS_API}?season=${SEASON}&seasontype=2&limit=500`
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

function getStatNames(data: any): string[] {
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

function getEvents(data: any): any[] {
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

  for (const season of selectedSeasons) {
    for (const category of asArray(season?.categories)) {
      for (const event of asArray(category?.events)) {
        if (event && typeof event === "object" && (event.stats || event.statistics)) {
          nestedEvents.push({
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

function getGameStat(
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

function getGameMinutes(event: any, names: string[]): number | null {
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

  const fgMade = read(["FGM", "field goals made", "fieldGoalsMade"]);
  const fgAttempted = read(["FGA", "field goals attempted", "fieldGoalsAttempted"]);
  const threeMade = read(["3PM", "3PTM", "three pointers made", "threePointFieldGoalsMade"]);
  const threeAttempted = read(["3PA", "3PTA", "three pointers attempted", "threePointFieldGoalsAttempted"]);
  const ftMade = read(["FTM", "free throws made", "freeThrowsMade"]);
  const ftAttempted = read(["FTA", "free throws attempted", "freeThrowsAttempted"]);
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

    const expectedMinutes =
      minutesAverage !== null && recentMinutes.length >= 3
        ? player.minutesPerGame * 0.4 + minutesAverage * 0.6
        : player.minutesPerGame;

    const sampleFactor = clamp(lastGames.length / 15, 0, 1);

    const recentForm =
      last5Average * 0.50 +
      last10Average * 0.30 +
      last15Average * 0.20;

    const recentWeight = 0.35 + sampleFactor * 0.35;
    const seasonWeight = 1 - recentWeight;

    let projectedPoints =
      player.pointsPerGame * seasonWeight +
      recentForm * recentWeight;

    if (player.minutesPerGame > 0 && expectedMinutes > 0) {
      const minutesFactor = clamp(
        expectedMinutes / player.minutesPerGame,
        0.85,
        1.15
      );
      projectedPoints *= minutesFactor;
    }

    const difference = last5Average - last15Average;

    const trend: "up" | "down" | "stable" =
      difference >= 2 ? "up" : difference <= -2 ? "down" : "stable";

    const dataQuality: DataQuality =
      lastGames.length >= 12 ? "high" :
      lastGames.length >= 7 ? "medium" : "low";

    const uncertaintyRange = 2;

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
  pointsScoredAverage: number;
  pointsAllowedAverage: number;
  homeAverage: number | null;
  awayAverage: number | null;
};

async function loadTeamScheduleAnalysis(
  team: Team
): Promise<TeamScheduleAnalysis | null> {
  try {
    const data = await fetchJson(
      `${API}/teams/${team.id}/schedule?season=${SEASON}`
    );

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

    const recentGames = completedGames.slice(0, LAST_GAMES);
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

export async function getTeamSeasonStats(): Promise<TeamSeasonStat[]> {
  return getCached("all-team-season-stats", 30 * 60 * 1000, async () => {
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

  const projectedPoints =
    ownExpected * 0.4 +
    opponentExpectedAllowed * 0.4 +
    recentAverage * 0.1 +
    opponentRecentAllowed * 0.1;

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

/* SPIELBEZOGENE SPIELERANPASSUNG */

function adjustPlayerForGame(
  projection: PlayerProjection,
  game: NbaGame,
  teamPoints: TeamPointsProjection[],
  injuries: InjuryRecord[] = []
): PlayerProjection {
  const teamAbbr = normalizeTeam(projection.teamAbbreviation);
  const isHome = teamAbbr === normalizeTeam(game.homeTeam.abbreviation);

  const ownTeamProjection = teamPoints.find(
    (item) => normalizeTeam(item.teamAbbreviation) === teamAbbr
  );

  const opponentTeamProjection = teamPoints.find(
    (item) => normalizeTeam(item.teamAbbreviation) !== teamAbbr
  );

  let multiplier = 1;

  const normalizePlayerName = (value: string) => normalize(value).replace(/jr|sr|ii|iii|iv/g, "");
  const injuryRecord = injuries.find(
    (item) => String(item.playerId) === String(projection.id) || normalizePlayerName(item.playerName) === normalizePlayerName(projection.playerName)
  );

  const injuryMultiplier: Record<InjuryRecord["status"], number> = {
    OUT: 0,
    DOUBTFUL: 0.15,
    QUESTIONABLE: 0.75,
    GTD: 0.75,
    PROBABLE: 0.95,
    AVAILABLE: 1,
  };

  if (injuryRecord) {
    multiplier *= injuryMultiplier[injuryRecord.status];
  }

  if (ownTeamProjection && ownTeamProjection.pointsScoredAverage > 0) {
    const teamFactor =
      ownTeamProjection.projectedPoints /
      ownTeamProjection.pointsScoredAverage;

    multiplier *= clamp(1 + (teamFactor - 1) * 0.65, 0.9, 1.1);
  }

  const splitAverage = isHome
    ? projection.homeAverage
    : projection.awayAverage;

  if (
    projection.recentGames.length >= 10 &&
    splitAverage !== null &&
    splitAverage !== undefined &&
    projection.last15Average > 0
  ) {
    const splitFactor = splitAverage / projection.last15Average;
    multiplier *= clamp(1 + (splitFactor - 1) * 0.12, 0.97, 1.03);
  }

  let opponentPointsAllowedAverage: number | undefined;
  let opponentDefenseFactor: number | undefined;

  if (
    opponentTeamProjection &&
    opponentTeamProjection.pointsAllowedAverage > 0
  ) {
    opponentPointsAllowedAverage =
      opponentTeamProjection.pointsAllowedAverage;

    const defensiveDifference =
      opponentPointsAllowedAverage - DEFENSE_REFERENCE;

    opponentDefenseFactor = clamp(
      1 + defensiveDifference / 500,
      0.94,
      1.06
    );

    multiplier *= opponentDefenseFactor;
  }

  const injury: PlayerAvailability | undefined = injuryRecord
    ? {
        playerId: injuryRecord.playerId,
        playerName: injuryRecord.playerName,
        teamAbbreviation: injuryRecord.teamAbbreviation,
        status: injuryRecord.status,
        reason: injuryRecord.reason,
        updatedAt: injuryRecord.updatedAt,
        source: injuryRecord.source,
        expectedMinutes:
          injuryRecord.status === "OUT"
            ? 0
            : injuryRecord.status === "DOUBTFUL"
              ? round1(projection.expectedMinutes * 0.15)
              : injuryRecord.status === "QUESTIONABLE" || injuryRecord.status === "GTD"
                ? round1(projection.expectedMinutes * 0.75)
                : injuryRecord.status === "PROBABLE"
                  ? round1(projection.expectedMinutes * 0.95)
                  : projection.expectedMinutes,
      }
    : undefined;

  const uncertaintyAdjustment =
    injuryRecord?.status === "DOUBTFUL" ? 5 :
    injuryRecord?.status === "QUESTIONABLE" || injuryRecord?.status === "GTD" ? 3 :
    injuryRecord?.status === "PROBABLE" ? 1 : 0;

  return {
    ...projection,
    pointsLine: round1(Math.max(0, projection.pointsLine * multiplier)),
    expectedMinutes: injury?.expectedMinutes ?? projection.expectedMinutes,
    uncertaintyRange: projection.uncertaintyRange + uncertaintyAdjustment,
    injury,
    opponentPointsAllowedAverage,
    opponentDefenseFactor:
      opponentDefenseFactor === undefined
        ? undefined
        : round1(opponentDefenseFactor),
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

/* SPIELPROGNOSEN */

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

  return Promise.all(
    games.map(async (game): Promise<GameForecast> => {
      const metadata = await getEventMetadata(game.id);
      const homeProbability = metadata.homeProbability ?? 0;
      const awayProbability = metadata.awayProbability ?? 0;

      let teamPointsProjections: TeamPointsProjection[] = [];

      try {
        teamPointsProjections =
          await createGameTeamPointsProjections(game);

        console.log(
          `Teampunkte-Prognosen ${game.homeTeam.abbreviation} - ${game.awayTeam.abbreviation}:`,
          teamPointsProjections.length
        );
      } catch (error) {
        console.error("Teampunkte-Prognose fehlgeschlagen:", game.id, error);
      }

      const home = normalizeTeam(game.homeTeam.abbreviation);
      const away = normalizeTeam(game.awayTeam.abbreviation);
      const injuries = (await Promise.all([
        loadTeamInjuries(game.homeTeam),
        loadTeamInjuries(game.awayTeam),
      ])).flat();

      const playerProjections = projections
        .filter((player) => {
          const team = normalizeTeam(player.teamAbbreviation);
          return team === home || team === away;
        })
        .map((player) =>
          adjustPlayerForGame(player, game, teamPointsProjections, injuries)
        )
        .sort((a, b) => b.pointsLine - a.pointsLine);

      return {
        gameId: game.id,
        homeWinProbability: homeProbability,
        awayWinProbability: awayProbability,
        playerProjections,
        teamPointsProjections,
        injuries,
        projectedTotalPoints: teamPointsProjections.length >= 2
          ? round1(teamPointsProjections.reduce((sum, item) => sum + item.projectedPoints, 0))
          : undefined,
      };
    })
  );
}
