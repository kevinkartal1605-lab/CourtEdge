"use client";

/*
 * Tipp-Analyse für einen NBA-Spielertipp: Trefferquote der letzten 10, letztes Duell gegen
 * den Gegner, „Warum?“-Gründe aus den echten Daten und die letzten 10 Spiele als Kacheln.
 * Teilen als Bild über tipImage.ts.
 */
import { useMemo, useState } from "react";
import { Share2, X } from "lucide-react";
import type { Row } from "@/lib/analyse/nba";
import { buildTipModel, de, whenText, type Seg, type TipData, type TipModel } from "./tipModel";
import { shareTipImage } from "./tipImage";
import { shareMessage } from "./shareSlip";

export type { TipData } from "./tipModel";

const C = {
  bg: "#140809", card: "#1f0b0d", border: "#3a1c1e", text: "#f3f0ed", muted: "#a39c92",
  green: "#4fca83", red: "#e25b4f", gold: "#e8b339", glow: "#c8ff3a",
};

const Logo = ({ src, size }: { src?: string; size: number }) => (src ? <img src={src} alt="" width={size} height={size} style={{ objectFit: "contain" }} /> : null);

const Segs = ({ seg }: { seg: Seg[] }) => <>{seg.map((s, i) => (typeof s === "string" ? <span key={i}>{s}</span> : <b key={i} style={{ color: C.green }}>{s.b}</b>))}</>;

