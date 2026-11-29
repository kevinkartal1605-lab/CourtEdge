"use client";

import { useMemo, useState } from "react";
import type { Pick } from "./CombinedPicks";
import { adjustHitRate } from "../../lib/nba/hit-rate";

/* Teamfarben (Primärfarbe) für den Kartenverlauf */
const TEAM_COLORS: Record<string, string> = {
  ATL: "#C8102E", BOS: "#007A33", BKN: "#444444", CHA: "#1D1160", CHI: "#CE1141",
  CLE: "#860038", DAL: "#00538C", DEN: "#0E2240", DET: "#1D42BA", GSW: "#1D428A",
  HOU: "#CE1141", IND: "#002D62", LAC: "#C8102E", LAL: "#552583", MEM: "#5D76A9",
  MIA: "#98002E", MIL: "#00471B", MIN: "#236192", NOP: "#0C2340", NYK: "#006BB6",
  OKC: "#007AC1", ORL: "#0077C0", PHI: "#006BB6", PHX: "#1D1160", POR: "#E03A3E",
  SAC: "#5A2D81", SAS: "#4b5563", TOR: "#CE1141", UTA: "#002B5C", WAS: "#002B5C",
};

const LOGO_CODES: Record<string, string> = {
  GSW: "gs", NOP: "no", NYK: "ny", SAS: "sa", UTA: "utah",
};

