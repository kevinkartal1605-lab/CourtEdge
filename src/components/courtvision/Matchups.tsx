"use client";

import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { GameStar } from "../sport/FavButtons";
import { Plus, Check } from "lucide-react";

import type { NbaGame, GameForecast, TeamSeasonStat, TeamGameSummary } from "../../lib/nba/types";
import { isTodayOrTomorrow } from "../../lib/nba/picks";
import { useLiveScoreboard, germanDetail } from "./LiveCenter";
import { useFinalBoxscore, evaluatePick, RESULT_GREEN, RESULT_RED } from "../../lib/nba/boxscore";
import GamePropsInput, { type GamePropsHandlers } from "./GamePropsInput";
import { useBetano, findBetanoGame, loadBetanoGame } from "../../lib/nba/betano";
import { betanoGameTips } from "../../lib/nba/betanoTips";
import { TipAnalysis } from "./TipAnalysis";
import { loadGameTips, saveGameTips } from "../../lib/nba/tipsMemory";
import type { Row as BetanoRow } from "../../lib/analyse/nba";
import { FactorList, RestBadge } from "./ProjectionFactors";
import SlateShareBar from "./SlateShareBar";

type Props = {
  games: NbaGame[];
  forecasts: GameForecast[];
  teamStats?: TeamSeasonStat[];
  selectedIds: string[];
  onAddPicks: (ids: string[]) => void;
  /** Eigene Linien aus „Prognosen zum Spiel“ zum Schein hinzufügen */
  propsHandlers?: GamePropsHandlers;
  /** Zur Kombi-Ansicht wechseln (nach „Beste Tipps aller Spiele“) */
  onOpenKombi?: () => void;
  /** Teamansicht des angetippten Teams öffnen */
  onOpenTeam?: (abbreviation: string) => void;
};

type Meeting = { date: string; homeAbbreviation: string; awayAbbreviation: string; homeScore: number; awayScore: number; winner: string };

/** „Alle Spiele in Kombi“: nur Tipps ab dieser Trefferquote (oder letzte 5/5) */
const MIN_BULK_RATE = 0.75;

const C = {
  card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80",
  green: "#e8b339", red: "#ff6b6b", amber: "#e23c3c", orange: "#e23c3c",
};

const LOGO_CODES: Record<string, string> = {
  GSW: "gs", NOP: "no", NYK: "ny", SAS: "sa", UTA: "utah", WAS: "was",
};
const logo = (abbr: string) => `https://a.espncdn.com/i/teamlogos/nba/500/${LOGO_CODES[abbr.toUpperCase()] ?? abbr.toLowerCase()}.png`;

const berlinKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

function dayLabel(iso?: string) {
  if (!iso) return "Ohne Datum";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Ohne Datum";
  const today = berlinKey(new Date());
  const tomorrow = berlinKey(new Date(Date.now() + 86_400_000));
  const key = berlinKey(date);
  if (key === today) return "Heute";
  if (key === tomorrow) return "Morgen";
  return date.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
}

const timeLabel = (iso?: string) => {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
};

const pct = (value: number | undefined) => {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return value <= 1 ? value * 100 : value;
};

const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

function Logo({ abbr, size = 26 }: { abbr: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo(abbr)} alt="" width={size} height={size} style={{ objectFit: "contain", flexShrink: 0 }} />;
}

function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <strong style={{ fontSize: 14 }}>{title}</strong>
        {right}
      </div>
      {children}
    </section>
  );
}

