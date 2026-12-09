"use client";

/*
 * Diagramme für die Bilanz: Gewinnverlauf, Modell-Check (Kalibrierung) und
 * Trefferquoten-Balken. Reines SVG/HTML, keine Chart-Bibliothek.
 * Jeweils eine Datenreihe in der Akzentfarbe; Texte in Textfarben;
 * Werte per Hover/Fokus im Tooltip und zusätzlich in den Tabellen der Bilanz.
 */

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

const INK = {
  series: "#e8b339",
  text: "#f5f3f1",
  muted: "#a9a59f",
  grid: "rgba(169, 165, 159,.16)",
  axis: "rgba(169, 165, 159,.38)",
  surface: "#1c0f10",
  good: "#75d99c",
  bad: "#ff8585",
};

const money = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const pct = (v: number, digits = 0) => `${(v * 100).toLocaleString("de-DE", { maximumFractionDigits: digits })} %`;

/* ---------- Tooltip ---------- */

type TipState = { x: number; y: number; content: ReactNode } | null;

function useTooltip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<TipState>(null);
  const show = (clientX: number, clientY: number, content: ReactNode) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setTip({ x: clientX - box.left, y: clientY - box.top, content });
  };
  const showAt = (element: Element, content: ReactNode) => {
    const box = ref.current?.getBoundingClientRect();
    const mark = element.getBoundingClientRect();
    if (!box) return;
    setTip({ x: mark.left + mark.width / 2 - box.left, y: mark.top - box.top, content });
  };
  const hide = () => setTip(null);
  const layer = tip ? (
    <div
      role="status"
      style={{
        position: "absolute",
        left: tip.x,
        top: tip.y,
        transform: `translate(${tip.x > (ref.current?.clientWidth ?? 0) * 0.6 ? "calc(-100% - 10px)" : "10px"}, -110%)`,
        pointerEvents: "none",
        background: "#110809",
        border: "1px solid rgba(231, 188, 89,.3)",
        borderRadius: 8,
        padding: "7px 9px",
        fontSize: 12,
        lineHeight: 1.4,
        color: INK.text,
        whiteSpace: "nowrap",
        boxShadow: "0 6px 18px rgba(0,0,0,.35)",
        zIndex: 2,
      }}
    >
      {tip.content}
    </div>
  ) : null;
  return { ref, show, showAt, hide, layer };
}

