/**
 * Bereinigte Trefferquote für kleine Stichproben.
 *
 * Bei wenigen Spielen ist eine Trefferquote sehr zufällig (7/8 = 88 % ist
 * kaum aussagekräftiger als 6/8). Deshalb rechnen wir so, als gäbe es
 * PRIOR_GAMES zusätzliche Spiele mit einer neutralen 50/50-Chance.
 * Je mehr echte Spiele, desto weniger fällt das ins Gewicht.
 *
 * Beispiele: 7/8 → 75 %, 9/9 → 85 %, 12/15 → 74 %, 15/15 → 89 %.
 */
export const PRIOR_GAMES = 4;
export const PRIOR_RATE = 0.5;

export function adjustHitRate(rate: number | undefined, sampleSize: number | undefined): number | undefined {
  if (rate === undefined || !Number.isFinite(rate)) return undefined;
  const n = sampleSize !== undefined && Number.isFinite(sampleSize) && sampleSize > 0 ? sampleSize : 0;
  if (n === 0) return rate;
  return (rate * n + PRIOR_RATE * PRIOR_GAMES) / (n + PRIOR_GAMES);
}

/** Erwartungswert pro 1 € Einsatz: Chance × Quote − 1 */
export function expectedValue(chance: number | undefined, odds: number | undefined): number | undefined {
  if (chance === undefined || odds === undefined || !Number.isFinite(chance) || !Number.isFinite(odds) || odds < 1) return undefined;
  return chance * odds - 1;
}
