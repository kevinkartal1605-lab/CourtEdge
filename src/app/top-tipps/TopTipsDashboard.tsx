"use client";

import { useEffect, useMemo, useState } from "react";
import { Flame, Trophy, Circle, Shield, Target, Layers3, Ticket } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { SlipScopeProvider, useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import SportKombi from "@/components/sport/SportKombi";
import SportSlips from "@/components/sport/SportSlips";
import type { Pick as NbaPick } from "@/lib/nba/picks";
import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { buildRow } from "@/components/courtvision/AnalysisBoard";
import { buildAutoCandidates, describePick, isTodayOrTomorrow, selectSmartPicks } from "@/lib/nba/picks";
import type { DashboardData } from "@/lib/nba/types";
import type { FootballSnapshot } from "@/lib/football/types";
import type { NhlSnapshot } from "@/lib/nhl/types";
import type { NflSnapshot } from "@/lib/nfl/types";
import { candidatesFor as soccerCandidates } from "../fussball/FootballDashboard";
import { candidatesFor as nhlCandidates, setNhlProjections } from "../eishockey/HockeyDashboard";
import { candidatesFor as nflCandidates } from "../nfl/NflDashboard";

/** Top-Tipps: die stärksten Tipps aller Sportarten an einem Ort */

type View = "all" | "nba" | "soccer" | "nhl" | "nfl" | "combined" | "slips";
type SportView = "nba" | "soccer" | "nhl" | "nfl";
const NAV = [
  { id: "all" as const, label: "Alle", icon: Flame },
  { id: "nba" as const, label: "NBA", icon: Trophy },
  { id: "soccer" as const, label: "Fußball", icon: Circle },
  { id: "nhl" as const, label: "Eishockey", icon: Target },
  { id: "nfl" as const, label: "NFL", icon: Shield },
  { id: "combined" as const, label: "Kombis", icon: Layers3 },
  { id: "slips" as const, label: "Scheine", icon: Ticket },
];
const TITLES = {
  nba: { title: "NBA", text: "Die stärksten NBA-Tipps der nächsten Spiele – Punkte, Dreier, Rebounds, Assists, Teams." },
  soccer: { title: "Fußball", text: "Die stärksten Fußball-Tipps aus allen Ligen." },
  nhl: { title: "Eishockey", text: "Die stärksten NHL-Tipps." },
  nfl: { title: "NFL", text: "Die stärksten NFL-Tipps." },
  combined: { title: "Kombi – alle Sportarten", text: "Deine gemeinsame Kombi aus NBA, Fußball, Eishockey und NFL – hinzufügen mit „+“ bei den Top-Tipps." },
  slips: { title: "Scheine – alle Sportarten", text: "Deine gespeicherten Scheine aus den Top-Tipps." },
};
const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a", bg: "#110607" };
const EMOJI: Record<SportView, string> = { nba: "🏀", soccer: "⚽", nhl: "🏒", nfl: "🏈" };
const HORIZON = 24 * 3600e3;

type Tip = { key: string; sport: SportView; label: string; game: string; date: string; rate: number; hits?: number; games?: number; leg?: SlipLeg };

const when = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

function useJson<T>(url: string) {
  const [data, setData] = useState<T | null | "error">(null);
  useEffect(() => {
    fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setData(d as T)).catch(() => setData("error"));
  }, [url]);
  return data;
}

/** Sportarten außer NBA: pro Spiel die besten Tipps (wie „Beste Tipps aller Spiele“) */
function otherTips<M extends { eventId: string; date: string }>(
  sport: "soccer" | "nhl" | "nfl", games: M[], fn: (m: M) => { leg: SlipLeg; p: number; rate: { hits: number; games: number } }[],
): Tip[] {
  const now = Date.now();
  return games
    .filter((m) => { const t = Date.parse(m.date); return t > now && t < now + HORIZON; })
    .flatMap((m) => fn(m)
      .filter((c) => c.rate.games >= 8 && c.p >= 70)
      .sort((a, b) => b.p - a.p || b.rate.games - a.rate.games)
      .slice(0, 3)
      .map((c) => ({ key: c.leg.id, sport, label: c.leg.label, game: c.leg.matchLabel, date: c.leg.date, rate: c.p, hits: c.rate.hits, games: c.rate.games, leg: c.leg })));
}

