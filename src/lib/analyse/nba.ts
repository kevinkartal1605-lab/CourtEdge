/**
 * Screenshot-Analyse NBA: rechnet aus ausgelesenen Buchmacher-Linien (Betano) Chancen,
 * Wert und einen auswertbaren Tipp (Pick) für Kombi/Schein.
 *
 * Spieler-Märkte: Punkte, Rebounds, Assists, Dreier, Pkt+Reb+Ast, Double-Double
 * Spiel-Märkte:   Sieg, Handicap, Gesamtpunkte, Teampunkte
 */
import { getPlayerImage, normalCdf, pickHit, pointsOverChance, projectedValue, type Pick } from "@/lib/nba/picks";
import type { DashboardData, GameForecast, NbaGame, PlayerProjection, ProjectionAdjustment, TeamSeasonStat } from "@/lib/nba/types";

export type LineKind = "plus" | "over" | "under" | "yes" | "no" | "pick";
export type RawLine = { kind: LineKind; value: number; odds: number };
export type Item = { type: "player" | "game"; market: string; name: string; team?: string; match?: string; lines: RawLine[] };

export const MARKETS: Record<string, { label: string; type: "player" | "game" }> = {
  points: { label: "Punkte", type: "player" },
  rebounds: { label: "Rebounds", type: "player" },
  assists: { label: "Assists", type: "player" },
  threes: { label: "Dreier", type: "player" },
  pra: { label: "Pkt+Reb+Ast", type: "player" },
  dd: { label: "Double-Double", type: "player" },
  td: { label: "Triple-Double", type: "player" },
  most_points: { label: "Meiste Punkte im Spiel", type: "player" },
  most_reb: { label: "Meiste Rebounds im Spiel", type: "player" },
  most_ast: { label: "Meiste Assists im Spiel", type: "player" },
  winner: { label: "Sieg", type: "game" },
  handicap: { label: "Handicap", type: "game" },
  total: { label: "Gesamtpunkte", type: "game" },
  team_total: { label: "Teampunkte", type: "game" },
};
export const PLAYER_MARKETS = Object.keys(MARKETS).filter((k) => MARKETS[k].type === "player");

export type Row = {
  key: string; itemKey: string; market: string; subject: string; teamAbbr?: string;
  game: NbaGame; label: string; short: string; odds: number;
  chance: number; model: number; hit?: number; hits: number; games: number; value: number; suspect: boolean;
  pick: Pick; history: number[]; forecast?: number; factors: string[]; injury?: string; image?: string;
  /** erwartete Minuten (Spieler) und gespielte Minuten der letzten Spiele */
  minutes?: number; minutesHistory?: (number | undefined)[];
};

