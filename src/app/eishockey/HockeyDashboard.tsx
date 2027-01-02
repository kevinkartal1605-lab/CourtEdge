"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import SportSlateTools, { type SlateGame, type TipCandidate } from "@/components/sport/SportSlateTools";
import { SportNavContext, useSportNav } from "@/components/sport/NavContext";
import { useDeepLink } from "@/components/sport/deepLink";
import { FavStar, GameStar } from "@/components/sport/FavButtons";
import { PLAYER_STATS } from "@/lib/favorites/stats";
import AthleteBioCard from "@/components/sport/AthleteBioCard";
import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import ThresholdChart, { type ChartMetric } from "@/components/sport/ThresholdChart";
import SportSlip, { AddToSlip } from "@/components/sport/SportSlip";
import SportKombi, { rememberTeamLogos } from "@/components/sport/SportKombi";
import SportMatchups, { type MatchupGame, type MatchupTeam } from "@/components/sport/SportMatchups";
import SportSlips from "@/components/sport/SportSlips";
import SportShell from "@/components/sport/SportShell";
import SportLive from "@/components/sport/SportLive";
import { SlipScopeProvider, useSportSlip } from "@/components/sport/useSportSlip";
import Overview from "@/components/courtvision/Overview";
import type { LiveGame } from "@/components/courtvision/LiveCenter";
import type { LiveEvent } from "@/app/api/sport-live/route";
import type { NbaGame } from "@/lib/nba/types";
import { LayoutDashboard, Radio, Swords, Layers3, BarChart3, Users, Trophy } from "lucide-react";
import { teamLineSpec, playerLineSpec, over, under, atLeast, equals, both as all2, negate, homeWins, awayWins, draw } from "@/lib/sport/settle";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { hockeyScenarios, needsP1, specChance, type Scenario } from "@/lib/sport/scoreModel";
import type { NhlPlayer, NhlProjection, NhlTeamGame, NhlLeader as Leader, NhlMarketKey as MarketKey, NhlRate as Rate, NhlSnapshot, NhlTeamForm as TeamForm, NhlUpcomingGame as UpcomingMatch } from "@/lib/nhl/types";
import { ScorerContext, ScorerPicks, AllScorerPicks, anytime, type ScorerPick } from "@/components/sport/ScorerPicks";

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492", draw: "#d9c27a", loss: "#e5574f",
};

const pct = (r?: Rate) => (r && r.games ? Math.round((r.hits / r.games) * 100) : null);
const combined = (a?: Rate, b?: Rate): Rate => ({ hits: (a?.hits ?? 0) + (b?.hits ?? 0), games: (a?.games ?? 0) + (b?.games ?? 0) });
const rateColor = (p: number | null) => (p === null ? C.muted : p >= 80 ? C.win : p >= 60 ? C.gold : C.text);
const fmtOdds = (n?: number) => (n ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const fmtNum = (n: number | null) => (n === null ? "–" : n.toLocaleString("de-DE", { maximumFractionDigits: 1 }));
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });

const metaOf = (m: UpcomingMatch): MatchMeta => ({ sport: "Eishockey", eventId: m.eventId, date: m.date, matchLabel: `${m.away.team.name} @ ${m.home.team.name}` });

/** Prognosen je Spiel (vom Datenpaket), für die Modell-Chancen der Märkte */
const projRegistry = new Map<string, NhlProjection>();
export function setNhlProjections(list: NhlProjection[] | undefined) { for (const p of list ?? []) projRegistry.set(p.eventId, p); }
const modelCache = new Map<string, { base: Scenario[]; p1: Scenario[] }>();
/** Markt-Chancen aus dem Tor-Modell (Saison-Test: genauer als Trefferquoten) */
function withModel(m: UpcomingMatch, groups: BoardGroup[]): BoardGroup[] {
  const p = projRegistry.get(m.eventId);
  if (!p?.regHome || !p.regAway) return groups;
  const key = `${m.eventId}|${p.regHome}|${p.regAway}`;
  let sc = modelCache.get(key);
  if (!sc) { sc = { base: hockeyScenarios(p.regHome, p.regAway, p.p1Share ?? 0.31), p1: hockeyScenarios(p.regHome, p.regAway, p.p1Share ?? 0.31, true) }; modelCache.set(key, sc); }
  return groups.map((g) => ({ ...g, options: g.options.map((o) => {
    const model = specChance(o.spec, needsP1(o.spec) ? sc!.p1 : sc!.base);
    return model === undefined ? o : { ...o, model };
  }) }));
}

function groupsFor(m: UpcomingMatch): BoardGroup[] {
  return withModel(m, rawGroupsFor(m));
}

