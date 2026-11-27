from pathlib import Path
import shutil

ROOT = Path("/workspaces/courtvision-nba")

def get(rel):
    p = ROOT / rel
    if not p.exists():
        raise SystemExit(f"Datei fehlt: {rel}")
    return p.read_text(encoding="utf-8")

def put(rel, before, after, label):
    count = before.count(label)
    if count != 1:
        raise SystemExit(f"Abbruch: {label!r} nicht eindeutig gefunden ({count}).")
    new = before.replace(label, after, 1)
    p = ROOT / rel
    backup = p.with_suffix(p.suffix + ".team-backup")
    if not backup.exists():
        shutil.copy2(p, backup)
    p.write_text(new, encoding="utf-8")
    print("Geändert:", rel)

# types.ts
rel = "src/lib/nba/types.ts"
s = get(rel)
old = """export interface DashboardData {
  games: NbaGame[];
  forecasts: GameForecast[];
  combinedPicks: CombinedPick[];
  performance: PerformanceSnapshot;
  demoMode: boolean;
  playerStats?: PlayerSeasonStat[];
}"""
new = """export interface TeamGameSummary {
  date: string;
  opponentId: string;
  opponentName: string;
  opponentAbbreviation: string;
  pointsScored: number;
  pointsAllowed: number;
  homeAway: "home" | "away";
  result: "W" | "L";
}

export interface TeamSeasonStat {
  team: Team;
  games: TeamGameSummary[];
  pointsScoredAverage: number;
  pointsAllowedAverage: number;
  homeAverage: number | null;
  awayAverage: number | null;
}

export interface DashboardData {
  games: NbaGame[];
  forecasts: GameForecast[];
  combinedPicks: CombinedPick[];
  performance: PerformanceSnapshot;
  demoMode: boolean;
  playerStats?: PlayerSeasonStat[];
  teamStats?: TeamSeasonStat[];
}"""
put(rel, s, new, old)

# provider.ts: Erweiterung der internen Team-Spielergebnisse
rel = "src/lib/nba/provider.ts"
s = get(rel)
if 'import type { TeamSeasonStat } from "./types";' not in s:
    s = 'import type { TeamSeasonStat } from "./types";\n' + s
old = """type TeamGameResult = {
  date: string;
  pointsScored: number;
  pointsAllowed: number;
  homeAway: "home" | "away";
};"""
new = """type TeamGameResult = {
  date: string;
  pointsScored: number;
  pointsAllowed: number;
  homeAway: "home" | "away";
  opponentId: string;
  opponentName: string;
  opponentAbbreviation: string;
};"""
put(rel, s, new, old)
s = get(rel)
old = """      return [{
        date: String(event.date ?? competition.date ?? ""),
        pointsScored,
        pointsAllowed,
        homeAway: own.homeAway === "home" ? "home" as const : "away" as const,
      }];"""
new = """      return [{
        date: String(event.date ?? competition.date ?? ""),
        pointsScored,
        pointsAllowed,
        homeAway: own.homeAway === "home" ? "home" as const : "away" as const,
        opponentId: String(opponent.team?.id ?? ""),
        opponentName: String(opponent.team?.displayName ?? opponent.team?.name ?? opponent.team?.abbreviation ?? "Unbekannt"),
        opponentAbbreviation: String(opponent.team?.abbreviation ?? ""),
      }];"""
put(rel, s, new, old)
s = get(rel)
anchor = "async function createTeamPointsProjection(\n  team: Team,"
fn = """export async function getTeamSeasonStats(): Promise<TeamSeasonStat[]> {
  return getCached("all-team-season-stats", 30 * 60 * 1000, async () => {
    const data = await fetchJson(`${API}/teams?limit=100`);
    const rawTeams = asArray(data?.sports?.[0]?.leagues?.[0]?.teams);
    const teams: Team[] = rawTeams.flatMap((entry: any) => {
      const item = entry?.team;
      if (!item?.id || !item?.abbreviation) return [];
      return [{
        id: String(item.id),
        abbreviation: String(item.abbreviation),
        name: String(item.displayName ?? item.name ?? item.abbreviation),
        city: String(item.location ?? ""),
      }];
    });

    const loaded = await mapWithLimit(teams, 6, async (team: Team) => {
      const analysis = await getTeamScheduleAnalysis(team);
      if (!analysis) return null;
      return {
        team,
        games: analysis.games.map((game) => ({
          date: game.date,
          opponentId: game.opponentId,
          opponentName: game.opponentName,
          opponentAbbreviation: game.opponentAbbreviation,
          pointsScored: game.pointsScored,
          pointsAllowed: game.pointsAllowed,
          homeAway: game.homeAway,
          result: game.pointsScored > game.pointsAllowed ? "W" as const : "L" as const,
        })),
        pointsScoredAverage: analysis.pointsScoredAverage,
        pointsAllowedAverage: analysis.pointsAllowedAverage,
        homeAverage: analysis.homeAverage,
        awayAverage: analysis.awayAverage,
      };
    });
    return loaded.filter((item): item is NonNullable<typeof item> => item !== null);
  });
}

async function createTeamPointsProjection(
  team: Team,"""
