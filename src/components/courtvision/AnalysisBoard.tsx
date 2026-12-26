"use client";

import { useEffect, useMemo, useState } from "react";
import type { Pick } from "./CombinedPicks";
import KombiVideo from "./KombiVideo";
import { pickHit, sportPickText } from "../../lib/nba/picks";

/* Teamfarben (Primärfarbe) für den Kartenverlauf */
export const TEAM_COLORS: Record<string, string> = {
  ATL: "#C8102E", BOS: "#6b0f18", BKN: "#444444", CHA: "#1D1160", CHI: "#CE1141",
  CLE: "#860038", DAL: "#00538C", DEN: "#0E2240", DET: "#1D42BA", GSW: "#1D428A",
  HOU: "#CE1141", IND: "#002D62", LAC: "#C8102E", LAL: "#552583", MEM: "#5D76A9",
  MIA: "#98002E", MIL: "#3e090e", MIN: "#236192", NOP: "#0C2340", NYK: "#006BB6",
  OKC: "#007AC1", ORL: "#0077C0", PHI: "#006BB6", PHX: "#1D1160", POR: "#E03A3E",
  SAC: "#5A2D81", SAS: "#4b5563", TOR: "#CE1141", UTA: "#002B5C", WAS: "#002B5C",
};

const LOGO_CODES: Record<string, string> = {
  GSW: "gs", NOP: "no", NYK: "ny", SAS: "sa", UTA: "utah",
};

