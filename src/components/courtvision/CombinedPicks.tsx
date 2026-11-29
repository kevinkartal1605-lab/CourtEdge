
"use client";

import { useEffect, useMemo, useState } from "react";
import AnalysisBoard from "./AnalysisBoard";
import { adjustHitRate } from "../../lib/nba/hit-rate";
import {
  Check,
  Plus,
  Trash2,
  ShieldCheck,
  Gem,
  Flame,
  SlidersHorizontal,
  Info,
  Shuffle,
} from "lucide-react";

import type {
  NbaGame,
  GameForecast,
  PlayerProjection,
  TeamSeasonStat,
} from "../../lib/nba/types";

type BookmakerPlayerProp = {
  market: "PTS" | "REB" | "AST";
  line: number;
  overOdds?: number;
  underOdds?: number;
};

export type Pick = {
  id: string;
  gameId: string;
  playerId?: string;
  teamAbbreviation?: string;
  gameLabel: string;
  type: "Spieler" | "Team" | "Gesamtpunkte";
  market?: "PTS" | "REB" | "AST" | "DD" | "TD" | "TEAM" | "TOTAL" | "WINNER" | "HANDICAP" | "3PM" | "OTHER";
  marketLabel?: string;
  name: string;
  value: number;
  line: number;
  direction: "OVER" | "UNDER" | "KEIN TIPP" | "SIEG" | "HANDICAP";
  quality: "high" | "medium" | "low" | "unknown";
  uncertainty?: number;
  hitRate?: number;
  sampleSize?: number;
  trend?: "up" | "down" | "stable";
  playerImage?: string;
  recentValues?: number[];
  venue?: "all" | "home" | "away";
  odds?: number;
  bookmaker?: string;
  /** Modellwahrscheinlichkeit in Prozent aus der Edge-Lab-Analyse (keine historische Trefferquote) */
  probability?: number;
};

type ManualPick = {
  id: string;
  gameId: string;
  playerId: string;
  playerName: string;
  market: "PTS" | "REB" | "AST" | "DD" | "TD";
  direction: "OVER" | "UNDER";
  line: number;
  venue?: "all" | "home" | "away";
};

type ManualTeamPick = {
  id: string;
  gameId: string;
  teamAbbreviation: string;
  teamName: string;
  direction: "OVER" | "UNDER";
  line: number;
  recentValues: number[];
  venue?: "all" | "home" | "away";
};

type Props = {
  games: NbaGame[];
  forecasts: GameForecast[];
  teamStats?: TeamSeasonStat[];
  selectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  manualPicks?: ManualPick[];
  manualTeamPicks?: ManualTeamPick[];
  manualOdds?: Record<string, number>;
  onManualOddsChange?: (id: string, odds: number | undefined) => void;
  restoredPicks?: Pick[];
  onSaveSlip?: (picks: Pick[], stake: number) => void;
  /** Öffnet das Spielerprofil im Player Center */
  onOpenPlayer?: (player: { id?: string; name: string }) => void;
};

const MIN_HIT_RATE = 0.65;
const LINE_RANGE = 10;
const LINE_STEP = 0.5;

const styles = {
  page: { display: "grid", gap: 22, color: "#edf3f0" },
  intro: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap" as const,
    gap: 12,
  },
  eyebrow: {
    color: "#a1b4a9",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 1.5,
  },
  title: { fontSize: 27, fontWeight: 850, margin: "7px 0" },
  muted: { color: "#9baaa5", fontSize: 13, lineHeight: 1.6 },
  panel: {
    background: "linear-gradient(145deg, #17231f, #101a20)",
    border: "1px solid #2b3d38",
    borderRadius: 16,
    padding: 17,
    minWidth: 0,
  },
  button: {
    border: "1px solid #344a42",
    background: "#1b2b26",
    color: "#edf3f0",
    borderRadius: 9,
    padding: "9px 12px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 12,
  },
  activeButton: {
    border: "1px solid #e58a35",
    background: "rgba(229,138,53,.15)",
    color: "#ffb66c",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
    gap: 14,
  },
  row: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  divider: { borderTop: "1px solid #30413b", margin: "12px 0" },
};

function qualityLabel(quality: Pick["quality"]) {
  if (quality === "high") return "Hohe Datenqualität";
  if (quality === "medium") return "Mittlere Datenqualität";
  if (quality === "low") return "Niedrige Datenqualität";
  return "Datenqualität nicht bewertet";
}

function qualityScore(pick: Pick) {
  if (pick.quality === "high") return 3;
  if (pick.quality === "medium") return 2;
  if (pick.quality === "low") return 1;
  return 0;
}

function roundLine(value: number) {
  return Math.round(value * 2) / 2;
}

function normalizePlayerName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tipps aus der Edge-Lab-Analyse kommen ohne Spielhistorie in den Schein.
 * Hier wird der Spieler in den aktuellen Prognosen gesucht und die echten
 * letzten Spiele für genau diese Linie und Richtung ausgewertet.
 * Ohne Treffer bleibt die Modellwahrscheinlichkeit getrennt von der historischen Trefferquote.
 */
function enrichImportedPlayerPick(
  saved: Pick,
  forecasts: GameForecast[],
  gamesById: Map<string, NbaGame>
): Pick {
  const isStatMarket = saved.market === "PTS" || saved.market === "REB" || saved.market === "AST";
  const hasHistory = (saved.recentValues?.length ?? 0) > 0;
  const imported = typeof saved.probability === "number";
  // Ältere Importe haben die Modellwahrscheinlichkeit fälschlich als Trefferquote gespeichert
  const base: Pick = imported && !hasHistory ? { ...saved, hitRate: undefined } : saved;
  if (saved.type !== "Spieler" || !isStatMarket || hasHistory) return base;

  const target = normalizePlayerName(saved.name);
  if (!target) return base;
  const matches = forecasts.flatMap((forecast) =>
    forecast.playerProjections
      .filter((player) => normalizePlayerName(player.playerName) === target)
      .map((player) => ({ forecast, player }))
  );
  const match = matches.find((item) => item.forecast.gameId === saved.gameId) ?? matches[0];
  if (!match) return base;

  const { forecast, player } = match;
  const values = (player.recentGames ?? [])
    .map((game) => saved.market === "PTS" ? game.points : saved.market === "REB" ? game.rebounds : game.assists)
    .filter((value) => Number.isFinite(value) && value >= 0)
    .slice(0, 15);
  const hits = values.filter((value) => saved.direction === "UNDER" ? value <= saved.line : value >= saved.line).length;
  const game = gamesById.get(forecast.gameId);
  const projection = saved.market === "PTS" ? player.pointsLine : saved.market === "REB" ? player.reboundsLast15Average : player.assistsLast15Average;

  return {
    ...base,
    gameId: forecast.gameId,
    gameLabel: game ? `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}` : base.gameLabel,
    playerId: String(player.id),
    playerImage: base.playerImage || getPlayerImage(player),
    value: Number.isFinite(base.value) && base.value > 0 ? base.value : projection,
    recentValues: values,
    sampleSize: values.length,
    hitRate: values.length ? hits / values.length : undefined,
    quality: player.dataQuality ?? base.quality,
    uncertainty: base.uncertainty ?? player.uncertaintyRange,
    trend: base.trend ?? player.trend,
  };
}

/** Schlüssel, um denselben Spieler im selben Markt zu erkennen */
function playerMarketKey(pick: Pick): string | null {
  if (pick.type !== "Spieler") return null;
  return `${pick.playerId ?? normalizePlayerName(pick.name)}|${pick.market ?? ""}`;
}

function getPlayerImage(player: PlayerProjection): string {
  // Dieselbe ESPN-Headshot-Quelle wie in der bestehenden Spieleransicht.
  return `https://a.espncdn.com/i/headshots/nba/players/full/${player.id}.png`;
}

