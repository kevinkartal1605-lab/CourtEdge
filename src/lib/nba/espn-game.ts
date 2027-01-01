// ESPN-Spieldaten (Spielstand, Status, Boxscore) – genutzt von Abrechnung und Live-Ansicht.
export const ESPN_API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";

export type PlayerBox = { playerId: string; playerName?: string; stats: Record<string, number>; didNotPlay: boolean; teamAbbreviation?: string; starter?: boolean; onCourt?: boolean };
export type GameResult = {
  gameId: string; state: "pre" | "in" | "post" | "unknown";
  completed: boolean; cancelled: boolean; postponed: boolean;
  teamScores: Record<string, number>; gameTotal?: number;
  /** Punkte je Viertel (1–4, ohne Verlängerung) je Team */
  teamQuarters?: Record<string, number[]>;
  players: PlayerBox[];
  /** Verletzt/abwesend gemeldete Spieler – stehen oft gar nicht im Boxscore */
  absent?: { playerId: string; playerName: string; status?: string }[];
  /** z. B. "Q3 5:21", "Halftime", "Final" oder Anwurfzeit */
  detail?: string;
  startTime?: string;
  teams?: LiveTeam[];
};
export type LiveTeam = { abbreviation: string; name: string; logo?: string; score?: number; homeAway: "home" | "away" };

