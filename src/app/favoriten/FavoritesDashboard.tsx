"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Bell, Star, TrendingUp, Users, Shield } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { useFavorites, type Favorite } from "@/components/sport/useFavorites";
import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import { PLAYER_STATS, TEAM_STATS, lineText, sportLabel, statValue, type FavSport } from "@/lib/favorites/stats";
import type { LogGame, SchedGame } from "@/lib/favorites/espn";

const C = { bg: "#0b0405", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e5574f", win: "#6fd492", loss: "#e5574f" };
type View = "all" | "games" | "lines" | "players" | "teams";
const NAV = [
  { id: "all" as const, label: "Alle", icon: Star },
  { id: "games" as const, label: "Spiele", icon: Bell },
  { id: "lines" as const, label: "Lines", icon: TrendingUp },
  { id: "players" as const, label: "Spieler", icon: Users },
  { id: "teams" as const, label: "Teams", icon: Shield },
];
const TITLES = {
  games: { title: "Spiele", text: "Spiele mit Benachrichtigung bei Anfang und Ende – einfach den Stern vor einem Spiel antippen." },
  lines: { title: "Lines", text: "Deine gemerkten Lines mit Trefferquote, nächstem Spiel und Live-Stand." },
  players: { title: "Spieler", text: "Deine Lieblingsspieler mit den letzten Spielen und dem nächsten Termin." },
  teams: { title: "Teams", text: "Deine Teams mit Form, Ergebnissen und nächstem Spiel." },
};
const HREF: Record<FavSport, string> = { nba: "/", soccer: "/fussball", nhl: "/eishockey", nfl: "/nfl" };

type Info = { games: LogGame[]; results: SchedGame[]; next: SchedGame | null; liveStats: Record<string, number> | null };

const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const when = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit" });
  return `${day} · ${d.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}`;
};

/** Profil des Spielers bzw. Teams öffnen (statt nur das Dashboard) */
function profileHref(f: Favorite) {
  const base = HREF[f.sport];
  if (f.kind === "team" || f.target === "team") return `${base}?team=${encodeURIComponent(f.id)}`;
  if (f.kind === "player" || f.kind === "line") return `${base}?player=${encodeURIComponent(f.id)}&name=${encodeURIComponent(f.name)}`;
  return base;
}

/* ---------- Zum Wettschein ---------- */
const NBA_KOMBI_KEY = "courtvision-kombi-draft-v1";
const NBA_CODE: Record<string, string> = { points: "PTS", rebounds: "REB", assists: "AST", threes: "3PM", dd: "DD", td: "TD" };
const SPORT_NAME: Record<Exclude<FavSport, "nba">, SlipLeg["sport"]> = { soccer: "Fußball", nhl: "Eishockey", nfl: "NFL" };

function nbaDraft(): { selectedIds: string[]; manualSlipPicks: Array<Record<string, unknown>>; [k: string]: unknown } {
  try {
    const d = JSON.parse(localStorage.getItem(NBA_KOMBI_KEY) ?? "null");
    if (d && typeof d === "object") return { ...d, selectedIds: Array.isArray(d.selectedIds) ? d.selectedIds : [], manualSlipPicks: Array.isArray(d.manualSlipPicks) ? d.manualSlipPicks : [] };
  } catch { /* neu anlegen */ }
  return { selectedIds: [], manualSlipPicks: [], manualTeamSlipPicks: [], manualOdds: {}, snapshots: [] };
}

