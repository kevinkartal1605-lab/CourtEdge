"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type ApiPack = {
  data?: unknown;
  credits?: string | null;
  remaining?: string | null;
  asOf?: string | null;
  hasMore?: string | null;
  truncated?: string | null;
  degraded?: string | null;
};
type Result = {
  configured?: boolean;
  message?: string;
  error?: string;
  fetchedAt?: string;
  games?: ApiPack;
  props?: ApiPack;
  disclaimer?: string;
};
type PropRow = {
  event_id?: string;
  player?: string;
  bookmaker?: string;
  bookmaker_title?: string;
  market_key?: string;
  market?: string;
  line?: number | null;
  over_price?: number | null;
  under_price?: number | null;
  price_decimal?: number | null;
  last_update?: string;
  age_seconds?: number;
  period?: string;
  home_team?: string;
  away_team?: string;
};
type GameRow = {
  event?: { home_team?: string; away_team?: string; commence_time?: string };
  bookmaker?: string;
  market?: string;
  outcome?: string;
  line?: number;
  price?: number;
};

const CACHE_KEY = "courtedge-live-odds-v2";
const CACHE_TTL = 45_000;

function rowsFrom(value: unknown): PropRow[] {
  if (Array.isArray(value)) return value.flatMap(rowsFrom);
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  if (row.player || row.market_key) {
    if (Array.isArray(row.books)) {
      return row.books.map((book) => ({
        ...row,
        ...(book as Record<string, unknown>),
        bookmaker:
          (book as Record<string, unknown>).bookmaker ??
          (book as Record<string, unknown>).key ??
          (book as Record<string, unknown>).title,
      })) as PropRow[];
    }
    return [row as PropRow];
  }
  for (const key of ["data", "results", "rows", "props", "items"]) {
    if (row[key] !== undefined) {
      const found = rowsFrom(row[key]);
      if (found.length) return found;
    }
  }
  return [];
}

function gameOddsRows(value: unknown): GameRow[] {
  if (Array.isArray(value)) return value.flatMap(gameOddsRows);
  if (!value || typeof value !== "object") return [];
  const event = value as Record<string, unknown>;
  if (Array.isArray(event.bookmakers)) {
    return (event.bookmakers as Record<string, unknown>[]).flatMap((book) =>
      ((book.markets as Record<string, unknown>[] | undefined) ?? []).flatMap((market) =>
        ((market.outcomes as Record<string, unknown>[] | undefined) ?? []).map((outcome) => ({
          event: event as GameRow["event"],
          bookmaker: String(book.title ?? book.key ?? "–"),
          market: String(market.key ?? ""),
          outcome: String(outcome.name ?? "–"),
          line: typeof outcome.point === "number" ? outcome.point : undefined,
          price: typeof outcome.price === "number" ? outcome.price : undefined,
        }))
      )
    );
  }
  for (const key of ["data", "events", "results"]) {
    if (event[key] !== undefined) {
      const found = gameOddsRows(event[key]);
      if (found.length) return found;
    }
  }
  return [];
}

const labels: Record<string, string> = {
  player_points: "Punkte",
  player_rebounds: "Rebounds",
  player_assists: "Assists",
  player_threes: "Dreier",
  player_threes_made: "Dreier",
  player_three_pointers: "Dreier",
  player_steals: "Steals",
  player_blocks: "Blocks",
  player_turnovers: "Turnovers",
  player_pra: "PRA",
  player_pts_rebs: "Punkte + Rebounds",
  player_pts_asts: "Punkte + Assists",
  player_rebs_asts: "Rebounds + Assists",
  player_points_rebounds_assists: "PRA",
  player_pts_rebs_asts: "PRA",
  player_points_rebounds: "Punkte + Rebounds",
  player_points_assists: "Punkte + Assists",
  player_rebounds_assists: "Rebounds + Assists",
  player_double_double: "Double-Double",
  player_triple_double: "Triple-Double",
  h2h: "Moneyline",
  spreads: "Handicap",
  totals: "Over/Under",
};

const fmt = (value: unknown) =>
  typeof value === "number"
    ? value.toLocaleString("de-DE", { maximumFractionDigits: 2 })
    : "–";

