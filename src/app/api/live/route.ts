import { NextResponse } from "next/server";

import { ESPN_API, asArray, getGame, norm, statNumber, type GameResult, type LiveTeam } from "@/lib/nba/espn-game";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LivePickInput = {
  id: string; gameId: string; playerId?: string; playerName?: string; teamAbbreviation?: string;
  type?: string; market?: string; direction?: string; line?: number;
};

type LiveGame = {
  id: string; state: GameResult["state"]; detail?: string; startTime?: string; teams: LiveTeam[];
};

export type LivePickStatus = {
  pickId: string; gameId: string;
  /** pre = noch nicht gestartet, running = läuft, hit = schon sicher durch, lost = schon verloren, won/void = Endstand */
  status: "pre" | "running" | "hit" | "lost" | "won" | "void" | "unknown";
  current?: number; target?: number; detail?: string; note?: string;
};

// Scoreboard 20 Sekunden zwischenspeichern: Alle offenen Tabs teilen sich dann
// einen ESPN-Aufruf statt alle 30 Sekunden jeweils einen eigenen.
const SCOREBOARD_TTL_MS = 20_000;
let scoreboardCache: { expires: number; promise: Promise<LiveGame[]> } | null = null;

function loadScoreboard(): Promise<LiveGame[]> {
  if (scoreboardCache && scoreboardCache.expires > Date.now()) return scoreboardCache.promise;
  const promise = fetchScoreboard().catch((error) => { scoreboardCache = null; throw error; });
  scoreboardCache = { expires: Date.now() + SCOREBOARD_TTL_MS, promise };
  return promise;
}

