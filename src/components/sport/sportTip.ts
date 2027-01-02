/*
 * Tipp-Analyse für Fußball, Eishockey und NFL – dieselbe Karte wie bei der NBA
 * (Letzte 10, letztes Duell, „Warum?“, Duelle, Kacheln der letzten Spiele).
 *
 * Grundlage ist die Regel des Tipps (spec, siehe lib/sport/settle.ts): Sie wird auf die
 * vergangenen Spiele angewendet – bei Team-Tipps aus Sicht des Teams (als hätte es auf
 * derselben Seite gespielt wie im anstehenden Spiel), bei Spieler-Tipps mit den Werten
 * aus seinem Spielprotokoll.
 */
import type { SlipLeg } from "./useSportSlip";
import type { Spec } from "@/lib/sport/settle";
import { evalSpec } from "@/lib/sport/settle";
import type { TipGame, TipModel, TipReason } from "@/components/courtvision/tipModel";
import type { FootballSnapshot, TeamMatch } from "@/lib/football/types";
import type { NhlSnapshot, NhlTeamGame } from "@/lib/nhl/types";
import type { NflSnapshot, NflTeamGame } from "@/lib/nfl/types";
import type { Data as BbData } from "@/app/bb-eu/BbEuDashboard";

type SportKey = "Fußball" | "Eishockey" | "NFL" | "BB EU";
const API: Record<SportKey, string> = { "Fußball": "/api/football", "Eishockey": "/api/nhl", "NFL": "/api/nfl", "BB EU": "/api/bbeu" };
const EMOJI: Record<SportKey, string> = { "Fußball": "⚽", "Eishockey": "🏒", "NFL": "🏈", "BB EU": "🏀" };
const cache = new Map<string, Promise<unknown>>();
const load = <T,>(url: string): Promise<T | null> => {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return cache.get(url) as Promise<T | null>;
};

export const canAnalyseSportLeg = (leg: SlipLeg) => !!leg.spec?.all?.length && (leg.sport === "Fußball" || leg.sport === "Eishockey" || leg.sport === "NFL"
  // BB Int.: Team-Tipps hier, Spieler-Tipps über die eigene Basketball-Karte
  || (leg.sport === "BB EU" && !leg.spec.all.some((c) => c.e.startsWith("P:"))));

/* ---------- einheitliche Sicht auf Teams, Spiele und Spieler ---------- */
type Team = { id: string; name: string; abbr: string; logo?: string };
/** Vergangenes Spiel aus Sicht eines Teams */
type TGame = {
  eventId: string; date: string; oppName: string; home: boolean;
  gf: number; ga: number;
  h1f?: number | null; h1a?: number | null; p1f?: number | null; p1a?: number | null;
  rf?: number | null; ra?: number | null; cf?: number | null; ca?: number | null; yf?: number | null; ya?: number | null; ot?: boolean;
  /** Basketball: Viertel eigene / Gegner */
  q?: number[]; qa?: number[];
};
type PGame = { eventId: string; date: string; oppName: string; home: boolean; logo?: string; without?: string[]; stat: Record<string, number | null> };
type PPlayer = { id: string; name: string; teamId: string; img?: string; games: PGame[] };
type World = { upcoming: { eventId: string; date: string; home: Team; away: Team }[]; teamGames: (id: string) => TGame[]; teams: Team[]; players: PPlayer[] };

