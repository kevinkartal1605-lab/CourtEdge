"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Plus, RefreshCw } from "lucide-react";
import type { Pick } from "@/components/courtvision/CombinedPicks";

type ApiPack = {
  data?: unknown;
  credits?: string | null;
  remaining?: string | null;
  asOf?: string | null;
  hasMore?: string | null;
  truncated?: string | null;
  degraded?: string | null;
  marketsServed?: string | null;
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
  team?: string;
  team_name?: string;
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
  event?: { id?: string; home_team?: string; away_team?: string; commence_time?: string };
  bookmaker?: string;
  market?: string;
  outcome?: string;
  line?: number;
  price?: number;
  last_update?: string;
};

type Props = {
  selectedIds: string[];
  onAddPick: (pick: Pick) => void;
};

const CACHE_KEY = "courtedge-eu-all-markets-odds-v3";
// Quoten kosten ParlayAPI-Credits: 20 Minuten auf dem Gerät merken (der Server cacht zusätzlich)
const CACHE_TTL = 20 * 60_000;

const marketLabels: Record<string, string> = {
  h2h: "Moneyline",
  spreads: "Handicap",
  totals: "Gesamtpunkte",
  alternate_spreads: "Alternatives Handicap",
  alternate_totals: "Alternative Gesamtpunkte",
  player_points: "Punkte",
  player_rebounds: "Rebounds",
  player_assists: "Assists",
  player_threes: "Dreier",
  player_steals: "Steals",
  player_blocks: "Blocks",
  player_turnovers: "Turnovers",
  player_pra: "PRA",
  player_pts_rebs: "Punkte + Rebounds",
  player_pts_asts: "Punkte + Assists",
  player_rebs_asts: "Rebounds + Assists",
  player_points_rebounds_assists: "PRA",
  player_points_rebounds: "Punkte + Rebounds",
  player_points_assists: "Punkte + Assists",
  player_rebounds_assists: "Rebounds + Assists",
  player_double_double: "Double-Double",
  player_triple_double: "Triple-Double",
  team_totals: "Team-Punkte",
};

function normalizeBookmaker(value?: string): string {
  const normalized = (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalized === "b365" || normalized === "bet365") return "bet365";
  return normalized;
}

function isAllowedBookmaker(value?: string): boolean {
  // Nur echte, vom API-Register unterstützte EU-Bookmaker durchlassen.
  return ["bet365", "unibet", "pmu", "bwin", "betclic", "winamax"].includes(normalizeBookmaker(value));
}

function isAllowedPropMarket(row: PropRow): boolean {
  const market = (row.market_key ?? row.market ?? "").toLowerCase();
  // Bei Spielerwetten ausschließlich Punkte anzeigen.
  if (row.player) return market === "player_points" || market === "playerpoints" || market === "points";
  // Team-Punkte bleiben als eigener Markt verfügbar.
  return market === "team_totals" || market === "team_total" || market === "teamtotals";
}

function flattenProps(value: unknown): PropRow[] {
  if (Array.isArray(value)) return value.flatMap(flattenProps);
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  if (row.player || row.team || row.market_key) {
    if (Array.isArray(row.books)) {
      return row.books.map((book) => {
        const b = book as Record<string, unknown>;
        return {
          ...row,
          ...b,
          bookmaker: b.bookmaker ?? b.key ?? b.title ?? row.bookmaker,
          bookmaker_title: b.bookmaker_title ?? b.title ?? row.bookmaker_title,
        } as PropRow;
      });
    }
    return [row as PropRow];
  }
  for (const key of ["data", "results", "rows", "props", "items"]) {
    if (row[key] !== undefined) {
      const found = flattenProps(row[key]);
      if (found.length) return found;
    }
  }
  return [];
}

function flattenGameOdds(value: unknown): GameRow[] {
  if (Array.isArray(value)) return value.flatMap(flattenGameOdds);
  if (!value || typeof value !== "object") return [];
  const event = value as Record<string, unknown>;
  if (Array.isArray(event.bookmakers)) {
    return (event.bookmakers as Record<string, unknown>[]).flatMap((book) =>
      ((book.markets as Record<string, unknown>[] | undefined) ?? []).flatMap((market) =>
        ((market.outcomes as Record<string, unknown>[] | undefined) ?? []).map((outcome) => ({
          event: event as GameRow["event"],
          bookmaker: String(book.title ?? book.key ?? "Buchmacher"),
          market: String(market.key ?? ""),
          outcome: String(outcome.name ?? "–"),
          line: typeof outcome.point === "number" ? outcome.point : undefined,
          price: typeof outcome.price === "number" ? outcome.price : undefined,
          last_update: typeof book.last_update === "string" ? book.last_update : undefined,
        }))
      )
    );
  }
  for (const key of ["data", "events", "results"]) {
    if (event[key] !== undefined) {
      const found = flattenGameOdds(event[key]);
      if (found.length) return found;
    }
  }
  return [];
}

