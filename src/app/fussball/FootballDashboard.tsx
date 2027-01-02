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
import { footballScenarios, needsHalves, specChance, type Scenario } from "@/lib/sport/scoreModel";
import type { FootballPlayer, FootballSnapshot, LeagueData, Rate, Scorer, Standing, TeamForm, TeamMatch, TeamSeason, UpcomingMatch } from "@/lib/football/types";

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

const metaOf = (m: UpcomingMatch): MatchMeta => ({ sport: "Fußball", eventId: m.eventId, date: m.date, matchLabel: `${m.home.team.name} – ${m.away.team.name}`, league: m.league.slug });

const short = (name: string) => (name.length > 16 ? name.split(" ").filter((w) => w.length > 2)[0] ?? name : name);

const modelCache = new Map<string, { base: Scenario[]; halves?: Scenario[] }>();
/** Markt-Chancen aus dem Tor-Modell (Saison-Test: genauer als Trefferquoten); Ecken/Karten bleiben Trefferquote */
function withModel(m: UpcomingMatch, groups: BoardGroup[]): BoardGroup[] {
  const md = m.model;
  if (!md?.lh || !md.la) return groups;
  const key = `${m.eventId}|${md.lh}|${md.la}|${md.h1}`;
  let sc = modelCache.get(key);
  if (!sc) { sc = { base: footballScenarios(md.lh, md.la, md.h1) }; modelCache.set(key, sc); }
  const cache = sc;
  return groups.map((g) => ({ ...g, options: g.options.map((o) => {
    if (!o.spec) return o;
    const half = needsHalves(o.spec);
    if (half && !cache.halves) cache.halves = footballScenarios(md.lh, md.la, md.h1, true);
    const model = specChance(o.spec, half ? cache.halves! : cache.base);
    return model === undefined ? o : { ...o, model };
  }).map((o) => (o.model === undefined && o.rate?.games
    // Ecken/Karten (nicht im Tor-Modell): Trefferquote vorsichtig zur Mitte ziehen – 10/10 heißt nicht 100 %
    ? { ...o, model: (o.rate.hits + 2) / (o.rate.games + 4) } : o)) }));
}

function groupsFor(m: UpcomingMatch): BoardGroup[] {
  return withModel(m, rawGroupsFor(m));
}

function rawGroupsFor(m: UpcomingMatch): BoardGroup[] {
  const H = m.home.matches;
  const A = m.away.matches;
  const both = [...H, ...A];
  const hn = short(m.home.team.name);
  const an = short(m.away.team.name);
  const o = m.odds;
  type G = (typeof both)[number];
  const res = (g: G) => (g.goalsFor > g.goalsAgainst ? "W" : g.goalsFor === g.goalsAgainst ? "D" : "L");
  const ht = (g: G) => (g.htFor === null || g.htAgainst === null ? null : g.htFor + g.htAgainst);
  const f2 = (g: G) => (g.htFor === null ? null : g.goalsFor - g.htFor);
  const a2 = (g: G) => (g.htAgainst === null ? null : g.goalsAgainst - g.htAgainst);
  const sh = (g: G) => { const h = ht(g); return h === null ? null : g.goalsFor + g.goalsAgainst - h; };
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  const handicap = (team: string, games: G[], side: "home" | "away"): BoardGroup => ({
    title: `${team} Handicap`,
    options: [-2.5, -1.5, 1.5, 2.5].map((line) => ({ text: signedLine(line), rate: rateOf(games.map((g) => g.goalsFor - g.goalsAgainst + line > 0)), spec: side === "home" ? over("D", -line) : under("D", line) })),
  });
  const groups: BoardGroup[] = [
    { title: "Ergebnis (1X2)", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => res(g) === "W")), odds: o?.home, spec: homeWins() },
      { text: "X", rate: rateOf(both.map((g) => res(g) === "D")), odds: o?.draw, spec: draw() },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => res(g) === "W")), odds: o?.away, spec: awayWins() },
    ] },
    { title: "Doppelte Chance", columns: 3, options: [
      { text: "1X", rate: rateOf(H.map((g) => res(g) !== "L")), spec: atLeast("D", 0) },
      { text: "X2", rate: rateOf(A.map((g) => res(g) !== "L")), spec: { all: [{ e: "D", op: "<=", v: 0 }] } },
      { text: "12", rate: rateOf(both.map((g) => res(g) !== "D")), spec: negate(draw()) },
    ] },
    ladder("Tore Gesamt", both.map((g) => g.goalsFor + g.goalsAgainst), [1.5, 2.5, 3.5, 4.5, 5.5], { line: o?.overUnder, over: o?.over, under: o?.under }, { maxUnder: 4.5 }, "T"),
    yesNo("Beide Teams treffen", both.map((g) => g.goalsFor > 0 && g.goalsAgainst > 0), all2(atLeast("H", 1), atLeast("A", 1))),
    ladder("Tore 1. Halbzeit", both.map(ht), [0.5, 1.5, 2.5, 3.5], undefined, { maxUnder: 2.5 }, "H1T"),
    ladder("Tore 2. Halbzeit", both.map(sh), [0.5, 1.5, 2.5], undefined, undefined, "S2T"),
    yesNo("Tor in beiden Halbzeiten", both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h >= 1 && s >= 1; }), all2(atLeast("H1T", 1), atLeast("S2T", 1))),
    { title: "Torreichste Halbzeit", columns: 3, options: [
      { text: "1. Halbzeit", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h > s; })), spec: over("H1T-S2T", 0) },
      { text: "Gleich", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h === s; })), spec: equals("H1T-S2T", 0) },
      { text: "2. Halbzeit", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : s > h; })), spec: under("H1T-S2T", 0) },
    ] },
    { title: "Halbzeit-Ergebnis", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst))), spec: homeWins("H1") },
      { text: "X", rate: rateOf(both.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor === g.htAgainst))), spec: draw("H1") },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst))), spec: awayWins("H1") },
    ] },
    { title: "2. Halbzeit Ergebnis", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > a; })), spec: homeWins("S2") },
      { text: "X", rate: rateOf(both.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f === a; })), spec: draw("S2") },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > a; })), spec: awayWins("S2") },
    ] },
    yesNo("Beide Teams treffen in der 1. Halbzeit", both.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > 0 && g.htAgainst > 0)), all2(atLeast("H1H", 1), atLeast("H1A", 1))),
    yesNo("Beide Teams treffen in der 2. Halbzeit", both.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > 0 && a > 0; }), all2(atLeast("S2H", 1), atLeast("S2A", 1))),
    { title: "Erstes Tor", columns: 3, options: [
      { text: hn, rate: rateOf(H.map((g) => (g.firstGoal == null ? null : g.firstGoal === "for"))) },
      { text: "Kein Tor", rate: rateOf(both.map((g) => (g.firstGoal == null ? null : g.firstGoal === "none"))) },
      { text: an, rate: rateOf(A.map((g) => (g.firstGoal == null ? null : g.firstGoal === "for"))) },
    ] },
    ladder(`${m.home.team.name} Tore`, H.map((g) => g.goalsFor), [0.5, 1.5, 2.5, 3.5], undefined, { maxUnder: 2.5 }, "H"),
    ladder(`${m.away.team.name} Tore`, A.map((g) => g.goalsFor), [0.5, 1.5, 2.5, 3.5], undefined, { maxUnder: 2.5 }, "A"),
    ladder(`${m.home.team.name} Tore 1. Halbzeit`, H.map((g) => g.htFor), [0.5, 1.5], undefined, undefined, "H1H"),
    ladder(`${m.away.team.name} Tore 1. Halbzeit`, A.map((g) => g.htFor), [0.5, 1.5], undefined, undefined, "H1A"),
    yesNo(`${m.home.team.name} gewinnt beide Halbzeiten`, H.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null || g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst && f > a; }), all2(over("H1D", 0), over("S2D", 0))),
    yesNo(`${m.away.team.name} gewinnt beide Halbzeiten`, A.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null || g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst && f > a; }), all2(under("H1D", 0), under("S2D", 0))),
    yesNo(`${m.home.team.name} zu Null`, H.map((g) => g.goalsAgainst === 0), equals("A", 0)),
    yesNo(`${m.away.team.name} zu Null`, A.map((g) => g.goalsAgainst === 0), equals("H", 0)),
    handicap(m.home.team.name, H, "home"),
    handicap(m.away.team.name, A, "away"),
    ladder("Ecken Gesamt", both.map((g) => sum(g.cornersFor, g.cornersAgainst)), [7.5, 8.5, 9.5, 10.5, 11.5], undefined, { maxUnder: 10.5 }, "CT"),
    ladder(`${m.home.team.name} Ecken`, H.map((g) => g.cornersFor), [3.5, 4.5, 5.5, 6.5], undefined, { maxUnder: 5.5 }, "CH"),
    ladder(`${m.away.team.name} Ecken`, A.map((g) => g.cornersFor), [3.5, 4.5, 5.5, 6.5], undefined, { maxUnder: 5.5 }, "CA"),
    ladder("Gelbe Karten Gesamt", both.map((g) => sum(g.yellowFor, g.yellowAgainst)), [2.5, 3.5, 4.5, 5.5], undefined, { maxUnder: 4.5 }, "YT"),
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
      {form.matches.slice(0, 5).map((m) => {
        const r = m.goalsFor > m.goalsAgainst ? "S" : m.goalsFor === m.goalsAgainst ? "U" : "N";
        const bg = r === "S" ? "#17402a" : r === "U" ? "#3d3418" : "#47191a";
        const fg = r === "S" ? C.win : r === "U" ? C.draw : C.loss;
        return <span key={m.eventId} title={`${m.opponent} ${m.goalsFor}:${m.goalsAgainst}`} style={{ width: 20, height: 20, borderRadius: 5, background: bg, color: fg, fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>{r}</span>;
      })}
    </span>
  );
}

