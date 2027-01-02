"use client";

import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import MarketBoard, { type BoardGroup, type MatchMeta } from "./MarketBoard";
import { AddToSlip } from "./SportSlip";
import { useSportSlip } from "./useSportSlip";
import { GameStar } from "./FavButtons";
import type { KombiCandidate } from "./SportKombi";
import { buildSportTipModel, canAnalyseSportLeg } from "./sportTip";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";
import type { TipModel } from "@/components/courtvision/tipModel";
import type { LegResult, SettleSport } from "@/lib/sport/settle";
import type { FavSport } from "@/lib/favorites/stats";

/** Begegnungen für Fußball, Eishockey und NFL – aufgebaut wie bei der NBA */

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#4fca83", loss: "#ff6b6b", draw: "#e7bc57",
};
const display: CSSProperties = { fontFamily: "var(--cv-font-display), 'Bebas Neue', Impact, sans-serif", letterSpacing: 0.5 };
const panel: CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 };
const h2: CSSProperties = { ...display, fontSize: 26, margin: 0 };
const num = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const odd = (n?: number) => (n ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dayOf = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const key = (x: Date) => x.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const tomorrow = new Date(now.getTime() + 86400e3);
  return key(d) === key(now) ? "Heute" : key(d) === key(tomorrow) ? "Morgen" : d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
};
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });

export type FormGame = { eventId: string; date: string; opponent: string; home: boolean; for: number; against: number; note?: string };
export type MatchupTeam = { id: string; name: string; abbr: string; logo?: string; record?: string; form: FormGame[] };
export type MatchupGame = {
  eventId: string;
  date: string;
  league?: string;
  leagueName?: string;
  home: MatchupTeam;
  away: MatchupTeam;
  /** Prognose: erwartete Tore/Punkte und Siegchancen in % */
  projection?: { home: number; away: number; homeWin?: number; draw?: number; awayWin?: number };
  odds?: { provider?: string; home?: number; draw?: number; away?: number; line?: number; over?: number; under?: number };
  tips: KombiCandidate[];
  meta: MatchMeta;
  groups: BoardGroup[];
  extra?: ReactNode;
};

