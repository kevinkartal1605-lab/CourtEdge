// Eigener Worker-Einstieg: die Next-App (OpenNext) + ein Zeitplan von Cloudflare,
// der die Daten-Updates bei GitHub anstößt. GitHubs eigener Zeitplan läuft zu unzuverlässig.
// @ts-ignore – Datei entsteht erst beim Build
import { default as handler } from "./.open-next/worker.js";
import { runInjuryCheck, runNotifications } from "./src/lib/favorites/notify";

const REPO = "kevinkartal1605-lab/courtedge";

type Env = { GH_DISPATCH_TOKEN?: string; DATA?: Parameters<typeof runNotifications>[0] };

/** Vor den NBA-Spielen (16–5 Uhr UTC): Verletzungen und Aufstellungen alle 10 Minuten (Lauf dauert ~20 s, 2 KV-Schreibvorgänge) */
const nbaRush = (hour: number) => hour >= 16 || hour <= 5;

async function dispatch(env: Env, wf: string) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${wf}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "courtedge-cron",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  console.log(`${wf}: ${r.status}`);
}

/** Welche Pakete zu welcher (UTC-)Stunde neu gebaut werden */
function jobsFor(hour: number): string[] {
  const jobs: string[] = [];
  // NBA: alle 2 Std.; von 16 bis 5 Uhr UTC läuft es alle 10 Min. über den 2-Minuten-Zeitplan (nbaRush)
  if (hour % 2 === 0 && !nbaRush(hour)) jobs.push("espn-snapshot.yml");
  if (hour % 4 === 1) jobs.push("nhl-snapshot.yml"); // Eishockey: alle 4 Std.
  if (hour % 6 === 3) jobs.push("nfl-snapshot.yml"); // NFL: alle 6 Std.
  if (hour % 8 === 5) jobs.push("football-snapshot.yml"); // Fußball: alle 8 Std. (dauert am längsten)
  // BB Int.: abends (16–23 Uhr UTC, Spielzeiten + Ergebnisse für die Auswertung) stündlich,
  // 9–15 Uhr UTC alle 2 Std. (NBL-Ergebnisse aus Australien), nachts gar nicht
  if (hour >= 16 || (hour >= 9 && hour % 2 === 1)) jobs.push("bbeu-snapshot.yml");
  return jobs;
}

export default {
  fetch: handler.fetch,
  async scheduled(event: { scheduledTime: number; cron: string }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    // Alle 2 Minuten: Benachrichtigungen für Favoriten
    if (event.cron === "*/2 * * * *") {
      if (env.DATA) ctx.waitUntil(runNotifications(env.DATA, event.scheduledTime).then((r) => console.log("Benachrichtigungen:", r)));
      const t = new Date(event.scheduledTime);
      if (env.GH_DISPATCH_TOKEN && nbaRush(t.getUTCHours()) && t.getUTCMinutes() % 10 === 0) ctx.waitUntil(dispatch(env, "espn-snapshot.yml"));
      return;
    }
    // Stündlich: Verletzungen der Favoriten
    if (env.DATA) ctx.waitUntil(runInjuryCheck(env.DATA).then((r) => console.log("Verletzungen:", r)));
    if (!env.GH_DISPATCH_TOKEN) return;
    const hour = new Date(event.scheduledTime).getUTCHours();
    ctx.waitUntil(Promise.all(jobsFor(hour).map((wf) => dispatch(env, wf))));
  },
};
