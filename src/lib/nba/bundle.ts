/**
 * Alle ESPN-Daten, die das Analyse-Lab braucht, in einem Paket.
 *
 * Auf Cloudflare darf ein Seitenaufruf im Gratis-Tarif nur 50 externe Anfragen
 * stellen – das Laden von Kadern, Verletzungen und Spieler-Spielprotokollen
 * braucht aber Hunderte. Darum baut eine GitHub Action dieses Paket regelmäßig
 * (scripts/build-snapshot.ts) und legt es im Cloudflare-KV-Speicher ab.
 * Die App liest dann nur noch dieses eine Paket.
 */
import { getUpcomingGames, getPlayerSeasonStats, getGameForecasts } from "./provider";
import type { GameForecast, NbaGame } from "./types";

export type EspnBundle = {
  generatedAt: string;
  games: NbaGame[];
  playerCount: number;
  forecasts: GameForecast[];
};

export const ESPN_SNAPSHOT_KEY = "espn-snapshot";

export async function loadEspnBundle(): Promise<EspnBundle> {
  const scheduled = (await getUpcomingGames()).filter((game) => game.status === "scheduled");
  // Nur den nächsten anstehenden NBA-Spieltag laden, nicht die komplette 7-Tage-Vorschau.
  const nextDate = scheduled
    .map((game) => (game.date ? new Date(game.date).toISOString().slice(0, 10) : ""))
    .filter(Boolean)
    .sort()[0];
  const games = nextDate
    ? scheduled.filter((game) => game.date && new Date(game.date).toISOString().slice(0, 10) === nextDate)
    : [];
  const players = await getPlayerSeasonStats(games);
  const forecasts = await getGameForecasts(games, players);

  return {
    generatedAt: new Date().toISOString(),
    games,
    playerCount: players.length,
    // Nur die Felder, die das Analyse-Lab wirklich nutzt – hält das Paket klein,
    // damit Cloudflare es im Gratis-Tarif schnell genug einlesen kann.
    forecasts: forecasts.map((forecast) => ({
      gameId: forecast.gameId,
      homeWinProbability: forecast.homeWinProbability,
      awayWinProbability: forecast.awayWinProbability,
      teamPointsProjections: (forecast.teamPointsProjections ?? []).map((team) => ({
        teamId: team.teamId,
        teamAbbreviation: team.teamAbbreviation,
        opponentAbbreviation: team.opponentAbbreviation,
        projectedPoints: team.projectedPoints,
      })),
      playerProjections: forecast.playerProjections.map((player) => ({
        id: player.id,
        playerName: player.playerName,
        teamAbbreviation: player.teamAbbreviation,
        seasonAverage: player.seasonAverage,
        expectedMinutes: player.expectedMinutes,
        injury: player.injury ? { status: player.injury.status } : undefined,
        recentGames: (player.recentGames ?? []).slice(0, 15).map((game) => ({
          points: game.points,
          rebounds: game.rebounds,
          assists: game.assists,
        })),
      })),
    })) as unknown as GameForecast[],
  };
}