/** Ergebnis/Status eines Spiels und der Tipps (über die Auswertungs-Schnittstelle) */
function useGameResults(game: MatchupGame | undefined, sport: SettleSport) {
  const [data, setData] = useState<{ state: string; score?: string; results: Record<string, LegResult> } | null>(null);
  useEffect(() => {
    setData(null);
    if (!game || Date.parse(game.date) > Date.now()) return;
    let alive = true;
    const legs = [
      { id: "__game", sport, league: game.league, eventId: game.eventId },
      ...game.tips.slice(0, 8).map((t) => ({ id: t.leg.id, sport, league: game.league, eventId: game.eventId, spec: t.leg.spec })),
    ];
    fetch("/api/sport-settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ legs }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.results?.__game) setData({ state: d.results.__game.state, score: d.results.__game.score, results: d.results }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [game?.eventId]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

function Logo({ src, size = 56 }: { src?: string; size?: number }) {
  if (!src) return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 999, background: C.soft, display: "inline-block" }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: "contain" }} />;
}

/** „x/5 L5 · y/10 L10“: wie oft der Wert die Prognose erreicht hat */
function Reached({ values, target }: { values: number[]; target: number }) {
  const l5 = values.slice(0, 5), l10 = values.slice(0, 10);
  const h5 = l5.filter((v) => v >= target).length, h10 = l10.filter((v) => v >= target).length;
  const col = (h: number, n: number) => (n && h / n >= 0.6 ? C.win : n && h / n >= 0.4 ? C.draw : C.loss);
  if (!l10.length) return null;
  return (
    <div style={{ ...display, fontSize: 16, lineHeight: 1.3, marginTop: 4 }}>
      <div><span style={{ color: col(h5, l5.length) }}>{h5}/{l5.length}</span> <span style={{ color: C.muted }}>L5</span></div>
      <div><span style={{ color: col(h10, l10.length) }}>{h10}/{l10.length}</span> <span style={{ color: C.muted }}>L10</span></div>
    </div>
  );
}

function FormRow({ team }: { team: MatchupTeam }) {
  const games = team.form.slice(0, 10);
  const w = games.filter((g) => g.for > g.against).length, l = games.filter((g) => g.for < g.against).length;
  const avgF = games.length ? games.reduce((a, g) => a + g.for, 0) / games.length : 0;
  const avgA = games.length ? games.reduce((a, g) => a + g.against, 0) / games.length : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Logo src={team.logo} size={30} />
        <span style={{ ...display, fontSize: 22 }}>{team.abbr || team.name}</span>
        <span style={{ color: C.muted }}>{w}–{games.length - w - l > 0 ? `${games.length - w - l}–` : ""}{l}</span>
        <span style={{ marginLeft: "auto", color: C.muted, fontSize: 13 }}>Ø {num(avgF)} : {num(avgA)}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0,1fr))", gap: 6 }}>
        {games.map((g) => {
          const r = g.for > g.against ? "S" : g.for < g.against ? "N" : "U";
          const bg = r === "S" ? "#3a2f12" : r === "N" ? "#3d1a1c" : "#2a2a2a";
          const fg = r === "S" ? C.gold : r === "N" ? C.loss : C.muted;
          return (
            <div key={g.eventId} title={`${g.home ? "vs" : "@"} ${g.opponent} ${g.for}:${g.against}`} style={{ textAlign: "center" }}>
              <div style={{ background: bg, color: fg, borderRadius: 10, padding: "6px 0", ...display, fontSize: 18 }}>{r}</div>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 3 }}>{shortDate(g.date)}</div>
              <div style={{ fontSize: 11, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <span style={{ color: g.home ? C.gold : C.loss }}>{g.home ? "H" : "A"}</span> {g.for}:{g.against}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function GameDetail({ game, sport, favSport, unit, onOpenTeam }: {
  game: MatchupGame; sport: SettleSport; favSport: FavSport; unit: string; onOpenTeam?: (id: string) => void;
}) {
  const slip = useSportSlip();
  const res = useGameResults(game, sport);
  const final = res?.state === "post";
  const live = res?.state === "in";
  const [hs, as] = (res?.score ?? "").split(":").map(Number);
  const scored = Number.isFinite(hs) && Number.isFinite(as);
  const p = game.projection;
  const tips = useMemo(() => [...game.tips].filter((t) => t.games >= 5).sort((a, b) => b.p - a.p).slice(0, 6), [game.tips]);
  const now = Date.now();
  const canAdd = Date.parse(game.date) > now;
  const [tipModel, setTipModel] = useState<TipModel | null>(null);
  const openTip = async (t: KombiCandidate) => { const m = await buildSportTipModel({ ...t.leg, rate: t.p }); if (m) setTipModel(m); };

  const teamHead = (t: MatchupTeam) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
      <Logo src={t.logo} />
      <span role={onOpenTeam ? "link" : undefined} tabIndex={onOpenTeam ? 0 : undefined} onClick={() => onOpenTeam?.(t.id)}
        style={{ ...display, fontSize: 20, textAlign: "center", cursor: onOpenTeam ? "pointer" : undefined, borderBottom: onOpenTeam ? "2px dotted rgba(232,179,57,.5)" : undefined }}>{t.name}</span>
      {t.record && <span style={{ fontSize: 12, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 99, padding: "2px 10px" }}>{t.record}</span>}
    </div>
  );

  const projTile = (label: string, value: number, values: number[], actual?: number) => {
    const color = actual === undefined ? undefined : actual >= value ? C.win : C.loss;
    return (
      <div style={{ background: "#1d1112", borderRadius: 14, padding: "12px 6px", textAlign: "center" }}>
        <div style={{ color: C.muted, fontSize: 13 }}>{label}</div>
        <div style={{ ...display, fontSize: 30, color }}>{num(value)}</div>
        {actual !== undefined && <div style={{ fontSize: 11, fontWeight: 800, color }}>{actual >= value ? "✓" : "✗"} Ergebnis {actual}</div>}
        <Reached values={values} target={value} />
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={{ ...panel, position: "relative" }}>
        <div style={{ position: "absolute", top: 8, right: 10 }}>
          <GameStar fav={{ kind: "game", sport: favSport, id: game.eventId, name: `${game.away.abbr} @ ${game.home.abbr}`, date: game.date, ...(game.league ? { league: game.league } : {}) } as never} />
        </div>
        {game.leagueName && <div style={{ textAlign: "center", fontSize: 11, color: C.muted, letterSpacing: 2, textTransform: "uppercase", marginBottom: 6 }}>{game.leagueName}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {teamHead(game.home)}
          <div style={{ textAlign: "center", minWidth: 96 }}>
            {scored && (final || live)
              ? <div style={{ ...display, fontSize: 44 }}>{hs} : {as}</div>
              : <div style={{ ...display, fontSize: 36 }}>{timeOf(game.date)}</div>}
            <div style={{ color: live ? C.loss : C.muted, fontSize: 14, fontWeight: 700 }}>{final ? "Endstand" : live ? "● Live" : dayOf(game.date)}</div>
          </div>
          {teamHead(game.away)}
        </div>
      </section>

      {p && (
        <section style={panel}>
          <h2 style={h2}>Prognose</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 10 }}>
            {projTile(`${game.home.abbr} ${unit}`, p.home, game.home.form.map((g) => g.for), final && scored ? hs : undefined)}
            {projTile("Gesamt", p.home + p.away, game.home.form.map((g) => g.for + g.against), final && scored ? hs + as : undefined)}
            {projTile(`${game.away.abbr} ${unit}`, p.away, game.away.form.map((g) => g.for), final && scored ? as : undefined)}
          </div>
          {p.homeWin !== undefined && p.awayWin !== undefined && (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: "flex", height: 10, borderRadius: 99, overflow: "hidden", background: C.soft }}>
                <div style={{ width: `${p.homeWin}%`, background: C.gold }} />
                {p.draw !== undefined && <div style={{ width: `${p.draw}%`, background: "#6b6258" }} />}
                <div style={{ width: `${p.awayWin}%`, background: "#c0392b" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 4 }}>
                <span>Sieg {game.home.abbr} <b style={{ color: C.gold }}>{Math.round(p.homeWin)} %</b></span>
                {p.draw !== undefined && <span>Remis <b>{Math.round(p.draw)} %</b></span>}
                <span>Sieg {game.away.abbr} <b style={{ color: "#e56b5f" }}>{Math.round(p.awayWin)} %</b></span>
              </div>
            </div>
          )}
          {game.odds && (game.odds.home || game.odds.line) && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12, fontSize: 13 }}>
              {game.odds.home && <span style={pill}>1 <b>{odd(game.odds.home)}</b></span>}
              {game.odds.draw && <span style={pill}>X <b>{odd(game.odds.draw)}</b></span>}
              {game.odds.away && <span style={pill}>2 <b>{odd(game.odds.away)}</b></span>}
              {game.odds.line !== undefined && <span style={pill}>Ü {num(game.odds.line)} <b>{odd(game.odds.over)}</b> · U <b>{odd(game.odds.under)}</b></span>}
              {game.odds.provider && <span style={{ color: C.muted, alignSelf: "center" }}>Quoten: {game.odds.provider}</span>}
            </div>
          )}
        </section>
      )}

      {tipModel && <TipAnalysis model={tipModel} onClose={() => setTipModel(null)} />}
      {tips.length > 0 && (
        <section style={panel}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <h2 style={h2}>Beste Tipps zum Spiel</h2>
            {canAdd && <button type="button" onClick={() => slip.addMany(tips.map((t) => t.leg))} style={{ background: "none", border: 0, color: C.gold, ...display, fontSize: 20, cursor: "pointer" }}>Alle in Kombi</button>}
          </div>
          {tips.map((t) => {
            const r = res?.results[t.leg.id];
            const rc = r?.hit === true ? C.win : r?.hit === false ? C.loss : undefined;
            return (
              <div key={t.leg.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
                <span style={{ minWidth: 40, textAlign: "center", ...display, fontSize: 26, color: rc ?? (t.p >= 80 ? C.win : t.p >= 70 ? C.gold : C.loss) }}>{t.p}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div role={canAnalyseSportLeg(t.leg) ? "button" : undefined} onClick={canAnalyseSportLeg(t.leg) ? () => void openTip(t) : undefined}
                    style={{ ...display, fontSize: 20, color: rc, cursor: canAnalyseSportLeg(t.leg) ? "pointer" : undefined }}>
                    {t.leg.label}{canAnalyseSportLeg(t.leg) && <span style={{ fontSize: 14, color: C.muted }}> · Analyse ›</span>}
                  </div>
                  <div style={{ fontSize: 12, color: C.muted }}>
                    {t.leg.odds ? `Quote ${odd(t.leg.odds)} · ` : ""}
                    {t.model ? `${t.hits ?? Math.round((t.p / 100) * t.games)}/${t.games} zuletzt` : `${Math.round((t.p / 100) * t.games)}/${t.games} Spiele getroffen`}
                    {t.leg.odds && t.p * t.leg.odds > 100 ? <span style={{ color: C.win }}> · Wert +{Math.round(t.p * t.leg.odds - 100)} %</span> : null}
                  </div>
                  {r?.hit !== undefined && <div style={{ fontSize: 12, fontWeight: 800, color: rc }}>{r.hit ? "✓ Getroffen" : "✗ Nicht getroffen"}{r.text ? ` · Ergebnis ${r.text}` : ""}</div>}
                </div>
                {canAdd && <AddToSlip leg={t.leg} />}
              </div>
            );
          })}
        </section>
      )}

      {game.extra}

      <section style={panel}>
        <h2 style={{ ...h2, marginBottom: 8 }}>Alle Märkte</h2>
        <MarketBoard meta={game.meta} groups={game.groups} openFirst={2} />
      </section>

      <section style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <h2 style={h2}>Form · letzte 10</h2>
          <span style={{ color: C.muted, fontSize: 12 }}>Ø {unit} : Gegen-{unit.toLowerCase()}</span>
        </div>
        <FormRow team={game.home} />
        <FormRow team={game.away} />
      </section>
    </div>
  );
}

