"use client";

/*
 * Tipp-Analyse für einen NBA-Spielertipp: Trefferquote der letzten 10, letztes Duell gegen
 * den Gegner, „Warum?“-Gründe aus den echten Daten (Ausfälle, Würfe, Defense vs. Position,
 * Ruhetage, Form) und die letzten 10 Spiele als Kacheln.
 */
import { X } from "lucide-react";
import type { DashboardData, GameForecast, PlayerGameStat, PlayerProjection } from "@/lib/nba/types";
import { pickHit } from "@/lib/nba/picks";
import type { Row } from "@/lib/analyse/nba";
import { teamLogo } from "./AnalysisBoard";

const C = {
  bg: "#140809", card: "#1f0b0d", border: "#3a1c1e", text: "#f3f0ed", muted: "#a39c92",
  green: "#4fca83", red: "#e25b4f", gold: "#e8b339", glow: "#c8ff3a",
};

/** Wert eines Spiels für den Markt des Tipps */
function statOf(market: string, g: PlayerGameStat): number {
  switch (market) {
    case "points": return g.points;
    case "rebounds": return g.rebounds;
    case "assists": return g.assists;
    case "threes": return g.threePointersMadePerGame ?? NaN;
    case "pra": return g.points + g.rebounds + g.assists;
    case "dd": return Number([g.points, g.rebounds, g.assists].filter((v) => v >= 10).length >= 2);
    case "td": return Number([g.points, g.rebounds, g.assists].filter((v) => v >= 10).length >= 3);
    default: return NaN;
  }
}
const UNIT: Record<string, string> = { points: "Pkt", rebounds: "Reb", assists: "Ast", threes: "3er", pra: "PRA" };
const WORD: Record<string, string> = { points: "Punkte", rebounds: "Rebounds", assists: "Assists", threes: "Dreier", pra: "Pkt+Reb+Ast" };
const de = (x: number, d = 1) => x.toFixed(d).replace(".", ",");
// Spieldaten kommen als „27.12.2026“ (deutsches Format), zur Sicherheit auch ISO
const day = (d: string) => { const m = d.match(/^(\d{1,2})\.(\d{1,2})\./); if (m) return `${m[1].padStart(2, "0")}.${m[2].padStart(2, "0")}.`; const t = new Date(d); return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); };
const dayKey = (d: string) => day(d) || d;
const lastName = (n: string) => n.split(" ").slice(1).join(" ") || n;
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const isYesNo = (m: string) => m === "dd" || m === "td";

function shortWhat(r: Row): string {
  const p = r.pick, m = r.market;
  if (isYesNo(m)) return `${m === "dd" ? "Double-Double" : "Triple-Double"} ${p.direction === "UNDER" ? "Nein" : "Ja"}`;
  if (p.direction === "UNDER") return `Unter ${de(p.line)} ${WORD[m] ?? ""}`;
  return `${Math.ceil(p.line)}+ ${WORD[m] ?? ""}`;
}

type Reason = { text: React.ReactNode; good: boolean };

