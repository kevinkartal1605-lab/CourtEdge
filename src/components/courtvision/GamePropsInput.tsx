"use client";

import { useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { NbaGame, GameForecast, PlayerProjection } from "../../lib/nba/types";
import type { Pick } from "./CombinedPicks";

type Market = "points" | "rebounds" | "assists";
type Dir = "OVER" | "UNDER";

export type GamePropsHandlers = {
  onAddPlayerPick: (playerId: string, market: Market, direction: Dir, line: number) => void;
  onAddTeamPick: (team: { id: string; name: string; abbreviation: string }, direction: Dir, line: number, recentValues: number[]) => void;
  onAddCustomPick: (pick: Pick) => void;
};

const C = {
  card: "#0b1718", border: "#1d3330", soft: "#102020", text: "#eef5f1", muted: "#7f948c",
  green: "#39e879", blue: "#7fc8f2", orange: "#f39b45",
};
const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const parseLine = (raw: string) => {
  const n = Number(raw.replace(",", ".").trim());
  return raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};

function playerValue(p: PlayerProjection, market: Market) {
  return market === "points" ? p.pointsLine : market === "rebounds" ? p.reboundsLast15Average : p.assistsLast15Average;
}
function playerHistory(p: PlayerProjection, market: Market) {
  return (p.recentGames ?? []).slice(0, 15).map((g) => market === "points" ? g.points : market === "rebounds" ? g.rebounds : g.assists);
}

type Row = {
  key: string;
  label: string;
  sub: string;
  value: number;
  history: number[];
  add: (direction: Dir, line: number) => void;
  idFor: (direction: Dir, line: number) => string;
};

/** Eine Zeile: Prognose · Linie eintragen · Über/Unter · + */
function InputRow({ row, canAdd, selectedIds }: { row: Row; canAdd: boolean; selectedIds: string[] }) {
  const [raw, setRaw] = useState("");
  const [dir, setDir] = useState<Dir | null>(null);
  const line = parseLine(raw);
  // Richtung automatisch vorschlagen: Prognose über der Linie → Über
  const direction: Dir = dir ?? (line !== undefined && row.value < line ? "UNDER" : "OVER");
  const hits = line !== undefined && row.history.length
    ? row.history.filter((v) => direction === "OVER" ? v >= line : v <= line).length
    : undefined;
  const added = line !== undefined && selectedIds.includes(row.idFor(direction, line));
  const disabled = !canAdd || line === undefined || added;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</div>
        <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
          {row.sub} · Prognose <b style={{ color: C.green }}>{num(row.value)}</b>
          {hits !== undefined && <> · L{row.history.length}: <b style={{ color: hits / row.history.length >= 0.7 ? C.green : hits / row.history.length >= 0.5 ? C.orange : "#ff6b6b" }}>{hits}/{row.history.length}</b></>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
        <input
          inputMode="decimal"
          placeholder="Linie"
          aria-label={`Linie für ${row.label}`}
          value={raw}
          onChange={(e) => { setRaw(e.target.value); setDir(null); }}
          style={{ width: 58, padding: "7px 6px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#06100f", color: C.text, fontSize: 14, fontWeight: 700, textAlign: "center" }}
        />
        <button
          type="button"
          onClick={() => setDir(direction === "OVER" ? "UNDER" : "OVER")}
          title="Über/Unter wechseln"
          style={{ width: 34, height: 32, borderRadius: 8, border: `1px solid ${direction === "OVER" ? C.green : C.blue}`, background: C.soft, color: direction === "OVER" ? C.green : C.blue, fontWeight: 900, fontSize: 12, cursor: "pointer" }}
        >
          {direction === "OVER" ? "Ü" : "U"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => line !== undefined && row.add(direction, line)}
          aria-label="Zum Schein hinzufügen"
          title={!canAdd ? "Schein erst ab dem Vortag des Spiels" : line === undefined ? "Erst eine Linie eintragen" : undefined}
          style={{ width: 32, height: 32, borderRadius: 99, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: !canAdd || line === undefined ? 0.4 : 1,
            border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(57,232,121,.15)" : C.soft, color: added ? C.green : C.text }}
        >
          {added ? <Check size={15} /> : <Plus size={15} />}
        </button>
      </div>
    </div>
  );
}

export default function GamePropsInput({
  game, forecast, canAdd, selectedIds, homeRecent, awayRecent, handlers,
}: {
  game: NbaGame;
  forecast?: GameForecast;
  canAdd: boolean;
  selectedIds: string[];
  /** Letzte Spiele der Teams (erzielte / zugelassene Punkte), neuestes zuerst */
  homeRecent: { scored: number; allowed: number }[];
  awayRecent: { scored: number; allowed: number }[];
  handlers: GamePropsHandlers;
}) {
  const [market, setMarket] = useState<Market>("points");
  const [showAll, setShowAll] = useState(false);
  const home = game.homeTeam, away = game.awayTeam;
  const label = `${away.abbreviation} vs. ${home.abbreviation}`;

  const projHome = forecast?.teamPointsProjections?.find((t) => t.teamAbbreviation.toUpperCase() === home.abbreviation.toUpperCase());
  const projAway = forecast?.teamPointsProjections?.find((t) => t.teamAbbreviation.toUpperCase() === away.abbreviation.toUpperCase());
  const total = forecast?.projectedTotalPoints ?? (projHome && projAway ? projHome.projectedPoints + projAway.projectedPoints : undefined);

  const teamRows: Row[] = useMemo(() => {
    const rows: Row[] = [];
    if (total !== undefined) {
      const history = homeRecent.slice(0, 15).map((g) => g.scored + g.allowed);
      rows.push({
        key: "total", label: "Gesamtpunkte", sub: label, value: total, history,
        idFor: (d, l) => `total-manual-${game.id}-${d}-${l}`,
        add: (direction, line) => {
          const hits = history.filter((v) => direction === "OVER" ? v >= line : v <= line).length;
          handlers.onAddCustomPick({
            id: `total-manual-${game.id}-${direction}-${line}`, gameId: game.id, gameLabel: label,
            type: "Gesamtpunkte", market: "TOTAL", name: "Spiel Gesamtpunkte", value: total, line, direction,
            quality: history.length >= 12 ? "high" : history.length >= 7 ? "medium" : history.length >= 5 ? "low" : "unknown",
            hitRate: history.length ? hits / history.length : undefined, sampleSize: history.length, recentValues: history,
          });
        },
      });
    }
    ([[away, projAway, awayRecent], [home, projHome, homeRecent]] as const).forEach(([team, proj, recent]) => {
      if (!proj) return;
      const history = (proj.recentPoints?.length ? proj.recentPoints : recent.map((g) => g.scored)).slice(0, 15);
      rows.push({
        key: `team-${team.abbreviation}`, label: `${team.name} Punkte`, sub: team.abbreviation, value: proj.projectedPoints, history,
        idFor: (d, l) => `manual-team-${game.id}-${team.abbreviation}-${d}-${l}`,
        add: (direction, line) => handlers.onAddTeamPick({ id: team.id, name: team.name, abbreviation: team.abbreviation }, direction, line, history),
      });
    });
    return rows;
  }, [game.id, total, projHome, projAway, homeRecent, awayRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  const players = useMemo(
    () => [...(forecast?.playerProjections ?? [])]
      .filter((p) => p.injury?.status !== "OUT")
      .sort((a, b) => playerValue(b, market) - playerValue(a, market)),
    [forecast, market]
  );
  const visiblePlayers = showAll ? players : players.slice(0, 10);
  const marketCode = market === "points" ? "PTS" : market === "rebounds" ? "REB" : "AST";

  const playerRows: Row[] = visiblePlayers.map((p) => ({
    key: `${p.id}-${market}`,
    label: p.playerName,
    sub: `${p.teamAbbreviation} · ${marketCode}`,
    value: playerValue(p, market),
    history: playerHistory(p, market),
    idFor: (d, l) => `manual-player-${game.id}-${p.id}-${marketCode}-${d}-${l}-all`,
    add: (direction, line) => handlers.onAddPlayerPick(String(p.id), market, direction, line),
  }));

  const chip = (on: boolean) => ({ padding: "5px 10px", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? C.green : C.soft, color: on ? "#06110b" : C.muted, fontWeight: 800, fontSize: 12, cursor: "pointer" });

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, minWidth: 0, color: C.text }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <strong style={{ fontSize: 14 }}>Prognosen zum Spiel</strong>
        <span style={{ fontSize: 11, color: C.muted }}>Linie eintragen → +</span>
      </div>
      <p style={{ margin: "4px 0 6px", fontSize: 11, color: C.muted }}>
        Trag die Linie vom Wettanbieter ein. Ü/U wird automatisch vorgeschlagen (antippen zum Wechseln), daneben siehst du, wie oft die Linie in den letzten Spielen getroffen wurde.
      </p>
      {!canAdd && <p style={{ margin: "0 0 6px", fontSize: 11, color: C.orange }}>Zum Schein hinzufügen geht erst ab dem Vortag des Spiels.</p>}

      {teamRows.length > 0 && <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, marginTop: 8, letterSpacing: 1 }}>TEAMS & GESAMT</div>}
      {teamRows.map((row) => <InputRow key={row.key} row={row} canAdd={canAdd} selectedIds={selectedIds} />)}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: 1 }}>SPIELER</span>
        <div style={{ display: "flex", gap: 5 }}>
          {([["points", "Punkte"], ["rebounds", "Rebounds"], ["assists", "Assists"]] as const).map(([k, l]) => (
            <button type="button" key={k} style={chip(market === k)} onClick={() => setMarket(k)}>{l}</button>
          ))}
        </div>
      </div>
      {playerRows.length === 0
        ? <p style={{ fontSize: 12, color: C.muted, margin: "8px 0 0" }}>Für dieses Spiel gibt es noch keine Spieler-Prognosen.</p>
        : playerRows.map((row) => <InputRow key={row.key} row={row} canAdd={canAdd} selectedIds={selectedIds} />)}
      {players.length > 10 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} style={{ marginTop: 8, border: 0, background: "none", color: C.green, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 2 }}>
          {showAll ? "Weniger anzeigen" : `Alle ${players.length} Spieler anzeigen`}
        </button>
      )}
      {market !== "points" && <p style={{ margin: "8px 0 0", fontSize: 10, color: C.muted }}>Bei Rebounds und Assists ist die Prognose der Schnitt der letzten 15 Spiele.</p>}
    </section>
  );
}
