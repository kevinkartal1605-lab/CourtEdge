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
import { teamLineSpec, playerLineSpec, type Spec, over, under, atLeast, equals, both as all2, negate, homeWins, awayWins, draw } from "@/lib/sport/settle";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { NflPlayer, NflPlayerGame, NflProjection, NflTeamGame, NflLeader as Leader, NflMarketKey as MarketKey, NflRate as Rate, NflSnapshot, NflTeamForm as TeamForm, NflUpcomingGame as UpcomingMatch } from "@/lib/nfl/types";
import { ScorerContext, ScorerPicks, AllScorerPicks, PickRow, anytime, type ScorerPick } from "@/components/sport/ScorerPicks";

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

const metaOf = (m: UpcomingMatch): MatchMeta => ({ sport: "NFL", eventId: m.eventId, date: m.date, matchLabel: `${m.away.team.name} @ ${m.home.team.name}` });

function groupsFor(m: UpcomingMatch): BoardGroup[] {
  const H = m.home.games;
  const A = m.away.games;
  const both = [...H, ...A];
  const hn = m.home.team.name;
  const an = m.away.team.name;
  const o = m.odds;
  type G = (typeof both)[number];
  const h1 = (g: G) => (g.h1For === null || g.h1Against === null ? null : g.h1For + g.h1Against);
  const q1 = (g: G) => (g.q1For === null || g.q1Against === null ? null : g.q1For + g.q1Against);
  const base = o?.overUnder ?? 44.5;
  const totalLines = [base - 6, base - 3, base, base + 3, base + 6];
  const spreadLines = (current?: number) => Array.from(new Set([-7.5, -3.5, -2.5, 2.5, 3.5, 7.5, ...(current !== undefined ? [current] : [])])).sort((a, b) => a - b);
  const spread = (team: string, games: G[], current: number | undefined, odds: number | undefined, side: "home" | "away"): BoardGroup => ({
    title: `${team} Handicap`,
    options: spreadLines(current).map((line) => ({ text: signedLine(line), rate: rateOf(games.map((g) => g.pointsFor - g.pointsAgainst + line > 0)), odds: current === line ? odds : undefined, spec: side === "home" ? over("D", -line) : under("D", line) })),
  });
  const groups: BoardGroup[] = [
    { title: "Sieger", options: [
      { text: m.home.team.abbreviation || hn, rate: rateOf(H.map((g) => g.pointsFor > g.pointsAgainst)), odds: o?.home, spec: homeWins() },
      { text: m.away.team.abbreviation || an, rate: rateOf(A.map((g) => g.pointsFor > g.pointsAgainst)), odds: o?.away, spec: awayWins() },
    ] },
    spread(hn, H, o?.spreadHome, o?.spreadHomeOdds, "home"),
    spread(an, A, o?.spreadHome === undefined ? undefined : -o.spreadHome, o?.spreadAwayOdds, "away"),
    ladder("Punkte Gesamt", both.map((g) => g.pointsFor + g.pointsAgainst), totalLines, { line: o?.overUnder, over: o?.over, under: o?.under }, undefined, "T"),
    ladder(`${hn} Punkte`, H.map((g) => g.pointsFor), [14.5, 17.5, 20.5, 23.5, 27.5], undefined, undefined, "H"),
    ladder(`${an} Punkte`, A.map((g) => g.pointsFor), [14.5, 17.5, 20.5, 23.5, 27.5], undefined, undefined, "A"),
    ladder("Punkte 1. Halbzeit", both.map(h1), [17.5, 20.5, 23.5, 26.5], undefined, undefined, "H1T"),
    { title: "Halbzeit-Ergebnis", columns: 3, options: [
      { text: `1 · ${m.home.team.abbreviation}`, rate: rateOf(H.map((g) => (g.h1For === null || g.h1Against === null ? null : g.h1For > g.h1Against))), spec: homeWins("H1") },
      { text: "X", rate: rateOf(both.map((g) => (g.h1For === null || g.h1Against === null ? null : g.h1For === g.h1Against))), spec: draw("H1") },
      { text: `2 · ${m.away.team.abbreviation}`, rate: rateOf(A.map((g) => (g.h1For === null || g.h1Against === null ? null : g.h1For > g.h1Against))), spec: awayWins("H1") },
    ] },
    ladder("Punkte 1. Viertel", both.map(q1), [6.5, 9.5, 13.5], undefined, undefined, "P1T"),
    yesNo("Beide Teams 20+ Punkte", both.map((g) => g.pointsFor >= 20 && g.pointsAgainst >= 20), all2(atLeast("H", 20), atLeast("A", 20))),
    yesNo("Overtime", both.map((g) => g.overtime), atLeast("OT", 1)),
  ];
  return groups.filter((g) => g.options.some((x) => x.rate));
}

type Candidate = { match: UpcomingMatch; label: string; team?: string; rate: Rate; p: number; odds?: number; leg: SlipLeg };

export function candidatesFor(match: UpcomingMatch): Candidate[] {
  return flattenBoard(metaOf(match), groupsFor(match)).map((x) => ({
    match, label: `${x.group.title}: ${x.option.text}`, rate: x.option.rate as Rate, p: x.p, odds: x.option.odds, leg: x.leg,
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
        const r = m.pointsFor > m.pointsAgainst ? "S" : m.pointsFor === m.pointsAgainst ? "U" : "N";
        const bg = r === "S" ? "#17402a" : r === "U" ? "#3d3418" : "#47191a";
        const fg = r === "S" ? C.win : r === "U" ? C.draw : C.loss;
        return <span key={m.eventId} title={`${m.opponent} ${m.pointsFor}:${m.pointsAgainst}${m.overtime ? " OT" : ""}`} style={{ width: 20, height: 20, borderRadius: 5, background: bg, color: fg, fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>{r}</span>;
      })}
    </span>
  );
}

const ProjectionContext = createContext<Record<string, NflProjection>>({});

function ProjectionLine({ match }: { match: UpcomingMatch }) {
  const p = useContext(ProjectionContext)[match.eventId];
  if (!p) return null;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
      <span style={{ background: "#2a1410", border: `1px solid ${C.gold}`, color: C.gold, borderRadius: 8, padding: "4px 8px", fontWeight: 800 }}>Prognose {match.home.team.abbreviation} {Math.round(p.homePoints)} : {Math.round(p.awayPoints)} {match.away.team.abbreviation}</span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Sieg {match.home.team.abbreviation} <b>{Math.round(p.homeWin)} %</b> · {match.away.team.abbreviation} <b>{Math.round(p.awayWin)} %</b></span>
      <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü {fmtNum(p.line)} <b>{Math.round(p.overLine)} %</b></span>
    </div>
  );
}

