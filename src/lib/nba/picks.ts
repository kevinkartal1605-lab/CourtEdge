import type {
  NbaGame,
  GameForecast,
  PlayerProjection,
  ProjectionAdjustment,
  TeamSeasonStat,
} from "./types";

/** Prognosewert eines Spielers für einen Markt (inkl. Ruhetage, Ausfälle, Heim/Auswärts). */

/** Dreier-Tipps (3PM) an/aus */
const DREIER_TIPPS = false;

export function projectedValue(
  player: PlayerProjection,
  market: "PTS" | "REB" | "AST"
): number {
  const value =
    market === "PTS"
      ? player.pointsLine
      : market === "REB"
        ? player.reboundsLine ?? player.reboundsLast15Average
        : player.assistsLine ?? player.assistsLast15Average;
  return Number.isFinite(value) ? value : 0;
}

export type BookmakerPlayerProp = {
  market: "PTS" | "REB" | "AST";
  line: number;
  overOdds?: number;
  underOdds?: number;
};

export type Pick = {
  id: string;
  /** Andere Sportarten: Markt („Punkte“, „Touchdown“), wenn name der Spielername ist */
  statLabel?: string;
  gameId: string;
  playerId?: string;
  teamAbbreviation?: string;
  gameLabel: string;
  type: "Spieler" | "Team" | "Gesamtpunkte";
  market?: "PTS" | "REB" | "AST" | "3PM" | "PRA" | "DD" | "TD" | "TEAM" | "TOTAL" | "WINNER" | "HANDICAP"
    /** Die meisten Punkte/Rebounds/Assists im Spiel */
    | "MOST_PTS" | "MOST_REB" | "MOST_AST";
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
  injuryStatus?: string;
  opponentFactor?: number;
  expectedMinutes?: number;
  /** Einflüsse auf die Prognose (Back-to-Back, Ausfälle, Heim/Auswärts …) */
  factors?: ProjectionAdjustment[];
  /** Geschätzte Trefferchance in Prozent (Modell + Markt kombiniert) */
  probability?: number;
  /** Faire Chance laut Buchmacher-Markt in Prozent (ohne Marge) */
  marketProbability?: number;
  /** Anzahl Buchmacher hinter der Marktlinie */
  marketBooks?: number;
  /** Beste US-Quote für diese Richtung – nur Orientierung, nicht Betano */
  marketPrice?: number;
  /** Reine Modell-Chance in Prozent (ohne Markt) */
  modelProbability?: number;
  /** Andere Sportart (Fußball/Eishockey/NFL) – dann gelten label/unitLabel statt der NBA-Märkte */
  sport?: "Fußball" | "Eishockey" | "NFL" | "BB EU";
  /** Auswahl als Text, z. B. „Über 5,5“ oder „Ja“ */
  label?: string;
  /** Einheit für Verlauf/Prognose, z. B. „Tore“ */
  unitLabel?: string;
  /** Ja/Nein-Markt: Verlauf 1/0 */
  binary?: boolean;
  /** Team-Logo (andere Sportarten) */
  teamLogo?: string;
  /** NBA-Abschnitt: q1–q4 (Viertel), h1/h2 (Halbzeit); ohne = ganzes Spiel */
  period?: "q1" | "q2" | "q3" | "q4" | "h1" | "h2";
  /** Sieger mit Unentschieden (3-Weg): Gleichstand = verloren; draw = Tipp auf Unentschieden */
  threeWay?: boolean; draw?: boolean;
};

/* MARKTLINIEN
 * Gibt es eine Konsens-Linie der Buchmacher, wird sie statt einer selbst
 * gesuchten Linie verwendet. Die Chance kombiniert unser Modell (Prognose +
 * typische Schwankung des Spielers) mit der fairen Marktchance: Der Markt liegt
 * meist näher an der Wahrheit als ein einzelnes Modell, deshalb zählt er stärker.
 */
export const MODEL_WEIGHT = 0.4;
/** Mindest-Vorsprung gegenüber dem Markt für einen Tipp (3 Prozentpunkte) */
export const MIN_MARKET_EDGE = 0.03;
/**
 * Weicht unser Modell um mehr als 25 Prozentpunkte vom Markt ab, fehlt uns
 * vermutlich eine Information (Rolle, Minuten, Verletzung) – dann ist das ein
 * Warnsignal, kein Supertipp.
 */
export const MAX_MODEL_GAP = 0.25;