const fromFootball = (d: FootballSnapshot): World => {
  const teams = new Map<string, Team>();
  const add = (t: { id: string; name: string; abbreviation: string; logo?: string }) => { if (!teams.has(t.id)) teams.set(t.id, { id: t.id, name: t.name, abbr: t.abbreviation || t.name.slice(0, 3).toUpperCase(), logo: t.logo }); };
  Object.values(d.teams ?? {}).forEach((t) => add(t.team));
  d.matches.forEach((m) => { add(m.home.team); add(m.away.team); });
  const conv = (m: TeamMatch): TGame => ({ eventId: m.eventId, date: m.date, oppName: m.opponent, home: m.home, gf: m.goalsFor, ga: m.goalsAgainst, h1f: m.htFor, h1a: m.htAgainst, rf: m.goalsFor, ra: m.goalsAgainst, cf: m.cornersFor, ca: m.cornersAgainst, yf: m.yellowFor, ya: m.yellowAgainst, ot: false });
  return {
    upcoming: d.matches.map((m) => ({ eventId: m.eventId, date: m.date, home: teams.get(m.home.team.id)!, away: teams.get(m.away.team.id)! })),
    teamGames: (id) => (d.teams?.[id]?.matches ?? d.matches.flatMap((m) => (m.home.team.id === id ? m.home.matches : m.away.team.id === id ? m.away.matches : [])).filter((x, i, a) => a.findIndex((y) => y.eventId === x.eventId) === i)).map(conv),
    teams: [...teams.values()],
    players: (d.players ?? []).map((p) => ({
      id: p.id, name: p.name, teamId: p.teamId, img: `https://a.espncdn.com/i/headshots/soccer/players/full/${p.id}.png`,
      games: p.games.map((g) => ({ eventId: g.eventId, date: g.date, oppName: g.opponent, home: g.home, logo: g.opponentLogo, without: g.without,
        stat: { totalGoals: g.goals, goalAssists: g.assists, totalShots: g.shots, shotsOnTarget: g.shotsOnTarget, yellowCards: g.yellow } })),
    })),
  };
};

const fromNhl = (d: NhlSnapshot): World => {
  const teams = new Map<string, Team>();
  const add = (t: { id: string; name: string; abbreviation: string; logo?: string }) => { if (!teams.has(t.id)) teams.set(t.id, { id: t.id, name: t.name, abbr: t.abbreviation, logo: t.logo }); };
  (d.standings ?? []).forEach((s) => add(s.team));
  d.games.forEach((g) => { add(g.home.team); add(g.away.team); });
  const conv = (g: NhlTeamGame): TGame => ({ eventId: g.eventId, date: g.date, oppName: g.opponentAbbreviation || g.opponent, home: g.home, gf: g.goalsFor, ga: g.goalsAgainst, p1f: g.p1For, p1a: g.p1Against, rf: g.regFor, ra: g.regAgainst, ot: !!g.decidedIn });
  return {
    upcoming: d.games.map((g) => ({ eventId: g.eventId, date: g.date, home: teams.get(g.home.team.id)!, away: teams.get(g.away.team.id)! })),
    teamGames: (id) => (d.teamGames?.[id] ?? []).map(conv),
    teams: [...teams.values()],
    players: (d.players ?? []).map((p) => ({
      id: p.id, name: p.name, teamId: p.teamId, img: p.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${p.id}.png`,
      games: p.games.map((g) => ({ eventId: g.eventId, date: g.date, oppName: g.opponentAbbreviation || g.opponent, home: g.home, logo: g.opponentLogo, without: g.without,
        stat: { goals: g.goals, assists: g.assists, shots: g.shots } })),
    })),
  };
};

const fromNfl = (d: NflSnapshot): World => {
  const teams = new Map<string, Team>();
  const add = (t: { id: string; name: string; abbreviation: string; logo?: string }) => { if (!teams.has(t.id)) teams.set(t.id, { id: t.id, name: t.name, abbr: t.abbreviation, logo: t.logo }); };
  (d.standings ?? []).forEach((s) => add(s.team));
  d.games.forEach((g) => { add(g.home.team); add(g.away.team); });
  const conv = (g: NflTeamGame): TGame => ({ eventId: g.eventId, date: g.date, oppName: g.opponent, home: g.home, gf: g.pointsFor, ga: g.pointsAgainst, h1f: g.h1For, h1a: g.h1Against, p1f: g.q1For, p1a: g.q1Against, rf: g.overtime ? null : g.pointsFor, ra: g.overtime ? null : g.pointsAgainst, ot: g.overtime });
  return {
    upcoming: d.games.map((g) => ({ eventId: g.eventId, date: g.date, home: teams.get(g.home.team.id)!, away: teams.get(g.away.team.id)! })),
    teamGames: (id) => (d.teamGames?.[id] ?? []).map(conv),
    teams: [...teams.values()],
    players: (d.players ?? []).map((p) => ({
      id: p.id, name: p.name, teamId: p.teamId, img: p.headshot || `https://a.espncdn.com/i/headshots/nfl/players/full/${p.id}.png`,
      games: p.games.map((g) => ({ eventId: g.eventId, date: g.date, oppName: g.opponentAbbreviation || g.opponent, home: g.home, logo: g.opponentLogo, without: g.without,
        stat: { passingYards: g.passYds, passingTouchdowns: g.passTd, completions: g.completions, interceptions: g.interceptions, rushingYards: g.rushYds, rushingAttempts: g.rushAtt,
          receptions: g.receptions, receivingYards: g.recYds, receivingTargets: g.targets, rushingTouchdowns: g.rushTd, receivingTouchdowns: g.recTd } })),
    })),
  };
};

