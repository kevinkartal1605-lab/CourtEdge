import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { getGame, asArray, norm, type GameResult } from "@/lib/nba/espn-game";

type SavedPick = {
  sport?: "soccer" | "nhl" | "nfl"; league?: string;
  id: string; gameId: string; playerId?: string; playerName?: string; teamAbbreviation?: string;
  type: string; market?: string; direction: string; line: number;
  period?: "q1" | "q2" | "q3" | "q4" | "h1" | "h2"; threeWay?: boolean; draw?: boolean;
};
const SEG: Record<string, number[]> = { q1: [0], q2: [1], q3: [2], q4: [3], h1: [0, 1], h2: [2, 3] };

function evaluatePick(pick: SavedPick, game: GameResult) {
  if (game.cancelled || game.postponed) return { result: "void" as const, reason: game.cancelled ? "Spiel abgesagt" : "Spiel verschoben" };
  if (!game.completed) return { result: "offen" as const };
  let actual: number | undefined;
  if (pick.period) {
    // Viertel/Halbzeit: Punkte aus den Viertel-Ergebnissen (Verlängerung zählt nicht)
    const idx = SEG[pick.period] ?? [];
    const q = game.teamQuarters ?? {};
    const teamsQ = Object.keys(q);
    if (teamsQ.length !== 2) return { result: "offen" as const, reason: "Viertel-Ergebnisse fehlen bei ESPN" };
    const seg = (abbr: string) => idx.reduce((a, i) => a + (q[abbr]?.[i] ?? 0), 0);
    const total = seg(teamsQ[0]) + seg(teamsQ[1]);
    if (pick.market === "TOTAL") actual = total;
    else if (pick.draw) {
      const tie = seg(teamsQ[0]) === seg(teamsQ[1]);
      return { result: tie ? "gewonnen" as const : "verloren" as const, actualValue: seg(teamsQ[0]) - seg(teamsQ[1]) };
    } else {
      const own = String(pick.teamAbbreviation ?? "").toUpperCase();
      const other = teamsQ.find((x) => x !== own);
      if (!q[own] || !other) return { result: "offen" as const, reason: "Team nicht in den Viertel-Ergebnissen" };
      const margin = seg(own) - seg(other);
      if (pick.market === "TEAM") actual = seg(own);
      else if (pick.market === "WINNER") {
        if (margin === 0) return pick.threeWay ? { result: "verloren" as const, actualValue: 0 } : { result: "push" as const, actualValue: 0 };
        return { result: margin > 0 ? "gewonnen" as const : "verloren" as const, actualValue: margin };
      } else if (pick.market === "HANDICAP") {
        const adj = margin + Number(pick.line);
        if (adj === 0) return { result: "push" as const, actualValue: adj };
        return { result: adj > 0 ? "gewonnen" as const : "verloren" as const, actualValue: adj };
      }
    }
    if (actual === undefined) return { result: "offen" as const, reason: "Markt unbekannt" };
    const over = String(pick.direction).toUpperCase() === "OVER";
    if (actual === pick.line) return over ? { result: "gewonnen" as const, actualValue: actual } : { result: "push" as const, actualValue: actual };
    return { result: (over ? actual > pick.line : actual < pick.line) ? "gewonnen" as const : "verloren" as const, actualValue: actual };
  }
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
  if (pick.market === "MOST_PTS" || pick.market === "MOST_REB" || pick.market === "MOST_AST") {
    // Die meisten Punkte/Rebounds/Assists im Spiel: Bestwert aller Spieler beider Teams
    const key = pick.market.slice(5);
    const wantedId = String(pick.playerId ?? ""), wantedName = norm(pick.playerName);
    const player = game.players.find((item) => (wantedId && item.playerId === wantedId) || (wantedName && norm(item.playerName) === wantedName));
    if (!player || player.didNotPlay) return { result: "void" as const, reason: "Spieler hat nicht gespielt" };
    const own = player.stats[key] ?? 0;
    const best = Math.max(...game.players.filter((item) => !item.didNotPlay).map((item) => item.stats[key] ?? 0));
    const tied = game.players.filter((item) => !item.didNotPlay && (item.stats[key] ?? 0) === best).length;
    if (own < best) return { result: "verloren" as const, actualValue: own, reason: `Bestwert ${best}` };
    return { result: "gewonnen" as const, actualValue: own, reason: tied > 1 ? `geteilt mit ${tied - 1} (Quote wird geteilt)` : undefined };
  }
  if (pick.market === "PTS" || pick.market === "REB" || pick.market === "AST" || pick.market === "3PM" || pick.market === "PRA" || pick.market === "DD" || pick.market === "TD") {
    // Zuerst über die ESPN-ID zuordnen. Falls die gespeicherte App-ID aus
    // einer anderen Datenquelle stammt, zusätzlich den Spielernamen verwenden.
    const wantedId = String(pick.playerId ?? "");
    const wantedName = norm(pick.playerName);
    const player = game.players.find((item) => wantedId && item.playerId === wantedId)
      ?? (wantedName
        ? game.players.find((item) => norm(item.playerName) === wantedName)
        : undefined);
    if (!player) {
      // Beendetes Spiel, Spieler steht nicht im Boxscore, ist aber verletzt/abwesend gemeldet:
      // er hat nicht gespielt -> Tipp ungültig statt ewig „offen“.
      const missing = (game.absent ?? []).find((item) => (wantedId && item.playerId === wantedId) || (wantedName && norm(item.playerName) === wantedName));
      if (missing) return { result: "void" as const, reason: `Spieler hat nicht gespielt${missing.status ? ` (${missing.status})` : ""}` };
    }
    if (!player) return {
      result: "offen" as const,
      reason: `Spielerstatistik fehlt bei ESPN (${pick.playerName || pick.playerId || "Spieler nicht zugeordnet"})`,
    };
    if (player.didNotPlay) return { result: "void" as const, reason: "Spieler hat nicht gespielt" };
    if (pick.market === "DD" || pick.market === "TD") {
      const doubleDigit = ["PTS", "REB", "AST", "BLK", "STL"].filter((key) => (player.stats[key] ?? 0) >= 10).length;
      actual = pick.market === "DD" ? Number(doubleDigit >= 2) : Number(doubleDigit >= 3);
      // Ja/Nein-Markt: nicht über die Linie vergleichen – bei Linie 0 wäre
      // sonst auch „kein Double-Double“ (0 = 0) als gewonnen gewertet worden.
      const yes = actual === 1;
      const won = String(pick.direction).toUpperCase() === "UNDER" ? !yes : yes;
      return { result: won ? "gewonnen" as const : "verloren" as const, actualValue: actual };
    } else if (pick.market === "PRA") {
      // Punkte + Rebounds + Assists
      actual = (player.stats.PTS ?? 0) + (player.stats.REB ?? 0) + (player.stats.AST ?? 0);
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

/** Endergebnis eines Spiels aus Fußball/Eishockey/NFL (für den Spieltag-Zettel) */
async function getOtherGame(sport: "soccer" | "nhl" | "nfl", league: string | undefined, id: string): Promise<GameResult> {
  const path = sport === "soccer" ? `soccer/${league ?? "ger.1"}` : sport === "nhl" ? "hockey/nhl" : "football/nfl";
  const empty: GameResult = { gameId: id, state: "unknown", completed: false, cancelled: false, postponed: false, teamScores: {}, players: [] };
  const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/summary?event=${encodeURIComponent(id)}`);
  if (!res.ok) return empty;
  const data: any = await res.json();
  const comp = data?.header?.competitions?.[0];
  const st = comp?.status?.type ?? {};
  const teamScores: Record<string, number> = {};
  for (const c of comp?.competitors ?? []) {
    const n = Number(c?.score);
    if (Number.isFinite(n)) teamScores[String(c?.team?.abbreviation ?? "").toUpperCase()] = n;
  }
  const name = String(st.name ?? "");
  return { ...empty, state: (st.state ?? "unknown"), completed: Boolean(st.completed), cancelled: name.includes("CANCELED"), postponed: name.includes("POSTPONED"), teamScores };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const picks = asArray(body?.picks) as SavedPick[];
    const gameIds = Array.from(new Set(picks.map((pick) => String(pick.gameId ?? "")).filter(Boolean)));
    if (!gameIds.length) return NextResponse.json({ games: {} });
    const other = new Map(picks.filter((p) => p.sport).map((p) => [String(p.gameId), p]));
    const settled = await Promise.all(gameIds.map(async (id) => {
      const o = other.get(id);
      return [id, o?.sport && ["soccer", "nhl", "nfl"].includes(o.sport) ? await getOtherGame(o.sport, o.league, id) : await getGame(id)] as const;
    }));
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
