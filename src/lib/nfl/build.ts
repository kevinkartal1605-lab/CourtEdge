/**
 * Baut das NFL-Paket aus den kostenlosen ESPN-Daten (GitHub Action "NFL-Daten").
 */
import type { NflLeader, NflMarketKey, NflOdds, NflRate, NflSnapshot, NflTeamForm, NflTeamGame, NflTeamRef, NflUpcomingGame } from "./types";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const FORM_GAMES = 10;
const DAYS_BACK = 130;
const DAYS_AHEAD = 8;

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

let requestCount = 0;
async function getJson(url: string): Promise<any | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    requestCount++;
    try {
      const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; CourtEdge/1.0)" } });
      if (res.ok) return await res.json();
      if (res.status === 404 || res.status === 400) return null;
    } catch { /* nochmal */ }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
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

  return { generatedAt: new Date().toISOString(), leaders: parseLeaders(upcoming), games, notes, requests: requestCount };
}