function americanToDecimal(value: number | null | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value > 0 ? 1 + value / 100 : 1 + 100 / Math.abs(value);
}
function fmtOdds(value: number | undefined): string {
  return typeof value === "number" && value >= 1
    ? value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "–";
}
function fmtLine(value: number | null | undefined): string {
  return typeof value === "number" ? value.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "–";
}
function ageLabel(seconds?: number): string {
  if (typeof seconds !== "number") return "Zeit unbekannt";
  return seconds < 60 ? `${Math.round(seconds)} Sek. alt` : `${Math.floor(seconds / 60)} Min. alt`;
}
function pickMarket(key: string): Pick["market"] {
  if (key === "h2h") return "WINNER";
  if (key === "spreads" || key === "alternate_spreads") return "HANDICAP";
  if (key === "totals" || key === "alternate_totals") return "TOTAL";
  if (key === "team_totals") return "TEAM";
  if (key.includes("rebound") && key.includes("assist")) return "OTHER";
  if (key.includes("pra") || key.includes("pts_rebs_asts")) return "OTHER";
  if (key.includes("threes")) return "3PM";
  if (key.includes("rebound")) return "REB";
  if (key.includes("assist")) return "AST";
  if (key.includes("points")) return "PTS";
  return "OTHER";
}
function makePick(input: {
  id: string;
  gameId: string;
  gameLabel: string;
  type: Pick["type"];
  market: Pick["market"];
  marketLabel: string;
  name: string;
  line: number;
  direction: Pick["direction"];
  odds: number;
  bookmaker: string;
}): Pick {
  return {
    id: input.id,
    gameId: input.gameId,
    gameLabel: input.gameLabel,
    type: input.type,
    market: input.market,
    marketLabel: input.marketLabel,
    name: input.name,
    value: 0,
    line: input.line,
    direction: input.direction,
    quality: "unknown",
    sampleSize: 0,
    odds: input.odds,
    bookmaker: input.bookmaker,
  };
}

