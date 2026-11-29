
"use client";

import { useMemo, useState, useEffect } from "react";
import {
  Activity,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Info,
  LayoutDashboard,
  Layers3,
  Search,
  TrendingUp,
  Users,
  Trophy,
  ChevronRight,
  ChevronDown,
  ArrowLeft,
  UserRound,
  Undo2,
  BrainCircuit,
  Radio,
  Swords,
} from "lucide-react";

import type {
  DashboardData,
  GameForecast,
  NbaGame,
  PlayerProjection,
  PlayerSeasonStat,
  PlayerGameStat,
  TeamSeasonStat,
} from "../../lib/nba/types";

import styles from "./CourtVisionDashboard.module.css";
import CombinedPicks, { type Pick } from "./CombinedPicks";
import BilanzPanel from "./BilanzPanel";
import LiveCenter, { LiveBoxscore, useLiveScoreboard } from "./LiveCenter";
import Matchups from "./Matchups";
import OddsPanel from "@/app/edge-lab/OddsPanel";

type View = "overview" | "live" | "matchups" | "combined" | "statistics" | "players" | "slips";

const NAV_ITEMS = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "live", label: "Live", icon: Radio },
  { id: "matchups", label: "Begegnungen", icon: Swords },
  { id: "players", label: "Spieler", icon: Users },
  { id: "statistics", label: "Teams", icon: BarChart3 },
  { id: "combined", label: "Kombis", icon: Layers3 },
  { id: "slips", label: "Scheine", icon: Trophy },
] as const;

const TEAM_LOGO_CODES: Record<string, string> = {
  ATL: "atl", BOS: "bos", BKN: "bkn", CHA: "cha", CHI: "chi",
  CLE: "cle", DAL: "dal", DEN: "den", DET: "det", GSW: "gs",
  HOU: "hou", IND: "ind", LAC: "lac", LAL: "lal", MEM: "mem",
  MIA: "mia", MIL: "mil", MIN: "min", NOP: "no", NYK: "ny",
  OKC: "okc", ORL: "orl", PHI: "phi", PHX: "phx", POR: "por",
  SAC: "sac", SAS: "sa", TOR: "tor", UTA: "utah", WAS: "was",
};

function getTeamLogo(abbreviation: string): string {
  const code =
    TEAM_LOGO_CODES[abbreviation.toUpperCase()] ??
    abbreviation.toLowerCase();

  return `https://a.espncdn.com/i/teamlogos/nba/500/${code}.png`;
}

const TEAM_NAME_CODES: Record<string, string> = {
  "atlanta hawks": "ATL", "boston celtics": "BOS", "brooklyn nets": "BKN", "charlotte hornets": "CHA",
  "chicago bulls": "CHI", "cleveland cavaliers": "CLE", "dallas mavericks": "DAL", "denver nuggets": "DEN",
  "detroit pistons": "DET", "golden state warriors": "GSW", "houston rockets": "HOU", "indiana pacers": "IND",
  "la clippers": "LAC", "los angeles clippers": "LAC", "los angeles lakers": "LAL", "memphis grizzlies": "MEM",
  "miami heat": "MIA", "milwaukee bucks": "MIL", "minnesota timberwolves": "MIN", "new orleans pelicans": "NOP",
  "new york knicks": "NYK", "oklahoma city thunder": "OKC", "orlando magic": "ORL", "philadelphia 76ers": "PHI",
  "phoenix suns": "PHX", "portland trail blazers": "POR", "sacramento kings": "SAC", "san antonio spurs": "SAS",
  "toronto raptors": "TOR", "utah jazz": "UTA", "washington wizards": "WAS",
};

function resolveTeamAbbreviation(abbreviation?: string, opponentName?: string): string {
  const raw = String(abbreviation ?? "").trim().toUpperCase();
  if (TEAM_LOGO_CODES[raw]) return raw;
  const name = String(opponentName ?? "").trim().toLowerCase();
  const normalizedName = name
    .replace(/^(?:vs\.?|at|@)\s*/i, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (TEAM_NAME_CODES[normalizedName]) return TEAM_NAME_CODES[normalizedName];

  const abbreviationMatch = normalizedName.toUpperCase().match(/\b(ATL|BOS|BKN|CHA|CHI|CLE|DAL|DEN|DET|GSW|HOU|IND|LAC|LAL|MEM|MIA|MIL|MIN|NOP|NYK|OKC|ORL|PHI|PHX|POR|SAC|SAS|TOR|UTA|WAS)\b/);
  if (abbreviationMatch) return abbreviationMatch[1];

  const matchingTeam = Object.entries(TEAM_NAME_CODES).find(([teamName]) => normalizedName.includes(teamName));
  return matchingTeam?.[1] ?? raw;
}

function getPlayerImage(playerId: string): string {
  return `https://a.espncdn.com/i/headshots/nba/players/full/${playerId}.png`;
}

function formatGameDateTime(value?: string): string {
  if (!value) return "Spielzeit nicht verfügbar";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Spielzeit nicht verfügbar";
  }

  return (
    new Intl.DateTimeFormat("de-DE", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Berlin",
    }).format(date) + " Uhr"
  );
}

function valueText(value: number): string {
  return Number(value).toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function optionalValue(value?: number): string {
  return value === undefined || value === null
    ? "–"
    : valueText(value);
}

function percentValue(value?: number): string {
  if (
    value === undefined ||
    value === null ||
    !Number.isFinite(value)
  ) {
    return "–";
  }

  const normalized =
    value >= 0 && value <= 1 ? value * 100 : value;

  return `${normalized.toLocaleString("de-DE", {
    maximumFractionDigits: 1,
  })}%`;
}

function shortDate(date: string): string {
  if (!date) return "–";

  return date.replace(
    /^(\d{1,2})\.(\d{1,2})\.20(\d{2})$/,
    "$1.$2.$3"
  );
}

function shootingLine(
  made?: number,
  attempted?: number
): string {
  if (made === undefined || attempted === undefined) {
    return "–";
  }

  return `${valueText(made)} / ${valueText(attempted)}`;
}

function shootingPercentage(
  made?: number,
  attempted?: number,
  supplied?: number
): string {
  if (
    made !== undefined &&
    attempted !== undefined &&
    attempted > 0
  ) {
    return `${((made / attempted) * 100).toLocaleString("de-DE", {
      maximumFractionDigits: 1,
    })}%`;
  }

  return percentValue(supplied);
}

function TeamLogo({
  abbreviation,
  size = 42,
}: {
  abbreviation: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        display: "grid",
        placeItems: "center",
      }}
    >
      {failed ? (
        <strong style={{ fontSize: size * 0.3 }}>
          {abbreviation}
        </strong>
      ) : (
        <img
          src={getTeamLogo(abbreviation)}
          alt={`${abbreviation} Logo`}
          loading="lazy"
          onError={() => setFailed(true)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
          }}
        />
      )}
    </div>
  );
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyIcon}>
        <CircleDot size={19} />
      </div>
      <h3 className={styles.emptyTitle}>{title}</h3>
      <p className={styles.emptyText}>{description}</p>
    </div>
  );
}

function Navigation({
  activeView,
  onChange,
}: {
  activeView: View;
  onChange: (view: View) => void;
}) {
  return (
    <nav className={styles.nav} aria-label="Dashboard-Navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeView === item.id;

        return (
          <button
            key={item.id}
            type="button"
            className={`${styles.navButton} ${
              active ? styles.navButtonActive : ""
            }`}
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(item.id)}
          >
            <Icon size={18} strokeWidth={1.9} />
            <span>{item.label}</span>
          </button>
        );
      })}
      <a href="/edge-lab" className={styles.navButton} style={{ textDecoration: "none", marginTop: 8, borderColor: "rgba(233,183,93,.35)", background: "rgba(233,183,93,.10)", color: "#f4d49a" }}>
        <BrainCircuit size={18} strokeWidth={1.9} />
        <span>Neue Analyse (Lab)</span>
      </a>
    </nav>
  );
}

