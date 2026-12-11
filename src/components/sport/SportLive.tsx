"use client";

import { useEffect, useState } from "react";
import type { LiveEvent } from "@/app/api/sport-live/route";

const C = { card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23d3d" };

export function germanStatus(detail: string) {
  return detail
    .replace(/^FT$|^Final$/i, "Ende")
    .replace(/^HT$|^Halftime$/i, "Halbzeit")
    .replace(/^Final\/OT$/i, "Ende n. V.")
    .replace(/^Final\/SO$/i, "Ende n. P.")
    .replace(/^AET$/i, "Ende n. V.")
    .replace(/^FT-Pens$/i, "Ende n. E.");
}

/** Live-Bereich: laufende, kommende und beendete Spiele von heute, aktualisiert alle 30 Sek. */
export default function SportLive({ sport, onEvents }: { sport: "soccer" | "nhl" | "nfl"; onEvents?: (events: LiveEvent[]) => void }) {
  const [events, setEvents] = useState<LiveEvent[] | null>(null);
  const [updated, setUpdated] = useState("");
  useEffect(() => {
    let cancelled = false;
    const load = () => fetch(`/api/sport-live?sport=${sport}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const list: LiveEvent[] = Array.isArray(json.events) ? json.events : [];
        setEvents(list);
        onEvents?.(list);
        setUpdated(new Date(json.updatedAt ?? Date.now()).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" }));
      })
      .catch(() => { if (!cancelled) setEvents([]); });
    load();
    const timer = window.setInterval(load, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [sport]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!events) return <p style={{ color: C.muted }}>Lade Live-Daten …</p>;
  // ESPN liefert ohne Datum die ganze Spielwoche – nur der heutige Tag (deutsche Zeit) zählt
  const berlinDay = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const today = berlinDay(new Date());
  const isToday = (e: LiveEvent) => !!e.date && berlinDay(new Date(e.date)) === today;
  const later = events.filter((e) => e.state === "pre" && !isToday(e) && new Date(e.date).getTime() > Date.now()).slice(0, 12);
  const groups: [string, LiveEvent[]][] = [
    ["Live", events.filter((e) => e.state === "in")],
    ["Heute noch", events.filter((e) => e.state === "pre" && isToday(e))],
    ["Heute beendet", events.filter((e) => e.state === "post" && isToday(e))],
    ["Demnächst", later],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ fontSize: 11, color: C.muted }}>Aktualisiert {updated} · alle 30 Sekunden</div>
      {events.length === 0 && <p style={{ color: C.muted }}>Heute keine Spiele.</p>}
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 14, letterSpacing: 2, color: title === "Live" ? C.red : C.gold, textTransform: "uppercase", display: "flex", alignItems: "center", gap: 8 }}>
            {title === "Live" && <span style={{ width: 8, height: 8, borderRadius: 999, background: C.red }} />}{title} ({list.length})
          </h2>
          {list.map((e) => (
            <div key={e.id} style={{ background: C.card, border: `1px solid ${e.state === "in" ? C.red : C.border}`, borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted }}>
                <span>{e.league}</span>
                <span style={{ color: e.state === "in" ? C.red : C.muted, fontWeight: 800 }}>
                  {e.state === "pre" ? new Date(e.date).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) : germanStatus(e.detail)}
                </span>
              </div>
              {[e.home, e.away].map((t, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {t.logo ? <img src={t.logo} alt="" width={22} height={22} style={{ objectFit: "contain" }} /> : <span style={{ width: 22 }} />}
                  <span style={{ flex: 1, fontWeight: 700 }}>{t.name}</span>
                  <b style={{ fontSize: 20, minWidth: 24, textAlign: "right" }}>{e.state === "pre" ? "" : t.score ?? "–"}</b>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
