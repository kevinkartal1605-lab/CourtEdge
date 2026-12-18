"use client";

import { useEffect, useState } from "react";
import { shareKombiVideo } from "@/components/courtvision/KombiVideo";

const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", green: "#4fca83", red: "#ff6b6b", bg: "#110607" };
const btn = (bg: string, fg: string) => ({ minHeight: 50, padding: "0 16px", borderRadius: 12, border: `1px solid ${bg === "transparent" ? C.border : bg}`, background: bg, color: fg, fontWeight: 800, fontSize: 16, cursor: "pointer" });

type Info = { status: string; info?: { caption?: string; tips?: unknown[] } };

export default function KombiVideoPage({ id }: { id: string }) {
  const [data, setData] = useState<Info | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await fetch(`/api/tiktok-video?id=${encodeURIComponent(id)}&info=1`, { cache: "no-store" }).catch(() => null);
      const d = (r ? await r.json().catch(() => null) : null) as Info | null;
      if (stop) return;
      setData(d ?? { status: "missing" });
      if (d?.status === "building") window.setTimeout(load, 15_000);
    };
    load();
    return () => { stop = true; };
  }, [id]);

  const caption = data?.info?.caption ?? "";
  async function share() {
    setBusy(true); setMsg("");
    try { setMsg(await shareKombiVideo(id, caption)); } catch { setMsg("Video konnte nicht geladen werden."); } finally { setBusy(false); }
  }

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "16px 14px 80px", color: C.text, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>COURTEDGE</div>
      <h1 style={{ margin: 0, fontSize: 38, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Dein Kombi-Video</h1>
      {!data && <p style={{ color: C.muted }}>Lade …</p>}
      {data?.status === "building" && <p style={{ color: C.gold, fontWeight: 700 }}>⏳ Wird noch gebaut … die Seite aktualisiert sich von selbst.</p>}
      {(data?.status === "missing" || data?.status === "error") && (
        <p style={{ color: C.red, fontWeight: 700 }}>{data.status === "error" ? "Das Video hat nicht geklappt." : "Video nicht gefunden (Videos bleiben 3 Tage)."} Starte es in deiner Kombi unter Teilen → „Video mit Stimme“ neu.</p>
      )}
      {data?.status === "ready" && (
        <>
          <video src={`/api/tiktok-video?id=${encodeURIComponent(id)}`} controls playsInline preload="metadata"
            style={{ width: "100%", aspectRatio: "9 / 16", maxHeight: "68vh", background: "#000", borderRadius: 16, border: `1px solid ${C.border}` }} />
          <button type="button" onClick={share} disabled={busy} style={{ ...btn(C.gold, C.bg), opacity: busy ? 0.6 : 1 }}>{busy ? "Lädt …" : "📲 Teilen (TikTok)"}</button>
          {msg && <p style={{ margin: 0, color: C.green, fontWeight: 700 }}>{msg}</p>}
          {caption && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, whiteSpace: "pre-wrap", fontSize: 13, color: C.muted }}>{caption}</div>}
          <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Die Beschreibung wird beim Teilen kopiert. In TikTok „KI-generierte Inhalte“ einschalten.</p>
        </>
      )}
      <a href="/top-tipps" style={{ ...btn("transparent", C.text), display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Zurück zur App</a>
    </main>
  );
}
