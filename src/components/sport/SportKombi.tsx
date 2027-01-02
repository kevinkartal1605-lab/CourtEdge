"use client";

import SportSlipScreenshot from "./SportSlipScreenshot";
import { useMemo, useState } from "react";
import CombinedPicks, { type Pick } from "@/components/courtvision/CombinedPicks";
import { useSportSlip, type SlipLeg } from "./useSportSlip";
import { fixedTeamLogo } from "@/lib/sport/teamLogos";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";
import { buildBbTipModel, rowFromPick, type TipModel } from "@/components/courtvision/tipModel";
import { buildSportTipModel, canAnalyseSportLeg } from "./sportTip";
import type { Row } from "@/lib/analyse/nba";
import type { DashboardData } from "@/lib/nba/types";
import type { Data as BbData } from "@/app/bb-eu/BbEuDashboard";

/** Daten für die Tipp-Analyse nur einmal laden (erst beim ersten Antippen) */
let nbaCache: Promise<DashboardData | null> | null = null;
const bbCache = new Map<string, Promise<BbData | null>>();
const getJson = <T,>(u: string) => fetch(u).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
type TipOpen = { model: TipModel } | { row: Row; nba: DashboardData };
async function tipModelFor(leg: SlipLeg): Promise<TipOpen | null> {
  if (leg.nbaPick) {
    const data = await (nbaCache ??= getJson<DashboardData>("/api/dashboard"));
    const row = data ? rowFromPick({ ...leg.nbaPick, odds: leg.odds ?? leg.nbaPick.odds }, data) : null;
    return row && data ? { row, nba: data } : null;
  }
  if (canAnalyseSportLeg(leg)) {
    const model = await buildSportTipModel(leg);
    return model ? { model } : null;
  }
  if (leg.sport === "BB EU" && leg.playerId && leg.line !== undefined) {
    const url = /^NCAA_/.test(String(leg.eventId)) ? "/api/bbeu?with=ncaa" : "/api/bbeu";
    if (!bbCache.has(url)) bbCache.set(url, getJson<BbData>(url));
    const data = await bbCache.get(url)!;
    for (const comp of Object.values(data?.comps ?? {})) {
      const game = comp.upcoming.find((g) => g.id === leg.eventId);
      if (game && comp.players[leg.playerId]) {
        return { model: buildBbTipModel({ comp, game, pid: leg.playerId, line: leg.line, dir: leg.dir ?? "OVER", plus: /\+$/.test(leg.pick ?? ""),
          odds: leg.odds ?? 0, chance: (leg.rate ?? 50) / 100, mean: leg.projection ?? NaN }) };
      }
    }
  }
  return null;
}

/**
 * Kombis für Fußball, Eishockey und NFL – derselbe Kombi-Builder wie bei der NBA
 * (Liste mit Quote, Analysieren mit Kacheln/Liste, Teilen als Bild/Text, TikTok).
 * Die Tipps kommen aus dem Sport-Schein („+“ in Begegnungen, Teams und Spielern).
 */

export type TeamLogo = { name: string; abbr?: string; logo?: string; sport?: string };

/* Logos aller Sportarten merken: Scheine gelten für alle Sportarten,
   jeder Bereich kennt aber nur seine eigenen Teams. */
const LOGO_KEY = "courtedge-team-logos-v1";
export function rememberTeamLogos(teams: TeamLogo[]): TeamLogo[] {
  if (typeof window === "undefined") return teams;
  let stored: TeamLogo[] = [];
  try { stored = JSON.parse(window.localStorage.getItem(LOGO_KEY) ?? "[]"); } catch { stored = []; }
  const map = new Map<string, TeamLogo>(stored.filter((t) => t?.name).map((t) => [t.name, t]));
  let changed = false;
  for (const t of teams) {
    const old = map.get(t.name);
    if (!old || old.logo !== t.logo || old.abbr !== t.abbr) { map.set(t.name, t); changed = true; }
  }
  const all = [...map.values()];
  if (changed) { try { window.localStorage.setItem(LOGO_KEY, JSON.stringify(all.slice(-3000))); } catch { /* optional */ } }
  return all;
}

const HEADSHOT: Record<string, string> = { Eishockey: "nhl", NFL: "nfl", "Fußball": "soccer", NBA: "nba" };

