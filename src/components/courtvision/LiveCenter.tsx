"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";

import type { Pick } from "./CombinedPicks";

type SlipPick = Pick & { result?: string };
type Slip = { id: string; createdAt: string; stake: number; status: string; picks: SlipPick[] };

type LiveTeam = { abbreviation: string; name: string; logo?: string; score?: number; homeAway: "home" | "away" };
/** ESPN-Statustexte auf Deutsch („Final“ → „Ende“, „Halftime“ → „Halbzeit“ …) */
export function germanDetail(detail?: string) {
  if (!detail) return "";
  return detail
    .replace(/^Final\/OT(\d*)$/i, (_, n) => `Ende n. V.${n ? ` (${n})` : ""}`)
    .replace(/^Final$/i, "Ende")
    .replace(/^Halftime$/i, "Halbzeit")
    .replace(/^End of (\d)(st|nd|rd|th)( Quarter)?$/i, "Ende $1. Viertel")
    .replace(/(\d)(st|nd|rd|th)( Quarter)?$/i, "$1. Viertel")
    .replace(/^Postponed$/i, "Verschoben")
    .replace(/^Canceled$/i, "Abgesagt");
}
/** „LeBron James“ → „James“, damit in der Tabelle der Name lesbar bleibt */
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  // Nur der Nachname (ohne „Jr.“/„III“) – die schmale Handy-Tabelle hat kaum Platz
  const rest = parts.filter((part, index) => index > 0 && !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(part));
  return rest.length ? rest.join(" ") : name;
};

export type LiveGame = { id: string; state: "pre" | "in" | "post" | "unknown"; detail?: string; startTime?: string; teams: LiveTeam[] };
type LivePick = {
  pickId: string; gameId: string;
  status: "pre" | "running" | "hit" | "lost" | "won" | "void" | "unknown";
  current?: number; target?: number; detail?: string; note?: string;
};

type Props = { slips: Slip[]; active: boolean };

const REFRESH_MS = 30_000;

/**
 * Wie lange bis zur nächsten Aktualisierung? Nur wenn wirklich gespielt wird,
 * alle 30 Sek. Kurz vor Anwurf alle 2 Min., sonst (z. B. tagsüber in
 * Deutschland) nur alle 10 Min. – spart Vercel-Rechenzeit.
 */
export function pollDelay(games: Pick2<LiveGame, "state" | "startTime">[] | null): number {
  if (!games) return 2 * 60_000;
  if (games.some((game) => game.state === "in")) return REFRESH_MS;
  const now = Date.now();
  const startsSoon = games.some((game) => {
    if (game.state !== "pre" || !game.startTime) return false;
    const start = new Date(game.startTime).getTime();
    return Number.isFinite(start) && start - now < 30 * 60_000;
  });
  return startsSoon ? 2 * 60_000 : 10 * 60_000;
}
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };

/**
 * Ruft fn sofort und danach mit wechselndem Abstand auf (delayFor bestimmt ihn
 * anhand des letzten Ergebnisses). Im Hintergrund wird nichts geladen; beim
 * Zurückkehren in die App wird sofort aktualisiert. Gibt die Aufräumfunktion zurück.
 */
function startAdaptivePolling<T>(fn: () => Promise<T>, delayFor: (result: T) => number | null): () => void {
  let cancelled = false;
  let timer: number | undefined;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    window.clearTimeout(timer);
    const result = await fn();
    running = false;
    if (cancelled) return;
    const delay = delayFor(result);
    if (delay !== null) timer = window.setTimeout(tick, delay);
  };
  const tick = () => {
    if (document.visibilityState === "visible") void run();
    else timer = window.setTimeout(tick, REFRESH_MS);
  };
  const onVisible = () => { if (document.visibilityState === "visible") void run(); };
  void run();
  document.addEventListener("visibilitychange", onVisible);
  return () => { cancelled = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
}
const C = {
  card: "#180b0c", border: "#322a1e", soft: "#201012", text: "#f5f2ee", muted: "#938b80",
  green: "#e8b339", red: "#ff6b6b", amber: "#e23c3c", orange: "#e23c3c",
};

const STATUS: Record<LivePick["status"], { label: string; color: string }> = {
  pre: { label: "Noch nicht gestartet", color: C.muted },
  running: { label: "Läuft", color: C.amber },
  hit: { label: "Durch ✓", color: C.green },
  won: { label: "Gewonnen", color: C.green },
  lost: { label: "Verloren", color: C.red },
  void: { label: "Void", color: C.muted },
  unknown: { label: "Keine Daten", color: C.muted },
};

