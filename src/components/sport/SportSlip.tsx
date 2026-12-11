"use client";

import { useState, type CSSProperties } from "react";
import { useSportSlip, totalOddsOf, type SlipLeg, type SlipStatus } from "./useSportSlip";

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492", loss: "#e5574f",
};
const euro = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const fmt = (n: number | null | undefined) => (n ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const parseNum = (s: string) => { const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : undefined; };

/** „+“-Knopf neben einem Tipp: legt ihn in den Schein (oder nimmt ihn wieder raus) */
export function AddToSlip({ leg }: { leg: SlipLeg }) {
  const slip = useSportSlip();
  const added = slip.has(leg.id);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); slip.toggle(leg); }}
      aria-label={added ? "Aus dem Schein entfernen" : "Zum Schein hinzufügen"} aria-pressed={added}
      style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, border: `1px solid ${added ? C.gold : C.border}`, background: added ? C.gold : C.soft, color: added ? C.bg : C.gold, fontSize: 22, fontWeight: 900, cursor: "pointer", display: "grid", placeItems: "center" }}>
      {added ? "✓" : "+"}
    </button>
  );
}

function OddsInput({ leg }: { leg: SlipLeg }) {
  const slip = useSportSlip();
  const [raw, setRaw] = useState(leg.odds ? fmt(leg.odds) : "");
  return (
    <input inputMode="decimal" aria-label="Quote" placeholder="Quote" value={raw}
      onChange={(e) => { setRaw(e.target.value); slip.setOdds(leg.id, parseNum(e.target.value)); }}
      style={{ width: 70, minHeight: 40, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 15, fontWeight: 700, textAlign: "center" }} />
  );
}

