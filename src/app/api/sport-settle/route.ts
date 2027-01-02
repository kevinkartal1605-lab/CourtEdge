import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";
import { evalSpec, type LegResult, type SettleLeg, type SettleSport, type Spec } from "@/lib/sport/settle";

export const dynamic = "force-dynamic";

const SITE = "https://site.api.espn.com/apis/site/v2/sports";
const pathOf = (sport: SettleSport, league?: string) =>
  sport === "soccer" ? `soccer/${league && /^[a-z0-9._]+$/i.test(league) ? league : "all"}` : sport === "nhl" ? "hockey/nhl" : "football/nfl";

type GameVars = { state: LegResult["state"]; vars: Record<string, number>; score?: string };

const num = (x: unknown) => { const n = Number(String(x ?? "").split("/")[0].replace(",", ".")); return Number.isFinite(n) ? n : undefined; };

/** Alle Werte eines Spiels aus der ESPN-Zusammenfassung */
async function loadGame(sport: SettleSport, league: string | undefined, id: string): Promise<GameVars> {
  const res = await fetch(`${SITE}/${pathOf(sport, league)}/summary?event=${encodeURIComponent(id)}`);
  if (!res.ok) return { state: "unknown", vars: {} };
  const data: any = await res.json();
  const comp = data?.header?.competitions?.[0];
  const st = comp?.status?.type ?? {};
  const state = (["pre", "in", "post"].includes(st.state) ? st.state : "unknown") as LegResult["state"];
  const cs: any[] = comp?.competitors ?? [];
  const home = cs.find((c) => c?.homeAway === "home"), away = cs.find((c) => c?.homeAway === "away");
  const vars: Record<string, number> = {};
  const put = (prefix: string, h: number | undefined, a: number | undefined) => {
    if (h === undefined || a === undefined) return;
    vars[`${prefix}H`] = h; vars[`${prefix}A`] = a; vars[`${prefix}T`] = h + a; vars[`${prefix}D`] = h - a;
  };
  const H = num(home?.score), A = num(away?.score);
  put("", H, A);
  const lines = (c: any): number[] => (Array.isArray(c?.linescores) ? c.linescores : []).map((l: any) => num(l?.displayValue ?? l?.value) ?? 0);
  const hl = lines(home), al = lines(away);
  const sum = (arr: number[], from: number, to: number) => (arr.length >= to ? arr.slice(from, to).reduce((s, x) => s + x, 0) : undefined);
  if (hl.length && al.length) {
    put("P1", hl[0], al[0]);
    if (sport === "soccer") {
      put("H1", hl[0], al[0]);
      if (H !== undefined && A !== undefined) put("S2", H - hl[0], A - al[0]);
    } else {
      const reg = sport === "nhl" ? 3 : 4;
      put("R", sum(hl, 0, reg), sum(al, 0, reg));
      vars.OT = hl.length > reg || al.length > reg ? 1 : 0;
      if (sport === "nfl") { put("H1", sum(hl, 0, 2), sum(al, 0, 2)); put("S2", sum(hl, 2, 4), sum(al, 2, 4)); }
    }
  }
  // Fußball: Ecken und Gelbe Karten aus der Team-Statistik
  if (sport === "soccer") {
    const teamStat = (side: "home" | "away", names: string[]) => {
      const t = (data?.boxscore?.teams ?? []).find((x: any) => x?.homeAway === side) ?? (data?.boxscore?.teams ?? [])[side === "home" ? 1 : 0];
      const s = (t?.statistics ?? []).find((x: any) => names.includes(String(x?.name)));
      return num(s?.displayValue ?? s?.value);
    };
    const ch = teamStat("home", ["wonCorners", "cornerKicks"]), ca = teamStat("away", ["wonCorners", "cornerKicks"]);
    if (ch !== undefined && ca !== undefined) { vars.CH = ch; vars.CA = ca; vars.CT = ch + ca; }
    const yh = teamStat("home", ["yellowCards"]), ya = teamStat("away", ["yellowCards"]);
    if (yh !== undefined && ya !== undefined) vars.YT = yh + ya;
  }
  // Spielerwerte: P:<id>:<stat>
  for (const team of data?.boxscore?.players ?? []) {
    for (const group of team?.statistics ?? []) {
      const keys: string[] = (group?.keys ?? group?.names ?? []).map((k: string) => String(k).split("/")[0]);
      for (const a of group?.athletes ?? []) {
        const pid = String(a?.athlete?.id ?? "");
        keys.forEach((k, i) => { const v = num(a?.stats?.[i]); if (pid && v !== undefined) vars[`P:${pid}:${k}`] = v; });
      }
    }
  }
  for (const team of data?.rosters ?? []) {
    for (const p of team?.roster ?? []) {
      const pid = String(p?.athlete?.id ?? "");
      for (const s of p?.stats ?? []) { const v = num(s?.value); if (pid && v !== undefined) vars[`P:${pid}:${s?.name}`] = v; }
    }
  }
  const score = H !== undefined && A !== undefined ? `${H}:${A}` : undefined;
  return { state, vars, score };
}

