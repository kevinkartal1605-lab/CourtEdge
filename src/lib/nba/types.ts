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
  /** ESPN-Position, z. B. "G", "F", "C", "PG", "F-C" */
  position?: string;
}
export interface PlayerGameStat extends ShootingStats {
  date: string; opponent: string; opponentAbbreviation?: string; homeAway?: "home" | "away"; points: number; rebounds: number; assists: number;
  /** gespielte Minuten in dem Spiel */
  minutes?: number;
  /** Wichtige Mitspieler, die in diesem Spiel gefehlt haben (Nachnamen) */
  without?: string[];
}
/** Punkte eines Spielers mit und ohne einen wichtigen Mitspieler (diese Saison) */
export interface WithoutSplit {
  id: string; name: string;
  /** Spiele ohne ihn und Punkte-Schnitt darin */
  games: number; points: number;
  /** Spiele mit ihm und Punkte-Schnitt darin */
  withGames: number; withPoints: number;
  /** Minuten-Schnitt ohne / mit ihm */
  minutes?: number; withMinutes?: number;
  /** Status, falls er im anstehenden Spiel fehlt (OUT, DOUBTFUL …) */
  today?: InjuryStatus;
}
export interface PlayerAvailability {
  playerId: string; playerName: string; teamAbbreviation: string; status: InjuryStatus;
  reason?: string; updatedAt?: string; expectedMinutes?: number; source?: string;
  injuryType?: string; injuryDetail?: string; injurySide?: string; returnDate?: string;
}
/** Ein einzelner Einfluss auf die Prognose, damit nachvollziehbar ist, warum sie so ausfällt. */
export interface ProjectionAdjustment {
  kind: "rest" | "opponent-rest" | "injury" | "teammate-out" | "venue" | "defense" | "team" | "minutes";
  label: string;
  /** Änderung in Prozent (multiplikative Faktoren) */
  percent?: number;
  /** Änderung in absoluten Punkten (z. B. Umverteilung bei Ausfällen) */
  points?: number;
}
/** Ruhetage eines Teams vor einem Spiel (Kalendertage in US-Ostküstenzeit). */
export interface RestInfo {
  /** 0 = Back-to-Back, 1 = ein freier Tag dazwischen usw.; null = erstes Spiel / unbekannt */
  restDays: number | null;
  backToBack: boolean;
  /** Drei Spiele in vier Tagen (inkl. dieses Spiels) */
  threeInFour: boolean;
  lastGameDate?: string;
}
/** Konsens-Linie der Buchmacher für Spielerpunkte (siehe market-lines.ts) */
export interface MarketLine {
  playerName: string;
  /** Median der Hauptlinien, z. B. 23.5 */
  line: number;
  /** Faire Über-Wahrscheinlichkeit ohne Buchmacher-Marge (0..1) */
  overProbability: number;
  bestOver: number; bestUnder: number;
  /** Anzahl Buchmacher */
  books: number;
  bookLines: { book: string; line: number; over: number; under: number }[];
}
export interface VenueSplit { games: number; points: number; rebounds: number; assists: number; }
/** Grobe Position aus ESPN: Guard, Forward, Center */
export type PositionGroup = "G" | "F" | "C";
/** Ein Gegenspieler in einem früheren Spiel des verteidigenden Teams */
export interface PositionDefenseEntry {
  playerId: string; playerName: string; teamAbbreviation: string; date: string;
  minutes: number; points: number;
  /** Erwartete Punkte nach Saisonschnitt pro Minute × gespielte Minuten */
  expectedPoints: number; seasonPoints: number;
  threeMade: number; threeAttempted: number; expectedThreeMade?: number; expectedThreeAttempted?: number;
}
/** Wie ein Team zuletzt gegen eine Position verteidigt hat („Defense vs. Position“) */
export interface PositionDefense {
  defenseTeam: string; group: PositionGroup;
  /** Ausgewertete Spiele des Teams und Gegenspieler insgesamt */
  games: number; sample: number;
  /** Ø Punkte der Gegenspieler und Ø Abweichung zur Erwartung */
  averagePoints: number; averageDelta: number; overCount: number;
  /** Multiplikator für die Prognose (geschrumpft, 0,9 – 1,1) */
  factor: number;
  three: { attempted: number; made: number; expectedAttempted: number; expectedMade: number; overCount: number; sample: number } | null;
  /** Neueste Gegenspieler (max. 12) zur Anzeige */
  entries: PositionDefenseEntry[];
}
/** Wurfanteil eines Spielers im eigenen Team (letzte 10 Spiele) */
export interface ShotShare {
  attempts: number; share: number; rank: number; teamSize: number;
  /** Die wurfstärksten Mitspieler zum Vergleich */
  leaders: { name: string; attempts: number }[];
}
export interface PlayerProjection extends ShootingStats {
  id: string; playerName: string; teamAbbreviation: string;
  pointsLine: number; seasonAverage: number; last5Average: number; last10Average: number; last15Average: number;
  reboundsSeasonAverage: number; reboundsLast15Average: number; assistsSeasonAverage: number; assistsLast15Average: number;
  last15Games: number; recentGames: PlayerGameStat[]; seasonPoints: number[]; homeAverage: number | null; awayAverage: number | null;
  trend: "up" | "down" | "stable"; minutesPerGame: number; expectedMinutes: number; gamesPlayed: number;
  opponentPointsAllowedAverage?: number; opponentDefenseFactor?: number; uncertaintyRange: number; dataQuality: DataQuality;
  injury?: PlayerAvailability;
  /** Prognose Rebounds / Assists für dieses Spiel (inkl. aller Anpassungen) */
  reboundsLine?: number; assistsLine?: number;
  /** Saison-Splits Heim/Auswärts über alle Saisonspiele */
  venueSplits?: { home: VenueSplit | null; away: VenueSplit | null };
  /** Letztes Spiel des Spielers (ISO) – zeigt, ob er zuletzt ausgefallen ist */
  lastPlayedDate?: string;
  position?: string;
  venue?: "home" | "away";
  rest?: RestInfo; opponentRest?: RestInfo;
  /** Alle Einflüsse auf die Punkteprognose, nach Stärke sortiert */
  adjustments?: ProjectionAdjustment[];
  /** Marktlinie der Buchmacher für Punkte (nur mit ODDS_API_KEY) */
  market?: MarketLine;
  /** Typische Schwankung der Punkte von Spiel zu Spiel (Standardabweichung) */
  pointsSpread?: number;
  /** Gegner im anstehenden Spiel und Positionsgruppe (für Defense vs. Position) */
  opponentAbbreviation?: string; positionGroup?: PositionGroup;
  shotShare?: ShotShare;
  /** Mit/ohne wichtige Mitspieler (nur Mitspieler, die mind. 2 Spiele gefehlt haben) */
  withoutSplits?: WithoutSplit[];
  /** nur intern beim Bauen: alle Saisonspiele (Tag + Gegner), wird vor dem Speichern entfernt */
  playedGames?: { d: string; o: string; m?: number }[];
}
export interface TeamPointsProjection {
  teamId: string; teamAbbreviation: string; opponentAbbreviation: string; projectedPoints: number;
  pointsScoredAverage: number; pointsAllowedAverage: number; recentGames: number; recentPoints?: number[];
  homeAverage: number | null; awayAverage: number | null; trend: "up" | "down" | "stable";
  rest?: RestInfo; adjustments?: ProjectionAdjustment[];
}
export interface GameForecast {
  gameId: string; homeWinProbability: number; awayWinProbability: number;
  playerProjections: PlayerProjection[]; teamPointsProjections?: TeamPointsProjection[];
  injuries?: PlayerAvailability[]; projectedTotalPoints?: number;
  rest?: { home: RestInfo; away: RestInfo };
  /** Defense vs. Position beider Teams (je G/F/C) */
  positionDefense?: PositionDefense[];
}
export interface CombinedPick { id: string; title: string; legs: string[]; hitProbability: number; risk: RiskLevel; value: number; }
export interface PerformanceSnapshot { hitRate: number; settledPredictions: number; averageValue: number; note: string; }
export interface TeamGameSummary {
  date: string; opponentId: string; opponentName: string; opponentAbbreviation: string;
  pointsScored: number; pointsAllowed: number; homeAway: "home" | "away"; result: "W" | "L";
  /** Punkte je Viertel (1–4) eigenes Team / Gegner; Verlängerungen nicht enthalten */
  quarters?: number[]; oppQuarters?: number[];
  /** Spiel ging in die Verlängerung */
  overtime?: boolean;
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
