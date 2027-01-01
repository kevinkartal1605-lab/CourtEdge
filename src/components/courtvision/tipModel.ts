/*
 * Daten für die Tipp-Analyse (NBA-Spielertipp) – einmal berechnet, genutzt von der Karte in der
 * App (TipAnalysis.tsx) und vom Teilen-Bild (tipImage.ts).
 */
import type { DashboardData, GameForecast, NbaGame, PlayerGameStat, PlayerProjection } from "@/lib/nba/types";
import { pickHit, type Pick as NbaPick } from "@/lib/nba/picks";
import type { Row } from "@/lib/analyse/nba";
import type { Comp, Game as BbGame, Player as BbPlayer } from "@/app/bb-eu/BbEuDashboard";
import { teamLogo } from "./AnalysisBoard";

/** reicht: Prognosen (und optional Saisonwerte für die Wichtigkeit von Ausfällen) */
export type TipData = Pick<DashboardData, "forecasts"> & Partial<Pick<DashboardData, "playerStats" | "teamStats">>;

/** Textstück: normal oder hervorgehoben */
export type Seg = string | { b: string };
export type TipReason = { seg: Seg[]; good: boolean };
export type TipGame = { val: string; ok: boolean; ha: "@" | "vs"; opp: string; date: string; vsOpp: boolean;
  /** Wichtige Mitspieler, die in dem Spiel gefehlt haben („ohne Giannis“) */
  without?: string };
