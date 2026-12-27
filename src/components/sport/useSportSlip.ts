"use client";

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import type { Spec } from "@/lib/sport/settle";

/** Ein Tipp im Sport-Schein (Fußball, Eishockey, NFL – bei Top-Tipps auch NBA) */
export type SlipLeg = {
  id: string;
  sport: "Fußball" | "Eishockey" | "NFL" | "NBA" | "BB EU";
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
  /** NBA-Tipp (nur Top-Tipps): der fertige NBA-Pick, wird unverändert angezeigt */
  nbaPick?: import("@/lib/nba/picks").Pick;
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
  results?: Record<string, { hit?: boolean; void?: boolean; text?: string; score?: string; state?: string; reason?: string }>;
  /** Status von Hand gesetzt (dann nicht mehr automatisch überschreiben) */
  manual?: boolean;
};

type State = { legs: SlipLeg[]; saved: SavedSportSlip[] };

/**
 * Jeder Bereich hat seine eigene Kombi und eigene Scheine: Fußball, Eishockey, NFL
 * und „alle“ (Top-Tipps, alle Sportarten gemischt). Die NBA hat ihre eigenen (useSavedSlips).
 * Welcher Bereich gilt, setzt die Seite mit <SlipScopeProvider scope="…">.
 * Ohne Bereich („auto“, z. B. Favoriten) landet ein Tipp in der Kombi seiner Sportart.
 */
export type SlipScope = "fussball" | "eishockey" | "nfl" | "bbeu" | "alle";
const SCOPES: SlipScope[] = ["fussball", "eishockey", "nfl", "bbeu", "alle"];
export const scopeOfSport = (sport: string): SlipScope =>
  sport === "Fußball" ? "fussball" : sport === "Eishockey" ? "eishockey" : sport === "NFL" ? "nfl" : sport === "BB EU" ? "bbeu" : "alle";

export const SlipScopeContext = createContext<SlipScope | null>(null);
export function SlipScopeProvider({ scope, children }: { scope: SlipScope; children: ReactNode }) {
  return createElement(SlipScopeContext.Provider, { value: scope }, children);
}

// Lokal im Browser gespeichert, ein Eintrag pro Bereich
const OLD_KEY = "courtedge-sport-slip-v1";
const keyOf = (scope: SlipScope) => `courtedge-slip-v2-${scope}`;
const states: Record<SlipScope, State> = { fussball: { legs: [], saved: [] }, eishockey: { legs: [], saved: [] }, nfl: { legs: [], saved: [] }, bbeu: { legs: [], saved: [] }, alle: { legs: [], saved: [] } };
let loaded = false;
const listeners = new Set<() => void>();

const parse = (raw: string | null): State | null => {
  try {
    const v = JSON.parse(raw ?? "null");
    return v ? { legs: Array.isArray(v.legs) ? v.legs : [], saved: Array.isArray(v.saved) ? v.saved : [] } : null;
  } catch { return null; }
};

/** Einmalig: der alte gemeinsame Schein wird nach Sportart aufgeteilt (gemischte Scheine → „alle“). */
function migrate() {
  const ls = window.localStorage;
  if (SCOPES.some((s) => ls.getItem(keyOf(s)) !== null)) return;
  const old = parse(ls.getItem(OLD_KEY));
  if (!old) return;
  const next: Record<SlipScope, State> = { fussball: { legs: [], saved: [] }, eishockey: { legs: [], saved: [] }, nfl: { legs: [], saved: [] }, bbeu: { legs: [], saved: [] }, alle: { legs: [], saved: [] } };
  for (const l of old.legs) next[scopeOfSport(l.sport)].legs.push(l);
  for (const s of old.saved) {
    const sports = new Set(s.legs.map((l) => scopeOfSport(l.sport)));
    next[sports.size === 1 ? [...sports][0] : "alle"].saved.push(s);
  }
  for (const s of SCOPES) ls.setItem(keyOf(s), JSON.stringify(next[s]));
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { migrate(); } catch { /* optional */ }
  for (const s of SCOPES) {
    const v = parse(window.localStorage.getItem(keyOf(s)));
    if (v) states[s] = v;
  }
}

function update(scope: SlipScope, next: State) {
  states[scope] = next;
  try { window.localStorage.setItem(keyOf(scope), JSON.stringify(next)); } catch { /* optional */ }
  listeners.forEach((l) => l());
}

