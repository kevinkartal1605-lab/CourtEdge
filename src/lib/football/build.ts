/**
 * Baut das Fußball-Paket aus den kostenlosen ESPN-Daten.
 * Läuft in der GitHub Action "Fußball-Daten" (nicht auf Cloudflare: viel zu viele Abfragen).
 */
import { markWithoutTeammates } from "../sport/without";
import type {
  FootballPlayer, FootballPlayerGame, FootballLeague, FootballSnapshot, LeagueData, MarketKey, MatchOdds, Rate, Scorer, Standing, TeamForm, TeamMatch, TeamRef, TeamSeason, UpcomingMatch,
} from "./types";

export const LEAGUES: FootballLeague[] = [
  { slug: "ger.1", name: "Bundesliga", country: "Deutschland" },
  { slug: "ger.2", name: "2. Bundesliga", country: "Deutschland" },
  { slug: "ger.dfb_pokal", name: "DFB-Pokal", country: "Deutschland" },
  { slug: "eng.1", name: "Premier League", country: "England" },
  { slug: "eng.2", name: "Championship", country: "England" },
  { slug: "esp.1", name: "LaLiga", country: "Spanien" },
  { slug: "ita.1", name: "Serie A", country: "Italien" },
  { slug: "fra.1", name: "Ligue 1", country: "Frankreich" },
  { slug: "ned.1", name: "Eredivisie", country: "Niederlande" },
  { slug: "por.1", name: "Primeira Liga", country: "Portugal" },
  { slug: "tur.1", name: "Süper Lig", country: "Türkei" },
  { slug: "aut.1", name: "Bundesliga AT", country: "Österreich" },
  { slug: "bel.1", name: "Pro League", country: "Belgien" },
  { slug: "sco.1", name: "Premiership", country: "Schottland" },
  { slug: "uefa.champions", name: "Champions League", country: "Europa" },
  { slug: "uefa.europa", name: "Europa League", country: "Europa" },
  { slug: "uefa.europa.conf", name: "Conference League", country: "Europa" },
];

const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const STANDINGS = "https://site.api.espn.com/apis/v2/sports/soccer";
const FORM_GAMES = 10;
const DAYS_BACK = 150;
const DAYS_AHEAD = 7;

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

let requestCount = 0;
async function getJson(url: string): Promise<any | null> {
  // ESPN bremst bei vielen Abfragen (429/5xx) – dann länger warten statt sofort aufgeben
  const waits = [1500, 4000, 9000, 15000];
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    requestCount++;
    try {
      const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; CourtEdge/1.0)" } });
      if (res.ok) return await res.json();
      if (res.status === 404 || res.status === 400) return null;
    } catch { /* nochmal */ }
    if (attempt < waits.length) await new Promise((r) => setTimeout(r, waits[attempt]));
  }
  return null;
}

/** Kleine Warteschlange, damit nicht hunderte Abfragen gleichzeitig laufen */
async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

/** Alle Spiele einer Liga im Zeitraum, wochenweise abgefragt (Rückfall: tageweise). */
async function leagueEvents(slug: string, from: Date, to: Date): Promise<any[]> {
  const ranges: [Date, Date][] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) {
    const end = addDays(start, 6) > to ? to : addDays(start, 6);
    ranges.push([start, end]);
  }
  const chunks = await pool(ranges, 4, async ([a, b]) => {
    const data = await getJson(`${BASE}/${slug}/scoreboard?dates=${ymd(a)}-${ymd(b)}&limit=200`);
    if (data && Array.isArray(data.events)) return data.events as any[];
    // Wochenabfrage klappt nicht: Tag für Tag
    const days: Date[] = [];
    for (let d = a; d <= b; d = addDays(d, 1)) days.push(d);
    const perDay = await pool(days, 3, (d) => getJson(`${BASE}/${slug}/scoreboard?dates=${ymd(d)}`));
    return perDay.flatMap((x) => (Array.isArray(x?.events) ? x.events : []));
  });
  const seen = new Set<string>();
  return chunks.flat().filter((e) => e?.id && !seen.has(String(e.id)) && seen.add(String(e.id)));
}

const statValue = (competitor: any, name: string): number | null => {
  const s = (competitor?.statistics ?? []).find((x: any) => x?.name === name);
  const n = Number(s?.displayValue ?? s?.value);
  return Number.isFinite(n) ? n : null;
};

