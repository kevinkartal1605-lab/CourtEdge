// Eigener Worker-Einstieg: die Next-App (OpenNext) + ein Zeitplan von Cloudflare,
// der die Daten-Updates bei GitHub anstößt. GitHubs eigener Zeitplan läuft zu unzuverlässig.
// @ts-ignore – Datei entsteht erst beim Build
import { default as handler } from "./.open-next/worker.js";

const REPO = "kevinkartal1605-lab/courtedge";

type Env = { GH_DISPATCH_TOKEN?: string };

/** Welche Pakete zu welcher (UTC-)Stunde neu gebaut werden */
function jobsFor(hour: number): string[] {
  const jobs: string[] = [];
  if (hour % 2 === 0) jobs.push("espn-snapshot.yml"); // NBA: alle 2 Std.
  if (hour % 4 === 1) jobs.push("nhl-snapshot.yml"); // Eishockey: alle 4 Std.
  if (hour % 6 === 3) jobs.push("nfl-snapshot.yml"); // NFL: alle 6 Std.
  if (hour % 8 === 5) jobs.push("football-snapshot.yml"); // Fußball: alle 8 Std. (dauert am längsten)
  return jobs;
}

export default {
  fetch: handler.fetch,
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    if (!env.GH_DISPATCH_TOKEN) return;
    const hour = new Date(event.scheduledTime).getUTCHours();
    ctx.waitUntil(Promise.all(jobsFor(hour).map((wf) =>
      fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${wf}/dispatches`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "courtedge-cron",
        },
        body: JSON.stringify({ ref: "main" }),
      }).then((r) => console.log(`${wf}: ${r.status}`)),
    )));
  },
};
