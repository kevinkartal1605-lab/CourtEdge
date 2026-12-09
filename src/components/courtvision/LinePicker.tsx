"use client";

/*
 * Alternative Ansichten zum Wählen der Linie im Spielerprofil.
 * „Standard“ bleibt das bisherige Design (Zahlenknöpfe + Eingabefeld) und
 * wird in PlayerCenter selbst gezeichnet. Hier: Equalizer, Quoten-Leiste,
 * Griff (Linie im Diagramm ziehen) und Shot Clock.
 */

import { useEffect, useState } from "react";
import { ChartNoAxesColumn, ChevronDown, Columns3, Hash, SlidersVertical, Timer } from "lucide-react";

export type PickerStyle = "standard" | "eq" | "heat" | "grip" | "clock";

const STYLES: { id: PickerStyle; label: string; Icon: typeof Hash }[] = [
  { id: "standard", label: "Standard", Icon: Hash },
  { id: "eq", label: "Equalizer", Icon: ChartNoAxesColumn },
  { id: "heat", label: "Quoten-Leiste", Icon: Columns3 },
  { id: "grip", label: "Griff", Icon: SlidersVertical },
  { id: "clock", label: "Shot Clock", Icon: Timer },
];

const STORAGE_KEY = "cv-line-picker";

/** Gewählte Ansicht, im Browser gemerkt */
export function usePickerStyle(): [PickerStyle, (style: PickerStyle) => void] {
  const [style, setStyle] = useState<PickerStyle>("standard");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as PickerStyle | null;
      if (saved && STYLES.some((item) => item.id === saved)) setStyle(saved);
    } catch {
      // Speicher gesperrt – dann eben Standard
    }
  }, []);
  const update = (next: PickerStyle) => {
    setStyle(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* egal */ }
  };
  return [style, update];
}

