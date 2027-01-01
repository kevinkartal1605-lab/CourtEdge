"use client";

import { useMemo, useState, useEffect } from "react";
import {
  Search,
  ChevronRight,
  ArrowLeft,
  UserRound,
} from "lucide-react";
import type {
  PlayerProjection,
  PlayerSeasonStat,
  PlayerGameStat,
  PositionDefense,
} from "../../lib/nba/types";
import { PositionDefensePanel, ShotProfilePanel } from "./PlayerMatchupPanels";
import { LinePicker, PickerStyleSwitch, usePickerStyle } from "./LinePicker";
import styles from "./CourtVisionDashboard.module.css";
import { resolveTeamAbbreviation, getPlayerImage, valueText, optionalValue, shortDate, shootingLine, shootingPercentage, TeamLogo, EmptyState, average } from "./shared";
import type { RecentItem } from "./Overview";
import { FactorList, RestBadge } from "./ProjectionFactors";
import { useBackNavigation } from "./useBackNavigation";
import AthleteBioCard from "../sport/AthleteBioCard";
import { FavStar, FavLineButton } from "../sport/FavButtons";
import VsPanel from "./VsPanel";

type PlayerEntry = {
  id: string;
  name: string;
  team: string;
  season?: PlayerSeasonStat;
  projection?: PlayerProjection;
};


