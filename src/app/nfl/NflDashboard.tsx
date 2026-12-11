"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip, SlipCell } from "@/components/sport/SportSlip";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { NflMarketKey as MarketKey, NflRate as Rate, NflSnapshot, NflTeamForm as TeamForm, NflUpcomingGame as UpcomingMatch } from "@/lib/nfl/types";

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492", draw: "#d9c27a", loss: "#e5574f",
};

const TEAM_MARKETS: { key: MarketKey; label: string }[] = [
  { key: "win", label: "Gewinnt" },
  { key: "winBy4", label: "Gewinnt mit 4+ (Spread −3,5)" },
  { key: "winBy7", label: "Gewinnt mit 7+ (Spread −6,5)" },
  { key: "notLoseBy4", label: "Verliert nicht mit 4+ (Spread +3,5)" },
  { key: "teamOver175", label: "Team-Punkte über 17,5" },
  { key: "teamOver205", label: "Team-Punkte über 20,5" },
  { key: "teamOver245", label: "Team-Punkte über 24,5" },
  { key: "teamOver275", label: "Team-Punkte über 27,5" },
  { key: "leadAtHalf", label: "Führt zur Halbzeit" },
  { key: "h1NotBehind", label: "Liegt zur Halbzeit nicht zurück" },
  { key: "h1TeamOver105", label: "1. HZ Team-Punkte über 10,5" },
  { key: "q1TeamScores", label: "Punktet im 1. Viertel" },
];
const MATCH_MARKETS: { key: MarketKey; label: string }[] = [
  { key: "over405", label: "Über 40,5 Punkte" },
  { key: "over445", label: "Über 44,5 Punkte" },
  { key: "over475", label: "Über 47,5 Punkte" },
  { key: "under445", label: "Unter 44,5 Punkte" },
  { key: "under475", label: "Unter 47,5 Punkte" },
  { key: "bothTeams20", label: "Beide Teams 20+ Punkte" },
  { key: "h1Over215", label: "1. HZ über 21,5 Punkte" },
  { key: "h1Under215", label: "1. HZ unter 21,5 Punkte" },
  { key: "q1Over95", label: "1. Viertel über 9,5 Punkte" },
];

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

