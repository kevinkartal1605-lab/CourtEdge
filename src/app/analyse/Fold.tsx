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
