import {
  DEMO_COMBINED_PICKS,
  DEMO_FORECASTS,
  DEMO_GAMES,
  DEMO_PERFORMANCE,
} from "./demo-data";
import type {
  DashboardData,
  NbaDataProvider,
  NbaGame,
  PredictionEngine,
} from "./types";

export class DemoNbaDataProvider implements NbaDataProvider {
  async getGames(): Promise<NbaGame[]> {
    return DEMO_GAMES;
  }
}

export class DemoPredictionEngine implements PredictionEngine {
  async forecast(games: NbaGame[]) {
    const gameIds = new Set(games.map((game) => game.id));
    return DEMO_FORECASTS.filter((forecast) => gameIds.has(forecast.gameId));
  }
}

/**
 * Composition root for the demo dashboard. Replace either adapter with a
 * verified provider or an independent prediction engine when those exist.
 */
export async function getDemoDashboardData(): Promise<DashboardData> {
  const dataProvider = new DemoNbaDataProvider();
  const predictionEngine = new DemoPredictionEngine();
  const games = await dataProvider.getGames();
  const forecasts = await predictionEngine.forecast(games);

  return {
    games,
    forecasts,
    combinedPicks: DEMO_COMBINED_PICKS,
    performance: DEMO_PERFORMANCE,
    demoMode: true,
  };
}
