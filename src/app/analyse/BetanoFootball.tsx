"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { KombiCand } from "./KombiSuggest";
import { useOpen, FoldHead } from "./Fold";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { over, under, both, negate, homeWins, awayWins, draw, atLeast, equals, playerLineSpec, type Spec } from "@/lib/sport/settle";
import { footballScenarios, specChance, type Scenario } from "@/lib/sport/scoreModel";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";
import type { TipModel } from "@/components/courtvision/tipModel";
import { buildSportTipModel, canAnalyseSportLeg } from "@/components/sport/sportTip";

/**
 * Fußball-Linien von Betano (nur geladen, wenn in der Analyse angekreuzt).
 * Chance = Mittel aus Betano ohne Marge und einem einfachen Tor-Modell (Poisson aus den
 * Torschnitten beider Teams bzw. Tore pro Spiel des Spielers). Wert = Chance × Quote − 1.
 */

const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a", bg: "#110607" };

export type FootProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number; period?: string };
export type FootEvent = { league?: string; sport?: string; id: string; home: string; away: string; start: string; props: FootProp[] };
export type Fixtures = {
  games: { id: string; l: string; d: string; h: string; a: string; hi: string; ai: string; hg?: number | null; ag?: number | null; hc?: number | null; ac?: number | null; ph?: number | null; pa?: number | null;
    /** Eishockey: erwartete Tore nach 60 Min., Anteil 1. Drittel, Gegentor-Faktor für Heim-/Gast-Spieler */
    rh?: number | null; ra?: number | null; p1?: number | null; hf?: number; af?: number }[];
  players: { id: string; n: string; t: string; gp: number; g: number;
    /** Eishockey: Tore pro Spiel, zum Ligaschnitt gezogen */
    sr?: number }[];
};

/** Liga-Kürzel der App → ESPN-Liga (für Auswertung und Kostenschätzung) */
export const FOOT_LEAGUES = [
  { id: "bl1", label: "Bundesliga", espn: "ger.1" },
  { id: "bl2", label: "2. Liga", espn: "ger.2" },
  { id: "epl", label: "Premier L.", espn: "eng.1" },
  { id: "ch", label: "England 2", espn: "eng.2" },
  { id: "liga", label: "LaLiga", espn: "esp.1" },
  { id: "sa", label: "Serie A", espn: "ita.1" },
  { id: "l1", label: "Ligue 1", espn: "fra.1" },
  { id: "ere", label: "Eredivisie", espn: "ned.1" },
  { id: "por", label: "Portugal", espn: "por.1" },
  { id: "cl", label: "Champions L.", espn: "uefa.champions" },
  { id: "uel", label: "Europa L.", espn: "uefa.europa" },
  { id: "uecl", label: "Conference", espn: "uefa.europa.conf" },
] as const;

const MARKETS: { id: string; label: string }[] = [
  { id: "scorer", label: "Torschütze" },
  { id: "1x2", label: "Sieg (1X2)" },
  { id: "dc", label: "Doppelte Chance" },
  { id: "goals", label: "Tore Ü/U" },
  { id: "btts", label: "Beide treffen" },
  { id: "team_goals", label: "Teamtore" },
  { id: "scorer2", label: "2+ Tore" },
  { id: "h1_result", label: "1. HZ Ergebnis" },
  { id: "h1_total", label: "1. HZ Tore" },
  { id: "h1_team_total", label: "1. HZ Teamtore" },
  { id: "h2_result", label: "2. HZ Ergebnis" },
  { id: "h2_total", label: "2. HZ Tore" },
  { id: "corners", label: "Ecken" },
];

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(fc|cf|sc|ac|afc|sv|vfb|vfl|tsg|1\.|fsv|rb|ssc|as|ss|us|bv|bsc|sk|cd|ud|rc|ogc|losc|stade|de|real|club)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const tokens = (s: string) => norm(s).split(" ").filter((t) => t.length > 2);
export const sameTeam = (a: string, b: string) => {
  const x = tokens(a), y = tokens(b);
  return x.some((t) => y.some((u) => u === t || (t.length > 4 && u.startsWith(t.slice(0, 5)))));
};
export const sameName = (a: string, b: string) => {
  const x = norm(a).split(" "), y = norm(b).split(" ");
  const lastA = x[x.length - 1], lastB = y[y.length - 1];
  return norm(a) === norm(b) || (lastA === lastB && lastA.length > 2 && x[0]?.[0] === y[0]?.[0]);
};

