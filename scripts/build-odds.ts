/**
 * Holt echte NBA-Quoten von PropLine und baut daraus ein kleines Paket für die App.
 * - Teamwetten (Sieg, Handicap, Gesamtpunkte): deutsche Buchmacher zuerst (Tipico …)
 * - Spieler-Lines (Punkte, Rebounds, Assists, Dreier): Pinnacle zuerst – die deutschen
 *   Buchmacher liefern bei PropLine keine Spieler-Lines.
 * Aufruf: tsx scripts/build-odds.ts nba-odds.json   (braucht PROPLINE_API_KEY)
 */
import { writeFileSync } from "node:fs";

const KEY = process.env.PROPLINE_API_KEY ?? "";
const out = process.argv[2] ?? "nba-odds.json";
if (!KEY) { console.error("PROPLINE_API_KEY fehlt"); process.exit(1); }

const TEAM_BOOKS = ["tipico", "interwetten", "admiralbet_de", "merkurxbet", "betway", "pinnacle", "unibet", "betmgm"];
const PROP_BOOKS = ["pinnacle", "unibet", "betmgm", "betrivers", "fanatics", "bovada", "eurobet", "williamhill_it", "lottomatica"];
const BOOK_NAMES: Record<string, string> = {
  tipico: "Tipico", interwetten: "Interwetten", admiralbet_de: "Admiralbet", merkurxbet: "Merkur X Bet", betway: "Betway",
  pinnacle: "Pinnacle", unibet: "Unibet", betmgm: "BetMGM", betrivers: "BetRivers", fanatics: "Fanatics", bovada: "Bovada",
  eurobet: "Eurobet", williamhill_it: "William Hill", lottomatica: "Lottomatica",
};
const PROP_MARKETS: Record<string, string> = { player_points: "PTS", player_rebounds: "REB", player_assists: "AST", player_threes: "3PM" };

type Outcome = { name: string; description?: string; price: number; point: number | null; side?: string | null; player_team?: string };
type Market = { key: string; line_type?: string; outcomes: Outcome[] };
type Book = { key: string; markets: Market[] };
type Event = { id: string; home_team: string; away_team: string; commence_time: string; home_team_logo_url?: string; away_team_logo_url?: string; bookmakers?: Book[] };

/** US-Quote → Dezimalquote (2 Nachkommastellen) */
const dec = (american: number) => {
  if (!Number.isFinite(american) || american === 0) return undefined;
  const d = american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
  return Math.round(d * 100) / 100;
};
const abbrFromLogo = (url?: string) => url?.match(/\/nba\/500\/([a-z]+)\.png/i)?.[1]?.toUpperCase();
export const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

/** Haupt-Linie: als "main" markiert, sonst die mit den ausgeglichensten Quoten */
function mainMarket(markets: Market[]): Market | undefined {
  const two = markets.filter((m) => m.outcomes.length === 2 && m.outcomes.every((o) => Number.isFinite(o.price)));
  const main = two.find((m) => m.line_type === "main");
  if (main) return main;
  return two.sort((a, b) => Math.abs(Math.abs(a.outcomes[0].price) - Math.abs(a.outcomes[1].price)) - Math.abs(Math.abs(b.outcomes[0].price) - Math.abs(b.outcomes[1].price)))[0];
}

function isHome(o: Outcome, ev: Event) {
  if (o.side === "home") return true;
  if (o.side === "away") return false;
  const last = (s: string) => s.trim().split(" ").pop()?.toLowerCase();
  return last(o.name) === last(ev.home_team);
}

