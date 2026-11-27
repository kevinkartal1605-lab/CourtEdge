import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ESPN_API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
type SavedPick = {
  id: string; gameId: string; playerId?: string; playerName?: string; teamAbbreviation?: string;
  type: string; market?: string; direction: string; line: number;
};

type PlayerBox = { playerId: string; playerName?: string; stats: Record<string, number>; didNotPlay: boolean };
type GameResult = {
  gameId: string; state: "pre" | "in" | "post" | "unknown";
  completed: boolean; cancelled: boolean; postponed: boolean;
  teamScores: Record<string, number>; gameTotal?: number;
  players: PlayerBox[];
};

function asArray(value: unknown): any[] { return Array.isArray(value) ? value : []; }
function norm(value: unknown): string { return String(value ?? "").toLowerCase().replace(/[^a-z]/g, ""); }
function statNumber(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

async function getGame(gameId: string): Promise<GameResult> {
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
  for (const competitor of asArray(competition?.competitors)) {
    const abbreviation = String(competitor?.team?.abbreviation ?? "").toUpperCase();
    const score = statNumber(competitor?.score);
    if (abbreviation && score !== undefined) teamScores[abbreviation] = score;
  }

  const players: PlayerBox[] = [];
  for (const teamBlock of asArray(data?.boxscore?.players)) {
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
          BLK: ["blk", "blocks"], STL: ["stl", "steals"],
        };
        for (const [key, names] of Object.entries(aliases)) {
          const index = labels.findIndex((label) => names.includes(label));
          const value = index >= 0 ? statNumber(values[index]) : undefined;
          if (value !== undefined) stats[key] = value;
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
            stats,
            didNotPlay: didNotPlay && !Object.values(stats).some((value) => value > 0),
          });
        }
      }
    }
  }
  const gameTotal = Object.values(teamScores).length >= 2
    ? Object.values(teamScores).reduce((sum, value) => sum + value, 0) : undefined;
  return {
    gameId, state: stateText === "pre" || stateText === "in" || stateText === "post" ? stateText : "unknown",
    completed, cancelled, postponed, teamScores, gameTotal, players,
  };
}

function evaluatePick(pick: SavedPick, game: GameResult) {
  if (game.cancelled || game.postponed) return { result: "void" as const, reason: game.cancelled ? "Spiel abgesagt" : "Spiel verschoben" };
  if (!game.completed) return { result: "offen" as const };
  let actual: number | undefined;
  if (pick.market === "WINNER" || pick.market === "HANDICAP") {
    const selectedTeam = String(pick.teamAbbreviation ?? "").toUpperCase();
    const selectedScore = game.teamScores[selectedTeam];
    const opponentScore = Object.entries(game.teamScores)
      .find(([abbreviation]) => abbreviation !== selectedTeam)?.[1];
    if (!selectedTeam || selectedScore === undefined || opponentScore === undefined) {
      return { result: "offen" as const, reason: "Team-Ergebnisdaten fehlen bei ESPN" };
    }
    const margin = selectedScore - opponentScore;
    if (pick.market === "WINNER") {
      if (margin === 0) return { result: "push" as const, actualValue: margin };
      return { result: margin > 0 ? "gewonnen" as const : "verloren" as const, actualValue: margin };
    }
    // Handicap-Linie aus Sicht des ausgewählten Teams: -4,5 erfordert
    // einen Sieg mit mindestens fünf Punkten; +4,5 erlaubt vier Punkte Rückstand.
    const adjustedMargin = margin + Number(pick.line);
    if (adjustedMargin === 0) return { result: "push" as const, actualValue: adjustedMargin };
    return { result: adjustedMargin > 0 ? "gewonnen" as const : "verloren" as const, actualValue: adjustedMargin };
  }
  if (pick.market === "PTS" || pick.market === "REB" || pick.market === "AST" || pick.market === "DD" || pick.market === "TD") {
    // Zuerst über die ESPN-ID zuordnen. Falls die gespeicherte App-ID aus
    // einer anderen Datenquelle stammt, zusätzlich den Spielernamen verwenden.
    const wantedId = String(pick.playerId ?? "");
    const wantedName = norm(pick.playerName);
    const player = game.players.find((item) => wantedId && item.playerId === wantedId)
      ?? (wantedName
        ? game.players.find((item) => norm(item.playerName) === wantedName)
        : undefined);
    if (!player) return {
      result: "offen" as const,
      reason: `Spielerstatistik fehlt bei ESPN (${pick.playerName || pick.playerId || "Spieler nicht zugeordnet"})`,
    };
    if (player.didNotPlay) return { result: "void" as const, reason: "Spieler hat nicht gespielt" };
    if (pick.market === "DD" || pick.market === "TD") {
      const doubleDigit = ["PTS", "REB", "AST", "BLK", "STL"].filter((key) => (player.stats[key] ?? 0) >= 10).length;
      actual = pick.market === "DD" ? Number(doubleDigit >= 2) : Number(doubleDigit >= 3);
    } else actual = player.stats[pick.market];
  } else if (pick.market === "TEAM") actual = game.teamScores[String(pick.teamAbbreviation ?? (pick.type === "Team" ? (pick as any).name : "") ?? "").toUpperCase()];
  else if (pick.market === "TOTAL") actual = game.gameTotal;
  if (actual === undefined) return { result: "offen" as const, reason: "Ergebnisdaten fehlen bei ESPN" };
  const over = String(pick.direction).toUpperCase() === "OVER";

  // CourtVision-Regel: OVER gewinnt bereits bei Erreichen der Linie.
  // UNDER bleibt strikt darunter; bei exakt gleicher Zahl gibt es weiterhin PUSH.
  if (actual === pick.line) {
    return over
      ? { result: "gewonnen" as const, actualValue: actual }
      : { result: "push" as const, actualValue: actual };
  }

  const won = over ? actual > pick.line : actual < pick.line;
  return { result: won ? "gewonnen" as const : "verloren" as const, actualValue: actual };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const picks = asArray(body?.picks) as SavedPick[];
    const gameIds = Array.from(new Set(picks.map((pick) => String(pick.gameId ?? "")).filter(Boolean)));
    if (!gameIds.length) return NextResponse.json({ games: {} });
    const settled = await Promise.all(gameIds.map(async (id) => [id, await getGame(id)] as const));
    const games = Object.fromEntries(settled);
    const evaluations = picks.map((pick) => ({ pickId: pick.id, gameId: pick.gameId, ...evaluatePick(pick, games[pick.gameId]) }));
    return NextResponse.json({ games: Object.fromEntries(Object.entries(games).map(([id, game]) => [id, {
      state: game.state, completed: game.completed, cancelled: game.cancelled, postponed: game.postponed,
    }])), evaluations, checkedAt: new Date().toISOString() });
  } catch (error) {
    console.error("CourtVision-Abrechnung fehlgeschlagen:", error);
    return NextResponse.json({ error: "ESPN-Ergebnisse konnten nicht geladen werden." }, { status: 502 });
  }
}
