/*
 * „Beste Tipps zum Spiel“ merken (auf dem Gerät), damit sie nach dem Spiel noch da sind –
 * die Betano-Linien selbst verschwinden ein paar Stunden nach Anpfiff.
 */
import type { Row as BetanoRow } from "../analyse/nba";

const KEY = (gameId: string) => `cv:gametips:${gameId}`;
const MAX_AGE = 7 * 86400e3;

export function saveGameTips(gameId: string, rows: BetanoRow[]) {
  if (!rows.length) return;
  try {
    localStorage.setItem(KEY(gameId), JSON.stringify({ at: Date.now(), rows }));
    // alte Einträge aufräumen
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith("cv:gametips:")) continue;
      const v = JSON.parse(localStorage.getItem(k) ?? "{}");
      if (!v.at || Date.now() - v.at > MAX_AGE) localStorage.removeItem(k);
    }
  } catch { /* Speicher voll oder gesperrt – egal */ }
}

export function loadGameTips(gameId: string): BetanoRow[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(gameId)) ?? "null");
    return v && Array.isArray(v.rows) && Date.now() - v.at < MAX_AGE ? (v.rows as BetanoRow[]) : [];
  } catch { return []; }
}