export function teamLogo(abbreviation: string) {
  const code = LOGO_CODES[abbreviation.toUpperCase()] ?? abbreviation.toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nba/500/${code}.png`;
}

const C = {
  hit: "#4fca83",
  miss: "#d65d5d",
  warn: "#e23c3c",
  line: "#e23c3c",
  card: "#1f080a",
  border: "#3f372c",
  text: "#f3f0ed",
  muted: "#a39c92",
};

export type Row = {
  pick: Pick;
  values: number[]; // neuestes -> ältestes (links = neuestes)
  hits: number;
  sample: number;
  rate?: number; // 0..1, historisch oder Modell
  rateSource: "hist" | "model" | "none";
  form?: number; // Treffer in den letzten 5
  ev?: number;
  team?: string;
};

export function isMilestone(pick: Pick) {
  return pick.market === "DD" || pick.market === "TD" || !!pick.binary;
}

/* Gleiche Trefferregel wie im restlichen CourtVision-Code */
export function isHit(pick: Pick, raw: number) {
  return pickHit(pick, isMilestone(pick) ? (raw ? 1 : 0) : raw);
}

export function buildRow(pick: Pick): Row {
  // recentValues kommen neuestes zuerst – so bleibt es auch in der Grafik (links = neuestes)
  const newestFirst = (pick.recentValues ?? []).filter((v) => Number.isFinite(v) && (v >= 0 || pick.market === "HANDICAP")).slice(0, 15);
  const values = newestFirst;
  const hits = values.filter((v) => isHit(pick, v)).length;
  const sample = values.length;

  let rate: number | undefined;
  let rateSource: Row["rateSource"] = "none";
  if (pick.probability !== undefined && pick.marketProbability !== undefined) {
    // Tipp auf eine echte Marktlinie: geschätzte Chance statt Rückblick-Quote.
    rate = pick.probability / 100;
    rateSource = "model";
  } else if (pick.hitRate !== undefined) {
    rate = pick.hitRate;
    rateSource = "hist";
  } else if (sample > 0) {
    rate = hits / sample;
    rateSource = "hist";
  }

  const last5 = newestFirst.slice(0, 5);
  const form = last5.length ? last5.filter((v) => isHit(pick, v)).length : undefined;
  const odds = typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1 ? pick.odds : undefined;
  const ev = rate !== undefined && odds !== undefined ? rate * odds - 1 : undefined;
  const team = pick.teamAbbreviation ?? (pick.type !== "Spieler" ? pick.name : undefined);

  return { pick, values, hits, sample: pick.sampleSize ?? sample, rate, rateSource, form, ev, team };
}

const glow = (rate?: number) => rate === undefined ? "#5e564c" : rate >= 0.75 ? C.hit : rate >= 0.6 ? C.warn : C.miss;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const de = (x: number) => x.toFixed(2).replace(".", ",");

export function pickLabel(pick: Pick) {
  if (pick.sport && pick.label) return pick.statLabel ? sportPickText(pick) : pick.binary ? `${pick.name}: ${pick.label}` : pick.label;
  if (pick.market === "DD") return "Double-Double";
  if (pick.market === "TD") return "Triple-Double";
  if (pick.market === "WINNER") return "Sieg";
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
  const showLine = !milestone && pick.market !== "WINNER" && pick.market !== "HANDICAP";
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
  const bg = team ? TEAM_COLORS[team.toUpperCase()] ?? "#3a1216" : "#3a1216";
  const src = pick.type === "Spieler" ? pick.playerImage : pick.teamLogo ?? (team ? teamLogo(team) : undefined);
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
  const teamColor = team ? TEAM_COLORS[team.toUpperCase()] ?? "#28231c" : "#28231c";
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
        {row.rateSource === "model" ? "Chance" : "Trefferquote"}: <span style={{ color: g }}>{rate !== undefined ? pct(rate) : "–"}</span>
      </div>
      {pick.marketProbability !== undefined && (
        <div style={{ fontSize: 10, color: C.muted, textAlign: "center", marginTop: 4 }}>
          Markt {Math.round(pick.marketProbability)}% · {pick.marketBooks ?? 0} Buchmacher
        </div>
      )}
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

/** Kombi-Kennzahlen: Chance (Trefferquoten multipliziert), Gesamtquote, EV. */
export function comboStats(rows: Row[]) {
  const withRate = rows.filter((r) => r.rate !== undefined);
  const withOdds = rows.filter((r) => typeof r.pick.odds === "number" && r.pick.odds >= 1);
  const p = withRate.reduce((a, r) => a * (r.rate as number), 1);
  const q = withOdds.reduce((a, r) => a * (r.pick.odds as number), 1);
  const complete = withRate.length === rows.length && withOdds.length === rows.length;
  return { p, q, hasOdds: withOdds.length > 0, complete, ev: complete ? p * q - 1 : undefined };
}

function ComboSummary({ rows }: { rows: Row[] }) {
  if (!rows.length) return null;
  const { p, q, complete, ev, hasOdds } = comboStats(rows);
  const col = p >= 0.6 ? C.hit : p >= 0.3 ? C.warn : C.miss;
  return (
    <div style={{ background: "#15120d", border: `1.5px solid ${col}`, borderRadius: 14, padding: 14, boxShadow: `0 0 16px -6px ${col}`, marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontStyle: "italic", fontSize: 16, textTransform: "uppercase" }}>🧾 Deine Kombi · {rows.length} Legs</strong>
        {!complete && <span style={{ fontSize: 11, color: C.warn }}>Nicht für alle Tipps Quote/Trefferquote vorhanden</span>}
      </div>
      <div style={{ height: 9, borderRadius: 5, background: "#2a251f", overflow: "hidden", margin: "10px 0" }}>
        <div style={{ height: "100%", width: `${p * 100}%`, background: col }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", textAlign: "center", fontSize: 10, color: C.muted }}>
        <div>Chance<b style={{ display: "block", fontSize: 19, color: col }}>{(p * 100).toFixed(p < 0.1 ? 1 : 0)}%</b></div>
        <div>Gesamtquote<b style={{ display: "block", fontSize: 19, color: C.text }}>{hasOdds ? de(q) : "–"}</b></div>
        <div>EV<b style={{ display: "block", fontSize: 19, color: ev === undefined ? C.muted : ev >= 0 ? C.hit : C.miss }}>{ev === undefined ? "–" : `${ev >= 0 ? "+" : ""}${Math.round(ev * 100)}%`}</b></div>
      </div>
      {rows.length >= 5 && <p style={{ margin: "10px 0 0", fontSize: 11, color: C.warn }}>⚠ Ab 5 Legs sinkt die Chance stark – jeder Leg multipliziert das Risiko.</p>}
      <p style={{ margin: "8px 0 0", fontSize: 10, color: C.muted }}>Chance = Trefferquoten multipliziert (ohne Korrelation). EV = Chance × Quote − 1.</p>
    </div>
  );
}

export default function AnalysisBoard({ picks, onOpenPick }: { picks: Pick[]; onOpenPick: (id: string) => void }) {
  const [view, setView] = useState<"tiles" | "list">("tiles");
  const [sortKey, setSortKey] = useState<SortKey>("ev");
  const rows = useMemo(() => picks.map(buildRow), [picks]);
  const sorted = useMemo(() => [...rows].sort((a, b) => SORTS[sortKey][1](b) - SORTS[sortKey][1](a)), [rows, sortKey]);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState("");
  const [handle, setHandle] = useState("@courtedge");

  useEffect(() => {
    try {
      setHandle(window.localStorage.getItem("cv-tiktok-handle") ?? "@courtedge");
    } catch {
      // Speicher gesperrt – Feld bleibt leer
    }
  }, []);

  function changeHandle(value: string) {
    setHandle(value);
    try {
      window.localStorage.setItem("cv-tiktok-handle", value);
    } catch {
      // egal, gilt dann nur für diese Sitzung
    }
  }

  async function shareTiktok(kind: "slides" | "sheet" | "caption") {
    setShareBusy(true);
    setShareStatus("");
    try {
      const [{ shareTiktokSlides, shareTiktokCaption, normalizeHandle }, { shareMessage }] = await Promise.all([
        import("./shareTiktok"),
        import("./shareSlip"),
      ]);
      const name = normalizeHandle(handle);
      const outcome = kind === "caption" ? await shareTiktokCaption(picks, name) : await shareTiktokSlides(picks, name, kind === "sheet");
      setShareStatus(
        kind !== "caption" && outcome === "downloaded"
          ? kind === "sheet" ? "Zettel gespeichert, Beschreibung kopiert." : `${picks.length + 1} Bilder gespeichert, Beschreibung kopiert.`
          : shareMessage[outcome]
      );
      if (outcome !== "cancelled") setShareOpen(false);
    } catch (error) {
      console.warn("TikTok-Export fehlgeschlagen:", error);
      setShareStatus("Export hat nicht geklappt.");
    } finally {
      setShareBusy(false);
    }
  }

  async function share(kind: "image" | "text") {
    setShareBusy(true);
    setShareStatus("");
    try {
      // Erst beim Klick laden – hält die Kombi-Ansicht schlank.
      const [{ shareAnalysisImage, shareAnalysisText }, { shareMessage }] = await Promise.all([
        import("./shareAnalysis"),
        import("./shareSlip"),
      ]);
      // Bild = das, was gerade zu sehen ist: Kacheln oder Liste in der gewählten Sortierung
      const shown = view === "list" ? sorted.map((row) => row.pick) : picks;
      const outcome = kind === "image"
        ? await shareAnalysisImage(shown, view === "list" ? { view: "list", sortLabel: SORTS[sortKey][0] } : { view: "tiles" })
        : await shareAnalysisText(shown);
      setShareStatus(shareMessage[outcome]);
      if (outcome !== "cancelled") setShareOpen(false);
    } catch (error) {
      console.warn("Analyse teilen fehlgeschlagen:", error);
      setShareStatus("Teilen hat nicht geklappt.");
    } finally {
      setShareBusy(false);
    }
  }

  const tabStyle = (on: boolean) => ({
    background: on ? C.hit : "#1e1b15",
    color: on ? "#140406" : C.muted,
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
        <button
          type="button"
          onClick={() => { setShareOpen((v) => !v); setShareStatus(""); }}
          aria-expanded={shareOpen}
          style={{ ...tabStyle(shareOpen), marginLeft: "auto", background: shareOpen ? "#3a1d20" : "#1e1b15", color: C.text, borderColor: shareOpen ? C.hit : C.border }}
        >
          📤 Teilen
        </button>
      </div>
      {(shareOpen || shareStatus) && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "-2px 0 12px" }}>
          {shareOpen && (
            <>
              <span style={{ fontSize: 12, color: C.muted, fontWeight: 700 }}>Kombi teilen als</span>
              <button type="button" disabled={shareBusy} onClick={() => share("image")} style={{ ...tabStyle(false), color: C.text, opacity: shareBusy ? 0.6 : 1 }}>🖼️ Bild</button>
              <button type="button" disabled={shareBusy} onClick={() => share("text")} style={{ ...tabStyle(false), color: C.text, opacity: shareBusy ? 0.6 : 1 }}>📝 Text</button>
              {shareBusy && <span style={{ fontSize: 12, color: C.muted }}>Bild wird erstellt …</span>}
              <div style={{ flexBasis: "100%", height: 0 }} />
              <span style={{ fontSize: 12, color: C.muted, fontWeight: 700 }}>TikTok / Reels (9:16, ohne Quoten)</span>
              <input
                type="text"
                value={handle}
                onChange={(event) => changeHandle(event.target.value)}
                placeholder="@courtedge"
                aria-label="Account-Name für das Wasserzeichen"
                maxLength={30}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                style={{ background: "#1e1b15", color: C.text, border: `1px solid ${C.border}`, borderRadius: 20, padding: "7px 12px", fontSize: 13, width: 150 }}
              />
              <button type="button" disabled={shareBusy} onClick={() => shareTiktok("sheet")} style={{ ...tabStyle(false), color: C.text, opacity: shareBusy ? 0.6 : 1 }}>📋 Zettel</button>
              <button type="button" disabled={shareBusy} onClick={() => shareTiktok("slides")} style={{ ...tabStyle(false), color: C.text, opacity: shareBusy ? 0.6 : 1 }}>🎬 Zettel + Details</button>
              <button type="button" disabled={shareBusy} onClick={() => shareTiktok("caption")} style={{ ...tabStyle(false), color: C.text, opacity: shareBusy ? 0.6 : 1 }}>📝 Beschreibung</button>
              <KombiVideo rows={rows} onStatus={setShareStatus} />
            </>
          )}
          {shareStatus && <span role="status" style={{ fontSize: 12, color: C.hit, fontWeight: 700 }}>{shareStatus}</span>}
        </div>
      )}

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
                style={{ background: "#1e1b15", color: k === sortKey ? C.text : C.muted, border: `1px solid ${k === sortKey ? C.line : C.border}`, borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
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