function MatchupStrip({
  games,
  selectedGameId,
  onSelect,
}: {
  games: NbaGame[];
  selectedGameId: string;
  onSelect: (id: string) => void;
}) {
  const live = useLiveScoreboard(games.length > 0);
  if (games.length === 0) return null;

  return (
    <section className={styles.matchupStripSection}>
      <div className={styles.stripHeading}>
        <div>
          <span className={styles.stripEyebrow}>NBA SPIELTAG</span>
          <h2>Alle Begegnungen</h2>
        </div>
        <span className={styles.stripCount}>
          {games.length} Spiele
        </span>
      </div>

      <div className={styles.matchupStrip}>
        {games.map((game) => {
          const active = game.id === selectedGameId;
          const liveGame = live[game.id];
          const isLive = liveGame?.state === "in";
          const isFinal = liveGame?.state === "post";
          const awayScore = liveGame?.teams.find((t) => t.abbreviation === game.awayTeam.abbreviation.toUpperCase() || t.homeAway === "away")?.score;
          const homeScore = liveGame?.teams.find((t) => t.abbreviation === game.homeTeam.abbreviation.toUpperCase() || t.homeAway === "home")?.score;
          const showScore = (isLive || isFinal) && awayScore !== undefined && homeScore !== undefined;

          return (
            <button
              key={game.id}
              type="button"
              className={`${styles.matchupTile} ${
                active ? styles.matchupTileActive : ""
              }`}
              onClick={() => onSelect(game.id)}
            >
              <span
                className={styles.tileTeam}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                }}
              >
                <TeamLogo
                  abbreviation={game.awayTeam.abbreviation}
                  size={27}
                />
                {game.awayTeam.abbreviation}
              </span>

              {showScore ? (
                <span className={styles.tileVs} style={{ fontSize: 17, fontWeight: 900, color: "inherit", letterSpacing: 0.5 }}>
                  <span style={{ opacity: (awayScore as number) >= (homeScore as number) ? 1 : 0.55 }}>{awayScore}</span>
                  <span style={{ opacity: 0.5, margin: "0 4px" }}>:</span>
                  <span style={{ opacity: (homeScore as number) >= (awayScore as number) ? 1 : 0.55 }}>{homeScore}</span>
                </span>
              ) : (
                <span className={styles.tileVs}>VS</span>
              )}

              <span
                className={styles.tileTeam}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                }}
              >
                <TeamLogo
                  abbreviation={game.homeTeam.abbreviation}
                  size={27}
                />
                {game.homeTeam.abbreviation}
              </span>

              <span className={styles.tileNames}>
                {game.awayTeam.name} · {game.homeTeam.name}
              </span>

              <span
                style={{
                  display: "block",
                  marginTop: 8,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                <CalendarDays
                  size={13}
                  style={{
                    display: "inline",
                    verticalAlign: "middle",
                    marginRight: 5,
                  }}
                />
                {formatGameDateTime(game.date)}
              </span>

              <span className={styles.tileStatus} style={isLive ? { color: "#ff6b6b", fontWeight: 800 } : undefined}>
                {isLive
                  ? `● LIVE · ${liveGame?.detail ?? ""}`
                  : isFinal
                    ? "BEENDET"
                    : game.status === "live"
                  ? "LIVE"
                  : game.status === "completed"
                    ? "BEENDET"
                    : active
                      ? "Ausgewählt"
                      : "Spiel ansehen"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function TeamIdentity({
  team,
  label,
}: {
  team: NbaGame["homeTeam"];
  label: string;
}) {
  return (
    <div className={styles.teamIdentity}>
      <div className={styles.teamLogoPlaceholder}>
        <TeamLogo abbreviation={team.abbreviation} size={62} />
      </div>

      <div className={styles.teamIdentityText}>
        <span className={styles.teamSideLabel}>{label}</span>
        <strong>{team.name}</strong>
        <span>{team.city}</span>
      </div>
    </div>
  );
}

function WinProbability({
  forecast,
  game,
}: {
  forecast?: GameForecast;
  game: NbaGame;
}) {
  const homeProbability = forecast
    ? Math.max(
        0,
        Math.min(
          100,
          forecast.homeWinProbability <= 1
            ? forecast.homeWinProbability * 100
            : forecast.homeWinProbability
        )
      )
    : 0;

  const awayProbability = forecast
    ? Math.max(
        0,
        Math.min(
          100,
          forecast.awayWinProbability <= 1
            ? forecast.awayWinProbability * 100
            : forecast.awayWinProbability
        )
      )
    : 0;

  return (
    <section className={styles.probabilityCard}>
      <div className={styles.cardSectionHeading}>
        <div className={styles.headingIcon}>
          <Activity size={18} />
        </div>
        <div>
          <h3>Siegwahrscheinlichkeit</h3>
          <span>ESPN-Spielprognose</span>
        </div>
      </div>

      {forecast ? (
        <>
          <div className={styles.probabilityNumbers}>
            <div>
              <span>{game.awayTeam.abbreviation}</span>
              <strong>
                {percentValue(forecast.awayWinProbability)}
              </strong>
            </div>

            <div>
              <span>{game.homeTeam.abbreviation}</span>
              <strong>
                {percentValue(forecast.homeWinProbability)}
              </strong>
            </div>
          </div>

          <div className={styles.probabilityBar}>
            <span
              className={styles.probabilityAway}
              style={{ width: `${awayProbability}%` }}
            />
            <span
              className={styles.probabilityHome}
              style={{ width: `${homeProbability}%` }}
            />
          </div>

          <div className={styles.probabilityLegend}>
            <span>
              <i className={styles.legendAway} />
              {game.awayTeam.name}
            </span>
            <span>
              <i className={styles.legendHome} />
              {game.homeTeam.name}
            </span>
          </div>
        </>
      ) : (
        <div className={styles.noForecast}>
          Für dieses Spiel liegt aktuell keine ESPN-Siegprognose vor.
        </div>
      )}
    </section>
  );
}

function TeamPointsPanel({
  game,
  forecast,
}: {
  game: NbaGame;
  forecast?: GameForecast;
}) {
  const projections = forecast?.teamPointsProjections ?? [];

  const home = projections.find(
    (item) =>
      item.teamAbbreviation.toUpperCase() ===
      game.homeTeam.abbreviation.toUpperCase()
  );

  const away = projections.find(
    (item) =>
      item.teamAbbreviation.toUpperCase() ===
      game.awayTeam.abbreviation.toUpperCase()
  );

  const complete = home !== undefined && away !== undefined;

  if (!complete) {
    return (
      <section className={styles.probabilityCard}>
        <div className={styles.cardSectionHeading}>
          <div className={styles.headingIcon}>
            <BarChart3 size={18} />
          </div>
          <div>
            <h3>Team-Punkte-Prognose</h3>
            <span>Erwartete Punkte beider Mannschaften</span>
          </div>
        </div>

        <div className={styles.noForecast}>
          Für beide Teams liegen noch keine ausreichenden Daten für
          eine vollständige Punkte-Prognose vor.
        </div>
      </section>
    );
  }

  const total = home.projectedPoints + away.projectedPoints;
  const margin = home.projectedPoints - away.projectedPoints;

  return (
    <section className={styles.probabilityCard}>
      <div className={styles.cardSectionHeading}>
        <div className={styles.headingIcon}>
          <BarChart3 size={18} />
        </div>
        <div>
          <h3>Team-Punkte-Prognose</h3>
          <span>Erwartete Punkte beider Mannschaften</span>
        </div>
      </div>

      <div className={styles.probabilityNumbers}>
        <div>
          <span>{game.awayTeam.abbreviation} · Auswärts</span>
          <strong>{valueText(away.projectedPoints)}</strong>
        </div>

        <div>
          <span>{game.homeTeam.abbreviation} · Heim</span>
          <strong>{valueText(home.projectedPoints)}</strong>
        </div>
      </div>

      <div className={styles.profileStatsGrid}>
        <div className={styles.profileStatCard}>
          <span>Erwartete Gesamtpunkte</span>
          <strong>{valueText(total)}</strong>
        </div>

        <div className={styles.profileStatCard}>
          <span>Heimteam-Differenz</span>
          <strong>
            {margin > 0 ? "+" : ""}
            {valueText(margin)}
          </strong>
        </div>
      </div>

      <div className={styles.dataNote}>
        <Info size={14} />
        <span>
          Berechnung anhand der letzten Teamspiele, erzielter und
          zugelassener Punkte sowie Heim- und Auswärtswerten.
          Statistische Schätzung, keine garantierte Spielpunktzahl.
        </span>
      </div>
    </section>
  );
}

/* SPIELER-PROGNOSE */

function Projection({
  projection,
}: {
  projection: PlayerProjection;
}) {
  const [expanded, setExpanded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const qualityLabel =
    projection.dataQuality === "high"
      ? "Hoch"
      : projection.dataQuality === "medium"
        ? "Mittel"
        : "Niedrig";

  const qualityColor =
    projection.dataQuality === "high"
      ? "#27834b"
      : projection.dataQuality === "medium"
        ? "#b7791f"
        : "#c04444";

  const defenseAdjustment =
    projection.opponentDefenseFactor !== undefined
      ? (projection.opponentDefenseFactor - 1) * 100
      : null;

  return (
    <article className={styles.playerCard}>
      <button
        type="button"
        className={styles.playerCardButton}
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
      >
        <div className={styles.playerIdentity}>
          <div
            className={styles.playerAvatar}
            style={{
              position: "relative",
              overflow: "hidden",
            }}
          >
            {!imageFailed && (
              <img
                src={getPlayerImage(projection.id)}
                alt={projection.playerName}
                loading="lazy"
                onError={() => setImageFailed(true)}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "top center",
                }}
              />
            )}

            {imageFailed && <Users size={21} />}
          </div>

          <div className={styles.playerIdentityText}>
            <strong>{projection.playerName}</strong>
            <span>{projection.teamAbbreviation}</span>
            {projection.injury && projection.injury.status !== "AVAILABLE" && (
              <small style={{ color: projection.injury.status === "OUT" ? "#c04444" : "#b7791f", fontWeight: 800 }}>
                {projection.injury.status}{projection.injury.reason ? ` · ${projection.injury.reason}` : ""}
              </small>
            )}
            <small>
              Saison {valueText(projection.seasonAverage)} PPG ·
              Letzte 15 {valueText(projection.last15Average)} PPG
            </small>
          </div>
        </div>

        <div className={styles.playerProjection}>
          <span>Prognose</span>
          <strong>{valueText(projection.pointsLine)}</strong>
          <small>Punkte</small>
        </div>

        <ChevronDown
          className={`${styles.expandIcon} ${
            expanded ? styles.expandIconOpen : ""
          }`}
          size={18}
        />
      </button>

      {expanded && (
        <div className={styles.playerExpanded}>
          <div className={styles.playerMetricGrid}>
            <div className={styles.playerMetric}>
              <span>PTS</span>
              <strong>{valueText(projection.last15Average)}</strong>
              <small>Letzte 15 Spiele</small>
            </div>

            <div className={styles.playerMetric}>
              <span>REB</span>
              <strong>{valueText(projection.reboundsLast15Average)}</strong>
              <small>Letzte 15 Spiele</small>
            </div>

            <div className={styles.playerMetric}>
              <span>AST</span>
              <strong>{valueText(projection.assistsLast15Average)}</strong>
              <small>Letzte 15 Spiele</small>
            </div>
          </div>

          <div className={styles.playerComparison}>
            <h4>Punkteentwicklung</h4>
            <div><span>Saison-Durchschnitt</span><strong>{valueText(projection.seasonAverage)}</strong></div>
            <div><span>Letzte 5 Spiele</span><strong>{valueText(projection.last5Average)}</strong></div>
            <div><span>Letzte 10 Spiele</span><strong>{valueText(projection.last10Average)}</strong></div>
            <div><span>Letzte 15 Spiele</span><strong>{valueText(projection.last15Average)}</strong></div>
          </div>

          <div className={styles.playerComparison}>
            <h4>Spielzeit und Einsatz</h4>
            <div><span>Minuten pro Spiel</span><strong>{valueText(projection.minutesPerGame)}</strong></div>
            <div><span>Erwartete Minuten</span><strong>{valueText(projection.expectedMinutes)}</strong></div>
            <div><span>Absolvierte Spiele</span><strong>{projection.gamesPlayed}</strong></div>
            <div><span>Verwendete Spiele</span><strong>{projection.last15Games}</strong></div>
          </div>

          <div className={styles.playerComparison}>
            <h4>Gegner-Analyse</h4>
            <div><span>Gegner zugelassene Punkte</span><strong>{optionalValue(projection.opponentPointsAllowedAverage)}</strong></div>
            <div>
              <span>Defensiver Anpassungsfaktor</span>
              <strong>
                {defenseAdjustment === null ? "–" : `${defenseAdjustment > 0 ? "+" : ""}${valueText(defenseAdjustment)}%`}
              </strong>
            </div>
            <p className={styles.dataNote}>
              Ein positiver Anpassungswert bedeutet ein rechnerisch günstigeres Scoring-Umfeld. Ein negativer Wert bedeutet ein schwierigeres Umfeld.
            </p>
          </div>

          <div className={styles.playerComparison}>
            <h4>Prognosequalität</h4>
            <div><span>Datenqualität</span><strong style={{ color: qualityColor }}>{qualityLabel}</strong></div>
            <div><span>Geschätzte Unsicherheit</span><strong>±{valueText(projection.uncertaintyRange)} Punkte</strong></div>
            <p className={styles.dataNote}>
              Die Unsicherheit ist eine modellbasierte Orientierung und kein statistisch kalibriertes Konfidenzintervall.
            </p>
          </div>

          <div className={styles.playerComparison}>
            <h4>Vergleich Saison / letzte Spiele</h4>
            <div><span>Punkte</span><strong>{valueText(projection.seasonAverage)} / {valueText(projection.last15Average)}</strong></div>
            <div><span>Rebounds</span><strong>{valueText(projection.reboundsSeasonAverage)} / {valueText(projection.reboundsLast15Average)}</strong></div>
            <div><span>Assists</span><strong>{valueText(projection.assistsSeasonAverage)} / {valueText(projection.assistsLast15Average)}</strong></div>
          </div>

          <div className={styles.trendLine}>
            <TrendingUp size={16} />
            <strong>
              Trend: {projection.trend === "up" ? "Steigend" : projection.trend === "down" ? "Fallend" : "Stabil"}
            </strong>
          </div>

          <h4 className={styles.recentGamesTitle}>Letzte Spiele</h4>

          {projection.recentGames.length > 0 ? (
            <div className={styles.recentGamesScroll}>
              <table className={styles.recentGamesTable}>
                <thead>
                  <tr><th>Datum</th><th>Gegner</th><th>Ort</th><th>PTS</th><th>REB</th><th>AST</th></tr>
                </thead>
                <tbody>
                  {projection.recentGames.map((game, index) => (
                    <tr key={`${game.date}-${game.opponent}-${index}`}>
                      <td>
                        <div style={{ display: "grid", justifyItems: "center", gap: 3 }}>
                          <span>{shortDate(game.date)}</span>
                          {resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent) && <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent)} size={20} />}
                        </div>
                      </td>
                      <td title={game.opponent}>{game.opponent}</td>
                      <td>{game.points}</td>
                      <td>{game.rebounds}</td>
                      <td>{game.assists}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.noRecentGames}>Keine Einzelspielwerte verfügbar.</p>
          )}
        </div>
      )}
    </article>
  );
}

function FeaturedGame({
  game,
  forecast,
  demoMode,
}: {
  game: NbaGame;
  forecast?: GameForecast;
  demoMode: boolean;
}) {
  const projections = forecast?.playerProjections ?? [];

  return (
    <div className={styles.featuredGame}>
      <div className={styles.featuredGameHeader}>
        <div>
          <span className={styles.sectionEyebrow}>
            <CircleDot size={13} />
            {demoMode ? "Beispielspiel" : "Spielanalyse"}
          </span>
          <h2>Spiel im Fokus</h2>
        </div>
        <span className={styles.sourceLabel}>
          {game.status === "live"
            ? "LIVE"
            : game.status === "completed"
              ? "BEENDET"
              : demoMode
                ? "Beispieldaten"
                : "NBA-Spielplan"}
        </span>
      </div>

      <div className={styles.matchupHero}>
        <TeamIdentity team={game.awayTeam} label="Auswärts" />
        <div className={styles.versusBlock}><span>VS</span><small>Begegnung</small></div>
        <TeamIdentity team={game.homeTeam} label="Heim" />
      </div>

      <div style={{
        display: "flex", alignItems: "center", gap: 8,
        padding: "12px 16px", marginBottom: 16,
        borderRadius: 10, background: "rgba(46, 91, 61, 0.08)",
        fontSize: 14, fontWeight: 600,
      }}>
        <CalendarDays size={17} />
        {formatGameDateTime(game.date)}
      </div>

      <WinProbability forecast={forecast} game={game} />
      <TeamPointsPanel game={game} forecast={forecast} />

      <section style={{ margin: "14px 0", padding: 15, border: "1px solid #e4d9c8", borderRadius: 12, background: "#fffaf1", color: "#26382f" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong>Verletzungsbericht</strong>
          <span style={{ fontSize: 12, color: "#718071" }}>{forecast?.injuries?.length ?? 0} Meldungen</span>
        </div>
        {(forecast?.injuries?.filter((item) => item.status !== "AVAILABLE") ?? []).length > 0 ? (
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {forecast!.injuries!.filter((item) => item.status !== "AVAILABLE").map((item) => (
              <div key={`${item.playerId}-${item.status}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", borderTop: "1px solid #eee3d3", paddingTop: 8 }}>
                <div><strong>{item.playerName}</strong><div style={{ fontSize: 12, color: "#718071" }}>{item.teamAbbreviation}{item.reason ? ` · ${item.reason}` : ""}</div></div>
                <span style={{ fontWeight: 900, color: item.status === "OUT" ? "#b84747" : "#b7791f" }}>{item.status}</span>
              </div>
            ))}
          </div>
        ) : <p style={{ margin: "9px 0 0", color: "#718071", fontSize: 13 }}>Keine Verletzungsmeldungen für diese Begegnung geladen.</p>}
        <small style={{ display: "block", marginTop: 8, color: "#8a9188" }}>Quelle: ESPN · Status kann sich bis zum Spielbeginn ändern.</small>
      </section>

      <div className={styles.projectionsArea}>
        <div className={styles.sectionHeadingRow}>
          <div>
            <span className={styles.sectionEyebrow}>SPIELER</span>
            <h3>Spieler-Prognosen</h3>
          </div>
          <span className={styles.countPill}>{projections.length} Spieler</span>
        </div>

        {projections.length > 0 ? (
          <div className={styles.playerGrid}>
            {projections.map((projection) => (
              <Projection key={projection.id} projection={projection} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Keine Spieler-Prognosen"
            description="Für diese Begegnung sind aktuell keine Spieler-Schätzungen verfügbar."
          />
        )}
      </div>
    </div>
  );
}

function PlayerStatsTable({ players }: { players: PlayerSeasonStat[] }) {
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("Alle");

  const teams = useMemo(
    () => Array.from(new Set(players.map((player) => player.teamAbbreviation).filter(Boolean))).sort(),
    [players]
  );

  const filteredPlayers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return players
      .filter((player) => {
        const matchesSearch =
          !query ||
          player.playerName.toLowerCase().includes(query) ||
          player.teamAbbreviation.toLowerCase().includes(query);

        const matchesTeam = team === "Alle" || player.teamAbbreviation === team;

        return matchesSearch && matchesTeam;
      })
      .sort((a, b) => b.pointsPerGame - a.pointsPerGame);
  }, [players, search, team]);

  return (
    <section className={styles.statsPanel}>
      <div className={styles.statsPanelHeader}>
        <div>
          <span className={styles.sectionEyebrow}>NBA DATEN</span>
          <h2>Spielerstatistiken</h2>
        </div>
        <span className={styles.countPill}>{filteredPlayers.length} Spieler</span>
      </div>

      <div className={styles.statsFilters}>
        <label className={styles.searchBox}>
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Spieler oder Team suchen"
            aria-label="Spieler oder Team suchen"
          />
        </label>

        <select value={team} onChange={(event) => setTeam(event.target.value)} aria-label="Team auswählen">
          <option value="Alle">Alle Teams</option>
          {teams.map((teamName) => <option key={teamName} value={teamName}>{teamName}</option>)}
        </select>
      </div>

      {filteredPlayers.length === 0 ? (
        <EmptyState title="Keine Spieler gefunden" description="Passe deine Suche oder den Teamfilter an." />
      ) : (
        <div className={styles.statsTableScroll}>
          <table className={styles.statsTable}>
            <thead>
              <tr><th>Spieler</th><th>Team</th><th>PTS</th><th>REB</th><th>AST</th><th>MIN</th><th>GP</th></tr>
            </thead>
            <tbody>
              {filteredPlayers.map((player) => (
                <tr key={player.id}>
                  <td className={styles.statsPlayerName}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <img
                        src={getPlayerImage(player.id)}
                        alt=""
                        loading="lazy"
                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                        style={{ width: 30, height: 30, borderRadius: "50%", objectFit: "cover", objectPosition: "top", background: "#e8eee2" }}
                      />
                      {player.playerName}
                    </span>
                  </td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <TeamLogo abbreviation={player.teamAbbreviation} size={22} />
                      {player.teamAbbreviation || "–"}
                    </span>
                  </td>
                  <td>{valueText(player.pointsPerGame)}</td>
                  <td>{valueText(player.reboundsPerGame)}</td>
                  <td>{valueText(player.assistsPerGame)}</td>
                  <td>{valueText(player.minutesPerGame)}</td>
                  <td>{player.gamesPlayed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={styles.dataNote}>
        <Info size={14} />
        <span>NBA-Saison-Durchschnittswerte. Die Werte sind keine garantierten Leistungen.</span>
      </div>
    </section>
  );
}

/* PLAYER CENTER */

type PlayerEntry = {
  id: string;
  name: string;
  team: string;
  season?: PlayerSeasonStat;
  projection?: PlayerProjection;
};

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function PlayerCenter({
  players,
  projections,
  onAddToSlip,
  focus,
}: {
  players: PlayerSeasonStat[];
  projections: PlayerProjection[];
  /** Von außen gewünschtes Spielerprofil (z. B. Klick auf einen Namen im Schein) */
  focus?: { id?: string; name: string; key: number } | null;
  onAddToSlip: (playerId: string, market: "points" | "rebounds" | "assists" | "double-double" | "triple-double", direction: "OVER" | "UNDER", line: number, venue: "all" | "home" | "away") => void;
}) {
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("Alle");
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);

  const playerEntries = useMemo(() => {
    const entries = new Map<string, PlayerEntry>();

    players.forEach((player) => {
      entries.set(player.id, {
        id: player.id,
        name: player.playerName,
        team: player.teamAbbreviation,
        season: player,
      });
    });

    projections.forEach((projection) => {
      const existing = entries.get(projection.id);
      entries.set(projection.id, {
        id: projection.id,
        name: projection.playerName,
        team: projection.teamAbbreviation || existing?.team || "",
        season: existing?.season,
        projection,
      });
    });

    // SORTIERUNG: HÖCHSTE SAISON-PUNKTE ZUERST
    return Array.from(entries.values()).sort((a, b) => {
      const pointsA =
        a.season?.pointsPerGame ??
        a.projection?.seasonAverage ??
        -1;

      const pointsB =
        b.season?.pointsPerGame ??
        b.projection?.seasonAverage ??
        -1;

      return pointsB - pointsA;
    });
  }, [players, projections]);

  const teams = useMemo(
    () => Array.from(new Set(playerEntries.map((player) => player.team).filter(Boolean))).sort(),
    [playerEntries]
  );

  const filteredPlayers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return playerEntries.filter((player) => {
      const matchesSearch = !query || player.name.toLowerCase().includes(query) || player.team.toLowerCase().includes(query);
      const matchesTeam = team === "Alle" || player.team === team;
      return matchesSearch && matchesTeam;
    });
  }, [playerEntries, search, team]);

  const selected = playerEntries.find((player) => player.id === selectedPlayer);

  // Profil öffnen, wenn ein Name in den Picks angetippt wurde: erst per ID, sonst per Name
  useEffect(() => {
    if (!focus) return;
    const simple = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
    const byId = focus.id ? playerEntries.find((player) => player.id === focus.id) : undefined;
    const byName = byId ?? playerEntries.find((player) => simple(player.name) === simple(focus.name));
    if (byName) {
      setSelectedPlayer(byName.id);
    } else {
      setSelectedPlayer(null);
      setSearch(focus.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  if (selected) {
    return (
      <PlayerProfile
        player={selected}
        onBack={() => setSelectedPlayer(null)}
        onAddToSlip={onAddToSlip}
      />
    );
  }

  return (
    <section style={{ display: "grid", gap: 20 }}>
      <div className={styles.statsPanel}>
        <div className={styles.statsPanelHeader}>
          <div>
            <span className={styles.sectionEyebrow}>COURTEDGE NBA</span>
            <h2>Player Center</h2>
            <p style={{ marginTop: 7, color: "#718071", fontSize: 14 }}>
              Spieler finden, Saisonwerte vergleichen und individuelle Leistungen analysieren.
            </p>
          </div>
          <span className={styles.countPill}>{filteredPlayers.length} Spieler</span>
        </div>

        <div className={styles.statsFilters}>
          <label className={styles.searchBox}>
            <Search size={17} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Spieler suchen ..." aria-label="Spieler suchen" />
          </label>
          <select value={team} onChange={(event) => setTeam(event.target.value)} aria-label="Team auswählen">
            <option value="Alle">Alle Teams</option>
            {teams.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </div>

      {filteredPlayers.length === 0 ? (
        <EmptyState title="Keine Spieler gefunden" description="Es wurden keine passenden Spielerdaten geladen. Ändere deine Suche oder prüfe die verfügbaren NBA-Daten." />
      ) : (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 245px), 1fr))",
          gap: 14,
        }}>
          {filteredPlayers.map((player) => (
            <PlayerOverviewCard key={player.id} player={player} onClick={() => setSelectedPlayer(player.id)} />
          ))}
        </div>
      )}
    </section>
  );
}

function PlayerOverviewCard({
  player,
  onClick,
}: {
  player: PlayerEntry;
  onClick: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const season = player.season;
  const projection = player.projection;

  const pts = season?.pointsPerGame ?? projection?.seasonAverage;
  const reb = season?.reboundsPerGame ?? projection?.reboundsSeasonAverage;
  const ast = season?.assistsPerGame ?? projection?.assistsSeasonAverage;

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        textAlign: "left", border: "1px solid #e3e9df",
        borderRadius: 16, padding: 16, background: "#fff",
        color: "#1d3025", cursor: "pointer", display: "grid",
        gap: 13, minWidth: 0, boxShadow: "0 5px 18px rgba(25, 48, 31, 0.045)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{
          width: 66, height: 66, flexShrink: 0, borderRadius: 14,
          background: "#edf2e9", overflow: "hidden", display: "grid", placeItems: "center",
        }}>
          {!imageFailed ? (
            <img
              src={getPlayerImage(player.id)}
              alt={player.name}
              loading="lazy"
              onError={() => setImageFailed(true)}
              style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
            />
          ) : <UserRound size={28} color="#718071" />}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong style={{ display: "block", fontSize: 15, lineHeight: 1.35 }}>{player.name}</strong>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 5,
            marginTop: 5, fontSize: 12, color: "#718071",
          }}>
            <TeamLogo abbreviation={player.team} size={20} />
            {player.team || "Team nicht verfügbar"}
          </span>
        </div>
        <ChevronRight size={18} color="#879486" />
      </div>

      <div style={{
        display: "grid", gridTemplateColumns: "repeat(3, 1fr)",
        gap: 7, paddingTop: 12, borderTop: "1px solid #edf0eb",
      }}>
        {[
          { label: "PTS", value: pts },
          { label: "REB", value: reb },
          { label: "AST", value: ast },
        ].map((metric) => (
          <div key={metric.label} style={{ textAlign: "center" }}>
            <span style={{ display: "block", fontSize: 10, fontWeight: 700, color: "#849080", letterSpacing: 1 }}>{metric.label}</span>
            <strong style={{ display: "block", marginTop: 4, fontSize: 19 }}>
              {metric.value === undefined ? "–" : valueText(metric.value)}
            </strong>
          </div>
        ))}
      </div>

      <span style={{
        fontSize: 12, color: "#54745b", fontWeight: 700,
        display: "flex", alignItems: "center", gap: 5,
      }}>
        Spielerprofil öffnen <ChevronRight size={14} />
      </span>
    </button>
  );
}

/* WURFSTATISTIKEN */

function ShootingStatsPanel({
  title,
  games,
}: {
  title: string;
  games: Array<{
    fieldGoalsMadePerGame?: number;
    fieldGoalsAttemptedPerGame?: number;
    fieldGoalPercentage?: number;
    threePointersMadePerGame?: number;
    threePointersAttemptedPerGame?: number;
    threePointPercentage?: number;
    freeThrowsMadePerGame?: number;
    freeThrowsAttemptedPerGame?: number;
    freeThrowPercentage?: number;
  }>;
}) {
  const averageOf = (values: Array<number | undefined>) => {
    const valid = values.filter((value): value is number => value !== undefined && Number.isFinite(value));
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : undefined;
  };

  const rows = [
    {
      label: "Feldwürfe",
      made: averageOf(games.map((game) => game.fieldGoalsMadePerGame)),
      attempted: averageOf(games.map((game) => game.fieldGoalsAttemptedPerGame)),
      supplied: averageOf(games.map((game) => game.fieldGoalPercentage)),
    },
    {
      label: "Dreier",
      made: averageOf(games.map((game) => game.threePointersMadePerGame)),
      attempted: averageOf(games.map((game) => game.threePointersAttemptedPerGame)),
      supplied: averageOf(games.map((game) => game.threePointPercentage)),
    },
    {
      label: "Freiwürfe",
      made: averageOf(games.map((game) => game.freeThrowsMadePerGame)),
      attempted: averageOf(games.map((game) => game.freeThrowsAttemptedPerGame)),
      supplied: averageOf(games.map((game) => game.freeThrowPercentage)),
    },
  ];

  return (
    <div className={styles.profilePanel}>
      <span className={styles.sectionEyebrow}>WURFSTATISTIKEN</span>
      <h3>{title}</h3>
      <div style={{ overflowX: "auto" }}>
        <table className={styles.recentGamesTable}>
          <thead><tr><th>Wurfart</th><th>Treffer / Versuche</th><th>Quote</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td><strong>{row.label}</strong></td>
                <td>{shootingLine(row.made, row.attempted)}</td>
                <td>{shootingPercentage(row.made, row.attempted, row.supplied)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {games.length === 0 && <p className={styles.noChartData}>Keine Wurfstatistiken verfügbar.</p>}
    </div>
  );
}

/* SPIELERPROFIL */

function PlayerProfile({
  player,
  onBack,
  onAddToSlip,
}: {
  player: PlayerEntry;
  onBack: () => void;
  onAddToSlip: (playerId: string, market: "points" | "rebounds" | "assists" | "double-double" | "triple-double", direction: "OVER" | "UNDER", line: number, venue: "all" | "home" | "away") => void;
}) {
  const [betDirection, setBetDirection] = useState<"OVER" | "UNDER">("OVER");
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [metric, setMetric] = useState<"points" | "rebounds" | "assists" | "double-double" | "triple-double">("points");
  const [imageFailed, setImageFailed] = useState(false);
  const [thresholds, setThresholds] = useState({ points: 20, rebounds: 10, assists: 6 });
  const [customThreshold, setCustomThreshold] = useState("");

  const season = player.season;
  const projection = player.projection;
  const recentGames = projection?.recentGames ?? [];
  const venueGames = useMemo(
    () => venue === "all" ? recentGames : recentGames.filter((game) => game.homeAway === venue),
    [recentGames, venue]
  );

  const recentValues = useMemo(
    () => venueGames.slice(0, period).map((game) => {
      const categories = [game.points, game.rebounds, game.assists];
      const achieved = metric === "double-double"
        ? categories.filter((value) => value >= 10).length >= 2
        : metric === "triple-double"
          ? categories.filter((value) => value >= 10).length >= 3
          : false;
      return { ...game, value: metric === "double-double" || metric === "triple-double" ? (achieved ? 1 : 0) : game[metric] };
    }),
    [venueGames, period, metric]
  );

  const selectedGames = useMemo(() => venueGames.slice(0, period), [venueGames, period]);

  const thresholdOptions = {
    points: [5, 10, 15, 20, 25, 30],
    rebounds: [5, 10, 15],
    assists: [2, 4, 6, 8, 10],
    "double-double": [1],
    "triple-double": [1],
  };

  const threshold = metric === "double-double" || metric === "triple-double" ? 1 : thresholds[metric];
  const isHit = (value: number) => betDirection === "UNDER" ? value < threshold : value >= threshold;
  const successfulGames = recentValues.filter((game) => isHit(game.value)).length;
  const recentAverage = average(recentValues.map((game) => game.value));
  const filteredLast15Average = average(venueGames.slice(0, 15).map((game) => metric === "double-double" ? ([game.points, game.rebounds, game.assists].filter((value) => value >= 10).length >= 2 ? 1 : 0) : metric === "triple-double" ? ([game.points, game.rebounds, game.assists].filter((value) => value >= 10).length >= 3 ? 1 : 0) : game[metric]));

  const seasonAverage =
    metric === "points"
      ? season?.pointsPerGame ?? projection?.seasonAverage
      : metric === "rebounds"
        ? season?.reboundsPerGame ?? projection?.reboundsSeasonAverage
        : season?.assistsPerGame ?? projection?.assistsSeasonAverage;

  const homeAwayAverage = metric === "points" ? projection?.homeAverage : null;
  const awayAverage = metric === "points" ? projection?.awayAverage : null;

  const metricLabel =
    metric === "points" ? "Punkte" : metric === "rebounds" ? "Rebounds" : metric === "assists" ? "Assists" : metric === "double-double" ? "Double-Doubles" : "Triple-Doubles";

  const chartMax = metric === "double-double" || metric === "triple-double" ? 1 : Math.max(1, threshold * 1.25, ...recentValues.map((game) => game.value));
  const chartHeight = 145;

  const seasonShooting = season ? [season] : projection ? [projection] : [];

  return (
    <section className={styles.playerProfile}>
      <button type="button" onClick={onBack} className={styles.profileBack}>
        <ArrowLeft size={17} /> Zurück zur Spielerübersicht
      </button>

      <div className={styles.profileHeader}>
        <div className={styles.profileImage}>
          {!imageFailed ? (
            <img src={getPlayerImage(player.id)} alt={player.name} onError={() => setImageFailed(true)} />
          ) : <UserRound size={42} color="#718071" />}
        </div>
        <div className={styles.profileHeaderInfo}>
          <span className={styles.sectionEyebrow}>PLAYER CENTER</span>
          <h2>{player.name}</h2>
          <span className={styles.profileTeam}><TeamLogo abbreviation={player.team} size={27} />{player.team || "Team nicht verfügbar"}</span>
          {season && <p>{season.gamesPlayed} absolvierte Spiele · {valueText(season.minutesPerGame)} Minuten pro Spiel</p>}
        </div>
      </div>

      <div className={styles.profileStatsGrid}>
        {[
          { label: "Punkte / Spiel", value: season?.pointsPerGame ?? projection?.seasonAverage },
          { label: "Rebounds / Spiel", value: season?.reboundsPerGame ?? projection?.reboundsSeasonAverage },
          { label: "Assists / Spiel", value: season?.assistsPerGame ?? projection?.assistsSeasonAverage },
          { label: "Minuten / Spiel", value: season?.minutesPerGame ?? projection?.minutesPerGame },
        ].map((item) => (
          <div className={styles.profileStatCard} key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value === undefined ? "–" : valueText(item.value)}</strong>
          </div>
        ))}
      </div>

      <div className={styles.profilePanel}>
        <div className={styles.profilePanelHeader}>
          <div><span className={styles.sectionEyebrow}>LEISTUNGSVERLAUF</span><h3>{metricLabel} der letzten Spiele</h3></div>
          <div className={styles.periodButtons}>
            {([5, 10, 15] as const).map((value) => (
              <button key={value} type="button" className={period === value ? styles.periodActive : ""} onClick={() => setPeriod(value)}>Letzte {value}</button>
            ))}
          </div>
        </div>

        <div className={styles.periodButtons} style={{ marginBottom: 14 }}>
          {([
            ["all", "Alle"],
            ["home", "Heim"],
            ["away", "Auswärts"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={venue === value ? styles.periodActive : ""}
              onClick={() => setVenue(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.metricButtons}>
          {([["points", "Punkte"], ["rebounds", "Rebounds"], ["assists", "Assists"], ["double-double", "DD"], ["triple-double", "TD"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={metric === value ? styles.metricActive : ""}
              onClick={() => {
                setMetric(value);
                setCustomThreshold("");
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.thresholdSection}>
          <span className={styles.thresholdLabel}>Schwellenwert auswählen</span>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", gap: 6 }}>
              {(["OVER", "UNDER"] as const).map((direction) => (
                <button key={direction} type="button" onClick={() => setBetDirection(direction)}
                  style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #344a42", background: betDirection === direction ? "#294638" : "#17231f", color: "#edf3f0", fontWeight: 800 }}>
                  {direction}
                </button>
              ))}
            </div>
            <div className={styles.thresholdButtons}>
              {thresholdOptions[metric].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={threshold === value ? styles.thresholdActive : ""}
                  onClick={() => {
                    setThresholds((current) => ({
                      ...current,
                      [metric]: value,
                    }));
                    setCustomThreshold("");
                  }}
                >
                  {value}
                </button>
              ))}
            </div>

            <input
              type="text"
              inputMode="decimal"
              value={customThreshold}
              placeholder=""
              aria-label="Eigener Schwellenwert"
              onChange={(event) => {
                const value = event.target.value;
                setCustomThreshold(value);

                if (value.trim() === "") return;

                const number = Number(value.replace(",", "."));

                if (Number.isFinite(number) && number >= 0) {
                  setThresholds((current) => ({
                    ...current,
                    [metric]: number,
                  }));
                }
              }}
              style={{
                width: 85,
                height: 38,
                padding: "8px 10px",
                border: "1px solid #cbd5c8",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 700,
                color: "#1d3025",
                background: "#fff",
                outlineOffset: 2,
              }}
            />
            <button
              type="button"
              disabled={!Number.isFinite(customThreshold.trim() ? Number(customThreshold.replace(",", ".")) : threshold) || (customThreshold.trim() ? Number(customThreshold.replace(",", ".")) < 0 : threshold < 0)}
              onClick={() => onAddToSlip(player.id, metric, betDirection, customThreshold.trim() ? Number(customThreshold.replace(",", ".")) : threshold, venue)}
              style={{ height: 38, padding: "8px 12px", border: 0, borderRadius: 8, background: "#e58a35", color: "#17231f", fontWeight: 800, cursor: "pointer" }}
            >
              Zum Wettschein
            </button>
          </div>
        </div>

        {recentValues.length > 0 ? (
          <>
            <div className={styles.chartLegend}>
              <span><i className={styles.legendGreen} />Treffer ({betDirection})</span>
              <span><i className={styles.legendRed} />Kein Treffer</span>
              <span><i className={styles.legendOrange} />Schwellenwert</span>
            </div>

            <div
              className={styles.playerChart}
              style={{ height: 225, overflow: "visible" }}
            >
              <div className={styles.thresholdLine} style={{ bottom: `${45 + (threshold / chartMax) * chartHeight}px` }}>
                <span>{threshold} {metricLabel}</span>
              </div>
              {recentValues.map((game, index) => {
                const reached = isHit(game.value);
                return (
                  <div className={styles.chartColumn} key={`${game.date}-${game.opponent}-${index}`}>
                    <strong>{game.value}</strong>
                    <div className={styles.chartBarArea}>
                      <div className={`${styles.chartBar} ${reached ? styles.chartBarSuccess : styles.chartBarFail}`} style={{ height: `${Math.max(3, (game.value / chartMax) * chartHeight)}px` }} title={`${game.opponent}: ${game.value} ${metricLabel}`} />
                    </div>
                    <span>{shortDate(game.date)}</span>
                    {resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent) ? <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent)} size={22} /> : null}
                  </div>
                );
              })}
            </div>

            <div className={styles.thresholdSummary}>
              <strong>{successfulGames} von {recentValues.length} Spielen</strong>
              <span>{betDirection === "UNDER" ? `unter ${threshold} ${metricLabel.toLowerCase()}` : `mindestens ${threshold} ${metricLabel.toLowerCase()}`}</span>
              <div className={styles.successTrack}><div style={{ width: `${(successfulGames / recentValues.length) * 100}%` }} /></div>
              <small>Trefferquote: {Math.round((successfulGames / recentValues.length) * 100)}%</small>
            </div>
          </>
        ) : (
          <p className={styles.noChartData}>Für diesen Spieler sind aktuell keine Einzelspielwerte verfügbar.</p>
        )}

        <div className={styles.profileAverages}>
          <div><span>Saison-Durchschnitt</span><strong>{seasonAverage === undefined ? "–" : valueText(seasonAverage)}</strong></div>
          <div><span>{venue === "all" ? "Letzte" : venue === "home" ? "Heim" : "Auswärts"} {period} Ø</span><strong>{recentAverage === null ? "–" : valueText(recentAverage)}</strong></div>
          <div><span>{venue === "all" ? "Letzte 15" : venue === "home" ? "Heim letzte 15" : "Auswärts letzte 15"} Ø</span><strong>{filteredLast15Average === null ? "–" : valueText(filteredLast15Average)}</strong></div>
        </div>
      </div>

      <ShootingStatsPanel title="Saison-Durchschnitt" games={seasonShooting} />

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPLIT-ANALYSE</span>
        <h3>Heim- und Auswärtswerte</h3>
        {homeAwayAverage !== null && homeAwayAverage !== undefined && awayAverage !== null && awayAverage !== undefined ? (
          <div className={styles.profileSplitGrid}>
            <div><span>Heim</span><strong>{valueText(homeAwayAverage)}</strong></div>
            <div><span>Auswärts</span><strong>{valueText(awayAverage)}</strong></div>
          </div>
        ) : (
          <p className={styles.noChartData}>Keine getrennten Heim- und Auswärtswerte für diese Auswahl verfügbar.</p>
        )}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>COURTEDGE</span>
        <h3>Spieler-Prognose</h3>
        {projection ? (
          <>
            <div className={styles.projectionStatsGrid}>
              {[
                { label: "Punkte", value: projection.pointsLine },
                { label: "Rebounds Ø", value: projection.reboundsLast15Average },
                { label: "Assists Ø", value: projection.assistsLast15Average },
              ].map((item) => <div key={item.label}><span>{item.label}</span><strong>{valueText(item.value)}</strong></div>)}
            </div>
            <p className={styles.projectionTrend}>Trend: <strong>{projection.trend === "up" ? "Steigend" : projection.trend === "down" ? "Fallend" : "Stabil"}</strong></p>
            <div className={styles.playerComparison}>
              <h4>Erweiterte Prognoseanalyse</h4>
              <div><span>Letzte 5 Spiele</span><strong>{valueText(projection.last5Average)}</strong></div>
              <div><span>Letzte 10 Spiele</span><strong>{valueText(projection.last10Average)}</strong></div>
              <div><span>Erwartete Minuten</span><strong>{valueText(projection.expectedMinutes)}</strong></div>
              <div><span>Datenqualität</span><strong>{projection.dataQuality === "high" ? "Hoch" : projection.dataQuality === "medium" ? "Mittel" : "Niedrig"}</strong></div>
              <div><span>Geschätzte Unsicherheit</span><strong>±{valueText(projection.uncertaintyRange)} Punkte</strong></div>
              <div><span>Gegner zugelassene Punkte</span><strong>{optionalValue(projection.opponentPointsAllowedAverage)}</strong></div>
            </div><p className={styles.dataNote}>Die Unsicherheit ist eine modellbasierte Orientierung und kein statistisch kalibriertes Konfidenzintervall.</p>
          </>
        ) : (
          <p className={styles.noChartData}>Für diesen Spieler liegt aktuell keine individuelle CourtEdge-Prognose vor.</p>
        )}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPIELPROTOKOLL</span>
        <h3>{venue === "all" ? "Letzte" : venue === "home" ? "Heim" : "Auswärts"} {period} Einzelspiele</h3>
        {selectedGames.length > 0 ? (
          <div className={styles.recentGamesScroll}>
            <table className={styles.recentGamesTable}>
              <thead>
                <tr><th>Datum</th><th>Gegner</th><th>PTS</th><th>REB</th><th>AST</th><th>FGM / FGA</th><th>FG%</th><th>3PM / 3PA</th><th>3P%</th><th>FTM / FTA</th><th>FT%</th></tr>
              </thead>
              <tbody>
                {selectedGames.map((game: PlayerGameStat, index) => (
                  <tr key={`${game.date}-${game.opponent}-${index}`}>
                    <td><div style={{display:"grid",justifyItems:"center",gap:3}}><span>{shortDate(game.date)}</span>{resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent) ? <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent)} size={22} /> : null}</div></td><td>{game.opponent}</td><td>{game.homeAway === "home" ? "Heim" : game.homeAway === "away" ? "Auswärts" : "–"}</td><td>{game.points}</td><td>{game.rebounds}</td><td>{game.assists}</td>
                    <td>{shootingLine(game.fieldGoalsMadePerGame, game.fieldGoalsAttemptedPerGame)}</td>
                    <td>{shootingPercentage(game.fieldGoalsMadePerGame, game.fieldGoalsAttemptedPerGame, game.fieldGoalPercentage)}</td>
                    <td>{shootingLine(game.threePointersMadePerGame, game.threePointersAttemptedPerGame)}</td>
                    <td>{shootingPercentage(game.threePointersMadePerGame, game.threePointersAttemptedPerGame, game.threePointPercentage)}</td>
                    <td>{shootingLine(game.freeThrowsMadePerGame, game.freeThrowsAttemptedPerGame)}</td>
                    <td>{shootingPercentage(game.freeThrowsMadePerGame, game.freeThrowsAttemptedPerGame, game.freeThrowPercentage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.noChartData}>Keine Einzelspielwerte verfügbar.</p>
        )}
        <p className={styles.dataNote} style={{ marginTop: 12 }}>Die Wurfstatistiken zeigen Treffer / Versuche und die jeweilige Trefferquote pro Spiel.</p>
      </div>
    </section>
  );
}


function TeamStatistics({
  teams,
  games,
  onAddTeamPick,
}: {
  teams: TeamSeasonStat[];
  games: NbaGame[];
  onAddTeamPick: (team: { id: string; name: string; abbreviation: string }, direction: "OVER" | "UNDER", line: number, recentValues: number[], venue: "all" | "home" | "away") => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [teamDirection, setTeamDirection] = useState<"OVER" | "UNDER">("OVER");
  const [teamLineInput, setTeamLineInput] = useState("");
  const teamLine = teamLineInput.trim() === "" ? null : Number(teamLineInput.replace(",", "."));
  const validTeamLine = teamLine !== null && Number.isFinite(teamLine) && teamLine >= 0;
  const selected = teams.find((item) => item.team.id === selectedId);
  const venueTeamGames = selected?.games.filter((game) => venue === "all" || game.homeAway === venue) ?? [];
  const teamRecentGames = venueTeamGames.slice(0, period);
  const recentTeamPointsAverage = average(teamRecentGames.map((game) => game.pointsScored));
  const recentTeamAllowedAverage = average(teamRecentGames.map((game) => game.pointsAllowed));
  const teamLineHits = validTeamLine ? teamRecentGames.filter((game) => teamDirection === "OVER" ? game.pointsScored >= teamLine! : game.pointsScored < teamLine!).length : 0;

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
            <p>{teamRecentGames.length} Spiele in der aktuellen Auswahl</p>
          </div>
        </div>
        <div className={styles.profileStatsGrid}>
          {[
            { label: "Punkte erzielt / Spiel", value: recentTeamPointsAverage },
            { label: "Punkte zugelassen / Spiel", value: recentTeamAllowedAverage },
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
            <div><span className={styles.sectionEyebrow}>PUNKTE-VERLAUF</span><h3>{venue === "all" ? "Alle" : venue === "home" ? "Heim" : "Auswärts"} · letzte {period} Spiele</h3></div>
            <div className={styles.periodButtons}>
              {([5, 10, 15] as const).map((value) => <button key={value} type="button" className={period === value ? styles.periodActive : ""} onClick={() => setPeriod(value)}>Letzte {value}</button>)}
            </div>
          </div>
          <div className={styles.periodButtons} style={{ marginBottom: 14 }}>
            {([
              ["all", "Alle"],
              ["home", "Heim"],
              ["away", "Auswärts"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={venue === value ? styles.periodActive : ""}
                onClick={() => setVenue(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{display:"flex",alignItems:"stretch",gap:10,marginBottom:14}}>
            <div style={{display:"flex",flex:1,minWidth:0,flexDirection:"column",gap:8}}>
              <div className={styles.periodButtons}>
                {(["OVER", "UNDER"] as const).map((direction) => <button key={direction} type="button" onClick={() => setTeamDirection(direction)} style={{padding:"8px 12px",borderRadius:8,border:"1px solid #cbd5c8",background:teamDirection===direction?"#164532":"#fffaf1",color:teamDirection===direction?"#fff":"#192e25",fontWeight:800}}>{direction}</button>)}
              </div>
              <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                <input type="text" inputMode="decimal" value={teamLineInput} placeholder="112" onChange={(event) => setTeamLineInput(event.target.value)} aria-label="Eigene Punkte-Linie" style={{width:100,padding:9,border:"1px solid #cbd5c8",borderRadius:8}} />
                {validTeamLine ? <><strong>{teamLineHits}/{teamRecentGames.length} Treffer{teamRecentGames.length > 0 ? ` · ${Math.round((teamLineHits / teamRecentGames.length) * 100)}%` : ""}</strong><span style={{color:"#718071",fontSize:13}}>Team-Punkte {teamDirection} {teamLine}</span></> : <span style={{color:"#718071",fontSize:13}}>Punkte-Linie eingeben</span>}
              </div>
            </div>
            <button
              type="button"
              aria-label="Team-Punkte-Tipp zum Wettschein hinzufügen"
              title="Zum Wettschein hinzufügen"
              disabled={!validTeamLine || !selected || !games.some((game) => game.homeTeam.abbreviation.toUpperCase() === selected.team.abbreviation.toUpperCase() || game.awayTeam.abbreviation.toUpperCase() === selected.team.abbreviation.toUpperCase())}
              onClick={() => {
                if (selected && validTeamLine) onAddTeamPick(selected.team, teamDirection, teamLine!, teamRecentGames.map((game) => game.pointsScored), venue);
              }}
              style={{width:76,minWidth:76,alignSelf:"stretch",borderRadius:10,border:"1px solid #d58a45",background:!validTeamLine ? "#e6e0d5" : "linear-gradient(145deg,#e99a45,#c8752d)",color:"#fff",display:"grid",placeItems:"center",fontSize:30,fontWeight:800,cursor:!validTeamLine ? "not-allowed" : "pointer",opacity:!validTeamLine ? .55 : 1}}
            >
              +
            </button>
          </div>
          <div style={{ position: "relative", height: 190, padding: "16px 4px 4px", borderBottom: "1px solid #d9dfd4", overflowX: "auto" }}>
            {validTeamLine && <div style={{ position: "absolute", zIndex: 2, left: 4, right: 4, bottom: `${4 + (Math.min(teamLine!, Math.max(130, ...teamRecentGames.map((item) => item.pointsScored))) / Math.max(130, ...teamRecentGames.map((item) => item.pointsScored))) * 125}px`, borderTop: "3px solid #d58a45", pointerEvents: "none" }}><span style={{ position: "absolute", right: 0, top: -25, padding: "2px 6px", borderRadius: 5, background: "#d58a45", color: "white", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{teamLine} Punkte</span></div>}
            <div style={{ display: "flex", alignItems: "end", gap: 8, height: "100%", minWidth: "100%" }}>
            {teamRecentGames.slice().reverse().map((game, index) => {
              const maxPoints = Math.max(130, ...teamRecentGames.map((item) => item.pointsScored));
              const hit = validTeamLine ? (teamDirection === "OVER" ? game.pointsScored >= teamLine! : game.pointsScored < teamLine!) : false;
              return <div key={`${game.date}-${game.opponentId}-bar-${index}`} title={`${game.opponentName}: ${game.pointsScored} Punkte`} style={{ minWidth: 34, flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "end", gap: 5 }}>
                <strong style={{ fontSize: 11, color: "#526356" }}>{game.pointsScored}</strong>
                <div style={{ width: "100%", maxWidth: 42, height: `${Math.max(5, game.pointsScored / maxPoints * 125)}px`, borderRadius: "7px 7px 2px 2px", background: !validTeamLine ? "#9aa69d" : hit ? "#27834b" : "#c65c55" }} />
                <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponentName)} size={19} />
              </div>;
            })}
            </div>
          </div>
          <div className={styles.teamResultsList}>
            {teamRecentGames.map((game, index) => (
              <div className={styles.teamResultRow} key={`${game.date}-${game.opponentId}-${index}`}>
                <div className={styles.teamResultDate}>
                  {game.date ? new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" }).format(new Date(game.date)) : "–"}
                </div>
                <div className={styles.teamResultOpponent}>
                  <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponentName)} size={29} />
                  <div><strong>{game.opponentName}</strong><span>{game.homeAway === "home" ? "Heimspiel" : "Auswärtsspiel"}</span></div>
                </div>
                <div className={styles.teamResultScore}>
                  <strong style={{color: !validTeamLine ? "#526356" : teamDirection === "OVER" ? (game.pointsScored >= teamLine! ? "#27834b" : "#c04444") : (game.pointsScored < teamLine! ? "#27834b" : "#c04444")}}>{game.pointsScored} : {game.pointsAllowed}</strong>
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

/* MAIN DASHBOARD */

export default function CourtVisionDashboard({
  data,
}: {
  data: DashboardData;
}) {
  const [activeView, setActiveView] = useState<View>("overview");
  const [playerFocus, setPlayerFocus] = useState<{ id?: string; name: string; key: number } | null>(null);
  const [selectedGameId, setSelectedGameId] = useState("");
  const [slipSelectedIds, setSlipSelectedIds] = useState<string[]>([]);
  const [manualSlipPicks, setManualSlipPicks] = useState<Array<{ id: string; gameId: string; playerId: string; playerName: string; market: "PTS" | "REB" | "AST" | "DD" | "TD"; direction: "OVER" | "UNDER"; line: number; venue?: "all" | "home" | "away" }>>([]);
  const [manualTeamSlipPicks, setManualTeamSlipPicks] = useState<Array<{ id: string; gameId: string; teamAbbreviation: string; teamName: string; direction: "OVER" | "UNDER"; line: number; recentValues: number[]; venue?: "all" | "home" | "away" }>>([]);
  const [manualOdds, setManualOdds] = useState<Record<string, number>>({});
  const [restoredSlipPicks, setRestoredSlipPicks] = useState<Pick[]>([]);
  const [savedSlips, setSavedSlips] = useState<Array<{ id: string; createdAt: string; stake: number; status: string; checkedAt?: string; picks: Array<Pick & { result?: "gewonnen" | "verloren" | "push" | "void" | "offen"; actualValue?: number; resultReason?: string; settledAt?: string }> }>>([]);
  const [savedSlipsLoaded, setSavedSlipsLoaded] = useState(false);
  const [evaluatingSlipId, setEvaluatingSlipId] = useState<string | null>(null);
  const [syncToken, setSyncToken] = useState("");
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [syncStatus, setSyncStatus] = useState("Noch nicht mit der Cloud verbunden");
  const [syncBusy, setSyncBusy] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("courtvision-saved-slips-v1");
      if (raw) setSavedSlips(JSON.parse(raw));
      const token = window.localStorage.getItem("courtvision-sync-token-v1");
      if (token) setSyncToken(token);
    } catch (error) {
      console.warn("Gespeicherte Scheine konnten nicht geladen werden", error);
    } finally {
      setSavedSlipsLoaded(true);
    }
  }, []);
  useEffect(() => {
    if (!savedSlipsLoaded) return;
    try {
      const raw = window.localStorage.getItem("courtedge-pending-slip-picks-v1");
      if (!raw) return;
      const pending = JSON.parse(raw) as Array<Pick & { probability?: number }>;
      if (!Array.isArray(pending) || pending.length === 0) return;
      setRestoredSlipPicks((current) => {
        const merged = new Map(current.map((pick) => [pick.id, pick]));
        pending.forEach((pick) => {
          if (!pick || typeof pick.id !== "string") return;
          merged.set(pick.id, { ...pick, quality: pick.quality ?? "unknown", gameLabel: pick.gameLabel ?? "", value: Number.isFinite(pick.value) ? pick.value : 0 });
        });
        return Array.from(merged.values());
      });
      setSlipSelectedIds((current) => Array.from(new Set([...current, ...pending.map((pick) => pick.id).filter((id): id is string => typeof id === "string")])));
      setActiveView("combined");
      window.localStorage.removeItem("courtedge-pending-slip-picks-v1");
    } catch (error) {
      console.warn("CourtEdge-Tipps konnten nicht in den Schein übernommen werden:", error);
    }
  }, [savedSlipsLoaded]);

  useEffect(() => {
    if (!savedSlipsLoaded) return;
    try { window.localStorage.setItem("courtvision-saved-slips-v1", JSON.stringify(savedSlips)); }
    catch (error) { console.warn("Scheine konnten nicht gespeichert werden", error); }
  }, [savedSlips, savedSlipsLoaded]);

  async function syncSlipsWithCloud() {
    const token = syncToken.trim();
    if (!token) {
      setSyncStatus("Bitte zuerst deinen Synchronisierungscode eingeben.");
      return;
    }
    setSyncBusy(true);
    setSyncStatus("Synchronisierung läuft …");
    try {
      const headers = { "Content-Type": "application/json", "x-courtvision-sync-token": token };
      const response = await fetch("/api/slips", { method: "GET", headers, cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`);
      const cloudSlips = Array.isArray(result.slips) ? result.slips : [];
      // Beim ersten Abgleich werden lokale und Cloud-Scheine anhand ihrer ID zusammengeführt.
      const merged = new Map<string, (typeof savedSlips)[number]>();
      cloudSlips.forEach((slip: (typeof savedSlips)[number]) => merged.set(String(slip.id), slip));
      savedSlips.forEach((slip) => merged.set(String(slip.id), slip));
      const combined = Array.from(merged.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const saveResponse = await fetch("/api/slips", {
        method: "PUT", headers, body: JSON.stringify({ slips: combined }),
      });
      const saveResult = await saveResponse.json();
      if (!saveResponse.ok) throw new Error(saveResult?.error || `HTTP ${saveResponse.status}`);
      window.localStorage.setItem("courtvision-sync-token-v1", token);
      setSavedSlips(combined);
      setCloudSyncEnabled(true);
      setSyncStatus(`${combined.length} Wettscheine erfolgreich synchronisiert.`);
    } catch (error) {
      console.error("CourtEdge Cloud-Synchronisierung fehlgeschlagen:", error);
      setSyncStatus(error instanceof Error ? error.message : "Synchronisierung fehlgeschlagen.");
      setCloudSyncEnabled(false);
    } finally {
      setSyncBusy(false);
    }
  }

  useEffect(() => {
    if (!cloudSyncEnabled || !savedSlipsLoaded) return;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/slips", {
          method: "PUT",
          headers: { "Content-Type": "application/json", "x-courtvision-sync-token": syncToken.trim() },
          body: JSON.stringify({ slips: savedSlips }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`);
        setSyncStatus(`${savedSlips.length} Wettscheine in der Cloud gespeichert.`);
      } catch (error) {
        console.warn("Wettscheine konnten nicht in der Cloud gespeichert werden:", error);
        setSyncStatus("Cloud-Speicherung fehlgeschlagen – lokale Kopie bleibt erhalten.");
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [savedSlips, cloudSyncEnabled, savedSlipsLoaded, syncToken]);
  // Prüft offene Scheine regelmäßig gegen den offiziellen ESPN-Spielstatus und die Boxscores.
  useEffect(() => {
    if (!savedSlipsLoaded) return;
    let cancelled = false;
    const settle = async () => {
      const pending = savedSlips.flatMap((slip) => slip.picks
        // VOID-Tipps erneut prüfen: ein fehlerhaftes DNP muss korrigierbar bleiben.
        // PUSH erneut prüfen: nach der angepassten OVER-Regel kann ein bisheriger PUSH zum Gewinn werden.
        .filter((pick) => !["gewonnen", "verloren"].includes(pick.result ?? ""))
        .map((pick) => ({ id: pick.id, gameId: pick.gameId, playerId: pick.playerId, playerName: pick.name, teamAbbreviation: pick.teamAbbreviation, type: pick.type, market: pick.market, direction: pick.direction, line: pick.line })));
      if (!pending.length) return;
      try {
        const response = await fetch("/api/settlement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: pending }) });
        if (!response.ok) throw new Error(`Abrechnung HTTP ${response.status}`);
        const payload = await response.json();
        if (cancelled || !Array.isArray(payload.evaluations)) return;
        const byId = new Map(payload.evaluations.map((item: any) => [String(item.pickId), item]));
        setSavedSlips((current) => current.map((slip) => {
          let changed = false;
          const picks = slip.picks.map((pick) => {
            const evaluation = byId.get(pick.id) as any;
            if (!evaluation || evaluation.result === "offen") return pick;
            // Unveränderte Ergebnisse nicht jede Minute erneut speichern.
            if (pick.result === evaluation.result && pick.actualValue === evaluation.actualValue) return pick;
            const isTerminal = ["gewonnen", "verloren", "void"].includes(pick.result ?? "");
            // PUSH darf erneut ausgewertet werden, damit die aktualisierte OVER-Regel greifen kann.
            // Bereits gesetzte VOID-Ergebnisse dürfen durch echte Boxscore-Werte korrigiert werden.
            if (isTerminal && pick.result !== "void") return pick;
            changed = true;
            return { ...pick, result: evaluation.result, actualValue: evaluation.actualValue, resultReason: evaluation.reason, settledAt: new Date().toISOString() };
          });
          if (!changed) return slip;
          const hasLoss = picks.some((pick) => pick.result === "verloren");
          const allSettled = picks.every((pick) => ["gewonnen", "push", "void"].includes(pick.result ?? ""));
          return { ...slip, picks, status: hasLoss ? "verloren" : allSettled ? "gewonnen" : "offen", checkedAt: payload.checkedAt ?? new Date().toISOString() };
        }));
      } catch (error) { console.warn("Automatische Scheinabrechnung noch nicht möglich:", error); }
    };
    void settle();
    const timer = window.setInterval(() => { void settle(); }, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [savedSlips, savedSlipsLoaded]);

  const demoMode = data.demoMode;
  const playerStats = data.playerStats ?? [];

  const selectedGame = useMemo(
    () => data.games.find((game) => game.id === selectedGameId) ?? data.games[0],
    [data.games, selectedGameId]
  );

  const forecastsByGame = useMemo(
    () => new Map(data.forecasts.map((forecast) => [forecast.gameId, forecast])),
    [data.forecasts]
  );

  const selectedForecast = selectedGame ? forecastsByGame.get(selectedGame.id) : undefined;

  const activeLabel = NAV_ITEMS.find((item) => item.id === activeView)?.label ?? "Dashboard";
  const evaluationSlip = savedSlips.find((slip) => slip.id === evaluatingSlipId) ?? null;

  const totalProjections = data.forecasts.reduce(
    (total, forecast) => total + forecast.playerProjections.length,
    0
  );

  const allProjections = useMemo(
    () => data.forecasts.flatMap((forecast) => forecast.playerProjections),
    [data.forecasts]
  );

  function addPlayerPickToSlip(
    playerId: string,
    market: "points" | "rebounds" | "assists" | "double-double" | "triple-double",
    direction: "OVER" | "UNDER",
    line: number,
    venue: "all" | "home" | "away"
  ) {
    // Resolve the player against the forecast data used by the slip itself.
    const forecast = data.forecasts.find((item) =>
      item.playerProjections.some((projection) => String(projection.id) === String(playerId))
    );
    const projection = forecast?.playerProjections.find(
      (item) => String(item.id) === String(playerId)
    );

    if (!forecast || !projection || !Number.isFinite(line) || line < 0) {
      console.warn("CourtEdge: Spieler-Pick konnte nicht hinzugefügt werden", {
        playerId, market, direction, line,
      });
      return;
    }

    const marketCode = market === "points"
      ? "PTS"
      : market === "rebounds"
        ? "REB"
        : market === "assists"
          ? "AST"
          : market === "double-double"
            ? "DD"
            : "TD";
    const id = `manual-player-${forecast.gameId}-${projection.id}-${marketCode}-${direction}-${line}-${venue}`;
    const pick = {
      id,
      gameId: forecast.gameId,
      playerId: projection.id,
      playerName: projection.playerName,
      market: marketCode as "PTS" | "REB" | "AST" | "DD" | "TD",
      direction,
      line,
      venue,
    };

    setManualSlipPicks((current) =>
      current.some((item) => item.id === id) ? current : [...current, pick]
    );
    setSlipSelectedIds((current) =>
      current.includes(id) ? current : [...current, id]
    );

    // Der Tipp wird dem Wettschein hinzugefügt, ohne die aktuelle Ansicht zu wechseln.
  }

  function addOddsPickToSlip(pick: Pick) {
    const alreadyAdded = slipSelectedIds.includes(pick.id);
    if (alreadyAdded) {
      setSlipSelectedIds((current) => current.filter((id) => id !== pick.id));
      setRestoredSlipPicks((current) => current.filter((item) => item.id !== pick.id));
      setManualOdds((current) => {
        const next = { ...current };
        delete next[pick.id];
        return next;
      });
      return;
    }
    setRestoredSlipPicks((current) => [...current.filter((item) => item.id !== pick.id), pick]);
    setSlipSelectedIds((current) => current.includes(pick.id) ? current : [...current, pick.id]);
  }

  function restoreSavedSlip(slip: (typeof savedSlips)[number]) {
    // Gespeicherte Pick-Snapshots vollständig wieder in den Builder laden.
    // Fehlende Felder älterer Scheine werden sicher ergänzt.
    setRestoredSlipPicks(slip.picks.map((pick) => ({
      ...pick,
      value: Number.isFinite(pick.value) ? pick.value : 0,
      quality: pick.quality ?? "unknown",
      gameLabel: pick.gameLabel ?? "",
    })));

    const restoredPlayerPicks = slip.picks
      .filter((pick) => pick.id.startsWith("manual-player-") && pick.type === "Spieler" && pick.playerId && ["PTS", "REB", "AST", "DD", "TD"].includes(pick.market ?? ""))
      .map((pick) => ({
        id: pick.id,
        gameId: pick.gameId,
        playerId: String(pick.playerId),
        playerName: pick.name,
        market: pick.market as "PTS" | "REB" | "AST" | "DD" | "TD",
        direction: pick.direction as "OVER" | "UNDER",
        line: pick.line,
        venue: pick.venue ?? "all",
      }));
    const restoredTeamPicks = slip.picks
      .filter((pick) => pick.id.startsWith("manual-team-") && pick.type === "Team" && pick.teamAbbreviation)
      .map((pick) => ({
        id: pick.id,
        gameId: pick.gameId,
        teamAbbreviation: String(pick.teamAbbreviation),
        teamName: String(pick.teamAbbreviation),
        direction: pick.direction as "OVER" | "UNDER",
        line: pick.line,
        recentValues: pick.recentValues ?? [],
        venue: pick.venue ?? "all",
      }));

    setManualSlipPicks((current) => [...current.filter((item) => !restoredPlayerPicks.some((pick) => pick.id === item.id)), ...restoredPlayerPicks]);
    setManualTeamSlipPicks((current) => [...current.filter((item) => !restoredTeamPicks.some((pick) => pick.id === item.id)), ...restoredTeamPicks]);
    setManualOdds((current) => {
      const next = { ...current };
      slip.picks.forEach((pick) => {
        if (typeof pick.odds === "number") next[pick.id] = pick.odds;
        else delete next[pick.id];
      });
      return next;
    });
    setSlipSelectedIds(slip.picks.map((pick) => pick.id));
    setActiveView("combined");
  }

  function addTeamPickToSlip(
    team: { id: string; name: string; abbreviation: string },
    direction: "OVER" | "UNDER",
    line: number,
    recentValues: number[],
    venue: "all" | "home" | "away"
  ) {
    const game = data.games.find((item) =>
      item.homeTeam.abbreviation.toUpperCase() === team.abbreviation.toUpperCase() ||
      item.awayTeam.abbreviation.toUpperCase() === team.abbreviation.toUpperCase()
    );
    if (!game || !Number.isFinite(line) || line < 0) return;

    const id = `manual-team-${game.id}-${team.abbreviation}-${direction}-${line}`;
    setManualTeamSlipPicks((current) =>
      current.some((item) => item.id === id)
        ? current
        : [...current, { id, gameId: game.id, teamAbbreviation: team.abbreviation, teamName: team.name, direction, line, recentValues, venue }]
    );
    setSlipSelectedIds((current) => current.includes(id) ? current : [...current, id]);
  }

  return (
    <div className={styles.dashboard}>
      <div className={styles.shell}>
        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <div className={styles.brandMark}><Activity size={23} strokeWidth={2.2} /></div>
            <div className={styles.brandCopy}>
              <span className={styles.brandName}>CourtEdge</span>
              <span className={styles.brandSub}>NBA · Analyse</span>
            </div>
          </div>

          <div className={styles.sidebarTag}>
            <span className={styles.sidebarTagDot} />
            {demoMode ? "Beispielmodus" : "Spielplan aktiv"}
          </div>

          <div className={styles.navLabel}>MENÜ</div>
          <Navigation activeView={activeView} onChange={setActiveView} />

          <div className={styles.sidebarBottom}>
            <div className={styles.sidebarToday}>
              <CalendarDays size={20} />
              <div><strong>NBA Spieltag</strong><span>{data.games.length} Begegnungen</span></div>
            </div>
            <div className={styles.sidebarFoot}>CourtEdge NBA<span>Statistik · Analyse · Prognose</span></div>
          </div>
        </aside>

        <main className={styles.main}>
          <header className={styles.topbar}>
            <div className={styles.breadcrumb}>
              <span>CourtEdge</span><ChevronRight size={14} /><strong>{activeLabel}</strong>
            </div>
            <div className={styles.topbarRight}>
              <span className={styles.topbarNote}>NBA · Analyse vor Spielbeginn</span>
              <span className={styles.statusChip}><i />{demoMode ? "Beispielmodus" : "Spielplan aktiv"}</span>
            </div>
          </header>

          <section className={styles.pageIntro}>
            <div>
              <span className={styles.pageEyebrow}><span />COURTVISION NBA</span>
              <h1 className={styles.pageTitle}>
                {activeView === "players" ? "Player Center" : activeView === "combined" ? "CourtEdge Picks" : "NBA Spielanalyse"}
              </h1>
              <p className={styles.pageDescription}>
                {activeView === "players"
                  ? "Spielerprofile, Statistiken, Leistungsentwicklung und Prognosen."
                  : activeView === "combined"
                    ? "Automatische Vorschläge und deine eigene Kombi-Auswahl."
                    : "Detaillierte Statistiken, Trends und Prognosen für den heutigen Spieltag."}
              </p>
            </div>
            <div className={styles.introStatus}>
              <span>Datenstatus</span>
              <strong>{demoMode ? "Beispieldaten" : "Spielplan geladen"}</strong>
            </div>
          </section>

          <div style={{ display: activeView === "players" ? "block" : "none" }}>
            <PlayerCenter
              players={playerStats}
              projections={allProjections}
              onAddToSlip={addPlayerPickToSlip}
              focus={playerFocus}
            />
          </div>

          {activeView === "overview" && (
            <>
              <MatchupStrip
                games={data.games}
                selectedGameId={selectedGame?.id ?? ""}
                onSelect={setSelectedGameId}
              />

              <LiveBoxscore gameId={selectedGame?.id} />

              {selectedGame ? (
                <div className={styles.dashboardGrid}>
                  <div className={styles.dashboardMainColumn}>
                    <FeaturedGame game={selectedGame} forecast={selectedForecast} demoMode={demoMode} />
                  </div>
                </div>
              ) : (
                <EmptyState title="Keine kommenden Spiele gefunden" description="Sobald der NBA-Spielplan verfügbar ist, erscheinen die Begegnungen hier." />
              )}

              <div className={styles.bottomInfo}>
                <div><CheckCircle2 size={16} /><span>{data.games.length} Spiele im Spielplan</span></div>
                <div><Activity size={16} /><span>{data.forecasts.length} Spielprognosen</span></div>
                <div><Users size={16} /><span>{totalProjections} Spieler-Schätzungen</span></div>
              </div>

              {/* Quoten erst unter dem Dashboard, sie laden nur auf Knopfdruck */}
              <OddsPanel selectedIds={slipSelectedIds} onAddPick={addOddsPickToSlip} />
            </>
          )}

          <section className={styles.fullView} style={{ display: activeView === "combined" ? "block" : "none" }}>
              <CombinedPicks
                games={data.games}
                forecasts={data.forecasts}
                selectedIds={slipSelectedIds}
                onSelectedIdsChange={setSlipSelectedIds}
                manualPicks={manualSlipPicks}
                manualTeamPicks={manualTeamSlipPicks}
                manualOdds={manualOdds}
                restoredPicks={restoredSlipPicks}
                onOpenPlayer={(player) => {
                  setPlayerFocus({ ...player, key: Date.now() });
                  setActiveView("players");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onManualOddsChange={(id, odds) => setManualOdds((current) => {
                  const next = { ...current };
                  if (odds === undefined) delete next[id]; else next[id] = odds;
                  return next;
                })}
                onSaveSlip={(picks, stake) => {
                  const entry = { id: `slip-${Date.now()}`, createdAt: new Date().toISOString(), stake, status: "offen", picks: picks.map((pick) => ({ ...pick, result: "offen" as const })) };
                  setSavedSlips((current) => [entry, ...current]);
                }}
              />
          </section>

          <section
            className={styles.fullView}
            style={{ display: activeView === "statistics" ? "block" : "none" }}
            aria-hidden={activeView !== "statistics"}
          >
              <div className={styles.viewHeading}>
                <div>
                  <span className={styles.sectionEyebrow}>NBA · TEAMANALYSE</span>
                  <h2>Teams</h2>
                  <p>Alle Teams, Punktedurchschnitte und Ergebnisse der letzten Spiele.</p>
                </div>
              </div>
              {data.teamStats && data.teamStats.length > 0 ? (
                <TeamStatistics teams={data.teamStats} games={data.games} onAddTeamPick={addTeamPickToSlip} />
              ) : (
                <EmptyState title="Noch keine Teamstatistiken" description="Die Teamdaten konnten aktuell nicht geladen werden. Bitte später erneut versuchen." />
              )}
          </section>
          {activeView === "matchups" && (
            <section className={styles.fullView}>
              <Matchups
                games={data.games}
                forecasts={data.forecasts}
                teamStats={data.teamStats}
                selectedIds={slipSelectedIds}
                onAddPicks={(ids) => setSlipSelectedIds((current) => [...current, ...ids.filter((id) => !current.includes(id))])}
              />
            </section>
          )}

          {activeView === "live" && (
            <section className={styles.fullView}>
              <LiveCenter slips={savedSlips} active={activeView === "live"} />
            </section>
          )}

          {activeView === "slips" && (
            <section className={`${styles.fullView} ${styles.slipsView}`}>
              {evaluationSlip ? (
                (() => {
                  const counts = {
                    won: evaluationSlip.picks.filter((pick) => pick.result === "gewonnen").length,
                    lost: evaluationSlip.picks.filter((pick) => pick.result === "verloren").length,
                    open: evaluationSlip.picks.filter((pick) => !pick.result || pick.result === "offen").length,
                    push: evaluationSlip.picks.filter((pick) => pick.result === "push").length,
                    void: evaluationSlip.picks.filter((pick) => pick.result === "void").length,
                  };
                  const decided = counts.won + counts.lost;
                  const hitRate = decided > 0 ? Number(((counts.won / decided) * 100).toFixed(1)) : null;
                  const picksWithOdds = evaluationSlip.picks.filter(
                    (pick) => typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1
                  );
                  const averageOdds = picksWithOdds.length > 0
                    ? picksWithOdds.reduce((sum, pick) => sum + (pick.odds as number), 0) / picksWithOdds.length
                    : null;
                  // Simulation: Jeder Tipp wird einzeln mit 1 Einheit Einsatz gerechnet.
                  // Gewinn: Quote minus 1; Verlust: minus 1; Push/VOID: 0 Einheiten.
                  const individuallySettledPicks = evaluationSlip.picks.filter(
                    (pick) => pick.result === "gewonnen" || pick.result === "verloren" || pick.result === "push" || pick.result === "void"
                  );
                  const individualProfitUnits = individuallySettledPicks.reduce((sum, pick) => {
                    if (pick.result === "gewonnen") {
                      return sum + (typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1 ? pick.odds - 1 : 0);
                    }
                    if (pick.result === "verloren") return sum - 1;
                    return sum;
                  }, 0);
                  const profitHasCompleteWinningOdds = individuallySettledPicks
                    .filter((pick) => pick.result === "gewonnen")
                    .every((pick) => typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1);
                  const labelColor = (result?: string) =>
                    result === "gewonnen" ? "#75d99c" :
                    result === "verloren" ? "#ff8585" :
                    result === "push" || result === "void" ? "#e8bd75" : "#7fc8f2";
                  const resultLabel = (result?: string) =>
                    result === "gewonnen" ? "Gewonnen" :
                    result === "verloren" ? "Verloren" :
                    result === "push" ? "Push" :
                    result === "void" ? "VOID" : "Offen";
                  return (
                    <div style={{ display: "grid", gap: 18 }}>
                      <button type="button" onClick={() => setEvaluatingSlipId(null)} style={{ justifySelf: "start", display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 10, border: "1px solid rgba(87,170,120,.35)", background: "rgba(43,115,70,.14)", color: "#9be0b4", fontWeight: 800, cursor: "pointer" }}>
                        <ArrowLeft size={17} /> Zurück zu meinen Scheinen
                      </button>
                      <div className={styles.slipsHero}>
                        <div>
                          <span className={styles.slipsEyebrow}>COURTVISION · SCHEIN-AUSWERTUNG</span>
                          <h2>Schein #{String(savedSlips.length - savedSlips.findIndex((item) => item.id === evaluationSlip.id)).padStart(4, "0")}</h2>
                          <p>{new Date(evaluationSlip.createdAt).toLocaleString("de-DE")} · {evaluationSlip.picks.length} Tipps</p>
                        </div>
                        <div className={styles.slipsHeroIcon}><BarChart3 size={34} /></div>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: 10 }}>
                        <div className={styles.slipSummaryCard} style={{ display: "grid", alignContent: "center", justifyItems: "start", gap: 6, minWidth: 0 }}><small style={{ lineHeight: 1.3 }}>Trefferquote</small><strong style={{ fontSize: 32, lineHeight: 1.1, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{hitRate === null ? "–" : `${hitRate.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`}</strong></div>
                        <div className={styles.slipSummaryCard} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "center", justifyItems: "start", gap: 6, minWidth: 0 }}><small style={{ display: "block", lineHeight: 1.3 }}>Durchschnittsquote</small><strong style={{ display: "block", fontSize: 25, lineHeight: 1.15, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{averageOdds === null ? "–" : averageOdds.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
                        <div className={styles.slipSummaryCard}><small>Gewonnen</small><strong style={{ color: "#75d99c" }}>{counts.won}</strong></div>
                        <div className={styles.slipSummaryCard}><small>Verloren</small><strong style={{ color: "#ff8585" }}>{counts.lost}</strong></div>
                        <div className={styles.slipSummaryCard} style={{ gridColumn: "1 / -1", display: "grid", gap: 5 }}><small>Einzel-Tipps · je 1 Einheit Einsatz</small><strong style={{ color: individualProfitUnits > 0 ? "#75d99c" : individualProfitUnits < 0 ? "#ff8585" : "#f1f5f2", fontSize: 28, fontVariantNumeric: "tabular-nums" }}>{profitHasCompleteWinningOdds ? `${individualProfitUnits > 0 ? "+" : ""}${individualProfitUnits.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Einheiten` : "Nicht vollständig berechenbar"}</strong><span style={{ color: "#9eaaa3", fontSize: 12, lineHeight: 1.4 }}>Jeder Tipp einzeln mit 1 Einheit gerechnet: Gewinn = Quote − 1, Verlust = −1; Push/VOID = 0.</span></div>
                      </div>
                      <div className={styles.slipCard} style={{ padding: 16 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                          <strong style={{ fontSize: 17 }}>Einzelauswertung</strong>
                          <span style={{ color: evaluationSlip.status === "verloren" ? "#ff8585" : evaluationSlip.status === "gewonnen" ? "#75d99c" : "#e8bd75", fontWeight: 900 }}>Gesamtschein: {evaluationSlip.status}</span>
                        </div>
                        <div style={{ display: "grid", gap: 0, marginTop: 10 }}>
                          {evaluationSlip.picks.map((pick, index) => {
                            const isPlayerPick = pick.type === "Spieler";
                            const matchingPlayer = isPlayerPick
                              ? data.forecasts.flatMap((forecast) => forecast.playerProjections).find((player) => player.playerName.toLowerCase() === pick.name.toLowerCase())
                              : undefined;
                            const portrait = pick.playerImage || (matchingPlayer ? getPlayerImage(String(matchingPlayer.id)) : undefined);
                            const teamCode = pick.type === "Team" ? resolveTeamAbbreviation(pick.name, pick.teamAbbreviation) : "";
                            return (
                            <div key={`${evaluationSlip.id}-evaluation-${pick.id}-${index}`} style={{ display: "grid", gridTemplateColumns: "34px 48px minmax(0, 1fr) auto", gap: 10, alignItems: "center", padding: "13px 0", borderTop: "1px solid rgba(120,160,135,.18)" }}>
                              <span style={{ width: 30, height: 30, display: "grid", placeItems: "center", borderRadius: 9, background: "rgba(43,115,70,.18)", color: "#9be0b4", fontWeight: 900 }}>{index + 1}</span>
                              <div style={{ width: 48, height: 54, borderRadius: 10, overflow: "hidden", border: "1px solid rgba(87,170,120,.35)", background: "rgba(43,115,70,.14)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                                {isPlayerPick && portrait ? (
                                  <img src={portrait} alt={pick.name} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top center" }} />
                                ) : teamCode ? (
                                  <img src={getTeamLogo(teamCode)} alt={pick.name} loading="lazy" style={{ width: "82%", height: "82%", objectFit: "contain" }} />
                                ) : (
                                  <span style={{ color: "#9be0b4", fontWeight: 900 }}>{pick.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ display: "block", color: "#f1f5f2" }}>{pick.name}</strong>
                                <span style={{ display: "block", color: "#aebbb5", fontSize: 12, marginTop: 3 }}>{pick.type}{pick.market ? ` · ${pick.market}` : ""} · {pick.gameLabel}</span>
                                <span style={{ display: "block", color: pick.direction === "UNDER" ? "#7fc8f2" : "#75d99c", fontSize: 13, fontWeight: 800, marginTop: 4 }}>{pick.market === "WINNER" ? "SIEGER" : pick.market === "HANDICAP" ? `HANDICAP ${pick.line > 0 ? "+" : ""}${pick.line}` : `${pick.direction} ${pick.line}`}{typeof pick.actualValue === "number" ? ` · Ist ${pick.actualValue}` : ""}</span>
                                {pick.resultReason && <span style={{ display: "block", color: "#9eaaa3", fontSize: 12, marginTop: 3 }}>{pick.resultReason}</span>}
                              </div>
                              <div style={{ textAlign: "right", minWidth: 75 }}>
                                <strong style={{ color: labelColor(pick.result), fontSize: 13 }}>{resultLabel(pick.result)}</strong>
                                {typeof pick.odds === "number" && <span style={{ display: "block", color: "#aebbb5", fontSize: 12, marginTop: 4 }}>Quote {pick.odds.toFixed(2)}</span>}
                              </div>
                            </div>
                            );
                          })}
                        </div>
                        <p style={{ margin: "12px 0 0", color: "#9eaaa3", fontSize: 12, lineHeight: 1.5 }}>Trefferquote = gewonnene Tipps ÷ (gewonnene + verlorene Tipps). Beispiel: 9 Gewinne und 3 Verluste ergeben 9 ÷ 12 = 75,0 %. Offene Tipps, Push und VOID zählen nicht mit. Ein einziger verlorener Tipp macht den gesamten Kombischein weiterhin verloren.</p>
                      </div>
                    </div>
                  );
                })()
              ) : (
              <>
              <div className={styles.slipsHero}>
                <div>
                  <span className={styles.slipsEyebrow}>COURTVISION NBA</span>
                  <h2>Meine Scheine</h2>
                  <p>Gespeicherte Wettkombis, Status und Einsätze auf einen Blick.</p>
                </div>
                <div className={styles.slipsHeroIcon}><Trophy size={34} /></div>
              </div>
              <div style={{ margin: "16px 0 22px", padding: 16, border: "1px solid rgba(100,180,130,.25)", borderRadius: 14, background: "rgba(25,75,48,.12)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div><strong style={{ color: "#8cdaa8" }}>Geräte-Synchronisierung</strong><p style={{ margin: "5px 0 0", color: "#aebbb5", fontSize: 13 }}>{syncStatus}</p></div>
                  <span style={{ color: cloudSyncEnabled ? "#75d99c" : "#e8bd75", fontSize: 12, fontWeight: 700 }}>{cloudSyncEnabled ? "CLOUD AKTIV" : "NICHT VERBUNDEN"}</span>
                </div>
                <div style={{ display: "flex", gap: 9, marginTop: 12, flexWrap: "wrap" }}>
                  <input aria-label="CourtVision Synchronisierungscode" type="password" value={syncToken} onChange={(event) => setSyncToken(event.target.value)} placeholder="Synchronisierungscode eingeben" autoComplete="off" style={{ flex: "1 1 220px", minWidth: 0, padding: "11px 12px", borderRadius: 9, border: "1px solid rgba(150,180,160,.3)", background: "rgba(0,0,0,.2)", color: "inherit" }} />
                  <button type="button" onClick={syncSlipsWithCloud} disabled={syncBusy || !syncToken.trim()} style={{ padding: "10px 16px", borderRadius: 9, border: 0, background: "#23834d", color: "white", fontWeight: 700, cursor: syncBusy ? "wait" : "pointer", opacity: syncBusy ? .7 : 1 }}>{syncBusy ? "Synchronisiere …" : "Jetzt synchronisieren"}</button>
                </div>
                <small style={{ display: "block", marginTop: 9, color: "#9eaaa3", lineHeight: 1.45 }}>Nutze auf Handy und Tablet denselben Code. Er wird nur lokal auf diesem Gerät gespeichert. Deine bisherigen Scheine werden beim ersten Abgleich mit den Cloud-Daten zusammengeführt.</small>
              </div>
              {savedSlips.length > 0 && (
                <div className={styles.slipSummaryGrid} style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 11 }}>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 3" }}><span className={styles.slipSummaryIcon}><Layers3 size={20} /></span><div><small>Gesamt Scheine</small><strong>{savedSlips.length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 3" }}><span className={`${styles.slipSummaryIcon} ${styles.slipSummaryStake}`}><Activity size={20} /></span><div><small>Gesamte Einsätze</small><strong>{savedSlips.reduce((sum, slip) => sum + slip.stake, 0).toLocaleString("de-DE", { style: "currency", currency: "EUR" })}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={styles.slipSummaryIcon} style={{ color: "#55df91", background: "rgba(46,180,105,.15)" }}><Trophy size={20} /></span><div><small>Gewonnen</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "gewonnen").length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={`${styles.slipSummaryIcon} ${styles.slipSummaryOpen}`}><CircleDot size={20} /></span><div><small>Offen</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "offen").length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={styles.slipSummaryIcon} style={{ color: "#ff8585", background: "rgba(220,75,75,.15)" }}><Activity size={20} /></span><div><small>Verloren</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "verloren").length}</strong></div></div>
                </div>
              )}
              {savedSlips.length > 0 && <div style={{ marginTop: 16 }}><BilanzPanel slips={savedSlips} /></div>}
              <div className={styles.slipsSectionHeading}>
                <div><span>DEINE WETTSCHEINE</span><h3>Gespeicherte Scheine</h3><p>Lokale Speicherung mit optionaler Synchronisierung zwischen deinen Geräten.</p></div>
                <span className={styles.slipsCount}>{savedSlips.length} {savedSlips.length === 1 ? "Schein" : "Scheine"}</span>
              </div>
              {savedSlips.length === 0 ? <EmptyState title="Noch keine gespeicherten Scheine" description="Erstelle unter Kombis eine Auswahl und speichere sie als Schein." /> : (
                <div className={styles.slipsList}>
                  {savedSlips.map((slip, slipIndex) => {
                    const status = slip.status.toLowerCase();
                    const statusClass = status === "gewonnen" ? styles.slipStatusWon : status === "verloren" ? styles.slipStatusLost : styles.slipStatusOpen;
                    const activePicks = slip.picks.filter((pick) => pick.result !== "push" && pick.result !== "void");
                    const hasCompleteOdds = activePicks.length > 0 && activePicks.every((pick) => typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1);
                    const totalOdds = activePicks.length === 0 ? 1 : hasCompleteOdds ? activePicks.reduce((product, pick) => product * (pick.odds as number), 1) : undefined;
                    const allSettled = slip.picks.every((pick) => ["gewonnen", "verloren", "push", "void"].includes(pick.result ?? ""));
                    const totalPayout = slip.status === "verloren" ? 0 : allSettled && totalOdds !== undefined ? slip.stake * totalOdds : undefined;
                    const money = (value: number) => value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
                    return <article key={slip.id} className={styles.slipCard}>
                      <div className={styles.slipCardHeader}>
                        <div className={styles.slipIdentity}><span className={styles.slipTicketIcon}><Layers3 size={22} /></span><div><strong>Schein #{String(savedSlips.length - slipIndex).padStart(4, "0")}</strong><small><CalendarDays size={13} /> {new Date(slip.createdAt).toLocaleString("de-DE")}</small></div></div>
                        <div className={styles.slipTotalOdds}><small>Gesamtquote</small><strong>{totalOdds === undefined ? "–" : totalOdds.toFixed(2)}</strong></div>
                        <span className={`${styles.slipStatus} ${statusClass}`}><i />{slip.status}</span>
                        <div className={styles.slipFinancials}>
                          <div className={styles.slipMoney}><small>Einsatz</small><strong>{money(slip.stake)}</strong></div>
                          <div className={styles.slipPayout}><span>{slip.status === "verloren" ? "Auszahlung" : "Auszahlung"}</span><strong>{totalPayout === undefined ? "–" : money(totalPayout)}</strong></div>
                        </div>
                        <button type="button" onClick={() => restoreSavedSlip(slip)} aria-label="Schein in Kombi-Builder zurückholen" title="Schein bearbeiten" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, border: "1px solid rgba(87,170,120,.35)", borderRadius: 9, color: "#78c995", background: "rgba(43,115,70,.14)", cursor: "pointer" }}><Undo2 size={17} /></button>
                        <button type="button" onClick={() => setEvaluatingSlipId(slip.id)} style={{ padding: "8px 11px", border: "1px solid rgba(87,170,120,.4)", borderRadius: 9, color: "#9be0b4", background: "rgba(43,115,70,.14)", fontWeight: 800, cursor: "pointer" }}>Auswerten</button>
                        <button type="button" className={styles.slipDelete} onClick={() => setSavedSlips((items) => items.filter((item) => item.id !== slip.id))}>Löschen</button>
                      </div>
                      <div className={styles.slipLegs}>
                        {slip.picks.map((pick, index) => {
                          const isPlayerPick = pick.type === "Spieler";
                          const matchingPlayer = isPlayerPick
                            ? data.forecasts.flatMap((forecast) => forecast.playerProjections).find((player) => player.playerName.toLowerCase() === pick.name.toLowerCase())
                            : undefined;
                          const portrait = pick.playerImage || (matchingPlayer ? getPlayerImage(String(matchingPlayer.id)) : undefined);
                          const [awayCode, homeCode] = pick.gameLabel.split(/\s+vs\.?\s+/i).map((value) => value.trim().toUpperCase());
                          const teamCode = pick.type === "Team" ? resolveTeamAbbreviation(pick.name) : "";
                          return <div key={`${slip.id}-${index}`} className={styles.slipLeg}>
                            <span className={styles.slipLegNumber}>{index + 1}</span>
                            {isPlayerPick ? <div className={styles.slipPlayerPortrait}>
                              {portrait ? <img src={portrait} alt={pick.name} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <span>{pick.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}
                            </div> : <div className={styles.slipPlayerPortrait}>
                              {teamCode ? <img src={getTeamLogo(teamCode)} alt={pick.name} loading="lazy" /> : <Layers3 size={25} />}
                            </div>}
                            <div className={styles.slipLegMain}>
                              <strong>{pick.name}</strong>
                              <div className={styles.slipLegMeta}><span>{pick.type}{pick.market ? ` · ${pick.market}` : ""}</span>
                                {awayCode && homeCode && <span className={styles.slipMatchupLogos}><img src={getTeamLogo(awayCode)} alt={awayCode} loading="lazy" /><small>vs.</small><img src={getTeamLogo(homeCode)} alt={homeCode} loading="lazy" /></span>}
                              </div>
                              <span className={`${styles.slipDirectionText} ${pick.direction === "UNDER" ? styles.slipUnderText : styles.slipOverText}`}>{pick.market === "WINNER" ? "Sieger" : pick.market === "HANDICAP" ? `Handicap ${pick.line > 0 ? "+" : ""}${pick.line}` : `${pick.market === "PTS" ? "Punkte" : pick.market === "REB" ? "Rebounds" : pick.market === "AST" ? "Assists" : pick.market ?? pick.type} · ${pick.direction} ${pick.line}`}</span>
                            </div>
                            <div style={{ display: "grid", justifyItems: "end", gap: 4 }}>
                              {typeof pick.odds === "number" && Number.isFinite(pick.odds) && <span className={styles.slipLegOdds}>Quote {pick.odds.toFixed(2)}</span>}
                              {pick.result && pick.result !== "offen" && <small style={{ color: pick.result === "gewonnen" ? "#75d99c" : pick.result === "verloren" ? "#ff8585" : "#e8bd75", fontWeight: 800 }}>{pick.result === "gewonnen" ? "Gewonnen" : pick.result === "verloren" ? "Verloren" : pick.result === "push" ? "Push" : "VOID"}{typeof pick.actualValue === "number" ? ` · Ist ${pick.actualValue}` : ""}</small>}
                              {pick.resultReason && <small style={{ color: "#aebbb5" }}>{pick.resultReason}</small>}
                            </div>
                          </div>;
                        })}
                      </div>
                      <div className={styles.slipCardFooter}><span><CircleDot size={14} /> {slip.picks.length} {slip.picks.length === 1 ? "Tipp" : "Tipps"}</span><span>{slip.checkedAt ? `Zuletzt geprüft: ${new Date(slip.checkedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : "Automatische Auswertung aktiv · Prüfung alle 60 Sekunden"}</span></div>
                    </article>;
                  })}
                </div>
              )}
              </>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