type FProj = { home: number; away: number; p1: number; px: number; p2: number; over25: number; btts: number };
const ProjectionContext = createContext<Record<string, FProj>>({});
const poisson = (l: number, k: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };

/** Erwartete Tore aus Offensive (eigene Tore) × Abwehr (Gegentore des Gegners), Heimvorteil, Poisson */
function projectMatch(m: UpcomingMatch, leagueAvg: number): FProj | null {
  const h = m.home, a = m.away;
  let lh: number, la: number;
  if (m.model?.lh && m.model.la) { lh = m.model.lh; la = m.model.la; } // getestetes Saison-Modell
  else {
    if (h.avgGoalsFor === null || a.avgGoalsFor === null || h.avgGoalsAgainst === null || a.avgGoalsAgainst === null) return null;
    lh = Math.max(0.2, (h.avgGoalsFor * a.avgGoalsAgainst) / leagueAvg * 1.1);
    la = Math.max(0.2, (a.avgGoalsFor * h.avgGoalsAgainst) / leagueAvg * 0.9);
  }
  let p1 = 0, px = 0, p2 = 0, o25 = 0, btts = 0;
  for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) {
    const p = poisson(lh, x) * poisson(la, y);
    if (x > y) p1 += p; else if (x === y) px += p; else p2 += p;
    if (x + y >= 3) o25 += p;
    if (x > 0 && y > 0) btts += p;
  }
  return { home: lh, away: la, p1: p1 * 100, px: px * 100, p2: p2 * 100, over25: o25 * 100, btts: btts * 100 };
}

function ProjectionLine({ match }: { match: UpcomingMatch }) {
  const p = useContext(ProjectionContext)[match.eventId];
  if (!p) return null;
  const pc = (n: number) => `${Math.round(n)} %`;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
      <span style={{ background: "#2a1410", border: `1px solid ${C.gold}`, color: C.gold, borderRadius: 8, padding: "4px 8px", fontWeight: 800 }}>Prognose {fmtNum(p.home)} : {fmtNum(p.away)}</span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>1 <b>{pc(p.p1)}</b> · X <b>{pc(p.px)}</b> · 2 <b>{pc(p.p2)}</b></span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü 2,5 <b>{pc(p.over25)}</b></span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>BTTS <b>{pc(p.btts)}</b></span>
    </div>
  );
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
        <GameStar fav={{ kind: "game", sport: "soccer", id: match.eventId, name: `${match.home.team.name} – ${match.away.team.name}`, league: match.league.slug, date: match.date }} />
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: "100%", background: "none", border: 0, color: C.text, textAlign: "left", padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted, fontWeight: 700, paddingRight: 44, minHeight: 22, alignItems: "center" }}>
          <span>{match.league.name}</span><span>{timeLabel(match.date)}</span>
        </div>
        {(["home", "away"] as const).map((side) => (
          <div key={side} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Logo src={match[side].team.logo} name={match[side].team.name} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span role="link" tabIndex={0} onClick={(e) => { if (!nav.openTeam) return; e.stopPropagation(); nav.openTeam(match[side].team.id); }} style={{ textDecoration: nav.openTeam ? "underline dotted rgba(232,179,57,.6)" : undefined, textUnderlineOffset: 4 }}>{match[side].team.name}</span></span>
            <FormChips form={match[side]} />
          </div>
        ))}
        {o && (o.home || o.overUnder) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
            {o.home && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>1 <b>{fmtOdds(o.home)}</b></span>}
            {o.draw && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>X <b>{fmtOdds(o.draw)}</b></span>}
            {o.away && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>2 <b>{fmtOdds(o.away)}</b></span>}
            {o.overUnder && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü {fmtNum(o.overUnder)} <b>{fmtOdds(o.over)}</b></span>}
          </div>
        )}
        <ProjectionLine match={match} />
        <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>{open ? "Analyse schließen" : "Analyse öffnen"}</span>
      </button>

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
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>HZ</th>
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>Ecken</th>
                  </tr>
                </thead>
                <tbody>
                  {match[history].matches.map((m) => (
                    <tr key={m.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: 5, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(m.date)}</td>
                      <td style={{ padding: 5 }}>{m.home ? "vs" : "@"} {m.opponent}<div style={{ fontSize: 10, color: C.muted }}>{m.league}</div></td>
                      <td style={{ padding: 5, textAlign: "right", fontWeight: 800, color: m.goalsFor > m.goalsAgainst ? C.win : m.goalsFor === m.goalsAgainst ? C.draw : C.loss }}>{m.goalsFor}:{m.goalsAgainst}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.htFor === null ? "–" : `${m.htFor}:${m.htAgainst}`}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.cornersFor === null ? "–" : `${m.cornersFor}:${m.cornersAgainst}`}</td>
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
  live: { title: "Live", text: "Laufende Spiele und Ergebnisse von heute aus allen Ligen." },
  matchups: { title: "Begegnungen", text: "Alle Spiele der nächsten 7 Tage mit Formanalyse und allen Wettmärkten." },
  players: { title: "Spieler", text: "Spieler je Liga und Team – antippen öffnet das Spielerprofil." },
  statistics: { title: "Teams", text: "Liga wählen: Tabelle, Form und jedes Team mit eigenen Statistiken." },
  combined: { title: "Kombis", text: "Tipp-Kandidaten aus allen Märkten – mit + direkt in den Schein." },
  slips: { title: "Scheine", text: "Dein aktueller Schein, gespeicherte Scheine und Bilanz." },
};

