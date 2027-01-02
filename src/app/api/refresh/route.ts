import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Beim Öffnen der Seite: Sind die Daten älter als X, wird das passende Update bei GitHub gestartet.
 * GET  → nur nachschauen (läuft gerade / fertig um …)
 * POST → nachschauen und bei Bedarf starten
 */
const REPO = "kevinkartal1605-lab/courtedge";
const JOBS: Record<string, { workflow: string; maxAgeMin: number }> = {
  nba: { workflow: "espn-snapshot.yml", maxAgeMin: 10 }, // dauert nur ~20 s – Verletzungen so frisch wie möglich
  nhl: { workflow: "nhl-snapshot.yml", maxAgeMin: 60 },
  nfl: { workflow: "nfl-snapshot.yml", maxAgeMin: 60 },
  soccer: { workflow: "football-snapshot.yml", maxAgeMin: 180 }, // dauert lange und kostet viele Minuten
};

async function token(): Promise<string | undefined> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    return (env as Record<string, unknown>).GH_DISPATCH_TOKEN as string | undefined;
  } catch {
    return undefined;
  }
}

const headers = (t: string) => ({
  Authorization: `Bearer ${t}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "courtedge-refresh",
});

async function handle(request: Request, start: boolean) {
  const sport = new URL(request.url).searchParams.get("sport") ?? "";
  const job = JOBS[sport];
  if (!job) return NextResponse.json({ error: "Unbekannte Sportart" }, { status: 400 });
  const t = await token();
  if (!t) return NextResponse.json({ state: "unavailable" });

  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${job.workflow}/runs?per_page=1&exclude_pull_requests=true`, { headers: headers(t) });
  if (!res.ok) return NextResponse.json({ state: "unavailable", status: res.status });
  const run = ((await res.json()) as { workflow_runs?: { status: string; conclusion: string | null; updated_at: string; created_at: string }[] }).workflow_runs?.[0];

  if (run && run.status !== "completed") {
    return NextResponse.json({ state: "running", since: run.created_at, maxAgeMin: job.maxAgeMin });
  }
  const lastDone = run?.updated_at ?? null;
  const ageMin = lastDone ? (Date.now() - new Date(lastDone).getTime()) / 60000 : Infinity;
  if (!start || ageMin < job.maxAgeMin) {
    return NextResponse.json({ state: "fresh", updatedAt: lastDone, ageMin: Math.round(ageMin) });
  }
  const go = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${job.workflow}/dispatches`, {
    method: "POST",
    headers: { ...headers(t), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main" }),
  });
  return NextResponse.json({ state: go.ok ? "started" : "unavailable", updatedAt: lastDone });
}

export const GET = (r: Request) => handle(r, false);
export const POST = (r: Request) => handle(r, true);