export const totalOddsOf = (legs: SlipLeg[]) =>
  legs.length && legs.every((l) => l.odds && l.odds > 1)
    ? Math.round(legs.reduce((p, l) => p * (l.odds as number), 1) * 100) / 100
    : null;

export function useSportSlip(scopeArg?: SlipScope) {
  const ctx = useContext(SlipScopeContext);
  const fixed = scopeArg ?? ctx; // null = automatisch nach Sportart des Tipps
  const [, force] = useState(0);
  useEffect(() => {
    load();
    const listener = () => force((x) => x + 1);
    listeners.add(listener);
    force((x) => x + 1);
    const onStorage = (e: StorageEvent) => {
      if (!e.key?.startsWith("courtedge-slip-v2-")) return;
      loaded = false;
      load();
      listener();
    };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
  }, []);

  const scope: SlipScope = fixed ?? "alle";
  const state = states[scope];
  const target = (leg: SlipLeg): SlipScope => fixed ?? scopeOfSport(leg.sport);
  const set = (next: State) => update(scope, next);

  return {
    scope: fixed,
    legs: fixed ? state.legs : [],
    saved: fixed ? state.saved : [],
    has: (id: string) => (fixed ? state.legs : SCOPES.flatMap((s) => states[s].legs)).some((l) => l.id === id),
    toggle: (leg: SlipLeg) => {
      const t = target(leg), st = states[t];
      update(t, { ...st, legs: st.legs.some((l) => l.id === leg.id) ? st.legs.filter((l) => l.id !== leg.id) : [...st.legs, leg] });
    },
    remove: (id: string) => set({ ...state, legs: state.legs.filter((l) => l.id !== id) }),
    setOdds: (id: string, odds: number | undefined) =>
      set({ ...state, legs: state.legs.map((l) => (l.id === id ? { ...l, odds } : l)) }),
    clear: () => set({ ...state, legs: [] }),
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
      set({ legs: [], saved: [slip, ...state.saved] });
    },
    setStatus: (id: string, status: SlipStatus) =>
      set({ ...state, saved: state.saved.map((s) => (s.id === id ? { ...s, status, manual: true } : s)) }),
    /** Automatische Auswertung eintragen (ändert keine von Hand gesetzten Status) */
    applyResults: (id: string, results: SavedSportSlip["results"], status: SlipStatus) =>
      set({ ...state, saved: state.saved.map((s) => (s.id === id ? { ...s, results: { ...(s.results ?? {}), ...(results ?? {}) }, status: s.manual ? s.status : status } : s)) }),
    add: (leg: SlipLeg) => {
      const t = target(leg), st = states[t];
      if (!st.legs.some((l) => l.id === leg.id)) update(t, { ...st, legs: [...st.legs, leg] });
    },
    addMany: (legs: SlipLeg[]) => set({ ...state, legs: [...state.legs, ...legs.filter((l) => !state.legs.some((x) => x.id === l.id))] }),
    deleteSaved: (id: string) => set({ ...state, saved: state.saved.filter((s) => s.id !== id) }),
  };
}

/* ---------- Scheine aus „alle“ (Top-Tipps/Analyse) in den Bereich ihrer Sportart kopieren ---------- */

/** Bereich, in den ein Schein passt – null, wenn er mehrere Sportarten mischt */
export function slipTarget(slip: SavedSportSlip): SlipScope | "nba" | null {
  const sports = [...new Set(slip.legs.map((l) => l.sport))];
  if (sports.length !== 1) return null;
  // Ohne fertigen NBA-Pick könnte der NBA-Bereich den Tipp nicht auswerten
  if (sports[0] === "NBA") return slip.legs.every((l) => l.nbaPick) ? "nba" : null;
  return scopeOfSport(sports[0]);
}

/** Liegt der Schein schon im Bereich? (Kopien behalten ihre ID, dadurch landet nichts doppelt) */
export const isInScope = (scope: SlipScope, id: string) => states[scope].saved.some((s) => s.id === id);

/** Kopiert einen gespeicherten Schein; das Original bleibt. true = liegt danach dauerhaft im Bereich */
export function copySlipTo(scope: SlipScope, slip: SavedSportSlip): boolean {
  load();
  if (isInScope(scope, slip.id)) return true;
  const st = states[scope];
  const saved = [...st.saved, structuredClone(slip)].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  update(scope, { ...st, saved });
  try { return !!parse(window.localStorage.getItem(keyOf(scope)))?.saved.some((s) => s.id === slip.id); } catch { return false; }
}
