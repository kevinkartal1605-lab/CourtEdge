import { NextResponse } from "next/server";

/**
 * TikTok-Video aus der eigenen Kombi (Knopf „Video mit Stimme“ beim Teilen).
 *   POST /api/tiktok-video  { tips: [{ sport, title, bet, pct, match, time }] } → { id }
 *        legt den Auftrag im KV-Speicher ab und startet .github/workflows/tiktok-video.yml
 *   GET  /api/tiktok-video?id=…&info=1 → { status: "building" | "ready" | "error", … }
 *   GET  /api/tiktok-video?id=…        → das fertige Video (MP4)
 * Mit Push-Schlüssel (token) schickt der GitHub-Job eine Benachrichtigung, die /kombi-video/<id> öffnet.
 * Jedes Video kostet ElevenLabs-Guthaben – daher höchstens MAX_PER_DAY Videos am Tag.
 */
export const dynamic = "force-dynamic";

const REPO = "kevinkartal1605-lab/courtedge";
const MAX_PER_DAY = 15;
const MAX_TIPS = 16;
const SPORTS = new Set(["NBA", "FUSSBALL", "EISHOCKEY", "NFL"]);

type KV = {
  get(key: string, type: "json"): Promise<any>;
  get(key: string, type: "stream"): Promise<ReadableStream | null>;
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

const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

export async function GET(request: Request) {
  const e = await env();
  if (!e?.DATA) return NextResponse.json({ error: "Kein Speicher" }, { status: 503 });
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  if (!/^[a-z0-9]{8,32}$/.test(id)) return NextResponse.json({ error: "Unbekanntes Video" }, { status: 400 });
  if (params.has("info")) {
    const [info, job] = await Promise.all([e.DATA.get(`tiktok-info-${id}`, "json"), e.DATA.get(`tiktok-job-${id}`, "json")]);
    if (!job) return NextResponse.json({ status: "missing" }, { status: 404 });
    const status = info?.error ? "error" : info ? "ready" : Date.now() - job.at > 20 * 60e3 ? "error" : "building";
    return NextResponse.json({ status, info: info ?? null, at: job.at }, { headers: { "Cache-Control": "no-store" } });
  }
  const video = await e.DATA.get(`tiktok-video-${id}`, "stream");
  if (!video) return NextResponse.json({ error: "Noch kein Video" }, { status: 404 });
  return new Response(video, {
    headers: { "Content-Type": "video/mp4", "Content-Disposition": `inline; filename="courtedge-kombi-${id}.mp4"`, "Cache-Control": "private, max-age=86400" },
  });
}

export async function POST(request: Request) {
  const e = await env();
  if (!e?.DATA || !e.GH_DISPATCH_TOKEN) return NextResponse.json({ error: "Nicht eingerichtet" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { tips?: unknown[]; token?: unknown } | null;
  // Push-Schlüssel der App: Benachrichtigung, sobald das Video fertig ist
  const token = typeof body?.token === "string" && /^Expo(nent)?PushToken\[[\w-]{10,80}\]$/.test(body.token) ? body.token : undefined;
  const tips = (Array.isArray(body?.tips) ? body!.tips : []).slice(0, MAX_TIPS).map((raw) => {
    const t = (raw ?? {}) as Record<string, unknown>;
    return {
      sport: SPORTS.has(String(t.sport)) ? String(t.sport) : "NBA",
      title: str(t.title, 60), bet: str(t.bet, 70), match: str(t.match, 60), time: str(t.time, 20),
      pct: Math.max(0, Math.min(100, Math.round(Number(t.pct) || 0))),
    };
  }).filter((t) => t.title && t.bet);
  if (!tips.length) return NextResponse.json({ error: "Keine Tipps in der Kombi" }, { status: 400 });

  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const countKey = `tiktok-count-${day}`;
  const count = Number((await e.DATA.get(countKey, "json")) ?? 0);
  if (count >= MAX_PER_DAY) return NextResponse.json({ error: `Heute schon ${MAX_PER_DAY} Videos gebaut – morgen wieder.` }, { status: 429 });

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  await e.DATA.put(`tiktok-job-${id}`, JSON.stringify({ at: Date.now(), date: day, kombi: tips, token }), { expirationTtl: 3 * 86400 });
  await e.DATA.put(countKey, JSON.stringify(count + 1), { expirationTtl: 2 * 86400 });
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/tiktok-video.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${e.GH_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "courtedge-tiktok",
    },
    body: JSON.stringify({ ref: "main", inputs: { job: id } }),
  });
  if (!res.ok) return NextResponse.json({ error: `GitHub ${res.status}` }, { status: 502 });
  return NextResponse.json({ id });
}
