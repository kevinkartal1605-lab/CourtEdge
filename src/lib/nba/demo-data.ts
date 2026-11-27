
import type {
  CombinedPick,
  GameForecast,
  NbaGame,
  PerformanceSnapshot,
} from "./types";

export const DEMO_GAMES: NbaGame[] = [
  {
    id: "demo-game-1",
    awayTeam: {
      id: "bos",
      abbreviation: "BOS",
      name: "Celtics",
      city: "Boston",
    },
    homeTeam: {
      id: "den",
      abbreviation: "DEN",
      name: "Nuggets",
      city: "Denver",
    },
    source: "demo",
  },
  {
    id: "demo-game-2",
    awayTeam: {
      id: "gsw",
      abbreviation: "GSW",
      name: "Warriors",
      city: "Golden State",
    },
    homeTeam: {
      id: "mil",
      abbreviation: "MIL",
      name: "Bucks",
      city: "Milwaukee",
    },
    source: "demo",
  },
  {
    id: "demo-game-3",
    awayTeam: {
      id: "dal",
      abbreviation: "DAL",
      name: "Mavericks",
      city: "Dallas",
    },
    homeTeam: {
      id: "pho",
      abbreviation: "PHX",
      name: "Suns",
      city: "Phoenix",
    },
    source: "demo",
  },
];

export const DEMO_FORECASTS: GameForecast[] = [
  {
    gameId: "demo-game-1",
    awayWinProbability: 0.46,
    homeWinProbability: 0.54,
    playerProjections: [],
  },
  {
    gameId: "demo-game-2",
    awayWinProbability: 0.48,
    homeWinProbability: 0.52,
    playerProjections: [],
  },
  {
    gameId: "demo-game-3",
    awayWinProbability: 0.43,
    homeWinProbability: 0.57,
    playerProjections: [],
  },
];

export const DEMO_COMBINED_PICKS: CombinedPick[] = [];

export const DEMO_PERFORMANCE: PerformanceSnapshot = {
  hitRate: 0,
  settledPredictions: 0,
  averageValue: 0,
  note:
    "Noch keine echten Prognoseergebnisse vorhanden. Die Auswertung beginnt mit den ersten abgeschlossenen Spielen.",
};
