
import CourtVisionDashboard from "@/components/courtvision/CourtVisionDashboard";
import { getDemoDashboardData } from "@/lib/nba/demo-adapters";
import {
  getUpcomingGames,
  getGameForecasts,
  getPlayerSeasonStats,
  getTeamSeasonStats,
} from "@/lib/nba/provider";

// Startseite samt Prognosen höchstens alle 10 Minuten neu berechnen (ISR).
// Dazwischen liefert Vercel die fertige Seite aus, ohne Rechenzeit zu verbrauchen.
// Live-Spielstände kommen separat über /api/live und bleiben aktuell.
export const revalidate = 600;

export default async function HomePage() {
  const data = await getDemoDashboardData();

  try {
    // 1. Zuerst die anstehenden Spiele laden.
    const upcomingGames = await getUpcomingGames();

    // 2. Danach die Kader der beteiligten Teams laden.
    const [playerStats, teamStats] = await Promise.all([
      getPlayerSeasonStats(upcomingGames),
      getTeamSeasonStats(),
    ]);

    // 3. Anschließend die verfügbaren Spielerprognosen berechnen.
    const forecasts = await getGameForecasts(
      upcomingGames,
      playerStats
    );

    data.games = upcomingGames;
    data.forecasts = forecasts;

    data.playerStats = playerStats;
    data.teamStats = teamStats;
    data.demoMode = false;

    console.log("NBA-Spiele:", upcomingGames.length);
    console.log("Spieler im Kader:", playerStats.length);

    console.log(
      "Spieler mit Prognose:",
      forecasts.reduce(
        (total, forecast) =>
          total + forecast.playerProjections.length,
        0
      )
    );

    console.log(
      "Spieler ohne ausreichende Prognosedaten:",
      Math.max(
        0,
        playerStats.length -
          forecasts.reduce(
            (total, forecast) =>
              total + forecast.playerProjections.length,
            0
          )
      )
    );
  } catch (error) {
    console.error("NBA-Datenfehler:", error);

    data.games = [];
    data.forecasts = [];
    data.playerStats = [];
    data.teamStats = [];
    data.demoMode = true;
  }

  return <CourtVisionDashboard data={data} />;
}