/* ---------- Hilfen ---------- */
export const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[.'’`-]/g, " ").replace(/\b(jr|sr|ii|iii|iv)\b/g, " ").replace(/\s+/g, " ").trim();

export const itemKey = (i: Pick2<Item, "type" | "market" | "name">) => `${i.type}|${i.market}|${norm(i.name)}`;
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
function std(xs: number[]) {
  if (xs.length < 2) return 0;
  const m = avg(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
function poissonAtLeast(lambda: number, k: number) {
  if (k <= 0) return 1;
  let term = Math.exp(-lambda), sum = term;
  for (let i = 1; i < k; i++) { term *= lambda / i; sum += term; }
  return Math.max(0, Math.min(1, 1 - sum));
}
const de = (n: number, d = 1) => n.toLocaleString("de-DE", { maximumFractionDigits: d });
const signed = (n: number, d = 1) => `${n > 0 ? "+" : ""}${de(n, d)}`;

export function factorText(a: ProjectionAdjustment): string {
  const v = a.percent !== undefined && a.percent !== 0 ? ` ${signed(a.percent, 0)} %`
    : a.points !== undefined && a.points !== 0 ? ` ${signed(a.points)} Pkt` : "";
  return `${a.label}${v}`;
}

/** „Nesmith, Aaron“ (so schreibt Betano auf dem Wettschein) → „Aaron Nesmith“ */
export const flipName = (name: string) => { const m = name.match(/^\s*([^,]+?)\s*,\s*([^,]+?)\s*$/); return m ? `${m[2]} ${m[1]}` : name; };

function findPlayer(name: string, pool: { p: PlayerProjection; game: NbaGame; f: GameForecast }[]) {
  const hit = findPlayerOnce(norm(flipName(name)), pool);
  if (hit) return hit;
  // Bilderkennung liefert manchmal „Jones Tre“ (Nachname zuerst, ohne Komma) – umgedreht nochmal
  const w = norm(flipName(name)).split(" ");
  return w.length >= 2 ? findPlayerOnce([...w.slice(1), w[0]].join(" "), pool) ?? findPlayerOnce([w[w.length - 1], ...w.slice(0, -1)].join(" "), pool) : undefined;
}
function findPlayerOnce(n: string, pool: { p: PlayerProjection; game: NbaGame; f: GameForecast }[]) {
  const exact = pool.find((x) => norm(x.p.playerName) === n);
  if (exact) return exact;
  const parts = n.split(" "), last = parts[parts.length - 1], first = parts[0]?.[0];
  const byLast = pool.filter((x) => { const q = norm(x.p.playerName).split(" "); return q[q.length - 1] === last; });
  // Nur Nachname reicht nicht (sonst wird z. B. ein Euroleague-Spieler einem NBA-Spieler gleichen Namens zugeordnet)
  return byLast.find((x) => norm(x.p.playerName)[0] === first) ?? (parts.length === 1 && byLast.length === 1 ? byLast[0] : undefined);
}

/** Team aus Name/Stadt/Kürzel in einem Spiel finden */
function teamScore(text: string, t: NbaGame["homeTeam"]) {
  const s = ` ${norm(text)} `;
  if (!s.trim()) return 0;
  if (s.trim() === t.abbreviation.toLowerCase()) return 5;
  const name = norm(t.name), city = norm(t.city ?? "");
  const nick = name.startsWith(city) && city ? name.slice(city.length).trim() : name;
  if (nick && s.includes(` ${nick} `)) return 4;
  if (name && s.includes(` ${name} `)) return 4;
  if (city && s.includes(` ${city} `)) return 2;
  return 0;
}
function findGame(item: Item, games: NbaGame[]): { game: NbaGame; team?: NbaGame["homeTeam"] } | undefined {
  const texts = [item.name, item.team ?? "", item.match ?? ""].filter(Boolean);
  let best: { game: NbaGame; team?: NbaGame["homeTeam"]; score: number } | undefined;
  for (const g of games) {
    const both = item.match ? teamScore(item.match, g.homeTeam) + teamScore(item.match, g.awayTeam) : 0;
    for (const t of [g.homeTeam, g.awayTeam]) {
      // der Name des Tipps zählt vor dem Feld „team“ (das liest die Bilderkennung oft vom ersten Team im Spiel ab)
      const byName = teamScore(item.name, t);
      const own = byName || (item.type === "game" && [g.homeTeam, g.awayTeam].some((x) => teamScore(item.name, x)) ? 0 : teamScore(item.team ?? "", t));
      const score = own * 2 + both;
      if (score > 0 && (!best || score > best.score)) best = { game: g, team: own ? t : undefined, score };
    }
  }
  return best;
}

/** Linie → Richtung/Schwelle. „19+“ = mindestens 19, „Über 14,5“ = mindestens 15, „Unter 14,5“ = höchstens 14 */
function lineOf(l: RawLine) {
  const dir: "OVER" | "UNDER" = l.kind === "under" || l.kind === "no" ? "UNDER" : "OVER";
  const short = l.kind === "plus" ? `${de(l.value)}+` : `${dir === "OVER" ? "Über" : "Unter"} ${de(l.value)}`;
  return { dir, line: l.value, short };
}
function normalChance(dir: "OVER" | "UNDER", line: number, mean: number, sd: number) {
  return dir === "OVER" ? 1 - normalCdf((Math.ceil(line) - 0.5 - mean) / sd) : normalCdf((Math.floor(line) + 0.5 - mean) / sd);
}

function finish(row: Omit<Row, "chance" | "value" | "suspect" | "hits" | "games" | "hit"> & { injuryOut?: boolean }): Row {
  const h = row.history;
  const hits = h.filter((v) => pickHit(row.pick, v)).length;
  const hit = h.length >= 5 ? hits / h.length : undefined;
  const { injuryOut, ...rest } = row;
  // Trefferquote der letzten Spiele nur zu 20 %: im Saison-Test machte ein höherer
  // Anteil die Chancen schlechter (zufällige Serien zählten zu viel).
  let chance = hit === undefined ? row.model : 0.2 * hit + 0.8 * row.model;
  if (injuryOut) chance = 0;
  row.pick.hitRate = hit; row.pick.sampleSize = h.length; row.pick.recentValues = h;
  row.pick.probability = Math.round(chance * 100); row.pick.modelProbability = Math.round(row.model * 100);
  return {
    ...rest, hit, hits, games: h.length, chance,
    value: chance * row.odds - 1,
    // Buchmacher liegen nie 40 Prozentpunkte neben dem Modell – dann wurde die Linie falsch gelesen
    suspect: Math.abs(row.model - 1 / row.odds) > 0.4,
  };
}

/* ---------- Spieler ---------- */
const NBA_MARKET: Record<string, NonNullable<Pick["market"]>> = { points: "PTS", rebounds: "REB", assists: "AST", threes: "3PM", pra: "PRA", dd: "DD", td: "TD" };

function playerHistory(p: PlayerProjection, market: string): number[] {
  return (p.recentGames ?? []).slice(0, 15).map((g) => {
    switch (market) {
      case "points": return g.points;
      case "rebounds": return g.rebounds;
      case "assists": return g.assists;
      case "threes": return g.threePointersMadePerGame ?? NaN;
      case "pra": return g.points + g.rebounds + g.assists;
      case "dd": return Number([g.points, g.rebounds, g.assists].filter((v) => v >= 10).length >= 2);
      case "td": return Number([g.points, g.rebounds, g.assists].filter((v) => v >= 10).length >= 3);
      default: return NaN;
    }
  }).filter((v) => Number.isFinite(v));
}

/* ---------- „Die meisten Punkte/Rebounds/Assists im Spiel“ ---------- */
const MOST: Record<string, { stat: "PTS" | "REB" | "AST"; hist: "points" | "rebounds" | "assists"; pick: "MOST_PTS" | "MOST_REB" | "MOST_AST"; word: string }> = {
  most_points: { stat: "PTS", hist: "points", pick: "MOST_PTS", word: "Punkte" },
  most_reb: { stat: "REB", hist: "rebounds", pick: "MOST_REB", word: "Rebounds" },
  most_ast: { stat: "AST", hist: "assists", pick: "MOST_AST", word: "Assists" },
};
const mostCache = new Map<string, Map<string, number>>();
/**
 * Chance jedes Spielers, im Spiel die meisten Punkte/Rebounds/Assists zu haben: 8.000 simulierte
 * Spiele mit Prognose und typischer Schwankung jedes Spielers (Punkte mit schwachen Spielen wie im
 * Saison-Test). Gleichstand wird geteilt (Betano: Einsatz geteilt, „Dead Heat“).
 */
function mostChances(f: GameForecast, key: string): Map<string, number> {
  const cfg = MOST[key];
  const ck = `${f.gameId}|${key}|${f.playerProjections.length}`;
  const hit = mostCache.get(ck);
  if (hit) return hit;
  const players = f.playerProjections.filter((p) => p.injury?.status !== "OUT" && p.injury?.status !== "DOUBTFUL" && (p.expectedMinutes ?? 0) >= 8)
    .map((p) => {
      const mean = projectedValue(p, cfg.stat);
      const sd = cfg.stat === "PTS" ? Math.max(2.5, p.pointsSpread ?? std(playerHistory(p, "points"))) * 1.1 : Math.max(1.2, std(playerHistory(p, cfg.hist)));
      return { id: String(p.id), mean, sd };
    }).filter((p) => p.mean > 0.5);
  // fester Zufallsstartwert: gleiche Daten → gleiche Chancen
  let seed = 123456789;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const wins = new Map<string, number>(players.map((p) => [p.id, 0]));
  const N = 8000;
  for (let i = 0; i < N; i++) {
    let best = -1, leaders: string[] = [];
    for (const p of players) {
      let mu = p.mean, sd = p.sd;
      if (cfg.stat === "PTS" && rnd() < 0.1) { mu = p.mean * 0.5; sd = Math.max(2.5, p.sd * 0.7); }
      const v = Math.max(0, Math.round(mu + sd * gauss()));
      if (v > best) { best = v; leaders = [p.id]; } else if (v === best) leaders.push(p.id);
    }
    for (const id of leaders) wins.set(id, (wins.get(id) ?? 0) + 1 / leaders.length);
  }
  const out = new Map([...wins].map(([id, w]) => [id, w / N]));
  mostCache.set(ck, out);
  return out;
}

function mostRows(item: Item, p: PlayerProjection, game: NbaGame, f: GameForecast): Row[] {
  const cfg = MOST[item.market];
  const chance = mostChances(f, item.market).get(String(p.id)) ?? 0;
  const label = `${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`;
  const mean = projectedValue(p, cfg.stat);
  // Verlauf: wie oft war er in seinem Team der Beste? (nur eigenes Team bekannt)
  const history = playerHistory(p, cfg.hist);
  return item.lines.filter((l) => l.odds > 1).map((l) => {
    const pick: Pick = {
      id: `betano-${game.id}-${p.id}-${cfg.pick}`, gameId: game.id, gameLabel: label, playerId: String(p.id), teamAbbreviation: p.teamAbbreviation,
      type: "Spieler", name: p.playerName, value: mean, line: 0, direction: "OVER", market: cfg.pick,
      quality: p.dataQuality ?? "unknown", uncertainty: p.uncertaintyRange, trend: p.trend, playerImage: getPlayerImage(p),
      odds: l.odds, bookmaker: "Betano", injuryStatus: p.injury?.status, factors: p.adjustments,
      probability: Math.round(chance * 100), modelProbability: Math.round(chance * 100),
    };
    return {
      key: pick.id, itemKey: itemKey(item), market: item.market, subject: p.playerName, teamAbbr: p.teamAbbreviation, game,
      label: `${p.playerName} – meiste ${cfg.word}`, short: `Meiste ${cfg.word}`, odds: l.odds,
      chance, model: chance, hit: undefined, hits: 0, games: 0, value: chance * l.odds - 1, suspect: false,
      pick, history, forecast: mean, factors: (p.adjustments ?? []).map(factorText).slice(0, 4),
      injury: p.injury && p.injury.status !== "AVAILABLE" ? p.injury.status : undefined, image: getPlayerImage(p),
      minutes: p.expectedMinutes || undefined,
    };
  });
}

function playerRows(item: Item, p: PlayerProjection, game: NbaGame, f: GameForecast): Row[] {
  if (MOST[item.market]) return mostRows(item, p, game, f);
  const market = item.market, nm = NBA_MARKET[market];
  if (!nm) return [];
  const label = `${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`;
  const history = playerHistory(p, market);
  const pts = projectedValue(p, "PTS"), reb = projectedValue(p, "REB"), ast = projectedValue(p, "AST");
  const ptsSd = Math.max(2.5, p.pointsSpread ?? std(playerHistory(p, "points")));
  const rebSd = Math.max(1.2, std(playerHistory(p, "rebounds"))), astSd = Math.max(1.2, std(playerHistory(p, "assists")));
  const threes = playerHistory(p, "threes");
  const mean = market === "points" ? pts : market === "rebounds" ? reb : market === "assists" ? ast
    : market === "pra" ? pts + reb + ast
    : market === "threes" ? 0.7 * avg(threes.slice(0, 10)) + 0.3 * avg(threes) : NaN;
  const sd = market === "points" ? ptsSd : market === "rebounds" ? rebSd : market === "assists" ? astSd
    : market === "pra" ? Math.max(3.5, std(history)) : 1;
  const factors = (p.adjustments ?? []).map(factorText);
  const why = [p.injury?.injuryType, p.injury?.injuryDetail].filter(Boolean).join(" ") || (p.injury?.reason && p.injury.reason.length <= 30 ? p.injury.reason : "");
  const injury = p.injury && p.injury.status !== "AVAILABLE" ? `${p.injury.status}${why ? ` (${why})` : ""}` : undefined;

  return item.lines.flatMap((l) => {
    const yesNo = market === "dd" || market === "td";
    if (yesNo ? !["yes", "no", "plus", "over"].includes(l.kind) : !["plus", "over", "under"].includes(l.kind)) return [];
    let dir: "OVER" | "UNDER", line: number, short: string, model: number;
    if (yesNo) {
      dir = l.kind === "no" ? "UNDER" : "OVER"; line = 0.5; short = dir === "OVER" ? "Ja" : "Nein";
      const a = normalChance("OVER", 10, pts, ptsSd), b = normalChance("OVER", 10, reb, rebSd), c = normalChance("OVER", 10, ast, astSd);
      const yes = market === "td" ? a * b * c : a * b + a * c + b * c - 2 * a * b * c;
      model = dir === "OVER" ? yes : 1 - yes;
    } else {
      ({ dir, line, short } = lineOf(l));
      if (!Number.isFinite(mean)) return [];
      model = market === "threes"
        ? (dir === "OVER" ? poissonAtLeast(mean, Math.ceil(line)) : 1 - poissonAtLeast(mean, Math.floor(line) + 1))
        : market === "points"
          ? (dir === "OVER" ? pointsOverChance(Math.ceil(line) - 0.5, mean, sd) : 1 - pointsOverChance(Math.floor(line) + 0.5, mean, sd))
          : normalChance(dir, line, mean, sd);
    }
    const key = `betano-${game.id}-${p.id}-${nm}-${dir}-${line}`;
    const pick: Pick = {
      id: key, gameId: game.id, gameLabel: label, playerId: String(p.id), teamAbbreviation: p.teamAbbreviation,
      type: "Spieler", name: p.playerName, value: Number.isFinite(mean) ? mean : 0, line, direction: dir, market: nm,
      quality: p.dataQuality ?? "unknown", uncertainty: p.uncertaintyRange, trend: p.trend, playerImage: getPlayerImage(p),
      odds: l.odds, bookmaker: "Betano", injuryStatus: p.injury?.status, factors: p.adjustments,
    };
    return [finish({
      key, itemKey: itemKey(item), market, subject: p.playerName, teamAbbr: p.teamAbbreviation, game,
      label: yesNo ? `${p.playerName} ${MARKETS[market].label} ${short}` : `${p.playerName} ${short} ${MARKETS[market].label}`,
      short, odds: l.odds, model, pick, history, forecast: Number.isFinite(mean) ? mean : undefined,
      factors, injury, image: getPlayerImage(p), injuryOut: p.injury?.status === "OUT",
      minutes: p.expectedMinutes || undefined, minutesHistory: (p.recentGames ?? []).slice(0, 15).map((g) => g.minutes),
    })];
  });
}

/* ---------- Spiel ---------- */
function teamGames(stats: TeamSeasonStat[] | undefined, abbr: string) {
  return (stats ?? []).find((s) => s.team.abbreviation === abbr)?.games.slice(0, 15) ?? [];
}

function gameRows(item: Item, game: NbaGame, team: NbaGame["homeTeam"] | undefined, f: GameForecast, nba: DashboardData): Row[] {
  const label = `${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`;
  const tp = (abbr: string) => f.teamPointsProjections?.find((t) => t.teamAbbreviation === abbr);
  const home = tp(game.homeTeam.abbreviation), away = tp(game.awayTeam.abbreviation);
  // „Gesamtpunkte“ unter 160 mit Team = Teampunkte (ein ganzes NBA-Spiel hat 200+)
  const market = item.market === "total" && team && item.lines.every((l) => l.value < 160) ? "team_total" : item.market;
  const needsTeam = market !== "total";
  if (needsTeam && !team) return [];
  const T = team?.abbreviation ?? "";
  const opp = T === game.homeTeam.abbreviation ? game.awayTeam.abbreviation : game.homeTeam.abbreviation;
  const own = tp(T), other = tp(opp);
  const factors = [...new Set(market === "total"
    ? [...(home?.adjustments ?? []).map((a) => `${game.homeTeam.abbreviation}: ${factorText(a)}`), ...(away?.adjustments ?? []).map((a) => `${game.awayTeam.abbreviation}: ${factorText(a)}`)]
    : (own?.adjustments ?? []).map(factorText))].slice(0, 6);
  const winHome = f.homeWinProbability > 1 ? f.homeWinProbability / 100 : f.homeWinProbability;

  return item.lines.flatMap((l) => {
    let model: number, history: number[], pick: Pick, short: string, title: string, forecast: number | undefined;
    const base = { gameId: game.id, gameLabel: label, quality: "medium" as const, odds: l.odds, bookmaker: "Betano" };
    if (market === "winner") {
      // Siegchance aus der Punkteprognose (passt zu Handicap/Gesamtpunkten); sonst Vorhersage des Spiels
      const fromMargin = own && other ? 1 - normalCdf(-(own.projectedPoints - other.projectedPoints) / 12.5) : NaN;
      const p = Number.isFinite(fromMargin) ? fromMargin : T === game.homeTeam.abbreviation ? winHome : 1 - winHome;
      if (!Number.isFinite(p)) return [];
      forecast = own && other ? own.projectedPoints - other.projectedPoints : undefined;
      model = p; short = "Sieg"; title = `${T} gewinnt`;
      history = teamGames(nba.teamStats, T).map((g) => (g.result === "W" ? 1 : 0));
      pick = { ...base, id: `betano-${game.id}-WINNER-${T}`, teamAbbreviation: T, type: "Team", name: T, value: p * 100, line: 0, direction: "SIEG", market: "WINNER" };
    } else if (market === "handicap") {
      if (!own || !other) return [];
      const L = l.value, mu = own.projectedPoints - other.projectedPoints;
      forecast = mu;
      model = 1 - normalCdf((-L - mu) / 12.5);
      short = `${L > 0 ? "+" : ""}${de(L)}`; title = `${T} ${short} Handicap`;
      history = teamGames(nba.teamStats, T).map((g) => g.pointsScored - g.pointsAllowed);
      pick = { ...base, id: `betano-${game.id}-HANDICAP-${T}-${L}`, teamAbbreviation: T, type: "Team", name: T, value: mu, line: L, direction: "HANDICAP", market: "HANDICAP" };
    } else if (market === "total" || market === "team_total") {
      if (!["over", "under", "plus"].includes(l.kind)) return [];
      const { dir, line, short: s } = lineOf(l);
      short = s;
      if (market === "total") {
        if (!home || !away) return [];
        const mu = f.projectedTotalPoints ?? home.projectedPoints + away.projectedPoints;
        forecast = mu; model = normalChance(dir, line, mu, 17);
        history = [game.homeTeam.abbreviation, game.awayTeam.abbreviation].flatMap((a) => teamGames(nba.teamStats, a).map((g) => g.pointsScored + g.pointsAllowed));
        title = `Gesamtpunkte ${short}`;
        pick = { ...base, id: `betano-${game.id}-TOTAL-${dir}-${line}`, type: "Gesamtpunkte", name: `Gesamtpunkte ${label}`, value: mu, line, direction: dir, market: "TOTAL" };
      } else {
        if (!own) return [];
        forecast = own.projectedPoints; model = normalChance(dir, line, own.projectedPoints, 11);
        history = teamGames(nba.teamStats, T).map((g) => g.pointsScored);
        title = `${T} ${short} Punkte`;
        pick = { ...base, id: `betano-${game.id}-TEAM-${T}-${dir}-${line}`, teamAbbreviation: T, type: "Team", name: T, value: own.projectedPoints, line, direction: dir, market: "TEAM" };
      }
    } else return [];
    return [finish({
      key: pick.id, itemKey: itemKey(item), market, subject: market === "total" ? label : T, teamAbbr: T || undefined, game,
      label: title, short, odds: l.odds, model, pick, history, forecast, factors,
    })];
  });
}

/* ---------- Alles zusammen ---------- */
export function rateItems(items: Item[], nba: DashboardData) {
  const games = (nba.games ?? []).filter((g) => g.status !== "completed");
  const byId = new Map(games.map((g) => [g.id, g]));
  const forecasts = new Map((nba.forecasts ?? []).map((f) => [f.gameId, f]));
  const pool = (nba.forecasts ?? []).flatMap((f) => { const game = byId.get(f.gameId); return game ? f.playerProjections.map((p) => ({ p, game, f })) : []; })
    .sort((a, b) => Date.parse(a.game.date ?? "") - Date.parse(b.game.date ?? ""));
  const rows: Row[] = [], missing: string[] = [];
  for (const item of items) {
    if (!MARKETS[item.market]) { missing.push(`${item.name || item.match || "?"} (${item.market})`); continue; }
    if (item.type === "player") {
      const hit = findPlayer(item.name, pool);
      if (!hit) { missing.push(item.name); continue; }
      rows.push(...playerRows(item, hit.p, hit.game, hit.f));
    } else {
      const g = findGame(item, games);
      const f = g && forecasts.get(g.game.id);
      if (!g || !f) { missing.push(`${MARKETS[item.market].label}: ${item.name || item.match || "?"}`); continue; }
      rows.push(...gameRows(item, g.game, g.team, f, nba));
    }
  }
  return { rows, missing };
}
