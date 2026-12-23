"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Layers3, Ticket, Plus, Check } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { SlipScopeProvider, useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import SportKombi from "@/components/sport/SportKombi";
import SportSlips from "@/components/sport/SportSlips";
import { normalCdf } from "@/lib/nba/picks";
import { atLeast, over, under } from "@/lib/sport/settle";

/**
 * BB EU – Euroleague und Eurocup. Daten aus /api/bbeu (kostenloser Abruf alle 4 h).
 * Prognose je Spieler aus den letzten Spielen (50 % letzte 5, 30 % letzte 10, 20 % Saison);
 * Chance = halb Trefferquote der letzten 15 Spiele, halb Prognose ± Streuung.
 */

export type Log = [string, string, "H" | "A", number, number, number, number, number]; // datum, gegner, H/A, min, pts, reb, ast, 3pm
export type Player = { n: string; t: string; log: Log[]; proj: { pts: number; reb: number; ast: number; tpm: number; min: number; minSeason: number; sdPts: number; sdReb: number; sdAst: number; games: number } };
export type Game = { id: string; gc: number; date: string; round?: number; home: string; away: string; projHome: number; projAway: number; players: { home: string[]; away: string[] } };
export type Comp = { name: string; season: string; teams: Record<string, { name: string; crest?: string }>; upcoming: Game[]; recent: { id: string; date: string; home: string; away: string; hs: number; as: number }[]; players: Record<string, Player>; teamLog: Record<string, [string, string, number, number][]> };
export type Data = { at: number; comps: Record<string, Comp> };

type View = "games" | "combined" | "slips";
const NAV = [
  { id: "games" as const, label: "Spiele", icon: CalendarDays },
  { id: "combined" as const, label: "Kombis", icon: Layers3 },
  { id: "slips" as const, label: "Scheine", icon: Ticket },
];
const TITLES = {
  games: { title: "Spiele", text: "Euroleague und Eurocup – Prognosen und Spieler-Tipps." },
  combined: { title: "Kombi", text: "Deine BB-EU-Kombi." },
  slips: { title: "Scheine", text: "Deine gespeicherten BB-EU-Scheine." },
};
const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a", bg: "#110607", soft: "#1f1112" };

export type Market = "pts" | "reb" | "ast" | "tpm";
const MARKETS: { id: Market; label: string; col: number }[] = [
  { id: "pts", label: "Punkte", col: 4 }, { id: "reb", label: "Rebounds", col: 5 }, { id: "ast", label: "Assists", col: 6 }, { id: "tpm", label: "Dreier", col: 7 },
];
const de = (n: number, d = 1) => n.toLocaleString("de-DE", { maximumFractionDigits: d });
const pct = (x: number) => Math.round(x * 100);
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);
const when = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function poissonAtLeast(lambda: number, k: number) {
  if (k <= 0) return 1;
  let term = Math.exp(-lambda), sum = term;
  for (let i = 1; i < k; i++) { term *= lambda / i; sum += term; }
  return Math.max(0, Math.min(1, 1 - sum));
}

/** Chance für „mindestens line“ (OVER) bzw. „höchstens line“ (UNDER) */
export function rate(p: Player, m: Market, line: number, dir: "OVER" | "UNDER") {
  const col = MARKETS.find((x) => x.id === m)!.col;
  const hist = p.log.map((r) => r[col] as number);
  const mean = p.proj[m];
  const sd = m === "pts" ? p.proj.sdPts : m === "reb" ? p.proj.sdReb : m === "ast" ? p.proj.sdAst : 1;
  const model = m === "tpm"
    ? (dir === "OVER" ? poissonAtLeast(mean, Math.ceil(line)) : 1 - poissonAtLeast(mean, Math.floor(line) + 1))
    : dir === "OVER" ? 1 - normalCdf((Math.ceil(line) - 0.5 - mean) / sd) : normalCdf((Math.floor(line) + 0.5 - mean) / sd);
  const hits = hist.filter((v) => (dir === "OVER" ? v >= line : v <= line)).length;
  const hit = hist.length >= 5 ? hits / hist.length : undefined;
  return { chance: hit === undefined ? model : 0.5 * hit + 0.5 * model, model, hits, games: hist.length, hist, mean };
}

