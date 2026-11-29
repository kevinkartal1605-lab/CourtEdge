"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { Pick } from "./CombinedPicks";
import { adjustHitRate } from "../../lib/nba/hit-rate";

type SettledPick = Pick & { result?: "gewonnen" | "verloren" | "push" | "void" | "offen"; probability?: number };
type Slip = { id: string; createdAt: string; stake: number; status: string; picks: SettledPick[] };

const C = { hit: "#75d99c", miss: "#ff8585", warn: "#e8bd75", muted: "#9eaaa3", text: "#f1f5f2", card: "rgba(20,33,27,.7)", border: "rgba(100,180,130,.25)" };

const money = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const pct = (v: number) => `${(v * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;

/** Was das Modell beim Speichern für diesen Tipp erwartet hat (0..1) */
function expectedChance(pick: SettledPick): number | undefined {
  if (typeof pick.probability === "number" && Number.isFinite(pick.probability)) return pick.probability / 100;
  return adjustHitRate(pick.hitRate, pick.sampleSize);
}

function marketName(pick: SettledPick) {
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
    default: return pick.type ?? "Sonstige";
  }
}

type Tally = { won: number; lost: number };
const rate = (t: Tally) => (t.won + t.lost > 0 ? t.won / (t.won + t.lost) : undefined);

export default function BilanzPanel({ slips }: { slips: Slip[] }) {
  const [open, setOpen] = useState(true);

  const stats = useMemo(() => {
    const settled = slips.filter((s) => ["gewonnen", "verloren"].includes(s.status.toLowerCase()));
    let stake = 0, payout = 0, withoutOdds = 0, wonSlips = 0, lostSlips = 0;
    const bySize = new Map<string, { won: number; lost: number; stake: number; payout: number }>();

    for (const slip of settled) {
      const won = slip.status.toLowerCase() === "gewonnen";
      const active = slip.picks.filter((p) => p.result !== "push" && p.result !== "void");
      const odds = active.length === 0 ? 1 : active.every((p) => validOdds(p.odds)) ? active.reduce((x, p) => x * (p.odds as number), 1) : undefined;
      if (won && odds === undefined) { withoutOdds++; continue; }
      const slipPayout = won ? slip.stake * (odds as number) : 0;
      stake += slip.stake; payout += slipPayout;
      if (won) wonSlips++; else lostSlips++;
      const n = slip.picks.length;
      const key = n <= 2 ? "1–2 Tipps" : n <= 4 ? "3–4 Tipps" : "5+ Tipps";
      const entry = bySize.get(key) ?? { won: 0, lost: 0, stake: 0, payout: 0 };
      if (won) entry.won++; else entry.lost++;
      entry.stake += slip.stake; entry.payout += slipPayout;
      bySize.set(key, entry);
    }

    const allPicks = slips.flatMap((s) => s.picks).filter((p) => p.result === "gewonnen" || p.result === "verloren");
    const pickTally: Tally = { won: 0, lost: 0 };
    const byMarket = new Map<string, Tally>();
    const buckets: { label: string; min: number; max: number; won: number; lost: number; expSum: number }[] = [
      { label: "unter 65 %", min: 0, max: 0.65, won: 0, lost: 0, expSum: 0 },
      { label: "65–75 %", min: 0.65, max: 0.75, won: 0, lost: 0, expSum: 0 },
      { label: "75–85 %", min: 0.75, max: 0.85, won: 0, lost: 0, expSum: 0 },
      { label: "ab 85 %", min: 0.85, max: 1.01, won: 0, lost: 0, expSum: 0 },
    ];
    for (const p of allPicks) {
      const won = p.result === "gewonnen";
      if (won) pickTally.won++; else pickTally.lost++;
      const m = byMarket.get(marketName(p)) ?? { won: 0, lost: 0 };
      if (won) m.won++; else m.lost++;
      byMarket.set(marketName(p), m);
      const exp = expectedChance(p);
      if (exp !== undefined) {
        const b = buckets.find((x) => exp >= x.min && exp < x.max);
        if (b) { if (won) b.won++; else b.lost++; b.expSum += exp; }
      }
    }

    return {
      settledCount: wonSlips + lostSlips, wonSlips, lostSlips, withoutOdds,
      stake, payout, profit: payout - stake, roi: stake > 0 ? (payout - stake) / stake : undefined,
      pickTally,
      byMarket: Array.from(byMarket.entries()).sort((a, b) => (b[1].won + b[1].lost) - (a[1].won + a[1].lost)),
      bySize: ["1–2 Tipps", "3–4 Tipps", "5+ Tipps"].map((k) => [k, bySize.get(k)] as const).filter(([, v]) => v),
      buckets: buckets.filter((b) => b.won + b.lost > 0),
    };
  }, [slips]);

  if (stats.settledCount === 0 && stats.pickTally.won + stats.pickTally.lost === 0) {
    return (
      <div style={{ margin: "0 0 22px", padding: 16, border: `1px solid ${C.border}`, borderRadius: 14, background: C.card }}>
        <strong style={{ color: "#8cdaa8" }}>📊 Bilanz</strong>
        <p style={{ margin: "6px 0 0", color: C.muted, fontSize: 13 }}>Sobald deine ersten Scheine abgerechnet sind, siehst du hier Gewinn/Verlust, ROI und wie gut das Modell wirklich trifft.</p>
      </div>
    );
  }

  const th: CSSProperties = { textAlign: "left", fontSize: 11, color: C.muted, fontWeight: 700, padding: "6px 4px", borderBottom: `1px solid ${C.border}` };
  const td: CSSProperties = { fontSize: 13, padding: "7px 4px", borderBottom: "1px solid rgba(120,160,135,.12)", fontVariantNumeric: "tabular-nums" };
  const right: CSSProperties = { textAlign: "right" };
  const profitColor = (v: number) => (v > 0 ? C.hit : v < 0 ? C.miss : C.text);

  return (
    <section style={{ margin: "0 0 22px", padding: 16, border: `1px solid ${C.border}`, borderRadius: 14, background: C.card, color: C.text }}>
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ all: "unset", cursor: "pointer", display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ color: "#8cdaa8", fontSize: 16 }}>📊 Bilanz</strong>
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
          {/* Geld-Übersicht */}
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 16 }}>
            <tbody>
              <tr><td style={td}>Einsatz (abgerechnete Scheine)</td><td style={{ ...td, ...right }}>{money(stats.stake)}</td></tr>
              <tr><td style={td}>Auszahlung</td><td style={{ ...td, ...right }}>{money(stats.payout)}</td></tr>
              <tr><td style={{ ...td, fontWeight: 800 }}>Ergebnis</td><td style={{ ...td, ...right, fontWeight: 800, color: profitColor(stats.profit) }}>{stats.profit > 0 ? "+" : ""}{money(stats.profit)}</td></tr>
            </tbody>
          </table>
          {stats.withoutOdds > 0 && <p style={{ fontSize: 11, color: C.warn, margin: "6px 0 0" }}>{stats.withoutOdds} gewonnene{stats.withoutOdds === 1 ? "r Schein" : " Scheine"} ohne vollständige Quoten sind nicht eingerechnet.</p>}

          {/* Modell-Check */}
          {stats.buckets.length > 0 && (
            <>
              <h4 style={{ margin: "20px 0 4px", fontSize: 14 }}>🎯 Modell-Check: Hält die Prognose, was sie verspricht?</h4>
              <p style={{ margin: "0 0 6px", fontSize: 11, color: C.muted }}>Erwartet = Trefferquote, die das Modell beim Speichern angezeigt hat (bereinigt). Liegt „Echt“ deutlich darunter, ist das Modell zu optimistisch.</p>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Modell sagte</th><th style={{ ...th, ...right }}>Tipps</th><th style={{ ...th, ...right }}>Erwartet</th><th style={{ ...th, ...right }}>Echt</th></tr></thead>
                <tbody>
                  {stats.buckets.map((b) => {
                    const n = b.won + b.lost;
                    const real = b.won / n, exp = b.expSum / n;
                    return (
                      <tr key={b.label}>
                        <td style={td}>{b.label}</td>
                        <td style={{ ...td, ...right }}>{n}</td>
                        <td style={{ ...td, ...right }}>{pct(exp)}</td>
                        <td style={{ ...td, ...right, fontWeight: 800, color: real >= exp - 0.05 ? C.hit : real >= exp - 0.15 ? C.warn : C.miss }}>{pct(real)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}

          {/* Nach Markt */}
          {stats.byMarket.length > 0 && (
            <>
              <h4 style={{ margin: "20px 0 4px", fontSize: 14 }}>Nach Markt</h4>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Markt</th><th style={{ ...th, ...right }}>Gewonnen</th><th style={{ ...th, ...right }}>Verloren</th><th style={{ ...th, ...right }}>Quote</th></tr></thead>
                <tbody>
                  {stats.byMarket.map(([name, t]) => (
                    <tr key={name}>
                      <td style={td}>{name}</td>
                      <td style={{ ...td, ...right, color: C.hit }}>{t.won}</td>
                      <td style={{ ...td, ...right, color: C.miss }}>{t.lost}</td>
                      <td style={{ ...td, ...right, fontWeight: 800 }}>{pct(rate(t) as number)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {/* Nach Schein-Größe */}
          {stats.bySize.length > 0 && (
            <>
              <h4 style={{ margin: "20px 0 4px", fontSize: 14 }}>Nach Anzahl Tipps im Schein</h4>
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
