/**
 * Baut das NFL-Paket aus den kostenlosen ESPN-Daten (GitHub Action "NFL-Daten").
 */
import { markWithoutTeammates } from "../sport/without";
import type { NflPlayer, NflPlayerGame, NflProjection, NflStanding, NflLeader, NflMarketKey, NflOdds, NflRate, NflSnapshot, NflTeamForm, NflTeamGame, NflTeamRef, NflUpcomingGame } from "./types";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const FORM_GAMES = 10;
const DAYS_BACK = 130;
const DAYS_AHEAD = 8;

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

function teamRef(c: any): NflTeamRef {
  return {
    id: String(c?.team?.id ?? ""),
    name: String(c?.team?.displayName ?? c?.team?.name ?? "?"),
    abbreviation: String(c?.team?.abbreviation ?? ""),
    logo: c?.team?.logo ?? c?.team?.logos?.[0]?.href,
  };
}

function americanToDecimal(v: unknown): number | undefined {
  const s = String(v ?? "").trim();
  if (s === "EVEN") return 2;
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n === 0) return undefined;
  return Math.round((n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n)) * 100) / 100;
}

function parseOdds(comp: any): NflOdds | undefined {
  const o = comp?.odds?.[0];
  if (!o) return undefined;
  const pick = (side: any) => side?.close?.odds ?? side?.current?.odds ?? side?.open?.odds;
  const lineOf = (side: any) => Number(side?.close?.line ?? side?.current?.line ?? side?.open?.line);
  const homeLine = lineOf(o.pointSpread?.home);
  const spread = Number(o.spread);
  const odds: NflOdds = {
    provider: o.provider?.name,
    home: americanToDecimal(pick(o.moneyline?.home)),
    away: americanToDecimal(pick(o.moneyline?.away)),
    spreadHome: Number.isFinite(homeLine) ? homeLine : Number.isFinite(spread) ? spread : undefined,
    spreadHomeOdds: americanToDecimal(pick(o.pointSpread?.home)),
    spreadAwayOdds: americanToDecimal(pick(o.pointSpread?.away)),
    overUnder: Number.isFinite(Number(o.overUnder)) ? Number(o.overUnder) : undefined,
    over: americanToDecimal(pick(o.total?.over)),
    under: americanToDecimal(pick(o.total?.under)),
  };
  return Object.values(odds).some((v) => v !== undefined) ? odds : undefined;
}

const periods = (c: any): number[] =>
  (Array.isArray(c?.linescores) ? c.linescores : []).map((l: any) => Number(l?.value ?? l?.displayValue) || 0);

