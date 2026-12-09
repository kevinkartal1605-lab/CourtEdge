/**
 * MARKTLINIEN FÜR SPIELERPUNKTE (The Odds API)
 *
 * Betano liefert über The Odds API keine Spieler-Props. Buchmacher orientieren
 * sich aber stark aneinander: Die Konsens-Linie der US-Buchmacher (DraftKings,
 * FanDuel, BetMGM …) liegt fast immer auf oder einen Punkt neben Betano.
 * Daraus entstehen hier:
 *   - die Marktlinie (Median der Hauptlinien),
 *   - die faire Über-Wahrscheinlichkeit ohne Buchmacher-Marge,
 *   - die beste verfügbare Quote je Richtung (nur zur Orientierung).
 *
 * Kosten: Die Spielliste ist gratis. Spieler-Props kosten ca. 1 Credit pro
 * Spiel und Abruf. Abgerufen wird nur für Spiele in den nächsten 30 Stunden,
 * zwischengespeichert für 12 Stunden – das passt in die Gratis-Stufe (500/Monat).
 *
 * Benötigt die Umgebungsvariable ODDS_API_KEY. Ohne Schlüssel: keine Marktlinien,
 * die App arbeitet wie bisher.
 */

import type { MarketLine, NbaGame } from "./types";

const ODDS_API = "https://api.the-odds-api.com/v4/sports/basketball_nba";
/** Buchmacher für den Konsens (eine Gruppe bis 10 Buchmacher = 1 Credit) */
const BOOKMAKERS = ["draftkings", "fanduel", "betmgm", "betrivers", "betonlineag", "bovada", "williamhill_us", "espnbet"];
const PROPS_CACHE_SECONDS = 12 * 60 * 60;
const EVENTS_CACHE_SECONDS = 60 * 60;
const LOOKAHEAD_MS = 30 * 60 * 60 * 1000;

export const BOOK_TITLES: Record<string, string> = {
  draftkings: "DraftKings", fanduel: "FanDuel", betmgm: "BetMGM", betrivers: "BetRivers",
  betonlineag: "BetOnline", bovada: "Bovada", williamhill_us: "Caesars", espnbet: "ESPN BET",
};

type OddsOutcome = { name: string; description?: string; price: number; point?: number };
type OddsEvent = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: { key: string; title: string; markets: { key: string; outcomes: OddsOutcome[] }[] }[];
};

/* ---------- Namen abgleichen ---------- */

/** "LA Clippers" ≙ "Los Angeles Clippers": Vergleich über den Teamnamen (letztes Wort). */
export function teamNickname(name: string): string {
  return String(name ?? "").trim().toLowerCase().split(/\s+/).pop() ?? "";
}

export function playerKey(name: string): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/\s+/g, "");
}

/* ---------- Konsens aus den Quoten ---------- */

/**
 * Fasst alle Linien eines Events zusammen: pro Spieler und Buchmacher die
 * Hauptlinie (Quoten am nächsten an 50/50 – Bovada liefert viele Zusatzlinien),
 * dann Median über die Buchmacher und Marge herausgerechnet.
 */
