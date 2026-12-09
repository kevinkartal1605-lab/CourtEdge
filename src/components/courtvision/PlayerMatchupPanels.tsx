"use client";

/*
 * Spielerprofil: Wurfanteil & Punkte-Aufteilung sowie „Defense vs. Position“
 * (wie der nächste Gegner zuletzt gegen Spieler dieser Position verteidigt hat).
 */

import type { PlayerProjection, PlayerSeasonStat, PositionDefense } from "../../lib/nba/types";
import { POSITION_LABEL } from "../../lib/nba/position-defense";
import styles from "./CourtVisionDashboard.module.css";
import { TeamLogo } from "./shared";

const GREEN = "#4fca83";
const RED = "#e47770";
const MUTED = "#a39c92";

const de = (value: number, digits = 1) => value.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dayMonth = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "–" : date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
};
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${de(Math.abs(value))}`;

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)", borderRadius: 10, padding: "9px 8px", textAlign: "center", minWidth: 0 }}>
      <div style={{ fontSize: 10, color: MUTED, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 900, marginTop: 2, color }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: MUTED, marginTop: 1 }}>{sub}</div>}
    </div>
  );
}

/** Würfe im Team + woraus die Punkte bestehen (letzte 10 Spiele) */
export function ShotProfilePanel({ projection }: { projection?: PlayerProjection }) {
  if (!projection) return null;
  const games = projection.recentGames.slice(0, 10).filter((game) =>
    typeof game.fieldGoalsMadePerGame === "number" && typeof game.threePointersMadePerGame === "number" && typeof game.freeThrowsMadePerGame === "number");
  const share = projection.shotShare;
  if (!games.length && !share) return null;

  const sum = (pick: (game: (typeof games)[number]) => number | undefined) => games.reduce((total, game) => total + (pick(game) ?? 0), 0);
  const threeMade = sum((g) => g.threePointersMadePerGame);
  const threeAtt = sum((g) => g.threePointersAttemptedPerGame);
  const twoMade = sum((g) => g.fieldGoalsMadePerGame) - threeMade;
  const twoAtt = sum((g) => g.fieldGoalsAttemptedPerGame) - threeAtt;
  const ftMade = sum((g) => g.freeThrowsMadePerGame);
  const ftAtt = sum((g) => g.freeThrowsAttemptedPerGame);
  const totalPoints = threeMade * 3 + twoMade * 2 + ftMade;
  const n = games.length || 1;
  const parts = [
    { label: "Dreier", points: threeMade * 3, made: threeMade / n, attempted: threeAtt / n, color: "#e8b339" },
    { label: "Zweier", points: twoMade * 2, made: twoMade / n, attempted: twoAtt / n, color: "#e23c3c" },
    { label: "Freiwürfe", points: ftMade, made: ftMade / n, attempted: ftAtt / n, color: "#8a8178" },
  ];

  return (
    <div className={styles.profilePanel}>
      <span className={styles.sectionEyebrow}>WÜRFE & PUNKTE</span>
      <h3>Wie die Punkte zustande kommen</h3>

      {share && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 800 }}>
            Nr. {share.rank} im Team · Ø {de(share.attempts)} Würfe pro Spiel
            <span style={{ color: MUTED, fontWeight: 600 }}> ({Math.round(share.share * 100)} % der Teamwürfe)</span>
          </div>
          <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>
            {share.leaders.filter((item) => item.name !== projection.playerName).slice(0, 3).map((item) => `${item.name.split(" ").slice(-1)[0]} ${de(item.attempts)}`).join(" · ")}
          </div>
          <div style={{ fontSize: 11, color: MUTED, marginTop: 3 }}>Fällt ein wurfstarker Mitspieler aus, bekommen die anderen mehr Würfe.</div>
        </div>
      )}

      {games.length > 0 && totalPoints > 0 && (
        <>
          <div style={{ display: "flex", height: 12, borderRadius: 99, overflow: "hidden", background: "rgba(255,255,255,.06)" }}>
            {parts.map((part) => (
              <div key={part.label} title={part.label} style={{ width: `${(part.points / totalPoints) * 100}%`, background: part.color }} />
            ))}
          </div>
          <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
            {parts.map((part) => (
              <div key={part.label} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                <span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: part.color, marginRight: 6 }} /><strong>{part.label} {Math.round((part.points / totalPoints) * 100)} %</strong></span>
                <span style={{ color: MUTED }}>Ø {de(part.made)} von {de(part.attempted)} getroffen</span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: MUTED, marginTop: 8 }}>Ø {de(totalPoints / n)} Punkte · letzte {games.length} Spiele</div>
        </>
      )}
    </div>
  );
}

/** Defense vs. Position des nächsten Gegners */
export function PositionDefensePanel({ projection, season, defense }: { projection?: PlayerProjection; season?: PlayerSeasonStat; defense?: PositionDefense }) {
  if (!projection || !defense || defense.sample === 0) return null;
  const label = POSITION_LABEL[defense.group];
  const good = defense.averageDelta > 0;
  const percent = (defense.factor - 1) * 100;
  const three = defense.three;
  const own3A = season?.threePointersAttemptedPerGame ?? projection.threePointersAttemptedPerGame;
  const own3M = season?.threePointersMadePerGame ?? projection.threePointersMadePerGame;

  return (
    <div className={styles.profilePanel}>
      <span className={styles.sectionEyebrow}>DEFENSE VS. POSITION</span>
      <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {label} gegen <TeamLogo abbreviation={defense.defenseTeam} size={22} /> {defense.defenseTeam}
      </h3>
      <p style={{ fontSize: 12, color: MUTED, margin: "-6px 0 12px" }}>
        Gegenspieler auf seiner Position in den letzten {defense.games} Spielen von {defense.defenseTeam} – verglichen mit dem, was sie sonst in derselben Spielzeit punkten.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
        <Stat label="Ø Punkte" value={de(defense.averagePoints)} sub={`${defense.sample} Gegenspieler`} />
        <Stat label="zum eigenen Schnitt" value={signed(defense.averageDelta)} sub={`${defense.overCount} von ${defense.sample} drüber`} color={good ? GREEN : defense.averageDelta < 0 ? RED : undefined} />
        <Stat label="Einfluss Prognose" value={`${percent >= 0 ? "+" : "−"}${de(Math.abs(percent))} %`} sub={defense.sample >= 8 ? "eingerechnet" : "zu wenig Daten"} color={percent > 0.5 ? GREEN : percent < -0.5 ? RED : undefined} />
      </div>

      {three && three.sample >= 3 && (
        <div style={{ marginTop: 12, padding: 11, borderRadius: 10, border: "1px solid rgba(255,255,255,.08)" }}>
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Dreier gegen {defense.defenseTeam}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, textAlign: "center" }}>
            <div><div style={{ fontSize: 10, color: MUTED }}>Versuche</div><strong style={{ fontSize: 17 }}>{de(three.attempted)}</strong><div style={{ fontSize: 10, color: MUTED }}>sonst {de(three.expectedAttempted)}</div></div>
            <div><div style={{ fontSize: 10, color: MUTED }}>Treffer</div><strong style={{ fontSize: 17, color: three.made > three.expectedMade + 0.1 ? GREEN : three.made < three.expectedMade - 0.1 ? RED : undefined }}>{de(three.made)}</strong><div style={{ fontSize: 10, color: MUTED }}>sonst {de(three.expectedMade)}</div></div>
            <div><div style={{ fontSize: 10, color: MUTED }}>mehr als sonst</div><strong style={{ fontSize: 17 }}>{three.overCount} von {three.sample}</strong></div>
          </div>
          {own3A !== undefined && own3M !== undefined && (
            <div style={{ fontSize: 11, color: MUTED, marginTop: 7, textAlign: "center" }}>{projection.playerName}: Ø {de(own3A)} Versuche, {de(own3M)} Treffer</div>
          )}
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 44px 52px", gap: 6, fontSize: 10, color: MUTED, fontWeight: 700, padding: "0 2px 4px" }}>
          <span>Gegenspieler</span><span style={{ textAlign: "right" }}>Min</span><span style={{ textAlign: "right" }}>Punkte</span>
        </div>
        {defense.entries.map((entry) => {
          const delta = entry.points - entry.expectedPoints;
          return (
            <div key={`${entry.playerId}-${entry.date}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 44px 52px", gap: 6, alignItems: "center", padding: "7px 2px", borderTop: "1px solid rgba(255,255,255,.06)" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{entry.playerName}</div>
                <div style={{ fontSize: 10, color: MUTED, display: "flex", alignItems: "center", gap: 4 }}>
                  <TeamLogo abbreviation={entry.teamAbbreviation} size={12} /> {entry.teamAbbreviation} · {dayMonth(entry.date)} · Ø {de(entry.seasonPoints)}
                </div>
              </div>
              <span style={{ textAlign: "right", fontSize: 12, color: MUTED }}>{Math.round(entry.minutes)}</span>
              <span style={{ textAlign: "right" }}>
                <strong style={{ fontSize: 15 }}>{entry.points}</strong>
                <div style={{ fontSize: 10, fontWeight: 800, color: delta > 0 ? GREEN : delta < 0 ? RED : MUTED }}>{signed(delta)}</div>
              </span>
            </div>
          );
        })}
        <div style={{ fontSize: 10, color: MUTED, marginTop: 6 }}>± = Abweichung von der Erwartung (Saisonschnitt pro Minute × gespielte Minuten).</div>
      </div>
    </div>
  );
}
