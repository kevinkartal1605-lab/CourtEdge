"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip, SlipContent } from "@/components/sport/SportSlip";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { FootballSnapshot, LeagueData, Rate, Scorer, Standing, TeamForm, TeamMatch, TeamSeason, UpcomingMatch } from "@/lib/football/types";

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

const metaOf = (m: UpcomingMatch): MatchMeta => ({ sport: "Fußball", eventId: m.eventId, date: m.date, matchLabel: `${m.home.team.name} – ${m.away.team.name}` });

const short = (name: string) => (name.length > 16 ? name.split(" ").filter((w) => w.length > 2)[0] ?? name : name);

function groupsFor(m: UpcomingMatch): BoardGroup[] {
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
  const handicap = (team: string, games: G[]): BoardGroup => ({
    title: `${team} Handicap`,
    options: [-2.5, -1.5, 1.5, 2.5].map((line) => ({ text: signedLine(line), rate: rateOf(games.map((g) => g.goalsFor - g.goalsAgainst + line > 0)) })),
  });
  const groups: BoardGroup[] = [
    { title: "Ergebnis (1X2)", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => res(g) === "W")), odds: o?.home },
      { text: "X", rate: rateOf(both.map((g) => res(g) === "D")), odds: o?.draw },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => res(g) === "W")), odds: o?.away },
    ] },
    { title: "Doppelte Chance", columns: 3, options: [
      { text: "1X", rate: rateOf(H.map((g) => res(g) !== "L")) },
      { text: "X2", rate: rateOf(A.map((g) => res(g) !== "L")) },
      { text: "12", rate: rateOf(both.map((g) => res(g) !== "D")) },
    ] },
    ladder("Tore Gesamt", both.map((g) => g.goalsFor + g.goalsAgainst), [1.5, 2.5, 3.5, 4.5, 5.5], { line: o?.overUnder, over: o?.over, under: o?.under }),
    yesNo("Beide Teams treffen", both.map((g) => g.goalsFor > 0 && g.goalsAgainst > 0)),
    ladder("Tore 1. Halbzeit", both.map(ht), [0.5, 1.5, 2.5, 3.5]),
    ladder("Tore 2. Halbzeit", both.map(sh), [0.5, 1.5, 2.5]),
    yesNo("Tor in beiden Halbzeiten", both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h >= 1 && s >= 1; })),
    { title: "Torreichste Halbzeit", columns: 3, options: [
      { text: "1. Halbzeit", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h > s; })) },
      { text: "Gleich", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : h === s; })) },
      { text: "2. Halbzeit", rate: rateOf(both.map((g) => { const h = ht(g); const s = sh(g); return h === null || s === null ? null : s > h; })) },
    ] },
    { title: "Halbzeit-Ergebnis", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst))) },
      { text: "X", rate: rateOf(both.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor === g.htAgainst))) },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst))) },
    ] },
    { title: "2. Halbzeit Ergebnis", columns: 3, options: [
      { text: `1 · ${hn}`, rate: rateOf(H.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > a; })) },
      { text: "X", rate: rateOf(both.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f === a; })) },
      { text: `2 · ${an}`, rate: rateOf(A.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > a; })) },
    ] },
    yesNo("Beide Teams treffen in der 1. Halbzeit", both.map((g) => (g.htFor === null || g.htAgainst === null ? null : g.htFor > 0 && g.htAgainst > 0))),
    yesNo("Beide Teams treffen in der 2. Halbzeit", both.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null ? null : f > 0 && a > 0; })),
    { title: "Erstes Tor", columns: 3, options: [
      { text: hn, rate: rateOf(H.map((g) => (g.firstGoal == null ? null : g.firstGoal === "for"))) },
      { text: "Kein Tor", rate: rateOf(both.map((g) => (g.firstGoal == null ? null : g.firstGoal === "none"))) },
      { text: an, rate: rateOf(A.map((g) => (g.firstGoal == null ? null : g.firstGoal === "for"))) },
    ] },
    ladder(`${m.home.team.name} Tore`, H.map((g) => g.goalsFor), [0.5, 1.5, 2.5, 3.5]),
    ladder(`${m.away.team.name} Tore`, A.map((g) => g.goalsFor), [0.5, 1.5, 2.5, 3.5]),
    ladder(`${m.home.team.name} Tore 1. Halbzeit`, H.map((g) => g.htFor), [0.5, 1.5]),
    ladder(`${m.away.team.name} Tore 1. Halbzeit`, A.map((g) => g.htFor), [0.5, 1.5]),
    yesNo(`${m.home.team.name} gewinnt beide Halbzeiten`, H.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null || g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst && f > a; })),
    yesNo(`${m.away.team.name} gewinnt beide Halbzeiten`, A.map((g) => { const f = f2(g); const a = a2(g); return f === null || a === null || g.htFor === null || g.htAgainst === null ? null : g.htFor > g.htAgainst && f > a; })),
    yesNo(`${m.home.team.name} zu Null`, H.map((g) => g.goalsAgainst === 0)),
    yesNo(`${m.away.team.name} zu Null`, A.map((g) => g.goalsAgainst === 0)),
    handicap(m.home.team.name, H),
    handicap(m.away.team.name, A),
    ladder("Ecken Gesamt", both.map((g) => sum(g.cornersFor, g.cornersAgainst)), [7.5, 8.5, 9.5, 10.5, 11.5]),
    ladder(`${m.home.team.name} Ecken`, H.map((g) => g.cornersFor), [3.5, 4.5, 5.5, 6.5]),
    ladder(`${m.away.team.name} Ecken`, A.map((g) => g.cornersFor), [3.5, 4.5, 5.5, 6.5]),
    ladder("Gelbe Karten Gesamt", both.map((g) => sum(g.yellowFor, g.yellowAgainst)), [2.5, 3.5, 4.5, 5.5]),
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
      {form.matches.slice(0, 5).map((m) => {
        const r = m.goalsFor > m.goalsAgainst ? "S" : m.goalsFor === m.goalsAgainst ? "U" : "N";
        const bg = r === "S" ? "#17402a" : r === "U" ? "#3d3418" : "#47191a";
        const fg = r === "S" ? C.win : r === "U" ? C.draw : C.loss;
        return <span key={m.eventId} title={`${m.opponent} ${m.goalsFor}:${m.goalsAgainst}`} style={{ width: 20, height: 20, borderRadius: 5, background: bg, color: fg, fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>{r}</span>;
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
          <span>{match.league.name}</span><span>{timeLabel(match.date)}</span>
        </div>
        {(["home", "away"] as const).map((side) => (
          <div key={side} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Logo src={match[side].team.logo} name={match[side].team.name} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{match[side].team.name}</span>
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

type View = "dashboard" | "spiele" | "tipps" | "teams" | "torschuetzen" | "scheine";

const NAV: { id: View; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "spiele", label: "Spiele" },
  { id: "tipps", label: "Tipp-Kandidaten" },
  { id: "teams", label: "Teams" },
  { id: "torschuetzen", label: "Torschützen" },
  { id: "scheine", label: "Scheine" },
];

const SPORTS = [
  { href: "/", label: "NBA" },
  { href: "/fussball", label: "Fußball", active: true },
  { href: "/eishockey", label: "Eishockey" },
  { href: "/nfl", label: "NFL" },
];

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

/* ---------- Dashboard ---------- */
function DashboardView({ data, openTeam, openLeague }: { data: FootballSnapshot; openTeam: (id: string) => void; openLeague: (slug: string) => void }) {
  const now = Date.now();
  const soon = data.matches.filter((m) => new Date(m.date).getTime() < now + 36 * 3600000);
  const topTips = useMemo(
    () => soon.flatMap(candidatesFor).filter((c) => c.p >= 80 && c.rate.games >= 8).sort((a, b) => b.p - a.p || b.rate.games - a.rate.games).slice(0, 8),
    [soon]
  );
  const scorers = (data.leagueData ?? []).flatMap((l) => l.scorers.map((s) => ({ ...s, league: l.league.name }))).sort((a, b) => b.goals - a.goals).slice(0, 5);
  const leaders = (data.leagueData ?? []).filter((l) => l.standings.length);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <section style={card}>
        <div style={eyebrow}>Nächste 36 Stunden</div>
        <h2 style={{ margin: "4px 0 10px", fontSize: 20 }}>{soon.length} Spiele</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {soon.slice(0, 6).map((m) => <MatchCard key={m.eventId} match={m} />)}
          {soon.length > 6 && <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Alle weiteren Spiele unter „Spiele“.</p>}
        </div>
      </section>

      <section style={card}>
        <div style={eyebrow}>Top-Tipps</div>
        <h2 style={{ margin: "4px 0 10px", fontSize: 20 }}>Ab 80 % in den letzten 10 Spielen</h2>
        {topTips.length === 0 && <p style={{ color: C.muted, margin: 0 }}>Gerade keine Tipps über 80 %.</p>}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {topTips.map((c, i) => (
            <div key={`${c.leg.id}-${i}`} style={{ display: "flex", alignItems: "center", gap: 10, background: C.soft, borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: C.muted }}>{c.match.league.name} · {timeLabel(c.match.date)}</div>
                <div style={{ fontSize: 13, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.home.team.name} – {c.match.away.team.name}</div>
                <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{c.label}</div>
              </div>
              <b style={{ fontSize: 18, color: rateColor(c.p) }}>{c.p} %</b>
              <AddToSlip leg={c.leg} />
            </div>
          ))}
        </div>
      </section>

      <section style={card}>
        <div style={eyebrow}>Tabellenführer</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6, marginTop: 8 }}>
          {leaders.map((l) => (
            <button type="button" key={l.league.slug} onClick={() => openLeague(l.league.slug)}
              style={{ textAlign: "left", background: C.soft, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px", color: C.text, cursor: "pointer", minHeight: 56 }}>
              <div style={{ fontSize: 11, color: C.muted }}>{l.league.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, fontSize: 13 }}>
                <Logo src={l.standings[0].team.logo} name={l.standings[0].team.name} size={18} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.standings[0].team.name}</span>
              </div>
              <div style={{ fontSize: 11, color: C.gold }}>{l.standings[0].points} Punkte</div>
            </button>
          ))}
        </div>
      </section>

      <section style={card}>
        <div style={eyebrow}>Torschützen</div>
        <h2 style={{ margin: "4px 0 10px", fontSize: 20 }}>Die Besten aller Ligen</h2>
        {scorers.map((s, i) => (
          <button type="button" key={s.playerId + s.league} onClick={() => openTeam(s.teamId)}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 4px", background: "none", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, color: C.text, cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 22, color: C.muted, fontWeight: 800 }}>{i + 1}.</span>
            <span style={{ flex: 1, minWidth: 0 }}><b>{s.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>{s.team} · {s.league}</span></span>
            <b style={{ fontSize: 18, color: C.gold }}>{s.goals}</b>
          </button>
        ))}
      </section>
    </div>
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

function TeamsView({ data, league, setLeague, teamId, setTeamId }: { data: FootballSnapshot; league: string; setLeague: (s: string) => void; teamId: string | null; setTeamId: (id: string | null) => void }) {
  const withTable = (data.leagueData ?? []).filter((l) => l.standings.length);
  const current = withTable.find((l) => l.league.slug === league) ?? withTable[0];
  if (teamId) return <TeamProfile data={data} teamId={teamId} onBack={() => setTeamId(null)} openTeam={setTeamId} />;
  if (!current) return <p style={{ color: C.muted }}>Noch keine Tabellen vorhanden.</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <LeagueSelect leagues={withTable.map((l) => l.league)} value={current.league.slug} onChange={setLeague} />
      <StandingsTable rows={current.standings} teams={data.teams ?? {}} onOpen={setTeamId} />
      <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Team antippen für Profil und Statistiken.</p>
    </div>
  );
}

/* ---------- Torschützen ---------- */
function ScorersView({ data, openTeam }: { data: FootballSnapshot; openTeam: (id: string) => void }) {
  const leagues = (data.leagueData ?? []).filter((l) => l.scorers.length);
  const [league, setLeague] = useState(leagues[0]?.league.slug ?? "");
  const current: LeagueData | undefined = leagues.find((l) => l.league.slug === league) ?? leagues[0];
  if (!current) return <p style={{ color: C.muted }}>Noch keine Torschützen vorhanden.</p>;
  const logoOf = (teamId: string) => data.teams?.[teamId]?.team.logo;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <LeagueSelect leagues={leagues.map((l) => l.league)} value={current.league.slug} onChange={setLeague} />
      <section style={{ ...card, padding: "4px 14px" }}>
        {current.scorers.map((s, i) => (
          <button type="button" key={s.playerId} onClick={() => openTeam(s.teamId)}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", background: "none", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, color: C.text, cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 24, color: C.muted, fontWeight: 800 }}>{i + 1}.</span>
            <Logo src={logoOf(s.teamId)} name={s.team} size={22} />
            <span style={{ flex: 1, minWidth: 0 }}><b>{s.name}</b><span style={{ display: "block", fontSize: 11, color: C.muted }}>{s.team}{s.penalties ? ` · ${s.penalties} Elfmeter` : ""}</span></span>
            <b style={{ fontSize: 20, color: C.gold }}>{s.goals}</b>
          </button>
        ))}
      </section>
      <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Gezählt aus allen erfassten Spielen dieser Saison (ohne Eigentore).</p>
    </div>
  );
}

export default function FootballDashboard() {
  const [data, setData] = useState<FootballSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("dashboard");
  const [teamsLeague, setTeamsLeague] = useState("ger.1");
  const [teamId, setTeamId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/football", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Fußball-Daten konnten nicht geladen werden.");
        setData(json as FootballSnapshot);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
  }, []);

  const go = (v: View) => { setView(v); if (v !== "teams") setTeamId(null); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openTeam = (id: string) => { setTeamId(id); setView("teams"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openLeague = (slug: string) => { setTeamsLeague(slug); setTeamId(null); setView("teams"); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "Arial, Helvetica, sans-serif" }}>
      <header style={{ position: "sticky", top: 0, zIndex: 50, background: "rgba(17,6,7,.96)", borderBottom: `1px solid ${C.border}`, backdropFilter: "blur(6px)" }}>
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "10px 12px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 2, color: C.gold }}>COURTEDGE</div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>Fußball</div>
            </div>
            <nav aria-label="Sportart" style={{ display: "flex", gap: 4 }}>
              {SPORTS.map((s) => (
                <a key={s.href} href={s.href} aria-current={s.active ? "page" : undefined}
                  style={{ padding: "6px 10px", borderRadius: 999, fontSize: 12, fontWeight: 800, textDecoration: "none", color: s.active ? C.bg : C.muted, background: s.active ? C.gold : "transparent", border: `1px solid ${s.active ? C.gold : C.border}` }}>{s.label}</a>
              ))}
            </nav>
          </div>
          <nav aria-label="Bereiche" style={{ display: "flex", gap: 4, overflowX: "auto", marginTop: 8 }}>
            {NAV.map((n) => (
              <button type="button" key={n.id} onClick={() => go(n.id)} aria-current={view === n.id ? "page" : undefined}
                style={{ flexShrink: 0, minHeight: 44, padding: "0 14px", background: "none", border: 0, borderBottom: `3px solid ${view === n.id ? C.gold : "transparent"}`, color: view === n.id ? C.text : C.muted, fontWeight: 800, fontSize: 14, cursor: "pointer" }}>{n.label}</button>
            ))}
          </nav>
        </div>
      </header>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "14px 12px 96px" }}>
        {error && <p style={{ color: C.loss }}>{error}</p>}
        {!data && !error && <p style={{ color: C.muted }}>Lade Fußball-Daten …</p>}
        {data && (
          <>
            {data.generatedAt && <div style={{ fontSize: 11, color: C.muted, marginBottom: 10 }}>Stand: {new Date(data.generatedAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })} · Daten: ESPN</div>}
            {view === "dashboard" && <DashboardView data={data} openTeam={openTeam} openLeague={openLeague} />}
            {view === "spiele" && <GamesView data={data} />}
            {view === "tipps" && <TipsView data={data} />}
            {view === "teams" && <TeamsView data={data} league={teamsLeague} setLeague={setTeamsLeague} teamId={teamId} setTeamId={setTeamId} />}
            {view === "torschuetzen" && <ScorersView data={data} openTeam={openTeam} />}
            {view === "scheine" && <section style={card}><SlipContent /></section>}
          </>
        )}
      </div>
      {view !== "scheine" && <SportSlip />}
    </main>
  );
}
