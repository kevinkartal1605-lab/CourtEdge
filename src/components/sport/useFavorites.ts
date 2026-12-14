"use client";

import { useCallback, useEffect, useState } from "react";
import type { FavSport } from "@/lib/favorites/stats";

/** Ein Favorit: Spieler, Team oder eine Line („Curry über 21,5 Punkte“) */
export type Favorite = {
  key: string;
  kind: "player" | "team" | "line" | "game";
  sport: FavSport;
  /** Spieler-ID (bei Team-Lines und Teams die Team-ID) */
  id: string;
  name: string;
  teamId?: string;
  team?: string;
  league?: string;
  image?: string;
  /** nur bei Lines */
  target?: "player" | "team";
  stat?: string;
  statLabel?: string;
  unit?: string;
  line?: number;
  dir?: "OVER" | "UNDER";
  /** nur bei Spielen: Anstoß */
  date?: string;
  addedAt: number;
};

const KEY = "courtedge-favorites-v1";
const EVENT = "courtedge-favorites-change";

export function favKey(f: Pick<Favorite, "kind" | "sport" | "id" | "stat" | "line" | "dir">) {
  return [f.kind, f.sport, f.id, f.stat ?? "", f.line ?? "", f.dir ?? ""].join(":");
}

function read(): Favorite[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Favorite[];
    // Gemerkte Spiele einen Tag nach Anstoß automatisch vergessen
    return all.filter((f) => f.kind !== "game" || !f.date || new Date(f.date).getTime() > Date.now() - 24 * 3600000);
  } catch { return []; }
}
function write(list: Favorite[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* voll/gesperrt */ }
  window.dispatchEvent(new Event(EVENT));
  syncFavorites(list);
}

/** Push-Schlüssel der CourtEdge-App (setzt die App selbst in die Seite) */
export function pushToken(): string | null {
  try { return localStorage.getItem("courtedge-push-token"); } catch { return null; }
}

/** Favoriten + Push-Schlüssel beim Server ablegen – damit Benachrichtigungen wissen, worauf sie achten sollen */
export function syncFavorites(list: Favorite[] = read()) {
  const token = pushToken();
  if (!token && !list.length) return;
  fetch("/api/favorites", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device: deviceId(), token, favorites: list }) }).catch(() => undefined);
}

/** Zufällige Geräte-Kennung (bleibt auf dem Gerät) */
export function deviceId(): string {
  try {
    let id = localStorage.getItem("courtedge-device");
    if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem("courtedge-device", id); }
    return id;
  } catch { return "unknown"; }
}

export function useFavorites() {
  const [list, setList] = useState<Favorite[]>([]);
  useEffect(() => {
    const sync = () => setList(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const has = useCallback((key: string) => list.some((f) => f.key === key), [list]);
  const toggle = useCallback((f: Omit<Favorite, "key" | "addedAt">) => {
    const key = favKey(f);
    const cur = read();
    write(cur.some((x) => x.key === key) ? cur.filter((x) => x.key !== key) : [{ ...f, key, addedAt: Date.now() }, ...cur]);
  }, []);
  const remove = useCallback((key: string) => write(read().filter((x) => x.key !== key)), []);
  return { list, has, toggle, remove };
}
