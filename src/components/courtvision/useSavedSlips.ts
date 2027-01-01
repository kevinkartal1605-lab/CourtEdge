"use client";

/*
 * Gespeicherte Wettscheine: lokale Speicherung, optionale Cloud-Synchronisierung
 * (Supabase über /api/slips) und automatische Abrechnung gegen ESPN.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Pick } from "./CombinedPicks";
import { useLiveScoreboard } from "./LiveCenter";

export type PickResult = "gewonnen" | "verloren" | "push" | "void" | "offen";
export type SavedPick = Pick & { result?: PickResult; actualValue?: number; resultReason?: string; settledAt?: string; probability?: number };
export type SavedSlip = { id: string; createdAt: string; stake: number; status: string; checkedAt?: string; picks: SavedPick[] };

const SLIPS_KEY = "courtvision-saved-slips-v1";
const BACKUP_KEY = "courtvision-saved-slips-backup-v1";

/** NBA-Scheine direkt aus dem Speicher (für Bereiche außerhalb der NBA-Seite); null = nicht lesbar */
export function readNbaSlips(): SavedSlip[] | null {
  let readable = true;
  for (const key of [SLIPS_KEY, BACKUP_KEY]) {
    try {
      const list = JSON.parse(window.localStorage.getItem(key) ?? "[]");
      if (Array.isArray(list) && list.length) return list as SavedSlip[];
    } catch { readable = false; }
  }
  return readable ? [] : null;
}

