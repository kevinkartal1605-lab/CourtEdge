"use client";

import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LayoutDashboard, Radio, Swords, Users, BarChart3, Layers3, Ticket, Plus, Check } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { SlipScopeProvider, useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import SportKombi from "@/components/sport/SportKombi";
import SportSlips from "@/components/sport/SportSlips";
import { normalCdf, pointsOverChance } from "@/lib/nba/picks";
import { atLeast, over, under } from "@/lib/sport/settle";
import { BbPlayers, BbTeams, type PMarket } from "./BbIntPeople";

/**
 * BB Int. – Euroleague, Eurocup, BBL und NBL. Daten aus /api/bbeu (kostenloser Abruf alle 2 h).
 * Prognose je Spieler aus den letzten Spielen (50 % letzte 5, 30 % letzte 10, 20 % Saison);
 * Chance = halb Trefferquote der letzten 15 Spiele, halb Prognose ± Streuung.
 */

export type Log = [string, string, "H" | "A", number, number, number, number, number, (number | null)?, (number | null)?, (number | null)?, (number | null)?, (number | null)?]; // datum, gegner, H/A, min, pts, reb, ast, 3pm, fgm, fga, 3pa, ftm, fta
export type SeasonLine = { g: number; min: number; pts: number; reb: number; ast: number; tpm: number; fgm?: number; fga?: number; tpa?: number; ftm?: number; fta?: number };
/** Mit/ohne starken Mitspieler: g/p/m = Spiele/Punkte/Minuten ohne ihn, wg/wp/wm = mit ihm */
export type WithoutSplit = { id: string; n: string; g: number; p: number; m?: number | null; wg: number; wp: number; wm: number };
export type Player = { n: string; t: string; log: Log[];
  /** Datum → fehlende starke Mitspieler (Nachnamen) */
  wo?: Record<string, string[]>; ws?: WithoutSplit[]; season?: { all: SeasonLine | null; H: SeasonLine | null; A: SeasonLine | null }; proj: { pts: number; reb: number; ast: number; tpm: number; min: number; minSeason: number; sdPts: number; sdReb: number; sdAst: number; games: number } };
export type Game = { id: string; gc: number; date: string; round?: number; home: string; away: string; projHome: number; projAway: number; players: { home: string[]; away: string[] } };
export type TableRow = { t: string; w: number; l: number; pf: number; pa: number; f: string };
export type Comp = { table?: TableRow[]; name: string; season: string; teams: Record<string, { name: string; crest?: string }>; upcoming: Game[]; recent: { id: string; date: string; home: string; away: string; hs: number; as: number }[]; players: Record<string, Player>; teamLog: Record<string, [string, string, number, number, ("H" | "A")?, number[]?, number[]?][]> };
export type Data = { at: number; comps: Record<string, Comp> };

type View = "overview" | "live" | "games" | "players" | "teams" | "combined" | "slips";
const NAV = [
  { id: "overview" as const, label: "Dashboard", icon: LayoutDashboard },
  { id: "live" as const, label: "Live", icon: Radio },
  { id: "games" as const, label: "Begegnungen", icon: Swords },
  { id: "players" as const, label: "Spieler", icon: Users },
  { id: "teams" as const, label: "Teams", icon: BarChart3 },
  { id: "combined" as const, label: "Kombis", icon: Layers3 },
  { id: "slips" as const, label: "Scheine", icon: Ticket },
];
const TITLES = {
  overview: { title: "Dashboard", text: "Euroleague, Eurocup, BBL und NBL auf einen Blick." },
  live: { title: "Live", text: "Laufende Spiele und heutige Ergebnisse." },
  games: { title: "Begegnungen", text: "Prognosen, Betano-Tipps und Spieler je Spiel." },
  players: { title: "Spieler", text: "Profile, Linien und Spielprotokoll." },
  teams: { title: "Teams", text: "Punkte-Verlauf, Ergebnisse und Kader." },
  combined: { title: "Kombi", text: "Deine BB-Int.-Kombi." },
  slips: { title: "Scheine", text: "Deine gespeicherten BB-Int.-Scheine." },
};
/** Ligen: Schlüssel im Datenabruf → Betano-Liga */
const COMPS: { id: string; label: string; betano: string }[] = [
  { id: "E", label: "Euroleague", betano: "el" },
  { id: "U", label: "Eurocup", betano: "ec" },
  { id: "B", label: "BBL", betano: "bbl" },
  { id: "N", label: "NBL (AUS)", betano: "nbl" },
  { id: "I", label: "Lega A (ITA)", betano: "lba" },
  { id: "G", label: "GBL (GRE)", betano: "gbl" },
  { id: "C", label: "NCAA (USA)", betano: "ncaa" },
];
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
/** Saison-Test (Jan. 2027): Streuung Teampunkte ~11,3 → Differenz ~14, Gesamt ~17 (vorher 11/15 – zu sicher) */
export const BB_SD = { diff: 13.5, total: 17, team: 11.3 };

export function rate(p: Player, m: Market, line: number, dir: "OVER" | "UNDER") {
  const col = MARKETS.find((x) => x.id === m)!.col;
  const hist = p.log.map((r) => r[col] as number);
  const mean = p.proj[m];
  const sd = m === "pts" ? p.proj.sdPts : m === "reb" ? p.proj.sdReb : m === "ast" ? p.proj.sdAst : 1;
  // Punkte: wie NBA mit schwachen Spielen (10 %) und 10 % mehr Streuung – im Saison-Test (13.627 Spiele)
  // passten die Chancen dann (ab 75 %: erwartet 80 %, echt 80 %; vorher 83 % / 75 %).
  const model = m === "tpm"
    ? (dir === "OVER" ? poissonAtLeast(mean, Math.ceil(line)) : 1 - poissonAtLeast(mean, Math.floor(line) + 1))
    : m === "pts"
      ? (dir === "OVER" ? pointsOverChance(Math.ceil(line) - 0.5, mean, sd) : 1 - pointsOverChance(Math.floor(line) + 0.5, mean, sd))
      : dir === "OVER" ? 1 - normalCdf((Math.ceil(line) - 0.5 - mean) / sd) : normalCdf((Math.floor(line) + 0.5 - mean) / sd);
  const hits = hist.filter((v) => (dir === "OVER" ? v >= line : v <= line)).length;
  // Trefferquote zählt nicht mehr mit (im Test machte sie die Chancen schlechter)
  return { chance: model, model, hits, games: hist.length, hist, mean };
}

/* ---------- Betano-Linien (aus dem letzten Laden im Analyse-Tab, kostenlos gelesen) ---------- */
export type BProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: string; value: number; odds: number;
  /** Viertel/Halbzeit (q1–q4, h1, h2) – für BB Int. nicht ausgewertet */
  period?: string };