function teamLogo(abbreviation: string) {
  const code = LOGO_CODES[abbreviation.toUpperCase()] ?? abbreviation.toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nba/500/${code}.png`;
}

const C = {
  hit: "#4fca83",
  miss: "#d65d5d",
  warn: "#e7a34e",
  line: "#f2a34b",
  card: "#111a17",
  border: "#2b4038",
  text: "#edf3f0",
  muted: "#91a49a",
};

type Row = {
  pick: Pick;
  values: number[]; // ältestes -> neuestes
  hits: number;
  sample: number;
  rate?: number; // 0..1, historisch oder Modell
  rateSource: "hist" | "model" | "none";
  form?: number; // Treffer in den letzten 5
  ev?: number;
  team?: string;
};

function isMilestone(pick: Pick) {
  return pick.market === "DD" || pick.market === "TD";
}

/* Gleiche Trefferregel wie im restlichen CourtVision-Code */
function isHit(pick: Pick, raw: number) {
  const value = isMilestone(pick) ? (raw ? 1 : 0) : raw;
  return pick.direction === "UNDER" ? value <= pick.line : value >= pick.line;
}

function buildRow(pick: Pick): Row {
  // recentValues kommen neuestes zuerst -> für die Grafik umdrehen
  const newestFirst = (pick.recentValues ?? []).filter((v) => Number.isFinite(v) && v >= 0).slice(0, 15);
  const values = newestFirst.slice().reverse();
  const hits = values.filter((v) => isHit(pick, v)).length;
  const sample = values.length;

  let rate: number | undefined;
  let rateSource: Row["rateSource"] = "none";
  if (pick.hitRate !== undefined) {
    // Kleine Stichproben Richtung 50 % ziehen (siehe hit-rate.ts)
    rate = adjustHitRate(pick.hitRate, pick.sampleSize ?? sample);
    rateSource = "hist";
  } else if (typeof pick.probability === "number") {
    rate = pick.probability / 100;
    rateSource = "model";
  } else if (sample > 0) {
    rate = adjustHitRate(hits / sample, sample);
    rateSource = "hist";
  }

  const last5 = newestFirst.slice(0, 5);
  const form = last5.length ? last5.filter((v) => isHit(pick, v)).length : undefined;
  const odds = typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1 ? pick.odds : undefined;
  const ev = rate !== undefined && odds !== undefined ? rate * odds - 1 : undefined;
  const team = pick.teamAbbreviation ?? (pick.type !== "Spieler" ? pick.name : undefined);

  return { pick, values, hits, sample: pick.sampleSize ?? sample, rate, rateSource, form, ev, team };
}

const glow = (rate?: number) => rate === undefined ? "#4b5f57" : rate >= 0.75 ? C.hit : rate >= 0.6 ? C.warn : C.miss;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const de = (x: number) => x.toFixed(2).replace(".", ",");

function pickLabel(pick: Pick) {
  if (pick.market === "DD") return "Double-Double";
  if (pick.market === "TD") return "Triple-Double";
  if (pick.market === "WINNER") return pick.marketLabel ?? "Sieg";
  if (pick.market === "HANDICAP") return `Handicap ${pick.line > 0 ? "+" : ""}${pick.line.toFixed(1)}`;
  const m = pick.market === "TOTAL" ? "Gesamt" : pick.market === "TEAM" ? "Team" : pick.market ?? "";
  return `${m} ${pick.line.toFixed(1)}`;
}

function DirectionTag({ pick }: { pick: Pick }) {
  const color = pick.direction === "UNDER" ? "#56b9f2" : pick.direction === "OVER" || pick.direction === "SIEG" ? C.hit : C.warn;
  return <span style={{ color, fontWeight: 900 }}>{pick.direction}</span>;
}

function EvBadge({ ev }: { ev?: number }) {
  if (ev === undefined) return null;
  const pos = ev >= 0;
  return (
    <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 5, whiteSpace: "nowrap", background: pos ? "#14532d" : "#450a0a", color: pos ? "#86efac" : "#fca5a5" }}>
      EV {pos ? "+" : ""}{Math.round(ev * 100)}%
    </span>
  );
}

function MiniChart({ row, height }: { row: Row; height: number }) {
  const { pick, values } = row;
  if (!values.length) return <div style={{ height, display: "grid", placeItems: "center", color: C.muted, fontSize: 10 }}>Keine Verlaufsdaten</div>;
  const milestone = isMilestone(pick);
  const showLine = !milestone && pick.market !== "WINNER";
  const max = milestone ? 1 : Math.max(1, ...values, pick.line * 1.3);
  return (
    <div style={{ position: "relative", height, display: "flex", alignItems: "flex-end", gap: 2 }}>
      {values.map((v, i) => {
        const hit = isHit(pick, v);
        const h = milestone ? (v ? 100 : 15) : Math.max(8, (v / max) * 100);
        return (
          <div
            key={i}
            title={milestone ? (v ? "Ja" : "Nein") : String(v)}
            style={{ flex: 1, height: `${h}%`, borderRadius: "2px 2px 0 0", background: hit ? "linear-gradient(#55d58b,#278452)" : "linear-gradient(#e47770,#a83e43)" }}
          />
        );
      })}
      {showLine && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: `${(pick.line / max) * 100}%`, borderTop: `1.5px dashed ${C.line}`, opacity: 0.85, pointerEvents: "none" }} />
      )}
    </div>
  );
}

function Avatar({ row, size }: { row: Row; size: number }) {
  const { pick, team } = row;
  const bg = team ? TEAM_COLORS[team.toUpperCase()] ?? "#263832" : "#263832";
  const src = pick.type === "Spieler" ? pick.playerImage : team ? teamLogo(team) : undefined;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, overflow: "hidden", background: bg, border: "2px solid #ffffff22", display: "grid", placeItems: "center", color: "#fff", fontWeight: 900, fontSize: size / 3 }}>
      {src ? (
        <img
          src={src}
          alt={pick.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => { e.currentTarget.style.display = "none"; }}
          style={{ width: "100%", height: "100%", objectFit: pick.type === "Spieler" ? "cover" : "contain", objectPosition: "top center" }}
        />
      ) : (
        pick.name.split(" ").map((p) => p[0]).join("").slice(0, 2)
      )}
    </div>
  );
}

function Tile({ row, onOpen }: { row: Row; onOpen: () => void }) {
  const { pick, rate, ev, team } = row;
  const g = glow(rate);
  const teamColor = team ? TEAM_COLORS[team.toUpperCase()] ?? "#1b2924" : "#1b2924";
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{ all: "unset", cursor: "pointer", display: "block", boxSizing: "border-box", background: `linear-gradient(160deg, ${teamColor} -40%, ${C.card} 45%)`, border: `1.5px solid ${g}`, borderRadius: 12, padding: 10, boxShadow: `0 0 14px -4px ${g}`, color: C.text }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Avatar row={row} size={42} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 10, color: C.muted, fontWeight: 700, textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pick.gameLabel}</div>
          <div style={{ fontWeight: 800, fontSize: 14, lineHeight: 1.15 }}>{pick.name}</div>
        </div>
      </div>
      <div style={{ marginTop: 8, display: "inline-block", background: "#000a", border: "1px solid #fff2", borderRadius: 6, padding: "3px 8px", fontWeight: 800, fontStyle: "italic", fontSize: 12 }}>
        {pickLabel(pick)} <DirectionTag pick={pick} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.muted, marginTop: 6 }}>
        <span>Prognose <b style={{ color: C.text }}>{pick.value.toFixed(1)}</b></span>
        <span>Quote <b style={{ color: C.text }}>{pick.odds && pick.odds >= 1 ? de(pick.odds) : "–"}</b></span>
      </div>
      <div style={{ marginTop: 7, textAlign: "center", border: `1.5px solid ${g}`, borderRadius: 7, padding: 4, fontWeight: 800, fontSize: 13, background: "#0009" }}>
        {row.rateSource === "model" ? "Modell" : "Bereinigt"}: <span style={{ color: g }}>{rate !== undefined ? pct(rate) : "–"}</span>
      </div>
      <div style={{ marginTop: 6 }}><MiniChart row={row} height={38} /></div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, marginTop: 6 }}>
        <b>{row.hits}/{row.values.length} Treffer</b>
        <EvBadge ev={ev} />
      </div>
      {row.sample > 0 && row.sample < 10 && <div style={{ fontSize: 10, color: C.warn, textAlign: "center", marginTop: 3, fontWeight: 600 }}>⚠ kleine Stichprobe</div>}
    </button>
  );
}

type SortKey = "ev" | "rate" | "form" | "odds";
const SORTS: Record<SortKey, [string, (r: Row) => number]> = {
  ev: ["Value (EV)", (r) => r.ev ?? -9],
  rate: ["Trefferquote", (r) => r.rate ?? -1],
  form: ["Form (L5)", (r) => r.form ?? -1],
  odds: ["Quote", (r) => r.pick.odds ?? 0],
};

function ListRow({ row, pos, onOpen }: { row: Row; pos: number; onOpen: () => void }) {
  const { pick, rate } = row;
  const g = glow(rate);
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{ all: "unset", cursor: "pointer", boxSizing: "border-box", display: "grid", gridTemplateColumns: "22px 40px minmax(0,1fr) auto", gap: 10, alignItems: "center", background: C.card, border: `1px solid ${C.border}`, borderLeft: `4px solid ${g}`, borderRadius: 10, padding: "8px 10px", color: C.text }}
    >
      <div style={{ fontWeight: 900, fontSize: 17, color: C.muted, textAlign: "center" }}>{pos}</div>
      <Avatar row={row} size={40} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pick.name}</div>
        <div style={{ fontSize: 12, color: C.muted }}>
          {pickLabel(pick)} <DirectionTag pick={pick} /> · Quote {pick.odds && pick.odds >= 1 ? de(pick.odds) : "–"}{row.form !== undefined ? ` · L5 ${row.form}/5` : ""}
        </div>
        <div style={{ width: 110, marginTop: 3 }}><MiniChart row={row} height={16} /></div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontSize: 18, fontWeight: 900, color: g }}>{rate !== undefined ? pct(rate) : "–"}</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 3 }}>{row.hits}/{row.values.length}</div>
        <EvBadge ev={row.ev} />
      </div>
    </button>
  );
}

function ComboSummary({ rows }: { rows: Row[] }) {
  const withRate = rows.filter((r) => r.rate !== undefined);
  const withOdds = rows.filter((r) => typeof r.pick.odds === "number" && r.pick.odds >= 1);
  if (!rows.length) return null;
  const p = withRate.reduce((a, r) => a * (r.rate as number), 1);
  const q = withOdds.reduce((a, r) => a * (r.pick.odds as number), 1);
  const complete = withRate.length === rows.length && withOdds.length === rows.length;
  const ev = complete ? p * q - 1 : undefined;
  const col = p >= 0.6 ? C.hit : p >= 0.3 ? C.warn : C.miss;
  return (
    <div style={{ background: "#0d1512", border: `1.5px solid ${col}`, borderRadius: 14, padding: 14, boxShadow: `0 0 16px -6px ${col}`, marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontStyle: "italic", fontSize: 16, textTransform: "uppercase" }}>🧾 Deine Kombi · {rows.length} Legs</strong>
        {!complete && <span style={{ fontSize: 11, color: C.warn }}>Nicht für alle Tipps Quote/Trefferquote vorhanden</span>}
      </div>
      <div style={{ height: 9, borderRadius: 5, background: "#1e2b26", overflow: "hidden", margin: "10px 0" }}>
        <div style={{ height: "100%", width: `${p * 100}%`, background: col }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", textAlign: "center", fontSize: 10, color: C.muted }}>
        <div>Chance<b style={{ display: "block", fontSize: 19, color: col }}>{(p * 100).toFixed(p < 0.1 ? 1 : 0)}%</b></div>
        <div>Gesamtquote<b style={{ display: "block", fontSize: 19, color: C.text }}>{withOdds.length ? de(q) : "–"}</b></div>
        <div>EV<b style={{ display: "block", fontSize: 19, color: ev === undefined ? C.muted : ev >= 0 ? C.hit : C.miss }}>{ev === undefined ? "–" : `${ev >= 0 ? "+" : ""}${Math.round(ev * 100)}%`}</b></div>
      </div>
      {rows.length >= 5 && <p style={{ margin: "10px 0 0", fontSize: 11, color: C.warn }}>⚠ Ab 5 Legs sinkt die Chance stark – jeder Leg multipliziert das Risiko.</p>}
      <p style={{ margin: "8px 0 0", fontSize: 10, color: C.muted }}>Chance = bereinigte Trefferquoten multipliziert (ohne Korrelation). EV = Chance × Quote − 1. Bereinigt heißt: kleine Stichproben werden Richtung 50 % gezogen, z. B. 7/8 → 75 %.</p>
    </div>
  );
}

export default function AnalysisBoard({ picks, onOpenPick }: { picks: Pick[]; onOpenPick: (id: string) => void }) {
  const [view, setView] = useState<"tiles" | "list">("tiles");
  const [sortKey, setSortKey] = useState<SortKey>("ev");
  const rows = useMemo(() => picks.map(buildRow), [picks]);
  const sorted = useMemo(() => [...rows].sort((a, b) => SORTS[sortKey][1](b) - SORTS[sortKey][1](a)), [rows, sortKey]);

  const tabStyle = (on: boolean) => ({
    background: on ? C.hit : "#151f1b",
    color: on ? "#04140a" : C.muted,
    border: `1px solid ${on ? C.hit : C.border}`,
    borderRadius: 20,
    padding: "7px 14px",
    fontWeight: 800,
    fontSize: 13,
    cursor: "pointer",
  });

  return (
    <div style={{ marginTop: 15 }}>
      <ComboSummary rows={rows} />

      <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={tabStyle(view === "tiles")} onClick={() => setView("tiles")}>🟩 Kacheln</button>
        <button type="button" style={tabStyle(view === "list")} onClick={() => setView("list")}>🏆 Liste</button>
        <span style={{ fontSize: 11, color: C.muted, marginLeft: 4 }}>Tippen für Details</span>
      </div>

      {view === "tiles" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 10 }}>
          {rows.map((row) => <Tile key={row.pick.id} row={row} onOpen={() => onOpenPick(row.pick.id)} />)}
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
            {(Object.keys(SORTS) as SortKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortKey(k)}
                style={{ background: "#151f1b", color: k === sortKey ? C.text : C.muted, border: `1px solid ${k === sortKey ? C.line : C.border}`, borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
              >
                {SORTS[k][0]}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {sorted.map((row, i) => <ListRow key={row.pick.id} row={row} pos={i + 1} onOpen={() => onOpenPick(row.pick.id)} />)}
          </div>
        </>
      )}
    </div>
  );
}
