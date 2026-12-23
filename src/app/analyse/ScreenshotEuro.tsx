"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Check } from "lucide-react";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { atLeast } from "@/lib/sport/settle";
import type { Item } from "@/lib/analyse/nba";
import { rate, samePlayer, type Data, type Comp, type Game, type Market } from "@/app/bb-eu/BbEuDashboard";

/**
 * Screenshot-Analyse für Euroleague/Eurocup: Spieler, die nicht in den NBA-Daten stehen,
 * werden in den kostenlosen BB-EU-Daten gesucht und genauso bewertet (halb Trefferquote, halb Prognose).
 */

const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a" };
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);
const de = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
const MAP: Record<string, { m: Market; label: string }> = {
  points: { m: "pts", label: "Punkte" }, rebounds: { m: "reb", label: "Rebounds" }, assists: { m: "ast", label: "Assists" }, threes: { m: "tpm", label: "Dreier" },
};

type Found = { item: Item; comp: Comp; cid: string; pid: string; game?: Game };

export default function ScreenshotEuro({ items, has, add, onFound }: {
  items: Item[]; has: (id: string) => boolean; add: (leg: SlipLeg) => void; onFound?: (names: string[]) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    if (!items.length) return;
    fetch("/api/bbeu").then((r) => (r.ok ? r.json() : null)).then((d) => d?.comps && setData(d)).catch(() => {});
  }, [items.length]);

  const found = useMemo(() => {
    const out: Found[] = [];
    if (!data) return out;
    for (const item of items) {
      if (item.type !== "player" || !MAP[item.market]) continue;
      let best: Found | undefined;
      for (const [cid, comp] of Object.entries(data.comps) as [string, Comp][]) {
        for (const [pid, p] of Object.entries(comp.players)) {
          if (!samePlayer(p.n, item.name)) continue;
          const game = comp.upcoming.find((g) => g.players.home.includes(pid) || g.players.away.includes(pid));
          if (!best || (game && !best.game)) best = { item, comp, cid, pid, game };
        }
      }
      if (best) out.push(best);
    }
    return out;
  }, [data, items]);

  useEffect(() => { onFound?.(found.map((f) => f.item.name)); }, [found, onFound]);

  if (!found.length) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 20 }}>🏀 Euroleague / Eurocup</div>
      {found.map(({ item, comp, cid, pid, game }) => {
        const p = comp.players[pid];
        const mk = MAP[item.market];
        const name = (c: string) => comp.teams[c]?.name ?? c;
        const col = ({ pts: 4, reb: 5, ast: 6, tpm: 7 } as const)[mk.m];
        const last = p.log.slice(0, 7).map((r) => `${r[col]} (${r[3]}′)`).join(" · ");
        return (
          <div key={`${pid}|${item.market}`} style={{ border: `1px solid ${C.border}`, borderRadius: 20, background: C.card, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
              <strong style={{ fontSize: 22 }}>{p.n}</strong>
              <span style={{ color: C.muted, fontSize: 13 }}>
                {cid === "E" ? "Euroleague" : "Eurocup"}{game ? ` · ${name(game.away)} @ ${name(game.home)} · ${new Date(game.date).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : " · kein anstehendes Spiel"}
              </span>
            </div>
            <div style={{ color: C.muted, fontSize: 13 }}>{mk.label} · Prognose {de(p.proj[mk.m])} · ~{Math.round(p.proj.min)} Min. erwartet</div>
            <div style={{ color: C.muted, fontSize: 13 }}>Letzte: {last}</div>
            {item.lines.filter((l) => l.kind === "plus" || l.kind === "over" || l.kind === "under").map((l, i) => {
              const dir = l.kind === "under" ? "UNDER" : "OVER";
              const r = rate(p, mk.m, l.value, dir);
              const value = r.chance * l.odds - 1;
              const pick = l.kind === "plus" ? `${l.value}+` : `${dir === "OVER" ? "Über" : "Unter"} ${de(l.value)}`;
              const suspect = Math.abs(r.model - 1 / l.odds) > 0.4;
              const key = `bbeu:${game?.id ?? "x"}:${pid}:${mk.m}:${dir}:${l.value}`;
              const num = pid.replace(/^P/i, "");
              const on = has(key);
              const leg: SlipLeg | undefined = game ? {
                id: key, sport: "BB EU", eventId: game.id, date: game.date, matchLabel: `${name(game.away)} @ ${name(game.home)}`,
                label: `${p.n} ${pick} ${mk.label}`, rate: Math.round(r.chance * 100), values: r.hist, line: l.value, dir, market: mk.label, pick,
                playerId: pid, projection: r.mean, odds: l.odds,
                spec: dir === "OVER" ? atLeast(`P:${num}:${mk.m}`, l.kind === "plus" ? l.value : Math.ceil(l.value)) : { all: [{ e: `P:${num}:${mk.m}`, op: "<=", v: l.value }] },
              } : undefined;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                  <strong style={{ width: 90, fontSize: 18 }}>{pick}</strong>
                  <strong style={{ width: 52, color: C.gold, fontSize: 18 }}>{l.odds.toFixed(2).replace(".", ",")}</strong>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: suspect ? C.orange : colorOf(r.chance) }}>{suspect ? "⚠ evtl. falsch gelesen" : `${Math.round(r.chance * 100)} %`}</div>
                    <div style={{ color: C.muted, fontSize: 12 }}>{r.hits}/{r.games} · Modell {Math.round(r.model * 100)} % · <span style={{ color: value >= 0 ? C.green : C.red }}>{value >= 0 ? "+" : ""}{Math.round(value * 100)} %</span></div>
                  </div>
                  <button type="button" disabled={!leg} onClick={() => leg && !on && add(leg)} aria-label={on ? "Im Schein" : "Zur Kombi"}
                    style={{ width: 42, height: 42, borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : leg ? C.text : C.border, display: "grid", placeItems: "center", cursor: leg && !on ? "pointer" : "default" }}>
                    {on ? <Check size={18} /> : <Plus size={18} />}
                  </button>
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