function SlipButton({ f, next, rate }: { f: Favorite; next: SchedGame | null; rate: number }) {
  const slip = useSportSlip();
  const [nbaIn, setNbaIn] = useState(false);
  const usable = next && next.state === "pre" && f.line !== undefined && f.dir;
  const nbaCode = NBA_CODE[f.stat ?? ""];
  // DD/TD laufen im NBA-Schein mit Linie 1 (Ja/Nein)
  const nbaLine = nbaCode === "DD" || nbaCode === "TD" ? 1 : f.line;
  const nbaId = usable && f.sport === "nba" && nbaCode && f.target !== "team" ? `manual-player-${next!.eventId}-${f.id}-${nbaCode}-${f.dir}-${nbaLine}-all` : null;
  useEffect(() => { if (nbaId) setNbaIn(nbaDraft().selectedIds.includes(nbaId)); }, [nbaId]);
  if (!usable) return null;

  const btn = (on: boolean, onClick: () => void) => (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{ alignSelf: "flex-start", minHeight: 44, padding: "0 18px", border: 0, borderRadius: 10, background: on ? "#2e7d4f" : "linear-gradient(180deg,#d63a3a,#9e1a1a)", color: "#fff", fontWeight: 900, fontSize: 15, letterSpacing: 1, cursor: "pointer" }}>
      {on ? "✓ Im Schein" : "Zum Wettschein"}
    </button>
  );

  if (f.sport === "nba") {
    if (!nbaId) return null; // z. B. Team-Lines oder Pkt+Reb+Ast: dafür im NBA-Bereich
    return btn(nbaIn, () => {
      const d = nbaDraft();
      const inside = d.selectedIds.includes(nbaId);
      const pick = { id: nbaId, gameId: next!.eventId, playerId: f.id, playerName: f.name, market: nbaCode, direction: f.dir, line: nbaLine, venue: "all" };
      const out = inside
        ? { ...d, selectedIds: d.selectedIds.filter((x) => x !== nbaId), manualSlipPicks: d.manualSlipPicks.filter((p) => p.id !== nbaId), savedAt: Date.now() }
        : { ...d, selectedIds: [...d.selectedIds, nbaId], manualSlipPicks: [...d.manualSlipPicks.filter((p) => p.id !== nbaId), pick], savedAt: Date.now() };
      try { localStorage.setItem(NBA_KOMBI_KEY, JSON.stringify(out)); setNbaIn(!inside); } catch { /* voll */ }
    });
  }
  const leg: SlipLeg = {
    id: `${SPORT_NAME[f.sport]}:${next!.eventId}:fav:${f.key}`,
    sport: SPORT_NAME[f.sport], eventId: next!.eventId, date: next!.date,
    matchLabel: `${f.team ?? (f.target === "team" ? f.name : "")} ${next!.home ? "vs" : "@"} ${next!.opponentAbbr || next!.opponent}`.trim(),
    label: `${f.name}: ${lineText(f)}`,
    rate,
  };
  return btn(slip.has(leg.id), () => slip.toggle(leg));
}

function useInfo(f: Favorite) {
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState(false);
  const isTeam = f.kind === "team" || f.target === "team";
  const url = `/api/fav-info?sport=${f.sport}&kind=${isTeam ? "team" : "player"}&id=${f.id}${f.teamId && !isTeam ? `&teamId=${f.teamId}` : ""}${f.league ? `&league=${f.league}` : ""}`;
  useEffect(() => {
    let alive = true;
    const load = () => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { if (alive) setInfo(d); }).catch(() => { if (alive) setFailed(true); });
    load();
    const t = setInterval(load, 60000); // jede Minute – wichtig für Live-Stände
    return () => { alive = false; clearInterval(t); };
  }, [url]);
  return { info, failed };
}

function NextLine({ next }: { next: SchedGame | null }) {
  if (!next) return <span style={{ color: C.muted, fontSize: 13 }}>Kein Spiel geplant</span>;
  const live = next.state === "in";
  return (
    <span style={{ fontSize: 13, color: live ? C.red : C.muted, fontWeight: live ? 800 : 600 }}>
      {live ? `● LIVE ${next.detail} · ` : `${when(next.date)} · `}{next.home ? "vs" : "@"} {next.opponentAbbr || next.opponent}
      {live && next.scoreFor !== null ? ` · ${next.scoreFor}:${next.scoreAgainst}` : ""}
    </span>
  );
}

function Shell({ f, children, onRemove }: { f: Favorite; children: ReactNode; onRemove: () => void }) {
  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderLeft: `4px solid ${C.gold}`, borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        {f.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={f.image} alt="" width={48} height={48} style={{ width: 48, height: 48, borderRadius: f.kind === "team" ? 8 : "50%", objectFit: "cover", background: C.soft }} onError={(e) => { e.currentTarget.style.display = "none"; }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, letterSpacing: 2, color: C.red, fontWeight: 800, textTransform: "uppercase" }}>{sportLabel[f.sport]}{f.team ? ` · ${f.team}` : ""}</div>
          <a href={profileHref(f)} style={{ color: C.text, textDecoration: "none", fontSize: 20, fontWeight: 900, textTransform: "uppercase", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</a>
        </div>
        <button type="button" onClick={onRemove} aria-label="Entfernen" style={{ background: "none", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 999, width: 36, height: 36, fontSize: 16, cursor: "pointer" }}>✕</button>
      </div>
      {children}
    </section>
  );
}

function Bars({ values, line, dir }: { values: number[]; line?: number; dir?: "OVER" | "UNDER" }) {
  const max = Math.max(1, line ?? 0, ...values) * 1.1;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 70, position: "relative" }}>
      {line !== undefined && <div style={{ position: "absolute", left: 0, right: 0, bottom: (line / max) * 70, borderTop: `2px dashed ${C.gold}` }} />}
      {[...values].reverse().map((v, i) => {
        const hit = line === undefined ? true : dir === "UNDER" ? v < line : v > line;
        return (
          <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
            <span style={{ fontSize: 10, color: C.muted }}>{fmt(v)}</span>
            <div style={{ width: "100%", height: Math.max(3, (v / max) * 56), borderRadius: 4, background: line === undefined ? C.gold : hit ? C.win : C.loss }} />
          </div>
        );
      })}
    </div>
  );
}

