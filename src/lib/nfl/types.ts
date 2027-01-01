export type NflTeamRef = { id: string; name: string; abbreviation: string; logo?: string };

/** Ein abgeschlossenes Spiel aus Sicht eines Teams (Punkte inkl. Overtime) */
export type NflTeamGame = {
  eventId: string;
  date: string;
  opponent: string;
  home: boolean;
  pointsFor: number;
  pointsAgainst: number;
  /** Punkte 1. Halbzeit (Viertel 1+2), null wenn Viertel fehlen */
  h1For: number | null;
  h1Against: number | null;
  q1For: number | null;
  q1Against: number | null;
  overtime: boolean;
};

export type NflMarketKey =
  | "win" | "winBy4" | "notLoseBy4" | "teamOver205" | "teamOver245" | "leadAtHalf" | "h1TeamOver105"
  | "over405" | "over445" | "over475" | "h1Over215" | "q1Over95"
  | "under445" | "under475" | "teamOver175" | "teamOver275" | "h1Under215" | "q1TeamScores" | "bothTeams20" | "winBy7" | "h1NotBehind";

export type NflRate = { hits: number; games: number };

export type NflTeamForm = {
  team: NflTeamRef;
  record?: string;
  games: NflTeamGame[];
  rates: Record<NflMarketKey, NflRate>;
  avgFor: number | null;
  avgAgainst: number | null;
  avgH1For: number | null;
};

export type NflOdds = {
  provider?: string;
  home?: number;
  away?: number;
  /** Spread aus Sicht des Heimteams, z. B. -3.5 */
  spreadHome?: number;
  spreadHomeOdds?: number;
  spreadAwayOdds?: number;
  overUnder?: number;
  over?: number;
  under?: number;
};

export type NflUpcomingGame = {
  eventId: string;
  date: string;
  week?: string;
  home: NflTeamForm;
  away: NflTeamForm;
  odds?: NflOdds;
};

export type NflSnapshot = {
  generatedAt: string;
  leaders?: NflLeader[];
  players?: NflPlayer[];
  standings?: NflStanding[];
  teamGames?: Record<string, NflTeamGame[]>;
  projections?: NflProjection[];
  games: NflUpcomingGame[];
  notes: string[];
};

/** Bestwert eines Spielers (Saison bzw. letztes Spiel, wie ESPN ihn liefert) */
export type NflLeader = {
  playerId: string;
  name: string;
  teamId: string;
  team: string;
  teamAbbreviation: string;
  category: string;
  value: string;
  numeric: number;
  headshot?: string;
};

/** Ein Spiel aus dem Spielprotokoll eines Spielers (null = Wert gibt es für die Position nicht) */
export type NflPlayerGame = {
  eventId: string;
  date: string;
  opponent: string;
  opponentAbbreviation: string;
  opponentLogo?: string;
  home: boolean;
  passYds: number | null;
  passTd: number | null;
  completions: number | null;
  interceptions: number | null;
  rushYds: number | null;
  rushAtt: number | null;
  rushTd: number | null;
  receptions: number | null;
  recYds: number | null;
  recTd: number | null;
  targets: number | null;
  /** Starke Mitspieler, die in dem Spiel gefehlt haben (Nachnamen) */
  without?: string[];
};

export type NflPlayer = {
  id: string;
  name: string;
  teamId: string;
  teamAbbreviation: string;
  position: string;
  headshot?: string;
  gamesPlayed: number;
  passYds: number;
  passTd: number;
  rushYds: number;
  rushTd: number;
  receptions: number;
  recYds: number;
  recTd: number;
  games: NflPlayerGame[];
};

export type NflStanding = {
  team: NflTeamRef;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  group?: string;
};

export type NflProjection = {
  eventId: string;
  homePoints: number;
  awayPoints: number;
  homeWin: number;
  awayWin: number;
  total: number;
  /** Wahrscheinlichkeit Über die Buchmacher-Linie (bzw. 44,5) */
  overLine: number;
  line: number;
};
