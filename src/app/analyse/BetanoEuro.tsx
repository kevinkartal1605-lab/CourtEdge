"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { KombiCand } from "./KombiSuggest";
import { useOpen, FoldHead } from "./Fold";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { atLeast, equals, over, under, type Spec } from "@/lib/sport/settle";
import { normalCdf } from "@/lib/nba/picks";
import { rate, BB_SD, betanoEvent, samePlayer, type BEvent, type Data, type Comp, type Game } from "@/app/bb-eu/BbEuDashboard";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";
import { buildBbTipModel, type TipModel } from "@/components/courtvision/tipModel";
import { buildSportTipModel, canAnalyseSportLeg } from "@/components/sport/sportTip";

/**
 * Euroleague/Eurocup-Linien von Betano in der Analyse. Bewertet mit den kostenlosen BB-EU-Daten:
 * Spieler-Punkte (Chance = halb Trefferquote letzte 15, halb Prognose), Spiel-Märkte aus der Punkte-Prognose.
 */

const C = { border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a" };
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);
const de = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export type Row = { key: string; ev: BEvent; label: string; sub: string; odds: number; chance: number; market: string; player?: string; leg?: SlipLeg;
  /** für die Tipp-Analyse (nur Spieler-Punkte) */
  tip?: { cid: string; gid: string; pid: string; line: number; dir: "OVER" | "UNDER"; plus: boolean; mean: number } };

const MARKETS = [
  { id: "points", label: "Punkte" },
  { id: "winner", label: "Sieg" },
  { id: "handicap", label: "Handicap" },
  { id: "total", label: "Gesamtpunkte" },
  { id: "team_total", label: "Teampunkte" },
];

/** Letzte 10 Werte eines Teams für Spiel-Märkte (für Schein-Anzeige): Differenz, Gesamt oder eigene Punkte */
function teamHist(comp: Comp, code: string, kind: string, idx?: number[]): number[] {
  return (comp.teamLog[code] ?? []).slice(0, 10).flatMap((r: any) => {
    let own = r[2], opp = r[3];
    if (idx) {
      if (!Array.isArray(r[5]) || !Array.isArray(r[6])) return [];
      own = idx.reduce((a: number, i: number) => a + r[5][i], 0); opp = idx.reduce((a: number, i: number) => a + r[6][i], 0);
    }
    return [kind === "total" ? own + opp : kind === "team_total" ? own : own - opp];
  });
}