export type TipModel = {
  /** Symbol der Sportart (Standard 🏀) */
  emoji?: string;
  sport: string; name: string; lastName: string; team: string; img?: string;
  /** Logo je Teamkürzel (NBA: ESPN, BB Int.: Wappen) */
  logos: Record<string, string | undefined>;
  away: string; home: string; opp: string; oppName: string; when?: Date; tonight: boolean;
  what: string; target: string; word: string; unit: string; yesNo: boolean;
  odds: number; chance: number;
  hits: number; n: number; dots: boolean[];
  duel?: { val: string; ok: boolean; date: string };
  /** Duelle gegen den Gegner (bis 3 Saisons, aus dem Spielprotokoll nachgeladen) */
  duels?: TipGame[]; duelText?: Seg[];
  reasons: TipReason[]; forecast?: number; minutes?: number;
  games: TipGame[]; seasonAvg?: number; seasonLabel: string; seasonGames?: number;
  /** Letzte Spiele des Gegners (Sport-Tipps): mit Treffer = Tipp wäre aufgegangen, ohne = nur Ergebnis */
  oppGames?: (Omit<TipGame, "ok"> & { ok?: boolean })[];
  oppNote?: string;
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

  // 1a) Mitspieler fehlt heute: Punkte mit/ohne ihn über die ganze Saison
  const allProj = nba.forecasts.flatMap((x) => x.playerProjections);
  const todayOut = (p.withoutSplits ?? []).filter((s) => s.today && s.games >= 2);
  if (todayOut.length && m === "points") {
    for (const s of todayOut.slice(0, 2)) {
      const nm = lastNameOf(s.name);
      const gms = games.filter((g) => g.without?.includes(nm));
      const hits = gms.filter(hit).length;
      const up = s.points > s.withPoints;
      out.push({
        w: 11, good: up === over,
        seg: [`${nm} ${s.today === "OUT" ? "fällt aus" : "fehlt wohl"}. Ohne ihn macht ${ln} `, B(`${de(s.points)} Pkt`), ` in ${s.games} Spielen, mit ihm ${de(s.withPoints)}.`,
          ...(s.minutes !== undefined && s.withMinutes !== undefined && Math.abs(s.minutes - s.withMinutes) >= 1
            ? [` Minuten: `, B(`${de(s.minutes)}`), ` statt ${de(s.withMinutes)}.`] : []),
          ...(gms.length >= 2 ? [` Zuletzt ohne ihn: `, B(`${hits} von ${gms.length}`), ` auf ${what}.`] : [])],
      });
    }
  }

  // 1b) Ausfälle wichtiger Mitspieler: Spiele ohne sie (andere Märkte / ohne Saisondaten)
  const outMates = (f.injuries ?? []).filter((i) => i.status === "OUT" && i.teamAbbreviation === p.teamAbbreviation && i.playerId !== p.id)
    .map((i) => ({ i, proj: allProj.find((x) => x.id === i.playerId), season: nba.playerStats?.find((s) => s.id === i.playerId) }))
    .filter((x) => (x.season?.pointsPerGame ?? x.proj?.seasonAverage ?? 0) >= 12 && x.proj?.recentGames?.length)
    .slice(0, 2);
  if (outMates.length && !(todayOut.length && m === "points")) {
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

  // 8) Puffer zur Linie: Schnitt der letzten 10 gegen die Linie
  if (!isYesNo(m)) {
    const l10 = games.slice(0, 10).map((g) => statOf(m, g)).filter(Number.isFinite);
    const a10 = avg(l10);
    if (l10.length >= 6 && Number.isFinite(a10)) {
      const target = over ? Math.ceil(r.pick.line) : r.pick.line;
      const diff = a10 - target, good = over ? diff >= 1 : diff <= -1;
      const close = l10.filter((v) => (over ? v < target && v >= target - 2 : v > target && v <= target + 2)).length;
      out.push({ w: good ? 7 : 6, good, seg: [`Schnitt letzte ${l10.length}: `, B(`${de(a10)} ${UNIT[m]}`), ` – ${Math.abs(diff) < 0.05 ? "genau auf" : `${de(Math.abs(diff))} ${diff > 0 ? "über" : "unter"}`} der Linie${close ? `, ${close}× nur knapp verpasst` : ""}.`] });
    }
  }

  // 9) Trefferquote, wenn er normale Minuten bekommt
  const expMin = p.expectedMinutes || p.minutesPerGame;
  if (expMin) {
    const withMin = games.slice(0, 15).filter((g) => (g.minutes ?? 0) >= expMin - 4);
    if (withMin.length >= 5 && withMin.length < games.slice(0, 15).length) {
      const h = withMin.filter(hit).length;
      out.push({ w: h / withMin.length >= 0.75 ? 6 : 3, good: h / withMin.length >= 0.6, seg: [`Mit ${Math.round(expMin - 4)}+ Minuten traf der Tipp in `, B(`${h} von ${withMin.length}`), " Spielen."] });
    }
  }

  // 10) Heim/Auswärts (nur Punkte)
  const vs = p.venue === "home" ? p.venueSplits?.home : p.venue === "away" ? p.venueSplits?.away : null;
  if (m === "points" && vs && vs.games >= 5 && Math.abs(vs.points - p.seasonAverage) >= 1.5) {
    const up = vs.points > p.seasonAverage;
    out.push({ w: 4, good: up === over, seg: [`${p.venue === "home" ? "Heimspiel" : "Auswärtsspiel"}: da macht er `, B(`${de(vs.points)} Pkt`), ` im Schnitt (${vs.games} Spiele).`] });
  }

  // 11) Wurfanteil im Team
  if (["points", "pra", "threes"].includes(m) && p.shotShare && p.shotShare.rank <= 3) {
    out.push({ w: 3, good: over, seg: [`Nimmt die `, B(`${p.shotShare.rank === 1 ? "meisten" : `${p.shotShare.rank}.-meisten`} Würfe`), ` im Team (${Math.round(p.shotShare.share * 100)} % der Würfe zuletzt).`] });
  }

  // 12) Gegner-Defense ligaweit (zugelassene Punkte)
  const tstats = nba.teamStats ?? [];
  if (tstats.length >= 20 && ["points", "pra"].includes(m)) {
    const sorted = [...tstats].sort((a, b) => b.pointsAllowedAverage - a.pointsAllowedAverage);
    const idx = sorted.findIndex((t) => t.team.abbreviation.toUpperCase() === opp);
    if (idx >= 0 && (idx < 8 || idx >= sorted.length - 8)) {
      const weak = idx < 8;
      const k = weak ? idx + 1 : sorted.length - idx;
      out.push({ w: 5, good: weak === over, seg: [`${oppName} lässt zuletzt ${weak ? "" : "nur "}`, B(`${de(sorted[idx].pointsAllowedAverage)} Pkt.`), ` pro Spiel zu – ${weak ? `${k === 1 ? "" : `${k}.-`}schwächste` : `${k === 1 ? "" : `${k}.-`}beste`} Defense der Liga.`] });
    }
  }

  // 13) Ausfälle beim Gegner auf seiner Position
  const oppOut = (f.injuries ?? []).filter((i) => i.status === "OUT" && i.teamAbbreviation?.toUpperCase() === opp)
    .map((i) => ({ i, proj: allProj.find((x) => x.id === i.playerId) }))
    .filter((x) => x.proj && x.proj.positionGroup === p.positionGroup && (x.proj.minutesPerGame ?? 0) >= 20);
  if (oppOut.length && ["points", "rebounds", "pra"].includes(m)) {
    out.push({ w: 5, good: over, seg: [`Beim Gegner fehlt `, B(oppOut.map((x) => lastNameOf(x.i.playerName)).join(" und ")), ` – ${oppOut.length > 1 ? "Stammspieler" : "ein Stammspieler"} auf seiner Position.`] });
  }

  // 14) Klare Kiste: Starter sitzen im 4. Viertel
  const favRaw = p.venue === "home" ? f.homeWinProbability : f.awayWinProbability;
  const fav = favRaw === undefined ? undefined : favRaw > 1 ? favRaw / 100 : favRaw; // teils in Prozent gespeichert
  if (fav !== undefined && (fav >= 0.82 || fav <= 0.18) && (p.expectedMinutes ?? 0) >= 26) {
    out.push({ w: 4, good: !over, seg: [`${fav >= 0.82 ? "Sein Team ist klarer Favorit" : "Sein Team ist klarer Außenseiter"} (${Math.round(fav * 100)} %) – bei einer klaren Kiste sitzen Starter im 4. Viertel oft draußen.`] });
  }

  return out.sort((a, b) => b.w - a.w).slice(0, 6).map(({ seg, good }) => ({ seg, good }));
}

/** Duelle gegen den heutigen Gegner aus dem Spielprotokoll (bis 3 Saisons) dazunehmen */
export type DuelRow = { date: string; season: number; opponentAbbreviation: string; homeAway: string; minutes: number | null; points: number; rebounds: number; assists: number };
export function withDuels(t: TipModel, row: Row, rows: DuelRow[]): TipModel {
  const m = row.market;
  if (!["points", "rebounds", "assists", "pra", "dd", "td"].includes(m)) return t;
  const val = (g: DuelRow) => statOf(m, { ...g, date: g.date, opponent: "" } as PlayerGameStat);
  const list = rows.filter((g) => g.opponentAbbreviation.toUpperCase() === t.opp && (g.minutes ?? 1) > 0)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  if (!list.length) return t;
  const ok = (g: DuelRow) => pickHit(row.pick, val(g));
  const show = (g: DuelRow) => (t.yesNo ? (val(g) ? "Ja" : "Nein") : String(val(g)));
  const dd = (d: string) => { const x = new Date(d); return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }); };
  const hits = list.filter(ok).length;
  const a = avg(list.map(val));
  const duels: TipGame[] = list.map((g) => ({ val: show(g), ok: ok(g), ha: g.homeAway === "away" ? "@" : "vs", opp: t.opp, date: dd(g.date), vsOpp: false }));
  const first = list[0];
  const duelText: Seg[] = [`Gegen ${t.oppName}: `, { b: `${hits} von ${list.length}` }, ` Duellen getroffen`];
  if (!t.yesNo) duelText.push(", Schnitt ", { b: `${de(a)} ${t.unit}` });
  duelText.push(".");
  return {
    ...t,
    duel: t.duel ?? { val: show(first) + (t.yesNo ? "" : ` ${t.unit}`), ok: ok(first), date: dd(first.date) },
    duels, duelText,
    reasons: t.reasons.length < 6 && !t.reasons.some((r) => r.seg.some((x) => typeof x === "string" && x.startsWith("Im letzten Duell")))
      ? [{ seg: duelText, good: hits / list.length >= 0.6 }, ...t.reasons]
      : t.reasons,
  };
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
    logos: Object.fromEntries([team, away.abbreviation, home.abbreviation, ...last10.map((g) => (g.opponentAbbreviation ?? "").toUpperCase())].filter(Boolean).map((a) => [a, teamLogo(a)])),
    img: row.image ?? (row.pick.playerId ? `https://a.espncdn.com/i/headshots/nba/players/full/${row.pick.playerId}.png` : undefined),
    away: away.abbreviation, home: home.abbreviation, opp, oppName, when,
    tonight: !!when && when.getTime() - Date.now() < 20 * 3600e3,
    what, target: yesNo ? what : what.replace(` ${WORD[m]}`, ""), word: WORD[m] ?? what, unit: UNIT[m] ?? "", yesNo,
    odds: row.odds, chance: row.chance,
    hits: last10.filter(ok).length, n: last10.length, dots: last10.slice().reverse().map(ok),
    duel: duelG ? { val: valOf(duelG) + (yesNo ? "" : ` ${UNIT[m] ?? ""}`), ok: ok(duelG), date: day(duelG.date) } : undefined,
    reasons: p && f ? reasons(row, p, f, nba, opp, oppName) : [],
    forecast: yesNo ? undefined : row.forecast, minutes: row.minutes,
    games: last10.map((g) => ({ val: valOf(g), ok: ok(g), ha: g.homeAway === "away" ? "@" : "vs", opp: (g.opponentAbbreviation ?? "").toUpperCase(), date: day(g.date), vsOpp: (g.opponentAbbreviation ?? "").toUpperCase() === opp, without: g.without?.length ? g.without.join(", ") : undefined })),
    seasonAvg: yesNo || !Number.isFinite(seasonAvg) ? undefined : seasonAvg,
    seasonLabel: m === "points" ? "diese Saison" : "zuletzt",
    seasonGames: m === "points" && p?.gamesPlayed ? p.gamesPlayed : allVals.length,
  };
}

