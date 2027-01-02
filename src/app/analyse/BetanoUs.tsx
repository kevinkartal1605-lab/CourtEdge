"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { KombiCand } from "./KombiSuggest";
import { useOpen, FoldHead } from "./Fold";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { over, under, equals, playerLineSpec, type Spec } from "@/lib/sport/settle";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";
import type { TipModel } from "@/components/courtvision/tipModel";
import { buildSportTipModel, canAnalyseSportLeg } from "@/components/sport/sportTip";
import { sameName, sameTeam, type FootEvent, type FootProp, type Fixtures } from "./BetanoFootball";
import { hockeyScenarios, needsP1, specChance, type Scenario } from "@/lib/sport/scoreModel";

/**
 * Eishockey (NHL, DEL) und NFL von Betano – nur geladen, wenn in der Analyse angekreuzt.
 * Chance = Mittel aus Betano ohne Marge und unserer Prognose (NHL: Poisson aus den erwarteten Toren,
 * NFL: Normalverteilung um die erwarteten Punkte; Torschütze/Touchdown aus Toren bzw. TDs pro Spiel).
 */

const C = { border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a" };
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);
const de = (n: number) => String(n).replace(".", ",");

const pois = (l: number, k: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const cdfP = (l: number, k: number) => { let s = 0; for (let i = 0; i <= k; i++) s += pois(l, i); return s; };
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const ncdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
/** Wahrscheinlichkeit, dass Heim − Gast > x (Poisson, Eishockey) */
function pDiffOver(lh: number, la: number, x: number) {
  let p = 0;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) if (i - j > x) p += pois(lh, i) * pois(la, j);
  return p;
}

export type Row = { key: string; ev: FootEvent; label: string; sub: string; odds: number; chance: number; model?: number; market: string; leg: Omit<SlipLeg, "rate" | "odds"> };