function reasons(r: Row, p: PlayerProjection, f: GameForecast, nba: DashboardData, opp: string, oppName: string): Reason[] {
  const out: (Reason & { w: number })[] = [];
  const m = r.market, games = p.recentGames ?? [];
  const hit = (g: PlayerGameStat) => pickHit(r.pick, statOf(m, g));
  const B = ({ children }: { children: React.ReactNode }) => <b style={{ color: C.green }}>{children}</b>;
  const what = isYesNo(m) ? shortWhat(r) : r.pick.direction === "UNDER" ? `unter ${de(r.pick.line)}` : `${Math.ceil(r.pick.line)}+`;

  // 1) Ausfälle wichtiger Mitspieler: Spiele ohne sie
  const allProj = nba.forecasts.flatMap((x) => x.playerProjections);
  const outMates = (f.injuries ?? []).filter((i) => i.status === "OUT" && i.teamAbbreviation === p.teamAbbreviation && i.playerId !== p.id)
    .map((i) => ({ i, proj: allProj.find((x) => x.id === i.playerId), season: nba.playerStats?.find((s) => s.id === i.playerId) }))
    .filter((x) => (x.season?.pointsPerGame ?? x.proj?.seasonAverage ?? 0) >= 12 && x.proj?.recentGames?.length)
    .slice(0, 2);
  if (outMates.length) {
    const without = games.slice(0, 15).filter((g) => outMates.every((o) => !o.proj!.recentGames.some((t) => dayKey(t.date) === dayKey(g.date))));
    const vals = without.map((g) => statOf(m, g)).filter(Number.isFinite);
    if (vals.length >= 3) {
      const names = outMates.map((o) => lastName(o.i.playerName)).join(" und ");
      const hits = without.filter(hit).length;
      out.push({
        w: 10, good: hits / without.length >= 0.6,
        text: isYesNo(m)
          ? <>{names} {outMates.length > 1 ? "fallen" : "fällt"} aus. Ohne {outMates.length > 1 ? "die beiden" : "ihn"} traf „{what}“ in <B>{hits} von {without.length}</B> Spielen.</>
          : <>{names} {outMates.length > 1 ? "fallen" : "fällt"} aus. Ohne {outMates.length > 1 ? "die beiden" : "ihn"} macht {lastName(p.playerName)} <B>{de(avg(vals))} {WORD[m]}</B> im Schnitt und kam in <B>{hits} von {without.length}</B> Spielen auf {what}.</>,
      });
    }
  }

  // 2) Letztes Duell mit dem Gegner
  const duel = games.find((g) => (g.opponentAbbreviation ?? "").toUpperCase() === opp);
  if (duel) {
    const v = statOf(m, duel), bits: string[] = [];
    if (duel.fieldGoalsAttemptedPerGame) bits.push(`${Math.round(duel.fieldGoalsAttemptedPerGame)} Würfe`);
    if (duel.freeThrowsAttemptedPerGame) bits.push(`${Math.round(duel.freeThrowsAttemptedPerGame)} Freiwürfe`);
    out.push({
      w: 8, good: hit(duel),
      text: <>Im letzten Duell mit {oppName} ({day(duel.date)}) {isYesNo(m) ? <>gab es {v ? "ein" : "kein"} {m === "dd" ? "Double-Double" : "Triple-Double"}</> : <>machte er <B>{v} {WORD[m]}</B></>}{bits.length ? <> – mit <B>{bits.join(" und ")}</B></> : null}{duel.minutes ? <> in {Math.round(duel.minutes)} Minuten</> : null}.</>,
    });
  }

  // 3) Defense vs. Position (Punkte/Dreier/PRA)
  const pd = (f.positionDefense ?? []).find((x) => x.defenseTeam === opp && x.group === p.positionGroup);
  if (pd && pd.sample >= 8 && ["points", "pra", "threes"].includes(m) && Math.abs(pd.averageDelta) >= 0.8) {
    const more = pd.averageDelta > 0;
    const pos = p.positionGroup === "G" ? "Guards" : p.positionGroup === "F" ? "Forwards" : "Center";
    out.push({
      w: 6, good: more === (r.pick.direction !== "UNDER"),
      text: <>{oppName} lässt {pos} zuletzt <B>{more ? "+" : ""}{de(pd.averageDelta)} Pkt.</B> {more ? "mehr" : "weniger"} als ihren Schnitt machen ({pd.sample} Gegenspieler).</>,
    });
  }

  // 4) Form: letzte 5 gegen Saison
  if (!isYesNo(m)) {
    const last5 = games.slice(0, 5).map((g) => statOf(m, g)).filter(Number.isFinite);
    const season = games.map((g) => statOf(m, g)).filter(Number.isFinite);
    const a5 = avg(last5), aS = m === "points" ? p.seasonAverage : avg(season);
    if (last5.length >= 4 && Number.isFinite(aS) && Math.abs(a5 - aS) >= Math.max(1, aS * 0.12)) {
      const up = a5 > aS;
      out.push({ w: 4, good: up === (r.pick.direction !== "UNDER"), text: <>Form: zuletzt <B>{de(a5)} {UNIT[m]}</B> in 5 Spielen – {up ? "über" : "unter"} seinem Schnitt von {de(aS)}.</> });
    }
  }

  // 5) Ruhetage
  if (p.rest?.backToBack) out.push({ w: 3, good: r.pick.direction === "UNDER", text: <>Back-to-Back: sein Team hat gestern schon gespielt.</> });
  if (p.opponentRest?.backToBack) out.push({ w: 3, good: r.pick.direction !== "UNDER", text: <>{oppName} spielt Back-to-Back – müde Beine in der Defense.</> });

  // 6) Rückkehr nach Pause: großer Abstand zwischen den letzten Spielen
  const ts = (d: string) => { const m2 = d.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m2 ? Date.UTC(+m2[3], +m2[2] - 1, +m2[1]) : Date.parse(d); };
  const gapIdx = games.slice(0, 6).findIndex((g, i) => i > 0 && ts(games[i - 1].date) - ts(g.date) > 12 * 86400e3);
  if (gapIdx > 0) {
    const weeks = Math.round((ts(games[gapIdx - 1].date) - ts(games[gapIdx].date)) / (7 * 86400e3));
    out.push({ w: 9, good: false, text: <>Kommt aus einer Pause zurück (~{weeks} {weeks === 1 ? "Woche" : "Wochen"} raus) – erst <B>{gapIdx} {gapIdx === 1 ? "Spiel" : "Spiele"}</B> seitdem, Minuten noch unsicher.</> });
  }

  // 7) Minuten
  if (p.expectedMinutes && p.minutesPerGame && Math.abs(p.expectedMinutes - p.minutesPerGame) >= 3) {
    const more = p.expectedMinutes > p.minutesPerGame;
    out.push({ w: 5, good: more === (r.pick.direction !== "UNDER"), text: <>Erwartet <B>~{Math.round(p.expectedMinutes)} Minuten</B> – {more ? "mehr" : "weniger"} als sonst ({Math.round(p.minutesPerGame)}).</> });
  }

  return out.sort((a, b) => b.w - a.w).slice(0, 4);
}

