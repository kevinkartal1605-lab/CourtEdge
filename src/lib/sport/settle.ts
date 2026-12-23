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
export type SettleSport = "soccer" | "nhl" | "nfl" | "bbeu";

export type SettleLeg = { id: string; sport: SettleSport; league?: string; eventId: string; spec?: Spec };
export type LegResult = { state: "pre" | "in" | "post" | "unknown"; hit?: boolean; void?: boolean; text?: string; score?: string; reason?: string };

export const sportKeyOf = (sport: string): SettleSport | undefined =>
  sport === "Fußball" ? "soccer" : sport === "Eishockey" ? "nhl" : sport === "NFL" ? "nfl" : sport === "BB EU" ? "bbeu" : undefined;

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
  bbeu: { pts: ["pts"], reb: ["reb"], ast: ["ast"], tpm: ["tpm"] },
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

/* ---------- Regel aus dem Tipp-Text (für ältere Tipps ohne gespeicherte Regel) ---------- */
type LegLike = { id: string; sport: string; label: string; matchLabel: string; market?: string; pick?: string };

const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
/** Passt ein Kürzel oder Name zu einem Teamnamen? (z. B. „NJ“ ↔ „New Jersey Devils“) */
function matchesTeam(text: string, team: string) {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  if (team.toLowerCase().startsWith(t) || t.startsWith(team.toLowerCase())) return true;
  const w = words(team);
  const initials = w.map((x) => x[0]).join("");
  return initials.startsWith(t.replace(/[^a-z]/g, "")) || w.some((x) => x.length > 3 && t.includes(x));
}

export function specFromLeg(leg: LegLike): Spec | undefined {
  const cut = leg.label.lastIndexOf(": ");
  const market = (leg.market ?? (cut > 0 ? leg.label.slice(0, cut) : leg.label)).trim();
  const pick = (leg.pick ?? (cut > 0 ? leg.label.slice(cut + 2) : "")).trim();
  const soccer = leg.sport === "Fußball";
  const [first, second] = soccer ? leg.matchLabel.split(" – ") : leg.matchLabel.split(" @ ");
  const home = soccer ? first : second, away = soccer ? second : first;
  if (!home || !away) return undefined;

  // Spieler: Torschütze / Touchdown
  const pid = leg.id.match(/:(?:scorer|td):(\d+)/)?.[1];
  if (pid) return leg.sport === "NFL" ? playerLineSpec("nfl", pid, "td", "OVER", 0.5) : atLeast(`P:${pid}:goals`, 1);

  const side = market.startsWith(home) ? "H" : market.startsWith(away) ? "A" : undefined;
  const scope = /1\. (Drittel|Viertel)/.test(market) ? "P1" : /1\. Halbzeit/.test(market) ? "H1" : /2\. Halbzeit/.test(market) ? "S2" : /reguläre Spielzeit/.test(market) ? "R" : "";
  const yes = /^ja$/i.test(pick), no = /^nein$/i.test(pick);
  const yn = (s: Spec) => (yes ? s : no ? negate(s) : undefined);
  const num = (s: string) => Number(s.replace(/\s/g, "").replace("−", "-").replace(",", "."));

  // Über / Unter
  const ou = pick.match(/^(Über|Unter)\s+([\d.,]+)/);
  if (ou) {
    const line = num(ou[2]);
    const metric = /Ecken/.test(market) ? (side ? `C${side}` : "CT") : /Gelbe Karten/.test(market) ? "YT" : `${scope}${side ?? "T"}`;
    return ou[1] === "Über" ? over(metric, line) : under(metric, line);
  }
  // Ja / Nein
  const btts = market.match(/^Beide Teams treffen(?: (\d)\+ Tore)?/);
  if (btts) { const n = Number(btts[1] ?? 1); return yn(both(atLeast(`${scope}H`, n), atLeast(`${scope}A`, n))); }
  if (/zu Null$/.test(market) && side) return yn(equals(side === "H" ? "A" : "H", 0));
  if (/^Tor in beiden Halbzeiten/.test(market)) return yn(both(atLeast("H1T", 1), atLeast("S2T", 1)));
  if (/gewinnt beide Halbzeiten$/.test(market) && side) return yn(side === "H" ? both(over("H1D", 0), over("S2D", 0)) : both(under("H1D", 0), under("S2D", 0)));
  if (/^Overtime/.test(market)) return yn(atLeast("OT", 1));
  if (/^Beide Teams 20\+ Punkte/.test(market)) return yn(both(atLeast("H", 20), atLeast("A", 20)));
  // Handicap / Puck Line: „-2,5“ oder „NJ −1,5“
  const hc = pick.match(/^(.*?)\s*([+\-−]\s*[\d.,]+)$/);
  if (hc && /Handicap|Puck|Spread/i.test(market)) {
    const line = num(hc[2]);
    const team = side ?? (matchesTeam(hc[1], home) ? "H" : matchesTeam(hc[1], away) ? "A" : undefined);
    if (!team) return undefined;
    return team === "H" ? over("D", -line) : under("D", line);
  }
  // Sieger / Ergebnis (1 X 2)
  if (/Sieger|Ergebnis|3-Weg|1X2/i.test(market)) {
    const sc = /reguläre|3-Weg/i.test(market) ? "R" : scope;
    if (/^X$/i.test(pick)) return draw(sc);
    if (/^1( ·|$)/.test(pick)) return homeWins(sc);
    if (/^2( ·|$)/.test(pick)) return awayWins(sc);
    if (matchesTeam(pick, home)) return homeWins(sc);
    if (matchesTeam(pick, away)) return awayWins(sc);
  }
  if (/Doppelte Chance/.test(market)) {
    if (pick === "1X") return atLeast("D", 0);
    if (pick === "X2") return { all: [{ e: "D", op: "<=", v: 0 }] };
    if (pick === "12") return negate(draw());
  }
  return undefined;
}
