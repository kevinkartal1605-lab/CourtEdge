"use client";

import { useEffect, useState } from "react";

/** Echte Quoten aus /api/odds (PropLine) */
export type PropLine = { l: number; o?: number; u?: number; b: string };
export type GameOdds = {
  id: string; start: string; home: string; away: string; homeName: string; awayName: string;
  ml?: { book: string; home?: number; away?: number };
  spread?: { book: string; home: number; homeOdds?: number; away: number; awayOdds?: number };
  total?: { book: string; line: number; over?: number; under?: number };
  props: Record<string, { n: string; t?: string; m: Record<string, PropLine> }>;
};
export type OddsPackage = { updatedAt: string | null; games: GameOdds[] };

let cache: Promise<OddsPackage> | null = null;
let cachedAt = 0;

function load(): Promise<OddsPackage> {
  if (!cache || Date.now() - cachedAt > 10 * 60e3) {
    cachedAt = Date.now();
    cache = fetch("/api/odds").then((r) => (r.ok ? r.json() : { updatedAt: null, games: [] })).catch(() => ({ updatedAt: null, games: [] }));
  }
  return cache;
}

export function useNbaOdds(): OddsPackage | null {
  const [data, setData] = useState<OddsPackage | null>(null);
  useEffect(() => { let alive = true; load().then((d) => alive && setData(d)); return () => { alive = false; }; }, []);
  return data;
}

export const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

/** Passendes Spiel: gleiche Teams (Kürzel), notfalls gleicher Tag + ein Team */
export function findGameOdds(pkg: OddsPackage | null, home: string, away: string, date?: string): GameOdds | undefined {
  if (!pkg?.games?.length) return undefined;
  const H = home.toUpperCase(), A = away.toUpperCase();
  const exact = pkg.games.filter((g) => g.home === H && g.away === A);
  if (exact.length) {
    if (!date || exact.length === 1) return exact[0];
    const t = Date.parse(date);
    return exact.sort((a, b) => Math.abs(Date.parse(a.start) - t) - Math.abs(Date.parse(b.start) - t))[0];
  }
  if (!date) return undefined;
  const t = Date.parse(date);
  return pkg.games.find((g) => (g.home === H || g.away === A) && Math.abs(Date.parse(g.start) - t) < 12 * 3600e3);
}

/** Spieler-Linie: exakter Name, sonst Nachname + Team (wenn eindeutig) */
export function findPlayerLine(game: GameOdds | undefined, name: string, team: string, code: string): PropLine | undefined {
  if (!game) return undefined;
  const key = normName(name);
  const hit = game.props[key];
  if (hit?.m[code]) return hit.m[code];
  const last = key.split(" ").pop();
  const first = key[0];
  const cands = Object.entries(game.props).filter(([k, v]) => k.split(" ").pop() === last && k[0] === first && (!v.t || v.t === team.toUpperCase()));
  return cands.length === 1 ? cands[0][1].m[code] : undefined;
}

export const fmtOdds = (n?: number) => (n === undefined ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
