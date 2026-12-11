"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Bebas_Neue, Oswald } from "next/font/google";
import type { NbaGame } from "../../lib/nba/types";
import { germanDetail, type LiveGame } from "./LiveCenter";

/**
 * Dashboard im Superhelden-Kino-Stil: dunkelrot/schwarz, Metall-Gold, Blitz,
 * Licht-Reflex und Glut beim Spiel des Abends, die Top-Spieler des Abends als
 * Helden-Karten und die Bereiche als „Einsatzzentrale“.
 * Alle Inhalte kommen aus den echten Daten der App.
 */

const display = Bebas_Neue({ weight: "400", subsets: ["latin"], display: "swap" });
const body = Oswald({ subsets: ["latin"], display: "swap" });

export type OverviewTarget = "live" | "matchups" | "combined" | "slips" | "statistics" | "players";
export type RecentItem = { kind: "player" | "team"; id: string; name: string };
export type SpotlightPlayer = { id: string; name: string; team: string };

type SlipLike = { createdAt: string; stake: number; status: string; picks: Array<{ odds?: number; result?: string }> };

const C = {
  text: "#f3ece0",
  muted: "#bba98e",
  gold: "#f2c14e",
  red: "#e23d3d",
  card: "linear-gradient(135deg, #3a0b10, #1a0507)",
};

/* Teamfarben (Primärfarbe) für die Helden-Karten, ESPN-Kürzel */
const TEAM_COLORS: Record<string, string> = {
  ATL: "#C8102E", BOS: "#007A33", BKN: "#444444", CHA: "#1D1160", CHI: "#CE1141",
  CLE: "#860038", DAL: "#00538C", DEN: "#0E2240", DET: "#1D42BA", GS: "#1D428A",
  HOU: "#CE1141", IND: "#002D62", LAC: "#C8102E", LAL: "#552583", MEM: "#5D76A9",
  MIA: "#98002E", MIL: "#00471B", MIN: "#236192", NO: "#0C2340", NY: "#F58426",
  OKC: "#007AC1", ORL: "#0077C0", PHI: "#006BB6", PHX: "#1D1160", POR: "#E03A3E",
  SAC: "#5A2D81", SA: "#4b5563", TOR: "#CE1141", UTAH: "#002B5C", WSH: "#002B5C",
};
const ALIASES: Record<string, string> = { GSW: "GS", NOP: "NO", NYK: "NY", SAS: "SA", UTA: "UTAH", WAS: "WSH" };
const teamKey = (abbr?: string) => {
  const upper = String(abbr ?? "").toUpperCase();
  return ALIASES[upper] ?? upper;
};
const nbaLogo = (abbr?: string) => (abbr ? `https://a.espncdn.com/i/teamlogos/nba/500/${teamKey(abbr).toLowerCase()}.png` : "");
const nbaHeadshot = (id: string) => `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`;

/** Für andere Sportarten: eigener Titel, Logos und Spielerfotos */
export type OverviewConfig = {
  title?: string;
  tagline?: string;
  heroesTitle?: string;
  logoOf?: (abbr?: string) => string;
  headshotOf?: (id: string) => string;
  /** Text vor der Uhrzeit des nächsten Spiels (Standard: „Heute Nacht“) */
  nextLabel?: (date?: string) => string;
};
const ConfigContext = createContext<OverviewConfig>({});
const useLogo = () => useContext(ConfigContext).logoOf ?? nbaLogo;
const useHeadshot = () => useContext(ConfigContext).headshotOf ?? nbaHeadshot;