/** Minute aus "19'" oder "45'+2'" – nur die Grundminute zählt für die Halbzeit */
const baseMinute = (detail: any): number | null => {
  const text = String(detail?.clock?.displayValue ?? "");
  const m = text.match(/^(\d+)/);
  if (m) return Number(m[1]);
  const secs = Number(detail?.clock?.value);
  return Number.isFinite(secs) ? Math.floor(secs / 60) : null;
};

function teamRef(c: any): TeamRef {
  return {
    id: String(c?.team?.id ?? ""),
    name: String(c?.team?.displayName ?? c?.team?.name ?? "?"),
    abbreviation: String(c?.team?.abbreviation ?? ""),
    logo: c?.team?.logo ?? c?.team?.logos?.[0]?.href,
  };
}

function americanToDecimal(v: unknown): number | undefined {
  const s = String(v ?? "").trim();
  if (!s || s === "EVEN") return s === "EVEN" ? 2 : undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return undefined;
  const dec = n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
  return Math.round(dec * 100) / 100;
}

function parseOdds(comp: any): MatchOdds | undefined {
  const o = comp?.odds?.[0];
  if (!o) return undefined;
  const ml = o.moneyline ?? {};
  const pick = (side: any) => side?.close?.odds ?? side?.current?.odds ?? side?.open?.odds;
  const odds: MatchOdds = {
    provider: o.provider?.name,
    home: americanToDecimal(pick(ml.home)),
    away: americanToDecimal(pick(ml.away)),
    draw: americanToDecimal(pick(ml.draw) ?? o.drawOdds?.moneyLine),
    overUnder: Number.isFinite(Number(o.overUnder)) ? Number(o.overUnder) : undefined,
    over: americanToDecimal(pick(o.total?.over)),
    under: americanToDecimal(pick(o.total?.under)),
  };
  return Object.values(odds).some((v) => v !== undefined) ? odds : undefined;
}

