/*
 * Daten für die Tipp-Analyse (NBA-Spielertipp) – einmal berechnet, genutzt von der Karte in der
 * App (TipAnalysis.tsx) und vom Teilen-Bild (tipImage.ts).
 */
import type { DashboardData, GameForecast, PlayerGameStat, PlayerProjection } from "@/lib/nba/types";
import { pickHit } from "@/lib/nba/picks";
import type { Row } from "@/lib/analyse/nba";

/** reicht: Prognosen (und optional Saisonwerte für die Wichtigkeit von Ausfällen) */
export type TipData = Pick<DashboardData, "forecasts"> & Partial<Pick<DashboardData, "playerStats">>;

/** Textstück: normal oder hervorgehoben */
export type Seg = string | { b: string };
export type TipReason = { seg: Seg[]; good: boolean };
export type TipGame = { val: string; ok: boolean; ha: "@" | "vs"; opp: string; date: string; vsOpp: boolean };
export type TipModel = {
  sport: string; name: string; lastName: string; team: string; img?: string;
  away: string; home: string; opp: string; oppName: string; when?: Date; tonight: boolean;
  what: string; target: string; word: string; unit: string; yesNo: boolean;
  odds: number; chance: number;
  hits: number; n: number; dots: boolean[];
  duel?: { val: string; ok: boolean; date: string };
  reasons: TipReason[]; forecast?: number; minutes?: number;
  games: TipGame[]; seasonAvg?: number; seasonLabel: string; seasonGames?: number;
};

export function statOf(market: string, g: PlayerGameStat): number {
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
}
const UNIT: Record<string, string> = { points: "Pkt", rebounds: "Reb", assists: "Ast", threes: "3er", pra: "PRA" };
const WORD: Record<string, string> = { points: "Punkte", rebounds: "Rebounds", assists: "Assists", threes: "Dreier", pra: "Pkt+Reb+Ast" };
export const de = (x: number, d = 1) => x.toFixed(d).replace(".", ",");
// Spieldaten kommen als „27.12.2026“ (deutsches Format), zur Sicherheit auch ISO
const day = (d: string) => { const m = d.match(/^(\d{1,2})\.(\d{1,2})\./); if (m) return `${m[1].padStart(2, "0")}.${m[2].padStart(2, "0")}.`; const t = new Date(d); return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); };
const ts = (d: string) => { const m = d.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : Date.parse(d); };
const lastNameOf = (n: string) => n.split(" ").slice(1).join(" ") || n;
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const isYesNo = (m: string) => m === "dd" || m === "td";

function whatOf(r: Row): string {
  const p = r.pick, m = r.market;
  if (isYesNo(m)) return `${m === "dd" ? "Double-Double" : "Triple-Double"} ${p.direction === "UNDER" ? "Nein" : "Ja"}`;
  if (p.direction === "UNDER") return `Unter ${de(p.line)} ${WORD[m] ?? ""}`;
  return `${Math.ceil(p.line)}+ ${WORD[m] ?? ""}`;
}

