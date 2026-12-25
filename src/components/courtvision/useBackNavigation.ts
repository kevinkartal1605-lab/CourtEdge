"use client";

/*
 * Zurück-Taste (Android, Browser) springt in der App eine Ansicht zurück,
 * statt die App zu schließen.
 *
 * Jede Änderung eines beobachteten Werts (aktiver Reiter, geöffnetes
 * Spieler-/Teamprofil) legt einen Eintrag im Browser-Verlauf an
 * (window.history.pushState – Next.js unterstützt das und ergänzt seine
 * eigenen Verlaufsdaten selbst). Drückt man „Zurück“, meldet der Browser
 * popstate und der Wert wird auf den Stand dieses Eintrags gesetzt.
 *
 * Eigene Daten im Verlauf tragen das Präfix „cv:“, damit sie sich nicht mit
 * den Next.js-Daten mischen.
 */

import { useCallback, useEffect, useRef } from "react";

type CvState = Record<string, unknown>;

const LAST = "cv:last";

/*
 * Ein Tipp kann mehrere Werte gleichzeitig ändern (z. B. Reiter „Spieler“ + Profil öffnen).
 * Änderungen kurz hintereinander bilden EINEN Verlaufseintrag – sonst landet „Zurück“
 * in einer Zwischenansicht statt dort, wo man vorher war.
 */
const MERGE_MS = 450;
let lastPushAt = 0;
let lastPopAt = 0;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", (event) => {
    lastPopAt = Date.now();
    // Scrollposition dieser Station wiederherstellen, sobald die Ansicht steht
    const y = event.state && typeof event.state === "object" ? (event.state as CvState)["cv:y"] : undefined;
    if (typeof y === "number") {
      const go = () => window.scrollTo(0, y);
      requestAnimationFrame(() => requestAnimationFrame(go));
      setTimeout(go, 250);
    }
  });
}

/** Nur unsere eigenen Einträge aus dem aktuellen Verlaufseintrag. */
function ownState(): CvState {
  const raw = window.history.state;
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw as CvState).filter(([k]) => k.startsWith("cv:")));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * @param name   eindeutiger Name, z. B. "view" oder "player"
 * @param value  aktueller Wert (State)
 * @param setValue State-Setter
 * @param initial Wert, wenn der Verlaufseintrag nichts dazu enthält
 * @returns back(): für eigene „Zurück“-Knöpfe – nutzt den Verlauf, wenn
 *          dieser Wert per Verlauf geöffnet wurde, sonst direkt `initial`.
 */
export function useBackNavigation<T>(name: string, value: T, setValue: (value: T) => void, initial: T) {
  const key = `cv:${name}`;
  const fromHistory = useRef(false);
  const valueRef = useRef(value);
  const setRef = useRef(setValue);
  const initialRef = useRef(initial);
  valueRef.current = value;
  setRef.current = setValue;

  // Ansicht wird gerade durch „Zurück“ neu aufgebaut (z. B. Spielerbereich nach Wechsel
  // zurück): gespeicherten Wert (offenes Profil, gewähltes Spiel) wiederherstellen
  useEffect(() => {
    if (Date.now() - lastPopAt > 1000) return;
    const state = ownState();
    if (key in state && !same(state[key], valueRef.current)) {
      fromHistory.current = true;
      setRef.current(state[key] as T);
    }
  }, [key]);

  // Zurück/Vor im Browser: Wert aus dem Verlaufseintrag übernehmen
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const state = event.state && typeof event.state === "object" ? (event.state as CvState) : {};
      const next = (key in state ? state[key] : initialRef.current) as T;
      if (!same(next, valueRef.current)) {
        fromHistory.current = true;
        setRef.current(next);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [key]);

  // Neue Ansicht durch Tippen in der App: Verlaufseintrag anlegen
  useEffect(() => {
    if (fromHistory.current) {
      fromHistory.current = false;
      return;
    }
    const state = ownState();
    const current = key in state ? state[key] : initialRef.current;
    if (same(current, value)) return;
    const now = Date.now();
    // Direkt nach einem „Zurück“ bauen sich Ansichten neu auf – das ist keine neue Station
    if (now - lastPopAt < 600) {
      window.history.replaceState({ ...window.history.state, ...state, [key]: value }, "");
      return;
    }
    if (now - lastPushAt < MERGE_MS) {
      window.history.replaceState({ ...window.history.state, ...state, [key]: value, [LAST]: key }, "");
    } else {
      // Scrollposition der bisherigen Station merken, dann neue Station anlegen
      window.history.replaceState({ ...window.history.state, "cv:y": window.scrollY }, "");
      const { "cv:y": _y, ...rest } = state; // eslint-disable-line @typescript-eslint/no-unused-vars
      window.history.pushState({ ...rest, [key]: value, [LAST]: key }, "");
    }
    lastPushAt = now;
  }, [key, value]);

  return useCallback(() => {
    const state = ownState();
    if (state[LAST] === key && same(state[key], valueRef.current)) {
      window.history.back();
    } else {
      setRef.current(initialRef.current);
    }
  }, [key]);
}
