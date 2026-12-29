
"use client";

import SlipScreenshot from "./SlipScreenshot";
import { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { useDeepLink } from "../sport/deepLink";
import {
  Activity,
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  Layers3,
  Users,
  Trophy,
  ChevronRight,
  Radio,
  Swords,
} from "lucide-react";

import type {
  DashboardData,
} from "../../lib/nba/types";

import styles from "./CourtVisionDashboard.module.css";
import CombinedPicks, { KOMBI_MAX_AGE_MS, type Pick } from "./CombinedPicks";

const KOMBI_DRAFT_KEY = "courtvision-kombi-draft-v1";
import LiveCenter from "./LiveCenter";
import Matchups from "./Matchups";
import TopPicks from "./TopPicks";
import Overview, { type RecentItem } from "./Overview";
import PlayerCenter from "./PlayerCenter";
import TeamStatistics from "./TeamStatistics";
import SlipsView from "./SlipsView";
import { useSavedSlips, type SavedSlip } from "./useSavedSlips";
import { EmptyState } from "./shared";
import { useBackNavigation } from "./useBackNavigation";
import { TipAnalysis } from "./TipAnalysis";
import { rowFromPick } from "./tipModel";
import SportTabs from "../sport/SportTabs";

type View = "overview" | "live" | "matchups" | "combined" | "statistics" | "players" | "slips";

const PAGE_TITLES: Partial<Record<View, { title: string; text: string }>> = {
  live: { title: "Live", text: "Laufende Spiele, Live-Statistiken und deine offenen Scheine." },
  matchups: { title: "Begegnungen", text: "Prognosen, Spielkontext, Form und beste Tipps für jedes Spiel." },
  players: { title: "Spieler", text: "Spielerprofile, Statistiken, Leistungsentwicklung und Prognosen." },
  statistics: { title: "Teams", text: "Form, Punkte und Ergebnisse aller Teams." },
  combined: { title: "Kombis", text: "Top-Tipps mit Marktlinie und deine eigene Kombi." },
  slips: { title: "Scheine", text: "Gespeicherte Scheine, Bilanz und Auswertung." },
};

const NAV_ITEMS = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "live", label: "Live", icon: Radio },
  { id: "matchups", label: "Begegnungen", icon: Swords },
  { id: "players", label: "Spieler", icon: Users },
  { id: "statistics", label: "Teams", icon: BarChart3 },
  { id: "combined", label: "Kombis", icon: Layers3 },
  { id: "slips", label: "Scheine", icon: Trophy },
] as const;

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
    </nav>
  );
}


/* MAIN DASHBOARD */