/** BB Int.: Teams, Spiele und Team-Protokoll aus dem Wettbewerb, in dem das Spiel liegt */
const fromBb = (d: BbData, eventId: string): World | null => {
  const comp = Object.values(d.comps ?? {}).find((c) => c.upcoming.some((g) => g.id === eventId));
  if (!comp) return null;
  const abbr = (code: string, name: string) => (/^[A-Z]{2,4}$/.test(code) ? code : name.replace(/[^A-Za-zÄÖÜäöü ]/g, "").split(" ").filter((w) => w.length > 2).pop()?.slice(0, 3).toUpperCase() ?? code.slice(0, 3));
  const teams = new Map<string, Team>(Object.entries(comp.teams).map(([code, t]) => [code, { id: code, name: t.name, abbr: abbr(code, t.name), logo: t.crest }]));
  const team = (code: string) => teams.get(code) ?? { id: code, name: code, abbr: code.slice(0, 3) };
  return {
    upcoming: comp.upcoming.map((g) => ({ eventId: g.id, date: g.date, home: team(g.home), away: team(g.away) })),
    teamGames: (id) => (comp.teamLog[id] ?? []).map((r) => ({
      eventId: `${r[0]}|${r[1]}`, date: r[0], oppName: team(r[1]).name, home: r[4] !== "A", gf: r[2], ga: r[3], rf: r[2], ra: r[3], ot: false,
      q: Array.isArray(r[5]) && r[5].length === 4 ? r[5] : undefined, qa: Array.isArray(r[6]) && r[6].length === 4 ? r[6] : undefined,
    })),
    teams: [...teams.values()],
    players: [],
  };
};

/* ---------- Regel auf ein vergangenes Spiel anwenden ---------- */
/** Werte eines vergangenen Team-Spiels, so belegt, als hätte das Team auf Seite `side` gespielt */
function teamVars(g: TGame, side: "home" | "away"): Record<string, number> {
  const v: Record<string, number> = {};
  const put = (prefix: string, own: number | null | undefined, opp: number | null | undefined) => {
    if (own === null || own === undefined || opp === null || opp === undefined) return;
    const h = side === "home" ? own : opp, a = side === "home" ? opp : own;
    v[`${prefix}H`] = h; v[`${prefix}A`] = a; v[`${prefix}T`] = h + a; v[`${prefix}D`] = h - a;
  };
  put("", g.gf, g.ga);
  put("R", g.rf, g.ra);
  put("H1", g.h1f, g.h1a);
  if (g.h1f != null && g.h1a != null) put("S2", g.gf - g.h1f, g.ga - g.h1a);
  put("P1", g.p1f, g.p1a);
  if (g.q && g.qa) {
    for (let i = 0; i < 4; i++) put(`Q${i + 1}`, g.q[i], g.qa[i]);
    if (g.h1f == null) { put("H1", g.q[0] + g.q[1], g.qa[0] + g.qa[1]); put("S2", g.q[2] + g.q[3], g.qa[2] + g.qa[3]); }
  }
  if (g.cf != null && g.ca != null) { v.CH = side === "home" ? g.cf : g.ca; v.CA = side === "home" ? g.ca : g.cf; v.CT = g.cf + g.ca; }
  if (g.yf != null && g.ya != null) v.YT = g.yf + g.ya;
  v.OT = g.ot ? 1 : 0;
  return v;
}

