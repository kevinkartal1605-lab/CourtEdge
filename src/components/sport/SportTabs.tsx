"use client";

import { useEffect, type ReactNode } from "react";
import { pushToken, syncFavorites } from "./useFavorites";
import styles from "../courtvision/CourtVisionDashboard.module.css";

export type SportKey = "nba" | "fussball" | "eishockey" | "nfl" | "favoriten" | "toptipps" | "analyse" | "bbeu";

const SPORTS: { key: SportKey; href: string; label: string; icon: ReactNode }[] = [
  {
    key: "nba", href: "/", label: "NBA",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2v20M5 5c3 3 3 11 0 14M19 5c-3 3-3 11 0 14" /></svg>,
  },
  {
    key: "fussball", href: "/fussball", label: "Fußball",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 7l4 3-1.5 4.5h-5L8 10z" /><path d="M12 2v5M16 10l5-1.5M14.5 14.5l3 4.5M9.5 14.5l-3 4.5M8 10L3 8.5" /></svg>,
  },
  {
    key: "bbeu", href: "/bb-eu", label: "BB Int.",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2v20M5 5c3 3 3 11 0 14M19 5c-3 3-3 11 0 14" /><circle cx="19" cy="5" r="3.2" fill="currentColor" stroke="none" /></svg>,
  },
  {
    key: "eishockey", href: "/eishockey", label: "Eishockey",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 3l7 13h-3a3 3 0 0 0-3 3v1h7l-1-4" /><path d="M20 3l-7 13h3a3 3 0 0 1 3 3v1h-7" /></svg>,
  },
  {
    key: "nfl", href: "/nfl", label: "NFL",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-35 12 12)" /><path d="M9 15l6-6M10.5 10.5l1 1M12.5 8.5l1 1M8.5 12.5l1 1" /></svg>,
  },
  {
    key: "favoriten", href: "/favoriten", label: "Favoriten",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" aria-hidden="true"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" /></svg>,
  },
  {
    key: "toptipps", href: "/top-tipps", label: "Top-Tipps",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22c4.4 0 7-2.9 7-6.6 0-3.9-3-6.3-4.2-9.4-.4 2.2-1.6 3.6-2.8 4.2C12.4 7 10.6 4.4 8 2c.3 3.4-3 6.8-3 11.4C5 18.9 7.6 22 12 22z" /></svg>,
  },
  {
    key: "analyse", href: "/analyse", label: "Analyse",
    icon: <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10" /></svg>,
  },
];

/** Die vier Sportarten als oberste Reiter (über Dashboard, Live, Begegnungen …) */
export default function SportTabs({ active }: { active: SportKey }) {
  // In der CourtEdge-App: Push-Schlüssel + Favoriten beim Server anmelden
  useEffect(() => {
    const sync = () => syncFavorites();
    if (pushToken()) sync();
    window.addEventListener("courtedge-push-token", sync);
    return () => window.removeEventListener("courtedge-push-token", sync);
  }, []);
  return (
    <nav aria-label="Sportart" style={{ display: "grid", gridTemplateColumns: "repeat(8, minmax(0, 1fr))", gap: 3, width: "100%", marginBottom: 10 }}>
      {SPORTS.map((s) => (
        <a key={s.key} href={s.href} aria-current={s.key === active ? "page" : undefined}
          className={`${styles.navButton} ${s.key === active ? styles.navButtonActive : ""}`}
          style={{ textDecoration: "none", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: 3, padding: "8px 2px", textAlign: "center", width: "auto", minHeight: 52 }}>
          {s.icon}
          <span style={{ fontSize: 8.5, letterSpacing: 0.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{s.label}</span>
        </a>
      ))}
    </nav>
  );
}