function teamGames(event: any): [string, NflTeamGame][] {
  const comp = event?.competitions?.[0];
  const cs = comp?.competitors ?? [];
  if (cs.length !== 2) return [];
  return cs.map((c: any): [string, NflTeamGame] => {
    const other = cs.find((x: any) => x !== c);
    const mine = periods(c);
    const theirs = periods(other);
    const known = mine.length >= 4 && theirs.length >= 4;
    return [String(c?.team?.id ?? ""), {
      eventId: String(event.id),
      date: String(event.date ?? ""),
      opponent: String(other?.team?.displayName ?? "?"),
      home: c?.homeAway === "home",
      pointsFor: Number(c?.score) || 0,
      pointsAgainst: Number(other?.score) || 0,
      h1For: known ? mine[0] + mine[1] : null,
      h1Against: known ? theirs[0] + theirs[1] : null,
      q1For: known ? mine[0] : null,
      q1Against: known ? theirs[0] : null,
      overtime: mine.length > 4,
    }];
  });
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

function rate(games: NflTeamGame[], test: (g: NflTeamGame) => boolean | null): NflRate {
  const usable = games.map(test).filter((x): x is boolean => x !== null);
  return { hits: usable.filter(Boolean).length, games: usable.length };
}

function buildForm(team: NflTeamRef, all: NflTeamGame[], record?: string): NflTeamForm {
  const games = all.slice(0, FORM_GAMES);
  const h1 = (g: NflTeamGame, f: (a: number, b: number) => boolean) => (g.h1For === null || g.h1Against === null ? null : f(g.h1For, g.h1Against));
  const total = (g: NflTeamGame) => g.pointsFor + g.pointsAgainst;
  const rates: Record<NflMarketKey, NflRate> = {
    win: rate(games, (g) => g.pointsFor > g.pointsAgainst),
    winBy4: rate(games, (g) => g.pointsFor - g.pointsAgainst >= 4),
    notLoseBy4: rate(games, (g) => g.pointsAgainst - g.pointsFor < 4),
    teamOver205: rate(games, (g) => g.pointsFor >= 21),
    teamOver245: rate(games, (g) => g.pointsFor >= 25),
    leadAtHalf: rate(games, (g) => h1(g, (a, b) => a > b)),
    h1TeamOver105: rate(games, (g) => (g.h1For === null ? null : g.h1For >= 11)),
    over405: rate(games, (g) => total(g) >= 41),
    over445: rate(games, (g) => total(g) >= 45),
    over475: rate(games, (g) => total(g) >= 48),
    h1Over215: rate(games, (g) => h1(g, (a, b) => a + b >= 22)),
    q1Over95: rate(games, (g) => (g.q1For === null || g.q1Against === null ? null : g.q1For + g.q1Against >= 10)),
    under445: rate(games, (g) => total(g) <= 44),
    under475: rate(games, (g) => total(g) <= 47),
    teamOver175: rate(games, (g) => g.pointsFor >= 18),
    teamOver275: rate(games, (g) => g.pointsFor >= 28),
    h1Under215: rate(games, (g) => h1(g, (a, b) => a + b <= 21)),
    q1TeamScores: rate(games, (g) => (g.q1For === null ? null : g.q1For >= 1)),
    bothTeams20: rate(games, (g) => g.pointsFor >= 20 && g.pointsAgainst >= 20),
    winBy7: rate(games, (g) => g.pointsFor - g.pointsAgainst >= 7),
    h1NotBehind: rate(games, (g) => h1(g, (a, b) => a >= b)),
  };
  return {
    team, record, games, rates,
    avgFor: avg(games.map((g) => g.pointsFor)),
    avgAgainst: avg(games.map((g) => g.pointsAgainst)),
    avgH1For: avg(games.map((g) => g.h1For).filter((x): x is number => x !== null)),
  };
}

/** Spieler-Bestwerte je Team aus den anstehenden Spielen (ESPN „leaders“) */
function parseLeaders(events: any[]): NflLeader[] {
  const out = new Map<string, NflLeader>();
  for (const event of events) {
    for (const c of event?.competitions?.[0]?.competitors ?? []) {
      for (const cat of c?.leaders ?? []) {
        for (const l of (cat?.leaders ?? []).slice(0, 3)) {
          const a = l?.athlete;
          if (!a?.id) continue;
          const key = `${a.id}:${cat?.name ?? cat?.displayName}`;
          if (out.has(key)) continue;
          out.set(key, {
            playerId: String(a.id),
            name: String(a.displayName ?? a.fullName ?? "?"),
            teamId: String(c?.team?.id ?? ""),
            team: String(c?.team?.displayName ?? ""),
            teamAbbreviation: String(c?.team?.abbreviation ?? ""),
            category: String(cat?.displayName ?? cat?.name ?? ""),
            value: String(l?.displayValue ?? l?.value ?? ""),
            numeric: Number(l?.value) || 0,
            headshot: a?.headshot?.href ?? a?.headshot,
          });
        }
      }
    }
  }
  return Array.from(out.values());
}

const COMMON = "https://site.api.espn.com/apis/common/v3/sports/football/nfl";
const STANDINGS = "https://site.api.espn.com/apis/v2/sports/football/nfl/standings";
const SKILL = new Set(["QB", "RB", "WR", "TE", "FB"]);

function parseStandings(data: any): NflStanding[] {
  const out: NflStanding[] = [];
  const stat = (e: any, ...names: string[]) => {
    for (const name of names) {
      const s = (e?.stats ?? []).find((x: any) => x?.name === name);
      const n = Number(s?.value ?? s?.displayValue);
      if (Number.isFinite(n)) return n;
    }
    return 0;
  };
  const walk = (node: any, group?: string) => {
    if (!node) return;
    const name = node?.abbreviation ?? node?.name ?? group;
    for (const e of node?.standings?.entries ?? []) {
      out.push({
        team: { id: String(e?.team?.id ?? ""), name: String(e?.team?.displayName ?? "?"), abbreviation: String(e?.team?.abbreviation ?? ""), logo: e?.team?.logos?.[0]?.href },
        rank: 0, wins: stat(e, "wins"), losses: stat(e, "losses"), ties: stat(e, "ties"),
        pointsFor: stat(e, "pointsFor"), pointsAgainst: stat(e, "pointsAgainst"), group: name,
      });
    }
    for (const c of node?.children ?? []) walk(c, c?.abbreviation ?? c?.name);
  };
  walk(data);
  const pctOf = (s: NflStanding) => (s.wins + s.ties / 2) / Math.max(1, s.wins + s.losses + s.ties);
  const seen = new Set<string>();
  return out.filter((s) => s.team.id && !seen.has(s.team.id) && seen.add(s.team.id))
    .sort((a, b) => pctOf(b) - pctOf(a) || (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst))
    .map((s, i) => ({ ...s, rank: i + 1 }));
}

function parseGamelog(data: any): NflPlayerGame[] {
  const names: string[] = Array.isArray(data?.names) ? data.names : [];
  const idx = (n: string) => names.indexOf(n);
  const cols = {
    passYds: idx("passingYards"), passTd: idx("passingTouchdowns"), completions: idx("completions"), interceptions: idx("interceptions"),
    rushYds: idx("rushingYards"), rushAtt: idx("rushingAttempts"), rushTd: idx("rushingTouchdowns"),
    receptions: idx("receptions"), recYds: idx("receivingYards"), recTd: idx("receivingTouchdowns"), targets: idx("receivingTargets"),
  };
  const meta = data?.events ?? {};
  const out: NflPlayerGame[] = [];
  for (const st of data?.seasonTypes ?? []) {
    const type = String(st?.displayName ?? st?.name ?? "").toLowerCase();
    if (type.includes("pre") || type.includes("post")) continue;
    for (const cat of st?.categories ?? []) {
      for (const ev of cat?.events ?? []) {
        const m = meta[String(ev?.eventId)];
        if (!m) continue;
        const v = (i: number) => { if (i < 0) return null; const n = Number(String(ev?.stats?.[i] ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
        out.push({
          eventId: String(ev.eventId),
          date: String(m.gameDate ?? ""),
          opponent: String(m?.opponent?.displayName ?? ""),
          opponentAbbreviation: String(m?.opponent?.abbreviation ?? ""),
          opponentLogo: m?.opponent?.logo,
          home: String(m?.atVs ?? "") !== "@",
          passYds: v(cols.passYds), passTd: v(cols.passTd), completions: v(cols.completions), interceptions: v(cols.interceptions),
          rushYds: v(cols.rushYds), rushAtt: v(cols.rushAtt), rushTd: v(cols.rushTd),
          receptions: v(cols.receptions), recYds: v(cols.recYds), recTd: v(cols.recTd), targets: v(cols.targets),
        });
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((g) => (seen.has(g.eventId) ? false : (seen.add(g.eventId), true))).sort((a, b) => b.date.localeCompare(a.date));
}

async function loadPlayers(teams: NflTeamRef[]): Promise<NflPlayer[]> {
  const rosters = await pool(teams, 6, async (team) => ({ team, data: await getJson(`${BASE}/teams/${team.id}/roster`) }));
  const athletes = rosters.flatMap(({ team, data }) =>
    (data?.athletes ?? []).flatMap((group: any) =>
      (group?.items ?? []).filter((a: any) => SKILL.has(String(a?.position?.abbreviation ?? ""))).map((a: any) => ({ team, a }))));
  const players = await pool(athletes, 8, async ({ team, a }): Promise<NflPlayer | null> => {
    const games = parseGamelog(await getJson(`${COMMON}/athletes/${a.id}/gamelog`));
    if (!games.length) return null;
    const sum = (f: (g: NflPlayerGame) => number | null) => games.reduce((x, g) => x + (f(g) ?? 0), 0);
    const p: NflPlayer = {
      id: String(a.id),
      name: String(a.displayName ?? a.fullName ?? "?"),
      teamId: team.id,
      teamAbbreviation: team.abbreviation,
      position: String(a?.position?.abbreviation ?? ""),
      headshot: a?.headshot?.href,
      gamesPlayed: games.length,
      passYds: sum((g) => g.passYds), passTd: sum((g) => g.passTd),
      rushYds: sum((g) => g.rushYds), rushTd: sum((g) => g.rushTd),
      receptions: sum((g) => g.receptions), recYds: sum((g) => g.recYds), recTd: sum((g) => g.recTd),
      games: games.slice(0, 20),
    };
    // Kaum eingesetzte Spieler weglassen
    return p.passYds + p.rushYds + p.recYds >= 50 ? p : null;
  });
  return players.filter((p): p is NflPlayer => p !== null)
    .sort((a, b) => (b.passYds + b.rushYds + b.recYds) - (a.passYds + a.rushYds + a.recYds));
}

/** Normalverteilung: P(X > 0) bei Mittel m und Streuung s */
const pAbove = (m: number, s: number) => 0.5 * (1 + erf(m / (s * Math.SQRT2)));
function erf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

function project(game: NflUpcomingGame, leagueAvg: number): NflProjection {
  const att = (f: NflTeamForm) => f.avgFor ?? leagueAvg;
  const def = (f: NflTeamForm) => f.avgAgainst ?? leagueAvg;
  const homePoints = Math.max(6, (att(game.home) * def(game.away)) / leagueAvg + 1.2);
  const awayPoints = Math.max(6, (att(game.away) * def(game.home)) / leagueAvg - 1.2);
  const line = game.odds?.overUnder ?? 44.5;
  const homeWin = pAbove(homePoints - awayPoints, 13.5);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    eventId: game.eventId,
    homePoints: r1(homePoints), awayPoints: r1(awayPoints),
    homeWin: r1(homeWin * 100), awayWin: r1((1 - homeWin) * 100),
    total: r1(homePoints + awayPoints),
    overLine: r1(pAbove(homePoints + awayPoints - line, 13) * 100),
    line,
  };
}

export async function buildNflSnapshot(): Promise<NflSnapshot & { requests: number }> {
  requestCount = 0;
  const today = new Date();
  const days: Date[] = [];
  for (let d = addDays(today, -DAYS_BACK); d <= addDays(today, DAYS_AHEAD); d = addDays(d, 1)) days.push(d);
  const perDay = await pool(days, 6, (d) => getJson(`${BASE}/scoreboard?dates=${ymd(d)}`));
  const seen = new Set<string>();
  const events = perDay.flatMap((x) => (Array.isArray(x?.events) ? x.events : []))
    .filter((e: any) => e?.id && !seen.has(String(e.id)) && seen.add(String(e.id)));

  const history = new Map<string, NflTeamGame[]>();
  const upcoming: any[] = [];
  const notes: string[] = [];
  const now = Date.now();
  let missingPeriods = 0;
  let completed = 0;

  for (const event of events) {
    const state = event?.status?.type?.state;
    if (event?.status?.type?.completed) {
      completed++;
      for (const [teamId, g] of teamGames(event)) {
        if (!teamId) continue;
        if (g.q1For === null) missingPeriods += 0.5;
        history.set(teamId, [...(history.get(teamId) ?? []), g]);
      }
    } else if (state === "pre" && new Date(event.date).getTime() > now - 3 * 3600000) {
      upcoming.push(event);
    }
  }
  for (const list of history.values()) list.sort((a, b) => b.date.localeCompare(a.date));
  if (completed && missingPeriods / completed > 0.2) notes.push("Bei einigen Spielen fehlen die Viertel-Ergebnisse");

  const games: NflUpcomingGame[] = upcoming.map((event): NflUpcomingGame | null => {
    const comp = event?.competitions?.[0];
    const cs = comp?.competitors ?? [];
    const h = cs.find((c: any) => c?.homeAway === "home");
    const a = cs.find((c: any) => c?.homeAway === "away");
    if (!h || !a) return null;
    const home = teamRef(h);
    const away = teamRef(a);
    const recordOf = (c: any) => c?.records?.[0]?.summary as string | undefined;
    return {
      eventId: String(event.id),
      date: String(event.date ?? ""),
      week: event?.week?.number ? `Woche ${event.week.number}` : undefined,
      home: buildForm(home, history.get(home.id) ?? [], recordOf(h)),
      away: buildForm(away, history.get(away.id) ?? [], recordOf(a)),
      odds: parseOdds(comp),
    };
  }).filter((g): g is NflUpcomingGame => g !== null).sort((x, y) => x.date.localeCompare(y.date));

  const standings = parseStandings(await getJson(STANDINGS));
  const teamList = standings.length ? standings.map((s) => s.team) : Array.from(new Map(games.flatMap((g) => [g.home.team, g.away.team]).map((t) => [t.id, t])).values());
  const players = await loadPlayers(teamList);
  const seasonGames: Record<string, NflTeamGame[]> = {};
  for (const [id, list] of history) seasonGames[id] = list;
  // Starke Mitspieler: die 3 mit den meisten Yards je Spiel (Pass-Yards zählen 40 %), ab 40 Yards
  markWithoutTeammates(players, (p) => (p.passYds * 0.4 + p.rushYds + p.recYds) / Math.max(1, p.gamesPlayed), 40,
    Object.fromEntries(Object.entries(seasonGames).map(([id, list]) => [id, new Set(list.map((g) => g.eventId))])));
  const allPts = Array.from(history.values()).flat().map((g) => g.pointsFor);
  const leagueAvg = allPts.length ? allPts.reduce((a, b) => a + b, 0) / allPts.length : 22;
  const projections = games.map((g) => project(g, leagueAvg));

  return { generatedAt: new Date().toISOString(), leaders: parseLeaders(upcoming), players, standings, teamGames: seasonGames, projections, games, notes, requests: requestCount };
}