function rawGroupsFor(m: UpcomingMatch): BoardGroup[] {
  const H = m.home.games;
  const A = m.away.games;
  const both = [...H, ...A];
  const hn = m.home.team.name;
  const an = m.away.team.name;
  const o = m.odds;
  type G = (typeof both)[number];
  const reg = (g: G) => (g.regFor === null || g.regAgainst === null ? null : g.regFor + g.regAgainst);
  const p1 = (g: G) => (g.p1For === null || g.p1Against === null ? null : g.p1For + g.p1Against);
  const puck = (side: "home" | "away", line: number) =>
    o?.puckLineHome === undefined ? undefined : side === "home" ? (o.puckLineHome === line ? o.puckHome : undefined) : (-o.puckLineHome === line ? o.puckAway : undefined);
  const groups: BoardGroup[] = [
    { title: "Sieger (inkl. Verlängerung)", options: [
      { text: m.home.team.abbreviation || hn, rate: rateOf(H.map((g) => g.goalsFor > g.goalsAgainst)), odds: o?.home, spec: homeWins() },
      { text: m.away.team.abbreviation || an, rate: rateOf(A.map((g) => g.goalsFor > g.goalsAgainst)), odds: o?.away, spec: awayWins() },
    ] },
    { title: "3-Weg (reguläre Spielzeit)", columns: 3, options: [
      { text: `1 · ${m.home.team.abbreviation}`, rate: rateOf(H.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor > g.regAgainst))), spec: homeWins("R") },
      { text: "X", rate: rateOf(both.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor === g.regAgainst))), spec: draw("R") },
      { text: `2 · ${m.away.team.abbreviation}`, rate: rateOf(A.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor > g.regAgainst))), spec: awayWins("R") },
    ] },
    ladder("Tore Gesamt (inkl. Verlängerung)", both.map((g) => g.goalsFor + g.goalsAgainst), [3.5, 4.5, 5.5, 6.5, 7.5, 8.5], { line: o?.overUnder, over: o?.over, under: o?.under }, { maxUnder: 8.5 }, "T"),
    ladder("Tore Gesamt (reguläre Spielzeit)", both.map(reg), [3.5, 4.5, 5.5, 6.5, 7.5], undefined, undefined, "RT"),
    ladder(`${hn} Tore`, H.map((g) => g.goalsFor), [1.5, 2.5, 3.5, 4.5], undefined, { maxUnder: 4.5 }, "H"),
    ladder(`${an} Tore`, A.map((g) => g.goalsFor), [1.5, 2.5, 3.5, 4.5], undefined, undefined, "A"),
    yesNo("Beide Teams treffen", both.map((g) => g.goalsFor >= 1 && g.goalsAgainst >= 1), all2(atLeast("H", 1), atLeast("A", 1))),
    yesNo("Beide Teams treffen 2+ Tore", both.map((g) => g.goalsFor >= 2 && g.goalsAgainst >= 2), all2(atLeast("H", 2), atLeast("A", 2))),
    yesNo("Beide Teams treffen 3+ Tore", both.map((g) => g.goalsFor >= 3 && g.goalsAgainst >= 3), all2(atLeast("H", 3), atLeast("A", 3))),
    ladder("1. Drittel Tore", both.map(p1), [0.5, 1.5, 2.5], undefined, { maxUnder: 2.5 }, "P1T"),
    { title: "1. Drittel Ergebnis", columns: 3, options: [
      { text: `1 · ${m.home.team.abbreviation}`, rate: rateOf(H.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For > g.p1Against))), spec: homeWins("P1") },
      { text: "X", rate: rateOf(both.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For === g.p1Against))), spec: draw("P1") },
      { text: `2 · ${m.away.team.abbreviation}`, rate: rateOf(A.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For > g.p1Against))), spec: awayWins("P1") },
    ] },
    ladder(`${hn} Tore 1. Drittel`, H.map((g) => g.p1For), [0.5, 1.5], undefined, { maxUnder: 0.5 }, "P1H"),
    ladder(`${an} Tore 1. Drittel`, A.map((g) => g.p1For), [0.5, 1.5], undefined, { maxUnder: 0.5 }, "P1A"),
    { title: "Puck Line", options: [
      { text: `${m.home.team.abbreviation} −1,5`, rate: rateOf(H.map((g) => g.goalsFor - g.goalsAgainst >= 2)), odds: puck("home", -1.5), spec: over("D", 1.5) },
      { text: `${m.home.team.abbreviation} +1,5`, rate: rateOf(H.map((g) => g.goalsAgainst - g.goalsFor < 2)), odds: puck("home", 1.5), spec: over("D", -1.5) },
      { text: `${m.away.team.abbreviation} −1,5`, rate: rateOf(A.map((g) => g.goalsFor - g.goalsAgainst >= 2)), odds: puck("away", -1.5), spec: under("D", -1.5) },
      { text: `${m.away.team.abbreviation} +1,5`, rate: rateOf(A.map((g) => g.goalsAgainst - g.goalsFor < 2)), odds: puck("away", 1.5), spec: under("D", 1.5) },
    ] },
  ];
  return groups.filter((g) => g.options.some((x) => x.rate));
}

type Candidate = { match: UpcomingMatch; label: string; team?: string; rate: Rate; p: number; odds?: number; leg: SlipLeg; model: boolean };

export function candidatesFor(match: UpcomingMatch): Candidate[] {
  return flattenBoard(metaOf(match), groupsFor(match)).map((x) => ({
    match, label: `${x.group.title}: ${x.option.text}`, rate: (x.option.rate ?? { hits: 0, games: 0 }) as Rate, p: x.p, odds: x.option.odds, leg: x.leg, model: x.option.model !== undefined,
  }));
}

function Logo({ src, name, size = 24 }: { src?: string; name: string; size?: number }) {
  if (!src) return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 999, background: C.soft, display: "inline-block", flexShrink: 0 }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: "contain", flexShrink: 0 }} title={name} />;
}

function FormChips({ form }: { form: TeamForm }) {
  return (
    <span style={{ display: "inline-flex", gap: 3 }} aria-label="Form der letzten 5 Spiele">
      {form.games.slice(0, 5).map((m) => {
        const r = m.goalsFor > m.goalsAgainst ? "S" : "N";
        const bg = r === "S" ? "#17402a" : "#47191a";
        const fg = r === "S" ? C.win : C.loss;
        return <span key={m.eventId} title={`${m.opponent} ${m.goalsFor}:${m.goalsAgainst}${m.decidedIn ? " " + m.decidedIn : ""}`} style={{ width: 20, height: 20, borderRadius: 5, background: bg, color: fg, fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>{r}</span>;
      })}
    </span>
  );
}

const ProjectionContext = createContext<Record<string, NhlProjection>>({});
const pctText = (n: number) => `${Math.round(n)} %`;

function ProjectionLine({ match }: { match: UpcomingMatch }) {
  const p = useContext(ProjectionContext)[match.eventId];
  if (!p) return null;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
      <span style={{ background: "#2a1410", border: `1px solid ${C.gold}`, color: C.gold, borderRadius: 8, padding: "4px 8px", fontWeight: 800 }}>Prognose {fmtNum(p.homeGoals)} : {fmtNum(p.awayGoals)}</span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Sieg {match.home.team.abbreviation} <b>{pctText(p.homeWin)}</b></span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>{match.away.team.abbreviation} <b>{pctText(p.awayWin)}</b></span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Über 5,5 <b>{pctText(p.over55)}</b></span>
    </div>
  );
}

/**
 * Torschützen-Prognose nach Saison-Test (6.591 Spieler-Spiele): Tore pro Spiel der Saison,
 * mit 15 Spielen Ligaschnitt gemischt (Top-Scorer treffen seltener, als ihr Schnitt verspricht),
 * mal Gegentor-Stärke des Gegners. Die alte Formel (60 % letzte 10 Spiele) versprach bei 40–50 %
 * nur 31–42 % echte Treffer; jetzt passen die Chancen. Angezeigt ab 25 %.
 */
function nhlScorers(data: NhlSnapshot): Record<string, ScorerPick[]> {
  const forms = data.games.flatMap((g) => [g.home, g.away]).map((f) => f.avgGoalsAgainst).filter((x): x is number => x !== null);
  const leagueGa = forms.length ? forms.reduce((a, b) => a + b, 0) / forms.length : 3;
  const regulars = (data.players ?? []).filter((p) => p.gamesPlayed >= 10);
  const leagueRate = regulars.length ? regulars.reduce((a, p) => a + p.goals / p.gamesPlayed, 0) / regulars.length : 0.165;
  const SHRINK = 15;
  const byTeam = new Map<string, NhlPlayer[]>();
  for (const p of data.players ?? []) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p]);
  const out: Record<string, ScorerPick[]> = {};
  for (const m of data.games) {
    const picks: ScorerPick[] = [];
    for (const [own, opp] of [[m.home, m.away], [m.away, m.home]] as const) {
      const oppGa = opp.avgGoalsAgainst === null ? leagueGa : (opp.avgGoalsAgainst * opp.games.length + 10 * leagueGa) / (opp.games.length + 10);
      const factor = oppGa / leagueGa;
      for (const p of byTeam.get(own.team.id) ?? []) {
        if (p.gamesPlayed < 5) continue;
        const last = p.games.slice(0, 10);
        const lambda = ((p.goals + SHRINK * leagueRate) / (p.gamesPlayed + SHRINK)) * factor;
        const pct = anytime(lambda);
        if (pct < 25) continue;
        const hits = last.filter((g) => g.goals > 0).length;
        picks.push({
          playerId: p.id, name: p.name, team: p.teamAbbreviation, position: p.position, pct,
          detail: `${p.goals} Tore in ${p.gamesPlayed} Sp. · traf in ${hits} der letzten ${last.length}`,
          leg: { ...metaOf(m), id: `Eishockey:${m.eventId}:scorer:${p.id}`, label: `${p.name} trifft (Torschütze)`, spec: atLeast(`P:${p.id}:goals`, 1), playerId: p.id, image: `https://a.espncdn.com/i/headshots/nhl/players/full/${p.id}.png`, market: p.name, pick: "Torschütze", binary: true, rate: Math.round(pct) } as SlipLeg,
        });
      }
    }
    picks.sort((a, b) => b.pct - a.pct);
    if (picks.length) out[m.eventId] = picks.slice(0, 4);
  }
  return out;
}

