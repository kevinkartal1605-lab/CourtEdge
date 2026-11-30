"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, Check } from "lucide-react";

import type { NbaGame, GameForecast, TeamSeasonStat, TeamGameSummary } from "../../lib/nba/types";
import { buildAutoCandidates, describePick, isTodayOrTomorrow, selectSmartPicks } from "../../lib/nba/picks";
import { useLiveScoreboard } from "./LiveCenter";
import GamePropsInput, { type GamePropsHandlers } from "./GamePropsInput";

type Props = {
  games: NbaGame[];
  forecasts: GameForecast[];
  teamStats?: TeamSeasonStat[];
  selectedIds: string[];
  onAddPicks: (ids: string[]) => void;
  /** Eigene Linien aus „Prognosen zum Spiel“ zum Schein hinzufügen */
  propsHandlers?: GamePropsHandlers;
};

type Meeting = { date: string; homeAbbreviation: string; awayAbbreviation: string; homeScore: number; awayScore: number; winner: string };

const C = {
  card: "#0b1718", border: "#1d3330", soft: "#102020", text: "#eef5f1", muted: "#7f948c",
  green: "#39e879", red: "#ff6b6b", amber: "#f3b545", orange: "#f39b45",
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

function FormRow({ abbr, stat }: { abbr: string; stat?: TeamSeasonStat }) {
  const games: TeamGameSummary[] = (stat?.games ?? []).slice(0, 10);
  const wins = games.filter((g) => g.result === "W").length;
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
      <div style={{ display: "flex", gap: 4, marginTop: 7 }}>
        {games.length === 0 && <span style={{ fontSize: 12, color: C.muted }}>Keine Daten</span>}
        {[...games].reverse().map((g, i) => (
          <span key={`${g.date}-${i}`} title={`${g.homeAway === "home" ? "vs" : "@"} ${g.opponentAbbreviation} ${g.pointsScored}:${g.pointsAllowed}`}
            style={{
              flex: 1, maxWidth: 28, height: 24, borderRadius: 5, display: "grid", placeItems: "center", fontSize: 10, fontWeight: 900,
              background: g.result === "W" ? "rgba(57,232,121,.18)" : "rgba(255,107,107,.18)", color: g.result === "W" ? C.green : C.red,
            }}>
            {g.result === "W" ? "S" : "N"}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function Matchups({ games, forecasts, teamStats = [], selectedIds, onAddPicks, propsHandlers }: Props) {
  const live = useLiveScoreboard(games.length > 0);
  const sorted = useMemo(
    () => [...games].sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? ""))),
    [games]
  );
  const [selectedId, setSelectedId] = useState<string>("");
  const [showAllDays, setShowAllDays] = useState(false);
  const game = sorted.find((g) => g.id === selectedId) ?? sorted[0];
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

  const tips = useMemo(() => {
    if (!game) return [];
    const candidates = buildAutoCandidates([game], forecasts, teamStats);
    return selectSmartPicks(candidates, { size: 6, maxPerGame: 6, minScore: 55 });
  }, [game, forecasts, teamStats]);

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
  const newTips = canAdd ? tips.filter((tip) => !selectedIds.includes(tip.id)) : [];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14, color: C.text, width: "100%", maxWidth: "100%", minWidth: 0, overflow: "hidden" }}>
      {/* Spielliste */}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: "6px 12px", minWidth: 0 }}>
        {visibleGroups.map((group) => (
          <div key={group.label}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: C.muted, padding: "10px 2px 4px", textTransform: "uppercase" }}>{group.label}</div>
            {group.items.map((g) => {
              const lg = live[g.id];
              const active = g.id === game.id;
              const isLive = lg?.state === "in";
              const done = lg?.state === "post";
              const a = lg?.teams.find((t) => t.abbreviation === g.awayTeam.abbreviation.toUpperCase() || t.homeAway === "away")?.score;
              const h = lg?.teams.find((t) => t.abbreviation === g.homeTeam.abbreviation.toUpperCase() || t.homeAway === "home")?.score;
              return (
                <button key={g.id} type="button" onClick={() => setSelectedId(g.id)}
                  style={{
                    width: "100%", boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0,1fr) 84px minmax(0,1fr)", alignItems: "center", gap: 6, padding: "9px 8px", margin: "2px 0",
                    borderRadius: 10, border: `1px solid ${active ? C.orange : "transparent"}`, background: active ? "rgba(243,155,69,.10)" : "transparent",
                    color: C.text, cursor: "pointer",
                  }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 800, fontSize: 13 }}><Logo abbr={g.awayTeam.abbreviation} size={22} />{g.awayTeam.abbreviation}</span>
                  <span style={{ textAlign: "center", fontSize: (isLive || done) ? 14 : 12, fontWeight: 800, color: isLive ? C.red : done ? C.text : C.muted }}>
                    {(isLive || done) && a !== undefined && h !== undefined ? `${a} : ${h}` : timeLabel(g.date)}
                    {isLive && <span style={{ display: "block", fontSize: 9, fontWeight: 700 }}>{lg?.detail}</span>}
                    {done && <span style={{ display: "block", fontSize: 9, fontWeight: 700, color: C.muted }}>Ende</span>}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 7, justifyContent: "flex-end", fontWeight: 800, fontSize: 13 }}>{g.homeTeam.abbreviation}<Logo abbr={g.homeTeam.abbreviation} size={22} /></span>
                </button>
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
      <section style={{ background: "linear-gradient(145deg,#132622,#0b1718)", border: `1px solid ${C.border}`, borderRadius: 16, padding: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)", alignItems: "center", gap: 8 }}>
          <div style={{ display: "grid", justifyItems: "center", gap: 5 }}>
            <Logo abbr={away.abbreviation} size={48} />
            <strong style={{ fontSize: 13, textAlign: "center" }}>{away.name}</strong>
          </div>
          <div style={{ textAlign: "center" }}>
            {started ? (
              <>
                <div style={{ fontSize: 26, fontWeight: 900 }}>{liveScore(away.abbreviation, "away") ?? "–"} : {liveScore(home.abbreviation, "home") ?? "–"}</div>
                <div style={{ fontSize: 11, fontWeight: 800, color: liveGame?.state === "in" ? C.red : C.muted }}>{liveGame?.state === "in" ? `● ${liveGame.detail ?? "LIVE"}` : "Endstand"}</div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 20, fontWeight: 900 }}>{timeLabel(game.date)}</div>
                <div style={{ fontSize: 11, color: C.muted }}>{dayLabel(game.date)}</div>
              </>
            )}
          </div>
          <div style={{ display: "grid", justifyItems: "center", gap: 5 }}>
            <Logo abbr={home.abbreviation} size={48} />
            <strong style={{ fontSize: 13, textAlign: "center" }}>{home.name}</strong>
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
          {[
            [`${away.abbreviation} Punkte`, projAway?.projectedPoints],
            ["Gesamt", total],
            [`${home.abbreviation} Punkte`, projHome?.projectedPoints],
          ].map(([label, value]) => (
            <div key={String(label)} style={{ background: C.soft, borderRadius: 10, padding: "9px 6px", textAlign: "center" }}>
              <div style={{ fontSize: 10, color: C.muted, fontWeight: 700 }}>{label}</div>
              <div style={{ fontSize: 17, fontWeight: 900, marginTop: 2 }}>{typeof value === "number" && Number.isFinite(value) ? num(value) : "–"}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Form */}
      <Card title="Form · letzte 10" right={<span style={{ fontSize: 10, color: C.muted }}>Ø Punkte : Gegenpunkte</span>}>
        <FormRow abbr={away.abbreviation} stat={statFor(away.abbreviation)} />
        <div style={{ borderTop: `1px solid ${C.border}` }} />
        <FormRow abbr={home.abbreviation} stat={statFor(home.abbreviation)} />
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
              {list.map((item) => (
                <div key={`${item.playerId}-${item.playerName}`} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "5px 0", fontSize: 12, minWidth: 0 }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.playerName}{item.reason ? <span style={{ color: C.muted }}> · {item.reason}</span> : null}
                  </span>
                  <span style={{ fontWeight: 800, fontSize: 10, padding: "2px 7px", borderRadius: 99, flexShrink: 0,
                    color: item.status === "OUT" ? C.red : C.amber, background: item.status === "OUT" ? "rgba(255,107,107,.12)" : "rgba(243,181,69,.12)" }}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </Card>

      {/* Beste Tipps */}
      <Card title="Beste Tipps zum Spiel" right={newTips.length > 1 ? (
        <button type="button" onClick={() => onAddPicks(newTips.map((tip) => tip.id))}
          style={{ border: 0, background: "none", color: C.green, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 2 }}>
          Alle in Kombi
        </button>
      ) : undefined}>
        {tips.length === 0 ? (
          <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Für dieses Spiel ist gerade kein Tipp stark genug.</p>
        ) : tips.map((tip) => {
          const added = selectedIds.includes(tip.id);
          const disabled = added || !canAdd;
          return (
            <div key={tip.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <span style={{ minWidth: 34, textAlign: "center", fontSize: 13, fontWeight: 900, color: tip.score >= 80 ? C.green : tip.score >= 70 ? "#b8e35b" : C.orange }}>{tip.score}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{describePick(tip)}</div>
                <div style={{ fontSize: 11, color: C.muted, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tip.reasons.join(" · ")}</div>
              </div>
              <button type="button" disabled={disabled} onClick={() => onAddPicks([tip.id])} aria-label="Zur Kombi hinzufügen"
                title={canAdd ? undefined : "Kombi erst ab dem Vortag des Spiels"}
                style={{ width: 32, height: 32, borderRadius: 99, flexShrink: 0, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: canAdd ? 1 : 0.4,
                  border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(57,232,121,.15)" : C.soft, color: added ? C.green : C.text }}>
                {added ? <Check size={15} /> : <Plus size={15} />}
              </button>
            </div>
          );
        })}
      </Card>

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