const exprsOf = (spec: Spec) => spec.all.map((c) => c.e).join(" ");
const playerIdOf = (spec: Spec) => /P:([^:]+):/.exec(exprsOf(spec))?.[1];
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function mentions(text: string, t: Team): boolean {
  const x = norm(text);
  if (x.includes(norm(t.name))) return true;
  // Kürzel oder kurzer Namensteil als ganzes Wort („Ulm +7,5“ → ratiopharm ulm)
  const word = (w: string) => w.length >= 3 && new RegExp(`(^|[^a-z0-9])${w.replace(/[^a-z0-9]/g, "")}([^a-z0-9]|$)`).test(x);
  if (word(norm(t.abbr))) return true;
  if (norm(t.name).split(/\s+/).some((w) => w.length >= 3 && !["the", "club", "basket", "basketball"].includes(w) && word(w))) return true;
  return norm(t.name).split(/\s+/).some((w) => w.length >= 5 && x.includes(w));
}

const de = (x: number, d = 1) => x.toFixed(d).replace(".", ",");
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const dayOf = (d: string) => new Date(d).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
const B = (s: string) => ({ b: s });
const lastNameOf = (n: string) => n.split(" ").slice(1).join(" ") || n;

/* ---------- Tipp → Analyse-Karte ---------- */
export async function buildSportTipModel(leg: SlipLeg): Promise<TipModel | null> {
  const sport = leg.sport as SportKey;
  if (!API[sport] || !leg.spec?.all?.length) return null;
  const raw = await load<unknown>(sport === "BB EU" && /^NCAA_/.test(String(leg.eventId)) ? "/api/bbeu?with=ncaa" : API[sport]);
  if (!raw) return null;
  const w = sport === "BB EU" ? fromBb(raw as BbData, leg.eventId) : sport === "Fußball" ? fromFootball(raw as FootballSnapshot) : sport === "Eishockey" ? fromNhl(raw as NhlSnapshot) : fromNfl(raw as NflSnapshot);
  if (!w) return null;
  const up = w.upcoming.find((u) => u.eventId === leg.eventId);
  if (!up?.home || !up?.away) return null;
  const spec = leg.spec;
  const when = new Date(up.date);
  const logoOf = (name: string) => w.teams.find((t) => t.abbr === name || t.name === name || norm(t.name) === norm(name))?.logo;
  const abbrOf = (name: string) => w.teams.find((t) => t.abbr === name || t.name === name || norm(t.name) === norm(name))?.abbr ?? name.slice(0, 3).toUpperCase();
  const common = {
    sport, emoji: EMOJI[sport], away: up.away.abbr, home: up.home.abbr, when, tonight: when.getTime() - Date.now() < 20 * 3600e3,
    odds: leg.odds ?? 0, chance: (leg.rate ?? 50) / 100,
  };
  const what = leg.pick ?? leg.label;

  /* ----- Spieler-Tipp ----- */
  const pid = playerIdOf(spec);
  if (pid) {
    const p = w.players.find((x) => x.id === pid);
    if (!p) return null;
    const side: "home" | "away" = p.teamId === up.away.id ? "away" : "home";
    const own = side === "home" ? up.home : up.away, opp = side === "home" ? up.away : up.home;
    const check = (g: PGame) => {
      const vars: Record<string, number> = {};
      // fehlende Werte zählen als 0 (z. B. Fang-Yards beim Quarterback), solange er gespielt hat
      for (const [k, val] of Object.entries(g.stat)) vars[`P:${pid}:${k}`] = val ?? 0;
      return evalSpec(spec, vars);
    };
    const rows = p.games.map((g) => ({ g, r: check(g) })).filter((x): x is { g: PGame; r: NonNullable<ReturnType<typeof check>> } => !!x.r);
    const val = (x: { r: { values: number[] } }) => x.r.values[0];
    const unit = leg.unit ?? "";
    const u = unit ? ` ${unit}` : "";
    const last10 = rows.slice(0, 10);
    const isOpp = (g: PGame) => g.oppName === opp.abbr || norm(g.oppName) === norm(opp.name);
    const duels = rows.filter((x) => isOpp(x.g));
    const rs: (TipReason & { w: number })[] = [];
    const line = leg.line ?? spec.all[0].v;
    const over = spec.all[0].op === ">" || spec.all[0].op === ">=";
    const vals = rows.map(val);
    const a10 = avg(last10.map(val)), aAll = avg(vals);
    if (last10.length >= 5) rs.push({ w: 7, good: (a10 > line) === over, seg: ["Schnitt letzte ", B(`${last10.length}`), ": ", B(`${de(a10)}${u}`), ` – ${a10 > line ? "über" : "unter"} der Linie ${de(line)}.`] });
    const a5 = avg(rows.slice(0, 5).map(val));
    if (rows.length >= 8 && Math.abs(a5 - aAll) >= Math.max(0.3, aAll * 0.2)) {
      const upF = a5 > aAll;
      rs.push({ w: 5, good: upF === over, seg: ["Form: zuletzt ", B(`${de(a5)}${u}`), ` in 5 Spielen – ${upF ? "über" : "unter"} seinem Schnitt von ${de(aAll)}.`] });
    }
    const venueRows = rows.filter((x) => x.g.home === (side === "home"));
    if (venueRows.length >= 4) {
      const h = venueRows.filter((x) => x.r.hit).length;
      rs.push({ w: 4, good: h / venueRows.length >= 0.6, seg: [`${side === "home" ? "Heimspiele" : "Auswärtsspiele"}: `, B(`${h} von ${venueRows.length}`), " getroffen."] });
    }
    if (duels.length) {
      const d = duels[0];
      rs.push({ w: 8, good: d.r.hit, seg: [`Im letzten Duell mit ${opp.name} (${dayOf(d.g.date)}): `, B(`${val(d)}${u}`), "."] });
    }
    const off = rows.filter((x) => x.g.without?.length);
    if (off.length >= 2) {
      const names = [...new Set(off.flatMap((x) => x.g.without ?? []))].slice(0, 2).join(" / ");
      const h = off.filter((x) => x.r.hit).length;
      rs.push({ w: 6, good: h / off.length >= 0.6, seg: [`Ohne ${names}: `, B(`${h} von ${off.length}`), ` getroffen, Schnitt ${de(avg(off.map(val)))}${u}.`] });
    }
    const oppGames = w.teamGames(opp.id).slice(0, 10);
    const leagueGa = avg(w.teams.flatMap((t) => w.teamGames(t.id).slice(0, 10).map((g) => g.ga)));
    const oppGa = avg(oppGames.map((g) => g.ga));
    if (oppGames.length >= 5 && Number.isFinite(leagueGa) && Math.abs(oppGa - leagueGa) >= leagueGa * 0.12) {
      const weak = oppGa > leagueGa;
      rs.push({ w: 5, good: weak === over, seg: [`${opp.name} lässt zuletzt `, B(`${de(oppGa)}`), ` ${sport === "NFL" ? "Punkte" : "Tore"} pro Spiel zu – ${weak ? "schwache" : "starke"} Defense (Liga ${de(leagueGa)}).`] });
    }
    const tile = (x: (typeof rows)[number]): TipGame => ({ val: String(val(x)), ok: x.r.hit, ha: x.g.home ? "vs" : "@", opp: abbrOf(x.g.oppName), date: dayOf(x.g.date), vsOpp: isOpp(x.g), without: x.g.without?.join(", ") });
    const logos: Record<string, string | undefined> = { [own.abbr]: own.logo, [opp.abbr]: opp.logo, [up.home.abbr]: up.home.logo, [up.away.abbr]: up.away.logo };
    for (const x of rows) logos[abbrOf(x.g.oppName)] = x.g.logo ?? logoOf(x.g.oppName);
    for (const g of oppGames) logos[abbrOf(g.oppName)] ??= logoOf(g.oppName);
    return {
      ...common, name: p.name, lastName: lastNameOf(p.name), team: own.abbr, img: p.img, logos,
      opp: opp.abbr, oppName: opp.name, what, target: what, word: leg.market ?? unit, unit, yesNo: false,
      hits: last10.filter((x) => x.r.hit).length, n: last10.length, dots: last10.slice().reverse().map((x) => x.r.hit),
      duel: duels[0] ? { val: `${val(duels[0])}${u}`, ok: duels[0].r.hit, date: dayOf(duels[0].g.date) } : undefined,
      duels: duels.length > 1 ? duels.slice(0, 5).map(tile) : undefined,
      reasons: rs.sort((a, b) => b.w - a.w).slice(0, 5).map(({ seg, good }) => ({ seg, good })),
      forecast: leg.projection, games: last10.map(tile),
      seasonAvg: Number.isFinite(aAll) ? aAll : undefined, seasonLabel: `in den letzten ${rows.length}`, seasonGames: undefined,
      oppGames: oppGames.map((g) => ({ val: `${g.gf}:${g.ga}`, ha: g.home ? "vs" as const : "@" as const, opp: abbrOf(g.oppName), date: dayOf(g.date), vsOpp: g.oppName === own.abbr || norm(g.oppName) === norm(own.name) })),
      oppNote: `Ergebnisse von ${opp.name} – rechts die Gegentore.`,
    };
  }

  /* ----- Team-Tipp ----- */
  const text = `${leg.label} ${leg.market ?? ""} ${leg.pick ?? ""}`;
  const ex = exprsOf(spec);
  let side: "home" | "away" = "home";
  if (mentions(text, up.away) && !mentions(text, up.home)) side = "away";
  else if (!mentions(text, up.home) && /(^|[^A-Z0-9])(R|H1|S2|P1|Q[1-4])?A\b|CA\b/.test(ex) && !/(^|[^A-Z0-9])(R|H1|S2|P1|Q[1-4])?[HD]\b|CH\b/.test(ex)) side = "away";
  const own = side === "home" ? up.home : up.away, opp = side === "home" ? up.away : up.home;
  const games = w.teamGames(own.id);
  const rows = games.map((g) => ({ g, r: evalSpec(spec, teamVars(g, side)) })).filter((x): x is { g: TGame; r: NonNullable<ReturnType<typeof evalSpec>> } => !!x.r);
  if (!rows.length) return null;
  const last10 = rows.slice(0, 10);
  const isOpp = (g: TGame) => g.oppName === opp.abbr || norm(g.oppName) === norm(opp.name);
  const duels = rows.filter((x) => isOpp(x.g));
  // Viertel/Halbzeit-Tipp (Basketball): Kacheln zeigen den Spielstand in diesem Abschnitt
  const per = /(?:^|[^A-Z0-9])(Q[1-4]|H1|S2)[HADT]\b/.exec(ex)?.[1];
  const segIdx = per ? ({ Q1: [0], Q2: [1], Q3: [2], Q4: [3], H1: [0, 1], S2: [2, 3] } as Record<string, number[]>)[per] : undefined;
  const score = (g: TGame) => (segIdx && g.q && g.qa ? `${segIdx.reduce((a, i) => a + g.q![i], 0)}:${segIdx.reduce((a, i) => a + g.qa![i], 0)}` : `${g.gf}:${g.ga}`);
  const rs: (TipReason & { w: number })[] = [];
  const hAll = rows.filter((x) => x.r.hit).length;
  if (rows.length > last10.length) rs.push({ w: 5, good: hAll / rows.length >= 0.6, seg: ["Ganze Saison: ", B(`${hAll} von ${rows.length}`), ` Spielen getroffen (${Math.round((hAll / rows.length) * 100)} %).`] });
  const venue = rows.filter((x) => x.g.home === (side === "home")).slice(0, 10);
  if (venue.length >= 4) {
    const h = venue.filter((x) => x.r.hit).length;
    rs.push({ w: 6, good: h / venue.length >= 0.6, seg: [`${side === "home" ? "Heimspiele" : "Auswärtsspiele"} von ${own.name}: `, B(`${h} von ${venue.length}`), " getroffen."] });
  }
  // Gegenseite: dieselbe Regel auf die Spiele des Gegners (Gegner auf seiner Seite)
  const oppSide = side === "home" ? "away" : "home";
  // (Gegner auf seiner Seite; die andere Seite belegen seine damaligen Gegner)
  const oppList = w.teamGames(opp.id).slice(0, 10).map((g) => ({ g, r: evalSpec(spec, teamVars(g, oppSide)) }));
  const oppRows = oppList.map((x) => x.r).filter((r): r is NonNullable<typeof r> => !!r);
  if (oppRows.length >= 5) {
    const h = oppRows.filter((r) => r.hit).length;
    rs.push({ w: 7, good: h / oppRows.length >= 0.6, seg: [`In den letzten ${oppRows.length} Spielen von ${opp.name} wäre der Tipp `, B(`${h}×`), " aufgegangen."] });
  }
  if (duels.length) rs.push({ w: 8, good: duels[0].r.hit, seg: [`Letztes Duell mit ${opp.name} (${dayOf(duels[0].g.date)}): `, B(score(duels[0].g)), "."] });
  const gf5 = avg(rows.slice(0, 5).map((x) => x.g.gf)), gfAll = avg(rows.map((x) => x.g.gf));
  if (rows.length >= 8 && Math.abs(gf5 - gfAll) >= Math.max(0.3, gfAll * 0.15)) {
    const upF = gf5 > gfAll;
    rs.push({ w: 4, good: true, seg: [`Form: ${own.name} erzielt zuletzt `, B(`${de(gf5)}`), ` ${sport === "NFL" || sport === "BB EU" ? "Punkte" : "Tore"} pro Spiel – ${upF ? "mehr" : "weniger"} als im Schnitt (${de(gfAll)}).`] });
  }
  const tile = (x: (typeof rows)[number]): TipGame => ({ val: score(x.g), ok: x.r.hit, ha: x.g.home ? "vs" : "@", opp: abbrOf(x.g.oppName), date: dayOf(x.g.date), vsOpp: isOpp(x.g) });
  const logos: Record<string, string | undefined> = { [own.abbr]: own.logo, [opp.abbr]: opp.logo, [up.home.abbr]: up.home.logo, [up.away.abbr]: up.away.logo };
  for (const x of rows) logos[abbrOf(x.g.oppName)] = logoOf(x.g.oppName);
  for (const x of oppList) logos[abbrOf(x.g.oppName)] = logoOf(x.g.oppName);
  // Tipp auf beide Teams (z. B. Tore Gesamt): Spiel als Titel
  const both = !/(^|[^A-Z0-9])(R|H1|S2|P1|Q[1-4])?[HAD]\b|C[HA]\b/.test(ex);
  return {
    ...common, name: both ? `${up.home.name} – ${up.away.name}` : own.name, lastName: both ? "diesen Tipp" : own.name, team: own.abbr, img: own.logo, logos,
    opp: opp.abbr, oppName: opp.name, what, target: what, word: leg.market ?? what, unit: "", yesNo: true,
    hits: last10.filter((x) => x.r.hit).length, n: last10.length, dots: last10.slice().reverse().map((x) => x.r.hit),
    duel: duels[0] ? { val: score(duels[0].g), ok: duels[0].r.hit, date: dayOf(duels[0].g.date) } : undefined,
    duels: duels.length > 1 ? duels.slice(0, 5).map(tile) : undefined,
    reasons: rs.sort((a, b) => b.w - a.w).slice(0, 5).map(({ seg, good }) => ({ seg, good })),
    forecast: Number.isFinite(leg.projection) ? leg.projection : undefined, games: last10.map(tile), seasonAvg: undefined, seasonLabel: "", seasonGames: undefined,
    oppGames: oppList.map((x) => ({ val: score(x.g), ok: x.r?.hit, ha: x.g.home ? "vs" as const : "@" as const, opp: abbrOf(x.g.oppName), date: dayOf(x.g.date), vsOpp: x.g.oppName === own.abbr || norm(x.g.oppName) === norm(own.name) })),
    oppNote: "Grün = der Tipp wäre in dem Spiel aufgegangen (gegen den damaligen Gegner).",
  };
}
