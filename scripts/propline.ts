/**
 * Echte Quoten von PropLine in die Sport-Pakete (Fußball, NHL, NFL) einsetzen.
 * Teamwetten: deutsche Buchmacher zuerst (Tipico …). Ohne PROPLINE_API_KEY passiert nichts
 * (dann bleiben die ESPN-Quoten). Schont das Gratislimit: hört auf, wenn weniger als
 * RESERVE Abfragen übrig sind (die NBA braucht auch welche).
 */
const KEY = process.env.PROPLINE_API_KEY ?? "";
const RESERVE = 350;
const TEAM_BOOKS = ["tipico", "interwetten", "admiralbet_de", "merkurxbet", "betway", "pinnacle", "unibet", "betmgm"];
const BOOK_NAMES: Record<string, string> = {
  tipico: "Tipico", interwetten: "Interwetten", admiralbet_de: "Admiralbet", merkurxbet: "Merkur X Bet", betway: "Betway",
  pinnacle: "Pinnacle", unibet: "Unibet", betmgm: "BetMGM",
};

type Outcome = { name: string; price: number; point: number | null; side?: string | null };
type Market = { key: string; line_type?: string; outcomes: Outcome[] };
type Event = { id: string; home_team: string; away_team: string; commence_time: string; home_team_logo_url?: string; away_team_logo_url?: string; bookmakers?: { key: string; markets: Market[] }[] };
type TeamRef = { id: string; name: string; abbreviation: string };
type Game = { date: string; home: { team: TeamRef }; away: { team: TeamRef }; odds?: Record<string, unknown>; league?: { slug: string } };

const dec = (a: number) => (!Number.isFinite(a) || a === 0 ? undefined : Math.round((a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a)) * 100) / 100);
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ")
  .split(/\s+/).filter((w) => w.length > 2 && !["fc", "afc", "cf", "sc", "club", "the", "sv", "vfb", "vfl", "tsg", "ssc", "ac", "as"].includes(w));
const similar = (a: string, b: string) => {
  const A = norm(a), B = norm(b);
  if (!A.length || !B.length) return 0;
  return A.filter((w) => B.some((x) => x === w || (w.length > 4 && (x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5)))))).length / Math.min(A.length, B.length);
};
/** ESPN-Logo-Adresse: …/nhl/500/bos.png oder …/soccer/500/132.png → "bos" / "132" */
const logoKey = (url?: string) => url?.match(/\/500\/(?:scoreboard\/)?([a-z0-9]+)\.png/i)?.[1]?.toLowerCase();

function sameTeam(t: TeamRef, name: string, logo?: string) {
  const k = logoKey(logo);
  if (k && (k === String(t.id).toLowerCase() || k === t.abbreviation.toLowerCase())) return true;
  return similar(t.name, name) >= 0.5;
}

function mainMarket(markets: Market[], size: number): Market | undefined {
  const ok = markets.filter((m) => m.outcomes.length === size && m.outcomes.every((o) => Number.isFinite(o.price)));
  return ok.find((m) => m.line_type === "main") ?? ok.sort((a, b) =>
    Math.abs(Math.abs(a.outcomes[0].price) - Math.abs(a.outcomes[1].price)) - Math.abs(Math.abs(b.outcomes[0].price) - Math.abs(b.outcomes[1].price)))[0];
}

let remaining: number | undefined;

