"use client";

import { useEffect, useMemo, useState } from "react";
import SportSlip, { AddToSlip } from "@/components/sport/SportSlip";
import MarketBoard, { flattenBoard, ladder, rateOf, signedLine, yesNo, type BoardGroup, type MatchMeta } from "@/components/sport/MarketBoard";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import type { NhlMarketKey as MarketKey, NhlRate as Rate, NhlSnapshot, NhlTeamForm as TeamForm, NhlUpcomingGame as UpcomingMatch } from "@/lib/nhl/types";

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

export default function HockeyDashboard() {
  const [data, setData] = useState<NhlSnapshot | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"spiele" | "tipps">("spiele");
  const [threshold, setThreshold] = useState(80);

  useEffect(() => {
    fetch("/api/nhl", { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Eishockey-Daten konnten nicht geladen werden.");
        setData(json as NhlSnapshot);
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
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: C.gold }}>COURTEDGE · EISHOCKEY</div>
            <h1 style={{ margin: "4px 0 0", fontSize: 26 }}>Spiele & Tipp-Kandidaten</h1>
            {data && <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>Stand: {new Date(data.generatedAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })} · Daten: ESPN</div>}
          </div>
          <nav style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
            <a href="/" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>← NBA</a>
            <a href="/fussball" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>Fußball →</a>
            <a href="/nfl" style={{ color: C.gold, fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>NFL →</a>
          </nav>
        </header>

        {error && <p style={{ color: C.loss, margin: 0 }}>{error}</p>}
        {!data && !error && <p style={{ color: C.muted, margin: 0 }}>Lade Eishockey-Daten …</p>}

        {data && (
          <>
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
                <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Trefferquote in den letzten 10 Spielen (bei Spiel-Märkten beide Teams zusammen). Tore zählen inkl. Verlängerung, außer bei „nach 60 Min.“. Nur mit mindestens 8 auswertbaren Spielen.</p>
                {candidates.length === 0 && <p style={{ color: C.muted }}>Keine Kandidaten über {threshold} %.</p>}
                {candidates.slice(0, 80).map((c, i) => (
                  <div key={`${c.match.eventId}-${c.label}-${c.team ?? ""}-${i}`}
                    style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 10, display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: C.muted }}>NHL · {shortDate(c.match.date)} {timeLabel(c.match.date)}</div>
                      <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.match.away.team.name} @ {c.match.home.team.name}</div>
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
