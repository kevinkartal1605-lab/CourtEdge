"use client";

import { favKey, useFavorites, type Favorite } from "./useFavorites";

type NewFav = Omit<Favorite, "key" | "addedAt">;

/** Stern für Spieler oder Teams (im Profil-Kopf) */
export function FavStar({ fav, size = 26 }: { fav: NewFav; size?: number }) {
  const { has, toggle } = useFavorites();
  const on = has(favKey(fav));
  return (
    <button type="button" onClick={() => toggle(fav)} aria-pressed={on} aria-label={on ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen"}
      style={{ background: on ? "#e8b339" : "rgba(0,0,0,.35)", border: "1px solid #e8b339", color: on ? "#1a0507" : "#e8b339", borderRadius: 999, minHeight: 40, padding: "0 14px", display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 800, fontSize: 14, cursor: "pointer", whiteSpace: "nowrap" }}>
      <span style={{ fontSize: size * 0.7, lineHeight: 1 }}>{on ? "★" : "☆"}</span>{on ? "Favorit" : "Favorisieren"}
    </button>
  );
}

/** „Line merken“ neben „Zum Wettschein“ */
export function FavLineButton({ fav }: { fav: NewFav }) {
  const { has, toggle } = useFavorites();
  const on = has(favKey(fav));
  return (
    <button type="button" onClick={() => toggle(fav)} aria-pressed={on}
      style={{ minHeight: 50, padding: "0 18px", border: "1px solid #e8b339", background: on ? "#e8b339" : "transparent", color: on ? "#1a0507" : "#e8b339", fontWeight: 900, fontSize: 16, letterSpacing: 1, cursor: "pointer" }}>
      {on ? "★ Line gemerkt" : "☆ Line merken"}
    </button>
  );
}
