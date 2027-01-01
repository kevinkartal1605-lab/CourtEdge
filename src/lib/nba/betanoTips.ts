/**
 * „Beste Tipps“ nur aus echten Betano-Linien: jede Linie, die Betano anbietet, wird mit unserem
 * Modell bewertet (halb Trefferquote, halb Prognose – wie im Analyse-Tab). Je Spieler/Markt bleibt
 * die beste Linie übrig. Ohne geladene Betano-Linien gibt es keine Tipps.
 */
import type { DashboardData, NbaGame, GameForecast, TeamSeasonStat } from "./types";
import { rateItems, type Item, type Row, type LineKind } from "../analyse/nba";

export type BetanoPropLite = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number;
  /** Viertel/Halbzeit (q1–q4, h1, h2) */
  period?: string };
export type BetanoEventLite = { league?: string; id: string; home: string; away: string; start: string; props: BetanoPropLite[] };

/** Betano-Linien eines oder mehrerer NBA-Spiele in das Analyse-Format bringen */
export function betanoItems(events: BetanoEventLite[]): Item[] {
  const map = new Map<string, Item>();
  for (const e of events.filter((x) => (x.league ?? "nba") === "nba")) for (const p of e.props) {
    const game = p.type === "game";
    // Gesamtpunkte haben kein Team – Spiel als Name, damit jedes Spiel eine eigene Gruppe bekommt
    const market = p.period ? `${p.period}_${p.market}` : p.market;
    const name = game ? (p.market === "total" || p.team === "Unentschieden" ? `${p.team === "Unentschieden" ? "Unentschieden " : ""}${e.home} - ${e.away}` : p.team) : p.player ?? "";
    const k = `${e.id}|${market}|${name}`;
    const it: Item = map.get(k) ?? { type: game ? "game" : "player", market, name, team: p.team, match: `${e.home} - ${e.away}`, lines: [] };
    if (!it.lines.some((l) => l.kind === p.kind && l.value === p.value)) it.lines.push({ kind: p.kind as LineKind, value: p.value, odds: p.odds });
    map.set(k, it);
  }
  return [...map.values()];
}

/** Alle bewerteten Linien + je Spieler/Markt die beste (lohnende Quote bevorzugt) */
export function rateBetano(events: BetanoEventLite[], data: Pick<DashboardData, "games" | "forecasts" | "teamStats">) {
  const { rows, missing } = rateItems(betanoItems(events), data as DashboardData);
  const seen = new Set<string>();
  // doppelte Linien raus (gleicher Schlüssel → React ließe beim Umschalten alte Zeilen stehen)
  const ok = rows.filter((r) => r.chance > 0 && !r.suspect && (seen.has(r.key) ? false : (seen.add(r.key), true)));
  const all = [...ok].sort((a, b) => b.chance - a.chance);
  return { best: bestOf(ok), all, missing };
}

/** Je Spieler/Markt die beste Linie (lohnende Quote bevorzugt) */
export function bestOf(rows: Row[]) {
  const byKey = new Map<string, Row[]>();
  for (const r of rows) byKey.set(r.itemKey, [...(byKey.get(r.itemKey) ?? []), r]);
  return [...byKey.values()]
    .map((list) => list.filter((r) => r.value >= 0).sort((a, b) => b.chance - a.chance)[0] ?? [...list].sort((a, b) => b.chance - a.chance)[0])
    .filter((r): r is Row => !!r)
    .sort((a, b) => b.chance - a.chance);
}

/** Beste Tipps für ein Spiel: nur Linien mit mind. 60 %, lohnender Quote und Quote ab 1,30, höchstens 8 */
export function betanoGameTips(event: BetanoEventLite, game: NbaGame, forecasts: GameForecast[], teamStats: TeamSeasonStat[]) {
  // erst die Linien ab 1,30 nehmen, dann je Spieler/Markt die beste – so kommt z. B. statt
  // „+7,5 Handicap zu 1,07“ die nächste Linie mit lohnender Quote
  const { all } = rateBetano([event], { games: [game], forecasts, teamStats });
  return bestOf(all.filter((r) => r.game.id === game.id && r.chance >= 0.6 && r.value >= 0 && r.odds >= 1.3)).slice(0, 8);
}
