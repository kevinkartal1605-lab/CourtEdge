"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip } from "@/components/sport/SportSlip";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { FootballSnapshot, MarketKey, Rate, TeamForm, UpcomingMatch } from "@/lib/football/types";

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
    ladder("Tore Gesamt", both.map((g) => g.goalsFor + g.goalsAgainst), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5], { line: o?.overUnder, over: o?.over, under: o?.under }),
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

function MatchCard({ match }: { match: UpcomingMatch }) {
  const [open, setOpen] = useState(false);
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

export default function FootballDashboard() {
  const [data, setData] = useState<FootballSnapshot | null>(null);
  const [error, setError] = useState("");
  const [league, setLeague] = useState("Alle");
  const [view, setView] = useState<"spiele" | "tipps">("spiele");
  const [threshold, setThreshold] = useState(80);

  useEffect(() => {
    fetch("/api/football", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Fußball-Daten konnten nicht geladen werden.");
        setData(json as FootballSnapshot);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
  }, []);

  const leagues = useMemo(() => {
    const names = new Set((data?.matches ?? []).map((m) => m.league.name));
    return (data?.leagues ?? []).filter((l) => names.has(l.name));
  }, [data]);

  const matches = useMemo(
    () => (data?.matches ?? []).filter((m) => league === "Alle" || m.league.name === league),
    [data, league]
  );

  const byDay = useMemo(() => {
    const groups = new Map<string, UpcomingMatch[]>();
    for (const m of matches) {
      const key = dayLabel(m.date);
      groups.set(key, [...(groups.get(key) ?? []), m]);
    }
    return Array.from(groups.entries());
  }, [matches]);

  const candidates = useMemo(
    () => matches.flatMap(candidatesFor).filter((c) => c.p >= threshold && c.rate.games >= 8).sort((a, b) => b.p - a.p || b.rate.games - a.rate.games),
    [matches, threshold]
  );

  const chip = (on: boolean) => ({
    minHeight: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`,
    background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" as const,
  });

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "Arial, Helvetica, sans-serif" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "16px 12px 96px", display: "flex", flexDirection: "column", gap: 14 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.gold }}>COURTEDGE · FUSSBALL</div>
            <h1 style={{ margin: "4px 0 0", fontSize: 26 }}>Spiele & Tipp-Kandidaten</h1>
            {data && <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>Stand: {new Date(data.generatedAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })} · Daten: ESPN</div>}
          </div>
          <nav style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
            <a href="/" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>← NBA</a>
            <a href="/eishockey" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>Eishockey →</a>
            <a href="/nfl" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>NFL →</a>
          </nav>
        </header>

        {error && <p style={{ color: C.loss, margin: 0 }}>{error}</p>}
        {!data && !error && <p style={{ color: C.muted, margin: 0 }}>Lade Fußball-Daten …</p>}

        {data && (
          <>
            <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
              <button type="button" style={chip(league === "Alle")} onClick={() => setLeague("Alle")}>Alle</button>
              {leagues.map((l) => (
                <button type="button" key={l.slug} style={chip(league === l.name)} onClick={() => setLeague(l.name)}>{l.name}</button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" style={{ ...chip(view === "spiele"), flex: 1 }} onClick={() => setView("spiele")}>Spiele ({matches.length})</button>
              <button type="button" style={{ ...chip(view === "tipps"), flex: 1 }} onClick={() => setView("tipps")}>Tipp-Kandidaten</button>
            </div>

            {view === "spiele" && (matches.length === 0 ? (
              <p style={{ color: C.muted }}>Keine anstehenden Spiele in den nächsten 7 Tagen.</p>
            ) : byDay.map(([day, list]) => (
              <section key={day} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h2 style={{ margin: "6px 0 0", fontSize: 13, color: C.muted, letterSpacing: 1, textTransform: "uppercase" }}>{day}</h2>
                {list.map((m) => <MatchCard key={m.eventId} match={m} />)}
              </section>
            )))}

            {view === "tipps" && (
              <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13, color: C.muted }}>Mindestens</span>
                  {[70, 80, 90].map((t) => (
                    <button type="button" key={t} style={chip(threshold === t)} onClick={() => setThreshold(t)}>{t} %</button>
                  ))}
                </div>
                <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Trefferquote in den letzten 10 Spielen (bei Spiel-Märkten beide Teams zusammen). Nur mit mindestens 8 auswertbaren Spielen.</p>
                {candidates.length === 0 && <p style={{ color: C.muted }}>Keine Kandidaten über {threshold} %.</p>}
                {candidates.slice(0, 80).map((c, i) => (
                  <div key={`${c.match.eventId}-${c.label}-${c.team ?? ""}-${i}`}
                    style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: C.muted }}>{c.match.league.name} · {shortDate(c.match.date)} {timeLabel(c.match.date)}</div>
                      <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.home.team.name} – {c.match.away.team.name}</div>
                      <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{c.label}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 20, fontWeight: 900, color: rateColor(c.p) }}>{c.p} %</div>
                      <div style={{ fontSize: 11, color: C.muted }}>{c.rate.hits}/{c.rate.games}{c.odds ? ` · Quote ${fmtOdds(c.odds)}` : ""}</div>
                    </div>
                    <AddToSlip leg={c.leg} />
                  </div>
                ))}
              </section>
            )}

            {data.notes.length > 0 && <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Hinweise: {data.notes.join(" · ")}</p>}
          </>
        )}
      </div>
      <SportSlip />
    </main>
  );
}