const lineText = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("de-DE", { maximumFractionDigits: 1 })}`;
const rateOf = (form: TeamForm, test: (g: TeamForm["games"][number]) => boolean): Rate => ({
  hits: form.games.filter(test).length,
  games: form.games.length,
});
/** Märkte zur aktuellen Buchmacher-Linie (Über/Unter und Spread), falls Quoten da sind */
function lineMarkets(match: UpcomingMatch) {
  const o = match.odds;
  const out: { label: string; home?: Rate; away?: Rate; combined?: Rate; oddsHome?: number; oddsAway?: number; oddsCombined?: number }[] = [];
  if (o?.overUnder) {
    const line = o.overUnder;
    const h = rateOf(match.home, (g) => g.pointsFor + g.pointsAgainst > line);
    const a = rateOf(match.away, (g) => g.pointsFor + g.pointsAgainst > line);
    out.push({ label: `Über ${lineText(line).replace("+", "")} Punkte (Linie)`, home: h, away: a, combined: combined(h, a), oddsCombined: o.over });
  }
  if (o?.spreadHome !== undefined) {
    const line = o.spreadHome;
    out.push({
      label: `Spread Heim ${lineText(line)} / Gast ${lineText(-line)}`,
      home: rateOf(match.home, (g) => g.pointsFor - g.pointsAgainst + line > 0),
      away: rateOf(match.away, (g) => g.pointsFor - g.pointsAgainst - line > 0),
      oddsHome: o.spreadHomeOdds, oddsAway: o.spreadAwayOdds,
    });
  }
  return out;
}

type Candidate = { match: UpcomingMatch; label: string; team?: string; rate: Rate; p: number; odds?: number };

function candidatesFor(match: UpcomingMatch): Candidate[] {
  const out: Candidate[] = [];
  for (const m of MATCH_MARKETS) {
    const r = combined(match.home.rates[m.key], match.away.rates[m.key]);
    const p = pct(r);
    if (p === null) continue;
    const odds = undefined;
    out.push({ match, label: m.label, rate: r, p, odds });
  }
  for (const side of ["home", "away"] as const) {
    const form = match[side];
    for (const m of TEAM_MARKETS) {
      const r = form.rates[m.key];
      const p = pct(r);
      if (!r || p === null) continue;
      const odds = m.key === "win" ? match.odds?.[side] : undefined;
      out.push({ match, label: m.label, team: form.team.name, rate: r, p, odds });
    }
  }
  for (const lm of lineMarkets(match)) {
    if (lm.combined) {
      const p = pct(lm.combined);
      if (p !== null) out.push({ match, label: lm.label, rate: lm.combined, p, odds: lm.oddsCombined });
    } else {
      for (const side of ["home", "away"] as const) {
        const r = lm[side];
        const p = r ? pct(r) : null;
        if (r && p !== null) {
          const line = side === "home" ? match.odds?.spreadHome ?? 0 : -(match.odds?.spreadHome ?? 0);
          out.push({ match, label: `Spread ${lineText(line)}`, team: match[side].team.name, rate: r, p, odds: side === "home" ? lm.oddsHome : lm.oddsAway });
        }
      }
    }
  }
  return out;
}

/** Schein-Eintrag zu einem Markt (gleiche ID wie bei den Tipp-Kandidaten) */
function legOf(match: UpcomingMatch, label: string, team: string | undefined, p: number | null): SlipLeg | null {
  if (p === null) return null;
  const odds = candidatesFor(match).find((c) => c.label === label && c.team === team)?.odds;
  return {
    id: `NFL:${match.eventId}:${label}:${team ?? ""}`,
    sport: "NFL",
    eventId: match.eventId,
    date: match.date,
    matchLabel: `${match.away.team.name} @ ${match.home.team.name}`,
    label: `${team ? `${team}: ` : ""}${label}`,
    rate: p,
    odds,
  };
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
          <span>NFL{match.week ? ` · ${match.week}` : ""}</span><span>{timeLabel(match.date)}</span>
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
            {o.spreadHome !== undefined && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Heim {lineText(o.spreadHome)} <b>{fmtOdds(o.spreadHomeOdds)}</b></span>}
            {o.overUnder && <span style={{ background: C.soft, borderRadius: 8, padding: "4px 8px" }}>Ü {fmtNum(o.overUnder)} <b>{fmtOdds(o.over)}</b></span>}
          </div>
        )}
        <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>{open ? "Analyse schließen" : "Analyse öffnen"}</span>
      </button>

      {open && (
        <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 11, color: C.muted }}>Tipp auf eine Prozentzahl legt den Tipp in den Schein.</p>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: C.muted, fontSize: 11 }}>
                  <th style={{ textAlign: "left", padding: "6px", fontWeight: 600 }}>Letzte 10 Spiele</th>
                  <th style={{ textAlign: "right", padding: "6px", fontWeight: 600 }}>{match.home.team.abbreviation || "Heim"}</th>
                  <th style={{ textAlign: "right", padding: "6px", fontWeight: 600 }}>{match.away.team.abbreviation || "Gast"}</th>
                  <th style={{ textAlign: "right", padding: "6px", fontWeight: 600 }}>Schnitt</th>
                </tr>
              </thead>
              <tbody>
                {lineMarkets(match).map((lm) => {
                  const h = lm.home ? pct(lm.home) : null;
                  const a = lm.away ? pct(lm.away) : null;
                  const c = lm.combined ? pct(lm.combined) : null;
                  return (
                    <tr key={lm.label} style={{ borderTop: `1px solid ${C.border}`, background: "#241311" }}>
                      <td style={{ padding: "8px 6px", color: C.gold, fontWeight: 700 }}>{lm.label}</td>
                      {lm.combined ? (
                        <>
                          <SlipCell leg={legOf(match, lm.label, undefined, c)} text={h === null ? "–" : `${h} %`} color={rateColor(h)} style={cell} />
                          <SlipCell leg={legOf(match, lm.label, undefined, c)} text={a === null ? "–" : `${a} %`} color={rateColor(a)} style={cell} />
                          <SlipCell leg={legOf(match, lm.label, undefined, c)} text={c === null ? "–" : `${c} %`} color={rateColor(c)} style={cell} />
                        </>
                      ) : (
                        <>
                          <SlipCell leg={legOf(match, `Spread ${lineText(match.odds?.spreadHome ?? 0)}`, match.home.team.name, h)} text={h === null ? "–" : `${h} %`} color={rateColor(h)} style={cell} />
                          <SlipCell leg={legOf(match, `Spread ${lineText(-(match.odds?.spreadHome ?? 0))}`, match.away.team.name, a)} text={a === null ? "–" : `${a} %`} color={rateColor(a)} style={cell} />
                          <td style={cell} />
                        </>
                      )}
                    </tr>
                  );
                })}
                {MATCH_MARKETS.map((m) => {
                  const h = pct(match.home.rates[m.key]);
                  const a = pct(match.away.rates[m.key]);
                  const c = pct(combined(match.home.rates[m.key], match.away.rates[m.key]));
                  return (
                    <tr key={m.key} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: "8px 6px" }}>{m.label}</td>
                      <SlipCell leg={h === null ? null : legOf(match, m.label, undefined, c)} text={h === null ? "–" : `${h} %`} color={rateColor(h)} style={cell} />
                      <SlipCell leg={a === null ? null : legOf(match, m.label, undefined, c)} text={a === null ? "–" : `${a} %`} color={rateColor(a)} style={cell} />
                      <SlipCell leg={legOf(match, m.label, undefined, c)} text={c === null ? "–" : `${c} %`} color={rateColor(c)} style={cell} />
                    </tr>
                  );
                })}
                {TEAM_MARKETS.map((m) => {
                  const h = pct(match.home.rates[m.key]);
                  const a = pct(match.away.rates[m.key]);
                  return (
                    <tr key={m.key} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: "8px 6px" }}>{m.label}</td>
                      <SlipCell leg={legOf(match, m.label, match.home.team.name, h)} text={h === null ? "–" : `${h} %`} color={rateColor(h)} style={cell} />
                      <SlipCell leg={legOf(match, m.label, match.away.team.name, a)} text={a === null ? "–" : `${a} %`} color={rateColor(a)} style={cell} />
                      <td style={cell} />
                    </tr>
                  );
                })}
                <tr style={{ borderTop: `1px solid ${C.border}`, color: C.muted }}>
                  <td style={{ padding: "8px 6px" }}>Punkte Ø (erzielt : kassiert)</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.home.avgFor)} : {fmtNum(match.home.avgAgainst)}</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.away.avgFor)} : {fmtNum(match.away.avgAgainst)}</td>
                  <td style={cell} />
                </tr>
                <tr style={{ borderTop: `1px solid ${C.border}`, color: C.muted }}>
                  <td style={{ padding: "8px 6px" }}>Punkte 1. Halbzeit Ø</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.home.avgH1For)}</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.away.avgH1For)}</td>
                  <td style={cell} />
                </tr>
              </tbody>
            </table>
          </div>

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

export default function NflDashboard() {
  const [data, setData] = useState<NflSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"spiele" | "tipps">("spiele");
  const [threshold, setThreshold] = useState(80);

  useEffect(() => {
    fetch("/api/nfl", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "NFL-Daten konnten nicht geladen werden.");
        setData(json as NflSnapshot);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Fehler beim Laden."));
  }, []);

  const matches = useMemo(() => data?.games ?? [], [data]);

  const byDay = useMemo(() => {
    const groups = new Map<string, UpcomingMatch[]>();
    for (const m of matches) {
      const key = dayLabel(m.date);
      groups.set(key, [...(groups.get(key) ?? []), m]);
    }
    return Array.from(groups.entries());
  }, [matches]);

  const candidates = useMemo(
    () => matches.flatMap(candidatesFor).filter((c) => c.p >= threshold && c.rate.games >= 6).sort((a, b) => b.p - a.p || b.rate.games - a.rate.games),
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
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.gold }}>COURTEDGE · NFL</div>
            <h1 style={{ margin: "4px 0 0", fontSize: 26 }}>Spiele & Tipp-Kandidaten</h1>
            {data && <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>Stand: {new Date(data.generatedAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })} · Daten: ESPN</div>}
          </div>
          <nav style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
            <a href="/" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>← NBA</a>
            <a href="/fussball" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>Fußball →</a>
            <a href="/eishockey" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>Eishockey →</a>
          </nav>
        </header>

        {error && <p style={{ color: C.loss, margin: 0 }}>{error}</p>}
        {!data && !error && <p style={{ color: C.muted, margin: 0 }}>Lade NFL-Daten …</p>}

        {data && (
          <>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" style={{ ...chip(view === "spiele"), flex: 1 }} onClick={() => setView("spiele")}>Spiele ({matches.length})</button>
              <button type="button" style={{ ...chip(view === "tipps"), flex: 1 }} onClick={() => setView("tipps")}>Tipp-Kandidaten</button>
            </div>

            {view === "spiele" && (matches.length === 0 ? (
              <p style={{ color: C.muted }}>Keine anstehenden Spiele in den nächsten 8 Tagen.</p>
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
                <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Trefferquote in den letzten 10 Spielen (bei Spiel-Märkten beide Teams zusammen). Punkte inkl. Overtime. „Linie“ und „Spread“ beziehen sich auf die aktuelle Buchmacher-Linie. Nur mit mindestens 6 auswertbaren Spielen.</p>
                {candidates.length === 0 && <p style={{ color: C.muted }}>Keine Kandidaten über {threshold} %.</p>}
                {candidates.slice(0, 80).map((c, i) => (
                  <div key={`${c.match.eventId}-${c.label}-${c.team ?? ""}-${i}`}
                    style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: C.muted }}>NFL · {shortDate(c.match.date)} {timeLabel(c.match.date)}</div>
                      <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.away.team.name} @ {c.match.home.team.name}</div>
                      <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{c.team ? `${c.team}: ` : ""}{c.label}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 20, fontWeight: 900, color: rateColor(c.p) }}>{c.p} %</div>
                      <div style={{ fontSize: 11, color: C.muted }}>{c.rate.hits}/{c.rate.games}{c.odds ? ` · Quote ${fmtOdds(c.odds)}` : ""}</div>
                    </div>
                    <AddToSlip leg={{
                      id: `NFL:${c.match.eventId}:${c.label}:${c.team ?? ""}`,
                      sport: "NFL",
                      eventId: c.match.eventId,
                      date: c.match.date,
                      matchLabel: `${c.match.away.team.name} @ ${c.match.home.team.name}`,
                      label: `${c.team ? `${c.team}: ` : ""}${c.label}`,
                      rate: c.p,
                      odds: c.odds,
                    }} />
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