/** Viertel/Halbzeit-Werte für Basketball-Tipps: Q1H…Q4D, H1*, S2* (Verlängerung zählt nicht) */
function quarterVars(vars: Record<string, number>, home?: number[], away?: number[]) {
  if (!home || !away || home.length < 4 || away.length < 4) return;
  const put = (p: string, h: number, a: number) => { vars[`${p}H`] = h; vars[`${p}A`] = a; vars[`${p}T`] = h + a; vars[`${p}D`] = h - a; };
  for (let i = 0; i < 4; i++) put(`Q${i + 1}`, home[i], away[i]);
  put("H1", home[0] + home[1], away[0] + away[1]);
  put("S2", home[2] + home[3], away[2] + away[3]);
}

/** BB EU (Euroleague/Eurocup): Spiel-ID „E2026_187“ → Endstand + Spielerwerte P:<id>:pts|reb|ast|tpm */
async function loadEuro(id: string): Promise<GameVars> {
  const m = /^([EU])(\d{4})_(\d{1,4})$/.exec(id);
  if (!m) return { state: "unknown", vars: {} };
  const [, comp, year, gc] = m;
  const season = `${comp}${year}`;
  const head = { headers: { "User-Agent": "Mozilla/5.0 (CourtEdge)" } };
  const gRes = await fetch(`https://api-live.euroleague.net/v2/competitions/${comp}/seasons/${season}/games/${gc}`, head);
  if (!gRes.ok) return { state: "unknown", vars: {} };
  const g: any = await gRes.json();
  const H = num(g?.local?.score), A = num(g?.road?.score);
  const started = Date.parse(g?.utcDate ?? "") < Date.now();
  const state: LegResult["state"] = g?.played ? "post" : started ? "in" : "pre";
  const vars: Record<string, number> = {};
  if (H !== undefined && A !== undefined && (g?.played || started)) { vars.H = H; vars.A = A; vars.T = H + A; vars.D = H - A; }
  if (g?.played) {
    const bRes = await fetch(`https://live.euroleague.net/api/Boxscore?gamecode=${gc}&seasoncode=${season}`, head);
    if (bRes.ok) {
      const b: any = await bRes.json();
      const bq: number[][] = (b?.ByQuarter ?? []).slice(0, 2).map((x: any) => [1, 2, 3, 4].map((i) => Number(x?.[`Quarter${i}`] ?? 0)));
      if (bq.length === 2) {
        const [first, second] = bq[1].reduce((a, v) => a + v, 0) === H && bq[0].reduce((a, v) => a + v, 0) !== H ? [bq[1], bq[0]] : [bq[0], bq[1]];
        quarterVars(vars, first, second);
      }
      for (const st of b?.Stats ?? []) for (const p of st?.PlayersStats ?? []) {
        const pid = String(p?.Player_ID ?? "").trim().replace(/^P/i, "");
        if (!/^\d+$/.test(pid)) continue;
        vars[`P:${pid}:pts`] = Number(p?.Points ?? 0);
        vars[`P:${pid}:reb`] = Number(p?.TotalRebounds ?? 0);
        vars[`P:${pid}:ast`] = Number(p?.Assistances ?? 0);
        vars[`P:${pid}:tpm`] = Number(p?.FieldGoalsMade3 ?? 0);
      }
    }
  }
  return { state, vars, score: H !== undefined && A !== undefined && state !== "pre" ? `${H}:${A}` : undefined };
}

