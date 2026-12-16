"use client";

import { useEffect, useMemo, useState } from "react";
import { compactOdds, PROPLINE_LEAGUES, type MatchBook } from "@/lib/football/propline";

type Stored = Record<string, { fetchedAt: number; books: MatchBook[] }>;

// Bleibt auf dem Gerät gespeichert, bis neu geladen wird
const KEY = "courtedge-football-odds-v1";

function read(): Stored {
  try {
    const s = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch { return {}; }
}

export function useFootballOdds() {
  const [stored, setStored] = useState<Stored>({});
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => setStored(read()), []);

  /** Lädt die Ligen nacheinander (1 Abfrage pro Liga) */
  const load = async (slugs: string[]) => {
    const list = slugs.filter((s) => PROPLINE_LEAGUES[s]);
    if (!list.length || loading) return;
    setError("");
    let next = read();
    for (let i = 0; i < list.length; i++) {
      setLoading({ done: i, total: list.length });
      try {
        const r = await fetch(`/api/football-odds?league=${encodeURIComponent(list[i])}`, { cache: "no-store", headers: { "x-courtedge": "1" } });
        const json = await r.json().catch(() => null);
        if (!r.ok || !json) throw new Error(json?.error ?? "Quoten konnten nicht geladen werden.");
        next = { ...next, [list[i]]: { fetchedAt: Number(r.headers.get("X-Fetched-At")) || Date.now(), books: compactOdds(json) } };
        setStored(next);
        try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* optional */ }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Quoten konnten nicht geladen werden.");
        break;
      }
    }
    setLoading(null);
  };

  const books = useMemo(() => Object.values(stored).flatMap((s) => s.books), [stored]);
  return { stored, books, loading, error, load };
}

/* ---------- Selbst eingetragene Winamax-Quoten für Torschützen ---------- */
const OWN_KEY = "courtedge-own-scorer-odds-v1";
type Own = Record<string, { odds: number; date: string }>;

function readOwn(): Own {
  try {
    const all = JSON.parse(window.localStorage.getItem(OWN_KEY) ?? "{}") as Own;
    // Alte Spiele aufräumen
    return Object.fromEntries(Object.entries(all).filter(([, v]) => new Date(v.date).getTime() > Date.now() - 2 * 86400000));
  } catch { return {}; }
}

export function useOwnScorerOdds() {
  const [own, setOwn] = useState<Own>({});
  useEffect(() => setOwn(readOwn()), []);
  const set = (id: string, odds: number | undefined, date: string) => {
    const next = readOwn();
    if (odds) next[id] = { odds, date }; else delete next[id];
    setOwn(next);
    try { window.localStorage.setItem(OWN_KEY, JSON.stringify(next)); } catch { /* optional */ }
  };
  return { own, set };
}
