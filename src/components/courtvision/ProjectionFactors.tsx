"use client";

/*
 * Zeigt, WARUM eine Prognose so ausfällt: Back-to-Back, Ruhetage,
 * fehlende Mitspieler, Heim/Auswärts, Gegner-Defense.
 */

import type { ProjectionAdjustment, RestInfo } from "../../lib/nba/types";
import { restLabel } from "../../lib/nba/context";

const GOOD = "var(--cv-accent, #e8b339)";
const BAD = "#ff7b72";
const WARN = "var(--cv-orange, #e23c3c)";
const MUTED = "var(--cv-muted, #aaa49b)";

const KIND_ICON: Record<ProjectionAdjustment["kind"], string> = {
  rest: "🔋",
  "opponent-rest": "🥱",
  injury: "🩹",
  "teammate-out": "➕",
  venue: "🏠",
  defense: "🛡️",
  team: "📈",
  minutes: "⏱️",
};

function effectText(item: ProjectionAdjustment, unit: string): { text: string; tone: string } | null {
  const fmt = (value: number, digits = 1) =>
    `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toLocaleString("de-DE", { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;
  if (item.points !== undefined) {
    return { text: `${fmt(item.points)} ${unit}`, tone: item.points >= 0 ? GOOD : BAD };
  }
  if (item.percent !== undefined) {
    return { text: `${fmt(item.percent)} %`, tone: item.percent >= 0 ? GOOD : BAD };
  }
  return null;
}

export function FactorList({
  adjustments,
  unit = "Pkt.",
  limit,
  emptyText = "Keine besonderen Einflüsse für dieses Spiel.",
}: {
  adjustments?: ProjectionAdjustment[];
  unit?: string;
  limit?: number;
  emptyText?: string;
}) {
  const items = (adjustments ?? []).slice(0, limit ?? undefined);
  if (items.length === 0) {
    return <p style={{ margin: 0, fontSize: 12, color: MUTED }}>{emptyText}</p>;
  }
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
      {items.map((item, index) => {
        const effect = effectText(item, unit);
        return (
          <li
            key={`${item.kind}-${index}`}
            style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, lineHeight: 1.35, minWidth: 0 }}
          >
            <span aria-hidden="true" style={{ width: 18, textAlign: "center", flexShrink: 0 }}>{KIND_ICON[item.kind]}</span>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{item.label}</span>
            {effect && (
              <strong style={{ color: effect.tone, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{effect.text}</strong>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RestBadge({ rest, compact = false }: { rest?: RestInfo; compact?: boolean }) {
  if (!rest || rest.restDays === null) return null;
  const tired = rest.backToBack;
  const rested = !tired && rest.restDays >= 2;
  const color = tired ? WARN : rested ? GOOD : MUTED;
  const label = compact ? (tired ? "B2B" : `${rest.restDays}T Pause`) : restLabel(rest);
  return (
    <span
      title={tired ? "Hat gestern schon gespielt" : `${rest.restDays} freie Tage seit dem letzten Spiel`}
      style={{
        display: "inline-block",
        padding: compact ? "1px 5px" : "2px 8px",
        borderRadius: 99,
        border: `1px solid ${color}`,
        color,
        fontSize: compact ? 9 : 10,
        fontWeight: 800,
        letterSpacing: 0.3,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}
