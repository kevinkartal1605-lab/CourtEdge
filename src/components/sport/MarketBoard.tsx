"use client";

import { useState } from "react";
import { useSportSlip, type SlipLeg } from "./useSportSlip";
import { over, under, negate, type Spec } from "@/lib/sport/settle";

/**
 * Märkte wie beim Buchmacher: Gruppen (z. B. „Tore Gesamt“) mit allen Linien,
 * statt der Quote steht die Trefferquote aus den letzten Spielen.
 */
export type Rate = { hits: number; games: number; seq?: boolean[] };
export type BoardOption = { text: string; rate: Rate | null; odds?: number; spec?: Spec; values?: number[]; line?: number; dir?: "OVER" | "UNDER";
  /** Chance aus dem Tor-Modell (0–1) – wird statt der Trefferquote angezeigt */
  model?: number };
export type BoardGroup = { title: string; columns?: 2 | 3; options: BoardOption[] };

export type MatchMeta = {
  sport: SlipLeg["sport"];
  eventId: string;
  date: string;
  matchLabel: string;
  league?: string;
};

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#6fd492",
};

export const pctOf = (r: Rate | null | undefined) => (r && r.games ? Math.round((r.hits / r.games) * 100) : null);
/** Angezeigte Chance: Modell, wenn vorhanden, sonst Trefferquote */
export const chanceOf = (o: BoardOption) => (o.model !== undefined ? Math.round(o.model * 100) : pctOf(o.rate));
const rateColor = (p: number | null) => (p === null ? C.muted : p >= 80 ? C.win : p >= 60 ? C.gold : C.text);
export const lineText = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const signedLine = (n: number) => `${n > 0 ? "+" : ""}${lineText(n)}`;

/** Zählt, wie oft ein Ereignis eintrat (null = Spiel ohne passende Daten, zählt nicht) */
export function rateOf(values: (boolean | null)[]): Rate | null {
  const usable = values.filter((v): v is boolean => v !== null);
  return usable.length ? { hits: usable.filter(Boolean).length, games: usable.length, seq: usable } : null;
}

/** Über/Unter-Leiter für mehrere Linien */
/** Unter dieser Quote lohnt sich ein Tipp nicht – solche Auswahlen werden nicht angezeigt */
export const MIN_ODDS = 1.1;

/**
 * Über/Unter-Leiter für mehrere Linien.
 * maxUnder/minOver lassen Auswahlen weg, die beim Buchmacher meist unter 1,10 stehen
 * (z. B. „Unter 5,5 Tore“ oder „1. Halbzeit Unter 3,5“).
 */
export function ladder(
  title: string,
  values: (number | null)[],
  lines: number[],
  odds?: { line?: number; over?: number; under?: number },
  limits?: { maxUnder?: number; minOver?: number },
  /** Wert für die automatische Auswertung, z. B. "T" (Gesamt) oder "H1T" */
  metric?: string,
): BoardGroup {
  return {
    title,
    options: lines.flatMap((line) => [
      ...(limits?.minOver !== undefined && line < limits.minOver ? [] : [
        { text: `Über ${lineText(line)}`, rate: rateOf(values.map((v) => (v === null ? null : v > line))), odds: odds?.line === line ? odds.over : undefined, spec: metric ? over(metric, line) : undefined, values: values.filter((v): v is number => v !== null), line, dir: "OVER" as const },
      ]),
      ...(limits?.maxUnder !== undefined && line > limits.maxUnder ? [] : [
        { text: `Unter ${lineText(line)}`, rate: rateOf(values.map((v) => (v === null ? null : v < line))), odds: odds?.line === line ? odds.under : undefined, spec: metric ? under(metric, line) : undefined, values: values.filter((v): v is number => v !== null), line, dir: "UNDER" as const },
      ]),
    ]),
  };
}

/** Auswahlen mit bekannter Quote unter 1,10 entfernen */
const worthIt = (o: BoardOption) => !(o.odds && o.odds < MIN_ODDS);

export function yesNo(title: string, values: (boolean | null)[], yes?: Spec): BoardGroup {
  return {
    title,
    options: [
      { text: "Ja", rate: rateOf(values), spec: yes },
      { text: "Nein", rate: rateOf(values.map((v) => (v === null ? null : !v))), spec: yes ? negate(yes) : undefined },
    ],
  };
}

