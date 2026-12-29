"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { NbaGame, GameForecast, PlayerProjection } from "../../lib/nba/types";
import type { Pick } from "./CombinedPicks";
import { projectedValue } from "../../lib/nba/picks";
import { useNbaOdds, findGameOdds, findPlayerLine, fmtOdds, normName } from "../../lib/nba/odds";
import { useBetano, findBetanoGame, betanoPlayerPoints, betanoTotal, betanoWinner, betanoSpread, betanoTeamTotal } from "../../lib/nba/betano";
import { useFinalBoxscore, resultColor, RESULT_GREEN } from "../../lib/nba/boxscore";

type Market = "points" | "rebounds" | "assists" | "threes";
type Dir = "OVER" | "UNDER";

export type GamePropsHandlers = {
  onAddPlayerPick: (playerId: string, market: Market, direction: Dir, line: number) => void;
  onAddTeamPick: (team: { id: string; name: string; abbreviation: string }, direction: Dir, line: number, recentValues: number[]) => void;
  onAddCustomPick: (pick: Pick) => void;
  /** Echte Quote zum Tipp im Schein merken */
  onSetOdds?: (pickId: string, odds: number) => void;
  /** Öffnet das Spielerprofil im Spieler-Bereich */
  onOpenPlayer?: (player: { id: string; name: string }) => void;
};

const C = {
  card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80",
  green: "#e8b339", blue: "#7fc8f2", orange: "#e23c3c",
};
const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const parseLine = (raw: string) => {
  const n = Number(raw.replace(",", ".").trim());
  return raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};