/** Ein Knopf oben rechts im Leistungsverlauf, öffnet die Auswahl der Ansichten */
export function PickerStyleSwitch({ value, onChange, disabled }: { value: PickerStyle; onChange: (style: PickerStyle) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const current = STYLES.find((item) => item.id === value) ?? STYLES[0];
  const CurrentIcon = current.Icon;
  return (
    <div style={{ position: "relative", flex: "none" }}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Ansicht: ${current.label}`}
        title={disabled ? "Bei DD/TD gibt es nur Ja/Nein" : "Ansicht zum Wählen der Linie"}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "flex", alignItems: "center", gap: 6, height: 36, padding: "0 10px", borderRadius: 10, cursor: disabled ? "default" : "pointer",
          border: "1px solid #e8b339", background: open ? "#e8b339" : "rgba(232,179,57,.12)", color: open ? "#1a0d05" : "#f1d48f",
          fontWeight: 800, fontSize: 12, opacity: disabled ? 0.4 : 1,
        }}
      >
        <CurrentIcon size={17} strokeWidth={2.3} />
        <ChevronDown size={14} strokeWidth={2.6} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
      </button>
      {open && !disabled && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 20 }} />
          <div role="menu" style={{ position: "absolute", right: 0, top: 42, zIndex: 21, minWidth: 190, padding: 6, borderRadius: 12, background: "#1e1012", border: "1px solid #5a4528", boxShadow: "0 12px 30px rgba(0,0,0,.6)", display: "grid", gap: 4 }}>
            {STYLES.map(({ id, label, Icon }) => {
              const active = value === id;
              return (
                <button key={id} type="button" role="menuitemradio" aria-checked={active}
                  onClick={() => { onChange(id); setOpen(false); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 9, border: 0, cursor: "pointer", textAlign: "left",
                    background: active ? "#e8b339" : "transparent", color: active ? "#1a0d05" : "#e9dcc4", fontWeight: 700, fontSize: 14 }}>
                  <Icon size={18} strokeWidth={2.2} />{label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

const de = (value: number) => value.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const colorFor = (rate: number) => (rate >= 0.8 ? "#2f9e63" : rate >= 0.6 ? "#4fca83" : rate >= 0.45 ? "#c99a2e" : rate >= 0.3 ? "#c2552f" : "#a83e43");

type PickerProps = {
  style: Exclude<PickerStyle, "standard">;
  values: number[];
  line: number;
  direction: "OVER" | "UNDER";
  onLine: (line: number) => void;
  /** Bezeichnung, z. B. „Punkte“ */
  unit: string;
  /** Mittelpunkt für die Auswahl-Linien (z. B. Schnitt der Spiele) */
  center: number;
};

const hitsFor = (values: number[], line: number, direction: "OVER" | "UNDER") =>
  values.filter((value) => (direction === "UNDER" ? value < line : value >= line)).length;

const isHalf = (value: number) => Number.isInteger(value - 0.5);

/** 7 halbe Linien rund um die gewählte Linie */
function candidateLines(line: number) {
  return Array.from({ length: 7 }, (_, i) => line + (i - 3)).filter((value) => value > 0);
}

export function LinePicker({ style, values, line, direction, onLine, unit, center }: PickerProps) {
  // Die Ansichten arbeiten mit halben Linien (wie beim Buchmacher): beim
  // Umschalten von z. B. „20“ auf die nächste x,5 rund um den Schnitt.
  useEffect(() => {
    if (!isHalf(line)) onLine(Math.max(0.5, Math.floor(center) + 0.5));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);
  const sample = values.length;
  const hits = hitsFor(values, line, direction);
  const rate = sample ? hits / sample : 0;
  const summary = (
    <div style={{ textAlign: "center", marginTop: 8, fontSize: 14, fontWeight: 700 }}>
      {direction === "UNDER" ? "Unter" : "Über"} {de(line)} {unit} · <span style={{ color: colorFor(rate) }}>{hits}/{sample} · {Math.round(rate * 100)} %</span>
    </div>
  );

  if (style === "grip") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "44px 1fr 44px", alignItems: "center", gap: 10, width: "100%" }}>
        <StepButton label="−" onClick={() => onLine(Math.max(0.5, line - 0.5))} />
        <div style={{ textAlign: "center", minWidth: 0 }}>
          <div style={{ fontSize: 26, fontWeight: 900, lineHeight: 1 }}>{de(line)}</div>
          <div style={{ fontSize: 11, color: "#a39c92" }}>Linie im Diagramm hoch/runter ziehen</div>
        </div>
        <StepButton label="+" onClick={() => onLine(line + 0.5)} />
        <div style={{ gridColumn: "1 / -1" }}>{summary}</div>
      </div>
    );
  }

  if (style === "clock") {
    return (
      <div style={{ width: "100%", maxWidth: 260, margin: "0 auto", background: "linear-gradient(#2b2b2b,#111)", borderRadius: 16, padding: 10, boxShadow: "0 8px 24px rgba(0,0,0,.5)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9, color: "#888", letterSpacing: 2, padding: "0 4px 6px", fontWeight: 700 }}>
          <span>LINIE</span><span>{unit.toUpperCase()}</span>
        </div>
        <div style={{ background: "#000", borderRadius: 10, display: "grid", gridTemplateColumns: "42px 1fr 42px", alignItems: "center", padding: "6px 2px", border: "2px solid #222" }}>
          <ArrowButton up onClick={() => onLine(line + 0.5)} />
          <b style={{ fontFamily: "ui-monospace, 'Courier New', monospace", fontSize: 46, color: "#ff3b1f", textAlign: "center", textShadow: "0 0 10px #ff3b1f, 0 0 26px rgba(255,59,31,.7)", letterSpacing: 1 }}>
            {line.toFixed(1)}
          </b>
          <ArrowButton onClick={() => onLine(Math.max(0.5, line - 0.5))} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-around", marginTop: 8, textAlign: "center", fontSize: 9, color: "#888", letterSpacing: 1, fontWeight: 700 }}>
          <div>TREFFER<span style={{ display: "block", fontSize: 21, color: "#4fca83", textShadow: "0 0 10px rgba(79,202,131,.7)" }}>{hits}/{sample}</span></div>
          <div>QUOTE<span style={{ display: "block", fontSize: 21, color: "#e8b339", textShadow: "0 0 10px rgba(232,179,57,.7)" }}>{Math.round(rate * 100)}%</span></div>
        </div>
      </div>
    );
  }

  const lines = candidateLines(isHalf(line) ? line : Math.floor(center) + 0.5);

  if (style === "heat") {
    return (
      <div style={{ width: "100%", minWidth: 0, maxWidth: "100%" }}>
        <div style={{ display: "flex", gap: 5, padding: "8px 4px" }}>
          {lines.slice(1, -1).map((value) => {
            const h = hitsFor(values, value, direction);
            const selected = value === line;
            return (
              <button key={value} type="button" onClick={() => onLine(value)} aria-pressed={selected}
                style={{
                  flex: "1 1 0", minWidth: 0, height: 64, padding: 0, borderRadius: 11, border: 0, cursor: "pointer", color: "#fff",
                  background: colorFor(sample ? h / sample : 0), display: "flex", alignItems: "center", justifyContent: "center",
                  outline: selected ? "3px solid #fff" : "none", outlineOffset: 1, transform: selected ? "scale(1.06)" : "none",
                }}>
                <span style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                  <strong style={{ fontSize: 17, lineHeight: 1 }}>{de(value)}</strong>
                  <span style={{ fontSize: 11, fontWeight: 700 }}>{h}/{sample}</span>
                </span>
              </button>
            );
          })}
        </div>
        {summary}
      </div>
    );
  }

  // Equalizer
  return (
    <div style={{ width: "100%" }}>
      <div style={{ display: "flex", gap: 5, justifyContent: "center", alignItems: "flex-end" }}>
        {lines.map((value) => {
          const h = hitsFor(values, value, direction);
          const r = sample ? h / sample : 0;
          const lit = Math.round(r * 10);
          const selected = value === line;
          return (
            <button key={value} type="button" onClick={() => onLine(value)} aria-label={`${de(value)}: ${h} von ${sample}`} aria-pressed={selected}
              style={{ all: "unset", cursor: "pointer", display: "grid", gap: 4, justifyItems: "center" }}>
              <span style={{ display: "flex", flexDirection: "column-reverse", gap: 3, width: 26, padding: 2, borderRadius: 4, outline: selected ? "2px solid #fff" : "none" }}>
                {Array.from({ length: 10 }, (_, i) => (
                  <i key={i} style={{ display: "block", height: 7, borderRadius: 2, background: i < lit ? colorFor(r) : "#2a1a16", boxShadow: i < lit ? `0 0 7px ${colorFor(r)}` : "none" }} />
                ))}
              </span>
              <span style={{ fontSize: 10, color: selected ? "#fff" : "#8d8172", fontWeight: selected ? 800 : 500 }}>{de(value)}</span>
            </button>
          );
        })}
      </div>
      {summary}
    </div>
  );
}

function StepButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label === "+" ? "Linie erhöhen" : "Linie senken"}
      style={{ width: 44, height: 44, borderRadius: 12, border: "1px solid #5a4528", background: "#2a1517", color: "#e8b339", fontSize: 24, fontWeight: 800, cursor: "pointer" }}>
      {label}
    </button>
  );
}

function ArrowButton({ up, onClick }: { up?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={up ? "Linie erhöhen" : "Linie senken"}
      style={{ all: "unset", cursor: "pointer", display: "grid", placeItems: "center", height: 44 }}>
      <i style={{
        width: 0, height: 0, borderLeft: "12px solid transparent", borderRight: "12px solid transparent",
        ...(up ? { borderBottom: "15px solid #e8b339" } : { borderTop: "15px solid #e8b339" }),
      }} />
    </button>
  );
}