/** Touchdown-Prognose (Anytime TD, ohne Pass-TDs): nur Spieler ab 40 % */
function nflScorers(data: NflSnapshot, minPct = 40, limit = 4): Record<string, ScorerPick[]> {
  const all = Object.values(data.teamGames ?? {}).flat().map((g) => g.pointsAgainst);
  const leaguePa = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 22;
  const byTeam = new Map<string, NflPlayer[]>();
  for (const p of data.players ?? []) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p]);
  const out: Record<string, ScorerPick[]> = {};
  for (const m of data.games) {
    const picks: ScorerPick[] = [];
    for (const [own, opp] of [[m.home, m.away], [m.away, m.home]] as const) {
      const factor = opp.avgAgainst ? Math.min(1.3, Math.max(0.75, opp.avgAgainst / leaguePa)) : 1;
      for (const p of byTeam.get(own.team.id) ?? []) {
        if (p.gamesPlayed < 4) continue;
        const td = (g: PGame) => (g.rushTd ?? 0) + (g.recTd ?? 0);
        const last = p.games.slice(0, 6);
        const recent = last.length ? last.reduce((a, g) => a + td(g), 0) / last.length : 0;
        const lambda = (0.55 * recent + 0.45 * ((p.rushTd + p.recTd) / p.gamesPlayed)) * factor;
        const pct = anytime(lambda);
        if (pct < minPct) continue;
        const hits = last.filter((g) => td(g) > 0).length;
        picks.push({
          playerId: p.id, name: p.name, team: p.teamAbbreviation, position: p.position, pct,
          detail: `${p.rushTd + p.recTd} TDs in ${p.gamesPlayed} Sp. · TD in ${hits} der letzten ${last.length}`,
          leg: legFor(m, `NFL:${m.eventId}:td:${p.id}`, `${p.name} erzielt einen Touchdown`, Math.round(pct), playerLineSpec("nfl", p.id, "td", "OVER", 0.5), { playerId: p.id, image: headshot(p.id), market: p.name, pick: "Touchdown", binary: true }),
        });
      }
    }
    picks.sort((a, b) => b.pct - a.pct);
    if (picks.length) out[m.eventId] = picks.slice(0, limit);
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
        <GameStar fav={{ kind: "game", sport: "nfl", id: match.eventId, name: `${match.away.team.abbreviation} @ ${match.home.team.abbreviation}`, date: match.date }} />
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: "100%", background: "none", border: 0, color: C.text, textAlign: "left", padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted, fontWeight: 700, paddingRight: 44, minHeight: 22, alignItems: "center" }}>
          <span>NFL{match.week ? ` · ${match.week}` : ""}</span><span>{timeLabel(match.date)}</span>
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
            {o.spreadHome !== undefined && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Heim {signedLine(o.spreadHome)} <b>{fmtOdds(o.spreadHomeOdds)}</b></span>}
            {o.overUnder && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü {fmtNum(o.overUnder)} <b>{fmtOdds(o.over)}</b></span>}
          </div>
        )}
        <ProjectionLine match={match} />
        <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>{open ? "Analyse schließen" : "Analyse öffnen"}</span>
      </button>
      <ScorerPicks eventId={match.eventId} title="Touchdown-Prognose" />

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
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>1. HZ</th>
                    <th style={{ textAlign: "right", padding: 5, fontWeight: 600 }}>1. Viertel</th>
                  </tr>
                </thead>
                <tbody>
                  {match[history].games.map((m) => (
                    <tr key={m.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: 5, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(m.date)}</td>
                      <td style={{ padding: 5 }}>{m.home ? "vs" : "@"} {m.opponent}</td>
                      <td style={{ padding: 5, textAlign: "right", fontWeight: 800, color: m.pointsFor > m.pointsAgainst ? C.win : m.pointsFor === m.pointsAgainst ? C.draw : C.loss, whiteSpace: "nowrap" }}>{m.pointsFor}:{m.pointsAgainst}{m.overtime ? " OT" : ""}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.h1For === null ? "–" : `${m.h1For}:${m.h1Against}`}</td>
                      <td style={{ padding: 5, textAlign: "right" }}>{m.q1For === null ? "–" : `${m.q1For}:${m.q1Against}`}</td>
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

function teamsOf(data: NflSnapshot): TeamForm[] {
  const map = new Map<string, TeamForm>();
  for (const m of data.games) for (const f of [m.home, m.away]) if (!map.has(f.team.id)) map.set(f.team.id, f);
  const winPct = (f: TeamForm) => { const [w, l, o] = String(f.record ?? "").split("-").map(Number); const g = (w || 0) + (l || 0) + (o || 0); return g ? (w || 0) / g : 0; };
  return Array.from(map.values()).sort((a, b) => winPct(b) - winPct(a));
}

function GamesList({ data }: { data: NflSnapshot }) {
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

function TipsList({ data }: { data: NflSnapshot }) {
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

const backBtn = { alignSelf: "flex-start", minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" } as const;
const headshot = (id: string) => `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png`;
const nextGameOf = (data: NflSnapshot, teamId: string) => data.games.find((m) => m.home.team.id === teamId || m.away.team.id === teamId);
const legFor = (next: UpcomingMatch, id: string, label: string, rate: number, spec?: Spec, extra?: Partial<SlipLeg>) => ({
  id, sport: "NFL" as const, eventId: next.eventId, date: next.date, matchLabel: `${next.away.team.name} @ ${next.home.team.name}`, label, rate, spec, ...extra,
});

/** Team mit Saisonspielen – aus der Tabelle oder den anstehenden Spielen */
function teamFormOf(data: NflSnapshot, teamId: string): TeamForm | null {
  const fromGame = data.games.flatMap((m) => [m.home, m.away]).find((f) => f.team.id === teamId);
  const st = data.standings?.find((x) => x.team.id === teamId);
  const season = data.teamGames?.[teamId];
  const team = fromGame?.team ?? st?.team;
  if (!team) return null;
  const record = st ? `${st.wins}-${st.losses}${st.ties ? `-${st.ties}` : ""}` : fromGame?.record;
  const games = season ?? fromGame?.games ?? [];
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return fromGame ? { ...fromGame, record, games } : {
    team, record, games, rates: {} as TeamForm["rates"],
    avgFor: avg(games.map((g) => g.pointsFor)), avgAgainst: avg(games.map((g) => g.pointsAgainst)), avgH1For: avg(games.flatMap((g) => (g.h1For === null ? [] : [g.h1For]))),
  };
}

function teamMetrics(data: NflSnapshot, games: NflTeamGame[]): ChartMetric[] {
  const logoByName = new Map<string, string | undefined>();
  for (const st of data.standings ?? []) logoByName.set(st.team.name, st.team.logo);
  for (const m of data.games) for (const t of [m.home.team, m.away.team]) logoByName.set(t.name, t.logo);
  const pts = (f: (g: NflTeamGame) => number | null) => games.flatMap((g) => { const v = f(g); return v === null ? [] : [{ id: g.eventId, date: g.date, value: v, home: g.home, logo: logoByName.get(g.opponent) }]; });
  return [
    { key: "for", label: "Punkte erzielt", unit: "Punkte", points: pts((g) => g.pointsFor) },
    { key: "against", label: "Punkte kassiert", unit: "Punkte", points: pts((g) => g.pointsAgainst) },
    { key: "total", label: "Punkte gesamt", unit: "Punkte", points: pts((g) => g.pointsFor + g.pointsAgainst) },
    { key: "h1", label: "1. Halbzeit gesamt", unit: "Punkte", points: pts((g) => (g.h1For === null || g.h1Against === null ? null : g.h1For + g.h1Against)) },
    { key: "q1", label: "1. Viertel gesamt", unit: "Punkte", points: pts((g) => (g.q1For === null || g.q1Against === null ? null : g.q1For + g.q1Against)) },
  ].filter((m) => m.points.length);
}

function TeamProfile({ data, team, onBack, onOpenPlayer }: { data: NflSnapshot; team: TeamForm; onBack: () => void; onOpenPlayer: (id: string) => void }) {
  const [venue, setVenue] = useState<"alle" | "heim" | "auswaerts">("alle");
  const [range, setRange] = useState<5 | 10>(10);
  const games = team.games.filter((g) => venue === "alle" || (venue === "heim" ? g.home : !g.home)).slice(0, range);
  const next = nextGameOf(data, team.team.id);
  const w = games.filter((g) => g.pointsFor > g.pointsAgainst).length;
  const st = data.standings?.find((x) => x.team.id === team.team.id);
  // Touchdown-Scorer fürs nächste Spiel (tippbar) – statt Yards, die man nicht tippen kann
  const tdPicks = useMemo(() => {
    if (!next) return [];
    return (nflScorers(data, 0, 99)[next.eventId] ?? []).filter((p) => p.team === team.team.abbreviation).slice(0, 8);
  }, [data, next, team.team.abbreviation]);
  const tdSeason = (data.players ?? []).filter((p) => p.teamId === team.team.id && p.rushTd + p.recTd > 0)
    .sort((a, b) => (b.rushTd + b.recTd) / Math.max(1, b.gamesPlayed) - (a.rushTd + a.recTd) / Math.max(1, a.gamesPlayed)).slice(0, 8);
  const tiles: [string, string][] = [
    ["Spiele", `${games.length}`],
    ["Siege-Niederl.", `${w}-${games.length - w}`],
    ["Punkte Ø", fmtNum(avgOf(games.map((g) => g.pointsFor)))],
    ["Gegenpunkte Ø", fmtNum(avgOf(games.map((g) => g.pointsAgainst)))],
    ["Über 44,5", `${pctOfList(games.map((g) => g.pointsFor + g.pointsAgainst > 44.5)) ?? "–"} %`],
    ["1. Halbzeit Ø", fmtNum(avgOf(games.map((g) => g.h1For)))],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={backBtn}>← Alle Teams</button>
      <section style={{ ...box, display: "flex", alignItems: "center", gap: 14 }}>
        <Logo src={team.team.logo} name={team.team.name} size={64} />
        <div>
          <div style={eyebrow}>Teamprofil</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 24 }}>{team.team.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "team", sport: "nfl", id: team.team.id, name: team.team.name, image: team.team.logo }} /></div>
          <div style={{ fontSize: 12, color: C.muted }}>Bilanz {team.record ?? "–"}{st ? ` · Platz ${st.rank} der Liga${st.group ? ` · ${st.group}` : ""}` : ""}</div>
          <div style={{ marginTop: 6 }}><FormChips form={team} /></div>
        </div>
      </section>
      <section style={box}>
        <div style={eyebrow}>Statistiken</div>
        <div style={{ display: "flex", gap: 6, margin: "10px 0 6px" }}>
          <button type="button" style={{ ...chipStyle(venue === "alle"), flex: 1 }} onClick={() => setVenue("alle")}>Alle</button>
          <button type="button" style={{ ...chipStyle(venue === "heim"), flex: 1 }} onClick={() => setVenue("heim")}>Heim</button>
          <button type="button" style={{ ...chipStyle(venue === "auswaerts"), flex: 1 }} onClick={() => setVenue("auswaerts")}>Auswärts</button>
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          <button type="button" style={{ ...chipStyle(range === 5), flex: 1 }} onClick={() => setRange(5)}>Letzte 5</button>
          <button type="button" style={{ ...chipStyle(range === 10), flex: 1 }} onClick={() => setRange(10)}>Letzte 10</button>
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
        favLine={(m, dir, line) => ["for", "against", "total"].includes(m.key) ? { kind: "line", target: "team", sport: "nfl", id: team.team.id, name: team.team.name, image: team.team.logo, stat: m.key, statLabel: m.label, unit: `Punkte ${m.key === "for" ? "erzielt" : m.key === "against" ? "kassiert" : "gesamt"}`, line, dir } : null}
        eyebrow="PUNKTE-VERLAUF"
        title={(m) => `${m.label} · letzte Spiele`}
        metrics={teamMetrics(data, team.games)}
        leg={next ? (m, dir, line, rate) => legFor(next, `NFL:${next.eventId}:team:${team.team.id}:${m.key}:${dir}:${line}`,
          `${["for", "against"].includes(m.key) ? `${team.team.name} ` : ""}${m.label}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")}`, rate, teamLineSpec(m.key, next.home.team.id === team.team.id, dir, line)) : undefined}
      />
      {next && (<section style={{ display: "flex", flexDirection: "column", gap: 6 }}><div style={eyebrow}>Nächstes Spiel</div><MatchCard match={next} /></section>)}
      {tdPicks.length > 0 ? (
        <section style={{ ...box, padding: "4px 14px 10px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ ...eyebrow, padding: "10px 0 0" }}>Touchdown-Scorer · nächstes Spiel</div>
          {tdPicks.map((p) => <PickRow key={p.playerId} pick={p} onOpenPlayer={onOpenPlayer} />)}
        </section>
      ) : tdSeason.length > 0 && (
        <section style={{ ...box, padding: "4px 14px" }}>
          <div style={{ ...eyebrow, padding: "10px 0 4px" }}>Touchdown-Scorer · Saison</div>
          {tdSeason.map((p, i) => (
            <button type="button" key={p.id} onClick={() => onOpenPlayer(p.id)}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", background: "none", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, color: C.text, cursor: "pointer", textAlign: "left" }}>
              <span style={{ width: 30, color: C.muted, fontWeight: 800, fontSize: 12 }}>{p.position}</span>
              <span style={{ flex: 1, minWidth: 0, fontWeight: 800 }}>{p.name}</span>
              <span style={{ color: C.gold, fontWeight: 800, fontSize: 13 }}>{p.rushTd + p.recTd} TDs in {p.gamesPlayed} Sp.</span>
              <span style={{ color: C.gold }}>›</span>
            </button>
          ))}
          <div style={{ fontSize: 11, color: C.muted, padding: "0 0 10px" }}>Kein anstehendes Spiel – Tippen geht, sobald das nächste Spiel feststeht.</div>
        </section>
      )}
      <section style={{ ...box, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Letzte Spiele</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <tbody>
            {games.map((g) => (
              <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 8, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: "8px 4px" }}>{g.home ? "vs" : "@"} {g.opponent}</td>
                <td style={{ padding: "8px 4px", textAlign: "right", fontWeight: 800, color: g.pointsFor > g.pointsAgainst ? C.win : C.loss }}>{g.pointsFor}:{g.pointsAgainst}</td>
                <td style={{ padding: 8, textAlign: "right", color: C.muted }}>1. HZ: {g.h1For === null ? "–" : `${g.h1For}:${g.h1Against}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function TeamsList({ data, teamId, setTeamId, onBack, onOpenPlayer }: { data: NflSnapshot; teamId: string | null; setTeamId: (id: string | null) => void; onBack: () => void; onOpenPlayer: (id: string) => void }) {
  const selected = teamId ? teamFormOf(data, teamId) : null;
  if (selected) return <TeamProfile data={data} team={selected} onBack={onBack} onOpenPlayer={onOpenPlayer} />;
  const standings = data.standings ?? [];
  const rows = standings.length
    ? standings.map((st) => ({ team: st.team, rank: st.rank, record: `${st.wins}-${st.losses}${st.ties ? `-${st.ties}` : ""}`, diff: st.pointsFor - st.pointsAgainst, form: teamFormOf(data, st.team.id) }))
    : teamsOf(data).map((f, i) => ({ team: f.team, rank: i + 1, record: f.record ?? "–", diff: null as number | null, form: f }));
  return (
    <section style={{ ...box, padding: "4px 14px" }}>
      <div style={{ display: "flex", gap: 10, padding: "10px 0 6px", fontSize: 11, color: C.muted, fontWeight: 700 }}>
        <span style={{ width: 24 }}>#</span><span style={{ flex: 1 }}>Team</span><span style={{ width: 56, textAlign: "right" }}>Bilanz</span><span style={{ width: 44, textAlign: "right" }}>+/-</span>
      </div>
      {rows.map((r) => (
        <button type="button" key={r.team.id} onClick={() => setTeamId(r.team.id)}
          style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", background: "none", border: 0, borderTop: `1px solid ${C.border}`, color: C.text, cursor: "pointer", textAlign: "left" }}>
          <span style={{ width: 24, color: C.muted, fontWeight: 800 }}>{r.rank}</span>
          <Logo src={r.team.logo} name={r.team.name} size={26} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.team.name}</b>
            {r.form && <FormChips form={r.form} />}
          </span>
          <span style={{ width: 56, textAlign: "right", fontWeight: 800 }}>{r.record}</span>
          <span style={{ width: 44, textAlign: "right", color: r.diff === null ? C.muted : r.diff >= 0 ? C.win : C.loss, fontWeight: 700 }}>{r.diff === null ? "–" : r.diff > 0 ? `+${r.diff}` : r.diff}</span>
        </button>
      ))}
    </section>
  );
}

type PGame = NflPlayerGame;
const isPasser = (p: NflPlayer) => p.position === "QB";
const isRusher = (p: NflPlayer) => p.position === "RB" || p.position === "FB";
function cardStats(p: NflPlayer): [string, string][] {
  const gp = p.gamesPlayed || 1;
  if (isPasser(p)) return [["PASS-YDS/SP.", fmtNum(p.passYds / gp)], ["PASS-TD", `${p.passTd}`], ["LAUF-YDS/SP.", fmtNum(p.rushYds / gp)]];
  if (isRusher(p)) return [["LAUF-YDS/SP.", fmtNum(p.rushYds / gp)], ["TD", `${p.rushTd + p.recTd}`], ["FANG-YDS/SP.", fmtNum(p.recYds / gp)]];
  return [["CATCHES/SP.", fmtNum(p.receptions / gp)], ["FANG-YDS/SP.", fmtNum(p.recYds / gp)], ["TD", `${p.recTd + p.rushTd}`]];
}
function playerMetrics(p: NflPlayer): ChartMetric[] {
  const pts = (f: (g: PGame) => number | null) => p.games.flatMap((g) => { const v = f(g); return v === null ? [] : [{ id: g.eventId, date: g.date, value: v, home: g.home, logo: g.opponentLogo, without: g.without }]; });
  const td = (g: PGame) => (g.rushTd ?? 0) + (g.recTd ?? 0);
  const all: ChartMetric[] = isPasser(p) ? [
    { key: "passYds", label: "Pass-Yards", unit: "Passing Yards", points: pts((g) => g.passYds) },
    { key: "passTd", label: "Pass-TDs", unit: "Passing TDs", points: pts((g) => g.passTd) },
    { key: "cmp", label: "Pässe angek.", unit: "angekommene Pässe", points: pts((g) => g.completions) },
    { key: "rushYds", label: "Lauf-Yards", unit: "Rushing Yards", points: pts((g) => g.rushYds) },
    { key: "int", label: "Interceptions", unit: "Interceptions", points: pts((g) => g.interceptions) },
  ] : isRusher(p) ? [
    { key: "rushYds", label: "Lauf-Yards", unit: "Rushing Yards", points: pts((g) => g.rushYds) },
    { key: "rushAtt", label: "Läufe", unit: "Läufe", points: pts((g) => g.rushAtt) },
    { key: "rushRec", label: "Lauf+Fang-Yds", unit: "Rushing + Receiving Yards", points: pts((g) => (g.rushYds ?? 0) + (g.recYds ?? 0)) },
    { key: "rec", label: "Catches", unit: "Catches", points: pts((g) => g.receptions) },
    { key: "td", label: "Touchdowns", unit: "Touchdowns", points: pts(td) },
  ] : [
    { key: "recYds", label: "Fang-Yards", unit: "Receiving Yards", points: pts((g) => g.recYds) },
    { key: "rec", label: "Catches", unit: "Catches", points: pts((g) => g.receptions) },
    { key: "tgt", label: "Anspiele", unit: "Anspiele", points: pts((g) => g.targets) },
    { key: "td", label: "Touchdowns", unit: "Touchdowns", points: pts(td) },
  ];
  return all.filter((m) => m.points.some((x) => x.value > 0));
}

function PlayerProfile({ data, player, onBack, onOpenTeam }: { data: NflSnapshot; player: NflPlayer; onBack: () => void; onOpenTeam: (id: string) => void }) {
  const next = nextGameOf(data, player.teamId);
  const team = teamFormOf(data, player.teamId);
  const opp = next ? (next.home.team.id === player.teamId ? next.away : next.home) : undefined;
  const allPa = Object.values(data.teamGames ?? {}).flat().map((g) => g.pointsAgainst);
  const leaguePa = allPa.length ? allPa.reduce((a, b) => a + b, 0) / allPa.length : 22;
  const factor = opp?.avgAgainst ? Math.min(1.3, Math.max(0.75, opp.avgAgainst / leaguePa)) : 1;
  const gp = player.gamesPlayed || 1;
  const recent = player.games.slice(0, 5);
  const blend = (f: (g: PGame) => number | null, season: number) =>
    (0.6 * (recent.length ? recent.reduce((a, g) => a + (f(g) ?? 0), 0) / recent.length : 0) + 0.4 * (season / gp)) * factor;
  const tdPer = blend((g) => (g.rushTd ?? 0) + (g.recTd ?? 0), player.rushTd + player.recTd);
  const proj: [string, string][] = isPasser(player)
    ? [["Pass-Yds", fmtNum(blend((g) => g.passYds, player.passYds))], ["Pass-TD", fmtNum(blend((g) => g.passTd, player.passTd))], ["Lauf-Yds", fmtNum(blend((g) => g.rushYds, player.rushYds))]]
    : isRusher(player)
      ? [["Lauf-Yds", fmtNum(blend((g) => g.rushYds, player.rushYds))], ["Fang-Yds", fmtNum(blend((g) => g.recYds, player.recYds))], ["TD-Chance", `${Math.round((1 - Math.exp(-tdPer)) * 100)} %`]]
      : [["Catches", fmtNum(blend((g) => g.receptions, player.receptions))], ["Fang-Yds", fmtNum(blend((g) => g.recYds, player.recYds))], ["TD-Chance", `${Math.round((1 - Math.exp(-tdPer)) * 100)} %`]];
  const tiles: [string, string][] = isPasser(player)
    ? [["Spiele", `${player.gamesPlayed}`], ["Pass-Yds gesamt", player.passYds.toLocaleString("de-DE")], ["Pass-TD", `${player.passTd}`], ["Lauf-Yds", player.rushYds.toLocaleString("de-DE")]]
    : isRusher(player)
      ? [["Spiele", `${player.gamesPlayed}`], ["Lauf-Yds gesamt", player.rushYds.toLocaleString("de-DE")], ["Touchdowns", `${player.rushTd + player.recTd}`], ["Catches", `${player.receptions}`]]
      : [["Spiele", `${player.gamesPlayed}`], ["Fang-Yds gesamt", player.recYds.toLocaleString("de-DE")], ["Touchdowns", `${player.recTd + player.rushTd}`], ["Catches", `${player.receptions}`]];
  const cols: [string, (g: PGame) => string][] = isPasser(player)
    ? [["Pass", (g) => `${g.completions ?? "–"}`], ["Yds", (g) => `${g.passYds ?? "–"}`], ["TD", (g) => `${g.passTd ?? "–"}`], ["INT", (g) => `${g.interceptions ?? "–"}`], ["Lauf", (g) => `${g.rushYds ?? "–"}`]]
    : isRusher(player)
      ? [["Läufe", (g) => `${g.rushAtt ?? "–"}`], ["Yds", (g) => `${g.rushYds ?? "–"}`], ["Rec", (g) => `${g.receptions ?? "–"}`], ["Fang", (g) => `${g.recYds ?? "–"}`], ["TD", (g) => `${(g.rushTd ?? 0) + (g.recTd ?? 0)}`]]
      : [["Ziel", (g) => `${g.targets ?? "–"}`], ["Rec", (g) => `${g.receptions ?? "–"}`], ["Yds", (g) => `${g.recYds ?? "–"}`], ["TD", (g) => `${(g.recTd ?? 0) + (g.rushTd ?? 0)}`]];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={backBtn}>← Alle Spieler</button>
      <section style={{ ...box, display: "flex", alignItems: "center", gap: 14, borderLeft: `4px solid ${C.gold}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={player.headshot || headshot(player.id)} alt="" width={88} height={88} style={{ width: 88, height: 88, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `3px solid ${C.gold}` }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
        <div style={{ minWidth: 0 }}>
          <div style={eyebrow}>Spielerprofil · {player.position}</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 24, textTransform: "uppercase" }}>{player.name}</h2>
          <div style={{ margin: "6px 0" }}><FavStar fav={{ kind: "player", sport: "nfl", id: player.id, name: player.name, teamId: player.teamId, team: player.teamAbbreviation, image: player.headshot || headshot(player.id) }} /></div>
          <button type="button" onClick={() => onOpenTeam(player.teamId)} style={{ background: "none", border: 0, color: C.gold, padding: 0, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
            <Logo src={team?.team.logo} name={team?.team.name ?? ""} size={20} />{team?.team.name ?? player.teamAbbreviation} ›
          </button>
        </div>
      </section>
      <AthleteBioCard sport="nfl" id={player.id} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {tiles.map(([l, v]) => (
          <div key={l} style={{ background: C.soft, borderRadius: 12, padding: "10px 12px", border: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 12, color: C.muted }}>{l}</div>
            <div style={{ fontSize: 24, fontWeight: 900 }}>{v}</div>
          </div>
        ))}
      </div>
      {next && opp && (
        <section style={{ ...box, border: `1px solid ${C.gold}` }}>
          <div style={eyebrow}>Prognose nächstes Spiel</div>
          <div style={{ fontSize: 13, color: C.muted, margin: "4px 0 10px" }}>{next.home.team.id === player.teamId ? "vs" : "@"} {opp.team.name} · {dayLabel(next.date)} {timeLabel(next.date)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
            {proj.map(([l, v]) => (
              <div key={l} style={{ background: C.soft, borderRadius: 10, padding: "8px 6px", textAlign: "center" }}>
                <div style={{ fontSize: 11, color: C.muted }}>{l}</div>
                <div style={{ fontSize: 20, fontWeight: 900, color: C.gold }}>{v}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 11, color: C.muted }}>60 % letzte 5 Spiele + 40 % Saisonschnitt, angepasst an die Gegenpunkte des Gegners.</p>
        </section>
      )}
      <ThresholdChart
        favLine={(m, dir, line) => PLAYER_STATS.nfl[m.key] ? { kind: "line", target: "player", sport: "nfl", id: player.id, name: player.name, teamId: player.teamId, team: player.teamAbbreviation, image: player.headshot || headshot(player.id), stat: m.key, statLabel: m.label, unit: m.unit, line, dir } : null}
        eyebrow="LEISTUNGSVERLAUF"
        title={(m) => `${m.label} der letzten Spiele`}
        metrics={playerMetrics(player)}
        leg={next ? (m, dir, line, rate) => legFor(next, `NFL:${next.eventId}:player:${player.id}:${m.key}:${dir}:${line}`,
          `${player.name}: ${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}`, rate, playerLineSpec("nfl", player.id, m.key, dir, line), { playerId: player.id, image: player.headshot || headshot(player.id), market: player.name, pick: `${dir === "OVER" ? "Über" : "Unter"} ${line.toLocaleString("de-DE")} ${m.unit}` }) : undefined}
      />
      <section style={{ ...box, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Spielprotokoll</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.muted, fontSize: 10 }}>
              <th style={{ textAlign: "left", padding: 6, fontWeight: 600 }}>Datum</th>
              <th style={{ textAlign: "left", padding: 6, fontWeight: 600 }}>Gegner</th>
              {cols.map(([h]) => <th key={h} style={{ textAlign: "right", padding: 6, fontWeight: 600 }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {player.games.map((g) => (
              <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 6, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: 6, whiteSpace: "nowrap" }}>{g.home ? "vs" : "@"} {g.opponentAbbreviation}</td>
                {cols.map(([h, f]) => <td key={h} style={{ padding: 6, textAlign: "right", fontWeight: 700 }}>{f(g)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function PlayersList({ data, playerId, setPlayerId, onBack, onOpenTeam }: { data: NflSnapshot; playerId: string | null; setPlayerId: (id: string | null) => void; onBack: () => void; onOpenTeam: (id: string) => void }) {
  const players = data.players ?? [];
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("");
  const [pos, setPos] = useState("Alle");
  const [limit, setLimit] = useState(30);
  const selected = playerId ? players.find((p) => p.id === playerId) : undefined;
  if (selected) return <PlayerProfile data={data} player={selected} onBack={onBack} onOpenTeam={onOpenTeam} />;
  if (!players.length) return <LeadersList data={data} />;
  const teams = Array.from(new Map(players.map((p) => [p.teamId, teamFormOf(data, p.teamId)?.team ?? { id: p.teamId, name: p.teamAbbreviation }])).values())
    .sort((a, b) => a.name.localeCompare(b.name));
  const q = search.trim().toLowerCase();
  const list = players.filter((p) => (!team || p.teamId === team) && (pos === "Alle" || p.position === pos || (pos === "RB" && p.position === "FB"))
    && (!q || p.name.toLowerCase().includes(q) || p.teamAbbreviation.toLowerCase().includes(q)));
  const logoOf = (id: string) => teamFormOf(data, id)?.team.logo;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={{ ...box, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: C.muted }}>Spieler suchen und Profil öffnen.</span>
          <span style={{ background: "#3a1414", color: C.gold, borderRadius: 999, padding: "4px 12px", fontWeight: 800 }}>{list.length} Spieler</span>
        </div>
        <input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(30); }} placeholder="Spieler oder Team suchen …" aria-label="Spieler suchen"
          style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 16, padding: "0 14px" }} />
        <select value={team} onChange={(e) => { setTeam(e.target.value); setLimit(30); }} aria-label="Team auswählen"
          style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 16, padding: "0 12px" }}>
          <option value="">Alle Teams</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <div style={{ display: "flex", gap: 6 }}>
          {["Alle", "QB", "RB", "WR", "TE"].map((x) => <button type="button" key={x} style={{ ...chipStyle(pos === x), flex: 1, padding: 0 }} onClick={() => { setPos(x); setLimit(30); }}>{x}</button>)}
        </div>
      </section>
      {list.slice(0, limit).map((p) => (
        <button type="button" key={p.id} onClick={() => { setPlayerId(p.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}
          style={{ ...box, borderLeft: `4px solid ${C.gold}`, textAlign: "left", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.headshot || headshot(p.id)} alt="" width={72} height={72} loading="lazy"
              style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `3px solid ${C.gold}` }}
              onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 22, fontWeight: 900, textTransform: "uppercase" }}>{p.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.muted }}><Logo src={logoOf(p.teamId)} name={p.teamAbbreviation} size={20} />{p.teamAbbreviation} · {p.position}</div>
            </div>
            <span style={{ color: C.gold, fontSize: 22 }}>›</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", textAlign: "center", borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
            {cardStats(p).map(([l, v], i) => (
              <div key={l}><div style={{ fontSize: 11, color: C.muted }}>{l}</div><div style={{ fontSize: 22, fontWeight: 900, color: i === 0 ? C.gold : C.text }}>{v}</div></div>
            ))}
          </div>
          <span style={{ color: C.muted, fontWeight: 700 }}>Spielerprofil öffnen ›</span>
        </button>
      ))}
      {list.length > limit && <button type="button" onClick={() => setLimit(limit + 30)} style={{ ...chipStyle(false), minHeight: 48 }}>Mehr anzeigen</button>}
      {list.length === 0 && <p style={{ color: C.muted }}>Kein Spieler gefunden.</p>}
    </div>
  );
}

/** Notlösung, solange das neue Datenpaket noch keine Spielerprotokolle hat */
function LeadersList({ data }: { data: NflSnapshot }) {
  const leaders: Leader[] = data.leaders ?? [];
  return (
    <section style={{ ...box, padding: "4px 14px" }}>
      {leaders.slice(0, 40).map((l, i) => (
        <div key={l.playerId + l.category} style={{ display: "flex", gap: 10, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : 0 }}>
          <span style={{ flex: 1 }}><b>{l.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>{l.team} · {l.category}</span></span>
          <b style={{ color: C.gold }}>{l.value}</b>
        </div>
      ))}
    </section>
  );
}

export default function NflDashboard() {
  const [data, setData] = useState<NflSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("overview");
  const [teamId, setTeamId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const deep = useDeepLink();
  useEffect(() => {
    if (deep?.team) { setTeamId(deep.team); setView("statistics"); }
    else if (deep?.player) { setPlayerId(deep.player); setView("players"); }
  }, [deep]);
  useBackNavigation("nfl-view", view, setView, "overview");
  const backToTeams = useBackNavigation("nfl-team", teamId, setTeamId, null);
  const backToPlayers = useBackNavigation("nfl-player", playerId, setPlayerId, null);
  const [live, setLive] = useState<Record<string, LiveGame>>({});
  const slip = useSportSlip("nfl");

  useEffect(() => {
    fetch("/api/nfl", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Daten konnten nicht geladen werden.");
        // Spiele, die schon länger als 3 Std. laufen, sind vorbei – nicht mehr als „anstehend“ zeigen
        const snap = json as NflSnapshot;
        setData({ ...snap, games: snap.games.filter((m) => new Date(m.date).getTime() > Date.now() - 3 * 3600000) });
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
    fetch("/api/sport-live?sport=nfl", { cache: "no-store" }).then((r) => r.json()).then((json) => setLive(toLiveMap(json.events ?? []))).catch(() => undefined);
  }, []);

  const openPlayer = (id: string) => { setPlayerId(id); setView("players"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const scorers = useMemo(() => (data ? nflScorers(data) : {}), [data]);
  const teamLogos = useMemo(() => {
    const map = new Map<string, { name: string; abbr?: string; logo?: string; sport?: string }>();
    for (const m of data?.games ?? []) for (const t of [m.home.team, m.away.team]) map.set(t.name, { sport: "NFL", name: t.name, abbr: t.abbreviation, logo: t.logo || `https://a.espncdn.com/i/teamlogos/nfl/500/${t.abbreviation.toLowerCase()}.png` });
    return rememberTeamLogos([...map.values()]);
  }, [data]);
  const matchupGames = useMemo((): MatchupGame[] => {
    if (!data) return [];
    const teamOf = (f: UpcomingMatch["home"]): MatchupTeam => ({
      id: f.team.id, name: f.team.name, abbr: f.team.abbreviation, logo: f.team.logo, record: f.record,
      form: f.games.map((g) => ({ eventId: g.eventId, date: g.date, opponent: g.opponent, home: g.home, for: g.pointsFor, against: g.pointsAgainst })),
    });
    return data.games.map((m) => {
      const p = data.projections?.find((x) => x.eventId === m.eventId);
      return {
        eventId: m.eventId, date: m.date, home: teamOf(m.home), away: teamOf(m.away),
        projection: p ? { home: p.homePoints, away: p.awayPoints, homeWin: p.homeWin, awayWin: p.awayWin } : undefined,
        odds: m.odds ? { provider: m.odds.provider, home: m.odds.home, away: m.odds.away, line: m.odds.overUnder, over: m.odds.over, under: m.odds.under } : undefined,
        tips: candidatesFor(m).map((c) => ({ leg: c.leg, p: c.p, games: c.rate.games })),
        meta: metaOf(m), groups: groupsFor(m),
        extra: <ScorerPicks eventId={m.eventId} title="Touchdown-Prognose" />,
      };
    });
  }, [data]);
  const projections = useMemo(() => Object.fromEntries((data?.projections ?? []).map((p) => [p.eventId, p])), [data]);
  const go = (v: View) => { setView(v); if (v === "statistics" && v !== view) setTeamId(null); if (v === "players" && v !== view) setPlayerId(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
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
    const stars = (data?.players ?? []).filter((p) => ids.has(p.teamId)).slice(0, 6);
    if (stars.length) return stars.map((p) => ({ id: p.id, name: p.name, team: p.teamAbbreviation }));
    const leaders = (data?.leaders ?? []).filter((l) => ids.has(l.teamId));
    const first = leaders[0]?.category;
    const seen = new Set<string>();
    return leaders.filter((l) => l.category === first).sort((a, b) => b.numeric - a.numeric)
      .filter((l) => (seen.has(l.playerId) ? false : (seen.add(l.playerId), true))).slice(0, 6)
      .map((l) => ({ id: l.playerId, name: l.name, team: l.teamAbbreviation }));
  }, [data, soon]);
  const slipsForOverview = slip.saved.map((x) => ({ createdAt: x.createdAt, stake: x.stake, status: x.status, picks: x.legs.map((l) => ({ odds: l.odds })) }));

  return (
    <SportNavContext.Provider value={{ openPlayer, openTeam }}>
    <ScorerContext.Provider value={scorers}>
    <ProjectionContext.Provider value={projections}>
    <SlipScopeProvider scope="nfl">
    <SportShell sport="nfl" sportName="NFL" nav={NAV} active={view} onChange={go} titles={TITLES}
      dayInfo={data ? `${soon.length} Spiele in 24 Std.` : "Lädt …"}>
      {error && <p style={{ color: C.loss }}>{error}</p>}
      {!data && !error && <p style={{ color: C.muted }}>Lade Daten …</p>}
      {data && (
        <>
          {view === "overview" && (
            <Overview games={games} live={live} slips={slipsForOverview} kombiCount={slip.legs.length}
              teamCount={teamsOf(data).length} recent={[]} spotlight={heroes}
              onNavigate={(t) => go(t as View)} onOpenRecent={(item) => { if (item.kind === "player") openPlayer(String(item.id)); }}
              config={{
                title: "NFL",
                tagline: "DER SPIELTAG DER GIGANTEN",
                heroesTitle: "DIE STARS DES SPIELTAGS",
                logoOf: (abbr) => (abbr ? logos[abbr.toUpperCase()] ?? "" : ""),
                headshotOf: (id) => `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png`,
                nextLabel: (date) => {
                  const d = date ? new Date(date) : null;
                  const today = new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
                  return d && d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) === today ? "Heute" : "Nächstes";
                },
              }}
            />
          )}
          {view === "live" && <SportLive sport="nfl" onEvents={(events) => setLive(toLiveMap(events))} />}
          {view === "matchups" && (
            <>
              <SportSlateTools options={{ sport: "nfl", title: "NFL-SPIELTAG", heading: "NFL-Spieltag", hashtags: "#nfl #americanfootball #footballdeutschland #sportwetten", filePrefix: "nfl-spieltag" }}
                games={data.games.flatMap((m): SlateGame[] => { const p = data.projections?.find((x) => x.eventId === m.eventId); return p ? [{ id: m.eventId, date: m.date, home: { abbreviation: m.home.team.abbreviation, name: m.home.team.name }, away: { abbreviation: m.away.team.abbreviation, name: m.away.team.name }, homeWin: p.homeWin, awayWin: p.awayWin, homeScore: p.homePoints, awayScore: p.awayPoints }] : []; })}
                candidates={data.games.flatMap((m) => candidatesFor(m).map((c): TipCandidate => ({ leg: c.leg, p: c.p, games: c.rate.games, date: m.date })))} />
              <SportMatchups games={matchupGames} sport="nfl" favSport="nfl" unit="Punkte" onOpenTeam={openTeam} />
            </>
          )}
          {view === "combined" && (
            <SportKombi onSaved={() => go("slips")} onOpenPlayer={openPlayer} teams={teamLogos} />
          )}
          {view === "statistics" && <TeamsList data={data} teamId={teamId} setTeamId={setTeamId} onBack={backToTeams} onOpenPlayer={openPlayer} />}
          {view === "players" && <PlayersList data={data} playerId={playerId} setPlayerId={setPlayerId} onBack={backToPlayers} onOpenTeam={openTeam} />}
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
