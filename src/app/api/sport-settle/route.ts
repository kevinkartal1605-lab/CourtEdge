import { NextResponse } from "next/server";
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
    if (!leg?.eventId || !/^\d{1,14}$/.test(String(leg.eventId)) || !["soccer", "nhl", "nfl"].includes(leg.sport)) continue;
    const key = `${leg.sport}:${leg.eventId}`;
    if (!games.has(key)) {
      if (games.size >= 20) break; // Cloudflare-Limit: höchstens 20 Spiele pro Abfrage
      games.set(key, loadGame(leg.sport, leg.league, String(leg.eventId)).catch(() => ({ state: "unknown" as const, vars: {} })));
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
