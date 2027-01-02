export type NhlTeamRef = { id: string; name: string; abbreviation: string; logo?: string };

/** Ein abgeschlossenes Spiel aus Sicht eines Teams */
export type NhlTeamGame = {
  eventId: string;
  date: string;
  opponent: string;
  opponentAbbreviation: string;
  home: boolean;
  goalsFor: number;
  goalsAgainst: number;
  /** Tore nach 60 Minuten (ohne Verlängerung/Penaltys), null wenn Drittel fehlen */
  regFor: number | null;
  regAgainst: number | null;
  /** Tore im 1. Drittel */
  p1For: number | null;
  p1Against: number | null;
  /** Tore nach zwei Dritteln (beide Teams zusammen) */
  after2Total?: number | null;
  /** "OT" oder "SO", wenn nicht in der regulären Spielzeit entschieden */
  decidedIn: "" | "OT" | "SO";
};

export type NhlMarketKey =
  | "win" | "winReg" | "notLoseReg" | "over55" | "over65" | "teamOver25" | "teamOver35"
  | "p1Over05" | "p1Over15" | "puckPlus15" | "puckMinus15"
  | "under55" | "under65" | "teamOver15" | "p1TeamScores" | "p1Under15" | "bothScore2" | "after2Over35";

export type NhlRate = { hits: number; games: number };

export type NhlTeamForm = {
  team: NhlTeamRef;
  record?: string;
  games: NhlTeamGame[];
  rates: Record<NhlMarketKey, NhlRate>;
  avgGoalsFor: number | null;
  avgGoalsAgainst: number | null;
  avgP1For: number | null;
};

export type NhlOdds = {
  provider?: string;
  home?: number;
  away?: number;
  puckLineHome?: number;
  puckHome?: number;
  puckAway?: number;
  overUnder?: number;
  over?: number;
  under?: number;
};

export type NhlUpcomingGame = {
  eventId: string;
  date: string;
  home: NhlTeamForm;
  away: NhlTeamForm;
  odds?: NhlOdds;
};

export type NhlSnapshot = {
  generatedAt: string;
  players?: NhlPlayer[];
  standings?: NhlStanding[];
  /** Alle Saisonspiele je Team (neueste zuerst) */
  teamGames?: Record<string, NhlTeamGame[]>;
  projections?: NhlProjection[];
  leaders?: NhlLeader[];
  games: NhlUpcomingGame[];
  notes: string[];
};

/** Bestwert eines Spielers (Saison bzw. letztes Spiel, wie ESPN ihn liefert) */
export type NhlLeader = {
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

/** Ein Spiel aus dem Spielprotokoll eines Spielers */
export type NhlPlayerGame = {
  eventId: string;
  date: string;
  opponent: string;
  opponentAbbreviation: string;
  opponentLogo?: string;
  home: boolean;
  goals: number;
  assists: number;
  points: number;
  shots: number | null;
  plusMinus: number | null;
  toi: string;
  /** Starke Mitspieler, die in dem Spiel gefehlt haben (Nachnamen) */
  without?: string[];
};

export type NhlPlayer = {
  id: string;
  name: string;
  teamId: string;
  teamAbbreviation: string;
  position: string;
  headshot?: string;
  gamesPlayed: number;
  goals: number;
  assists: number;
  points: number;
  shots: number;
  /** Letzte Spiele (neueste zuerst, max. 20) */
  games: NhlPlayerGame[];
};

export type NhlStanding = { team: NhlTeamRef; rank: number; wins: number; losses: number; otLosses: number; points: number; goalsFor: number; goalsAgainst: number };

export type NhlProjection = {
  eventId: string;
  homeGoals: number;
  awayGoals: number;
  homeWin: number;
  awayWin: number;
  total: number;
  over55: number;
  over65: number;
  /** Erwartete Tore nach 60 Min. (Grundlage für alle Markt-Chancen) und Anteil 1. Drittel */
  regHome?: number; regAway?: number; p1Share?: number;
};
