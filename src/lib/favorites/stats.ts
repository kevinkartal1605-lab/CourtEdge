/**
 * Welche ESPN-Werte zu welchem Markt gehören – für Favoriten-Lines und Benachrichtigungen.
 * names: Summe über die äußere Liste, innen jeweils die erste Bezeichnung, die ESPN liefert.
 */
export type FavSport = "nba" | "soccer" | "nhl" | "nfl";
export type StatDef = { label: string; unit: string; names: string[][]; /** Ja/Nein-Markt: Double-Double / Triple-Double */ special?: "dd" | "td" };

export const PLAYER_STATS: Record<FavSport, Record<string, StatDef>> = {
  nba: {
    points: { label: "Punkte", unit: "Punkte", names: [["points"]] },
    rebounds: { label: "Rebounds", unit: "Rebounds", names: [["totalRebounds", "rebounds"]] },
    assists: { label: "Assists", unit: "Assists", names: [["assists"]] },
    threes: { label: "Dreier", unit: "Dreier", names: [["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "threePointFieldGoalsMade"]] },
    pra: { label: "Pkt+Reb+Ast", unit: "Pkt+Reb+Ast", names: [["points"], ["totalRebounds", "rebounds"], ["assists"]] },
    dd: { label: "Double-Double", unit: "Double-Double", names: [], special: "dd" },
    td: { label: "Triple-Double", unit: "Triple-Double", names: [], special: "td" },
  },
  nhl: {
    points: { label: "Punkte", unit: "Punkte", names: [["points"]] },
    goals: { label: "Tore", unit: "Tore", names: [["goals"]] },
    assists: { label: "Assists", unit: "Assists", names: [["assists"]] },
    shots: { label: "Schüsse", unit: "Schüsse", names: [["shotsTotal", "shots"]] },
  },
  nfl: {
    passYds: { label: "Pass-Yards", unit: "Passing Yards", names: [["passingYards"]] },
    passTd: { label: "Pass-TDs", unit: "Passing TDs", names: [["passingTouchdowns"]] },
    cmp: { label: "Pässe angek.", unit: "angekommene Pässe", names: [["completions"]] },
    int: { label: "Interceptions", unit: "Interceptions", names: [["interceptions"]] },
    rushYds: { label: "Lauf-Yards", unit: "Rushing Yards", names: [["rushingYards"]] },
    rushAtt: { label: "Läufe", unit: "Läufe", names: [["rushingAttempts"]] },
    rushRec: { label: "Lauf+Fang-Yds", unit: "Rushing + Receiving Yards", names: [["rushingYards"], ["receivingYards"]] },
    rec: { label: "Catches", unit: "Catches", names: [["receptions"]] },
    recYds: { label: "Fang-Yards", unit: "Receiving Yards", names: [["receivingYards"]] },
    tgt: { label: "Anspiele", unit: "Anspiele", names: [["receivingTargets"]] },
    td: { label: "Touchdowns", unit: "Touchdowns", names: [["rushingTouchdowns"], ["receivingTouchdowns"]] },
  },
  soccer: {
    goals: { label: "Tore", unit: "Tore", names: [["totalGoals", "goals"]] },
    assists: { label: "Assists", unit: "Assists", names: [["goalAssists", "assists"]] },
    shots: { label: "Schüsse", unit: "Schüsse", names: [["totalShots", "shots"]] },
    sot: { label: "Aufs Tor", unit: "Schüsse aufs Tor", names: [["shotsOnTarget"]] },
    yellow: { label: "Gelbe", unit: "Gelbe Karten", names: [["yellowCards"]] },
  },
};

/** Team-Lines aus den Ergebnissen: erzielt, kassiert, gesamt */
export const TEAM_STATS: Record<string, StatDef> = {
  for: { label: "Erzielt", unit: "erzielt", names: [] },
  against: { label: "Kassiert", unit: "kassiert", names: [] },
  total: { label: "Gesamt", unit: "gesamt", names: [] },
};

/** Wert eines Markts aus einer Zeile Spielstatistik (Name → Zahl) */
export function statValue(stats: Record<string, number>, def: StatDef): number | null {
  if (def.special) {
    // Zweistellig in mindestens 2 (DD) bzw. 3 (TD) Kategorien → 1, sonst 0
    if (typeof stats.points !== "number") return null;
    const pick = (...names: string[]) => names.map((n) => stats[n]).find((v) => typeof v === "number") ?? 0;
    const cats = [pick("points"), pick("totalRebounds", "rebounds"), pick("assists"), pick("blocks"), pick("steals")].filter((v) => v >= 10).length;
    return cats >= (def.special === "dd" ? 2 : 3) ? 1 : 0;
  }
  let sum = 0;
  for (const alts of def.names) {
    const name = alts.find((n) => typeof stats[n] === "number");
    if (!name) return null;
    sum += stats[name];
  }
  return sum;
}

/** ESPN-Wert („5-10“, „1,234“, „12:30“) → Zahl (bei „x-y“ die erste) */
export function espnNumber(raw: unknown): number | null {
  if (typeof raw === "number") return raw;
  const s = String(raw ?? "").replace(/,/g, "").trim();
  if (!s || s === "-" || s === "--") return null;
  const m = s.match(/^-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export const ESPN_PATH: Record<FavSport, string> = { nba: "basketball/nba", nhl: "hockey/nhl", nfl: "football/nfl", soccer: "soccer" };
export const sportLabel: Record<FavSport, string> = { nba: "NBA", soccer: "Fußball", nhl: "Eishockey", nfl: "NFL" };

/** Text einer Line, z. B. „Über 21,5 Punkte“ oder „Double-Double: Ja“ */
export function lineText(f: { stat?: string; line?: number; dir?: "OVER" | "UNDER"; unit?: string }): string {
  if (f.stat === "dd" || f.stat === "td") return `${f.stat === "dd" ? "Double-Double" : "Triple-Double"}: ${f.dir === "UNDER" ? "Nein" : "Ja"}`;
  return `${f.dir === "UNDER" ? "Unter" : "Über"} ${(f.line ?? 0).toLocaleString("de-DE", { maximumFractionDigits: 1 })} ${f.unit ?? ""}`.trim();
}