function getTeamLogo(abbreviation: string): string {
  const codes: Record<string, string> = {
    ATL: "atl", BOS: "bos", BKN: "bkn", CHA: "cha", CHI: "chi",
    CLE: "cle", DAL: "dal", DEN: "den", DET: "det", GSW: "gs",
    HOU: "hou", IND: "ind", LAC: "lac", LAL: "lal", MEM: "mem",
    MIA: "mia", MIL: "mil", MIN: "min", NOP: "no", NYK: "ny",
    OKC: "okc", ORL: "orl", PHI: "phi", PHX: "phx", POR: "por",
    SAC: "sac", SAS: "sa", TOR: "tor", UTA: "utah", WAS: "was",
  };
  const code = codes[abbreviation.toUpperCase()] ?? abbreviation.toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nba/500/${code}.png`;
}

/* DATUMSFILTER: HEUTE UND MORGEN IN DEUTSCHER ZEIT */

function getGermanDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  return `${year}-${month}-${day}`;
}

function isTodayOrTomorrow(value: string | undefined): boolean {
  if (!value) return false;

  const gameDate = new Date(value);

  if (Number.isNaN(gameDate.getTime())) {
    return false;
  }

  const todayKey = getGermanDateKey(new Date());
  const [year, month, day] = todayKey.split("-").map(Number);

  const tomorrowKey = new Date(
    Date.UTC(year, month - 1, day + 1)
  ).toISOString().slice(0, 10);

  const gameKey = getGermanDateKey(gameDate);

  return gameKey === todayKey || gameKey === tomorrowKey;
}

function requiredHitRate(
  uncertainty: number | undefined,
  sampleSize: number
) {
  let required = MIN_HIT_RATE;

  if (uncertainty !== undefined && Number.isFinite(uncertainty)) {
    required += Math.max(0, uncertainty) * 0.02;
  } else {
    required += 0.05;
  }

  if (sampleSize < 10) {
    required += 0.05;
  }

  return Math.min(0.85, required);
}

function calculateHistoricalPick(
  history: number[],
  forecast: number,
  uncertainty?: number,
  allowUnder = true,
  preferredDirection?: "OVER" | "UNDER"
): {
  line: number;
  direction: Pick["direction"];
  hitRate?: number;
  sampleSize: number;
} {
  const values = history
    .filter((value) => Number.isFinite(value) && value >= 0)
    .slice(0, 15);

  const sampleSize = values.length;

  if (sampleSize < 5 || !Number.isFinite(forecast)) {
    return {
      line: roundLine(Math.max(0.5, forecast)),
      direction: "KEIN TIPP",
      sampleSize,
    };
  }

  const minimumRate = requiredHitRate(uncertainty, sampleSize);

  const possiblePicks: {
    line: number;
    direction: "OVER" | "UNDER";
    hitRate: number;
    distance: number;
  }[] = [];

  for (
    let offset = -LINE_RANGE;
    offset <= LINE_RANGE;
    offset += LINE_STEP
  ) {
    const line = roundLine(forecast + offset);

    if (line < 0.5) continue;

    let overHits = 0;
    let underHits = 0;

    values.forEach((actual) => {
      if (actual >= line) overHits++;
      if (actual <= line) underHits++;
    });

    const overRate = overHits / sampleSize;
    const underRate = underHits / sampleSize;

    if (overRate >= minimumRate && (!preferredDirection || preferredDirection === "OVER")) {
      possiblePicks.push({
        line,
        direction: "OVER",
        hitRate: overRate,
        distance: Math.abs(forecast - line),
      });
    }

    if (allowUnder && underRate >= minimumRate && (!preferredDirection || preferredDirection === "UNDER")) {
      possiblePicks.push({
        line,
        direction: "UNDER",
        hitRate: underRate,
        distance: Math.abs(forecast - line),
      });
    }
  }

  if (possiblePicks.length === 0) {
    return {
      line: roundLine(Math.max(0.5, forecast)),
      direction: "KEIN TIPP",
      sampleSize,
    };
  }

  possiblePicks.sort((a, b) => {
    if (Math.abs(a.distance - b.distance) > 0.001) {
      return a.distance - b.distance;
    }

    return b.hitRate - a.hitRate;
  });

  const best = possiblePicks[0];

  return {
    line: best.line,
    direction: best.direction,
    hitRate: best.hitRate,
    sampleSize,
  };
}

function calculateBookmakerPlayerPick(
  player: PlayerProjection,
  gameId: string,
  gameLabel: string,
  market: "PTS" | "REB" | "AST",
  line: number,
  direction: "OVER" | "UNDER",
  odds: number
): Pick {
  const history = (player.recentGames ?? [])
    .map((game) => market === "PTS" ? game.points : market === "REB" ? game.rebounds : game.assists)
    .filter((value) => Number.isFinite(value) && value >= 0)
    .slice(0, 15);

  // Bei CourtVision zählt die erreichte Linie als Treffer: OVER 15 ist auch bei exakt 15 richtig.
  const hits = history.filter((value) => direction === "OVER" ? value >= line : value <= line).length;
  const hitRate = history.length ? hits / history.length : undefined;
  const rawProjection = market === "PTS"
    ? player.pointsLine
    : market === "REB"
      ? player.reboundsLast15Average
      : player.assistsLast15Average;
  const projection = Number.isFinite(rawProjection) ? rawProjection : 0;

  return {
    id: `bet365-${gameId}-${player.id}-${market}-${direction}-${line}`,
    gameId, gameLabel, playerId: String(player.id), type: "Spieler", market, name: player.playerName,
    value: projection, line, direction, odds, bookmaker: "Bet365",
    quality: player.dataQuality ?? "unknown",
    uncertainty: player.uncertaintyRange, trend: player.trend,
    playerImage: getPlayerImage(player), hitRate,
    sampleSize: history.length, recentValues: history,
  };
}

function calculateMilestonePick(player: PlayerProjection, gameId: string, gameLabel: string, market: "DD" | "TD"): Pick {
  const history = (player.recentGames ?? []).slice(0, 15).map((game) => {
    const categories = [game.points, game.rebounds, game.assists];
    return market === "DD"
      ? Number(categories.filter((value) => value >= 10).length >= 2)
      : Number(categories.every((value) => value >= 10));
  });
  const sampleSize = history.length;
  const hitRate = sampleSize ? history.reduce((sum, value) => sum + value, 0) / sampleSize : undefined;
  const hit = hitRate !== undefined && sampleSize >= 5 && hitRate >= MIN_HIT_RATE;
  return {
    id: `player-${gameId}-${player.id}-${market}`,
    gameId, gameLabel, playerId: String(player.id), type: "Spieler", name: player.playerName,
    value: hitRate === undefined ? 0 : hitRate * 100,
    line: 0, direction: hit ? "OVER" : "KEIN TIPP",
    market, quality: player.dataQuality ?? "unknown",
    uncertainty: player.uncertaintyRange, trend: player.trend,
    playerImage: getPlayerImage(player),
    hitRate, sampleSize, recentValues: history,
  };
}

function calculateTotalPick(
  home: NonNullable<GameForecast["teamPointsProjections"]>[number],
  away: NonNullable<GameForecast["teamPointsProjections"]>[number],
  gameId: string,
  gameLabel: string
): Pick {
  const value = home.projectedPoints + away.projectedPoints;
  const history = (home.recentPoints ?? []).slice(0, 15).map((points, index) => points + (away.recentPoints?.[index] ?? 0)).filter((n) => n > 0);
  const result = calculateHistoricalPick(history, value);
  return {
    id: `total-${gameId}`, gameId, gameLabel, type: "Gesamtpunkte",
    name: "Spiel Gesamtpunkte", value, line: result.line,
    direction: result.direction, market: "TOTAL",
    quality: result.sampleSize >= 12 ? "high" : result.sampleSize >= 7 ? "medium" : result.sampleSize >= 5 ? "low" : "unknown",
    hitRate: result.hitRate, sampleSize: result.sampleSize, recentValues: history,
  };
}

function calculateTeamPick(
  team: NonNullable<GameForecast["teamPointsProjections"]>[number],
  gameId: string,
  gameLabel: string
): Pick {
  const history = team.recentPoints ?? [];

  const result = calculateHistoricalPick(
    history,
    team.projectedPoints,
    undefined,
    true
  );

  const quality: Pick["quality"] =
    result.sampleSize >= 12
      ? "high"
      : result.sampleSize >= 7
        ? "medium"
        : result.sampleSize >= 5
          ? "low"
          : "unknown";

  return {
    id: `team-${gameId}-${team.teamId}`,
    gameId,
    gameLabel,
    teamAbbreviation: team.teamAbbreviation,
    type: "Team",
    name: team.teamAbbreviation,
    value: team.projectedPoints,
    line: result.line,
    direction: result.direction,
    quality,
    hitRate: result.hitRate,
    sampleSize: result.sampleSize,
    trend: team.trend,
    recentValues: history.slice(0, 15),
  };
}

function getWindowHitStats(pick: Pick, requested: 5 | 10 | 15) {
  const values = (pick.recentValues ?? []).filter((value) => Number.isFinite(value) && value >= 0).slice(0, requested);
  if (!values.length || pick.direction === "KEIN TIPP") return { hits: 0, sample: values.length, rate: undefined as number | undefined };
  const hits = values.filter((value) => pick.direction === "UNDER" ? value <= pick.line : value >= pick.line).length;
  return { hits, sample: values.length, rate: hits / values.length };
}

function PickHistoryChart({ pick }: { pick: Pick }) {
  const values = pick.recentValues ?? [];
  const isMilestone = pick.market === "DD" || pick.market === "TD";
  const isWinner = pick.market === "WINNER";
  const chartValues = isMilestone ? values.map((value) => value ? 1 : 0) : values;
  const maxValue = Math.max(1, pick.line, ...chartValues) * 1.18;
  const linePercent = Math.min(100, Math.max(0, (pick.line / maxValue) * 100));
  const hits = chartValues.filter((value) =>
    pick.direction === "UNDER" ? value <= pick.line : value >= pick.line
  ).length;
  const sample = chartValues.length;
  const marketLabel = isWinner ? "Siege / Niederlagen" : pick.market === "PTS" ? "Punkte" : pick.market === "REB" ? "Rebounds" : pick.market === "AST" ? "Assists" : pick.market === "DD" ? "Double-Doubles" : pick.market === "TD" ? "Triple-Doubles" : pick.type === "Team" ? "Team-Punkte" : "Gesamtpunkte";

  return (
    <div style={{ marginTop: 16, padding: 13, borderRadius: 12, background: "#101b18", border: "1px solid #2b4038" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <div>
          <strong style={{ fontSize: 13 }}>Leistungsverlauf · letzte {sample} Spiele</strong>
          <div style={{ color: "#91a49a", fontSize: 11, marginTop: 3 }}>{marketLabel}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <span style={{ padding: "4px 9px", borderRadius: 999, border: "1px solid #36564a", background: "#142b22", color: "#83d9a4", fontSize: 10, fontWeight: 800, letterSpacing: .4 }}>
            {pick.venue === "home" ? "HEIM" : pick.venue === "away" ? "AUSWÄRTS" : "ALLE"}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 10, color: "#aab8b1" }}>
          <span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: "#4fca83", marginRight: 4 }} />{isWinner ? "Sieg" : "Treffer"}</span>
          <span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: "#d65d5d", marginRight: 4 }} />{isWinner ? "Niederlage" : "Nicht getroffen"}</span>
          {!isWinner && <span><i style={{ display: "inline-block", width: 12, borderTop: "2px dashed #f2a34b", marginRight: 4, verticalAlign: "middle" }} />Linie {isMilestone ? "1" : pick.line.toFixed(1)}</span>}
          </div>
        </div>
      </div>
      {sample > 0 ? (
        <>
          <div style={{ height: 156, position: "relative", display: "flex", alignItems: "stretch", gap: 5, padding: "8px 3px 22px", borderBottom: "1px solid #34463e", overflow: "hidden" }}>
            {!isWinner && <div style={{ position: "absolute", left: 0, right: 0, bottom: `calc(22px + ${linePercent * 1.1}px)`, borderTop: "2px dashed #f2a34b", zIndex: 2, pointerEvents: "none" }} />}
            {chartValues.slice().reverse().map((value, index) => {
              const hit = pick.direction === "UNDER" ? value <= pick.line : value >= pick.line;
              const height = Math.max(4, (value / maxValue) * 100);
              return (
                <div key={`${index}-${value}`} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 4, position: "relative" }}>
                  <span style={{ fontSize: 9, color: "#dce6e0", fontWeight: 700 }}>{isMilestone ? (value ? "Ja" : "Nein") : value.toFixed(0)}</span>
                  <div title={`Spiel ${sample - index}: ${value}`} style={{ width: "100%", maxWidth: 25, height: `${height}%`, minHeight: 4, borderRadius: "4px 4px 1px 1px", background: hit ? "linear-gradient(180deg,#55d58b,#278452)" : "linear-gradient(180deg,#e47770,#a83e43)", boxShadow: hit ? "0 0 10px rgba(79,202,131,.12)" : "none" }} />
                  <span style={{ position: "absolute", bottom: -19, fontSize: 8, color: "#81958b" }}>{sample - index}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <span style={{ color: "#aab8b1", fontSize: 12 }}>Historisch: <strong style={{ color: "#edf3f0" }}>{hits} von {sample} Spielen</strong></span>
            <strong style={{ color: sample ? (hits / sample >= .65 ? "#4fca83" : "#e7a34e") : "#e7a34e", fontSize: 13 }}>{sample ? `${Math.round(hits / sample * 100)}% Treffer` : "Keine Daten"}</strong>
          </div>
        </>
      ) : (
        <div style={{ color: "#9baaa5", fontSize: 12, padding: "20px 0" }}>Für diese Auswahl sind keine historischen Einzelspielwerte vorhanden.</div>
      )}
    </div>
  );
}

function directionColor(direction: Pick["direction"]) {
  if (direction === "OVER") return "#4fca83";
  if (direction === "UNDER") return "#56b9f2";
  return "#e7a34e";
}

export default function CombinedPicks({
  games,
  forecasts,
  teamStats = [],
  selectedIds,
  onSelectedIdsChange,
  manualPicks = [],
  manualTeamPicks = [],
  manualOdds = {},
  onManualOddsChange,
  restoredPicks = [],
  onSaveSlip,
  onOpenPlayer,
}: Props) {
  // Spielername als Link zum Profil (nur für Spieler-Tipps)
  const playerName = (pick: Pick, fontSize: number) =>
    pick.type === "Spieler" && onOpenPlayer ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpenPlayer({ id: pick.playerId, name: pick.name });
        }}
        title={`Spielerprofil von ${pick.name} öffnen`}
        style={{ all: "unset", cursor: "pointer", fontSize, fontWeight: 800, textDecoration: "underline", textDecorationColor: "rgba(237,243,240,.35)", textUnderlineOffset: 3 }}
      >
        {pick.name}
      </button>
    ) : (
      <strong style={{ fontSize }}>{pick.name}</strong>
    );
  const [localSelected, setLocalSelected] = useState<string[]>([]);
  const selected = selectedIds ?? localSelected;

  function updateSelected(next: string[] | ((current: string[]) => string[])) {
    const resolved = typeof next === "function" ? next(selected) : next;
    if (onSelectedIdsChange) onSelectedIdsChange(resolved);
    else setLocalSelected(resolved);
  }
  const [gameFilter, setGameFilter] = useState("Alle");
  const [activeTab, setActiveTab] = useState<
    "all" | "player" | "team" | "total"
  >("all");

  const [lastComboSize, setLastComboSize] = useState(2);
  const [suggestionRound, setSuggestionRound] = useState(0);
  const [isAnalysisOpen, setIsAnalysisOpen] = useState(false);
  const [analysisDetailId, setAnalysisDetailId] = useState<string | null>(null);
  const [stake, setStake] = useState("10");
  const [oddsInput, setOddsInput] = useState<Record<string, string>>({});
  const [handicapDrafts, setHandicapDrafts] = useState<Record<string, string>>({});
  // Eigene Gesamtpunkte-Linien je Spiel (z. B. die Betano-Linie 228,5)
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!restoredPicks.length) return;
    setOddsInput((current) => {
      const next = { ...current };
      restoredPicks.forEach((pick) => {
        next[pick.id] = pick.odds === undefined
          ? ""
          : String(pick.odds).replace(".", ",");
      });
      return next;
    });
  }, [restoredPicks]);

  const relevantGames = useMemo(
    () => games.filter((game) => isTodayOrTomorrow(game.date)),
    [games]
  );

  const candidates = useMemo<Pick[]>(() => {
    const gameMap = new Map(
      relevantGames.map((game) => [game.id, game])
    );
    const allGamesMap = new Map(
      games.map((game) => [game.id, game])
    );

    const result: Pick[] = [];

    forecasts.forEach((forecast) => {
      const game = gameMap.get(forecast.gameId);
      if (!game) return;

      const gameLabel =
        `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`;

      // Sieger-Tipp aus der vorhandenen ESPN-Siegprognose.
      const homeWin = Number(forecast.homeWinProbability);
      const awayWin = Number(forecast.awayWinProbability);
      if (Number.isFinite(homeWin) && Number.isFinite(awayWin) && homeWin !== awayWin) {
        const homeIsFavored = homeWin > awayWin;
        const winnerTeam = homeIsFavored ? game.homeTeam : game.awayTeam;
        const winnerProbability = Math.max(homeWin, awayWin);
        // Historische Siegerquote aus den bereits geladenen Team-Spielprotokollen.
        const winnerTeamHistory = teamStats.find(
          (item) =>
            item.team.abbreviation.toUpperCase() ===
            winnerTeam.abbreviation.toUpperCase()
        )?.games ?? [];
        const winnerResults = winnerTeamHistory
          .slice(0, 15)
          .map((pastGame) =>
            pastGame.result === "W" ? 1 : pastGame.result === "L" ? 0 : null
          )
          .filter((value): value is 0 | 1 => value !== null);
        const winnerHits = winnerResults.filter((value) => value === 1).length;
        result.push({
          id: `winner-${forecast.gameId}-${winnerTeam.abbreviation}`,
          gameId: forecast.gameId,
          gameLabel,
          teamAbbreviation: winnerTeam.abbreviation,
          type: "Team",
          market: "WINNER",
          name: winnerTeam.abbreviation,
          value: winnerProbability <= 1 ? winnerProbability * 100 : winnerProbability,
          line: 0,
          direction: "SIEG",
          quality: winnerResults.length >= 12 ? "high" : winnerResults.length >= 7 ? "medium" : winnerResults.length >= 5 ? "low" : "unknown",
          hitRate: winnerResults.length ? winnerHits / winnerResults.length : undefined,
          sampleSize: winnerResults.length,
          recentValues: winnerResults,
        });
      }

      forecast.playerProjections.forEach(
        (player: PlayerProjection) => {
          // Spieler-Prop-Auswahlen ausschließlich aus den tatsächlich gelieferten Bet365-Märkten.
          const bookmakerProps = (player as PlayerProjection & {
            bookmakerProps?: BookmakerPlayerProp[];
          }).bookmakerProps ?? [];
          bookmakerProps.forEach((prop: BookmakerPlayerProp) => {
            if (!Number.isFinite(prop.line) || prop.line < 0) return;
            if (typeof prop.overOdds === "number" && Number.isFinite(prop.overOdds)) {
              result.push(calculateBookmakerPlayerPick(player, forecast.gameId, gameLabel, prop.market, prop.line, "OVER", prop.overOdds));
            }
            if (typeof prop.underOdds === "number" && Number.isFinite(prop.underOdds)) {
              result.push(calculateBookmakerPlayerPick(player, forecast.gameId, gameLabel, prop.market, prop.line, "UNDER", prop.underOdds));
            }
          });
          // Punkte, Rebounds und Assists werden wieder aus den vorhandenen
          // Spielhistorien und Modellprognosen berechnet. Bet365-Props bleiben
          // zusätzlich verfügbar, falls der Anbieter sie tatsächlich liefert.
          const playerMarkets = [
            { market: "PTS" as const, forecastValue: player.pointsLine, getValue: (gameStat: PlayerProjection["recentGames"][number]) => gameStat.points },
            { market: "REB" as const, forecastValue: player.reboundsLast15Average, getValue: (gameStat: PlayerProjection["recentGames"][number]) => gameStat.rebounds },
            { market: "AST" as const, forecastValue: player.assistsLast15Average, getValue: (gameStat: PlayerProjection["recentGames"][number]) => gameStat.assists },
          ];
          playerMarkets.forEach(({ market, forecastValue, getValue }) => {
            const history = (player.recentGames ?? [])
              .map(getValue)
              .filter((value) => Number.isFinite(value) && value >= 0)
              .slice(0, 15);
            if (history.length < 5 || !Number.isFinite(forecastValue)) return;
            const historicalPick = calculateHistoricalPick(
              history,
              forecastValue,
              player.uncertaintyRange
            );
            if (historicalPick.direction === "KEIN TIPP") return;
            result.push({
              id: `model-${forecast.gameId}-${player.id}-${market}`,
              gameId: forecast.gameId,
              gameLabel,
              playerId: String(player.id),
              type: "Spieler",
              market,
              name: player.playerName,
              value: forecastValue,
              line: historicalPick.line,
              direction: historicalPick.direction,
              quality: player.dataQuality ?? "unknown",
              uncertainty: player.uncertaintyRange,
              trend: player.trend,
              playerImage: getPlayerImage(player),
              hitRate: historicalPick.hitRate,
              sampleSize: historicalPick.sampleSize,
              recentValues: history,
            });
          });

          // Double-/Triple-Doubles bleiben separate historische Modell-Auswahlen.
          result.push(
            calculateMilestonePick(player, forecast.gameId, gameLabel, "DD"),
            calculateMilestonePick(player, forecast.gameId, gameLabel, "TD")
          );
        }
      );

      (forecast.teamPointsProjections ?? []).forEach((team) => {
        if (
          !Number.isFinite(team.projectedPoints) ||
          team.projectedPoints < 0
        ) {
          return;
        }

        result.push(
          calculateTeamPick(
            team,
            forecast.gameId,
            gameLabel
          )
        );
      });
      const teamProjections = forecast.teamPointsProjections ?? [];
      if (teamProjections.length >= 2) {
        result.push(calculateTotalPick(teamProjections[0], teamProjections[1], forecast.gameId, gameLabel));
      }
    });

    // Manuelle Gesamtpunkte-Linien: Über und Unter werden als Auswahl angeboten.
    relevantGames.forEach((game) => {
      const rawTotal = totalDrafts[game.id] ?? "";
      if (!rawTotal.trim()) return;
      const line = Number(rawTotal.replace(",", "."));
      if (!Number.isFinite(line) || line <= 0) return;
      const forecast = forecasts.find((item) => item.gameId === game.id);
      const teams = forecast?.teamPointsProjections ?? [];
      const projected = teams.length >= 2
        ? teams[0].projectedPoints + teams[1].projectedPoints
        : forecast?.projectedTotalPoints ?? 0;
      const history = teams.length >= 2
        ? (teams[0].recentPoints ?? []).slice(0, 15)
            .map((points, index) => points + (teams[1].recentPoints?.[index] ?? 0))
            .filter((value) => value > 0)
        : [];
      (["OVER", "UNDER"] as const).forEach((direction) => {
        const hits = history.filter((value) => direction === "OVER" ? value >= line : value <= line).length;
        result.push({
          id: `total-manual-${game.id}-${direction}-${line}`,
          gameId: game.id,
          gameLabel: `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`,
          type: "Gesamtpunkte",
          market: "TOTAL",
          name: "Spiel Gesamtpunkte",
          value: projected,
          line,
          direction,
          quality: history.length >= 12 ? "high" : history.length >= 7 ? "medium" : history.length >= 5 ? "low" : "unknown",
          hitRate: history.length ? hits / history.length : undefined,
          sampleSize: history.length,
          recentValues: history,
        });
      });
    });

    // Manuelle Handicap-Linien werden nur erzeugt, wenn der Nutzer eine Linie eingibt.
    relevantGames.forEach((game) => {
      const forecast = forecasts.find((item) => item.gameId === game.id);
      if (!forecast) return;
      [game.homeTeam, game.awayTeam].forEach((team) => {
        const draftKey = `${game.id}-${team.abbreviation}`;
        const rawLine = handicapDrafts[draftKey] ?? "";
        if (!rawLine.trim()) return;
        const line = Number(rawLine.replace(",", "."));
        if (!Number.isFinite(line)) return;
        const teamProjection = (forecast.teamPointsProjections ?? []).find(
          (item) => item.teamAbbreviation.toUpperCase() === team.abbreviation.toUpperCase()
        );
        const opponentProjection = (forecast.teamPointsProjections ?? []).find(
          (item) => item.teamAbbreviation.toUpperCase() !== team.abbreviation.toUpperCase()
        );
        const expectedMargin = teamProjection && opponentProjection
          ? teamProjection.projectedPoints - opponentProjection.projectedPoints
          : 0;
        result.push({
          id: `handicap-${game.id}-${team.abbreviation}-${line}`,
          gameId: game.id,
          gameLabel: `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`,
          teamAbbreviation: team.abbreviation,
          type: "Team",
          market: "HANDICAP",
          name: team.abbreviation,
          value: expectedMargin,
          line,
          direction: "HANDICAP",
          quality: "unknown",
        });
      });
    });

    manualPicks.forEach((manual) => {
      const game = allGamesMap.get(manual.gameId);
      const forecast = forecasts.find((item) => item.gameId === manual.gameId);
      const player = forecast?.playerProjections.find(
        (item) => String(item.id) === String(manual.playerId)
      );
      if (!game || !player) return;

      const gameLabel = `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`;
      let manualPick: Pick;

      const playerHistory = (player.recentGames ?? []).filter((gameStat) =>
        !manual.venue || manual.venue === "all" || gameStat.homeAway === manual.venue
      );

      if (manual.market === "DD" || manual.market === "TD") {
        const milestonePlayer = { ...player, recentGames: playerHistory };
        const milestone = calculateMilestonePick(milestonePlayer, manual.gameId, gameLabel, manual.market);
        manualPick = {
          ...milestone,
          id: manual.id,
          name: manual.playerName || player.playerName,
          direction: manual.direction,
          line: manual.line,
          market: manual.market,
          venue: manual.venue ?? "all",
        };
      } else {
        const history = playerHistory
          .map((gameStat) => manual.market === "PTS" ? gameStat.points : manual.market === "REB" ? gameStat.rebounds : gameStat.assists)
          .filter((value) => Number.isFinite(value) && value >= 0)
          .slice(0, 15);
        // Die Quote muss exakt zur manuell gewählten Linie und Richtung passen.
        // Nicht die automatisch optimierte Linie aus calculateHistoricalPick verwenden.
        const manualHits = history.filter((actual) =>
          manual.direction === "UNDER" ? actual <= manual.line : actual >= manual.line
        ).length;
        const manualHitRate = history.length > 0 ? manualHits / history.length : undefined;
        manualPick = {
          id: manual.id,
          gameId: manual.gameId,
          gameLabel,
          playerId: String(player.id),
          type: "Spieler",
          market: manual.market,
          name: manual.playerName || player.playerName,
          value: manual.market === "PTS" ? player.pointsLine : manual.market === "REB" ? player.reboundsLast15Average : player.assistsLast15Average,
          line: manual.line,
          direction: manual.direction,
          quality: player.dataQuality ?? "unknown",
          uncertainty: player.uncertaintyRange,
          trend: player.trend,
          playerImage: getPlayerImage(player),
          hitRate: manualHitRate,
          sampleSize: history.length,
          recentValues: history,
          venue: manual.venue ?? "all",
        };
      }

      result.push(manualPick);
    });

    manualTeamPicks.forEach((manual) => {
      const game = allGamesMap.get(manual.gameId);
      if (!game) return;

      result.push({
        id: manual.id,
        gameId: manual.gameId,
        gameLabel: `${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`,
        teamAbbreviation: manual.teamAbbreviation,
        type: "Team",
        market: "TEAM",
        name: manual.teamAbbreviation,
        value: manual.line,
        line: manual.line,
        direction: manual.direction,
        quality: manual.recentValues.length >= 12 ? "high" : manual.recentValues.length >= 7 ? "medium" : manual.recentValues.length >= 5 ? "low" : "unknown",
        sampleSize: manual.recentValues.length,
        recentValues: manual.recentValues.slice(0, 15),
        venue: manual.venue ?? "all",
        hitRate: (() => {
          const values = manual.recentValues.slice(0, 15);
          return values.length ? values.filter((value) => manual.direction === "UNDER" ? value <= manual.line : value >= manual.line).length / values.length : undefined;
        })(),
      });
    });

    // Gespeicherte Pick-Snapshots mit den aktuellen Kandidaten zusammenführen.
    // Wichtig: Ältere/fehlerhafte Snapshots können value=0 oder fehlende
    // Statistikfelder enthalten. In diesem Fall die neu berechneten Werte
    // verwenden, statt eine gültige Prognose mit 0 zu überschreiben.
    const mergedPicks = new Map(result.map((pick) => [pick.id, pick]));
    restoredPicks.forEach((savedPick) => {
      const calculatedPick = mergedPicks.get(savedPick.id);
      if (!calculatedPick) {
        mergedPicks.set(savedPick.id, enrichImportedPlayerPick(savedPick, forecasts, allGamesMap));
        return;
      }

      mergedPicks.set(savedPick.id, {
        ...calculatedPick,
        ...savedPick,
        value: Number.isFinite(savedPick.value) && savedPick.value > 0
          ? savedPick.value
          : calculatedPick.value,
        quality: savedPick.quality && savedPick.quality !== "unknown"
          ? savedPick.quality
          : calculatedPick.quality,
        uncertainty: savedPick.uncertainty ?? calculatedPick.uncertainty,
        hitRate: calculatedPick.hitRate ?? savedPick.hitRate,
        sampleSize: (calculatedPick.sampleSize ?? 0) > 0
          ? calculatedPick.sampleSize
          : savedPick.sampleSize,
        trend: savedPick.trend ?? calculatedPick.trend,
        playerImage: savedPick.playerImage || calculatedPick.playerImage,
        recentValues: calculatedPick.recentValues?.length
          ? calculatedPick.recentValues
          : savedPick.recentValues,
        venue: calculatedPick.venue ?? savedPick.venue,
      });
    });

    return Array.from(mergedPicks.values());
  }, [games, relevantGames, forecasts, manualPicks, manualTeamPicks, restoredPicks, handicapDrafts, totalDrafts]);

  const filtered = useMemo(() => {
    return candidates.filter((pick) => {
      if (pick.direction === "KEIN TIPP") return false;
      const matchesGame =
        gameFilter === "Alle" || pick.gameId === gameFilter;

      const matchesType =
        activeTab === "all" ||
        (activeTab === "player" && pick.type === "Spieler") ||
        (activeTab === "team" && pick.type === "Team") ||
        (activeTab === "total" && pick.type === "Gesamtpunkte");

      return matchesGame && matchesType;
    });
  }, [candidates, gameFilter, activeTab]);

  // Im Kombi-Builder werden Quoten ausschließlich manuell vom Nutzer gepflegt.
  // Automatische Anbieter-/Modellquoten werden weder vorausgefüllt noch übernommen.
  const chosen = candidates
    .filter((pick) => selected.includes(pick.id) && pick.direction !== "KEIN TIPP")
    .map((pick) => ({ ...pick, odds: manualOdds[pick.id] ?? pick.odds }));

  function togglePick(id: string) {
    updateSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  }

  function createAutomatic(size: number) {
    const eligible = candidates
      .filter((pick) => pick.direction !== "KEIN TIPP")
      .sort((a, b) => {
        // Bereinigte Quote: 14/15 schlägt 9/9, weil mehr Spiele dahinterstehen
        const hitDifference =
          (adjustHitRate(b.hitRate, b.sampleSize) ?? 0) - (adjustHitRate(a.hitRate, a.sampleSize) ?? 0);

        if (hitDifference !== 0) return hitDifference;

        const qualityDifference =
          qualityScore(b) - qualityScore(a);

        if (qualityDifference !== 0) return qualityDifference;

        return (
          (a.uncertainty ?? 999) -
          (b.uncertainty ?? 999)
        );
      });

    if (eligible.length === 0) {
      updateSelected([]);
      return;
    }

    const alternatives = eligible.filter(
      (pick) => !selected.includes(pick.id)
    );

    const pool =
      alternatives.length >= size
        ? alternatives
        : [
            ...alternatives,
            ...eligible.filter((pick) =>
              selected.includes(pick.id)
            ),
          ];

    const offset =
      pool.length > size
        ? (suggestionRound * size) % pool.length
        : 0;

    const rotated = [
      ...pool.slice(offset),
      ...pool.slice(0, offset),
    ];

    const next = rotated.slice(0, size);

    const uniqueNext = Array.from(
      new Map(next.map((pick) => [pick.id, pick])).values()
    );

    updateSelected(uniqueNext.map((pick) => pick.id));
    setLastComboSize(size);
    setSuggestionRound((round) => round + 1);
  }

  function remixCombination() {
    const size = Math.max(
      1,
      Math.min(
        selected.length || lastComboSize,
        candidates.length
      )
    );

    createAutomatic(size);
  }

  const gameCount = new Set(
    chosen.map((pick) => pick.gameId)
  ).size;

  function renderDirection(pick: Pick) {
    return (
      <span
        style={{
          display: "inline-block",
          color: directionColor(pick.direction),
          fontWeight: 900,
          fontSize: 12,
          letterSpacing: 0.5,
        }}
      >
        {pick.direction}
      </span>
    );
  }

  function renderPickDetails(pick: Pick) {
    return (
      <>
        <div style={{ marginTop: 5 }}>
          {renderDirection(pick)}
          <span
            style={{
              color: "#d9a66b",
              fontSize: 12,
              marginLeft: 8,
            }}
          >
            {pick.market === "DD"
              ? "Double-Double"
              : pick.market === "TD"
                ? "Triple-Double"
                : pick.market === "WINNER"
                  ? (pick.bookmaker ? (pick.marketLabel ?? "Moneyline") : `Siegwahrscheinlichkeit: ${pick.value.toFixed(1)}%`)
                  : pick.market === "HANDICAP"
                    ? `Handicap ${pick.line > 0 ? "+" : ""}${pick.line.toFixed(1)}`
                    : `Linie: ${pick.line.toFixed(1)} ${pick.marketLabel ?? (pick.market === "REB" ? "Rebounds" : pick.market === "AST" ? "Assists" : pick.market === "3PM" ? "Dreier" : pick.market === "TOTAL" ? "Gesamtpunkte" : pick.market === "TEAM" ? "Team-Punkte" : "Punkte")}` }
          </span>
        </div>

        <small style={{ color: "#a8b7ae" }}>
          {pick.bookmaker
            ? "Originalquote vom Buchmacher · keine Modellprognose hinterlegt"
            : pick.market === "WINNER"
              ? `Modellprognose: ${pick.value.toFixed(1)}% Siegchance`
              : pick.market === "HANDICAP"
                ? `Erwartete Punktedifferenz: ${pick.value.toFixed(1)}`
                : `Modellprognose: ${pick.value.toFixed(1)} ${pick.market === "REB" ? "Rebounds" : pick.market === "AST" ? "Assists" : "Punkte"}`}
        </small>
        {pick.bookmaker && pick.odds !== undefined && (
          <div style={{ color: "#75d99c", fontSize: 11, marginTop: 4 }}>
            {pick.bookmaker} · Quote {pick.odds.toFixed(2)}
          </div>
        )}

        {pick.hitRate !== undefined ? (
          <div style={{ color: "#4fca83", fontSize: 11, marginTop: 4 }}>
            Historisch getroffen: {(pick.hitRate * 100).toFixed(0)}%
            {" · "}
            {pick.sampleSize} Spiele
            {" · bereinigt "}
            {Math.round((adjustHitRate(pick.hitRate, pick.sampleSize) ?? pick.hitRate) * 100)}%
          </div>
        ) : (
          <div style={{ ...styles.muted, fontSize: 11, marginTop: 4 }}>
            {pick.sampleSize !== undefined && pick.sampleSize < 5
              ? `Nur ${pick.sampleSize} historische Spiele – mindestens 5 erforderlich`
              : "Keine ausreichende historische Grundlage"}
          </div>
        )}

        <div style={{ ...styles.muted, fontSize: 11 }}>
          {qualityLabel(pick.quality)}
          {pick.uncertainty !== undefined
            ? ` · Unsicherheit ±${pick.uncertainty.toFixed(1)} Pkt.`
            : ""}
        </div>
      </>
    );
  }

  if (isAnalysisOpen) {
    return (
      <section style={styles.page}>
        <div style={styles.intro}>
          <div>
            <span style={styles.eyebrow}>COURTVISION NBA · DETAILANALYSE</span>
            <h2 style={styles.title}>Kombi-Auswertung</h2>
            <p style={styles.muted}>
              Einzelprüfung deiner ausgewählten Tipps mit Prognose, Linie,
              historischer Trefferquote und Datenqualität.
            </p>
          </div>
          <button
            type="button"
            style={styles.button}
            onClick={() => { setIsAnalysisOpen(false); setAnalysisDetailId(null); }}
          >
            Zurück zur Kombi
          </button>
        </div>

        <section style={{ ...styles.panel, borderColor: "#3b574b" }}>
          <div style={styles.row}>
            <div>
              <span style={styles.eyebrow}>DEINE KOMBINATION</span>
              <h3 style={{ margin: "7px 0", fontSize: 21 }}>
                {chosen.length} ausgewählte Tipps
              </h3>
            </div>
            <strong style={{ color: "#f2a34b" }}>
              {new Set(chosen.map((pick) => pick.gameId)).size} Spiele
            </strong>
          </div>
          {chosen.length === 0 ? (
            <p style={styles.muted}>Es sind aktuell keine Tipps ausgewählt.</p>
          ) : !analysisDetailId || !chosen.some((pick) => pick.id === analysisDetailId) ? (
            <AnalysisBoard picks={chosen} onOpenPick={setAnalysisDetailId} />
          ) : (
            <div style={{ display: "grid", gap: 12, marginTop: 15 }}>
              <button type="button" style={{ ...styles.button, justifySelf: "start" }} onClick={() => setAnalysisDetailId(null)}>
                ← Zurück zur Übersicht
              </button>
              {chosen.filter((pick) => pick.id === analysisDetailId).map((pick) => { const index = chosen.indexOf(pick); return (
                <article
                  key={pick.id}
                  style={{
                    ...styles.panel,
                    padding: 15,
                    background: "linear-gradient(145deg, #1b2924, #121d22)",
                    borderColor: "#344a42",
                  }}
                >
                  <div style={styles.row}>
                    <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                      {pick.type === "Spieler" && pick.playerImage ? (
                        <img
                          src={pick.playerImage}
                          alt={pick.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
                          style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover", objectPosition: "top center", background: "#263832", border: "1px solid #496057", flexShrink: 0 }}
                        />
                      ) : pick.type !== "Spieler" ? (
                        <img src={getTeamLogo(pick.name)} alt={`${pick.name} Logo`} loading="lazy" style={{ width: 48, height: 48, objectFit: "contain", flexShrink: 0 }} />
                      ) : (
                        <div aria-hidden="true" style={{ width: 54, height: 54, borderRadius: "50%", display: "grid", placeItems: "center", background: "#263832", color: "#9baaa5", fontWeight: 800, flexShrink: 0 }}>{pick.name.slice(0, 1).toUpperCase()}</div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: "#91a99d", fontSize: 10, fontWeight: 800, letterSpacing: 1 }}>
                          TIPP {index + 1} · {pick.type.toUpperCase()}
                        </div>
                        {playerName(pick, 16)}
                        <div style={styles.muted}>
                          {pick.market ?? "MARKT"} · {pick.gameLabel}
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      {renderDirection(pick)}
                      <div style={{ color: "#d9a66b", fontSize: 12, marginTop: 5 }}>
                        {pick.market === "DD"
                          ? "Double-Double"
                          : pick.market === "TD"
                            ? "Triple-Double"
                            : `Linie ${pick.line.toFixed(1)}`}
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const key = playerMarketKey(pick);
                    const twins = key ? chosen.filter((other) => playerMarketKey(other) === key) : [];
                    if (twins.length < 2) return null;
                    return (
                      <p style={{ margin: "12px 0 0", padding: "8px 10px", borderRadius: 8, background: "#2a2112", border: "1px solid #6b5426", color: "#f0c674", fontSize: 12 }}>
                        Achtung: {pick.name} steht {twins.length}× mit {pick.market} im Schein (Linien {twins.map((other) => other.line.toFixed(1)).join(" und ")}). Diese Tipps hängen direkt voneinander ab, behalte am besten nur einen.
                      </p>
                    );
                  })()}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))",
                      gap: 9,
                      marginTop: 15,
                    }}
                  >
                    <div style={{ background: "#101b18", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Modellprognose</div>
                      <strong style={{ fontSize: 19 }}>{pick.value.toFixed(1)}</strong>
                    </div>
                    <div style={{ background: "#101b18", borderRadius: 9, padding: 11 }}>
                      {pick.hitRate === undefined && typeof pick.probability === "number" ? (
                        <>
                          <div style={styles.muted}>Modellwahrscheinlichkeit</div>
                          <strong style={{ fontSize: 19, color: "#56b9f2" }}>{pick.probability.toFixed(0)}%</strong>
                        </>
                      ) : (
                        <>
                          <div style={styles.muted}>Historische Trefferquote</div>
                          <strong style={{ fontSize: 19, color: pick.hitRate !== undefined ? "#4fca83" : "#e7a34e" }}>
                            {pick.hitRate !== undefined
                              ? `${(pick.hitRate * 100).toFixed(0)}%`
                              : "Keine Angabe"}
                          </strong>
                        </>
                      )}
                    </div>
                    <div style={{ background: "#101b18", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Stichprobe</div>
                      <strong style={{ fontSize: 19 }}>
                        {pick.sampleSize ?? 0} Spiele
                      </strong>
                    </div>
                    <div style={{ background: "#101b18", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Quote</div>
                      <strong style={{ fontSize: 19, color: typeof pick.odds === "number" && Number.isFinite(pick.odds) ? "#4fca83" : "#9baaa5" }}>
                        {typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1
                          ? pick.odds.toFixed(2).replace(".", ",")
                          : "Nicht verfügbar"}
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
                    {([5, 10, 15] as const).map((windowSize) => {
                      const stats = getWindowHitStats(pick, windowSize);
                      return (
                        <div key={windowSize} style={{ background: "#101b18", border: "1px solid #263a32", borderRadius: 9, padding: 10, minWidth: 0 }}>
                          <div style={{ ...styles.muted, fontSize: 11 }}>Letzte {windowSize}</div>
                          <strong style={{ display: "block", fontSize: 17, color: stats.rate === undefined ? "#e7a34e" : stats.rate >= .65 ? "#4fca83" : "#e7a34e", marginTop: 3 }}>
                            {stats.rate === undefined ? "Keine Daten" : `${stats.hits}/${stats.sample} · ${Math.round(stats.rate * 100)}%`}
                          </strong>
                          {stats.sample < windowSize && <span style={{ color: "#91a49a", fontSize: 9 }}>nur {stats.sample} Spiele</span>}
                        </div>
                      );
                    })}
                  </div>

                  <PickHistoryChart pick={pick} />

                  <div style={{ ...styles.divider, margin: "13px 0 10px" }} />
                  <div style={styles.row}>
                    <span style={styles.muted}>Datenqualität</span>
                    <strong style={{ fontSize: 12, color: pick.quality === "high" ? "#4fca83" : pick.quality === "medium" ? "#56b9f2" : "#e7a34e" }}>
                      {qualityLabel(pick.quality)}
                    </strong>
                  </div>
                  <div style={{ ...styles.row, marginTop: 7 }}>
                    <span style={styles.muted}>Modellunsicherheit</span>
                    <strong style={{ fontSize: 12 }}>
                      {pick.uncertainty !== undefined
                        ? `±${pick.uncertainty.toFixed(1)}`
                        : "Nicht angegeben"}
                    </strong>
                  </div>
                  {pick.sampleSize !== undefined && pick.sampleSize < 5 && (
                    <p style={{ ...styles.muted, color: "#e7a34e", marginBottom: 0 }}>
                      Achtung: Weniger als fünf historische Spiele. Die Datenbasis ist zu klein für eine belastbare historische Quote.
                    </p>
                  )}
                </article>
              ); })}
            </div>
          )}
          <p style={{ ...styles.muted, marginBottom: 0, marginTop: 15 }}>
            Die historische Trefferquote beschreibt nur die ausgewerteten vergangenen Spiele und ist keine Garantie für das nächste Spiel.
          </p>
        </section>
      </section>
    );
  }

  return (
    <section style={styles.page}>
      <div style={styles.intro}>
        <div>
          <span style={styles.eyebrow}>COURTVISION NBA</span>
          <h2 style={styles.title}>CourtVision Picks</h2>
          <p style={styles.muted}>
            Sieger, Team-Handicap, Spieler-, Team- und Gesamtpunkte sowie Double-/Triple-Double-Auswahlen.
          </p>
        </div>

        <div
          style={{
            ...styles.button,
            display: "flex",
            alignItems: "center",
            gap: 7,
          }}
        >
          <SlidersHorizontal size={15} />
          {candidates.filter((pick) => pick.direction !== "KEIN TIPP").length} verfügbare Auswahlen
        </div>
      </div>

      <section
        style={{
          ...styles.panel,
          padding: 20,
          borderColor: "#3b574b",
        }}
      >
        <div style={styles.row}>
          <div>
            <span style={styles.eyebrow}>DEINE KOMBINATION</span>
            <h2 style={{ fontSize: 23, margin: "7px 0" }}>
              Kombi-Builder
            </h2>
          </div>

          <span
            style={{
              color: "#f2a34b",
              fontWeight: 800,
              fontSize: 15,
            }}
          >
            {chosen.length} Tipps
          </span>
        </div>

        <p style={styles.muted}>
          Deine ausgewählten Tipps erscheinen direkt hier.
          Du kannst sie jederzeit ändern oder neu mischen.
        </p>

        <div style={styles.divider} />

        {chosen.length > 0 ? (
          <>
            {chosen.map((pick) => (
              <div
                key={pick.id}
                style={{
                  ...styles.row,
                  padding: "12px 0",
                  borderBottom: "1px solid #30413b",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  {playerName(pick, 14)}

                  <div style={styles.muted}>
                    {pick.type}{pick.marketLabel ? ` · ${pick.marketLabel}` : pick.market ? ` · ${pick.market}` : ""} · {pick.gameLabel}
                  </div>

                  {renderPickDetails(pick)}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
                  <label style={{ display: "grid", gap: 3, color: "#9baaa5", fontSize: 10 }}>
                    Quote
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Quote eingeben"
                      value={Object.prototype.hasOwnProperty.call(oddsInput, pick.id)
                        ? oddsInput[pick.id]
                        : manualOdds[pick.id] !== undefined
                          ? String(manualOdds[pick.id]).replace(".", ",")
                          : pick.odds !== undefined
                            ? String(pick.odds).replace(".", ",")
                            : ""}
                      onChange={(event) => {
                        // Den Texteingabewert separat halten, damit Zwischenstände
                        // wie "1," beim Tippen nicht zu "1" normalisiert werden.
                        const entered = event.target.value.replace(/[^0-9,.]/g, "").replace(/([,.].*)[,.]/g, "$1");
                        setOddsInput((current) => ({ ...current, [pick.id]: entered }));
                        if (entered.trim() === "") {
                          onManualOddsChange?.(pick.id, undefined);
                          return;
                        }
                        const normalized = entered.replace(",", ".");
                        // Ein Komma am Ende ist ein gültiger Eingabe-Zwischenstand.
                        const value = Number(normalized.endsWith(".") ? normalized.slice(0, -1) : normalized);
                        onManualOddsChange?.(pick.id, Number.isFinite(value) && value >= 1 ? value : undefined);
                      }}
                      aria-label={`Quote für ${pick.name}`}
                      style={{ width: 112, boxSizing: "border-box", border: "1px solid #344a42", borderRadius: 9, padding: "10px 7px", background: "#101b18", color: "#edf3f0", fontSize: 13 }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => togglePick(pick.id)}
                    aria-label="Auswahl entfernen"
                    style={{ ...styles.button, padding: 8, alignSelf: "end" }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}

            <div
              style={{
                ...styles.row,
                marginTop: 15,
                fontSize: 12,
              }}
            >
              <span style={styles.muted}>Verschiedene Spiele</span>
              <strong>{gameCount}</strong>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 9,
                marginTop: 15,
              }}
            >
              <button
                type="button"
                style={{
                  ...styles.button,
                  borderColor: "#56b9f2",
                  color: "#75c9f7",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 7,
                }}
                onClick={remixCombination}
              >
                <Shuffle size={15} />
                Neu mischen
              </button>

              <button
                type="button"
                style={{
                  ...styles.button,
                  borderColor: "#b75c4c",
                  color: "#ff9c8d",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 7,
                }}
                onClick={() => updateSelected([])}
              >
                <Trash2 size={14} />
                Alle entfernen
              </button>
            </div>
            <button
              type="button"
              disabled={chosen.length === 0}
              style={{
                ...styles.button,
                width: "100%",
                marginTop: 9,
                padding: "12px 14px",
                borderColor: "#e58a35",
                background: "linear-gradient(90deg, rgba(229,138,53,.22), rgba(229,138,53,.10))",
                color: "#ffb66c",
                opacity: chosen.length === 0 ? 0.45 : 1,
                cursor: chosen.length === 0 ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
              onClick={() => setIsAnalysisOpen(true)}
            >
              <SlidersHorizontal size={16} />
              Analysieren
            </button>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(90px, 1fr) 2fr", gap: 9, marginTop: 9 }}>
              <label style={{ display: "grid", gap: 4, color: "#9baaa5", fontSize: 11 }}>Einsatz (€)
                <input value={stake} onChange={(event) => setStake(event.target.value)} inputMode="decimal" aria-label="Einsatz in Euro" style={{ minWidth: 0, width: "100%", boxSizing: "border-box", border: "1px solid #344a42", borderRadius: 9, padding: "10px", background: "#101b18", color: "#edf3f0" }} />
              </label>
              <button type="button" disabled={!chosen.length || !Number.isFinite(Number(stake.replace(",", "."))) || Number(stake.replace(",", ".")) <= 0} onClick={() => onSaveSlip?.(chosen.map((pick) => ({ ...pick, odds: manualOdds[pick.id] })), Number(stake.replace(",", ".")))} style={{ ...styles.button, alignSelf: "end", borderColor: "#4fca83", color: "#75d99c", padding: "12px 14px" }}>
                <Check size={15} /> Schein speichern
              </button>
            </div>
          </>
        ) : (
          <div
            style={{
              padding: 30,
              textAlign: "center",
              border: "1px dashed #42534c",
              borderRadius: 12,
              color: "#9baaa5",
            }}
          >
            <Plus size={30} />
            <p style={{ fontSize: 14, marginBottom: 5 }}>
              Noch keine Tipps ausgewählt.
            </p>
            <p style={styles.muted}>
              Wähle unten einzelne Tipps oder erstelle einen
              automatischen Vorschlag.
            </p>
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <h3 style={{ margin: "0 0 15px", fontSize: 19 }}>
          Automatische Kombi-Vorschläge
        </h3>

        <div style={styles.grid}>
          {[
            {
              title: "Sichere Kombi",
              subtitle: "Höchste historische Trefferquote",
              size: 2,
              icon: ShieldCheck,
              color: "#4fca83",
            },
            {
              title: "Value-Kombi",
              subtitle: "Ausgewogene Modellauswahl",
              size: 4,
              icon: Gem,
              color: "#56b9f2",
            },
            {
              title: "Risiko-Kombi",
              subtitle: "Mehr Auswahlen, mehr Unsicherheit",
              size: 6,
              icon: Flame,
              color: "#f2a34b",
            },
          ].map((combo) => {
            const Icon = combo.icon;

            return (
              <div
                key={combo.title}
                style={{
                  ...styles.panel,
                  borderColor: combo.color,
                }}
              >
                <div style={styles.row}>
                  <Icon size={23} color={combo.color} />
                  <span
                    style={{
                      color: combo.color,
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {combo.size} AUSWAHLEN
                  </span>
                </div>

                <h3 style={{ fontSize: 18, margin: "14px 0 5px" }}>
                  {combo.title}
                </h3>

                <p style={styles.muted}>{combo.subtitle}</p>

                <button
                  type="button"
                  style={{
                    ...styles.button,
                    width: "100%",
                    marginTop: 10,
                    borderColor: combo.color,
                  }}
                  onClick={() => createAutomatic(combo.size)}
                >
                  Vorschlag erstellen
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <div
        style={{
          ...styles.panel,
          display: "flex",
          alignItems: "flex-start",
          gap: 10,
        }}
      >
        <Info size={18} color="#e7a34e" />
        <p style={{ ...styles.muted, margin: 0 }}>
          Spieler-Punkte, Rebounds und Assists werden anhand der Modellprognose und der letzten bis zu 15 Spiele bewertet. Verfügbare Bet365-Linien und -Quoten werden zusätzlich berücksichtigt. Team- und Gesamtpunkte sowie Double-/Triple-Doubles bleiben separate Modell-Auswahlen.
          Die historischen Ergebnisse umfassen bis zu 15 Spiele.
          Mindestens fünf Spiele sind erforderlich. Die historische
          Trefferquote ist keine garantierte zukünftige
          Wahrscheinlichkeit. Ohne ausreichende Datengrundlage
          wird KEIN TIPP angezeigt.
        </p>
      </div>

      <section style={styles.panel}>
        <div style={styles.row}>
          <div>
            <span style={styles.eyebrow}>MANUELLE LINIEN</span>
            <h3 style={{ margin: "6px 0" }}>Gesamtpunkte</h3>
            <p style={styles.muted}>Trag die Linie von Betano ein (z. B. 228,5) und wähl Über oder Unter.</p>
          </div>
        </div>
        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          {relevantGames.map((game) => {
            const raw = totalDrafts[game.id] ?? "";
            const line = Number(raw.replace(",", "."));
            const valid = raw.trim() !== "" && Number.isFinite(line) && line > 0;
            const forecast = forecasts.find((item) => item.gameId === game.id);
            const teams = forecast?.teamPointsProjections ?? [];
            const projected = teams.length >= 2 ? teams[0].projectedPoints + teams[1].projectedPoints : forecast?.projectedTotalPoints;
            return (
              <div key={`total-entry-${game.id}`} style={{ border: "1px solid #30413b", borderRadius: 10, padding: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ fontSize: 13 }}>{game.awayTeam.abbreviation} vs. {game.homeTeam.abbreviation}</strong>
                  {projected !== undefined && Number.isFinite(projected) && (
                    <span style={{ fontSize: 11, color: "#aab8b1" }}>Prognose {projected.toFixed(1).replace(".", ",")}</span>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 9 }}>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="z. B. 228,5"
                    value={raw}
                    aria-label={`Gesamtpunkte-Linie ${game.awayTeam.abbreviation} vs. ${game.homeTeam.abbreviation}`}
                    onChange={(event) => {
                      const value = event.target.value.replace(/[^0-9,.]/g, "").replace(/([,.].*)[,.]/g, "$1");
                      setTotalDrafts((current) => ({ ...current, [game.id]: value }));
                    }}
                    style={{ width: "100%", boxSizing: "border-box", border: "1px solid #344a42", borderRadius: 8, padding: "9px 8px", background: "#101b18", color: "#edf3f0" }}
                  />
                  {(["OVER", "UNDER"] as const).map((direction) => {
                    const pickId = `total-manual-${game.id}-${direction}-${line}`;
                    const otherId = `total-manual-${game.id}-${direction === "OVER" ? "UNDER" : "OVER"}-${line}`;
                    const isSelected = valid && selected.includes(pickId);
                    const candidate = valid ? candidates.find((pick) => pick.id === pickId) : undefined;
                    const rate = candidate?.hitRate;
                    return (
                      <button
                        key={direction}
                        type="button"
                        disabled={!valid}
                        onClick={() => updateSelected((current) =>
                          current.includes(pickId)
                            ? current.filter((id) => id !== pickId)
                            : [...current.filter((id) => id !== otherId), pickId]
                        )}
                        style={{
                          ...styles.button,
                          ...(isSelected ? styles.activeButton : {}),
                          opacity: valid ? 1 : 0.45,
                          display: "grid",
                          gap: 2,
                          padding: "6px 8px",
                        }}
                      >
                        <span>{isSelected ? "✓ " : ""}{direction === "OVER" ? "Über" : "Unter"}</span>
                        {rate !== undefined && (
                          <span style={{ fontSize: 10, fontWeight: 600, color: rate >= 0.6 ? "#4fca83" : rate >= 0.45 ? "#f2a34b" : "#d65d5d" }}>
                            {Math.round(rate * 100)} % in {candidate?.sampleSize}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section style={styles.panel}>
        <div style={styles.row}>
          <div>
            <span style={styles.eyebrow}>MANUELLE LINIEN</span>
            <h3 style={{ margin: "6px 0" }}>Team-Handicap</h3>
            <p style={styles.muted}>Trage dein Handicap selbst ein. Leere Felder werden nicht als Tipp übernommen.</p>
          </div>
        </div>
        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          {relevantGames.map((game) => (
            <div key={`handicap-entry-${game.id}`} style={{ border: "1px solid #30413b", borderRadius: 10, padding: 10 }}>
              <strong style={{ fontSize: 13 }}>{game.awayTeam.abbreviation} vs. {game.homeTeam.abbreviation}</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9, marginTop: 9 }}>
                {[game.homeTeam, game.awayTeam].map((team) => {
                  const draftKey = `${game.id}-${team.abbreviation}`;
                  const raw = handicapDrafts[draftKey] ?? "";
                  const pickId = `handicap-${game.id}-${team.abbreviation}-${Number(raw.replace(",", "."))}`;
                  const isSelected = selected.includes(pickId);
                  return (
                    <div key={draftKey} style={{ display: "grid", gap: 6 }}>
                      <label style={{ color: "#aab8b1", fontSize: 11 }}>{team.abbreviation} Handicap</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="z. B. -4,5"
                        value={raw}
                        onChange={(event) => {
                          const value = event.target.value.replace(/[^0-9,.-]/g, "").replace(/(?!^)-/g, "").replace(/([,.].*)[,.]/g, "$1");
                          setHandicapDrafts((current) => ({ ...current, [draftKey]: value }));
                        }}
                        style={{ width: "100%", boxSizing: "border-box", border: "1px solid #344a42", borderRadius: 8, padding: "9px 8px", background: "#101b18", color: "#edf3f0" }}
                      />
                      <button
                        type="button"
                        disabled={!raw.trim() || !Number.isFinite(Number(raw.replace(",", ".")))}
                        onClick={() => togglePick(pickId)}
                        style={{ ...styles.button, opacity: !raw.trim() ? 0.45 : 1 }}
                      >
                        {isSelected ? "Ausgewählt" : "Handicap hinzufügen"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section style={styles.panel}>
        <div style={styles.row}>
          <div>
            <span style={styles.eyebrow}>AUSWAHL</span>
            <h3 style={{ margin: "6px 0" }}>
              Spiele und Prognosen
            </h3>
          </div>

          <span style={styles.muted}>
            {filtered.length} Tipps
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 7,
            margin: "15px 0",
          }}
        >
          {[
            ["all", "Alle"],
            ["player", "Spielerpunkte"],
            ["team", "Teampunkte"],
            ["total", "Gesamtpunkte"],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              style={{
                ...styles.button,
                ...(activeTab === value ? styles.activeButton : {}),
              }}
              onClick={() =>
                setActiveTab(value as typeof activeTab)
              }
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={gameFilter}
          onChange={(event) => setGameFilter(event.target.value)}
          style={{
            width: "100%",
            padding: 11,
            borderRadius: 9,
            border: "1px solid #344a42",
            background: "#101b18",
            color: "#edf3f0",
            marginBottom: 12,
          }}
        >
          <option value="Alle">Alle Spiele</option>
          {relevantGames.map((game) => (
            <option key={game.id} value={game.id}>
              {game.awayTeam.abbreviation} vs. {game.homeTeam.abbreviation}
            </option>
          ))}
        </select>

        <div style={{ display: "grid", gap: 8 }}>
          {filtered.map((pick) => {
            const isSelected = selected.includes(pick.id);

            return (
              <div
                key={pick.id}
                style={{
                  ...styles.row,
                  padding: 11,
                  borderRadius: 10,
                  border: `1px solid ${isSelected ? "#e58a35" : "#30413b"}`,
                  background: isSelected
                    ? "rgba(229,138,53,.09)"
                    : "#111d19",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  {playerName(pick, 13)}

                  <div style={styles.muted}>
                    {pick.type}{pick.market ? ` · ${pick.market}` : ""} · {pick.gameLabel}
                  </div>

                  {renderPickDetails(pick)}
                </div>

                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <button
                    type="button"
                    aria-label={
                      isSelected
                        ? "Auswahl entfernen"
                        : "Auswahl hinzufügen"
                    }
                    onClick={() => togglePick(pick.id)}
                    style={{
                      ...styles.button,
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "7px 9px",
                    }}
                  >
                    {isSelected ? (
                      <Check size={14} />
                    ) : (
                      <Plus size={14} />
                    )}
                    {isSelected ? "Gewählt" : "Hinzufügen"}
                  </button>
                </div>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <p style={styles.muted}>
              Für heute und morgen liegen keine Prognosen vor.
            </p>
          )}
        </div>
      </section>
    </section>
  );
}
