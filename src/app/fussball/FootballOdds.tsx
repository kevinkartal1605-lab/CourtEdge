"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { AddToSlip } from "@/components/sport/SportSlip";
import { useSportNav } from "@/components/sport/NavContext";
import { useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import type { FootballPlayer, FootballSnapshot, UpcomingMatch } from "@/lib/football/types";
import { PROPLINE_LEAGUES, type BookPrices, type ScorerOdds } from "@/lib/football/propline";
import { useOwnScorerOdds, type useFootballOdds } from "./useFootballOdds";

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492", loss: "#e5574f",
};
const fmt = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const FootballDataContext = createContext<FootballSnapshot | null>(null);

/* ---------- Knopf „Quoten laden“ ---------- */
export function OddsBar({ odds, league, leagues }: { odds: ReturnType<typeof useFootballOdds>; league: string; leagues: { slug: string; name: string }[] }) {
  const slugs = (league === "alle" ? leagues.map((l) => l.slug) : [league]).filter((s) => PROPLINE_LEAGUES[s]);
  const times = slugs.flatMap((s) => (odds.stored[s] ? [odds.stored[s].fetchedAt] : []));
  const oldest = times.length ? Math.min(...times) : null;
  const stand = oldest && new Date(oldest).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  if (!slugs.length) return <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Für diese Liga gibt es keine Winamax- oder Tipico-Quoten.</p>;
  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      <button type="button" disabled={Boolean(odds.loading)} onClick={() => odds.load(slugs)}
        style={{ minHeight: 46, borderRadius: 12, border: 0, background: C.gold, color: C.bg, fontSize: 15, fontWeight: 900, cursor: "pointer", opacity: odds.loading ? 0.7 : 1 }}>
        {odds.loading ? `Lade Quoten … ${odds.loading.done + 1} von ${odds.loading.total}` : times.length ? "Quoten neu laden" : "Quoten laden"}
      </button>
      <span role="status" style={{ fontSize: 12, color: odds.error ? C.loss : C.muted }}>
        {odds.error || (stand
          ? `Stand ${stand}${times.length < slugs.length ? ` · ${times.length} von ${slugs.length} Ligen geladen` : ""}. W = Winamax (Frankreich), T = Tipico, ohne Buchstabe = ESPN.`
          : `Winamax und Tipico, dazu Torschützen von Unibet. ${slugs.length === 1 ? "1 Abfrage" : `${slugs.length} Abfragen (eine pro Liga)`} von 1.000 am Tag.`)}
      </span>
    </section>
  );
}

/* ---------- Winamax und Tipico nebeneinander ---------- */
export function BookRows({ match }: { match: UpcomingMatch }) {
  const b = match.book;
  const rows = ([["Winamax", b?.winamax], ["Tipico", b?.tipico]] as [string, BookPrices | undefined][]).filter((r): r is [string, BookPrices] => Boolean(r[1]));
  if (!rows.length) return null;
  const cols: [string, string][] = [["1", "1"], ["X", "X"], ["2", "2"], ["o2.5", "Ü 2,5"], ["btts-ja", "BTTS"]];
  return (
    <div role="table" aria-label="Quoten" style={{ display: "grid", gridTemplateColumns: "64px repeat(5, minmax(0, 1fr))", gap: 4, fontSize: 12, textAlign: "center", alignItems: "center" }}>
      <span />
      {cols.map(([k, label]) => <span key={k} style={{ color: C.muted, fontSize: 10, fontWeight: 700 }}>{label}</span>)}
      {rows.map(([name, prices]) => [
        <span key={name} style={{ color: C.muted, textAlign: "left", fontWeight: 700 }}>{name}</span>,
        ...cols.map(([k]) => {
          const best = rows.length > 1 && prices[k] && rows.every(([, p]) => !p[k] || p[k] <= prices[k]) && rows.some(([, p]) => p[k] && p[k] < prices[k]);
          return <b key={name + k} style={{ background: C.soft, borderRadius: 7, padding: "5px 2px", color: best ? C.win : C.text }}>{prices[k] ? fmt(prices[k]) : "–"}</b>;
        }),
      ])}
    </div>
  );
}

/* ---------- Torschützen: Unibet als Vergleich, Winamax selbst eintragen ---------- */
/** Chance auf mindestens ein Tor – gleiche Rechnung wie im Spielerprofil */
export function scoreChance(player: FootballPlayer, opponentGa: number | null, leagueGa: number): number {
  const recent = player.games.slice(0, 10);
  const avg = recent.length ? recent.reduce((a, g) => a + g.goals, 0) / recent.length : 0;
  const expected = (0.6 * avg + 0.4 * (player.goals / (player.gamesPlayed || 1))) * (opponentGa ? opponentGa / leagueGa : 1);
  return (1 - Math.exp(-expected)) * 100;
}