export function summarizePlayerPoints(event: OddsEvent): Map<string, MarketLine> {
  type BookLine = { book: string; line: number; over: number; under: number };
  const byPlayer = new Map<string, { name: string; lines: BookLine[] }>();

  for (const bookmaker of event.bookmakers ?? []) {
    const market = bookmaker.markets.find((item) => item.key === "player_points");
    if (!market) continue;
    // Spieler -> Linie -> {over, under}
    const pairs = new Map<string, Map<number, { over?: number; under?: number; name: string }>>();
    for (const outcome of market.outcomes) {
      if (!outcome.description || typeof outcome.point !== "number" || !(outcome.price > 1)) continue;
      const key = playerKey(outcome.description);
      const lines = pairs.get(key) ?? new Map();
      const entry = lines.get(outcome.point) ?? { name: outcome.description };
      if (outcome.name === "Over") entry.over = outcome.price;
      if (outcome.name === "Under") entry.under = outcome.price;
      lines.set(outcome.point, entry);
      pairs.set(key, lines);
    }
    for (const [key, lines] of pairs) {
      let best: BookLine | null = null;
      let bestGap = Infinity;
      for (const [line, prices] of lines) {
        if (!prices.over || !prices.under) continue;
        const gap = Math.abs(1 / prices.over - 1 / prices.under);
        if (gap < bestGap) {
          bestGap = gap;
          best = { book: bookmaker.key, line, over: prices.over, under: prices.under };
        }
      }
      if (!best) continue;
      const entry = byPlayer.get(key) ?? { name: [...lines.values()][0].name, lines: [] };
      entry.lines.push(best);
      byPlayer.set(key, entry);
    }
  }

  const result = new Map<string, MarketLine>();
  for (const [key, { name, lines }] of byPlayer) {
    if (!lines.length) continue;
    const sorted = lines.map((item) => item.line).sort((a, b) => a - b);
    const line = sorted[Math.floor((sorted.length - 1) / 2)]; // Median (bei gerader Anzahl die niedrigere)
    const atLine = lines.filter((item) => item.line === line);
    const fairOver = atLine.reduce((sum, item) => {
      const pOver = 1 / item.over, pUnder = 1 / item.under;
      return sum + pOver / (pOver + pUnder);
    }, 0) / atLine.length;
    result.set(key, {
      playerName: name,
      line,
      overProbability: fairOver,
      bestOver: Math.max(...atLine.map((item) => item.over)),
      bestUnder: Math.max(...atLine.map((item) => item.under)),
      books: lines.length,
      bookLines: lines.map((item) => ({ book: BOOK_TITLES[item.book] ?? item.book, line: item.line, over: item.over, under: item.under })),
    });
  }
  return result;
}

/* ---------- Abruf ---------- */

async function fetchOdds<T>(url: string, revalidate: number): Promise<T | null> {
  try {
    const response = await fetch(url, { next: { revalidate } });
    if (!response.ok) {
      console.warn("The Odds API:", response.status, url.replace(/apiKey=[^&]+/, "apiKey=***"));
      return null;
    }
    const remaining = response.headers.get("x-requests-remaining");
    if (remaining !== null && Number(remaining) < 50) {
      console.warn("The Odds API: nur noch", remaining, "Credits übrig");
    }
    return (await response.json()) as T;
  } catch (error) {
    console.warn("The Odds API nicht erreichbar:", error);
    return null;
  }
}

/**
 * Marktlinien je Spiel (ESPN-Spiel-ID) und Spieler (playerKey).
 * Leere Map, wenn kein Schlüssel gesetzt ist oder der Dienst nicht antwortet.
 */
export async function getMarketLines(games: NbaGame[]): Promise<Map<string, Map<string, MarketLine>>> {
  const result = new Map<string, Map<string, MarketLine>>();
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) return result;

  const events = await fetchOdds<OddsEvent[]>(`${ODDS_API}/events?apiKey=${apiKey}`, EVENTS_CACHE_SECONDS);
  if (!events?.length) return result;

  const now = Date.now();
  const relevant = games.filter((game) => {
    const start = game.date ? new Date(game.date).getTime() : NaN;
    return game.status === "scheduled" && Number.isFinite(start) && start > now && start - now < LOOKAHEAD_MS;
  });

  await Promise.all(relevant.map(async (game) => {
    const start = new Date(game.date as string).getTime();
    const match = events.find((event) =>
      teamNickname(event.home_team) === teamNickname(game.homeTeam.name) &&
      teamNickname(event.away_team) === teamNickname(game.awayTeam.name) &&
      Math.abs(new Date(event.commence_time).getTime() - start) < 12 * 60 * 60 * 1000
    );
    if (!match) return;
    const url = `${ODDS_API}/events/${match.id}/odds?apiKey=${apiKey}&bookmakers=${BOOKMAKERS.join(",")}&markets=player_points&oddsFormat=decimal`;
    const data = await fetchOdds<OddsEvent>(url, PROPS_CACHE_SECONDS);
    if (!data) return;
    const lines = summarizePlayerPoints(data);
    if (lines.size) result.set(game.id, lines);
  }));

  return result;
}
