"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip, SlipContent } from "@/components/sport/SportSlip";
import SportShell from "@/components/sport/SportShell";
import SportLive from "@/components/sport/SportLive";
import { useSportSlip } from "@/components/sport/useSportSlip";
import Overview from "@/components/courtvision/Overview";
import type { LiveGame } from "@/components/courtvision/LiveCenter";
import type { LiveEvent } from "@/app/api/sport-live/route";
import type { NbaGame } from "@/lib/nba/types";
import { LayoutDashboard, Radio, Swords, Layers3, BarChart3, Users, Trophy } from "lucide-react";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { NhlLeader as Leader, NhlMarketKey as MarketKey, NhlRate as Rate, NhlSnapshot, NhlTeamForm as TeamForm, NhlUpcomingGame as UpcomingMatch } from "@/lib/nhl/types";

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

function groupsFor(m: UpcomingMatch): BoardGroup[] {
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
      { text: m.home.team.abbreviation || hn, rate: rateOf(H.map((g) => g.goalsFor > g.goalsAgainst)), odds: o?.home },
      { text: m.away.team.abbreviation || an, rate: rateOf(A.map((g) => g.goalsFor > g.goalsAgainst)), odds: o?.away },
    ] },
    { title: "3-Weg (reguläre Spielzeit)", columns: 3, options: [
      { text: `1 · ${m.home.team.abbreviation}`, rate: rateOf(H.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor > g.regAgainst))) },
      { text: "X", rate: rateOf(both.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor === g.regAgainst))) },
      { text: `2 · ${m.away.team.abbreviation}`, rate: rateOf(A.map((g) => (g.regFor === null || g.regAgainst === null ? null : g.regFor > g.regAgainst))) },
    ] },
    ladder("Tore Gesamt (inkl. Verlängerung)", both.map((g) => g.goalsFor + g.goalsAgainst), [3.5, 4.5, 5.5, 6.5, 7.5, 8.5], { line: o?.overUnder, over: o?.over, under: o?.under }, { maxUnder: 8.5 }),
    ladder("Tore Gesamt (reguläre Spielzeit)", both.map(reg), [3.5, 4.5, 5.5, 6.5, 7.5]),
    ladder(`${hn} Tore`, H.map((g) => g.goalsFor), [1.5, 2.5, 3.5, 4.5], undefined, { maxUnder: 4.5 }),
    ladder(`${an} Tore`, A.map((g) => g.goalsFor), [1.5, 2.5, 3.5, 4.5]),
    yesNo("Beide Teams treffen", both.map((g) => g.goalsFor >= 1 && g.goalsAgainst >= 1)),
    yesNo("Beide Teams treffen 2+ Tore", both.map((g) => g.goalsFor >= 2 && g.goalsAgainst >= 2)),
    yesNo("Beide Teams treffen 3+ Tore", both.map((g) => g.goalsFor >= 3 && g.goalsAgainst >= 3)),
    ladder("1. Drittel Tore", both.map(p1), [0.5, 1.5, 2.5], undefined, { maxUnder: 2.5 }),
    { title: "1. Drittel Ergebnis", columns: 3, options: [
      { text: `1 · ${m.home.team.abbreviation}`, rate: rateOf(H.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For > g.p1Against))) },
      { text: "X", rate: rateOf(both.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For === g.p1Against))) },
      { text: `2 · ${m.away.team.abbreviation}`, rate: rateOf(A.map((g) => (g.p1For === null || g.p1Against === null ? null : g.p1For > g.p1Against))) },
    ] },
    ladder(`${hn} Tore 1. Drittel`, H.map((g) => g.p1For), [0.5, 1.5], undefined, { maxUnder: 0.5 }),
    ladder(`${an} Tore 1. Drittel`, A.map((g) => g.p1For), [0.5, 1.5], undefined, { maxUnder: 0.5 }),
    { title: "Puck Line", options: [
      { text: `${m.home.team.abbreviation} −1,5`, rate: rateOf(H.map((g) => g.goalsFor - g.goalsAgainst >= 2)), odds: puck("home", -1.5) },
      { text: `${m.home.team.abbreviation} +1,5`, rate: rateOf(H.map((g) => g.goalsAgainst - g.goalsFor < 2)), odds: puck("home", 1.5) },
      { text: `${m.away.team.abbreviation} −1,5`, rate: rateOf(A.map((g) => g.goalsFor - g.goalsAgainst >= 2)), odds: puck("away", -1.5) },
      { text: `${m.away.team.abbreviation} +1,5`, rate: rateOf(A.map((g) => g.goalsAgainst - g.goalsFor < 2)), odds: puck("away", 1.5) },
    ] },
  ];
  return groups.filter((g) => g.options.some((x) => x.rate));
}

