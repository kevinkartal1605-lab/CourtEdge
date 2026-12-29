/*
 * Team-Tipp-Analyse (NBA): Sieg, Handicap, Teampunkte, Gesamtpunkte.
 * Zwei Reihen mit den letzten 10 Spielen beider Teams, Tabellenplatz und Bilanzen.
 */
import type { NbaGame, TeamGameSummary, TeamSeasonStat } from "@/lib/nba/types";
import type { Row } from "@/lib/analyse/nba";
import { teamLogo } from "./AnalysisBoard";
import { de, type Seg } from "./tipModel";

export type NbaStanding = { abbr: string; wins: number; losses: number; home: string; road: string; rank: number };
export type TeamTile = { val: string; ok: boolean; ha: "@" | "vs"; opp: string; sub: string; hi: boolean };
export type TeamSection = { abbr: string; title: string; season?: string; last: string; tiles: TeamTile[] };
export type TeamTipModel = {
  title: string; away: string; home: string; awayName: string; homeName: string; team: string;
  logos: Record<string, string>; ranks: Record<string, number | undefined>;
  when?: Date; odds: number; chance: number; what: string;
  sections: TeamSection[]; footer: Seg[];
};

const nick = (full: string) => full.split(" ").slice(-1)[0] || full;
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const parseRec = (s: string) => { const m = s.match(/(\d+)\s*-\s*(\d+)/); return m ? { w: +m[1], l: +m[2] } : null; };

