"use client";

import { useMemo, useState } from "react";
import { useSportSlip, type SlipLeg } from "./useSportSlip";
import { FavLineButton } from "./FavButtons";
import type { Favorite } from "./useFavorites";

/**
 * Leistungsverlauf wie in der NBA-App: Balken der letzten Spiele, verschiebbare
 * Linie (−/+), Über/Unter, Trefferquote und „Zum Wettschein“.
 */
export type ChartPoint = { id: string; date: string; value: number; home: boolean; logo?: string; label?: string;
  /** Starke Mitspieler, die in dem Spiel gefehlt haben */
  without?: string[] };
export type ChartMetric = { key: string; label: string; unit: string; points: ChartPoint[]; step?: number };

const C = { card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", win: "#4fd08a", loss: "#d9605f", red: "#e23d3d", bg: "#110607" };
const fmt = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });

export default function ThresholdChart({
  eyebrow, title, metrics, leg, favLine, periods = [5, 10, 15], modelChance,
}: {
  /** Chance aus dem Modell fürs nächste Spiel (0–1), wird neben der Trefferquote gezeigt */
  modelChance?: (metric: ChartMetric, line: number, direction: "OVER" | "UNDER") => number | undefined;
  eyebrow: string;
  title: (metric: ChartMetric) => string;
  metrics: ChartMetric[];
  /** Baut den Schein-Eintrag; ohne Angabe gibt es keinen Wettschein-Knopf */
  leg?: (metric: ChartMetric, direction: "OVER" | "UNDER", line: number, rate: number) => SlipLeg;
  /** Baut den Favoriten für „Line merken“; null = für diesen Markt nicht möglich */
  favLine?: (metric: ChartMetric, direction: "OVER" | "UNDER", line: number) => Omit<Favorite, "key" | "addedAt"> | null;
  periods?: number[];
}) {
  const slip = useSportSlip();
  const [metricKey, setMetricKey] = useState(metrics[0]?.key ?? "");
  const [period, setPeriod] = useState(periods[1] ?? periods[0]);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [direction, setDirection] = useState<"OVER" | "UNDER">("OVER");
  const metric = metrics.find((m) => m.key === metricKey) ?? metrics[0];
  const points = useMemo(
    () => (metric?.points ?? []).filter((p) => venue === "all" || (venue === "home" ? p.home : !p.home)).slice(0, period).reverse(),
    [metric, venue, period]
  );
  const avg = points.length ? points.reduce((a, p) => a + p.value, 0) / points.length : 0;
  const step = metric?.step ?? 1;
  const [lines, setLines] = useState<Record<string, number>>({});
  const line = lines[metric?.key ?? ""] ?? Math.max(0.5, Math.floor(avg) + 0.5 - (step >= 1 ? 0 : 0));
  const setLine = (v: number) => setLines((cur) => ({ ...cur, [metric.key]: Math.max(0.5, Math.round(v * 2) / 2) }));
  const hits = points.filter((p) => (direction === "OVER" ? p.value > line : p.value < line)).length;
  const rate = points.length ? Math.round((hits / points.length) * 100) : 0;
  const max = Math.max(line * 1.15, ...points.map((p) => p.value), 1);
  const slipLeg = leg && metric ? {
    ...leg(metric, direction, line, rate),
    values: (metric.points ?? []).filter((p) => venue === "all" || (venue === "home" ? p.home : !p.home)).slice(0, Math.min(period, 15)).map((p) => p.value),
    line, dir: direction, unit: metric.unit,
  } : null;
  const added = slipLeg ? slip.has(slipLeg.id) : false;

  const chip = (on: boolean) => ({ minHeight: 40, padding: "0 14px", borderRadius: 10, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, fontSize: 14, cursor: "pointer" });
  if (!metric) return null;

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 4, color: C.red }}>{eyebrow}</div>
        <h3 style={{ margin: "4px 0 0", fontSize: 22, letterSpacing: 1, textTransform: "uppercase", color: "#f3e3c0" }}>{title(metric)}</h3>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {periods.map((p) => <button type="button" key={p} style={chip(period === p)} onClick={() => setPeriod(p)}>Letzte {p}</button>)}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" style={chip(venue === "all")} onClick={() => setVenue("all")}>Alle</button>
        <button type="button" style={chip(venue === "home")} onClick={() => setVenue("home")}>Heim</button>
        <button type="button" style={chip(venue === "away")} onClick={() => setVenue("away")}>Auswärts</button>
      </div>
      {metrics.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {metrics.map((m) => <button type="button" key={m.key} style={chip(m.key === metric.key)} onClick={() => setMetricKey(m.key)}>{m.label}</button>)}
        </div>
      )}

      <div style={{ background: C.soft, borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 13, color: C.muted, fontWeight: 700 }}>Schwellenwert auswählen</div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" style={{ ...chip(direction === "OVER"), borderRadius: 0, fontSize: 18 }} onClick={() => setDirection("OVER")}>OVER</button>
          <button type="button" style={{ ...chip(direction === "UNDER"), borderRadius: 0, fontSize: 18 }} onClick={() => setDirection("UNDER")}>UNDER</button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" aria-label="Linie senken" onClick={() => setLine(line - step)} style={{ width: 56, height: 56, borderRadius: 14, border: `1px solid ${C.border}`, background: "transparent", color: C.gold, fontSize: 28, fontWeight: 900, cursor: "pointer" }}>−</button>
          <div style={{ flex: 1, textAlign: "center", fontSize: 34, fontWeight: 900 }}>{fmt(line)}</div>
          <button type="button" aria-label="Linie erhöhen" onClick={() => setLine(line + step)} style={{ width: 56, height: 56, borderRadius: 14, border: `1px solid ${C.border}`, background: "transparent", color: C.gold, fontSize: 28, fontWeight: 900, cursor: "pointer" }}>+</button>
        </div>
        <div style={{ textAlign: "center", fontSize: 18, fontWeight: 800 }}>
          {direction === "OVER" ? "Über" : "Unter"} {fmt(line)} {metric.unit} · <span style={{ color: rate >= 70 ? C.win : rate >= 50 ? C.gold : C.loss }}>{hits}/{points.length} · {rate} %</span>
        </div>
        {(() => {
          const mc = modelChance?.(metric, line, direction);
          if (mc === undefined || !Number.isFinite(mc)) return null;
          const v = Math.round(mc * 100);
          return <div style={{ textAlign: "center", fontSize: 14, color: C.muted }}>Chance nächstes Spiel laut Modell: <b style={{ color: v >= 70 ? C.win : v >= 50 ? C.gold : C.text, fontSize: 16 }}>{v} %</b></div>;
        })()}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {slipLeg && (
          <button type="button" onClick={() => slip.toggle(slipLeg)} aria-pressed={added}
            style={{ minHeight: 50, padding: "0 22px", border: 0, background: added ? C.gold : `linear-gradient(180deg, #d63a3a, #9e1d22)`, color: added ? C.bg : "#fff2c2", fontWeight: 900, fontSize: 18, letterSpacing: 1, cursor: "pointer" }}>
            {added ? "✓ Im Schein" : "Zum Wettschein"}
          </button>
        )}
        {(() => { const f = favLine?.(metric, direction, line); return f ? <FavLineButton fav={f} /> : null; })()}
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: C.muted }}>
        <span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: C.win, marginRight: 5 }} />Treffer ({direction})</span>
        <span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: C.loss, marginRight: 5 }} />Kein Treffer</span>
        <span>Ø {fmt(avg)}</span>
      </div>

      {points.length === 0 ? <p style={{ color: C.muted, margin: 0 }}>Keine Spiele in dieser Auswahl.</p> : (
        <div style={{ position: "relative", paddingTop: 8 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 190, position: "relative" }}>
            <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: `${(line / max) * 160 + 20}px`, borderTop: "2px dashed #fff", opacity: 0.85, zIndex: 1 }}>
              <span style={{ position: "absolute", right: 0, top: -24, background: C.red, color: "#fff", fontSize: 11, fontWeight: 800, padding: "2px 6px", borderRadius: 6 }}>{fmt(line)} {metric.unit}</span>
            </div>
            {points.map((p) => {
              const hit = direction === "OVER" ? p.value > line : p.value < line;
              return (
                <div key={p.id} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%", minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: "#f3e3c0" }}>{p.label ?? p.value}</span>
                  <div style={{ position: "relative", width: "100%", height: `${Math.max(4, (p.value / max) * 160)}px`, borderRadius: "6px 6px 0 0", background: hit ? `linear-gradient(180deg, ${C.win}, #2f8a57)` : `linear-gradient(180deg, ${C.loss}, #9b3a3a)` }}>
                    {p.without?.length ? (
                      // „ohne Kane“ senkrecht im Balken, von unten nach oben lesbar
                      <span style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%) rotate(180deg)", writingMode: "vertical-rl", whiteSpace: "nowrap", fontSize: 11, fontWeight: 800, color: "#fff", textShadow: "0 1px 2px rgba(0,0,0,.8)", pointerEvents: "none", maxHeight: 150, overflow: "hidden" }}>
                        ohne {p.without.map(shortMate).join(", ")}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
            {points.map((p) => (
              <div key={p.id} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, minWidth: 0 }}>
                <span style={{ fontSize: 10, color: C.muted }}>{shortDate(p.date)}</span>
                {p.logo && <img src={p.logo} alt="" width={20} height={20} style={{ objectFit: "contain" }} />}
              </div>
            ))}
          </div>
          <WithoutSummary points={points} unit={metric.unit} />
        </div>
      )}
    </section>
  );
}

