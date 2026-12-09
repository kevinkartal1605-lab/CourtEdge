/*
 * „Defense vs. Position“: Wie viele Punkte (und Dreier) erlaubt ein Team
 * Guards, Forwards und Centern – gemessen an dem, was diese Spieler sonst
 * in derselben Spielzeit machen?
 *
 * Für jedes der letzten Spiele des verteidigenden Teams werden die
 * Gegenspieler aus dem ESPN-Boxscore genommen (ab 15 Minuten). Erwartet wird
 * ihr Saisonschnitt pro Minute × gespielte Minuten – so zählt ein Bankspieler,
 * der wegen Ausfällen 35 Minuten spielt, nicht als „schwache Defense“.
 *
 * Reine Rechenfunktionen ohne Netzwerk – das Laden passiert in provider.ts.
 */

import type { PlayerSeasonStat, PositionDefense, PositionDefenseEntry, PositionGroup } from "./types";

export const POSITION_LABEL: Record<PositionGroup, string> = { G: "Guards", F: "Forwards", C: "Center" };

/** ESPN-Positionen („PG“, „SG“, „G“, „SF“, „F“, „G-F“, „F-C“, „C“) auf G/F/C abbilden. */
export function positionGroup(position?: string): PositionGroup | undefined {
  const first = String(position ?? "").toUpperCase().split(/[-/ ]/)[0];
  if (!first) return undefined;
  if (first === "C") return "C";
  if (first.endsWith("G")) return "G";
  if (first.endsWith("F")) return "F";
  return undefined;
}

/** Ein Spieler aus einem Boxscore */
export type BoxPlayer = {
  playerId: string; playerName: string; position?: string; minutes: number; points: number;
  threeMade: number; threeAttempted: number; fieldGoalsAttempted: number;
};
export type BoxTeam = { teamId: string; abbreviation: string; players: BoxPlayer[] };
export type BoxGame = { gameId: string; date: string; teams: BoxTeam[] };

const asArray = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const pair = (value: unknown): [number, number] => {
  const [made, attempted] = String(value ?? "").split("-").map(Number);
  return [Number.isFinite(made) ? made : 0, Number.isFinite(attempted) ? attempted : 0];
};

/** Boxscore aus der ESPN-Antwort von /summary auf das Nötigste verkleinern. */
export function parseBoxGame(gameId: string, data: any): BoxGame | null {
  const date = String(data?.header?.competitions?.[0]?.date ?? "");
  const teams: BoxTeam[] = [];
  for (const block of asArray(data?.boxscore?.players)) {
    const players: BoxPlayer[] = [];
    for (const category of asArray(block?.statistics)) {
      const keys = asArray(category?.keys).map(String);
      const idx = (key: string) => keys.indexOf(key);
      for (const row of asArray(category?.athletes)) {
        const stats = asArray(row?.stats);
        if (row?.didNotPlay || !stats.length) continue;
        const [, fga] = pair(stats[idx("fieldGoalsMade-fieldGoalsAttempted")]);
        const [threeMade, threeAttempted] = pair(stats[idx("threePointFieldGoalsMade-threePointFieldGoalsAttempted")]);
        players.push({
          playerId: String(row?.athlete?.id ?? ""),
          playerName: String(row?.athlete?.displayName ?? ""),
          position: row?.athlete?.position?.abbreviation,
          minutes: num(stats[idx("minutes")]),
          points: num(stats[idx("points")]),
          threeMade, threeAttempted, fieldGoalsAttempted: fga,
        });
      }
    }
    teams.push({ teamId: String(block?.team?.id ?? ""), abbreviation: String(block?.team?.abbreviation ?? "").toUpperCase(), players });
  }
  return teams.length === 2 ? { gameId, date, teams } : null;
}

