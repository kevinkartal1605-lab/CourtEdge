
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import AnalysisBoard from "./AnalysisBoard";
import { FactorList } from "./ProjectionFactors";
import {
  Check,
  Plus,
  Trash2,
  SlidersHorizontal,
  Info,
} from "lucide-react";

import type {
  NbaGame,
  GameForecast,
  PlayerProjection,
  TeamSeasonStat,
} from "../../lib/nba/types";
import {
  type Pick,
  getPlayerImage,
  isTodayOrTomorrow,
  calculateMilestonePick,
  buildAutoCandidates,
  projectedValue,
  pickHit,
  sportName,
} from "../../lib/nba/picks";

export type { Pick };


type ManualPick = {
  id: string;
  gameId: string;
  playerId: string;
  playerName: string;
  market: "PTS" | "REB" | "AST" | "3PM" | "DD" | "TD";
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
  /** Einsatz von außen setzen (z. B. aus einem Schein-Screenshot) */
  externalStake?: { value: number; key: number } | null;
  /** Meldet die aktuell gewählten Tipps (vollständige Kopien), damit sie gespeichert werden können */
  onChosenChange?: (picks: Pick[]) => void;
  /** Öffnet das Spielerprofil im Player Center */
  onOpenPlayer?: (player: { id?: string; name: string }) => void;
  /** Tipp-Analyse öffnen (nur Spieler-Tipps, für die es Daten gibt) */
  onAnalyse?: (pick: Pick) => void;
  canAnalyse?: (pick: Pick) => boolean;
  onOpenTeam?: (abbreviation: string) => void;
  /** Andere Sportarten: fertige Tipps aus dem Sport-Schein statt NBA-Kandidaten */
  sportPicks?: Pick[];
  onRemovePick?: (id: string) => void;
  onClearPicks?: () => void;
  introText?: string;
};


export const KOMBI_INPUTS_KEY = "courtvision-kombi-inputs-v1";
export const KOMBI_MAX_AGE_MS = 48 * 60 * 60 * 1000;

const styles = {
  page: { display: "grid", gap: 22, color: "#f3f0ed" },
  intro: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap" as const,
    gap: 12,
  },
  eyebrow: {
    color: "#b3aca2",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 1.5,
  },
  title: { fontSize: 27, fontWeight: 850, margin: "7px 0" },
  muted: { color: "#a9a49c", fontSize: 13, lineHeight: 1.6 },
  panel: {
    background: "linear-gradient(145deg, #241113, #130708)",
    border: "1px solid rgba(242,193,78,.22)",
    borderRadius: 16,
    padding: 17,
    minWidth: 0,
  },
  button: {
    border: "1px solid #494135",
    background: "#2e0d10",
    color: "#f3f0ed",
    borderRadius: 9,
    padding: "9px 12px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 12,
  },
  activeButton: {
    border: "1px solid #e23c3c",
    background: "rgba(226, 60, 60,.15)",
    color: "#e23c3c",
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
  divider: { borderTop: "1px solid #403a31", margin: "12px 0" },
};