put(rel, s, fn, anchor)

# page.tsx
rel = "src/app/page.tsx"
s = get(rel)
old = """  getPlayerSeasonStats,
} from "@/lib/nba/provider";"""
new = """  getPlayerSeasonStats,
  getTeamSeasonStats,
} from "@/lib/nba/provider";"""
put(rel, s, new, old)
s = get(rel)
old = "    const playerStats = await getPlayerSeasonStats(upcomingGames);"
new = """    const [playerStats, teamStats] = await Promise.all([
      getPlayerSeasonStats(upcomingGames),
      getTeamSeasonStats(),
    ]);"""
put(rel, s, new, old)
s = get(rel)
put(rel, s, "    data.teamStats = teamStats;\n    data.demoMode = false;", "    data.demoMode = false;")
s = get(rel)
put(rel, s, "    data.teamStats = [];\n    data.demoMode = true;", "    data.demoMode = true;")

# Dashboard: Typ import
rel = "src/components/courtvision/CourtVisionDashboard.tsx"
s = get(rel)
old = "  PlayerGameStat,\n} from \"../../lib/nba/types\";"
new = "  PlayerGameStat,\n  TeamSeasonStat,\n} from \"../../lib/nba/types\";"
put(rel, s, new, old)

# Team UI component
s = get(rel)
component = """
function TeamStatistics({ teams }: { teams: TeamSeasonStat[] }) {
  const [selectedId, setSelectedId] = useState("");
  const selected = teams.find((item) => item.team.id === selectedId);

  if (selected) {
    return (
      <div className={styles.teamStatsRoot}>
        <button type="button" onClick={() => setSelectedId("")} className={styles.profileBack}>
          <ArrowLeft size={17} /> Zurück zur Teamübersicht
        </button>
        <div className={styles.profileHeader}>
          <div className={styles.teamProfileLogo}><TeamLogo abbreviation={selected.team.abbreviation} size={92} /></div>
          <div className={styles.profileHeaderInfo}>
            <span className={styles.sectionEyebrow}>NBA TEAM PROFILE</span>
            <h2>{selected.team.name}</h2>
            <span className={styles.profileTeam}>{selected.team.abbreviation}</span>
            <p>{selected.games.length} zuletzt erfasste Spiele</p>
          </div>
        </div>
        <div className={styles.profileStatsGrid}>
          {[
            { label: "Punkte erzielt / Spiel", value: selected.pointsScoredAverage },
            { label: "Punkte zugelassen / Spiel", value: selected.pointsAllowedAverage },
            { label: "Heim-Punkte / Spiel", value: selected.homeAverage },
            { label: "Auswärts-Punkte / Spiel", value: selected.awayAverage },
          ].map((item) => (
            <div className={styles.profileStatCard} key={item.label}>
              <span>{item.label}</span><strong>{item.value == null ? "–" : valueText(item.value)}</strong>
            </div>
          ))}
        </div>
        <div className={styles.profilePanel}>
          <div className={styles.profilePanelHeader}>
            <div><span className={styles.sectionEyebrow}>ERGEBNISSE</span><h3>Letzte Spiele</h3></div>
          </div>
          <div className={styles.teamResultsList}>
            {selected.games.map((game, index) => (
              <div className={styles.teamResultRow} key={`${game.date}-${game.opponentId}-${index}`}>
                <div className={styles.teamResultDate}>
                  {game.date ? new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" }).format(new Date(game.date)) : "–"}
                </div>
                <div className={styles.teamResultOpponent}>
                  <TeamLogo abbreviation={game.opponentAbbreviation} size={29} />
                  <div><strong>{game.opponentName}</strong><span>{game.homeAway === "home" ? "Heimspiel" : "Auswärtsspiel"}</span></div>
                </div>
                <div className={styles.teamResultScore}>
                  <strong>{game.pointsScored} : {game.pointsAllowed}</strong>
                  <span className={game.result === "W" ? styles.teamWin : styles.teamLoss}>{game.result === "W" ? "Sieg" : "Niederlage"}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.teamStatsGrid}>
      {teams.map((item) => (
        <button type="button" key={item.team.id} className={styles.teamStatsCard} onClick={() => setSelectedId(item.team.id)}>
          <div className={styles.teamStatsCardTop}>
            <TeamLogo abbreviation={item.team.abbreviation} size={54} />
            <ChevronRight size={18} />
          </div>
          <strong className={styles.teamStatsName}>{item.team.name}</strong>
          <span className={styles.teamStatsAbbr}>{item.team.abbreviation}</span>
          <div className={styles.teamStatsNumbers}>
            <div><span>Erzielt</span><b>{valueText(item.pointsScoredAverage)}</b></div>
            <div><span>Zugelassen</span><b>{valueText(item.pointsAllowedAverage)}</b></div>
          </div>
          <span className={styles.teamStatsGames}>{item.games.length} Spiele ausgewertet</span>
        </button>
      ))}
    </div>
  );
}

"""
put(rel, s, component + "/* MAIN DASHBOARD */", "/* MAIN DASHBOARD */")
s = get(rel)
old = """          {activeView === "statistics" && (
            <section className={styles.fullView}>
              <div className={styles.viewHeading}>
                <div>
                  <span className={styles.sectionEyebrow}>DATEN & AUSWERTUNG</span>
                  <h2>Spielerstatistiken</h2>
                  <p>Saisonwerte als Grundlage für die Spieler-Schätzungen.</p>
                </div>
              </div>
              {playerStats.length > 0 ? (
                <PlayerStatsTable players={playerStats} />
              ) : (
                <EmptyState title="Noch keine Spielerstatistiken" description="Sobald die NBA-Daten verfügbar sind, erscheinen sie hier." />
              )}
            </section>
          )}"""
