import { NextResponse } from "next/server";

/**
 * Tägliches TikTok-Video (gebaut von .github/workflows/tiktok-video.yml, liegt im KV-Speicher).
 *   GET  /api/tiktok-video          → das Video (MP4)
 *   GET  /api/tiktok-video?info=1   → Datum, Tipps, TikTok-Text, Status
 *   POST /api/tiktok-video          → neues Video bauen lassen (höchstens alle 20 Minuten)
 */
export const dynamic = "force-dynamic";

const REPO = "kevinkartal1605-lab/courtedge";
const COOLDOWN = 20 * 60e3;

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

export async function GET(request: Request) {
  const e = await env();
  if (!e?.DATA) return NextResponse.json({ error: "Kein Speicher" }, { status: 503 });
  if (new URL(request.url).searchParams.has("info")) {
    const [info, requested] = await Promise.all([e.DATA.get("tiktok-video-info", "json"), e.DATA.get("tiktok-video-requested", "json")]);
    const building = !!requested && requested.at > Date.now() - COOLDOWN && (!info?.createdAt || Date.parse(info.createdAt) < requested.at);
    return NextResponse.json({ info: info ?? null, building, requestedAt: requested?.at ?? null }, { headers: { "Cache-Control": "no-store" } });
  }
  const video = await e.DATA.get("tiktok-video", "stream");
  if (!video) return NextResponse.json({ error: "Noch kein Video" }, { status: 404 });
  return new Response(video, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Disposition": 'inline; filename="courtedge-tiktok.mp4"',
      "Cache-Control": "no-store",
    },
  });
}

export async function POST() {
  const e = await env();
  if (!e?.DATA || !e.GH_DISPATCH_TOKEN) return NextResponse.json({ error: "Nicht eingerichtet" }, { status: 503 });
  const last = await e.DATA.get("tiktok-video-requested", "json");
  if (last?.at && last.at > Date.now() - COOLDOWN) {
    return NextResponse.json({ ok: false, reason: "Video wird schon gebaut – bitte ein paar Minuten warten." }, { status: 429 });
  }
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/tiktok-video.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${e.GH_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "courtedge-tiktok",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  if (!res.ok) return NextResponse.json({ ok: false, reason: `GitHub ${res.status}` }, { status: 502 });
  await e.DATA.put("tiktok-video-requested", JSON.stringify({ at: Date.now() }), { expirationTtl: 86400 });
  return NextResponse.json({ ok: true });
}
