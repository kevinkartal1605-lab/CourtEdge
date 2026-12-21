"use client";

import { useEffect } from "react";
import { sportKeyOf, specFromLeg, type LegResult, type SettleLeg } from "@/lib/sport/settle";
import { useSportSlip, type SavedSportSlip, type SlipStatus } from "./useSportSlip";

/** Status eines Scheins aus den Einzelergebnissen */
export function slipStatusOf(slip: SavedSportSlip, results: Record<string, LegResult | undefined>): SlipStatus {
  const r = slip.legs.map((l) => results[l.id]);
  if (r.some((x) => x?.hit === false)) return "verloren";
  // Ungültige Tipps (Spieler nicht gespielt, Push) zählen nicht mit
  const live = r.filter((x) => !x?.void);
  if (r.length && r.every((x) => x?.hit === true || x?.void) && live.length) return "gewonnen";
  return "offen";
}

let running = false;

/** Wertet offene Scheine automatisch aus (beim Öffnen und alle 5 Minuten) */
export function useSportSettle() {
  const slip = useSportSlip();
  const key = slip.saved.map((s) => `${s.id}:${s.status}:${Object.keys(s.results ?? {}).length}`).join("|");

  useEffect(() => {
    const run = async () => {
      if (running) return;
      const now = Date.now();
      const todo = slip.saved.filter((s) => !s.manual && s.status === "offen");
      const legs: SettleLeg[] = [];
      const nba: { id: string; pick: Record<string, unknown> }[] = [];
      for (const s of todo) {
        for (const l of s.legs) {
          const sport = sportKeyOf(l.sport);
          const done = s.results?.[l.id]?.hit !== undefined || s.results?.[l.id]?.void;
          // NBA-Tipps (aus den Top-Tipps) über die NBA-Auswertung
          if (l.sport === "NBA" && l.nbaPick && !done && Date.parse(l.date) <= now && !nba.some((x) => x.id === l.id)) {
            const p = l.nbaPick;
            nba.push({ id: l.id, pick: { id: l.id, gameId: p.gameId ?? l.eventId, playerId: p.playerId, playerName: p.name, teamAbbreviation: p.teamAbbreviation, type: p.type, market: p.market, direction: p.direction, line: p.line } });
          }
          if (!sport || done || Date.parse(l.date) > now) continue;
          legs.push({ id: l.id, sport, league: l.league, eventId: l.eventId, spec: l.spec ?? specFromLeg(l) });
        }
      }
      if (!legs.length && !nba.length) return;
      running = true;
      try {
        // Ein Spiel pro Abfrage: mehrere ESPN-Spiele auf einmal sprengen das Cloudflare-Rechenlimit
        const byGame = new Map<string, SettleLeg[]>();
        for (const l of legs) byGame.set(`${l.sport}:${l.eventId}`, [...(byGame.get(`${l.sport}:${l.eventId}`) ?? []), l]);
        const results: Record<string, LegResult> = {};
        for (const group of [...byGame.values()].slice(0, 25)) {
          try {
            const res = await fetch("/api/sport-settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ legs: group }) });
            if (res.ok) Object.assign(results, ((await res.json()) as { results: Record<string, LegResult> }).results);
          } catch { /* nächstes Spiel */ }
        }
        // NBA: je Abfrage höchstens 2 Spiele (Cloudflare-Rechenlimit)
        const nbaGames = [...new Set(nba.map((x) => String(x.pick.gameId)))].slice(0, 12);
        for (let i = 0; i < nbaGames.length; i += 2) {
          const ids = nbaGames.slice(i, i + 2);
          try {
            const res = await fetch("/api/settlement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: nba.filter((x) => ids.includes(String(x.pick.gameId))).map((x) => x.pick) }) });
            if (!res.ok) continue;
            const payload = (await res.json()) as { evaluations?: { pickId: string; result: string; actualValue?: number; reason?: string }[] };
            for (const e of payload.evaluations ?? []) {
              if (e.result === "offen") continue;
              const text = typeof e.actualValue === "number" ? e.actualValue.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : undefined;
              results[e.pickId] = e.result === "gewonnen" ? { state: "post", hit: true, text }
                : e.result === "verloren" ? { state: "post", hit: false, text }
                : { state: "post", void: true, text, reason: e.reason ?? (e.result === "push" ? "Push – genau auf der Linie" : "Ungültig") };
            }
          } catch { /* nächstes Spiel */ }
        }
        for (const s of todo) {
          const mine = Object.fromEntries(s.legs.filter((l) => results[l.id]).map((l) => [l.id, results[l.id]]));
          if (!Object.keys(mine).length) continue;
          const merged = { ...(s.results ?? {}), ...mine };
          slip.applyResults(s.id, mine, slipStatusOf(s, merged as Record<string, LegResult>));
        }
      } catch { /* nächster Versuch später */ } finally { running = false; }
    };
    run();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") run(); }, 5 * 60e3);
    return () => window.clearInterval(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
