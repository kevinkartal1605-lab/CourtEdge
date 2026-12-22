"use client";

/**
 * Betano-Linien für die Spielansicht – aus dem letzten Abruf im Analyse-Tab (Knopf „Betano laden“).
 * Liest nur den gespeicherten Stand (/api/betano-props GET), löst also nie eine neue Apify-Abfrage aus.
 */
import { useEffect, useState } from "react";
import { normName } from "./odds";

export type BetanoProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number };
export type BetanoEvent = { id: string; home: string; away: string; start: string; props: BetanoProp[] };
type BetanoData = { at: number; error?: string; events: BetanoEvent[] };

const MAX_AGE = 30 * 3600e3;
let cache: Promise<BetanoData | null> | null = null;

function load(): Promise<BetanoData | null> {
  if (!cache) {
    cache = fetch("/api/betano-props", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => (r?.data && !r.data.error && Date.now() - r.data.at < MAX_AGE ? (r.data as BetanoData) : null))
      .catch(() => null);
    // nach 2 Minuten neu lesen dürfen (falls inzwischen geladen wurde)
    setTimeout(() => { cache = null; }, 120e3);
  }
  return cache;
}

export function useBetano(): BetanoData | null {
  const [data, setData] = useState<BetanoData | null>(null);
  useEffect(() => { let alive = true; load().then((d) => alive && setData(d)); return () => { alive = false; }; }, []);
  return data;
}

/** Teamname passt? „Washington Wizards“ ↔ NbaGame-Team (Name, Stadt oder Kürzel) */
function sameTeam(betano: string, t: { name: string; city?: string; abbreviation: string }) {
  const b = normName(betano), n = normName(t.name);
  if (!b) return false;
  if (b === n || b.includes(n) || n.includes(b)) return true;
  const nick = n.split(" ").pop() ?? "";
  return nick.length > 3 && b.split(" ").pop() === nick;
}

export function findBetanoGame(d: BetanoData | null, home: { name: string; city?: string; abbreviation: string }, away: { name: string; city?: string; abbreviation: string }) {
  return d?.events.find((e) => sameTeam(e.home, home) && sameTeam(e.away, away));
}

/** Hauptlinie = die Linie, bei der Über- und Unter-Quote am nächsten beieinander liegen */
function mainLine(props: BetanoProp[]) {
  const by = new Map<number, { over?: number; under?: number }>();
  for (const p of props) {
    const x = by.get(p.value) ?? {};
    if (p.kind === "over") x.over = p.odds; else if (p.kind === "under") x.under = p.odds;
    by.set(p.value, x);
  }
  let best: { line: number; over: number; under: number } | undefined;
  for (const [line, x] of by) {
    if (!x.over || !x.under) continue;
    if (!best || Math.abs(x.over - x.under) < Math.abs(best.over - best.under)) best = { line, over: x.over, under: x.under };
  }
  return best;
}

/** Spieler-Punkte Über/Unter bei Betano */
export function betanoPlayerPoints(ev: BetanoEvent | undefined, playerName: string) {
  if (!ev) return undefined;
  const key = normName(playerName);
  const last = key.split(" ").pop();
  const mine = (p: BetanoProp) => {
    const n = normName(p.player ?? "");
    return n === key || (n.split(" ").pop() === last && n[0] === key[0]);
  };
  return mainLine(ev.props.filter((p) => p.type !== "game" && p.market === "points" && (p.kind === "over" || p.kind === "under") && mine(p)));
}

export function betanoTotal(ev: BetanoEvent | undefined) {
  return ev ? mainLine(ev.props.filter((p) => p.type === "game" && p.market === "total")) : undefined;
}

export function betanoTeamTotal(ev: BetanoEvent | undefined, team: { name: string; city?: string; abbreviation: string }) {
  return ev ? mainLine(ev.props.filter((p) => p.type === "game" && p.market === "team_total" && sameTeam(p.team, team))) : undefined;
}

export function betanoWinner(ev: BetanoEvent | undefined, team: { name: string; city?: string; abbreviation: string }) {
  return ev?.props.find((p) => p.type === "game" && p.market === "winner" && sameTeam(p.team, team))?.odds;
}

/** Handicap-Hauptlinie eines Teams: Quote am nächsten an der Gegenseite (≈ 1,90) */
export function betanoSpread(ev: BetanoEvent | undefined, team: { name: string; city?: string; abbreviation: string }) {
  if (!ev) return undefined;
  const mine = ev.props.filter((p) => p.type === "game" && p.market === "handicap" && sameTeam(p.team, team));
  const other = ev.props.filter((p) => p.type === "game" && p.market === "handicap" && !sameTeam(p.team, team));
  let best: { line: number; odds: number; gap: number } | undefined;
  for (const p of mine) {
    const o = other.find((x) => x.value === -p.value);
    const gap = o ? Math.abs(p.odds - o.odds) : Math.abs(p.odds - 1.9) + 1;
    if (!best || gap < best.gap) best = { line: p.value, odds: p.odds, gap };
  }
  return best && { line: best.line, odds: best.odds };
}
