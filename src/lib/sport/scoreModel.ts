/*
 * Chancen für beliebige Markt-Regeln (spec) aus einem Tor-Modell statt aus Trefferquoten.
 *
 * Eishockey (Saison-Test Jan. 2027, 628 Spiele): Tore nach 60 Min. je Team als Poisson mit
 * Angriff × Abwehr des Gegners (letzte 20 Spiele, stark zum Ligaschnitt gezogen), Unentschieden
 * nach 60 Min. 1,35× häufiger als bei unabhängigen Toren, Verlängerung/Penaltys: +1 Tor für den
 * Sieger. Trefferquoten der letzten Spiele lagen bei Tipps ab 85 % nur bei 83,5 % statt 91,8 %,
 * das Modell bei 88,6 % statt 88,8 %.
 */
import { evalSpec, type Spec } from "./settle";

export type Scenario = { p: number; v: Record<string, number> };

const poisson = (l: number, k: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const binom = (n: number, k: number, q: number) => {
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
  return c * q ** k * (1 - q) ** (n - k);
};

function put(v: Record<string, number>, prefix: string, h: number, a: number) {
  v[`${prefix}H`] = h; v[`${prefix}A`] = a; v[`${prefix}T`] = h + a; v[`${prefix}D`] = h - a;
}

/**
 * Alle Spielausgänge Eishockey mit Wahrscheinlichkeit.
 * lh/la: erwartete Tore in 60 Min., p1Share: Anteil der Tore im 1. Drittel.
 * Mit Drittel-Werten (P1*) wird jedes Ergebnis zusätzlich auf das 1. Drittel aufgeteilt.
 */
export function hockeyScenarios(lh: number, la: number, p1Share = 0.31, withP1 = false, drawBoost = 1.35): Scenario[] {
  const MAX = 10;
  let tie = 0;
  for (let x = 0; x <= MAX; x++) tie += poisson(lh, x) * poisson(la, x);
  const norm = 1 + (drawBoost - 1) * tie;
  const share = lh / (lh + la);
  const out: Scenario[] = [];
  for (let x = 0; x <= MAX; x++) for (let y = 0; y <= MAX; y++) {
    const p = (poisson(lh, x) * poisson(la, y) * (x === y ? drawBoost : 1)) / norm;
    if (p < 1e-6) continue;
    const endings: [number, number, number][] = x === y ? [[share, 1, 0], [1 - share, 0, 1]] : [[1, 0, 0]];
    for (const [q, oh, oa] of endings) {
      const base: Record<string, number> = { OT: x === y ? 1 : 0 };
      put(base, "", x + oh, y + oa);
      put(base, "R", x, y);
      if (!withP1) { out.push({ p: p * q, v: base }); continue; }
      for (let a = 0; a <= x; a++) for (let b = 0; b <= y; b++) {
        const pp = p * q * binom(x, a, p1Share) * binom(y, b, p1Share);
        if (pp < 1e-7) continue;
        const v = { ...base };
        put(v, "P1", a, b);
        out.push({ p: pp, v });
      }
    }
  }
  return out;
}

/** Chance einer Regel über alle Ausgänge; undefined, wenn die Regel Werte braucht, die das Modell nicht kennt */
export function specChance(spec: Spec | undefined, scenarios: Scenario[]): number | undefined {
  if (!spec?.all?.length || !scenarios.length) return undefined;
  let hit = 0, known = 0;
  for (const s of scenarios) {
    const r = evalSpec(spec, s.v);
    if (!r) return undefined;
    known += s.p;
    if (r.hit) hit += s.p;
  }
  return known > 0 ? hit / known : undefined;
}

/** Nutzt die Regel Drittel-Werte? */
export const needsP1 = (spec?: Spec) => !!spec?.all?.some((c) => /P1/.test(c.e));

/**
 * Alle Spielausgänge Fußball (Saison-Test Jan. 2027, siehe lib/football/build.ts).
 * lh/la: erwartete Tore, h1: Anteil der Tore in der 1. Halbzeit. Mit Halbzeit-Werten (H1*, S2*)
 * wird jedes Ergebnis zusätzlich auf die Halbzeiten aufgeteilt.
 */
export function footballScenarios(lh: number, la: number, h1 = 0.44, withHalves = false): Scenario[] {
  const MAX = 9;
  const out: Scenario[] = [];
  let total = 0;
  for (let x = 0; x <= MAX; x++) for (let y = 0; y <= MAX; y++) total += poisson(lh, x) * poisson(la, y);
  for (let x = 0; x <= MAX; x++) for (let y = 0; y <= MAX; y++) {
    const p = (poisson(lh, x) * poisson(la, y)) / total;
    if (p < 1e-6) continue;
    const base: Record<string, number> = {};
    put(base, "", x, y);
    if (!withHalves) { out.push({ p, v: base }); continue; }
    for (let a = 0; a <= x; a++) for (let b = 0; b <= y; b++) {
      const pp = p * binom(x, a, h1) * binom(y, b, h1);
      if (pp < 1e-7) continue;
      const v = { ...base };
      put(v, "H1", a, b);
      put(v, "S2", x - a, y - b);
      out.push({ p: pp, v });
    }
  }
  return out;
}

/** Nutzt die Regel Halbzeit-Werte? */
export const needsHalves = (spec?: Spec) => !!spec?.all?.some((c) => /H1|S2/.test(c.e));