export type BEvent = { league?: string; id: string; home: string; away: string; start: string; props: BProp[] };
const normN = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`-]/g, " ").replace(/\s+/g, " ").trim();
const tokens = (s: string) => normN(s).split(" ").filter((w) => w.length >= 3 && !["the", "bc", "kk", "bk"].includes(w) && !["basket", "basketball", "club", "athens", "belgrade", "istanbul", "madrid", "barcelona", "milan", "munich", "kaunas", "paris", "monaco", "dubai", "berlin", "valencia", "vitoria", "gasteiz", "tel", "aviv", "piraeus"].includes(w));
const rawTokens = (s: string) => normN(s).split(" ").filter((w) => w.length >= 3);
// Städtenamen werden übersprungen – außer der Name besteht nur daraus („Milan“, „Paris“)
const teamTokens = (s: string) => { const t = tokens(s); return t.length ? t : rawTokens(s); };
const sameTeam = (a: string, b: string) => { const x = teamTokens(a), y = teamTokens(b); return normN(a) === normN(b) || x.some((w) => y.some((v) => v === w || (w.length >= 5 && v.length >= 5 && (v.startsWith(w.slice(0, 5)) || w.startsWith(v.slice(0, 5)))))); };
/** Spiel finden: beide Teams passen – oder gleiche Anstoßzeit (±20 Min.) und ein Team passt (Namen wie „Skyliners“/„Frankfurt“ weichen ab) */
export function betanoEvent(events: BEvent[], home: string, away: string, date?: string) {
  const eu = events.filter((e) => ["el", "ec", "bbl", "nbl", "lba", "gbl", "ncaa"].includes(e.league ?? ""));
  const sameTime = (e: BEvent) => !!date && Math.abs(Date.parse(e.start) - Date.parse(date)) < 20 * 60e3;
  // NCAA: viele ähnliche Namen („Oregon Ducks“, „Oregon State Beavers“, „Western Oregon Wolves“) – nur exakt gleiche Namen zählen
  const same = (e: BEvent, x: string, y: string) => (e.league === "ncaa" ? normN(x) === normN(y) : sameTeam(x, y));
  return eu.find((e) => same(e, e.home, home) && same(e, e.away, away))
    ?? eu.find((e) => same(e, e.home, away) && same(e, e.away, home))
    ?? eu.find((e) => sameTime(e) && (same(e, e.home, home) || same(e, e.away, away)));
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
  return ev.props.filter((p) => !p.period && p.type !== "game" && p.market === "points" && p.player && samePlayer(p.player, name));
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
  const [view, setView] = useState<View>("overview");
  const [data, setData] = useState<Data | null | "error">(null);
  const [compId, setCompIdRaw] = useState("E");
  const [gameId, setGameId] = useState<string | null>(null);
  // Zurück-Taste: Liga, Reiter und gewähltes Spiel
  useBackNavigation("bbint-comp", compId, setCompIdRaw, "E");
  useBackNavigation("bbint-view", view, setView, "overview");
  useBackNavigation("bbint-game", gameId, setGameId, null);
  const [market, setMarket] = useState<Market>("pts");
  const slip = useSportSlip("bbeu");
  const [betano, setBetano] = useState<BEvent[]>([]);
  const [betanoBusy, setBetanoBusy] = useState(false);
  const [betanoMsg, setBetanoMsg] = useState("");
  const readBetano = () => fetch("/api/betano-props", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((r) => {
    if (r?.data?.events && Date.now() - r.data.at < 30 * 3600e3) setBetano(r.data.events);
    return r?.data;
  }).catch(() => null);
  useEffect(() => { readBetano(); }, []);
  useEffect(() => {
    try { const c = localStorage.getItem("courtedge-bbint-comp"); if (c && COMPS.some((x) => x.id === c)) { setCompIdRaw(c); window.history.replaceState({ ...window.history.state, "cv:bbint-comp": c }, ""); } } catch { /* egal */ }
    fetch("/api/bbeu").then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => setData("error"));
  }, []);
  // NCAA (groß) erst laden, wenn der Bereich gewählt ist
  const [ncaaLoaded, setNcaaLoaded] = useState(false);
  useEffect(() => {
    if (compId !== "C" || ncaaLoaded) return;
    setNcaaLoaded(true);
    fetch("/api/bbeu?with=ncaa").then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => {});
  }, [compId, ncaaLoaded]);
  const setCompId = (c: string) => { setCompIdRaw(c); setGameId(null); try { localStorage.setItem("courtedge-bbint-comp", c); } catch { /* egal */ } };

  const compInfo = COMPS.find((c) => c.id === compId) ?? COMPS[0];
  const comp = data && data !== "error" ? data.comps[compId] : undefined;
  // Spiele, die vor mehr als 3 Std. angefangen haben, sind vorbei (Daten werden nachts nicht erneuert)
  const games = (comp?.upcoming ?? []).filter((g) => Date.parse(g.date) > Date.now() - 3 * 3600e3);
  const game = games.find((g) => g.id === gameId) ?? games[0];
  const teams = useMemo(() => data && data !== "error"
    ? Object.values(data.comps).flatMap((c) => Object.entries(c.teams).map(([code, t]) => ({ name: t.name, abbr: code, logo: t.crest, sport: "BB EU" })))
    : [], [data]);
  const name = (c: string) => comp?.teams[c]?.name ?? c;

  /** Betano-Linien nur für dieses Spiel laden (ca. 1,2 Cent) */
  async function loadGame(g: Game) {
    setBetanoBusy(true); setBetanoMsg("Lädt bei Betano … ca. 1 Minute");
    const before = (await readBetano())?.at ?? 0;
    const res = await fetch("/api/betano-props", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ game: { league: compInfo.betano, home: name(g.home), away: name(g.away), date: g.date } }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setBetanoMsg(j?.error ?? "Laden ging nicht."); setBetanoBusy(false); return; }
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 6000));
      const d = await readBetano();
      if (d && d.at > before) {
        setBetanoMsg(d.error ? `Fehler bei Betano: ${d.error}` : d.gameLoaded && !d.gameLoaded.found ? "Betano hat dieses Spiel (noch) nicht im Angebot." : "");
        setBetanoBusy(false); return;
      }
    }
    setBetanoMsg("Dauert länger als sonst – schau gleich nochmal rein."); setBetanoBusy(false);
  }

  const inSlip = (id: string) => slip.legs.some((l) => l.id === id);
  const addLeg = (g: Game, pid: string, m: Market, line: number, dir: "OVER" | "UNDER", r: ReturnType<typeof rate>, odds?: number) => {
    if (!comp) return;
    const p = comp.players[pid];
    const num = pid.replace(/^P/i, "");
    const label = MARKETS.find((x) => x.id === m)!.label;
    const id = `bbeu:${g.id}:${pid}:${m}:${dir}:${line}`;
    const pickText = dir === "OVER" ? (Number.isInteger(line) ? `${de(line)}+` : `Über ${de(line)}`) : `Unter ${de(line)}`;
    slip.add({
      id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`,
      label: `${p.n} ${pickText} ${label}`,
      rate: pct(r.chance), values: r.hist, line, dir, market: label, pick: pickText,
      playerId: pid, projection: r.mean, odds, image: comp.teams[p.t]?.crest,
      spec: dir === "OVER" ? atLeast(`P:${num}:${m}`, line) : { all: [{ e: `P:${num}:${m}`, op: "<=", v: line }] },
    });
  };
  const addTeam = (g: Game, kind: "winner" | "total", side?: "home" | "away", line?: number, dir?: "OVER" | "UNDER") => {
    if (!comp) return;
    const diff = g.projHome - g.projAway;
    const pHome = 1 - normalCdf(-diff / BB_SD.diff);
    if (kind === "winner" && side) {
      const id = `bbeu:${g.id}:winner:${side}`;
      slip.add({ id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`, label: `${name(g[side])} gewinnt`,
        rate: pct(side === "home" ? pHome : 1 - pHome), market: "Sieger", pick: name(g[side]), spec: side === "home" ? over("D", 0) : under("D", 0) });
    } else if (kind === "total" && line !== undefined && dir) {
      const mu = g.projHome + g.projAway;
      const p = dir === "OVER" ? 1 - normalCdf((line - mu) / BB_SD.total) : normalCdf((line - mu) / BB_SD.total);
      const id = `bbeu:${g.id}:total:${dir}:${line}`;
      slip.add({ id, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`, label: `Gesamtpunkte ${dir === "OVER" ? "Über" : "Unter"} ${de(line)}`,
        rate: pct(p), market: "Gesamtpunkte", pick: `${dir === "OVER" ? "Über" : "Unter"} ${de(line)}`, line, dir, spec: dir === "OVER" ? over("T", line) : under("T", line) });
    }
  };

  const [playerFocus, setPlayerFocus] = useState<{ pid: string; k: number } | null>(null);
  const [teamFocus, setTeamFocus] = useState<{ code: string; k: number } | null>(null);
  const openPlayer = (pid: string) => { setPlayerFocus({ pid, k: Date.now() }); setView("players"); };
  const openTeam = (code: string) => { setTeamFocus({ code, k: Date.now() }); setView("teams"); };
  const link = { background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer", textAlign: "left" as const };
  const nextGame = (code: string) => games.find((g) => g.home === code || g.away === code);
  /** Aus dem Spielerprofil: Tipp fürs nächste Spiel des Spielers */
  const addPlayerPick = (pid: string, m: PMarket, line: number, dir: "OVER" | "UNDER") => {
    if (!comp || m === "dd") return;
    const p = comp.players[pid];
    const g = p && nextGame(p.t);
    if (!g) return;
    addLeg(g, pid, m, line, dir, rate(p, m, line, dir));
  };
  /** Aus dem Teamprofil: Team-Punkte im nächsten Spiel (Werte = gewählte letzte Spiele) */
  const addTeamPoints = (code: string, line: number, dir: "OVER" | "UNDER", values: number[]) => {
    const g = nextGame(code);
    if (!g) return;
    const side = g.home === code ? "H" : "A";
    const hits = values.filter((v) => (dir === "OVER" ? v >= line : v < line)).length;
    const pick = `${dir === "OVER" ? "Über" : "Unter"} ${de(line)}`;
    slip.add({ id: `bbeu:${g.id}:teampts:${code}:${dir}:${line}`, sport: "BB EU", eventId: g.id, date: g.date, matchLabel: `${name(g.away)} @ ${name(g.home)}`,
      label: `${name(code)} ${pick} Punkte`, rate: values.length ? pct(hits / values.length) : undefined, values, line, dir, market: "Team-Punkte", pick,
      spec: dir === "OVER" ? atLeast(side, line) : under(side, line) });
  };

  /** Beste Tipps NUR aus Betano-Linien (Punkte-Leiter): je Spieler die höchste Stufe mit mind. 75 % */
  const betanoTips = (g: Game) => {
    if (!comp) return { bev: undefined, tips: [] as { pid: string; line: number; r: ReturnType<typeof rate>; odds: number }[] };
    const bev = betanoEvent(betano.filter((e) => e.league === compInfo.betano), name(g.home), name(g.away), g.date);
    const tips: { pid: string; line: number; r: ReturnType<typeof rate>; odds: number }[] = [];
    if (bev) for (const pid of [...g.players.home, ...g.players.away]) {
      const p = comp.players[pid];
      if (!p || p.proj.games < 3) continue;
      const ladder = betanoPlayer(bev, p.n).filter((x) => x.kind === "plus").sort((a, b) => b.value - a.value);
      for (const b of ladder) {
        if (b.odds < 1.3) continue; // Mini-Quoten lohnen nicht
        const r = rate(p, "pts", b.value, "OVER");
        if (r.chance >= 0.75 && r.chance * b.odds >= 1) { tips.push({ pid, line: b.value, r, odds: b.odds }); break; }
      }
    }
    return { bev, tips: tips.sort((a, b) => b.r.chance - a.r.chance).slice(0, 10) };
  };

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 } as const;
  const chip = (on: boolean) => ({ flex: "0 0 auto", whiteSpace: "nowrap" as const, minHeight: 36, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, cursor: "pointer" });
  const AddBtn = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
    <button type="button" onClick={() => !on && onClick()} aria-label={on ? "In der Kombi" : "Zur Kombi"}
      style={{ width: 38, height: 38, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: on ? "default" : "pointer" }}>
      {on ? <Check size={17} /> : <Plus size={17} />}
    </button>
  );
  const TipRow = ({ g, t, i }: { g: Game; t: { pid: string; line: number; r: ReturnType<typeof rate>; odds: number }; i: number }) => {
    const p = comp!.players[t.pid];
    const id = `bbeu:${g.id}:${t.pid}:pts:OVER:${t.line}`;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
        <div style={{ width: 42, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(t.r.chance) }}>{pct(t.r.chance)}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: colorOf(t.r.chance) }}><button type="button" style={link} onClick={() => openPlayer(t.pid)}>{p.n}</button> {t.line}+ Punkte</div>
          <div style={{ color: C.muted, fontSize: 12 }}>{name(p.t)} · <b style={{ color: "#ff8a3d" }}>Betano {t.odds.toFixed(2).replace(".", ",")}</b> · {t.r.hits}/{t.r.games} zuletzt · Prognose {de(t.r.mean)} · ~{de(p.proj.min, 0)} Min. · <span style={{ color: C.green }}>Wert +{Math.round((t.r.chance * t.odds - 1) * 100)} %</span></div>
        </div>
        <AddBtn on={inSlip(id)} onClick={() => addLeg(g, t.pid, "pts", t.line, "OVER", t.r, t.odds)} />
      </div>
    );
  };
  const GameLine = ({ g, onClick, active, right }: { g: Game | { home: string; away: string; date: string }; onClick?: () => void; active?: boolean; right: ReactNode }) => (
    <button type="button" onClick={onClick} disabled={!onClick}
      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px", borderRadius: 12, border: `1px solid ${active ? C.gold : "transparent"}`, background: active ? "rgba(232,179,57,.08)" : "transparent", color: C.text, textAlign: "left", cursor: onClick ? "pointer" : "default", width: "100%" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800 }}><Crest comp={comp!} code={g.away} /> {name(g.away)}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, marginTop: 4 }}><Crest comp={comp!} code={g.home} /> {name(g.home)}</div>
      </div>
      <div style={{ textAlign: "right", fontSize: 13, color: C.muted }}>{right}</div>
    </button>
  );
  const openGame = (g: Game) => { setGameId(g.id); setView("games"); };
  const [showAllDays, setShowAllDays] = useState(false);
  const leagueBar = (
    <section style={{ padding: "6px 2px" }}>
      <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>BASKETBALL INTERNATIONAL</div>
      <h1 style={{ margin: "4px 0", fontSize: 40, lineHeight: 1, color: C.gold }}>BB Int.</h1>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 10, paddingBottom: 2 }}>
        {COMPS.map((c) => <button key={c.id} type="button" onClick={() => setCompId(c.id)} style={chip(compId === c.id)}>{c.label}</button>)}
      </div>
    </section>
  );
  const noData = <>
    {data === null && <section style={card}>Lade Daten …</section>}
    {data === "error" && <section style={card}><strong style={{ color: C.orange }}>Noch keine Daten.</strong><p style={{ margin: "6px 0 0", color: C.muted }}>Der Abruf läuft gleich – in ein paar Minuten nochmal öffnen.</p></section>}
    {data && data !== "error" && !comp && <section style={card}>Für {compInfo.label} sind noch keine Daten da – der nächste Abruf holt sie.</section>}
  </>;
  const loadBox = (g: Game) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ fontSize: 13, color: C.muted, margin: 0 }}>Tipps gibt es nur mit echten Betano-Linien – so siehst du nur Wetten, die Betano auch anbietet.</p>
      <button type="button" disabled={betanoBusy} onClick={() => loadGame(g)}
        style={{ alignSelf: "flex-start", border: "1px solid #ff5a00", background: betanoBusy ? "transparent" : "#ff5a00", color: "#fff", borderRadius: 999, padding: "8px 14px", fontWeight: 800, fontSize: 13, cursor: betanoBusy ? "wait" : "pointer" }}>
        {betanoBusy ? "Lädt …" : "Betano-Linien für dieses Spiel laden · ca. 1,2 Cent"}
      </button>
      {betanoMsg && <p style={{ fontSize: 12, color: "#e7bc57", margin: 0, fontWeight: 700 }}>{betanoMsg}</p>}
    </div>
  );

  return (
    <SportShell sport="bbeu" sportName="BB Int." nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={comp ? `${comp.name} · ${games.length} Spiele` : "International"}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {view === "combined" && <SportKombi onSaved={() => setView("slips")} teams={teams} introText="Deine BB-Int.-Tipps – hinzufügen mit „+“." />}
        {view === "slips" && <SportSlips onRestored={() => setView("combined")} teams={teams} />}
        {view !== "combined" && view !== "slips" && leagueBar}
        {view !== "combined" && view !== "slips" && noData}

        {view === "overview" && comp && (() => {
          const soon = games.filter((g) => Date.parse(g.date) < Date.now() + 36 * 3600e3);
          const all = games.slice(0, 12).flatMap((g) => betanoTips(g).tips.map((t) => ({ g, t }))).sort((a, b) => b.t.r.chance - a.t.r.chance).slice(0, 8);
          const loaded = games.some((g) => betanoTips(g).bev);
          return <>
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
              <h2 style={{ margin: "0 0 6px", fontSize: 22 }}>Heute &amp; morgen</h2>
              {soon.length === 0 && <div style={{ color: C.muted }}>Keine {comp.name}-Spiele in den nächsten 36 Stunden.{games[0] ? ` Nächstes: ${when(games[0].date)}.` : ""}</div>}
              {soon.map((g) => <GameLine key={g.id} g={g} onClick={() => openGame(g)} right={<><div>{when(g.date)}</div><div style={{ color: C.gold, fontWeight: 800, fontSize: 15 }}>{de(g.projAway, 0)} : {de(g.projHome, 0)}</div></>} />)}
            </section>
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>⚡ Beste Tipps aller Spiele</h2>
              {!loaded && <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>Noch keine Betano-Linien für {comp.name}. Lade sie in der Analyse (Kachel „{compInfo.label}“) oder bei einem Spiel unter Begegnungen.</p>}
              {loaded && all.length === 0 && <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>Bei den geladenen Betano-Linien ist gerade kein Tipp stark genug.</p>}
              {all.map(({ g, t }, i) => <TipRow key={`${g.id}-${t.pid}`} g={g} t={t} i={i} />)}
            </section>
            {comp.recent.length > 0 && (
              <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
                <h2 style={{ margin: "0 0 6px", fontSize: 22 }}>Letzte Ergebnisse</h2>
                {comp.recent.slice(0, 8).map((r) => <GameLine key={r.id} g={r} right={<><div>{when(r.date)}</div><div style={{ color: C.text, fontWeight: 800, fontSize: 15 }}>{r.as} : {r.hs}</div></>} />)}
              </section>
            )}
            {comp.table && comp.table.length > 0 && (
              <section style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h2 style={{ margin: 0, fontSize: 22 }}>Tabelle</h2>
                  <button type="button" onClick={() => setView("teams")} style={{ border: 0, background: "none", color: C.gold, fontWeight: 800, cursor: "pointer" }}>Alle Teams →</button>
                </div>
                <TableView comp={comp} rows={comp.table.slice(0, 6)} />
              </section>
            )}
          </>;
        })()}

        {view === "live" && comp && <LiveView comp={comp} compId={compId} />}

        {view === "players" && comp && <BbPlayers comp={comp} nextGame={nextGame} onAdd={addPlayerPick} focus={playerFocus} onTeam={openTeam} />}

        {view === "teams" && comp && <BbTeams comp={comp} nextGame={nextGame} onAddTeam={addTeamPoints} onPlayer={openPlayer} focus={teamFocus} />}

        {view === "games" && comp && games.length === 0 && <section style={card}>Keine {comp.name}-Spiele in den nächsten 8 Tagen.</section>}
        {view === "games" && comp && games.length > 0 && (() => {
          // wie bei der NBA: nach Tagen gruppiert, kompakt (Auswärts – Uhrzeit – Heim)
          // Spieltag läuft bis 6 Uhr morgens: Nachtspiele (z. B. 02:00) gehören noch zu „Heute“
          const shift = (t: number) => new Date(t - 6 * 3600e3);
          const dayKey = (d: string) => shift(Date.parse(d)).toLocaleDateString("de-DE");
          const today = shift(Date.now()).toLocaleDateString("de-DE"), tomorrow = shift(Date.now() + 86400e3).toLocaleDateString("de-DE");
          const label = (d: string) => dayKey(d) === today ? "Heute" : dayKey(d) === tomorrow ? "Morgen"
            : shift(Date.parse(d)).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit" });
          const days: { key: string; label: string; list: Game[] }[] = [];
          for (const g of games) { const k = dayKey(g.date); const d = days.find((x) => x.key === k); if (d) d.list.push(g); else days.push({ key: k, label: label(g.date), list: [g] }); }
          const shown = showAllDays ? days : days.slice(0, 2);
          const rest = days.slice(2).reduce((a, d) => a + d.list.length, 0);
          const short = (code: string) => (/^[A-Z]{2,5}$/.test(code) ? code : name(code).split(" ").find((w) => w.length >= 3) ?? name(code));
          return (
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 4 }}>
              {shown.map((d) => (
                <div key={d.key} style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }}>
                  <div style={{ fontWeight: 900, letterSpacing: 3, color: C.muted, fontSize: 15, textTransform: "uppercase" }}>{d.label}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: C.muted, fontSize: 12, padding: "0 10px" }}><span>Auswärts</span><span>Heim</span></div>
                  {d.list.map((g) => {
                    const active = game?.id === g.id;
                    return (
                      <button key={g.id} type="button" onClick={() => setGameId(g.id)}
                        style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8, padding: "9px 10px", borderRadius: 12, border: `1px solid ${active ? C.red : C.border}`, background: active ? "rgba(225,60,60,.12)" : "transparent", color: C.text, cursor: "pointer", width: "100%" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, minWidth: 0 }}><Crest comp={comp} code={g.away} size={24} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{short(g.away)}</span></span>
                        <span style={{ textAlign: "center", color: C.muted, fontWeight: 800, lineHeight: 1.1 }}>
                          {new Date(g.date).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
                          <div style={{ fontSize: 11, color: C.gold }}>{de(g.projAway, 0)}:{de(g.projHome, 0)}</div>
                        </span>
                        <span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, fontWeight: 800, minWidth: 0 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{short(g.home)}</span><Crest comp={comp} code={g.home} size={24} /></span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {rest > 0 && (
                <button type="button" onClick={() => setShowAllDays(!showAllDays)}
                  style={{ border: `1px solid ${C.border}`, borderRadius: 12, background: "transparent", color: C.text, fontWeight: 800, padding: "10px", cursor: "pointer" }}>
                  {showAllDays ? "Weniger anzeigen" : `Weitere Tage anzeigen (${rest} Spiele)`}
                </button>
              )}
            </section>
          );
        })()}

        {view === "games" && comp && game && (() => {
          const { bev, tips } = betanoTips(game);
          const total = Math.round(game.projHome + game.projAway) + 0.5;
          const pHome = 1 - normalCdf(-(game.projHome - game.projAway) / BB_SD.diff);
          const side = (s: "home" | "away") => game[s];
          return <>
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}><button type="button" style={link} onClick={() => openTeam(game.away)}>{name(game.away)}</button> @ <button type="button" style={link} onClick={() => openTeam(game.home)}>{name(game.home)}</button></h2>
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
                const p = dir === "OVER" ? 1 - normalCdf((total - mu) / BB_SD.total) : normalCdf((total - mu) / BB_SD.total);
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

            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 2 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>Beste Tipps zum Spiel</h2>
              {!bev ? loadBox(game) : tips.length === 0
                ? <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>Bei den Betano-Linien zu diesem Spiel ist gerade kein Tipp stark genug.</p>
                : tips.map((t, i) => <TipRow key={t.pid} g={game} t={t} i={i} />)}
            </section>

            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>Spieler</h2>
                <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
                  {MARKETS.map((m) => <button key={m.id} type="button" onClick={() => setMarket(m.id)} style={{ ...chip(market === m.id), minHeight: 32, padding: "0 10px", fontSize: 13 }}>{m.label}</button>)}
                </div>
              </div>
              {/* wie bei der NBA: beide Teams in einer Liste, nach Prognose sortiert; Wappen zeigt das Team */}
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", margin: "6px 0 2px" }}>
                {(["away", "home"] as const).map((s) => (
                  <button key={s} type="button" onClick={() => openTeam(side(s))} style={{ ...link, display: "flex", alignItems: "center", gap: 6, fontWeight: 800, color: C.gold }}><Crest comp={comp} code={side(s)} /> {name(side(s))} ›</button>
                ))}
              </div>
              {(["away", "home"] as const).flatMap((s) => game.players[s].filter((pid) => comp.players[pid]).map((pid) => ({ pid, s })))
                .sort((a, b) => (comp.players[b.pid].proj[market] ?? 0) - (comp.players[a.pid].proj[market] ?? 0))
                .map(({ pid, s }) => (
                  <PlayerRow key={`${pid}-${market}`} p={comp.players[pid]} market={market} crest={<Crest comp={comp} code={side(s)} />}
                    betano={market === "pts" ? mainOU(betanoPlayer(bev, comp.players[pid].n)) : undefined}
                    inSlip={(line, dir) => inSlip(`bbeu:${game.id}:${pid}:${market}:${dir}:${line}`)}
                    onAdd={(line, dir, r, odds) => addLeg(game, pid, market, line, dir, r, odds)} onName={() => openPlayer(pid)} />
                ))}
            </section>
          </>;
        })()}

        {view !== "combined" && view !== "slips" && data && data !== "error" && <p style={{ color: C.muted, fontSize: 12, margin: 0 }}>Daten: Euroleague (offiziell), ESPN (NBL), easycredit-bbl.de (BBL) · Stand {new Date(data.at).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · Keine Garantie · 18+</p>}
      </div>
    </SportShell>
  );
}