export function asArray(value: unknown): any[] { return Array.isArray(value) ? value : []; }
export function norm(value: unknown): string { return String(value ?? "").toLowerCase().replace(/[^a-z]/g, ""); }
export function statNumber(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

// Zwischenspeicher für ESPN-Spieldaten, damit Live-Ansicht und Abrechnung nicht
// bei jedem Aufruf neu laden und parsen. Wie lange ein Eintrag gilt, hängt vom
// Spielstatus ab: beendete Spiele ändern sich nicht mehr, laufende schon.
const GAME_TTL_MS = { in: 20_000, pre: 2 * 60_000, post: 6 * 60 * 60_000, unknown: 60_000 } as const;
const gameCache = new Map<string, { expires: number; promise: Promise<GameResult> }>();

export function getGame(gameId: string): Promise<GameResult> {
  const hit = gameCache.get(gameId);
  if (hit && hit.expires > Date.now()) return hit.promise;
  // Solange ESPN noch lädt, teilen sich gleichzeitige Anfragen denselben Aufruf.
  const promise = loadGame(gameId).then(
    (game) => {
      gameCache.set(gameId, { expires: Date.now() + GAME_TTL_MS[game.state], promise });
      return game;
    },
    (error) => { gameCache.delete(gameId); throw error; },
  );
  gameCache.set(gameId, { expires: Date.now() + GAME_TTL_MS.in, promise });
  if (gameCache.size > 300) {
    const now = Date.now();
    for (const [key, entry] of gameCache) if (entry.expires <= now) gameCache.delete(key);
  }
  return promise;
}

async function loadGame(gameId: string): Promise<GameResult> {
  const response = await fetch(`${ESPN_API}/summary?event=${encodeURIComponent(gameId)}`, {
    headers: { accept: "application/json" }, cache: "no-store",
  });
  if (!response.ok) throw new Error(`ESPN ${response.status} für Spiel ${gameId}`);
  const data: any = await response.json();
  const competition = data?.header?.competitions?.[0] ?? data?.gamepackageJSON?.header?.competitions?.[0];
  const status = competition?.status ?? data?.header?.competitions?.[0]?.status;
  const stateText = String(status?.type?.state ?? "unknown").toLowerCase();
  const completed = Boolean(status?.type?.completed) || stateText === "post";
  const statusName = norm(status?.type?.name ?? status?.type?.description);
  const cancelled = statusName.includes("cancel");
  const postponed = statusName.includes("postpon");
  const teamScores: Record<string, number> = {};
  const teamQuarters: Record<string, number[]> = {};
  const teams: LiveTeam[] = [];
  for (const competitor of asArray(competition?.competitors)) {
    const abbreviation = String(competitor?.team?.abbreviation ?? "").toUpperCase();
    const score = statNumber(competitor?.score);
    if (abbreviation && score !== undefined) teamScores[abbreviation] = score;
    const q = asArray(competitor?.linescores).map((l: any) => Number(l?.value ?? l?.displayValue)).slice(0, 4);
    if (abbreviation && q.length === 4 && q.every((v) => Number.isFinite(v))) teamQuarters[abbreviation] = q;
    if (abbreviation) teams.push({
      abbreviation,
      name: String(competitor?.team?.displayName ?? competitor?.team?.name ?? abbreviation),
      logo: competitor?.team?.logos?.[0]?.href ?? competitor?.team?.logo,
      score,
      homeAway: competitor?.homeAway === "home" ? "home" : "away",
    });
  }

  const players: PlayerBox[] = [];
  for (const teamBlock of asArray(data?.boxscore?.players)) {
    const teamAbbreviation = String(teamBlock?.team?.abbreviation ?? "").toUpperCase() || undefined;
    for (const category of asArray(teamBlock?.statistics)) {
      const labels = asArray(category?.labels).map((v) => norm(v));
      for (const athlete of asArray(category?.athletes)) {
        const playerId = String(athlete?.athlete?.id ?? athlete?.id ?? "");
        const playerName = String(athlete?.athlete?.displayName ?? athlete?.athlete?.fullName ?? athlete?.displayName ?? athlete?.fullName ?? "");
        if (!playerId && !playerName) continue;
        const values = asArray(athlete?.stats);
        const stats: Record<string, number> = {};
        // VOID nur bei einem ausdrücklichen ESPN-DNP-Status setzen.
        // Fehlende/fehlerhaft zugeordnete Minutenwerte sind kein Beweis für DNP.
        const statusText = norm(athlete?.status?.type?.name ?? athlete?.status?.type?.description ?? athlete?.status?.name ?? athlete?.status);
        const didNotPlay = Boolean(
          athlete?.didNotPlay === true ||
          athlete?.played === false ||
          statusText.includes("didnotplay") ||
          statusText.includes("notplayed") ||
          statusText.includes("inactive")
        );
        const aliases: Record<string, string[]> = {
          PTS: ["pts", "points"], REB: ["reb", "rebounds"], AST: ["ast", "assists"],
          BLK: ["blk", "blocks"], STL: ["stl", "steals"], MIN: ["min", "minutes"],
        };
        for (const [key, names] of Object.entries(aliases)) {
          const index = labels.findIndex((label) => names.includes(label));
          const value = index >= 0 ? statNumber(values[index]) : undefined;
          if (value !== undefined) stats[key] = value;
        }
        // Dreier kommen als "made-attempted" (z. B. "3-7").
        const threeIndex = labels.findIndex((label) => label === "pt" || label === "threepointfieldgoalsmadethreepointfieldgoalsattempted");
        if (threeIndex >= 0) {
          const made = statNumber(String(values[threeIndex] ?? "").split("-")[0]);
          if (made !== undefined) stats["3PM"] = made;
        }
        const existing = players.find((item) => playerId && item.playerId === playerId);
        if (existing) {
          Object.assign(existing.stats, stats);
          const hasRecordedProduction = Object.values(existing.stats).some((value) => value > 0);
          existing.didNotPlay = hasRecordedProduction ? false : existing.didNotPlay || didNotPlay;
        } else {
          players.push({
            playerId,
            playerName,
            teamAbbreviation,
            starter: athlete?.starter === true,
            // ESPN markiert im Live-Boxscore die Spieler auf dem Feld (onCourt bzw. active).
            onCourt: typeof athlete?.onCourt === "boolean" ? athlete.onCourt : typeof athlete?.active === "boolean" ? athlete.active : undefined,
            stats,
            didNotPlay: didNotPlay && !Object.values(stats).some((value) => value > 0),
          });
        }
      }
    }
  }
  const absent = asArray(data?.injuries).flatMap((teamBlock: any) => asArray(teamBlock?.injuries).map((item: any) => ({
    playerId: String(item?.athlete?.id ?? ""),
    playerName: String(item?.athlete?.displayName ?? ""),
    status: item?.status ? String(item.status) : undefined,
  }))).filter((item) => item.playerId || item.playerName);
  const gameTotal = Object.values(teamScores).length >= 2
    ? Object.values(teamScores).reduce((sum, value) => sum + value, 0) : undefined;
  return {
    gameId, state: stateText === "pre" || stateText === "in" || stateText === "post" ? stateText : "unknown",
    completed, cancelled, postponed, teamScores, teamQuarters, gameTotal, players, absent,
    detail: status?.type?.shortDetail ?? status?.type?.detail,
    startTime: competition?.date,
    teams,
  };
}