const pill: CSSProperties = { background: C.soft, border: `1px solid ${C.border}`, borderRadius: 10, padding: "5px 10px" };

export default function SportMatchups({ games, sport, favSport, unit, leagues, onOpenTeam, top }: {
  games: MatchupGame[]; sport: SettleSport; favSport: FavSport; unit: string;
  leagues?: { slug: string; name: string }[]; onOpenTeam?: (id: string) => void; top?: ReactNode;
}) {
  const [league, setLeague] = useState("alle");
  const list = useMemo(() => games.filter((g) => league === "alle" || g.league === league).sort((a, b) => Date.parse(a.date) - Date.parse(b.date)), [games, league]);
  const [selected, setSelected] = useState<string | null>(null);
  useBackNavigation("sport-game", selected, setSelected, null);
  useBackNavigation("sport-league", league, setLeague, "alle");
  const game = list.find((g) => g.eventId === selected) ?? list[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {top}
      {leagues && leagues.length > 1 && (
        <select value={league} onChange={(e) => { setLeague(e.target.value); setSelected(null); }} aria-label="Liga"
          style={{ minHeight: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 15, fontWeight: 700, padding: "0 10px" }}>
          <option value="alle">Alle Ligen</option>
          {leagues.map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
        </select>
      )}
      {list.length === 0 && <p style={{ color: C.muted }}>Keine anstehenden Spiele.</p>}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
        {list.map((g) => {
          const on = g.eventId === game?.eventId;
          return (
            <button type="button" key={g.eventId} onClick={() => setSelected(g.eventId)} aria-pressed={on}
              style={{ flexShrink: 0, minWidth: 128, padding: "8px 10px", borderRadius: 14, border: `1px solid ${on ? C.gold : C.border}`, background: on ? "#2a1d10" : C.card, color: C.text, cursor: "pointer", textAlign: "left" }}>
              <div style={{ fontSize: 11, color: on ? C.gold : C.muted, fontWeight: 800 }}>{dayOf(g.date)} · {timeOf(g.date)}</div>
              {[g.home, g.away].map((t) => (
                <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                  <Logo src={t.logo} size={20} />
                  <span style={{ ...display, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 96 }}>{t.abbr || t.name}</span>
                </div>
              ))}
            </button>
          );
        })}
      </div>
      {game && <GameDetail key={game.eventId} game={game} sport={sport} favSport={favSport} unit={unit} onOpenTeam={onOpenTeam} />}
    </div>
  );
}