export function TipAnalysis({ row, nba, model, onClose, onAdd, added }: { row?: Row; nba?: TipData; model?: TipModel; onClose: () => void; onAdd?: () => void; added?: boolean }) {
  const t = useMemo(() => model ?? buildTipModel(row!, nba!), [model, row, nba]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const share = async () => {
    setBusy(true); setMsg("");
    try { const out = await shareTipImage(t); setMsg(out === "cancelled" ? "" : shareMessage[out]); }
    catch { setMsg("Bild konnte nicht erstellt werden."); }
    setBusy(false);
  };

  return (
    <div role="dialog" onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.72)", overflowY: "auto", padding: "16px 10px 40px" }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560, margin: "0 auto", background: C.bg, border: `1px solid ${C.border}`, borderTop: `4px solid ${C.gold}`, borderRadius: 18, padding: 16, color: C.text, display: "grid", gap: 14 }}>
        {/* Kopf */}
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          {t.img && <img src={t.img} alt="" style={{ width: 78, height: 78, borderRadius: "50%", objectFit: "cover", background: "#2a1214", flexShrink: 0 }} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: C.gold, fontWeight: 800 }}>🏀 {t.sport} · Tipp-Analyse</div>
            <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1, display: "flex", alignItems: "center", gap: 6 }}>
              <Logo src={t.logos[t.team]} size={26} />{t.name}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, color: C.muted, fontSize: 14, marginTop: 3 }}>
              <Logo src={t.logos[t.away]} size={18} />{t.away}<span>@</span>
              <Logo src={t.logos[t.home]} size={18} />{t.home}
            </div>
            {t.when && <div style={{ display: "inline-block", marginTop: 6, background: "#2a1214", borderRadius: 8, padding: "3px 8px", fontSize: 13, fontWeight: 800 }}>🕐 {whenText(t)}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen" style={{ border: 0, background: "transparent", color: C.muted, cursor: "pointer", padding: 4 }}><X size={22} /></button>
        </div>

        {/* Kennzahlen */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
          <Box title={`Letzte ${t.n}`} big={`${t.hits}/${t.n}`} color={t.hits / Math.max(1, t.n) >= 0.7 ? C.green : C.gold}>
            <div style={{ display: "flex", gap: 2, justifyContent: "center", marginTop: 4 }}>
              {t.dots.map((ok, i) => <span key={i} style={{ width: 7, height: 7, borderRadius: 2, background: ok ? C.green : C.red }} />)}
            </div>
          </Box>
          <Box title="Letztes Duell" big={t.duel?.val ?? "–"} color={t.duel ? (t.duel.ok ? C.green : C.red) : C.muted} glow={!!t.duel}>
            <div style={{ fontSize: 11, color: C.muted }}>{t.duel ? `vs ${t.opp} · ${t.duel.date}` : "kein Duell zuletzt"}</div>
          </Box>
          <Box title={`${t.what} · Betano`} big={de(t.odds, 2)} color={C.text}>
            <div style={{ fontSize: 11, color: C.muted }}>Chance {Math.round(t.chance * 100)} %</div>
          </Box>
        </div>

        {/* Warum */}
        <div style={{ border: `1px solid ${C.green}55`, background: "#10251a", borderRadius: 14, padding: "12px 14px" }}>
          <div style={{ fontWeight: 900, fontSize: 17, marginBottom: 6 }}>Warum {t.lastName}?</div>
          {t.reasons.length ? (
            <div style={{ display: "grid", gap: 7 }}>
              {t.reasons.map((w, i) => (
                <div key={i} style={{ display: "flex", gap: 8, fontSize: 14, lineHeight: 1.35 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: w.good ? C.green : C.red, marginTop: 6, flexShrink: 0 }} />
                  <span><Segs seg={w.seg} /></span>
                </div>
              ))}
            </div>
          ) : <div style={{ color: C.muted, fontSize: 14 }}>Keine besonderen Einflüsse – die Chance kommt aus Trefferquote und Prognose.</div>}
          {t.forecast !== undefined && <div style={{ color: C.muted, fontSize: 13, marginTop: 8 }}>Prognose fürs Spiel: <b style={{ color: C.text }}>{de(t.forecast)} {t.unit}</b>{t.minutes ? ` · ~${Math.round(t.minutes)} Min.` : ""}</div>}
        </div>

        {/* Letzte 10 */}
        {t.games.length > 0 && <div>
          <div style={{ fontWeight: 900, marginBottom: 8 }}>Letzte {t.games.length} Spiele · {t.word}{t.yesNo ? "" : ` (Ziel ${t.target})`}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
            {t.games.map((g, i) => (
              <div key={i} style={{ background: g.ok ? "#1d7a52" : "#b8432f", borderRadius: 10, padding: "6px 2px", textAlign: "center", boxShadow: g.vsOpp ? `0 0 0 2px ${C.glow}` : "none" }}>
                <div style={{ fontWeight: 900, fontSize: 19 }}>{g.val}{!t.yesNo && <span style={{ fontSize: 10, fontWeight: 700 }}> {t.unit}</span>}</div>
                <div style={{ fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                  {g.ha}<Logo src={t.logos[g.opp]} size={13} />{g.opp}
                </div>
                <div style={{ fontSize: 10, opacity: 0.85 }}>{g.date}</div>
              </div>
            ))}
          </div>
        </div>}

        {t.seasonAvg !== undefined && (
          <div style={{ background: "#241012", borderRadius: 10, padding: "8px 10px", textAlign: "center", fontSize: 14 }}>
            Schnitt {t.seasonLabel} <b style={{ color: C.green }}>{de(t.seasonAvg)} {t.word}</b>{t.seasonGames ? ` in ${t.seasonGames} Spielen` : ""}
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={share} disabled={busy}
            style={{ flex: 1, border: `1px solid ${C.gold}`, borderRadius: 999, padding: "12px 10px", fontWeight: 900, fontSize: 15, cursor: busy ? "default" : "pointer", background: "transparent", color: C.gold, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <Share2 size={17} /> {busy ? "Bild wird erstellt …" : "Als Bild teilen"}
          </button>
          {onAdd && (
            <button type="button" onClick={onAdd} disabled={added}
              style={{ flex: 1, border: 0, borderRadius: 999, padding: "12px 10px", fontWeight: 900, fontSize: 15, cursor: added ? "default" : "pointer", background: added ? "#2a1214" : "#ff6a00", color: added ? C.muted : "#fff" }}>
              {added ? "✓ Im Schein" : "+ In den Schein"}
            </button>
          )}
        </div>
        {msg && <div style={{ color: C.muted, fontSize: 13, textAlign: "center" }}>{msg}</div>}
      </div>
    </div>
  );
}

function Box({ title, big, color, glow, children }: { title: string; big: string; color: string; glow?: boolean; children?: React.ReactNode }) {
  return (
    <div style={{ border: `1.5px solid ${glow ? C.glow : C.border}`, borderRadius: 12, padding: "8px 4px", textAlign: "center", background: C.card }}>
      <div style={{ fontSize: 11, color: C.muted, fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: 24, fontWeight: 900, color, lineHeight: 1.15 }}>{big}</div>
      {children}
    </div>
  );
}