function MatchCard({ match, initiallyOpen = false }: { match: UpcomingMatch; initiallyOpen?: boolean }) {
  const nav = useSportNav();
  const [open, setOpen] = useState(initiallyOpen);
  const [history, setHistory] = useState<"home" | "away" | null>(null);
  const o = match.odds;
  const cell = { padding: "8px 6px", textAlign: "right" as const, fontWeight: 800 };

  return (
    <article style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden", position: "relative" }}>
      <div style={{ position: "absolute", top: 6, right: 8, zIndex: 2 }}>
        <GameStar fav={{ kind: "game", sport: "nhl", id: match.eventId, name: `${match.away.team.abbreviation} @ ${match.home.team.abbreviation}`, date: match.date }} />
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: "100%", background: "none", border: 0, color: C.text, textAlign: "left", padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted, fontWeight: 700, paddingRight: 44, minHeight: 22, alignItems: "center" }}>
          <span>NHL · {dayLabel(match.date)}</span><span>{timeLabel(match.date)}</span>
        </div>
        {(["home", "away"] as const).map((side) => (
          <div key={side} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Logo src={match[side].team.logo} name={match[side].team.name} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span role="link" tabIndex={0} onClick={(e) => { if (!nav.openTeam) return; e.stopPropagation(); nav.openTeam(match[side].team.id); }} style={{ textDecoration: nav.openTeam ? "underline dotted rgba(232,179,57,.6)" : undefined, textUnderlineOffset: 4 }}>{match[side].team.name}</span>{match[side].record ? <span style={{ fontWeight: 400, fontSize: 11, color: C.muted }}> · {match[side].record}</span> : null}</span>
            <FormChips form={match[side]} />
          </div>
        ))}
        {o && (o.home || o.overUnder) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
            {o.home && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Heim <b>{fmtOdds(o.home)}</b></span>}
            {o.away && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Gast <b>{fmtOdds(o.away)}</b></span>}
            {o.puckLineHome !== undefined && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Heim {o.puckLineHome > 0 ? "+" : ""}{fmtNum(o.puckLineHome)} <b>{fmtOdds(o.puckHome)}</b></span>}
            {o.overUnder && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü {fmtNum(o.overUnder)} <b>{fmtOdds(o.over)}</b></span>}
          </div>
        )}
        <ProjectionLine match={match} />
        <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>{open ? "Analyse schließen" : "Analyse öffnen"}</span>
      </button>
      <ScorerPicks eventId={match.eventId} title="Torschützen-Prognose" />

      {open && (
        <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
          <MarketBoard meta={metaOf(match)} groups={groupsFor(match)} />

          <div style={{ display: "flex", gap: 6 }}>
            {(["home", "away"] as const).map((side) => (
              <button key={side} type="button" onClick={() => setHistory(history === side ? null : side)}
                style={{ flex: 1, minHeight: 40, borderRadius: 10, border: `1px solid ${history === side ? C.gold : C.border}`, background: history === side ? C.gold : "transparent", color: history === side ? C.bg : C.text, fontWeight: 800, fontSize: 12, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 8px" }}>
                Spiele {match[side].team.name}
              </button>
            ))}
          </div>

          {history && (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ color: C.muted, fontSize: 10 }}>
                    <th style={{ textAlign: "left", padding: 5, fontWeight: 600 }}>Datum</th>
                    <th style={{ textAlign: "left", padding: 5, fontWeight: 600 }}>Gegner</th>
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>Ende</th>
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>60 Min.</th>
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>1. Drittel</th>
                  </tr>
                </thead>
                <tbody>
                  {match[history].games.map((m) => (
                    <tr key={m.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: 5, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(m.date)}</td>
                      <td style={{ padding: 5 }}>{m.home ? "vs" : "@"} {m.opponent}</td>
                      <td style={{ padding: 5, textAlign: "right", fontWeight: 800, color: m.goalsFor > m.goalsAgainst ? C.win : C.loss, whiteSpace: "nowrap" }}>{m.goalsFor}:{m.goalsAgainst}{m.decidedIn ? ` ${m.decidedIn}` : ""}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.regFor === null ? "–" : `${m.regFor}:${m.regAgainst}`}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.p1For === null ? "–" : `${m.p1For}:${m.p1Against}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

type View = "overview" | "live" | "matchups" | "combined" | "statistics" | "players" | "slips";

const NAV = [
  { id: "overview" as const, label: "Dashboard", icon: LayoutDashboard },
  { id: "live" as const, label: "Live", icon: Radio },
  { id: "matchups" as const, label: "Begegnungen", icon: Swords },
  { id: "players" as const, label: "Spieler", icon: Users },
  { id: "statistics" as const, label: "Teams", icon: BarChart3 },
  { id: "combined" as const, label: "Kombis", icon: Layers3 },
  { id: "slips" as const, label: "Scheine", icon: Trophy },
];

const TITLES: Partial<Record<View, { title: string; text: string }>> = {
  live: { title: "Live", text: "Laufende Spiele und Ergebnisse von heute." },
  matchups: { title: "Begegnungen", text: "Alle Spiele der nächsten Tage mit Formanalyse und allen Wettmärkten." },
  players: { title: "Spieler", text: "Die Top-Spieler der Teams – antippen für das Spielerprofil." },
  statistics: { title: "Teams", text: "Alle Teams mit Bilanz und Form – antippen für die Team-Statistiken." },
  combined: { title: "Kombis", text: "Tipp-Kandidaten aus allen Märkten – mit + direkt in den Schein." },
  slips: { title: "Scheine", text: "Dein aktueller Schein, gespeicherte Scheine und Bilanz." },
};

const box = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14 } as const;
const eyebrow = { fontSize: 11, fontWeight: 800, letterSpacing: 1.5, color: C.gold, textTransform: "uppercase" as const };
const chipStyle = (on: boolean) => ({ minHeight: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer" });
const avgOf = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const pctOfList = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 100) : null);

function teamsOf(data: NhlSnapshot): TeamForm[] {
  const map = new Map<string, TeamForm>();
  for (const m of data.games) for (const f of [m.home, m.away]) if (!map.has(f.team.id)) map.set(f.team.id, f);
  const winPct = (f: TeamForm) => { const [w, l, o] = String(f.record ?? "").split("-").map(Number); const g = (w || 0) + (l || 0) + (o || 0); return g ? (w || 0) / g : 0; };
  return Array.from(map.values()).sort((a, b) => winPct(b) - winPct(a));
}

function GamesList({ data }: { data: NhlSnapshot }) {
  const byDay = new Map<string, UpcomingMatch[]>();
  for (const m of data.games) byDay.set(dayLabel(m.date), [...(byDay.get(dayLabel(m.date)) ?? []), m]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {data.games.length === 0 && <p style={{ color: C.muted }}>Keine anstehenden Spiele.</p>}
      {Array.from(byDay.entries()).map(([day, list]) => (
        <section key={day} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 style={{ margin: "6px 0 0", fontSize: 13, color: C.muted, letterSpacing: 1, textTransform: "uppercase" }}>{day}</h2>
          {list.map((m) => <MatchCard key={m.eventId} match={m} />)}
        </section>
      ))}
    </div>
  );
}

function TipsList({ data }: { data: NhlSnapshot }) {
  const [threshold, setThreshold] = useState(80);
  const list = useMemo(() => data.games.flatMap(candidatesFor).filter((c) => c.p >= threshold && c.rate.games >= 6).sort((a, b) => b.p - a.p || b.rate.games - a.rate.games).slice(0, 100), [data, threshold]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 13, color: C.muted }}>Mindestens</span>
        {[70, 80, 90].map((t) => <button type="button" key={t} style={chipStyle(threshold === t)} onClick={() => setThreshold(t)}>{t} %</button>)}
      </div>
      {list.length === 0 && <p style={{ color: C.muted }}>Keine Kandidaten über {threshold} %.</p>}
      {list.map((c, i) => (
        <div key={`${c.leg.id}-${i}`} style={{ ...box, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: C.muted }}>{shortDate(c.match.date)} {timeLabel(c.match.date)}</div>
            <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.away.team.name} @ {c.match.home.team.name}</div>
            <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{c.label}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 20, fontWeight: 900, color: rateColor(c.p) }}>{c.p} %</div>
            <div style={{ fontSize: 11, color: C.muted }}>{c.rate.hits}/{c.rate.games}{c.odds ? ` · ${fmtOdds(c.odds)}` : ""}</div>
          </div>
          <AddToSlip leg={c.leg} />
        </div>
      ))}
    </div>
  );
}

const backBtn = { alignSelf: "flex-start" as const, minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" };
const tile = (label: string, value: string, gold = false) => (
  <div key={label} style={{ background: C.soft, borderRadius: 12, padding: "10px 12px", border: `1px solid ${C.border}` }}>
    <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
    <div style={{ fontSize: 24, fontWeight: 900, color: gold ? C.gold : C.text }}>{value}</div>
  </div>
);
const nextGameOf = (data: NhlSnapshot, teamId: string) => data.games.find((m) => m.home.team.id === teamId || m.away.team.id === teamId);
const leagueGaOf = (data: NhlSnapshot) => {
  const all = Object.values(data.teamGames ?? {}).flat().map((g) => g.goalsAgainst);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 3;
};

/* ---------- Teams ---------- */
function TeamProfile({ data, teamId, onBack }: { data: NhlSnapshot; teamId: string; onBack: () => void }) {
  const standing = (data.standings ?? []).find((s) => s.team.id === teamId);
  const team = standing?.team ?? teamsOf(data).find((t) => t.team.id === teamId)?.team;
  const games: NhlTeamGame[] = data.teamGames?.[teamId] ?? [];
  const next = nextGameOf(data, teamId);
  if (!team) return <p style={{ color: C.muted }}>Keine Daten.</p>;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const homeG = games.filter((g) => g.home), awayG = games.filter((g) => !g.home);
  const logoOf = (name: string) => teamsOf(data).find((t) => t.team.name === name)?.team.logo ?? (data.standings ?? []).find((s) => s.team.name === name)?.team.logo;
  const toPoints = (f: (g: NhlTeamGame) => number | null) => games.flatMap((g) => { const v = f(g); return v === null ? [] : [{ id: g.eventId, date: g.date, value: v, home: g.home, logo: logoOf(g.opponent) }]; });
  const metrics: ChartMetric[] = [
    { key: "for", label: "Erzielt", unit: "Tore", points: toPoints((g) => g.goalsFor) },
    { key: "against", label: "Zugelassen", unit: "Tore", points: toPoints((g) => g.goalsAgainst) },
    { key: "total", label: "Gesamt", unit: "Tore", points: toPoints((g) => g.goalsFor + g.goalsAgainst) },
    { key: "p1", label: "1. Drittel", unit: "Tore", points: toPoints((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For + g.p1Against)) },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={backBtn}>← Alle Teams</button>
      <section style={{ ...box, display: "flex", alignItems: "center", gap: 14 }}>
        <Logo src={team.logo} name={team.name} size={64} />
        <div>
          <div style={eyebrow}>Teamprofil</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 26 }}>{team.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "team", sport: "nhl", id: teamId, name: team.name, image: team.logo }} /></div>
          {standing && <div style={{ fontSize: 13, color: C.muted }}>Platz {standing.rank} · {standing.wins}-{standing.losses}-{standing.otLosses} · {standing.points} Punkte</div>}
        </div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {tile("Tore erzielt / Spiel", fmtNum(avg(games.map((g) => g.goalsFor))), true)}
        {tile("Tore zugelassen / Spiel", fmtNum(avg(games.map((g) => g.goalsAgainst))))}
        {tile("Heim-Tore / Spiel", fmtNum(avg(homeG.map((g) => g.goalsFor))))}
        {tile("Auswärts-Tore / Spiel", fmtNum(avg(awayG.map((g) => g.goalsFor))))}
      </div>
      <ThresholdChart
        favLine={(m, dir, line) => ["for", "against", "total"].includes(m.key) ? { kind: "line", target: "team", sport: "nhl", id: teamId, name: team.name, image: team.logo, stat: m.key, statLabel: m.label, unit: `Tore ${m.key === "for" ? "erzielt" : m.key === "against" ? "kassiert" : "gesamt"}`, line, dir } : null}
        eyebrow="TORE-VERLAUF"
        title={(m) => `${m.label} · letzte Spiele`}
        metrics={metrics}
        leg={next ? (m, dir, line, rate) => ({
          id: `Eishockey:${next.eventId}:team:${teamId}:${m.key}:${dir}:${line}`,
          sport: "Eishockey", eventId: next.eventId, date: next.date,
          matchLabel: `${next.away.team.name} @ ${next.home.team.name}`,
          label: `${m.key === "total" || m.key === "p1" ? "" : `${team.name} `}${m.label === "Gesamt" ? "Tore gesamt" : m.label === "1. Drittel" ? "Tore 1. Drittel" : `Tore ${m.label.toLowerCase()}`}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")}`,
          rate, spec: teamLineSpec(m.key, next.home.team.id === teamId, dir, line),
        }) : undefined}
      />
      {next && (<section style={{ display: "flex", flexDirection: "column", gap: 6 }}><div style={eyebrow}>Nächstes Spiel</div><MatchCard match={next} /></section>)}
      <section style={{ ...box, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Alle Spiele ({games.length})</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <tbody>
            {games.map((g) => (
              <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 8, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: "8px 4px" }}>{g.home ? "vs" : "@"} {g.opponent}</td>
                <td style={{ padding: "8px 4px", textAlign: "right", fontWeight: 800, color: g.goalsFor > g.goalsAgainst ? C.win : C.loss, whiteSpace: "nowrap" }}>{g.goalsFor}:{g.goalsAgainst}{g.decidedIn ? ` ${g.decidedIn}` : ""}</td>
                <td style={{ padding: 8, textAlign: "right", color: C.muted, whiteSpace: "nowrap" }}>1.D {g.p1For === null ? "–" : `${g.p1For}:${g.p1Against}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function TeamsList({ data, teamId, setTeamId, onBack }: { data: NhlSnapshot; teamId: string | null; setTeamId: (id: string | null) => void; onBack: () => void }) {
  if (teamId) return <TeamProfile data={data} teamId={teamId} onBack={onBack} />;
  const rows = data.standings?.length ? data.standings : [];
  return (
    <section style={{ ...box, padding: 0, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: C.muted, fontSize: 11, textAlign: "right" }}>
            <th style={{ padding: "10px 8px", textAlign: "left", fontWeight: 600 }}>#</th>
            <th style={{ padding: "10px 4px", textAlign: "left", fontWeight: 600 }}>Team</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>S-N-OT</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>Tore</th>
            <th style={{ padding: "10px 8px", fontWeight: 600 }}>Pkt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.team.id} onClick={() => setTeamId(r.team.id)} style={{ borderTop: `1px solid ${C.border}`, textAlign: "right", cursor: "pointer" }}>
              <td style={{ padding: "10px 8px", textAlign: "left", color: C.muted, fontWeight: 800 }}>{r.rank}</td>
              <td style={{ padding: "6px 4px", textAlign: "left" }}>
                <button type="button" onClick={(e) => { e.stopPropagation(); setTeamId(r.team.id); }} style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: 0, color: C.text, padding: 0, cursor: "pointer", minHeight: 36, textAlign: "left" }}>
                  <Logo src={r.team.logo} name={r.team.name} size={24} /><b>{r.team.name}</b>
                </button>
              </td>
              <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{r.wins}-{r.losses}-{r.otLosses}</td>
              <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{r.goalsFor}:{r.goalsAgainst}</td>
              <td style={{ padding: "6px 8px", fontWeight: 900, color: C.gold }}>{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/* ---------- Spieler ---------- */
/**
 * Spieler-Prognose nach Saison-Test (6.591 Spieler-Spiele): Saisonschnitt statt letzte 10 Spiele
 * (die Form machte es schlechter), zum Ligaschnitt gezogen (Tore 15, Punkte 10, Schüsse 5 Spiele),
 * Gegentor-Stärke des Gegners voll bei Toren, halb bei Punkten/Assists.
 */
function playerProjection(data: NhlSnapshot, p: NhlPlayer) {
  const next = nextGameOf(data, p.teamId);
  if (!next) return null;
  const opp = next.home.team.id === p.teamId ? next.away : next.home;
  const lg = leagueGaOf(data);
  const oppGa = opp.avgGoalsAgainst === null ? lg : (opp.avgGoalsAgainst * opp.games.length + 10 * lg) / (opp.games.length + 10);
  const factor = oppGa / lg;
  const regulars = (data.players ?? []).filter((x) => x.gamesPlayed >= 10);
  const mean = (f: (x: NhlPlayer) => number) => (regulars.length ? regulars.reduce((a, x) => a + f(x) / x.gamesPlayed, 0) / regulars.length : 0);
  const shrunk = (total: number, k: number, m: number) => (total + k * m) / (p.gamesPlayed + k);
  const goals = shrunk(p.goals, 15, mean((x) => x.goals)) * factor;
  const points = shrunk(p.points, 10, mean((x) => x.points)) * (1 + (factor - 1) * 0.5);
  const shotList = p.games.slice(0, 20).map((g) => g.shots).filter((x): x is number => x !== null);
  const leagueShots = (() => { const v = regulars.flatMap((x) => x.games.map((g) => g.shots).filter((y): y is number => y !== null)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 1.5; })();
  const shots = (shotList.reduce((a, b) => a + b, 0) + 5 * leagueShots) / (shotList.length + 5);
  return { next, opp, goals, assists: Math.max(0, points - goals), points, shots };
}

/** Poisson: Chance auf mehr als `line` (Über) bzw. weniger (Unter) */
function poissonLine(lambda: number, line: number, dir: "OVER" | "UNDER") {
  let cdf = 0, term = Math.exp(-lambda);
  for (let k = 0; k <= Math.floor(line); k++) { cdf += term; term *= lambda / (k + 1); }
  return dir === "OVER" ? 1 - cdf : cdf;
}

function PlayerProfile({ data, player, onBack, onOpenTeam }: { data: NhlSnapshot; player: NhlPlayer; onBack: () => void; onOpenTeam: (id: string) => void }) {
  const proj = playerProjection(data, player);
  const team = (data.standings ?? []).find((s) => s.team.id === player.teamId)?.team;
  const toPoints = (f: (g: NhlPlayer["games"][number]) => number | null) => player.games.flatMap((g) => { const v = f(g); return v === null ? [] : [{ id: g.eventId, date: g.date, value: v, home: g.home, logo: g.opponentLogo, without: g.without }]; });
  const metrics: ChartMetric[] = [
    { key: "points", label: "Punkte", unit: "Punkte", points: toPoints((g) => g.points) },
    { key: "goals", label: "Tore", unit: "Tore", points: toPoints((g) => g.goals) },
    { key: "assists", label: "Assists", unit: "Assists", points: toPoints((g) => g.assists) },
    { key: "shots", label: "Schüsse", unit: "Schüsse", points: toPoints((g) => g.shots) },
  ];
  const per = (n: number) => fmtNum(player.gamesPlayed ? n / player.gamesPlayed : null);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={backBtn}>← Alle Spieler</button>
      <section style={{ ...box, display: "flex", alignItems: "center", gap: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={player.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${player.id}.png`} alt="" width={96} height={96}
          style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `3px solid ${C.gold}` }}
          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
        <div style={{ minWidth: 0 }}>
          <div style={eyebrow}>Spielerprofil · {player.position}</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 26 }}>{player.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "player", sport: "nhl", id: player.id, name: player.name, teamId: player.teamId, team: player.teamAbbreviation, image: player.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${player.id}.png` }} /></div>
          <button type="button" onClick={() => onOpenTeam(player.teamId)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: 0, color: C.gold, padding: 0, fontWeight: 700, cursor: "pointer" }}>
            <Logo src={team?.logo} name={player.teamAbbreviation} size={20} />{team?.name ?? player.teamAbbreviation} ›
          </button>
        </div>
      </section>
      <AthleteBioCard sport="nhl" id={player.id} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {tile("Spiele", `${player.gamesPlayed}`)}
        {tile("Punkte / Spiel", per(player.points), true)}
        {tile("Tore / Spiel", per(player.goals))}
        {tile("Assists / Spiel", per(player.assists))}
        {tile("Schüsse / Spiel", per(player.shots))}
        {tile("Saison T-A-P", `${player.goals}-${player.assists}-${player.points}`)}
      </div>
      {proj && (
        <section style={{ ...box, border: `1px solid ${C.gold}` }}>
          <div style={eyebrow}>Prognose nächstes Spiel</div>
          <div style={{ fontSize: 13, color: C.muted, margin: "4px 0 10px" }}>{proj.next.home.team.id === player.teamId ? "vs" : "@"} {proj.opp.team.name} · {dayLabel(proj.next.date)} {timeLabel(proj.next.date)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
            {[["Punkte", proj.points], ["Tore", proj.goals], ["Assists", proj.assists], ["Schüsse", proj.shots]].map(([l, v]) => (
              <div key={l as string} style={{ background: C.soft, borderRadius: 10, padding: "8px 6px", textAlign: "center" }}>
                <div style={{ fontSize: 11, color: C.muted }}>{l}</div>
                <div style={{ fontSize: 20, fontWeight: 900, color: C.gold }}>{fmtNum(v as number)}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 11, color: C.muted }}>Saisonschnitt, zum Ligaschnitt gezogen, angepasst an die Gegentore des Gegners (im Saison-Test genauer als die letzten 10 Spiele).</p>
        </section>
      )}
      <ThresholdChart
        favLine={(m, dir, line) => PLAYER_STATS.nhl[m.key] ? { kind: "line", target: "player", sport: "nhl", id: player.id, name: player.name, teamId: player.teamId, team: player.teamAbbreviation, image: player.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${player.id}.png`, stat: m.key, statLabel: m.label, unit: m.unit, line, dir } : null}
        eyebrow="LEISTUNGSVERLAUF"
        title={(m) => `${m.label} der letzten Spiele`}
        metrics={metrics}
        modelChance={proj ? (m, line, dir) => {
          const lambda = ({ points: proj.points, goals: proj.goals, assists: proj.assists, shots: proj.shots } as Record<string, number>)[m.key];
          return lambda === undefined ? undefined : poissonLine(lambda, line, dir);
        } : undefined}
        leg={proj ? (m, dir, line, rate) => ({
          id: `Eishockey:${proj.next.eventId}:player:${player.id}:${m.key}:${dir}:${line}`,
          sport: "Eishockey", eventId: proj.next.eventId, date: proj.next.date,
          matchLabel: `${proj.next.away.team.name} @ ${proj.next.home.team.name}`,
          label: `${player.name}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}`,
          rate, spec: playerLineSpec("nhl", player.id, m.key, dir, line), playerId: player.id, image: `https://a.espncdn.com/i/headshots/nhl/players/full/${player.id}.png`, market: player.name, pick: `${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}`,
        }) : undefined}
      />
      <section style={{ ...box, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Spielprotokoll</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr style={{ color: C.muted, fontSize: 10 }}>
            <th style={{ textAlign: "left", padding: "6px 8px" }}>Datum</th><th style={{ textAlign: "left", padding: "6px 4px" }}>Gegner</th>
            <th style={{ padding: "6px 4px" }}>T</th><th style={{ padding: "6px 4px" }}>A</th><th style={{ padding: "6px 4px" }}>P</th><th style={{ padding: "6px 4px" }}>S</th><th style={{ padding: "6px 8px" }}>Zeit</th>
          </tr></thead>
          <tbody>
            {player.games.map((g) => (
              <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}`, textAlign: "center" }}>
                <td style={{ padding: 8, color: C.muted, textAlign: "left", whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: "8px 4px", textAlign: "left" }}>{g.home ? "vs" : "@"} {g.opponentAbbreviation}</td>
                <td style={{ padding: 4 }}>{g.goals}</td><td style={{ padding: 4 }}>{g.assists}</td>
                <td style={{ padding: 4, fontWeight: 800, color: C.gold }}>{g.points}</td><td style={{ padding: 4 }}>{g.shots ?? "–"}</td>
                <td style={{ padding: 8, color: C.muted }}>{g.toi || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function PlayersList({ data, onOpenTeam, focus }: { data: NhlSnapshot; onOpenTeam: (id: string) => void; focus?: { id: string; n: number } | null }) {
  const players = data.players ?? [];
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("alle");
  const [limit, setLimit] = useState(40);
  const [playerId, setPlayerId] = useState<string | null>(null);
  useEffect(() => { if (focus) setPlayerId(focus.id); }, [focus]);
  const backToPlayers = useBackNavigation("nhl-player", playerId, setPlayerId, null);
  const selected = players.find((p) => p.id === playerId);
  if (selected) return <PlayerProfile data={data} player={selected} onBack={backToPlayers} onOpenTeam={onOpenTeam} />;
  const teams = (data.standings ?? []).map((s) => s.team).sort((a, b) => a.name.localeCompare(b.name));
  const logoOf = (id: string) => teams.find((t) => t.id === id)?.logo;
  const q = search.trim().toLowerCase();
  const list = players.filter((p) => (team === "alle" || p.teamId === team) && (!q || p.name.toLowerCase().includes(q)));
  const per = (p: NhlPlayer, n: number) => (p.gamesPlayed ? (n / p.gamesPlayed).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={{ ...box, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: C.muted }}>Spieler suchen und Profil öffnen.</span>
          <span style={{ background: "#3a1414", color: C.gold, borderRadius: 999, padding: "4px 12px", fontWeight: 800 }}>{players.length} Spieler</span>
        </div>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Spieler suchen …" aria-label="Spieler suchen"
          style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 16, padding: "0 14px" }} />
        <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team"
          style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 16, padding: "0 10px" }}>
          <option value="alle">Alle Teams</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </section>
      {list.slice(0, limit).map((p) => (
        <button type="button" key={p.id} onClick={() => { setPlayerId(p.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}
          style={{ ...box, borderLeft: `4px solid ${C.gold}`, textAlign: "left", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${p.id}.png`} alt="" width={72} height={72} loading="lazy"
              style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `3px solid ${C.gold}` }}
              onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 22, fontWeight: 900, textTransform: "uppercase" }}>{p.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.muted }}><Logo src={logoOf(p.teamId)} name={p.teamAbbreviation} size={20} />{p.teamAbbreviation} · {p.position}</div>
            </div>
            <span style={{ color: C.gold, fontSize: 22 }}>›</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", textAlign: "center", borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
            <div><div style={{ fontSize: 12, color: C.muted }}>TORE</div><div style={{ fontSize: 24, fontWeight: 900, color: C.gold }}>{p.goals}</div><div style={{ fontSize: 10, color: C.muted }}>{per(p, p.goals)} / Sp.</div></div>
            <div><div style={{ fontSize: 12, color: C.muted }}>ASSISTS</div><div style={{ fontSize: 24, fontWeight: 900 }}>{p.assists}</div><div style={{ fontSize: 10, color: C.muted }}>{per(p, p.assists)} / Sp.</div></div>
            <div><div style={{ fontSize: 12, color: C.muted }}>PUNKTE</div><div style={{ fontSize: 24, fontWeight: 900 }}>{p.points}</div><div style={{ fontSize: 10, color: C.muted }}>{per(p, p.points)} / Sp.</div></div>
          </div>
          <span style={{ color: C.muted, fontWeight: 700 }}>Spielerprofil öffnen ›</span>
        </button>
      ))}
      {list.length > limit && <button type="button" onClick={() => setLimit(limit + 40)} style={{ ...chipStyle(false), minHeight: 48 }}>Mehr Spieler anzeigen ({list.length - limit})</button>}
      {list.length === 0 && <p style={{ color: C.muted }}>Kein Spieler gefunden.</p>}
    </div>
  );
}

