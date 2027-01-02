import { NextResponse } from "next/server";

/**
 * Betano-Spielerwetten (NBA) – nur auf Knopfdruck.
 *   GET  /api/betano-props → letzter Stand aus dem KV-Speicher (kostenlos, keine Apify-Abfrage)
 *   POST /api/betano-props → startet .github/workflows/betano-props.yml (eine Apify-Abfrage, ein paar Cent)
 * Schutz vor unnötigen Kosten: höchstens MAX_PER_DAY Abrufe am Tag, und kein neuer Abruf,
 * solange der letzte weniger als MIN_GAP alt ist oder noch läuft.
 */
export const dynamic = "force-dynamic";

const REPO = "kevinkartal1605-lab/courtedge";
const MAX_PER_DAY = 12;
const MIN_GAP = 5 * 60e3;
const RUNNING = 6 * 60e3;

type KV = {
  get(key: string, type: "json"): Promise<any>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

async function env(): Promise<{ DATA?: KV; GH_DISPATCH_TOKEN?: string } | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (await getCloudflareContext({ async: true })).env as never;
  } catch {
    return null;
  }
}

const isLoading = (data: any, job: any) => !!job && (!data || data.at < job.at) && Date.now() - job.at < RUNNING;

export async function GET() {
  const e = await env();
  if (!e?.DATA) return NextResponse.json({ error: "Kein Speicher" }, { status: 503 });
  const [data, job, usage] = await Promise.all([e.DATA.get("betano-props", "json"), e.DATA.get("betano-props-job", "json"), e.DATA.get("betano-usage", "json")]);
  const month = new Date().toISOString().slice(0, 7);
  return NextResponse.json({
    data: data ?? null, loading: isLoading(data, job), requestedAt: job?.at ?? null,
    usage: usage && usage.month === month ? usage : { month, loads: 0, lookups: 0 },
  }, { headers: { "Cache-Control": "no-store" } });
}

const LEAGUES = ["nba", "el", "ec", "bbl", "nbl", "lba", "gbl", "ncaa", "nhl", "del", "nfl", "bl1", "bl2", "epl", "ch", "liga", "sa", "l1", "ere", "por", "cl", "uel", "uecl"] as const;

export async function POST(request: Request) {
  let wanted: string[] = [];
  let games: { league: string; home: string; away: string; date: string }[] = [];
  try {
    const b = await request.json();
    wanted = Array.isArray(b?.leagues) ? b.leagues.filter((l: string) => (LEAGUES as readonly string[]).includes(l)) : [];
    // Einzelne Spiele: { games: [{ league, home, away, date }] } oder { game: {…} }
    const list: any[] = Array.isArray(b?.games) ? b.games : b?.game ? [b.game] : [];
    games = list.filter((g) => g && (LEAGUES as readonly string[]).includes(g.league) && typeof g.home === "string" && typeof g.away === "string").slice(0, 8)
      .map((g) => ({ league: g.league, home: g.home.slice(0, 60), away: g.away.slice(0, 60), date: String(g.date ?? "").slice(0, 30) }));
  } catch { /* ohne Angabe: NBA */ }
  const game = games.length > 0;
  if (game) wanted = [...new Set(games.map((g) => g.league))];
  if (!wanted.length) wanted = ["nba"];
  const e = await env();
  if (!e?.DATA || !e.GH_DISPATCH_TOKEN) return NextResponse.json({ error: "Nicht eingerichtet" }, { status: 503 });
  const [data, job] = await Promise.all([e.DATA.get("betano-props", "json"), e.DATA.get("betano-props-job", "json")]);
  if (isLoading(data, job)) return NextResponse.json({ status: "loading", requestedAt: job.at });
  // Alle gewünschten Ligen wurden gerade erst geladen → kein neuer Abruf
  const lat = data?.leagueAt ?? {};
  if (!game && data && !data.error && wanted.every((l) => lat[l] && Date.now() - lat[l] < MIN_GAP)) return NextResponse.json({ status: "fresh", data });

  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const countKey = `betano-props-count-${day}`;
  const count = Number((await e.DATA.get(countKey, "json")) ?? 0);
  if (count >= MAX_PER_DAY) return NextResponse.json({ error: `Heute schon ${MAX_PER_DAY}× geladen – morgen wieder.` }, { status: 429 });

  const at = Date.now();
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await e.DATA.put("betano-props-job", JSON.stringify({ at, id }), { expirationTtl: 86400 });
  await e.DATA.put(countKey, JSON.stringify(count + 1), { expirationTtl: 2 * 86400 });
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/betano-props.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${e.GH_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "courtedge-betano",
    },
    body: JSON.stringify({ ref: "main", inputs: { job: id, leagues: wanted.join(","), game: game ? JSON.stringify(games) : "" } }),
  });
  if (!res.ok) return NextResponse.json({ error: `GitHub ${res.status}` }, { status: 502 });
  return NextResponse.json({ status: "loading", requestedAt: at });
}