function LineCard({ f, onRemove }: { f: Favorite; onRemove: () => void }) {
  const { info, failed } = useInfo(f);
  const isTeam = f.target === "team";
  const def = isTeam ? TEAM_STATS[f.stat ?? ""] : PLAYER_STATS[f.sport]?.[f.stat ?? ""];
  const values = useMemo(() => {
    if (!info || !def) return [];
    if (isTeam) return info.results.flatMap((g) => (g.scoreFor === null || g.scoreAgainst === null ? [] : [f.stat === "for" ? g.scoreFor : f.stat === "against" ? g.scoreAgainst : g.scoreFor + g.scoreAgainst])).slice(0, 10);
    return info.games.flatMap((g) => { const v = statValue(g.stats, def); return v === null ? [] : [v]; }).slice(0, 10);
  }, [info, def, isTeam, f.stat]);
  const line = f.line ?? 0;
  const hit = (v: number) => (f.dir === "UNDER" ? v < line : v > line);
  const hits = values.filter(hit).length;
  const rate = values.length ? Math.round((hits / values.length) * 100) : 0;
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const liveNow = info?.next?.state === "in";
  const liveVal = !liveNow ? null : isTeam
    ? (info?.next?.scoreFor === null || info?.next?.scoreAgainst === null ? null : f.stat === "for" ? info!.next!.scoreFor : f.stat === "against" ? info!.next!.scoreAgainst : info!.next!.scoreFor! + info!.next!.scoreAgainst!)
    : info?.liveStats && def ? statValue(info.liveStats, def) : null;
  return (
    <Shell f={f} onRemove={onRemove}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ background: C.gold, color: "#1a0507", fontWeight: 900, borderRadius: 10, padding: "6px 12px", fontSize: 16 }}>
          {lineText({ ...f, unit: f.unit ?? def?.unit })}
        </span>
        {values.length > 0 && <span style={{ fontWeight: 900, color: rate >= 70 ? C.win : rate >= 50 ? C.gold : C.loss }}>{hits}/{values.length} · {rate} %</span>}
        {values.length > 0 && <span style={{ color: C.muted, fontSize: 13 }}>Ø {fmt(avg)}</span>}
      </div>
      {liveNow && liveVal !== null && (
        <div style={{ background: C.soft, borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 900 }}>
            <span style={{ color: C.red }}>● LIVE</span>
            <span style={{ color: hit(liveVal) ? C.win : C.text }}>{f.stat === "dd" || f.stat === "td" ? (liveVal >= 1 ? "✓ geschafft" : "noch nicht") : `${fmt(liveVal)} / ${fmt(line)} ${hit(liveVal) && f.dir !== "UNDER" ? "✓ geschafft" : ""}`}</span>
          </div>
          <div style={{ height: 10, borderRadius: 5, background: "#2d1b16", overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, (liveVal / Math.max(line, 0.5)) * 100)}%`, height: "100%", background: hit(liveVal) ? C.win : C.gold }} />
          </div>
        </div>
      )}
      {values.length > 0 && <Bars values={values} line={line} dir={f.dir} />}
      {info ? <NextLine next={info.next} /> : <span style={{ color: C.muted, fontSize: 13 }}>{failed ? "Daten gerade nicht erreichbar" : "Lädt …"}</span>}
      {info && <SlipButton f={f} next={info.next} rate={rate} />}
    </Shell>
  );
}

function PlayerCard({ f, onRemove }: { f: Favorite; onRemove: () => void }) {
  const { info, failed } = useInfo(f);
  const defs = Object.entries(PLAYER_STATS[f.sport] ?? {}).slice(0, 3);
  const last = info?.games.slice(0, 5) ?? [];
  const avg = (d: (typeof defs)[number][1]) => { const xs = last.flatMap((g) => { const v = statValue(g.stats, d); return v === null ? [] : [v]; }); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  return (
    <Shell f={f} onRemove={onRemove}>
      {info?.next?.state === "in" && info.liveStats && (
        <div style={{ background: C.soft, borderRadius: 12, padding: 10, fontWeight: 800 }}>
          <span style={{ color: C.red }}>● LIVE </span>
          {defs.map(([k, d]) => { const v = statValue(info.liveStats!, d); return v === null ? null : <span key={k} style={{ marginRight: 12 }}>{fmt(v)} {d.label}</span>; })}
        </div>
      )}
      {last.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${defs.length}, minmax(0, 1fr))`, gap: 6 }}>
          {defs.map(([k, d]) => { const v = avg(d); return (
            <div key={k} style={{ background: C.soft, borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ fontSize: 11, color: C.muted }}>{d.label} · letzte {last.length}</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: C.gold }}>{v === null ? "–" : fmt(v)}</div>
            </div>
          ); })}
        </div>
      )}
      {info ? <NextLine next={info.next} /> : <span style={{ color: C.muted, fontSize: 13 }}>{failed ? "Daten gerade nicht erreichbar" : "Lädt …"}</span>}
    </Shell>
  );
}