/* ---------- Viertel / Halbzeit (wie NBA) ---------- */
export const BB_PERIODS: Record<string, { label: string; idx: number[]; key: string }> = {
  q1: { label: "1. Viertel", idx: [0], key: "Q1" }, q2: { label: "2. Viertel", idx: [1], key: "Q2" },
  q3: { label: "3. Viertel", idx: [2], key: "Q3" }, q4: { label: "4. Viertel", idx: [3], key: "Q4" },
  h1: { label: "1. Halbzeit", idx: [0, 1], key: "H1" }, h2: { label: "2. Halbzeit", idx: [2, 3], key: "S2" },
};
const PERIOD_KINDS: Record<string, string> = { winner: "Sieger", result: "1X2", handicap: "Handicap", total: "Gesamtpunkte", team_total: "Teampunkte" };
type QRow = { own: number; opp: number; full: number; allowed: number };
function segOf(comp: Comp, code: string, idx: number[]): QRow[] {
  return (comp.teamLog[code] ?? []).filter((r: any) => Array.isArray(r[5]) && r[5].length === 4 && Array.isArray(r[6])).slice(0, 15)
    .map((r: any) => ({ own: idx.reduce((a: number, i: number) => a + r[5][i], 0), opp: idx.reduce((a: number, i: number) => a + r[6][i], 0), full: r[2], allowed: r[3] }));
}
const sdCache = new Map<string, number>();
function segSd(comp: Comp, period: string): number {
  const k = `${comp.name}|${period}`;
  if (sdCache.has(k)) return sdCache.get(k)!;
  const res: number[] = [];
  for (const code of Object.keys(comp.teamLog)) {
    const v = segOf(comp, code, BB_PERIODS[period].idx).map((x) => x.own);
    if (v.length < 5) continue;
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    res.push(...v.map((x) => x - m));
  }
  const sd = res.length > 30 ? Math.sqrt(res.reduce((a, v) => a + v * v, 0) / (res.length - 1)) : period.startsWith("q") ? 5.5 : 8;
  sdCache.set(k, sd);
  return sd;
}
function periodRow(comp: Comp, g: Game, ev: BEvent, p: BEvent["props"][number], isHome: (t: string) => unknown, base: { sport: "BB EU"; eventId: string; date: string; matchLabel: string }): Row | null {
  const P = BB_PERIODS[p.period ?? ""];
  if (!P || !PERIOD_KINDS[p.market]) return null;
  const gh = segOf(comp, g.home, P.idx), ga = segOf(comp, g.away, P.idx);
  if (gh.length < 5 || ga.length < 5) return null;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  // Prognose des Abschnitts: Team-Prognose × Anteil (eigene Offensive, gegnerische Defense)
  const share = (own: QRow[], opp: QRow[]) => (mean(own.map((x) => x.own)) / Math.max(1, mean(own.map((x) => x.full))) + mean(opp.map((x) => x.opp)) / Math.max(1, mean(opp.map((x) => x.allowed)))) / 2;
  const muH = g.projHome * share(gh, ga), muA = g.projAway * share(ga, gh);
  const sd = segSd(comp, p.period!), sdPair = sd * Math.SQRT2;
  const draw = p.team === "Unentschieden";
  const h = !draw && (p.team === ev.home || (p.team !== ev.away && !!isHome(p.team)));
  const margin = h ? muH - muA : muA - muH;
  const tie = normalCdf((0.5 - margin) / sdPair) - normalCdf((-0.5 - margin) / sdPair);
  const win = 1 - normalCdf((0.5 - margin) / sdPair);
  const K = P.key;
  let chance: number, label: string, spec: Spec, proj = margin;
  if (p.market === "winner" || p.market === "result") {
    if (draw) { chance = tie; label = `${P.label}: Unentschieden`; spec = equals(`${K}D`, 0); }
    else { chance = win; label = `${p.team} gewinnt ${P.label}`; spec = h ? over(`${K}D`, 0) : under(`${K}D`, 0); }
  } else if (p.market === "handicap") {
    if (draw) return null;
    const need = -p.value;
    chance = 1 - normalCdf((Math.floor(need) + 0.5 - margin) / sdPair);
    label = `${p.team} ${p.value > 0 ? "+" : ""}${de(p.value)} ${P.label}`; spec = h ? over(`${K}D`, -p.value) : under(`${K}D`, p.value);
  } else {
    const mu = p.market === "total" ? muH + muA : h ? muH : muA;
    proj = mu;
    const s = p.market === "total" ? sdPair : sd;
    const po = 1 - normalCdf((Math.floor(p.value) + 0.5 - mu) / s);
    chance = p.kind === "over" ? po : 1 - po;
    const e = p.market === "total" ? `${K}T` : h ? `${K}H` : `${K}A`;
    label = `${P.label} ${p.market === "total" ? "Gesamt" : p.team} ${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
    spec = p.kind === "over" ? over(e, p.value) : under(e, p.value);
  }
  const market = `${p.period}_${p.market}`;
  const key = `bbeu:${g.id}:${market}:${p.team}:${p.kind}:${p.value}`;
  return { key, ev, label, sub: `Prognose ${P.label} ${de(muA)} : ${de(muH)}`, odds: p.odds, chance, market,
    leg: { ...base, id: key, label, rate: Math.round(chance * 100), market: `${P.label} ${PERIOD_KINDS[p.market]}`, pick: label, odds: p.odds, spec,
      projection: proj, values: teamHist(comp, h || draw ? g.home : g.away, p.market === "total" || p.market === "team_total" ? p.market : "diff", P.idx), unit: p.market === "total" || p.market === "team_total" ? "Punkte" : "Pkt. Differenz",
      line: p.market === "total" || p.market === "team_total" ? p.value : undefined, dir: p.kind === "under" ? "UNDER" as const : "OVER" as const } };
}

/** Bewertete Tipps aus Betano-Ereignissen – auch für den Schein-Screenshot genutzt */
export function euroRows(data: Data | null, events: BEvent[]): Row[] {
    const out: Row[] = [];
    if (!data) return out;
    for (const [cid, comp] of Object.entries(data.comps) as [string, Comp][]) {
      const lg = ({ E: "el", U: "ec", B: "bbl", N: "nbl", I: "lba", G: "gbl", C: "ncaa" } as Record<string, string>)[cid] ?? "el";
      for (const g of comp.upcoming as Game[]) {
        const name = (c: string) => comp.teams[c]?.name ?? c;
        const ev = betanoEvent(events.filter((e) => e.league === lg), name(g.home), name(g.away), g.date);
        // nur das Spiel am selben Tag (sonst landet z. B. das Rückspiel in einer Woche hier)
        if (!ev || Math.abs(Date.parse(ev.start) - Date.parse(g.date)) > 6 * 3600e3) continue;
        const match = `${name(g.away)} @ ${name(g.home)}`;
        const base = { sport: "BB EU" as const, eventId: g.id, date: g.date, matchLabel: match };
        // Spieler-Punkte (Leiter „X+“ und Über/Unter)
        for (const p of ev.props) {
          // Viertel/Halbzeit: eigene Rechnung aus den Viertel-Ergebnissen (nie als Linie fürs ganze Spiel)
          if (p.period) {
            const r = periodRow(comp, g, ev, p, (t: string) => t && (t === ev.home || name(g.home).toLowerCase().includes(t.toLowerCase().split(" ")[0])), base);
            if (r) out.push(r);
            continue;
          }
          if (p.market !== "points" || !p.player) continue;
          const pid = [...g.players.home, ...g.players.away].find((id) => comp.players[id] && samePlayer(p.player!, comp.players[id].n));
          if (!pid) continue;
          const pl = comp.players[pid];
          if (pl.proj.games < 3) continue;
          const dir = p.kind === "under" ? "UNDER" : "OVER";
          const r = rate(pl, "pts", p.value, dir);
          const pick = p.kind === "plus" ? `${p.value}+` : `${dir === "OVER" ? "Über" : "Unter"} ${de(p.value)}`;
          const key = `bbeu:${g.id}:${pid}:pts:${dir}:${p.value}`;
          const num = pid.replace(/^P/i, "");
          out.push({
            key, ev, label: `${pl.n} ${pick} Punkte`, sub: `${r.hits}/${r.games} zuletzt · Prognose ${de(r.mean)} · ~${Math.round(pl.proj.min)} Min.`,
            odds: p.odds, chance: r.chance, market: "points", player: pid,
            tip: { cid, gid: g.id, pid, line: p.value, dir, plus: p.kind === "plus", mean: r.mean },
            leg: { ...base, id: key, label: `${pl.n} ${pick} Punkte`, rate: Math.round(r.chance * 100), values: r.hist, line: p.value, dir, market: "Punkte", pick, playerId: pid, projection: r.mean, odds: p.odds, image: comp.teams[pl.t]?.crest,
              spec: dir === "OVER" ? atLeast(`P:${num}:pts`, p.kind === "plus" ? p.value : Math.ceil(p.value)) : { all: [{ e: `P:${num}:pts`, op: "<=", v: p.value }] } },
          });
        }
        // Spiel-Märkte aus der Punkte-Prognose
        const diff = g.projHome - g.projAway, tot = g.projHome + g.projAway;
        const isHome = (t: string) => t && (t === ev.home || name(g.home).toLowerCase().includes(t.toLowerCase().split(" ")[0]));
        for (const p of ev.props) {
          // Viertel/Halbzeit: eigene Rechnung aus den Viertel-Ergebnissen (nie als Linie fürs ganze Spiel)
          if (p.period) {
            const r = periodRow(comp, g, ev, p, (t: string) => t && (t === ev.home || name(g.home).toLowerCase().includes(t.toLowerCase().split(" ")[0])), base);
            if (r) out.push(r);
            continue;
          }
          if (p.type !== "game") continue;
          const h = p.team === ev.home || (p.team !== ev.away && isHome(p.team));
          let chance: number | undefined, label = "", spec, proj: number | undefined;
          if (p.market === "winner") {
            const ph = 1 - normalCdf(-diff / BB_SD.diff);
            chance = h ? ph : 1 - ph; label = `${p.team} gewinnt`; spec = h ? over("D", 0) : under("D", 0); proj = h ? diff : -diff;
          } else if (p.market === "handicap") {
            // Team mit Handicap v deckt, wenn (eigene − gegnerische Punkte) + v > 0
            const mu = h ? diff : -diff;
            chance = 1 - normalCdf((-p.value - mu) / BB_SD.diff); label = `${p.team} ${p.value > 0 ? "+" : ""}${de(p.value)}`; spec = h ? over("D", -p.value) : under("D", p.value); proj = mu;
          } else if (p.market === "total" || p.market === "team_total") {
            const mu = p.market === "total" ? tot : h ? g.projHome : g.projAway;
            proj = mu;
            const sd = p.market === "total" ? BB_SD.total : BB_SD.team;
            const po = 1 - normalCdf((p.value - mu) / sd);
            chance = p.kind === "over" ? po : 1 - po;
            const e = p.market === "total" ? "T" : h ? "H" : "A";
            label = `${p.market === "total" ? "Gesamt" : p.team} ${p.kind === "over" ? "Über" : "Unter"} ${de(p.value)}`;
            spec = p.kind === "over" ? over(e, p.value) : under(e, p.value);
          }
          if (chance === undefined) continue;
          const key = `bbeu:${g.id}:${p.market}:${p.team}:${p.kind}:${p.value}`;
          out.push({ key, ev, label, sub: `Prognose ${de(g.projAway)} : ${de(g.projHome)}`, odds: p.odds, chance, market: p.market,
            leg: { ...base, id: key, label, rate: Math.round(chance * 100), market: MARKETS.find((m) => m.id === p.market)?.label, pick: label, odds: p.odds, spec,
              projection: proj, values: teamHist(comp, h ? g.home : g.away, p.market), unit: p.market === "winner" || p.market === "handicap" ? "Pkt. Differenz" : "Punkte", line: p.market === "total" || p.market === "team_total" ? p.value : undefined, dir: p.kind === "under" ? "UNDER" as const : "OVER" as const } });
        }
      }
    }
    const seen = new Set<string>();
    return out.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
}

export default function BetanoEuro({ minOdds = 1, events, has, add, onCands }: { onCands?: (c: KombiCand[]) => void; minOdds?: number; events: BEvent[]; has: (id: string) => boolean; add: (leg: SlipLeg) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [open, toggleOpen] = useOpen("res-euro");
  const [market, setMarket] = useState("points");
  const [best, setBest] = useState(true);
  const [tipKey, setTipKey] = useState("");
  const [teamTip, setTeamTip] = useState<{ key: string; model: TipModel } | null>(null);
  const openTeamTip = async (r: Row) => { if (!r.leg) return; const m = await buildSportTipModel(r.leg); if (m) setTeamTip({ key: r.key, model: m }); };
  const [league, setLeague] = useState("alle");
  const [period, setPeriod] = useState("all");
  const [game, setGame] = useState("alle");
  useEffect(() => {
    if (!events.length) return;
    const ncaa = events.some((e) => e.league === "ncaa");
    fetch(ncaa ? "/api/bbeu?with=ncaa" : "/api/bbeu").then((r) => (r.ok ? r.json() : null)).then((d) => d?.comps && setData(d)).catch(() => {});
  }, [events.length, events.some((e) => e.league === "ncaa")]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => euroRows(data, events), [data, events]);
  // Für den Kombi-Vorschlag: alle bewerteten Tipps nach oben melden
  useEffect(() => {
    onCands?.(rows.filter((r) => r.leg).map((r) => ({ key: r.key, eventId: r.leg!.eventId, sport: r.leg!.sport, label: r.label, match: r.leg!.matchLabel ?? "", odds: r.odds, chance: r.chance, leg: r.leg! })));
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!events.length) return null;
  const filt = (r: Row) => r.odds >= minOdds && (league === "alle" || r.ev.league === league) && (game === "alle" || r.ev.id === game);
  let shown = rows.filter((r) => r.market === market && filt(r));
  if (best && market === "points") {
    // je Spieler die höchste Stufe mit mind. 75 % – sonst die sicherste
    const by = new Map<string, Row[]>();
    for (const r of shown) by.set(r.player!, [...(by.get(r.player!) ?? []), r]);
    shown = [...by.values()].map((rs) => rs.filter((r) => r.chance >= 0.75).sort((a, b) => b.odds - a.odds)[0] ?? rs.sort((a, b) => b.chance - a.chance)[0]);
  } else if (best) {
    shown = shown.filter((r) => r.chance * r.odds >= 1 || r.chance >= 0.6);
  }
  shown.sort((a, b) => b.chance - a.chance);
  const evs = events.filter((e) => league === "alle" || e.league === league).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const chip = (on: boolean, gold = false) => ({
    flex: "0 0 auto", whiteSpace: "nowrap" as const, minHeight: 36, padding: "0 13px", borderRadius: 999, cursor: "pointer", fontWeight: 700,
    border: `1px solid ${on ? (gold ? C.gold : "#ff5a00") : C.border}`, background: on ? (gold ? "rgba(232,179,57,.15)" : "#ff5a00") : "transparent", color: on ? (gold ? C.gold : "#fff") : C.text,
  });
  const when = (s: string) => new Date(s).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" });

  const tipRow = tipKey ? rows.find((r) => r.key === tipKey) : undefined;
  const tipComp = tipRow?.tip ? data?.comps[tipRow.tip.cid] : undefined;
  const tipGame = tipRow?.tip ? tipComp?.upcoming.find((g) => g.id === tipRow.tip!.gid) : undefined;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
      {tipRow?.tip && tipComp && tipGame && (
        <TipAnalysis model={buildBbTipModel({ comp: tipComp, game: tipGame, pid: tipRow.tip.pid, line: tipRow.tip.line, dir: tipRow.tip.dir, plus: tipRow.tip.plus, odds: tipRow.odds, chance: tipRow.chance, mean: tipRow.tip.mean })}
          onClose={() => setTipKey("")} onAdd={tipRow.leg ? () => add(tipRow.leg!) : undefined} added={has(tipRow.key)} />
      )}
      {teamTip && (() => { const tr = rows.find((r) => r.key === teamTip.key); return (
        <TipAnalysis model={teamTip.model} onClose={() => setTeamTip(null)} onAdd={tr?.leg ? () => add(tr.leg!) : undefined} added={has(teamTip.key)} />
      ); })()}
      <FoldHead open={open} onToggle={toggleOpen} title={`🏀 BB Int.`} extra={`${events.length} ${events.length === 1 ? "Spiel" : "Spiele"}`} />
      {open && <>
      {!data && <div style={{ color: C.muted }}>Lade BB-EU-Daten …</div>}
      <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
        {[["alle", "Alle"], ["el", "Euroleague"], ["ec", "Eurocup"], ["bbl", "BBL"], ["nbl", "NBL"], ["lba", "Lega A"], ["gbl", "GBL"], ["ncaa", "NCAA"]].filter(([id]) => id === "alle" || events.some((e) => e.league === id)).map(([id, l]) => (
          <button key={id} type="button" style={chip(league === id, true)} onClick={() => { setLeague(id); setGame("alle"); }}>{l}</button>
        ))}
      </div>
      {(() => {
        const periods = Object.keys(BB_PERIODS).filter((pk) => rows.some((r) => r.market.startsWith(`${pk}_`) && filt(r)));
        if (!periods.length) return null;
        return (
          <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
            {["all", ...periods].map((pk) => (
              <button key={pk} type="button" style={chip(period === pk, true)} onClick={() => {
                setPeriod(pk);
                const first = (pk === "all" ? MARKETS.map((m) => m.id) : Object.keys(PERIOD_KINDS).map((k) => `${pk}_${k}`)).find((m) => rows.some((r) => r.market === m && filt(r)));
                if (first) setMarket(first);
              }}>{pk === "all" ? "Ganzes Spiel" : BB_PERIODS[pk].label.replace("Viertel", "V.").replace("Halbzeit", "HZ")}</button>
            ))}
          </div>
        );
      })()}
      <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
        {(period === "all" ? MARKETS : Object.entries(PERIOD_KINDS).map(([k, l]) => ({ id: `${period}_${k}`, label: l }))).map((m) => {
          const n = rows.filter((r) => r.market === m.id && filt(r)).length;
          return n ? <button key={m.id} type="button" style={chip(market === m.id)} onClick={() => setMarket(m.id)}>{m.label} ({n})</button> : null;
        })}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={chip(best, true)} onClick={() => setBest(true)}>{market === "points" ? "Beste je Spieler" : "Nur gute"}</button>
        <button type="button" style={chip(!best, true)} onClick={() => setBest(false)}>Alle Linien</button>
      </div>
      {evs.length > 1 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
          <button type="button" style={chip(game === "alle", true)} onClick={() => setGame("alle")}>Alle Spiele</button>
          {evs.map((e) => <button key={e.id} type="button" style={chip(game === e.id, true)} onClick={() => setGame(e.id)}>{e.home} - {e.away}</button>)}
        </div>
      )}
      {shown.slice(0, 80).map((r, i) => {
        const on = has(r.key);
        const value = r.chance * r.odds - 1;
        return (
          <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <div style={{ width: 50, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div role={r.tip || (r.leg && canAnalyseSportLeg(r.leg)) ? "button" : undefined} onClick={r.tip ? () => setTipKey(r.key) : r.leg && canAnalyseSportLeg(r.leg) ? () => void openTeamTip(r) : undefined}
                style={{ fontWeight: 800, fontSize: 17, color: colorOf(r.chance), cursor: r.tip ? "pointer" : undefined }}>
                {r.label}{(r.tip || (r.leg && canAnalyseSportLeg(r.leg))) && <span style={{ fontSize: 12, color: C.muted, fontWeight: 700 }}> · Analyse ›</span>}
              </div>
              <div style={{ color: C.muted, fontSize: 13 }}>{r.ev.home} - {r.ev.away} · {when(r.ev.start)}</div>
              <div style={{ color: C.muted, fontSize: 13 }}>
                Betano {r.odds.toFixed(2).replace(".", ",")} · {r.sub} · <span style={{ color: value >= 0 ? C.green : C.red }}>{value >= 0 ? `Wert +${Math.round(value * 100)} %` : "Quote zu niedrig"}</span>
              </div>
            </div>
            <button type="button" onClick={() => r.leg && !on && add(r.leg)} aria-label={on ? "Im Schein" : "Zur Kombi hinzufügen"}
              style={{ width: 40, height: 40, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: on ? "default" : "pointer" }}>
              {on ? <Check size={18} /> : <Plus size={18} />}
            </button>
          </div>
        );
      })}
      {data && !shown.length && <div style={{ color: C.muted }}>Für diese Auswahl keine Linien.</div>}
      </>}
    </div>
  );
}