/** Beste Tipps: je Spieler die höchste „X+“-Linie, die zuletzt oft getroffen wurde */
function bestTips(comp: Comp, g: Game) {
  const out: { pid: string; m: Market; line: number; r: ReturnType<typeof rate> }[] = [];
  for (const pid of [...g.players.home, ...g.players.away]) {
    const p = comp.players[pid];
    if (!p || p.proj.games < 5 || p.proj.min < 15) continue;
    for (const m of ["pts", "reb", "ast"] as Market[]) {
      const min = m === "pts" ? 6 : 3;
      for (let line = Math.floor(p.proj[m] * 1.1); line >= min; line--) {
        const r = rate(p, m, line, "OVER");
        if (r.chance >= 0.78) { out.push({ pid, m, line, r }); break; }
      }
    }
  }
  return out.sort((a, b) => b.r.chance - a.r.chance || b.line - a.line).slice(0, 10);
}

/* ---------- Betano-Linien (aus dem letzten Laden im Analyse-Tab, kostenlos gelesen) ---------- */
export type BProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number };
export type BEvent = { league?: string; id: string; home: string; away: string; start: string; props: BProp[] };
const normN = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`-]/g, " ").replace(/\s+/g, " ").trim();
const tokens = (s: string) => normN(s).split(" ").filter((w) => w.length >= 3 && !["the", "bc", "kk", "bk"].includes(w) && !["basket", "basketball", "club", "athens", "belgrade", "istanbul", "madrid", "barcelona", "milan", "munich", "kaunas", "paris", "monaco", "dubai", "berlin", "valencia", "vitoria", "gasteiz", "tel", "aviv", "piraeus"].includes(w));
const rawTokens = (s: string) => normN(s).split(" ").filter((w) => w.length >= 3);
// Städtenamen werden übersprungen – außer der Name besteht nur daraus („Milan“, „Paris“)
const teamTokens = (s: string) => { const t = tokens(s); return t.length ? t : rawTokens(s); };
const sameTeam = (a: string, b: string) => { const x = teamTokens(a), y = teamTokens(b); return normN(a) === normN(b) || x.some((w) => y.some((v) => v === w || (w.length >= 5 && v.length >= 5 && (v.startsWith(w.slice(0, 5)) || w.startsWith(v.slice(0, 5)))))); };
/** Spiel finden: beide Teams passen – oder gleiche Anstoßzeit (±20 Min.) und ein Team passt (Namen wie „Skyliners“/„Frankfurt“ weichen ab) */
export function betanoEvent(events: BEvent[], home: string, away: string, date?: string) {
  const eu = events.filter((e) => e.league === "el" || e.league === "ec");
  const sameTime = (e: BEvent) => !!date && Math.abs(Date.parse(e.start) - Date.parse(date)) < 20 * 60e3;
  return eu.find((e) => sameTeam(e.home, home) && sameTeam(e.away, away)) ?? eu.find((e) => sameTime(e) && (sameTeam(e.home, home) || sameTeam(e.away, away)));
}
const cleanN = (s: string) => normN(s).replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();
export function samePlayer(a: string, b: string) {
  const x = cleanN(a), y = cleanN(b);
  if (x === y) return true;
  const xa = x.split(" "), ya = y.split(" ");
  return xa[xa.length - 1] === ya[ya.length - 1] && xa[0]?.[0] === ya[0]?.[0];
}
export function betanoPlayer(ev: BEvent | undefined, name: string) {
  if (!ev) return [];
  return ev.props.filter((p) => p.type !== "game" && p.market === "points" && p.player && samePlayer(p.player, name));
}
export function mainOU(props: BProp[]) {
  const by = new Map<number, { over?: number; under?: number }>();
  for (const p of props) { if (p.kind !== "over" && p.kind !== "under") continue; const x = by.get(p.value) ?? {}; x[p.kind] = p.odds; by.set(p.value, x); }
  let best: { line: number; over: number; under: number } | undefined;
  for (const [line, x] of by) if (x.over && x.under && (!best || Math.abs(x.over - x.under) < Math.abs(best.over - best.under))) best = { line, over: x.over, under: x.under };
  return best;
}

export default function BbEuDashboard() {
  return <SlipScopeProvider scope="bbeu"><BbEu /></SlipScopeProvider>;
}

function Crest({ comp, code, size = 22 }: { comp: Comp; code: string; size?: number }) {
  const src = comp.teams[code]?.crest;
  return src ? <img src={src} alt="" width={size} height={size} style={{ objectFit: "contain" }} /> : <span style={{ width: size, height: size, display: "inline-grid", placeItems: "center", fontSize: 9, color: C.muted }}>{code}</span>;
}

function BbEu() {
  const [view, setView] = useState<View>("games");
  const [data, setData] = useState<Data | null | "error">(null);
  const [compId, setCompId] = useState("E");
  const [gameId, setGameId] = useState<string | null>(null);
  const [market, setMarket] = useState<Market>("pts");
  const slip = useSportSlip("bbeu");
  const [betano, setBetano] = useState<BEvent[]>([]);
  useEffect(() => {
    fetch("/api/betano-props", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((r) => {
      if (r?.data?.events && Date.now() - r.data.at < 30 * 3600e3) setBetano(r.data.events);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/bbeu").then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => setData("error"));
  }, []);

  const comp = data && data !== "error" ? data.comps[compId] : undefined;
  const games = comp?.upcoming ?? [];
  const game = games.find((g) => g.id === gameId) ?? games[0];
  const teams = useMemo(() => comp ? Object.entries(comp.teams).map(([code, t]) => ({ name: t.name, abbr: code, logo: t.crest, sport: "BB EU" })) : [], [comp]);

  const inSlip = (id: string) => slip.legs.some((l) => l.id === id);
  const addLeg = (g: Game, pid: string, m: Market, line: number, dir: "OVER" | "UNDER", r: ReturnType<typeof rate>, odds?: number) => {
    if (!comp) return;
    const p = comp.players[pid];
    const num = pid.replace(/^P/i, "");
    const label = MARKETS.find((x) => x.id === m)!.label;
    const id = `bbeu:${g.id}:${pid}:${m}:${dir}:${line}`;
    const pickText = dir === "OVER" ? (Number.isInteger(line) ? `${de(line)}+` : `Über ${de(line)}`) : `Unter ${de(line)}`;
    const leg: SlipLeg = {
      id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${comp.teams[g.away]?.name ?? g.away} @ ${comp.teams[g.home]?.name ?? g.home}`,
      label: `${p.n} ${pickText} ${label}`,
      rate: pct(r.chance), values: r.hist, line, dir, market: label, pick: pickText,
      playerId: pid, projection: r.mean, odds,
      spec: dir === "OVER" ? atLeast(`P:${num}:${m}`, line) : { all: [{ e: `P:${num}:${m}`, op: "<=", v: line }] },
    };
    slip.add(leg);
  };
  const addTeam = (g: Game, kind: "winner" | "total", side?: "home" | "away", line?: number, dir?: "OVER" | "UNDER") => {
    if (!comp) return;
    const name = (c: string) => comp.teams[c]?.name ?? c;
    const diff = g.projHome - g.projAway;
    const pHome = 1 - normalCdf(-diff / 11);
    if (kind === "winner" && side) {
      const id = `bbeu:${g.id}:winner:${side}`;
      slip.add({ id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`, label: `${name(g[side])} gewinnt`,
        rate: pct(side === "home" ? pHome : 1 - pHome), market: "Sieger", pick: name(g[side]), spec: side === "home" ? over("D", 0) : under("D", 0) });
    } else if (kind === "total" && line !== undefined && dir) {
      const mu = g.projHome + g.projAway;
      const p = dir === "OVER" ? 1 - normalCdf((line - mu) / 15) : normalCdf((line - mu) / 15);
      const id = `bbeu:${g.id}:total:${dir}:${line}`;
      slip.add({ id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`, label: `Gesamtpunkte ${dir === "OVER" ? "Über" : "Unter"} ${de(line)}`,
        rate: pct(p), market: "Gesamtpunkte", pick: `${dir === "OVER" ? "Über" : "Unter"} ${de(line)}`, line, dir, spec: dir === "OVER" ? over("T", line) : under("T", line) });
    }
  };

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 } as const;
  const chip = (on: boolean) => ({ flex: "0 0 auto", whiteSpace: "nowrap" as const, minHeight: 36, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, cursor: "pointer" });
  const AddBtn = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
    <button type="button" onClick={() => !on && onClick()} aria-label={on ? "In der Kombi" : "Zur Kombi"}
      style={{ width: 38, height: 38, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: on ? "default" : "pointer" }}>
      {on ? <Check size={17} /> : <Plus size={17} />}
    </button>
  );

  return (
    <SportShell sport="bbeu" sportName="BB EU" nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={comp ? `${comp.name} · ${games.length} Spiele` : "Europa"}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {view === "combined" && <SportKombi onSaved={() => setView("slips")} teams={teams} introText="Deine BB-EU-Tipps – hinzufügen mit „+“." />}
        {view === "slips" && <SportSlips onRestored={() => setView("combined")} teams={teams} />}

        {view === "games" && <>
          <section style={{ padding: "6px 2px" }}>
            <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>BASKETBALL EUROPA</div>
            <h1 style={{ margin: "4px 0", fontSize: 40, lineHeight: 1, color: C.gold }}>BB EU</h1>
            <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 10 }}>
              {[["E", "Euroleague"], ["U", "Eurocup"]].map(([id, label]) => (
                <button key={id} type="button" onClick={() => { setCompId(id); setGameId(null); }} style={chip(compId === id)}>{label}</button>
              ))}
              <span style={{ ...chip(false), display: "inline-flex", alignItems: "center", opacity: 0.45, cursor: "default" }}>BBL (bald)</span>
            </div>
          </section>

          {data === null && <section style={card}>Lade Daten …</section>}
          {data === "error" && <section style={card}><strong style={{ color: C.orange }}>Noch keine Daten.</strong><p style={{ margin: "6px 0 0", color: C.muted }}>Der erste Abruf läuft gleich – in ein paar Minuten nochmal öffnen.</p></section>}
          {comp && games.length === 0 && <section style={card}>Keine {comp.name}-Spiele in den nächsten 8 Tagen.</section>}

          {comp && games.length > 0 && (
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
              <h2 style={{ margin: "0 0 6px", fontSize: 22 }}>Nächste Spiele</h2>
              {games.map((g) => {
                const on = game?.id === g.id;
                return (
                  <button key={g.id} type="button" onClick={() => setGameId(g.id)}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px", borderRadius: 12, border: `1px solid ${on ? C.gold : "transparent"}`, background: on ? "rgba(232,179,57,.08)" : "transparent", color: C.text, textAlign: "left", cursor: "pointer" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800 }}>
                        <Crest comp={comp} code={g.away} /> {comp.teams[g.away]?.name ?? g.away}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, marginTop: 4 }}>
                        <Crest comp={comp} code={g.home} /> {comp.teams[g.home]?.name ?? g.home}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", fontSize: 13, color: C.muted }}>
                      <div>{when(g.date)}</div>
                      <div style={{ color: C.gold, fontWeight: 800, fontSize: 15 }}>{de(g.projAway, 0)} : {de(g.projHome, 0)}</div>
                    </div>
                  </button>
                );
              })}
            </section>
          )}

          {comp && game && (() => {
            const bev = betanoEvent(betano, comp.teams[game.home]?.name ?? game.home, comp.teams[game.away]?.name ?? game.away, game.date);
            const tips = bestTips(comp, game).map((t) => {
              if (t.m !== "pts" || !bev) return { ...t, odds: undefined as number | undefined };
              // Betano-Leiter: höchste angebotene Stufe mit guter Chance
              const ladder = betanoPlayer(bev, comp.players[t.pid].n).filter((p) => p.kind === "plus").sort((a, b) => b.value - a.value);
              for (const b of ladder) {
                const r = rate(comp.players[t.pid], "pts", b.value, "OVER");
                if (r.chance >= 0.75) return { ...t, line: b.value, r, odds: b.odds };
              }
              return { ...t, odds: undefined };
            }).sort((a, b) => b.r.chance - a.r.chance);
            const total = Math.round(game.projHome + game.projAway) + 0.5;
            const pHome = 1 - normalCdf(-(game.projHome - game.projAway) / 11);
            const side = (s: "home" | "away") => game[s];
            return <>
              <section style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>{comp.teams[game.away]?.name} @ {comp.teams[game.home]?.name}</h2>
                <div style={{ color: C.muted, fontSize: 13 }}>{when(game.date)}{game.round ? ` · Runde ${game.round}` : ""} · Prognose <b style={{ color: C.gold }}>{de(game.projAway)} : {de(game.projHome)}</b></div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                  {(["away", "home"] as const).map((s) => {
                    const p = s === "home" ? pHome : 1 - pHome;
                    const id = `bbeu:${game.id}:winner:${s}`;
                    return (
                      <div key={s} style={{ border: `1px solid ${C.border}`, borderRadius: 12, padding: 10, display: "flex", alignItems: "center", gap: 8 }}>
                        <Crest comp={comp} code={side(s)} size={26} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 800 }}>{side(s)} gewinnt</div>
                          <div style={{ color: colorOf(p), fontWeight: 800 }}>{pct(p)} %</div>
                        </div>
                        <AddBtn on={inSlip(id)} onClick={() => addTeam(game, "winner", s)} />
                      </div>
                    );
                  })}
                </div>
                {(["OVER", "UNDER"] as const).map((dir) => {
                  const mu = game.projHome + game.projAway;
                  const p = dir === "OVER" ? 1 - normalCdf((total - mu) / 15) : normalCdf((total - mu) / 15);
                  const id = `bbeu:${game.id}:total:${dir}:${total}`;
                  return (
                    <div key={dir} style={{ display: "flex", alignItems: "center", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                      <div style={{ flex: 1 }}>Gesamtpunkte {dir === "OVER" ? "Über" : "Unter"} {de(total)}</div>
                      <div style={{ color: colorOf(p), fontWeight: 800 }}>{pct(p)} %</div>
                      <AddBtn on={inSlip(id)} onClick={() => addTeam(game, "total", undefined, total, dir)} />
                    </div>
                  );
                })}
              </section>

              {tips.length > 0 && (
                <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
                  <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>Beste Tipps zum Spiel</h2>
                  {tips.map((t, i) => {
                    const p = comp.players[t.pid];
                    const id = `bbeu:${game.id}:${t.pid}:${t.m}:OVER:${t.line}`;
                    return (
                      <div key={id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                        <div style={{ width: 42, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(t.r.chance) }}>{pct(t.r.chance)}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 800, color: colorOf(t.r.chance) }}>{p.n} {t.line}+ {MARKETS.find((x) => x.id === t.m)!.label}</div>
                          <div style={{ color: C.muted, fontSize: 12 }}>{p.t} · {t.odds ? <><b style={{ color: "#ff8a3d" }}>Betano {t.odds.toFixed(2).replace(".", ",")}</b> · </> : null}{t.r.hits}/{t.r.games} zuletzt · Prognose {de(t.r.mean)} · ~{de(p.proj.min, 0)} Min.{t.odds ? <span style={{ color: t.r.chance * t.odds >= 1 ? C.green : C.red }}> · {t.r.chance * t.odds >= 1 ? `Wert +${Math.round((t.r.chance * t.odds - 1) * 100)} %` : "Quote zu niedrig"}</span> : null}</div>
                        </div>
                        <AddBtn on={inSlip(id)} onClick={() => addLeg(game, t.pid, t.m, t.line, "OVER", t.r, t.odds)} />
                      </div>
                    );
                  })}
                </section>
              )}

              <section style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: 20 }}>Spieler</h2>
                  <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
                    {MARKETS.map((m) => <button key={m.id} type="button" onClick={() => setMarket(m.id)} style={{ ...chip(market === m.id), minHeight: 32, padding: "0 10px", fontSize: 13 }}>{m.label}</button>)}
                  </div>
                </div>
                {(["away", "home"] as const).map((s) => (
                  <div key={s}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "8px 0 2px", fontWeight: 800, color: C.gold }}><Crest comp={comp} code={side(s)} /> {comp.teams[side(s)]?.name}</div>
                    {game.players[s].map((pid) => comp.players[pid] && (
                      <PlayerRow key={`${pid}-${market}`} p={comp.players[pid]} market={market}
                        betano={market === "pts" ? mainOU(betanoPlayer(bev, comp.players[pid].n)) : undefined}
                        inSlip={(line, dir) => inSlip(`bbeu:${game.id}:${pid}:${market}:${dir}:${line}`)}
                        onAdd={(line, dir, r, odds) => addLeg(game, pid, market, line, dir, r, odds)} />
                    ))}
                  </div>
                ))}
              </section>
            </>;
          })()}

          {data && data !== "error" && <p style={{ color: C.muted, fontSize: 12, margin: 0 }}>Daten: offizielle Euroleague-Statistiken · Stand {new Date(data.at).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · Keine Garantie · 18+</p>}
        </>}
      </div>
    </SportShell>
  );
}