function ScorerRow({ scorer, match, chance, teamName }: { scorer: ScorerOdds; match: UpcomingMatch; chance: number | null; teamName?: string }) {
  const { own, set } = useOwnScorerOdds();
  const slip = useSportSlip();
  const nav = useSportNav();
  const id = `Fußball:${match.eventId}:player:${scorer.playerId}:goals:OVER:0.5`;
  const mine = own[id]?.odds;
  const [raw, setRaw] = useState<string | null>(null);
  const leg: SlipLeg = {
    id, sport: "Fußball", eventId: match.eventId, date: match.date,
    matchLabel: `${match.home.team.name} – ${match.away.team.name}`,
    label: `${scorer.name}: trifft (jederzeit)`,
    rate: chance === null ? undefined : Math.round(chance), odds: mine,
  };
  const diff = mine ? Math.round((mine / scorer.odds - 1) * 100) : null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, borderTop: `1px solid ${C.border}`, padding: "8px 0" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <button type="button" disabled={chance === null || !nav.openPlayer} onClick={() => nav.openPlayer?.(scorer.playerId)}
          style={{ display: "block", maxWidth: "100%", background: "none", border: 0, padding: 0, color: C.text, fontSize: 14, fontWeight: 800, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scorer.name}</button>
        <div style={{ fontSize: 11, color: C.muted }}>
          {teamName ? `${teamName} · ` : ""}{chance === null ? "keine Statistik" : `trifft zu ${Math.round(chance)} %`}
          {diff !== null && <b style={{ color: diff > 0 ? C.win : diff < 0 ? C.loss : C.muted }}> · {diff === 0 ? "gleich" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} %`}</b>}
        </div>
      </div>
      <b style={{ width: 46, textAlign: "center", fontSize: 14 }}>{fmt(scorer.odds)}</b>
      <input inputMode="decimal" aria-label={`Winamax-Quote für ${scorer.name}`} placeholder="Quote" value={raw ?? (mine ? fmt(mine) : "")}
        onChange={(e) => {
          setRaw(e.target.value);
          const n = Number(e.target.value.replace(",", "."));
          const value = Number.isFinite(n) && n > 1 ? n : undefined;
          set(id, value, match.date);
          if (slip.has(id)) slip.setOdds(id, value);
        }}
        onBlur={() => setRaw(null)}
        style={{ width: 66, minHeight: 44, borderRadius: 10, border: `1px solid ${mine ? C.gold : C.border}`, background: C.bg, color: C.text, fontSize: 16, fontWeight: 700, textAlign: "center" }} />
      <AddToSlip leg={leg} />
    </div>
  );
}

export function ScorerOddsList({ match }: { match: UpcomingMatch }) {
  const data = useContext(FootballDataContext);
  const [all, setAll] = useState(false);
  const scorers = match.book?.scorers ?? [];
  const players = useMemo(() => new Map((data?.players ?? []).map((p) => [p.id, p])), [data]);
  const leagueGa = useMemo(() => {
    const ga = Object.values(data?.teams ?? {}).flatMap((t) => t.matches.slice(0, 10).map((m) => m.goalsAgainst));
    return (ga.length ? ga.reduce((a, b) => a + b, 0) / ga.length : 0) || 1.4;
  }, [data]);
  if (!scorers.length) return null;
  return (
    <section style={{ background: C.soft, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
      <div style={{ fontSize: 14, fontWeight: 800 }}>Torschützen (jederzeit)</div>
      <p style={{ margin: "2px 0 8px", fontSize: 11, color: C.muted }}>Unibet ist nur der Vergleich. Trag daneben die Quote aus deiner Winamax-App ein: Grün heißt, sie ist besser als bei Unibet.</p>
      <div style={{ display: "flex", gap: 8, fontSize: 10, color: C.muted, fontWeight: 700, paddingBottom: 4 }}>
        <span style={{ flex: 1 }} /><span style={{ width: 46, textAlign: "center" }}>Unibet</span><span style={{ width: 66, textAlign: "center" }}>Winamax</span><span style={{ width: 44 }} />
      </div>
      {(all ? scorers : scorers.slice(0, 8)).map((s) => {
        const p = players.get(s.playerId);
        const side = p?.teamId === match.home.team.id ? match.home : p?.teamId === match.away.team.id ? match.away : undefined;
        const opp = side === match.home ? match.away : match.home;
        return <ScorerRow key={s.playerId} scorer={s} match={match} teamName={side?.team.name} chance={p && side ? scoreChance(p, opp.avgGoalsAgainst, leagueGa) : null} />;
      })}
      {scorers.length > 8 && (
        <button type="button" onClick={() => setAll(!all)} style={{ width: "100%", minHeight: 44, border: 0, borderTop: `1px solid ${C.border}`, background: "none", color: C.gold, fontWeight: 800, cursor: "pointer" }}>
          {all ? "Weniger anzeigen" : `Alle ${scorers.length} Spieler anzeigen`}
        </button>
      )}
    </section>
  );
}
