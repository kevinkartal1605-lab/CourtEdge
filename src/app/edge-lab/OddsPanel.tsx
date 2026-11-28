"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

type Pack = { data?: unknown; asOf?: string | null };
type Result = { configured?: boolean; message?: string; error?: string; props?: Pack; disclaimer?: string };
type PropRow = { event_id?: string; player?: string; bookmaker?: string; bookmaker_title?: string; market_key?: string; line?: number | null; over_price?: number | null; under_price?: number | null; age_seconds?: number; home_team?: string; away_team?: string };

const CACHE_KEY = "courtedge-bet365-player-points-v1";
const CACHE_TTL = 45_000;

function rowsFrom(value: unknown): PropRow[] {
  if (Array.isArray(value)) return value.flatMap(rowsFrom);
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  if (row.player || row.market_key) {
    if (Array.isArray(row.books)) return row.books.map((book) => ({
      ...row, ...(book as Record<string, unknown>),
      bookmaker: (book as Record<string, unknown>).bookmaker ?? (book as Record<string, unknown>).key ?? (book as Record<string, unknown>).title,
    })) as PropRow[];
    return [row as PropRow];
  }
  for (const key of ["data", "results", "rows", "props", "items"]) {
    if (row[key] !== undefined) { const found = rowsFrom(row[key]); if (found.length) return found; }
  }
  return [];
}
function decimalOdds(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const decimal = value > 0 ? 1 + value / 100 : 1 + 100 / Math.abs(value);
  return decimal.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function ageLabel(seconds?: number): string {
  if (typeof seconds !== "number") return "Zeit unbekannt";
  return seconds < 60 ? `${Math.round(seconds)} Sek. alt` : `${Math.floor(seconds / 60)} Min. alt`;
}

export default function OddsPanel() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [lastLoaded, setLastLoaded] = useState<string | null>(null);

  const loadOdds = useCallback(async (force = false) => {
    if (!force) {
      try {
        const cached = sessionStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as { savedAt: number; result: Result };
          if (Date.now() - parsed.savedAt < CACHE_TTL) {
            setResult(parsed.result);
            setLastLoaded(new Date(parsed.savedAt).toLocaleTimeString("de-DE"));
            return;
          }
        }
      } catch { sessionStorage.removeItem(CACHE_KEY); }
    }
    setLoading(true);
    try {
      const response = await fetch("/api/odds", { cache: "no-store" });
      const data = (await response.json()) as Result;
      setResult(data);
      const now = Date.now();
      setLastLoaded(new Date(now).toLocaleTimeString("de-DE"));
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: now, result: data })); } catch { /* optional cache */ }
    } catch { setResult({ error: "Verbindung zur Quoten-API fehlgeschlagen." }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadOdds(false); }, [loadOdds]);

  const props = useMemo(() => rowsFrom(result?.props?.data).filter((p) =>
    p.market_key === "player_points" &&
    String(p.bookmaker ?? p.bookmaker_title ?? "").toLowerCase() === "bet365"
  ), [result]);

  const card: React.CSSProperties = { background: "#101a1e", border: "1px solid #315443", borderRadius: 13, padding: 12, margin: "12px 0", color: "#eef4f1" };
  const small: React.CSSProperties = { color: "#9eafa7", fontSize: 10 };

  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "#83d5a0", fontSize: 10, fontWeight: 800, letterSpacing: 1.5 }}>BET365 · LIVE QUOTEN</div>
          <h2 style={{ margin: "4px 0", fontSize: 19 }}>Spielerpunkte</h2>
          <div style={small}>{lastLoaded ? `Zuletzt geladen: ${lastLoaded}` : "Lade aktuelle Daten …"}</div>
        </div>
        <button onClick={() => void loadOdds(true)} disabled={loading} style={{ background: "#83d5a0", color: "#07110c", border: 0, borderRadius: 8, padding: "8px 11px", fontWeight: 800, cursor: loading ? "wait" : "pointer" }}>{loading ? "Lädt …" : "Aktualisieren"}</button>
      </div>
      {loading && !result && <p style={{ color: "#a8b6b0", fontSize: 12 }}>Bet365-Spielerpunkte werden geladen …</p>}
      {result?.configured === false && <p style={{ color: "#e6c98a", fontSize: 12 }}>{result.message}</p>}
      {result?.error && <p style={{ color: "#e6c98a", fontSize: 12 }}>API-Fehler: {result.error}</p>}
      {result?.configured && !result.error && <>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", margin: "10px 0" }}>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Spieler-Linien: <b>{props.length}</b></span>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Buchmacher: <b>bet365</b></span>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Markt: <b>Punkte</b></span>
        </div>
        {props.length === 0 ? <p style={{ color: "#e6c98a", fontSize: 12 }}>Aktuell liefert der Feed keine bet365-Spielerpunkte-Linien. Bitte später erneut aktualisieren.</p> :
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 7 }}>
            {props.slice(0, 160).map((p, i) => <article key={`${p.event_id ?? "event"}-${p.player ?? "player"}-${p.line ?? "line"}-${i}`} style={{ background: "#0b1317", border: "1px solid #263b32", borderRadius: 9, padding: 9 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <strong style={{ fontSize: 12 }}>{p.player ?? "Spieler unbekannt"}</strong>
                <strong style={{ color: "#83d5a0", fontSize: 13 }}>{typeof p.line === "number" ? p.line.toLocaleString("de-DE") : "–"} PTS</strong>
              </div>
              <div style={{ color: "#b8c7bf", fontSize: 10, marginTop: 3 }}>{p.away_team && p.home_team ? `${p.away_team} @ ${p.home_team}` : ""}</div>
              <div style={{ display: "flex", gap: 14, marginTop: 8, fontSize: 12 }}>
                <span>OVER <b style={{ color: "#83d5a0" }}>{decimalOdds(p.over_price)}</b></span>
                <span>UNDER <b style={{ color: "#83d5a0" }}>{decimalOdds(p.under_price)}</b></span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 7, ...small }}><span>bet365</span><span>{ageLabel(p.age_seconds)}</span></div>
            </article>)}
          </div>}
        <p style={{ ...small, marginTop: 10 }}>{result.props?.asOf ? `Datenstand: ${result.props.asOf}. ` : ""}{result.disclaimer}</p>
      </>}
    </section>
  );
}
