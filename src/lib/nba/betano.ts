"use client";

/**
 * Betano-Linien für die Spielansicht – aus dem letzten Abruf im Analyse-Tab (Knopf „Betano laden“).
 * Liest nur den gespeicherten Stand (/api/betano-props GET), löst also nie eine neue Apify-Abfrage aus.
 */
import { useEffect, useState } from "react";
import { normName } from "./odds";

export type BetanoProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number };
export type BetanoEvent = { league?: string; id: string; home: string; away: string; start: string; props: BetanoProp[] };
type BetanoData = { at: number; error?: string; events: BetanoEvent[] };

const MAX_AGE = 30 * 3600e3;
let cache: Promise<BetanoData | null> | null = null;

function load(): Promise<BetanoData | null> {
  if (!cache) {
    cache = fetch("/api/betano-props", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => (r?.data && Array.isArray(r.data.events) && Date.now() - r.data.at < MAX_AGE ? (r.data as BetanoData) : null))
      // schon gespielte Spiele raus (Anpfiff vor mehr als 4 Std.)
      .then((d) => d && { ...d, events: d.events.filter((e) => { const t = Date.parse(String(e.start ?? "")); return !t || t > Date.now() - 4 * 3600e3; }) })
      .catch(() => null);
    // nach 2 Minuten neu lesen dürfen (falls inzwischen geladen wurde)
    setTimeout(() => { cache = null; }, 120e3);
  }
  return cache;
}

const listeners = new Set<() => void>();
/** Nach einem neuen Abruf: gespeicherten Stand sofort neu lesen */
export function reloadBetano() { cache = null; listeners.forEach((f) => f()); }

export function useBetano(): BetanoData | null {
  const [data, setData] = useState<BetanoData | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => load().then((d) => alive && setData(d));
    read();
    listeners.add(read);
    return () => { alive = false; listeners.delete(read); };
  }, []);
  return data;
}

/** Nur dieses eine NBA-Spiel bei Betano laden (ca. 1,2 Cent). Gibt eine Meldung zurück. */
export async function loadBetanoGame(game: { date?: string; homeTeam: { name: string; city?: string }; awayTeam: { name: string; city?: string } }): Promise<string> {
  const full = (t: { name: string; city?: string }) => `${t.city ? `${t.city} ` : ""}${t.name}`;
  const before = (await fetch("/api/betano-props", { cache: "no-store" }).then((r) => r.json()).catch(() => null))?.data?.at ?? 0;
  const res = await fetch("/api/betano-props", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game: { league: "nba", home: full(game.homeTeam), away: full(game.awayTeam), date: game.date ?? "" } }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return j?.error ?? "Laden ging nicht.";
  // warten, bis der neue Stand gespeichert ist (meist unter 1 Minute)
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    const d = (await fetch("/api/betano-props", { cache: "no-store" }).then((r) => r.json()).catch(() => null))?.data;
    if (d && d.at > before) {
      reloadBetano();
      if (d.error) return `Fehler bei Betano: ${d.error}`;
      return d.gameLoaded && !d.gameLoaded.found ? "Betano hat dieses Spiel (noch) nicht im Angebot." : "";
    }
  }
  return "Dauert länger als sonst – schau gleich nochmal rein.";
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
