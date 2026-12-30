"use client";

/**
 * „Schein-Screenshot einfügen“ für die gemeinsame Kombi (BB Int., Eishockey, NFL, Fußball, Top-Tipps, Analyse).
 * Wette woanders gespielt → Screenshot rein → die Tipps landen mit Quote (und Auswertung) im Kombi-Builder.
 * Die Bewertung nutzt dieselben Bausteine wie die Betano-Listen in der Analyse.
 */
import { useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import type { SlipLeg } from "./useSportSlip";
import { toChunks } from "@/lib/analyse/image";
import type { Item } from "@/lib/analyse/nba";
import type { DashboardData } from "@/lib/nba/types";
import type { FootEvent, FootProp, Fixtures } from "@/app/analyse/BetanoFootball";
import type { Data as EuroData } from "@/app/bb-eu/BbEuDashboard";
// Die Bewertungsbausteine werden erst beim Einlesen geladen (vermeidet Kreis-Importe BB Int. ↔ Analyse)
const mods = () => Promise.all([import("@/app/analyse/BetanoFootball"), import("@/app/analyse/BetanoUs"), import("@/app/analyse/BetanoEuro"), import("@/lib/analyse/nba")]);

type ShotItem = Item & { sport?: string; match?: string; date?: string };
type Out = { leg: SlipLeg; unknownOdds: boolean };
/** Platzhalter für Bet-Builder-Tipps ohne Einzelquote (wird danach durch den Anteil der Gesamtquote ersetzt) */
const NO_ODDS = 1.909;

const get = async <T,>(url: string): Promise<T | null> => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** „Home - Away“ bzw. „Away @ Home“ → Heim/Gast */
function sides(match: string): { home: string; away: string } | null {
  if (match.includes(" @ ")) { const [a, h] = match.split(" @ "); return { home: h.trim(), away: a.trim() }; }
  const parts = match.split(/\s+(?:-|–|vs\.?|gegen)\s+|\s*\n\s*/i).filter(Boolean);
  return parts.length === 2 ? { home: parts[0].trim(), away: parts[1].trim() } : null;
}

/** Screenshot-Tipps eines Spiels → Betano-ähnliches Ereignis, damit die Analyse-Bewertung greift */
function toEvents(items: ShotItem[], sameTeam: (a: string, b: string) => boolean, league?: string): { events: FootEvent[]; noMatch: string[] } {
  const byMatch = new Map<string, ShotItem[]>();
  for (const i of items) byMatch.set(i.match ?? "", [...(byMatch.get(i.match ?? "") ?? []), i]);
  const events: FootEvent[] = [], noMatch: string[] = [];
  let n = 0;
  for (const [match, list] of byMatch) {
    const s = sides(match);
    if (!s) { noMatch.push(...list.map((i) => i.name)); continue; }
    const fixTeam = (t: string) => (sameTeam(t, s.home) ? s.home : sameTeam(t, s.away) ? s.away : t);
    const props: FootProp[] = [];
    for (const i of list) for (const l of i.lines) {
      let team = i.type === "player" ? i.team ?? "" : fixTeam(i.name);
      if (i.market === "dc") {
        const ps = i.name.split("/").map((x) => x.trim()).map((x) => (/^x$/i.test(x) ? "X" : fixTeam(x)));
        const h = ps.includes(s.home), a = ps.includes(s.away);
        team = h && a ? `${s.home} / ${s.away}` : h ? `${s.home} / X` : `${s.away} / X`;
      }
      if (i.market === "1x2" && /unentschieden|remis|^x$/i.test(i.name)) team = "Unentschieden";
      props.push({ type: i.type, player: i.type === "player" ? i.name : undefined, team, market: i.market, kind: l.kind, value: l.value, odds: l.odds > 1 ? l.odds : NO_ODDS });
    }
    const date = list.find((i) => i.date)?.date;
    const start = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : new Date().toISOString();
    events.push({ id: `shot${n++}`, league, home: s.home, away: s.away, start, props });
  }
  return { events, noMatch };
}

async function toLegs(items: ShotItem[]): Promise<{ out: Out[]; missing: string[] }> {
  const [{ footRows, sameTeam }, { usRows }, { euroRows }, { rateItems }] = await mods();
  const out: Out[] = [], missing: string[] = [];
  const of = (sport: string) => items.filter((i) => (i.sport ?? "basketball") === sport);
  const take = (rows: { leg?: Omit<SlipLeg, "rate" | "odds"> & { odds?: number }; odds: number; chance: number }[]) => {
    for (const r of rows) if (r.leg) out.push({ leg: { ...r.leg, rate: Math.round(r.chance * 100), odds: r.odds === NO_ODDS ? undefined : r.odds } as SlipLeg, unknownOdds: r.odds === NO_ODDS });
  };
  const report = (events: FootEvent[], rows: { ev: { id: string } }[], noMatch: string[]) => {
    missing.push(...noMatch);
    for (const e of events) if (!rows.some((r) => r.ev.id === e.id || r.ev.id.startsWith(`${e.id}-`))) missing.push(`${e.home} - ${e.away}`);
  };

  // Eishockey, NFL, Fußball: Spielplan + Analyse-Bewertung
  for (const [sport, key, kind] of [["hockey", "nhl", "us"], ["american_football", "nfl", "us"], ["football", "", "foot"]] as const) {
    const list = of(sport);
    if (!list.length) continue;
    const fx = await get<Fixtures>(`/api/football-fixtures${key ? `?sport=${key}` : ""}`);
    const { events, noMatch } = toEvents(list, sameTeam);
    const rows = kind === "us" ? usRows(events, fx, sport === "hockey") : footRows(events, fx);
    take(rows); report(events, rows, noMatch);
  }

  // Basketball: erst BB Int. (Euroleague, Eurocup, BBL, NBL), Rest NBA
  const bb = of("basketball");
  if (bb.length) {
    // Spiel ohne erkennbare Teams: NBA findet Spieler trotzdem über den Namen – nur melden, was am Ende fehlt
    const { events } = toEvents(bb, sameTeam);
    const data = await get<EuroData>("/api/bbeu?with=ncaa");
    const copies = events.flatMap((e) => ["el", "ec", "bbl", "nbl", "lba", "gbl", "ncaa"].map((lg) => ({ ...e, id: `${e.id}-${lg}`, league: lg, start: "" })));
    const euro = data ? euroRows(data, copies) : [];
    take(euro);
    const done = new Set(euro.map((r) => r.ev.id.split("-")[0]));
    const nbaItems = bb.filter((i) => !done.has(events.find((e) => sides(i.match ?? "") && e.home === sides(i.match ?? "")!.home && e.away === sides(i.match ?? "")!.away)?.id ?? ""));
    if (nbaItems.length) {
      const nba = await get<DashboardData>("/api/dashboard");
      if (nba) {
        const { rows, missing: miss } = rateItems(nbaItems.map((i) => ({ ...i, lines: i.lines.map((l) => ({ ...l, odds: l.odds > 1 ? l.odds : NO_ODDS })) })), nba);
        for (const r of rows) {
          out.push({
            unknownOdds: r.odds === NO_ODDS,
            leg: { id: `nba:${r.key}`, sport: "NBA", eventId: r.game.id, date: r.game.date ?? new Date().toISOString(),
              matchLabel: `${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation}`, label: r.label,
              rate: Math.round(r.chance * 100), odds: r.odds === NO_ODDS ? undefined : r.odds, playerId: r.pick.playerId, nbaPick: r.pick },
          });
        }
        missing.push(...miss);
      } else missing.push(...nbaItems.map((i) => i.name));
    }
  }
  const seen = new Set<string>();
  return { out: out.filter((o) => (seen.has(o.leg.id) ? false : (seen.add(o.leg.id), true))), missing: Array.from(new Set(missing)) };
}

export default function SportSlipScreenshot({ add, onStake }: { add: (leg: SlipLeg) => void; onStake?: (stake: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const read = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    let stake = 0, total = 0;
    const items: ShotItem[] = [], seen = new Set<string>(), problems: string[] = [];
    try {
      for (const file of [...files].slice(0, 4)) {
        let parts: string[] = [];
        try { parts = await toChunks(file); } catch { problems.push("Bild ließ sich nicht öffnen"); continue; }
        for (const image of parts) {
          const res = await fetch("/api/analyse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, mode: "slip" }) }).catch(() => null);
          const d = res ? await res.json().catch(() => ({})) : {};
          if (!res?.ok) { problems.push(d?.error ?? "Bild konnte nicht gelesen werden"); if (res?.status === 429) break; continue; }
          if (d.stake > 0) stake = d.stake;
          if (d.totalOdds > 1 && d.totalOdds < 1000) total = d.totalOdds;
          for (const i of (d.items ?? []) as ShotItem[]) {
            const k = `${i.sport}|${i.match}|${i.market}|${i.name}|${i.lines.map((l) => `${l.kind}${l.value}`).join(",")}`;
            if (!seen.has(k)) { seen.add(k); items.push(i); }
          }
        }
      }
      const { out, missing } = await toLegs(items);
      // Bet Builder: Gesamtquote auf die Tipps ohne Einzelquote verteilen (Produkt = Gesamtquote)
      const known = out.filter((o) => !o.unknownOdds && o.leg.odds).reduce((x, o) => x * (o.leg.odds as number), 1);
      const unknown = out.filter((o) => o.unknownOdds).length;
      const share = total > 1 && unknown && total / known > 1 ? Math.round(Math.pow(total / known, 1 / unknown) * 1000) / 1000 : undefined;
      for (const o of out) add({ ...o.leg, odds: o.unknownOdds ? share : o.leg.odds });
      if (stake > 0) onStake?.(stake);
      const lines: string[] = [];
      if (out.length) lines.push(`${out.length} ${out.length === 1 ? "Tipp" : "Tipps"} übernommen${total > 1 ? ` · Gesamtquote ${total.toFixed(2).replace(".", ",")}${share ? ` (je Tipp ${share.toFixed(2).replace(".", ",")})` : ""}` : ""}${stake > 0 ? ` · Einsatz ${stake.toLocaleString("de-DE")} €` : ""}`);
      if (missing.length) lines.push(`Nicht gefunden: ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? " …" : ""}`);
      if (!items.length) lines.push("Auf dem Bild wurden keine Tipps erkannt.");
      lines.push(...Array.from(new Set(problems)));
      setMsg({ ok: out.length > 0, text: lines.join("\n") });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => read(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "13px 14px", borderRadius: 14, border: "1px dashed rgba(232,179,57,.55)", background: "rgba(232,179,57,.08)", color: "#e8b339", fontWeight: 800, fontSize: 16, cursor: busy ? "wait" : "pointer" }}>
        {busy ? <Loader2 size={19} style={{ animation: "spin 1s linear infinite" }} /> : <Camera size={19} />}
        {busy ? "Lese Schein … (ca. 20 Sekunden)" : "Schein-Screenshot einfügen"}
      </button>
      {!msg && !busy && <span style={{ fontSize: 12, color: "#a59c90", textAlign: "center" }}>Woanders gespielt? Screenshot vom Wettschein rein – die Tipps landen mit Quote hier.</span>}
      {msg && <div style={{ whiteSpace: "pre-line", fontSize: 13, color: msg.ok ? "#4fca83" : "#e8b339", padding: "8px 10px", border: "1px solid #322a1e", borderRadius: 10 }}>{msg.text}</div>}
    </div>
  );
}