export default function PlayerCenter({
  players,
  projections,
  onAddToSlip,
  focus,
  onViewed,
  positionDefense = [],
}: {
  players: PlayerSeasonStat[];
  projections: PlayerProjection[];
  /** Defense vs. Position aller Teams mit anstehendem Spiel */
  positionDefense?: PositionDefense[];
  /** Von außen gewünschtes Spielerprofil (z. B. Klick auf einen Namen im Schein) */
  focus?: { id?: string; name: string; key: number } | null;
  onViewed?: (item: RecentItem) => void;
  onAddToSlip: (playerId: string, market: "points" | "rebounds" | "assists" | "threes" | "double-double" | "triple-double", direction: "OVER" | "UNDER", line: number, venue: "all" | "home" | "away") => void;
}) {
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("Alle");
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  // Zurück-Taste schließt das Profil statt die App
  const backToList = useBackNavigation("player", selectedPlayer, setSelectedPlayer, null);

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

    // Spielt ein Spieler in mehreren angezeigten Spielen, zählt das nächste
    // (die Liste kommt nach Anwurf sortiert).
    projections.forEach((projection) => {
      const existing = entries.get(projection.id);
      if (existing?.projection) return;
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
  // Für „Zuletzt angesehen" auf dem Dashboard merken.
  useEffect(() => {
    if (selected) onViewed?.({ kind: "player", id: selected.id, name: selected.name });
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
        onBack={backToList}
        onAddToSlip={onAddToSlip}
        positionDefense={positionDefense}
      />
    );
  }

  return (
    <section style={{ display: "grid", gap: 20 }}>
      <div className={styles.statsPanel}>
        <div className={styles.statsPanelHeader}>
          <p style={{ margin: 0, color: "#a39c92", fontSize: 14 }}>Spieler suchen und Profil öffnen.</p>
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

  // Ohne Einsatz in dieser Saison „–“ statt irreführender 0,0
  const fromSeason = season && season.gamesPlayed > 0 ? season : undefined;
  const fromProjection = projection && projection.gamesPlayed > 0 ? projection : undefined;
  const pts = fromSeason?.pointsPerGame ?? fromProjection?.seasonAverage;
  const reb = fromSeason?.reboundsPerGame ?? fromProjection?.reboundsSeasonAverage;
  const ast = fromSeason?.assistsPerGame ?? fromProjection?.assistsSeasonAverage;
  const noGames = !fromSeason && !fromProjection;

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        textAlign: "left", border: "1px solid rgba(242,193,78,.22)", borderLeft: "4px solid #f2c14e",
        borderRadius: 0, padding: 16, background: "linear-gradient(135deg, #3a0b10, #1a0507)",
        color: "#f3ece0", cursor: "pointer", display: "grid", font: "inherit",
        gap: 13, minWidth: 0, boxShadow: "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{
          width: 66, height: 66, flexShrink: 0, borderRadius: "50%", border: "2px solid #f2c14e",
          background: "#2a0a0e", overflow: "hidden", display: "grid", placeItems: "center",
        }}>
          {!imageFailed ? (
            <img
              src={getPlayerImage(player.id)}
              alt={player.name}
              loading="lazy"
              onError={() => setImageFailed(true)}
              style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
            />
          ) : <UserRound size={28} color="#7f7a72" />}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong style={{ display: "block", fontFamily: "var(--cv-font-display), sans-serif", fontWeight: 400, fontSize: 22, letterSpacing: 1, lineHeight: 1.1 }}>{player.name}</strong>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 5,
            marginTop: 5, fontSize: 12, color: "#bba98e",
          }}>
            <TeamLogo abbreviation={player.team} size={20} />
            {player.team || "Team nicht verfügbar"}
            {noGames && <span style={{ color: "#7f7a72" }}>· noch kein Einsatz</span>}
          </span>
        </div>
        <ChevronRight size={18} color="#f2c14e" />
      </div>

      <div style={{
        display: "grid", gridTemplateColumns: "repeat(3, 1fr)",
        gap: 7, paddingTop: 12, borderTop: "1px solid rgba(242,193,78,.18)",
      }}>
        {[
          { label: "PTS", value: pts },
          { label: "REB", value: reb },
          { label: "AST", value: ast },
        ].map((metric) => (
          <div key={metric.label} style={{ textAlign: "center" }}>
            <span style={{ display: "block", fontSize: 10, fontWeight: 700, color: "#bba98e", letterSpacing: 1 }}>{metric.label}</span>
            <strong style={{ display: "block", marginTop: 4, fontFamily: "var(--cv-font-display), sans-serif", fontWeight: 400, fontSize: 26, color: metric.label === "PTS" ? "#f2c14e" : "#f3ece0" }}>
              {metric.value === undefined ? "–" : valueText(metric.value)}
            </strong>
          </div>
        ))}
      </div>

      <span style={{
        fontSize: 12, color: "#726656", fontWeight: 700,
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
  positionDefense = [],
}: {
  player: PlayerEntry;
  positionDefense?: PositionDefense[];
  onBack: () => void;
  onAddToSlip: (playerId: string, market: "points" | "rebounds" | "assists" | "threes" | "double-double" | "triple-double", direction: "OVER" | "UNDER", line: number, venue: "all" | "home" | "away") => void;
}) {
  const [betDirection, setBetDirection] = useState<"OVER" | "UNDER">("OVER");
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [metric, setMetric] = useState<"points" | "rebounds" | "assists" | "threes" | "double-double" | "triple-double">("points");
  const [imageFailed, setImageFailed] = useState(false);
  // Startlinie knapp unter dem Saisonschnitt (z. B. 36,3 → 35,5), damit die Trefferquote etwas aussagt
  const startLines = () => {
    const near = (avg: number | undefined, fallback: number) => (avg && avg > 1 ? Math.floor(avg - 0.5) + 0.5 : fallback);
    return {
      points: near(player.season?.pointsPerGame ?? player.projection?.seasonAverage, 20),
      rebounds: near(player.season?.reboundsPerGame ?? player.projection?.reboundsSeasonAverage, 10),
      assists: near(player.season?.assistsPerGame ?? player.projection?.assistsSeasonAverage, 6),
      threes: near(average((player.projection?.recentGames ?? []).slice(0, 15).map((g) => g.threePointersMadePerGame ?? 0)) ?? undefined, 1.5),
    };
  };
  const [thresholds, setThresholds] = useState(startLines);
  useEffect(() => { setThresholds(startLines()); }, [player.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [customThreshold, setCustomThreshold] = useState("");
  const [pickerStyle, setPickerStyle] = usePickerStyle();

  const season = player.season;
  const projection = player.projection;
  const recentGames = projection?.recentGames ?? [];
  const venueGames = useMemo(
    () => venue === "all" ? recentGames : recentGames.filter((game) => game.homeAway === venue),
    [recentGames, venue]
  );

  // Wert eines Spiels für den gewählten Markt (Dreier = getroffene Dreier im Spiel)
  const valueOf = (game: (typeof recentGames)[number]) => metric === "threes" ? (game.threePointersMadePerGame ?? 0) : metric === "points" || metric === "rebounds" || metric === "assists" ? game[metric] : 0;
  const mateId = (name: string) => projection?.withoutSplits?.find((split) => split.name.endsWith(name))?.id;
  const recentValues = useMemo(
    () => venueGames.slice(0, period).map((game) => {
      const categories = [game.points, game.rebounds, game.assists];
      const achieved = metric === "double-double"
        ? categories.filter((value) => value >= 10).length >= 2
        : metric === "triple-double"
          ? categories.filter((value) => value >= 10).length >= 3
          : false;
      return { ...game, value: metric === "double-double" || metric === "triple-double" ? (achieved ? 1 : 0) : valueOf(game) };
    }),
    [venueGames, period, metric]
  );

  const selectedGames = useMemo(() => venueGames.slice(0, period), [venueGames, period]);

  const thresholdOptions = {
    points: [5, 10, 15, 20, 25, 30],
    rebounds: [5, 10, 15],
    assists: [2, 4, 6, 8, 10],
    threes: [1, 2, 3, 4, 5],
    "double-double": [1],
    "triple-double": [1],
  };

  const threshold = metric === "double-double" || metric === "triple-double" ? 1 : thresholds[metric];
  const isHit = (value: number) => betDirection === "UNDER" ? value < threshold : value >= threshold;
  const successfulGames = recentValues.filter((game) => isHit(game.value)).length;
  const recentAverage = average(recentValues.map((game) => game.value));
  const filteredLast15Average = average(venueGames.slice(0, 15).map((game) => metric === "double-double" ? ([game.points, game.rebounds, game.assists].filter((value) => value >= 10).length >= 2 ? 1 : 0) : metric === "triple-double" ? ([game.points, game.rebounds, game.assists].filter((value) => value >= 10).length >= 3 ? 1 : 0) : valueOf(game)));

  const seasonAverage =
    metric === "points"
      ? season?.pointsPerGame ?? projection?.seasonAverage
      : metric === "rebounds"
        ? season?.reboundsPerGame ?? projection?.reboundsSeasonAverage
        : metric === "threes"
          ? average(recentGames.map((g) => g.threePointersMadePerGame ?? 0)) ?? undefined
          : season?.assistsPerGame ?? projection?.assistsSeasonAverage;

  // Heim/Auswärts über die ganze Saison (für Punkte, Rebounds und Assists).
  const splitMetric = metric === "points" || metric === "rebounds" || metric === "assists" ? metric : null;
  const homeSplit = projection?.venueSplits?.home;
  const awaySplit = projection?.venueSplits?.away;
  const homeAwayAverage = splitMetric
    ? homeSplit?.[splitMetric] ?? (splitMetric === "points" ? projection?.homeAverage : null)
    : null;
  const awayAverage = splitMetric
    ? awaySplit?.[splitMetric] ?? (splitMetric === "points" ? projection?.awayAverage : null)
    : null;

  const metricLabel =
    metric === "points" ? "Punkte" : metric === "rebounds" ? "Rebounds" : metric === "assists" ? "Assists" : metric === "threes" ? "Dreier" : metric === "double-double" ? "Double-Doubles" : "Triple-Doubles";

  const isMilestoneMetric = metric === "double-double" || metric === "triple-double";
  const activePicker = isMilestoneMetric ? "standard" : pickerStyle;
  const chartMax = isMilestoneMetric
    ? 1
    : activePicker === "grip"
      ? Math.max(1, ...recentValues.map((game) => game.value)) * 1.15
      : Math.max(1, threshold * 1.25, ...recentValues.map((game) => game.value));
  const setLine = (value: number) => {
    const clean = Math.max(0, Math.round(value * 2) / 2);
    if (metric === "double-double" || metric === "triple-double") return;
    setThresholds((current) => ({ ...current, [metric]: clean }));
    setCustomThreshold("");
  };
  // Linie im Diagramm ziehen (Griff-Ansicht): Höhe des Fingers -> Linie
  const dragLine = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activePicker !== "grip") return;
    if (event.type === "pointermove" && event.buttons === 0 && event.pointerType === "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fromBottom = rect.bottom - event.clientY - chartBase;
    setLine(Math.min(chartMax, Math.max(0.5, (fromBottom / chartHeight) * chartMax)));
  };
  const pickerCenter = average(selectedGames.map((game) => valueOf(game))) ?? threshold;
  const chartHeight = 145;
  // Feste Zeilen unter dem Balken (Datum, Logo, Minuten, Minuten-Unterschied) – daraus
  // ergibt sich genau, wo der Balken beginnt (für die Linie und das Ziehen).
  const ROW_GAP = 4;
  const chartBase = ROW_GAP + 12 + ROW_GAP + 22 + ROW_GAP + 12 + ROW_GAP + 12 + 1;
  const chartTotal = 16 + ROW_GAP + chartHeight + chartBase;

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
          ) : <UserRound size={42} color="#7f7a72" />}
        </div>
        <div className={styles.profileHeaderInfo}>
          <span className={styles.sectionEyebrow}>SPIELERPROFIL</span>
          <h2>{player.name}</h2>
          <span className={styles.profileTeam}><TeamLogo abbreviation={player.team} size={27} />{player.team || "Team nicht verfügbar"}</span>
          <div style={{ margin: "8px 0" }}><FavStar fav={{ kind: "player", sport: "nba", id: String(player.id), name: player.name, teamId: player.team || undefined, team: player.team, image: getPlayerImage(player.id) }} /></div>
          {season && <p>{season.gamesPlayed} absolvierte Spiele · {valueText(season.minutesPerGame)} Minuten pro Spiel</p>}
        </div>
      </div>

      <AthleteBioCard sport="nba" id={String(player.id)} />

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
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, width: "100%" }}>
            <div style={{ minWidth: 0 }}><span className={styles.sectionEyebrow}>LEISTUNGSVERLAUF</span><h3>{metricLabel} der letzten Spiele</h3></div>
            <PickerStyleSwitch value={activePicker} onChange={setPickerStyle} disabled={isMilestoneMetric} />
          </div>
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
          {([["points", "Punkte"], ["rebounds", "Rebounds"], ["assists", "Assists"], ["threes", "Dreier"], ["double-double", "DD"], ["triple-double", "TD"]] as const).map(([value, label]) => (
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
                  style={{ padding: "8px 12px", borderRadius: 0, border: betDirection === direction ? "1px solid #f2c14e" : "1px solid rgba(242,193,78,.3)", background: betDirection === direction ? "linear-gradient(180deg, #f2c14e, #c8962a)" : "rgba(42,10,14,.8)", color: betDirection === direction ? "#120405" : "#f3ece0", fontWeight: 800 }}>
                  {direction}
                </button>
              ))}
            </div>
            {activePicker !== "standard" ? (
              <div style={{ flex: "1 1 100%", minWidth: 0, maxWidth: "100%" }}>
              <LinePicker
                style={activePicker}
                values={recentValues.map((game) => game.value)}
                line={threshold}
                direction={betDirection}
                onLine={setLine}
                unit={metricLabel}
                center={pickerCenter}
              />
              </div>
            ) : (<>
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
              placeholder="eigene"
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
                border: "1px solid rgba(242,193,78,.45)",
                borderRadius: 0,
                fontSize: 14,
                fontWeight: 700,
                color: "#f3ece0",
                background: "rgba(0,0,0,.35)",
                outlineOffset: 2,
              }}
            />
            </>)}
            <button
              type="button"
              disabled={!Number.isFinite(customThreshold.trim() ? Number(customThreshold.replace(",", ".")) : threshold) || (customThreshold.trim() ? Number(customThreshold.replace(",", ".")) < 0 : threshold < 0)}
              onClick={() => onAddToSlip(player.id, metric, betDirection, customThreshold.trim() ? Number(customThreshold.replace(",", ".")) : threshold, venue)}
              style={{ height: 38, padding: "8px 12px", border: 0, borderRadius: 0, background: "linear-gradient(180deg, #e23d3d, #8e1219)", color: "#fff2c2", fontWeight: 700, letterSpacing: 1, cursor: "pointer" }}
            >
              Zum Wettschein
            </button>
            {(metric === "double-double" || metric === "triple-double") && (() => {
              const dd = metric === "double-double";
              const label = dd ? "Double-Double" : "Triple-Double";
              return <FavLineButton fav={{ kind: "line", target: "player", sport: "nba", id: String(player.id), name: player.name, teamId: player.team || undefined, team: player.team, image: getPlayerImage(player.id), stat: dd ? "dd" : "td", statLabel: label, unit: label, line: 0.5, dir: betDirection }} />;
            })()}
            {(metric === "points" || metric === "rebounds" || metric === "assists" || metric === "threes") && (() => {
              const l = customThreshold.trim() ? Number(customThreshold.replace(",", ".")) : threshold;
              if (!Number.isFinite(l) || l < 0) return null;
              const label = metric === "points" ? "Punkte" : metric === "rebounds" ? "Rebounds" : metric === "threes" ? "Dreier" : "Assists";
              return <FavLineButton fav={{ kind: "line", target: "player", sport: "nba", id: String(player.id), name: player.name, teamId: player.team || undefined, team: player.team, image: getPlayerImage(player.id), stat: metric, statLabel: label, unit: label, line: l, dir: betDirection }} />;
            })()}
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
              style={{ height: chartTotal, overflow: "visible", touchAction: activePicker === "grip" ? "none" : undefined, cursor: activePicker === "grip" ? "ns-resize" : undefined }}
              onPointerDown={(event) => { if (activePicker === "grip") { event.currentTarget.setPointerCapture(event.pointerId); dragLine(event); } }}
              onPointerMove={(event) => { if (activePicker === "grip" && event.currentTarget.hasPointerCapture(event.pointerId)) dragLine(event); }}
            >
              <div className={styles.thresholdLine} style={{ bottom: `${chartBase + (Math.min(threshold, chartMax) / chartMax) * chartHeight}px`, ...(activePicker === "grip" ? { borderTop: "2px dashed #fff" } : {}) }}>
                <span>{String(threshold).replace(".", ",")} {metricLabel}</span>
                {activePicker === "grip" && (
                  <b style={{ position: "absolute", left: -6, top: -16, padding: "4px 9px", borderRadius: 10, background: "#fff", color: "#1a0d05", fontSize: 14, fontWeight: 900, boxShadow: "0 0 0 4px rgba(226,60,60,.6), 0 4px 12px rgba(0,0,0,.6)" }}>⇕ {String(threshold).replace(".", ",")}</b>
                )}
              </div>
              {recentValues.map((game, index) => {
                const reached = isHit(game.value);
                return (
                  <div className={styles.chartColumn} key={`${game.date}-${game.opponent}-${index}`} style={{ gap: ROW_GAP }}>
                    <strong style={{ height: 16, lineHeight: "16px", flexShrink: 0 }}>{game.value}</strong>
                    <div className={styles.chartBarArea} style={{ height: chartHeight, flexShrink: 0, position: "relative" }}>
                      <div className={`${styles.chartBar} ${reached ? styles.chartBarSuccess : styles.chartBarFail}`} style={{ height: `${Math.max(3, (game.value / chartMax) * chartHeight)}px` }} title={`${game.opponent}: ${game.value} ${metricLabel}`} />
                      {game.without?.length ? (
                        // „ohne Wemby“ senkrecht im Balken, von unten nach oben lesbar
                        <span style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%) rotate(180deg)", writingMode: "vertical-rl", whiteSpace: "nowrap", fontSize: 11, fontWeight: 800, color: "#fff", textShadow: "0 1px 2px rgba(0,0,0,.8)", pointerEvents: "none", maxHeight: chartHeight - 8, overflow: "hidden" }}>
                          ohne {game.without.map(shortMateName).join(", ")}
                        </span>
                      ) : null}
                    </div>
                    <span style={{ height: 12, lineHeight: "12px", flexShrink: 0 }}>{shortDate(game.date).slice(0, 5)}</span>
                    <span style={{ height: 22, flexShrink: 0, display: "flex", alignItems: "center" }}>
                      {resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent) ? <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent)} size={22} /> : null}
                    </span>
                    <span title="Gespielte Minuten" style={{ height: 12, lineHeight: "12px", flexShrink: 0 }}>{typeof game.minutes === "number" ? `${game.minutes} Min` : "–"}</span>
                    {(() => {
                      // Unterschied zu seinem Saisonschnitt an Minuten
                      const avgMin = projection?.minutesPerGame;
                      const diff = typeof game.minutes === "number" && avgMin ? Math.round(game.minutes - avgMin) : undefined;
                      return (
                        <span title="Minuten im Vergleich zu seinem Schnitt" style={{ height: 12, lineHeight: "12px", flexShrink: 0, fontWeight: 800, color: diff === undefined || Math.abs(diff) < 2 ? undefined : diff > 0 ? "#4fca83" : "#e25b4f" }}>
                          {diff === undefined ? "" : diff === 0 ? "±0" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`}
                        </span>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            {(() => {
              // Wer hat in welchen Spielen gefehlt? („ohne Wembanyama: 28.12., 22.12.“)
              const byName = new Map<string, string[]>();
              for (const g of recentValues) for (const name of g.without ?? []) byName.set(name, [...(byName.get(name) ?? []), shortDate(g.date).slice(0, 5)]);
              if (!byName.size) return null;
              return (
                <div style={{ display: "grid", gap: 6, margin: "4px 0 12px" }}>
                  {[...byName].map(([name, dates]) => (
                    <div key={name} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <MissingMate name={name} id={mateId(name)} />
                      <span><b>Ohne {name}</b> <span style={{ opacity: 0.7 }}>({dates.length} {dates.length === 1 ? "Spiel" : "Spiele"}: {dates.join(", ")})</span></span>
                    </div>
                  ))}
                </div>
              );
            })()}

            <div className={styles.thresholdSummary}>
              <strong>{successfulGames} von {recentValues.length} Spielen</strong>
              <span>{betDirection === "UNDER" ? `unter ${threshold.toLocaleString("de-DE")} ${metricLabel}` : `mindestens ${threshold.toLocaleString("de-DE")} ${metricLabel}`}</span>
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
        {(() => {
          // Minuten: erwartet im nächsten Spiel vs. zuletzt gespielt
          const mins = recentValues.map((g) => g.minutes).filter((m): m is number => typeof m === "number" && m > 0);
          const recentMin = mins.length ? mins.reduce((s, m) => s + m, 0) / mins.length : null;
          const expected = projection?.expectedMinutes;
          if (!expected && recentMin === null) return null;
          return (
            <div className={styles.profileAverages}>
              <div><span>Erwartete Minuten</span><strong>{expected ? `~${Math.round(expected)}` : "–"}</strong></div>
              <div><span>Ø Minuten letzte {mins.length || period}</span><strong>{recentMin === null ? "–" : recentMin.toFixed(1).replace(".", ",")}</strong></div>
              <div><span>Saison Ø Minuten</span><strong>{projection?.minutesPerGame ? projection.minutesPerGame.toFixed(1).replace(".", ",") : "–"}</strong></div>
            </div>
          );
        })()}
      </div>

      {projection?.withoutSplits?.length ? (
        <div className={styles.profilePanel}>
          <span className={styles.sectionEyebrow}>MIT / OHNE</span>
          <h3>Punkte ohne wichtige Mitspieler</h3>
          {projection.withoutSplits.map((split) => {
            const diff = split.points - split.withPoints;
            if (split.games < 2) return (
              <div key={split.id} style={{ padding: "8px 0", borderTop: "1px solid rgba(255,255,255,.08)" }}>
                Ohne <b>{split.name}</b>
                {split.today && <b style={{ marginLeft: 6, fontSize: 11, color: "#1a0d05", background: "#e8b339", borderRadius: 5, padding: "1px 5px" }}>fehlt heute</b>}
                <br /><small style={{ opacity: 0.7 }}>{split.games === 0 ? "Hat diese Saison noch kein Spiel gefehlt" : "Erst 1 Spiel ohne ihn"} – zu wenig für einen Vergleich · mit ihm {valueText(split.withPoints)} Pkt</small>
              </div>
            );
            return (
              <div key={split.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: "1px solid rgba(255,255,255,.08)" }}>
                <span>
                  Ohne <b>{split.name}</b>
                  {split.today && <b style={{ marginLeft: 6, fontSize: 11, color: "#1a0d05", background: "#e8b339", borderRadius: 5, padding: "1px 5px" }}>fehlt heute</b>}
                  <br /><small style={{ opacity: 0.7 }}>{split.games} Spiele ohne · {split.withGames} mit ihm ({valueText(split.withPoints)} Pkt)</small>
                  {split.minutes !== undefined && split.withMinutes !== undefined && (() => {
                    const md = split.minutes - split.withMinutes;
                    return <><br /><small>Minuten: <b>{valueText(split.minutes)}</b> ohne, {valueText(split.withMinutes)} mit ihm <b style={{ color: md >= 1 ? "#4fca83" : md <= -1 ? "#e25b4f" : undefined }}>({md >= 0 ? "+" : "−"}{Math.abs(md).toFixed(1).replace(".", ",")})</b></small></>;
                  })()}
                </span>
                <strong style={{ whiteSpace: "nowrap", color: diff >= 1 ? "#4fca83" : diff <= -1 ? "#e25b4f" : undefined }}>
                  {valueText(split.points)} Pkt <small>({diff >= 0 ? "+" : ""}{diff.toFixed(1).replace(".", ",")})</small>
                </strong>
              </div>
            );
          })}
          <p className={styles.dataNote}>Diese Saison, nur Spiele fürs aktuelle Team. Bei wenigen Spielen ohne ihn ist das Zufall – die Prognose rechnet Ausfälle deshalb vorsichtig ein.</p>
        </div>
      ) : null}

      <VsPanel playerId={player.id} metric={metric === "threes" ? "points" : metric} defaultOpponent={projection?.opponentAbbreviation} />

      <ShootingStatsPanel title="Saison-Durchschnitt" games={seasonShooting} />

      <ShotProfilePanel projection={projection} />

      <PositionDefensePanel
        projection={projection}
        season={season}
        defense={positionDefense.find((item) => item.defenseTeam === projection?.opponentAbbreviation?.toUpperCase() && item.group === projection?.positionGroup)}
      />

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPLIT-ANALYSE</span>
        <h3>Heim- und Auswärtswerte{splitMetric ? ` · ${metricLabel}` : ""}</h3>
        {homeAwayAverage !== null && homeAwayAverage !== undefined && awayAverage !== null && awayAverage !== undefined ? (
          <>
            <div className={styles.profileSplitGrid}>
              <div><span>Heim{homeSplit ? ` (${homeSplit.games} Spiele)` : ""}</span><strong>{valueText(homeAwayAverage)}</strong></div>
              <div><span>Auswärts{awaySplit ? ` (${awaySplit.games} Spiele)` : ""}</span><strong>{valueText(awayAverage)}</strong></div>
            </div>
            {homeSplit && awaySplit && <p className={styles.dataNote}>Ganze Saison. Bei wenigen Spielen zählt der Unterschied in der Prognose nur gedämpft.</p>}
          </>
        ) : (
          <p className={styles.noChartData}>Keine getrennten Heim- und Auswärtswerte für diese Auswahl verfügbar.</p>
        )}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>COURTVISION</span>
        <h3>Spieler-Prognose</h3>
        {projection ? (
          <>
            <div className={styles.projectionStatsGrid}>
              {[
                { label: "Punkte", value: projection.pointsLine },
                { label: "Rebounds", value: projection.reboundsLine ?? projection.reboundsLast15Average },
                { label: "Assists", value: projection.assistsLine ?? projection.assistsLast15Average },
              ].map((item) => <div key={item.label}><span>{item.label}</span><strong>{valueText(item.value)}</strong></div>)}
            </div>
            <div className={styles.playerComparison}>
              <h4 style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                Nächstes Spiel: {projection.venue === "home" ? "Heimspiel" : projection.venue === "away" ? "Auswärtsspiel" : "–"}
                <RestBadge rest={projection.rest} />
                {projection.opponentRest?.backToBack && <span style={{ fontWeight: 600 }}>· Gegner auf Back-to-Back</span>}
              </h4>
              <FactorList adjustments={projection.adjustments} />
            </div>
            {projection.market && (
              <div className={styles.playerComparison}>
                <h4>Marktlinie Punkte · {projection.market.line.toLocaleString("de-DE")} ({projection.market.books} Buchmacher)</h4>
                <div><span>Faire Chance Über / Unter laut Markt</span><strong>{Math.round(projection.market.overProbability * 100)} % / {Math.round((1 - projection.market.overProbability) * 100)} %</strong></div>
                {projection.market.bookLines.map((item) => (
                  <div key={item.book}><span>{item.book} · {item.line.toLocaleString("de-DE")}</span><strong>Über {item.over.toFixed(2).replace(".", ",")} · Unter {item.under.toFixed(2).replace(".", ",")}</strong></div>
                ))}
                <p className={styles.dataNote}>US-Buchmacher als Maßstab – Betano liegt meist auf derselben Linie oder einen Punkt daneben.</p>
              </div>
            )}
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
          <p className={styles.noChartData}>Für diesen Spieler liegt aktuell keine individuelle CourtVision-Prognose vor.</p>
        )}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPIELPROTOKOLL</span>
        <h3>{venue === "all" ? "Letzte" : venue === "home" ? "Heim" : "Auswärts"} {period} Einzelspiele</h3>
        {selectedGames.length > 0 ? (
          <div className={styles.recentGamesScroll}>
            <table className={styles.recentGamesTable}>
              <thead>
                <tr><th>Datum</th><th>Gegner</th><th>Ort</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>FGM / FGA</th><th>FG%</th><th>3PM / 3PA</th><th>3P%</th><th>FTM / FTA</th><th>FT%</th></tr>
              </thead>
              <tbody>
                {selectedGames.map((game: PlayerGameStat, index) => (
                  <tr key={`${game.date}-${game.opponent}-${index}`}>
                    <td><div style={{display:"grid",justifyItems:"center",gap:3}}><span>{shortDate(game.date)}</span>{resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent) ? <TeamLogo abbreviation={resolveTeamAbbreviation(game.opponentAbbreviation, game.opponent)} size={22} /> : null}</div></td><td>{game.opponent}</td><td>{game.homeAway === "home" ? "Heim" : game.homeAway === "away" ? "Auswärts" : "–"}</td><td>{typeof game.minutes === "number" ? game.minutes : "–"}</td><td>{game.points}</td><td>{game.rebounds}</td><td>{game.assists}</td>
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

/** Kurzname für die Anzeige im Balken */
const MATE_SHORT: Record<string, string> = {
  Wembanyama: "Wemby", Antetokounmpo: "Giannis", "Gilgeous-Alexander": "SGA", Valanciunas: "JV",
  "Towns": "KAT", Jokic: "Jokić", "Jaren Jackson Jr.": "JJJ", "Jackson Jr.": "JJJ",
};
function shortMateName(name: string): string {
  if (MATE_SHORT[name]) return MATE_SHORT[name];
  return name.length > 11 ? `${name.slice(0, 10)}.` : name;
}

/** Kleines Spielerbild eines fehlenden Mitspielers (rot durchgestrichen), sonst Initialen */
function MissingMate({ name, id }: { name: string; id?: string }) {
  const [broken, setBroken] = useState(false);
  const initials = name.split(/[\s-]+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span style={{ position: "relative", boxSizing: "border-box", width: 22, height: 22, borderRadius: "50%", overflow: "hidden", background: "#3a1c1e", border: "2px solid #e8b339", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {id && !broken
        ? <img src={getPlayerImage(id)} alt={name} onError={() => setBroken(true)} style={{ width: "140%", height: "100%", objectFit: "cover", objectPosition: "top" }} />
        : <b style={{ fontSize: 9, color: "#e8b339" }}>{initials}</b>}
      <i style={{ position: "absolute", left: -2, right: -2, top: "50%", height: 2, background: "#e25b4f", transform: "rotate(-45deg)" }} />
    </span>
  );
}
