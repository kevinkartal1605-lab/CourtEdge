/**
 * Baut das NHL-Paket aus den kostenlosen ESPN-Daten (GitHub Action "Eishockey-Daten").
 */
import type { NhlLeader, NhlMarketKey, NhlOdds, NhlRate, NhlSnapshot, NhlTeamForm, NhlTeamGame, NhlTeamRef, NhlUpcomingGame } from "./types";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl";
const FORM_GAMES = 10;
const DAYS_BACK = 90;
const DAYS_AHEAD = 7;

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

function teamRef(c: any): NhlTeamRef {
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

function parseOdds(comp: any): NhlOdds | undefined {
  const o = comp?.odds?.[0];
  if (!o) return undefined;
  const pick = (side: any) => side?.close?.odds ?? side?.current?.odds ?? side?.open?.odds;
  const lineOf = (side: any) => Number(side?.close?.line ?? side?.current?.line ?? side?.open?.line);
  const homeLine = lineOf(o.pointSpread?.home);
  const odds: NhlOdds = {
    provider: o.provider?.name,
    home: americanToDecimal(pick(o.moneyline?.home)),
    away: americanToDecimal(pick(o.moneyline?.away)),
    puckLineHome: Number.isFinite(homeLine) ? homeLine : undefined,
    puckHome: americanToDecimal(pick(o.pointSpread?.home)),
    puckAway: americanToDecimal(pick(o.pointSpread?.away)),
    overUnder: Number.isFinite(Number(o.overUnder)) ? Number(o.overUnder) : undefined,
    over: americanToDecimal(pick(o.total?.over)),
    under: americanToDecimal(pick(o.total?.under)),
  };
  return Object.values(odds).some((v) => v !== undefined) ? odds : undefined;
}

const periods = (c: any): number[] =>
  (Array.isArray(c?.linescores) ? c.linescores : []).map((l: any) => Number(l?.value ?? l?.displayValue) || 0);

function teamGames(event: any): [string, NhlTeamGame][] {
  const comp = event?.competitions?.[0];
  const cs = comp?.competitors ?? [];
  if (cs.length !== 2) return [];
  const statusDetail = String(event?.status?.type?.shortDetail ?? event?.status?.type?.detail ?? "");
  const decidedIn: "" | "OT" | "SO" = /SO/i.test(statusDetail) ? "SO" : /OT/i.test(statusDetail) ? "OT" : "";
  return cs.map((c: any): [string, NhlTeamGame] => {
    const other = cs.find((x: any) => x !== c);
    const mine = periods(c);
    const theirs = periods(other);
    const known = mine.length >= 3 && theirs.length >= 3;
    const sum3 = (xs: number[]) => xs.slice(0, 3).reduce((a, b) => a + b, 0);
    return [String(c?.team?.id ?? ""), {
      eventId: String(event.id),
      date: String(event.date ?? ""),
      opponent: String(other?.team?.displayName ?? "?"),
      opponentAbbreviation: String(other?.team?.abbreviation ?? ""),
      home: c?.homeAway === "home",
      goalsFor: Number(c?.score) || 0,
      goalsAgainst: Number(other?.score) || 0,
      regFor: known ? sum3(mine) : null,
      regAgainst: known ? sum3(theirs) : null,
      p1For: known ? mine[0] : null,
      p1Against: known ? theirs[0] : null,
      after2Total: known ? mine[0] + mine[1] + theirs[0] + theirs[1] : null,
      decidedIn,
    }];
  });
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

function rate(games: NhlTeamGame[], test: (g: NhlTeamGame) => boolean | null): NhlRate {
  const usable = games.map(test).filter((x): x is boolean => x !== null);
  return { hits: usable.filter(Boolean).length, games: usable.length };
}

function buildForm(team: NhlTeamRef, all: NhlTeamGame[], record?: string): NhlTeamForm {
  const games = all.slice(0, FORM_GAMES);
  // Wetten auf Tore zählen bei Buchmachern meist inkl. Verlängerung; Puck Line ebenso.
  const rates: Record<NhlMarketKey, NhlRate> = {
    win: rate(games, (g) => g.goalsFor > g.goalsAgainst),
    winReg: rate(games, (g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor > g.regAgainst)),
    notLoseReg: rate(games, (g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor >= g.regAgainst)),
    over55: rate(games, (g) => g.goalsFor + g.goalsAgainst >= 6),
    over65: rate(games, (g) => g.goalsFor + g.goalsAgainst >= 7),
    teamOver25: rate(games, (g) => g.goalsFor >= 3),
    teamOver35: rate(games, (g) => g.goalsFor >= 4),
    p1Over05: rate(games, (g) => (g.p1For === null || g.p1Against === null ? null : g.p1For + g.p1Against >= 1)),
    p1Over15: rate(games, (g) => (g.p1For === null || g.p1Against === null ? null : g.p1For + g.p1Against >= 2)),
    puckPlus15: rate(games, (g) => g.goalsAgainst - g.goalsFor < 2),
    puckMinus15: rate(games, (g) => g.goalsFor - g.goalsAgainst >= 2),
    under55: rate(games, (g) => g.goalsFor + g.goalsAgainst <= 5),
    under65: rate(games, (g) => g.goalsFor + g.goalsAgainst <= 6),
    teamOver15: rate(games, (g) => g.goalsFor >= 2),
    p1TeamScores: rate(games, (g) => (g.p1For === null ? null : g.p1For >= 1)),
    p1Under15: rate(games, (g) => (g.p1For === null || g.p1Against === null ? null : g.p1For + g.p1Against <= 1)),
    bothScore2: rate(games, (g) => g.goalsFor >= 2 && g.goalsAgainst >= 2),
    after2Over35: rate(games, (g) => (g.after2Total === null || g.after2Total === undefined ? null : g.after2Total >= 4)),
  };
  return {
    team, record, games, rates,
    avgGoalsFor: avg(games.map((g) => g.goalsFor)),
    avgGoalsAgainst: avg(games.map((g) => g.goalsAgainst)),
    avgP1For: avg(games.map((g) => g.p1For).filter((x): x is number => x !== null)),
  };
}

/** Spieler-Bestwerte je Team aus den anstehenden Spielen (ESPN „leaders“) */
function parseLeaders(events: any[]): NhlLeader[] {
  const out = new Map<string, NhlLeader>();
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

export async function buildNhlSnapshot(): Promise<NhlSnapshot & { requests: number }> {
  requestCount = 0;
  const today = new Date();
  const days: Date[] = [];
  for (let d = addDays(today, -DAYS_BACK); d <= addDays(today, DAYS_AHEAD); d = addDays(d, 1)) days.push(d);
  const perDay = await pool(days, 6, (d) => getJson(`${BASE}/scoreboard?dates=${ymd(d)}`));
  const seen = new Set<string>();
  const events = perDay.flatMap((x) => (Array.isArray(x?.events) ? x.events : []))
    .filter((e: any) => e?.id && !seen.has(String(e.id)) && seen.add(String(e.id)));

  const history = new Map<string, NhlTeamGame[]>();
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
        if (g.p1For === null) missingPeriods += 0.5;
        history.set(teamId, [...(history.get(teamId) ?? []), g]);
      }
    } else if (state === "pre" && new Date(event.date).getTime() > now - 3 * 3600000) {
      upcoming.push(event);
    }
  }
  for (const list of history.values()) list.sort((a, b) => b.date.localeCompare(a.date));
  if (completed && missingPeriods / completed > 0.2) notes.push("Bei einigen Spielen fehlen die Drittel-Ergebnisse");

  const games: NhlUpcomingGame[] = upcoming.map((event): NhlUpcomingGame | null => {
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
      home: buildForm(home, history.get(home.id) ?? [], recordOf(h)),
      away: buildForm(away, history.get(away.id) ?? [], recordOf(a)),
      odds: parseOdds(comp),
    };
  }).filter((g): g is NhlUpcomingGame => g !== null).sort((x, y) => x.date.localeCompare(y.date));

  return { generatedAt: new Date().toISOString(), leaders: parseLeaders(upcoming), games, notes, requests: requestCount };
}
