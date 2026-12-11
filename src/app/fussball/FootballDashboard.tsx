"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip, SlipCell } from "@/components/sport/SportSlip";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { FootballSnapshot, MarketKey, Rate, TeamForm, UpcomingMatch } from "@/lib/football/types";

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492", draw: "#d9c27a", loss: "#e5574f",
};

const TEAM_MARKETS: { key: MarketKey; label: string }[] = [
  { key: "scored05", label: "Trifft (über 0,5)" },
  { key: "scored15", label: "Team-Tore über 1,5" },
  { key: "scoredFirstHalf", label: "Trifft in der 1. Halbzeit" },
  { key: "winOrDraw", label: "Verliert nicht (1X / X2)" },
  { key: "win", label: "Gewinnt" },
  { key: "winBy2", label: "Handicap −1,5 (gewinnt mit 2+)" },
  { key: "notLose2", label: "Handicap +1,5" },
  { key: "htNotBehind", label: "Halbzeit: liegt nicht zurück" },
  { key: "htLead", label: "Halbzeit: führt" },
  { key: "cleanSheet", label: "Zu Null (kassiert keins)" },
  { key: "winToNil", label: "Gewinnt zu Null" },
  { key: "cornersTeamOver45", label: "Team-Ecken über 4,5" },
  { key: "yellowTeamOver15", label: "Team-Gelbe über 1,5" },
];
const MATCH_MARKETS: { key: MarketKey; label: string }[] = [
  { key: "over15", label: "Über 1,5 Tore" },
  { key: "over25", label: "Über 2,5 Tore" },
  { key: "over35", label: "Über 3,5 Tore" },
  { key: "under25", label: "Unter 2,5 Tore" },
  { key: "under35", label: "Unter 3,5 Tore" },
  { key: "btts", label: "Beide treffen" },
  { key: "bttsNo", label: "Beide treffen: Nein" },
  { key: "halfOver05", label: "Halbzeit über 0,5 Tore" },
  { key: "halfOver15", label: "Halbzeit über 1,5 Tore" },
  { key: "secondHalfOver05", label: "2. Halbzeit über 0,5 Tore" },
  { key: "secondHalfOver15", label: "2. Halbzeit über 1,5 Tore" },
  { key: "cornersOver85", label: "Ecken über 8,5" },
  { key: "cornersOver95", label: "Ecken über 9,5" },
  { key: "yellowOver35", label: "Gelbe Karten über 3,5" },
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

type Candidate = { match: UpcomingMatch; label: string; team?: string; rate: Rate; p: number; odds?: number };

function candidatesFor(match: UpcomingMatch): Candidate[] {
  const out: Candidate[] = [];
  for (const m of MATCH_MARKETS) {
    const r = combined(match.home.rates[m.key], match.away.rates[m.key]);
    const p = pct(r);
    if (p === null) continue;
    const ou = match.odds?.overUnder;
    const odds = m.key === "over25" && ou === 2.5 ? match.odds?.over : m.key === "under25" && ou === 2.5 ? match.odds?.under
      : m.key === "over35" && ou === 3.5 ? match.odds?.over : m.key === "under35" && ou === 3.5 ? match.odds?.under : undefined;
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
  return out;
}

/** Schein-Eintrag zu einem Markt (gleiche ID wie bei den Tipp-Kandidaten) */
function legOf(match: UpcomingMatch, label: string, team: string | undefined, p: number | null): SlipLeg | null {
  if (p === null) return null;
  const odds = candidatesFor(match).find((c) => c.label === label && c.team === team)?.odds;
  return {
    id: `Fußball:${match.eventId}:${label}:${team ?? ""}`,
    sport: "Fußball",
    eventId: match.eventId,
    date: match.date,
    matchLabel: `${match.home.team.name} – ${match.away.team.name}`,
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
                  <td style={{ padding: "8px 6px" }}>Tore Ø (geschossen : kassiert)</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.home.avgGoalsFor)} : {fmtNum(match.home.avgGoalsAgainst)}</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.away.avgGoalsFor)} : {fmtNum(match.away.avgGoalsAgainst)}</td>
                  <td style={cell} />
                </tr>
                <tr style={{ borderTop: `1px solid ${C.border}`, color: C.muted }}>
                  <td style={{ padding: "8px 6px" }}>Ecken Ø · Gelbe Karten Ø</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.home.avgCornersFor)} · {fmtNum(match.home.avgYellow)}</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{fmtNum(match.away.avgCornersFor)} · {fmtNum(match.away.avgYellow)}</td>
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
                      <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{c.team ? `${c.team}: ` : ""}{c.label}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 20, fontWeight: 900, color: rateColor(c.p) }}>{c.p} %</div>
                      <div style={{ fontSize: 11, color: C.muted }}>{c.rate.hits}/{c.rate.games}{c.odds ? ` · Quote ${fmtOdds(c.odds)}` : ""}</div>
                    </div>
                    <AddToSlip leg={{
                      id: `Fußball:${c.match.eventId}:${c.label}:${c.team ?? ""}`,
                      sport: "Fußball",
                      eventId: c.match.eventId,
                      date: c.match.date,
                      matchLabel: `${c.match.home.team.name} – ${c.match.away.team.name}`,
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
