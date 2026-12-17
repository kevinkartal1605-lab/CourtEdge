"use client";

import { useEffect, useState } from "react";

export type BoxPlayer = { id: string; name?: string; team?: string; PTS: number; REB: number; AST: number; "3PM": number };
export type Boxscore = { state: string; teamScores: Record<string, number>; total?: number; players: BoxPlayer[] };

const cache = new Map<string, Promise<Boxscore | null>>();

/** Ergebnis eines beendeten Spiels (lädt nur, wenn das Spiel schon angefangen haben müsste) */
export function useFinalBoxscore(gameId: string, startIso?: string): Boxscore | null {
  const [box, setBox] = useState<Boxscore | null>(null);
  useEffect(() => {
    setBox(null);
    const start = startIso ? Date.parse(startIso) : NaN;
    if (!gameId || !Number.isFinite(start) || Date.now() < start + 2 * 3600e3) return; // frühestens ~2 Std. nach Anwurf
    let p = cache.get(gameId);
    if (!p) {
      p = fetch(`/api/boxscore?gameId=${encodeURIComponent(gameId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      cache.set(gameId, p);
    }
    let alive = true;
    p.then((d) => { if (!alive) return; if (d?.state === "post") setBox(d); else cache.delete(gameId); });
    return () => { alive = false; };
  }, [gameId, startIso]);
  return box;
}

/** Grün = Prognose erreicht (Ergebnis ≥ Prognose), Rot = nicht erreicht */
export const RESULT_GREEN = "#4fca83";
export const RESULT_RED = "#ff6b6b";
export const resultColor = (actual: number | undefined, projection: number) =>
  actual === undefined ? undefined : actual >= projection ? RESULT_GREEN : RESULT_RED;
