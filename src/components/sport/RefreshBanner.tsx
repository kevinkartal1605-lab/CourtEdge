"use client";

import { useEffect, useRef, useState } from "react";

type Sport = "nba" | "nhl" | "nfl" | "soccer";
type Status = { state: "fresh" | "running" | "started" | "unavailable"; updatedAt?: string | null };

const MINUTES: Record<Sport, string> = { nba: "1–2 Minuten", nhl: "1–2 Minuten", nfl: "1–2 Minuten", soccer: "10–20 Minuten" };

/**
 * Beim Öffnen: alte Daten? → Update bei GitHub anstoßen, oben einen Hinweis zeigen
 * und die Seite automatisch neu laden, sobald die neuen Daten da sind.
 */
export default function RefreshBanner({ sport }: { sport: Sport }) {
  const [phase, setPhase] = useState<"idle" | "running" | "done">("idle");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    const check = async (start: boolean): Promise<Status | null> => {
      try {
        const r = await fetch(`/api/refresh?sport=${sport}`, { method: start ? "POST" : "GET", cache: "no-store" });
        return r.ok ? ((await r.json()) as Status) : null;
      } catch { return null; }
    };
    const watch = () => {
      timer.current = setInterval(async () => {
        const s = await check(false);
        if (!alive || !s) return;
        if (s.state === "fresh") {
          if (timer.current) clearInterval(timer.current);
          setPhase("done");
          // Kurz warten, bis Cloudflare die neuen Daten überall verteilt hat
          setTimeout(() => { if (alive) window.location.reload(); }, 15000);
        }
      }, 20000);
    };
    check(true).then((s) => {
      if (!alive || !s) return;
      if (s.state === "running" || s.state === "started") { setPhase("running"); watch(); }
    });
    return () => { alive = false; if (timer.current) clearInterval(timer.current); };
  }, [sport]);

  if (phase === "idle") return null;
  return (
    <div role="status" style={{
      position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: 60,
      display: "flex", alignItems: "center", gap: 8, maxWidth: "92vw",
      background: "rgba(24,11,12,.96)", border: "1px solid #e8b339", borderRadius: 999,
      padding: "8px 14px", color: "#f5f2ee", fontSize: 13, fontWeight: 700, boxShadow: "0 8px 24px rgba(0,0,0,.5)",
    }}>
      <span style={{ width: 9, height: 9, borderRadius: "50%", background: phase === "done" ? "#6fd492" : "#e8b339", animation: phase === "running" ? "cePulse 1.2s infinite" : undefined }} />
      {phase === "running" ? `Daten werden aktualisiert … ca. ${MINUTES[sport]}` : "Neue Daten da – wird geladen …"}
      <style>{"@keyframes cePulse{0%,100%{opacity:1}50%{opacity:.25}}"}</style>
    </div>
  );
}