const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

function betLabel(pick: SlipPick) {
  const dir = pick.direction === "UNDER" ? "Unter" : "Über";
  switch (pick.market) {
    case "WINNER": return `${pick.name} gewinnt`;
    case "HANDICAP": return `${pick.name} ${pick.line > 0 ? "+" : ""}${num(pick.line)}`;
    case "DD": return "Double-Double";
    case "TD": return "Triple-Double";
    case "TEAM": return `${dir} ${num(pick.line)} Team-Punkte`;
    case "TOTAL": return `${dir} ${num(pick.line)} Gesamtpunkte`;
    case "REB": return `${dir} ${num(pick.line)} Rebounds`;
    case "AST": return `${dir} ${num(pick.line)} Assists`;
    case "3PM": return `${dir} ${num(pick.line)} Dreier`;
    default: return `${dir} ${num(pick.line)} Punkte`;
  }
}

function pickTitle(pick: SlipPick) {
  if (pick.market === "TOTAL" || pick.type === "Gesamtpunkte") return pick.gameLabel;
  return pick.name;
}

function startLabel(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) + " Uhr";
}

function TeamSide({ team, align, leading }: { team?: LiveTeam; align: "left" | "right"; leading: boolean }) {
  if (!team) return <div style={{ flex: 1 }} />;
  const logo = team.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={team.logo} alt="" width={26} height={26} style={{ objectFit: "contain" }} />
  ) : null;
  const label = <span style={{ fontWeight: 800, fontSize: 13 }}>{team.abbreviation}</span>;
  const score = (
    <span style={{ fontWeight: 900, fontSize: 20, minWidth: 34, textAlign: align === "left" ? "right" : "left", color: leading ? C.text : C.muted }}>
      {team.score ?? "–"}
    </span>
  );
  return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 7, justifyContent: align === "left" ? "flex-start" : "flex-end" }}>
      {align === "left" ? <>{logo}{label}<span style={{ flex: 1 }} />{score}</> : <>{score}<span style={{ flex: 1 }} />{label}{logo}</>}
    </div>
  );
}