export const legId = (meta: MatchMeta, group: string, option: string) => `${meta.sport}:${meta.eventId}:${group}:${option}`;

export function legFor(meta: MatchMeta, group: BoardGroup, option: BoardOption): SlipLeg {
  return {
    id: legId(meta, group.title, option.text),
    sport: meta.sport,
    eventId: meta.eventId,
    date: meta.date,
    matchLabel: meta.matchLabel,
    label: `${group.title}: ${option.text}`,
    rate: chanceOf(option) ?? undefined,
    odds: option.odds,
    spec: option.spec,
    league: meta.league,
    market: group.title,
    pick: option.text,
    ...(option.values
      ? { values: option.values.slice(0, 15), line: option.line, dir: option.dir }
      : { values: (option.rate?.seq ?? []).slice(0, 15).map((x) => (x ? 1 : 0)), line: 0.5, dir: "OVER" as const, binary: true }),
  };
}

/** Alle Auswahlen als Liste (für Tipp-Kandidaten) */
export function flattenBoard(meta: MatchMeta, groups: BoardGroup[]) {
  return groups.flatMap((g) => g.options.filter((o) => (o.rate || o.model !== undefined) && worthIt(o)).map((o) => ({ group: g, option: o, p: chanceOf(o) as number, leg: legFor(meta, g, o) })));
}

function GroupCard({ meta, group, defaultOpen }: { meta: MatchMeta; group: BoardGroup; defaultOpen: boolean }) {
  const slip = useSportSlip();
  const [open, setOpen] = useState(defaultOpen);
  const cols = group.columns ?? 2;
  return (
    <section style={{ background: C.soft, border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: "100%", minHeight: 44, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 12px", background: "none", border: 0, color: C.text, fontSize: 14, fontWeight: 800, cursor: "pointer", textAlign: "left" }}>
        <span>{group.title}</span>
        <span aria-hidden="true" style={{ color: C.muted, transform: open ? "rotate(180deg)" : "none" }}>▾</span>
      </button>
      {open && (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 6, padding: "0 10px 10px" }}>
          {group.options.filter(worthIt).map((o) => {
            const p = chanceOf(o);
            const leg = legFor(meta, group, o);
            const added = slip.has(leg.id);
            return (
              <button type="button" key={o.text} disabled={p === null} onClick={() => slip.toggle(leg)} aria-pressed={added}
                aria-label={`${group.title} ${o.text}: ${p === null ? "keine Daten" : `${p} Prozent`} – ${added ? "aus dem Schein entfernen" : "zum Schein hinzufügen"}`}
                style={{ minHeight: 46, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, padding: "0 10px", borderRadius: 10, border: `1px solid ${added ? C.gold : C.border}`, background: added ? C.gold : C.card, color: added ? C.bg : C.text, cursor: p === null ? "default" : "pointer", opacity: p === null ? 0.5 : 1, minWidth: 0 }}>
                <span style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{added ? "✓ " : ""}{o.text}</span>
                <span style={{ textAlign: "right", lineHeight: 1.1 }}>
                  <b style={{ fontSize: 15, color: added ? C.bg : rateColor(p) }}>{p === null ? "–" : `${p} %`}</b>
                  {o.rate && <span style={{ display: "block", fontSize: 10, color: added ? C.bg : C.muted }}>{o.model !== undefined ? "zuletzt " : ""}{o.rate.hits}/{o.rate.games}{o.odds ? ` · ${o.odds.toLocaleString("de-DE", { minimumFractionDigits: 2 })}` : ""}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function MarketBoard({ meta, groups, openFirst = 3 }: { meta: MatchMeta; groups: BoardGroup[]; openFirst?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ margin: 0, fontSize: 11, color: C.muted }}>{groups.some((g) => g.options.some((o) => o.model !== undefined)) ? "Große Zahl: Chance aus dem Tor-Modell. Klein: Treffer in den letzten Spielen (Spiel-Märkte: beide Teams zusammen)." : "Trefferquote aus den letzten 10 Spielen (Spiel-Märkte: beide Teams zusammen)."} Antippen legt die Auswahl in den Schein.</p>
      {groups.map((g, i) => <GroupCard key={g.title} meta={meta} group={g} defaultOpen={i < openFirst} />)}
    </div>
  );
}
