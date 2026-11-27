export type RiskLevel = "low" | "medium" | "high";
export type DataQuality = "low" | "medium" | "high";
export type PickMarket = "points" | "rebounds" | "assists" | "double-double" | "triple-double" | "team-points" | "game-total";
export type InjuryStatus = "OUT" | "DOUBTFUL" | "QUESTIONABLE" | "PROBABLE" | "AVAILABLE" | "GTD";

export interface Team { id: string; abbreviation: string; name: string; city: string; }
export interface NbaGame { id: string; date?: string; homeTeam: Team; awayTeam: Team; source: "demo" | "live"; status?: "scheduled" | "live" | "completed"; }
export interface ShootingStats {
  fieldGoalsMadePerGame?: number; fieldGoalsAttemptedPerGame?: number; fieldGoalPercentage?: number;
  threePointersMadePerGame?: number; threePointersAttemptedPerGame?: number; threePointPercentage?: number;
  freeThrowsMadePerGame?: number; freeThrowsAttemptedPerGame?: number; freeThrowPercentage?: number;
}
export interface PlayerSeasonStat extends ShootingStats {
  id: string; playerName: string; teamAbbreviation: string; pointsPerGame: number; reboundsPerGame: number; assistsPerGame: number; minutesPerGame: number; gamesPlayed: number;
}
export interface PlayerGameStat extends ShootingStats {
  date: string; opponent: string; opponentAbbreviation?: string; homeAway?: "home" | "away"; points: number; rebounds: number; assists: number;
}
export interface PlayerAvailability {
  playerId: string; playerName: string; teamAbbreviation: string; status: InjuryStatus;
  reason?: string; updatedAt?: string; expectedMinutes?: number; source?: string;
}
export interface PlayerProjection extends ShootingStats {
  id: string; playerName: string; teamAbbreviation: string;
  pointsLine: number; seasonAverage: number; last5Average: number; last10Average: number; last15Average: number;
  reboundsSeasonAverage: number; reboundsLast15Average: number; assistsSeasonAverage: number; assistsLast15Average: number;
  last15Games: number; recentGames: PlayerGameStat[]; seasonPoints: number[]; homeAverage: number | null; awayAverage: number | null;
  trend: "up" | "down" | "stable"; minutesPerGame: number; expectedMinutes: number; gamesPlayed: number;
  opponentPointsAllowedAverage?: number; opponentDefenseFactor?: number; uncertaintyRange: number; dataQuality: DataQuality;
  injury?: PlayerAvailability;
}
export interface TeamPointsProjection {
  teamId: string; teamAbbreviation: string; opponentAbbreviation: string; projectedPoints: number;
  pointsScoredAverage: number; pointsAllowedAverage: number; recentGames: number; recentPoints?: number[];
  homeAverage: number | null; awayAverage: number | null; trend: "up" | "down" | "stable";
}
export interface GameForecast {
  gameId: string; homeWinProbability: number; awayWinProbability: number;
  playerProjections: PlayerProjection[]; teamPointsProjections?: TeamPointsProjection[];
  injuries?: PlayerAvailability[]; projectedTotalPoints?: number;
}
export interface CombinedPick { id: string; title: string; legs: string[]; hitProbability: number; risk: RiskLevel; value: number; }
export interface PerformanceSnapshot { hitRate: number; settledPredictions: number; averageValue: number; note: string; }
export interface TeamGameSummary {
  date: string; opponentId: string; opponentName: string; opponentAbbreviation: string;
  pointsScored: number; pointsAllowed: number; homeAway: "home" | "away"; result: "W" | "L";
}
export interface TeamSeasonStat {
  team: Team; games: TeamGameSummary[]; pointsScoredAverage: number; pointsAllowedAverage: number;
  homeAverage: number | null; awayAverage: number | null;
}
export interface DashboardData {
  games: NbaGame[]; forecasts: GameForecast[]; combinedPicks: CombinedPick[]; performance: PerformanceSnapshot;
  demoMode: boolean; playerStats?: PlayerSeasonStat[]; teamStats?: TeamSeasonStat[];
}
export interface NbaDataProvider { getGames(): Promise<NbaGame[]>; }
export interface PredictionEngine { forecast(games: NbaGame[]): Promise<GameForecast[]>; }