// ── Verletzungen auf Deutsch ──────────────────────────────────────────────
const INJURY_DE: Record<string, string> = {
  knee: "Knie", ankle: "Knöchel", foot: "Fuß", hamstring: "Oberschenkel hinten", quadriceps: "Oberschenkel vorne", quad: "Oberschenkel vorne",
  thigh: "Oberschenkel", calf: "Wade", achilles: "Achillessehne", hip: "Hüfte", groin: "Leiste", back: "Rücken", "lower back": "unterer Rücken",
  shoulder: "Schulter", elbow: "Ellbogen", wrist: "Handgelenk", hand: "Hand", finger: "Finger", thumb: "Daumen", toe: "Zeh", heel: "Ferse",
  shin: "Schienbein", leg: "Bein", neck: "Nacken", head: "Kopf", concussion: "Gehirnerschütterung", face: "Gesicht", eye: "Auge", nose: "Nase",
  chest: "Brust", ribs: "Rippen", rib: "Rippe", abdomen: "Bauch", oblique: "Bauchmuskel", illness: "Krankheit", rest: "Pause", personal: "Persönliche Gründe",
  "not injury related": "Nicht verletzungsbedingt", undisclosed: "Nicht bekannt", "g league": "G League", suspension: "Sperre", plantar: "Fußsohle",
  soreness: "Beschwerden", sprain: "Verstauchung", strain: "Zerrung", contusion: "Prellung", bruise: "Prellung", fracture: "Bruch", tear: "Riss",
  surgery: "OP", inflammation: "Entzündung", tendinitis: "Sehnenentzündung", tendinopathy: "Sehnenreizung", spasm: "Krampf", tightness: "Verhärtung",
  dislocation: "Ausrenkung", "torn acl": "Kreuzbandriss", acl: "Kreuzband", mcl: "Innenband", meniscus: "Meniskus", fasciitis: "Fasziitis",
  "lower leg": "Unterschenkel", dislocated: "Ausgerenkt", "not specified": "", "pinched nerve": "Eingeklemmter Nerv",
  "plantar fasciitis": "Fersensporn/Fasziitis", spasms: "Krämpfe", stinger: "Nervenreizung",
  "injury recovery": "Reha", recovery: "Reha", management: "Belastungssteuerung", "injury management": "Belastungssteuerung", other: "Sonstiges",
};
const de = (value?: string) => {
  if (!value) return "";
  const key = value.trim().toLowerCase();
  return key in INJURY_DE ? INJURY_DE[key] : value;
};
const SIDE_DE: Record<string, string> = { left: "links", right: "rechts" };
const STATUS_DE: Record<string, { label: string; color: string; bg: string }> = {
  OUT: { label: "Fällt aus", color: "#ff6b6b", bg: "rgba(255,107,107,.12)" },
  DOUBTFUL: { label: "Unwahrscheinlich", color: "#e23c3c", bg: "rgba(226, 60, 60,.12)" },
  QUESTIONABLE: { label: "Fraglich", color: "#e23c3c", bg: "rgba(226, 60, 60,.12)" },
  GTD: { label: "Fraglich", color: "#e23c3c", bg: "rgba(226, 60, 60,.12)" },
  PROBABLE: { label: "Wahrscheinlich dabei", color: "#e7bc57", bg: "rgba(231, 188, 87,.12)" },
};
const injurySummary = (item: { injuryType?: string; injuryDetail?: string; injurySide?: string; returnDate?: string }) => {
  const side = item.injurySide ? SIDE_DE[item.injurySide.toLowerCase()] : undefined;
  const parts = [
    [de(item.injuryType), side].filter(Boolean).join(" "),
    item.injuryDetail && item.injuryDetail.toLowerCase() !== (item.injuryType ?? "").toLowerCase() ? de(item.injuryDetail) : "",
  ].filter(Boolean);
  const back = item.returnDate ? new Date(item.returnDate) : undefined;
  if (back && !Number.isNaN(back.getTime())) {
    parts.push(`zurück vsl. ${back.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" })}`);
  }
  return parts.join(" · ");
};

function InjuryRow({ item }: { item: { playerId: string; playerName: string; status: string; reason?: string; injuryType?: string; injuryDetail?: string; injurySide?: string; returnDate?: string } }) {
  const [open, setOpen] = useState(false);
  const status = STATUS_DE[item.status] ?? { label: item.status, color: C.amber, bg: "rgba(226, 60, 60,.12)" };
  const summary = injurySummary(item);
  return (
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
      style={{ all: "unset", display: "block", width: "100%", boxSizing: "border-box", padding: "7px 0", cursor: item.reason ? "pointer" : "default", borderTop: `1px solid ${C.border}` }}>
      <span style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>{item.playerName}{item.reason && <span style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginLeft: 6, whiteSpace: "nowrap" }}>{open ? "▴" : "Details ▾"}</span>}</span>
          <span style={{ fontSize: 11, color: C.muted }}>{summary || "Keine Details"}</span>
        </span>
        <span style={{ fontWeight: 800, fontSize: 10, padding: "3px 8px", borderRadius: 99, flexShrink: 0, color: status.color, background: status.bg, whiteSpace: "nowrap" }}>{status.label}</span>
      </span>
      {open && item.reason && (
        <span style={{ display: "block", marginTop: 6, fontSize: 11, lineHeight: 1.45, color: C.text, background: C.soft, borderRadius: 8, padding: "8px 10px" }}>
          {item.reason}
          <span style={{ display: "block", marginTop: 4, color: C.muted }}>ESPN-Meldung (Englisch)</span>
        </span>
      )}
    </button>
  );
}

const shortDate = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
};