/** Standardnormalverteilung (Abramowitz & Stegun 7.1.26) */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/*
 * PUNKTE-VERTEILUNG
 * Saison-Test (Jan. 2027, ~4.400 Spieler-Spiele): Mit einer reinen Normalverteilung lagen
 * Tipps, die das Modell mit 80–90 % ansetzte, nur bei ~78 % echter Trefferquote. Grund:
 * schwache Spiele (Fouls, Blowout, früh angeschlagen) kommen öfter vor, als die Glocke
 * erlaubt. Jetzt: in ~10 % der Spiele ein „schwaches Spiel“ mit ca. halbem Schnitt,
 * sonst Normalverteilung mit 10 % mehr Schwankung. Danach passten die Chancen
 * (Tipps ab 75 %: erwartet 81 %, echt 83 %).
 */
export const WEAK_GAME_SHARE = 0.1;
export const WEAK_GAME_LEVEL = 0.5;
export const SPREAD_SCALE = 1.1;

/** Chance auf mehr als `line` Punkte (line = x,5 bzw. Schwelle − 0,5) */
export function pointsOverChance(line: number, mean: number, spread: number): number {
  const sd = Math.max(2.5, spread) * SPREAD_SCALE;
  const normal = 1 - normalCdf((line - mean) / sd);
  const weak = 1 - normalCdf((line - mean * WEAK_GAME_LEVEL) / Math.max(2.5, sd * 0.7));
  return (1 - WEAK_GAME_SHARE) * normal + WEAK_GAME_SHARE * weak;
}

/** Modell-Wahrscheinlichkeit für "mindestens line Punkte" */
export function modelOverProbability(player: PlayerProjection, line: number): number {
  const mean = player.pointsLine;
  const base = player.pointsSpread ?? 2 + 0.2 * Math.max(mean, 1);
  // Zusätzliche Unsicherheit (z. B. neue Rolle) obendrauf.
  const extra = Math.max(0, (player.uncertaintyRange ?? 2) - 2);
  const spread = Math.max(2.5, Math.sqrt(base * base + extra * extra));
  return pointsOverChance(line, mean, spread);
}

export function calculateMarketPick(player: PlayerProjection, gameId: string, gameLabel: string): Pick | null {
  const market = player.market;
  if (!market) return null;
  const modelOver = modelOverProbability(player, market.line);
  const over = MODEL_WEIGHT * modelOver + (1 - MODEL_WEIGHT) * market.overProbability;
  const isOver = over >= 0.5;
  const chance = isOver ? over : 1 - over;
  const fair = isOver ? market.overProbability : 1 - market.overProbability;
  const history = (player.recentGames ?? []).map((game) => game.points).filter((v) => Number.isFinite(v) && v >= 0).slice(0, 15);
  const hits = history.filter((v) => (isOver ? v >= market.line : v <= market.line)).length;
  return {
    id: `market-${gameId}-${player.id}-PTS`,
    gameId, gameLabel, playerId: String(player.id), teamAbbreviation: player.teamAbbreviation, type: "Spieler", market: "PTS", name: player.playerName,
    value: player.pointsLine, line: market.line,
    direction: chance - fair >= MIN_MARKET_EDGE ? (isOver ? "OVER" : "UNDER") : "KEIN TIPP",
    quality: player.dataQuality ?? "unknown",
    uncertainty: player.uncertaintyRange, trend: player.trend,
    playerImage: getPlayerImage(player),
    hitRate: history.length ? hits / history.length : undefined,
    sampleSize: history.length, recentValues: history,
    injuryStatus: player.injury?.status,
    opponentFactor: player.opponentDefenseFactor,
    expectedMinutes: player.expectedMinutes,
    factors: player.adjustments,
    probability: Math.round(chance * 1000) / 10,
    marketProbability: Math.round(fair * 1000) / 10,
    marketBooks: market.books,
    marketPrice: isOver ? market.bestOver : market.bestUnder,
    modelProbability: Math.round((isOver ? modelOver : 1 - modelOver) * 1000) / 10,
  };
}

export const MIN_HIT_RATE = 0.65;
export const LINE_RANGE = 10;
export const LINE_STEP = 0.5;

export function qualityScore(pick: Pick) {
  if (pick.quality === "high") return 3;
  if (pick.quality === "medium") return 2;
  if (pick.quality === "low") return 1;
  return 0;
}

export function roundLine(value: number) {
  return Math.round(value * 2) / 2;
}

