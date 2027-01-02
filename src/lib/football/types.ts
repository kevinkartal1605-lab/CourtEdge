export type FootballLeague = { slug: string; name: string; country: string };

export type TeamRef = { id: string; name: string; abbreviation: string; logo?: string };

/** Ein abgeschlossenes Spiel aus Sicht eines Teams */
export type TeamMatch = {
  eventId: string;
  date: string;
  league: string;
  opponent: string;
  home: boolean;
  goalsFor: number;
  goalsAgainst: number;
  /** Tore zur Halbzeit (aus den Torminuten), null wenn unbekannt */
  htFor: number | null;
  htAgainst: number | null;
  cornersFor: number | null;
  cornersAgainst: number | null;
  yellowFor: number | null;
  yellowAgainst: number | null;
  redFor: number | null;
  /** Wer das erste Tor geschossen hat */
  firstGoal?: "for" | "against" | "none" | null;
};

export type MarketKey =
  | "scored05" | "scored15" | "over15" | "over25" | "btts" | "halfOver05" | "winOrDraw" | "win" | "notLose2"
  | "over35" | "under25" | "under35" | "bttsNo" | "halfOver15" | "secondHalfOver05" | "secondHalfOver15"
  | "scoredFirstHalf" | "cleanSheet" | "winToNil" | "htNotBehind" | "htLead" | "winBy2"
  | "cornersTeamOver45" | "cornersOver85" | "cornersOver95" | "yellowTeamOver15" | "yellowOver35";

/** Trefferquote eines Markts in den letzten Spielen: hits von games */
export type Rate = { hits: number; games: number };

export type TeamForm = {
  team: TeamRef;
  matches: TeamMatch[];
  rates: Record<MarketKey, Rate>;
  avgGoalsFor: number | null;
  avgGoalsAgainst: number | null;
  avgCornersFor: number | null;
  avgYellow: number | null;
};

export type MatchOdds = {
  provider?: string;
  home?: number;
  draw?: number;
  away?: number;
  overUnder?: number;
  over?: number;
  under?: number;
};

export type UpcomingMatch = {
  eventId: string;
  date: string;
  league: FootballLeague;
  status: string;
  home: TeamForm;
  away: TeamForm;
  odds?: MatchOdds;
  /** Tor-Prognose (Saison-Test Jan. 2027): erwartete Tore Heim/Gast und Anteil der Tore in der 1. Halbzeit */
  model?: { lh: number; la: number; h1: number };
};

export type Standing = {
  team: TeamRef;
  rank: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
};

export type ScorerGoal = { date: string; opponent: string; minute: string; penalty: boolean; league: string };

export type Scorer = {
  playerId: string;
  name: string;
  teamId: string;
  team: string;
  goals: number;
  penalties: number;
  /** Alle Tore mit Datum, Gegner und Minute (neueste zuerst) */
  goalList?: ScorerGoal[];
};

export type LeagueData = {
  league: FootballLeague;
  standings: Standing[];
  scorers: Scorer[];
};

export type TeamSeason = {
  team: TeamRef;
  /** Liga-Slugs, in denen das Team in der Tabelle steht */
  leagues: string[];
  /** Alle Spiele der Saison (alle erfassten Wettbewerbe), neueste zuerst */
  matches: TeamMatch[];
};

export type FootballSnapshot = {
  generatedAt: string;
  leagues: FootballLeague[];
  leagueData?: LeagueData[];
  teams?: Record<string, TeamSeason>;
  players?: FootballPlayer[];
  matches: UpcomingMatch[];
  /** Hinweise zur Datenlage (z. B. Ligen ohne Ecken-Statistik) */
  notes: string[];
};

export type FootballPlayerGame = {
  eventId: string;
  date: string;
  opponent: string;
  opponentLogo?: string;
  home: boolean;
  goals: number;
  assists: number;
  shots: number | null;
  shotsOnTarget: number | null;
  yellow: number | null;
  /** Starke Mitspieler, die in dem Spiel gefehlt haben (Nachnamen) */
  without?: string[];
};

export type FootballPlayer = {
  id: string;
  name: string;
  teamId: string;
  team: string;
  league: string;
  leagueSlug: string;
  gamesPlayed: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  /** Letzte Spiele (neueste zuerst, max. 20) */
  games: FootballPlayerGame[];
};
