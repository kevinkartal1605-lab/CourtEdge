import { NextResponse } from "next/server";
import { getGame } from "@/lib/nba/espn-game";

export const dynamic = "force-dynamic";

/** Ergebnis eines NBA-Spiels: Endstand und Spielerwerte (für die Auswertung der Prognosen) */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("gameId") ?? "";
  if (!/^\d{1,14}$/.test(id)) return NextResponse.json({ error: "gameId fehlt" }, { status: 400 });
  try {
    const g = await getGame(id);
    return NextResponse.json({
      state: g.state, teamScores: g.teamScores, teamQuarters: g.teamQuarters, total: g.gameTotal,
      players: g.players.filter((p) => !p.didNotPlay).map((p) => ({
        id: p.playerId, name: p.playerName, team: p.teamAbbreviation,
        PTS: p.stats.PTS ?? 0, REB: p.stats.REB ?? 0, AST: p.stats.AST ?? 0, "3PM": p.stats["3PM"] ?? 0, BLK: p.stats.BLK ?? 0, STL: p.stats.STL ?? 0,
      })),
    }, { headers: { "Cache-Control": g.state === "post" ? "public, max-age=3600" : "no-store" } });
  } catch {
    return NextResponse.json({ error: "nicht verfügbar" }, { status: 502 });
  }
}
