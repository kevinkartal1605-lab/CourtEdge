/*
 * Team-Tipp-Analyse (NBA): Sieg, Handicap, Teampunkte, Gesamtpunkte.
 * Zwei Reihen mit den letzten 10 Spielen beider Teams, Tabellenplatz und Bilanzen.
 */
import type { GameForecast, NbaGame, TeamGameSummary, TeamSeasonStat } from "@/lib/nba/types";
import type { Row } from "@/lib/analyse/nba";
import { teamLogo } from "./AnalysisBoard";
import { de, type Seg, type TipReason } from "./tipModel";

export type Meeting = { date: string; homeAbbreviation: string; awayAbbreviation: string; homeScore: number; awayScore: number; winner: string };

export type NbaStanding = { abbr: string; wins: number; losses: number; home: string; road: string; rank: number };
export type TeamTile = { val: string; ok: boolean; ha: "@" | "vs"; opp: string; sub: string; hi: boolean; res: "W" | "L" };
export type TeamSection = { abbr: string; title: string; season?: string; last: string; tiles: TeamTile[] };
export type TeamTipModel = {
  title: string; away: string; home: string; awayName: string; homeName: string; team: string;
  logos: Record<string, string>; ranks: Record<string, number | undefined>;
  when?: Date; odds: number; chance: number; what: string;
  sections: TeamSection[]; footer: Seg[]; reasons: TipReason[];
};

const nick = (full: string) => full.split(" ").slice(-1)[0] || full;
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const parseRec = (s: string) => { const m = s.match(/(\d+)\s*-\s*(\d+)/); return m ? { w: +m[1], l: +m[2] } : null; };