/** Bewertete Tipps aus Betano-Ereignissen – auch für den Schein-Screenshot genutzt */
export function usRows(events: FootEvent[], fixtures: Fixtures | null, hockey: boolean): Row[] {
    const out: Row[] = [];
    for (const ev of events) {
      const fx = ev.league === "del" ? undefined : fixtures?.games.find((g) => sameTeam(g.h, ev.home) && sameTeam(g.a, ev.away));
      const lh = fx?.ph ?? undefined, la = fx?.pa ?? undefined;
      const known = lh != null && la != null;
      const settleSport = hockey ? "Eishockey" as const : "NFL" as const;
      const base = { sport: settleSport, eventId: fx?.id ?? `betano:${ev.id}`, date: ev.start, matchLabel: `${ev.home} - ${ev.away}` };
      const sumInv = (ps: FootProp[]) => ps.reduce((s, p) => s + 1 / p.odds, 0);
      const SD = { diff: 13.5, total: 13.5, team: 9.5 };
      // P(Heim − Gast > x)
      const diffOver = (x: number) => (!known ? undefined : hockey ? pDiffOver(lh!, la!, x) : 1 - ncdf((x - (lh! - la!)) / SD.diff));
      const totOver = (lam: number | undefined, v: number, sd: number) => (lam === undefined ? undefined : hockey ? 1 - cdfP(lam, Math.floor(v)) : 1 - ncdf((v - lam) / sd));
      // Eishockey: getestetes Tor-Modell (wie in der App), wenn die Prognose es liefert
      const sc = hockey && fx?.rh && fx?.ra ? hockeyScenarios(fx.rh, fx.ra, fx.p1 ?? 0.31) : null;
      const push = (p: FootProp, label: string, fair: number, modelIn: number | undefined, spec: Spec | undefined, marketName: string, pick: string, sub = marketName) => {
        const model = sc && spec && !needsP1(spec) && !/^P:/.test(spec.all[0]?.e ?? "") ? specChance(spec, sc) ?? modelIn : modelIn;
        const chance = model !== undefined ? 0.5 * fair + 0.5 * model : fair;
        const key = `us:${ev.id}:${p.market}:${p.team}:${p.player ?? ""}:${p.kind}:${p.value}`;
        out.push({ key, ev, label, sub, odds: p.odds, chance, model, market: p.market, leg: { ...base, id: key, label, spec: fx ? spec : undefined, market: marketName, pick } });
      };
      const by = (m: string) => ev.props.filter((p) => p.market === m && !p.period);

      const win = by("winner"); const sw = sumInv(win);
      for (const p of win) {
        const isH = sameTeam(p.team, ev.home);
        const ph = known ? (hockey ? (() => { const h = pDiffOver(lh!, la!, 0), d = pDiffOver(lh!, la!, -1) - h; return h + d * (lh! / (lh! + la!)); })() : diffOver(0)!) : undefined;
        push(p, `${p.team} gewinnt`, 1 / p.odds / sw, ph !== undefined ? (isH ? ph : 1 - ph) : undefined, isH ? over("D", 0) : under("D", 0), hockey ? "Sieger inkl. OT" : "Sieger", isH ? "Heim" : "Gast");
      }
      const x12 = by("1x2"); const s12 = sumInv(x12);
      for (const p of x12) {
        const isH = p.team === ev.home, isA = p.team === ev.away;
        const h = diffOver(0), dEq = known ? diffOver(-1)! - diffOver(0)! : undefined;
        const m = h === undefined || dEq === undefined ? undefined : isH ? h : isA ? 1 - h - dEq : dEq;
        const e = hockey ? "RD" : "D";
        push(p, isH || isA ? `${p.team} gewinnt (60 Min.)` : "Unentschieden (60 Min.)", 1 / p.odds / s12, m, isH ? over(e, 0) : isA ? under(e, 0) : { all: [{ e, op: "==", v: 0 }] }, "1X2 (60 Min.)", isH ? "1" : isA ? "2" : "X");
      }
      for (const p of by("handicap")) {
        const isH = sameTeam(p.team, ev.home);
        const pair = ev.props.filter((q) => q.market === "handicap" && q.value === -p.value && !sameTeam(q.team, p.team));
        const fair = 1 / p.odds / (pair.length === 1 ? 1 / p.odds + 1 / pair[0].odds : 1.05);
        // Heim mit v: Heim − Gast + v > 0  ⇔  D > −v ; Gast mit v: Gast − Heim + v > 0  ⇔  D < v
        const dv = diffOver(isH ? -p.value : p.value);
        const pd = dv === undefined ? undefined : isH ? dv : 1 - dv;
        const txt = `${p.team} ${p.value > 0 ? "+" : ""}${de(p.value)}`;
        push(p, txt, fair, pd, isH ? over("D", -p.value) : under("D", p.value), hockey ? "Puck Line" : "Handicap", txt);
      }
      for (const mk of ["total", "team_total"]) {
        for (const p of by(mk)) {
          const pair = ev.props.filter((q) => q.market === mk && q.team === p.team && q.value === p.value);
          const fair = 1 / p.odds / (pair.length === 2 ? sumInv(pair) : 1.05);
          const isH = sameTeam(p.team, ev.home);
          const lam = !known ? undefined : mk === "total" ? lh! + la! : isH ? lh! : la!;
          const po = totOver(lam, p.value, mk === "total" ? SD.total : SD.team);
          const unit = hockey ? "Tore" : "Punkte";
          const pick = `${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
          const e = mk === "total" ? "T" : isH ? "H" : "A";
          push(p, `${mk === "total" ? "" : `${p.team} `}${pick} ${unit}`, fair, po === undefined ? undefined : p.kind === "over" ? po : 1 - po,
            p.kind === "over" ? over(e, p.value) : under(e, p.value), mk === "total" ? `${unit} gesamt` : `${unit} ${p.team}`, pick);
        }
      }
      // 1. Drittel (Ergebnis, Tore, Teamtore) – Chance aus dem Tor-Modell mit Drittel-Aufteilung
      if (hockey) {
        let sc1: Scenario[] | null | undefined;
        for (const p of ev.props) {
          if (p.period !== "p1") continue;
          if (sc1 === undefined) sc1 = fx?.rh && fx?.ra ? hockeyScenarios(fx.rh, fx.ra, fx.p1 ?? 0.31, true) : null;
          const same = ev.props.filter((q) => q.period === "p1" && q.market === p.market && (p.market === "result" || (q.team === p.team && q.value === p.value)));
          const fair = 1 / p.odds / (same.length >= 2 ? same.reduce((a, q) => a + 1 / q.odds, 0) : 1.07);
          const isH = sameTeam(p.team, ev.home), isX = p.team === "Unentschieden";
          let spec: Spec, label: string, pick: string;
          if (p.market === "result") {
            spec = isX ? equals("P1D", 0) : isH ? over("P1D", 0) : under("P1D", 0);
            label = isX ? "1. Drittel: Unentschieden" : `${p.team} gewinnt 1. Drittel`; pick = isX ? "X" : isH ? "1" : "2";
          } else {
            const e = p.market === "total" ? "P1T" : isH ? "P1H" : "P1A";
            pick = `${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
            spec = p.kind === "over" ? over(e, p.value) : under(e, p.value);
            label = `1. Drittel ${p.market === "total" ? "" : `${p.team} `}${pick} Tore`;
          }
          const m = sc1 ? specChance(spec, sc1) : undefined;
          const chance = m !== undefined ? 0.5 * fair + 0.5 * m : fair;
          const mk = `p1_${p.market}`;
          const key = `us:${ev.id}:${mk}:${p.team}:${p.kind}:${p.value}`;
          const name = `1. Drittel ${p.market === "result" ? "Ergebnis" : p.market === "total" ? "Tore" : "Teamtore"}`;
          out.push({ key, ev, label, sub: name, odds: p.odds, chance, model: m, market: mk, leg: { ...base, id: key, label, spec: fx ? spec : undefined, market: name, pick } });
        }
      }
      for (const p of by("scorer")) {
        if (!p.player) continue;
        const teamIds = fx ? [fx.hi, fx.ai] : [];
        const pl = fixtures?.players.find((x) => (!teamIds.length || teamIds.includes(x.t)) && sameName(x.n, p.player!));
        // Eishockey: Tore/Spiel zum Ligaschnitt gezogen × Gegentor-Faktor des Gegners (Saison-Test)
        const isHomePl = fx ? pl?.t === fx.hi : false;
        const lam = pl && pl.gp >= 3 ? (hockey && pl.sr !== undefined ? pl.sr * ((isHomePl ? fx?.hf : fx?.af) ?? 1) : pl.g / pl.gp) : undefined;
        const fair = 1 / p.odds / 1.2; // Torschützen-/TD-Märkte haben viel Marge
        const spec = pl ? playerLineSpec(hockey ? "nhl" : "nfl", pl.id, hockey ? "goals" : "td", "OVER", 0.5) : undefined;
        push(p, `${p.player} ${hockey ? "trifft" : "Touchdown"}`, fair, lam !== undefined ? 1 - Math.exp(-lam) : undefined, spec,
          hockey ? "Torschütze" : "Touchdown", "Ja", pl ? `${pl.g} ${hockey ? "Tore" : "TDs"} in ${pl.gp} Sp.` : hockey ? "Torschütze" : "Touchdown");
      }
    }
    // Betano schickt manche Linien doppelt – gleiche Schlüssel würden beim Umschalten alte Zeilen stehen lassen
    const seen = new Set<string>();
    return out.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true))).sort((a, b) => b.chance - a.chance);
}