const pois = (l: number, k: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const cdf = (l: number, k: number) => { let s = 0; for (let i = 0; i <= k; i++) s += pois(l, i); return s; };
/** Wahrscheinlichkeiten Heim/Remis/Gast aus zwei Poisson-Verteilungen */
function outcome(lh: number, la: number) {
  let h = 0, d = 0, a = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pois(lh, i) * pois(la, j);
    if (i > j) h += p; else if (i === j) d += p; else a += p;
  }
  return { h, d, a };
}

export type Row = {
  key: string; ev: FootEvent; label: string; sub: string; odds: number; chance: number; fair: number; model?: number;
  market: string; leg?: Omit<SlipLeg, "rate" | "odds">;
};

const de = (n: number) => String(n).replace(".", ",");
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);

/** Bewertete Tipps aus Betano-Ereignissen – auch für den Schein-Screenshot genutzt */
export function footRows(events: FootEvent[], fixtures: Fixtures | null): Row[] {
    const out: Row[] = [];
    for (const ev of events) {
      const fx = fixtures?.games.find((g) => sameTeam(g.h, ev.home) && sameTeam(g.a, ev.away));
      // Tor-Modell aus dem Saison-Test (rh/ra), sonst die alte Schätzung aus den letzten Spielen
      const lh = fx?.rh ? fx.rh : fx?.hg != null && fx?.ac != null ? (fx.hg + fx.ac) / 2 : undefined;
      const la = fx?.ra ? fx.ra : fx?.ag != null && fx?.hc != null ? (fx.ag + fx.hc) / 2 : undefined;
      const res = lh !== undefined && la !== undefined ? outcome(lh, la) : undefined;
      const espn = FOOT_LEAGUES.find((l) => l.id === ev.league)?.espn;
      const base = { sport: "Fußball" as const, eventId: fx?.id ?? `betano:${ev.id}`, date: ev.start, matchLabel: `${ev.home} - ${ev.away}`, league: espn };
      const byMarket = (m: string) => ev.props.filter((p) => p.market === m);
      const sumInv = (ps: FootProp[]) => ps.reduce((s, p) => s + 1 / p.odds, 0);
      const push = (p: FootProp, label: string, fair: number, model: number | undefined, spec: Spec | undefined, marketName: string, pick: string) => {
        const chance = model !== undefined ? 0.5 * fair + 0.5 * model : fair;
        const key = `fb:${ev.id}:${p.market}:${p.team}:${p.player ?? ""}:${p.kind}:${p.value}`;
        out.push({
          key, ev, label, sub: marketName, odds: p.odds, chance, fair, model, market: p.market,
          leg: { ...base, id: key, label, spec, market: marketName, pick },
        });
      };

      // Sieg 1X2
      const x12 = byMarket("1x2"); const s12 = sumInv(x12);
      for (const p of x12) {
        const isH = p.team === ev.home, isA = p.team === ev.away;
        const m = res ? (isH ? res.h : isA ? res.a : res.d) : undefined;
        push(p, isH || isA ? `${p.team} gewinnt` : "Unentschieden", 1 / p.odds / s12, m, isH ? homeWins() : isA ? awayWins() : draw(), "Sieg (1X2)", isH ? "1" : isA ? "2" : "X");
      }
      // Doppelte Chance
      const dc = byMarket("dc"); const sdc = sumInv(dc) / 2;
      for (const p of dc) {
        const hasH = p.team.includes(ev.home), hasA = p.team.includes(ev.away), hasX = p.team.includes("/ X");
        const spec = hasH && hasX ? atLeast("D", 0) : hasA && hasX ? { all: [{ e: "D", op: "<=" as const, v: 0 }] } : negate(draw());
        const m = res ? (hasH && hasX ? res.h + res.d : hasA && hasX ? res.a + res.d : res.h + res.a) : undefined;
        const lbl = hasH && hasX ? `${ev.home} oder X` : hasA && hasX ? `${ev.away} oder X` : `${ev.home} oder ${ev.away}`;
        push(p, lbl, 1 / p.odds / sdc, m, spec, "Doppelte Chance", hasH && hasX ? "1X" : hasA && hasX ? "X2" : "12");
      }
      // Tore Ü/U gesamt und je Team
      for (const mk of ["goals", "team_goals"]) {
        for (const p of byMarket(mk)) {
          const pair = ev.props.filter((q) => q.market === mk && q.team === p.team && q.value === p.value);
          const fair = 1 / p.odds / (pair.length === 2 ? sumInv(pair) : 1.06);
          const isH = p.team === ev.home;
          const lam = mk === "goals" ? (lh !== undefined && la !== undefined ? lh + la : undefined) : isH ? lh : la;
          const pOver = lam !== undefined ? 1 - cdf(lam, Math.floor(p.value)) : undefined;
          const m = pOver !== undefined ? (p.kind === "over" ? pOver : 1 - pOver) : undefined;
          const e = mk === "goals" ? "T" : isH ? "H" : "A";
          const who = mk === "goals" ? "" : `${p.team} `;
          const pick = `${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
          push(p, `${who}${pick} Tore`, fair, m, p.kind === "over" ? over(e, p.value) : under(e, p.value), mk === "goals" ? "Tore Gesamt" : `Tore ${p.team}`, pick);
        }
      }
      // Beide treffen
      const bt = byMarket("btts"); const sbt = sumInv(bt);
      for (const p of bt) {
        const yes = p.kind === "yes";
        const m = lh !== undefined && la !== undefined ? (1 - Math.exp(-lh)) * (1 - Math.exp(-la)) : undefined;
        const spec = both(over("H", 0.5), over("A", 0.5));
        push(p, `Beide treffen: ${yes ? "Ja" : "Nein"}`, 1 / p.odds / (bt.length === 2 ? sbt : 1.06), m !== undefined ? (yes ? m : 1 - m) : undefined, yes ? spec : negate(spec), "Beide treffen", yes ? "Ja" : "Nein");
      }
      // Halbzeiten (Ergebnis, Tore, Teamtore) – Chance aus dem Tor-Modell, auf die Halbzeiten aufgeteilt
      let halves: Scenario[] | null | undefined;
      const SEG: Record<string, { k: string; l: string }> = { h1: { k: "H1", l: "1. Halbzeit" }, h2: { k: "S2", l: "2. Halbzeit" } };
      for (const p of ev.props) {
        const S = p.period ? SEG[p.period] : undefined;
        if (!S) continue;
        if (halves === undefined) halves = fx?.rh && fx?.ra ? footballScenarios(fx.rh, fx.ra, fx.p1 ?? 0.44, true) : null;
        const same = ev.props.filter((q) => q.period === p.period && q.market === p.market && (p.market === "result" || (q.team === p.team && q.value === p.value)));
        const fair = 1 / p.odds / (same.length >= 2 ? sumInv(same) : 1.07);
        const isH = sameTeam(p.team, ev.home), isX = p.team === "Unentschieden";
        let spec: Spec, label: string, pick: string;
        if (p.market === "result") {
          spec = isX ? equals(`${S.k}D`, 0) : isH ? over(`${S.k}D`, 0) : under(`${S.k}D`, 0);
          label = isX ? `${S.l}: Unentschieden` : `${p.team} gewinnt ${S.l}`; pick = isX ? "X" : isH ? "1" : "2";
        } else {
          const e = p.market === "total" ? `${S.k}T` : isH ? `${S.k}H` : `${S.k}A`;
          pick = `${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
          spec = p.kind === "over" ? over(e, p.value) : under(e, p.value);
          label = `${S.l} ${p.market === "total" ? "" : `${p.team} `}${pick} Tore`;
        }
        const m = halves ? specChance(spec, halves) : undefined;
        push({ ...p, market: `${p.period}_${p.market}` }, label, fair, m, spec, `${S.l} ${p.market === "result" ? "Ergebnis" : p.market === "total" ? "Tore" : "Teamtore"}`, pick);
      }
      // Ecken gesamt – kein Tor-Modell, nur Betano-Quote (Auswertung über die Ecken-Statistik)
      for (const p of byMarket("corners")) {
        const pair = ev.props.filter((q) => q.market === "corners" && q.value === p.value);
        const pick = `${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
        push(p, `${pick} Ecken`, 1 / p.odds / (pair.length === 2 ? sumInv(pair) : 1.07), undefined, p.kind === "over" ? over("CT", p.value) : under("CT", p.value), "Ecken Gesamt", pick);
      }
      // Torschützen (jederzeit / 2+)
      for (const mk of ["scorer", "scorer2"]) {
        for (const p of byMarket(mk)) {
          if (!p.player) continue;
          const teamId = fx ? (p.team === ev.home ? fx.hi : p.team === ev.away ? fx.ai : undefined) : undefined;
          const pl = fixtures?.players.find((x) => (!teamId || x.t === teamId) && sameName(x.n, p.player!));
          const lam = pl && pl.gp >= 3 ? (pl.g / pl.gp) * 0.95 : undefined;
          const m = lam !== undefined ? (mk === "scorer" ? 1 - Math.exp(-lam) : 1 - Math.exp(-lam) * (1 + lam)) : undefined;
          // Torschützen-Märkte haben viel Marge (ca. 20 %)
          const fair = 1 / p.odds / 1.2;
          const label = `${p.player} ${mk === "scorer" ? "trifft" : "2+ Tore"}`;
          const spec = pl ? playerLineSpec("soccer", pl.id, "goals", "OVER", mk === "scorer" ? 0.5 : 1.5) : undefined;
          push(p, label, fair, m, spec, mk === "scorer" ? "Torschütze" : "2+ Tore", mk === "scorer" ? "Ja" : "2+");
          if (pl) out[out.length - 1].sub = `${pl.g} Tore in ${pl.gp} Sp.`;
        }
      }
    }
    // Betano schickt manche Linien doppelt – gleiche Schlüssel würden beim Umschalten alte Zeilen stehen lassen
    const seen = new Set<string>();
    return out.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true))).sort((a, b) => b.chance - a.chance);
}

export default function BetanoFootball({ minOdds = 1, events, fixtures, has, add, onCands }: {
  onCands?: (c: KombiCand[]) => void; minOdds?: number; events: FootEvent[]; fixtures: Fixtures | null; has: (id: string) => boolean; add: (leg: SlipLeg) => void;
}) {
  const [market, setMarket] = useState("scorer");
  const [open, toggleOpen] = useOpen("res-foot");
  const [league, setLeague] = useState("alle");
  const [game, setGame] = useState("alle");

  const rows = useMemo(() => footRows(events, fixtures), [events, fixtures]);
  const [tip, setTip] = useState<{ key: string; model: TipModel } | null>(null);
  const openTip = async (r: Row) => { if (!r.leg) return; const m = await buildSportTipModel({ ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg); if (m) setTip({ key: r.key, model: m }); };
  // Für den Kombi-Vorschlag: alle bewerteten Tipps nach oben melden
  useEffect(() => {
    onCands?.(rows.filter((r) => r.leg).map((r) => ({ key: r.key, eventId: r.leg!.eventId, sport: r.leg!.sport, label: r.label, match: r.leg!.matchLabel ?? "", odds: r.odds, chance: r.chance, leg: { ...r.leg!, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg })));
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const leaguesIn = FOOT_LEAGUES.filter((l) => events.some((e) => e.league === l.id));
  const evs = events.filter((e) => league === "alle" || e.league === league).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const shown = rows.filter((r) => r.odds >= minOdds && r.market === market && (league === "alle" || r.ev.league === league) && (game === "alle" || r.ev.id === game));
  const chip = (on: boolean, gold = false) => ({
    flex: "0 0 auto", whiteSpace: "nowrap" as const, minHeight: 36, padding: "0 13px", borderRadius: 999, cursor: "pointer", fontWeight: 700,
    border: `1px solid ${on ? (gold ? C.gold : "#ff5a00") : C.border}`, background: on ? (gold ? "rgba(232,179,57,.15)" : "#ff5a00") : "transparent", color: on ? (gold ? C.gold : "#fff") : C.text,
  });
  const when = (s: string) => new Date(s).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" });

  if (!events.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
      <FoldHead open={open} onToggle={toggleOpen} title={`⚽ Fußball`} extra={`${events.length} ${events.length === 1 ? "Spiel" : "Spiele"}`} />
      {tip && (() => { const tr = rows.find((x) => x.key === tip.key); return (
        <TipAnalysis model={tip.model} onClose={() => setTip(null)} onAdd={tr?.leg ? () => add({ ...tr.leg!, rate: Math.round(tr.chance * 100), odds: tr.odds } as SlipLeg) : undefined} added={has(tip.key)} />
      ); })()}
      {open && <>
      {leaguesIn.length > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
          <button type="button" style={chip(league === "alle", true)} onClick={() => { setLeague("alle"); setGame("alle"); }}>Alle Ligen</button>
          {leaguesIn.map((l) => <button key={l.id} type="button" style={chip(league === l.id, true)} onClick={() => { setLeague(l.id); setGame("alle"); }}>{l.label}</button>)}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
        {MARKETS.map((m) => {
          const n = rows.filter((r) => r.odds >= minOdds && r.market === m.id && (league === "alle" || r.ev.league === league) && (game === "alle" || r.ev.id === game)).length;
          return n ? <button key={m.id} type="button" style={chip(market === m.id)} onClick={() => setMarket(m.id)}>{m.label} ({n})</button> : null;
        })}
      </div>
      {evs.length > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
          <button type="button" style={chip(game === "alle", true)} onClick={() => setGame("alle")}>Alle Spiele</button>
          {evs.map((e) => <button key={e.id} type="button" style={chip(game === e.id, true)} onClick={() => setGame(e.id)}>{e.home} - {e.away}</button>)}
        </div>
      )}
      {shown.slice(0, 60).map((r, i) => {
        const on = has(r.key);
        const value = r.chance * r.odds - 1;
        return (
          <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <div style={{ width: 50, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div role={r.leg && canAnalyseSportLeg(r.leg as SlipLeg) ? "button" : undefined} onClick={r.leg && canAnalyseSportLeg(r.leg as SlipLeg) ? () => void openTip(r) : undefined}
                style={{ fontWeight: 800, fontSize: 17, color: colorOf(r.chance), cursor: r.leg && canAnalyseSportLeg(r.leg as SlipLeg) ? "pointer" : undefined }}>
                {r.label}{r.leg && canAnalyseSportLeg(r.leg as SlipLeg) && <span style={{ fontSize: 13, color: C.muted, fontWeight: 600 }}> · Analyse ›</span>}
              </div>
              <div style={{ color: C.muted, fontSize: 13 }}>{r.ev.home} - {r.ev.away} · {when(r.ev.start)}</div>
              <div style={{ color: C.muted, fontSize: 13 }}>
                Betano {r.odds.toFixed(2).replace(".", ",")} · {r.sub}{r.model === undefined ? " · nur Betano-Quote" : ""} · <span style={{ color: value >= 0 ? C.green : C.red }}>{value >= 0 ? `Wert +${Math.round(value * 100)} %` : "Quote zu niedrig"}</span>
              </div>
            </div>
            <button type="button" disabled={!r.leg} onClick={() => r.leg && !on && add({ ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg)}
              aria-label={on ? "Im Schein" : "Zur Kombi hinzufügen"}
              style={{ width: 40, height: 40, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : r.leg ? C.text : C.border, display: "grid", placeItems: "center", cursor: r.leg && !on ? "pointer" : "default" }}>
              {on ? <Check size={18} /> : <Plus size={18} />}
            </button>
          </div>
        );
      })}
      {!shown.length && <div style={{ color: C.muted }}>Für diese Auswahl keine Linien.</div>}
      </>}
    </div>
  );
}