/** NBL/BBL: Ergebnisse + Spielerwerte aus dem BB-Int.-Abruf (KV „bbint-results“, alle 2 Stunden neu) */
let intl: Promise<any> | null = null;
let intlAt = 0;
async function loadIntl(id: string): Promise<GameVars> {
  // höchstens 5 Minuten im Speicher halten, sonst sieht ein langlebiger Worker neue Ergebnisse nie
  if (Date.now() - intlAt > 5 * 60e3) { intl = null; intlAt = Date.now(); }
  intl ??= getDataStore().then((s) => (s ? s.get("bbint-results", "json") : null)).catch(() => null);
  const d: any = await intl;
  const g = d?.games?.[id];
  if (!g || g.hs == null || g.as == null) return { state: "pre", vars: {} };
  const H = Number(g.hs), A = Number(g.as);
  const vars: Record<string, number> = { H, A, T: H + A, D: H - A };
  if (Array.isArray(g.q)) quarterVars(vars, g.q[0], g.q[1]);
  for (const [pid, v] of Object.entries<number[]>(d?.box?.[id] ?? {})) {
    const k = String(pid).replace(/^P/i, "");
    if (!/^\d+$/.test(k)) continue;
    vars[`P:${k}:pts`] = v[0]; vars[`P:${k}:reb`] = v[1]; vars[`P:${k}:ast`] = v[2]; vars[`P:${k}:tpm`] = v[3];
  }
  return { state: "post", vars, score: `${H}:${A}` };
}

/** Spieler, die im Spiel standen, aber den Wert nicht haben, zählen mit 0 */
function fillZero(spec: Spec, vars: Record<string, number>) {
  const v = { ...vars };
  for (const c of spec.all) for (const m of c.e.matchAll(/P:(\d+):([A-Za-z]+)/g)) {
    const key = m[0];
    const played = Object.keys(vars).some((k) => k.startsWith(`P:${m[1]}:`));
    const known = Object.keys(vars).some((k) => k.endsWith(`:${m[2]}`)); // Wert gibt es in diesem Spiel überhaupt
    if (v[key] === undefined && played && known) v[key] = 0;
  }
  return v;
}

export async function POST(request: Request) {
  let legs: SettleLeg[] = [];
  try { const body = await request.json(); legs = Array.isArray(body?.legs) ? body.legs.slice(0, 60) : []; } catch { /* leer */ }
  const games = new Map<string, Promise<GameVars>>();
  const results: Record<string, LegResult> = {};
  for (const leg of legs) {
    const euro = leg?.sport === "bbeu" && /^([EU]\d{4}_\d{1,4}|(NBL|BBL|LBA|GBL|LNB|ACB|BSL|NCAA)_\d{3,12})$/.test(String(leg?.eventId));
    if (!leg?.eventId || (!euro && (!/^\d{1,14}$/.test(String(leg.eventId)) || !["soccer", "nhl", "nfl"].includes(leg.sport)))) continue;
    const key = `${leg.sport}:${leg.eventId}`;
    if (!games.has(key)) {
      if (games.size >= 3) break; // Cloudflare-Rechenlimit: wenige Spiele pro Abfrage
      games.set(key, (euro ? (/^(NBL|BBL|LBA|GBL|LNB|ACB|BSL|NCAA)_/.test(String(leg.eventId)) ? loadIntl(String(leg.eventId)) : loadEuro(String(leg.eventId))) : loadGame(leg.sport, leg.league, String(leg.eventId))).catch(() => ({ state: "unknown" as const, vars: {} })));
    }
  }
  for (const leg of legs) {
    const g = await games.get(`${leg?.sport}:${leg?.eventId}`);
    if (!g) continue;
    const r: LegResult = { state: g.state, score: g.score };
    if (g.state === "post" && leg.spec?.all?.length) {
      const ev = evalSpec(leg.spec, fillZero(leg.spec, g.vars));
      if (ev) { r.hit = ev.hit; r.text = ev.values.map((x) => x.toLocaleString("de-DE", { maximumFractionDigits: 1 })).join(" / "); }
    }
    results[leg.id] = r;
  }
  return NextResponse.json({ results, checkedAt: new Date().toISOString() });
}
