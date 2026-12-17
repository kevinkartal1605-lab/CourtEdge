/**
 * Automatische Auswertung von Sport-Tipps (Fußball, Eishockey, NFL).
 * Jeder Tipp trägt eine Regel ("spec"), z. B. Tore Gesamt > 2,5 = { all: [{ e: "T", op: ">", v: 2.5 }] }.
 * Nach Spielende berechnet der Server die Werte (vars) aus ESPN und prüft die Regel.
 *
 * Werte (vars):
 *  H / A / T / D          Heim, Gast, Gesamt, Differenz (Endstand inkl. Verlängerung)
 *  R*                     reguläre Spielzeit (Eishockey 3 Drittel, NFL 4 Viertel), z. B. RT, RD
 *  H1* / S2*              1. / 2. Halbzeit (Fußball: Halbzeiten, NFL: Viertel 1+2 / 3+4)
 *  P1*                    1. Drittel / 1. Viertel
 *  CH CA CT  YT           Ecken Heim/Gast/Gesamt, Gelbe Karten gesamt (Fußball)
 *  OT                     1 = Verlängerung, sonst 0
 *  P:<spielerId>:<stat>   Spielerwert aus dem Boxscore, z. B. P:12345:goals
 * Ausdrücke dürfen + und − verbinden, z. B. "H1T-S2T".
 */
export type Cond = { e: string; op: ">" | "<" | ">=" | "<=" | "=="; v: number };
export type Spec = { all: Cond[]; not?: boolean };
export type SettleSport = "soccer" | "nhl" | "nfl";

export type SettleLeg = { id: string; sport: SettleSport; league?: string; eventId: string; spec?: Spec };
export type LegResult = { state: "pre" | "in" | "post" | "unknown"; hit?: boolean; text?: string; score?: string };

export const sportKeyOf = (sport: string): SettleSport | undefined =>
  sport === "Fußball" ? "soccer" : sport === "Eishockey" ? "nhl" : sport === "NFL" ? "nfl" : undefined;

/** Ausdruck wie "H1T-S2T" oder "P:1:a+P:1:b" ausrechnen; undefined, wenn ein Wert fehlt */
export function evalExpr(e: string, vars: Record<string, number>): number | undefined {
  let total = 0;
  for (const m of e.matchAll(/([+-]?)([^+-]+)/g)) {
    const v = vars[m[2].trim()];
    if (v === undefined || !Number.isFinite(v)) return undefined;
    total += m[1] === "-" ? -v : v;
  }
  return total;
}

export function evalSpec(spec: Spec, vars: Record<string, number>): { hit: boolean; values: number[] } | undefined {
  const values: number[] = [];
  let ok = true;
  for (const c of spec.all) {
    const x = evalExpr(c.e, vars);
    if (x === undefined) return undefined;
    values.push(x);
    const pass = c.op === ">" ? x > c.v : c.op === "<" ? x < c.v : c.op === ">=" ? x >= c.v : c.op === "<=" ? x <= c.v : x === c.v;
    if (!pass) ok = false;
  }
  return { hit: spec.not ? !ok : ok, values };
}

/* ---------- Regel-Bausteine für die Märkte ---------- */
export const over = (e: string, v: number): Spec => ({ all: [{ e, op: ">", v }] });
export const under = (e: string, v: number): Spec => ({ all: [{ e, op: "<", v }] });
export const atLeast = (e: string, v: number): Spec => ({ all: [{ e, op: ">=", v }] });
export const equals = (e: string, v: number): Spec => ({ all: [{ e, op: "==", v }] });
export const both = (...specs: Spec[]): Spec => ({ all: specs.flatMap((s) => s.all) });
export const negate = (s: Spec): Spec => ({ ...s, not: !s.not });
/** Sieg Heim / Gast / Unentschieden für einen Bereich (""=gesamt, "R", "H1", "S2", "P1") */
export const homeWins = (scope = ""): Spec => over(`${scope}D`, 0);
export const awayWins = (scope = ""): Spec => under(`${scope}D`, 0);
export const draw = (scope = ""): Spec => equals(`${scope}D`, 0);

/* ---------- Regeln für Linien aus den Verlaufs-Diagrammen ---------- */
const TEAM_KEYS: Record<string, (home: boolean) => string> = {
  for: (h) => (h ? "H" : "A"), against: (h) => (h ? "A" : "H"), total: () => "T",
  p1: () => "P1T", q1: () => "P1T", ht: () => "H1T", h1: () => "H1T", corners: () => "CT",
};
/** Team-Linie (z. B. „Tore erzielt Über 2,5“) für das nächste Spiel des Teams */
export function teamLineSpec(key: string, isHome: boolean, dir: "OVER" | "UNDER", line: number): Spec | undefined {
  const f = TEAM_KEYS[key];
  if (!f) return undefined;
  return dir === "OVER" ? over(f(isHome), line) : under(f(isHome), line);
}

const PLAYER_KEYS: Record<SettleSport, Record<string, string[]>> = {
  nhl: { goals: ["goals"], assists: ["assists"], points: ["goals", "assists"] },
  soccer: { goals: ["totalGoals"], assists: ["goalAssists"], shots: ["totalShots"], sot: ["shotsOnTarget"], yellow: ["yellowCards"] },
  nfl: {
    passYds: ["passingYards"], passTd: ["passingTouchdowns"], cmp: ["completions"], int: ["interceptions"],
    rushYds: ["rushingYards"], rushAtt: ["rushingAttempts"], rushRec: ["rushingYards", "receivingYards"],
    rec: ["receptions"], recYds: ["receivingYards"], tgt: ["receivingTargets"], td: ["rushingTouchdowns", "receivingTouchdowns"],
  },
};
/** Spieler-Linie (z. B. „Über 0,5 Tore“) */
export function playerLineSpec(sport: SettleSport, playerId: string, key: string, dir: "OVER" | "UNDER", line: number): Spec | undefined {
  const keys = PLAYER_KEYS[sport][key];
  if (!keys) return undefined;
  const e = keys.map((k) => `P:${playerId}:${k}`).join("+");
  return dir === "OVER" ? over(e, line) : under(e, line);
}
