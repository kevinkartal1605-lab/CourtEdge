import { NextResponse } from "next/server";

/**
 * Live-Spielstände BB Int.
 *  NBL:  ?comp=N                        → ESPN-Spielplan (ein Abruf)
 *  EL/EC: ?comp=E&season=E2026&gc=1,2   → offizielle Euroleague-Schnittstelle, je Spiel ein kleiner Abruf (max. 6)
 *  BBL: keine offene Live-Quelle – Ergebnisse kommen mit dem nächsten Abruf (alle 2 Stunden).
 */
export const dynamic = "force-dynamic";

type LiveGame = { key: string; home: string; away: string; hs?: number; as?: number; state: "pre" | "in" | "post"; clock?: string };
const UA = { headers: { "User-Agent": "Mozilla/5.0 (CourtEdge)" } };

export async function GET(request: Request) {
  const u = new URL(request.url);
  const comp = u.searchParams.get("comp") ?? "";
  const out: LiveGame[] = [];
  try {
    if (comp === "N" || comp === "C") {
      const r = await fetch(comp === "N" ? "https://site.api.espn.com/apis/site/v2/sports/basketball/nbl/scoreboard"
        : "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?groups=50&limit=300", UA);
      const d: any = r.ok ? await r.json() : {};
      for (const e of d?.events ?? []) {
        const c = e?.competitions?.[0];
        const side = (h: string) => (c?.competitors ?? []).find((x: any) => x?.homeAway === h);
        const st = c?.status?.type ?? e?.status?.type ?? {};
        out.push({
          key: `${comp === "N" ? "NBL" : "NCAA"}_${e.id}`, home: String(side("home")?.team?.abbreviation ?? "").toUpperCase(), away: String(side("away")?.team?.abbreviation ?? "").toUpperCase(),
          hs: Number(side("home")?.score), as: Number(side("away")?.score),
          state: st.completed ? "post" : st.state === "in" ? "in" : "pre", clock: st.shortDetail ?? st.detail,
        });
      }
    } else if ((comp === "E" || comp === "U") && /^[EU]\d{4}$/.test(u.searchParams.get("season") ?? "")) {
      const season = u.searchParams.get("season")!;
      const gcs = (u.searchParams.get("gc") ?? "").split(",").filter((x) => /^\d{1,4}$/.test(x)).slice(0, 6);
      await Promise.all(gcs.map(async (gc) => {
        const r = await fetch(`https://api-live.euroleague.net/v2/competitions/${comp}/seasons/${season}/games/${gc}`, UA);
        if (!r.ok) return;
        const g: any = await r.json();
        const started = Date.parse(g?.utcDate ?? "") < Date.now();
        out.push({
          key: `${season}_${gc}`, home: g?.local?.club?.code ?? "", away: g?.road?.club?.code ?? "",
          hs: Number(g?.local?.score), as: Number(g?.road?.score),
          state: g?.played ? "post" : started ? "in" : "pre", clock: g?.played ? "Ende" : started ? "läuft" : undefined,
        });
      }));
    }
  } catch { /* leer zurückgeben */ }
  return NextResponse.json({ games: out }, { headers: { "Cache-Control": "max-age=20" } });
}