function TeamCard({ f, onRemove }: { f: Favorite; onRemove: () => void }) {
  const { info, failed } = useInfo(f);
  const res = info?.results.slice(0, 5) ?? [];
  return (
    <Shell f={f} onRemove={onRemove}>
      {res.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {res.map((g) => {
            const r = g.scoreFor === null || g.scoreAgainst === null ? "–" : g.scoreFor > g.scoreAgainst ? "S" : g.scoreFor < g.scoreAgainst ? "N" : "U";
            const col = r === "S" ? C.win : r === "N" ? C.loss : C.gold;
            return (
              <div key={g.eventId} style={{ background: C.soft, border: `1px solid ${col}`, borderRadius: 10, padding: "6px 8px", textAlign: "center", minWidth: 58 }}>
                <div style={{ color: col, fontWeight: 900 }}>{r}</div>
                <div style={{ fontSize: 11, color: C.muted }}>{g.home ? "vs" : "@"} {g.opponentAbbr}</div>
                <div style={{ fontSize: 12, fontWeight: 800 }}>{g.scoreFor}:{g.scoreAgainst}</div>
              </div>
            );
          })}
        </div>
      )}
      {info ? <NextLine next={info.next} /> : <span style={{ color: C.muted, fontSize: 13 }}>{failed ? "Daten gerade nicht erreichbar" : "Lädt …"}</span>}
    </Shell>
  );
}

function GameCard({ f, onRemove }: { f: Favorite; onRemove: () => void }) {
  return (
    <Shell f={f} onRemove={onRemove}>
      <span style={{ fontSize: 13, color: C.muted }}>
        {f.date ? when(f.date) : ""} · 🔔 Benachrichtigung bei Anfang und Ende
      </span>
    </Shell>
  );
}

export default function FavoritesDashboard() {
  const { list, remove } = useFavorites();
  const [view, setView] = useState<View>("all");
  useBackNavigation("fav-view", view, setView, "all");
  const order = { game: 0, line: 1, player: 2, team: 3 } as const;
  const shown = list.filter((f) => view === "all" || (view === "lines" ? f.kind === "line" : view === "players" ? f.kind === "player" : view === "games" ? f.kind === "game" : f.kind === "team"))
    .sort((a, b) => (a.kind === b.kind ? (a.kind === "game" ? (a.date ?? "").localeCompare(b.date ?? "") : b.addedAt - a.addedAt) : order[a.kind] - order[b.kind]));
  return (
    <SportShell sport="favoriten" sportName="Favoriten" nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={`${list.length} gemerkt`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {view === "all" && (
          <section style={{ padding: "6px 2px" }}>
            <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>DEINE FAVORITEN</div>
            <h1 style={{ margin: "4px 0", fontSize: 44, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Favoriten</h1>
            <p style={{ margin: 0, color: C.muted }}>Spieler, Teams und Lines aus allen Sportarten an einem Ort – mit Live-Stand während der Spiele.</p>
          </section>
        )}
        {shown.length === 0 ? (
          <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 18, color: C.muted, lineHeight: 1.5 }}>
            <b style={{ color: C.text, display: "block", marginBottom: 6 }}>Noch nichts gemerkt.</b>
            So kommt was rein: Öffne ein <b style={{ color: C.text }}>Spieler- oder Teamprofil</b> und tippe auf <b style={{ color: C.gold }}>☆ Favorisieren</b>.
            Für Benachrichtigungen zu einem Spiel tippe in den Begegnungen auf den <b style={{ color: C.gold }}>☆ vor dem Spiel</b>. Für eine Line stell im Leistungsverlauf die Linie ein (z. B. Curry Über 21,5 Punkte) und tippe auf <b style={{ color: C.gold }}>☆ Line merken</b>.
          </section>
        ) : shown.map((f) => f.kind === "game" ? <GameCard key={f.key} f={f} onRemove={() => remove(f.key)} />
          : f.kind === "line" ? <LineCard key={f.key} f={f} onRemove={() => remove(f.key)} />
          : f.kind === "player" ? <PlayerCard key={f.key} f={f} onRemove={() => remove(f.key)} />
          : <TeamCard key={f.key} f={f} onRemove={() => remove(f.key)} />)}
      </div>
    </SportShell>
  );
}