function FormRow({ abbr, stat }: { abbr: string; stat?: TeamSeasonStat }) {
  const games: TeamGameSummary[] = (stat?.games ?? []).slice(0, 10);
  const wins = games.filter((g) => g.result === "W").length;
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div style={{ padding: "8px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Logo abbr={abbr} size={20} />
          <strong style={{ fontSize: 13 }}>{abbr}</strong>
          <span style={{ fontSize: 11, color: C.muted }}>{wins}–{games.length - wins}</span>
        </div>
        {stat && (
          <span style={{ fontSize: 11, color: C.muted }}>
            Ø {num(stat.pointsScoredAverage)} : {num(stat.pointsAllowedAverage)}
          </span>
        )}
      </div>
      {games.length === 0 && <div style={{ fontSize: 12, color: C.muted, marginTop: 7 }}>Keine Daten</div>}
      {/* Zwei Reihen à 5 Spiele: Ergebnis, Datum, Heim/Auswärts und Gegner; Antippen zeigt das Ergebnis */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "8px 5px", marginTop: 8 }}>
        {games.map((g, i) => {
          const home = g.homeAway === "home";
          const open = picked === i;
          return (
            <button key={`${g.date}-${i}`} type="button" onClick={() => setPicked(open ? null : i)}
              aria-label={`${shortDate(g.date)} ${home ? "Heim gegen" : "Auswärts bei"} ${g.opponentAbbreviation}: ${g.pointsScored} zu ${g.pointsAllowed}, ${g.result === "W" ? "Sieg" : "Niederlage"}`}
              style={{ all: "unset", cursor: "pointer", display: "grid", gap: 3, justifyItems: "center", minWidth: 0 }}>
              <span style={{
                width: "100%", height: 24, borderRadius: 5, display: "grid", placeItems: "center", fontSize: 10, fontWeight: 900,
                background: g.result === "W" ? "rgba(232, 179, 57,.18)" : "rgba(255,107,107,.18)", color: g.result === "W" ? C.green : C.red,
                outline: open ? `1.5px solid ${g.result === "W" ? C.green : C.red}` : "none",
              }}>
                {open ? `${g.pointsScored}:${g.pointsAllowed}` : g.result === "W" ? "S" : "N"}
              </span>
              <span style={{ fontSize: 10, color: C.muted, lineHeight: 1.2 }}>{shortDate(g.date)}</span>
              <span style={{ fontSize: 10, fontWeight: 700, lineHeight: 1.2, whiteSpace: "nowrap" }}>
                <span style={{ color: home ? C.green : C.orange }}>{home ? "H" : "A"}</span> {home ? "vs" : "@"} {g.opponentAbbreviation}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Gesamtpunkte (erzielt + zugelassen) beider Teams in ihren letzten Spielen,
 * neuestes zuerst, abwechselnd gemischt – so zählen beide Teams gleich.
 */
function totalHistory(a?: TeamSeasonStat, b?: TeamSeasonStat): number[] {
  const ta = (a?.games ?? []).map((g) => g.pointsScored + g.pointsAllowed);
  const tb = (b?.games ?? []).map((g) => g.pointsScored + g.pointsAllowed);
  if (!ta.length || !tb.length) return ta.length ? ta : tb;
  // Je Spiel der Mittelwert beider Teams (Spiel 1 mit Spiel 1 usw.)
  return ta.slice(0, Math.min(ta.length, tb.length)).map((v, i) => (v + tb[i]) / 2);
}

/** „Geschafft“: wie oft die prognostizierte Punktzahl in den letzten 5 / 10 Spielen erreicht wurde */
function ReachedRow({ history, target }: { history: number[]; target: number }) {
  const parts = [5, 10]
    .filter((n) => history.length >= n)
    .map((n) => {
      const hits = history.slice(0, n).filter((v) => v >= target).length;
      return { n, hits };
    });
  if (!parts.length) return null;
  return (
    <div style={{ marginTop: 5, display: "grid", gap: 1, fontSize: 10, fontWeight: 800 }} title={`So oft in den letzten Spielen mindestens ${num(target)} Punkte`}>
      {parts.map(({ n, hits }) => (
        <span key={n} style={{ color: hits / n >= 0.6 ? "#4fca83" : hits / n < 0.4 ? "#d65d5d" : C.muted }}>
          {hits}/{n} <span style={{ color: C.muted, fontWeight: 600 }}>L{n}</span>
        </span>
      ))}
    </div>
  );
}

export default function Matchups({ games, forecasts, teamStats = [], selectedIds, onAddPicks, propsHandlers, onOpenKombi, onOpenTeam }: Props) {
  const live = useLiveScoreboard(games.length > 0);
  const sorted = useMemo(
    () => [...games].sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? ""))),
    [games]
  );
  const [selectedId, setSelectedId] = useState<string>("");
  useBackNavigation("nba-game", selectedId, setSelectedId, "");
  const [showAllDays, setShowAllDays] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<{ added: number; games: number; skipped: number } | null>(null);
  const game = sorted.find((g) => g.id === selectedId) ?? sorted[0];
  const finalBox = useFinalBoxscore(game ? String(game.id) : "", game?.date);
  const forecast = forecasts.find((f) => f.gameId === game?.id);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);

  useEffect(() => {
    setMeetings(null);
    if (!game) return;
    let cancelled = false;
    fetch(`/api/h2h?team=${encodeURIComponent(game.homeTeam.id)}&opponent=${encodeURIComponent(game.awayTeam.id)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => { if (!cancelled) setMeetings(Array.isArray(json.meetings) ? json.meetings : []); })
      .catch(() => { if (!cancelled) setMeetings([]); });
    return () => { cancelled = true; };
  }, [game?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Beste Tipps NUR aus geladenen Betano-Linien – ohne Betano keine Tipps (sonst Linien, die es gar nicht gibt)
  const betano = useBetano();
  const [betanoBusy, setBetanoBusy] = useState(false);
  const [betanoMsg, setBetanoMsg] = useState("");
  const betanoEvent = game ? findBetanoGame(betano, game.homeTeam, game.awayTeam) : undefined;
  const [tipKey, setTipKey] = useState("");
  const canTip = (t: BetanoRow) => (t.pick.type === "Spieler" && !!t.pick.playerId) || ["winner", "handicap", "team_total", "total"].includes(t.market);
  useBackNavigation("nba-tip", tipKey, setTipKey, "");
  const liveTips: BetanoRow[] = useMemo(
    () => (game && betanoEvent ? betanoGameTips(betanoEvent, game, forecasts, teamStats) : []),
    [game, betanoEvent, forecasts, teamStats],
  );
  // vor dem Spiel merken, nach dem Spiel (Betano-Linien weg) die gemerkten zeigen – mit ✓/✗
  useEffect(() => { if (game && liveTips.length && game.status !== "completed") saveGameTips(game.id, liveTips); }, [game, liveTips]);
  const [savedTips, setSavedTips] = useState<BetanoRow[]>([]);
  useEffect(() => { setSavedTips(game && !betanoEvent ? loadGameTips(game.id) : []); }, [game, betanoEvent]);
  const tips: BetanoRow[] = liveTips.length ? liveTips : savedTips;
  const addRows = (rows: BetanoRow[]) => {
    for (const r of rows) {
      if (propsHandlers) {
        propsHandlers.onAddCustomPick(r.pick);
        propsHandlers.onSetOdds?.(r.pick.id, r.odds);
      } else onAddPicks([r.pick.id]);
    }
  };

  // Spiele, die in den nächsten 24 Std. beginnen und noch nicht laufen
  const upcomingGames = useMemo(() => {
    const now = Date.now();
    return sorted.filter((g) => {
      const start = g.date ? new Date(g.date).getTime() : NaN;
      const state = live[g.id]?.state;
      return g.status !== "completed" && state !== "in" && state !== "post"
        && Number.isFinite(start) && start > now && start < now + 24 * 3600_000 && isTodayOrTomorrow(g.date);
    });
  }, [sorted, live]);

  /**
   * Dieselben „Besten Tipps zum Spiel“ wie unten – für alle anstehenden Spiele,
   * aber nur die starken: Trefferquote ab 75 % oder die letzten 5 Spiele alle
   * getroffen. Nur aus geladenen Betano-Linien.
   */
  function addAllBestTips() {
    const rows: BetanoRow[] = [];
    let gamesWithTips = 0;
    let skipped = 0;
    for (const g of upcomingGames) {
      const ev = findBetanoGame(betano, g.homeTeam, g.awayTeam);
      if (!ev) { skipped += 1; continue; }
      const strong = betanoGameTips(ev, g, forecasts, teamStats)
        .filter((r) => r.chance >= MIN_BULK_RATE && !selectedIds.includes(r.pick.id) && !rows.some((x) => x.pick.id === r.pick.id));
      if (strong.length) gamesWithTips += 1;
      rows.push(...strong);
    }
    if (rows.length) addRows(rows);
    setBulkStatus({ added: rows.length, games: gamesWithTips, skipped });
  }


  if (!game) {
    return <p style={{ color: C.muted, fontSize: 14 }}>Gerade keine Begegnungen im Spielplan.</p>;
  }

  const groups: Array<{ label: string; items: NbaGame[] }> = [];
  sorted.forEach((g) => {
    const label = dayLabel(g.date);
    const group = groups.find((item) => item.label === label);
    if (group) group.items.push(g); else groups.push({ label, items: [g] });
  });

  // Standard: nur Heute und Morgen (bzw. die nächsten zwei Spieltage), Rest aufklappbar.
  const visibleGroups = showAllDays ? groups : groups.slice(0, 2);

  const statFor = (abbr: string) => teamStats.find((s) => s.team.abbreviation.toUpperCase() === abbr.toUpperCase());
  const away = game.awayTeam;
  const home = game.homeTeam;
  const liveGame = live[game.id];
  const liveScore = (abbr: string, side: "home" | "away") =>
    liveGame?.teams.find((t) => t.abbreviation === abbr.toUpperCase() || t.homeAway === side)?.score;
  const started = liveGame?.state === "in" || liveGame?.state === "post";

  const homeWin = pct(forecast?.homeWinProbability);
  const awayWin = pct(forecast?.awayWinProbability);
  const hasWin = homeWin !== undefined && awayWin !== undefined && homeWin + awayWin > 0;
  const projHome = forecast?.teamPointsProjections?.find((t) => t.teamAbbreviation.toUpperCase() === home.abbreviation.toUpperCase());
  const projAway = forecast?.teamPointsProjections?.find((t) => t.teamAbbreviation.toUpperCase() === away.abbreviation.toUpperCase());
  const total = forecast?.projectedTotalPoints ?? (projHome && projAway ? projHome.projectedPoints + projAway.projectedPoints : undefined);
  const injuries = (forecast?.injuries ?? []).filter((item) => item.status !== "AVAILABLE");

  const h2hWins = (abbr: string) => (meetings ?? []).filter((m) => m.winner === abbr.toUpperCase()).length;
  // Die Kombi enthält nur Spiele von heute und morgen.
  const canAdd = isTodayOrTomorrow(game.date);
  const newTips = canAdd ? tips.filter((tip) => !selectedIds.includes(tip.pick.id)) : [];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14, color: C.text, width: "100%", maxWidth: "100%", minWidth: 0, overflow: "hidden" }}>
      <SlateShareBar games={games} forecasts={forecasts} />

      {/* Beste Tipps aller anstehenden Spiele auf einmal in die Kombi */}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: "10px 12px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: "1 1 180px" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: C.text }}>⚡ Beste Tipps aller Spiele</div>
          <div style={{ fontSize: 11, color: C.muted }}>
            {upcomingGames.length
              ? `${upcomingGames.length} ${upcomingGames.length === 1 ? "Spiel" : "Spiele"} in den nächsten 24 Std. – nur Betano-Linien ab 75 % mit lohnender Quote`
              : "Gerade keine anstehenden Spiele in den nächsten 24 Std."}
          </div>
        </div>
        <button type="button" disabled={!upcomingGames.length} onClick={addAllBestTips}
          style={{ background: C.soft, color: C.text, border: `1px solid ${C.border}`, borderRadius: 20, padding: "7px 14px", fontWeight: 800, fontSize: 13, cursor: upcomingGames.length ? "pointer" : "not-allowed", opacity: upcomingGames.length ? 1 : 0.5 }}>
          Alle Spiele in Kombi
        </button>
        {bulkStatus && (
          <div role="status" style={{ flexBasis: "100%", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12, fontWeight: 700, color: "#4fca83" }}>
            {bulkStatus.added
              ? `${bulkStatus.added} ${bulkStatus.added === 1 ? "Tipp" : "Tipps"} aus ${bulkStatus.games} ${bulkStatus.games === 1 ? "Spiel" : "Spielen"} hinzugefügt`
                + (bulkStatus.skipped ? ` · ${bulkStatus.skipped} ${bulkStatus.skipped === 1 ? "Spiel" : "Spiele"} ohne Betano-Linien.` : ".")
              : bulkStatus.skipped
                ? `Keine Tipps – ${bulkStatus.skipped} ${bulkStatus.skipped === 1 ? "Spiel hat" : "Spiele haben"} noch keine Betano-Linien (Analyse → Betano laden).`
                : "Alle starken Tipps sind schon in der Kombi."}
            {onOpenKombi && (
              <button type="button" onClick={onOpenKombi} style={{ border: 0, background: "none", color: C.text, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 0, textDecoration: "underline" }}>
                Zur Kombi →
              </button>
            )}
          </div>
        )}
      </section>

      {/* Spielliste */}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: "6px 12px", minWidth: 0 }}>
        {visibleGroups.map((group) => (
          <div key={group.label}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: C.muted, padding: "10px 2px 4px", textTransform: "uppercase" }}>{group.label}</div>
            <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 84px minmax(0,1fr)", gap: 6, padding: "0 9px 2px", fontSize: 10, fontWeight: 700, color: C.muted }}>
              <span>Auswärts</span><span /><span style={{ textAlign: "right" }}>Heim</span>
            </div>
            {group.items.map((g) => {
              const lg = live[g.id];
              const active = g.id === game.id;
              const isLive = lg?.state === "in";
              const done = lg?.state === "post";
              const a = lg?.teams.find((t) => t.abbreviation === g.awayTeam.abbreviation.toUpperCase() || t.homeAway === "away")?.score;
              const h = lg?.teams.find((t) => t.abbreviation === g.homeTeam.abbreviation.toUpperCase() || t.homeAway === "home")?.score;
              const rowRest = forecasts.find((f) => f.gameId === g.id)?.rest;
              return (
                <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <GameStar fav={{ kind: "game", sport: "nba", id: String(g.id), name: `${g.awayTeam.abbreviation} @ ${g.homeTeam.abbreviation}`, date: g.date }} />
                <button type="button" onClick={() => setSelectedId(g.id)}
                  style={{
                    flex: 1, minWidth: 0, boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0,1fr) 84px minmax(0,1fr)", alignItems: "center", gap: 6, padding: "9px 8px", margin: "2px 0",
                    borderRadius: 10, border: `1px solid ${active ? C.orange : "transparent"}`, background: active ? "rgba(226, 60, 60,.10)" : "transparent",
                    color: C.text, cursor: "pointer",
                  }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 800, fontSize: 13, minWidth: 0 }}><Logo abbr={g.awayTeam.abbreviation} size={22} />{g.awayTeam.abbreviation}{rowRest?.away.backToBack && <RestBadge rest={rowRest.away} compact />}</span>
                  <span style={{ textAlign: "center", fontSize: (isLive || done) ? 14 : 12, fontWeight: 800, color: isLive ? C.red : done ? C.text : C.muted }}>
                    {(isLive || done) && a !== undefined && h !== undefined ? `${a} : ${h}` : timeLabel(g.date)}
                    {isLive && <span style={{ display: "block", fontSize: 10, fontWeight: 700 }}>{germanDetail(lg?.detail)}</span>}
                    {done && <span style={{ display: "block", fontSize: 10, fontWeight: 700, color: C.muted }}>Ende</span>}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 7, justifyContent: "flex-end", fontWeight: 800, fontSize: 13, minWidth: 0 }}>{rowRest?.home.backToBack && <RestBadge rest={rowRest.home} compact />}{g.homeTeam.abbreviation}<Logo abbr={g.homeTeam.abbreviation} size={22} /></span>
                </button>
                </div>
              );
            })}
          </div>
        ))}
        {groups.length > visibleGroups.length || showAllDays ? (
          <button type="button" onClick={() => setShowAllDays((v) => !v)}
            style={{ width: "100%", margin: "6px 0 8px", padding: "9px 0", borderRadius: 10, border: `1px solid ${C.border}`, background: C.soft, color: C.text, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
            {showAllDays ? "Weniger anzeigen" : `Weitere Tage anzeigen (${sorted.length - visibleGroups.reduce((n, g) => n + g.items.length, 0)} Spiele)`}
          </button>
        ) : null}
      </section>

      {/* Kopf des ausgewählten Spiels */}
      <section style={{ background: "linear-gradient(145deg,#261315,#180b0c)", border: `1px solid ${C.border}`, borderRadius: 16, padding: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)", alignItems: "center", gap: 8 }}>
          <div style={{ display: "grid", justifyItems: "center", gap: 5 }}>
            <button type="button" onClick={() => onOpenTeam?.(away.abbreviation)} disabled={!onOpenTeam} aria-label={`Teamansicht ${away.name} öffnen`}
              style={{ all: "unset", cursor: onOpenTeam ? "pointer" : "default", display: "grid", justifyItems: "center", gap: 5 }}>
              <Logo abbr={away.abbreviation} size={48} />
              <strong style={{ fontSize: 13, textAlign: "center", textDecoration: onOpenTeam ? "underline dotted rgba(255,255,255,.35)" : "none", textUnderlineOffset: 3 }}>{away.name}</strong>
            </button>
            <RestBadge rest={forecast?.rest?.away} />
          </div>
          <div style={{ textAlign: "center" }}>
            {started ? (
              <>
                <div style={{ fontSize: 26, fontWeight: 900 }}>{liveScore(away.abbreviation, "away") ?? "–"} : {liveScore(home.abbreviation, "home") ?? "–"}</div>
                <div style={{ fontSize: 11, fontWeight: 800, color: liveGame?.state === "in" ? C.red : C.muted }}>{liveGame?.state === "in" ? `● ${germanDetail(liveGame.detail) || "LIVE"}` : "Endstand"}</div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 20, fontWeight: 900 }}>{timeLabel(game.date)}</div>
                <div style={{ fontSize: 11, color: C.muted }}>{dayLabel(game.date)}</div>
              </>
            )}
          </div>
          <div style={{ display: "grid", justifyItems: "center", gap: 5 }}>
            <button type="button" onClick={() => onOpenTeam?.(home.abbreviation)} disabled={!onOpenTeam} aria-label={`Teamansicht ${home.name} öffnen`}
              style={{ all: "unset", cursor: onOpenTeam ? "pointer" : "default", display: "grid", justifyItems: "center", gap: 5 }}>
              <Logo abbr={home.abbreviation} size={48} />
              <strong style={{ fontSize: 13, textAlign: "center", textDecoration: onOpenTeam ? "underline dotted rgba(255,255,255,.35)" : "none", textUnderlineOffset: 3 }}>{home.name}</strong>
            </button>
            <RestBadge rest={forecast?.rest?.home} />
          </div>
        </div>
      </section>

      {/* Prognose */}
      <Card title="Prognose">
        {hasWin && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 800, marginBottom: 5 }}>
              <span>{away.abbreviation} {Math.round((awayWin as number) / ((awayWin as number) + (homeWin as number)) * 100)} %</span>
              <span style={{ color: C.muted, fontWeight: 600 }}>Siegchance</span>
              <span>{Math.round((homeWin as number) / ((awayWin as number) + (homeWin as number)) * 100)} % {home.abbreviation}</span>
            </div>
            <div style={{ display: "flex", height: 8, borderRadius: 99, overflow: "hidden", background: C.soft }}>
              <div style={{ width: `${(awayWin as number) / ((awayWin as number) + (homeWin as number)) * 100}%`, background: C.orange }} />
              <div style={{ flex: 1, background: C.green }} />
            </div>
          </>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: hasWin ? 12 : 0 }}>
          {([
            [`${away.abbreviation} Punkte`, projAway?.projectedPoints, (statFor(away.abbreviation)?.games ?? []).map((g) => g.pointsScored)],
            ["Gesamt", total, totalHistory(statFor(away.abbreviation), statFor(home.abbreviation))],
            [`${home.abbreviation} Punkte`, projHome?.projectedPoints, (statFor(home.abbreviation)?.games ?? []).map((g) => g.pointsScored)],
          ] as [string, number | undefined, number[]][]).map(([label, value, history], index) => {
            const valid = typeof value === "number" && Number.isFinite(value);
            // Nach Spielende: grün = Prognose erreicht, rot = nicht erreicht
            const aScore = liveGame?.state === "post" ? liveScore(away.abbreviation, "away") : undefined;
            const hScore = liveGame?.state === "post" ? liveScore(home.abbreviation, "home") : undefined;
            const actual = index === 0 ? aScore : index === 2 ? hScore : aScore !== undefined && hScore !== undefined ? aScore + hScore : undefined;
            const resColor = valid && actual !== undefined ? (actual >= (value as number) ? "#4fca83" : "#ff6b6b") : undefined;
            return (
              <div key={label} style={{ background: C.soft, borderRadius: 10, padding: "9px 6px", textAlign: "center" }}>
                <div style={{ fontSize: 10, color: C.muted, fontWeight: 700 }}>{label}</div>
                <div style={{ fontSize: 17, fontWeight: 900, marginTop: 2, color: resColor }}>{valid ? num(value) : "–"}</div>
                {resColor && <div style={{ fontSize: 10, fontWeight: 800, color: resColor, marginTop: 1 }}>{(actual as number) >= (value as number) ? "✓" : "✗"} Ergebnis {actual}</div>}
                {valid && <ReachedRow history={history} target={value} />}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Spielkontext: Ruhetage, Ausfälle und wer davon profitiert */}
      {(projAway || projHome) && (
        <Card title="Spielkontext" right={<span style={{ fontSize: 10, color: C.muted }}>steckt schon in der Prognose</span>}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            {[{ team: away, proj: projAway }, { team: home, proj: projHome }].map(({ team, proj }) => {
              const winners = (forecast?.playerProjections ?? [])
                .filter((player) => player.teamAbbreviation.toUpperCase() === team.abbreviation.toUpperCase())
                .map((player) => ({ player, gain: player.adjustments?.find((item) => item.kind === "teammate-out")?.points ?? 0 }))
                .filter((item) => item.gain >= 1)
                .sort((a, b) => b.gain - a.gain)
                .slice(0, 3);
              return (
                <div key={team.abbreviation} style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 800, marginBottom: 8 }}>
                    <Logo abbr={team.abbreviation} size={18} />{team.abbreviation}
                    <RestBadge rest={proj?.rest} />
                  </div>
                  <FactorList adjustments={proj?.adjustments} emptyText="Normal ausgeruht, keine wichtigen Ausfälle." />
                  {winners.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: 0.6, marginBottom: 4 }}>MEHR ROLLE DURCH AUSFÄLLE</div>
                      {winners.map(({ player, gain }) => (
                        <div key={player.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, padding: "2px 0" }}>
                          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{player.playerName}</span>
                          <strong style={{ color: C.green, whiteSpace: "nowrap" }}>+{gain.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Pkt.</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Form */}
      <Card title="Form · letzte 10" right={<span style={{ fontSize: 10, color: C.muted }}>Ø Punkte : Gegenpunkte</span>}>
        <FormRow key={`form-${game.id}-away`} abbr={away.abbreviation} stat={statFor(away.abbreviation)} />
        <div style={{ borderTop: `1px solid ${C.border}` }} />
        <FormRow key={`form-${game.id}-home`} abbr={home.abbreviation} stat={statFor(home.abbreviation)} />
      </Card>

      {/* Direkter Vergleich */}
      <Card title="Direkter Vergleich" right={meetings && meetings.length > 0 ? (
        <span style={{ fontSize: 12, fontWeight: 800 }}>{away.abbreviation} {h2hWins(away.abbreviation)} : {h2hWins(home.abbreviation)} {home.abbreviation}</span>
      ) : undefined}>
        {meetings === null ? (
          <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Lädt …</p>
        ) : meetings.length === 0 ? (
          <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Keine Duelle in dieser oder der letzten Saison.</p>
        ) : meetings.map((m) => (
          <div key={m.date} style={{ display: "grid", gridTemplateColumns: "70px minmax(0,1fr) auto minmax(0,1fr)", alignItems: "center", gap: 6, padding: "7px 0", borderTop: `1px solid ${C.border}`, fontSize: 12 }}>
            <span style={{ color: C.muted }}>{new Date(m.date).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}</span>
            <span style={{ fontWeight: m.winner === m.awayAbbreviation ? 900 : 500, color: m.winner === m.awayAbbreviation ? C.text : C.muted }}>{m.awayAbbreviation}</span>
            <span style={{ fontWeight: 900 }}>{m.awayScore} : {m.homeScore}</span>
            <span style={{ textAlign: "right", fontWeight: m.winner === m.homeAbbreviation ? 900 : 500, color: m.winner === m.homeAbbreviation ? C.text : C.muted }}>{m.homeAbbreviation}</span>
          </div>
        ))}
      </Card>

      {/* Verletzungen */}
      <Card title="Verletzte Spieler" right={<span style={{ fontSize: 11, color: C.muted }}>{injuries.length} Meldungen</span>}>
        {injuries.length === 0 ? (
          <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Keine Ausfälle gemeldet.</p>
        ) : [away.abbreviation, home.abbreviation].map((abbr) => {
          const list = injuries.filter((item) => item.teamAbbreviation.toUpperCase() === abbr.toUpperCase());
          if (!list.length) return null;
          return (
            <div key={abbr} style={{ marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 800, margin: "4px 0" }}><Logo abbr={abbr} size={16} />{abbr}</div>
              {list.map((item) => <InjuryRow key={`${item.playerId}-${item.playerName}`} item={item} />)}
            </div>
          );
        })}
      </Card>

      {/* Beste Tipps */}
      <Card title="Beste Tipps zum Spiel" right={newTips.length > 1 ? (
        <button type="button" onClick={() => addRows(newTips)}
          style={{ border: 0, background: "none", color: C.green, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 2 }}>
          Alle in Kombi
        </button>
      ) : undefined}>
        {!betanoEvent && !savedTips.length ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>
              Tipps gibt es nur mit echten Betano-Linien – so siehst du nur Wetten, die Betano auch anbietet.
            </p>
            {game.status !== "completed" && (
              <button type="button" disabled={betanoBusy} onClick={async () => {
                setBetanoBusy(true); setBetanoMsg("Lädt bei Betano … ca. 1 Minute");
                const msg = await loadBetanoGame(game);
                setBetanoMsg(msg); setBetanoBusy(false);
              }}
                style={{ alignSelf: "flex-start", border: "1px solid #ff5a00", background: betanoBusy ? "transparent" : "#ff5a00", color: "#fff", borderRadius: 999, padding: "8px 14px", fontWeight: 800, fontSize: 13, cursor: betanoBusy ? "wait" : "pointer" }}>
                {betanoBusy ? "Lädt …" : "Betano-Linien für dieses Spiel laden · ca. 1,2 Cent"}
              </button>
            )}
            {betanoMsg && <p style={{ fontSize: 12, color: "#e7bc57", margin: 0, fontWeight: 700 }}>{betanoMsg}</p>}
          </div>
        ) : tips.length === 0 ? (
          <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Bei den Betano-Linien zu diesem Spiel ist gerade kein Tipp stark genug.</p>
        ) : tips.map((tip) => {
          const added = selectedIds.includes(tip.pick.id);
          const disabled = added || !canAdd;
          const score = Math.round(tip.chance * 100);
          // Nach Spielende: grün = Tipp getroffen, rot = nicht getroffen
          const result = finalBox ? evaluatePick(tip.pick, finalBox, home.abbreviation, away.abbreviation) : undefined;
          const resColor = result ? (result.hit ? RESULT_GREEN : RESULT_RED) : undefined;
          return (
            <div key={tip.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <span style={{ minWidth: 34, textAlign: "center", fontSize: 13, fontWeight: 900, color: resColor ?? (score >= 80 ? C.green : score >= 70 ? "#e7bc57" : C.orange) }}>{score}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div role={canTip(tip) ? "button" : undefined}
                  onClick={canTip(tip) ? () => setTipKey(tip.key) : undefined}
                  style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, color: resColor, cursor: canTip(tip) ? "pointer" : undefined }}>
                  {tip.label}{canTip(tip) && <span style={{ fontSize: 11, color: C.muted, fontWeight: 700 }}> · Analyse ›</span>}
                </div>
                {result && <div style={{ fontSize: 11, fontWeight: 800, color: resColor, marginTop: 2 }}>{result.hit ? "✓ Getroffen" : "✗ Nicht getroffen"} · {result.text}</div>}
                <div style={{ fontSize: 11, color: C.muted, marginTop: 2, lineHeight: 1.35 }}>
                  Betano {tip.odds.toFixed(2).replace(".", ",")} · {tip.games ? `${tip.hits}/${tip.games} zuletzt` : "wenig Daten"}
                  {tip.forecast !== undefined ? ` · Prognose ${tip.forecast.toFixed(1).replace(".", ",")}` : ""}
                  {tip.minutes ? ` · ~${Math.round(tip.minutes)} Min.` : ""} · <span style={{ color: "#4fca83" }}>Wert +{Math.round(tip.value * 100)} %</span>
                  {tip.factors.length ? ` · ${tip.factors.slice(0, 2).join(" · ")}` : ""}
                </div>
              </div>
              <button type="button" disabled={disabled} onClick={() => addRows([tip])} aria-label="Zur Kombi hinzufügen"
                title={canAdd ? undefined : "Kombi erst ab dem Vortag des Spiels"}
                style={{ width: 32, height: 32, borderRadius: 99, flexShrink: 0, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: canAdd ? 1 : 0.4,
                  border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(232, 179, 57,.15)" : C.soft, color: added ? C.green : C.text }}>
                {added ? <Check size={15} /> : <Plus size={15} />}
              </button>
            </div>
          );
        })}
      </Card>

      {(() => {
        const t = tipKey ? tips.find((x) => x.key === tipKey) : undefined;
        return t ? <TipAnalysis row={t} nba={{ forecasts, teamStats }} onClose={() => setTipKey("")}
          onAdd={canAdd ? () => addRows([t]) : undefined} added={selectedIds.includes(t.pick.id)} /> : null;
      })()}

      {/* Prognosen zum Spiel mit eigener Linie */}
      {propsHandlers && (
        <GamePropsInput
          game={game}
          forecast={forecast}
          canAdd={canAdd}
          selectedIds={selectedIds}
          homeRecent={(statFor(home.abbreviation)?.games ?? []).map((g) => ({ scored: g.pointsScored, allowed: g.pointsAllowed }))}
          awayRecent={(statFor(away.abbreviation)?.games ?? []).map((g) => ({ scored: g.pointsScored, allowed: g.pointsAllowed }))}
          handlers={propsHandlers}
        />
      )}
    </div>
  );
}
