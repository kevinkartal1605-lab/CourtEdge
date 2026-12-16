/** Liga in der App (ESPN-Kürzel) → Liga bei PropLine. Österreich gibt es dort nicht. */
export const PROPLINE_LEAGUES: Record<string, string> = {
  "ger.1": "soccer_bundesliga",
  "ger.2": "soccer_germany_bundesliga2",
  "ger.dfb_pokal": "soccer_germany_dfb_pokal",
  "eng.1": "soccer_epl",
  "eng.2": "soccer_championship",
  "esp.1": "soccer_la_liga",
  "ita.1": "soccer_serie_a",
  "fra.1": "soccer_ligue_1",
  "ned.1": "soccer_eredivisie",
  "por.1": "soccer_primeira_liga",
  "tur.1": "soccer_turkey_super_lig",
  "bel.1": "soccer_belgium_pro_league",
  "sco.1": "soccer_scottish_premiership",
  "uefa.champions": "soccer_uefa_champions_league",
  "uefa.europa": "soccer_uefa_europa_league",
  "uefa.europa.conf": "soccer_uefa_conference_league",
};

/** Auswahl → Dezimalquote. Schlüssel: 1, X, 2, 1X, X2, 12, btts-ja, btts-nein, o2.5, u2.5 … */
export type BookPrices = Record<string, number>;
export type ScorerOdds = { playerId: string; name: string; odds: number };
export type MatchBook = {
  homeId: string;
  awayId: string;
  date: string;
  winamax?: BookPrices;
  tipico?: BookPrices;
  /** Torschütze jederzeit (Unibet), niedrigste Quote zuerst */
  scorers: ScorerOdds[];
};

type RawOutcome = { name?: string; description?: string | null; price?: number | null; point?: number | null; side?: string | null; player_id?: string | null };
type RawMarket = { key: string; period?: string | null; team?: string | null; suspended_at?: string | null; outcomes?: RawOutcome[] };
type RawEvent = {
  home_team_id?: string | null; away_team_id?: string | null; commence_time: string; live?: boolean;
  bookmakers?: { key: string; markets?: RawMarket[] }[];
};

/** Amerikanische Quote → Dezimalquote: -110 → 1,91 und +200 → 3,00 */
export function toDecimal(price?: number | null): number | undefined {
  if (!price || !Number.isFinite(price)) return undefined;
  return Math.round((price > 0 ? 1 + price / 100 : 1 + 100 / -price) * 100) / 100;
}

const espnId = (id?: string | null) => (id && /^espn(\.soccer)?:\d+$/.test(id) ? id.split(":")[1] : undefined);
const isDraw = (name?: string) => /^draw$/i.test(name ?? "");

function pricesOf(markets: RawMarket[]): BookPrices | undefined {
  const out: BookPrices = {};
  const set = (key: string, price?: number | null) => { const d = toDecimal(price); if (d) out[key] = d; };
  const h2h = markets.find((m) => m.key === "h2h")?.outcomes ?? [];
  const homeName = h2h.find((o) => o.side === "home")?.name;
  const awayName = h2h.find((o) => o.side === "away")?.name;
  for (const m of markets) {
    for (const o of m.outcomes ?? []) {
      const name = o.name ?? "";
      if (m.key === "h2h") {
        if (o.side === "home") set("1", o.price);
        else if (o.side === "away") set("2", o.price);
        else if (isDraw(name)) set("X", o.price);
      } else if (m.key === "both_teams_to_score") {
        if (/^yes$/i.test(name)) set("btts-ja", o.price);
        else if (/^no$/i.test(name)) set("btts-nein", o.price);
      } else if (m.key === "double_chance") {
        // „Heim/Draw“, „Draw/Auswärts“ oder „Heim/Auswärts“ – Teamnamen dürfen selbst einen / haben
        const team = name.replace(/^draw\s*\/\s*|\s*\/\s*draw$/i, "");
        if (team === name) { if (homeName && awayName && name.includes(homeName) && name.includes(awayName)) set("12", o.price); }
        else if (team === homeName) set("1X", o.price);
        else if (team === awayName) set("X2", o.price);
      } else if (m.key === "totals" && o.point != null && o.point % 1 === 0.5) {
        if (/^over$/i.test(name)) set(`o${o.point}`, o.price);
        else if (/^under$/i.test(name)) set(`u${o.point}`, o.price);
      }
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function scorersOf(markets: RawMarket[]): ScorerOdds[] {
  const byId = new Map<string, ScorerOdds>();
  for (const m of markets) {
    if (m.key !== "anytime_goal_scorer") continue;
    for (const o of m.outcomes ?? []) {
      const playerId = espnId(o.player_id);
      const odds = toDecimal(o.price);
      const name = o.description || o.name;
      if (playerId && odds && name && !/^no$/i.test(o.name ?? "")) byId.set(playerId, { playerId, name, odds });
    }
  }
  return [...byId.values()].sort((a, b) => a.odds - b.odds);
}

/** Antwort von PropLine auf das Nötige eindampfen (nur Spiele der nächsten 8 Tage, nur ganzes Spiel) */
export function compactOdds(raw: unknown, now = Date.now()): MatchBook[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawEvent[]).flatMap((e) => {
    const homeId = espnId(e.home_team_id);
    const awayId = espnId(e.away_team_id);
    const start = new Date(e.commence_time).getTime();
    if (!homeId || !awayId || e.live || !(start > now) || start > now + 8 * 86400000) return [];
    const marketsOf = (book: string) =>
      (e.bookmakers ?? []).filter((b) => b.key === book).flatMap((b) => b.markets ?? []).filter((m) => !m.period && !m.team && !m.suspended_at);
    return [{
      homeId, awayId, date: e.commence_time,
      winamax: pricesOf(marketsOf("winamax")),
      tipico: pricesOf(marketsOf("tipico")),
      scorers: scorersOf(marketsOf("unibet")),
    }];
  });
}

/** Quoten zum Spiel finden: gleiche Teams (ESPN-Nummern) und höchstens 1,5 Tage Abstand */
export function findBook(books: MatchBook[], homeId: string, awayId: string, date: string): MatchBook | undefined {
  const t = new Date(date).getTime();
  return books.find((b) => b.homeId === homeId && b.awayId === awayId && Math.abs(new Date(b.date).getTime() - t) < 36 * 3600000);
}

/** Winamax zuerst, sonst Tipico */
export function priceFor(book: MatchBook | undefined, key: string): { odds: number; source: "W" | "T" } | undefined {
  const w = book?.winamax?.[key];
  if (w) return { odds: w, source: "W" };
  const t = book?.tipico?.[key];
  return t ? { odds: t, source: "T" } : undefined;
}