/** Breite eines Elements in Pixeln, damit Schrift im SVG nicht mitskaliert. */
function useWidth(ref: RefObject<HTMLElement | null>, fallback = 600): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(Math.max(260, Math.round(element.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/* ---------- Gewinnverlauf ---------- */

export type ProfitPoint = { date: string; profit: number; cumulative: number; label: string };

export function ProfitCurve({ points }: { points: ProfitPoint[] }) {
  const { ref, show, hide, layer } = useTooltip();
  const [active, setActive] = useState<number | null>(null);
  const W = useWidth(ref);
  if (points.length < 2) {
    return <p style={{ margin: 0, fontSize: 12, color: INK.muted }}>Der Verlauf erscheint ab zwei abgerechneten Scheinen.</p>;
  }

  const H = 200, padL = 52, padR = 12, padT = 12, padB = 26;
  const values = [0, ...points.map((p) => p.cumulative)];
  let min = Math.min(...values), max = Math.max(...values);
  if (max - min < 1) { max += 1; min -= 1; }
  const span = max - min;
  min -= span * 0.08; max += span * 0.08;
  const x = (i: number) => padL + (i / (points.length - 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const ticks = niceTicks(min, max, 4);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.cumulative).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];

  const pick = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return null;
    const svgX = ((clientX - box.left) / box.width) * W;
    const index = Math.round(((svgX - padL) / (W - padL - padR)) * (points.length - 1));
    return Math.max(0, Math.min(points.length - 1, index));
  };
  const tipFor = (p: ProfitPoint) => (
    <>
      <strong style={{ fontSize: 14, color: INK.text }}>{p.cumulative > 0 ? "+" : ""}{money(p.cumulative)}</strong>
      <div style={{ color: INK.muted }}>{p.label} · {new Date(p.date).toLocaleDateString("de-DE")}</div>
      <div style={{ color: p.profit >= 0 ? INK.good : INK.bad }}>Schein: {p.profit > 0 ? "+" : ""}{money(p.profit)}</div>
    </>
  );

  return (
    <div
      ref={ref}
      style={{ position: "relative", touchAction: "pan-y" }}
      tabIndex={0}
      aria-label={`Gewinnverlauf über ${points.length} Scheine, aktuell ${money(last.cumulative)}`}
      onPointerMove={(event) => {
        const index = pick(event.clientX);
        if (index === null) return;
        setActive(index);
        show(event.clientX, event.clientY, tipFor(points[index]));
      }}
      onPointerLeave={() => { setActive(null); hide(); }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const next = Math.max(0, Math.min(points.length - 1, (active ?? points.length - 1) + (event.key === "ArrowRight" ? 1 : -1)));
        setActive(next);
        const box = ref.current?.getBoundingClientRect();
        if (box) show(box.left + (x(next) / W) * box.width, box.top + (y(points[next].cumulative) / H) * box.height, tipFor(points[next]));
      }}
      onBlur={() => { setActive(null); hide(); }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" style={{ display: "block", overflow: "visible", maxWidth: "100%" }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? INK.axis : INK.grid} strokeWidth={1} strokeDasharray={t === 0 ? undefined : "2 4"} />
            <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK.muted}>{shortMoney(t)}</text>
          </g>
        ))}
        <text x={padL} y={H - 6} fontSize={11} fill={INK.muted}>{new Date(points[0].date).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</text>
        <text x={W - padR} y={H - 6} fontSize={11} fill={INK.muted} textAnchor="end">{new Date(last.date).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</text>
        <path d={path} fill="none" stroke={INK.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {active !== null && (
          <>
            <line x1={x(active)} x2={x(active)} y1={padT} y2={H - padB} stroke={INK.axis} strokeWidth={1} />
            <circle cx={x(active)} cy={y(points[active].cumulative)} r={4.5} fill={INK.series} stroke={INK.surface} strokeWidth={2} />
          </>
        )}
        {/* Endwert direkt beschriftet */}
        <circle cx={x(points.length - 1)} cy={y(last.cumulative)} r={4} fill={INK.series} stroke={INK.surface} strokeWidth={2} />
      </svg>
      {layer}
    </div>
  );
}

/* ---------- Modell-Check ---------- */

export type CalibrationBucket = { label: string; expected: number; real: number; n: number };

export function CalibrationChart({ buckets }: { buckets: CalibrationBucket[] }) {
  const { ref, showAt, hide, layer } = useTooltip();
  const W = 320, H = 240, pad = { l: 52, r: 12, t: 12, b: 34 };
  const lo = 0.4, hi = 1;
  const sx = (v: number) => pad.l + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - pad.l - pad.r);
  const sy = (v: number) => pad.t + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = [0.4, 0.6, 0.8, 1];
  const maxN = Math.max(...buckets.map((b) => b.n), 1);

  return (
    <div ref={ref} style={{ position: "relative", maxWidth: 420 }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Modell-Check: erwartete gegen echte Trefferquote" style={{ display: "block", overflow: "visible" }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke={INK.grid} strokeDasharray="2 4" />
            <text x={pad.l - 7} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={INK.muted}>{pct(t)}</text>
            <text x={sx(t)} y={H - pad.b + 15} textAnchor="middle" fontSize={10} fill={INK.muted}>{pct(t)}</text>
          </g>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 2} textAnchor="middle" fontSize={10} fill={INK.muted}>Modell hat erwartet</text>
        <text x={10} y={(pad.t + H - pad.b) / 2} textAnchor="middle" fontSize={10} fill={INK.muted} transform={`rotate(-90 10 ${(pad.t + H - pad.b) / 2})`}>Wirklich getroffen</text>
        {/* Perfekte Kalibrierung */}
        <line x1={sx(lo)} y1={sy(lo)} x2={sx(hi)} y2={sy(hi)} stroke={INK.axis} strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={sx(0.97)} y={sy(0.97) + 14} textAnchor="end" fontSize={10} fill={INK.muted}>perfekt</text>
        {buckets.map((b) => {
          const r = 5 + 5 * Math.sqrt(b.n / maxN);
          const tip = (
            <>
              <strong style={{ fontSize: 14 }}>{pct(b.real, 1)} getroffen</strong>
              <div style={{ color: INK.muted }}>Erwartet {pct(b.expected, 1)} · {b.n} Tipps ({b.label})</div>
            </>
          );
          return (
            <g key={b.label}>
              <line x1={sx(b.expected)} x2={sx(b.expected)} y1={sy(b.expected)} y2={sy(b.real)} stroke={b.real >= b.expected - 0.05 ? INK.good : INK.bad} strokeWidth={1.5} opacity={0.7} />
              <circle cx={sx(b.expected)} cy={sy(b.real)} r={r} fill={INK.series} stroke={INK.surface} strokeWidth={2} />
              <text x={sx(b.expected) + r + 4} y={sy(b.real)} dy="0.32em" fontSize={10} fill={INK.text}>{b.n}</text>
              <circle
                cx={sx(b.expected)} cy={sy(b.real)} r={Math.max(14, r + 6)} fill="transparent" tabIndex={0}
                aria-label={`${b.label}: erwartet ${pct(b.expected)}, getroffen ${pct(b.real)}, ${b.n} Tipps`}
                onPointerEnter={(event) => showAt(event.currentTarget, tip)}
                onFocus={(event) => showAt(event.currentTarget, tip)}
                onPointerLeave={hide} onBlur={hide}
              />
            </g>
          );
        })}
      </svg>
      {layer}
    </div>
  );
}

