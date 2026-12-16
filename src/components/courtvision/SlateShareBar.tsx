"use client";

import { useEffect, useState } from "react";
import type { GameForecast, NbaGame } from "../../lib/nba/types";

const HANDLE_KEY = "cv-tiktok-handle";
const DEFAULT_HANDLE = "@courtedge";

const C = { card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80", hit: "#4fca83", red: "#ff6b6b" };

/** Knopf „Spieltag-Zettel“: alle Spiele des Tages als 9:16-Bild für TikTok/Reels. */
export default function SlateShareBar({ games, forecasts, options }: { games: NbaGame[]; forecasts: GameForecast[]; options?: import("./shareSlate").SlateOptions }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [handle, setHandle] = useState(DEFAULT_HANDLE);

  useEffect(() => {
    try {
      setHandle(window.localStorage.getItem(HANDLE_KEY) ?? DEFAULT_HANDLE);
    } catch {
      // Speicher gesperrt
    }
  }, []);

  function changeHandle(value: string) {
    setHandle(value);
    try {
      window.localStorage.setItem(HANDLE_KEY, value);
    } catch {
      // gilt dann nur für diese Sitzung
    }
  }

  async function run(kind: "image" | "caption") {
    setBusy(true);
    setStatus(null);
    try {
      const [{ shareSlate, shareSlateCaption }, { normalizeHandle }, { shareMessage }] = await Promise.all([
        import("./shareSlate"),
        import("./shareTiktok"),
        import("./shareSlip"),
      ]);
      const name = normalizeHandle(handle);
      const outcome = kind === "image" ? await shareSlate(games, forecasts, name, options) : await shareSlateCaption(games, forecasts, name, options);
      const text = kind === "image" && outcome === "downloaded" ? "Bild gespeichert, Beschreibung kopiert." : shareMessage[outcome];
      if (text) setStatus({ text });
      if (outcome !== "cancelled") setOpen(false);
    } catch (error) {
      console.warn("Spieltag-Zettel fehlgeschlagen:", error);
      setStatus({
        text: error instanceof Error && error.message === "Keine anstehenden Spiele"
          ? "Gerade keine anstehenden Spiele mit Prognose."
          : "Export hat nicht geklappt.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  const button = {
    background: C.soft, color: C.text, border: `1px solid ${C.border}`, borderRadius: 20,
    padding: "7px 14px", fontWeight: 800, fontSize: 13, cursor: "pointer", opacity: busy ? 0.6 : 1,
  } as const;

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: "10px 12px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ minWidth: 0, flex: "1 1 180px" }}>
        <div style={{ fontWeight: 800, fontSize: 14, color: C.text }}>🎬 Spieltag-Zettel</div>
        <div style={{ fontSize: 11, color: C.muted }}>Alle Spiele als TikTok-/Reels-Bild, mit deiner Bilanz</div>
      </div>
      <button type="button" aria-expanded={open} onClick={() => { setOpen((v) => !v); setStatus(null); }} style={{ ...button, borderColor: open ? C.hit : C.border }}>
        {open ? "Schließen" : "Erstellen"}
      </button>
      {open && (
        <div style={{ flexBasis: "100%", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="text"
            value={handle}
            onChange={(event) => changeHandle(event.target.value)}
            placeholder="@courtedge"
            aria-label="Account-Name für das Wasserzeichen"
            maxLength={30}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            style={{ background: C.soft, color: C.text, border: `1px solid ${C.border}`, borderRadius: 20, padding: "7px 12px", fontSize: 13, width: 150 }}
          />
          <button type="button" disabled={busy} onClick={() => run("image")} style={button}>🖼️ Bild</button>
          <button type="button" disabled={busy} onClick={() => run("caption")} style={button}>📝 Beschreibung</button>
          {busy && <span style={{ fontSize: 12, color: C.muted }}>Wird erstellt …</span>}
        </div>
      )}
      {status && <span role="status" style={{ flexBasis: "100%", fontSize: 12, fontWeight: 700, color: status.error ? C.red : C.hit }}>{status.text}</span>}
    </section>
  );
}
