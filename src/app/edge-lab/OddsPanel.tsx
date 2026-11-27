"use client";

import { useState } from "react";

type Result = {
  configured?: boolean;
  message?: string;
  error?: string;
  fetchedAt?: string;
  games?: { data?: unknown[]; credits?: string | null; remaining?: string | null };
  props?: { data?: unknown[]; credits?: string | null; remaining?: string | null };
  disclaimer?: string;
};

export default function OddsPanel() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function loadOdds() {
    setLoading(true);
    try {
      const response = await fetch("/api/odds", { cache: "no-store" });
      const json = await response.json();
      setResult(json);
    } catch {
      setResult({ error: "Verbindung zur Quoten-API fehlgeschlagen." });
    } finally {
      setLoading(false);
    }
  }

  const card: React.CSSProperties = {
    background: "#111b20", border: "1px solid #315443", borderRadius: 14,
    padding: 18, margin: "22px 0", color: "#eef4f1",
  };

  return <section style={card}>
    <div style={{ color: "#83d5a0", fontSize: 11, fontWeight: 800, letterSpacing: 2 }}>LIVE QUOTEN · PARLAYAPI</div>
    <h2 style={{ margin: "8px 0" }}>Buchmacher-Linien verbinden</h2>
    <p style={{ color: "#a8b6b0", fontSize: 13, lineHeight: 1.5 }}>
      Ruft NBA-Spielquoten (Moneyline, Handicap, Over/Under) und Spieler-Props (Punkte, Rebounds, Assists, Dreier, PRA) aus der EU-Region ab.
    </p>
    <button onClick={loadOdds} disabled={loading} style={{ background: "#83d5a0", color: "#07110c", border: 0, borderRadius: 9, padding: "11px 16px", fontWeight: 800, cursor: loading ? "wait" : "pointer" }}>
      {loading ? "Quoten werden geladen …" : "Quoten jetzt testen"}
    </button>
    {result && <div style={{ marginTop: 14, fontSize: 13 }}>
      {result.configured === false && <p style={{ color: "#e6c98a" }}>{result.message} <a href="https://parlay-api.com/signup" target="_blank" rel="noreferrer" style={{ color: "#91cfa9" }}>Kostenlosen API-Key erstellen</a>.</p>}
      {result.error && <p style={{ color: "#e6c98a" }}>API-Fehler: {result.error}</p>}
      {result.configured && !result.error && <>
        <p>Spielquoten: <b>{result.games?.data?.length ?? 0}</b> Datensätze · Spieler-Props: <b>{result.props?.data?.length ?? 0}</b> Datensätze</p>
        <p style={{ color: "#a8b6b0" }}>Credits – Spielquoten: {result.games?.credits ?? "unbekannt"} · Props: {result.props?.credits ?? "unbekannt"} · Rest: {result.props?.remaining ?? result.games?.remaining ?? "nicht gemeldet"}</p>
        <p style={{ color: "#e6c98a" }}>{result.disclaimer}</p>
      </>}
    </div>}
  </section>;
}
