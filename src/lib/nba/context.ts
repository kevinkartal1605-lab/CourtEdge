/**
 * SPIELKONTEXT FÜR PROGNOSEN
 *
 * Ruhetage / Back-to-Back, Heim/Auswärts und die Umverteilung bei Ausfällen.
 * Alles hier ist reine Rechenlogik ohne Netzwerkzugriffe, damit es sich
 * einzeln prüfen lässt. provider.ts liefert die Daten und wendet das Ergebnis an.
 */

import type { InjuryStatus, ProjectionAdjustment, RestInfo, VenueSplit } from "./types";

/* ---------- DATUM: IMMER IN US-OSTKÜSTENZEIT ZÄHLEN ----------
 * ESPN liefert Anwurfzeiten in UTC. Ein Spiel am 30.11. um 19:30 Uhr in New York
 * steht dort als "2026-12-01T00:30Z". Wer das UTC-Datum nimmt, macht aus einem
 * Back-to-Back (29.11. + 30.11.) scheinbar einen Ruhetag dazwischen. Deshalb wird
 * jeder Zeitpunkt zuerst in den Kalendertag in America/New_York umgerechnet.
 */

const EASTERN_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Spieltag eines Zeitpunkts. Zusätzlich werden 6 Stunden abgezogen: NBA-Spiele
 * beginnen zwischen 12 und 22:30 Uhr Ostküstenzeit, damit landet auch ein
 * spätes Westküstenspiel, das nach Mitternacht endet, sicher auf seinem Spieltag.
 */
const DAY_SHIFT_MS = 6 * 60 * 60 * 1000;

export function easternDayKey(value: string | Date | undefined | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return EASTERN_FORMAT.format(new Date(date.getTime() - DAY_SHIFT_MS)); // "YYYY-MM-DD"
}