export default function HockeyDashboard() {
  const [data, setData] = useState<NhlSnapshot | null>(null);
  // Prognosen sofort bereitstellen (Märkte rechnen ihre Chancen daraus)
  if (data) setNhlProjections(data.projections);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("overview");
  const [teamId, setTeamId] = useState<string | null>(null);
  const deep = useDeepLink();
  const [playerFocus, setPlayerFocus] = useState<{ id: string; n: number } | null>(null);
  const openPlayer = (id: string) => { setPlayerFocus({ id, n: Date.now() }); setView("players"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  useEffect(() => {
    if (deep?.team) { setTeamId(deep.team); setView("statistics"); }
    else if (deep?.player) openPlayer(deep.player);
  }, [deep]); // eslint-disable-line react-hooks/exhaustive-deps
  useBackNavigation("nhl-view", view, setView, "overview");
  const backToTeams = useBackNavigation("nhl-team", teamId, setTeamId, null);
  const [live, setLive] = useState<Record<string, LiveGame>>({});
  const slip = useSportSlip("eishockey");

  useEffect(() => {
    fetch("/api/nhl", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Daten konnten nicht geladen werden.");
        // Spiele, die schon länger als 3 Std. laufen, sind vorbei – nicht mehr als „anstehend“ zeigen
        const snap = json as NhlSnapshot;
        setData({ ...snap, games: snap.games.filter((m) => new Date(m.date).getTime() > Date.now() - 3 * 3600000) });
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
    fetch("/api/sport-live?sport=nhl", { cache: "no-store" }).then((r) => r.json()).then((json) => setLive(toLiveMap(json.events ?? []))).catch(() => undefined);
  }, []);

  const go = (v: View) => { setView(v); if (v === "statistics" && v !== view) setTeamId(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openTeam = (id: string) => { setTeamId(id); setView("statistics"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const soon = useMemo(() => (data?.games ?? []).filter((m) => new Date(m.date).getTime() < Date.now() + 24 * 3600000), [data]);
  const logos = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of data?.games ?? []) for (const t of [m.home.team, m.away.team]) if (t.abbreviation && t.logo) map[t.abbreviation.toUpperCase()] = t.logo;
    return map;
  }, [data]);
  const games = useMemo(() => (data?.games ?? []).map((m) => ({
    id: m.eventId, date: m.date, status: "scheduled",
    homeTeam: { id: m.home.team.id, name: m.home.team.name, abbreviation: m.home.team.abbreviation },
    awayTeam: { id: m.away.team.id, name: m.away.team.name, abbreviation: m.away.team.abbreviation },
  })) as unknown as NbaGame[], [data]);
  const heroes = useMemo(() => {
    const ids = new Set(soon.flatMap((m) => [m.home.team.id, m.away.team.id]));
    const leaders = (data?.leaders ?? []).filter((l) => ids.has(l.teamId));
    const first = leaders[0]?.category;
    const seen = new Set<string>();
    return leaders.filter((l) => l.category === first).sort((a, b) => b.numeric - a.numeric)
      .filter((l) => (seen.has(l.playerId) ? false : (seen.add(l.playerId), true))).slice(0, 6)
      .map((l) => ({ id: l.playerId, name: l.name, team: l.teamAbbreviation }));
  }, [data, soon]);
  const scorers = useMemo(() => (data ? nhlScorers(data) : {}), [data]);
  const teamLogos = useMemo(() => {
    const map = new Map<string, { name: string; abbr?: string; logo?: string; sport?: string }>();
    for (const m of data?.games ?? []) for (const t of [m.home.team, m.away.team]) map.set(t.name, { sport: "Eishockey", name: t.name, abbr: t.abbreviation, logo: t.logo || `https://a.espncdn.com/i/teamlogos/nhl/500/${t.abbreviation.toLowerCase()}.png` });
    return rememberTeamLogos([...map.values()]);
  }, [data]);
  const matchupGames = useMemo((): MatchupGame[] => {
    if (!data) return [];
    const teamOf = (f: UpcomingMatch["home"]): MatchupTeam => ({
      id: f.team.id, name: f.team.name, abbr: f.team.abbreviation, logo: f.team.logo, record: f.record,
      form: f.games.map((g) => ({ eventId: g.eventId, date: g.date, opponent: g.opponent, home: g.home, for: g.goalsFor, against: g.goalsAgainst })),
    });
    return data.games.map((m) => {
      const p = data.projections?.find((x) => x.eventId === m.eventId);
      return {
        eventId: m.eventId, date: m.date, home: teamOf(m.home), away: teamOf(m.away),
        projection: p ? { home: p.homeGoals, away: p.awayGoals, homeWin: p.homeWin, awayWin: p.awayWin } : undefined,
        odds: m.odds ? { provider: m.odds.provider, home: m.odds.home, away: m.odds.away, line: m.odds.overUnder, over: m.odds.over, under: m.odds.under } : undefined,
        tips: candidatesFor(m).map((c) => ({ leg: c.leg, p: c.p, games: c.rate.games, hits: c.rate.hits, model: c.model })),
        meta: metaOf(m), groups: groupsFor(m),
        extra: <ScorerPicks eventId={m.eventId} title="Torschützen-Prognose" />,
      };
    });
  }, [data]);
  const slipsForOverview = slip.saved.map((x) => ({ createdAt: x.createdAt, stake: x.stake, status: x.status, picks: x.legs.map((l) => ({ odds: l.odds })) }));

  return (
    <SportNavContext.Provider value={{ openPlayer, openTeam }}>
    <ScorerContext.Provider value={scorers}>
    <ProjectionContext.Provider value={Object.fromEntries((data?.projections ?? []).map((p) => [p.eventId, p]))}>
    <SlipScopeProvider scope="eishockey">
    <SportShell sport="eishockey" sportName="Eishockey" nav={NAV} active={view} onChange={go} titles={TITLES}
      dayInfo={data ? `${soon.length} Spiele in 24 Std.` : "Lädt …"}>
      {error && <p style={{ color: C.loss }}>{error}</p>}
      {!data && !error && <p style={{ color: C.muted }}>Lade Daten …</p>}
      {data && (
        <>
          {view === "overview" && (
            <Overview games={games} live={live} slips={slipsForOverview} kombiCount={slip.legs.length}
              teamCount={data.standings?.length ?? teamsOf(data).length} recent={[]} spotlight={heroes}
              onNavigate={(t) => go(t as View)} onOpenRecent={(item) => { if (item.kind === "player") openPlayer(String(item.id)); }}
              config={{
                title: "EISHOCKEY",
                tagline: "NHL · DIE NACHT AUF DEM EIS",
                heroesTitle: "DIE STARS DER NACHT",
                logoOf: (abbr) => (abbr ? logos[abbr.toUpperCase()] ?? "" : ""),
                headshotOf: (id) => `https://a.espncdn.com/i/headshots/nhl/players/full/${id}.png`,
                nextLabel: (date) => {
                  const d = date ? new Date(date) : null;
                  const today = new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
                  return d && d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) === today ? "Heute" : "Nächstes";
                },
              }}
            />
          )}
          {view === "live" && <SportLive sport="nhl" onEvents={(events) => setLive(toLiveMap(events))} />}
          {view === "matchups" && (
            <>
              <SportSlateTools options={{ sport: "nhl", title: "NHL-SPIELTAG", heading: "NHL-Spieltag", hashtags: "#nhl #eishockey #hockey #sportwetten", filePrefix: "nhl-spieltag" }}
                games={data.games.flatMap((m): SlateGame[] => { const p = data.projections?.find((x) => x.eventId === m.eventId); return p ? [{ id: m.eventId, date: m.date, home: { abbreviation: m.home.team.abbreviation, name: m.home.team.name }, away: { abbreviation: m.away.team.abbreviation, name: m.away.team.name }, homeWin: p.homeWin, awayWin: p.awayWin, homeScore: p.homeGoals, awayScore: p.awayGoals }] : []; })}
                candidates={data.games.flatMap((m) => candidatesFor(m).map((c): TipCandidate => ({ leg: c.leg, p: c.p, games: c.rate.games, date: m.date })))} />
              <SportMatchups games={matchupGames} sport="nhl" favSport="nhl" unit="Tore" onOpenTeam={openTeam} />
            </>
          )}
          {view === "combined" && (
            <SportKombi onSaved={() => go("slips")} onOpenPlayer={openPlayer} teams={teamLogos} />
          )}
          {view === "statistics" && <TeamsList data={data} teamId={teamId} setTeamId={setTeamId} onBack={backToTeams} />}
          {view === "players" && <PlayersList data={data} onOpenTeam={openTeam} focus={playerFocus} />}
          {view === "slips" && <SportSlips onRestored={() => go("combined")} teams={teamLogos} />}
          <div style={{ height: 80 }} />
        </>
      )}
      {view !== "slips" && view !== "combined" && <SportSlip onOpen={() => go("combined")} />}
    </SportShell>
    </SlipScopeProvider>
    </ProjectionContext.Provider>
    </ScorerContext.Provider>
    </SportNavContext.Provider>
  );
}

function toLiveMap(events: LiveEvent[]): Record<string, LiveGame> {
  const map: Record<string, LiveGame> = {};
  for (const e of events) {
    map[e.id] = {
      id: e.id, state: e.state, detail: e.detail, startTime: e.date,
      teams: [
        { abbreviation: e.home.abbreviation, name: e.home.name, logo: e.home.logo, score: e.home.score, homeAway: "home" },
        { abbreviation: e.away.abbreviation, name: e.away.name, logo: e.away.logo, score: e.away.score, homeAway: "away" },
      ],
    };
  }
  return map;
}