const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14 } as const;
const eyebrow = { fontSize: 11, fontWeight: 800, letterSpacing: 1.5, color: C.gold, textTransform: "uppercase" as const };

function LeagueSelect({ leagues, value, onChange, withAll = false }: { leagues: { slug: string; name: string }[]; value: string; onChange: (v: string) => void; withAll?: boolean }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.muted }}>
      Liga
      <select value={value} onChange={(e) => onChange(e.target.value)}
        style={{ flex: 1, minHeight: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 15, fontWeight: 700, padding: "0 10px" }}>
        {withAll && <option value="alle">Alle Ligen</option>}
        {leagues.map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
      </select>
    </label>
  );
}

function resultOf(m: TeamMatch) {
  return m.goalsFor > m.goalsAgainst ? "S" : m.goalsFor === m.goalsAgainst ? "U" : "N";
}

function FormRow({ matches }: { matches: TeamMatch[] }) {
  return (
    <span style={{ display: "inline-flex", gap: 3 }}>
      {matches.slice(0, 5).map((m) => {
        const r = resultOf(m);
        return <span key={m.eventId} title={`${m.opponent} ${m.goalsFor}:${m.goalsAgainst}`} style={{ width: 18, height: 18, borderRadius: 4, fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center", background: r === "S" ? "#17402a" : r === "U" ? "#3d3418" : "#47191a", color: r === "S" ? C.win : r === "U" ? C.draw : C.loss }}>{r}</span>;
      })}
    </span>
  );
}

/* ---------- Spiele ---------- */
function GamesView({ data }: { data: FootballSnapshot }) {
  const [league, setLeague] = useState("alle");
  const leagues = data.leagues.filter((l) => data.matches.some((m) => m.league.slug === l.slug));
  const matches = data.matches.filter((m) => league === "alle" || m.league.slug === league);
  const byDay = useMemo(() => {
    const groups = new Map<string, UpcomingMatch[]>();
    for (const m of matches) groups.set(dayLabel(m.date), [...(groups.get(dayLabel(m.date)) ?? []), m]);
    return Array.from(groups.entries());
  }, [matches]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <LeagueSelect leagues={leagues} value={league} onChange={setLeague} withAll />
      {matches.length === 0 && <p style={{ color: C.muted }}>Keine Spiele in den nächsten 7 Tagen.</p>}
      {byDay.map(([day, list]) => (
        <section key={day} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 style={{ margin: "6px 0 0", fontSize: 13, color: C.muted, letterSpacing: 1, textTransform: "uppercase" }}>{day}</h2>
          {list.map((m) => <MatchCard key={m.eventId} match={m} />)}
        </section>
      ))}
    </div>
  );
}

/* ---------- Tipp-Kandidaten ---------- */
function TipsView({ data }: { data: FootballSnapshot }) {
  const [league, setLeague] = useState("alle");
  const [threshold, setThreshold] = useState(80);
  const leagues = data.leagues.filter((l) => data.matches.some((m) => m.league.slug === l.slug));
  const list = useMemo(
    () => data.matches.filter((m) => league === "alle" || m.league.slug === league)
      .flatMap(candidatesFor).filter((c) => c.p >= threshold && c.rate.games >= 8)
      .sort((a, b) => b.p - a.p || b.rate.games - a.rate.games).slice(0, 100),
    [data, league, threshold]
  );
  const chip = (on: boolean) => ({ minHeight: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <LeagueSelect leagues={leagues} value={league} onChange={setLeague} withAll />
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 13, color: C.muted }}>Mindestens</span>
        {[70, 80, 90].map((t) => <button type="button" key={t} style={chip(threshold === t)} onClick={() => setThreshold(t)}>{t} %</button>)}
      </div>
      {list.length === 0 && <p style={{ color: C.muted }}>Keine Kandidaten über {threshold} %.</p>}
      {list.map((c, i) => (
        <div key={`${c.leg.id}-${i}`} style={{ ...card, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: C.muted }}>{c.match.league.name} · {shortDate(c.match.date)} {timeLabel(c.match.date)}</div>
            <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.home.team.name} – {c.match.away.team.name}</div>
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

/* ---------- Teams ---------- */
function StandingsTable({ rows, teams, onOpen }: { rows: Standing[]; teams: Record<string, TeamSeason>; onOpen: (id: string) => void }) {
  return (
    <div style={{ ...card, padding: 0, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: C.muted, fontSize: 11, textAlign: "right" }}>
            <th style={{ padding: "10px 6px", textAlign: "left", fontWeight: 600 }}>#</th>
            <th style={{ padding: "10px 6px", textAlign: "left", fontWeight: 600 }}>Team</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>Sp</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>S-U-N</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>Tore</th>
            <th style={{ padding: "10px 4px", fontWeight: 600 }}>Diff</th>
            <th style={{ padding: "10px 8px", fontWeight: 600 }}>Pkt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.team.id} onClick={() => onOpen(r.team.id)} style={{ borderTop: `1px solid ${C.border}`, textAlign: "right", cursor: "pointer" }}>
              <td style={{ padding: "10px 6px", textAlign: "left", color: C.muted, fontWeight: 800 }}>{r.rank}</td>
              <td style={{ padding: "6px", textAlign: "left" }}>
                <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r.team.id); }}
                  style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: 0, color: C.text, padding: 0, cursor: "pointer", textAlign: "left", minHeight: 36 }}>
                  <Logo src={r.team.logo} name={r.team.name} size={22} />
                  <span>
                    <b style={{ display: "block", fontSize: 13 }}>{r.team.name}</b>
                    {teams[r.team.id] && <FormRow matches={teams[r.team.id].matches} />}
                  </span>
                </button>
              </td>
              <td style={{ padding: "6px 4px" }}>{r.played}</td>
              <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{r.won}-{r.drawn}-{r.lost}</td>
              <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{r.goalsFor}:{r.goalsAgainst}</td>
              <td style={{ padding: "6px 4px", color: r.goalDiff > 0 ? C.win : r.goalDiff < 0 ? C.loss : C.text }}>{r.goalDiff > 0 ? "+" : ""}{r.goalDiff}</td>
              <td style={{ padding: "6px 8px", fontWeight: 900, color: C.gold }}>{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function avgOf(xs: (number | null)[]) {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
function pctOfList(xs: (boolean | null)[]) {
  const v = xs.filter((x): x is boolean => x !== null);
  return v.length ? Math.round((v.filter(Boolean).length / v.length) * 100) : null;
}

function teamMetrics(data: FootballSnapshot, matches: TeamMatch[]): ChartMetric[] {
  const logoByName = new Map<string, string | undefined>(Object.values(data.teams ?? {}).map((t) => [t.team.name, t.team.logo]));
  const pts = (f: (m: TeamMatch) => number | null) => matches.flatMap((m) => { const v = f(m); return v === null ? [] : [{ id: m.eventId, date: m.date, value: v, home: m.home, logo: logoByName.get(m.opponent) }]; });
  return [
    { key: "for", label: "Tore erzielt", unit: "Tore", points: pts((m) => m.goalsFor) },
    { key: "against", label: "Tore kassiert", unit: "Tore", points: pts((m) => m.goalsAgainst) },
    { key: "total", label: "Tore gesamt", unit: "Tore", points: pts((m) => m.goalsFor + m.goalsAgainst) },
    { key: "ht", label: "Tore 1. Halbzeit", unit: "Tore", points: pts((m) => (m.htFor === null || m.htAgainst === null ? null : m.htFor + m.htAgainst)) },
    { key: "corners", label: "Ecken gesamt", unit: "Ecken", points: pts((m) => (m.cornersFor === null || m.cornersAgainst === null ? null : m.cornersFor + m.cornersAgainst)) },
  ].filter((x) => x.points.length);
}

function TeamProfile({ data, teamId, onBack, openTeam }: { data: FootballSnapshot; teamId: string; onBack: () => void; openTeam: (id: string) => void }) {
  const season = data.teams?.[teamId];
  const [venue, setVenue] = useState<"alle" | "heim" | "auswaerts">("alle");
  const [range, setRange] = useState<5 | 10 | 0>(10);
  if (!season) return <p style={{ color: C.muted }}>Für dieses Team gibt es keine Daten.</p>;
  const leagueRows = (data.leagueData ?? []).flatMap((l) => l.standings.filter((r) => r.team.id === teamId).map((r) => ({ league: l.league, row: r })));
  const filtered = season.matches.filter((m) => venue === "alle" || (venue === "heim" ? m.home : !m.home));
  const games = range ? filtered.slice(0, range) : filtered;
  const next = data.matches.find((m) => m.home.team.id === teamId || m.away.team.id === teamId);
  const scorers = new Map<string, Scorer & { leagues: string[] }>();
  for (const l of data.leagueData ?? []) {
    for (const s of l.scorers) {
      if (s.teamId !== teamId) continue;
      const e = scorers.get(s.playerId) ?? { ...s, goals: 0, penalties: 0, leagues: [] };
      e.goals += s.goals; e.penalties += s.penalties; e.leagues.push(l.league.name);
      scorers.set(s.playerId, e);
    }
  }
  const topScorers = Array.from(scorers.values()).sort((a, b) => b.goals - a.goals).slice(0, 8);
  const w = games.filter((m) => resultOf(m) === "S").length;
  const d = games.filter((m) => resultOf(m) === "U").length;
  const l = games.length - w - d;
  const ht = (m: TeamMatch) => (m.htFor === null || m.htAgainst === null ? null : m.htFor + m.htAgainst);
  const tiles: [string, string][] = [
    ["Spiele", `${games.length}`],
    ["S-U-N", `${w}-${d}-${l}`],
    ["Tore Ø", fmtNum(avgOf(games.map((m) => m.goalsFor)))],
    ["Gegentore Ø", fmtNum(avgOf(games.map((m) => m.goalsAgainst)))],
    ["Über 2,5", `${pctOfList(games.map((m) => m.goalsFor + m.goalsAgainst >= 3)) ?? "–"} %`],
    ["Beide treffen", `${pctOfList(games.map((m) => m.goalsFor > 0 && m.goalsAgainst > 0)) ?? "–"} %`],
    ["Zu Null", `${pctOfList(games.map((m) => m.goalsAgainst === 0)) ?? "–"} %`],
    ["Trifft", `${pctOfList(games.map((m) => m.goalsFor > 0)) ?? "–"} %`],
    ["Tore 1. HZ Ø", fmtNum(avgOf(games.map(ht)))],
    ["HZ über 0,5", `${pctOfList(games.map((m) => { const h = ht(m); return h === null ? null : h >= 1; })) ?? "–"} %`],
    ["Ecken Ø", fmtNum(avgOf(games.map((m) => m.cornersFor)))],
    ["Gelbe Ø", fmtNum(avgOf(games.map((m) => m.yellowFor)))],
  ];
  const chip = (on: boolean) => ({ flex: 1, minHeight: 38, borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 12, cursor: "pointer" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" }}>← Zur Tabelle</button>
      <section style={{ ...card, display: "flex", alignItems: "center", gap: 14 }}>
        <Logo src={season.team.logo} name={season.team.name} size={56} />
        <div style={{ minWidth: 0 }}>
          <div style={eyebrow}>Teamprofil</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 24 }}>{season.team.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "team", sport: "soccer", id: teamId, name: season.team.name, image: season.team.logo, league: leagueSlugOf(data, teamId) }} /></div>
          {leagueRows.map(({ league, row }) => (
            <div key={league.slug} style={{ fontSize: 12, color: C.muted }}>{league.name}: <b style={{ color: C.text }}>Platz {row.rank}</b> · {row.points} Punkte · {row.goalsFor}:{row.goalsAgainst}</div>
          ))}
          <div style={{ marginTop: 6 }}><FormRow matches={season.matches} /></div>
        </div>
      </section>

      <section style={card}>
        <div style={eyebrow}>Statistiken</div>
        <div style={{ display: "flex", gap: 6, margin: "10px 0 6px" }}>
          <button type="button" style={chip(venue === "alle")} onClick={() => setVenue("alle")}>Alle</button>
          <button type="button" style={chip(venue === "heim")} onClick={() => setVenue("heim")}>Heim</button>
          <button type="button" style={chip(venue === "auswaerts")} onClick={() => setVenue("auswaerts")}>Auswärts</button>
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          <button type="button" style={chip(range === 5)} onClick={() => setRange(5)}>Letzte 5</button>
          <button type="button" style={chip(range === 10)} onClick={() => setRange(10)}>Letzte 10</button>
          <button type="button" style={chip(range === 0)} onClick={() => setRange(0)}>Saison</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
          {tiles.map(([label, value]) => (
            <div key={label} style={{ background: C.soft, borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
              <div style={{ fontSize: 18, fontWeight: 900 }}>{value}</div>
            </div>
          ))}
        </div>
      </section>

      <ThresholdChart
        favLine={(m, dir, line) => ["for", "against", "total"].includes(m.key) ? { kind: "line", target: "team", sport: "soccer", id: teamId, name: season.team.name, image: season.team.logo, league: leagueSlugOf(data, teamId), stat: m.key, statLabel: m.label, unit: `Tore ${m.key === "for" ? "erzielt" : m.key === "against" ? "kassiert" : "gesamt"}`, line, dir } : null}
        eyebrow="TORE-VERLAUF"
        title={(m) => `${m.label} · letzte Spiele`}
        metrics={teamMetrics(data, season.matches)}
        leg={next ? (m, dir, line, rate) => ({
          id: `Fußball:${next.eventId}:team:${teamId}:${m.key}:${dir}:${line}`,
          sport: "Fußball", eventId: next.eventId, date: next.date,
          matchLabel: `${next.home.team.name} – ${next.away.team.name}`,
          label: `${["total", "ht", "corners"].includes(m.key) ? "" : `${season.team.name} `}${m.label}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")}`,
          rate, league: next.league.slug, spec: teamLineSpec(m.key, next.home.team.id === teamId, dir, line),
        }) : undefined}
      />

      {next && (
        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={eyebrow}>Nächstes Spiel</div>
          <MatchCard match={next} />
        </section>
      )}

      {topScorers.length > 0 && (
        <section style={card}>
          <div style={eyebrow}>Torschützen</div>
          {topScorers.map((s, i) => (
            <div key={s.playerId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: i ? `1px solid ${C.border}` : 0 }}>
              <span style={{ width: 22, color: C.muted, fontWeight: 800 }}>{i + 1}.</span>
              <span style={{ flex: 1 }}><b>{s.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>{s.leagues.join(", ")}{s.penalties ? ` · ${s.penalties} Elfmeter` : ""}</span></span>
              <b style={{ fontSize: 18, color: C.gold }}>{s.goals}</b>
            </div>
          ))}
        </section>
      )}

      <section style={{ ...card, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Spiele ({games.length})</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.muted, fontSize: 10 }}>
              <th style={{ textAlign: "left", padding: "6px 8px", fontWeight: 600 }}>Datum</th>
              <th style={{ textAlign: "left", padding: "6px 4px", fontWeight: 600 }}>Gegner</th>
              <th style={{ textAlign: "right", padding: "6px 4px", fontWeight: 600 }}>Ende</th>
              <th style={{ textAlign: "right", padding: "6px 4px", fontWeight: 600 }}>HZ</th>
              <th style={{ textAlign: "right", padding: "6px 8px", fontWeight: 600 }}>Ecken</th>
            </tr>
          </thead>
          <tbody>
            {games.map((m) => (
              <tr key={m.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: "8px", color: C.muted, whiteSpace: "nowrap" }}>{shortDate(m.date)}</td>
                <td style={{ padding: "8px 4px" }}>{m.home ? "vs" : "@"} {m.opponent}<div style={{ fontSize: 10, color: C.muted }}>{m.league}</div></td>
                <td style={{ padding: "8px 4px", textAlign: "right", fontWeight: 800, color: resultOf(m) === "S" ? C.win : resultOf(m) === "U" ? C.draw : C.loss }}>{m.goalsFor}:{m.goalsAgainst}</td>
                <td style={{ padding: "8px 4px", textAlign: "right" }}>{m.htFor === null ? "–" : `${m.htFor}:${m.htAgainst}`}</td>
                <td style={{ padding: "8px", textAlign: "right" }}>{m.cornersFor === null ? "–" : `${m.cornersFor}:${m.cornersAgainst}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <span hidden>{openTeam.length}</span>
    </div>
  );
}

function TeamsView({ data, league, setLeague, teamId, setTeamId, onBack }: { data: FootballSnapshot; league: string; setLeague: (s: string) => void; teamId: string | null; setTeamId: (id: string | null) => void; onBack: () => void }) {
  const withTable = (data.leagueData ?? []).filter((l) => l.standings.length);
  const current = withTable.find((l) => l.league.slug === league) ?? withTable[0];
  if (teamId) return <TeamProfile data={data} teamId={teamId} onBack={onBack} openTeam={setTeamId} />;
  if (!current) return <p style={{ color: C.muted }}>Noch keine Tabellen vorhanden.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <LeagueSelect leagues={withTable.map((l) => l.league)} value={current.league.slug} onChange={setLeague} />
      <StandingsTable rows={current.standings} teams={data.teams ?? {}} onOpen={setTeamId} />
      <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Team antippen für Profil und Statistiken.</p>
    </div>
  );
}

/* ---------- Spieler (Torschützen + Spielerprofil) ---------- */
type PlayerAgg = Scorer & { leagues: string[]; goalList: NonNullable<Scorer["goalList"]> };

function collectPlayers(data: FootballSnapshot): Map<string, PlayerAgg> {
  const map = new Map<string, PlayerAgg>();
  for (const l of data.leagueData ?? []) {
    for (const s of l.scorers) {
      const e = map.get(s.playerId) ?? { ...s, goals: 0, penalties: 0, leagues: [], goalList: [] };
      e.goals += s.goals; e.penalties += s.penalties;
      if (!e.leagues.includes(l.league.name)) e.leagues.push(l.league.name);
      e.goalList.push(...(s.goalList ?? []));
      map.set(s.playerId, e);
    }
  }
  for (const p of map.values()) p.goalList.sort((a, b) => b.date.localeCompare(a.date));
  return map;
}

function PlayerGamelogBlock({ data, player, next }: { data: FootballSnapshot; player: FootballPlayer; next?: UpcomingMatch }) {
  const pts = (f: (g: FootballPlayer["games"][number]) => number | null) => player.games.flatMap((g) => { const v = f(g); return v === null ? [] : [{ id: g.eventId, date: g.date, value: v, home: g.home, logo: g.opponentLogo, without: g.without }]; });
  const metrics: ChartMetric[] = [
    { key: "goals", label: "Tore", unit: "Tore", points: pts((g) => g.goals) },
    { key: "shots", label: "Schüsse", unit: "Schüsse", points: pts((g) => g.shots) },
    { key: "sot", label: "Aufs Tor", unit: "Schüsse aufs Tor", points: pts((g) => g.shotsOnTarget) },
    { key: "assists", label: "Assists", unit: "Assists", points: pts((g) => g.assists) },
    { key: "yellow", label: "Gelbe", unit: "Gelbe Karten", points: pts((g) => g.yellow) },
  ].filter((m) => m.points.length);
  const gp = player.gamesPlayed || 1;
  const opp = next ? (next.home.team.id === player.teamId ? next.away : next.home) : undefined;
  const all = Object.values(data.teams ?? {}).flatMap((t) => t.matches.slice(0, 10).map((m) => m.goalsAgainst));
  const leagueGa = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 1.4;
  const factor = opp?.avgGoalsAgainst ? opp.avgGoalsAgainst / leagueGa : 1;
  const recent = player.games.slice(0, 10);
  const blend = (f: (g: FootballPlayer["games"][number]) => number | null, total: number) =>
    0.6 * (recent.length ? recent.reduce((a, g) => a + (f(g) ?? 0), 0) / recent.length : 0) + 0.4 * (total / gp);
  const projGoals = blend((g) => g.goals, player.goals) * factor;
  const projShots = blend((g) => g.shots, player.shots);
  const projSot = blend((g) => g.shotsOnTarget, player.shotsOnTarget);
  const scoreChance = (1 - Math.exp(-projGoals)) * 100;
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {[["Spiele (Liga)", `${player.gamesPlayed}`], ["Tore / Spiel", fmtNum(player.goals / gp)], ["Schüsse / Spiel", fmtNum(player.shots / gp)], ["Aufs Tor / Spiel", fmtNum(player.shotsOnTarget / gp)], ["Assists", `${player.assists}`], ["Tore + Assists", `${player.goals + player.assists}`]].map(([l, v]) => (
          <div key={l} style={{ background: C.soft, borderRadius: 12, padding: "10px 12px", border: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 12, color: C.muted }}>{l}</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: l === "Tore / Spiel" ? C.gold : C.text }}>{v}</div>
          </div>
        ))}
      </div>
      {next && opp && (
        <section style={{ ...card, border: `1px solid ${C.gold}` }}>
          <div style={eyebrow}>Prognose nächstes Spiel</div>
          <div style={{ fontSize: 13, color: C.muted, margin: "4px 0 10px" }}>{next.home.team.id === player.teamId ? "vs" : "@"} {opp.team.name} · {dayLabel(next.date)} {timeLabel(next.date)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
            {[["Tore", fmtNum(projGoals)], ["Trifft", `${Math.round(scoreChance)} %`], ["Schüsse", fmtNum(projShots)], ["Aufs Tor", fmtNum(projSot)]].map(([l, v]) => (
              <div key={l} style={{ background: C.soft, borderRadius: 10, padding: "8px 6px", textAlign: "center" }}>
                <div style={{ fontSize: 11, color: C.muted }}>{l}</div>
                <div style={{ fontSize: 20, fontWeight: 900, color: C.gold }}>{v}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 11, color: C.muted }}>60 % letzte 10 Spiele + 40 % Saisonschnitt, angepasst an die Gegentore des Gegners. „Trifft“ = Chance auf mindestens ein Tor.</p>
        </section>
      )}
      <ThresholdChart
        favLine={(m, dir, line) => PLAYER_STATS.soccer[m.key] ? { kind: "line", target: "player", sport: "soccer", id: player.id, name: player.name, teamId: player.teamId, team: undefined, image: `https://a.espncdn.com/i/headshots/soccer/players/full/${player.id}.png`, league: player.leagueSlug, stat: m.key, statLabel: m.label, unit: m.unit, line, dir } : null}
        eyebrow="LEISTUNGSVERLAUF"
        title={(m) => `${m.label} der letzten Spiele`}
        metrics={metrics}
        leg={next ? (m, dir, line, rate) => ({
          id: `Fußball:${next.eventId}:player:${player.id}:${m.key}:${dir}:${line}`,
          sport: "Fußball", eventId: next.eventId, date: next.date,
          matchLabel: `${next.home.team.name} – ${next.away.team.name}`,
          label: `${player.name}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}`,
          rate, league: next.league.slug, spec: playerLineSpec("soccer", player.id, m.key, dir, line), playerId: player.id, market: player.name, pick: `${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}`,
        }) : undefined}
      />
    </>
  );
}

function leagueSlugOf(data: FootballSnapshot, teamId: string): string | undefined {
  return (data.leagueData ?? []).find((l) => l.standings.some((st) => st.team.id === teamId) || l.scorers.some((x) => x.teamId === teamId))?.league.slug;
}

function PlayerProfile({ data, player, onBack, openTeam }: { data: FootballSnapshot; player: PlayerAgg; onBack: () => void; openTeam: (id: string) => void }) {
  const log = (data.players ?? []).find((p) => p.id === player.playerId);
  const season = data.teams?.[player.teamId];
  const teamGames = season?.matches ?? [];
  const goalDays = new Set(player.goalList.map((g) => g.date.slice(0, 10)));
  const gamesWithGoal = teamGames.filter((m) => goalDays.has(m.date.slice(0, 10))).length;
  const last5 = teamGames.slice(0, 5);
  const last10 = teamGames.slice(0, 10);
  const scoredIn = (list: TeamMatch[]) => list.filter((m) => goalDays.has(m.date.slice(0, 10))).length;
  const teamGoals = teamGames.reduce((sum, m) => sum + m.goalsFor, 0);
  const firstHalf = player.goalList.filter((g) => (parseInt(g.minute, 10) || 99) <= 45).length;
  const next = data.matches.find((m) => m.home.team.id === player.teamId || m.away.team.id === player.teamId);
  const tiles: [string, string][] = [
    ["Tore", `${player.goals}`],
    ["Davon Elfmeter", `${player.penalties}`],
    ["Tore 1. Halbzeit", `${firstHalf}`],
    ["Trifft in", teamGames.length ? `${gamesWithGoal} von ${teamGames.length} Spielen` : "–"],
    ["Letzte 5 Spiele", `${scoredIn(last5)} mit Tor`],
    ["Letzte 10 Spiele", `${scoredIn(last10)} mit Tor`],
    ["Anteil Teamtore", teamGoals ? `${Math.round((player.goals / teamGoals) * 100)} %` : "–"],
    ["Torschütze-Quote", teamGames.length ? `${Math.round((gamesWithGoal / teamGames.length) * 100)} %` : "–"],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" }}>← Alle Spieler</button>
      <section style={{ ...card, display: "flex", alignItems: "center", gap: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://a.espncdn.com/i/headshots/soccer/players/full/${player.playerId}.png`} alt="" width={84} height={84}
          style={{ width: 84, height: 84, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `2px solid ${C.gold}` }}
          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
        <div style={{ minWidth: 0 }}>
          <div style={eyebrow}>Spielerprofil</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 24 }}>{player.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "player", sport: "soccer", id: player.playerId, name: player.name, teamId: player.teamId, team: player.team, league: log?.leagueSlug ?? leagueSlugOf(data, player.teamId), image: `https://a.espncdn.com/i/headshots/soccer/players/full/${player.playerId}.png` }} /></div>
          <button type="button" onClick={() => openTeam(player.teamId)} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: 0, color: C.gold, padding: 0, fontWeight: 700, cursor: "pointer" }}>
            <Logo src={season?.team.logo} name={player.team} size={18} />{player.team} ›
          </button>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{player.leagues.join(" · ")}</div>
        </div>
      </section>
      <AthleteBioCard sport="soccer" id={player.playerId} league={log?.leagueSlug ?? leagueSlugOf(data, player.teamId)} />
      {log && <PlayerGamelogBlock data={data} player={log} next={next} />}
      <section style={card}>
        <div style={eyebrow}>Statistiken</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6, marginTop: 10 }}>
          {tiles.map(([label, value]) => (
            <div key={label} style={{ background: C.soft, borderRadius: 10, padding: "10px 12px" }}>
              <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: label === "Tore" ? C.gold : C.text }}>{value}</div>
            </div>
          ))}
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 11, color: C.muted }}>„Torschütze-Quote“ = Anteil der Teamspiele dieser Saison, in denen er getroffen hat (Basis für „Torschütze jederzeit“).</p>
      </section>
      {next && (<section style={{ display: "flex", flexDirection: "column", gap: 6 }}><div style={eyebrow}>Nächstes Spiel</div><MatchCard match={next} /></section>)}
      <section style={{ ...card, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Alle Tore ({player.goalList.length})</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.muted, fontSize: 10 }}>
              <th style={{ textAlign: "left", padding: "6px 8px", fontWeight: 600 }}>Datum</th>
              <th style={{ textAlign: "left", padding: "6px 4px", fontWeight: 600 }}>Gegner</th>
              <th style={{ textAlign: "right", padding: "6px 8px", fontWeight: 600 }}>Minute</th>
            </tr>
          </thead>
          <tbody>
            {player.goalList.map((g, i) => (
              <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 8, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: "8px 4px" }}>{g.opponent}<div style={{ fontSize: 10, color: C.muted }}>{g.league}</div></td>
                <td style={{ padding: 8, textAlign: "right", fontWeight: 800 }}>{g.minute}{g.penalty ? " (E)" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function ScorersView({ data, openTeam, focus }: { data: FootballSnapshot; openTeam: (id: string) => void; focus?: { id: string; n: number } | null }) {
  const leagues = (data.leagueData ?? []).filter((l) => l.scorers.length);
  const [league, setLeague] = useState(leagues[0]?.league.slug ?? "");
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("");
  const [playerId, setPlayerId] = useState<string | null>(null);
  useEffect(() => { if (focus) setPlayerId(focus.id); }, [focus]);
  const backToPlayers = useBackNavigation("fb-player", playerId, setPlayerId, null);
  const players = useMemo(() => collectPlayers(data), [data]);
  const logs = useMemo(() => new Map((data.players ?? []).map((p) => [p.id, p])), [data]);
  const current: LeagueData | undefined = leagues.find((l) => l.league.slug === league) ?? leagues[0];
  const selected = playerId ? players.get(playerId) : undefined;
  if (selected) return <PlayerProfile data={data} player={selected} onBack={backToPlayers} openTeam={openTeam} />;
  if (!current) return <p style={{ color: C.muted }}>Noch keine Spieler vorhanden.</p>;
  const logoOf = (teamId: string) => data.teams?.[teamId]?.team.logo;
  const q = search.trim().toLowerCase();
  const teamOptions = current.standings.length
    ? [...current.standings].map((st) => st.team).sort((a, b) => a.name.localeCompare(b.name, "de"))
    : Array.from(new Map(current.scorers.map((x) => [x.teamId, { id: x.teamId, name: x.team }])).values()).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const list = q
    ? Array.from(players.values()).filter((p) => p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q)).sort((a, b) => b.goals - a.goals).slice(0, 40)
    : team
      ? Array.from(players.values()).filter((p) => p.teamId === team).sort((a, b) => b.goals - a.goals)
      : current.scorers;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: C.muted }}>Spieler suchen und Profil öffnen.</span>
          <span style={{ background: "#3a1414", color: C.gold, borderRadius: 999, padding: "4px 12px", fontWeight: 800 }}>{players.size} Spieler</span>
        </div>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Spieler oder Team suchen …" aria-label="Spieler suchen"
          style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 16, padding: "0 14px" }} />
        {!q && <LeagueSelect leagues={leagues.map((l) => l.league)} value={current.league.slug} onChange={(v) => { setLeague(v); setTeam(""); }} />}
        {!q && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.muted }}>
            Team
            <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team auswählen"
              style={{ flex: 1, minHeight: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 15, fontWeight: 700, padding: "0 10px" }}>
              <option value="">Alle Teams</option>
              {teamOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </section>
      {list.map((s) => {
        const log = logs.get(s.playerId);
        const gp = log?.gamesPlayed;
        return (
          <button type="button" key={s.playerId} onClick={() => { setPlayerId(s.playerId); window.scrollTo({ top: 0, behavior: "smooth" }); }}
            style={{ ...card, borderLeft: `4px solid ${C.gold}`, textAlign: "left", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://a.espncdn.com/i/headshots/soccer/players/full/${s.playerId}.png`} alt="" width={72} height={72} loading="lazy"
                style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `3px solid ${C.gold}` }}
                onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 22, fontWeight: 900, textTransform: "uppercase" }}>{s.name}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.muted }}><Logo src={logoOf(s.teamId)} name={s.team} size={20} />{s.team}</div>
              </div>
              <span style={{ color: C.gold, fontSize: 22 }}>›</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", textAlign: "center", borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
              <div><div style={{ fontSize: 12, color: C.muted }}>TORE</div><div style={{ fontSize: 24, fontWeight: 900, color: C.gold }}>{s.goals}</div></div>
              <div><div style={{ fontSize: 12, color: C.muted }}>ASSISTS</div><div style={{ fontSize: 24, fontWeight: 900 }}>{log ? log.assists : "–"}</div></div>
              <div><div style={{ fontSize: 12, color: C.muted }}>SCHÜSSE/SP.</div><div style={{ fontSize: 24, fontWeight: 900 }}>{log && gp ? fmtNum(log.shots / gp) : "–"}</div></div>
            </div>
            <span style={{ color: C.muted, fontWeight: 700 }}>Spielerprofil öffnen ›</span>
          </button>
        );
      })}
      {list.length === 0 && <p style={{ color: C.muted }}>Kein Spieler gefunden.</p>}
    </div>
  );
}

