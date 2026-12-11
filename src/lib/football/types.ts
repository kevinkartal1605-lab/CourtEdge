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
};

export type FootballSnapshot = {
  generatedAt: string;
  leagues: FootballLeague[];
  matches: UpcomingMatch[];
  /** Hinweise zur Datenlage (z. B. Ligen ohne Ecken-Statistik) */
  notes: string[];
};