export default function BetanoUs({ minOdds = 1, sport, events, fixtures, has, add, onCands }: {
  onCands?: (c: KombiCand[]) => void; minOdds?: number; sport: "hockey" | "nfl"; events: FootEvent[]; fixtures: Fixtures | null; has: (id: string) => boolean; add: (leg: SlipLeg) => void;
}) {
  const hockey = sport === "hockey";
  const MARKETS = [
    { id: "scorer", label: hockey ? "Torschütze" : "Touchdown" },
    { id: "winner", label: hockey ? "Sieger inkl. OT" : "Sieger" },
    { id: "1x2", label: "1X2 (60 Min.)" },
    { id: "handicap", label: hockey ? "Puck Line" : "Handicap" },
    { id: "total", label: hockey ? "Tore gesamt" : "Punkte gesamt" },
    { id: "team_total", label: hockey ? "Teamtore" : "Teampunkte" },
    ...(hockey ? [{ id: "p1_result", label: "1. Drittel Ergebnis" }, { id: "p1_total", label: "1. Drittel Tore" }, { id: "p1_team_total", label: "1. Drittel Teamtore" }] : []),
  ];
  const [market, setMarket] = useState("scorer");
  const [open, toggleOpen] = useOpen(`res-us-${sport}`);
  const [league, setLeague] = useState("alle");
  const [game, setGame] = useState("alle");

  const rows = useMemo(() => usRows(events, fixtures, hockey), [events, fixtures, hockey]);
  const [tip, setTip] = useState<{ key: string; model: TipModel } | null>(null);
  const canTip = (r: Row) => canAnalyseSportLeg(r.leg as SlipLeg);
  const openTip = async (r: Row) => { const m = await buildSportTipModel({ ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg); if (m) setTip({ key: r.key, model: m }); };
  // Für den Kombi-Vorschlag: alle bewerteten Tipps nach oben melden
  useEffect(() => {
    onCands?.(rows.filter((r) => r.leg).map((r) => ({ key: r.key, eventId: r.leg.eventId, sport: r.leg!.sport, label: r.label, match: r.leg.matchLabel ?? "", odds: r.odds, chance: r.chance, leg: { ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg })));
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!events.length) return null;
  const leaguesIn = [...new Set(events.map((e) => e.league ?? ""))];
  const filt = (r: Row) => r.odds >= minOdds && (league === "alle" || r.ev.league === league) && (game === "alle" || r.ev.id === game);
  const shown = rows.filter((r) => r.market === market && filt(r));
  const evs = events.filter((e) => league === "alle" || e.league === league).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const chip = (on: boolean, gold = false) => ({
    flex: "0 0 auto", whiteSpace: "nowrap" as const, minHeight: 36, padding: "0 13px", borderRadius: 999, cursor: "pointer", fontWeight: 700,
    border: `1px solid ${on ? (gold ? C.gold : "#ff5a00") : C.border}`, background: on ? (gold ? "rgba(232,179,57,.15)" : "#ff5a00") : "transparent", color: on ? (gold ? C.gold : "#fff") : C.text,
  });
  const when = (s: string) => new Date(s).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
      <FoldHead open={open} onToggle={toggleOpen} title={hockey ? "🏒 Eishockey" : "🏈 NFL"} extra={`${events.length} ${events.length === 1 ? "Spiel" : "Spiele"}`} />
      {open && <>
      {leaguesIn.length > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
          <button type="button" style={chip(league === "alle", true)} onClick={() => { setLeague("alle"); setGame("alle"); }}>Alle</button>
          {leaguesIn.map((l) => <button key={l} type="button" style={chip(league === l, true)} onClick={() => { setLeague(l); setGame("alle"); }}>{l.toUpperCase()}</button>)}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
        {MARKETS.map((m) => {
          const n = rows.filter((r) => r.market === m.id && filt(r)).length;
          return n ? <button key={m.id} type="button" style={chip(market === m.id)} onClick={() => setMarket(m.id)}>{m.label} ({n})</button> : null;
        })}
      </div>
      {evs.length > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
          <button type="button" style={chip(game === "alle", true)} onClick={() => setGame("alle")}>Alle Spiele</button>
          {evs.map((e) => <button key={e.id} type="button" style={chip(game === e.id, true)} onClick={() => setGame(e.id)}>{e.away} @ {e.home}</button>)}
        </div>
      )}
      {tip && (() => { const tr = rows.find((x) => x.key === tip.key); return (
        <TipAnalysis model={tip.model} onClose={() => setTip(null)} onAdd={tr ? () => add({ ...tr.leg, rate: Math.round(tr.chance * 100), odds: tr.odds } as SlipLeg) : undefined} added={has(tip.key)} />
      ); })()}
      {shown.slice(0, 60).map((r, i) => {
        const on = has(r.key);
        const value = r.chance * r.odds - 1;
        return (
          <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <div style={{ width: 50, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div role={canTip(r) ? "button" : undefined} onClick={canTip(r) ? () => void openTip(r) : undefined} style={{ fontWeight: 800, fontSize: 17, color: colorOf(r.chance), cursor: canTip(r) ? "pointer" : undefined }}>
                {r.label}{canTip(r) && <span style={{ fontSize: 13, color: C.muted, fontWeight: 600 }}> · Analyse ›</span>}
              </div>
              <div style={{ color: C.muted, fontSize: 13 }}>{r.ev.away} @ {r.ev.home} · {when(r.ev.start)}</div>
              <div style={{ color: C.muted, fontSize: 13 }}>
                Betano {r.odds.toFixed(2).replace(".", ",")} · {r.sub}{r.model === undefined ? " · nur Betano-Quote" : ""} · <span style={{ color: value >= 0 ? C.green : C.red }}>{value >= 0 ? `Wert +${Math.round(value * 100)} %` : "Quote zu niedrig"}</span>
              </div>
            </div>
            <button type="button" onClick={() => !on && add({ ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds } as SlipLeg)} aria-label={on ? "Im Schein" : "Zur Kombi hinzufügen"}
              style={{ width: 40, height: 40, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: on ? "default" : "pointer" }}>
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