/** NBA-Tipp als Eintrag für die gemeinsame Kombi (wird dort wie in der NBA-Kombi gezeigt) */
function nbaLeg(tip: NbaPick, game: string, date: string, rate: number): SlipLeg {
  return { id: `nba:${tip.id}`, sport: "NBA", eventId: tip.gameId, date, matchLabel: game, label: describePick(tip), rate, playerId: tip.playerId, nbaPick: tip };
}

export default function TopTipsDashboard() {
  return <SlipScopeProvider scope="alle"><TopTips /></SlipScopeProvider>;
}

function TopTips() {
  const [view, setView] = useState<View>("all");
  useBackNavigation("top-view", view, setView, "all");
  const min = 70;
  // Aufteilung nach Trefferquote
  const BANDS = [
    { from: 91, to: 100, title: "91–100 %", color: C.green },
    { from: 81, to: 90, title: "81–90 %", color: C.gold },
    { from: 70, to: 80, title: "70–80 %", color: C.orange },
  ];
  const [openBand, setOpenBand] = useState<number | null>(null);
  const slip = useSportSlip("alle");

  const nba = useJson<DashboardData>("/api/dashboard");
  const soccer = useJson<FootballSnapshot>("/api/football");
  const nhl = useJson<NhlSnapshot>("/api/nhl");
  const nfl = useJson<NflSnapshot>("/api/nfl");

  const tips = useMemo(() => {
    const all: Tip[] = [];
    if (nba && nba !== "error") {
      const now = Date.now();
      for (const g of nba.games ?? []) {
        const t = g.date ? Date.parse(g.date) : NaN;
        if (g.status === "completed" || !(t > now && t < now + HORIZON) || !isTodayOrTomorrow(g.date)) continue;
        const best = selectSmartPicks(buildAutoCandidates([g], nba.forecasts ?? [], nba.teamStats ?? []), { size: 6, maxPerGame: 6, minScore: 55 });
        for (const tip of best) {
          const row = buildRow(tip);
          if (row.rate === undefined) continue;
          const game = `${g.awayTeam.abbreviation} @ ${g.homeTeam.abbreviation}`;
          const rate = Math.round(row.rate * 100);
          all.push({ key: tip.id, sport: "nba", label: describePick(tip), game, date: g.date as string, rate, hits: row.hits, games: row.values.length, leg: nbaLeg(tip, game, g.date as string, rate) });
        }
      }
    }
    if (soccer && soccer !== "error") all.push(...otherTips("soccer", soccer.matches ?? [], soccerCandidates));
    if (nhl && nhl !== "error") { setNhlProjections(nhl.projections); all.push(...otherTips("nhl", nhl.games ?? [], nhlCandidates)); }
    if (nfl && nfl !== "error") all.push(...otherTips("nfl", nfl.games ?? [], nflCandidates));
    return all.sort((a, b) => b.rate - a.rate || (b.games ?? 0) - (a.games ?? 0));
  }, [nba, soccer, nhl, nfl]);

  const loading = [nba, soccer, nhl, nfl].some((d) => d === null);
  const shown = tips.filter((t) => (view === "all" || t.sport === view) && t.rate >= min);
  const count = (s: SportView) => tips.filter((t) => t.sport === s && t.rate >= min).length;

  const inSlip = (t: Tip) => !!t.leg && slip.legs.some((l) => l.id === t.leg!.id);
  const add = (t: Tip) => { if (t.leg) slip.add(t.leg); };
  const isList = view !== "combined" && view !== "slips";

  return (
    <SportShell sport="toptipps" sportName="Top-Tipps" nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={`${tips.length} Tipps`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {view === "all" && (
          <section style={{ padding: "6px 2px" }}>
            <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>ALLE SPORTARTEN</div>
            <h1 style={{ margin: "4px 0", fontSize: 44, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Top-Tipps</h1>
            <p style={{ margin: 0, color: C.muted }}>Die stärksten Tipps der nächsten 24 Stunden aus NBA, Fußball, Eishockey und NFL – aufgeteilt nach Trefferquote: 91–100 %, 81–90 % und 70–80 %.</p>
          </section>
        )}

        {view === "combined" && <SportKombi onSaved={() => setView("slips")} introText="NBA, Fußball, Eishockey und NFL gemischt – hinzufügen mit „+“ in der Top-Tipps-Liste." />}
        {view === "slips" && <SportSlips onRestored={() => setView("combined")} />}

        {isList && <>
        <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" onClick={() => setOpenBand(null)} aria-pressed={openBand === null}
              style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${openBand === null ? C.gold : C.border}`, background: openBand === null ? C.gold : "transparent", color: openBand === null ? C.bg : C.text, fontWeight: 800, cursor: "pointer" }}>Alle · {shown.length}</button>
            {BANDS.map((b) => {
              const on = openBand === b.from;
              return (
                <button type="button" key={b.from} onClick={() => setOpenBand(on ? null : b.from)} aria-pressed={on}
                  style={{ minHeight: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? b.color : C.border}`, background: on ? b.color : "transparent", color: on ? C.bg : C.text, fontWeight: 800, cursor: "pointer" }}>
                  {b.title} · {shown.filter((t) => t.rate >= b.from && t.rate <= b.to).length}
                </button>
              );
            })}
          </div>
          {view === "all" && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 13, color: C.muted }}>
              {(["nba", "soccer", "nhl", "nfl"] as const).map((s) => <span key={s}>{EMOJI[s]} {count(s)}</span>)}
            </div>
          )}
        </section>

        {loading && <p style={{ color: C.muted, margin: 0 }}>Lade Tipps aus allen Sportarten …</p>}
        {!loading && shown.length === 0 && <p style={{ color: C.muted, margin: 0 }}>Gerade keine Tipps ab {min} % in den nächsten 24 Stunden.</p>}

        {!loading && BANDS.filter((b) => openBand === null || openBand === b.from).map((b) => {
          const list = shown.filter((t) => t.rate >= b.from && t.rate <= b.to);
          return (
            <section key={b.from} style={{ background: C.card, border: `1px solid ${C.border}`, borderLeft: `4px solid ${b.color}`, borderRadius: 16, padding: "10px 14px 4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", paddingBottom: 6 }}>
                <b style={{ fontSize: 22, color: b.color }}>{b.title}</b>
                <span style={{ color: C.muted, fontSize: 13 }}>{list.length} Tipps</span>
              </div>
              {(() => {
                const open = list.filter((t) => t.leg && !inSlip(t));
                if (!list.length) return null;
                return (
                  <button type="button" disabled={!open.length} onClick={() => slip.addMany(open.map((t) => t.leg!))}
                    style={{ width: "100%", minHeight: 44, margin: "0 0 8px", borderRadius: 12, border: `1px solid ${open.length ? b.color : C.border}`, background: open.length ? b.color : "transparent", color: open.length ? C.bg : C.muted, fontWeight: 900, fontSize: 15, cursor: open.length ? "pointer" : "default" }}>
                    {open.length ? `Alle hinzufügen (${open.length})` : "✓ Alle im Schein"}
                  </button>
                );
              })()}
              {list.length === 0 && <p style={{ color: C.muted, margin: "4px 0 10px" }}>Keine Tipps in diesem Bereich.</p>}
              {list.map((t) => {
                const on = inSlip(t);
                return (
                  <div key={t.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
                    <span style={{ minWidth: 44, textAlign: "center", fontSize: 24, fontWeight: 900, color: b.color }}>{t.rate}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>{EMOJI[t.sport]} {t.label}</div>
                      <div style={{ fontSize: 12, color: C.muted }}>{t.game} · {when(t.date)}{t.games ? ` · ${t.hits ?? Math.round((t.rate / 100) * t.games)}/${t.games} Spiele` : ""}</div>
                    </div>
                    <button type="button" onClick={() => add(t)} disabled={on} aria-label={on ? "Im Schein" : "Zum Schein"}
                      style={{ width: 46, height: 46, borderRadius: 12, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.15)" : "transparent", color: on ? C.green : C.gold, fontSize: 22, fontWeight: 900, cursor: on ? "default" : "pointer" }}>{on ? "✓" : "+"}</button>
                  </div>
                );
              })}
            </section>
          );
        })}
        {slip.legs.length > 0 && (
          <button type="button" onClick={() => setView("combined")}
            style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.gold}`, background: C.gold, color: C.bg, fontWeight: 800, fontSize: 15, cursor: "pointer" }}>
            Kombi ansehen ({slip.legs.length} {slip.legs.length === 1 ? "Tipp" : "Tipps"})
          </button>
        )}
        <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Mit „+“ landet ein Tipp in der gemeinsamen Kombi der Top-Tipps (alle Sportarten). Jede Sportart hat zusätzlich ihre eigene Kombi.</p>
        </>}
      </div>
    </SportShell>
  );
}