export default function CourtVisionDashboard({
  data,
}: {
  data: DashboardData;
}) {
  const [activeView, setActiveView] = useState<View>("overview");
  // Zurück-Taste wechselt zum vorherigen Reiter statt die App zu schließen
  useBackNavigation("view", activeView, setActiveView, "overview");
  const [playerFocus, setPlayerFocus] = useState<{ id?: string; name: string; key: number } | null>(null);
  const [teamFocus, setTeamFocus] = useState<{ abbreviation: string; key: number } | null>(null);
  const [analysePick, setAnalysePick] = useState<Pick | null>(null);
  // Aus den Favoriten: /?player=ID&name=… oder /?team=ABK direkt öffnen
  const deep = useDeepLink();
  useEffect(() => {
    if (deep?.player) { setPlayerFocus({ id: deep.player, name: deep.name ?? "", key: Date.now() }); setActiveView("players"); }
    else if (deep?.team) { setTeamFocus({ abbreviation: deep.team, key: Date.now() }); setActiveView("statistics"); }
  }, [deep]);
  // Welche Bereiche schon einmal geöffnet wurden (die bleiben danach aufgebaut).
  const [visitedViews, setVisitedViews] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setVisitedViews((current) => (current.has(activeView) ? current : new Set(current).add(activeView)));
  }, [activeView]);
  // „Zuletzt angesehen" (lokal im Browser, max. 6 Einträge)
  const [recentViewed, setRecentViewed] = useState<RecentItem[]>([]);
  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem("courtvision-recent") ?? "[]");
      if (Array.isArray(stored)) setRecentViewed(stored.slice(0, 6));
    } catch { /* ohne Verlauf weiter */ }
  }, []);
  const rememberViewed = useCallback((item: RecentItem) => {
    setRecentViewed((current) => {
      const next = [item, ...current.filter((entry) => !(entry.kind === item.kind && entry.id === item.id))].slice(0, 6);
      try { window.localStorage.setItem("courtvision-recent", JSON.stringify(next)); } catch { /* optional */ }
      return next;
    });
  }, []);
  const [selectedGameId, setSelectedGameId] = useState("");
  const [slipSelectedIds, setSlipSelectedIds] = useState<string[]>([]);
  const [manualSlipPicks, setManualSlipPicks] = useState<Array<{ id: string; gameId: string; playerId: string; playerName: string; market: "PTS" | "REB" | "AST" | "3PM" | "DD" | "TD"; direction: "OVER" | "UNDER"; line: number; venue?: "all" | "home" | "away" }>>([]);
  const [manualTeamSlipPicks, setManualTeamSlipPicks] = useState<Array<{ id: string; gameId: string; teamAbbreviation: string; teamName: string; direction: "OVER" | "UNDER"; line: number; recentValues: number[]; venue?: "all" | "home" | "away" }>>([]);
  const [manualOdds, setManualOdds] = useState<Record<string, number>>({});
  const [screenshotStake, setScreenshotStake] = useState<{ value: number; key: number } | null>(null);
  const [restoredSlipPicks, setRestoredSlipPicks] = useState<Pick[]>([]);

  // Kombi-Builder überlebt ein Neuladen: Auswahl, eigene Tipps, Quoten und eine
  // vollständige Kopie jedes gewählten Tipps (gleiche Linie, auch wenn die App
  // inzwischen neue Prognosen berechnet hat). Lokal im Browser, verfällt nach 48 Std.
  const [kombiLoaded, setKombiLoaded] = useState(false);
  const kombiSnapshots = useRef<Map<string, Pick>>(new Map());
  const [chosenSnapshots, setChosenSnapshots] = useState<Pick[]>([]);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KOMBI_DRAFT_KEY);
      const draft = raw ? JSON.parse(raw) : null;
      if (draft && Date.now() - Number(draft.savedAt ?? 0) < KOMBI_MAX_AGE_MS) {
        const snapshots: Pick[] = Array.isArray(draft.snapshots) ? draft.snapshots : [];
        kombiSnapshots.current = new Map(snapshots.map((pick) => [pick.id, pick]));
        if (Array.isArray(draft.selectedIds)) setSlipSelectedIds(draft.selectedIds);
        if (Array.isArray(draft.manualSlipPicks)) setManualSlipPicks(draft.manualSlipPicks);
        if (Array.isArray(draft.manualTeamSlipPicks)) setManualTeamSlipPicks(draft.manualTeamSlipPicks);
        if (draft.manualOdds && typeof draft.manualOdds === "object") setManualOdds(draft.manualOdds);
        if (snapshots.length) setRestoredSlipPicks((current) => [...current, ...snapshots.filter((pick) => !current.some((item) => item.id === pick.id))]);
      }
    } catch (error) {
      console.warn("Kombi-Entwurf konnte nicht geladen werden", error);
    } finally {
      setKombiLoaded(true);
    }
  }, []);
  useEffect(() => {
    if (!kombiLoaded) return;
    // Neueste Kopie je gewähltem Tipp; noch nicht neu berechnete aus dem letzten Stand übernehmen.
    chosenSnapshots.forEach((pick) => kombiSnapshots.current.set(pick.id, pick));
    const snapshots = slipSelectedIds
      .map((id) => kombiSnapshots.current.get(id))
      .filter((pick): pick is Pick => Boolean(pick));
    try {
      window.localStorage.setItem(KOMBI_DRAFT_KEY, JSON.stringify({
        selectedIds: slipSelectedIds,
        manualSlipPicks,
        manualTeamSlipPicks,
        manualOdds,
        snapshots,
        savedAt: Date.now(),
      }));
    } catch (error) {
      console.warn("Kombi-Entwurf konnte nicht gespeichert werden", error);
    }
  }, [kombiLoaded, slipSelectedIds, manualSlipPicks, manualTeamSlipPicks, manualOdds, chosenSnapshots]);
  const { savedSlips, setSavedSlips, liveGames, sync } = useSavedSlips();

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

  const totalProjections = data.forecasts.reduce(
    (total, forecast) => total + forecast.playerProjections.length,
    0
  );

  const allPositionDefense = useMemo(
    () => data.forecasts.flatMap((forecast) => forecast.positionDefense ?? []),
    [data.forecasts]
  );
  const allProjections = useMemo(() => {
    // Nach Anwurf sortiert: das nächste Spiel eines Spielers steht vorne
    const start = new Map(data.games.map((game) => [game.id, game.date ? new Date(game.date).getTime() : Infinity]));
    return [...data.forecasts]
      .sort((a, b) => (start.get(a.gameId) ?? Infinity) - (start.get(b.gameId) ?? Infinity))
      .flatMap((forecast) => forecast.playerProjections);
  }, [data.forecasts, data.games]);

  // „Helden des Abends“ fürs Dashboard: die stärksten Spieler der Spiele der nächsten 30 Stunden.
  const spotlight = useMemo(() => {
    const now = Date.now();
    const soon = new Set(
      data.games
        .filter((game) => {
          const start = game.date ? new Date(game.date).getTime() : NaN;
          return Number.isFinite(start) && start > now - 4 * 3600_000 && start < now + 30 * 3600_000;
        })
        .map((game) => game.id)
    );
    const seen = new Set<string>();
    return data.forecasts
      .filter((forecast) => soon.has(forecast.gameId))
      .flatMap((forecast) => forecast.playerProjections)
      .filter((player) => player.injury?.status !== "OUT" && player.injury?.status !== "DOUBTFUL")
      .sort((a, b) => b.pointsLine - a.pointsLine)
      .filter((player) => (seen.has(player.id) ? false : (seen.add(player.id), true)))
      .slice(0, 6)
      .map((player) => ({ id: String(player.id), name: player.playerName, team: player.teamAbbreviation }));
  }, [data.games, data.forecasts]);

  function addPlayerPickToSlip(
    playerId: string,
    market: "points" | "rebounds" | "assists" | "threes" | "double-double" | "triple-double",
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
      console.warn("CourtVision: Spieler-Pick konnte nicht hinzugefügt werden", {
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
          : market === "threes"
            ? "3PM"
          : market === "double-double"
            ? "DD"
            : "TD";
    const id = `manual-player-${forecast.gameId}-${projection.id}-${marketCode}-${direction}-${line}-${venue}`;
    const pick = {
      id,
      gameId: forecast.gameId,
      playerId: projection.id,
      playerName: projection.playerName,
      market: marketCode as "PTS" | "REB" | "AST" | "3PM" | "DD" | "TD",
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

  function restoreSavedSlip(slip: SavedSlip) {
    // Gespeicherte Pick-Snapshots vollständig wieder in den Builder laden.
    // Fehlende Felder älterer Scheine werden sicher ergänzt.
    // Tipps werden zum aktuellen Wettschein HINZUGEFÜGT, nichts wird ersetzt.
    const snapshots = slip.picks.map((pick) => ({
      ...pick,
      value: Number.isFinite(pick.value) ? pick.value : 0,
      quality: pick.quality ?? "unknown",
      gameLabel: pick.gameLabel ?? "",
    }));
    setRestoredSlipPicks((current) => [...current.filter((item) => !snapshots.some((pick) => pick.id === item.id)), ...snapshots]);

    const restoredPlayerPicks = slip.picks
      .filter((pick) => pick.id.startsWith("manual-player-") && pick.type === "Spieler" && pick.playerId && ["PTS", "REB", "AST", "3PM", "DD", "TD"].includes(pick.market ?? ""))
      .map((pick) => ({
        id: pick.id,
        gameId: pick.gameId,
        playerId: String(pick.playerId),
        playerName: pick.name,
        market: pick.market as "PTS" | "REB" | "AST" | "3PM" | "DD" | "TD",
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
    setSlipSelectedIds((current) => [...current, ...slip.picks.map((pick) => pick.id).filter((id) => !current.includes(id))]);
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
              <span className={styles.brandName}>CourtVision</span>
              <span className={styles.brandSub}>NBA · Analyse</span>
            </div>
          </div>

          <div className={styles.sidebarTag}>
            <span className={styles.sidebarTagDot} />
            {demoMode ? "Beispielmodus" : "Spielplan aktiv"}
          </div>

          <SportTabs active="nba" />
          <div className={styles.navLabel}>MENÜ</div>
          <Navigation activeView={activeView} onChange={(view) => { setPlayerFocus(null); setTeamFocus(null); setActiveView(view); }} />

          <div className={styles.sidebarBottom}>
            <div className={styles.sidebarToday}>
              <CalendarDays size={20} />
              <div><strong>NBA Spieltag</strong><span>{data.games.length} Begegnungen</span></div>
            </div>
            <div className={styles.sidebarFoot}>CourtVision NBA<span>Statistik · Analyse · Prognose</span></div>
          </div>
        </aside>

        <main className={styles.main}>
          {/* Das Dashboard hat seinen eigenen Kopf (Datum + Titel). */}
          {activeView !== "overview" && <header className={styles.topbar}>
            <div className={styles.breadcrumb}>
              <span>CourtVision</span><ChevronRight size={14} /><strong>{activeLabel}</strong>
            </div>
            <div className={styles.topbarRight}>
              <span className={styles.topbarNote}>NBA · Analyse vor Spielbeginn</span>
              <span className={styles.statusChip}><i />{demoMode ? "Beispielmodus" : "Spielplan aktiv"}</span>
            </div>
          </header>}

          {activeView !== "overview" && <section className={styles.pageIntro}>
            <div>
              <span className={styles.pageEyebrow}><span />COURTVISION NBA</span>
              <h1 className={styles.pageTitle}>
                {PAGE_TITLES[activeView]?.title ?? "NBA Spielanalyse"}
              </h1>
              <p className={styles.pageDescription}>
                {PAGE_TITLES[activeView]?.text ?? "Detaillierte Statistiken, Trends und Prognosen für den heutigen Spieltag."}
              </p>
            </div>
            <div className={styles.introStatus}>
              <span>Datenstatus</span>
              <strong>{demoMode ? "Beispieldaten" : "Spielplan geladen"}</strong>
            </div>
          </section>}

          {/* Spieler und Teams erst beim ersten Öffnen aufbauen (hält die Startseite schlank),
              danach nur ausblenden – so bleibt die letzte Auswahl beim Zurückkehren erhalten. */}
          {visitedViews.has("players") && <div style={{ display: activeView === "players" ? "block" : "none" }}>
            <PlayerCenter
              players={playerStats}
              projections={allProjections}
              positionDefense={allPositionDefense}
              onAddToSlip={addPlayerPickToSlip}
              focus={playerFocus}
              onViewed={rememberViewed}
            />
          </div>}

          {activeView === "overview" && (
            <Overview
              games={data.games}
              live={liveGames}
              slips={savedSlips}
              kombiCount={slipSelectedIds.length}
              teamCount={data.teamStats?.length ?? 0}
              recent={recentViewed}
              spotlight={spotlight}
              onNavigate={(target) => { setPlayerFocus(null); setTeamFocus(null); setActiveView(target); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              onOpenRecent={(item) => {
                if (item.kind === "player") { setPlayerFocus({ id: item.id, name: item.name, key: Date.now() }); setActiveView("players"); }
                else { setTeamFocus({ abbreviation: item.id, key: Date.now() }); setActiveView("statistics"); }
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          <section className={styles.fullView} style={{ display: activeView === "combined" ? "block" : "none" }}>
              <TopPicks
                games={data.games}
                forecasts={data.forecasts}
                teamStats={data.teamStats}
                defaultOpen={false}
                onAdopt={(ids) => setSlipSelectedIds(ids)}
              />
              <SlipScreenshot
                data={data}
                onAdd={(pick, odds) => {
                  setRestoredSlipPicks((current) => [...current.filter((item) => item.id !== pick.id), pick]);
                  setSlipSelectedIds((current) => current.includes(pick.id) ? current : [...current, pick.id]);
                  setManualOdds((current) => { const next = { ...current }; if (odds) next[pick.id] = odds; else delete next[pick.id]; return next; });
                }}
                onStake={(value) => setScreenshotStake({ value, key: Date.now() })}
              />
              {(() => {
                const row = analysePick ? rowFromPick(analysePick, data) : null;
                return row ? <TipAnalysis row={row} nba={data} onClose={() => setAnalysePick(null)} /> : null;
              })()}
              <CombinedPicks
                onAnalyse={(pick) => setAnalysePick(pick)}
                canAnalyse={(pick) => !!rowFromPick(pick, data)}
                externalStake={screenshotStake}
                games={data.games}
                forecasts={data.forecasts}
                teamStats={data.teamStats}
                selectedIds={slipSelectedIds}
                onSelectedIdsChange={setSlipSelectedIds}
                onChosenChange={setChosenSnapshots}
                manualPicks={manualSlipPicks}
                manualTeamPicks={manualTeamSlipPicks}
                manualOdds={manualOdds}
                restoredPicks={restoredSlipPicks}
                onOpenPlayer={(player) => {
                  setPlayerFocus({ ...player, key: Date.now() });
                  setActiveView("players");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onOpenTeam={(abbreviation) => {
                  setTeamFocus({ abbreviation, key: Date.now() });
                  setActiveView("statistics");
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

          {visitedViews.has("statistics") && <section className={styles.fullView} style={{ display: activeView === "statistics" ? "block" : "none" }} aria-hidden={activeView !== "statistics"}>
              {data.teamStats && data.teamStats.length > 0 ? (
                <TeamStatistics teams={data.teamStats} games={data.games} onAddTeamPick={addTeamPickToSlip} focus={teamFocus} onViewed={rememberViewed} />
              ) : (
                <EmptyState title="Noch keine Teamstatistiken" description="Die Teamdaten konnten aktuell nicht geladen werden. Bitte später erneut versuchen." />
              )}
          </section>}
          {visitedViews.has("matchups") && (
            <section className={styles.fullView} style={{ display: activeView === "matchups" ? "block" : "none" }} aria-hidden={activeView !== "matchups"}>
              <Matchups
                games={data.games}
                forecasts={data.forecasts}
                teamStats={data.teamStats}
                selectedIds={slipSelectedIds}
                onAddPicks={(ids) => setSlipSelectedIds((current) => [...current, ...ids.filter((id) => !current.includes(id))])}
                onOpenKombi={() => { setActiveView("combined"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                onOpenTeam={(abbreviation) => {
                  setTeamFocus({ abbreviation, key: Date.now() });
                  setActiveView("statistics");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                propsHandlers={{
                  onAddPlayerPick: (playerId, market, direction, line) => addPlayerPickToSlip(playerId, market, direction, line, "all"),
                  onAddTeamPick: (team, direction, line, recentValues) => addTeamPickToSlip(team, direction, line, recentValues, "all"),
                  onSetOdds: (id, odds) => setManualOdds((current) => ({ ...current, [id]: odds })),
                  onAddCustomPick: (pick) => {
                    setRestoredSlipPicks((current) => [...current.filter((item) => item.id !== pick.id), pick]);
                    setSlipSelectedIds((current) => current.includes(pick.id) ? current : [...current, pick.id]);
                  },
                  onOpenPlayer: (player) => {
                    setPlayerFocus({ ...player, key: Date.now() });
                    setActiveView("players");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  },
                }}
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
              <SlipsView
                savedSlips={savedSlips}
                setSavedSlips={setSavedSlips}
                sync={sync}
                forecasts={data.forecasts}
                onRestore={restoreSavedSlip}
              />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