/* ---------- Trefferquote je Gruppe ---------- */

export type RateRow = { key: string; label: string; won: number; lost: number; expected?: number; sub?: boolean };

export function RateBars({ rows }: { rows: RateRow[] }) {
  const { ref, showAt, hide, layer } = useTooltip();
  return (
    <div ref={ref} style={{ position: "relative", display: "grid", gap: 6 }}>
      {rows.map((row) => {
        const n = row.won + row.lost;
        const rate = n ? row.won / n : 0;
        const tip = (
          <>
            <strong style={{ fontSize: 14 }}>{pct(rate, 1)}</strong>
            <div style={{ color: INK.muted }}>{row.won} von {n} getroffen{row.expected !== undefined ? ` · Modell erwartete ${pct(row.expected)}` : ""}</div>
          </>
        );
        return (
          <div
            key={row.key}
            tabIndex={0}
            aria-label={`${row.label}: ${pct(rate)} von ${n} Tipps`}
            onPointerEnter={(event) => showAt(event.currentTarget.querySelector("[data-bar]") ?? event.currentTarget, tip)}
            onFocus={(event) => showAt(event.currentTarget.querySelector("[data-bar]") ?? event.currentTarget, tip)}
            onPointerLeave={hide}
            onBlur={hide}
            style={{ display: "grid", gridTemplateColumns: "minmax(92px, 34%) minmax(0, 1fr) 74px", alignItems: "center", gap: 8, fontSize: 12, padding: row.sub ? "0 0 0 10px" : 0, outline: "none" }}
          >
            <span style={{ color: row.sub ? INK.muted : INK.text, fontWeight: row.sub ? 500 : 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
            <span style={{ position: "relative", height: 10, borderRadius: 4, background: "rgba(169, 165, 159,.12)" }}>
              <span data-bar style={{ position: "absolute", inset: 0, width: `${Math.max(2, rate * 100)}%`, borderRadius: 4, background: INK.series, opacity: row.sub ? 0.7 : 1 }} />
              {/* 50-%-Marke */}
              <span aria-hidden="true" style={{ position: "absolute", left: "50%", top: -3, bottom: -3, width: 1, background: INK.axis }} />
              {row.expected !== undefined && (
                <span aria-hidden="true" title="Erwartet" style={{ position: "absolute", left: `calc(${row.expected * 100}% - 1px)`, top: -4, bottom: -4, width: 2, borderRadius: 1, background: INK.text }} />
              )}
            </span>
            <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: INK.text }}>
              <strong>{pct(rate)}</strong> <span style={{ color: INK.muted }}>({n})</span>
            </span>
          </div>
        );
      })}
      {layer}
    </div>
  );
}

/* ---------- Hilfen ---------- */

function niceTicks(min: number, max: number, count: number): number[] {
  const raw = (max - min) / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => raw <= s) ?? raw;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  if (!ticks.some((t) => t === 0) && min < 0 && max > 0) ticks.push(0);
  return ticks;
}

function shortMoney(value: number): string {
  const abs = Math.abs(value);
  const text = abs >= 1000 ? `${(abs / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })}k` : abs.toLocaleString("de-DE", { maximumFractionDigits: 0 });
  return `${value < 0 ? "−" : ""}${text} €`;
}