const money = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`;
const time = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
};
const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;

/** Gewinn/Verlust der abgerechneten Scheine im laufenden Monat (Scheine ohne Quote zählen nicht). */
function monthProfit(slips: SlipLike[]) {
  const now = new Date();
  let profit = 0;
  for (const slip of slips) {
    const status = slip.status.toLowerCase();
    if (status !== "gewonnen" && status !== "verloren") continue;
    const created = new Date(slip.createdAt);
    if (created.getFullYear() !== now.getFullYear() || created.getMonth() !== now.getMonth()) continue;
    if (status === "verloren") { profit -= slip.stake; continue; }
    const active = slip.picks.filter((p) => p.result !== "push" && p.result !== "void");
    if (!active.every((p) => validOdds(p.odds))) continue;
    const odds = active.reduce((x, p) => x * (p.odds as number), 1);
    profit += slip.stake * odds - slip.stake;
  }
  return profit;
}

/** Animationen und Effekte, die mit Inline-Styles nicht gehen. */
const CSS = `
@keyframes cvh-shine{0%{background-position:-200% 0}60%,100%{background-position:200% 0}}
@keyframes cvh-flare{0%,100%{opacity:.35;transform:translateX(-20px) scale(.9)}50%{opacity:.9;transform:translateX(20px) scale(1.1)}}
@keyframes cvh-bolt{0%,88%,100%{opacity:0}90%,94%{opacity:1}92%{opacity:.3}}
@keyframes cvh-rise{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
@keyframes cvh-ember{0%{transform:translateY(0);opacity:0}15%{opacity:1}100%{transform:translateY(-240px);opacity:0}}
@keyframes cvh-pulse{0%{box-shadow:0 0 0 0 rgba(226,61,61,.6)}70%{box-shadow:0 0 0 8px rgba(226,61,61,0)}100%{box-shadow:0 0 0 0 rgba(226,61,61,0)}}
.cvh-metal{background:linear-gradient(100deg,#8a6a1f 0%,#f2c14e 25%,#fff2c2 40%,#f2c14e 55%,#8a6a1f 80%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:cvh-shine 4s linear infinite}
.cvh-flare{position:absolute;width:220px;height:30px;border-radius:50%;background:radial-gradient(closest-side,rgba(255,240,200,.95),rgba(255,120,60,.35),transparent);filter:blur(2px);animation:cvh-flare 5s ease-in-out infinite;pointer-events:none}
.cvh-bolt{position:absolute;pointer-events:none;animation:cvh-bolt 3.8s linear infinite}
.cvh-rise{animation:cvh-rise 3s ease-in-out infinite}
.cvh-ember{position:absolute;bottom:0;width:4px;height:4px;border-radius:50%;background:#ff8a3d;box-shadow:0 0 6px #ff8a3d;animation:cvh-ember 4s linear infinite;pointer-events:none}
.cvh-dot{width:8px;height:8px;border-radius:50%;background:#e23d3d;animation:cvh-pulse 1.6s infinite;flex-shrink:0}
.cvh-press{transition:transform .15s ease, filter .15s ease}
.cvh-press:hover{transform:translateY(-3px);filter:brightness(1.12)}
.cvh-press:active{transform:scale(.98)}
.cvh-press:focus-visible{outline:2px solid #f2c14e;outline-offset:3px}
.cvh-chips{scrollbar-width:none}.cvh-chips::-webkit-scrollbar{display:none}
@media (prefers-reduced-motion: reduce){.cvh-metal,.cvh-flare,.cvh-bolt,.cvh-rise,.cvh-ember,.cvh-dot{animation:none}.cvh-press{transition:none}}
`;

const BOLT = "M34 0 L12 58 L30 58 L18 120 L50 46 L32 46 L44 0 Z";

function Logo({ abbr, size }: { abbr?: string; size: number }) {
  const logo = useLogo();
  const src = logo(abbr);
  if (!src) return <span style={{ width: size, height: size }} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} loading="lazy"
      style={{ width: size, height: size, objectFit: "contain" }}
      onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />
  );
}

function Face({ id, size, border = C.gold, overlap = 0 }: { id: string; size: number; border?: string; overlap?: number }) {
  const headshot = useHeadshot();
  return (
    <span style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", border: `2px solid ${border}`, background: "#1a0507", marginLeft: overlap, flexShrink: 0, display: "inline-block" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={headshot(id)} alt="" width={size} height={size} loading="lazy"
        style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top center" }}
        onError={(event) => { event.currentTarget.style.display = "none"; }} />
    </span>
  );
}

export default function Overview(props: Parameters<typeof OverviewInner>[0] & { config?: OverviewConfig }) {
  const { config, ...rest } = props;
  return (
    <ConfigContext.Provider value={config ?? {}}>
      <OverviewInner {...rest} />
    </ConfigContext.Provider>
  );
}

function OverviewInner({
  games, live, slips, kombiCount, teamCount, recent, spotlight = [], onNavigate, onOpenRecent, footer,
}: {
  games: NbaGame[];
  live: Record<string, LiveGame>;
  slips: SlipLike[];
  kombiCount: number;
  teamCount: number;
  recent: RecentItem[];
  /** Top-Spieler der nächsten Spiele – die „Helden des Abends“ */
  spotlight?: SpotlightPlayer[];
  onNavigate: (target: OverviewTarget) => void;
  onOpenRecent: (item: RecentItem) => void;
  footer?: ReactNode;
}) {
  const config = useContext(ConfigContext);
  const headshot = useHeadshot();
  const now = Date.now();
  const running = Object.values(live).filter((game) => game.state === "in");
  // „Heute" = der aktuelle NBA-Spieltag: laufende Spiele und alles, was in den nächsten 24 Std. beginnt.
  const slate = games
    .filter((game) => {
      const start = game.date ? new Date(game.date).getTime() : NaN;
      return live[game.id]?.state === "in" || (Number.isFinite(start) && start > now - 4 * 3600_000 && start < now + 24 * 3600_000);
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const nextGame = slate.find((game) => game.date && new Date(game.date).getTime() > now && live[game.id]?.state !== "post");
  const openSlips = slips.filter((slip) => slip.status.toLowerCase() === "offen");
  const profit = monthProfit(slips);
  const monthShort = new Date().toLocaleDateString("de-DE", { month: "short", timeZone: "Europe/Berlin" }).replace(".", "").toUpperCase();
  const dateLine = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" }).toUpperCase();

  const firstLive = running[0];
  const liveAway = firstLive?.teams.find((t) => t.homeAway === "away");
  const liveHome = firstLive?.teams.find((t) => t.homeAway === "home");
  const awayAbbr = firstLive ? liveAway?.abbreviation : nextGame?.awayTeam.abbreviation;
  const homeAbbr = firstLive ? liveHome?.abbreviation : nextGame?.homeTeam.abbreviation;
  const heroLabel = firstLive
    ? `${running.length > 1 ? `${running.length} Spiele live` : "Live"} · ${germanDetail(firstLive.detail)}`
    : nextGame ? `${config.nextLabel ? config.nextLabel(nextGame.date) : "Heute Nacht"} · ${time(nextGame.date)}` : "Spieltag beendet";

  const heroes = spotlight.slice(0, 3);
  const centerFaces = (spotlight.length > 3 ? spotlight.slice(3, 6) : spotlight.slice(0, 3));

  const tiles: { id: OverviewTarget; title: string; info: string; edge: string; logos: string[]; value?: string }[] = [
    {
      id: "live", title: "Live", edge: C.red,
      info: running.length ? `${running.length} ${running.length === 1 ? "Spiel läuft" : "Spiele laufen"}` : nextGame ? `Nächstes ${time(nextGame.date)}` : "Kein Spiel",
      logos: [awayAbbr, homeAbbr].filter((abbr): abbr is string => Boolean(abbr)),
    },
    {
      id: "matchups", title: "Begegnungen", edge: C.gold, info: `${slate.length} Spiele heute`,
      logos: slate.slice(1, 2).flatMap((game) => [game.awayTeam.abbreviation, game.homeTeam.abbreviation]),
    },
    { id: "slips", title: "Scheine", edge: C.gold, info: `${openSlips.length} offen`, logos: [], value: money(profit) },
    {
      id: "statistics", title: "Teams", edge: C.red, info: `${teamCount} Teams · Form`,
      logos: slate.slice(2, 3).flatMap((game) => [game.awayTeam.abbreviation, game.homeTeam.abbreviation]),
    },
  ];

  const h2 = { margin: 0, fontFamily: display.style.fontFamily, fontSize: 28, fontWeight: 400, letterSpacing: 2, color: C.text } as const;

  return (
    <div className={body.className} style={{ position: "relative", color: C.text, maxWidth: 760, margin: "0 auto", width: "100%", padding: "8px 0 24px" }}>
      <style>{CSS}</style>
      {/* Kinoplakat-Hintergrund nur hinter dem Dashboard */}
      <div aria-hidden="true" style={{ position: "absolute", inset: "-24px -40px 0", zIndex: 0, borderRadius: 28, pointerEvents: "none", background: "radial-gradient(120% 40% at 50% 0%, rgba(122,16,24,.85) 0%, rgba(26,5,7,.75) 55%, rgba(11,4,5,0) 100%)" }} />

      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 18 }}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, letterSpacing: 4, color: C.red, fontWeight: 600 }}>{dateLine}</div>
            <h1 className="cvh-metal" style={{ margin: "2px 0 0", fontFamily: display.style.fontFamily, fontSize: 52, lineHeight: .95, fontWeight: 400, letterSpacing: 2 }}>{config.title ?? "COURTVISION"}</h1>
            <div style={{ fontSize: 11, letterSpacing: 6, color: C.muted }}>{config.tagline ?? "DIE NACHT DER HELDEN"}</div>
          </div>
          <button type="button" className="cvh-press" aria-label="Spieler oder Team suchen" onClick={() => onNavigate("players")}
            style={{ width: 50, height: 50, borderRadius: "50%", border: `2px solid ${C.gold}`, background: "radial-gradient(circle at 35% 30%, #c4232b, #5a0c12)", boxShadow: "0 0 16px rgba(226,61,61,.5)", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.gold} strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
          </button>
        </header>

        {/* Spiel des Abends */}
        <section style={{ position: "relative", overflow: "hidden", clipPath: "polygon(0 0, 100% 0, 100% 92%, 94% 100%, 0 100%)", background: "linear-gradient(160deg, #2a0a0e 0%, #120507 100%)", borderTop: `3px solid ${C.gold}` }}>
          <span className="cvh-flare" aria-hidden="true" style={{ top: 70, left: "calc(50% - 110px)" }} />
          <svg className="cvh-bolt" aria-hidden="true" width="60" height="120" viewBox="0 0 60 120" style={{ left: "calc(50% - 30px)", top: 34 }}><path d={BOLT} fill="#fff2c2" opacity=".9" /></svg>
          {[10, 32, 68, 86].map((left, index) => (
            <span key={left} className="cvh-ember" aria-hidden="true" style={{ left: `${left}%`, animationDelay: `${-index * 1.1}s` }} />
          ))}
          <button type="button" className="cvh-press" onClick={() => onNavigate(firstLive ? "live" : "matchups")}
            style={{ all: "unset", boxSizing: "border-box", width: "100%", position: "relative", display: "block", cursor: "pointer" }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "12px 14px 0" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: display.style.fontFamily, fontSize: 18, letterSpacing: 3, color: firstLive ? C.red : C.gold, textTransform: "uppercase" }}>
                {firstLive && <span className="cvh-dot" />}{heroLabel}
              </span>
              <span style={{ fontSize: 11, letterSpacing: 2, color: C.muted }}>{firstLive ? "SPIELSTAND" : "NÄCHSTES SPIEL"}</span>
            </span>
            {awayAbbr && homeAbbr ? (
              <span style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "14px 14px 16px" }}>
                <span className="cvh-rise" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                  <span style={{ filter: "drop-shadow(0 0 14px rgba(242,193,78,.55))" }}><Logo abbr={awayAbbr} size={92} /></span>
                  <span style={{ fontFamily: display.style.fontFamily, fontSize: 26, letterSpacing: 2 }}>{awayAbbr}</span>
                </span>
                {firstLive ? (
                  <span style={{ fontFamily: display.style.fontFamily, fontSize: 44, color: C.text, textShadow: "0 0 18px rgba(226,61,61,.8)", fontVariantNumeric: "tabular-nums" }}>
                    {liveAway?.score ?? 0}<span style={{ color: C.red, margin: "0 8px" }}>:</span>{liveHome?.score ?? 0}
                  </span>
                ) : (
                  <span style={{ fontFamily: display.style.fontFamily, fontSize: 40, color: C.red, textShadow: "0 0 18px rgba(226,61,61,.8)" }}>VS</span>
                )}
                <span className="cvh-rise" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, animationDelay: "-1.5s" }}>
                  <span style={{ filter: "drop-shadow(0 0 14px rgba(226,61,61,.6))" }}><Logo abbr={homeAbbr} size={92} /></span>
                  <span style={{ fontFamily: display.style.fontFamily, fontSize: 26, letterSpacing: 2 }}>{homeAbbr}</span>
                </span>
              </span>
            ) : (
              <span style={{ display: "block", padding: "26px 14px", fontFamily: display.style.fontFamily, fontSize: 26, letterSpacing: 2, textAlign: "center" }}>Heute keine Spiele mehr</span>
            )}
          </button>
          <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", background: "rgba(0,0,0,.45)", borderTop: "1px solid rgba(242,193,78,.3)", paddingBottom: 6 }}>
            {[
              { label: "SPIELE HEUTE", value: String(slate.length), color: C.gold, target: "matchups" as const },
              { label: "OFFENE SCHEINE", value: String(openSlips.length), color: C.text, target: "slips" as const },
              { label: `BILANZ ${monthShort}.`, value: money(profit), color: profit > 0 ? "#75d99c" : profit < 0 ? "#ff8585" : C.text, target: "slips" as const },
            ].map((item, index) => (
              <button key={item.label} type="button" className="cvh-press" onClick={() => onNavigate(item.target)}
                style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", padding: "10px 12px", borderLeft: index ? "1px solid rgba(242,193,78,.25)" : "none", minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 11, letterSpacing: 1, lineHeight: 1.25, minHeight: "2.5em", color: C.muted }}>{item.label}</span>
                <span style={{ display: "block", fontFamily: display.style.fontFamily, fontSize: 30, color: item.color, whiteSpace: "nowrap" }}>{item.value}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Die Helden des Abends */}
        {heroes.length > 0 && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
              <h2 style={h2}>{config.heroesTitle ?? "DIE HELDEN DES ABENDS"}</h2>
              <button type="button" className="cvh-press" onClick={() => onNavigate("combined")}
                style={{ all: "unset", cursor: "pointer", fontSize: 13, letterSpacing: 1, color: C.gold, whiteSpace: "nowrap" }}>
                {kombiCount ? `PICKS · ${kombiCount} IN KOMBI ›` : "PICKS ›"}
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${heroes.length}, minmax(0, 1fr))`, gap: 8 }}>
              {heroes.map((hero, index) => (
                <button key={hero.id} type="button" className="cvh-press" aria-label={`Profil von ${hero.name} öffnen`}
                  onClick={() => onOpenRecent({ kind: "player", id: hero.id, name: hero.name })}
                  style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", height: 190, overflow: "hidden", color: C.text, clipPath: index % 2 ? "polygon(0 6%, 100% 0, 100% 100%, 0 100%)" : "polygon(0 0, 100% 6%, 100% 100%, 0 100%)", background: `linear-gradient(180deg, ${TEAM_COLORS[teamKey(hero.team)] ?? "#5a0c12"} 0%, #120507 100%)` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={headshot(hero.id)} alt="" loading="lazy"
                    style={{ position: "absolute", top: 8, left: 0, width: "100%", height: 150, objectFit: "cover", objectPosition: "top" }}
                    onError={(event) => { event.currentTarget.style.display = "none"; }} />
                  <span style={{ position: "relative", background: "linear-gradient(0deg, rgba(10,3,4,.98) 60%, rgba(10,3,4,0))", padding: "30px 8px 8px" }}>
                    <span style={{ display: "block", fontFamily: display.style.fontFamily, fontSize: Math.min(20, Math.floor(160 / Math.max(1, hero.name.split(" ").slice(-1)[0].length))), letterSpacing: hero.name.split(" ").slice(-1)[0].length > 8 ? 0 : 1, lineHeight: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {hero.name.split(" ").slice(-1)[0].toUpperCase()}
                    </span>
                    <span style={{ fontSize: 11, color: C.gold, letterSpacing: 1 }}>{teamKey(hero.team)}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {/* Einsatzzentrale */}
        <h2 style={h2}>EINSATZZENTRALE</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
          {tiles.map((tile) => {
            const isLive = tile.id === "live" && running.length > 0;
            return (
              <button key={tile.id} type="button" className="cvh-press" onClick={() => onNavigate(tile.id)}
                style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 6, color: C.text, background: C.card, borderLeft: `4px solid ${tile.edge}`, padding: 12, minHeight: 64, minWidth: 0 }}>
                {tile.value !== undefined ? (
                  <span style={{ fontFamily: display.style.fontFamily, fontSize: 24, lineHeight: 1, color: C.gold, whiteSpace: "nowrap" }}>{tile.value}</span>
                ) : tile.logos.length ? (
                  <span style={{ display: "flex", flexShrink: 0 }}>
                    {tile.logos.slice(0, 2).map((abbr, i) => <span key={`${abbr}-${i}`} style={{ marginLeft: i ? -6 : 0 }}><Logo abbr={abbr} size={30} /></span>)}
                  </span>
                ) : null}
                <span style={{ minWidth: 0, maxWidth: "100%" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: display.style.fontFamily, fontSize: 19, letterSpacing: .5 }}>
                    {tile.title.toUpperCase()}{isLive && <span className="cvh-dot" />}
                  </span>
                  <span style={{ display: "block", fontSize: 12, lineHeight: 1.3, color: C.muted }}>{tile.info}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="cvh-press" onClick={() => onNavigate("players")}
          style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, color: C.text, background: "linear-gradient(90deg, #5a0c12, #1a0507)", padding: "10px 14px", borderTop: "1px solid rgba(242,193,78,.4)", borderBottom: "1px solid rgba(242,193,78,.4)" }}>
          {centerFaces.length > 0 && (
            <span style={{ display: "flex" }}>
              {centerFaces.map((face, i) => <Face key={face.id} id={face.id} size={46} overlap={i ? -12 : 0} />)}
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontFamily: display.style.fontFamily, fontSize: 22, letterSpacing: 1 }}>SPIELER</span>
            <span style={{ fontSize: 12, color: C.muted }}>Profile &amp; Verlauf · letzte 15 Spiele</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={C.gold} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>

        {/* Zuletzt angesehen */}
        {recent.length > 0 && (
          <>
            <h2 style={{ ...h2, fontSize: 24 }}>ZULETZT ANGESEHEN</h2>
            <div className="cvh-chips" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
              {recent.map((item) => (
                <button key={`${item.kind}-${item.id}`} type="button" className="cvh-press" onClick={() => onOpenRecent(item)}
                  style={{ font: "inherit", fontSize: 13, letterSpacing: .5, flexShrink: 0, display: "flex", alignItems: "center", gap: 8, minHeight: 44, color: C.text, background: "rgba(26,5,7,.6)", border: "1px solid rgba(242,193,78,.5)", padding: "4px 12px 4px 4px", cursor: "pointer" }}>
                  {item.kind === "team" ? <Logo abbr={item.id} size={34} /> : <Face id={item.id} size={34} border="transparent" />}
                  {item.name}
                </button>
              ))}
            </div>
          </>
        )}

        {footer}
      </div>
    </div>
  );
}
