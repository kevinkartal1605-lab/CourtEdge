/*
 * Bilanz der geposteten Tipps (pro Browser, localStorage).
 *
 * Bei jedem Export werden die Tipps unter einem Tages-Schlüssel gemerkt.
 * Beim nächsten Export rechnet /api/settlement frühere, noch offene Tage mit
 * den echten ESPN-Ergebnissen ab. Ausgewertet werden nur Tipps, die
 * eindeutig gewonnen oder verloren sind (Push/abgesagt zählen nicht).
 */

export type SettlePick = {
  /** Andere Sportarten als NBA (Spieltag-Zettel für Fußball/Eishockey/NFL) */
  sport?: "soccer" | "nhl" | "nfl";
  league?: string;
  id: string;
  gameId: string;
  playerId?: string;
  playerName?: string;
  teamAbbreviation?: string;
  type: string;
  market?: string;
  direction: string;
  line: number;
};

type HistoryEntry = {
  key: string;
  label: string;
  picks: SettlePick[];
  result?: { hits: number; total: number };
};

export type TipRecord = {
  last?: { label: string; hits: number; total: number };
  overall?: { hits: number; total: number; days: number };
  /** Frühere Tage, deren Spiele noch nicht alle beendet sind */
  pending: boolean;
};

const TZ = "Europe/Berlin";

/** Tages-Schlüssel (YYYY-MM-DD) und Anzeige („Di., 1.12.“) in deutscher Zeit. */
export function dayKey(date = new Date()) {
  return {
    key: date.toLocaleDateString("sv-SE", { timeZone: TZ }),
    label: date.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: TZ }),
  };
}

function read(storageKey: string): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(storageKey: string, history: HistoryEntry[]) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(history.slice(-90)));
  } catch {
    // Speicher gesperrt – Bilanz läuft dann nicht weiter
  }
}

async function settle(entry: HistoryEntry): Promise<HistoryEntry["result"] | undefined> {
  if (!entry.picks.length) return { hits: 0, total: 0 };
  const response = await fetch("/api/settlement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ picks: entry.picks }),
    cache: "no-store",
  });
  if (!response.ok) return undefined;
  const json = await response.json();
  const evaluations: { result: string }[] = Array.isArray(json?.evaluations) ? json.evaluations : [];
  if (evaluations.length !== entry.picks.length || evaluations.some((e) => e.result === "offen")) return undefined;
  const counted = evaluations.filter((e) => e.result === "gewonnen" || e.result === "verloren");
  return { hits: counted.filter((e) => e.result === "gewonnen").length, total: counted.length };
}

/** Rechnet offene frühere Tage ab und liefert die Bilanz vor `currentKey`. */
export async function loadRecord(storageKey: string, currentKey: string): Promise<TipRecord> {
  const history = read(storageKey);
  const earlier = history.filter((e) => e.key < currentKey);
  let changed = false;
  for (const entry of earlier.filter((e) => !e.result).slice(-5)) {
    try {
      const result = await settle(entry);
      if (result) { entry.result = result; changed = true; }
    } catch {
      // ESPN nicht erreichbar – beim nächsten Mal erneut versuchen
    }
  }
  if (changed) write(storageKey, history);
  const settled = earlier.filter((e) => e.result && e.result.total > 0);
  const lastEntry = settled[settled.length - 1];
  const hits = settled.reduce((n, e) => n + e.result!.hits, 0);
  const total = settled.reduce((n, e) => n + e.result!.total, 0);
  return {
    last: lastEntry ? { label: lastEntry.label, ...lastEntry.result! } : undefined,
    overall: settled.length ? { hits, total, days: settled.length } : undefined,
    pending: earlier.some((e) => !e.result),
  };
}

/**
 * Tipps eines Tages merken. Mehrere Exporte am selben Tag (z. B. zwei Videos)
 * werden zusammengelegt – jeder Tipp zählt einmal, doppelte werden erkannt.
 */
export function rememberTips(storageKey: string, key: string, label: string, picks: SettlePick[]) {
  const all = read(storageKey);
  const earlier = all.find((e) => e.key === key)?.picks ?? [];
  const merged = new Map<string, SettlePick>();
  for (const pick of [...earlier, ...picks]) merged.set(pick.id, pick);
  const history = all.filter((e) => e.key !== key);
  // Neu zusammengelegt: noch nicht abgerechnet
  history.push({ key, label, picks: [...merged.values()] });
  history.sort((a, b) => a.key.localeCompare(b.key));
  write(storageKey, history);
}
