import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** NBA-Tabelle (ESPN): Siege/Niederlagen, Heim-/Auswärtsbilanz und Platz nach Siegquote (ligaweit) */
export type NbaStanding = { abbr: string; wins: number; losses: number; home: string; road: string; rank: number };

const URL = "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings";
let cache: { at: number; data: NbaStanding[] } | null = null;

function entries(node: any, out: any[] = []): any[] {
  if (!node) return out;
  if (Array.isArray(node?.standings?.entries)) out.push(...node.standings.entries);
  if (Array.isArray(node?.children)) node.children.forEach((c: any) => entries(c, out));
  return out;
}

export async function GET() {
  if (cache && Date.now() - cache.at < 30 * 60e3) return NextResponse.json(cache.data, { headers: { "Cache-Control": "public, max-age=900" } });
  try {
    const res = await fetch(URL, { headers: { accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return NextResponse.json(cache?.data ?? [], { status: cache ? 200 : 502 });
    const json: any = await res.json();
    const list: NbaStanding[] = entries(json).map((e: any) => {
      const stats: any[] = e?.stats ?? [];
      const num = (n: string) => Number(stats.find((s) => s?.name === n)?.value ?? NaN);
      const rec = (t: string) => String(stats.find((s) => String(s?.type ?? s?.name ?? "").toLowerCase() === t)?.summary ?? stats.find((s) => String(s?.type ?? s?.name ?? "").toLowerCase() === t)?.displayValue ?? "");
      return { abbr: String(e?.team?.abbreviation ?? "").toUpperCase(), wins: num("wins"), losses: num("losses"), home: rec("home"), road: rec("road") || rec("away"), rank: 0 };
    }).filter((x) => x.abbr && Number.isFinite(x.wins) && Number.isFinite(x.losses));
    list.sort((a, b) => b.wins / Math.max(1, b.wins + b.losses) - a.wins / Math.max(1, a.wins + a.losses) || b.wins - a.wins);
    list.forEach((x, i) => { x.rank = i + 1; });
    cache = { at: Date.now(), data: list };
    return NextResponse.json(list, { headers: { "Cache-Control": "public, max-age=900" } });
  } catch {
    return NextResponse.json(cache?.data ?? [], { status: cache ? 200 : 502 });
  }
}