export function buildTeamTipModel(row: Row, teamStats: TeamSeasonStat[], standings: NbaStanding[]): TeamTipModel | null {
  const g: NbaGame = row.game;
  const H = g.homeTeam.abbreviation.toUpperCase(), A = g.awayTeam.abbreviation.toUpperCase();
  const fullName = (t: NbaGame["homeTeam"]) => (t.name.startsWith(t.city) ? t.name : `${t.city} ${t.name}`);
  const names: Record<string, string> = { [H]: fullName(g.homeTeam), [A]: fullName(g.awayTeam) };
  const team = (row.pick.teamAbbreviation ?? row.teamAbbr ?? H).toUpperCase();
  const other = team === H ? A : H;
  const stat = (abbr: string) => teamStats.find((t) => t.team.abbreviation.toUpperCase() === abbr);
  const st = (abbr: string) => standings.find((s) => s.abbr === abbr);
  const rankOf = (abbr: string) => st(abbr)?.rank;
  const last = (abbr: string) => (stat(abbr)?.games ?? []).slice(0, 10);
  const line = row.pick.line, over = row.pick.direction !== "UNDER";
  const m = row.market;
  if (!["winner", "handicap", "team_total", "total"].includes(m)) return null;
  if (!stat(team) || !stat(other)) return null;

  const tile = (abbr: string, x: TeamGameSummary, val: string, ok: boolean): TeamTile => {
    const opp = x.opponentAbbreviation.toUpperCase(), r = rankOf(opp);
    return { val, ok, ha: x.homeAway === "away" ? "@" : "vs", opp, sub: r ? `Platz ${r}` : "", hi: opp === (abbr === team ? other : team) };
  };
  const seasonWins = (abbr: string) => { const s = st(abbr); return s ? `${s.wins}/${s.wins + s.losses}` : undefined; };
  const sections: TeamSection[] = [];
  let title = row.label, footer: Seg[] = [];

  if (m === "winner" || m === "handicap") {
    // Handicap: Linie gilt für das gewählte Team (Treffer, wenn Differenz + Linie > 0)
    const hc = m === "handicap" ? line : 0;
    const covers = (margin: number, mine: boolean) => (mine ? margin + hc > 0 : margin < hc);
    for (const abbr of [team, other]) {
      const games = last(abbr), mine = abbr === team;
      const tiles = games.map((x) => tile(abbr, x, `${x.pointsScored}:${x.pointsAllowed}`, m === "winner" ? (mine ? x.result === "W" : x.result === "L") : covers(x.pointsScored - x.pointsAllowed, mine)));
      const wins = games.filter((x) => x.result === "W").length;
      sections.push({
        abbr, title: `${nick(names[abbr])}: ${m === "winner" ? "Siege" : mine ? `Handicap ${hc > 0 ? "+" : ""}${de(hc)}` : "Ergebnisse"}`,
        season: m === "winner" ? seasonWins(abbr) : undefined,
        last: m === "winner" ? `${wins}/${games.length}` : `${tiles.filter((t) => t.ok).length}/${games.length}`, tiles,
      });
    }
    if (m === "winner") title = `${names[team]} gewinnen`;
    const teamHome = team === H;
    const recT = parseRec((teamHome ? st(team)?.home : st(team)?.road) ?? ""), recO = parseRec((teamHome ? st(other)?.road : st(other)?.home) ?? "");
    footer = ["Siege: "];
    if (recT) footer.push(`${nick(names[team])} ${teamHome ? "zu Hause" : "auswärts"} `, { b: `${recT.w} von ${recT.w + recT.l}` });
    if (recT && recO) footer.push(", ");
    if (recO) footer.push(`${nick(names[other])} ${teamHome ? "auswärts" : "zu Hause"} `, { b: `${recO.w} von ${recO.w + recO.l}` });
    if (!recT && !recO) footer = [`Schnitt letzte 10: ${nick(names[team])} ${de(avg(last(team).map((x) => x.pointsScored - x.pointsAllowed)))} Pkt. Differenz`];
  } else if (m === "team_total") {
    const ok = (v: number) => (over ? v >= line : v <= line);
    const tg = last(team), og = last(other);
    const tt = tg.map((x) => tile(team, x, String(x.pointsScored), ok(x.pointsScored)));
    const ot = og.map((x) => tile(other, x, String(x.pointsAllowed), ok(x.pointsAllowed)));
    const lab = `${over ? "über" : "unter"} ${de(line)}`;
    sections.push({ abbr: team, title: `${nick(names[team])}: erzielte Punkte`, last: `${tt.filter((t) => t.ok).length}/${tt.length} ${lab}`, tiles: tt });
    sections.push({ abbr: other, title: `${nick(names[other])}: zugelassene Punkte`, last: `${ot.filter((t) => t.ok).length}/${ot.length} ${lab}`, tiles: ot });
    footer = [`Schnitt letzte 10: ${nick(names[team])} erzielt `, { b: de(avg(tg.map((x) => x.pointsScored))) }, `, ${nick(names[other])} lässt `, { b: de(avg(og.map((x) => x.pointsAllowed))) }, " zu"];
    if (row.forecast !== undefined) footer.push(" · Prognose ", { b: de(row.forecast) });
  } else {
    const ok = (v: number) => (over ? v >= line : v <= line);
    for (const abbr of [A, H]) {
      const games = last(abbr);
      const tiles = games.map((x) => tile(abbr, x, String(x.pointsScored + x.pointsAllowed), ok(x.pointsScored + x.pointsAllowed)));
      sections.push({ abbr, title: `${nick(names[abbr])}: Gesamtpunkte`, last: `${tiles.filter((t) => t.ok).length}/${tiles.length} ${over ? "über" : "unter"} ${de(line)}`, tiles });
    }
    footer = [`Schnitt Gesamtpunkte letzte 10: ${nick(names[A])} `, { b: de(avg(last(A).map((x) => x.pointsScored + x.pointsAllowed))) }, `, ${nick(names[H])} `, { b: de(avg(last(H).map((x) => x.pointsScored + x.pointsAllowed))) }];
    if (row.forecast !== undefined) footer.push(" · Prognose ", { b: de(row.forecast) });
  }

  const codes = new Set([H, A, ...sections.flatMap((s) => s.tiles.map((t) => t.opp))]);
  return {
    title, away: A, home: H, awayName: names[A], homeName: names[H], team,
    logos: Object.fromEntries([...codes].filter(Boolean).map((c) => [c, teamLogo(c)])),
    ranks: Object.fromEntries([...codes].map((c) => [c, rankOf(c)])),
    when: g.date ? new Date(g.date) : undefined, odds: row.odds, chance: row.chance, what: row.label,
    sections, footer,
  };
}

let standingsCache: Promise<NbaStanding[]> | null = null;
export const loadStandings = () => (standingsCache ??= fetch("/api/nba-standings").then((r) => (r.ok ? r.json() : [])).catch(() => []));