/** Ein abgeschlossenes Spiel in zwei Team-Sichten zerlegen */
function teamMatches(event: any, leagueName: string): [string, TeamMatch][] {
  const comp = event?.competitions?.[0];
  const cs = comp?.competitors ?? [];
  if (cs.length !== 2) return [];
  const details: any[] = Array.isArray(comp?.details) ? comp.details : [];
  const goalsTotal = cs.reduce((s: number, c: any) => s + (Number(c?.score) || 0), 0);
  const goalDetails = details.filter((d) => d?.scoringPlay);
  // Halbzeitstand nur, wenn die Tor-Einträge vollständig sind
  const htKnown = goalDetails.length === goalsTotal;
  const statsKnown = cs.some((c: any) => (statValue(c, "wonCorners") ?? 0) > 0 || (statValue(c, "totalShots") ?? 0) > 0);
  const cardsKnown = details.length > 0 || goalsTotal === 0;

  return cs.map((c: any): [string, TeamMatch] => {
    const other = cs.find((x: any) => x !== c);
    const id = String(c?.team?.id ?? "");
    const firstHalf = (teamId: string) =>
      goalDetails.filter((d) => String(d?.team?.id ?? "") === teamId && (baseMinute(d) ?? 99) <= 45).length;
    const cards = (teamId: string, kind: "yellow" | "red") =>
      details.filter((d) => String(d?.team?.id ?? "") === teamId && (kind === "yellow" ? d?.yellowCard : d?.redCard)).length;
    return [id, {
      eventId: String(event.id),
      date: String(event.date ?? ""),
      league: leagueName,
      opponent: String(other?.team?.displayName ?? "?"),
      home: c?.homeAway === "home",
      goalsFor: Number(c?.score) || 0,
      goalsAgainst: Number(other?.score) || 0,
      htFor: htKnown ? firstHalf(id) : null,
      htAgainst: htKnown ? firstHalf(String(other?.team?.id ?? "")) : null,
      cornersFor: statsKnown ? statValue(c, "wonCorners") : null,
      cornersAgainst: statsKnown ? statValue(other, "wonCorners") : null,
      yellowFor: cardsKnown ? cards(id, "yellow") : null,
      yellowAgainst: cardsKnown ? cards(String(other?.team?.id ?? ""), "yellow") : null,
      redFor: cardsKnown ? cards(id, "red") : null,
      firstGoal: goalsTotal === 0 ? "none" : !htKnown ? null : (() => {
        const first = [...goalDetails].sort((x, y) => (Number(x?.clock?.value) || 0) - (Number(y?.clock?.value) || 0))[0];
        return String(first?.team?.id ?? "") === id ? "for" : "against";
      })(),
    }];
  });
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

function rate(matches: TeamMatch[], test: (m: TeamMatch) => boolean | null): Rate {
  const usable = matches.map(test).filter((x): x is boolean => x !== null);
  return { hits: usable.filter(Boolean).length, games: usable.length };
}

function buildForm(team: TeamRef, all: TeamMatch[]): TeamForm {
  const matches = all.slice(0, FORM_GAMES);
  const ht = (m: TeamMatch) => (m.htFor === null || m.htAgainst === null ? null : m.htFor + m.htAgainst);
  const rates: Record<MarketKey, Rate> = {
    scored05: rate(matches, (m) => m.goalsFor >= 1),
    scored15: rate(matches, (m) => m.goalsFor >= 2),
    over15: rate(matches, (m) => m.goalsFor + m.goalsAgainst >= 2),
    over25: rate(matches, (m) => m.goalsFor + m.goalsAgainst >= 3),
    btts: rate(matches, (m) => m.goalsFor >= 1 && m.goalsAgainst >= 1),
    halfOver05: rate(matches, (m) => (m.htFor === null || m.htAgainst === null ? null : m.htFor + m.htAgainst >= 1)),
    winOrDraw: rate(matches, (m) => m.goalsFor >= m.goalsAgainst),
    win: rate(matches, (m) => m.goalsFor > m.goalsAgainst),
    notLose2: rate(matches, (m) => m.goalsAgainst - m.goalsFor < 2),
    over35: rate(matches, (m) => m.goalsFor + m.goalsAgainst >= 4),
    under25: rate(matches, (m) => m.goalsFor + m.goalsAgainst <= 2),
    under35: rate(matches, (m) => m.goalsFor + m.goalsAgainst <= 3),
    bttsNo: rate(matches, (m) => m.goalsFor === 0 || m.goalsAgainst === 0),
    halfOver15: rate(matches, (m) => (ht(m) === null ? null : (ht(m) as number) >= 2)),
    secondHalfOver05: rate(matches, (m) => (ht(m) === null ? null : m.goalsFor + m.goalsAgainst - (ht(m) as number) >= 1)),
    secondHalfOver15: rate(matches, (m) => (ht(m) === null ? null : m.goalsFor + m.goalsAgainst - (ht(m) as number) >= 2)),
    scoredFirstHalf: rate(matches, (m) => (m.htFor === null ? null : m.htFor >= 1)),
    cleanSheet: rate(matches, (m) => m.goalsAgainst === 0),
    winToNil: rate(matches, (m) => m.goalsFor > 0 && m.goalsAgainst === 0),
    htNotBehind: rate(matches, (m) => (m.htFor === null || m.htAgainst === null ? null : m.htFor >= m.htAgainst)),
    htLead: rate(matches, (m) => (m.htFor === null || m.htAgainst === null ? null : m.htFor > m.htAgainst)),
    winBy2: rate(matches, (m) => m.goalsFor - m.goalsAgainst >= 2),
    cornersTeamOver45: rate(matches, (m) => (m.cornersFor === null ? null : m.cornersFor >= 5)),
    cornersOver85: rate(matches, (m) => (m.cornersFor === null || m.cornersAgainst === null ? null : m.cornersFor + m.cornersAgainst >= 9)),
    cornersOver95: rate(matches, (m) => (m.cornersFor === null || m.cornersAgainst === null ? null : m.cornersFor + m.cornersAgainst >= 10)),
    yellowTeamOver15: rate(matches, (m) => (m.yellowFor === null ? null : m.yellowFor >= 2)),
    yellowOver35: rate(matches, (m) => (m.yellowFor === null || m.yellowAgainst === null ? null : m.yellowFor + m.yellowAgainst >= 4)),
  };
  return {
    team,
    matches,
    rates,
    avgGoalsFor: avg(matches.map((m) => m.goalsFor)),
    avgGoalsAgainst: avg(matches.map((m) => m.goalsAgainst)),
    avgCornersFor: avg(matches.map((m) => m.cornersFor).filter((x): x is number => x !== null)),
    avgYellow: avg(matches.map((m) => m.yellowFor).filter((x): x is number => x !== null)),
  };
}

function standingEntries(data: any): any[] {
  const out: any[] = [];
  const walk = (node: any) => {
    if (!node) return;
    if (Array.isArray(node?.standings?.entries)) out.push(...node.standings.entries);
    if (Array.isArray(node?.children)) node.children.forEach(walk);
  };
  walk(data);
  return out;
}

function parseStandings(data: any): Standing[] {
  const stat = (e: any, name: string) => {
    const s = (e?.stats ?? []).find((x: any) => x?.name === name);
    const n = Number(s?.value ?? s?.displayValue);
    return Number.isFinite(n) ? n : 0;
  };
  return standingEntries(data).map((e: any) => ({
    team: teamRef(e),
    rank: stat(e, "rank"),
    played: stat(e, "gamesPlayed"),
    won: stat(e, "wins"),
    drawn: stat(e, "ties"),
    lost: stat(e, "losses"),
    goalsFor: stat(e, "pointsFor"),
    goalsAgainst: stat(e, "pointsAgainst"),
    goalDiff: stat(e, "pointDifferential"),
    points: stat(e, "points"),
  })).filter((x) => x.team.id).sort((a, b) => a.rank - b.rank || b.points - a.points);
}

/** Torschützen aus den Tor-Einträgen der Spiele zählen (ohne Eigentore) */
function countScorers(events: any[], leagueName = ""): Scorer[] {
  const map = new Map<string, Scorer>();
  for (const event of events) {
    if (!event?.status?.type?.completed) continue;
    const comp = event?.competitions?.[0];
    const teams = new Map<string, string>((comp?.competitors ?? []).map((c: any) => [String(c?.team?.id ?? ""), String(c?.team?.displayName ?? "")]));
    for (const d of comp?.details ?? []) {
      if (!d?.scoringPlay || d?.ownGoal) continue;
      const athlete = d?.athletesInvolved?.[0];
      if (!athlete) continue;
      const playerId = String(athlete.id ?? athlete.displayName ?? "");
      const teamId = String(d?.team?.id ?? athlete?.team?.id ?? "");
      const entry = map.get(playerId) ?? { playerId, name: String(athlete.displayName ?? athlete.fullName ?? "?"), teamId, team: teams.get(teamId) ?? "", goals: 0, penalties: 0 };
      entry.goals++;
      if (d?.penaltyKick) entry.penalties++;
      const opponentId = Array.from(teams.keys()).find((id) => id !== teamId) ?? "";
      (entry.goalList ??= []).push({
        date: String(event.date ?? ""),
        opponent: teams.get(opponentId) ?? "",
        minute: String(d?.clock?.displayValue ?? ""),
        penalty: Boolean(d?.penaltyKick),
        league: leagueName,
      });
      map.set(playerId, entry);
    }
  }
  const list = Array.from(map.values()).sort((a, b) => b.goals - a.goals || a.penalties - b.penalties).slice(0, 40);
  for (const s of list) s.goalList?.sort((a, b) => b.date.localeCompare(a.date));
  return list;
}

const COMMON = "https://site.api.espn.com/apis/common/v3/sports/soccer";

function parsePlayerGamelog(data: any): FootballPlayerGame[] {
  const names: string[] = Array.isArray(data?.names) ? data.names : [];
  const idx = (...c: string[]) => names.findIndex((n) => c.includes(n));
  const iG = idx("totalGoals", "goals"), iA = idx("goalAssists", "assists"), iS = idx("totalShots", "shots"), iT = idx("shotsOnTarget"), iY = idx("yellowCards");
  const meta = data?.events ?? {};
  const out: FootballPlayerGame[] = [];
  for (const st of data?.seasonTypes ?? []) {
    for (const cat of st?.categories ?? []) {
      for (const ev of cat?.events ?? []) {
        const m = meta[String(ev?.eventId)];
        if (!m) continue;
        const v = (i: number) => { const n = i >= 0 ? Number(ev?.stats?.[i]) : NaN; return Number.isFinite(n) ? n : null; };
        out.push({
          eventId: String(ev.eventId),
          date: String(m.gameDate ?? ""),
          opponent: String(m?.opponent?.displayName ?? ""),
          opponentLogo: m?.opponent?.logo,
          home: String(m?.atVs ?? "") !== "@",
          goals: v(iG) ?? 0,
          assists: v(iA) ?? 0,
          shots: v(iS),
          shotsOnTarget: v(iT),
          yellow: v(iY),
        });
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((g) => (seen.has(g.eventId) ? false : (seen.add(g.eventId), true))).sort((a, b) => b.date.localeCompare(a.date));
}

/** Spielprotokolle der Torschützen (je Liga die besten 40) */
async function loadPlayers(leagueData: LeagueData[]): Promise<FootballPlayer[]> {
  const wanted = new Map<string, { s: Scorer; league: FootballLeague }>();
  for (const ld of leagueData) {
    if (!ld.standings.length || ld.league.slug.startsWith("uefa")) continue;
    for (const s of ld.scorers) if (!wanted.has(s.playerId)) wanted.set(s.playerId, { s, league: ld.league });
  }
  const list = await pool(Array.from(wanted.values()), 8, async ({ s, league }): Promise<FootballPlayer | null> => {
    const games = parsePlayerGamelog(await getJson(`${COMMON}/${league.slug}/athletes/${s.playerId}/gamelog`));
    if (!games.length) return null;
    const sum = (f: (g: FootballPlayerGame) => number | null) => games.reduce((x, g) => x + (f(g) ?? 0), 0);
    return {
      id: s.playerId, name: s.name, teamId: s.teamId, team: s.team, league: league.name, leagueSlug: league.slug,
      gamesPlayed: games.length, goals: sum((g) => g.goals), assists: sum((g) => g.assists),
      shots: sum((g) => g.shots), shotsOnTarget: sum((g) => g.shotsOnTarget), games: games.slice(0, 20),
    };
  });
  return list.filter((p): p is FootballPlayer => p !== null);
}

export async function buildFootballSnapshot(): Promise<FootballSnapshot & { requests: number }> {
  requestCount = 0;
  const today = new Date();
  const from = addDays(today, -DAYS_BACK);
  const to = addDays(today, DAYS_AHEAD);

  const perLeague = await pool(LEAGUES, 3, async (league) => ({
    league,
    events: await leagueEvents(league.slug, from, to),
    standings: parseStandings(await getJson(`${STANDINGS}/${league.slug}/standings`)),
  }));

  // Formdaten über alle Wettbewerbe hinweg sammeln (Team-IDs sind bei ESPN ligaübergreifend gleich)
  const history = new Map<string, TeamMatch[]>();
  const upcoming: { league: FootballLeague; event: any }[] = [];
  const notes: string[] = [];
  const now = Date.now();

  for (const { league, events } of perLeague) {
    let completed = 0;
    let withCorners = 0;
    for (const event of events) {
      const state = event?.status?.type?.state ?? event?.competitions?.[0]?.status?.type?.state;
      if (event?.status?.type?.completed) {
        completed++;
        for (const [teamId, m] of teamMatches(event, league.name)) {
          if (!teamId) continue;
          if (m.cornersFor !== null) withCorners += 0.5;
          const list = history.get(teamId) ?? [];
          list.push(m);
          history.set(teamId, list);
        }
      } else if (state === "pre" && new Date(event.date).getTime() > now - 3 * 3600000) {
        upcoming.push({ league, event });
      }
    }
    if (completed > 0 && withCorners / completed < 0.5) notes.push(`${league.name}: keine Ecken-Statistik`);
    if (events.length === 0) notes.push(`${league.name}: keine Spiele im Zeitraum`);
  }

  for (const list of history.values()) {
    const seen = new Set<string>();
    list.sort((a, b) => b.date.localeCompare(a.date));
    for (let i = list.length - 1; i >= 0; i--) {
      if (seen.has(list[i].eventId)) list.splice(i, 1);
      else seen.add(list[i].eventId);
    }
  }

  // Ligaschnitt je Wettbewerb: Tore Heim/Gast pro Spiel und Anteil der Tore in der 1. Halbzeit
  const leagueStats = new Map<string, { hg: number; ag: number; h1: number; n: number }>();
  {
    const acc = new Map<string, { hg: number; ag: number; n: number; ht: number; tot: number }>();
    const all = { hg: 0, ag: 0, n: 0, ht: 0, tot: 0 };
    for (const list of history.values()) for (const m of list) {
      if (!m.home) continue;
      const a = acc.get(m.league) ?? { hg: 0, ag: 0, n: 0, ht: 0, tot: 0 };
      for (const x of [a, all]) {
        x.hg += m.goalsFor; x.ag += m.goalsAgainst; x.n += 1;
        if (m.htFor !== null && m.htAgainst !== null) { x.ht += m.htFor + m.htAgainst; x.tot += m.goalsFor + m.goalsAgainst; }
      }
      acc.set(m.league, a);
    }
    const mk = (x: typeof all) => ({ hg: x.hg / Math.max(1, x.n), ag: x.ag / Math.max(1, x.n), h1: x.tot ? x.ht / x.tot : 0.44, n: x.n });
    leagueStats.set("*", mk(all));
    for (const [k, v] of acc) leagueStats.set(k, v.n >= 20 ? mk(v) : mk(all));
  }
  /**
   * Prognose nach Saison-Test (Jan. 2027, ~1.400 Spiele, 19 Märkte): Poisson je Team aus Angriff ×
   * Abwehr des Gegners über die ganze Saison, 12 Spiele Ligaschnitt dazugemischt, Heimvorteil über
   * den Ligaschnitt Heim/Gast. Tipps mit 80–89 % trafen zu 83,5 % (Trefferquoten der letzten 10
   * Spiele: 78,8 %), Tipps ab 90 % zu 92,1 % (Trefferquoten: 84,4 %).
   */
  const modelOf = (league: string, homeId: string, awayId: string) => {
    const L = leagueStats.get(league) ?? leagueStats.get("*");
    if (!L || !L.hg || !L.ag) return undefined;
    const K = 12, N = 38, mu = (L.hg + L.ag) / 2;
    const str = (id: string) => {
      const list = (history.get(id) ?? []).slice(0, N);
      const sh = (v: number[]) => (v.reduce((a, b) => a + b, 0) + K * mu) / (v.length + K);
      return { att: sh(list.map((m) => m.goalsFor)), def: sh(list.map((m) => m.goalsAgainst)) };
    };
    const h = str(homeId), a = str(awayId);
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return { lh: r(Math.max(0.15, (h.att / mu) * (a.def / mu) * L.hg)), la: r(Math.max(0.15, (a.att / mu) * (h.def / mu) * L.ag)), h1: r(L.h1) };
  };

  const matches: UpcomingMatch[] = upcoming
    .map(({ league, event }): UpcomingMatch | null => {
      const comp = event?.competitions?.[0];
      const cs = comp?.competitors ?? [];
      const h = cs.find((c: any) => c?.homeAway === "home");
      const a = cs.find((c: any) => c?.homeAway === "away");
      if (!h || !a) return null;
      const home = teamRef(h);
      const away = teamRef(a);
      return {
        eventId: String(event.id),
        date: String(event.date ?? ""),
        league,
        status: String(event?.status?.type?.shortDetail ?? ""),
        home: buildForm(home, history.get(home.id) ?? []),
        away: buildForm(away, history.get(away.id) ?? []),
        odds: parseOdds(comp),
        model: modelOf(league.name, home.id, away.id),
      };
    })
    .filter((m): m is UpcomingMatch => m !== null)
    .sort((x, y) => x.date.localeCompare(y.date));

  const leagueData: LeagueData[] = perLeague.map(({ league, events, standings }) => ({
    league,
    standings,
    scorers: countScorers(events, league.name),
  }));

  // Saisonspiele aller Teams, die in einer Tabelle stehen
  const teams: Record<string, TeamSeason> = {};
  for (const { league, standings } of perLeague) {
    for (const row of standings) {
      const existing = teams[row.team.id];
      if (existing) {
        if (!existing.leagues.includes(league.slug)) existing.leagues.push(league.slug);
        continue;
      }
      teams[row.team.id] = { team: row.team, leagues: [league.slug], matches: history.get(row.team.id) ?? [] };
    }
  }

  const players = await loadPlayers(leagueData);
  // Starke Mitspieler: die 2 besten Scorer je Team ab 0,3 Toren+Vorlagen pro Spiel
  markWithoutTeammates(players, (p) => (p.goals + p.assists) / Math.max(1, p.gamesPlayed), 0.3,
    Object.fromEntries(Object.entries(teams).map(([id, t]) => [id, new Set(t.matches.map((m) => m.eventId))])), 2);
  return { generatedAt: new Date().toISOString(), leagues: LEAGUES, leagueData, teams, players, matches, notes, requests: requestCount };
}
