"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./CourtVisionDashboard.module.css";
import { TeamLogo, valueText } from "./shared";
import type { PlayerGamesResult, PlayerGamesScope } from "../../lib/nba/player-games";

type Metric = "points" | "rebounds" | "assists" | "double-double" | "triple-double";
type StatKey = "points" | "rebounds" | "assists";

const label: Record<StatKey, string> = { points: "Punkte", rebounds: "Rebounds", assists: "Assists" };
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/**
 * Vs-Feld im Spielerprofil: alle Spiele des Spielers gegen ein wählbares Team,
 * über diese Saison, die letzten 3 Saisons oder alle Saisons (ESPN-Spielprotokolle).
 */
export default function VsPanel({
  playerId, metric, defaultOpponent,
}: {
  playerId: string;
  metric: Metric;
  /** Gegner im nächsten Spiel (vorausgewählt) */
  defaultOpponent?: string;
}) {
  const stat: StatKey = metric === "rebounds" || metric === "assists" ? metric : "points";
  const [scope, setScope] = useState<PlayerGamesScope>("3");
  const [data, setData] = useState<PlayerGamesResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [team, setTeam] = useState((defaultOpponent ?? "").toUpperCase());
  const [lineRaw, setLineRaw] = useState("");

  useEffect(() => { setTeam((defaultOpponent ?? "").toUpperCase()); }, [playerId, defaultOpponent]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/player-games?playerId=${encodeURIComponent(playerId)}&scope=${scope}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Spieldaten konnten nicht geladen werden.");
        if (!cancelled) setData(json as PlayerGamesResult);
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Fehler beim Laden."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [playerId, scope]);

  const teams = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of data?.games ?? []) if (g.opponentAbbreviation) map.set(g.opponentAbbreviation, g.opponent);
    if (team && !map.has(team)) map.set(team, team);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [data, team]);

  // Ohne Vorauswahl das erste Team der Liste nehmen
  useEffect(() => { if (!team && teams.length) setTeam(teams[0][0]); }, [team, teams]);

  const games = useMemo(() => (data?.games ?? []).filter((g) => g.opponentAbbreviation === team), [data, team]);
  const values = games.map((g) => g[stat]);
  const vsAverage = avg(values);
  const parsed = Number(lineRaw.replace(",", "."));
  const line = lineRaw.trim() && Number.isFinite(parsed) ? parsed : vsAverage !== null ? Math.floor(vsAverage) + 0.5 : null;
  const hits = line !== null ? values.filter((v) => v > line).length : 0;

  return (
    <div className={styles.profilePanel}>
      <div className={styles.profilePanelHeader}>
        <div style={{ minWidth: 0 }}>
          <span className={styles.sectionEyebrow}>VS GEGNER</span>
          <h3>{label[stat]} gegen ein Team</h3>
        </div>
        <div className={styles.periodButtons}>
          <button type="button" className={scope === "season" ? styles.periodActive : ""} onClick={() => setScope("season")}>Diese Saison</button>
          <button type="button" className={scope === "3" ? styles.periodActive : ""} onClick={() => setScope("3")}>3 Saisons</button>
          <button type="button" className={scope === "all" ? styles.periodActive : ""} onClick={() => setScope("all")}>Alle</button>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0 14px" }}>
        <strong style={{ fontSize: 22, color: "#e7bb56" }}>VS</strong>
        {team && <TeamLogo abbreviation={team} size={28} />}
        <label htmlFor={`vs-team-${playerId}`} style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Gegner auswählen</label>
        <select id={`vs-team-${playerId}`} value={team} onChange={(e) => { setTeam(e.target.value); setLineRaw(""); }}
          style={{ flex: 1, minWidth: 0, minHeight: 44, borderRadius: 10, border: "1px solid #3a2a22", background: "#140a0b", color: "#f5f2ee", fontSize: 15, fontWeight: 700, padding: "0 10px" }}>
          {teams.map(([abbr, name]) => <option key={abbr} value={abbr}>{abbr} · {name}</option>)}
        </select>
      </div>

      {loading && <p style={{ margin: 0, fontSize: 13, opacity: 0.75 }}>Lade Spiele …</p>}
      {error && <p style={{ margin: 0, fontSize: 13, color: "#e5574f" }}>{error}</p>}

      {!loading && !error && (
        <>
          <div className={styles.profileAverages} style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
            <div><span>Spiele</span><strong>{games.length}</strong></div>
            <div><span>PTS Ø</span><strong>{games.length ? valueText(avg(games.map((g) => g.points)) ?? 0) : "–"}</strong></div>
            <div><span>REB Ø</span><strong>{games.length ? valueText(avg(games.map((g) => g.rebounds)) ?? 0) : "–"}</strong></div>
            <div><span>AST Ø</span><strong>{games.length ? valueText(avg(games.map((g) => g.assists)) ?? 0) : "–"}</strong></div>
          </div>

          {games.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "14px 0" }}>
              <label htmlFor={`vs-line-${playerId}`} style={{ fontSize: 13 }}>Über</label>
              <input id={`vs-line-${playerId}`} inputMode="decimal" value={lineRaw} placeholder={line !== null ? valueText(line) : ""}
                onChange={(e) => setLineRaw(e.target.value)}
                style={{ width: 72, minHeight: 40, borderRadius: 10, border: "1px solid #3a2a22", background: "#140a0b", color: "#f5f2ee", fontSize: 15, fontWeight: 700, textAlign: "center" }} />
              <span style={{ fontSize: 13, flex: 1 }}>{label[stat]} geknackt</span>
              <strong style={{ fontSize: 20, color: games.length && hits / games.length >= 0.6 ? "#6fd492" : undefined }}>{hits}/{games.length}</strong>
            </div>
          )}

          {games.length === 0 ? (
            <p style={{ margin: "12px 0 0", fontSize: 13, opacity: 0.75 }}>
              Keine Spiele gegen dieses Team im gewählten Zeitraum.{scope !== "all" ? " Tipp: „Alle“ wählen." : ""}
            </p>
          ) : (
            <div className={styles.recentGamesScroll}>
              <table className={styles.recentGamesTable}>
                <thead>
                  <tr><th>Datum</th><th>Ort</th><th>Ergebnis</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th></tr>
                </thead>
                <tbody>
                  {games.map((g) => (
                    <tr key={g.eventId}>
                      <td>{formatDate(g.date)}</td>
                      <td>{g.homeAway === "home" ? "Heim" : g.homeAway === "away" ? "Auswärts" : "–"}</td>
                      <td style={{ fontWeight: 800, color: g.result === "W" ? "#6fd492" : g.result === "L" ? "#e5574f" : undefined }}>
                        {g.result === "W" ? "S" : g.result === "L" ? "N" : ""} {g.score.replace("-", ":")}
                      </td>
                      <td>{g.minutes !== null ? Math.round(g.minutes) : "–"}</td>
                      <td style={{ fontWeight: stat === "points" ? 800 : undefined }}>{g.points}</td>
                      <td style={{ fontWeight: stat === "rebounds" ? 800 : undefined }}>{g.rebounds}</td>
                      <td style={{ fontWeight: stat === "assists" ? 800 : undefined }}>{g.assists}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && <p style={{ margin: "10px 0 0", fontSize: 11, opacity: 0.65 }}>Geladen: {data.seasonsLoaded.length} von {data.seasonsAvailable.length} Saisons · nur Hauptrunde</p>}
        </>
      )}
    </div>
  );
}