async function main() {
  const markets = ["h2h", "spreads", "totals", ...Object.keys(PROP_MARKETS)].join(",");
  const books = [...new Set([...TEAM_BOOKS, ...PROP_BOOKS])].join(",");
  const url = `https://api.prop-line.com/v1/sports/basketball_nba/odds?markets=${markets}&bookmakers=${books}&apiKey=${KEY}`;
  const res = await fetch(url);
  if (!res.ok) { console.error(`PropLine HTTP ${res.status}`); process.exit(1); }
  console.log(`Restliche Abfragen heute: ${res.headers.get("x-daily-remaining") ?? "?"}`);
  const events = (await res.json()) as Event[];
  if (!Array.isArray(events)) { console.error("Unerwartete Antwort"); process.exit(1); }

  const now = Date.now();
  const games = [];
  let propCount = 0;
  for (const ev of events) {
    const start = Date.parse(ev.commence_time);
    if (!Number.isFinite(start) || start < now - 6 * 3600e3 || start > now + 72 * 3600e3) continue;
    const byKey = new Map((ev.bookmakers ?? []).map((b) => [b.key, b]));

    const team = (key: string) => {
      for (const b of TEAM_BOOKS) {
        const list = byKey.get(b)?.markets.filter((m) => m.key === key) ?? [];
        const m = key === "h2h" ? list.find((x) => x.outcomes.length === 2) : mainMarket(list);
        if (m) return { book: BOOK_NAMES[b] ?? b, m };
      }
      return undefined;
    };
    const h2h = team("h2h"), spreads = team("spreads"), totals = team("totals");
    const game: Record<string, unknown> = {
      id: ev.id, start: ev.commence_time,
      home: abbrFromLogo(ev.home_team_logo_url) ?? ev.home_team, away: abbrFromLogo(ev.away_team_logo_url) ?? ev.away_team,
      homeName: ev.home_team, awayName: ev.away_team,
    };
    if (h2h) {
      const h = h2h.m.outcomes.find((o) => isHome(o, ev)), a = h2h.m.outcomes.find((o) => !isHome(o, ev));
      if (h && a) game.ml = { book: h2h.book, home: dec(h.price), away: dec(a.price) };
    }
    if (spreads) {
      const h = spreads.m.outcomes.find((o) => isHome(o, ev)), a = spreads.m.outcomes.find((o) => !isHome(o, ev));
      if (h && a && h.point !== null && a.point !== null) game.spread = { book: spreads.book, home: h.point, homeOdds: dec(h.price), away: a.point, awayOdds: dec(a.price) };
    }
    if (totals) {
      const o = totals.m.outcomes.find((x) => /^over/i.test(x.name)), u = totals.m.outcomes.find((x) => /^under/i.test(x.name));
      if (o && u && o.point !== null) game.total = { book: totals.book, line: o.point, over: dec(o.price), under: dec(u.price) };
    }

    // Spieler: pro Spieler und Markt den ersten Buchmacher mit echter Über/Unter-Linie
    const props: Record<string, { n: string; t?: string; m: Record<string, { l: number; o?: number; u?: number; b: string }> }> = {};
    for (const [mk, code] of Object.entries(PROP_MARKETS)) {
      for (const b of PROP_BOOKS) {
        const list = byKey.get(b)?.markets.filter((m) => m.key === mk) ?? [];
        // nach Spieler gruppieren
        const perPlayer = new Map<string, Market[]>();
        for (const m of list) {
          const ou = m.outcomes.filter((o) => /^(over|under)$/i.test(o.name) && o.point !== null && o.description);
          for (const o of ou) {
            const k = normName(o.description as string);
            const arr = perPlayer.get(k) ?? [];
            let mm = arr.find((x) => x.outcomes[0]?.point === o.point);
            if (!mm) { mm = { key: mk, line_type: m.line_type, outcomes: [] }; arr.push(mm); }
            if (!mm.outcomes.some((x) => x.name.toLowerCase() === o.name.toLowerCase())) mm.outcomes.push(o);
            perPlayer.set(k, arr);
          }
        }
        for (const [k, arr] of perPlayer) {
          if (props[k]?.m[code]) continue;
          const m = mainMarket(arr) ?? arr.find((x) => x.outcomes.length === 1);
          if (!m) continue;
          const o = m.outcomes.find((x) => /^over$/i.test(x.name)), u = m.outcomes.find((x) => /^under$/i.test(x.name));
          const any = o ?? u;
          if (!any || any.point === null) continue;
          const teamName = any.player_team;
          const t = teamName ? (teamName === ev.home_team ? game.home : teamName === ev.away_team ? game.away : undefined) as string | undefined : undefined;
          props[k] ??= { n: any.description as string, t, m: {} };
          props[k].m[code] = { l: any.point, o: o ? dec(o.price) : undefined, u: u ? dec(u.price) : undefined, b: BOOK_NAMES[b] ?? b };
          propCount++;
        }
      }
    }
    game.props = props;
    games.push(game);
  }

  const pkg = { updatedAt: new Date().toISOString(), source: "PropLine", games };
  const json = JSON.stringify(pkg);
  writeFileSync(out, json);
  console.log(`Spiele: ${games.length}, Spieler-Lines: ${propCount}, Größe: ${(json.length / 1024).toFixed(0)} KB`);
  const sample = games[0] as { home: string; away: string; ml?: unknown; total?: unknown; props: Record<string, unknown> } | undefined;
  if (sample) console.log(`Beispiel ${sample.away} @ ${sample.home}:`, JSON.stringify({ ml: sample.ml, total: sample.total }), JSON.stringify(Object.values(sample.props).slice(0, 2)));
  if (!games.length) { console.error("Keine Spiele mit Quoten – nichts hochgeladen"); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