type Candidate = { match: UpcomingMatch; label: string; team?: string; rate: Rate; p: number; odds?: number; leg: SlipLeg };

function candidatesFor(match: UpcomingMatch): Candidate[] {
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
        const r = m.goalsFor > m.goalsAgainst ? "S" : "N";
        const bg = r === "S" ? "#17402a" : "#47191a";
        const fg = r === "S" ? C.win : C.loss;
        return <span key={m.eventId} title={`${m.opponent} ${m.goalsFor}:${m.goalsAgainst}${m.decidedIn ? " " + m.decidedIn : ""}`} style={{ width: 20, height: 20, borderRadius: 5, background: bg, color: fg, fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>{r}</span>;
      })}
    </span>
  );
}

function MatchCard({ match, initiallyOpen = false }: { match: UpcomingMatch; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [history, setHistory] = useState<"home" | "away" | null>(null);
  const o = match.odds;
  const cell = { padding: "8px 6px", textAlign: "right" as const, fontWeight: 800 };

  return (
    <article style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: "100%", background: "none", border: 0, color: C.text, textAlign: "left", padding: 12, cursor: "pointer", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted, fontWeight: 700 }}>
          <span>NHL · {dayLabel(match.date)}</span><span>{timeLabel(match.date)}</span>
        </div>
        {(["home", "away"] as const).map((side) => (
          <div key={side} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Logo src={match[side].team.logo} name={match[side].team.name} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{match[side].team.name}{match[side].record ? <span style={{ fontWeight: 400, fontSize: 11, color: C.muted }}> · {match[side].record}</span> : null}</span>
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

function TeamProfile({ data, team, onBack }: { data: NhlSnapshot; team: TeamForm; onBack: () => void }) {
  const [venue, setVenue] = useState<"alle" | "heim" | "auswaerts">("alle");
  const [range, setRange] = useState<5 | 10>(10);
  const games = team.games.filter((g) => venue === "alle" || (venue === "heim" ? g.home : !g.home)).slice(0, range);
  const next = data.games.find((m) => m.home.team.id === team.team.id || m.away.team.id === team.team.id);
  const w = games.filter((g) => g.goalsFor > g.goalsAgainst).length;
  const tiles: [string, string][] = [
    ["Spiele", `${games.length}`],
    ["Siege-Niederl.", `${w}-${games.length - w}`],
    ["Tore Ø", fmtNum(avgOf(games.map((g) => g.goalsFor)))],
    ["Gegentore Ø", fmtNum(avgOf(games.map((g) => g.goalsAgainst)))],
    ["Über 5,5", `${pctOfList(games.map((g) => g.goalsFor + g.goalsAgainst > 5.5)) ?? "–"} %`],
    ["1. Drittel Ø", fmtNum(avgOf(games.map((g) => g.p1For)))],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" onClick={onBack} style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" }}>← Alle Teams</button>
      <section style={{ ...box, display: "flex", alignItems: "center", gap: 14 }}>
        <Logo src={team.team.logo} name={team.team.name} size={56} />
        <div>
          <div style={eyebrow}>Teamprofil</div>
          <h2 style={{ margin: "2px 0 4px", fontSize: 24 }}>{team.team.name}</h2>
          <div style={{ fontSize: 12, color: C.muted }}>Bilanz {team.record ?? "–"}</div>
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
      {next && (<section style={{ display: "flex", flexDirection: "column", gap: 6 }}><div style={eyebrow}>Nächstes Spiel</div><MatchCard match={next} /></section>)}
      <section style={{ ...box, padding: 0, overflowX: "auto" }}>
        <div style={{ ...eyebrow, padding: "12px 14px 4px" }}>Letzte Spiele</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <tbody>
            {games.map((g) => (
              <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 8, color: C.muted, whiteSpace: "nowrap" }}>{shortDate(g.date)}</td>
                <td style={{ padding: "8px 4px" }}>{g.home ? "vs" : "@"} {g.opponent}</td>
                <td style={{ padding: "8px 4px", textAlign: "right", fontWeight: 800, color: g.goalsFor > g.goalsAgainst ? C.win : C.loss }}>{g.goalsFor}:{g.goalsAgainst}</td>
                <td style={{ padding: 8, textAlign: "right", color: C.muted }}>1. Drittel: {g.p1For === null ? "–" : `${g.p1For}:${g.p1Against}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function TeamsList({ data, teamId, setTeamId }: { data: NhlSnapshot; teamId: string | null; setTeamId: (id: string | null) => void }) {
  const teams = teamsOf(data);
  const selected = teams.find((t) => t.team.id === teamId);
  if (selected) return <TeamProfile data={data} team={selected} onBack={() => setTeamId(null)} />;
  return (
    <section style={{ ...box, padding: "4px 14px" }}>
      {teams.map((t, i) => (
        <button type="button" key={t.team.id} onClick={() => setTeamId(t.team.id)}
          style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", background: "none", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, color: C.text, cursor: "pointer", textAlign: "left" }}>
          <span style={{ width: 24, color: C.muted, fontWeight: 800 }}>{i + 1}.</span>
          <Logo src={t.team.logo} name={t.team.name} size={26} />
          <span style={{ flex: 1, minWidth: 0 }}><b>{t.team.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>Bilanz {t.record ?? "–"} · Tore Ø {fmtNum(t.avgGoalsFor ?? null)}</span></span>
          <FormChips form={t} />
        </button>
      ))}
    </section>
  );
}

function PlayersList({ data, onOpenTeam }: { data: NhlSnapshot; onOpenTeam: (id: string) => void }) {
  const leaders: Leader[] = data.leaders ?? [];
  const categories = Array.from(new Set(leaders.map((l) => l.category)));
  const [category, setCategory] = useState(categories[0] ?? "");
  const [playerId, setPlayerId] = useState<string | null>(null);
  if (playerId) {
    const rows = leaders.filter((l) => l.playerId === playerId);
    const p = rows[0];
    const next = data.games.find((m) => m.home.team.id === p?.teamId || m.away.team.id === p?.teamId);
    if (p) return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <button type="button" onClick={() => setPlayerId(null)} style={{ alignSelf: "flex-start", minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" }}>← Alle Spieler</button>
        <section style={{ ...box, display: "flex", alignItems: "center", gap: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.headshot || `https://a.espncdn.com/i/headshots/nhl/players/full/${p.playerId}.png`} alt="" width={84} height={84} style={{ width: 84, height: 84, borderRadius: "50%", objectFit: "cover", background: C.soft, border: `2px solid ${C.gold}` }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
          <div>
            <div style={eyebrow}>Spielerprofil</div>
            <h2 style={{ margin: "2px 0 4px", fontSize: 24 }}>{p.name}</h2>
            <button type="button" onClick={() => onOpenTeam(p.teamId)} style={{ background: "none", border: 0, color: C.gold, padding: 0, fontWeight: 700, cursor: "pointer" }}>{p.team} ›</button>
          </div>
        </section>
        <section style={box}>
          <div style={eyebrow}>Saisonwerte</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6, marginTop: 10 }}>
            {rows.map((r) => (
              <div key={r.category} style={{ background: C.soft, borderRadius: 10, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: C.muted }}>{r.category}</div>
                <div style={{ fontSize: 20, fontWeight: 900, color: C.gold }}>{r.value}</div>
              </div>
            ))}
          </div>
        </section>
        {next && (<section style={{ display: "flex", flexDirection: "column", gap: 6 }}><div style={eyebrow}>Nächstes Spiel</div><MatchCard match={next} /></section>)}
      </div>
    );
  }
  const list = leaders.filter((l) => l.category === category).sort((a, b) => b.numeric - a.numeric);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
        {categories.map((cat) => <button type="button" key={cat} style={{ ...chipStyle(cat === category), flexShrink: 0 }} onClick={() => setCategory(cat)}>{cat}</button>)}
      </div>
      {list.length === 0 && <p style={{ color: C.muted }}>Noch keine Spielerwerte vorhanden.</p>}
      <section style={{ ...box, padding: "4px 14px" }}>
        {list.map((l, i) => (
          <button type="button" key={l.playerId + l.category} onClick={() => setPlayerId(l.playerId)}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", background: "none", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, color: C.text, cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 24, color: C.muted, fontWeight: 800 }}>{i + 1}.</span>
            <span style={{ flex: 1, minWidth: 0 }}><b>{l.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>{l.team}</span></span>
            <b style={{ fontSize: 16, color: C.gold, textAlign: "right" }}>{l.value}</b>
          </button>
        ))}
      </section>
      <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Die besten Spieler der Teams, die in den nächsten Tagen spielen (Werte von ESPN).</p>
    </div>
  );
}

export default function HockeyDashboard() {
  const [data, setData] = useState<NhlSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("overview");
  const [teamId, setTeamId] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, LiveGame>>({});
  const slip = useSportSlip();

  useEffect(() => {
    fetch("/api/nhl", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Daten konnten nicht geladen werden.");
        setData(json as NhlSnapshot);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
    fetch("/api/sport-live?sport=nhl", { cache: "no-store" }).then((r) => r.json()).then((json) => setLive(toLiveMap(json.events ?? []))).catch(() => undefined);
  }, []);

  const go = (v: View) => { setView(v); if (v !== "statistics") setTeamId(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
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
  const slipsForOverview = slip.saved.map((x) => ({ createdAt: x.createdAt, stake: x.stake, status: x.status, picks: x.legs.map((l) => ({ odds: l.odds })) }));

  return (
    <SportShell sport="eishockey" sportName="Eishockey" nav={NAV} active={view} onChange={go} titles={TITLES}
      dayInfo={data ? `${soon.length} Spiele in 24 Std.` : "Lädt …"}>
      {error && <p style={{ color: C.loss }}>{error}</p>}
      {!data && !error && <p style={{ color: C.muted }}>Lade Daten …</p>}
      {data && (
        <>
          {view === "overview" && (
            <Overview games={games} live={live} slips={slipsForOverview} kombiCount={slip.legs.length}
              teamCount={teamsOf(data).length} recent={[]} spotlight={heroes}
              onNavigate={(t) => go(t as View)} onOpenRecent={() => undefined}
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
          {view === "matchups" && <GamesList data={data} />}
          {view === "combined" && <TipsList data={data} />}
          {view === "statistics" && <TeamsList data={data} teamId={teamId} setTeamId={setTeamId} />}
          {view === "players" && <PlayersList data={data} onOpenTeam={openTeam} />}
          {view === "slips" && <section style={box}><SlipContent /></section>}
          <div style={{ height: 80 }} />
        </>
      )}
      {view !== "slips" && <SportSlip />}
    </SportShell>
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
