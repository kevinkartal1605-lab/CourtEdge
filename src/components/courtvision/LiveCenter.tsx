"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";

import type { Pick } from "./CombinedPicks";

type SlipPick = Pick & { result?: string };
type Slip = { id: string; createdAt: string; stake: number; status: string; picks: SlipPick[] };

type LiveTeam = { abbreviation: string; name: string; logo?: string; score?: number; homeAway: "home" | "away" };
export type LiveGame = { id: string; state: "pre" | "in" | "post" | "unknown"; detail?: string; startTime?: string; teams: LiveTeam[] };
type LivePick = {
  pickId: string; gameId: string;
  status: "pre" | "running" | "hit" | "lost" | "won" | "void" | "unknown";
  current?: number; target?: number; detail?: string; note?: string;
};

type Props = { slips: Slip[]; active: boolean };

const REFRESH_MS = 30_000;
const C = {
  card: "#0b1718", border: "#1d3330", soft: "#102020", text: "#eef5f1", muted: "#7f948c",
  green: "#39e879", red: "#ff6b6b", amber: "#f3b545", orange: "#f39b45",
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: payloadKey === "[]" ? '{"picks":[]}' : JSON.stringify({ picks: JSON.parse(payloadKey) }),
        cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Live-Daten nicht verfügbar");
      setGames(Array.isArray(json.games) ? json.games : []);
      setLivePicks(Object.fromEntries((json.picks ?? []).map((item: LivePick) => [item.pickId, item])));
      setUpdatedAt(json.updatedAt ?? new Date().toISOString());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Live-Daten nicht verfügbar");
    } finally {
      setLoading(false);
    }
  }, [payloadKey]);

  // Nur aktualisieren, wenn die Live-Ansicht offen und die App im Vordergrund ist.
  useEffect(() => {
    if (!active) return;
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [active, load]);

  const order = { in: 0, pre: 1, post: 2, unknown: 3 } as const;
  const sortedGames = [...games].sort((a, b) => order[a.state] - order[b.state] || String(a.startTime).localeCompare(String(b.startTime)));
  const liveCount = games.filter((game) => game.state === "in").length;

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
                        <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{betLabel(pick)}{live?.detail && status !== "pre" ? ` · ${live.detail}` : ""}</div>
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
                      <div style={{ height: 5, borderRadius: 99, background: "#1a2b28", marginTop: 7, overflow: "hidden" }}>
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
          const center = game.state === "pre" ? startLabel(game.startTime) : game.detail ?? "";
          return (
            <div key={game.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 0", borderTop: `1px solid ${C.border}`, marginTop: 4 }}>
              <TeamSide team={away} align="left" leading={game.state !== "pre" && awayLead} />
              <div style={{ width: 78, textAlign: "center", fontSize: 11, fontWeight: 800, color: game.state === "in" ? C.red : C.muted, flexShrink: 0 }}>
                {center}
              </div>
              <TeamSide team={home} align="right" leading={game.state !== "pre" && homeLead} />
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** Live-Spielstände für das Dashboard (ESPN, alle 30 Sek., nur im Vordergrund). */
export function useLiveScoreboard(enabled = true) {
  const [games, setGames] = useState<Record<string, LiveGame>>({});
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"picks":[]}', cache: "no-store" });
        if (!response.ok) return;
        const json = await response.json();
        if (cancelled || !Array.isArray(json.games)) return;
        setGames(Object.fromEntries((json.games as LiveGame[]).map((game) => [game.id, game])));
      } catch { /* Live ist optional */ }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [enabled]);
  return games;
}