export default function OddsPanel({ selectedIds, onAddPick }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [lastLoaded, setLastLoaded] = useState<string | null>(null);
  const [marketFilter, setMarketFilter] = useState("all");
  const [bookFilter, setBookFilter] = useState("all");
  const [tab, setTab] = useState<"all" | "games" | "players" | "teams">("all");

  const loadOdds = useCallback(async (force = false) => {
    if (!force) {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as { savedAt: number; result: Result };
          if (Date.now() - parsed.savedAt < CACHE_TTL) {
            setResult(parsed.result);
            setLastLoaded(new Date(parsed.savedAt).toLocaleTimeString("de-DE"));
            return;
          }
        }
      } catch { localStorage.removeItem(CACHE_KEY); }
    }
    setLoading(true);
    try {
      const response = await fetch("/api/odds", { cache: "no-store" });
      const data = (await response.json()) as Result;
      setResult(data);
      const now = Date.now();
      setLastLoaded(new Date(now).toLocaleTimeString("de-DE"));
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: now, result: data })); } catch { /* optional cache */ }
    } catch {
      setResult({ error: "Verbindung zur Quoten-API fehlgeschlagen." });
    } finally { setLoading(false); }
  }, []);

  // Beim Öffnen nur gespeicherte Quoten zeigen, keine neue Abfrage
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (!cached) return;
      // Letzte Quoten bleiben sichtbar, bis du neu lädst
      const parsed = JSON.parse(cached) as { savedAt: number; result: Result };
      setResult(parsed.result);
      setLastLoaded(new Date(parsed.savedAt).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
    } catch { /* optional cache */ }
  }, []);
  const creditsLeft = result?.props?.remaining ?? result?.games?.remaining ?? null;

  const gameOdds = useMemo(
    () => flattenGameOdds(result?.games?.data).filter((row) => isAllowedBookmaker(row.bookmaker)),
    [result]
  );
  const props = useMemo(
    () => flattenProps(result?.props?.data).filter((row) =>
      isAllowedPropMarket(row) &&
      (isAllowedBookmaker(row.bookmaker_title) || isAllowedBookmaker(row.bookmaker))
    ),
    [result]
  );
  const bookmakers = useMemo(() => Array.from(new Set([
    ...gameOdds.map((row) => row.bookmaker),
    ...props.map((row) => row.bookmaker_title ?? row.bookmaker),
  ].filter((x): x is string => Boolean(x)))).sort(), [gameOdds, props]);
  const propMarkets = useMemo(() => Array.from(new Set(props.map((p) => p.market_key).filter((x): x is string => Boolean(x)))).sort(), [props]);

  const visibleGameOdds = gameOdds.filter((row) =>
    (bookFilter === "all" || normalizeBookmaker(row.bookmaker) === bookFilter) &&
    (marketFilter === "all" || row.market === marketFilter)
  );
  const visibleProps = props.filter((row) =>
    (bookFilter === "all" || normalizeBookmaker(row.bookmaker_title ?? row.bookmaker) === bookFilter) &&
    (marketFilter === "all" || row.market_key === marketFilter) &&
    (tab === "all" || tab === "players" && Boolean(row.player) || tab === "teams" && (row.market_key === "team_totals" || Boolean(row.team || row.team_name)))
  );

  const gameGroups = useMemo(() => {
    const map = new Map<string, GameRow[]>();
    visibleGameOdds.forEach((row) => {
      const key = `${row.event?.away_team ?? "Auswärts"} @ ${row.event?.home_team ?? "Heim"}`;
      map.set(key, [...(map.get(key) ?? []), row]);
    });
    return Array.from(map.entries());
  }, [visibleGameOdds]);

  const card: React.CSSProperties = {
    background: "#101a1e", border: "1px solid #315443", borderRadius: 13,
    padding: 13, margin: "12px 0", color: "#eef4f1",
  };
  const small: React.CSSProperties = { color: "#9eafa7", fontSize: 10 };
  const addButton = (selected: boolean): React.CSSProperties => ({
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
    width: 30, height: 30, borderRadius: 8, flexShrink: 0,
    border: `1px solid ${selected ? "#4fca83" : "#476357"}`,
    background: selected ? "rgba(79,202,131,.18)" : "#172a22",
    color: selected ? "#83d5a0" : "#dcebe2", cursor: "pointer",
  });

  function addGamePick(row: GameRow, gameLabel: string) {
    const market = row.market ?? "";
    const direction = market === "h2h" ? "SIEG" : market === "spreads" || market === "alternate_spreads" ? "HANDICAP" : row.outcome === "Over" ? "OVER" : "UNDER";
    const label = marketLabels[market] ?? market;
    const line = row.line ?? 0;
    const name = market === "totals" || market === "alternate_totals"
      ? row.outcome ?? label
      : row.outcome ?? gameLabel;
    const id = [row.event?.id ?? gameLabel, row.bookmaker, market, row.outcome, line].join("|");
    const pick = makePick({
      id, gameId: row.event?.id ?? `odds-${gameLabel}`, gameLabel,
      type: market === "totals" || market === "alternate_totals" ? "Gesamtpunkte" : "Team",
      market: pickMarket(market), marketLabel: label,
      name, line, direction,
      odds: row.price ?? 0, bookmaker: row.bookmaker ?? "Buchmacher",
    });
    onAddPick(pick);
  }

  function addPropPick(row: PropRow, direction: "OVER" | "UNDER", odds: number) {
    const marketKey = row.market_key ?? "other";
    const label = marketLabels[marketKey] ?? (row.market || marketKey).replace(/^player_/, "").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
    const teamMarket = marketKey === "team_totals" || Boolean(row.team || row.team_name);
    const playerName = row.player ?? row.team_name ?? row.team ?? "Markt";
    const gameLabel = row.away_team && row.home_team ? `${row.away_team} @ ${row.home_team}` : "NBA";
    const line = row.line ?? 0;
    const id = [row.event_id ?? gameLabel, playerName, marketKey, row.period ?? "FULL", line, direction, row.bookmaker, odds].join("|");
    onAddPick(makePick({
      id, gameId: row.event_id ?? `odds-${gameLabel}`, gameLabel,
      type: teamMarket ? "Team" : "Spieler",
      market: pickMarket(marketKey), marketLabel: `${label}${row.period && row.period !== "FULL" ? ` · ${row.period}` : ""}`,
      name: playerName, line, direction, odds,
      bookmaker: row.bookmaker_title ?? row.bookmaker ?? "Buchmacher",
    }));
  }

  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "#83d5a0", fontSize: 10, fontWeight: 800, letterSpacing: 1.4 }}>LIVE QUOTEN · EU-BOOKMAKER</div>
          <h2 style={{ margin: "4px 0", fontSize: 19 }}>Alle NBA-Märkte</h2>
          <div style={small}>{lastLoaded ? `Zuletzt geladen: ${lastLoaded}${creditsLeft ? ` · noch ${creditsLeft} ParlayAPI-Credits` : ""}` : loading ? "Lade aktuelle Quoten …" : "Quoten werden nur auf Knopfdruck geladen, das spart Credits."}</div>
        </div>
        <button onClick={() => void loadOdds(true)} disabled={loading} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#83d5a0", color: "#07110c", border: 0, borderRadius: 8, padding: "8px 11px", fontWeight: 800, cursor: loading ? "wait" : "pointer" }}>
          <RefreshCw size={14} />{loading ? "Lädt …" : result ? "Aktualisieren" : "Quoten laden"}
        </button>
      </div>
      {loading && !result && <p style={{ color: "#a8b6b0", fontSize: 12 }}>Spiel-, Team- und Spielerquoten werden geladen …</p>}
      {result?.configured === false && <p style={{ color: "#e6c98a", fontSize: 12 }}>{result.message}</p>}
      {result?.error && <p style={{ color: "#e6c98a", fontSize: 12 }}>API-Fehler: {result.error}</p>}
      {result?.configured && !result.error && <>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", margin: "10px 0" }}>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Spiel-Linien: <b>{gameOdds.length}</b></span>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Prop-Linien: <b>{props.length}</b></span>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Buchmacher: <b>{bookmakers.length}</b></span>
          <span style={{ background: "#172a22", borderRadius: 7, padding: "6px 8px", fontSize: 11 }}>Im Schein: <b>{selectedIds.length}</b></span>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 9 }}>
          {(["all", "games", "players", "teams"] as const).map((value) => (
            <button key={value} onClick={() => setTab(value)} style={{ border: "1px solid #3a5548", borderRadius: 7, padding: "7px 9px", background: tab === value ? "#294638" : "#0b1317", color: "#edf4ef", fontSize: 11, fontWeight: 800 }}>
              {value === "all" ? "Alle" : value === "games" ? "Spiele" : value === "players" ? "Spieler" : "Teams"}
            </button>
          ))}
          <select value={bookFilter} onChange={(e) => setBookFilter(e.target.value)} style={{ background: "#18272c", color: "#fff", border: "1px solid #466357", borderRadius: 7, padding: "7px 8px", fontSize: 11 }}>
            <option value="all">Alle verfügbaren Buchmacher</option>
            {bookmakers.map((book) => <option key={book} value={book}>{book}</option>)}
          </select>
          <select value={marketFilter} onChange={(e) => setMarketFilter(e.target.value)} style={{ background: "#18272c", color: "#fff", border: "1px solid #466357", borderRadius: 7, padding: "7px 8px", fontSize: 11 }}>
            <option value="all">Alle Märkte</option>
            {[...new Set([...Object.keys(marketLabels), ...propMarkets])].sort().map((key) => <option key={key} value={key}>{marketLabels[key] ?? key}</option>)}
          </select>
        </div>

        {(tab === "all" || tab === "games") && <div style={{ marginTop: 13 }}>
          <h3 style={{ fontSize: 15, margin: "0 0 8px" }}>Spielwetten · Moneyline, Handicap, Gesamtpunkte</h3>
          {gameGroups.length === 0 ? <p style={small}>Aktuell keine Spielquoten für diese Filter.</p> :
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(270px,1fr))", gap: 8 }}>
              {gameGroups.map(([gameLabel, rows]) => <article key={gameLabel} style={{ background: "#0b1317", border: "1px solid #263b32", borderRadius: 9, padding: 10 }}>
                <strong style={{ fontSize: 12 }}>{gameLabel}</strong>
                <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                  {rows.map((row, index) => {
                    const id = [row.event?.id ?? gameLabel, row.bookmaker, row.market, row.outcome, row.line ?? 0].join("|");
                    const selected = selectedIds.includes(id);
                    return <div key={id + index} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", gap: 8, alignItems: "center", borderTop: "1px solid #1d3028", paddingTop: 6 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11 }}>{marketLabels[row.market ?? ""] ?? row.market}: <b>{row.outcome}{row.line !== undefined ? ` ${fmtLine(row.line)}` : ""}</b></div>
                        <div style={small}>{row.bookmaker}</div>
                      </div>
                      <strong style={{ color: "#83d5a0", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{fmtOdds(row.price)}</strong>
                      <button aria-label={selected ? "Bereits im Wettschein" : "Tipp zum Wettschein hinzufügen"} title={selected ? "Bereits im Wettschein" : "Zum Wettschein"} onClick={() => addGamePick(row, gameLabel)} disabled={selected} style={{ ...addButton(selected), opacity: selected ? 0.85 : 1, cursor: selected ? "default" : "pointer" }}>
                        {selected ? <Check size={16} /> : <Plus size={17} />}
                      </button>
                    </div>;
                  })}
                </div>
              </article>)}
            </div>}
        </div>}

        {(tab === "all" || tab === "players" || tab === "teams") && <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 15, margin: "0 0 8px" }}>Spieler- und Team-Props</h3>
          {visibleProps.length === 0 ? <p style={small}>Für diese Auswahl sind aktuell keine Props verfügbar.</p> :
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 8 }}>
              {visibleProps.slice(0, 250).map((row, index) => {
                const over = americanToDecimal(row.over_price);
                const under = americanToDecimal(row.under_price);
                const marketKey = row.market_key ?? "other";
                const label = marketLabels[marketKey] ?? row.market ?? marketKey;
                const name = row.player ?? row.team_name ?? row.team ?? "Markt";
                const gameLabel = row.away_team && row.home_team ? `${row.away_team} @ ${row.home_team}` : "NBA";
                const commonId = [row.event_id ?? gameLabel, name, marketKey, row.period ?? "FULL", row.line ?? 0];
                const overId = [...commonId, "OVER", row.bookmaker, over].join("|");
                const underId = [...commonId, "UNDER", row.bookmaker, under].join("|");
                const overSelected = selectedIds.includes(overId);
                const underSelected = selectedIds.includes(underId);
                return <article key={overId + index} style={{ background: "#0b1317", border: "1px solid #263b32", borderRadius: 9, padding: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 12 }}>{name}</strong>
                      <div style={{ ...small, marginTop: 3 }}>{gameLabel}</div>
                    </div>
                    <strong style={{ color: "#83d5a0", fontSize: 13 }}>{fmtLine(row.line)}</strong>
                  </div>
                  <div style={{ fontSize: 11, marginTop: 7 }}>{label}{row.period && row.period !== "FULL" ? ` · ${row.period}` : ""}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7, marginTop: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 5, background: "#122019", borderRadius: 7, padding: "6px 7px" }}>
                      <span style={{ fontSize: 11 }}>OVER <b style={{ color: "#83d5a0" }}>{fmtOdds(over)}</b></span>
                      {over !== undefined && <button onClick={() => addPropPick(row, "OVER", over)} disabled={overSelected} style={{ ...addButton(overSelected), cursor: overSelected ? "default" : "pointer" }} aria-label={overSelected ? "Over bereits im Wettschein" : "Over zum Wettschein hinzufügen"}>{overSelected ? <Check size={15} /> : <Plus size={16} />}</button>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 5, background: "#122019", borderRadius: 7, padding: "6px 7px" }}>
                      <span style={{ fontSize: 11 }}>UNDER <b style={{ color: "#83d5a0" }}>{fmtOdds(under)}</b></span>
                      {under !== undefined && <button onClick={() => addPropPick(row, "UNDER", under)} disabled={underSelected} style={{ ...addButton(underSelected), cursor: underSelected ? "default" : "pointer" }} aria-label={underSelected ? "Under bereits im Wettschein" : "Under zum Wettschein hinzufügen"}>{underSelected ? <Check size={15} /> : <Plus size={16} />}</button>}
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 7, ...small }}>
                    <span>{row.bookmaker_title ?? row.bookmaker ?? "Buchmacher"}</span>
                    <span>{ageLabel(row.age_seconds)}</span>
                  </div>
                </article>;
              })}
            </div>}
          {visibleProps.length > 250 && <p style={{ ...small, marginTop: 8 }}>Es werden 250 Treffer angezeigt. Nutze Markt- und Buchmacherfilter, um gezielt weitere Linien zu finden.</p>}
        </div>}
        <p style={{ ...small, marginTop: 12 }}>{result.props?.truncated === "true" || result.props?.hasMore === "true" ? "Hinweis: Der Anbieter meldet weitere bzw. gekürzte Prop-Daten. Die angezeigte Liste ist daher nicht zwingend vollständig." : ""} {result.disclaimer}</p>
      </>}
    </section>
  );
}
