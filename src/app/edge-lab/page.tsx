import Link from "next/link";
import OddsPanel from "./OddsPanel";
import { getUpcomingGames, getPlayerSeasonStats, getGameForecasts } from "@/lib/nba/provider";
import { buildEdgeAnalysis } from "@/lib/nba/edge-engine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Stat = { projection: number; volatility: number; sample: number; overAtProjection: number; underAtProjection: number };
type Player = { playerId: string; playerName: string; team: string; opponent: string; expectedMinutes: number; confidence: string; injuryStatus?: string; dataWarnings: string[]; stats: Record<string, Stat> };
type Game = { matchup: string; homePoints: number; awayPoints: number; totalPoints: number; homeWinProbability: number; awayWinProbability: number; confidence: string };
type Analysis = { generatedAt: string; model: string; players: Player[]; games: Game[]; notes: string[] };

async function load(): Promise<Analysis | null> {
  try {
    const games = await getUpcomingGames();
    const players = await getPlayerSeasonStats(games);
    const forecasts = await getGameForecasts(games, players);
    return buildEdgeAnalysis(games, forecasts);
  } catch (error) {
    console.error("CourtEdge Analysis Lab page load failed:", error);
    return null;
  }
}

const fmt = (value: number) => value.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const statKeys = ["points", "rebounds", "assists", "threes", "pra"];
const statLabels: Record<string, string> = { points: "PTS", rebounds: "REB", assists: "AST", threes: "3PM", pra: "PRA" };

export default async function EdgeLabPage() {
  const data = await load();
  return (
    <main style={{ minHeight: "100vh", background: "#080d12", color: "#eef4f1", padding: "14px 12px", fontFamily: "Arial,sans-serif" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <Link href="/" style={{ color: "#91cfa9", textDecoration: "none", fontSize: 12 }}>← CourtEdge</Link>
          <span style={{ color: "#83d5a0", fontSize: 10, fontWeight: 800, letterSpacing: 1.2 }}>NBA ANALYSIS LAB</span>
        </div>
        <OddsPanel />
        {!data ? (
          <section style={{ padding: 14, background: "#111b20", border: "1px solid #33443b", borderRadius: 12, fontSize: 13 }}>
            Die statistische Prognose ist momentan nicht verfügbar. Bitte später erneut laden.
          </section>
        ) : (
          <>
            <section style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "10px 12px", background: "#101a1e", border: "1px solid #263b32", borderRadius: 10, margin: "12px 0" }}>
              <strong style={{ fontSize: 12 }}>{data.model}</strong>
              <span style={{ color: "#9eafa7", fontSize: 10 }}>Stand {new Date(data.generatedAt).toLocaleString("de-DE")}</span>
            </section>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, margin: "14px 0 8px" }}>
              <h2 style={{ fontSize: 19, margin: 0 }}>Spiel-Prognosen</h2>
              <span style={{ color: "#9eafa7", fontSize: 11 }}>{data.games.length} Spiele</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 8 }}>
              {data.games.map((game, index) => (
                <article key={index} style={{ background: "#101a1e", border: "1px solid #263b32", borderRadius: 10, padding: 11 }}>
                  <strong style={{ fontSize: 12 }}>{game.matchup}</strong>
                  <div style={{ fontSize: 21, fontWeight: 800, margin: "7px 0" }}>{fmt(game.awayPoints)} : {fmt(game.homePoints)}</div>
                  <div style={{ color: "#b4c1ba", fontSize: 11 }}>Siegchance {fmt(game.awayWinProbability)}% / {fmt(game.homeWinProbability)}%</div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 6, fontSize: 11 }}>
                    <span>Gesamt {fmt(game.totalPoints)}</span>
                    <span style={{ color: "#9eafa7" }}>{game.confidence}</span>
                  </div>
                </article>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, margin: "18px 0 8px" }}>
              <h2 style={{ fontSize: 19, margin: 0 }}>Spieler-Prognosen</h2>
              <span style={{ color: "#9eafa7", fontSize: 11 }}>{data.players.length} Spieler</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 8 }}>
              {data.players.map((player) => (
                <article key={player.playerId} style={{ background: "#101a1e", border: "1px solid #263b32", borderRadius: 10, padding: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{player.playerName}</strong>
                    <span style={{ color: "#83d5a0", fontSize: 10 }}>{player.confidence}</span>
                  </div>
                  <div style={{ color: "#9eafa7", fontSize: 10, marginTop: 3 }}>{player.team} vs. {player.opponent} · {fmt(player.expectedMinutes)} Min.</div>
                  {player.injuryStatus && <div style={{ color: "#e6c98a", fontSize: 10, marginTop: 4 }}>{player.injuryStatus}</div>}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 5, marginTop: 9 }}>
                    {statKeys.map((key) => (
                      <div key={key} style={{ background: "#0a1216", borderRadius: 6, padding: "7px 4px", textAlign: "center" }}>
                        <div style={{ color: "#8fa198", fontSize: 9 }}>{statLabels[key]}</div>
                        <strong style={{ fontSize: 12 }}>{fmt(player.stats[key]?.projection ?? 0)}</strong>
                      </div>
                    ))}
                  </div>
                  {player.dataWarnings.length > 0 && <div style={{ color: "#e6c98a", fontSize: 10, marginTop: 7 }}>{player.dataWarnings.join(" · ")}</div>}
                </article>
              ))}
            </div>
            <p style={{ color: "#8fa198", fontSize: 10, margin: "14px 2px" }}>Experimentelle Modellwerte, noch nicht historisch kalibriert. Keine Wettempfehlung.</p>
          </>
        )}
      </div>
    </main>
  );
}