/** Tabelle: Platz, Team, Siege-Niederlagen, Punkte für/gegen, Form */
function TableView({ comp, rows }: { comp: Comp; rows: TableRow[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", marginTop: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: "22px minmax(0,1fr) 46px 74px 58px", gap: 6, color: C.muted, fontSize: 11, fontWeight: 800, padding: "0 0 4px" }}>
        <span>#</span><span>Team</span><span>S-N</span><span>Pkt ±</span><span>Form</span>
      </div>
      {rows.map((r) => {
        const rank = (comp.table ?? []).findIndex((x) => x.t === r.t) + 1;
        return (
          <div key={r.t} style={{ display: "grid", gridTemplateColumns: "22px minmax(0,1fr) 46px 74px 58px", gap: 6, alignItems: "center", padding: "7px 0", borderTop: `1px solid ${C.border}`, fontSize: 13 }}>
            <span style={{ color: C.muted }}>{rank}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}><Crest comp={comp} code={r.t} size={18} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 700 }}>{comp.teams[r.t]?.name ?? r.t}</span></span>
            <span style={{ fontWeight: 800 }}>{r.w}-{r.l}</span>
            <span style={{ color: r.pf - r.pa >= 0 ? C.green : C.red }}>{de(r.pf, 0)}:{de(r.pa, 0)}</span>
            <span style={{ letterSpacing: 1, fontSize: 11 }}>{r.f.split("").map((x, i) => <b key={i} style={{ color: x === "S" ? C.green : C.red }}>{x}</b>)}</span>
          </div>
        );
      })}
    </div>
  );
}


