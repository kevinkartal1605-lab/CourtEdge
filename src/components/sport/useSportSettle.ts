"use client";

import { useEffect } from "react";
import { sportKeyOf, specFromLeg, type LegResult, type SettleLeg } from "@/lib/sport/settle";
import { useSportSlip, type SavedSportSlip, type SlipStatus } from "./useSportSlip";

/** Status eines Scheins aus den Einzelergebnissen */
export function slipStatusOf(slip: SavedSportSlip, results: Record<string, LegResult | undefined>): SlipStatus {
  const r = slip.legs.map((l) => results[l.id]);
  if (r.some((x) => x?.hit === false)) return "verloren";
  if (r.length && r.every((x) => x?.hit === true)) return "gewonnen";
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
      for (const s of todo) {
        for (const l of s.legs) {
          const sport = sportKeyOf(l.sport);
          const done = s.results?.[l.id]?.hit !== undefined;
          if (!sport || done || Date.parse(l.date) > now) continue;
          legs.push({ id: l.id, sport, league: l.league, eventId: l.eventId, spec: l.spec ?? specFromLeg(l) });
        }
      }
      if (!legs.length) return;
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