async function fetchEvents(sportKey: string, markets: string): Promise<Event[] | null> {
  if (remaining !== undefined && remaining < RESERVE) { console.log(`PropLine: nur noch ${remaining} Abfragen – ${sportKey} übersprungen`); return null; }
  const url = `https://api.prop-line.com/v1/sports/${sportKey}/odds?markets=${markets}&bookmakers=${TEAM_BOOKS.join(",")}&apiKey=${KEY}`;
  try {
    const res = await fetch(url);
    const r = Number(res.headers.get("x-daily-remaining"));
    if (Number.isFinite(r)) remaining = r;
    if (!res.ok) { console.log(`PropLine ${sportKey}: HTTP ${res.status}`); return null; }
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch (e) {
    console.log(`PropLine ${sportKey}: ${e}`);
    return null;
  }
}

export type OddsKind = "soccer" | "nhl" | "nfl";

/** Setzt die echten Quoten in games[].odds ein. sportKeyOf liefert den PropLine-Schlüssel je Spiel. */
export async function applyPropLine(games: Game[], kind: OddsKind, sportKeyOf: (g: Game) => string | undefined) {
  if (!KEY || !games.length) return;
  const markets = kind === "soccer" ? "h2h,totals" : "h2h,spreads,totals";
  const keys = [...new Set(games.map(sportKeyOf).filter((k): k is string => !!k))];
  let matched = 0;
  for (const key of keys) {
    const events = await fetchEvents(key, markets);
    if (!events) continue;
    for (const g of games.filter((x) => sportKeyOf(x) === key)) {
      const t = Date.parse(g.date);
      const ev = events.find((e) => Math.abs(Date.parse(e.commence_time) - t) < 4 * 3600e3
        && sameTeam(g.home.team, e.home_team, e.home_team_logo_url) && sameTeam(g.away.team, e.away_team, e.away_team_logo_url));
      if (!ev) continue;
      const byKey = new Map((ev.bookmakers ?? []).map((b) => [b.key, b]));
      const pickBook = (mk: string, size: number) => {
        for (const b of TEAM_BOOKS) {
          const m = mainMarket(byKey.get(b)?.markets.filter((x) => x.key === mk) ?? [], size);
          if (m) return { book: BOOK_NAMES[b] ?? b, m };
        }
        return undefined;
      };
      const isHome = (o: Outcome) => (o.side ? o.side === "home" : similar(o.name, ev.home_team) >= 0.5);
      const isAway = (o: Outcome) => (o.side ? o.side === "away" : similar(o.name, ev.away_team) >= 0.5);
      const odds: Record<string, unknown> = { ...(g.odds ?? {}) };
      let any = false, provider: string | undefined;

      const h2h = pickBook("h2h", kind === "soccer" ? 3 : 2);
      if (h2h) {
        const h = h2h.m.outcomes.find(isHome), a = h2h.m.outcomes.find(isAway);
        const d = h2h.m.outcomes.find((o) => o.side === "draw" || /^(draw|x|tie|unentschieden)$/i.test(o.name));
        if (h && a) { odds.home = dec(h.price); odds.away = dec(a.price); if (d) odds.draw = dec(d.price); provider = h2h.book; any = true; }
      }
      const tot = pickBook("totals", 2);
      if (tot) {
        const o = tot.m.outcomes.find((x) => /^over/i.test(x.name)), u = tot.m.outcomes.find((x) => /^under/i.test(x.name));
        if (o && u && o.point !== null) { odds.overUnder = o.point; odds.over = dec(o.price); odds.under = dec(u.price); provider ??= tot.book; any = true; }
      }
      if (kind !== "soccer") {
        const sp = pickBook("spreads", 2);
        const h = sp?.m.outcomes.find(isHome), a = sp?.m.outcomes.find(isAway);
        if (sp && h && a && h.point !== null) {
          if (kind === "nhl") { odds.puckLineHome = h.point; odds.puckHome = dec(h.price); odds.puckAway = dec(a.price); }
          else { odds.spreadHome = h.point; odds.spreadHomeOdds = dec(h.price); odds.spreadAwayOdds = dec(a.price); }
          provider ??= sp.book; any = true;
        }
      }
      if (any) { odds.provider = provider; g.odds = odds; matched++; }
    }
  }
  console.log(`PropLine (${kind}): ${matched}/${games.length} Spiele mit echten Quoten, übrige Abfragen heute: ${remaining ?? "?"}`);
}

/** ESPN-Liga → PropLine-Schlüssel (Fußball) */
export const SOCCER_KEYS: Record<string, string> = {
  "ger.1": "soccer_germany_bundesliga", "ger.2": "soccer_germany_bundesliga2", "ger.dfb_pokal": "soccer_germany_dfb_pokal",
  "eng.1": "soccer_epl", "eng.2": "soccer_efl_champ", "esp.1": "soccer_spain_la_liga", "ita.1": "soccer_italy_serie_a",
  "fra.1": "soccer_france_ligue_one", "ned.1": "soccer_netherlands_eredivisie", "por.1": "soccer_portugal_primeira_liga",
  "tur.1": "soccer_turkey_super_league", "aut.1": "soccer_austria_bundesliga", "bel.1": "soccer_belgium_first_div",
  "sco.1": "soccer_spl", "uefa.champions": "soccer_uefa_champs_league", "uefa.europa": "soccer_uefa_europa_league",
  "uefa.europa.conf": "soccer_uefa_europa_conference_league",
};