new = """          {activeView === "statistics" && (
            <section className={styles.fullView}>
              <div className={styles.viewHeading}>
                <div>
                  <span className={styles.sectionEyebrow}>NBA · TEAMANALYSE</span>
                  <h2>Teamstatistiken</h2>
                  <p>Alle Teams, Punktedurchschnitte und Ergebnisse der letzten Spiele.</p>
                </div>
              </div>
              {data.teamStats && data.teamStats.length > 0 ? (
                <TeamStatistics teams={data.teamStats} />
              ) : (
                <EmptyState title="Noch keine Teamstatistiken" description="Die Teamdaten konnten aktuell nicht geladen werden. Bitte später erneut versuchen." />
              )}
            </section>
          )}"""
put(rel, s, new, old)

# CSS
rel = "src/components/courtvision/CourtVisionDashboard.module.css"
s = get(rel)
if "/* TEAM STATISTICS */" not in s:
    css = """

/* TEAM STATISTICS */
.teamStatsRoot { display: grid; gap: 14px; min-width: 0; }
.teamStatsGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; min-width: 0; }
.teamStatsCard { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; padding: 15px; border: 1px solid var(--cv-border); border-radius: 15px; background: var(--cv-card); color: var(--cv-text); text-align: left; cursor: pointer; }
.teamStatsCardTop { display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 10px; }
.teamStatsName { font-size: 13px; line-height: 1.35; }
.teamStatsAbbr, .teamStatsGames { margin-top: 4px; color: var(--cv-muted); font-size: 10px; }
.teamStatsNumbers { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; margin-top: 14px; padding-top: 11px; border-top: 1px solid var(--cv-border); }
.teamStatsNumbers div { display: flex; flex-direction: column; gap: 4px; }
.teamStatsNumbers span { color: var(--cv-muted); font-size: 9px; }
.teamStatsNumbers b { font-size: 17px; }
.teamProfileLogo { display: grid; place-items: center; width: 112px; height: 112px; flex-shrink: 0; border-radius: 18px; background: var(--cv-green-light); }
.teamResultsList { display: grid; }
.teamResultRow { display: grid; grid-template-columns: 76px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 12px 2px; border-bottom: 1px solid var(--cv-border); }
.teamResultDate, .teamResultOpponent span, .teamResultScore span { color: var(--cv-muted); font-size: 10px; }
.teamResultOpponent { display: flex; align-items: center; gap: 9px; min-width: 0; }
.teamResultOpponent > div, .teamResultScore { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.teamResultOpponent strong { overflow: hidden; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.teamResultScore { align-items: flex-end; white-space: nowrap; }
.teamResultScore strong { font-size: 14px; }
.teamWin { color: #27834a !important; font-weight: 700; }
.teamLoss { color: #b65b50 !important; font-weight: 700; }
@media (max-width: 900px) { .teamStatsGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) {
  .teamStatsGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .teamStatsCard { padding: 11px; }
  .teamProfileLogo { width: 76px; height: 76px; }
  .teamResultRow { grid-template-columns: 54px minmax(0, 1fr) auto; gap: 7px; }
  .teamResultScore strong { font-size: 12px; }
}
"""
    backup = (ROOT / rel).with_suffix(".module.css.team-backup")
    if not backup.exists():
        shutil.copy2(ROOT / rel, backup)
    (ROOT / rel).write_text(s + css, encoding="utf-8")
    print("Geändert:", rel)

print("\nPatch fertig. Im Projektordner jetzt ausführen: npm run build")
print("Bei Fehlern bitte die Fehlermeldung senden. Erst nach erfolgreichem Build committen.")
