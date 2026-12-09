import { NextResponse } from "next/server";

import {
  getUpcomingGames,
  getGameForecasts,
  getPlayerSeasonStats,
  getTeamSeasonStats,
} from "@/lib/nba/provider";
import { buildAutoCandidates, describePick, selectSmartPicks } from "@/lib/nba/picks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Wird täglich vom Vercel-Cron aufgerufen (siehe vercel.json) und schickt
// die besten Tipps für die nächsten 24 Stunden per OneSignal-Push.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(request.url);
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET fehlt in Vercel." }, { status: 503 });
  }
  const authorized =
    request.headers.get("authorization") === `Bearer ${secret}` ||
    url.searchParams.get("key") === secret;
  if (!authorized) {
    return NextResponse.json({ error: "Nicht erlaubt" }, { status: 401 });
  }

  const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;
  const apiKey = process.env.ONESIGNAL_REST_API_KEY;
  if (!appId || !apiKey) {
    return NextResponse.json(
      { sent: false, reason: "OneSignal ist noch nicht eingerichtet (App-ID oder API-Key fehlt)." },
      { status: 503 }
    );
  }

  const now = Date.now();
  const games = (await getUpcomingGames()).filter((game) => {
    const start = game.date ? new Date(game.date).getTime() : NaN;
    return Number.isFinite(start) && start >= now - 60 * 60 * 1000 && start <= now + 24 * 60 * 60 * 1000;
  });

  if (!games.length) {
    return NextResponse.json({ sent: false, reason: "Keine Spiele in den nächsten 24 Stunden." });
  }

  const [players, teamStats] = await Promise.all([
    getPlayerSeasonStats(games),
    getTeamSeasonStats(),
  ]);
  const forecasts = await getGameForecasts(games, players);
  const picks = selectSmartPicks(buildAutoCandidates(games, forecasts, teamStats), {
    size: 3,
    maxPerGame: 1,
    minScore: 65,
  });

  if (!picks.length) {
    return NextResponse.json({ sent: false, reason: "Heute kein Tipp stark genug." });
  }

  const heading = `🏀 CourtVision: ${picks.length} Top-Tipps heute`;
  const content = picks.map((pick) => `• ${describePick(pick)} (${pick.score})`).join("\n");

  const response = await fetch("https://api.onesignal.com/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${apiKey}`,
    },
    body: JSON.stringify({
      app_id: appId,
      target_channel: "push",
      included_segments: ["Total Subscriptions"],
      headings: { en: heading, de: heading },
      contents: { en: content, de: content },
      url: url.origin,
    }),
  });

  const result = await response.json().catch(() => ({}));
  return NextResponse.json(
    { sent: response.ok, picks: picks.map((pick) => ({ tip: describePick(pick), score: pick.score })), onesignal: result },
    { status: response.ok ? 200 : 502 }
  );
}
