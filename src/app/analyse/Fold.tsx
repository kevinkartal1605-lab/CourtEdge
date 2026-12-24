"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

/** Auf-/Zuklappen mit gespeichertem Zustand (bleibt nach dem Schließen der App) */
export function useOpen(key: string, initial = true): [boolean, () => void] {
  const [open, setOpen] = useState(initial);
  useEffect(() => {
    try { const v = localStorage.getItem(`courtedge-fold-${key}`); if (v !== null) setOpen(v === "1"); } catch { /* egal */ }
  }, [key]);
  const toggle = () => setOpen((o) => {
    try { localStorage.setItem(`courtedge-fold-${key}`, o ? "0" : "1"); } catch { /* egal */ }
    return !o;
  });
  return [open, toggle];
}

export function FoldHead({ open, onToggle, title, extra, size = 20 }: { open: boolean; onToggle: () => void; title: string; extra?: string; size?: number }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open}
      style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "transparent", border: "none", color: "#f5f2ee", padding: "4px 0", cursor: "pointer", textAlign: "left", minHeight: 40 }}>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: size }}>{title}{extra ? <span style={{ color: "#e8b339", fontSize: Math.round(size * 0.7), fontWeight: 700 }}> · {extra}</span> : null}</span>
      <ChevronDown size={22} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s", color: "#a59c90", flex: "0 0 auto" }} />
    </button>
  );
}

/** Mindestquote – gilt für alle Listen, wird gemerkt */
export const ODDS_STEPS = [1, 1.3, 1.5, 1.8, 2, 2.5];
export function useMinOdds(): [number, (v: number) => void] {
  const [v, setV] = useState(1);
  useEffect(() => { try { const x = Number(localStorage.getItem("courtedge-min-odds")); if (x >= 1) setV(x); } catch { /* egal */ } }, []);
  return [v, (x: number) => { setV(x); try { localStorage.setItem("courtedge-min-odds", String(x)); } catch { /* egal */ } }];
}
export function MinOddsChips({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", overflowX: "auto", paddingBottom: 2 }}>
      <span style={{ color: "#a59c90", fontSize: 12, fontWeight: 700, flex: "0 0 auto" }}>Quote ab</span>
      {ODDS_STEPS.map((o) => {
        const on = value === o;
        return (
          <button key={o} type="button" onClick={() => onChange(o)}
            style={{ flex: "0 0 auto", minHeight: 34, padding: "0 12px", borderRadius: 999, fontWeight: 800, cursor: "pointer",
              border: `1px solid ${on ? "#4fca83" : "#322a1e"}`, background: on ? "rgba(79,202,131,.15)" : "transparent", color: on ? "#4fca83" : "#f5f2ee" }}>
            {o === 1 ? "Alle" : o.toFixed(o * 10 % 1 ? 2 : 1).replace(".", ",")}
          </button>
        );
      })}
    </div>
  );
}
