"use client";

import { useEffect, useState } from "react";

export type BoxPlayer = { id: string; name?: string; team?: string; PTS: number; REB: number; AST: number; "3PM": number; BLK?: number; STL?: number };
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

type EvalPick = { type: string; market?: string; direction: string; line: number; playerId?: string; teamAbbreviation?: string; name?: string };

/** Tipp nach Spielende auswerten: hit = getroffen, actual = echter Wert (undefined = nicht auswertbar) */
export function evaluatePick(pick: EvalPick, box: Boxscore, home: string, away: string): { hit: boolean; actual?: number; text: string } | undefined {
  const score = (abbr?: string) => (abbr ? box.teamScores[abbr.toUpperCase()] ?? box.teamScores[abbr] : undefined);
  const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const ou = (actual: number | undefined) => {
    if (actual === undefined) return undefined;
    const hit = pick.direction === "UNDER" ? actual < pick.line : actual > pick.line;
    return { hit, actual, text: `Ergebnis ${fmt(actual)}` };
  };
  if (pick.type === "Spieler" && pick.playerId) {
    const p = box.players.find((x) => x.id === String(pick.playerId));
    if (!p) return undefined;
    if (pick.market === "DD" || pick.market === "TD") {
      const cats = [p.PTS, p.REB, p.AST, p.BLK ?? 0, p.STL ?? 0].filter((v) => v >= 10).length;
      const hit = cats >= (pick.market === "DD" ? 2 : 3);
      return { hit, text: `${p.PTS} Pkt · ${p.REB} Reb · ${p.AST} Ast` };
    }
    const key = (pick.market ?? "PTS") as "PTS" | "REB" | "AST" | "3PM";
    return ou(p[key]);
  }
  if (pick.market === "TOTAL" || pick.type === "Gesamtpunkte") {
    const h = score(home), a = score(away);
    return ou(box.total ?? (h !== undefined && a !== undefined ? h + a : undefined));
  }
  const team = pick.teamAbbreviation?.toUpperCase();
  const other = team === home.toUpperCase() ? away : home;
  const t = score(team), o = score(other);
  if (pick.market === "WINNER") {
    if (t === undefined || o === undefined) return undefined;
    return { hit: t > o, actual: t - o, text: `${t}:${o}` };
  }
  if (pick.market === "HANDICAP") {
    if (t === undefined || o === undefined) return undefined;
    return { hit: t - o + pick.line > 0, actual: t - o, text: `${t}:${o}` };
  }
  return ou(t);
}