export function getPlayerImage(player: PlayerProjection): string {
  // Dieselbe ESPN-Headshot-Quelle wie in der bestehenden Spieleransicht.
  return `https://a.espncdn.com/i/headshots/nba/players/full/${player.id}.png`;
}

/* DATUMSFILTER: HEUTE UND MORGEN IN DEUTSCHER ZEIT */

export function getGermanDateKey(date: Date): string {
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

export function isTodayOrTomorrow(value: string | undefined): boolean {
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

export function requiredHitRate(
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

/**
 * Linie, die ein Buchmacher ungefähr ansetzt: knapp unter dem üblichen Wert,
 * immer x,5 (z. B. Schnitt 19,9 → 19,5).
 */
export function typicalLine(usual: number): number {
  return Math.max(0.5, Math.floor(usual) + 0.5);
}

/** Üblicher Wert eines Spielers: Mitte aus Saisonschnitt und jüngerer Form. */
function usualValue(player: PlayerProjection, market: "PTS" | "REB" | "AST"): number | undefined {
  const [season, recent] = market === "PTS"
    ? [player.seasonAverage, player.last10Average]
    : market === "REB"
      ? [player.reboundsSeasonAverage, player.reboundsLast15Average]
      : [player.assistsSeasonAverage, player.assistsLast15Average];
  const values = [season, recent].filter((v) => Number.isFinite(v) && v > 0);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

export function calculateHistoricalPick(
  history: number[],
  forecast: number,
  uncertainty?: number,
  allowUnder = true,
  preferredDirection?: "OVER" | "UNDER",
  /** Höchste Linie, die ein Buchmacher realistisch anbietet (siehe typicalLine) */
  maxLine?: number,
  /** Niedrigste Linie für Über-Tipps – darunter gibt es kaum noch eine Quote */
  minOverLine?: number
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
    // Linien weit über dem Üblichen gibt es bei keinem Anbieter
    // („Embiid Unter 26,5“ bei 20 Punkten Schnitt) – nicht vorschlagen.
    if (maxLine !== undefined && line > maxLine) continue;

    let overHits = 0;
    let underHits = 0;

    values.forEach((actual) => {
      if (actual >= line) overHits++;
      if (actual <= line) underHits++;
    });

    const overRate = overHits / sampleSize;
    const underRate = underHits / sampleSize;

    const overAllowed = minOverLine === undefined || line >= minOverLine;
    if (overAllowed && overRate >= minimumRate && (!preferredDirection || preferredDirection === "OVER")) {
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

  // Buchmacher-Linien sind immer x.5. "Über 9" (>= 9) ist dasselbe wie
  // "Über 8.5", "Unter 4" (<= 4) dasselbe wie "Unter 4.5" – Trefferquote bleibt gleich.
  const bettableLine = Number.isInteger(best.line)
    ? best.direction === "OVER" ? Math.max(0.5, best.line - 0.5) : Math.min(best.line + 0.5, maxLine ?? Infinity)
    : best.line;

  return {
    line: bettableLine,
    direction: best.direction,
    hitRate: best.hitRate,
    sampleSize,
  };
}

export function calculateBookmakerPlayerPick(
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
  const projection = projectedValue(player, market);

  return {
    id: `bet365-${gameId}-${player.id}-${market}-${direction}-${line}`,
    gameId, gameLabel, playerId: String(player.id), teamAbbreviation: player.teamAbbreviation, type: "Spieler", market, name: player.playerName,
    value: projection, line, direction, odds, bookmaker: "Bet365",
    quality: player.dataQuality ?? "unknown",
    uncertainty: player.uncertaintyRange, trend: player.trend,
    playerImage: getPlayerImage(player), hitRate,
    sampleSize: history.length, recentValues: history,
    injuryStatus: player.injury?.status,
    opponentFactor: player.opponentDefenseFactor,
    expectedMinutes: player.expectedMinutes,
    factors: player.adjustments,
  };
}

/**
 * Gemeinsame Trefferregel für den Verlauf eines Tipps.
 * Punkte & Co.: OVER ab Erreichen der Linie, UNDER bis zur Linie.
 * Sieger, Double-/Triple-Double: Verlaufswerte sind 1 (ja) / 0 (nein) – getroffen
 * nur bei „ja“ (OVER) bzw. „nein“ (UNDER), unabhängig von der Linie.
 * (Früher war die Linie hier 0, dadurch zählte auch „nein“ als Treffer.)
 */
export function pickHit(pick: { market?: string; direction: string; line: number }, value: number): boolean {
  // Sieger: Verlauf ist 1 (Sieg) / 0 (Niederlage) – mit Linie 0 zählte sonst jede Niederlage
  if (pick.market === "WINNER") return value >= 1;
  // Handicap: Verlauf = Punktedifferenz aus Sicht des Teams (Sieg +, Niederlage −).
  // Linie +11,5 heißt: Treffer, solange das Team mit höchstens 11 Punkten verliert.
  if (pick.market === "HANDICAP") return value + pick.line > 0;
  if (pick.market === "DD" || pick.market === "TD") {
    const yes = value >= 1;
    return pick.direction === "UNDER" ? !yes : yes;
  }
  return pick.direction === "UNDER" ? value <= pick.line : value >= pick.line;
}

export function calculateMilestonePick(player: PlayerProjection, gameId: string, gameLabel: string, market: "DD" | "TD"): Pick {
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
    gameId, gameLabel, playerId: String(player.id), teamAbbreviation: player.teamAbbreviation, type: "Spieler", name: player.playerName,
    value: hitRate === undefined ? 0 : hitRate * 100,
    // 0,5: „mindestens ein Double-Double“ – passt zu jeder Vergleichsregel (≥, =)
    line: 0.5, direction: hit ? "OVER" : "KEIN TIPP",
    market, quality: player.dataQuality ?? "unknown",
    uncertainty: player.uncertaintyRange, trend: player.trend,
    playerImage: getPlayerImage(player),
    hitRate, sampleSize, recentValues: history,
    injuryStatus: player.injury?.status,
  };
}

export function calculateTotalPick(
  home: NonNullable<GameForecast["teamPointsProjections"]>[number],
  away: NonNullable<GameForecast["teamPointsProjections"]>[number],
  gameId: string,
  gameLabel: string
): Pick {
  const value = home.projectedPoints + away.projectedPoints;
  const history = (home.recentPoints ?? []).slice(0, 15).map((points, index) => points + (away.recentPoints?.[index] ?? 0)).filter((n) => n > 0);
  const usual = typicalLine(value);
  const result = calculateHistoricalPick(history, value, undefined, true, undefined, usual + 2, usual - 8);
  return {
    id: `total-${gameId}`, gameId, gameLabel, type: "Gesamtpunkte",
    name: `Gesamtpunkte ${gameLabel.replace(" vs. ", " @ ")}`, value, line: result.line,
    direction: result.direction, market: "TOTAL",
    quality: result.sampleSize >= 12 ? "high" : result.sampleSize >= 7 ? "medium" : result.sampleSize >= 5 ? "low" : "unknown",
    hitRate: result.hitRate, sampleSize: result.sampleSize, recentValues: history,
  };
}

export function calculateTeamPick(
  team: NonNullable<GameForecast["teamPointsProjections"]>[number],
  gameId: string,
  gameLabel: string
): Pick {
  const history = team.recentPoints ?? [];

  const result = calculateHistoricalPick(
    history,
    team.projectedPoints,
    undefined,
    true,
    undefined,
    typicalLine(team.projectedPoints) + 1.5,
    typicalLine(team.projectedPoints) - 5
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
    factors: team.adjustments,
  };
}

/* AUTOMATISCHE KANDIDATEN (ohne manuelle Eingaben) */

export function buildAutoCandidates(
  relevantGames: NbaGame[],
  forecasts: GameForecast[],
  teamStats: TeamSeasonStat[] = []
): Pick[] {
  const gameMap = new Map(relevantGames.map((game) => [game.id, game]));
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
            if (String(prop.market) === "3PM") return; // Dreier-Tipps auf Wunsch raus
            if (typeof prop.overOdds === "number" && Number.isFinite(prop.overOdds)) {
              result.push(calculateBookmakerPlayerPick(player, forecast.gameId, gameLabel, prop.market, prop.line, "OVER", prop.overOdds));
            }
            if (typeof prop.underOdds === "number" && Number.isFinite(prop.underOdds) && String(prop.market) !== "3PM") {
              result.push(calculateBookmakerPlayerPick(player, forecast.gameId, gameLabel, prop.market, prop.line, "UNDER", prop.underOdds));
            }
          });
          // Punkte, Rebounds und Assists werden wieder aus den vorhandenen
          // Spielhistorien und Modellprognosen berechnet. Bet365-Props bleiben
          // zusätzlich verfügbar, falls der Anbieter sie tatsächlich liefert.
          type GameStat = PlayerProjection["recentGames"][number];
          const threesOf = (gameStat: GameStat) => Number((gameStat as { threePointersMadePerGame?: number }).threePointersMadePerGame ?? Number.NaN);
          // Dreier: Prognose aus den letzten 10 Spielen (mit etwas Gewicht auf den letzten 15)
          const threes = (player.recentGames ?? []).map(threesOf).filter((v) => Number.isFinite(v) && v >= 0);
          const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : Number.NaN);
          const threesForecast = 0.7 * avg(threes.slice(0, 10)) + 0.3 * avg(threes.slice(0, 15));
          const playerMarkets: { market: "PTS" | "REB" | "AST" | "3PM"; forecastValue: number; usual?: number; getValue: (gameStat: GameStat) => number }[] = [
            { market: "PTS", forecastValue: projectedValue(player, "PTS"), usual: usualValue(player, "PTS"), getValue: (gameStat) => gameStat.points },
            { market: "REB", forecastValue: projectedValue(player, "REB"), usual: usualValue(player, "REB"), getValue: (gameStat) => gameStat.rebounds },
            { market: "AST", forecastValue: projectedValue(player, "AST"), usual: usualValue(player, "AST"), getValue: (gameStat) => gameStat.assists },
            // Nur echte Dreierschützen (ab ca. 1,2 Dreiern im Schnitt) – sonst wären es nur „Über 0,5“-Tipps
            // Dreier-Tipps auf Wunsch wieder raus (DREIER_TIPPS = true schaltet sie ein)
            ...(DREIER_TIPPS && threes.length >= 5 && threesForecast >= 1.2
              ? [{ market: "3PM" as const, forecastValue: threesForecast, usual: avg(threes.slice(0, 15)), getValue: threesOf }]
              : []),
          ];
          // Punkte mit Marktlinie: nur die echte Buchmacher-Linie, keine erfundene.
          const marketPick = calculateMarketPick(player, forecast.gameId, gameLabel);
          if (marketPick) result.push(marketPick);

          playerMarkets.forEach(({ market, forecastValue, usual, getValue }) => {
            if (market === "PTS" && marketPick) return;
            const history = (player.recentGames ?? [])
              .map(getValue)
              .filter((value) => Number.isFinite(value) && value >= 0)
              .slice(0, 15);
            if (history.length < 5 || !Number.isFinite(forecastValue)) return;
            // Linie, die ein Buchmacher ungefähr ansetzt – Tipps nur in ihrer Nähe
            const usualLine = typicalLine(usual !== undefined && Number.isFinite(usual) ? usual : forecastValue);
            const historicalPick = calculateHistoricalPick(
              history,
              forecastValue,
              player.uncertaintyRange,
              true,
              undefined,
              usualLine + 1,
              typicalLine(usualLine - (market === "3PM" ? 1 : Math.max(2, usualLine * 0.3)))
            );
            if (historicalPick.direction === "KEIN TIPP") return;
            // Keine „Unter X Dreier“-Tipps – bei Dreiern nur Über
            if (market === "3PM" && historicalPick.direction === "UNDER") return;
            result.push({
              id: `model-${forecast.gameId}-${player.id}-${market}`,
              gameId: forecast.gameId,
              gameLabel,
              playerId: String(player.id), teamAbbreviation: player.teamAbbreviation,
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
              injuryStatus: player.injury?.status,
              opponentFactor: player.opponentDefenseFactor,
              expectedMinutes: player.expectedMinutes,
              factors: player.adjustments,
              ...(market === "PTS" ? (() => {
                const over = modelOverProbability(player, historicalPick.line);
                return { modelProbability: Math.round((historicalPick.direction === "UNDER" ? 1 - over : over) * 1000) / 10 };
              })() : {}),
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

  return result;
}
/* SMARTE TIPP-BEWERTUNG
 * Jeder Tipp bekommt einen Score von 0–100. Grundlage ist die gewichtete
 * Trefferquote (letzte 5 Spiele zählen am meisten), dazu kommen Abstand
 * Prognose ↔ Linie, Trend, Gegnerstärke, Datenqualität und Verletzungsstatus.
 */

export type ScoredPick = Pick & { score: number; reasons: string[] };

function hitRateInWindow(pick: Pick, size: number): number | undefined {
  const values = (pick.recentValues ?? [])
    .filter((value) => Number.isFinite(value) && value >= 0)
    .slice(0, size);
  if (values.length < Math.min(size, 3)) return undefined;
  if (pick.market === "WINNER" || pick.market === "DD" || pick.market === "TD") {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }
  const hits = values.filter((value) =>
    pick.direction === "UNDER" ? value <= pick.line : value >= pick.line
  ).length;
  return hits / values.length;
}

const BLOCKED_INJURIES = new Set(["OUT", "DOUBTFUL"]);
const SHAKY_INJURIES = new Set(["QUESTIONABLE", "GTD"]);

export function scorePick(pick: Pick): ScoredPick | null {
  if (pick.direction === "KEIN TIPP" || pick.direction === "HANDICAP") return null;
  if (pick.market === "TD") return null; // Triple-Doubles sind zu selten für Vorschläge
  // Rebounds/Assists bieten Kevins Buchmacher nicht an.
  if (pick.market === "REB" || pick.market === "AST") return null;
  if (pick.market === "PTS") {
    // Spieler mit echter Rolle; Linien ab 4,5 (z. B. „Über 5,5“ bei Rollenspielern)
    if ((pick.expectedMinutes ?? 0) < 15) return null;
    if (!Number.isFinite(pick.value) || pick.value < 5) return null;
    if (pick.line < 4.5) return null;
  }
  if (pick.injuryStatus && BLOCKED_INJURIES.has(pick.injuryStatus)) return null;
  if ((pick.sampleSize ?? 0) < 5) return null;

  if (pick.probability !== undefined && pick.marketProbability !== undefined) {
    return scoreMarketPick(pick);
  }

  const reasons: string[] = [];
  const l5 = hitRateInWindow(pick, 5);
  const l10 = hitRateInWindow(pick, 10);
  const l15 = hitRateInWindow(pick, 15) ?? pick.hitRate;
  if (l15 === undefined) return null;

  // Gewichtete Trefferquote: aktuelle Form zählt stärker.
  const hitWeighted =
    (l5 ?? l15) * 0.4 + (l10 ?? l15) * 0.3 + l15 * 0.3;
  // Punkte: Modell-Chance zählt 80 %, die Trefferquote 20 % (Saison-Test: reine
  // Trefferquoten überschätzen Serien – „7 von 10“ ist oft Zufall).
  const model = pick.market === "PTS" && pick.modelProbability !== undefined ? pick.modelProbability / 100 : undefined;
  const weighted = model !== undefined ? 0.2 * hitWeighted + 0.8 * model : hitWeighted;
  let score = weighted * 80;
  if (model !== undefined) reasons.push(`Chance ${Math.round(weighted * 100)} %`);

  if (l5 !== undefined && l5 >= 0.8) reasons.push(`${Math.round(l5 * 5)}/5 zuletzt getroffen`);
  reasons.push(`${Math.round(l15 * 100)} % in ${Math.min(15, pick.sampleSize ?? 15)} Spielen`);

  if (pick.market === "WINNER") {
    // Siegwahrscheinlichkeit von ESPN mit einrechnen.
    const probability = pick.value > 1 ? pick.value / 100 : pick.value;
    if (Number.isFinite(probability) && probability > 0) {
      score = score * 0.5 + probability * 80 * 0.5;
      reasons.push(`${Math.round(probability * 100)} % Siegchance`);
    }
  } else if (model === undefined && pick.market !== "DD" && pick.line > 0 && Number.isFinite(pick.value)) {
    // Puffer zwischen Prognose und Linie, relativ zur Schwankung.
    const sign = pick.direction === "UNDER" ? -1 : 1;
    const spread = Math.max(1, pick.uncertainty ?? pick.line * 0.15);
    const edge = ((pick.value - pick.line) * sign) / spread;
    const edgePoints = Math.max(-8, Math.min(8, edge * 6));
    score += edgePoints;
    if (edge >= 0.5) reasons.push(`Prognose ${pick.value.toFixed(1).replace(".", ",")} klar ${pick.direction === "UNDER" ? "unter" : "über"} Linie`);
    if (edge < -0.25) reasons.push("Prognose gegen die Richtung");
  }

  if (pick.trend && pick.direction !== "SIEG") {
    const aligned =
      (pick.trend === "up" && pick.direction === "OVER") ||
      (pick.trend === "down" && pick.direction === "UNDER");
    const against =
      (pick.trend === "up" && pick.direction === "UNDER") ||
      (pick.trend === "down" && pick.direction === "OVER");
    if (aligned) { score += 4; reasons.push("Trend passt"); }
    if (against) score -= 5;
  }

  if (pick.market === "PTS" && pick.opponentFactor !== undefined) {
    const soft = pick.opponentFactor - 1; // >0 = schwache Defense
    const sign = pick.direction === "UNDER" ? -1 : 1;
    score += soft * sign * 80;
    if (soft * sign >= 0.02) reasons.push("Gegner-Defense passt");
  }

  // Spielkontext als Begründung: Back-to-Back, fehlende Mitspieler, Heim/Auswärts.
  // Der Effekt steckt schon im Prognosewert (und damit im Puffer oben);
  // hier wird er nur sichtbar gemacht.
  const contextReason = strongestContextReason(pick);
  if (contextReason) reasons.splice(1, 0, contextReason);

  if (pick.quality === "high") score += 3;
  else if (pick.quality === "low") score -= 4;
  else if (pick.quality === "unknown") score -= 6;
  if ((pick.sampleSize ?? 0) < 10) score -= 4;

  if (pick.injuryStatus && SHAKY_INJURIES.has(pick.injuryStatus)) {
    score -= 10;
    reasons.push(`Achtung: ${pick.injuryStatus}`);
  }

  return {
    ...pick,
    score: Math.round(Math.max(0, Math.min(100, score))),
    reasons: reasons.slice(0, 3),
  };
}

/** Score für Tipps auf eine echte Marktlinie: Chance und Vorsprung zum Markt. */
function scoreMarketPick(pick: Pick): ScoredPick {
  const chance = (pick.probability as number) / 100;
  const fair = (pick.marketProbability as number) / 100;
  let score = 50 + (chance - 0.5) * 100 + (chance - fair) * 250;
  const reasons = [
    `Chance ${Math.round(chance * 100)} % – Markt ${Math.round(fair * 100)} %`,
    `Marktlinie ${pick.line.toFixed(1).replace(".", ",")} (${pick.marketBooks ?? 0} Buchmacher)`,
  ];
  const contextReason = strongestContextReason(pick);
  if (contextReason) reasons.splice(1, 0, contextReason);
  const modelGap = pick.modelProbability !== undefined ? Math.abs(pick.modelProbability / 100 - fair) : 0;
  if (modelGap > MAX_MODEL_GAP) {
    // Je größer der Abstand, desto wahrscheinlicher liegt unser Modell daneben.
    score = Math.min(score, 62) - (modelGap - MAX_MODEL_GAP) * 60;
    reasons.unshift("⚠ Modell weicht stark vom Markt ab – Rolle/Minuten prüfen");
  }
  if (pick.trend) {
    const aligned = (pick.trend === "up" && pick.direction === "OVER") || (pick.trend === "down" && pick.direction === "UNDER");
    const against = (pick.trend === "up" && pick.direction === "UNDER") || (pick.trend === "down" && pick.direction === "OVER");
    if (aligned) score += 3;
    if (against) score -= 3;
  }
  if (pick.quality === "low") score -= 4;
  else if (pick.quality === "unknown") score -= 6;
  if (pick.injuryStatus && SHAKY_INJURIES.has(pick.injuryStatus)) {
    score -= 10;
    reasons.push(`Achtung: ${pick.injuryStatus}`);
  }
  return { ...pick, score: Math.round(Math.max(0, Math.min(100, score))), reasons: reasons.slice(0, 3) };
}

function strongestContextReason(pick: Pick): string | undefined {
  // Die Einflüsse sind für Punkte berechnet (Spieler- und Team-Punkte).
  if (!pick.factors?.length || (pick.market !== "PTS" && pick.type !== "Team") || pick.market === "WINNER") return undefined;
  const sign = pick.direction === "UNDER" ? -1 : 1;
  const base = Math.max(1, pick.value);
  const relevant = pick.factors
    .filter((factor) => factor.kind !== "minutes" && factor.kind !== "team" && factor.kind !== "defense")
    .map((factor) => ({
      factor,
      // Wirkung in Punkten, positiv = spricht für die Tipp-Richtung
      effect: (factor.points ?? ((factor.percent ?? 0) / 100) * base) * sign,
    }))
    .filter((item) => item.effect >= Math.max(0.4, base * 0.02))
    .sort((a, b) => b.effect - a.effect);
  return relevant[0]?.factor.label;
}

export type SmartSelectionOptions = {
  size: number;
  maxPerGame?: number;
  minScore?: number;
  excludeIds?: string[];
  offset?: number;
};

/** Wählt die besten Tipps aus – max. ein Tipp pro Spieler, begrenzt pro Spiel. */
export function selectSmartPicks(picks: Pick[], options: SmartSelectionOptions): ScoredPick[] {
  const { size, maxPerGame = 1, minScore = 0, excludeIds = [], offset = 0 } = options;
  const ranked = picks
    .map(scorePick)
    .filter((pick): pick is ScoredPick => pick !== null && pick.score >= minScore)
    .sort((a, b) => b.score - a.score);

  const fresh = ranked.filter((pick) => !excludeIds.includes(pick.id));
  const pool = fresh.length >= size ? fresh : ranked;
  // Beim Neu-Mischen etwas weiter unten in der Rangliste starten.
  const start = pool.length > size * 2 ? (offset * Math.ceil(size / 2)) % Math.max(1, pool.length - size) : 0;
  const ordered = [...pool.slice(start), ...pool.slice(0, start)];

  const perGame = new Map<string, number>();
  const usedSubjects = new Set<string>();
  const chosen: ScoredPick[] = [];

  for (const pick of ordered) {
    if (chosen.length >= size) break;
    const subject = pick.playerId ? `p-${pick.playerId}` : `${pick.gameId}-${pick.market}-${pick.teamAbbreviation ?? ""}`;
    if (usedSubjects.has(subject)) continue;
    if ((perGame.get(pick.gameId) ?? 0) >= maxPerGame) continue;
    usedSubjects.add(subject);
    perGame.set(pick.gameId, (perGame.get(pick.gameId) ?? 0) + 1);
    chosen.push(pick);
  }

  // Wenn zu wenige Spiele da sind, Begrenzung pro Spiel lockern.
  if (chosen.length < size && maxPerGame < 3) {
    return selectSmartPicks(picks, { ...options, maxPerGame: maxPerGame + 1 });
  }
  return chosen;
}

export const MARKET_LABELS: Record<string, string> = {
  PTS: "Punkte", REB: "Rebounds", AST: "Assists", "3PM": "Dreier", PRA: "Pkt+Reb+Ast", DD: "Double-Double",
  TD: "Triple-Double", TEAM: "Team-Punkte", TOTAL: "Gesamtpunkte", WINNER: "Sieg", HANDICAP: "Handicap",
};

export function describePick(pick: Pick): string {
  if (pick.market === "WINNER") return `${pick.name} gewinnt`;
  if (pick.market === "DD") return `${pick.name} Double-Double`;
  const market = MARKET_LABELS[pick.market ?? ""] ?? (pick.type === "Gesamtpunkte" ? "Gesamtpunkte" : "Punkte");
  const dir = pick.direction === "UNDER" ? "Unter" : "Über";
  const subject = pick.type === "Gesamtpunkte" ? pick.gameLabel : pick.name;
  return `${subject} ${dir} ${pick.line.toFixed(1).replace(".", ",")} ${market}`;
}


/** Anzeigename der Sportart (intern „BB EU“ → „BB Int.“) */
export function sportName(sport?: string): string {
  if (!sport) return "";
  return sport === "BB EU" ? "BB Int." : sport;
}

/**
 * Vollständiger Tipp-Text für Tipps anderer Sportarten – überall gleich:
 * „13+ Punkte“, „Über 2,5 Tore“, „Touchdown“, „Touchdown: Nein“, „Bayern -3,5“.
 * Bei Spieler-Tipps steht der Spieler in name, der Markt in statLabel, die Auswahl in label.
 */
export function sportPickText(pick: Pick): string {
  const label = (pick.label ?? "").trim();
  const st = pick.statLabel?.trim();
  if (!st) return label;
  if (!label || /^(ja|yes)$/i.test(label)) return st;
  if (/^(nein|no)$/i.test(label)) return `${st}: Nein`;
  if (label.toLowerCase().includes(st.toLowerCase())) return label;
  return `${label} ${st}`;
}

/** Ältere Torschützen-/Touchdown-Tipps haben als Namen nur den Markt – Spieler steckt in der Tipp-Id (us:…:scorer:Team:Spieler:…) */
export function pickTitle(pick: Pick): { name: string; stat?: string } {
  if (/^(Torschütze|Touchdown|2\+ Tore)$/.test(pick.name)) {
    const m = String(pick.id).match(/:(?:scorer|td|scorer2)[^:]*:[^:]*:([^:]+):/);
    if (m && m[1]) return { name: m[1], stat: pick.name };
  }
  return { name: pick.name, stat: pick.statLabel };
}