/** Bild für einen Tipp: Spielerfoto oder Team-Logo (Team aus Markt/Auswahl, sonst Heimteam) */
function imagesFor(leg: SlipLeg, teams: TeamLogo[]) {
  const pid = leg.playerId ?? leg.id.match(/:(?:scorer|td|player):(\d+)/)?.[1];
  const playerImage = leg.image ?? (pid && HEADSHOT[leg.sport] ? `https://a.espncdn.com/i/headshots/${HEADSHOT[leg.sport]}/players/full/${pid}.png` : undefined);
  const soccer = leg.sport === "Fußball";
  const [a, b] = soccer ? leg.matchLabel.split(" – ") : leg.matchLabel.split(" @ ");
  const home = soccer ? a : b, away = soccer ? b : a;
  const find = (name?: string): TeamLogo | undefined => {
    if (!name) return undefined;
    const n = name.trim().toLowerCase();
    const hit = teams.find((t) => t.name.toLowerCase() === n && t.sport === leg.sport) ?? teams.find((t) => t.name.toLowerCase() === n);
    if (hit?.logo) return hit;
    const fixed = fixedTeamLogo(leg.sport, name);
    return fixed ? { name: name.trim(), ...fixed } : hit;
  };
  const H = find(home), A = find(away);
  const text = `${leg.market ?? ""} ${leg.pick ?? ""} ${leg.label}`;
  const abbrHit = (t?: TeamLogo) => !!t?.abbr && new RegExp(`(^|[^A-Za-z])${t.abbr}([^A-Za-z]|$)`).test(leg.pick ?? leg.label.split(": ").pop() ?? "");
  const team = (H && text.startsWith(H.name)) || (H && (leg.market ?? leg.label).startsWith(H.name)) ? H
    : A && (leg.market ?? leg.label).startsWith(A.name) ? A
    : abbrHit(A) || /^2( ·|$)/.test(leg.pick ?? "") ? A
    : abbrHit(H) || /^1( ·|$)/.test(leg.pick ?? "") ? H
    : H ?? A;
  return { playerImage: pid || leg.image ? playerImage : undefined, teamLogo: team?.logo };
}

export function legToPick(leg: SlipLeg, teams: TeamLogo[] = []): Pick {
  // NBA-Tipp aus den Top-Tipps: unverändert wie in der NBA-Kombi zeigen
  // id muss die des Schein-Eintrags sein, sonst greifen Löschen und Quote nicht
  if (leg.nbaPick) return { ...leg.nbaPick, id: leg.id, odds: leg.odds ?? leg.nbaPick.odds };
  const values = leg.values ?? [];
  const n = values.length;
  const type: Pick["type"] = leg.playerId || /:(?:scorer|td):\d+/.test(leg.id) || /^(Torschütze|Touchdown|2\+ Tore)$/.test(leg.market ?? "") ? "Spieler" : "Team";
  // Ältere Tipps ohne getrennten Markt: „Markt: Auswahl“ aufteilen
  const cut = leg.label.lastIndexOf(": ");
  const market = leg.market ?? (cut > 0 ? leg.label.slice(0, cut) : leg.label);
  const choice = leg.pick ?? (cut > 0 ? leg.label.slice(cut + 2) : leg.label);
  // Spieler-Tipps: Titel = Spielername (aus „Name 13+ Punkte“ / „Name Touchdown“), Markt darunter
  let player: string | undefined;
  if (type === "Spieler" && leg.market && leg.label !== leg.market) {
    let rest = leg.label.trim();
    if (rest.endsWith(` ${leg.market}`)) rest = rest.slice(0, -leg.market.length - 1).trim();
    if (leg.pick && rest.endsWith(` ${leg.pick}`)) rest = rest.slice(0, -leg.pick.length - 1).trim();
    // Torschütze/Touchdown: Label ist „Name trifft“ / „Name Touchdown“
    rest = rest.replace(/\s+(trifft|Touchdown|trifft 2\+)$/i, "").trim();
    if (rest && (rest !== leg.label || /^(Torschütze|Touchdown|2\+ Tore)$/.test(leg.market))) player = rest;
  }
  const ou = choice.match(/^(Über|Unter)\s+([\d.,]+)/);
  const hc = choice.match(/([+\-−]\s*[\d.,]+)$/);
  const parsedLine = ou ? Number(ou[2].replace(",", ".")) : hc ? Number(hc[1].replace(/\s/g, "").replace("−", "-").replace(",", ".")) : undefined;
  return {
    id: leg.id,
    gameId: leg.eventId,
    gameLabel: leg.matchLabel,
    type,
    name: player ?? market,
    statLabel: player ? market : undefined,
    label: choice,
    value: leg.projection ?? Number.NaN,
    line: leg.line ?? parsedLine ?? 0.5,
    direction: leg.dir ?? (ou?.[1] === "Unter" ? "UNDER" : "OVER"),
    quality: n >= 12 ? "high" : n >= 7 ? "medium" : n >= 5 ? "low" : "unknown",
    hitRate: leg.rate !== undefined ? leg.rate / 100 : undefined,
    sampleSize: n || undefined,
    recentValues: values,
    odds: leg.odds,
    playerId: leg.playerId,
    ...imagesFor(leg, teams),
    sport: leg.sport === "NBA" ? undefined : leg.sport,
    unitLabel: leg.unit,
    binary: leg.binary ?? (!leg.values && leg.line === undefined && parsedLine === undefined),
  };
}

