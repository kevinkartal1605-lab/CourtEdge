"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { PlayerProjection } from "../../lib/nba/types";
import type { PlayerGamesResult, PlayerGamesScope } from "../../lib/nba/player-games";
import { projectedValue } from "../../lib/nba/picks";

type Market = "points" | "rebounds" | "assists";

const C = {
  bg: "#110607", card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80",
  gold: "#e8b339", win: "#6fd492", loss: "#e5574f", bar: "#4a3a31",
};
const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const marketLabel = { points: "Punkte", rebounds: "Rebounds", assists: "Assists" } as const;
const marketCode = { points: "PTS", rebounds: "REB", assists: "AST" } as const;
const statOf = (g: { points: number; rebounds: number; assists: number }, m: Market) =>
  m === "points" ? g.points : m === "rebounds" ? g.rebounds : g.assists;

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export default function PlayerProfile({
  player, market: initialMarket, opponentAbbreviation, opponentName, onClose,
}: {
  player: PlayerProjection;
  market: Market;
  opponentAbbreviation: string;
  opponentName: string;
  onClose: () => void;
}) {
  const [market, setMarket] = useState<Market>(initialMarket);
  const [scope, setScope] = useState<PlayerGamesScope>("3");
  const [data, setData] = useState<PlayerGamesResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [vsTeam, setVsTeam] = useState(opponentAbbreviation.toUpperCase());
  const projected = projectedValue(player, marketCode[market]);
  const [lineRaw, setLineRaw] = useState("");
  const line = (() => {
    const n = Number(lineRaw.replace(",", "."));
    return lineRaw.trim() && Number.isFinite(n) ? n : Math.floor(projected) + 0.5;
  })();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/player-games?playerId=${encodeURIComponent(player.id)}&scope=${scope}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Spieldaten konnten nicht geladen werden.");
        if (!cancelled) setData(json as PlayerGamesResult);
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Fehler beim Laden."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [player.id, scope]);

  const teams = useMemo(() => {
    const map = new Map<string, string>();
    if (opponentAbbreviation) map.set(opponentAbbreviation.toUpperCase(), opponentName || opponentAbbreviation);
    for (const g of data?.games ?? []) if (g.opponentAbbreviation) map.set(g.opponentAbbreviation, g.opponent);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [data, opponentAbbreviation, opponentName]);

  const vsGames = useMemo(() => (data?.games ?? []).filter((g) => g.opponentAbbreviation === vsTeam), [data, vsTeam]);
  const hits = vsGames.filter((g) => statOf(g, market) > line).length;
  const last10 = (player.recentGames ?? []).slice(0, 10).reverse();
  const maxBar = Math.max(1, ...last10.map((g) => statOf(g, market)), line);
  const injury = player.injury?.status;

  const tile = { background: C.soft, borderRadius: 10, padding: "8px 10px", minWidth: 0 } as const;
  const chip = (on: boolean) => ({
    flex: 1, minHeight: 40, borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`,
    background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer",
  });

  return (
    <div role="dialog" aria-modal="true" aria-label={`Spielerprofil ${player.playerName}`}
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.7)", display: "flex", justifyContent: "center", alignItems: "flex-start", overflowY: "auto", padding: "16px 10px" }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 480, background: C.card, color: C.text, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: 1 }}>SPIELERPROFIL</div>
            <h2 style={{ margin: "2px 0 4px", fontSize: 24, lineHeight: 1.15 }}>{player.playerName}</h2>
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: C.muted, flexWrap: "wrap" }}>
              <span>{player.teamAbbreviation} · {player.gamesPlayed} Spiele diese Saison</span>
              {injury && <span style={{ padding: "1px 8px", borderRadius: 999, background: injury === "OUT" ? "#3a1414" : "#3a2c12", color: injury === "OUT" ? C.loss : C.gold, fontWeight: 800 }}>{injury}</span>}
            </div>
          </div>
          <button type="button" aria-label="Schließen" onClick={onClose}
            style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, border: `1px solid ${C.border}`, background: C.soft, color: C.text, display: "grid", placeItems: "center", cursor: "pointer" }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {(["points", "rebounds", "assists"] as const).map((m) => (
            <button type="button" key={m} onClick={() => { setMarket(m); setLineRaw(""); }} style={chip(market === m)}>{marketLabel[m]}</button>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          <div style={tile}><div style={{ fontSize: 11, color: C.muted }}>Prognose</div><div style={{ fontSize: 20, fontWeight: 800, color: C.gold }}>{num(projected)}</div></div>
          <div style={tile}><div style={{ fontSize: 11, color: C.muted }}>Saison Ø</div><div style={{ fontSize: 20, fontWeight: 800 }}>{num(market === "points" ? player.seasonAverage : market === "rebounds" ? player.reboundsSeasonAverage : player.assistsSeasonAverage)}</div></div>
          <div style={tile}><div style={{ fontSize: 11, color: C.muted }}>Minuten erw.</div><div style={{ fontSize: 20, fontWeight: 800 }}>{num(player.expectedMinutes)}</div></div>
        </div>

        <section style={{ border: `1px solid ${C.gold}`, borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 24, fontWeight: 900, color: C.gold }}>VS</span>
            <label htmlFor="vs-team" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Gegner auswählen</label>
            <select id="vs-team" value={vsTeam} onChange={(e) => setVsTeam(e.target.value)}
              style={{ flex: 1, minHeight: 46, borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 15, fontWeight: 700, padding: "0 10px" }}>
              {teams.map(([abbr, name]) => <option key={abbr} value={abbr}>{abbr} · {name}</option>)}
            </select>
          </div>

          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" style={chip(scope === "season")} onClick={() => setScope("season")}>Diese Saison</button>
            <button type="button" style={chip(scope === "3")} onClick={() => setScope("3")}>3 Saisons</button>
            <button type="button" style={chip(scope === "all")} onClick={() => setScope("all")}>Alle</button>
          </div>

          {loading && <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Lade Spiele …</p>}
          {error && <p style={{ margin: 0, fontSize: 12, color: C.loss }}>{error}</p>}

          {!loading && !error && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
                <div style={{ ...tile, textAlign: "center" }}><div style={{ fontSize: 10, color: C.muted }}>Spiele</div><div style={{ fontSize: 20, fontWeight: 800 }}>{vsGames.length}</div></div>
                <div style={{ ...tile, textAlign: "center" }}><div style={{ fontSize: 10, color: C.muted }}>PTS Ø</div><div style={{ fontSize: 20, fontWeight: 800, color: market === "points" ? C.gold : C.text }}>{vsGames.length ? num(avg(vsGames.map((g) => g.points))) : "–"}</div></div>
                <div style={{ ...tile, textAlign: "center" }}><div style={{ fontSize: 10, color: C.muted }}>REB Ø</div><div style={{ fontSize: 20, fontWeight: 800, color: market === "rebounds" ? C.gold : C.text }}>{vsGames.length ? num(avg(vsGames.map((g) => g.rebounds))) : "–"}</div></div>
                <div style={{ ...tile, textAlign: "center" }}><div style={{ fontSize: 10, color: C.muted }}>AST Ø</div><div style={{ fontSize: 20, fontWeight: 800, color: market === "assists" ? C.gold : C.text }}>{vsGames.length ? num(avg(vsGames.map((g) => g.assists))) : "–"}</div></div>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, ...tile, padding: 10 }}>
                <label htmlFor="vs-line" style={{ fontSize: 13 }}>Über</label>
                <input id="vs-line" inputMode="decimal" value={lineRaw} placeholder={num(line)} onChange={(e) => setLineRaw(e.target.value)}
                  style={{ width: 70, minHeight: 40, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 15, fontWeight: 700, textAlign: "center" }} />
                <span style={{ fontSize: 13, flex: 1 }}>{marketLabel[market]}</span>
                <span style={{ fontSize: 20, fontWeight: 900, color: vsGames.length && hits / vsGames.length >= 0.6 ? C.win : C.text }}>{vsGames.length ? `${hits}/${vsGames.length}` : "–"}</span>
              </div>

              {vsGames.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Keine Spiele gegen dieses Team im gewählten Zeitraum.{scope !== "all" ? " Tipp: „Alle“ wählen." : ""}</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ color: C.muted, fontSize: 11, textAlign: "right" }}>
                        <th style={{ textAlign: "left", padding: "6px 4px", fontWeight: 600 }}>Datum</th>
                        <th style={{ textAlign: "left", padding: "6px 4px", fontWeight: 600 }}>Ergebnis</th>
                        <th style={{ padding: "6px 4px", fontWeight: 600 }}>MIN</th>
                        <th style={{ padding: "6px 4px", fontWeight: 600 }}>PTS</th>
                        <th style={{ padding: "6px 4px", fontWeight: 600 }}>REB</th>
                        <th style={{ padding: "6px 4px", fontWeight: 600 }}>AST</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vsGames.map((g) => (
                        <tr key={g.eventId} style={{ borderTop: `1px solid ${C.border}`, textAlign: "right" }}>
                          <td style={{ textAlign: "left", padding: "9px 4px", color: C.muted, whiteSpace: "nowrap" }}>{formatDate(g.date)}</td>
                          <td style={{ textAlign: "left", padding: "9px 4px", whiteSpace: "nowrap", fontWeight: 700, color: g.result === "W" ? C.win : g.result === "L" ? C.loss : C.text }}>
                            {g.result === "W" ? "S" : g.result === "L" ? "N" : ""} {g.score.replace("-", ":")}
                          </td>
                          <td style={{ padding: "9px 4px", color: C.muted }}>{g.minutes !== null ? Math.round(g.minutes) : "–"}</td>
                          <td style={{ padding: "9px 4px", fontWeight: 800, color: market === "points" ? C.gold : C.text }}>{g.points}</td>
                          <td style={{ padding: "9px 4px", fontWeight: market === "rebounds" ? 800 : 400, color: market === "rebounds" ? C.gold : C.text }}>{g.rebounds}</td>
                          <td style={{ padding: "9px 4px", fontWeight: market === "assists" ? 800 : 400, color: market === "assists" ? C.gold : C.text }}>{g.assists}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {data && <p style={{ margin: 0, fontSize: 10, color: C.muted }}>Geladen: {data.seasonsLoaded.length} von {data.seasonsAvailable.length} Saisons (nur Hauptrunde).</p>}
            </>
          )}
        </section>

        {last10.length > 0 && (
          <section style={{ background: C.soft, borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: 1 }}>LETZTE {last10.length} SPIELE · {marketLabel[market].toUpperCase()}</div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: 90 }}>
              {last10.map((g, i) => {
                const v = statOf(g, market);
                return (
                  <div key={i} title={`${g.opponentAbbreviation ?? g.opponent}: ${v}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, height: "100%", justifyContent: "flex-end" }}>
                    <span style={{ fontSize: 10, color: C.muted }}>{v}</span>
                    <div style={{ width: "100%", borderRadius: "4px 4px 0 0", height: `${Math.max(4, (v / maxBar) * 70)}px`, background: v > line ? C.gold : C.bar }} />
                  </div>
                );
              })}
            </div>
            <span style={{ fontSize: 11, color: C.muted }}>Gelb = über {num(line)}, grau = darunter</span>
          </section>
        )}
      </div>
    </div>
  );
}
