"use client";

import { useState } from "react";
import SlateShareBar from "@/components/courtvision/SlateShareBar";
import type { SlateOptions } from "@/components/courtvision/shareSlate";
import type { GameForecast, NbaGame } from "@/lib/nba/types";
import { useSportSlip, type SlipLeg } from "./useSportSlip";

const C = { card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80", hit: "#4fca83" };

/** Ein Spiel in Kurzform – daraus baut der Spieltag-Zettel sein Bild */
export type SlateGame = {
  id: string; date: string; league?: string;
  home: { abbreviation: string; name: string }; away: { abbreviation: string; name: string };
  /** Siegchancen in % (Fußball: ohne Unentschieden) und erwartete Punkte/Tore */
  homeWin: number; awayWin: number; homeScore?: number; awayScore?: number;
};
export type TipCandidate = { leg: SlipLeg; p: number; games: number; date: string };

const MIN_RATE = 75;
const PER_GAME = 3;

/** „Spieltag-Zettel“ + „Beste Tipps aller Spiele“ wie bei der NBA */
export default function SportSlateTools({ games, candidates, options }: { games: SlateGame[]; candidates: TipCandidate[]; options: SlateOptions }) {
  const slip = useSportSlip();
  const [status, setStatus] = useState<string | null>(null);
  const now = Date.now();
  const soon = (d: string) => { const t = new Date(d).getTime(); return t > now - 30 * 60000 && t < now + 24 * 3600000; };
  const upcoming = games.filter((g) => soon(g.date));

  // Für den Zettel in das NBA-Format bringen (gleiche Zeichen-Logik)
  const asGames = upcoming.map((g) => ({ id: g.id, date: g.date, status: "scheduled", league: g.league, homeTeam: g.home, awayTeam: g.away })) as unknown as NbaGame[];
  const asForecasts = upcoming.map((g) => ({
    gameId: g.id, homeWinProbability: g.homeWin / 100, awayWinProbability: g.awayWin / 100, playerProjections: [],
    teamPointsProjections: g.homeScore !== undefined && g.awayScore !== undefined
      ? [{ teamAbbreviation: g.home.abbreviation, projectedPoints: g.homeScore }, { teamAbbreviation: g.away.abbreviation, projectedPoints: g.awayScore }] : undefined,
  })) as unknown as GameForecast[];

  function addAll() {
    const byGame = new Map<string, TipCandidate[]>();
    for (const c of candidates) {
      if (!soon(c.date) || c.p < MIN_RATE || c.games < 5) continue;
      byGame.set(c.leg.eventId, [...(byGame.get(c.leg.eventId) ?? []), c]);
    }
    let added = 0;
    for (const list of byGame.values()) {
      for (const c of list.sort((a, b) => b.p - a.p || (b.leg.odds ?? 0) - (a.leg.odds ?? 0)).slice(0, PER_GAME)) {
        if (!slip.has(c.leg.id)) { slip.toggle(c.leg); added++; }
      }
    }
    setStatus(added ? `${added} ${added === 1 ? "Tipp" : "Tipps"} aus ${byGame.size} ${byGame.size === 1 ? "Spiel" : "Spielen"} im Schein (je Spiel die besten ${PER_GAME}).`
      : byGame.size ? "Alle starken Tipps sind schon im Schein." : "Gerade keine Tipps ab 75 % in den nächsten 24 Std.");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
      <SlateShareBar games={asGames} forecasts={asForecasts} options={options} />
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: "10px 12px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: "1 1 180px" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: C.text }}>⚡ Beste Tipps aller Spiele</div>
          <div style={{ fontSize: 11, color: C.muted }}>
            {upcoming.length ? `${upcoming.length} ${upcoming.length === 1 ? "Spiel" : "Spiele"} in den nächsten 24 Std. – nur starke Tipps ab 75 % Trefferquote, je Spiel die besten ${PER_GAME}` : "Gerade keine anstehenden Spiele in den nächsten 24 Std."}
          </div>
        </div>
        <button type="button" disabled={!upcoming.length} onClick={addAll}
          style={{ background: C.soft, color: C.text, border: `1px solid ${C.border}`, borderRadius: 20, padding: "7px 14px", fontWeight: 800, fontSize: 13, cursor: upcoming.length ? "pointer" : "not-allowed", opacity: upcoming.length ? 1 : 0.5 }}>
          Alle Spiele in Kombi
        </button>
        {status && <div role="status" style={{ flexBasis: "100%", fontSize: 12, fontWeight: 700, color: C.hit }}>{status}</div>}
      </section>
    </div>
  );
}