function qualityLabel(quality: Pick["quality"]) {
  if (quality === "high") return "Hohe Datenqualität";
  if (quality === "medium") return "Mittlere Datenqualität";
  if (quality === "low") return "Niedrige Datenqualität";
  return "Datenqualität nicht bewertet";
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


function getWindowHitStats(pick: Pick, requested: 5 | 10 | 15) {
  // Handicap-Verlauf ist eine Punktedifferenz und darf negativ sein
  const values = (pick.recentValues ?? []).filter((value) => Number.isFinite(value) && (value >= 0 || pick.market === "HANDICAP")).slice(0, requested);
  if (!values.length || pick.direction === "KEIN TIPP") return { hits: 0, sample: values.length, rate: undefined as number | undefined };
  const hits = values.filter((value) => pickHit(pick, value)).length;
  return { hits, sample: values.length, rate: hits / values.length };
}

function PickHistoryChart({ pick }: { pick: Pick }) {
  const values = pick.recentValues ?? [];
  const isMilestone = pick.market === "DD" || pick.market === "TD" || !!pick.binary;
  const isWinner = pick.market === "WINNER";
  const isHandicap = pick.market === "HANDICAP";
  const chartValues = isMilestone ? values.map((value) => value ? 1 : 0) : values;
  // Handicap: Balkenhöhe = Betrag der Differenz, Farbe = Treffer; keine Linie (gilt ja für die Differenz + Linie)
  const maxValue = isHandicap ? Math.max(1, ...chartValues.map(Math.abs)) * 1.18 : Math.max(1, pick.line, ...chartValues) * 1.18;
  const linePercent = Math.min(100, Math.max(0, (pick.line / maxValue) * 100));
  const hits = chartValues.filter((value) => pickHit(pick, value)).length;
  const sample = chartValues.length;
  const marketLabel = (pick.period ? `${({ q1: "1. Viertel", q2: "2. Viertel", q3: "3. Viertel", q4: "4. Viertel", h1: "1. Halbzeit", h2: "2. Halbzeit" } as Record<string, string>)[pick.period]} · ` : "") + (pick.sport ? `${pick.statLabel ?? pick.name}${pick.binary ? " · Ja / Nein" : pick.unitLabel ? ` · ${pick.unitLabel}` : ""}` : isWinner ? "Siege / Niederlagen" : pick.market?.startsWith("MOST_") ? `Meiste ${pick.market === "MOST_PTS" ? "Punkte" : pick.market === "MOST_REB" ? "Rebounds" : "Assists"} im Spiel – ${pick.market === "MOST_PTS" ? "Punkte" : pick.market === "MOST_REB" ? "Rebounds" : "Assists"} je Spiel` : isHandicap ? `Punktedifferenz (Sieg + / Niederlage −) · Treffer, wenn Differenz ${pick.line > 0 ? "+" : ""}${pick.line.toFixed(1).replace(".", ",")} über 0 liegt` : pick.market === "PTS" ? "Punkte" : pick.market === "REB" ? "Rebounds" : pick.market === "3PM" ? "Dreier" : pick.market === "AST" ? "Assists" : pick.market === "DD" ? "Double-Doubles" : pick.market === "TD" ? "Triple-Doubles" : pick.type === "Team" ? "Team-Punkte" : "Gesamtpunkte");

  return (
    <div style={{ marginTop: 16, padding: 13, borderRadius: 12, background: "#1f080a", border: "1px solid #3f372c" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <div>
          <strong style={{ fontSize: 13 }}>Leistungsverlauf · letzte {sample} Spiele</strong>
          <div style={{ color: "#a39c92", fontSize: 11, marginTop: 3 }}>{marketLabel}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <span style={{ padding: "4px 9px", borderRadius: 999, border: "1px solid #544838", background: "#2b1416", color: "#ebc671", fontSize: 10, fontWeight: 800, letterSpacing: .4 }}>
            {pick.venue === "home" ? "HEIM" : pick.venue === "away" ? "AUSWÄRTS" : "ALLE"}
          </span>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 10, color: "#b7b2ab" }}>
          <span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: "#4fca83", marginRight: 4 }} />{isWinner ? "Sieg" : "Treffer"}</span>
          <span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: "#d65d5d", marginRight: 4 }} />{isWinner ? "Niederlage" : "Nicht getroffen"}</span>
          {!isWinner && !isHandicap && <span><i style={{ display: "inline-block", width: 12, borderTop: "2px dashed #e23c3c", marginRight: 4, verticalAlign: "middle" }} />Linie {isMilestone ? "1" : pick.line.toFixed(1)}</span>}
          </div>
        </div>
      </div>
      {sample > 0 ? (
        <>
          <div style={{ height: 156, position: "relative", display: "flex", alignItems: "stretch", gap: 5, padding: "8px 3px 22px", borderBottom: "1px solid #453e35", overflow: "hidden" }}>
            {!isWinner && !isHandicap && <div style={{ position: "absolute", left: 0, right: 0, bottom: `calc(22px + ${linePercent * 1.1}px)`, borderTop: "2px dashed #e23c3c", zIndex: 2, pointerEvents: "none" }} />}
            {chartValues.map((value, index) => {
              const hit = pickHit(pick, value);
              const height = Math.max(4, ((isHandicap ? Math.abs(value) : value) / maxValue) * 100);
              return (
                <div key={`${index}-${value}`} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 4, position: "relative" }}>
                  <span style={{ fontSize: 9, color: "#e6e2dc", fontWeight: 700 }}>{isMilestone ? (pick.binary ? (value ? "✓" : "✗") : value ? "Ja" : "Nein") : value.toFixed(0)}</span>
                  <div title={`Spiel ${index + 1}: ${value}`} style={{ width: "100%", maxWidth: 25, height: `${height}%`, minHeight: 4, borderRadius: "4px 4px 1px 1px", background: hit ? "linear-gradient(180deg,#55d58b,#278452)" : "linear-gradient(180deg,#e47770,#a83e43)", boxShadow: hit ? "0 0 10px rgba(226, 175, 55,.12)" : "none" }} />
                  <span style={{ position: "absolute", bottom: -19, fontSize: 8, color: "#948c82" }}>{index + 1}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <span style={{ color: "#b7b2ab", fontSize: 12 }}>Historisch: <strong style={{ color: "#f3f0ed" }}>{hits} von {sample} Spielen</strong></span>
            <strong style={{ color: sample ? (hits / sample >= .65 ? "#4fca83" : "#e23c3c") : "#e23c3c", fontSize: 13 }}>{sample ? `${Math.round(hits / sample * 100)}% Treffer` : "Keine Daten"}</strong>
          </div>
        </>
      ) : (
        <div style={{ color: "#a9a49c", fontSize: 12, padding: "20px 0" }}>Für diese Auswahl sind keine historischen Einzelspielwerte vorhanden.</div>
      )}
    </div>
  );
}

