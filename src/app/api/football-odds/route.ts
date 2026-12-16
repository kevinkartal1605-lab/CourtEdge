import { getDataStore } from "@/lib/cloudflare-store";
import { PROPLINE_LEAGUES } from "@/lib/football/propline";

export const dynamic = "force-dynamic";

/**
 * Fußball-Quoten einer Liga von PropLine (1 Abfrage pro Liga, nur auf Knopfdruck).
 * Die Antwort wird hier absichtlich nicht ausgewertet, sondern nur durchgereicht:
 * Das Zerlegen macht der Browser, damit das Rechenlimit von Cloudflare (gratis) reicht.
 * Wer innerhalb von 10 Minuten nochmal drückt, bekommt den gespeicherten Stand.
 */
const FRESH_MS = 10 * 60 * 1000;
const MARKETS = "h2h,totals,both_teams_to_score,double_chance,anytime_goal_scorer";
const BOOKS = "winamax,tipico,unibet";

const fail = (error: string, status: number) => Response.json({ error }, { status });
const ok = (body: string, fetchedAt: number) =>
  new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Fetched-At": String(fetchedAt) } });

export async function GET(request: Request) {
  // Nur für die App selbst, nicht als offene Schnittstelle
  if (request.headers.get("x-courtedge") !== "1") return fail("Nicht erlaubt.", 403);
  const league = new URL(request.url).searchParams.get("league") ?? "";
  const sport = Object.hasOwn(PROPLINE_LEAGUES, league) ? PROPLINE_LEAGUES[league] : undefined;
  if (!sport) return fail("Für diese Liga gibt es keine Quoten.", 404);

  const store = await getDataStore();
  const timeKey = `propline-time:${league}`;
  const dataKey = `propline-data:${league}`;
  if (store) {
    const time = Number(await store.get(timeKey, "json").catch(() => 0));
    if (time && Date.now() - time < FRESH_MS) {
      const saved = (await store.get(dataKey, "stream").catch(() => null)) as ReadableStream | null;
      if (saved) return ok(await new Response(saved).text(), time);
    }
  }

  const key = process.env.PROPLINE_API_KEY;
  if (!key) return fail("Der PropLine-Schlüssel fehlt noch auf dem Server.", 503);

  let res: Response;
  try {
    res = await fetch(`https://api.prop-line.com/v1/sports/${sport}/odds?markets=${MARKETS}&bookmakers=${BOOKS}`, {
      headers: { "X-API-Key": key, "Accept-Encoding": "gzip" },
      cache: "no-store",
    });
  } catch {
    return fail("PropLine ist gerade nicht erreichbar.", 502);
  }
  if (res.status === 401) return fail("PropLine lehnt den Schlüssel ab.", 502);
  if (res.status === 429) return fail("Das Tageslimit bei PropLine ist erreicht oder es waren zu viele Abfragen auf einmal.", 429);
  if (!res.ok) return fail(`PropLine meldet einen Fehler (${res.status}).`, 502);

  const body = await res.text();
  const now = Date.now();
  if (store) {
    // Erst die Daten, dann die Uhrzeit. Klappt das Speichern nicht, gibt es die Quoten trotzdem.
    await store.put(dataKey, body, { expirationTtl: 86400 })
      .then(() => store.put(timeKey, String(now), { expirationTtl: 86400 }))
      .catch(() => undefined);
  }
  return ok(body, now);
}