function reasons(r: Row, p: PlayerProjection, f: GameForecast, nba: TipData, opp: string, oppName: string): TipReason[] {
  const out: (TipReason & { w: number })[] = [];
  const m = r.market, games = p.recentGames ?? [], over = r.pick.direction !== "UNDER";
  const hit = (g: PlayerGameStat) => pickHit(r.pick, statOf(m, g));
  const B = (s: string) => ({ b: s });
  const what = isYesNo(m) ? whatOf(r) : over ? `${Math.ceil(r.pick.line)}+` : `unter ${de(r.pick.line)}`;
  const ln = lastNameOf(p.playerName);

  // 1) Ausfälle wichtiger Mitspieler: Spiele ohne sie
  const allProj = nba.forecasts.flatMap((x) => x.playerProjections);
  const outMates = (f.injuries ?? []).filter((i) => i.status === "OUT" && i.teamAbbreviation === p.teamAbbreviation && i.playerId !== p.id)
    .map((i) => ({ i, proj: allProj.find((x) => x.id === i.playerId), season: nba.playerStats?.find((s) => s.id === i.playerId) }))
    .filter((x) => (x.season?.pointsPerGame ?? x.proj?.seasonAverage ?? 0) >= 12 && x.proj?.recentGames?.length)
    .slice(0, 2);
  if (outMates.length) {
    const without = games.slice(0, 15).filter((g) => outMates.every((o) => !o.proj!.recentGames.some((t) => day(t.date) === day(g.date))));
    const vals = without.map((g) => statOf(m, g)).filter(Number.isFinite);
    if (vals.length >= 3) {
      const names = outMates.map((o) => lastNameOf(o.i.playerName)).join(" und ");
      const hits = without.filter(hit).length, two = outMates.length > 1;
      out.push({
        w: 10, good: hits / without.length >= 0.6,
        seg: isYesNo(m)
          ? [`${names} ${two ? "fallen" : "fällt"} aus. Ohne ${two ? "die beiden" : "ihn"} traf „${what}“ in `, B(`${hits} von ${without.length}`), " Spielen."]
          : [`${names} ${two ? "fallen" : "fällt"} aus. Ohne ${two ? "die beiden" : "ihn"} macht ${ln} `, B(`${de(avg(vals))} ${WORD[m]}`), " im Schnitt und kam in ", B(`${hits} von ${without.length}`), ` Spielen auf ${what}.`],
      });
    }
  }

  // 2) Letztes Duell mit dem Gegner
  const duel = games.find((g) => (g.opponentAbbreviation ?? "").toUpperCase() === opp);
  if (duel) {
    const v = statOf(m, duel), bits: string[] = [];
    if (duel.fieldGoalsAttemptedPerGame) bits.push(`${Math.round(duel.fieldGoalsAttemptedPerGame)} Würfe`);
    if (duel.freeThrowsAttemptedPerGame) bits.push(`${Math.round(duel.freeThrowsAttemptedPerGame)} Freiwürfe`);
    const seg: Seg[] = [`Im letzten Duell mit ${oppName} (${day(duel.date)}) `];
    if (isYesNo(m)) seg.push(`gab es ${v ? "ein" : "kein"} ${m === "dd" ? "Double-Double" : "Triple-Double"}`);
    else seg.push("machte er ", B(`${v} ${WORD[m]}`));
    if (bits.length) seg.push(" – mit ", B(bits.join(" und ")));
    if (duel.minutes) seg.push(` in ${Math.round(duel.minutes)} Minuten`);
    seg.push(".");
    out.push({ w: 8, good: hit(duel), seg });
  }

  // 3) Defense vs. Position
  const pd = (f.positionDefense ?? []).find((x) => x.defenseTeam === opp && x.group === p.positionGroup);
  if (pd && pd.sample >= 8 && ["points", "pra", "threes"].includes(m) && Math.abs(pd.averageDelta) >= 0.8) {
    const more = pd.averageDelta > 0;
    const pos = p.positionGroup === "G" ? "Guards" : p.positionGroup === "F" ? "Forwards" : "Center";
    out.push({ w: 6, good: more === over, seg: [`${oppName} lässt ${pos} zuletzt `, B(`${more ? "+" : ""}${de(pd.averageDelta)} Pkt.`), ` ${more ? "mehr" : "weniger"} als ihren Schnitt machen (${pd.sample} Gegenspieler).`] });
  }

  // 4) Form: letzte 5 gegen Schnitt
  if (!isYesNo(m)) {
    const last5 = games.slice(0, 5).map((g) => statOf(m, g)).filter(Number.isFinite);
    const all = games.map((g) => statOf(m, g)).filter(Number.isFinite);
    const a5 = avg(last5), aS = m === "points" ? p.seasonAverage : avg(all);
    if (last5.length >= 4 && Number.isFinite(aS) && Math.abs(a5 - aS) >= Math.max(1, aS * 0.12)) {
      const up = a5 > aS;
      out.push({ w: 4, good: up === over, seg: ["Form: zuletzt ", B(`${de(a5)} ${UNIT[m]}`), ` in 5 Spielen – ${up ? "über" : "unter"} seinem Schnitt von ${de(aS)}.`] });
    }
  }

  // 5) Ruhetage
  if (p.rest?.backToBack) out.push({ w: 3, good: !over, seg: ["Back-to-Back: sein Team hat gestern schon gespielt."] });
  if (p.opponentRest?.backToBack) out.push({ w: 3, good: over, seg: [`${oppName} spielt Back-to-Back – müde Beine in der Defense.`] });

  // 6) Rückkehr nach Pause
  const gapIdx = games.slice(0, 6).findIndex((g, i) => i > 0 && ts(games[i - 1].date) - ts(g.date) > 12 * 86400e3);
  if (gapIdx > 0) {
    const weeks = Math.round((ts(games[gapIdx - 1].date) - ts(games[gapIdx].date)) / (7 * 86400e3));
    out.push({ w: 9, good: false, seg: [`Kommt aus einer Pause zurück (~${weeks} ${weeks === 1 ? "Woche" : "Wochen"} raus) – erst `, B(`${gapIdx} ${gapIdx === 1 ? "Spiel" : "Spiele"}`), " seitdem, Minuten noch unsicher."] });
  }

  // 7) Minuten
  if (p.expectedMinutes && p.minutesPerGame && Math.abs(p.expectedMinutes - p.minutesPerGame) >= 3) {
    const more = p.expectedMinutes > p.minutesPerGame;
    out.push({ w: 5, good: more === over, seg: ["Erwartet ", B(`~${Math.round(p.expectedMinutes)} Minuten`), ` – ${more ? "mehr" : "weniger"} als sonst (${Math.round(p.minutesPerGame)}).`] });
  }

  return out.sort((a, b) => b.w - a.w).slice(0, 4).map(({ seg, good }) => ({ seg, good }));
}

