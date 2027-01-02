"use client";

import { useState, useEffect } from "react";
import { FavStar } from "../sport/FavButtons";
import {
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import type {
  NbaGame,
  TeamSeasonStat,
} from "../../lib/nba/types";
import styles from "./CourtVisionDashboard.module.css";
import { resolveTeamAbbreviation, valueText, TeamLogo, average } from "./shared";
import type { RecentItem } from "./Overview";
import { useBackNavigation } from "./useBackNavigation";
import { LinePicker, PickerStyleSwitch, usePickerStyle } from "./LinePicker";

export default function TeamStatistics({
  teams,
  games,
  onAddTeamPick,
  focus,
  onViewed,
}: {
  teams: TeamSeasonStat[];
  games: NbaGame[];
  focus?: { abbreviation: string; key: number } | null;
  onViewed?: (item: RecentItem) => void;
  onAddTeamPick: (team: { id: string; name: string; abbreviation: string }, direction: "OVER" | "UNDER", line: number, recentValues: number[], venue: "all" | "home" | "away") => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  // Zurück-Taste schließt das Teamprofil statt die App
  const backToList = useBackNavigation("team", selectedId, setSelectedId, "");
  // Von außen angesprungenes Team (z. B. Klick auf einen Teamnamen in der Kombi) öffnen.
  useEffect(() => {
    if (!focus) return;
    const match = teams.find((item) => item.team.abbreviation.toUpperCase() === focus.abbreviation.toUpperCase());
    if (match) setSelectedId(match.team.id);
  }, [focus, teams]);
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  // Verlauf der erzielten oder der zugelassenen Punkte (Gegnerpunkte)
  const [pointsKind, setPointsKind] = useState<"scored" | "allowed">("scored");
  // Abschnitt: ganzes Spiel, ein Viertel oder eine Halbzeit (Viertel aus den ESPN-Spielständen)
  const [segment, setSegment] = useState<"all" | "q1" | "q2" | "q3" | "q4" | "h1" | "h2">("all");
  const SEG_IDX: Record<string, number[]> = { q1: [0], q2: [1], q3: [2], q4: [3], h1: [0, 1], h2: [2, 3] };
  const pointsOf = (game: { pointsScored: number; pointsAllowed: number; quarters?: number[]; oppQuarters?: number[] }) => {
    if (segment === "all") return pointsKind === "scored" ? game.pointsScored : game.pointsAllowed;
    const q = pointsKind === "scored" ? game.quarters : game.oppQuarters;
    return (SEG_IDX[segment] ?? []).reduce((sum, i) => sum + (q?.[i] ?? 0), 0);
  };
  const segLabel = { all: "Gesamt", q1: "1. Viertel", q2: "2. Viertel", q3: "3. Viertel", q4: "4. Viertel", h1: "1. Halbzeit", h2: "2. Halbzeit" }[segment];
  const chartFloor = segment === "all" ? 130 : segment.startsWith("q") ? 40 : 70;
  const [teamDirection, setTeamDirection] = useState<"OVER" | "UNDER">("OVER");
  const [teamLineInput, setTeamLineInput] = useState("");
  const teamLine = teamLineInput.trim() === "" ? null : Number(teamLineInput.replace(",", "."));
  const validTeamLine = teamLine !== null && Number.isFinite(teamLine) && teamLine >= 0;
  const selected = teams.find((item) => item.team.id === selectedId);
  useEffect(() => {
    if (selected) onViewed?.({ kind: "team", id: selected.team.abbreviation, name: selected.team.name });
  }, [selected?.team.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const venueTeamGames = selected?.games.filter((game) => (venue === "all" || game.homeAway === venue) && (segment === "all" || (game.quarters?.length === 4 && game.oppQuarters?.length === 4))) ?? [];
  const teamRecentGames = venueTeamGames.slice(0, period);
  const recentTeamPointsAverage = average(teamRecentGames.map((game) => game.pointsScored));
  const recentTeamAllowedAverage = average(teamRecentGames.map((game) => game.pointsAllowed));
  const [pickerStyle, setPickerStyle] = usePickerStyle();
  const teamValues = teamRecentGames.map(pointsOf);
  const teamCenter = teamValues.length ? teamValues.reduce((sum, value) => sum + value, 0) / teamValues.length : 110;
  const teamChartMax = Math.max(chartFloor, ...teamValues);
  const setTeamLine = (value: number) => setTeamLineInput(String(Math.max(0, Math.round(value * 2) / 2)));
  const dragTeamLine = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setTeamLine(((rect.bottom - event.clientY - 4) / 125) * teamChartMax);
  };
  // Bei Equalizer & Co. gleich eine Linie um den Schnitt setzen, damit Diagramm und „+“ sofort funktionieren
  useEffect(() => {
    if (pickerStyle !== "standard" && teamLineInput.trim() === "" && teamValues.length) setTeamLine(Math.floor(teamCenter) + 0.5);
  }, [pickerStyle, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Neuer Abschnitt: Linie auf den neuen Schnitt setzen (Viertel ~28 statt ~112)
  useEffect(() => {
    if (teamValues.length) setTeamLine(Math.floor(teamCenter) + 0.5);
  }, [segment]); // eslint-disable-line react-hooks/exhaustive-deps
  const teamLineHits = validTeamLine ? teamRecentGames.filter((game) => teamDirection === "OVER" ? pointsOf(game) >= teamLine! : pointsOf(game) < teamLine!).length : 0;

  if (selected) {
    return (
      <div className={styles.teamStatsRoot}>
        <button type="button" onClick={backToList} className={styles.profileBack}>
          <ArrowLeft size={17} /> Zurück zur Teamübersicht
        </button>
        <div className={styles.profileHeader}>
          <div className={styles.teamProfileLogo}><TeamLogo abbreviation={selected.team.abbreviation} size={62} /></div>
          <div className={styles.profileHeaderInfo}>
            <span className={styles.sectionEyebrow}>TEAMPROFIL</span>
            <h2>{selected.team.name}</h2>
            <span className={styles.profileTeam}>{selected.team.abbreviation}</span>
            <div style={{ margin: "8px 0" }}><FavStar fav={{ kind: "team", sport: "nba", id: selected.team.abbreviation, name: selected.team.name, image: `https://a.espncdn.com/i/teamlogos/nba/500/${selected.team.abbreviation.toLowerCase()}.png` }} /></div>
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
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10}}><div><span className={styles.sectionEyebrow}>PUNKTE-VERLAUF</span><h3>{segLabel} · {pointsKind === "scored" ? "Erzielt" : "Zugelassen"} · {venue === "all" ? "Alle" : venue === "home" ? "Heim" : "Auswärts"} · letzte {period} Spiele</h3></div><PickerStyleSwitch value={pickerStyle} onChange={setPickerStyle} /></div>
            <div className={styles.periodButtons}>
              {([5, 10, 15] as const).map((value) => <button key={value} type="button" className={period === value ? styles.periodActive : ""} onClick={() => setPeriod(value)}>Letzte {value}</button>)}
            </div>
          </div>
          <div className={styles.periodButtons} style={{ marginBottom: 8, flexWrap: "wrap" }}>
            {([["all", "Gesamt"], ["q1", "1. V"], ["q2", "2. V"], ["q3", "3. V"], ["q4", "4. V"], ["h1", "1. HZ"], ["h2", "2. HZ"]] as const).map(([value, label]) => (
              <button key={value} type="button" className={segment === value ? styles.periodActive : ""} onClick={() => setSegment(value)}>{label}</button>
            ))}
          </div>
          <div className={styles.periodButtons} style={{ marginBottom: 8 }}>
            {([
              ["scored", "Erzielt"],
              ["allowed", "Zugelassen"],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" className={pointsKind === value ? styles.periodActive : ""} onClick={() => setPointsKind(value)}>
                {label}
              </button>
            ))}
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
                {(["OVER", "UNDER"] as const).map((direction) => <button key={direction} type="button" onClick={() => setTeamDirection(direction)} style={{padding:"8px 12px",borderRadius:0,border:teamDirection===direction?"1px solid #f2c14e":"1px solid rgba(242,193,78,.3)",background:teamDirection===direction?"linear-gradient(180deg, #f2c14e, #c8962a)":"rgba(42,10,14,.8)",color:teamDirection===direction?"#120405":"#f3ece0",fontWeight:700}}>{direction}</button>)}
              </div>
              {pickerStyle === "standard" && <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                <input type="text" inputMode="decimal" value={teamLineInput} placeholder="112" onChange={(event) => setTeamLineInput(event.target.value)} aria-label="Eigene Punkte-Linie" style={{width:100,padding:9,border:"1px solid rgba(242,193,78,.45)",borderRadius:0,background:"rgba(0,0,0,.35)",color:"#f3ece0"}} />
                {validTeamLine ? <><strong>{teamLineHits}/{teamRecentGames.length} Treffer{teamRecentGames.length > 0 ? ` · ${Math.round((teamLineHits / teamRecentGames.length) * 100)}%` : ""}</strong><span style={{color:"#7f7a72",fontSize:13}}>{segment === "all" ? "" : `${segLabel} · `}{pointsKind === "scored" ? "Team-Punkte" : "Zugelassene Punkte"} {teamDirection} {teamLine}</span></> : <span style={{color:"#7f7a72",fontSize:13}}>Punkte-Linie eingeben</span>}
              </div>}
            </div>
            <button
              type="button"
              aria-label="Team-Punkte-Tipp zum Wettschein hinzufügen"
              title={segment !== "all" ? "Viertel-Tipps kommen mit den Betano-Viertelwetten" : pointsKind === "scored" ? "Zum Wettschein hinzufügen" : "Nur bei „Erzielt“ – zugelassene Punkte sind die Punkte des Gegners"}
              disabled={segment !== "all" || pointsKind !== "scored" || !validTeamLine || !selected || !games.some((game) => game.homeTeam.abbreviation.toUpperCase() === selected.team.abbreviation.toUpperCase() || game.awayTeam.abbreviation.toUpperCase() === selected.team.abbreviation.toUpperCase())}
              onClick={() => {
                if (pointsKind === "scored" && selected && validTeamLine) onAddTeamPick(selected.team, teamDirection, teamLine!, teamRecentGames.map((game) => game.pointsScored), venue);
              }}
              style={{width:76,minWidth:76,alignSelf:"stretch",borderRadius:10,border:"1px solid #e23c3c",background:!validTeamLine || pointsKind !== "scored" || segment !== "all" ? "rgba(90,12,18,.5)" : "linear-gradient(180deg,#e23d3d,#8e1219)",color:"#fff2c2",display:"grid",placeItems:"center",fontSize:30,fontWeight:800,cursor:!validTeamLine || pointsKind !== "scored" || segment !== "all" ? "not-allowed" : "pointer",opacity:!validTeamLine || pointsKind !== "scored" || segment !== "all" ? .55 : 1}}
            >
              +
            </button>
          </div>
          {pickerStyle !== "standard" && (
            <div style={{minWidth:0,maxWidth:"100%",marginBottom:14}}>
              <LinePicker style={pickerStyle} values={teamValues} line={validTeamLine ? teamLine! : Math.floor(teamCenter) + 0.5} direction={teamDirection} onLine={setTeamLine} unit="Punkte" center={teamCenter} />
            </div>
          )}
          <div
            onPointerDown={pickerStyle === "grip" ? (event) => { event.currentTarget.setPointerCapture(event.pointerId); dragTeamLine(event); } : undefined}
            onPointerMove={pickerStyle === "grip" ? (event) => { if (event.buttons) dragTeamLine(event); } : undefined}
            style={{ position: "relative", height: 190, padding: "16px 4px 4px", borderBottom: "1px solid #dedad5", overflowX: pickerStyle === "grip" ? "hidden" : "auto", touchAction: pickerStyle === "grip" ? "none" : undefined, cursor: pickerStyle === "grip" ? "ns-resize" : undefined }}>
            {validTeamLine && <div style={{ position: "absolute", zIndex: 2, left: 4, right: 4, bottom: `${4 + (Math.min(teamLine!, Math.max(chartFloor, ...teamRecentGames.map(pointsOf))) / Math.max(chartFloor, ...teamRecentGames.map(pointsOf))) * 125}px`, borderTop: pickerStyle === "grip" ? "3px dashed #fff" : "3px solid #e23c3c", pointerEvents: "none" }}><span style={{ position: "absolute", right: 0, top: -25, padding: "2px 6px", borderRadius: 5, background: pickerStyle === "grip" ? "#f2c14e" : "#e23c3c", color: pickerStyle === "grip" ? "#120405" : "white", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{pickerStyle === "grip" ? "⇕ " : ""}{teamLine!.toLocaleString("de-DE")} Punkte</span></div>}
            <div style={{ display: "flex", alignItems: "end", gap: 8, height: "100%", minWidth: "100%" }}>
            {teamRecentGames.map((game, index) => {
              const maxPoints = Math.max(chartFloor, ...teamRecentGames.map(pointsOf));
              const value = pointsOf(game);
              const hit = validTeamLine ? (teamDirection === "OVER" ? value >= teamLine! : value < teamLine!) : false;
              return <div key={`${game.date}-${game.opponentId}-bar-${index}`} title={`${game.opponentName}: ${value} Punkte ${pointsKind === "scored" ? "erzielt" : "zugelassen"}`} style={{ minWidth: 34, flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "end", gap: 5 }}>
                <strong style={{ fontSize: 11, color: "#625c53" }}>{value}</strong>
                <div style={{ width: "100%", maxWidth: 42, height: `${Math.max(5, value / maxPoints * 125)}px`, borderRadius: "7px 7px 2px 2px", background: !validTeamLine ? "#a5a19b" : hit ? "linear-gradient(#55d58b, #278452)" : "linear-gradient(#e47770, #a83e43)" }} />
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
                  <strong style={{color: !validTeamLine ? "#625c53" : teamDirection === "OVER" ? (pointsOf(game) >= teamLine! ? "#4fca83" : "#d65d5d") : (pointsOf(game) < teamLine! ? "#4fca83" : "#d65d5d")}}>{segment === "all" ? `${game.pointsScored} : ${game.pointsAllowed}` : `${(SEG_IDX[segment] ?? []).reduce((a, i) => a + (game.quarters?.[i] ?? 0), 0)} : ${(SEG_IDX[segment] ?? []).reduce((a, i) => a + (game.oppQuarters?.[i] ?? 0), 0)}`}</strong>
                  <span className={game.result === "W" ? styles.teamWin : styles.teamLoss}>{game.result === "W" ? "Sieg" : "Niederlage"}</span>
                  {game.quarters && game.oppQuarters && (
                    <span style={{ fontSize: 11, color: "#a39c92", whiteSpace: "nowrap" }}>
                      {game.quarters.map((q, i) => <b key={i} style={{ fontWeight: 700, color: q > game.oppQuarters![i] ? "#4fca83" : q < game.oppQuarters![i] ? "#d65d5d" : "#a39c92", marginLeft: i ? 5 : 0 }}>{q}:{game.oppQuarters![i]}</b>)}
                      {game.overtime ? " · OT" : ""}
                    </span>
                  )}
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