/** Datum/Uhrzeit für Kopfzeile */
export const whenText = (t: TipModel) => {
  if (!t.when) return "";
  const now = new Date(), w = t.when;
  const dayDiff = Math.round((new Date(w.getFullYear(), w.getMonth(), w.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400e3);
  // Anpfiff zwischen Mitternacht und 8 Uhr (NBA) = „Heute Nacht“, sonst „Heute“ / „Morgen“
  const night = w.getHours() < 8;
  const tag = dayDiff === 0 ? (night ? "Heute Nacht" : "Heute") : dayDiff === 1 ? (night ? "Heute Nacht" : "Morgen") : "";
  return `${tag ? `${tag} · ` : ""}${w.toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
};

/* ---------- BB Int. (Euroleague, Eurocup, BBL, NBL, Lega A, GBL) ---------- */
// Log: [Datum, Gegner, H/A, Min, Pkt, Reb, Ast, 3er, FGM, FGA, 3PA, FTM, FTA], neueste zuerst
export function buildBbTipModel(o: { comp: Comp; game: BbGame; pid: string; line: number; dir: "OVER" | "UNDER"; plus: boolean; odds: number; chance: number; mean: number }): TipModel {
  const { comp, game: g, pid, line, dir, plus, odds, chance, mean } = o;
  const pl: BbPlayer = comp.players[pid];
  const short = (c: string) => { const n = comp.teams[c]?.name ?? c; const w = n.split(" ").find((x) => x.length >= 3) ?? n; return w.length > 11 ? w.slice(0, 10) + "." : w; };
  const team = pl.t, opp = g.home === team ? g.away : g.home, oppName = comp.teams[opp]?.name ?? opp;
  const over = dir === "OVER";
  const ok = (v: number) => (over ? v >= line : v <= line);
  const target = plus ? `${line}+` : over ? `${Math.ceil(line)}+` : `Unter ${de(line)}`;
  const what = `${target} Punkte`;
  const logs = pl.log, last10 = logs.slice(0, 10);
  const dayOf = (d: string) => { const t = new Date(d); return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); };
  const tsOf = (d: string) => Date.parse(d);
  const duel = logs.find((r) => r[1] === opp);
  const ln = lastNameOf(pl.n);
  const B = (x: string) => ({ b: x });
  const rs: (TipReason & { w: number })[] = [];
  if (duel) {
    const seg: Seg[] = [`Im letzten Duell mit ${oppName} (${dayOf(duel[0])}) machte er `, B(`${duel[4]} Punkte`)];
    const bits: string[] = [];
    if (duel[9]) bits.push(`${duel[9]} Würfe`);
    if (duel[12]) bits.push(`${duel[12]} Freiwürfe`);
    if (bits.length) seg.push(" – mit ", B(bits.join(" und ")));
    if (duel[3]) seg.push(` in ${Math.round(duel[3])} Minuten`);
    seg.push(".");
    rs.push({ w: 8, good: ok(duel[4]), seg });
  }
  const pts = logs.map((r) => r[4]);
  const a5 = avg(pts.slice(0, 5)), aAll = pl.season?.all?.pts ?? avg(pts);
  if (pts.length >= 6 && Number.isFinite(aAll) && Math.abs(a5 - aAll) >= Math.max(1, aAll * 0.12)) {
    const up = a5 > aAll;
    rs.push({ w: 5, good: up === over, seg: ["Form: zuletzt ", B(`${de(a5)} Pkt`), ` in 5 Spielen – ${up ? "über" : "unter"} seinem Schnitt von ${de(aAll)}.`] });
  }
  const isHome = g.home === team, split = isHome ? pl.season?.H : pl.season?.A;
  if (split && split.g >= 3 && Number.isFinite(aAll) && Math.abs(split.pts - aAll) >= 1.5) {
    const up = split.pts > aAll;
    rs.push({ w: 4, good: up === over, seg: [`${isHome ? "Heimspiel" : "Auswärtsspiel"}: da macht ${ln} `, B(`${de(split.pts)} Pkt`), ` im Schnitt (${split.g} Spiele).`] });
  }
  if (pl.proj.min && pl.proj.minSeason && Math.abs(pl.proj.min - pl.proj.minSeason) >= 3) {
    const more = pl.proj.min > pl.proj.minSeason;
    rs.push({ w: 5, good: more === over, seg: ["Zuletzt ", B(`~${Math.round(pl.proj.min)} Minuten`), ` – ${more ? "mehr" : "weniger"} als im Saisonschnitt (${Math.round(pl.proj.minSeason)}).`] });
  }
  const gapIdx = logs.slice(0, 6).findIndex((r, i) => i > 0 && tsOf(logs[i - 1][0]) - tsOf(r[0]) > 16 * 86400e3);
  if (gapIdx > 0) rs.push({ w: 9, good: false, seg: ["Kommt aus einer Pause zurück – erst ", B(`${gapIdx} ${gapIdx === 1 ? "Spiel" : "Spiele"}`), " seitdem."] });
  const shots = logs.slice(0, 5).map((r) => r[9]).filter((v): v is number => typeof v === "number");
  if (shots.length >= 4 && pl.season?.all?.fga && Math.abs(avg(shots) - pl.season.all.fga) >= 2) {
    const more = avg(shots) > pl.season.all.fga;
    rs.push({ w: 6, good: more === over, seg: ["Würfe: zuletzt ", B(`${de(avg(shots))} pro Spiel`), ` – ${more ? "mehr" : "weniger"} als sonst (${de(pl.season.all.fga)}).`] });
  }
  // Ohne starken Mitspieler: wie lief der Tipp in diesen Spielen?
  const offRows = logs.filter((r) => pl.wo?.[r[0]]?.length);
  if (offRows.length >= 2) {
    const names = [...new Set(offRows.flatMap((r) => pl.wo![r[0]]))].slice(0, 2).join(" / ");
    const h = offRows.filter((r) => ok(r[4])).length;
    rs.push({ w: 6, good: h / offRows.length >= 0.6, seg: [`Ohne ${names}: `, B(`${h} von ${offRows.length}`), ` getroffen, Schnitt ${de(avg(offRows.map((r) => r[4])))} Pkt.`] });
  }
  const when = g.date ? new Date(g.date) : undefined;
  const codes = [team, g.away, g.home, ...last10.map((r) => r[1])];
  return {
    sport: "BB Int.", name: pl.n, lastName: ln, team: short(team), img: undefined,
    logos: Object.fromEntries(codes.map((c) => [short(c), comp.teams[c]?.crest])),
    away: short(g.away), home: short(g.home), opp: short(opp), oppName, when,
    tonight: !!when && when.getTime() - Date.now() < 20 * 3600e3,
    what, target, word: "Punkte", unit: "Pkt", yesNo: false, odds, chance,
    hits: last10.filter((r) => ok(r[4])).length, n: last10.length, dots: last10.slice().reverse().map((r) => ok(r[4])),
    duel: duel ? { val: `${duel[4]} Pkt`, ok: ok(duel[4]), date: dayOf(duel[0]) } : undefined,
    reasons: rs.sort((a, b) => b.w - a.w).slice(0, 4).map(({ seg, good }) => ({ seg, good })),
    forecast: mean, minutes: pl.proj.min,
    games: last10.map((r) => ({ val: String(r[4]), ok: ok(r[4]), ha: r[2] === "A" ? "@" : "vs", opp: short(r[1]), date: dayOf(r[0]), vsOpp: r[1] === opp, without: pl.wo?.[r[0]]?.join(", ") })),
    seasonAvg: pl.season?.all?.pts, seasonLabel: "diese Saison", seasonGames: pl.season?.all?.g,
  };
}

/** Aus einem gespeicherten NBA-Tipp (Kombi/Schein) eine Analyse-Zeile bauen */
const PICK_MARKET: Record<string, string> = { PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes", PRA: "pra", DD: "dd", TD: "td",
  TEAM: "team_total", TOTAL: "total", WINNER: "winner", HANDICAP: "handicap" };
export function rowFromPick(pick: NbaPick, data: TipData & { games: NbaGame[] }): Row | null {
  const market = PICK_MARKET[pick.market ?? ""];
  if (!market || (pick.type === "Spieler" && !pick.playerId) || pick.draw) return null;
  if (pick.type === "Spieler" ? !["points", "rebounds", "assists", "threes", "pra", "dd", "td"].includes(market) : !data.teamStats?.length) return null;
  const game = data.games.find((g) => g.id === pick.gameId);
  if (!game) return null;
  const chance = pick.probability !== undefined ? pick.probability / 100 : pick.hitRate ?? 0.5;
  return {
    key: pick.id, itemKey: pick.id, market, subject: pick.name, teamAbbr: pick.teamAbbreviation, game,
    label: (pick.period ? `${({ q1: "1. Viertel", q2: "2. Viertel", q3: "3. Viertel", q4: "4. Viertel", h1: "1. Halbzeit", h2: "2. Halbzeit" } as Record<string, string>)[pick.period]}: ` : "") + (pick.type === "Spieler" ? pick.name : pick.market === "WINNER" ? `${pick.name} gewinnt` : pick.market === "HANDICAP" ? `${pick.name} ${pick.line > 0 ? "+" : ""}${de(pick.line)} Handicap` : `${pick.market === "TOTAL" ? "Gesamtpunkte" : pick.name} ${pick.direction === "UNDER" ? "Unter" : "Über"} ${de(pick.line)}`), short: pick.name, odds: pick.odds ?? 0, chance, model: chance, hits: 0, games: 0, value: 0, suspect: false,
    pick, history: [], forecast: Number.isFinite(pick.value) && market !== "dd" && market !== "td" ? pick.value : undefined, factors: [],
    image: pick.playerImage, minutes: pick.expectedMinutes,
  };
}

export const isPlayerMarket = (m: string) => ["points", "rebounds", "assists", "threes", "pra", "dd", "td"].includes(m);