export default function LiveCenter({ slips, active }: Props) {
  const [games, setGames] = useState<LiveGame[]>([]);
  const [livePicks, setLivePicks] = useState<Record<string, LivePick>>({});
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const openSlips = useMemo(
    () => slips.map((slip, index) => ({ slip, number: slips.length - index })).filter(({ slip }) => slip.status.toLowerCase() === "offen"),
    [slips]
  );

  const payload = useMemo(() => openSlips.flatMap(({ slip }) => slip.picks.map((pick) => ({
    id: pick.id, gameId: pick.gameId, playerId: pick.playerId, playerName: pick.name,
    teamAbbreviation: pick.teamAbbreviation, type: pick.type, market: pick.market, direction: pick.direction, line: pick.line,
  }))), [openSlips]);
  const payloadKey = JSON.stringify(payload);

  const load = useCallback(async (): Promise<LiveGame[] | null> => {
    setLoading(true);
    try {
      const response = await fetch("/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: payloadKey === "[]" ? '{"picks":[]}' : JSON.stringify({ picks: JSON.parse(payloadKey) }),
        cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Live-Daten nicht verfügbar");
      const list: LiveGame[] = Array.isArray(json.games) ? json.games : [];
      setGames(list);
      setLivePicks(Object.fromEntries((json.picks ?? []).map((item: LivePick) => [item.pickId, item])));
      setUpdatedAt(json.updatedAt ?? new Date().toISOString());
      setError("");
      return list;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Live-Daten nicht verfügbar");
      return null;
    } finally {
      setLoading(false);
    }
  }, [payloadKey]);

  // Nur aktualisieren, wenn die Live-Ansicht offen und die App im Vordergrund ist.
  useEffect(() => {
    if (!active) return;
    return startAdaptivePolling(load, pollDelay);
  }, [active, load]);

  const order = { in: 0, pre: 1, post: 2, unknown: 3 } as const;
  const sortedGames = [...games].sort((a, b) => order[a.state] - order[b.state] || String(a.startTime).localeCompare(String(b.startTime)));
  const liveCount = games.filter((game) => game.state === "in").length;
  // Live-Statistiken: angetipptes Spiel, sonst das erste laufende (bzw. zuletzt beendete) Spiel.
  const [chosenGameId, setChosenGameId] = useState<string | null>(null);
  const statsGameId = chosenGameId && games.some((game) => game.id === chosenGameId)
    ? chosenGameId
    : sortedGames.find((game) => game.state === "in")?.id ?? sortedGames.find((game) => game.state === "post")?.id;

  return (
    <div style={{ display: "grid", gap: 16, color: C.text }}>
      <style>{`@keyframes cvPulse{0%{opacity:1}50%{opacity:.25}100%{opacity:1}}`}</style>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: liveCount ? C.red : C.muted, animation: liveCount ? "cvPulse 1.4s infinite" : undefined }} />
            <strong style={{ fontSize: 20 }}>Live</strong>
            {liveCount > 0 && <span style={{ fontSize: 12, color: C.red, fontWeight: 800 }}>{liveCount} {liveCount === 1 ? "Spiel läuft" : "Spiele laufen"}</span>}
          </div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 3 }}>
            {updatedAt ? `Stand ${new Date(updatedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · aktualisiert alle 30 Sek.` : "Lädt …"}
          </div>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-label="Jetzt aktualisieren"
          style={{ border: `1px solid ${C.border}`, background: C.soft, color: C.text, borderRadius: 999, width: 38, height: 38, display: "grid", placeItems: "center", cursor: "pointer" }}>
          <RefreshCw size={16} style={loading ? { animation: "cvPulse 1s infinite" } : undefined} />
        </button>
      </div>

      {error && <div style={{ fontSize: 12, color: C.amber }}>{error}</div>}

      {/* Offene Scheine live */}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 14 }}>
        <strong style={{ fontSize: 15 }}>Deine offenen Scheine</strong>
        {openSlips.length === 0 ? (
          <p style={{ fontSize: 13, color: C.muted, margin: "8px 0 0" }}>Gerade kein offener Schein.</p>
        ) : openSlips.map(({ slip, number }) => {
          const states = slip.picks.map((pick) => livePicks[pick.id]?.status ?? "pre");
          const hits = states.filter((s) => s === "hit" || s === "won").length;
          const lost = states.some((s) => s === "lost");
          return (
            <div key={slip.id} style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span style={{ fontWeight: 800, fontSize: 13 }}>Schein #{String(number).padStart(4, "0")}</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: lost ? C.red : hits === slip.picks.length ? C.green : C.amber }}>
                  {lost ? "Ein Tipp verloren" : `${hits}/${slip.picks.length} durch`}
                </span>
              </div>
              {slip.picks.map((pick) => {
                const live = livePicks[pick.id];
                const status = live?.status ?? "pre";
                const meta = STATUS[status];
                const hasProgress = live?.current !== undefined && live?.target !== undefined && live.target > 0;
                const ratio = hasProgress ? Math.min(1, (live!.current as number) / (live!.target as number)) : 0;
                const under = pick.direction === "UNDER";
                const winnerLike = pick.market === "WINNER" || pick.market === "HANDICAP";
                return (
                  <div key={pick.id} style={{ padding: "9px 0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pickTitle(pick)}</div>
                        <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{betLabel(pick)}{live?.detail && status !== "pre" ? ` · ${germanDetail(live.detail)}` : ""}</div>
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0 }}>
                        {hasProgress && !winnerLike && (
                          <div style={{ fontSize: 16, fontWeight: 900 }}>
                            {num(live!.current as number)}<span style={{ color: C.muted, fontWeight: 700, fontSize: 12 }}> / {num(live!.target as number)}</span>
                          </div>
                        )}
                        {winnerLike && live?.current !== undefined && (
                          <div style={{ fontSize: 16, fontWeight: 900 }}>{live.current > 0 ? "+" : ""}{live.current}</div>
                        )}
                        <div style={{ fontSize: 10, fontWeight: 800, color: meta.color, letterSpacing: 0.3 }}>{live?.note && status === "running" ? live.note : meta.label}</div>
                      </div>
                    </div>
                    {hasProgress && !winnerLike && (
                      <div style={{ height: 5, borderRadius: 99, background: "#2a241b", marginTop: 7, overflow: "hidden" }}>
                        <div style={{
                          height: "100%", width: `${Math.round(ratio * 100)}%`, borderRadius: 99, transition: "width .6s",
                          background: status === "lost" ? C.red : under ? (status === "won" ? C.green : C.amber) : ratio >= 1 ? C.green : C.amber,
                        }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </section>

      {/* Spielstände */}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 14 }}>
        <strong style={{ fontSize: 15 }}>Spiele heute</strong>
        {sortedGames.length === 0 ? (
          <p style={{ fontSize: 13, color: C.muted, margin: "8px 0 0" }}>{loading ? "Lädt …" : "Heute keine Spiele."}</p>
        ) : sortedGames.map((game) => {
          const away = game.teams.find((t) => t.homeAway === "away");
          const home = game.teams.find((t) => t.homeAway === "home");
          const awayLead = (away?.score ?? 0) > (home?.score ?? 0);
          const homeLead = (home?.score ?? 0) > (away?.score ?? 0);
          const center = game.state === "pre" ? startLabel(game.startTime) : germanDetail(game.detail);
          const selectable = game.state !== "pre";
          const selected = game.id === statsGameId;
          return (
            <div key={game.id}>
            <div
              role={selectable ? "button" : undefined}
              tabIndex={selectable ? 0 : undefined}
              aria-pressed={selectable ? selected : undefined}
              title={selectable ? "Live-Statistiken anzeigen" : undefined}
              onClick={selectable ? () => setChosenGameId(game.id) : undefined}
              onKeyDown={selectable ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setChosenGameId(game.id); } } : undefined}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 8px", borderTop: `1px solid ${C.border}`, marginTop: 4, cursor: selectable ? "pointer" : "default", borderRadius: selected ? 12 : 0, background: selected ? "rgba(226, 60, 60,.08)" : "transparent", boxShadow: selected ? `inset 0 0 0 1px ${C.amber}` : "none" }}>
              <TeamSide team={away} align="left" leading={game.state !== "pre" && awayLead} />
              <div style={{ width: 78, textAlign: "center", fontSize: 11, fontWeight: 800, color: game.state === "in" ? C.red : C.muted, flexShrink: 0 }}>
                {center}
              </div>
              <TeamSide team={home} align="right" leading={game.state !== "pre" && homeLead} />
            </div>
            {/* Live-Statistiken direkt unter dem gewählten Spiel */}
            {selected && <div style={{ margin: "10px 0 6px" }}><LiveBoxscore gameId={game.id} /></div>}
            </div>
          );
        })}
        {sortedGames.some((game) => game.state !== "pre") && (
          <p style={{ fontSize: 11, color: C.muted, margin: "10px 0 0" }}>Spiel antippen für die Live-Statistiken der Spieler.</p>
        )}
      </section>
    </div>
  );
}

// Dashboard und Begegnungen nutzen beide useLiveScoreboard: gleichzeitige
// Abrufe innerhalb von 10 Sek. teilen sich eine Anfrage.
let sharedScoreboard: { at: number; promise: Promise<LiveGame[] | null> } | null = null;
function fetchScoreboardShared(): Promise<LiveGame[] | null> {
  if (sharedScoreboard && Date.now() - sharedScoreboard.at < 10_000) return sharedScoreboard.promise;
  const promise = fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"picks":[]}', cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((json) => (Array.isArray(json?.games) ? (json.games as LiveGame[]) : null))
    .catch(() => null);
  sharedScoreboard = { at: Date.now(), promise };
  return promise;
}

/** Live-Spielstände für das Dashboard (ESPN, nur im Vordergrund, Takt je nach Spiellage). */
export function useLiveScoreboard(enabled = true) {
  const [games, setGames] = useState<Record<string, LiveGame>>({});
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      const list = await fetchScoreboardShared();
      if (!cancelled && list) setGames(Object.fromEntries(list.map((game) => [game.id, game])));
      return list;
    };
    const stop = startAdaptivePolling(load, pollDelay);
    return () => { cancelled = true; stop(); };
  }, [enabled]);
  return games;
}

type BoxPlayer = { id: string; name?: string; team?: string; starter?: boolean; onCourt?: boolean; MIN?: number; PTS?: number; REB?: number; AST?: number; "3PM"?: number };
type Boxscore = { gameId: string; state: LiveGame["state"]; detail?: string; teams: LiveTeam[]; players: BoxPlayer[] };

/** Live-Spielerstatistiken für das ausgewählte Spiel im Dashboard. */
export function LiveBoxscore({ gameId }: { gameId?: string }) {
  const [box, setBox] = useState<Boxscore | null>(null);
  const [team, setTeam] = useState<string>("");

  useEffect(() => {
    setBox(null);
    setTeam("");
    if (!gameId) return;
    let cancelled = false;
    const load = async (): Promise<Boxscore | null | undefined> => {
      try {
        const response = await fetch("/api/live", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ picks: [], boxscore: gameId }), cache: "no-store",
        });
        if (!response.ok) return undefined;
        const json = await response.json();
        const next: Boxscore | null = json.boxscore ?? null;
        if (!cancelled) setBox(next);
        return next;
      } catch { return undefined; /* optional */ }
    };
    // Laufendes Spiel: alle 30 Sek.; vor Anwurf alle 5 Min.; beendet: nicht mehr nachladen.
    const stop = startAdaptivePolling(load, (next) =>
      next === undefined ? 2 * 60_000 : next?.state === "in" ? REFRESH_MS : next?.state === "post" ? null : 5 * 60_000);
    return () => { cancelled = true; stop(); };
  }, [gameId]);

  if (!box || box.state === "pre" || box.players.length === 0) return null;

  const away = box.teams.find((t) => t.homeAway === "away");
  const home = box.teams.find((t) => t.homeAway === "home");
  const activeTeam = team || away?.abbreviation || box.players[0]?.team || "";
  const rows = box.players
    .filter((player) => !activeTeam || player.team === activeTeam)
    .sort((a, b) => (b.PTS ?? 0) - (a.PTS ?? 0) || (b.MIN ?? 0) - (a.MIN ?? 0));
  const isLive = box.state === "in";
  // Punkt nur zeigen, wenn ESPN wirklich 5 Spieler pro Team als "auf dem Feld" markiert.
  const onCourtCount = rows.filter((player) => player.onCourt).length;
  const showCourt = isLive && onCourtCount > 0 && onCourtCount <= 5;
  const cols: Array<[keyof BoxPlayer, string]> = [["MIN", "MIN"], ["PTS", "PTS"], ["REB", "REB"], ["AST", "AST"], ["3PM", "3P"]];

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 14, margin: "0 0 16px", color: C.text }}>
      <style>{`@keyframes cvPulse{0%{opacity:1}50%{opacity:.25}100%{opacity:1}}`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          {isLive && <span style={{ width: 8, height: 8, borderRadius: "50%", background: C.red, animation: "cvPulse 1.4s infinite" }} />}
          <strong style={{ fontSize: 15 }}>{isLive ? "Live-Statistiken" : "Spielerstatistiken"}</strong>
        </div>
        <span style={{ fontSize: 11, fontWeight: 800, color: isLive ? C.red : C.muted }}>{isLive ? germanDetail(box.detail) : "Endstand"}</span>
      </div>

      <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
        {[away, home].filter((t): t is LiveTeam => Boolean(t)).map((t) => {
          const selected = t.abbreviation === activeTeam;
          return (
            <button key={t.abbreviation} type="button" onClick={() => setTeam(t.abbreviation)}
              style={{
                flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "7px 8px", borderRadius: 10, cursor: "pointer",
                border: `1px solid ${selected ? C.orange : C.border}`, background: selected ? "rgba(226, 60, 60,.12)" : C.soft, color: C.text, fontWeight: 800, fontSize: 13,
              }}>
              {t.logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo} alt="" width={18} height={18} style={{ objectFit: "contain" }} />
              )}
              {t.abbreviation}
              <span style={{ color: selected ? C.orange : C.muted }}>{t.score ?? ""}</span>
            </button>
          );
        })}
      </div>

      <div style={{ marginTop: 10, fontSize: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) repeat(5, 29px)", gap: 3, color: C.muted, fontSize: 10, fontWeight: 800, padding: "0 0 6px", borderBottom: `1px solid ${C.border}` }}>
          <span>SPIELER{showCourt ? <span style={{ fontWeight: 600, marginLeft: 8, letterSpacing: 0 }}><span style={{ color: "#fff" }}>●</span> auf dem Feld</span> : null}</span>
          {cols.map(([, label]) => <span key={label} style={{ textAlign: "right" }}>{label}</span>)}
        </div>
        {rows.map((player) => (
          <div key={player.id || player.name} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) repeat(5, 29px)", gap: 3, padding: "7px 0", borderBottom: `1px solid ${C.border}`, alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              {showCourt && (
                <span title={player.onCourt ? "Auf dem Feld" : "Auf der Bank"}
                  style={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: player.onCourt ? "#ffffff" : "transparent", border: player.onCourt ? "none" : `1px solid ${C.border}`, boxShadow: player.onCourt ? "0 0 6px rgba(255,255,255,.7)" : "none" }} />
              )}
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: player.starter ? 700 : 500, color: player.onCourt && showCourt ? "#ffffff" : player.starter ? C.text : "#d2ccc4" }}>
                {shortName(player.name ?? "")}
              </span>
            </span>
            {cols.map(([key, label]) => (
              <span key={label} style={{ textAlign: "right", fontWeight: key === "PTS" ? 900 : 600, color: key === "PTS" ? C.text : "#d2ccc4" }}>
                {player[key] ?? 0}
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
