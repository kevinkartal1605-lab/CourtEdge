"use client";

import { useMemo } from "react";
import CombinedPicks, { type Pick } from "@/components/courtvision/CombinedPicks";
import { useSportSlip, type SlipLeg } from "./useSportSlip";

/**
 * Kombis für Fußball, Eishockey und NFL – derselbe Kombi-Builder wie bei der NBA
 * (Liste mit Quote, Analysieren mit Kacheln/Liste, Teilen als Bild/Text, TikTok).
 * Die Tipps kommen aus dem Sport-Schein („+“ in Begegnungen, Teams und Spielern).
 */

export function legToPick(leg: SlipLeg): Pick {
  const values = leg.values ?? [];
  const n = values.length;
  const type: Pick["type"] = leg.playerId ? "Spieler" : "Team";
  // Ältere Tipps ohne getrennten Markt: „Markt: Auswahl“ aufteilen
  const cut = leg.label.lastIndexOf(": ");
  const market = leg.market ?? (cut > 0 ? leg.label.slice(0, cut) : leg.label);
  const choice = leg.pick ?? (cut > 0 ? leg.label.slice(cut + 2) : leg.label);
  return {
    id: leg.id,
    gameId: leg.eventId,
    gameLabel: leg.matchLabel,
    type,
    name: market,
    label: choice,
    value: leg.projection ?? Number.NaN,
    line: leg.line ?? 0.5,
    direction: leg.dir ?? "OVER",
    quality: n >= 12 ? "high" : n >= 7 ? "medium" : n >= 5 ? "low" : "unknown",
    hitRate: leg.rate !== undefined ? leg.rate / 100 : undefined,
    sampleSize: n || undefined,
    recentValues: values,
    odds: leg.odds,
    playerId: leg.playerId,
    playerImage: leg.image,
    sport: leg.sport,
    unitLabel: leg.unit,
    binary: leg.binary ?? (!leg.values && leg.line === undefined),
  };
}

export default function SportKombi({ onSaved, onOpenPlayer }: { onSaved: () => void; onOpenPlayer?: (id: string) => void }) {
  const slip = useSportSlip();
  const picks = useMemo(() => slip.legs.map(legToPick), [slip.legs]);
  const odds = useMemo(() => Object.fromEntries(slip.legs.filter((l) => l.odds).map((l) => [l.id, l.odds as number])), [slip.legs]);

  return (
    <CombinedPicks
      games={[]}
      forecasts={[]}
      sportPicks={picks}
      manualOdds={odds}
      onManualOddsChange={(id, value) => slip.setOdds(id, value)}
      onRemovePick={(id) => slip.remove(id)}
      onClearPicks={() => slip.clear()}
      onSaveSlip={(_picks, stake) => { slip.save(stake); onSaved(); }}
      onOpenPlayer={onOpenPlayer ? (p) => { if (p.id) onOpenPlayer(p.id); } : undefined}
      introText="Alle Märkte, Team-, Spieler- und Torschützen-Auswahlen – hinzufügen mit „+“ in den Begegnungen, bei Teams oder Spielern."
    />
  );
}

export type KombiCandidate = { leg: SlipLeg; p: number; games: number };