/** Schwebender Schein-Knopf unten rechts mit Schein und gespeicherten Scheinen */
export default function SportSlip() {
  const slip = useSportSlip();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"aktuell" | "gespeichert">("aktuell");
  const [stakeRaw, setStakeRaw] = useState("10");
  const stake = parseNum(stakeRaw) ?? 0;
  const total = totalOddsOf(slip.legs);

  const settled = slip.saved.filter((s) => s.status !== "offen");
  const staked = settled.reduce((sum, s) => sum + s.stake, 0);
  const returned = settled.reduce((sum, s) => sum + (s.status === "gewonnen" && s.totalOdds ? s.stake * s.totalOdds : 0), 0);

  const chip = (on: boolean) => ({
    flex: 1, minHeight: 40, borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`,
    background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer",
  });
  const statusColor = (s: SlipStatus) => (s === "gewonnen" ? C.win : s === "verloren" ? C.loss : C.muted);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        style={{ position: "fixed", right: 14, bottom: 14, zIndex: 900, minHeight: 50, padding: "0 18px", borderRadius: 999, border: "none", background: C.gold, color: C.bg, fontWeight: 900, fontSize: 15, boxShadow: "0 6px 20px rgba(0,0,0,.5)", cursor: "pointer" }}>
        Schein ({slip.legs.length}){total ? ` · ${fmt(total)}` : ""}
      </button>

      {open && (
        <div role="dialog" aria-modal="true" aria-label="Schein" onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.7)", display: "flex", justifyContent: "center", alignItems: "flex-end" }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 560, maxHeight: "88vh", overflowY: "auto", background: C.card, color: C.text, borderRadius: "18px 18px 0 0", border: `1px solid ${C.border}`, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Schein</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Schließen"
                style={{ width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: C.soft, color: C.text, fontSize: 20, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" style={chip(tab === "aktuell")} onClick={() => setTab("aktuell")}>Aktuell ({slip.legs.length})</button>
              <button type="button" style={chip(tab === "gespeichert")} onClick={() => setTab("gespeichert")}>Gespeichert ({slip.saved.length})</button>
            </div>

            {tab === "aktuell" && (
              slip.legs.length === 0 ? (
                <p style={{ color: C.muted, margin: 0 }}>Noch keine Tipps. Tippe bei einem Tipp auf „+“.</p>
              ) : (
                <>
                  {slip.legs.map((leg) => (
                    <div key={leg.id} style={{ background: C.soft, borderRadius: 12, padding: 10, display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: C.muted }}>{leg.sport} · {new Date(leg.date).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}</div>
                        <div style={{ fontWeight: 800, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{leg.matchLabel}</div>
                        <div style={{ fontSize: 13, color: C.gold, fontWeight: 700 }}>{leg.label}{leg.rate !== undefined ? <span style={{ color: C.muted, fontWeight: 400 }}> · {leg.rate} %</span> : null}</div>
                      </div>
                      <OddsInput leg={leg} />
                      <button type="button" onClick={() => slip.remove(leg.id)} aria-label="Tipp entfernen"
                        style={{ width: 40, height: 40, borderRadius: 10, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 18, cursor: "pointer" }}>×</button>
                    </div>
                  ))}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14 }}>Gesamtquote <b style={{ color: C.gold, fontSize: 18 }}>{fmt(total)}</b></span>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, marginLeft: "auto" }}>
                      Einsatz
                      <input inputMode="decimal" value={stakeRaw} onChange={(e) => setStakeRaw(e.target.value)}
                        style={{ width: 70, minHeight: 40, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 15, fontWeight: 700, textAlign: "center" }} />
                      €
                    </label>
                  </div>
                  <div style={{ fontSize: 13, color: C.muted }}>Möglicher Gewinn: <b style={{ color: C.win }}>{total ? euro(stake * total) : "Quoten eintragen"}</b></div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" onClick={() => { slip.save(stake); setTab("gespeichert"); }}
                      style={{ flex: 2, minHeight: 48, borderRadius: 12, border: "none", background: C.gold, color: C.bg, fontWeight: 900, fontSize: 15, cursor: "pointer" }}>Schein speichern</button>
                    <button type="button" onClick={() => slip.clear()}
                      style={{ flex: 1, minHeight: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 700, cursor: "pointer" }}>Leeren</button>
                  </div>
                </>
              )
            )}

            {tab === "gespeichert" && (
              <>
                {settled.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
                    <div style={{ background: C.soft, borderRadius: 10, padding: 8 }}><div style={{ fontSize: 11, color: C.muted }}>Einsatz</div><b>{euro(staked)}</b></div>
                    <div style={{ background: C.soft, borderRadius: 10, padding: 8 }}><div style={{ fontSize: 11, color: C.muted }}>Ausgezahlt</div><b>{euro(returned)}</b></div>
                    <div style={{ background: C.soft, borderRadius: 10, padding: 8 }}><div style={{ fontSize: 11, color: C.muted }}>Bilanz</div><b style={{ color: returned - staked >= 0 ? C.win : C.loss }}>{euro(returned - staked)}</b></div>
                  </div>
                )}
                {slip.saved.length === 0 && <p style={{ color: C.muted, margin: 0 }}>Noch keine gespeicherten Scheine.</p>}
                {slip.saved.map((s) => (
                  <div key={s.id} style={{ background: C.soft, borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 8, borderLeft: `3px solid ${statusColor(s.status)}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.muted }}>
                      <span>{new Date(s.createdAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })} · {s.legs.length} Tipps</span>
                      <span>Quote {fmt(s.totalOdds)} · {euro(s.stake)}</span>
                    </div>
                    {s.legs.map((l) => (
                      <div key={l.id} style={{ fontSize: 12 }}><span style={{ color: C.muted }}>{l.sport}:</span> {l.matchLabel} – <b style={{ color: C.gold }}>{l.label}</b>{l.odds ? ` @ ${fmt(l.odds)}` : ""}</div>
                    ))}
                    <div style={{ display: "flex", gap: 6 }}>
                      {(["offen", "gewonnen", "verloren"] as const).map((st) => (
                        <button type="button" key={st} onClick={() => slip.setStatus(s.id, st)}
                          style={{ flex: 1, minHeight: 38, borderRadius: 10, border: `1px solid ${s.status === st ? statusColor(st) : C.border}`, background: s.status === st ? statusColor(st) : "transparent", color: s.status === st ? C.bg : C.text, fontWeight: 800, fontSize: 12, cursor: "pointer", textTransform: "capitalize" }}>{st}</button>
                      ))}
                      <button type="button" onClick={() => slip.deleteSaved(s.id)} aria-label="Schein löschen"
                        style={{ width: 40, minHeight: 38, borderRadius: 10, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer" }}>×</button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Tabellenzelle mit Prozentwert: Antippen legt den Tipp in den Schein (nochmal: raus) */
export function SlipCell({ leg, text, color, style }: { leg: SlipLeg | null; text: string; color: string; style: CSSProperties }) {
  const slip = useSportSlip();
  if (!leg) return <td style={{ ...style, color }}>{text}</td>;
  const added = slip.has(leg.id);
  return (
    <td style={{ ...style, padding: "4px 2px" }}>
      <button type="button" onClick={() => slip.toggle(leg)} aria-pressed={added}
        aria-label={`${leg.label}: ${text} – ${added ? "aus dem Schein entfernen" : "zum Schein hinzufügen"}`}
        style={{ minWidth: 58, minHeight: 36, padding: "4px 8px", borderRadius: 8, border: `1px solid ${added ? C.gold : C.border}`, background: added ? C.gold : "rgba(255,255,255,.03)", color: added ? C.bg : color, fontWeight: 800, fontSize: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
        {added ? "✓ " : ""}{text}
      </button>
    </td>
  );
}