export function buildTeamTipModel(row: Row, teamStats: TeamSeasonStat[], standings: NbaStanding[], f?: GameForecast, meetings: Meeting[] = []): TeamTipModel | null {
  const g: NbaGame = row.game;
  const H = g.homeTeam.abbreviation.toUpperCase(), A = g.awayTeam.abbreviation.toUpperCase();
  const fullName = (t: NbaGame["homeTeam"]) => (t.name.startsWith(t.city) ? t.name : `${t.city} ${t.name}`);
  const names: Record<string, string> = { [H]: fullName(g.homeTeam), [A]: fullName(g.awayTeam) };
  const team = (row.pick.teamAbbreviation ?? row.teamAbbr ?? H).toUpperCase();
  const other = team === H ? A : H;
  const stat = (abbr: string) => teamStats.find((t) => t.team.abbreviation.toUpperCase() === abbr);
  const st = (abbr: string) => standings.find((s) => s.abbr === abbr);
  const rankOf = (abbr: string) => st(abbr)?.rank;
  // Viertel/Halbzeit-Tipp: nur der Abschnitt zählt (Punkte aus den Viertel-Ergebnissen)
  const per = row.pick.period;
  const SEG: Record<string, number[]> = { q1: [0], q2: [1], q3: [2], q4: [3], h1: [0, 1], h2: [2, 3] };
  const perLabel = per ? ({ q1: "1. Viertel", q2: "2. Viertel", q3: "3. Viertel", q4: "4. Viertel", h1: "1. Halbzeit", h2: "2. Halbzeit" } as Record<string, string>)[per] : "";
  const last = (abbr: string): TeamGameSummary[] => {
    const all = stat(abbr)?.games ?? [];
    if (!per) return all.slice(0, 10);
    return all.filter((x) => x.quarters?.length === 4 && x.oppQuarters?.length === 4).slice(0, 10).map((x) => {
      const own = SEG[per].reduce((a, i) => a + x.quarters![i], 0), opp = SEG[per].reduce((a, i) => a + x.oppQuarters![i], 0);
      return { ...x, pointsScored: own, pointsAllowed: opp, result: own > opp ? "W" as const : "L" as const };
    });
  };
  const line = row.pick.line, over = row.pick.direction !== "UNDER";
  // Viertel/Halbzeit-Märkte („q1_total“) wie der Markt fürs ganze Spiel behandeln; 1X2 wie Sieger
  const m = row.market.replace(/^(q[1-4]|h[12])_/, "").replace(/^result$/, "winner");
  if (!["winner", "handicap", "team_total", "total"].includes(m) || row.pick.draw) return null;
  // Fehlerhaft übernommene Tipps: „Gesamtpunkte“ mit Linie unter 160 ist kein Spiel-Gesamtwert
  if (m === "total" && line < 160 && !per) return null;
  if (!stat(team) || !stat(other)) return null;

  const tile = (abbr: string, x: TeamGameSummary, val: string, ok: boolean): TeamTile => {
    const opp = x.opponentAbbreviation.toUpperCase(), r = rankOf(opp);
    return { val, ok, ha: x.homeAway === "away" ? "@" : "vs", opp, sub: r ? `Platz ${r}` : "", hi: opp === (abbr === team ? other : team), res: x.result };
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
      const tiles = games.map((x) => tile(abbr, x, `${x.pointsScored}:${x.pointsAllowed}`, m === "winner" ? x.result === "W" : covers(x.pointsScored - x.pointsAllowed, mine)));
      const wins = games.filter((x) => x.result === "W").length;
      sections.push({
        abbr, title: `${nick(names[abbr])}${per ? ` (${perLabel})` : ""}: ${m === "winner" ? "Siege" : mine ? `Handicap ${hc > 0 ? "+" : ""}${de(hc)}` : "Ergebnisse"}`,
        season: m === "winner" ? seasonWins(abbr) : undefined,
        last: m === "winner" ? `${wins}/${games.length}` : `${tiles.filter((t) => t.ok).length}/${games.length}`, tiles,
      });
    }
    if (m === "winner" && !per) title = `${names[team]} gewinnen`;
    const teamHome = team === H;
    const recT = parseRec((teamHome ? st(team)?.home : st(team)?.road) ?? ""), recO = parseRec((teamHome ? st(other)?.road : st(other)?.home) ?? "");
    footer = per ? [`Abschnitt gewonnen letzte 10: ${nick(names[team])} `, { b: `${last(team).filter((x) => x.result === "W").length}` }, `, ${nick(names[other])} `, { b: `${last(other).filter((x) => x.result === "W").length}` }] : ["Siege: "];
    if (recT && !per) footer.push(`${nick(names[team])} ${teamHome ? "zu Hause" : "auswärts"} `, { b: `${recT.w} von ${recT.w + recT.l}` });
    if (recT && recO && !per) footer.push(", ");
    if (recO && !per) footer.push(`${nick(names[other])} ${teamHome ? "auswärts" : "zu Hause"} `, { b: `${recO.w} von ${recO.w + recO.l}` });
    if (!recT && !recO && !per) footer = [`Schnitt letzte 10: ${nick(names[team])} ${de(avg(last(team).map((x) => x.pointsScored - x.pointsAllowed)))} Pkt. Differenz`];
  } else if (m === "team_total") {
    const ok = (v: number) => (over ? v >= line : v <= line);
    const tg = last(team), og = last(other);
    const tt = tg.map((x) => tile(team, x, String(x.pointsScored), ok(x.pointsScored)));
    const ot = og.map((x) => tile(other, x, String(x.pointsAllowed), ok(x.pointsAllowed)));
    const lab = `${over ? "über" : "unter"} ${de(line)}`;
    sections.push({ abbr: team, title: `${nick(names[team])}: erzielte Punkte${per ? ` (${perLabel})` : ""}`, last: `${tt.filter((t) => t.ok).length}/${tt.length} ${lab}`, tiles: tt });
    sections.push({ abbr: other, title: `${nick(names[other])}: zugelassene Punkte${per ? ` (${perLabel})` : ""}`, last: `${ot.filter((t) => t.ok).length}/${ot.length} ${lab}`, tiles: ot });
    footer = [`Schnitt letzte 10: ${nick(names[team])} erzielt `, { b: de(avg(tg.map((x) => x.pointsScored))) }, `, ${nick(names[other])} lässt `, { b: de(avg(og.map((x) => x.pointsAllowed))) }, " zu"];
    if (row.forecast !== undefined) footer.push(" · Prognose ", { b: de(row.forecast) });
  } else {
    const ok = (v: number) => (over ? v >= line : v <= line);
    for (const abbr of [A, H]) {
      const games = last(abbr);
      const tiles = games.map((x) => tile(abbr, x, String(x.pointsScored + x.pointsAllowed), ok(x.pointsScored + x.pointsAllowed)));
      sections.push({ abbr, title: `${nick(names[abbr])}: Gesamtpunkte${per ? ` (${perLabel})` : ""}`, last: `${tiles.filter((t) => t.ok).length}/${tiles.length} ${over ? "über" : "unter"} ${de(line)}`, tiles });
    }
    footer = [`Schnitt Gesamtpunkte letzte 10: ${nick(names[A])} `, { b: de(avg(last(A).map((x) => x.pointsScored + x.pointsAllowed))) }, `, ${nick(names[H])} `, { b: de(avg(last(H).map((x) => x.pointsScored + x.pointsAllowed))) }];
    if (row.forecast !== undefined) footer.push(" · Prognose ", { b: de(row.forecast) });
  }

  // ---------- Warum? ----------
  const reasons: (TipReason & { w: number })[] = [];
  const B = (x: string) => ({ b: x });
  const nT = nick(names[team]), nO = nick(names[other]);
  // Richtung: spricht ein Punkt FÜR den Tipp? (bei Unter/Gegner umgedreht)
  const forTeam = m === "winner" || m === "handicap" ? true : m === "team_total" ? over : over; // Teampunkte: mehr Punkte = Über
  // Form letzte 5
  const l5 = (abbr: string) => last(abbr).slice(0, 5);
  const w5 = (abbr: string) => l5(abbr).filter((x) => x.result === "W").length;
  if (m === "winner" || m === "handicap") {
    const dT = avg(last(team).map((x) => x.pointsScored - x.pointsAllowed)), dO = avg(last(other).map((x) => x.pointsScored - x.pointsAllowed));
    if (Number.isFinite(dT) && Number.isFinite(dO)) reasons.push({ w: 8, good: dT > dO, seg: ["Punktedifferenz letzte 10: ", B(`${nT} ${dT > 0 ? "+" : ""}${de(dT)}`), " gegen ", B(`${nO} ${dO > 0 ? "+" : ""}${de(dO)}`), " pro Spiel."] });
    reasons.push({ w: 5, good: w5(team) >= w5(other), seg: ["Form letzte 5: ", B(`${nT} ${w5(team)}-${5 - w5(team)}`), ", ", B(`${nO} ${w5(other)}-${5 - w5(other)}`), "."] });
  }
  // Direkte Duelle
  // Duelle liefern nur Endstände – für Viertel/Halbzeit nicht aussagekräftig
  const mt = per ? [] : meetings.slice(0, 5);
  if (mt.length) {
    if (m === "winner" || m === "handicap") {
      const wins = mt.filter((x) => x.winner === team).length;
      const last1 = mt[0], sT = last1.homeAbbreviation === team ? last1.homeScore : last1.awayScore, sO = last1.homeAbbreviation === team ? last1.awayScore : last1.homeScore;
      reasons.push({ w: 7, good: wins / mt.length >= 0.5, seg: ["Direkte Duelle: ", B(`${nT} gewann ${wins} von ${mt.length}`), `, zuletzt ${sT}:${sO} (${new Date(last1.date).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}).`] });
    } else {
      const vals = mt.map((x) => (m === "total" ? x.homeScore + x.awayScore : x.homeAbbreviation === team ? x.homeScore : x.awayScore));
      const hits = vals.filter((v) => (over ? v >= line : v <= line)).length;
      reasons.push({ w: 7, good: hits / vals.length >= 0.5, seg: [`Direkte Duelle: ${m === "total" ? "Gesamtpunkte" : `${nT} erzielte`} `, B(vals.join(", ")), ` – ${hits} von ${vals.length} ${over ? "über" : "unter"} ${de(line)}.`] });
    }
  }
  // Prognose
  const tp = (abbr: string) => f?.teamPointsProjections?.find((x) => x.teamAbbreviation.toUpperCase() === abbr)?.projectedPoints;
  const pT = tp(team), pO = tp(other);
  if (per && row.forecast !== undefined) {
    const fc = row.forecast;
    if (m === "team_total") reasons.push({ w: 9, good: over ? fc >= line : fc <= line, seg: [`Prognose ${perLabel}: `, B(`${nT} ${de(fc)} Punkte`), ` – ${de(Math.abs(fc - line))} ${fc >= line ? "über" : "unter"} der Linie.`] });
    else if (m === "total") reasons.push({ w: 9, good: over ? fc >= line : fc <= line, seg: [`Prognose ${perLabel}: `, B(`${de(fc)} Punkte`), " gesamt."] });
    else reasons.push({ w: 9, good: m === "winner" ? fc > 0 : fc + line > 0, seg: [`Prognose ${perLabel}: `, B(`${nT} ${fc >= 0 ? "+" : ""}${de(fc)}`), " Punkte Differenz."] });
  } else if (pT !== undefined && pO !== undefined) {
    if (m === "team_total") reasons.push({ w: 9, good: over ? pT >= line : pT <= line, seg: ["Prognose: ", B(`${nT} ${de(pT)} Punkte`), ` – ${de(Math.abs(pT - line))} ${pT >= line ? "über" : "unter"} der Linie.`] });
    else if (m === "total") reasons.push({ w: 9, good: over ? pT + pO >= line : pT + pO <= line, seg: ["Prognose: ", B(`${de(pT + pO)} Punkte`), ` gesamt (${A === team ? `${de(pT)}:${de(pO)}` : `${de(pO)}:${de(pT)}`}).`] });
    else reasons.push({ w: 9, good: m === "winner" ? pT > pO : pT - pO + line > 0, seg: ["Prognose: ", B(`${nT} ${de(pT)} : ${de(pO)} ${nO}`), m === "handicap" ? ` – Handicap ${line > 0 ? "+" : ""}${de(line)} ${pT - pO + line > 0 ? "hält" : "wackelt"}.` : "."] });
  }
  // Ausfälle
  const outOf = (abbr: string) => (f?.injuries ?? []).filter((i) => i.status === "OUT" && i.teamAbbreviation?.toUpperCase() === abbr)
    .map((i) => ({ n: i.playerName.split(" ").slice(1).join(" ") || i.playerName, ppg: f?.playerProjections.find((p) => p.id === i.playerId)?.seasonAverage ?? 0 }))
    .filter((x) => x.ppg >= 12).sort((a, b) => b.ppg - a.ppg);
  for (const abbr of [team, other]) {
    const o = outOf(abbr);
    if (!o.length) continue;
    const pts = o.reduce((a, x) => a + x.ppg, 0);
    const bad = abbr === team ? (m === "winner" || m === "handicap" || (m === "team_total" && over) || (m === "total" && over)) : (m === "total" ? !over : m === "team_total" ? !over : false);
    reasons.push({ w: 8, good: !bad, seg: [`${nick(names[abbr])} ohne `, B(o.slice(0, 3).map((x) => x.n).join(", ")), ` (zusammen ${de(pts)} Pkt. im Schnitt).`] });
  }
  // Ruhetage
  const rest = f?.rest;
  const b2b = (abbr: string) => (abbr === H ? rest?.home : rest?.away)?.backToBack;
  if (b2b(team)) reasons.push({ w: 5, good: m === "total" || m === "team_total" ? !over : false, seg: [`${nT} spielt Back-to-Back (gestern schon im Einsatz).`] });
  if (b2b(other)) reasons.push({ w: 5, good: m === "winner" || m === "handicap" ? true : over, seg: [`${nO} spielt Back-to-Back – müde Beine.`] });
  void forTeam;

  const codes = new Set([H, A, ...sections.flatMap((s) => s.tiles.map((t) => t.opp))]);
  return {
    title, away: A, home: H, awayName: names[A], homeName: names[H], team,
    logos: Object.fromEntries([...codes].filter(Boolean).map((c) => [c, teamLogo(c)])),
    ranks: Object.fromEntries([...codes].map((c) => [c, rankOf(c)])),
    when: g.date ? new Date(g.date) : undefined, odds: row.odds, chance: row.chance, what: row.label,
    sections, footer, reasons: reasons.sort((a, b) => b.w - a.w).slice(0, 5).map(({ seg, good }) => ({ seg, good })),
  };
}

let standingsCache: Promise<NbaStanding[]> | null = null;
export const loadStandings = () => (standingsCache ??= fetch("/api/nba-standings").then((r) => (r.ok ? r.json() : [])).catch(() => []));

const h2hCache = new Map<string, Promise<Meeting[]>>();
export const loadMeetings = (teamId: string, oppId: string) => {
  const k = `${teamId}-${oppId}`;
  if (!h2hCache.has(k)) h2hCache.set(k, fetch(`/api/h2h?team=${teamId}&opponent=${oppId}`).then((r) => (r.ok ? r.json() : {})).then((d: { meetings?: Meeting[] }) => (Array.isArray(d?.meetings) ? d.meetings : [])).catch(() => []));
  return h2hCache.get(k)!;
};
