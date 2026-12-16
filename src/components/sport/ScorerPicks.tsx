"use client";

import { createContext, useContext } from "react";
import { AddToSlip } from "./SportSlip";
import { useSportNav } from "./NavContext";
import type { SlipLeg } from "./useSportSlip";

const C = { soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", win: "#6fd492" };

export type ScorerPick = {
  playerId: string;
  name: string;
  team: string;
  position?: string;
  /** Chance in %, dass er trifft */
  pct: number;
  /** z. B. „Ø 0,52 Tore · 4 in den letzten 10“ */
  detail: string;
  leg: SlipLeg;
};

/** eventId → Torschützen/TD-Kandidaten (nur die „Ja“-Fälle) */
export const ScorerContext = createContext<Record<string, ScorerPick[]>>({});

/** Wahrscheinlichkeit für mindestens ein Tor/TD bei Erwartungswert λ (Poisson) */
export const anytime = (lambda: number) => (1 - Math.exp(-Math.max(0, lambda))) * 100;

export function ScorerPicks({ eventId, title, onOpenPlayer }: { eventId: string; title: string; onOpenPlayer?: (id: string) => void }) {
  const picks = useContext(ScorerContext)[eventId];
  const nav = useSportNav();
  onOpenPlayer = onOpenPlayer ?? nav.openPlayer;
  if (!picks?.length) return null;
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: C.gold, fontWeight: 800 }}>{title}</div>
      {picks.map((p) => <PickRow key={p.playerId} pick={p} onOpenPlayer={onOpenPlayer} />)}
    </div>
  );
}

export function PickRow({ pick, onOpenPlayer, showMatch }: { pick: ScorerPick; onOpenPlayer?: (id: string) => void; showMatch?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <button type="button" onClick={() => onOpenPlayer?.(pick.playerId)} disabled={!onOpenPlayer}
        style={{ flex: 1, minWidth: 0, background: "none", border: 0, padding: 0, textAlign: "left", color: C.text, cursor: onOpenPlayer ? "pointer" : "default" }}>
        <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pick.name} <span style={{ fontWeight: 400, color: C.muted, fontSize: 12 }}>{pick.team}{pick.position ? ` · ${pick.position}` : ""}</span></b>
        <span style={{ fontSize: 11, color: C.muted }}>{showMatch ? `${pick.leg.matchLabel} · ` : ""}{pick.detail}</span>
      </button>
      <span style={{ fontWeight: 900, fontSize: 17, color: pick.pct >= 50 ? C.win : C.gold, minWidth: 48, textAlign: "right" }}>{Math.round(pick.pct)} %</span>
      <AddToSlip leg={{ ...pick.leg, rate: Math.round(pick.pct) }} />
    </div>
  );
}

/** Alle Kandidaten über alle Spiele, beste zuerst – für Dashboard/Kombis */
export function AllScorerPicks({ title, intro, onOpenPlayer }: { title: string; intro: string; onOpenPlayer?: (id: string) => void }) {
  const nav = useSportNav();
  onOpenPlayer = onOpenPlayer ?? nav.openPlayer;
  const all = Object.values(useContext(ScorerContext)).flat().sort((a, b) => b.pct - a.pct);
  return (
    <section style={{ background: "#180b0c", border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: C.gold, fontWeight: 800 }}>{title}</div>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{intro}</div>
      </div>
      {all.length === 0 ? <span style={{ color: C.muted, fontSize: 13 }}>Für die nächsten Spiele gibt's gerade keinen klaren Kandidaten.</span>
        : all.map((p) => <PickRow key={`${p.leg.eventId}-${p.playerId}`} pick={p} onOpenPlayer={onOpenPlayer} showMatch />)}
    </section>
  );
}