/** Anzahl Kalendertage von a nach b (beide "YYYY-MM-DD"). */
export function dayDiff(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/* ---------- RUHETAGE ---------- */

/**
 * Ruhetage vor einem Spiel. `teamGameDates` sind alle bekannten Spieltermine des
 * Teams (gespielte und geplante), egal in welcher Reihenfolge.
 */
export function computeRest(gameDate: string | undefined, teamGameDates: string[]): RestInfo {
  const gameDay = easternDayKey(gameDate);
  if (!gameDay) return { restDays: null, backToBack: false, threeInFour: false };

  const earlierDays = Array.from(new Set(
    teamGameDates
      .map((value) => easternDayKey(value))
      .filter((day): day is string => day !== null && day < gameDay)
  )).sort();

  const previous = earlierDays[earlierDays.length - 1];
  if (!previous) return { restDays: null, backToBack: false, threeInFour: false };

  const restDays = dayDiff(previous, gameDay) - 1;
  // Dieses Spiel plus mindestens zwei weitere in den drei Tagen davor.
  const gamesInWindow = earlierDays.filter((day) => dayDiff(day, gameDay) <= 3).length;

  return {
    restDays,
    backToBack: restDays === 0,
    threeInFour: gamesInWindow >= 2,
    lastGameDate: previous,
  };
}

/**
 * Effekt der Ruhetage auf Spieler-Statistiken.
 * Ligaweite Auswertungen zeigen bei Back-to-Backs rund 3–5 % weniger Punkte
 * (weniger Minuten, schlechtere Trefferquoten), Gegner auf Back-to-Back
 * verteidigen spürbar schlechter. Werte bewusst eher vorsichtig.
 */
export const REST_EFFECT = {
  ownBackToBack: -0.04,
  ownThreeInFour: -0.015, // zusätzlich zum Back-to-Back
  ownWellRested: 0.01, // 2+ freie Tage
  opponentBackToBack: 0.02,
  opponentThreeInFour: 0.01,
};

/** Team-Punkte: absolute Effekte in Punkten. */
// Saison-Test Teampunkte (Jan. 2027, 568 Team-Spiele): eigenes Back-to-Back kostet ~1,7 Pkt.,
// ein müder Gegner brachte messbar nichts (vorher +1,2).
export const TEAM_REST_POINTS = {
  ownBackToBack: -1.8,
  opponentBackToBack: 0,
};

export function restAdjustments(own: RestInfo | undefined, opponent: RestInfo | undefined): ProjectionAdjustment[] {
  const result: ProjectionAdjustment[] = [];
  if (own?.backToBack) {
    result.push({ kind: "rest", label: "Back-to-Back (gestern gespielt)", percent: REST_EFFECT.ownBackToBack * 100 });
    if (own.threeInFour) {
      result.push({ kind: "rest", label: "3. Spiel in 4 Tagen", percent: REST_EFFECT.ownThreeInFour * 100 });
    }
  } else if (own?.restDays !== null && own?.restDays !== undefined && own.restDays >= 2) {
    result.push({ kind: "rest", label: `${own.restDays} Ruhetage`, percent: REST_EFFECT.ownWellRested * 100 });
  }
  if (opponent?.backToBack) {
    result.push({
      kind: "opponent-rest",
      label: opponent.threeInFour ? "Gegner: Back-to-Back, 3. Spiel in 4 Tagen" : "Gegner auf Back-to-Back",
      percent: (REST_EFFECT.opponentBackToBack + (opponent.threeInFour ? REST_EFFECT.opponentThreeInFour : 0)) * 100,
    });
  }
  return result;
}

export function restLabel(rest: RestInfo | undefined): string {
  if (!rest || rest.restDays === null) return "–";
  if (rest.backToBack) return rest.threeInFour ? "B2B · 3 in 4" : "Back-to-Back";
  return rest.restDays === 1 ? "1 Ruhetag" : `${rest.restDays} Ruhetage`;
}

/* ---------- HEIM / AUSWÄRTS ---------- */

/** Ab wie vielen Spielen ein Split halb zählt (Schrumpfung gegen den Gesamtschnitt). */
const VENUE_PRIOR_GAMES = 15;

/**
 * Faktor für Heim- oder Auswärtsspiel aus den Saison-Splits.
 * Wenige Spiele werden stark zum Gesamtschnitt hin gezogen, damit 3 gute
 * Heimspiele nicht gleich +15 % bedeuten.
 */
export function venueFactor(
  split: VenueSplit | null | undefined,
  overall: number,
  stat: "points" | "rebounds" | "assists"
): number {
  if (!split || split.games < 3 || !(overall > 0)) return 1;
  const ratio = split[stat] / overall;
  if (!Number.isFinite(ratio)) return 1;
  const weight = split.games / (split.games + VENUE_PRIOR_GAMES);
  return clamp(1 + (ratio - 1) * weight, 0.94, 1.06);
}

/* ---------- VERLETZUNGEN ---------- */

/** Wahrscheinlichkeit bzw. Anteil, mit dem ein Spieler fehlt. */
export const MISS_FRACTION: Record<InjuryStatus, number> = {
  OUT: 1,
  DOUBTFUL: 0.85,
  QUESTIONABLE: 0.25,
  GTD: 0.25,
  PROBABLE: 0.05,
  AVAILABLE: 0,
};

/**
 * Gilt eine Meldung für dieses Spiel? Für spätere Spieltage zählt das
 * voraussichtliche Rückkehrdatum: Ist das Spiel danach, ist der Spieler
 * wahrscheinlich wieder da. Für heutige Spiele gilt immer der aktuelle Status.
 */
export function injuryAppliesToGame(
  returnDate: string | undefined,
  gameDate: string | undefined,
  now: Date = new Date()
): boolean {
  const gameDay = easternDayKey(gameDate);
  const today = easternDayKey(now);
  if (!returnDate || !gameDay || !today || gameDay <= today) return true;
  const returnDay = /^\d{4}-\d{2}-\d{2}/.exec(returnDate)?.[0];
  if (!returnDay) return true;
  return gameDay < returnDay;
}

/**
 * Wie viel eines Ausfalls steckt schon in den Durchschnitten der Mitspieler?
 * Fehlt ein Spieler schon seit Wochen, sind die letzten 5/10/15 Spiele der
 * Mitspieler bereits "ohne ihn" gespielt – dann darf man nicht noch einmal
 * draufrechnen. Das war der Hauptfehler früherer Versuche: der Ausfall wurde
 * doppelt gezählt.
 *
 * Gewichtung wie in der Spielerprognose: ~70 % aktuelle Form (5/10/15 Spiele
 * mit 50/30/20 %), ~30 % Saisonschnitt.
 */
export function absenceFreshness(
  missedRecent: number,
  missedSeason: number,
  teamGamesSeason: number
): number {
  const m = Math.max(0, missedRecent);
  const recentBaked =
    0.5 * Math.min(m, 5) / 5 +
    0.3 * Math.min(m, 10) / 10 +
    0.2 * Math.min(m, 15) / 15;
  const seasonBaked = teamGamesSeason > 0 ? clamp(missedSeason / teamGamesSeason, 0, 1) : 0;
  return clamp(1 - (0.7 * recentBaked + 0.3 * seasonBaked), 0, 1);
}

/* ---------- POSITIONEN ---------- */

type PositionGroup = "G" | "F" | "C";

export function positionGroups(position: string | undefined): Set<PositionGroup> {
  const groups = new Set<PositionGroup>();
  const value = String(position ?? "").toUpperCase();
  if (/G/.test(value)) groups.add("G");
  if (/F/.test(value)) groups.add("F");
  if (/C/.test(value)) groups.add("C");
  return groups;
}

function samePosition(a: Set<PositionGroup>, b: Set<PositionGroup>): boolean {
  for (const group of a) if (b.has(group)) return true;
  return false;
}

/* ---------- UMVERTEILUNG BEI AUSFÄLLEN ---------- */

export type TeamMember = {
  id: string;
  name: string;
  position?: string;
  /** Prognose ohne Ausfall-Umverteilung */
  points: number;
  rebounds: number;
  assists: number;
  minutes: number;
  /** 0 = sicher dabei, 1 = fällt sicher aus */
  missFraction: number;
  /** Nur für Ausfälle: Anteil, der noch NICHT in den Mitspieler-Schnitten steckt */
  freshness: number;
  status?: InjuryStatus;
};

export type Redistribution = {
  points: number;
  rebounds: number;
  assists: number;
  minutes: number;
  sources: { name: string; status?: InjuryStatus; points: number }[];
};

/**
 * Anteil der frei werdenden Produktion, den die Mitspieler auffangen.
 * Der Rest geht dem Team verloren (Ersatzspieler sind schwächer).
 * Minuten müssen komplett verteilt werden.
 */
// Saison-Test (Jan. 2027, ~2.900 Spieler-Spiele mit frischem Ausfall): Mit 80 % lagen
// die Mitspieler im Schnitt 0,7 Pkt. zu hoch; ~30 % trifft es ohne Verzerrung.
// Ein Star-Ausfall verteilt sich in der Praxis breit (Tempo, Ersatz-Minuten, Defense).
export const REDISTRIBUTION_SHARE = { points: 0.3, rebounds: 0.35, assists: 0.3 };
/**
 * Anteil der ausgefallenen Punkte, den das Team insgesamt verliert. Saison-Test: Teams mit frischen
 * Ausfällen (10–35 Pkt.) punkteten kaum schlechter als sonst – mit 20 % lag die Prognose im Schnitt
 * 1,3 Pkt. zu tief (Gesamtpunkte bis ~10 unter dem Markt), mit 5 % passt es.
 */
export const TEAM_LOSS_SHARE = 0.05;
/** Team-Punkte sinken höchstens um diesen Anteil ihrer Basis-Prognose. */
export const MAX_TEAM_LOSS_SHARE = 0.1;

const MAX_RELATIVE_GAIN = 0.3;
const MAX_MINUTES = 38;
/** Mehr als 12 Zusatzminuten bekommt in der Praxis kaum ein Spieler. */
const MAX_EXTRA_MINUTES = 12;
/** Minuten-Obergrenze, bis zu der ein Spieler "Luft" für mehr Einsatz hat. */
const MINUTES_ROOM_CEILING = 36;
const SAME_POSITION_WEIGHT = 1.6;

type Stat = "points" | "rebounds" | "assists";

/**
 * Verteilt die Produktion fehlender Spieler auf die Mitspieler – in zwei Schritten:
 *
 * 1. Minuten: gehen bevorzugt an Spieler mit Luft nach oben (Bankspieler mit
 *    18 Minuten bekommen mehr als ein Star mit 35) und an dieselbe Position.
 *    Jede Zusatzminute bringt die übliche Produktion pro Minute des Spielers.
 * 2. Rolle: Was dann noch fehlt (bis zum Auffang-Anteil), geht nach bisheriger
 *    Rolle – wer schon viel punktet, bekommt auch mehr Würfe.
 */
export function redistributeAbsences(members: TeamMember[]): {
  gains: Map<string, Redistribution>;
  vacatedPoints: number;
  /** Punkte, die das Team insgesamt verliert (Ausfall minus Aufgefangenes) */
  teamLoss: number;
} {
  const gains = new Map<string, Redistribution>();
  const absent = members.filter((member) => member.missFraction > 0 && member.freshness > 0);
  const entryFor = (id: string) => {
    const entry = gains.get(id) ?? { points: 0, rebounds: 0, assists: 0, minutes: 0, sources: [] };
    gains.set(id, entry);
    return entry;
  };

  let vacatedPoints = 0;

  for (const out of absent) {
    const share = out.missFraction * out.freshness;
    const vacated = {
      points: out.points * share,
      rebounds: out.rebounds * share,
      assists: out.assists * share,
      minutes: out.minutes * share,
    };
    if (vacated.points < 0.3 && vacated.minutes < 2) continue;
    vacatedPoints += vacated.points;

    const outGroups = positionGroups(out.position);
    const recipients = members.filter(
      (member) => member.id !== out.id && member.missFraction < 0.5 && member.minutes >= 8
    );
    if (recipients.length === 0) continue;
    const positionWeight = (member: TeamMember) =>
      samePosition(outGroups, positionGroups(member.position)) ? SAME_POSITION_WEIGHT : 1;

    // Schritt 1: Minuten nach freiem Spielraum
    const minuteWeights = recipients.map((member) => {
      const alreadyGained = gains.get(member.id)?.minutes ?? 0;
      const room = Math.max(0, MINUTES_ROOM_CEILING - member.minutes - alreadyGained);
      return room * positionWeight(member) * (1 - member.missFraction);
    });
    const minuteTotal = minuteWeights.reduce((sum, weight) => sum + weight, 0);
    const minutesGiven = recipients.map((_, index) =>
      minuteTotal > 0 ? vacated.minutes * (minuteWeights[index] / minuteTotal) : 0
    );

    const fromMinutes: Record<Stat, number[]> = { points: [], rebounds: [], assists: [] };
    (["points", "rebounds", "assists"] as Stat[]).forEach((stat) => {
      fromMinutes[stat] = recipients.map((member, index) =>
        member.minutes > 0 ? (member[stat] / member.minutes) * minutesGiven[index] : 0
      );
    });

    // Schritt 2: Rest nach Rolle
    (["points", "rebounds", "assists"] as Stat[]).forEach((stat) => {
      const target = vacated[stat] * REDISTRIBUTION_SHARE[stat];
      const viaMinutes = fromMinutes[stat].reduce((sum, value) => sum + value, 0);
      const leftover = Math.max(0, target - viaMinutes);
      const scale = viaMinutes > target && viaMinutes > 0 ? target / viaMinutes : 1;
      const roleWeights = recipients.map(
        (member) => Math.max(0, member[stat]) * positionWeight(member) * (1 - member.missFraction)
      );
      const roleTotal = roleWeights.reduce((sum, weight) => sum + weight, 0);

      recipients.forEach((member, index) => {
        const value =
          fromMinutes[stat][index] * scale +
          (roleTotal > 0 ? leftover * (roleWeights[index] / roleTotal) : 0);
        const entry = entryFor(member.id);
        entry[stat] += value;
        if (stat === "points" && value >= 0.05) {
          entry.sources.push({ name: out.name, status: out.status, points: value });
        }
      });
    });

    recipients.forEach((member, index) => {
      entryFor(member.id).minutes += minutesGiven[index];
    });
  }

  // Obergrenzen: max. +30 % (bzw. so viel, wie die Zusatzminuten hergeben) und 38 Minuten.
  let distributedPoints = 0;
  for (const member of members) {
    const entry = gains.get(member.id);
    if (!entry) continue;
    entry.minutes = Math.min(entry.minutes, MAX_EXTRA_MINUTES, Math.max(0, MAX_MINUTES - member.minutes));
    const perMinute = (stat: Stat) => (member.minutes > 0 ? member[stat] / member.minutes : 0);
    const cap = (stat: Stat) =>
      Math.max(0.5, member[stat] * MAX_RELATIVE_GAIN, perMinute(stat) * entry.minutes * 1.2);

    const capPoints = cap("points");
    if (entry.points > capPoints) {
      const scale = capPoints / entry.points;
      entry.sources = entry.sources.map((source) => ({ ...source, points: source.points * scale }));
      entry.points = capPoints;
    }
    entry.rebounds = Math.min(entry.rebounds, cap("rebounds"));
    entry.assists = Math.min(entry.assists, cap("assists"));
    distributedPoints += entry.points * (1 - member.missFraction);
  }

  const teamBase = members.reduce((sum, member) => sum + member.points * (1 - member.missFraction * member.freshness), 0) + vacatedPoints;
  // Das Team verliert nur einen kleinen Teil der Punkte: Die Stammspieler fangen ~30 % auf
  // (Saison-Test), den Rest holen Bankspieler mit neuen Minuten und das Tempo. Früher ergab
  // sich der Verlust aus „ausgefallen minus verteilt“ – mit dem kleineren Auffang-Anteil
  // wären die Teampunkte sonst viel zu tief (z. B. 92 statt ~105).
  void distributedPoints;
  const teamLoss = clamp(vacatedPoints * TEAM_LOSS_SHARE, 0, teamBase * MAX_TEAM_LOSS_SHARE);

  return { gains, vacatedPoints, teamLoss };
}

/* ---------- HILFSFUNKTIONEN ---------- */

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toLocaleString("de-DE")} %`;
}