function americanToDecimal(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const decimal = value > 0 ? 1 + value / 100 : 1 + 100 / Math.abs(value);
  return decimal.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function priceLabel(value: number | null | undefined): string {
  if (typeof value !== "number") return "–";
  const sign = value > 0 ? "+" : "";
  return `${americanToDecimal(value)} (${sign}${value})`;
}

function ageLabel(seconds?: number): string {
  if (typeof seconds !== "number") return "Zeit unbekannt";
  if (seconds < 60) return `${Math.round(seconds)} Sek. alt`;
  return `${Math.floor(seconds / 60)} Min. alt`;
}

export default function OddsPanel() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [market, setMarket] = useState("all");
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
      } catch {
        sessionStorage.removeItem(CACHE_KEY);
      }
    }

    setLoading(true);
    try {
      const response = await fetch("/api/odds", { cache: "no-store" });
      const data = (await response.json()) as Result;
      setResult(data);
      const now = Date.now();
      setLastLoaded(new Date(now).toLocaleTimeString("de-DE"));
      try {
        sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: now, result: data }));
      } catch {
        // The live board still works when browser storage is unavailable.
      }
    } catch {
      setResult({ error: "Verbindung zur Quoten-API fehlgeschlagen." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOdds(false);
  }, [loadOdds]);

  const props = useMemo(() => rowsFrom(result?.props?.data), [result]);
  const gameOdds = useMemo(() => gameOddsRows(result?.games?.data), [result]);
  const gameGroups = useMemo(() => {
    const grouped = new Map<string, { key: string; home: string; away: string; rows: GameRow[] }>();
    for (const row of gameOdds) {
      const home = row.event?.home_team ?? "Heimteam";
      const away = row.event?.away_team ?? "Auswärtsteam";
      const key = `${away} @ ${home}`;
      const group = grouped.get(key) ?? { key, home, away, rows: [] };
      group.rows.push(row);
      grouped.set(key, group);
    }
    return Array.from(grouped.values());
  }, [gameOdds]);
  const markets = useMemo(
    () => Array.from(new Set(props.map((prop) => prop.market_key).filter((key): key is string => Boolean(key)))).sort(),
    [props]
  );
  const filtered = useMemo(
    () => props.filter((prop) => market === "all" || prop.market_key === market),
    [props, market]
  );

  const card: React.CSSProperties = {
    background: "#101a1e",
    border: "1px solid #315443",
    borderRadius: 13,
    padding: 14,
    margin: "14px 0",
    color: "#eef4f1",
  };
  const smallLabel: React.CSSProperties = { color: "#9eafa7", fontSize: 11 };

  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "#83d5a0", fontSize: 10, fontWeight: 800, letterSpacing: 1.5 }}>LIVE QUOTEN · PARLAY API</div>
          <h2 style={{ margin: "5px 0", fontSize: 20 }}>Buchmacher-Linien</h2>
          <div style={smallLabel}>{lastLoaded ? `Zuletzt geladen: ${lastLoaded}` : "Lade aktuelle Daten …"}</div>
        </div>
        <button onClick={() => void loadOdds(true)} disabled={loading} style={{ background: "#83d5a0", color: "#07110c", border: 0, borderRadius: 8, padding: "9px 12px", fontWeight: 800, cursor: loading ? "wait" : "pointer" }}>
          {loading ? "Lädt …" : "Aktualisieren"}
        </button>
      </div>

      {loading && !result && <p style={{ color: "#a8b6b0", fontSize: 13 }}>Spielquoten und Spieler-Props werden abgerufen …</p>}
      {result?.configured === false && <p style={{ color: "#e6c98a", fontSize: 13 }}>{result.message}</p>}
      {result?.error && <p style={{ color: "#e6c98a", fontSize: 13 }}>API-Fehler: {result.error}</p>}

      {result?.configured && !result.error && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0" }}>
            <span style={{ background: "#172a22", borderRadius: 7, padding: "7px 9px", fontSize: 12 }}>Spiel-Linien: <b>{gameOdds.length}</b></span>
            <span style={{ background: "#172a22", borderRadius: 7, padding: "7px 9px", fontSize: 12 }}>Player Props: <b>{props.length}</b></span>
            <span style={{ background: "#172a22", borderRadius: 7, padding: "7px 9px", fontSize: 12 }}>Props-Credits: <b>{result.props?.credits ?? "–"}</b></span>
          </div>

          <h3 style={{ fontSize: 16, margin: "16px 0 8px" }}>Spiele · Moneyline / Handicap / Over-Under</h3>
          {gameGroups.length === 0 ? (
            <p style={{ color: "#e6c98a", fontSize: 13 }}>Der Feed hat aktuell keine Spiel-Linien geliefert.</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: 8 }}>
              {gameGroups.map((game) => (
                <article key={game.key} style={{ background: "#0b1317", border: "1px solid #263b32", borderRadius: 9, padding: 10 }}>
                  <strong style={{ fontSize: 12 }}>{game.key}</strong>
                  <div style={{ display: "grid", gap: 5, marginTop: 8 }}>
                    {game.rows.map((odd, index) => (
                      <div key={index} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, borderTop: "1px solid #1d3028", paddingTop: 5, fontSize: 11 }}>
                        <span style={{ color: "#b8c7bf" }}>{labels[odd.market ?? ""] ?? odd.market}: {odd.outcome}{odd.line !== undefined ? ` ${fmt(odd.line)}` : ""}</span>
                        <span style={{ textAlign: "right" }}><b style={{ color: "#83d5a0" }}>{fmt(odd.price)}</b><small style={{ display: "block", ...smallLabel }}>{odd.bookmaker}</small></span>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
            <h3 style={{ fontSize: 16, margin: 0 }}>Spieler-Props · echte Linien</h3>
            <select value={market} onChange={(event) => setMarket(event.target.value)} style={{ background: "#18272c", color: "#fff", border: "1px solid #466357", borderRadius: 8, padding: 8, maxWidth: "100%" }}>
              <option value="all">Alle Märkte</option>
              {markets.map((key) => <option key={key} value={key}>{labels[key] ?? key}</option>)}
            </select>
          </div>
          {filtered.length === 0 ? (
            <p style={{ color: "#e6c98a", fontSize: 13 }}>Der Feed hat aktuell keine passenden Spieler-Props geliefert. Prüfe API-Tarif, Marktabdeckung und Spieltag.</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(245px,1fr))", gap: 8, marginTop: 9 }}>
              {filtered.slice(0, 120).map((prop, index) => (
                <article key={`${prop.event_id ?? "event"}-${prop.player ?? "player"}-${prop.market_key ?? "market"}-${prop.line ?? "line"}-${prop.bookmaker ?? index}`} style={{ background: "#0b1317", border: "1px solid #263b32", borderRadius: 9, padding: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{prop.player ?? "Spieler unbekannt"}</strong>
                    <span style={{ color: "#83d5a0", fontWeight: 800, fontSize: 12 }}>{fmt(prop.line)}</span>
                  </div>
                  <div style={{ color: "#b8c7bf", fontSize: 11, marginTop: 3 }}>{prop.away_team && prop.home_team ? `${prop.away_team} @ ${prop.home_team}` : prop.event_id ?? ""}</div>
                  <div style={{ marginTop: 7, fontSize: 12 }}>{labels[prop.market_key ?? ""] ?? prop.market ?? prop.market_key ?? "Markt"}</div>
                  <div style={{ display: "flex", gap: 12, marginTop: 7, fontSize: 12 }}>
                    <span>OVER <b style={{ color: "#83d5a0" }}>{priceLabel(prop.over_price)}</b></span>
                    <span>UNDER <b style={{ color: "#83d5a0" }}>{priceLabel(prop.under_price)}</b></span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 7, ...smallLabel }}>
                    <span>{prop.bookmaker_title ?? prop.bookmaker ?? "Buchmacher"}</span>
                    <span>{ageLabel(prop.age_seconds)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
          <p style={{ ...smallLabel, marginTop: 12 }}>{result.props?.asOf ? `Datenstand: ${result.props.asOf}. ` : ""}{result.disclaimer}</p>
        </>
      )}
    </section>
  );
}
