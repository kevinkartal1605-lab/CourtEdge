"use client";

import { useCallback, useEffect, useState } from "react";
import type { Row } from "./AnalysisBoard";
import { nativeShareFiles, inNativeApp } from "./nativeShare";
import { pushToken } from "@/components/sport/useFavorites";

/**
 * „🎙️ Video mit Stimme“: macht aus der Kombi ein TikTok-Video (Sprecher liest jeden Tipp vor).
 * Gebaut wird auf GitHub (.github/workflows/tiktok-video.yml), das dauert ein paar Minuten.
 * Der laufende Auftrag wird gemerkt – auch nach Neuladen der Seite geht es weiter.
 */

const JOB_KEY = "courtedge-kombi-video-job";
const C = { border: "#322a1e", text: "#f5f2ee", muted: "#938b80", hit: "#4fca83", gold: "#e8b339", red: "#ff6b6b" };
const SPORT: Record<string, string> = { "Fußball": "FUSSBALL", Eishockey: "EISHOCKEY", NFL: "NFL" };

type Job = { id: string; at: number; count: number };
type Status = "idle" | "starting" | "building" | "ready" | "error";

async function toTips(rows: Row[]) {
  const { targetText } = await import("./shareTiktok");
  return rows.map(({ pick, rate }) => {
    const other = !!pick.sport;
    // NBA-Spielwetten (Gesamtpunkte): das Spiel ist der Name, sonst weiß niemand, welches Spiel gemeint ist
    const game = !other && (pick.type === "Gesamtpunkte" || pick.market === "TOTAL");
    return {
      sport: other ? SPORT[pick.sport as string] : "NBA",
      // NBA: Spieler/Team + „Über 22,5 Punkte“; andere Sportarten: Spiel + „Markt: Auswahl“
      title: other || game ? pick.gameLabel : pick.name,
      bet: other ? `${pick.name}: ${targetText(pick)}` : targetText(pick),
      match: other || game ? "" : pick.gameLabel,
      pct: Math.round((rate ?? pick.hitRate ?? 0) * 100),
    };
  });
}

/** Fertiges Video teilen (App → Teilen-Menü, Handy → Teilen-Menü, PC → Download). Gibt den Hinweistext zurück. */
export async function shareKombiVideo(id: string, caption: string): Promise<string> {
  if (caption) await navigator.clipboard?.writeText(caption).catch(() => {});
  const blob = await (await fetch(`/api/tiktok-video?id=${id}`)).blob();
  const file = new File([blob], `courtedge-kombi-${id}.mp4`, { type: "video/mp4" });
  if (await nativeShareFiles([file], caption)) return "Beschreibung ist kopiert – in TikTok einfügen.";
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "Beschreibung ist kopiert – in TikTok einfügen."; }
    catch (e) { if (e instanceof DOMException && e.name === "AbortError") return ""; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "Video gespeichert, Beschreibung kopiert.";
}

export default function KombiVideo({ rows, onStatus }: { rows: Row[]; onStatus?: (text: string) => void }) {
  const [job, setJob] = useState<Job | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);

  // Laufenden Auftrag nach Neuladen wieder aufnehmen
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(JOB_KEY) ?? "null") as Job | null;
      if (saved && Date.now() - saved.at < 2 * 86400e3) { setJob(saved); setStatus("building"); }
    } catch { /* egal */ }
  }, []);

  const check = useCallback(async (j: Job) => {
    const r = await fetch(`/api/tiktok-video?id=${j.id}&info=1`, { cache: "no-store" }).catch(() => null);
    if (!r) return;
    if (r.status === 404) { setStatus("error"); return; }
    const d = (await r.json()) as { status: Status; info?: { caption?: string } };
    if (d.status === "ready") { setStatus("ready"); setCaption(d.info?.caption ?? ""); }
    else if (d.status === "error") setStatus("error");
  }, []);

  useEffect(() => {
    if (!job || status !== "building") return;
    check(job);
    const t = window.setInterval(() => check(job), 15_000);
    return () => window.clearInterval(t);
  }, [job, status, check]);

  async function start() {
    if (!rows.length) return;
    setStatus("starting");
    try {
      const r = await fetch("/api/tiktok-video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tips: await toTips(rows), token: pushToken() }) });
      const d = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!r.ok || !d.id) { setStatus("idle"); onStatus?.(d.error ?? "Video konnte nicht gestartet werden."); return; }
      const j = { id: d.id, at: Date.now(), count: rows.length };
      localStorage.setItem(JOB_KEY, JSON.stringify(j));
      setJob(j); setStatus("building");
    } catch {
      setStatus("idle"); onStatus?.("Video konnte nicht gestartet werden.");
    }
  }

  async function share() {
    if (!job) return;
    setBusy(true);
    try {
      const text = await shareKombiVideo(job.id, caption);
      if (text) onStatus?.(text);
    } catch {
      onStatus?.("Video konnte nicht geladen werden.");
    } finally { setBusy(false); }
  }

  function reset() {
    localStorage.removeItem(JOB_KEY);
    setJob(null); setStatus("idle"); setCaption("");
  }

  const pill = (bg: string, fg: string, border = bg) => ({ background: bg, color: fg, border: `1px solid ${border}`, borderRadius: 20, padding: "7px 14px", fontWeight: 800, fontSize: 13, cursor: "pointer" });
  const mins = job ? Math.max(0, Math.round((Date.now() - job.at) / 60e3)) : 0;

  if (status === "ready" && job) {
    return (
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" disabled={busy} onClick={share} style={{ ...pill(C.gold, "#140406"), opacity: busy ? 0.6 : 1 }}>{busy ? "Lädt …" : `📲 Video teilen (${job.count} Tipps)`}</button>
        <a href={`/api/tiktok-video?id=${job.id}`} target="_blank" rel="noreferrer" style={{ ...pill("#1e1b15", C.text, C.border), textDecoration: "none" }}>▶️ Ansehen</a>
        <button type="button" onClick={reset} style={pill("#1e1b15", C.muted, C.border)}>Neues Video</button>
      </span>
    );
  }
  if (status === "building" || status === "starting") {
    return (
      <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>
        ⏳ Video wird gebaut{status === "building" ? ` … (${mins} Min., dauert ca. 3–5 Min.)` : " …"}
        {inNativeApp() && pushToken() ? " Du bekommst eine Benachrichtigung, du kannst die App verlassen." : ""}
      </span>
    );
  }
  if (status === "error") {
    return (
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <span style={{ fontSize: 12, color: C.red, fontWeight: 700 }}>Video hat nicht geklappt.</span>
        <button type="button" onClick={reset} style={pill("#1e1b15", C.text, C.border)}>Nochmal</button>
      </span>
    );
  }
  return (
    <button type="button" onClick={start} disabled={!rows.length} style={pill("#1e1b15", C.text, C.border)}>🎙️ Video mit Stimme</button>
  );
}