const MATE_SHORT: Record<string, string> = { Wembanyama: "Wemby", Antetokounmpo: "Giannis" };
function shortMate(name: string): string {
  if (MATE_SHORT[name]) return MATE_SHORT[name];
  return name.length > 11 ? `${name.slice(0, 10)}.` : name;
}

/** Unter dem Diagramm: wer wann gefehlt hat, und der Schnitt mit/ohne ihn in den angezeigten Spielen */
function WithoutSummary({ points, unit }: { points: ChartPoint[]; unit: string }) {
  const names = [...new Set(points.flatMap((p) => p.without ?? []))];
  if (!names.length) return null;
  const avgOf = (list: ChartPoint[]) => (list.length ? list.reduce((a, p) => a + p.value, 0) / list.length : NaN);
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 12, fontSize: 13 }}>
      {names.map((name) => {
        const off = points.filter((p) => p.without?.includes(name));
        const on = points.filter((p) => !p.without?.includes(name));
        const a = avgOf(off), b = avgOf(on);
        return (
          <div key={name} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span><b>Ohne {name}</b> <span style={{ color: C.muted }}>({off.length} {off.length === 1 ? "Spiel" : "Spiele"}: {[...off].reverse().map((p) => shortDate(p.date)).join(", ")})</span></span>
            {on.length > 0 && <span style={{ whiteSpace: "nowrap", color: C.muted }}>Ø <b style={{ color: a > b ? C.win : a < b ? C.loss : C.text }}>{fmt(a)}</b> statt {fmt(b)} {unit}</span>}
          </div>
        );
      })}
    </div>
  );
}