/** Schein von außen in den NBA-Bereich kopieren. Nicht lesbare Daten werden nie überschrieben. */
export function copyToNbaSlips(slip: SavedSlip): boolean {
  const list = readNbaSlips();
  if (!list) return false;
  if (list.some((s) => s.id === slip.id)) return true;
  const next = JSON.stringify([...list, slip].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
  try {
    window.localStorage.setItem(SLIPS_KEY, next);
  } catch { return false; }
  try { window.localStorage.setItem(BACKUP_KEY, next); } catch { /* Sicherheitskopie optional */ }
  return true;
}

export function useSavedSlips() {
  const [savedSlips, setSavedSlips] = useState<SavedSlip[]>([]);
  const [savedSlipsLoaded, setSavedSlipsLoaded] = useState(false);
  const [syncToken, setSyncToken] = useState("");
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [syncStatus, setSyncStatus] = useState("Noch nicht mit der Cloud verbunden");
  const [syncBusy, setSyncBusy] = useState(false);
  const hadSlipsRef = useRef(false);
  useEffect(() => {
    let readable = true;
    try {
      const parse = (key: string) => {
        const value = window.localStorage.getItem(key);
        if (!value) return null;
        const list = JSON.parse(value);
        return Array.isArray(list) ? (list as SavedSlip[]) : null;
      };
      let list: SavedSlip[] | null = null;
      try { list = parse(SLIPS_KEY); } catch { readable = false; }
      // Sicherheitskopie nutzen, falls der Hauptspeicher leer oder kaputt ist
      if (!list?.length) {
        const backup = parse(BACKUP_KEY);
        if (backup?.length) { list = backup; readable = true; }
      }
      if (list) setSavedSlips(list);
      const token = window.localStorage.getItem("courtvision-sync-token-v1");
      if (token) setSyncToken(token);
    } catch (error) {
      console.warn("Gespeicherte Scheine konnten nicht geladen werden", error);
      readable = false;
    } finally {
      // Nicht lesbare Daten niemals mit einer leeren Liste überschreiben
      if (readable) setSavedSlipsLoaded(true);
    }
  }, []);
  useEffect(() => {
    if (!savedSlipsLoaded) return;
    try {
      window.localStorage.setItem(SLIPS_KEY, JSON.stringify(savedSlips));
      // Sicherheitskopie nur mit Inhalt, damit sie nie durch eine leere Liste ersetzt wird
      if (savedSlips.length) { window.localStorage.setItem(BACKUP_KEY, JSON.stringify(savedSlips)); hadSlipsRef.current = true; }
      // Nur wenn du in dieser Sitzung selbst alle Scheine gelöscht hast, verschwindet auch die Kopie
      else if (hadSlipsRef.current) window.localStorage.removeItem(BACKUP_KEY);
    }
    catch (error) { console.warn("Scheine konnten nicht gespeichert werden", error); }
  }, [savedSlips, savedSlipsLoaded]);

  async function syncSlipsWithCloud() {
    const token = syncToken.trim();
    if (!token) {
      setSyncStatus("Bitte zuerst deinen Synchronisierungscode eingeben.");
      return;
    }
    setSyncBusy(true);
    setSyncStatus("Synchronisierung läuft …");
    try {
      const headers = { "Content-Type": "application/json", "x-courtvision-sync-token": token };
      const response = await fetch("/api/slips", { method: "GET", headers, cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`);
      const cloudSlips = Array.isArray(result.slips) ? result.slips : [];
      // Beim ersten Abgleich werden lokale und Cloud-Scheine anhand ihrer ID zusammengeführt.
      const merged = new Map<string, SavedSlip>();
      cloudSlips.forEach((slip: SavedSlip) => merged.set(String(slip.id), slip));
      savedSlips.forEach((slip) => merged.set(String(slip.id), slip));
      const combined = Array.from(merged.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const saveResponse = await fetch("/api/slips", {
        method: "PUT", headers, body: JSON.stringify({ slips: combined }),
      });
      const saveResult = await saveResponse.json();
      if (!saveResponse.ok) throw new Error(saveResult?.error || `HTTP ${saveResponse.status}`);
      window.localStorage.setItem("courtvision-sync-token-v1", token);
      setSavedSlips(combined);
      setCloudSyncEnabled(true);
      setSyncStatus(`${combined.length} Wettscheine erfolgreich synchronisiert.`);
    } catch (error) {
      console.error("CourtVision Cloud-Synchronisierung fehlgeschlagen:", error);
      setSyncStatus(error instanceof Error ? error.message : "Synchronisierung fehlgeschlagen.");
      setCloudSyncEnabled(false);
    } finally {
      setSyncBusy(false);
    }
  }

  useEffect(() => {
    if (!cloudSyncEnabled || !savedSlipsLoaded) return;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/slips", {
          method: "PUT",
          headers: { "Content-Type": "application/json", "x-courtvision-sync-token": syncToken.trim() },
          body: JSON.stringify({ slips: savedSlips }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`);
        setSyncStatus(`${savedSlips.length} Wettscheine in der Cloud gespeichert.`);
      } catch (error) {
        console.warn("Wettscheine konnten nicht in der Cloud gespeichert werden:", error);
        setSyncStatus("Cloud-Speicherung fehlgeschlagen – lokale Kopie bleibt erhalten.");
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [savedSlips, cloudSyncEnabled, savedSlipsLoaded, syncToken]);
  // Automatische Abrechnung gegen ESPN – nur wenn sich wirklich etwas ändern kann:
  // einmal beim Öffnen der App (holt nach, was in der Zwischenzeit zu Ende ging)
  // und sobald ein Spiel aus den offenen Scheinen auf „beendet" springt.
  const savedSlipsRef = useRef(savedSlips);
  savedSlipsRef.current = savedSlips;
  const settle = useCallback(async (onlyGames?: Set<string>): Promise<number> => {
    try {
      const pending = savedSlipsRef.current.flatMap((slip) => slip.picks
        // VOID-Tipps erneut prüfen: ein fehlerhaftes DNP muss korrigierbar bleiben.
        // PUSH erneut prüfen: nach der angepassten OVER-Regel kann ein bisheriger PUSH zum Gewinn werden.
        .filter((pick) => !["gewonnen", "verloren"].includes(pick.result ?? ""))
        .filter((pick) => !onlyGames || onlyGames.has(String(pick.gameId)))
        .map((pick) => ({ id: pick.id, gameId: pick.gameId, playerId: pick.playerId, playerName: pick.name, teamAbbreviation: pick.teamAbbreviation, type: pick.type, market: pick.market, direction: pick.direction, line: pick.line, period: pick.period, threeWay: pick.threeWay, draw: pick.draw })));
      if (!pending.length) return 0;
        const response = await fetch("/api/settlement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: pending }) });
        if (!response.ok) throw new Error(`Abrechnung HTTP ${response.status}`);
        const payload = await response.json();
        if (!Array.isArray(payload.evaluations)) return 0;
        const byId = new Map(payload.evaluations.map((item: any) => [String(item.pickId), item]));
        setSavedSlips((current) => current.map((slip) => {
          let changed = false;
          const picks = slip.picks.map((pick) => {
            const evaluation = byId.get(pick.id) as any;
            if (!evaluation || evaluation.result === "offen") return pick;
            // Unveränderte Ergebnisse nicht erneut speichern.
            if (pick.result === evaluation.result && pick.actualValue === evaluation.actualValue) return pick;
            const isTerminal = ["gewonnen", "verloren", "void"].includes(pick.result ?? "");
            // PUSH darf erneut ausgewertet werden, damit die aktualisierte OVER-Regel greifen kann.
            // Bereits gesetzte VOID-Ergebnisse dürfen durch echte Boxscore-Werte korrigiert werden.
            if (isTerminal && pick.result !== "void") return pick;
            changed = true;
            return { ...pick, result: evaluation.result, actualValue: evaluation.actualValue, resultReason: evaluation.reason, settledAt: new Date().toISOString() };
          });
          if (!changed) return slip;
          const hasLoss = picks.some((pick) => pick.result === "verloren");
          const allSettled = picks.every((pick) => ["gewonnen", "push", "void"].includes(pick.result ?? ""));
          return { ...slip, picks, status: hasLoss ? "verloren" : allSettled ? "gewonnen" : "offen", checkedAt: payload.checkedAt ?? new Date().toISOString() };
        }));
        return payload.evaluations.filter((item: any) => item.result === "offen").length as number;
    } catch (error) { console.warn("Automatische Scheinabrechnung noch nicht möglich:", error); return 0; }
  }, []);

  // 1) Beim Öffnen der App und beim Zurückkehren (höchstens alle 10 Minuten).
  const lastFullSettle = useRef(0);
  useEffect(() => {
    if (!savedSlipsLoaded) return;
    const run = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastFullSettle.current < 10 * 60_000) return;
      lastFullSettle.current = Date.now();
      void settle();
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [savedSlipsLoaded, settle]);

  // 2) Sobald ein Spiel endet. ESPN braucht manchmal ein paar Minuten für den
  //    endgültigen Boxscore – fehlt noch etwas, wird einmal nach 5 Minuten nachgeprüft.
  const liveGames = useLiveScoreboard(true);
  const finishedKey = Object.values(liveGames).filter((game) => game.state === "post").map((game) => game.id).sort().join(",");
  const seenFinished = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!savedSlipsLoaded) return;
    const finished = new Set(finishedKey ? finishedKey.split(",") : []);
    if (seenFinished.current === null) { seenFinished.current = finished; return; }
    const newlyFinished = [...finished].filter((id) => !seenFinished.current!.has(id));
    seenFinished.current = finished;
    if (!newlyFinished.length) return;
    const games = new Set(newlyFinished);
    void settle(games).then((stillOpen) => {
      if (stillOpen > 0) window.setTimeout(() => { void settle(games); }, 5 * 60_000);
    });
  }, [finishedKey, savedSlipsLoaded, settle]);

  return {
    savedSlips,
    setSavedSlips,
    liveGames,
    sync: { token: syncToken, setToken: setSyncToken, enabled: cloudSyncEnabled, status: syncStatus, busy: syncBusy, run: syncSlipsWithCloud },
  };
}