export default function SportKombi({ onSaved, onOpenPlayer, teams = [], introText }: { onSaved: () => void; onOpenPlayer?: (id: string) => void; teams?: TeamLogo[]; introText?: string }) {
  const slip = useSportSlip();
  const allTeams = useMemo(() => rememberTeamLogos(teams), [teams]);
  const picks = useMemo(() => slip.legs.map((leg) => legToPick(leg, allTeams)), [slip.legs, allTeams]);
  const odds = useMemo(() => Object.fromEntries(slip.legs.filter((l) => l.odds).map((l) => [l.id, l.odds as number])), [slip.legs]);

  const [shotStake, setShotStake] = useState<{ value: number; key: number } | null>(null);
  const [tip, setTip] = useState<TipOpen | null>(null);
  const [tipMsg, setTipMsg] = useState("");
  const openTip = async (pick: Pick) => {
    const leg = slip.legs.find((l) => l.id === pick.id);
    if (!leg) return;
    setTipMsg("Analyse lädt …");
    const m = await tipModelFor(leg);
    setTipMsg(m ? "" : "Für diesen Tipp gibt es (noch) keine Analyse – das Spiel ist nicht mehr in den Daten oder der Tipp hat keine Auswertungsregel.");
    setTip(m);
  };

  return (
    <>
    <SportSlipScreenshot
      add={(leg) => { if (slip.has(leg.id)) { if (leg.odds) slip.setOdds(leg.id, leg.odds); } else slip.add(leg); }}
      onStake={(value) => setShotStake({ value, key: Date.now() })}
    />
    {tip && <TipAnalysis {...tip} onClose={() => setTip(null)} />}
    {tipMsg && <div style={{ color: "#a39c92", fontSize: 13 }}>{tipMsg}</div>}
    <CombinedPicks
      onAnalyse={openTip}
      canAnalyse={(pick) => { const l = slip.legs.find((x) => x.id === pick.id); return !!l && (!!l.nbaPick || canAnalyseSportLeg(l) || (l.sport === "BB EU" && !!l.playerId && l.line !== undefined)); }}
      externalStake={shotStake}
      games={[]}
      forecasts={[]}
      sportPicks={picks}
      manualOdds={odds}
      onManualOddsChange={(id, value) => slip.setOdds(id, value)}
      onRemovePick={(id) => slip.remove(id)}
      onClearPicks={() => slip.clear()}
      onSaveSlip={(_picks, stake) => { slip.save(stake); onSaved(); }}
      onOpenPlayer={onOpenPlayer ? (p) => { if (p.id) onOpenPlayer(p.id); } : undefined}
      introText={introText ?? "Alle Märkte, Team-, Spieler- und Torschützen-Auswahlen – hinzufügen mit „+“ in den Begegnungen, bei Teams oder Spielern."}
    />
    </>
  );
}

export type KombiCandidate = { leg: SlipLeg; p: number; games: number;
  /** Treffer in den letzten Spielen; model = Chance kommt aus dem Tor-Modell */
  hits?: number; model?: boolean };