const MIN_MINUTES = 15;
/** Stichprobe, bei der die gemessene Abweichung zur Hälfte zählt */
const SHRINK = 25;

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Defense vs. Position für ein Team aus seinen letzten Boxscores.
 * `seasonById` liefert die Saisonwerte der Gegenspieler (ligaweit).
 */
export function buildPositionDefense(
  defenseTeamId: string,
  defenseAbbreviation: string,
  games: BoxGame[],
  seasonById: Map<string, PlayerSeasonStat>
): PositionDefense[] {
  const byGroup: Record<PositionGroup, PositionDefenseEntry[]> = { G: [], F: [], C: [] };
  const newestFirst = [...games].sort((a, b) => b.date.localeCompare(a.date));

  for (const game of newestFirst) {
    const opponent = game.teams.find((team) => team.teamId !== defenseTeamId);
    if (!opponent) continue;
    for (const player of opponent.players) {
      if (player.minutes < MIN_MINUTES) continue;
      const season = seasonById.get(player.playerId);
      if (!season || season.minutesPerGame < 8 || season.gamesPlayed < 3) continue;
      const group = positionGroup(player.position) ?? positionGroup(season.position);
      if (!group) continue;
      // Pro-Minute-Erwartung, Minuten aber höchstens 1,5-fach seines Schnitts
      const minutes = Math.min(player.minutes, season.minutesPerGame * 1.5);
      const scale = minutes / season.minutesPerGame;
      const threeA = season.threePointersAttemptedPerGame;
      const threeM = season.threePointersMadePerGame;
      byGroup[group].push({
        playerId: player.playerId,
        playerName: player.playerName,
        teamAbbreviation: opponent.abbreviation,
        date: game.date,
        minutes: player.minutes,
        points: player.points,
        expectedPoints: round1(season.pointsPerGame * scale),
        seasonPoints: round1(season.pointsPerGame),
        threeMade: player.threeMade,
        threeAttempted: player.threeAttempted,
        expectedThreeMade: threeM === undefined ? undefined : round1(threeM * scale),
        expectedThreeAttempted: threeA === undefined ? undefined : round1(threeA * scale),
      });
    }
  }

  return (Object.keys(byGroup) as PositionGroup[]).map((group) => {
    const entries = byGroup[group];
    const sample = entries.length;
    const points = entries.reduce((sum, e) => sum + e.points, 0);
    const expected = entries.reduce((sum, e) => sum + e.expectedPoints, 0);
    const raw = expected > 0 ? points / expected : 1;
    const factor = Math.min(1.1, Math.max(0.9, 1 + (raw - 1) * (sample / (sample + SHRINK))));

    // Dreier nur von Spielern, die überhaupt werfen (≥ 1,5 Versuche im Schnitt)
    const shooters = entries.filter((e) => (e.expectedThreeAttempted ?? 0) >= 1.5 && e.expectedThreeMade !== undefined);
    const avg = (values: number[]) => (values.length ? round1(values.reduce((s, v) => s + v, 0) / values.length) : 0);

    return {
      defenseTeam: defenseAbbreviation,
      group,
      games: new Set(entries.map((e) => e.date)).size,
      sample,
      averagePoints: avg(entries.map((e) => e.points)),
      averageDelta: avg(entries.map((e) => e.points - e.expectedPoints)),
      overCount: entries.filter((e) => e.points > e.expectedPoints).length,
      factor: Math.round(factor * 1000) / 1000,
      three: shooters.length
        ? {
            attempted: avg(shooters.map((e) => e.threeAttempted)),
            made: avg(shooters.map((e) => e.threeMade)),
            expectedAttempted: avg(shooters.map((e) => e.expectedThreeAttempted ?? 0)),
            expectedMade: avg(shooters.map((e) => e.expectedThreeMade ?? 0)),
            overCount: shooters.filter((e) => e.threeMade > (e.expectedThreeMade ?? 0)).length,
            sample: shooters.length,
          }
        : null,
      entries: entries.slice(0, 12),
    };
  });
}