/** Live: laufende Spiele (NBL über ESPN, Euroleague/Eurocup offiziell), dazu heutige Ergebnisse */
function LiveView({ comp, compId }: { comp: Comp; compId: string }) {
  type LG = { key: string; home: string; away: string; hs?: number; as?: number; state: "pre" | "in" | "post"; clock?: string };
  const [live, setLive] = useState<LG[] | null>(null);
  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 } as const;
  const started = comp.upcoming.filter((g) => Date.parse(g.date) < Date.now() && Date.parse(g.date) > Date.now() - 4 * 3600e3);
  const next = comp.upcoming.filter((g) => Date.parse(g.date) >= Date.now()).slice(0, 4);
  useEffect(() => {
    let alive = true;
    const url = compId === "N" || compId === "C" ? `/api/bbint-live?comp=${compId}`
      : (compId === "E" || compId === "U") && started.length ? `/api/bbint-live?comp=${compId}&season=${comp.season}&gc=${started.map((g) => g.gc).join(",")}` : null;
    if (!url) { setLive([]); return; }
    const read = () => fetch(url, { cache: "no-store" }).then((r) => r.json()).then((d) => alive && setLive(d.games ?? [])).catch(() => alive && setLive([]));
    read();
    const t = setInterval(read, 30000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compId, comp.season, started.map((g) => g.gc).join(",")]);
  const running = (live ?? []).filter((g) => g.state === "in");
  const today = new Date().toISOString().slice(0, 10);
  const doneToday = [...(live ?? []).filter((g) => g.state === "post"), ...comp.recent.filter((r) => r.date.slice(0, 10) === today && !(live ?? []).some((l) => l.key === r.id)).map((r) => ({ key: r.id, home: r.home, away: r.away, hs: r.hs, as: r.as, state: "post" as const, clock: "Ende" }))];
  const Row = ({ g }: { g: LG }) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800 }}><Crest comp={comp} code={g.away} /> {comp.teams[g.away]?.name ?? g.away}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, marginTop: 4 }}><Crest comp={comp} code={g.home} /> {comp.teams[g.home]?.name ?? g.home}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontWeight: 900, fontSize: 18 }}>{Number.isFinite(g.as) ? g.as : "–"} : {Number.isFinite(g.hs) ? g.hs : "–"}</div>
        <div style={{ fontSize: 12, color: g.state === "in" ? C.red : C.muted, fontWeight: 800 }}>{g.state === "in" ? `● ${g.clock ?? "Live"}` : g.clock}</div>
      </div>
    </div>
  );
  return <>
    <section style={card}>
      <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Gerade live</h2>
      {(compId === "B" || compId === "I" || compId === "G") && <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>Für {compId === "B" ? "die BBL" : compId === "I" ? "die Lega A" : "die GBL"} gibt es noch keinen Live-Stand. Ergebnisse kommen mit dem nächsten Abruf (abends stündlich).</p>}
      {compId !== "B" && live === null && <div style={{ color: C.muted }}>Lade …</div>}
      {compId !== "B" && live && running.length === 0 && <div style={{ color: C.muted }}>Gerade läuft kein {comp.name}-Spiel.</div>}
      {running.map((g) => <Row key={g.key} g={g} />)}
    </section>
    {doneToday.length > 0 && (
      <section style={card}>
        <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Heute beendet</h2>
        {doneToday.map((g) => <Row key={g.key} g={g} />)}
      </section>
    )}
    {next.length > 0 && (
      <section style={card}>
        <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Als Nächstes</h2>
        {next.map((g) => <Row key={g.id} g={{ key: g.id, home: g.home, away: g.away, state: "pre", clock: when(g.date) }} />)}
      </section>
    )}
  </>;
}

/** Eine Spielerzeile: Prognose, letzte Spiele, Linie eintragen → Chance, in die Kombi */
function PlayerRow({ p, market, betano, inSlip, onAdd, onName, crest }: { onName?: () => void; crest?: ReactNode; p: Player; market: Market; betano?: { line: number; over: number; under: number }; inSlip: (line: number, dir: "OVER" | "UNDER") => boolean; onAdd: (line: number, dir: "OVER" | "UNDER", r: ReturnType<typeof rate>, odds?: number) => void }) {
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
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{crest}<button type="button" onClick={onName} style={{ fontWeight: 800, background: "none", border: 0, padding: 0, color: C.text, font: "inherit", cursor: "pointer", textAlign: "left", textDecoration: "underline", textDecorationColor: "rgba(232,179,57,.4)", textUnderlineOffset: 3 }}>{p.n}</button></span>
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