export function TipAnalysis({ row, nba, onClose, onAdd, added }: { row: Row; nba: DashboardData; onClose: () => void; onAdd?: () => void; added?: boolean }) {
  const f = nba.forecasts.find((x) => x.gameId === row.game.id);
  const p = f?.playerProjections.find((x) => x.id === row.pick.playerId);
  const team = (p?.teamAbbreviation ?? row.teamAbbr ?? "").toUpperCase();
  const home = row.game.homeTeam, away = row.game.awayTeam;
  const opp = (p?.opponentAbbreviation ?? (home.abbreviation === team ? away.abbreviation : home.abbreviation)).toUpperCase();
  const oppTeam = home.abbreviation.toUpperCase() === opp ? home : away;
  const oppName = oppTeam.name || opp;
  const m = row.market;
  const games = (p?.recentGames ?? []).filter((g) => Number.isFinite(statOf(m, g)));
  const last10 = games.slice(0, 10);
  const hits10 = last10.filter((g) => pickHit(row.pick, statOf(m, g)));
  const duel = games.find((g) => (g.opponentAbbreviation ?? "").toUpperCase() === opp);
  const why = p && f ? reasons(row, p, f, nba, opp, oppName) : [];
  const seasonVals = (p?.recentGames ?? []).map((g) => statOf(m, g)).filter(Number.isFinite);
  const seasonAvg = m === "points" && p ? p.seasonAverage : avg(seasonVals);
  const when = row.game.date ? new Date(row.game.date) : null;
  const tonight = when && when.getTime() - Date.now() < 20 * 3600e3;
  const img = row.image ?? (row.pick.playerId ? `https://a.espncdn.com/i/headshots/nba/players/full/${row.pick.playerId}.png` : undefined);
  const name = p?.playerName ?? row.subject;
  const cellVal = (g: PlayerGameStat) => { const v = statOf(m, g); return isYesNo(m) ? (v ? "Ja" : "Nein") : String(v); };

  return (
    <div role="dialog" onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.72)", overflowY: "auto", padding: "16px 10px 40px" }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560, margin: "0 auto", background: C.bg, border: `1px solid ${C.border}`, borderTop: `4px solid ${C.gold}`, borderRadius: 18, padding: 16, color: C.text, display: "grid", gap: 14 }}>
        {/* Kopf */}
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          {img && <img src={img} alt="" style={{ width: 78, height: 78, borderRadius: "50%", objectFit: "cover", background: "#2a1214", flexShrink: 0 }} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: C.gold, fontWeight: 800 }}>🏀 NBA · Tipp-Analyse</div>
            <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1, display: "flex", alignItems: "center", gap: 6 }}>
              {team && <img src={teamLogo(team)} alt="" width={26} height={26} />}{name}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, color: C.muted, fontSize: 14, marginTop: 3, flexWrap: "nowrap" }}>
              <img src={teamLogo(away.abbreviation)} alt="" width={18} height={18} />{away.abbreviation}<span>@</span>
              <img src={teamLogo(home.abbreviation)} alt="" width={18} height={18} />{home.abbreviation}
            </div>
            {when && <div style={{ display: "inline-block", marginTop: 6, background: "#2a1214", borderRadius: 8, padding: "3px 8px", fontSize: 13, fontWeight: 800 }}>
              🕐 {tonight ? "Heute Nacht · " : ""}{when.toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
            </div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen" style={{ border: 0, background: "transparent", color: C.muted, cursor: "pointer", padding: 4 }}><X size={22} /></button>
        </div>

        {/* Kennzahlen */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
          <Box title={`Letzte ${last10.length}`} big={`${hits10.length}/${last10.length}`} color={hits10.length / Math.max(1, last10.length) >= 0.7 ? C.green : C.gold}>
            <div style={{ display: "flex", gap: 2, justifyContent: "center", marginTop: 4 }}>
              {last10.slice().reverse().map((g, i) => <span key={i} style={{ width: 7, height: 7, borderRadius: 2, background: pickHit(row.pick, statOf(m, g)) ? C.green : C.red }} />)}
            </div>
          </Box>
          <Box title="Letztes Duell" big={duel ? cellVal(duel) + (isYesNo(m) ? "" : ` ${UNIT[m] ?? ""}`) : "–"} color={duel ? (pickHit(row.pick, statOf(m, duel)) ? C.green : C.red) : C.muted} glow={!!duel}>
            <div style={{ fontSize: 11, color: C.muted }}>{duel ? `vs ${opp} · ${day(duel.date)}` : `kein Duell zuletzt`}</div>
          </Box>
          <Box title={`${shortWhat(row)} · Betano`} big={de(row.odds, 2)} color={C.text}>
            <div style={{ fontSize: 11, color: C.muted }}>Chance {Math.round(row.chance * 100)} %</div>
          </Box>
        </div>

        {/* Warum */}
        <div style={{ border: `1px solid ${C.green}55`, background: "#10251a", borderRadius: 14, padding: "12px 14px" }}>
          <div style={{ fontWeight: 900, fontSize: 17, marginBottom: 6 }}>Warum {lastName(name)}?</div>
          {why.length ? (
            <div style={{ display: "grid", gap: 7 }}>
              {why.map((w, i) => (
                <div key={i} style={{ display: "flex", gap: 8, fontSize: 14, lineHeight: 1.35 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: w.good ? C.green : C.red, marginTop: 6, flexShrink: 0 }} />
                  <span>{w.text}</span>
                </div>
              ))}
            </div>
          ) : <div style={{ color: C.muted, fontSize: 14 }}>Keine besonderen Einflüsse – die Chance kommt aus Trefferquote und Prognose.</div>}
          {row.forecast !== undefined && !isYesNo(m) && <div style={{ color: C.muted, fontSize: 13, marginTop: 8 }}>Prognose fürs Spiel: <b style={{ color: C.text }}>{de(row.forecast)} {UNIT[m] ?? ""}</b>{row.minutes ? ` · ~${Math.round(row.minutes)} Min.` : ""}</div>}
        </div>

        {/* Letzte 10 */}
        {last10.length > 0 && <div>
          <div style={{ fontWeight: 900, marginBottom: 8 }}>Letzte {last10.length} Spiele · {WORD[m] ?? shortWhat(row)} {isYesNo(m) ? "" : `(Ziel ${shortWhat(row).replace(` ${WORD[m]}`, "")})`}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
            {last10.map((g, i) => {
              const ok = pickHit(row.pick, statOf(m, g));
              const vsOpp = (g.opponentAbbreviation ?? "").toUpperCase() === opp;
              return (
                <div key={i} style={{ background: ok ? "#1d7a52" : "#b8432f", borderRadius: 10, padding: "6px 2px", textAlign: "center", boxShadow: vsOpp ? `0 0 0 2px ${C.glow}` : "none" }}>
                  <div style={{ fontWeight: 900, fontSize: 19 }}>{cellVal(g)}{!isYesNo(m) && <span style={{ fontSize: 10, fontWeight: 700 }}> {UNIT[m]}</span>}</div>
                  <div style={{ fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                    {g.homeAway === "away" ? "@" : "vs"}{g.opponentAbbreviation && <img src={teamLogo(g.opponentAbbreviation)} alt="" width={13} height={13} />}{g.opponentAbbreviation}
                  </div>
                  <div style={{ fontSize: 10, opacity: 0.85 }}>{day(g.date)}</div>
                </div>
              );
            })}
          </div>
        </div>}

        {Number.isFinite(seasonAvg) && !isYesNo(m) && (
          <div style={{ background: "#241012", borderRadius: 10, padding: "8px 10px", textAlign: "center", fontSize: 14 }}>
            Schnitt {m === "points" ? "diese Saison" : "zuletzt"} <b style={{ color: C.green }}>{de(seasonAvg)} {WORD[m]}</b>{m === "points" && p?.gamesPlayed ? ` in ${p.gamesPlayed} Spielen` : ` in ${seasonVals.length} Spielen`}
          </div>
        )}

        {onAdd && (
          <button type="button" onClick={onAdd} disabled={added}
            style={{ border: 0, borderRadius: 999, padding: "12px 16px", fontWeight: 900, fontSize: 16, cursor: added ? "default" : "pointer", background: added ? "#2a1214" : "#ff6a00", color: added ? C.muted : "#fff" }}>
            {added ? "✓ Im Schein" : "+ In den Schein"}
          </button>
        )}
      </div>
    </div>
  );
}

function Box({ title, big, color, glow, children }: { title: string; big: string; color: string; glow?: boolean; children?: React.ReactNode }) {
  return (
    <div style={{ border: `1.5px solid ${glow ? C.glow : C.border}`, borderRadius: 12, padding: "8px 4px", textAlign: "center", background: C.card }}>
      <div style={{ fontSize: 11, color: C.muted, fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: 24, fontWeight: 900, color, lineHeight: 1.15 }}>{big}</div>
      {children}
    </div>
  );
}