async function fetchScoreboard(): Promise<LiveGame[]> {
  const response = await fetch(`${ESPN_API}/scoreboard`, { headers: { accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`ESPN Scoreboard ${response.status}`);
  const data: any = await response.json();
  return asArray(data?.events).map((event: any): LiveGame => {
    const competition = event?.competitions?.[0];
    const state = String(competition?.status?.type?.state ?? event?.status?.type?.state ?? "unknown").toLowerCase();
    return {
      id: String(event?.id ?? ""),
      state: state === "pre" || state === "in" || state === "post" ? state : "unknown",
      detail: competition?.status?.type?.shortDetail ?? event?.status?.type?.shortDetail,
      startTime: competition?.date ?? event?.date,
      teams: asArray(competition?.competitors).map((c: any): LiveTeam => ({
        abbreviation: String(c?.team?.abbreviation ?? "").toUpperCase(),
        name: String(c?.team?.displayName ?? c?.team?.name ?? ""),
        logo: c?.team?.logo ?? c?.team?.logos?.[0]?.href,
        score: statNumber(c?.score),
        homeAway: c?.homeAway === "home" ? "home" : "away",
      })),
    };
  });
}

function liveStatus(pick: LivePickInput, game: GameResult): LivePickStatus {
  const base = { pickId: pick.id, gameId: pick.gameId, detail: game.detail };
  if (game.cancelled || game.postponed) return { ...base, status: "void", note: game.cancelled ? "Spiel abgesagt" : "Spiel verschoben" };
  if (game.state === "pre") return { ...base, status: "pre" };
  const finished = game.completed || game.state === "post";
  const line = Number(pick.line ?? 0);
  const market = String(pick.market ?? "").toUpperCase();
  const over = String(pick.direction ?? "").toUpperCase() !== "UNDER";

  // Sieger / Handicap: aktueller Vorsprung des gewählten Teams
  if (market === "WINNER" || market === "HANDICAP") {
    const team = String(pick.teamAbbreviation ?? "").toUpperCase();
    const own = game.teamScores[team];
    const opp = Object.entries(game.teamScores).find(([abbr]) => abbr !== team)?.[1];
    if (own === undefined || opp === undefined) return { ...base, status: "unknown", note: "Spielstand fehlt" };
    const margin = own - opp + (market === "HANDICAP" ? line : 0);
    if (finished) return { ...base, status: margin > 0 ? "won" : "lost", current: own - opp };
    return { ...base, status: "running", current: own - opp, note: margin > 0 ? "vorne" : margin === 0 ? "gleichauf" : "hinten" };
  }

  let current: number | undefined;
  let target = line;
  if (market === "TEAM") current = game.teamScores[String(pick.teamAbbreviation ?? "").toUpperCase()];
  else if (market === "TOTAL") current = game.gameTotal;
  else if (["PTS", "REB", "AST", "3PM", "DD", "TD"].includes(market)) {
    const wantedId = String(pick.playerId ?? "");
    const wantedName = norm(pick.playerName);
    const player = game.players.find((p) => wantedId && p.playerId === wantedId)
      ?? (wantedName ? game.players.find((p) => norm(p.playerName) === wantedName) : undefined);
    if (!player) return { ...base, status: finished ? "unknown" : "running", note: "Noch keine Spielerwerte" };
    if (finished && player.didNotPlay) return { ...base, status: "void", note: "Hat nicht gespielt" };
    if (market === "DD" || market === "TD") {
      const cats = ["PTS", "REB", "AST", "BLK", "STL"].filter((key) => (player.stats[key] ?? 0) >= 10).length;
      current = cats;
      target = market === "DD" ? 2 : 3;
      if (current >= target) return { ...base, status: finished ? "won" : "hit", current, target };
      return { ...base, status: finished ? "lost" : "running", current, target,
        note: `PTS ${player.stats.PTS ?? 0} · REB ${player.stats.REB ?? 0} · AST ${player.stats.AST ?? 0}` };
    }
    current = player.stats[market] ?? 0;
  }
  if (current === undefined) return { ...base, status: "unknown", note: "Keine Live-Daten" };

  if (over) {
    // OVER gilt mit Erreichen der Linie als getroffen (wie in der Abrechnung).
    if (current >= line) return { ...base, status: finished ? "won" : "hit", current, target };
    return { ...base, status: finished ? "lost" : "running", current, target };
  }
  if (current > line) return { ...base, status: "lost", current, target };
  return { ...base, status: finished ? "won" : "running", current, target };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const picks = asArray(body?.picks) as LivePickInput[];
    const boxscoreId = typeof body?.boxscore === "string" && body.boxscore ? body.boxscore : null;
    const [games, details] = await Promise.all([
      loadScoreboard().catch((error) => { console.warn("Live-Scoreboard nicht verfügbar:", error); return [] as LiveGame[]; }),
      Promise.allSettled(
        Array.from(new Set([...picks.map((pick) => String(pick.gameId ?? "")), ...(boxscoreId ? [boxscoreId] : [])].filter(Boolean)))
          .map(async (id) => [id, await getGame(id)] as const)
      ),
    ]);
    const byGame = new Map<string, GameResult>();
    details.forEach((item) => { if (item.status === "fulfilled") byGame.set(item.value[0], item.value[1]); });
    const pickStatus = picks.map((pick): LivePickStatus => {
      const game = byGame.get(String(pick.gameId));
      return game ? liveStatus(pick, game) : { pickId: pick.id, gameId: pick.gameId, status: "unknown", note: "Spiel bei ESPN nicht gefunden" };
    });
    const boxGame = boxscoreId ? byGame.get(boxscoreId) : undefined;
    const boxscore = boxGame ? {
      gameId: boxGame.gameId, state: boxGame.state, detail: boxGame.detail, teams: boxGame.teams ?? [],
      players: boxGame.players
        .filter((player) => !player.didNotPlay && ((player.stats.MIN ?? 0) > 0 || (player.stats.PTS ?? 0) + (player.stats.REB ?? 0) + (player.stats.AST ?? 0) > 0))
        .map((player) => ({ id: player.playerId, name: player.playerName, team: player.teamAbbreviation, starter: player.starter, onCourt: player.onCourt, ...player.stats })),
    } : null;
    return NextResponse.json({ games, picks: pickStatus, boxscore, updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Live-Daten fehlgeschlagen:", error);
    return NextResponse.json({ error: "Live-Daten konnten nicht geladen werden." }, { status: 502 });
  }
}
