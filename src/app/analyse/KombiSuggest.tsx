"use client";

/**
 * Kombi-Vorschlag: baut aus allen geladenen Betano-Tipps (alle Sportarten) die Kombi
 * mit der höchsten Gesamtchance, die eine Zielquote erreicht. Ohne Spielauswahl höchstens ein Tipp
 * pro Spiel; mit gewählten Spielen auch mehrere (Bet Builder), aber nie zwei zum selben Markt.
 */
import { useMemo, useState } from "react";
import { Check, Plus, Shuffle } from "lucide-react";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { useOpen, FoldHead } from "./Fold";

export type KombiCand = { key: string; eventId: string; sport: string; label: string; match: string; odds: number; chance: number; leg: SlipLeg };

const C = { card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", green: "#4fca83", red: "#e05a5a", orange: "#ff5f00" };
const SPORT_LABEL: Record<string, string> = { NBA: "🏀 NBA", "BB EU": "🏀 BB Int.", Eishockey: "🏒 Eishockey", NFL: "🏈 NFL", Fußball: "⚽ Fußball" };
const group = (sport: string) => (SPORT_LABEL[sport] ?? sport);
const odd = (n: number) => n.toFixed(2).replace(".", ",");
const pct = (n: number) => `${Math.round(n * 100)} %`;
const TARGETS = [1.5, 2, 3, 5, 10];
const fmt = (v: number) => String(v).replace(".", ",");

type Combo = { legs: KombiCand[]; odds: number; chance: number };

// Gleiches Spiel: Tipps zum selben Markt (z. B. Über und Unter, beide Handicaps) schließen sich aus
const marketKey = (c: KombiCand) => {
  const l = c.label.toLowerCase();
  if (/handicap|sieg|gewinnt|siegwette|moneyline|1x2/.test(l)) return `${c.eventId}|side`;
  return `${c.eventId}|${l.replace(/über|unter|[+-]?\d+([.,]\d+)?/g, "").replace(/\s+/g, " ").trim()}`;
};

function build(cands: KombiCand[], n: number, target: number, sameGame = false): Combo[] {
  // Quote, die jeder Tipp im Schnitt braucht (z. B. ab 5 mit 2 Tipps → je ~2,24)
  const per = Math.pow(target, 1 / n);
  // Vorauswahl: Mindest-Chance passend zur nötigen Quote, keine Mini-Quoten, Quote nicht klar zu niedrig
  const minChance = Math.min(0.5, Math.max(0.2, 0.85 / per));
  const ok = cands.filter((c) => c.chance >= minChance && c.odds >= 1.15 && c.chance * c.odds >= 0.92
    && c.odds >= per / 2.5 && c.odds <= per * 2.5);
  // je Spiel nur die stärksten Tipps – getrennt nach Quoten unter und über dem Schnitt,
  // damit auch für hohe Zielquoten genug passende Tipps im Topf sind
  const perEvent = new Map<string, KombiCand[]>();
  for (const c of ok) perEvent.set(c.eventId, [...(perEvent.get(c.eventId) ?? []), c]);
  const keep = sameGame ? 7 : 2;
  const both = [...perEvent.values()].flatMap((l) => {
    const s2 = l.sort((a, b) => b.chance - a.chance);
    return [...s2.filter((c) => c.odds < per).slice(0, keep), ...s2.filter((c) => c.odds >= per).slice(0, keep)];
  });
  const half = n >= 4 ? 15 : 20;
  const pool = [
    ...both.filter((c) => c.odds < per).sort((a, b) => b.chance - a.chance).slice(0, half),
    ...both.filter((c) => c.odds >= per).sort((a, b) => b.chance - a.chance).slice(0, half),
  ].sort((a, b) => b.chance - a.chance);
  // Gesamtquote mindestens die Zielquote, aber nicht weit darüber
  const lo = target, hi = target * 1.6;
  const found: Combo[] = [];
  const pick: KombiCand[] = [];
  const walk = (start: number, o: number, p: number) => {
    if (pick.length === n) {
      if (o >= lo && o <= hi) found.push({ legs: [...pick], odds: o, chance: p });
      return;
    }
    for (let i = start; i < pool.length; i++) {
      const c = pool[i];
      if (sameGame ? pick.some((x) => marketKey(x) === marketKey(c)) : pick.some((x) => x.eventId === c.eventId)) continue;
      const no = o * c.odds;
      if (no > hi) continue;
      pick.push(c); walk(i + 1, no, p * c.chance); pick.pop();
    }
  };
  walk(0, 1, 1);
  found.sort((a, b) => b.chance - a.chance || b.chance * b.odds - a.chance * a.odds);
  // drei unterschiedliche Vorschläge: jeder neue teilt höchstens n-1 Tipps mit den vorigen
  const out: Combo[] = [];
  for (const f of found) {
    if (out.every((o) => f.legs.filter((l) => o.legs.some((x) => x.key === l.key)).length <= Math.max(0, n - 2))) out.push(f);
    if (out.length === 3) break;
  }
  return out;
}

export default function KombiSuggest({ cands, has, add }: { cands: KombiCand[]; has: (id: string) => boolean; add: (leg: SlipLeg) => void }) {
  const [open, toggle] = useOpen("kombi-suggest", true);
  const [n, setN] = useState(3);
  const [target, setTarget] = useState(3);
  const [sport, setSport] = useState("Alle");
  const sports = useMemo(() => Array.from(new Set(cands.map((c) => group(c.sport)))), [cands]);
  const [games, setGames] = useState<string[]>([]);
  const sportPool = useMemo(() => cands.filter((c) => sport === "Alle" || group(c.sport) === sport), [cands, sport]);
  const gameList = useMemo(() => {
    const m = new Map<string, { id: string; match: string; sport: string; count: number }>();
    for (const c of sportPool) {
      const g = m.get(c.eventId);
      if (g) g.count++; else m.set(c.eventId, { id: c.eventId, match: c.match, sport: c.sport, count: 1 });
    }
    return [...m.values()];
  }, [sportPool]);
  const chosen = useMemo(() => games.filter((g) => gameList.some((x) => x.id === g)), [games, gameList]);
  const pool = useMemo(() => (chosen.length ? sportPool.filter((c) => chosen.includes(c.eventId)) : sportPool), [sportPool, chosen]);
  const sameGame = chosen.length > 0;
  // Durchmischen: Tipps aus den angezeigten Vorschlägen werden ausgeblendet, es kommen neue
  const [banned, setBanned] = useState<string[]>([]);
  const filterKey = `${n}|${target}|${sport}|${chosen.join(",")}`;
  const [bannedFor, setBannedFor] = useState(filterKey);
  if (bannedFor !== filterKey) { setBannedFor(filterKey); setBanned([]); }
  const combos = useMemo(() => {
    if (!open) return [];
    const fresh = build(pool.filter((c) => !banned.includes(c.key)), n, target, sameGame);
    return fresh.length ? fresh : build(pool, n, target, sameGame);
  }, [pool, n, target, open, sameGame, banned]);
  const shuffle = () => {
    const shown = combos.flatMap((c) => c.legs.map((l) => l.key));
    const next = [...banned, ...shown];
    const left = pool.filter((c) => !next.includes(c.key));
    setBanned(build(left, n, target, sameGame).length ? next : []);
  };
  const toggleGame = (id: string) => setGames((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));
  if (!cands.length) return null;

  const chip = (on: boolean) => ({ padding: "7px 12px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? "rgba(232,179,57,.15)" : "transparent", color: on ? C.gold : C.text, fontWeight: 800, fontSize: 14, cursor: "pointer" } as const);

  return (
    <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
      <FoldHead open={open} onToggle={toggle} title="🎯 Kombi-Vorschlag" extra={`aus ${cands.length} Tipps`} />
      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: C.muted, fontSize: 13, width: 70 }}>Tipps</span>
            {[2, 3, 4].map((v) => <button key={v} type="button" style={chip(n === v)} onClick={() => setN(v)}>{v}er</button>)}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: C.muted, fontSize: 13, width: 70 }}>Zielquote</span>
            {TARGETS.map((v) => <button key={v} type="button" style={chip(target === v)} onClick={() => setTarget(v)}>ab {fmt(v)}</button>)}
          </div>
          {sports.length > 1 && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ color: C.muted, fontSize: 13, width: 70 }}>Sport</span>
              {["Alle", ...sports].map((s) => <button key={s} type="button" style={chip(sport === s)} onClick={() => { setSport(s); setGames([]); }}>{s}</button>)}
            </div>
          )}
          {gameList.length > 1 && (
            <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <span style={{ color: C.muted, fontSize: 13, width: 70, flexShrink: 0, paddingTop: 8 }}>Spiele</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" style={chip(!sameGame)} onClick={() => setGames([])}>Alle</button>
                {gameList.map((g) => (
                  <button key={g.id} type="button" style={chip(chosen.includes(g.id))} onClick={() => toggleGame(g.id)}>
                    {sport === "Alle" ? `${group(g.sport).split(" ")[0]} ` : ""}{g.match}
                  </button>
                ))}
              </div>
            </div>
          )}

          {combos.length > 0 && (
            <button type="button" onClick={shuffle}
              style={{ alignSelf: "flex-start", padding: "7px 12px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 800, fontSize: 14, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <Shuffle size={16} /> Neu mischen{banned.length ? ` · ${banned.length} Tipps ausgeblendet` : ""}
            </button>
          )}
          {combos.length === 0 ? (
            <div style={{ color: C.muted, fontSize: 13 }}>
              Mit {n} Tipps {sameGame ? (chosen.length === 1 ? "aus diesem Spiel" : "aus den gewählten Spielen") : "aus verschiedenen Spielen"} kommt keine Kombi ab Quote {fmt(target)} zustande. Versuch mehr Tipps, eine andere Zielquote oder lade mehr Ligen.
            </div>
          ) : combos.map((c, i) => {
            const missing = c.legs.filter((l) => !has(l.leg.id));
            const ev = c.chance * c.odds - 1;
            return (
              <div key={c.legs.map((l) => l.key).join("|")} style={{ background: C.soft, border: `1px solid ${i === 0 ? C.gold : C.border}`, borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ color: i === 0 ? C.gold : C.text, fontSize: 15 }}>{i === 0 ? "Bester Vorschlag" : `Alternative ${i}`}</strong>
                  <span style={{ marginLeft: "auto", fontWeight: 900, fontSize: 20, color: C.gold }}>{odd(c.odds)}</span>
                </div>
                <div style={{ fontSize: 13, color: C.muted }}>
                  Chance laut Modell <b style={{ color: c.chance >= 0.4 ? C.green : C.text }}>{pct(c.chance)}</b>
                  {" · "}<span style={{ color: ev >= 0 ? C.green : C.red }}>{ev >= 0 ? `Wert +${Math.round(ev * 100)} %` : `Wert ${Math.round(ev * 100)} %`}</span>
                </div>
                {c.legs.map((l) => (
                  <div key={l.key} style={{ display: "flex", alignItems: "center", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                    <div style={{ width: 42, textAlign: "center", fontWeight: 800, color: l.chance >= 0.75 ? C.green : C.gold }}>{Math.round(l.chance * 100)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800 }}>{l.label}</div>
                      <div style={{ fontSize: 12, color: C.muted }}>{group(l.sport)} · {l.match}</div>
                    </div>
                    <div style={{ fontWeight: 800 }}>{odd(l.odds)}</div>
                  </div>
                ))}
                <button type="button" disabled={!missing.length} onClick={() => missing.forEach((l) => add(l.leg))}
                  style={{ marginTop: 2, padding: "10px 12px", borderRadius: 12, border: 0, background: missing.length ? C.orange : "rgba(79,202,131,.15)", color: missing.length ? "#fff" : C.green, fontWeight: 900, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: missing.length ? "pointer" : "default" }}>
                  {missing.length ? <><Plus size={17} /> Alle {c.legs.length} in den Schein</> : <><Check size={17} /> Im Schein</>}
                </button>
              </div>
            );
          })}
          <div style={{ fontSize: 11, color: C.muted }}>
            {sameGame
              ? "Mehrere Tipps aus einem Spiel gibt's bei Betano als Bet Builder – die Quote dort ist meist etwas niedriger als hier, weil die Tipps zusammenhängen. "
              : "Nur ein Tipp pro Spiel. Tipp oben auf Spiele, um eine Kombi nur aus bestimmten Spielen zu bauen. "}
            Die Gesamtchance ist das Produkt der Einzelchancen – eine Orientierung, keine Garantie.
          </div>
        </div>
      )}
    </div>
  );
}
