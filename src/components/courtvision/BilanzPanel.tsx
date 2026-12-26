"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { adjustHitRate } from "../../lib/nba/hit-rate";
import type { SavedPick as SettledPick, SavedSlip as Slip } from "./useSavedSlips";
import { CalibrationChart, ProfitCurve, RateBars, type CalibrationBucket, type ProfitPoint, type RateRow } from "./BilanzCharts";

const C = { hit: "#75d99c", miss: "#ff8585", warn: "#e23c3c", muted: "#a9a59f", text: "#f5f3f1", card: "rgba(32, 27, 21,.7)", border: "rgba(226, 175, 54,.25)" };

const money = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const pct = (v: number) => `${(v * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;

/** Was das Modell beim Speichern für diesen Tipp erwartet hat (0..1) */
function expectedChance(pick: SettledPick): number | undefined {
  if (typeof pick.probability === "number" && Number.isFinite(pick.probability)) return pick.probability / 100;
  return adjustHitRate(pick.hitRate, pick.sampleSize);
}

function marketName(pick: SettledPick) {
  if ((pick as { sport?: string; name?: string }).sport) return (pick as { statLabel?: string; name?: string }).statLabel ?? (pick as { name?: string }).name ?? "Sonstige";
  switch (pick.market) {
    case "PTS": return "Punkte";
    case "REB": return "Rebounds";
    case "AST": return "Assists";
    case "3PM": return "Dreier";
    case "DD": return "Double-Double";
    case "TD": return "Triple-Double";
    case "TEAM": return "Team-Punkte";
    case "TOTAL": return "Gesamtpunkte";
    case "WINNER": return "Sieger";
    case "HANDICAP": return "Handicap";
    default: return pick.type === "Team" ? "Team-Punkte" : pick.type === "Gesamtpunkte" ? "Gesamtpunkte" : pick.type ?? "Sonstige";
  }
}

function directionName(pick: SettledPick) {
  if (["DD", "TD", "WINNER", "HANDICAP"].includes(pick.market ?? "")) return undefined;
  if (pick.direction === "OVER") return "Über";
  if (pick.direction === "UNDER") return "Unter";
  return undefined; // Sieg/Handicap/DD haben keine Richtung
}

/** Woher kam der Tipp? An der ID erkennbar. */
function sourceName(pick: SettledPick) {
  if (pick.id.startsWith("manual-")) return "Eigene Linie";
  if (pick.id.startsWith("bet365-")) return "Buchmacher-Linie";
  if (pick.id.startsWith("market-")) return "Marktlinie";
  if (/^(model|winner|team|total|player)-/.test(pick.id)) return "Modell / Top-Tipps";
  return "Sonstige";
}

/** Zeitpunkt der Abrechnung (letzter abgerechneter Tipp), sonst Erstellung. */
function settledTime(slip: Slip): string {
  const times = slip.picks.map((p) => p.settledAt).filter((t): t is string => Boolean(t)).sort();
  return times[times.length - 1] ?? slip.checkedAt ?? slip.createdAt;
}

type Tally = { won: number; lost: number; expSum: number; expN: number };
const emptyTally = (): Tally => ({ won: 0, lost: 0, expSum: 0, expN: 0 });
const rate = (t: { won: number; lost: number }) => (t.won + t.lost > 0 ? t.won / (t.won + t.lost) : undefined);
type Grouping = "market" | "direction" | "source";

export default function BilanzPanel({ slips }: { slips: Slip[] }) {
  const [open, setOpen] = useState(true);
  const [grouping, setGrouping] = useState<Grouping>("direction");

  const stats = useMemo(() => {
    const settled = slips.filter((s) => ["gewonnen", "verloren"].includes(s.status.toLowerCase()));
    let stake = 0, payout = 0, withoutOdds = 0, wonSlips = 0, lostSlips = 0;
    const bySize = new Map<string, { won: number; lost: number; stake: number; payout: number }>();
    const curve: Omit<ProfitPoint, "cumulative">[] = [];

    const numbered = new Map(slips.map((slip, index) => [slip.id, slips.length - index]));
    for (const slip of settled) {
      const won = slip.status.toLowerCase() === "gewonnen";
      const active = slip.picks.filter((p) => p.result !== "push" && p.result !== "void");
      const odds = active.length === 0 ? 1 : active.every((p) => validOdds(p.odds)) ? active.reduce((x, p) => x * (p.odds as number), 1) : undefined;
      if (won && odds === undefined) { withoutOdds++; continue; }
      const slipPayout = won ? slip.stake * (odds as number) : 0;
      stake += slip.stake; payout += slipPayout;
      if (won) wonSlips++; else lostSlips++;
      curve.push({ date: settledTime(slip), profit: slipPayout - slip.stake, label: `Schein #${String(numbered.get(slip.id) ?? 0).padStart(4, "0")}` });
      const n = slip.picks.length;
      const key = n <= 2 ? "1–2 Tipps" : n <= 4 ? "3–4 Tipps" : "5+ Tipps";
      const entry = bySize.get(key) ?? { won: 0, lost: 0, stake: 0, payout: 0 };
      if (won) entry.won++; else entry.lost++;
      entry.stake += slip.stake; entry.payout += slipPayout;
      bySize.set(key, entry);
    }

    curve.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    const profitPoints: ProfitPoint[] = curve.map((point) => ({ ...point, cumulative: (running += point.profit) }));

    const allPicks = slips.flatMap((s) => s.picks).filter((p) => p.result === "gewonnen" || p.result === "verloren");
    const pickTally: Tally = emptyTally();
    const groups: Record<Grouping, Map<string, Tally>> = { market: new Map(), direction: new Map(), source: new Map() };
    const add = (map: Map<string, Tally>, key: string, won: boolean, exp: number | undefined) => {
      const t = map.get(key) ?? emptyTally();
      if (won) t.won++; else t.lost++;
      if (exp !== undefined) { t.expSum += exp; t.expN++; }
      map.set(key, t);
    };
    const buckets = [
      { label: "unter 60 %", min: 0, max: 0.6 },
      { label: "60–70 %", min: 0.6, max: 0.7 },
      { label: "70–80 %", min: 0.7, max: 0.8 },
      { label: "80–90 %", min: 0.8, max: 0.9 },
      { label: "ab 90 %", min: 0.9, max: 1.01 },
    ].map((b) => ({ ...b, won: 0, lost: 0, expSum: 0 }));

    for (const p of allPicks) {
      const won = p.result === "gewonnen";
      const exp = expectedChance(p);
      if (won) pickTally.won++; else pickTally.lost++;
      const market = marketName(p);
      const direction = directionName(p);
      add(groups.market, market, won, exp);
      add(groups.direction, direction ? `${market}\u0000${direction}` : market, won, exp);
      add(groups.source, sourceName(p), won, exp);
      if (exp !== undefined) {
        const b = buckets.find((x) => exp >= x.min && exp < x.max);
        if (b) { if (won) b.won++; else b.lost++; b.expSum += exp; }
      }
    }

    const sortBySize = (a: [string, Tally], b: [string, Tally]) => (b[1].won + b[1].lost) - (a[1].won + a[1].lost);
    const toRow = ([key, t]: [string, Tally], sub = false): RateRow => {
      const [main, direction] = key.split("\u0000");
      return { key, label: direction ? (sub ? direction : `${main} · ${direction}`) : main, won: t.won, lost: t.lost, expected: t.expN ? t.expSum / t.expN : undefined, sub };
    };

    // "Markt + Richtung": Markt als Zeile, darunter Über/Unter eingerückt (nur wenn es beides gibt).
    const directionRows: RateRow[] = [];
    for (const marketEntry of Array.from(groups.market.entries()).sort(sortBySize)) {
      const [market] = marketEntry;
      const children = Array.from(groups.direction.entries()).filter(([key]) => key.startsWith(`${market}\u0000`)).sort(sortBySize);
      directionRows.push(toRow(marketEntry));
      if (children.length > 1) children.forEach((child) => directionRows.push(toRow(child, true)));
      else if (children.length === 1) directionRows[directionRows.length - 1].label = toRow(children[0]).label;
    }

    return {
      settledCount: wonSlips + lostSlips, wonSlips, lostSlips, withoutOdds,
      stake, payout, profit: payout - stake, roi: stake > 0 ? (payout - stake) / stake : undefined,
      pickTally, profitPoints,
      directionFlat: Array.from(groups.direction.entries()).map((entry) => toRow(entry)),
      rows: {
        market: Array.from(groups.market.entries()).sort(sortBySize).map((entry) => toRow(entry)),
        direction: directionRows,
        source: Array.from(groups.source.entries()).sort(sortBySize).map((entry) => toRow(entry)),
      } as Record<Grouping, RateRow[]>,
      bySize: ["1–2 Tipps", "3–4 Tipps", "5+ Tipps"].map((k) => [k, bySize.get(k)] as const).filter(([, v]) => v),
      buckets: buckets.filter((b) => b.won + b.lost > 0),
    };
  }, [slips]);

  if (stats.settledCount === 0 && stats.pickTally.won + stats.pickTally.lost === 0) {
    return (
      <div style={{ margin: "0 0 22px", padding: 16, border: `1px solid ${C.border}`, borderRadius: 14, background: C.card }}>
        <strong style={{ color: "#ecca7a" }}>📊 Bilanz</strong>
        <p style={{ margin: "6px 0 0", color: C.muted, fontSize: 13 }}>Sobald deine ersten Scheine abgerechnet sind, siehst du hier Gewinn/Verlust, ROI und wie gut das Modell wirklich trifft.</p>
      </div>
    );
  }

  const th: CSSProperties = { textAlign: "left", fontSize: 11, color: C.muted, fontWeight: 700, padding: "6px 4px", borderBottom: `1px solid ${C.border}` };
  const td: CSSProperties = { fontSize: 13, padding: "7px 4px", borderBottom: "1px solid rgba(158, 143, 122,.12)", fontVariantNumeric: "tabular-nums" };
  const right: CSSProperties = { textAlign: "right" };
  const h4: CSSProperties = { margin: "22px 0 4px", fontSize: 14 };
  const note: CSSProperties = { margin: "0 0 8px", fontSize: 11, color: C.muted, lineHeight: 1.45 };
  const profitColor = (v: number) => (v > 0 ? C.hit : v < 0 ? C.miss : C.text);
  const calibration: CalibrationBucket[] = stats.buckets.map((b) => ({ label: b.label, n: b.won + b.lost, real: b.won / (b.won + b.lost), expected: b.expSum / (b.won + b.lost) }));
  const groupRows = stats.rows[grouping];

  // Stärkste und schwächste Gruppe als Klartext (ab 8 Tipps, sonst zu zufällig).
  const ranked = stats.directionFlat.filter((row) => row.won + row.lost >= 8);
  const best = [...ranked].sort((a, b) => b.won / (b.won + b.lost) - a.won / (a.won + a.lost))[0];
  const worst = [...ranked].sort((a, b) => a.won / (a.won + a.lost) - b.won / (b.won + b.lost))[0];

  return (
    <section style={{ margin: "0 0 22px", padding: 16, border: `1px solid ${C.border}`, borderRadius: 14, background: C.card, color: C.text }}>
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ all: "unset", cursor: "pointer", display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ color: "#ecca7a", fontSize: 16 }}>📊 Bilanz</strong>
        <span style={{ color: C.muted, fontSize: 12 }}>{open ? "zuklappen ▲" : "aufklappen ▼"}</span>
      </button>

      {/* Kopfzahlen */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10, marginTop: 12 }}>
        <div style={{ padding: 12, borderRadius: 10, background: "rgba(0,0,0,.2)" }}>
          <small style={{ color: C.muted }}>Gewinn / Verlust</small>
          <strong style={{ display: "block", fontSize: 24, color: profitColor(stats.profit) }}>{stats.profit > 0 ? "+" : ""}{money(stats.profit)}</strong>
        </div>
        <div style={{ padding: 12, borderRadius: 10, background: "rgba(0,0,0,.2)" }}>
          <small style={{ color: C.muted }}>ROI</small>
          <strong style={{ display: "block", fontSize: 24, color: profitColor(stats.roi ?? 0) }}>{stats.roi === undefined ? "–" : `${stats.roi > 0 ? "+" : ""}${pct(stats.roi)}`}</strong>
        </div>
        <div style={{ padding: 12, borderRadius: 10, background: "rgba(0,0,0,.2)" }}>
          <small style={{ color: C.muted }}>Scheine getroffen</small>
          <strong style={{ display: "block", fontSize: 20 }}>{stats.wonSlips}/{stats.settledCount}{rate({ won: stats.wonSlips, lost: stats.lostSlips }) !== undefined ? ` · ${pct(rate({ won: stats.wonSlips, lost: stats.lostSlips }) as number)}` : ""}</strong>
        </div>
        <div style={{ padding: 12, borderRadius: 10, background: "rgba(0,0,0,.2)" }}>
          <small style={{ color: C.muted }}>Einzel-Tipps getroffen</small>
          <strong style={{ display: "block", fontSize: 20 }}>{stats.pickTally.won}/{stats.pickTally.won + stats.pickTally.lost}{rate(stats.pickTally) !== undefined ? ` · ${pct(rate(stats.pickTally) as number)}` : ""}</strong>
        </div>
      </div>

      {open && (
        <>
          {/* Gewinnverlauf */}
          <h4 style={h4}>📈 Gewinnverlauf</h4>
          <p style={note}>Kumulierter Gewinn/Verlust nach jedem abgerechneten Schein.</p>
          <ProfitCurve points={stats.profitPoints} />

          {/* Geld-Übersicht */}
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 12 }}>
            <tbody>
              <tr><td style={td}>Einsatz (abgerechnete Scheine)</td><td style={{ ...td, ...right }}>{money(stats.stake)}</td></tr>
              <tr><td style={td}>Auszahlung</td><td style={{ ...td, ...right }}>{money(stats.payout)}</td></tr>
              <tr><td style={{ ...td, fontWeight: 800 }}>Ergebnis</td><td style={{ ...td, ...right, fontWeight: 800, color: profitColor(stats.profit) }}>{stats.profit > 0 ? "+" : ""}{money(stats.profit)}</td></tr>
            </tbody>
          </table>
          {stats.withoutOdds > 0 && <p style={{ fontSize: 11, color: C.warn, margin: "6px 0 0" }}>{stats.withoutOdds} gewonnene{stats.withoutOdds === 1 ? "r Schein" : " Scheine"} ohne vollständige Quoten sind nicht eingerechnet.</p>}

          {/* Trefferquote nach Gruppe */}
          {groupRows.length > 0 && (
            <>
              <h4 style={h4}>🎯 Welche Tipps treffen?</h4>
              <div role="tablist" aria-label="Gruppierung" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "6px 0 10px" }}>
                {([["direction", "Markt + Richtung"], ["market", "Markt"], ["source", "Herkunft"]] as const).map(([value, label]) => (
                  <button key={value} type="button" role="tab" aria-selected={grouping === value} onClick={() => setGrouping(value)}
                    style={{ padding: "6px 10px", borderRadius: 99, border: `1px solid ${grouping === value ? "#e8b339" : C.border}`, background: grouping === value ? "rgba(232, 179, 57,.12)" : "transparent", color: C.text, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                    {label}
                  </button>
                ))}
              </div>
              {(best || worst) && grouping === "direction" && best !== worst && (
                <p style={{ ...note, color: C.text }}>
                  {best && <>Am besten: <strong style={{ color: C.hit }}>{best.label}</strong> ({pct(best.won / (best.won + best.lost))}). </>}
                  {worst && <>Am schwächsten: <strong style={{ color: C.miss }}>{worst.label}</strong> ({pct(worst.won / (worst.won + worst.lost))}).</>}
                </p>
              )}
              <RateBars rows={groupRows} />
              <p style={{ ...note, marginTop: 8 }}>Balken = echte Trefferquote, heller Strich = was das Modell im Schnitt erwartet hat, dünne Linie = 50 %. In Klammern: Anzahl Tipps.</p>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Gruppe</th><th style={{ ...th, ...right }}>Gewonnen</th><th style={{ ...th, ...right }}>Verloren</th><th style={{ ...th, ...right }}>Quote</th></tr></thead>
                <tbody>
                  {groupRows.map((row) => (
                    <tr key={row.key}>
                      <td style={{ ...td, paddingLeft: row.sub ? 16 : 4, color: row.sub ? C.muted : C.text }}>{row.label}</td>
                      <td style={{ ...td, ...right, color: C.hit }}>{row.won}</td>
                      <td style={{ ...td, ...right, color: C.miss }}>{row.lost}</td>
                      <td style={{ ...td, ...right, fontWeight: 800 }}>{pct(row.won / (row.won + row.lost))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {/* Modell-Check */}
          {calibration.length > 0 && (
            <>
              <h4 style={h4}>🧪 Modell-Check: Hält die Prognose, was sie verspricht?</h4>
              <p style={note}>Jeder Punkt ist eine Gruppe von Tipps. Liegt er auf der gestrichelten Linie, stimmt das Modell. Darunter = zu optimistisch, darüber = zu vorsichtig. Größe = Anzahl Tipps.</p>
              <CalibrationChart buckets={calibration} />
              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
                <thead><tr><th style={th}>Modell sagte</th><th style={{ ...th, ...right }}>Tipps</th><th style={{ ...th, ...right }}>Erwartet</th><th style={{ ...th, ...right }}>Echt</th></tr></thead>
                <tbody>
                  {calibration.map((b) => (
                    <tr key={b.label}>
                      <td style={td}>{b.label}</td>
                      <td style={{ ...td, ...right }}>{b.n}</td>
                      <td style={{ ...td, ...right }}>{pct(b.expected)}</td>
                      <td style={{ ...td, ...right, fontWeight: 800, color: b.real >= b.expected - 0.05 ? C.hit : b.real >= b.expected - 0.15 ? C.warn : C.miss }}>{pct(b.real)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {/* Nach Schein-Größe */}
          {stats.bySize.length > 0 && (
            <>
              <h4 style={h4}>Nach Anzahl Tipps im Schein</h4>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Schein</th><th style={{ ...th, ...right }}>Getroffen</th><th style={{ ...th, ...right }}>Ergebnis</th></tr></thead>
                <tbody>
                  {stats.bySize.map(([label, v]) => v && (
                    <tr key={label}>
                      <td style={td}>{label}</td>
                      <td style={{ ...td, ...right }}>{v.won}/{v.won + v.lost}</td>
                      <td style={{ ...td, ...right, fontWeight: 800, color: profitColor(v.payout - v.stake) }}>{v.payout - v.stake > 0 ? "+" : ""}{money(v.payout - v.stake)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <p style={{ margin: "12px 0 0", fontSize: 11, color: C.muted, lineHeight: 1.5 }}>Gezählt werden nur abgerechnete Scheine und Tipps. Push und VOID zählen nicht. Bei wenigen Scheinen sind die Zahlen noch sehr zufällig – aussagekräftig wird es ab etwa 30–50 Tipps.</p>
        </>
      )}
    </section>
  );
}
