/**
 * Daten für das CourtVision-Dashboard (Startseite), wie früher in app/page.tsx berechnet.
 * Auf Cloudflare baut die GitHub Action "ESPN-Daten" dieses Paket und legt es im KV-Speicher ab,
 * weil die Berechnung Hunderte ESPN-Anfragen braucht (Gratis-Tarif: max. 50 pro Aufruf).
 */
import { getDemoDashboardData } from "./demo-adapters";
import {
  getUpcomingGames,
  getGameForecasts,
  getPlayerSeasonStats,
  getTeamSeasonStats,
} from "./provider";
import type { DashboardData } from "./types";

export const DASHBOARD_SNAPSHOT_KEY = "dashboard-snapshot";

/** strict = true: Fehler werfen statt auf Demo-Daten auszuweichen (für die GitHub Action). */
export async function loadDashboardData(strict = false): Promise<DashboardData> {
  const data = await getDemoDashboardData();

  try {
    const upcomingGames = await getUpcomingGames();
    const [playerStats, teamStats] = await Promise.all([
      getPlayerSeasonStats(upcomingGames),
      getTeamSeasonStats(),
    ]);
    const forecasts = await getGameForecasts(upcomingGames, playerStats);

    data.games = upcomingGames;
    data.forecasts = forecasts;
    data.playerStats = playerStats;
    data.teamStats = teamStats;
    data.demoMode = false;
  } catch (error) {
    if (strict) throw error;
    console.error("NBA-Datenfehler:", error);
    data.games = [];
    data.forecasts = [];
    data.playerStats = [];
    data.teamStats = [];
    data.demoMode = true;
  }

  // Leere Felder (undefined) weglassen: macht das Paket deutlich kleiner.
  return JSON.parse(JSON.stringify(data));
}