function threesOf(g: PlayerProjection["recentGames"][number]): number | null {
  const v = (g as { threePointersMadePerGame?: number }).threePointersMadePerGame;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function playerValue(p: PlayerProjection, market: Market) {
  if (market === "threes") {
    // Dreier: Schnitt der letzten 15 Spiele (wie bei Rebounds/Assists)
    const xs = (p.recentGames ?? []).slice(0, 15).map(threesOf).filter((x): x is number => x !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : (p as { threePointersMadePerGame?: number }).threePointersMadePerGame ?? 0;
  }
  return projectedValue(p, market === "points" ? "PTS" : market === "rebounds" ? "REB" : "AST");
}
function playerHistory(p: PlayerProjection, market: Market) {
  if (market === "threes") return (p.recentGames ?? []).slice(0, 15).map(threesOf).filter((x): x is number => x !== null);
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
  /** Wenn gesetzt, ist der Name antippbar (z. B. Spielerprofil öffnen) */
  onOpen?: () => void;
  /** Echtes Ergebnis, wenn das Spiel beendet ist */
  actual?: number;
  /** Echte Linie vom Buchmacher */
  book?: { line: number; over?: number; under?: number; name: string };
  /** Zweiter Buchmacher zum Vergleich (nur Anzeige) */
  alt?: { line: number; over?: number; under?: number; name: string };
};

const fmtLine = (n: number) => String(n).replace(".", ",");

/** Wert-Hinweis: Trefferquote der letzten Spiele gegen die Wahrscheinlichkeit, die in der Quote steckt */
function ValueTag({ rate, odds }: { rate?: number; odds?: number }) {
  if (rate === undefined || !odds || odds <= 1) return null;
  const edge = Math.round((rate - 1 / odds) * 100);
  if (edge < 5) return null;
  return <b style={{ marginLeft: 4, padding: "1px 6px", borderRadius: 99, background: "rgba(79,202,131,.15)", color: "#4fca83", fontSize: 10 }}>Value +{edge} %</b>;
}

/** Zeile mit der echten Buchmacher-Linie (antippen = übernehmen) */
function BookLine({ book, direction, rate, onUse, active }: { book: NonNullable<Row["book"]>; direction: Dir; rate?: number; onUse: () => void; active: boolean }) {
  const odds = direction === "OVER" ? book.over : book.under;
  return (
    <div style={{ fontSize: 11, color: C.muted, marginTop: 3, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 2 }}>
      <button type="button" onClick={onUse} style={{ padding: 0, border: 0, background: "none", color: active ? C.blue : C.muted, fontSize: 11, cursor: "pointer", textAlign: "left" }}>
        {book.name} <b style={{ color: C.text }}>{fmtLine(book.line)}</b> · Ü <b style={{ color: direction === "OVER" && active ? C.text : undefined }}>{fmtOdds(book.over)}</b> / U <b style={{ color: direction === "UNDER" && active ? C.text : undefined }}>{fmtOdds(book.under)}</b>
      </button>
      {active && <ValueTag rate={rate} odds={odds} />}
    </div>
  );
}

/** Eine Zeile: Prognose · Linie eintragen · Über/Unter · + */
function InputRow({ row, canAdd, selectedIds, onSetOdds }: { row: Row; canAdd: boolean; selectedIds: string[]; onSetOdds?: (id: string, odds: number) => void }) {
  const [raw, setRaw] = useState(row.book ? fmtLine(row.book.line) : "");
  const [touched, setTouched] = useState(false);
  const bookLine = row.book?.line;
  useEffect(() => {
    // Buchmacher-Linie automatisch eintragen, solange nichts von Hand geändert wurde
    if (bookLine !== undefined && !touched) setRaw(fmtLine(bookLine));
  }, [bookLine]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dir, setDir] = useState<Dir | null>(null);
  const line = parseLine(raw);
  // Richtung automatisch vorschlagen: Prognose über der Linie → Über
  const direction: Dir = dir ?? (line !== undefined && row.value < line ? "UNDER" : "OVER");
  const hits = line !== undefined && row.history.length
    ? row.history.filter((v) => direction === "OVER" ? v >= line : v <= line).length
    : undefined;
  const added = line !== undefined && selectedIds.includes(row.idFor(direction, line));
  const disabled = !canAdd || line === undefined || added;
  const onBook = row.book !== undefined && line === row.book.line;
  const bookOdds = onBook ? (direction === "OVER" ? row.book?.over : row.book?.under) : undefined;
  const addPick = () => {
    if (line === undefined) return;
    row.add(direction, line);
    if (bookOdds) onSetOdds?.(row.idFor(direction, line), bookOdds);
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ minWidth: 0 }}>
        {row.onOpen ? (
          <button type="button" onClick={row.onOpen}
            style={{ display: "block", maxWidth: "100%", padding: 0, border: 0, background: "none", color: "inherit", textAlign: "left", cursor: "pointer", fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: "underline", textDecorationColor: C.border, textUnderlineOffset: 3 }}>
            {row.label}
          </button>
        ) : (
          <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</div>
        )}
        <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
          {row.sub} · Prognose <b style={{ color: resultColor(row.actual, row.value) ?? C.green }}>{num(row.value)}</b>
          {row.actual !== undefined && <> · Ergebnis <b style={{ color: resultColor(row.actual, row.value) }}>{num(row.actual)}</b></>}
          {hits !== undefined && <> · L{row.history.length}: <b style={{ color: hits / row.history.length >= 0.7 ? C.green : hits / row.history.length >= 0.5 ? C.orange : "#ff6b6b" }}>{hits}/{row.history.length}</b></>}
        </div>
        {row.book && (
          <BookLine book={row.book} direction={direction} active={onBook}
            rate={hits !== undefined && row.history.length ? hits / row.history.length : undefined}
            onUse={() => { setRaw(fmtLine(row.book!.line)); setTouched(false); setDir(null); }} />
        )}
        {row.alt && (
          <div style={{ fontSize: 11, color: C.muted }}>
            {row.alt.name} {fmtLine(row.alt.line)} · Ü {fmtOdds(row.alt.over)} / U {fmtOdds(row.alt.under)}
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
        <input
          inputMode="decimal"
          placeholder="Linie"
          aria-label={`Linie für ${row.label}`}
          value={raw}
          onChange={(e) => { setRaw(e.target.value); setDir(null); setTouched(true); }}
          style={{ width: 58, padding: "7px 6px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#100607", color: C.text, fontSize: 14, fontWeight: 700, textAlign: "center" }}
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
          onClick={addPick}
          aria-label="Zum Schein hinzufügen"
          title={!canAdd ? "Schein erst ab dem Vortag des Spiels" : line === undefined ? "Erst eine Linie eintragen" : undefined}
          style={{ width: 32, height: 32, borderRadius: 99, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: !canAdd || line === undefined ? 0.4 : 1,
            border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(232, 179, 57,.15)" : C.soft, color: added ? C.green : C.text }}
        >
          {added ? <Check size={15} /> : <Plus size={15} />}
        </button>
      </div>
    </div>
  );
}

const pct = (n: number) => `${Math.round(n <= 1 ? n * 100 : n)} %`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${num(n)}`;

/** Sieger: Team antippen = Sieg-Tipp für dieses Team in den Schein. */
function WinnerRow({ teams, canAdd, selectedIds }: {
  teams: { abbreviation: string; probability?: number; wins: number; games: number; id: string; add: () => void; odds?: number; book?: string; won?: boolean }[];
  canAdd: boolean; selectedIds: string[];
}) {
  return (
    <div style={{ padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>Sieger</div>
      <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>Team antippen, das gewinnen soll{teams[0]?.book ? ` · Quoten: ${teams[0].book}` : ""}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 8 }}>
        {teams.map((team) => {
          const added = selectedIds.includes(team.id);
          const rate = team.games ? team.wins / team.games : undefined;
          return (
            <button key={team.abbreviation} type="button" disabled={!canAdd || added} onClick={team.add}
              aria-label={`${team.abbreviation} gewinnt zum Schein hinzufügen`}
              title={!canAdd ? "Schein erst ab dem Vortag des Spiels" : undefined}
              style={{ minHeight: 44, borderRadius: 10, padding: "6px 8px", cursor: !canAdd || added ? "default" : "pointer", opacity: canAdd ? 1 : 0.45, textAlign: "left",
                border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(232, 179, 57,.15)" : C.soft, color: C.text, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <span style={{ display: "grid", gap: 2 }}>
                <b style={{ fontSize: 13 }}>{team.abbreviation}</b>
                <span style={{ fontSize: 10, color: C.muted }}>
                  {team.won !== undefined
                    ? <b style={{ color: team.won ? RESULT_GREEN : "#ff6b6b" }}>{team.won ? "✓ Gewonnen" : "✗ Verloren"}</b>
                    : team.probability !== undefined ? <>Prognose <b style={{ color: C.green }}>{pct(team.probability)}</b></> : "Keine Prognose"}
                  {rate !== undefined && <> · L{team.games}: <b style={{ color: rate >= 0.7 ? C.green : rate >= 0.5 ? C.orange : "#ff6b6b" }}>{team.wins}/{team.games}</b></>}
                </span>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {team.odds !== undefined && <b style={{ fontSize: 13, color: C.blue }} title={team.book}>{fmtOdds(team.odds)}</b>}
                {added ? <Check size={15} color={C.green} /> : <Plus size={15} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Handicap: Linie mit Vorzeichen eintragen (z. B. -4,5), daneben die Trefferquote. */
function HandicapRow({ team, expectedMargin, margins, idFor, add, canAdd, selectedIds, book, onSetOdds, actualMargin }: {
  team: string; expectedMargin?: number; margins: number[];
  idFor: (line: number) => string; add: (line: number) => void; canAdd: boolean; selectedIds: string[];
  book?: { line: number; odds?: number; name: string }; onSetOdds?: (id: string, odds: number) => void;
  actualMargin?: number;
}) {
  const signedLine = (n: number) => `${n > 0 ? "+" : ""}${fmtLine(n)}`;
  const [raw, setRaw] = useState(book ? signedLine(book.line) : "");
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (book && !touched) setRaw(signedLine(book.line)); }, [book?.line]); // eslint-disable-line react-hooks/exhaustive-deps
  const parsed = Number(raw.replace(",", ".").replace("−", "-").trim());
  const line = raw.trim() !== "" && raw.trim() !== "-" && raw.trim() !== "+" && Number.isFinite(parsed) ? parsed : undefined;
  const hits = line !== undefined && margins.length ? margins.filter((m) => m + line > 0).length : undefined;
  const added = line !== undefined && selectedIds.includes(idFor(line));
  const disabled = !canAdd || line === undefined || added;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>Handicap {team}</div>
        <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
          {expectedMargin !== undefined ? <>Prognose <b style={{ color: resultColor(actualMargin, expectedMargin) ?? C.green }}>{signed(expectedMargin)}</b></> : "Keine Prognose"}
          {actualMargin !== undefined && <> · Ergebnis <b style={{ color: resultColor(actualMargin, expectedMargin ?? 0) }}>{signed(actualMargin)}</b></>}
          {hits !== undefined && <> · L{margins.length}: <b style={{ color: hits / margins.length >= 0.7 ? C.green : hits / margins.length >= 0.5 ? C.orange : "#ff6b6b" }}>{hits}/{margins.length}</b></>}
        </div>
        {book && (
          <div style={{ fontSize: 11, color: C.muted, marginTop: 3, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 2 }}>
            <button type="button" onClick={() => { setRaw(signedLine(book.line)); setTouched(false); }} style={{ padding: 0, border: 0, background: "none", color: line === book.line ? C.blue : C.muted, fontSize: 11, cursor: "pointer" }}>
              {book.name} <b style={{ color: C.text }}>{signedLine(book.line)}</b> @ <b style={{ color: C.text }}>{fmtOdds(book.odds)}</b>
            </button>
            {line === book.line && <ValueTag rate={hits !== undefined && margins.length ? hits / margins.length : undefined} odds={book.odds} />}
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
        <input
          inputMode="text"
          placeholder="z. B. -4,5"
          aria-label={`Handicap-Linie für ${team}`}
          value={raw}
          onChange={(e) => { setRaw(e.target.value.replace(/[^0-9,.+\-−]/g, "")); setTouched(true); }}
          style={{ width: 96, padding: "7px 6px", borderRadius: 8, border: `1px solid ${C.border}`, background: "#100607", color: C.text, fontSize: 14, fontWeight: 700, textAlign: "center" }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (line === undefined) return;
            add(line);
            if (book && line === book.line && book.odds) onSetOdds?.(idFor(line), book.odds);
          }}
          aria-label="Zum Schein hinzufügen"
          title={!canAdd ? "Schein erst ab dem Vortag des Spiels" : line === undefined ? "Erst eine Linie eintragen" : undefined}
          style={{ width: 32, height: 32, borderRadius: 99, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: !canAdd || line === undefined ? 0.4 : 1,
            border: `1px solid ${added ? C.green : C.border}`, background: added ? "rgba(232, 179, 57,.15)" : C.soft, color: added ? C.green : C.text }}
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
  const oddsPkg = useNbaOdds();
  const box = useFinalBoxscore(String(game.id), game.date);
  const scoreOf = (abbr: string) => box?.teamScores[abbr.toUpperCase()] ?? box?.teamScores[abbr];
  const gameOdds = findGameOdds(oddsPkg, home.abbreviation, away.abbreviation, game.date);
  // Betano (aus dem letzten Abruf im Analyse-Tab) hat Vorrang – dort wird gewettet
  const betano = findBetanoGame(useBetano(), home, away);
  const bTotal = betanoTotal(betano);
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
        actual: box ? box.total ?? ((scoreOf(home.abbreviation) ?? NaN) + (scoreOf(away.abbreviation) ?? NaN)) : undefined,
        ...(() => {
          const other = gameOdds?.total ? { line: gameOdds.total.line, over: gameOdds.total.over, under: gameOdds.total.under, name: gameOdds.total.book } : undefined;
          return bTotal ? { book: { ...bTotal, name: "Betano" }, alt: other } : { book: other };
        })(),
        idFor: (d, l) => `total-manual-${game.id}-${d}-${l}`,
        add: (direction, line) => {
          const hits = history.filter((v) => direction === "OVER" ? v >= line : v <= line).length;
          handlers.onAddCustomPick({
            id: `total-manual-${game.id}-${direction}-${line}`, gameId: game.id, gameLabel: label,
            type: "Gesamtpunkte", market: "TOTAL", name: `Gesamtpunkte ${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`, value: total, line, direction,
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
        actual: box ? scoreOf(team.abbreviation) : undefined,
        ...(() => { const b = betanoTeamTotal(betano, team); return b ? { book: { ...b, name: "Betano" } } : {}; })(),
        idFor: (d, l) => `manual-team-${game.id}-${team.abbreviation}-${d}-${l}`,
        add: (direction, line) => handlers.onAddTeamPick({ id: team.id, name: team.name, abbreviation: team.abbreviation }, direction, line, history),
      });
    });
    return rows;
  }, [game.id, total, projHome, projAway, homeRecent, awayRecent, gameOdds, box, betano]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sieger und Handicap: Siegchance aus der Spielprognose, Bilanz und Punktedifferenzen
  // aus den letzten 15 Spielen des jeweiligen Teams.
  const sides = ([[away, projAway, awayRecent, forecast?.awayWinProbability], [home, projHome, homeRecent, forecast?.homeWinProbability]] as const).map(([team, proj, recent, probability]) => {
    const other = team === home ? projAway : projHome;
    const margins = recent.slice(0, 15).map((g) => g.scored - g.allowed);
    return {
      team,
      probability: typeof probability === "number" && Number.isFinite(probability) ? probability : undefined,
      expectedMargin: proj && other ? proj.projectedPoints - other.projectedPoints : undefined,
      margins,
      wins: margins.filter((m) => m > 0).length,
    };
  });
  const marginOf = (abbr: string, otherAbbr: string) => {
    const a = scoreOf(abbr), b = scoreOf(otherAbbr);
    return a !== undefined && b !== undefined ? a - b : undefined;
  };
  const winnerTeams = sides.map((side) => ({
    won: (() => { const m = marginOf(side.team.abbreviation, (side.team === home ? away : home).abbreviation); return m === undefined ? undefined : m > 0; })(),
    odds: betanoWinner(betano, side.team) ?? (gameOdds?.ml ? (side.team === home ? gameOdds.ml.home : gameOdds.ml.away) : undefined),
    book: betanoWinner(betano, side.team) ? "Betano" : gameOdds?.ml?.book,
    abbreviation: side.team.abbreviation,
    probability: side.probability,
    wins: side.wins,
    games: side.margins.length,
    id: `winner-${game.id}-${side.team.abbreviation}`,
    add: () => {
      const odds = betanoWinner(betano, side.team) ?? (gameOdds?.ml ? (side.team === home ? gameOdds.ml.home : gameOdds.ml.away) : undefined);
      if (odds) handlers.onSetOdds?.(`winner-${game.id}-${side.team.abbreviation}`, odds);
      handlers.onAddCustomPick({
      id: `winner-${game.id}-${side.team.abbreviation}`, gameId: game.id, gameLabel: label,
      teamAbbreviation: side.team.abbreviation, type: "Team", market: "WINNER", name: side.team.abbreviation,
      value: side.probability !== undefined ? (side.probability <= 1 ? side.probability * 100 : side.probability) : 0,
      line: 0, direction: "SIEG",
      quality: side.margins.length >= 12 ? "high" : side.margins.length >= 7 ? "medium" : side.margins.length >= 5 ? "low" : "unknown",
      hitRate: side.margins.length ? side.wins / side.margins.length : undefined,
      sampleSize: side.margins.length, recentValues: side.margins.map((m) => (m > 0 ? 1 : 0)),
    });
    },
  }));

  const players = useMemo(
    () => [...(forecast?.playerProjections ?? [])]
      .filter((p) => p.injury?.status !== "OUT")
      .sort((a, b) => playerValue(b, market) - playerValue(a, market)),
    [forecast, market]
  );
  const visiblePlayers = showAll ? players : players.slice(0, 10);
  const marketCode = market === "points" ? "PTS" : market === "rebounds" ? "REB" : market === "threes" ? "3PM" : "AST";

  const playerRows: Row[] = visiblePlayers.map((p) => ({
    key: `${p.id}-${market}`,
    label: p.playerName,
    sub: `${p.teamAbbreviation} · ${marketCode}${p.expectedMinutes ? ` · ~${Math.round(p.expectedMinutes)} Min.` : ""}`,
    value: playerValue(p, market),
    history: playerHistory(p, market),
    idFor: (d, l) => `manual-player-${game.id}-${p.id}-${marketCode}-${d}-${l}-all`,
    add: (direction, line) => handlers.onAddPlayerPick(String(p.id), market, direction, line),
    onOpen: handlers.onOpenPlayer ? () => handlers.onOpenPlayer?.({ id: String(p.id), name: p.playerName }) : undefined,
    actual: (() => {
      if (!box) return undefined;
      const bp = box.players.find((x) => x.id === String(p.id)) ?? box.players.find((x) => x.name && normName(x.name) === normName(p.playerName));
      return bp ? bp[marketCode as "PTS" | "REB" | "AST" | "3PM"] : undefined;
    })(),
    ...(() => {
      const pl = findPlayerLine(gameOdds, p.playerName, p.teamAbbreviation, marketCode);
      const other = pl ? { line: pl.l, over: pl.o, under: pl.u, name: pl.b } : undefined;
      const bp = market === "points" ? betanoPlayerPoints(betano, p.playerName) : undefined;
      return bp ? { book: { ...bp, name: "Betano" }, alt: other } : { book: other };
    })(),
  }));

  const chip = (on: boolean) => ({ padding: "5px 10px", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? C.green : C.soft, color: on ? "#110607" : C.muted, fontWeight: 800, fontSize: 12, cursor: "pointer" });

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, minWidth: 0, color: C.text }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <strong style={{ fontSize: 14 }}>Prognosen zum Spiel</strong>
        <span style={{ fontSize: 11, color: C.muted }}>Linie eintragen → +</span>
      </div>
      <p style={{ margin: "4px 0 6px", fontSize: 11, color: C.muted }}>
        {gameOdds
          ? <>Echte Linien sind schon eingetragen (Teams: {gameOdds.ml?.book ?? gameOdds.total?.book ?? "–"}, Spieler: meist Pinnacle). Du kannst sie überschreiben. <b style={{ color: "#4fca83" }}>Value</b> heißt: Die Trefferquote der letzten Spiele liegt deutlich über der Chance, die in der Quote steckt.</>
          : <>Trag die Linie vom Wettanbieter ein. Ü/U wird automatisch vorgeschlagen (antippen zum Wechseln), daneben siehst du, wie oft die Linie in den letzten Spielen getroffen wurde.</>}
      </p>
      {!canAdd && <p style={{ margin: "0 0 6px", fontSize: 11, color: C.orange }}>Zum Schein hinzufügen geht erst ab dem Vortag des Spiels.</p>}

      <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, marginTop: 8, letterSpacing: 1 }}>TEAMS & GESAMT</div>
      {teamRows.map((row) => <InputRow key={row.key} row={row} canAdd={canAdd} selectedIds={selectedIds} onSetOdds={handlers.onSetOdds} />)}
      <WinnerRow teams={winnerTeams} canAdd={canAdd} selectedIds={selectedIds} />
      {sides.map((side) => (
        <HandicapRow
          key={`handicap-${side.team.abbreviation}`}
          team={side.team.abbreviation}
          expectedMargin={side.expectedMargin}
          margins={side.margins}
          canAdd={canAdd}
          selectedIds={selectedIds}
          idFor={(line) => `handicap-${game.id}-${side.team.abbreviation}-${line}`}
          onSetOdds={handlers.onSetOdds}
          actualMargin={marginOf(side.team.abbreviation, (side.team === home ? away : home).abbreviation)}
          book={betanoSpread(betano, side.team) ? { ...betanoSpread(betano, side.team)!, name: "Betano" } : gameOdds?.spread ? (side.team === home
            ? { line: gameOdds.spread.home, odds: gameOdds.spread.homeOdds, name: gameOdds.spread.book }
            : { line: gameOdds.spread.away, odds: gameOdds.spread.awayOdds, name: gameOdds.spread.book }) : undefined}
          add={(line) => {
            const hits = side.margins.filter((m) => m + line > 0).length;
            handlers.onAddCustomPick({
              id: `handicap-${game.id}-${side.team.abbreviation}-${line}`, gameId: game.id, gameLabel: label,
              teamAbbreviation: side.team.abbreviation, type: "Team", market: "HANDICAP", name: side.team.abbreviation,
              value: side.expectedMargin ?? 0, line, direction: "HANDICAP",
              quality: side.margins.length >= 12 ? "high" : side.margins.length >= 7 ? "medium" : side.margins.length >= 5 ? "low" : "unknown",
              hitRate: side.margins.length ? hits / side.margins.length : undefined,
              sampleSize: side.margins.length, recentValues: side.margins,
            });
          }}
        />
      ))}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: 1 }}>SPIELER</span>
        <div style={{ display: "flex", gap: 5 }}>
          {([["points", "Punkte"], ["rebounds", "Rebounds"], ["assists", "Assists"], ["threes", "Dreier"]] as const).map(([k, l]) => (
            <button type="button" key={k} style={chip(market === k)} onClick={() => setMarket(k)}>{l}</button>
          ))}
        </div>
      </div>
      {playerRows.length === 0
        ? <p style={{ fontSize: 12, color: C.muted, margin: "8px 0 0" }}>Für dieses Spiel gibt es noch keine Spieler-Prognosen.</p>
        : playerRows.map((row) => <InputRow key={row.key} row={row} canAdd={canAdd} selectedIds={selectedIds} onSetOdds={handlers.onSetOdds} />)}
      {players.length > 10 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} style={{ marginTop: 8, border: 0, background: "none", color: C.green, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 2 }}>
          {showAll ? "Weniger anzeigen" : `Alle ${players.length} Spieler anzeigen`}
        </button>
      )}
      {market !== "points" && <p style={{ margin: "8px 0 0", fontSize: 10, color: C.muted }}>Bei Rebounds, Assists und Dreiern ist die Prognose der Schnitt der letzten 15 Spiele.</p>}
    </section>
  );
}