export function buildTipModel(row: Row, nba: TipData): TipModel {
  const f = nba.forecasts.find((x) => x.gameId === row.game.id);
  const p = f?.playerProjections.find((x) => x.id === row.pick.playerId);
  const team = (p?.teamAbbreviation ?? row.teamAbbr ?? "").toUpperCase();
  const home = row.game.homeTeam, away = row.game.awayTeam;
  const opp = (p?.opponentAbbreviation ?? (home.abbreviation.toUpperCase() === team ? away.abbreviation : home.abbreviation)).toUpperCase();
  const oppTeam = home.abbreviation.toUpperCase() === opp ? home : away;
  const oppName = oppTeam.name || opp;
  const m = row.market, yesNo = isYesNo(m);
  const games = (p?.recentGames ?? []).filter((g) => Number.isFinite(statOf(m, g)));
  const last10 = games.slice(0, 10);
  const valOf = (g: PlayerGameStat) => { const v = statOf(m, g); return yesNo ? (v ? "Ja" : "Nein") : String(v); };
  const ok = (g: PlayerGameStat) => pickHit(row.pick, statOf(m, g));
  const duelG = games.find((g) => (g.opponentAbbreviation ?? "").toUpperCase() === opp);
  const allVals = (p?.recentGames ?? []).map((g) => statOf(m, g)).filter(Number.isFinite);
  const seasonAvg = m === "points" && p ? p.seasonAverage : avg(allVals);
  const when = row.game.date ? new Date(row.game.date) : undefined;
  const name = p?.playerName ?? row.subject;
  const what = whatOf(row);
  return {
    sport: "NBA", name, lastName: lastNameOf(name), team,
    img: row.image ?? (row.pick.playerId ? `https://a.espncdn.com/i/headshots/nba/players/full/${row.pick.playerId}.png` : undefined),
    away: away.abbreviation, home: home.abbreviation, opp, oppName, when,
    tonight: !!when && when.getTime() - Date.now() < 20 * 3600e3,
    what, target: yesNo ? what : what.replace(` ${WORD[m]}`, ""), word: WORD[m] ?? what, unit: UNIT[m] ?? "", yesNo,
    odds: row.odds, chance: row.chance,
    hits: last10.filter(ok).length, n: last10.length, dots: last10.slice().reverse().map(ok),
    duel: duelG ? { val: valOf(duelG) + (yesNo ? "" : ` ${UNIT[m] ?? ""}`), ok: ok(duelG), date: day(duelG.date) } : undefined,
    reasons: p && f ? reasons(row, p, f, nba, opp, oppName) : [],
    forecast: yesNo ? undefined : row.forecast, minutes: row.minutes,
    games: last10.map((g) => ({ val: valOf(g), ok: ok(g), ha: g.homeAway === "away" ? "@" : "vs", opp: (g.opponentAbbreviation ?? "").toUpperCase(), date: day(g.date), vsOpp: (g.opponentAbbreviation ?? "").toUpperCase() === opp })),
    seasonAvg: yesNo || !Number.isFinite(seasonAvg) ? undefined : seasonAvg,
    seasonLabel: m === "points" ? "diese Saison" : "zuletzt",
    seasonGames: m === "points" && p?.gamesPlayed ? p.gamesPlayed : allVals.length,
  };
}

/** Datum/Uhrzeit für Kopfzeile */
export const whenText = (t: TipModel) => t.when ? `${t.tonight ? "Heute Nacht · " : ""}${t.when.toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "";