function directionColor(direction: Pick["direction"]) {
  if (direction === "OVER") return "#4fca83";
  if (direction === "UNDER") return "#56b9f2";
  return "#e23c3c";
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
  externalStake,
  onChosenChange,
  onOpenPlayer,
  onAnalyse,
  canAnalyse,
  onOpenTeam,
  sportPicks,
  onRemovePick,
  onClearPicks,
  introText,
}: Props) {
  // Spielername als Link zum Profil (nur für Spieler-Tipps)
  const playerName = (pick: Pick, fontSize: number) => (
    <>
      {playerNameOnly(pick, fontSize)}
      {onAnalyse && (canAnalyse ? canAnalyse(pick) : pick.type === "Spieler") && (
        <button type="button" onClick={(event) => { event.stopPropagation(); onAnalyse(pick); }}
          style={{ all: "unset", cursor: "pointer", marginLeft: 8, fontSize: Math.max(11, fontSize - 3), fontWeight: 800, color: "#e8b339", whiteSpace: "nowrap" }}>
          Analyse ›
        </button>
      )}
    </>
  );
  const playerNameOnly = (pick: Pick, fontSize: number) =>
    pick.type === "Spieler" && onOpenPlayer ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpenPlayer({ id: pick.playerId, name: pick.name });
        }}
        title={`Spielerprofil von ${pick.name} öffnen`}
        style={{ all: "unset", cursor: "pointer", fontSize, fontWeight: 800, textDecoration: "underline", textDecorationColor: "rgba(243, 240, 237,.35)", textUnderlineOffset: 3 }}
      >
        {pick.name}
      </button>
    ) : pick.type === "Team" && onOpenTeam && (pick.teamAbbreviation || pick.name) ? (
      // Teamname als Link zur Team-Ansicht (wie bei den Spielern)
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpenTeam(String(pick.teamAbbreviation || pick.name));
        }}
        title={`Team-Ansicht von ${pick.name} öffnen`}
        style={{ all: "unset", cursor: "pointer", fontSize, fontWeight: 800, textDecoration: "underline", textDecorationColor: "rgba(243, 240, 237,.35)", textUnderlineOffset: 3 }}
      >
        {pick.name}
      </button>
    ) : (
      <strong style={{ fontSize }}>{pick.name === "Spiel Gesamtpunkte" && pick.gameLabel ? `Gesamtpunkte ${pick.gameLabel.replace(" vs. ", " @ ")}` : pick.name}</strong>
    );
  const [localSelected, setLocalSelected] = useState<string[]>([]);
  const selected = sportPicks ? sportPicks.map((pick) => pick.id) : selectedIds ?? localSelected;

  function updateSelected(next: string[] | ((current: string[]) => string[])) {
    const resolved = typeof next === "function" ? next(selected) : next;
    if (sportPicks) {
      if (!resolved.length) onClearPicks?.();
      else selected.filter((id) => !resolved.includes(id)).forEach((id) => onRemovePick?.(id));
      return;
    }
    if (onSelectedIdsChange) onSelectedIdsChange(resolved);
    else setLocalSelected(resolved);
  }
  const [gameFilter, setGameFilter] = useState("Alle");
  const [activeTab, setActiveTab] = useState<
    "all" | "player" | "team" | "total"
  >("all");

  const [isAnalysisOpen, setIsAnalysisOpen] = useState(false);
  const [analysisDetailId, setAnalysisDetailId] = useState<string | null>(null);
  const [stake, setStake] = useState("10");
  useEffect(() => { if (externalStake && externalStake.value > 0) setStake(String(externalStake.value).replace(".", ",")); }, [externalStake?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [oddsInput, setOddsInput] = useState<Record<string, string>>({});
  const [handicapDrafts, setHandicapDrafts] = useState<Record<string, string>>({});
  // Eigene Gesamtpunkte-Linien je Spiel (z. B. die Betano-Linie 228,5)
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});

  // Eingaben überstehen ein Neuladen der App (lokal im Browser, 48 Stunden).
  const [inputsLoaded, setInputsLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KOMBI_INPUTS_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && Date.now() - Number(saved.savedAt ?? 0) < KOMBI_MAX_AGE_MS) {
        if (typeof saved.stake === "string") setStake(saved.stake);
        if (saved.oddsInput && typeof saved.oddsInput === "object") setOddsInput(saved.oddsInput);
        if (saved.handicapDrafts && typeof saved.handicapDrafts === "object") setHandicapDrafts(saved.handicapDrafts);
        if (saved.totalDrafts && typeof saved.totalDrafts === "object") setTotalDrafts(saved.totalDrafts);
      }
    } catch { /* ohne gespeicherte Eingaben weiter */ }
    setInputsLoaded(true);
  }, []);
  useEffect(() => {
    if (!inputsLoaded) return;
    try {
      window.localStorage.setItem(KOMBI_INPUTS_KEY, JSON.stringify({ stake, oddsInput, handicapDrafts, totalDrafts, savedAt: Date.now() }));
    } catch { /* Speichern optional */ }
  }, [inputsLoaded, stake, oddsInput, handicapDrafts, totalDrafts]);

  // Nur neu zurückgeholte Tipps bekommen ihre gespeicherte Quote – bereits
  // eingegebene Quoten der übrigen Tipps bleiben unangetastet.
  const seenRestoredRef = useRef<Map<string, Pick>>(new Map());
  useEffect(() => {
    const fresh = restoredPicks.filter((pick) => seenRestoredRef.current.get(pick.id) !== pick);
    seenRestoredRef.current = new Map(restoredPicks.map((pick) => [pick.id, pick]));
    if (!fresh.length) return;
    setOddsInput((current) => {
      const next = { ...current };
      fresh.forEach((pick) => {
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

  const nbaCandidates = useMemo<Pick[]>(() => {
    const allGamesMap = new Map(
      games.map((game) => [game.id, game])
    );

    const result: Pick[] = buildAutoCandidates(relevantGames, forecasts, teamStats);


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
          name: `Gesamtpunkte ${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`,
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
          .map((gameStat) => manual.market === "PTS" ? gameStat.points : manual.market === "REB" ? gameStat.rebounds : manual.market === "3PM" ? Number((gameStat as { threePointersMadePerGame?: number }).threePointersMadePerGame ?? NaN) : gameStat.assists)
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
          playerId: String(player.id), teamAbbreviation: player.teamAbbreviation,
          type: "Spieler",
          market: manual.market,
          name: manual.playerName || player.playerName,
          value: manual.market === "3PM" ? (history.length ? history.reduce((a, b) => a + b, 0) / history.length : 0) : projectedValue(player, manual.market),
          factors: player.adjustments,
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
        mergedPicks.set(savedPick.id, savedPick);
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
  const candidates = sportPicks ?? nbaCandidates;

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
  const chosen = useMemo(
    () => candidates
      .filter((pick) => selected.includes(pick.id) && pick.direction !== "KEIN TIPP")
      .map((pick) => ({ ...pick, odds: manualOdds[pick.id] ?? (sportPicks ? pick.odds : undefined) })),
    [candidates, selected, manualOdds]
  );

  // Gewählte Tipps nach außen melden (für die Sicherung beim Neuladen).
  const chosenKey = chosen.map((pick) => `${pick.id}|${pick.line}|${pick.direction}|${pick.odds ?? ""}`).join(";");
  useEffect(() => {
    onChosenChange?.(chosen);
  }, [chosenKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function togglePick(id: string) {
    updateSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
  }

  const gameCount = new Set(
    chosen.map((pick) => pick.gameId)
  ).size;

  function renderDirection(pick: Pick) {
    if (pick.sport && pick.label) {
      const under = /^unter|^nein/i.test(pick.label);
      return <span style={{ display: "inline-block", color: under ? "#56b9f2" : "#4fca83", fontWeight: 900, fontSize: 12, letterSpacing: 0.5 }}>{pick.label.toUpperCase()}</span>;
    }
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
            {pick.sport
              ? `${pick.statLabel ?? pick.name}${pick.binary ? "" : ` · Linie ${pick.line.toFixed(1).replace(".", ",")}${pick.unitLabel ? ` ${pick.unitLabel}` : ""}`}`
              : pick.market === "DD"
              ? "Double-Double"
              : pick.market === "TD"
                ? "Triple-Double"
                : pick.market === "WINNER"
                  ? `Siegwahrscheinlichkeit: ${pick.value.toFixed(1)}%`
                  : pick.market === "HANDICAP"
                    ? `Handicap ${pick.line > 0 ? "+" : ""}${pick.line.toFixed(1)}`
                    : pick.market?.startsWith("MOST_") ? `Chance ${Math.round(pick.probability ?? 0)} %, die meisten im Spiel zu holen` : `Linie: ${pick.line.toFixed(1)} ${pick.market === "REB" ? "Rebounds" : pick.market === "3PM" ? "Dreier" : pick.market === "AST" ? "Assists" : "Punkte"}`}
          </span>
        </div>

        <small style={{ color: "#b6b1a9" }}>
          {pick.sport
            ? (Number.isFinite(pick.value) ? `Prognose: ${pick.value.toFixed(1).replace(".", ",")} ${pick.unitLabel ?? ""}` : `Ø der letzten Spiele: ${pick.recentValues?.length ? (pick.binary ? `${Math.round((pick.recentValues.filter((v) => v >= 1).length / pick.recentValues.length) * 100)} % Ja` : (pick.recentValues.reduce((a, b) => a + b, 0) / pick.recentValues.length).toFixed(1).replace(".", ",")) : "–"}`)
            : pick.market === "WINNER"
            ? `Modellprognose: ${pick.value.toFixed(1)}% Siegchance`
            : pick.market === "HANDICAP"
              ? `Erwartete Punktedifferenz: ${pick.value.toFixed(1)}`
              : `Modellprognose: ${pick.value.toFixed(1)} ${pick.market === "REB" || pick.market === "MOST_REB" ? "Rebounds" : pick.market === "3PM" ? "Dreier" : pick.market === "AST" || pick.market === "MOST_AST" ? "Assists" : "Punkte"}`}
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

        <section style={{ ...styles.panel, borderColor: "#564b3c" }}>
          <div style={styles.row}>
            <div>
              <span style={styles.eyebrow}>DEINE KOMBINATION</span>
              <h3 style={{ margin: "7px 0", fontSize: 21 }}>
                {chosen.length} ausgewählte Tipps
              </h3>
            </div>
            <strong style={{ color: "#e23c3c" }}>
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
                    background: "linear-gradient(145deg, #28231c, #121d22)",
                    borderColor: "#494135",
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
                          style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover", objectPosition: "top center", background: "#3a1216", border: "1px solid #5f564a", flexShrink: 0 }}
                        />
                      ) : pick.type !== "Spieler" && (!pick.sport || pick.teamLogo) ? (
                        <img src={pick.teamLogo ?? getTeamLogo(pick.name)} alt={`${pick.name} Logo`} loading="lazy" style={{ width: 48, height: 48, objectFit: "contain", flexShrink: 0 }} />
                      ) : (
                        <div aria-hidden="true" style={{ width: 54, height: 54, borderRadius: "50%", display: "grid", placeItems: "center", background: "#3a1216", color: "#a9a49c", fontWeight: 800, flexShrink: 0 }}>{pick.name.slice(0, 1).toUpperCase()}</div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: "#a89f92", fontSize: 10, fontWeight: 800, letterSpacing: 1 }}>
                          TIPP {index + 1} · {pick.type.toUpperCase()}
                        </div>
                        {playerName(pick, 16)}
                        <div style={styles.muted}>
                          {pick.sport ? sportName(pick.sport) : pick.market ?? "MARKT"} · {pick.gameLabel}
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      {renderDirection(pick)}
                      <div style={{ color: "#d9a66b", fontSize: 12, marginTop: 5 }}>
                        {pick.sport
                          ? (pick.binary ? (pick.statLabel ?? pick.name) : `${pick.statLabel ? `${pick.statLabel} · ` : ""}Linie ${pick.line.toFixed(1)}`)
                          : pick.market === "DD"
                          ? "Double-Double"
                          : pick.market === "TD"
                            ? "Triple-Double"
                            : `Linie ${pick.line.toFixed(1)}`}
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))",
                      gap: 9,
                      marginTop: 15,
                    }}
                  >
                    <div style={{ background: "#1f080a", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>{pick.sport ? "Prognose" : "Modellprognose"}</div>
                      <strong style={{ fontSize: 19 }}>{Number.isFinite(pick.value) ? pick.value.toFixed(1) : "–"}</strong>
                    </div>
                    <div style={{ background: "#1f080a", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Historische Trefferquote</div>
                      <strong style={{ fontSize: 19, color: pick.hitRate !== undefined ? "#4fca83" : "#e23c3c" }}>
                        {pick.hitRate !== undefined
                          ? `${(pick.hitRate * 100).toFixed(0)}%`
                          : "Keine Angabe"}
                      </strong>
                    </div>
                    <div style={{ background: "#1f080a", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Stichprobe</div>
                      <strong style={{ fontSize: 19 }}>
                        {pick.sampleSize ?? 0} Spiele
                      </strong>
                    </div>
                    <div style={{ background: "#1f080a", borderRadius: 9, padding: 11 }}>
                      <div style={styles.muted}>Quote</div>
                      <strong style={{ fontSize: 19, color: typeof pick.odds === "number" && Number.isFinite(pick.odds) ? "#4fca83" : "#a9a49c" }}>
                        {typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1
                          ? pick.odds.toFixed(2).replace(".", ",")
                          : "Nicht verfügbar"}
                      </strong>
                    </div>
                  </div>

                  {pick.marketProbability !== undefined && pick.probability !== undefined && (
                    <div style={{ background: "#1f080a", border: "1px solid #393227", borderRadius: 9, padding: 11, marginTop: 10, display: "grid", gap: 6, fontSize: 13 }}>
                      <div style={{ ...styles.muted, fontSize: 11 }}>Marktlinie (Konsens von {pick.marketBooks ?? 0} US-Buchmachern)</div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Unsere Chance</span><strong style={{ color: "#4fca83" }}>{Math.round(pick.probability)} %</strong></div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Faire Chance laut Markt</span><strong>{Math.round(pick.marketProbability)} %</strong></div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Vorsprung</span><strong style={{ color: pick.probability - pick.marketProbability >= 3 ? "#4fca83" : "#e23c3c" }}>+{(pick.probability - pick.marketProbability).toFixed(1).replace(".", ",")} Prozentpunkte</strong></div>
                      {pick.marketPrice && <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Beste US-Quote</span><strong>{pick.marketPrice.toFixed(2).replace(".", ",")}</strong></div>}
                      <div style={{ ...styles.muted, fontSize: 11 }}>
                        Lohnt sich ab Betano-Quote {(100 / pick.probability).toFixed(2).replace(".", ",")}. Linie in der Betano-App prüfen – meist identisch oder 1 Punkt daneben.
                      </div>
                    </div>
                  )}

                  {/* Die Einflüsse sind für Punkte berechnet – bei Rebounds/Assists wären sie irreführend. */}
                  {pick.factors && pick.factors.length > 0 && (pick.market === "PTS" || pick.type === "Team") && pick.market !== "WINNER" && (
                    <div style={{ background: "#1f080a", border: "1px solid #393227", borderRadius: 9, padding: 11, marginTop: 10 }}>
                      <div style={{ ...styles.muted, fontSize: 11, marginBottom: 7 }}>Einflüsse auf die Prognose</div>
                      <FactorList adjustments={pick.factors} limit={6} />
                    </div>
                  )}

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
                    {([5, 10, 15] as const).map((windowSize) => {
                      const stats = getWindowHitStats(pick, windowSize);
                      return (
                        <div key={windowSize} style={{ background: "#1f080a", border: "1px solid #393227", borderRadius: 9, padding: 10, minWidth: 0 }}>
                          <div style={{ ...styles.muted, fontSize: 11 }}>Letzte {windowSize}</div>
                          <strong style={{ display: "block", fontSize: 17, color: stats.rate === undefined ? "#e23c3c" : stats.rate >= .65 ? "#4fca83" : "#e23c3c", marginTop: 3 }}>
                            {stats.rate === undefined ? "Keine Daten" : `${stats.hits}/${stats.sample} · ${Math.round(stats.rate * 100)}%`}
                          </strong>
                          {stats.sample < windowSize && <span style={{ color: "#a39c92", fontSize: 9 }}>nur {stats.sample} Spiele</span>}
                        </div>
                      );
                    })}
                  </div>

                  <PickHistoryChart pick={pick} />

                  <div style={{ ...styles.divider, margin: "13px 0 10px" }} />
                  <div style={styles.row}>
                    <span style={styles.muted}>Datenqualität</span>
                    <strong style={{ fontSize: 12, color: pick.quality === "high" ? "#4fca83" : pick.quality === "medium" ? "#56b9f2" : "#e23c3c" }}>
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
                    <p style={{ ...styles.muted, color: "#e23c3c", marginBottom: 0 }}>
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
          <p style={{ ...styles.muted, margin: 0 }}>
            {introText ?? "Sieger, Team-Handicap, Spieler-, Team- und Gesamtpunkte sowie Double-/Triple-Double-Auswahlen."}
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
          borderColor: "rgba(242,193,78,.4)",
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
              color: chosen.length ? "#f2c14e" : "#a39c92",
              fontWeight: 800,
              fontSize: 15,
            }}
          >
            {chosen.length} {chosen.length === 1 ? "Tipp" : "Tipps"}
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
                  borderBottom: "1px solid #403a31",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  {playerName(pick, 14)}

                  <div style={styles.muted}>
                    {pick.type}{pick.market ? ` · ${pick.market}` : ""} · {pick.gameLabel}
                  </div>

                  {renderPickDetails(pick)}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
                  <label style={{ display: "grid", gap: 3, color: "#a9a49c", fontSize: 10 }}>
                    Quote
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Quote eingeben"
                      value={Object.prototype.hasOwnProperty.call(oddsInput, pick.id)
                        ? oddsInput[pick.id]
                        : manualOdds[pick.id] !== undefined
                          ? String(manualOdds[pick.id]).replace(".", ",")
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
                      style={{ width: 112, boxSizing: "border-box", border: "1px solid #494135", borderRadius: 9, padding: "10px 7px", background: "#1f080a", color: "#f3f0ed", fontSize: 13 }}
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
                gridTemplateColumns: "1fr",
                gap: 9,
                marginTop: 15,
              }}
            >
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
                borderColor: "#e23c3c",
                background: "linear-gradient(90deg, rgba(226, 60, 60,.22), rgba(226, 60, 60,.10))",
                color: "#e23c3c",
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
              <label style={{ display: "grid", gap: 4, color: "#a9a49c", fontSize: 11 }}>Einsatz (€)
                <input value={stake} onChange={(event) => setStake(event.target.value)} inputMode="decimal" aria-label="Einsatz in Euro" style={{ minWidth: 0, width: "100%", boxSizing: "border-box", border: "1px solid #494135", borderRadius: 9, padding: "10px", background: "#1f080a", color: "#f3f0ed" }} />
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
              border: "1px dashed #524c43",
              borderRadius: 12,
              color: "#a9a49c",
            }}
          >
            <Plus size={30} />
            <p style={{ fontSize: 14, marginBottom: 5 }}>
              Noch keine Tipps ausgewählt.
            </p>
            <p style={styles.muted}>
              Füg Tipps über Begegnungen hinzu.
            </p>
          </div>
        )}
      </section>

    </section>
  );
}