export default function FootballDashboard() {
  const [data, setData] = useState<FootballSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("overview");
  const deep = useDeepLink();
  const [teamsLeague, setTeamsLeague] = useState("ger.1");
  const [teamId, setTeamId] = useState<string | null>(null);
  const [playerFocus, setPlayerFocus] = useState<{ id: string; n: number } | null>(null);
  const openPlayer = (id: string) => { setPlayerFocus({ id, n: Date.now() }); setView("players"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  useEffect(() => {
    if (deep?.team) { setTeamId(deep.team); setView("statistics"); }
    else if (deep?.player) openPlayer(deep.player);
  }, [deep]); // eslint-disable-line react-hooks/exhaustive-deps
  useBackNavigation("fb-view", view, setView, "overview");
  const backToTeams = useBackNavigation("fb-team", teamId, setTeamId, null);
  const [live, setLive] = useState<Record<string, LiveGame>>({});
  const slip = useSportSlip("fussball");

  useEffect(() => {
    fetch("/api/football", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Fußball-Daten konnten nicht geladen werden.");
        // Spiele, die schon länger als 3 Std. laufen, sind vorbei – nicht mehr als „anstehend“ zeigen
        const snap = json as FootballSnapshot;
        setData({ ...snap, matches: snap.matches.filter((m) => new Date(m.date).getTime() > Date.now() - 3 * 3600000) });
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
    // Live-Stand fürs Dashboard einmal laden
    fetch("/api/sport-live?sport=soccer", { cache: "no-store" }).then((r) => r.json()).then((json) => setLive(toLiveMap(json.events ?? []))).catch(() => undefined);
  }, []);

  const go = (v: View) => { setView(v); if (v === "statistics" && v !== view) setTeamId(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openTeam = (id: string) => { setTeamId(id); setView("statistics"); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const soon = useMemo(() => (data?.matches ?? []).filter((m) => new Date(m.date).getTime() < Date.now() + 24 * 3600000), [data]);
  const logos = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of data?.matches ?? []) for (const t of [m.home.team, m.away.team]) if (t.abbreviation && t.logo) map[t.abbreviation.toUpperCase()] = t.logo;
    for (const e of Object.values(live)) for (const t of e.teams) if (t.abbreviation && t.logo) map[t.abbreviation.toUpperCase()] = t.logo;
    return map;
  }, [data, live]);
  const games = useMemo(() => (data?.matches ?? []).map((m) => ({
    id: m.eventId, date: m.date, status: "scheduled",
    homeTeam: { id: m.home.team.id, name: m.home.team.name, abbreviation: m.home.team.abbreviation },
    awayTeam: { id: m.away.team.id, name: m.away.team.name, abbreviation: m.away.team.abbreviation },
  })) as unknown as NbaGame[], [data]);
  const heroes = useMemo(() => {
    const ids = new Set(soon.flatMap((m) => [m.home.team.id, m.away.team.id]));
    return (data?.leagueData ?? []).flatMap((l) => l.scorers).filter((s) => ids.has(s.teamId))
      .sort((a, b) => b.goals - a.goals).slice(0, 6)
      .map((s) => ({ id: s.playerId, name: s.name, team: data?.teams?.[s.teamId]?.team.abbreviation ?? "" }));
  }, [data, soon]);
  const projections = useMemo(() => {
    const all = Object.values(data?.teams ?? {}).flatMap((t) => t.matches.slice(0, 10).map((m) => m.goalsFor));
    const avg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 1.4;
    const out: Record<string, FProj> = {};
    for (const m of data?.matches ?? []) { const p = projectMatch(m, avg); if (p) out[m.eventId] = p; }
    return out;
  }, [data]);
  const teamLogos = useMemo(() => {
    const map = new Map<string, { name: string; abbr?: string; logo?: string; sport?: string }>();
    for (const m of data?.matches ?? []) for (const t of [m.home.team, m.away.team]) map.set(t.name, { sport: "Fußball", name: t.name, abbr: t.abbreviation, logo: t.logo || `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png` });
    return rememberTeamLogos([...map.values()]);
  }, [data]);
  const matchupGames = useMemo((): MatchupGame[] => {
    if (!data) return [];
    const teamOf = (f: UpcomingMatch["home"]): MatchupTeam => ({
      id: f.team.id, name: f.team.name, abbr: f.team.abbreviation, logo: f.team.logo,
      form: f.matches.map((g) => ({ eventId: g.eventId, date: g.date, opponent: g.opponent, home: g.home, for: g.goalsFor, against: g.goalsAgainst })),
    });
    return data.matches.map((m) => {
      const p = projections[m.eventId];
      return {
        eventId: m.eventId, date: m.date, league: m.league.slug, leagueName: m.league.name, home: teamOf(m.home), away: teamOf(m.away),
        projection: p ? { home: p.home, away: p.away, homeWin: p.p1, draw: p.px, awayWin: p.p2 } : undefined,
        odds: m.odds ? { provider: m.odds.provider, home: m.odds.home, draw: m.odds.draw, away: m.odds.away, line: m.odds.overUnder, over: m.odds.over, under: m.odds.under } : undefined,
        tips: candidatesFor(m).map((c) => ({ leg: c.leg, p: c.p, games: c.rate.games, hits: c.rate.hits, model: c.model })),
        meta: metaOf(m), groups: groupsFor(m),
      };
    });
  }, [data, projections]);
  const slipsForOverview = slip.saved.map((x) => ({ createdAt: x.createdAt, stake: x.stake, status: x.status, picks: x.legs.map((l) => ({ odds: l.odds })) }));

  return (
    <SportNavContext.Provider value={{ openPlayer, openTeam }}>
    <ProjectionContext.Provider value={projections}>
    <SlipScopeProvider scope="fussball">
    <SportShell sport="fussball" sportName="Fußball" nav={NAV} active={view} onChange={go} titles={TITLES}
      dayInfo={data ? `${soon.length} Spiele in 24 Std.` : "Lädt …"}>
      {error && <p style={{ color: C.loss }}>{error}</p>}
      {!data && !error && <p style={{ color: C.muted }}>Lade Fußball-Daten …</p>}
      {data && (
        <>
          {view === "overview" && (
            <Overview
              games={games}
              live={live}
              slips={slipsForOverview}
              kombiCount={slip.legs.length}
              teamCount={Object.keys(data.teams ?? {}).length}
              recent={[]}
              spotlight={heroes}
              onNavigate={(t) => go(t as View)}
              onOpenRecent={(item) => { if (item.kind === "player") openPlayer(String(item.id)); }}
              config={{
                title: "FUSSBALL",
                tagline: "DER TAG DER TORE",
                heroesTitle: "DIE TORJÄGER DES TAGES",
                logoOf: (abbr) => (abbr ? logos[abbr.toUpperCase()] ?? "" : ""),
                headshotOf: (id) => `https://a.espncdn.com/i/headshots/soccer/players/full/${id}.png`,
                nextLabel: (date) => {
                  const d = date ? new Date(date) : null;
                  const today = new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
                  return d && d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) === today ? "Heute" : "Morgen";
                },
              }}
            />
          )}
          {view === "live" && <SportLive sport="soccer" onEvents={(events) => setLive(toLiveMap(events))} />}
          {view === "matchups" && (
            <>
              <SportSlateTools options={{ sport: "soccer", title: "FUSSBALL-SPIELTAG", heading: "Fußball-Spieltag", hashtags: "#fussball #bundesliga #sportwetten #tippsdestages", filePrefix: "fussball-spieltag" }}
                games={data.matches.flatMap((m): SlateGame[] => { const p = projections[m.eventId]; return p ? [{ id: m.eventId, date: m.date, league: m.league.slug, home: { abbreviation: m.home.team.abbreviation, name: m.home.team.name }, away: { abbreviation: m.away.team.abbreviation, name: m.away.team.name }, homeWin: p.p1, awayWin: p.p2, homeScore: p.home, awayScore: p.away }] : []; })}
                candidates={data.matches.flatMap((m) => candidatesFor(m).map((c): TipCandidate => ({ leg: c.leg, p: c.p, games: c.rate.games, date: m.date })))} />
              <SportMatchups games={matchupGames} sport="soccer" favSport="soccer" unit="Tore" onOpenTeam={openTeam}
                leagues={data.leagues.filter((l) => data.matches.some((m) => m.league.slug === l.slug)).map((l) => ({ slug: l.slug, name: l.name }))} />
            </>
          )}
          {view === "combined" && (
            <SportKombi onSaved={() => go("slips")} onOpenPlayer={openPlayer} teams={teamLogos} />
          )}
          {view === "statistics" && <TeamsView data={data} league={teamsLeague} setLeague={setTeamsLeague} teamId={teamId} setTeamId={setTeamId} onBack={backToTeams} />}
          {view === "players" && <ScorersView data={data} openTeam={openTeam} focus={playerFocus} />}
          {view === "slips" && <SportSlips onRestored={() => go("combined")} teams={teamLogos} />}
          <div style={{ height: 80 }} />
        </>
      )}
      {view !== "slips" && view !== "combined" && <SportSlip onOpen={() => go("combined")} />}
    </SportShell>
    </SlipScopeProvider>
    </ProjectionContext.Provider>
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
