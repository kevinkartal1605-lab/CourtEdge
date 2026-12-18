"use client";

import { useCallback, useEffect, useState } from "react";
import SportTabs from "@/components/sport/SportTabs";
import { nativeShareFiles, nativeShareText } from "@/components/courtvision/nativeShare";

/** Das tägliche TikTok-Video: ansehen, teilen (→ TikTok), herunterladen, Text kopieren, neu bauen. */

type Info = {
  date: string; label: string; caption: string; createdAt?: string; size?: number;
  tips: { id: string; icon: string; title: string; bet: string; pct: number; match?: string; time?: string }[];
};
type State = { info: Info | null; building: boolean; requestedAt: number | null };

const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", bg: "#110607" };
const btn = (bg: string, fg: string) => ({ minHeight: 48, padding: "0 16px", borderRadius: 12, border: `1px solid ${bg === "transparent" ? C.border : bg}`, background: bg, color: fg, fontWeight: 800, fontSize: 15, cursor: "pointer" });
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

export default function TikTokVideo() {
  const [state, setState] = useState<State | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/tiktok-video?info=1", { cache: "no-store" });
    if (r.ok) setState(await r.json());
    else setState({ info: null, building: false, requestedAt: null });
  }, []);

  useEffect(() => { load(); }, [load]);
  // Während gebaut wird: alle 20 s nachsehen
  useEffect(() => {
    if (!state?.building) return;
    const t = window.setInterval(load, 20_000);
    return () => window.clearInterval(t);
  }, [state?.building, load]);

  const info = state?.info;
  const src = info?.createdAt ? `/api/tiktok-video?v=${encodeURIComponent(info.createdAt)}` : null;
  const old = info && info.date !== today();

  async function file() {
    const blob = await (await fetch(src!)).blob();
    return new File([blob], `courtedge-tiktok-${info!.date}.mp4`, { type: "video/mp4" });
  }

  async function share() {
    if (!src || !info) return;
    setBusy(true); setMsg("Video wird vorbereitet …");
    try {
      await navigator.clipboard?.writeText(info.caption).catch(() => {});
      const f = await file();
      if (await nativeShareFiles([f], info.caption)) { setMsg("Text ist kopiert – in TikTok einfügen."); return; }
      if (navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f] });
        setMsg("Text ist kopiert – in TikTok als Beschreibung einfügen.");
        return;
      }
      download(f);
      setMsg("Heruntergeladen. Text ist kopiert.");
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "AbortError" ? "" : "Teilen hat nicht geklappt – nimm „Herunterladen“.");
    } finally { setBusy(false); }
  }

  function download(f?: File) {
    if (!src || !info) return;
    const a = document.createElement("a");
    const url = f ? URL.createObjectURL(f) : src;
    a.href = url; a.download = `courtedge-tiktok-${info.date}.mp4`;
    document.body.appendChild(a); a.click(); a.remove();
    if (f) window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function copy() {
    if (!info) return;
    if (nativeShareText(info.caption)) return;
    await navigator.clipboard?.writeText(info.caption);
    setMsg("Text kopiert.");
  }

  async function rebuild() {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/tiktok-video", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      setMsg(r.ok ? "Neues Video wird gebaut – dauert etwa 3–5 Minuten." : j.reason ?? j.error ?? "Ging nicht.");
      await load();
    } finally { setBusy(false); }
  }

  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "12px 12px 90px", color: C.text }}>
      <SportTabs active="toptipps" />
      <section style={{ padding: "6px 2px 10px" }}>
        <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>TIKTOK</div>
        <h1 style={{ margin: "4px 0", fontSize: 40, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Video des Tages</h1>
        <p style={{ margin: 0, color: C.muted }}>Wird jeden Tag automatisch aus den Top-Tipps gebaut – mit Stimme und Untertiteln. Teilen öffnet auf dem Handy direkt TikTok.</p>
      </section>

      {!state && <p style={{ color: C.muted }}>Lade …</p>}
      {state && !info && !state.building && <p style={{ color: C.muted }}>Noch kein Video da. Tippe auf „Neu erstellen“.</p>}
      {state?.building && <p style={{ color: C.gold, fontWeight: 700 }}>⏳ Neues Video wird gebaut … (Seite aktualisiert sich von selbst)</p>}
      {old && !state?.building && <p style={{ color: C.gold }}>Das Video ist von {info!.label} – für heute „Neu erstellen“ antippen.</p>}

      {src && info && (
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <video key={src} src={src} controls playsInline preload="metadata"
            style={{ width: "100%", aspectRatio: "9 / 16", maxHeight: "70vh", background: "#000", borderRadius: 16, border: `1px solid ${C.border}` }} />
          <button type="button" onClick={share} disabled={busy} style={btn(C.gold, C.bg)}>📲 Teilen (TikTok)</button>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" onClick={() => download()} disabled={busy} style={btn("transparent", C.text)}>⬇️ Herunterladen</button>
            <button type="button" onClick={copy} style={btn("transparent", C.text)}>📋 Text kopieren</button>
          </div>
          {msg && <p style={{ margin: 0, color: C.green, fontWeight: 700 }}>{msg}</p>}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, whiteSpace: "pre-wrap", fontSize: 13, color: C.muted }}>{info.caption}</div>
          <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Beim Hochladen in TikTok unter „Mehr Optionen“ den Schalter „KI-generierte Inhalte“ einschalten.</p>
        </section>
      )}

      <button type="button" onClick={rebuild} disabled={busy || state?.building} style={{ ...btn("transparent", C.text), width: "100%", marginTop: 14 }}>🔄 Neu erstellen</button>
      {!src && msg && <p style={{ color: C.green, fontWeight: 700 }}>{msg}</p>}
    </main>
  );
}