/** Eine Spielerzeile: Prognose, letzte Spiele, Linie eintragen → Chance, in die Kombi */
function PlayerRow({ p, market, betano, inSlip, onAdd }: { p: Player; market: Market; betano?: { line: number; over: number; under: number }; inSlip: (line: number, dir: "OVER" | "UNDER") => boolean; onAdd: (line: number, dir: "OVER" | "UNDER", r: ReturnType<typeof rate>, odds?: number) => void }) {
  const mean = p.proj[market];
  const [raw, setRaw] = useState(String(betano ? betano.line : Math.max(0.5, Math.round(mean) - 0.5)).replace(".", ","));
  const line = Number(raw.replace(",", "."));
  const valid = Number.isFinite(line) && line >= 0;
  const dir: "OVER" | "UNDER" = valid && mean >= line ? "OVER" : "UNDER";
  const r = valid ? rate(p, market, line, dir) : undefined;
  const col = MARKETS.find((x) => x.id === market)!.col;
  const on = valid && inSlip(line, dir);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800 }}>{p.n}</div>
        <div style={{ color: C.muted, fontSize: 12 }}>~{de(p.proj.min, 0)} Min. · Prognose <b style={{ color: C.gold }}>{de(mean)}</b>{r ? <> · L{r.games}: <b style={{ color: colorOf(r.hits / Math.max(1, r.games)) }}>{r.hits}/{r.games}</b></> : null}</div>
        {betano && <div style={{ fontSize: 12, color: "#ff8a3d" }}>Betano {String(betano.line).replace(".", ",")} · Ü {betano.over.toFixed(2).replace(".", ",")} / U {betano.under.toFixed(2).replace(".", ",")}{r && line === betano.line ? <span style={{ color: r.chance * (dir === "OVER" ? betano.over : betano.under) >= 1 ? C.green : C.red }}> · {r.chance * (dir === "OVER" ? betano.over : betano.under) >= 1 ? `Wert +${Math.round((r.chance * (dir === "OVER" ? betano.over : betano.under) - 1) * 100)} %` : "Quote zu niedrig"}</span> : null}</div>}
        <div style={{ color: C.muted, fontSize: 11 }}>Letzte: {p.log.slice(0, 6).map((x) => `${x[col]} (${Math.round(x[3])}′)`).join(" · ")}</div>
      </div>
      <input inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} aria-label="Linie"
        style={{ width: 58, minHeight: 38, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, color: C.text, textAlign: "center", fontWeight: 800, fontSize: 15 }} />
      <div style={{ width: 52, textAlign: "center" }}>
        {r && <>
          <div style={{ fontSize: 11, color: dir === "OVER" ? C.gold : "#6db3ff", fontWeight: 800 }}>{dir === "OVER" ? "Ü" : "U"}</div>
          <div style={{ fontWeight: 800, color: colorOf(r.chance) }}>{pct(r.chance)} %</div>
        </>}
      </div>
      <button type="button" disabled={!r} onClick={() => r && !on && onAdd(line, dir, r, betano && line === betano.line ? (dir === "OVER" ? betano.over : betano.under) : undefined)} aria-label="Zur Kombi"
        style={{ width: 36, height: 36, borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: "pointer" }}>
        {on ? <Check size={16} /> : <Plus size={16} />}
      </button>
    </div>
  );
}
