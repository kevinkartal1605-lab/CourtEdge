"use client";

import { useEffect, useState } from "react";
import type { Spec } from "@/lib/sport/settle";

/** Ein Tipp im Sport-Schein (Fußball, Eishockey, NFL) */
export type SlipLeg = {
  id: string;
  sport: "Fußball" | "Eishockey" | "NFL";
  eventId: string;
  date: string;
  matchLabel: string;
  label: string;
  /** Trefferquote in Prozent, falls bekannt */
  rate?: number;
  odds?: number;
  /** Regel für die automatische Auswertung */
  spec?: Spec;
  /** ESPN-Liga (Fußball), z. B. ger.1 */
  league?: string;
  /** Eigener Tipp (selbst eingetragen) */
  custom?: boolean;
  /** Verlauf wie bei der NBA: Werte der letzten Spiele (neuestes zuerst) */
  values?: number[];
  line?: number;
  dir?: "OVER" | "UNDER";
  /** true = Ja/Nein-Markt (Werte 1/0) */
  binary?: boolean;
  /** Markt (z. B. „Tore Gesamt“) und Auswahl (z. B. „Über 5,5“) getrennt */
  market?: string;
  pick?: string;
  unit?: string;
  playerId?: string;
  image?: string;
  projection?: number;
};

export type SlipStatus = "offen" | "gewonnen" | "verloren";

export type SavedSportSlip = {
  id: string;
  createdAt: string;
  legs: SlipLeg[];
  stake: number;
  totalOdds: number | null;
  status: SlipStatus;
  /** Ergebnis je Tipp (automatisch ausgewertet) */
  results?: Record<string, { hit?: boolean; text?: string; score?: string; state?: string }>;
  /** Status von Hand gesetzt (dann nicht mehr automatisch überschreiben) */
  manual?: boolean;
};

type State = { legs: SlipLeg[]; saved: SavedSportSlip[] };

// Lokal im Browser gespeichert (getrennt von den NBA-Scheinen)
const KEY = "courtedge-sport-slip-v1";
let state: State = { legs: [], saved: [] };
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (stored) state = { legs: Array.isArray(stored.legs) ? stored.legs : [], saved: Array.isArray(stored.saved) ? stored.saved : [] };
  } catch { /* leer starten */ }
}

function update(next: State) {
  state = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* optional */ }
  listeners.forEach((l) => l());
}

export const totalOddsOf = (legs: SlipLeg[]) =>
  legs.length && legs.every((l) => l.odds && l.odds > 1)
    ? Math.round(legs.reduce((p, l) => p * (l.odds as number), 1) * 100) / 100
    : null;

export function useSportSlip() {
  const [, force] = useState(0);
  useEffect(() => {
    load();
    const listener = () => force((x) => x + 1);
    listeners.add(listener);
    force((x) => x + 1);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      loaded = false;
      load();
      listener();
    };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
  }, []);

  return {
    legs: state.legs,
    saved: state.saved,
    has: (id: string) => state.legs.some((l) => l.id === id),
    toggle: (leg: SlipLeg) =>
      update({ ...state, legs: state.legs.some((l) => l.id === leg.id) ? state.legs.filter((l) => l.id !== leg.id) : [...state.legs, leg] }),
    remove: (id: string) => update({ ...state, legs: state.legs.filter((l) => l.id !== id) }),
    setOdds: (id: string, odds: number | undefined) =>
      update({ ...state, legs: state.legs.map((l) => (l.id === id ? { ...l, odds } : l)) }),
    clear: () => update({ ...state, legs: [] }),
    save: (stake: number) => {
      if (!state.legs.length) return;
      const slip: SavedSportSlip = {
        id: `${Date.now()}`,
        createdAt: new Date().toISOString(),
        legs: state.legs,
        stake,
        totalOdds: totalOddsOf(state.legs),
        status: "offen",
      };
      update({ legs: [], saved: [slip, ...state.saved] });
    },
    setStatus: (id: string, status: SlipStatus) =>
      update({ ...state, saved: state.saved.map((s) => (s.id === id ? { ...s, status, manual: true } : s)) }),
    /** Automatische Auswertung eintragen (ändert keine von Hand gesetzten Status) */
    applyResults: (id: string, results: SavedSportSlip["results"], status: SlipStatus) =>
      update({ ...state, saved: state.saved.map((s) => (s.id === id ? { ...s, results: { ...(s.results ?? {}), ...(results ?? {}) }, status: s.manual ? s.status : status } : s)) }),
    add: (leg: SlipLeg) => { if (!state.legs.some((l) => l.id === leg.id)) update({ ...state, legs: [...state.legs, leg] }); },
    addMany: (legs: SlipLeg[]) => update({ ...state, legs: [...state.legs, ...legs.filter((l) => !state.legs.some((x) => x.id === l.id))] }),
    deleteSaved: (id: string) => update({ ...state, saved: state.saved.filter((s) => s.id !== id) }),
  };
}
