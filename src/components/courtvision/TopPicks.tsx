"use client";

import { useMemo, useState } from "react";
import { Flame, ChevronRight, ChevronDown, RefreshCw } from "lucide-react";

import type { NbaGame, GameForecast, TeamSeasonStat } from "../../lib/nba/types";
import {
  type ScoredPick,
  buildAutoCandidates,
  isTodayOrTomorrow,
  selectSmartPicks,
} from "../../lib/nba/picks";

type Props = {
  games: NbaGame[];
  forecasts: GameForecast[];
  teamStats?: TeamSeasonStat[];
  onAdopt: (ids: string[]) => void;
  /** Startet zugeklappt; Kopfzeile antippen klappt auf/zu */
  defaultOpen?: boolean;
};

const ORANGE = "#e23c3c";
const GREEN = "#e8b339";

function scoreColor(score: number) {
  if (score >= 80) return GREEN;
  if (score >= 70) return "#e7bc57";
  return ORANGE;
}

function marketShort(pick: ScoredPick) {
  if (pick.market === "WINNER") return "SIEG";
  if (pick.market === "DD") return "DOUBLE-DOUBLE";
  if (pick.type === "Gesamtpunkte") return "PKT GESAMT";
  if (pick.type === "Team") return "TEAM-PKT";
  return "PKT";
}

function betLabel(pick: ScoredPick) {
  if (pick.market === "WINNER" || pick.market === "DD") return marketShort(pick);
  const dir = pick.direction === "UNDER" ? "U" : "Ü";
  return `${dir} ${pick.line.toFixed(1).replace(".", ",")}`;
}

function title(pick: ScoredPick) {
  if (pick.type === "Gesamtpunkte") return pick.gameLabel;
  return pick.name;
}

function Avatar({ pick }: { pick: ScoredPick }) {
  const [failed, setFailed] = useState(false);
  const initials = pick.name.split(" ").map((part) => part[0]).join("").slice(0, 2);
  return (
    <div
      style={{
        width: 42, height: 42, borderRadius: "50%", overflow: "hidden", flexShrink: 0,
        background: "#241214", border: "1px solid #403525",
        display: "grid", placeItems: "center", color: "#b3a591", fontWeight: 800, fontSize: 13,
      }}
    >
      {pick.playerImage && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={pick.playerImage}
          alt=""
          onError={() => setFailed(true)}
          style={{ width: "130%", height: "130%", objectFit: "cover", marginTop: 8 }}
        />
      ) : (
        initials
      )}
    </div>
  );
}

export default function TopPicks({ games, forecasts, teamStats = [], onAdopt, defaultOpen = true }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  // Bereits gezeigte Tipps/Spieler, damit "Neue Tipps" wirklich andere liefert.
  const [seen, setSeen] = useState<string[]>([]);

  const candidates = useMemo(() => {
    const relevant = games.filter((game) => isTodayOrTomorrow(game.date));
    return buildAutoCandidates(relevant, forecasts, teamStats);
  }, [games, forecasts, teamStats]);

  const { picks, wrapped } = useMemo(() => {
    const options = { size: 10, maxPerGame: 2, minScore: 60 };
    const remaining = candidates.filter(
      (pick) => !seen.includes(pick.id) && !(pick.playerId && seen.includes(`p-${pick.playerId}`))
    );
    const fresh = selectSmartPicks(remaining, options);
    // Keine neuen guten Tipps mehr übrig → wieder von vorne anfangen.
    if (fresh.length < 3 && seen.length) {
      return { picks: selectSmartPicks(candidates, options), wrapped: true };
    }
    return { picks: fresh, wrapped: false };
  }, [candidates, seen]);

  function refresh() {
    const shown = picks.flatMap((pick) => (pick.playerId ? [pick.id, `p-${pick.playerId}`] : [pick.id]));
    setSeen((current) => (wrapped ? shown : [...current, ...shown]));
  }

  return (
    <section
      style={{
        background: "#180b0c",
        border: "1px solid #322a1e",
        borderRadius: 18,
        padding: open ? "14px 14px 6px" : "12px 14px",
        margin: "0 0 16px",
        color: "#f5f2ee",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: open ? 6 : 0 }}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          style={{ all: "unset", cursor: "pointer", display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}
        >
          <Flame size={17} color={ORANGE} />
          <span style={{ fontSize: 15, fontWeight: 800 }}>Top-Tipps heute</span>
          {!open && picks.length > 0 && (
            <span style={{ fontSize: 11, color: "#938b80", fontWeight: 700 }}>{picks.length}</span>
          )}
          <ChevronDown size={16} color="#938b80" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
        </button>
        {picks.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {open && (
          <button
            type="button"
            onClick={refresh}
            aria-label="Neue Tipps"
            style={{
              display: "flex", alignItems: "center", gap: 4, border: "1px solid #403525", background: "#201012",
              color: "#e2dad0", fontWeight: 700, fontSize: 12, cursor: "pointer", padding: "5px 9px", borderRadius: 999,
            }}
          >
            <RefreshCw size={13} /> Neue Tipps
          </button>
          )}
          <button
            type="button"
            onClick={() => onAdopt(picks.map((pick) => pick.id))}
            style={{
              display: "flex", alignItems: "center", gap: 2, border: 0, background: "none",
              color: GREEN, fontWeight: 700, fontSize: 12, cursor: "pointer", padding: 4,
            }}
          >
            In Kombi <ChevronRight size={15} />
          </button>
          </div>
        )}
      </div>

      {!open ? null : picks.length === 0 ? (
        <p style={{ color: "#9b948b", fontSize: 13, margin: "6px 0 10px" }}>
          Heute ist kein Tipp stark genug.
        </p>
      ) : (
        picks.map((pick, index) => (
          <div
            key={pick.id}
            style={{
              display: "flex", alignItems: "center", gap: 11, padding: "10px 0",
              borderTop: index === 0 ? "none" : "1px solid #291618",
            }}
          >
            <Avatar pick={pick} />

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {title(pick)}
              </div>
              <div style={{ fontSize: 11, color: "#938b80", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {pick.gameLabel} · {pick.reasons[0]}
              </div>
            </div>

            <div style={{ textAlign: "right", flexShrink: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: ORANGE, lineHeight: 1.1 }}>
                {betLabel(pick)}
              </div>
              <div style={{ fontSize: 10, color: "#938b80", fontWeight: 700, letterSpacing: 0.4, marginTop: 2 }}>
                {pick.market === "WINNER" || pick.market === "DD" ? "" : marketShort(pick)}
                <span style={{ color: scoreColor(pick.score), marginLeft: 6 }}>● {pick.score}</span>
              </div>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
