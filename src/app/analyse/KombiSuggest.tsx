"use client";

/**
 * Kombi-Vorschlag: baut aus allen geladenen Betano-Tipps (alle Sportarten) die Kombi
 * mit der höchsten Gesamtchance, die eine Zielquote erreicht. Ohne Spielauswahl höchstens ein Tipp
 * pro Spiel; mit gewählten Spielen auch mehrere (Bet Builder), aber nie zwei zum selben Markt.
 */
import { useEffect, useMemo, useState } from "react";

/** Auswahl bleibt beim Tab-Wechsel erhalten (sessionStorage, solange die App offen ist) */
function useKept<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => {
    try { const raw = sessionStorage.getItem(`kombi:${key}`); return raw ? (JSON.parse(raw) as T) : init; } catch { return init; }
  });
  useEffect(() => { try { sessionStorage.setItem(`kombi:${key}`, JSON.stringify(v)); } catch { /* egal */ } }, [key, v]);
  return [v, setV] as const;
}
import { Check, ChevronDown, ChevronUp, Pin, Plus, Shuffle } from "lucide-react";
import type { SlipLeg } from "@/components/sport/useSportSlip";
import { useOpen, FoldHead } from "./Fold";

export type KombiCand = { key: string; eventId: string; sport: string; label: string; match: string; odds: number; chance: number; leg: SlipLeg; player?: boolean };

/** Spielertipp? (direkt gemeldet, sonst am Tipp erkennbar: Spieler-Id oder Spieler-Wert in der Auswertungsregel) */
const isPlayer = (c: KombiCand) => c.player ?? (!!c.leg.playerId || !!c.leg.nbaPick?.playerId || !!c.leg.spec?.all.some((x) => x.e.includes("P:")));
const KINDS = [["alle", "Alle"], ["spieler", "Spieler"], ["team", "Teams & Spiel"]] as const;
const MIN_CHANCE = [0, 80, 85, 90, 95];
/** nur Spiele der nächsten 24 Std. (laufende/eben begonnene bis 4 Std. nach Anpfiff) */
const soon = (c: KombiCand) => { const t = Date.parse(c.leg.date ?? ""); return !t || (t > Date.now() - 4 * 3600e3 && t < Date.now() + 24 * 3600e3); };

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

function build(cands: KombiCand[], n: number, target: number, sameGame = false, pinned: KombiCand[] = []): Combo[] {
  // Festgehaltene Tipps sind immer drin, gesucht werden nur die übrigen
  const pinOdds = pinned.reduce((o, c) => o * c.odds, 1), pinChance = pinned.reduce((p, c) => p * c.chance, 1);
  if (pinned.length >= n) return pinned.length ? [{ legs: [...pinned], odds: pinOdds, chance: pinChance }] : [];
  const pinKeys = new Set(pinned.map((c) => c.key));
  cands = cands.filter((c) => !pinKeys.has(c.key));
  // Vorauswahl: solide Chance, keine Mini-Quoten, Quote nicht klar zu niedrig
  const ok = cands.filter((c) => c.chance >= 0.5 && c.odds >= 1.15 && c.chance * c.odds >= 0.92);
  // Rangfolge nach "Chance-Verlust pro Quote": wie viel Chance kostet ein Tipp für das, was er zur
  // Gesamtquote beiträgt? Nur nach Chance sortiert würden 1,15er-Tipps mit 97 % die Plätze belegen
  // und bessere Bausteine (z. B. 94 % bei 1,33) rausdrängen – je nach Quoten-Filter andere Vorschläge.
  const cost = (c: KombiCand) => -Math.log(c.chance) / Math.log(c.odds);
  const cap = n >= 6 ? 20 : n >= 5 ? 24 : n >= 4 ? 30 : 40;
  const perEvent = new Map<string, KombiCand[]>();
  for (const c of ok) perEvent.set(c.eventId, [...(perEvent.get(c.eventId) ?? []), c]);
  const pool = [...perEvent.values()].flatMap((l) => l.sort((a, b) => cost(a) - cost(b)).slice(0, sameGame ? cap : 3))
    .sort((a, b) => cost(a) - cost(b)).slice(0, cap)
    .sort((a, b) => b.chance - a.chance);
  // Gesamtquote mindestens die Zielquote, aber nicht weit darüber
  // Bei vielen Tipps liegt schon die sicherste Kombi höher – dann nach oben mehr Luft lassen
  const lo = target, hi = Math.max(target * 1.6, Math.pow(1.4, n));
  const found: Combo[] = [];
  const pick: KombiCand[] = [...pinned];
  let loB = lo, hiB = hi;
  const walk = (start: number, o: number, p: number) => {
    if (pick.length === n) {
      if (o >= loB && o <= hiB) found.push({ legs: [...pick], odds: o, chance: p });
      return;
    }
    for (let i = start; i < pool.length; i++) {
      const c = pool[i];
      if (sameGame ? pick.some((x) => marketKey(x) === marketKey(c)) : pick.some((x) => x.eventId === c.eventId)) continue;
      const no = o * c.odds;
      if (no > hiB) continue;
      pick.push(c); walk(i + 1, no, p * c.chance); pick.pop();
    }
  };
  walk(0, pinOdds, pinChance);
  // Nichts im Rahmen? Dann nach oben offen (z. B. 5er aus Tipps zu je 1,5 liegt über dem Rahmen,
  // soll aber trotzdem kommen – die Zielquote ist ja „ab“)
  if (!found.length) { hiB = Infinity; walk(0, pinOdds, pinChance); }
  // Festgehaltene Tipps sprengen den Quotenrahmen? Dann ohne Rahmen die sicherste Ergänzung
  if (!found.length && pinned.length) { loB = 0; hiB = Infinity; walk(0, pinOdds, pinChance); }
  found.sort((a, b) => b.chance - a.chance || b.chance * b.odds - a.chance * a.odds);
  // drei unterschiedliche Vorschläge: jeder neue teilt höchstens n-1 Tipps mit den vorigen
  const out: Combo[] = [];
  for (const f of found) {
    if (out.every((o) => f.legs.filter((l) => !pinKeys.has(l.key) && o.legs.some((x) => x.key === l.key)).length <= Math.max(0, n - pinned.length - 2))) out.push(f);
    if (out.length === 3) break;
  }
  return out;
}

export default function KombiSuggest({ cands, has, add }: { cands: KombiCand[]; has: (id: string) => boolean; add: (leg: SlipLeg) => void }) {
  const [open, toggle] = useOpen("kombi-suggest", true);
  const [n, setN] = useKept("n", 3);
  const [target, setTarget] = useKept("target", 3);
  const [sport, setSport] = useKept("sport", "Alle");
  const sports = useMemo(() => Array.from(new Set(cands.map((c) => group(c.sport)))), [cands]);
  const [games, setGames] = useKept<string[]>("games", []);
  const [kind, setKind] = useKept<"alle" | "spieler" | "team">("kind", "alle");
  const [minPct, setMinPct] = useKept("minPct", 0);
  const [gamesOpen, setGamesOpen] = useKept("gamesOpen", false);
  const sportPool = useMemo(() => cands.filter((c) => soon(c) && (sport === "Alle" || group(c.sport) === sport)
    && (kind === "alle" || (kind === "spieler") === isPlayer(c)) && c.chance * 100 >= minPct), [cands, sport, kind, minPct]);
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
  // Weniger Spiele als Tipps (z. B. 6er bei 4 Spielen)? Dann automatisch mehrere Tipps pro Spiel erlauben
  const fewGames = new Set(pool.map((c) => c.eventId)).size < n;
  const sameGame = chosen.length > 0 || fewGames;
  // Durchmischen: Tipps aus den angezeigten Vorschlägen werden ausgeblendet, es kommen neue
  const [banned, setBanned] = useKept<string[]>("banned", []);
  const filterKey = `${n}|${target}|${sport}|${kind}|${minPct}|${games.join(",")}`;
  const [bannedFor, setBannedFor] = useKept("bannedFor", filterKey);
  if (bannedFor !== filterKey) { setBannedFor(filterKey); setBanned([]); }
  // Angetippte Tipps bleiben beim Neu-Mischen drin
  const [pins, setPins] = useKept<string[]>("pins", []);
  const pinned = useMemo(() => pins.map((k) => cands.find((c) => c.key === k)).filter((c): c is KombiCand => !!c), [pins, cands]);
  const togglePin = (k: string) => setPins((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const combos = useMemo(() => {
    if (!open) return [];
    const fresh = build(pool.filter((c) => !banned.includes(c.key)), n, target, sameGame, pinned);
    return fresh.length ? fresh : build(pool, n, target, sameGame, pinned);
  }, [pool, n, target, open, sameGame, banned, pinned]);
  const shuffle = () => {
    const shown = combos.flatMap((c) => c.legs.map((l) => l.key)).filter((k) => !pins.includes(k));
    const next = [...banned, ...shown];
    const left = pool.filter((c) => !next.includes(c.key));
    setBanned(build(left, n, target, sameGame, pinned).length ? next : []);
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
            {[2, 3, 4, 5, 6, 7].map((v) => <button key={v} type="button" style={chip(n === v)} onClick={() => setN(v)}>{v}er</button>)}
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
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: C.muted, fontSize: 13, width: 70 }}>Art</span>
            {KINDS.map(([id, l]) => <button key={id} type="button" style={chip(kind === id)} onClick={() => setKind(id)}>{l}</button>)}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: C.muted, fontSize: 13, width: 70 }}>Chance</span>
            {MIN_CHANCE.map((v) => <button key={v} type="button" style={chip(minPct === v)} onClick={() => setMinPct(v)}>{v ? `ab ${v} %` : "Alle"}</button>)}
          </div>
          {gameList.length > 1 && (
            <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <span style={{ color: C.muted, fontSize: 13, width: 70, flexShrink: 0, paddingTop: 8 }}>Spiele</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" style={chip(!chosen.length)} onClick={() => setGames([])}>Alle</button>
                <button type="button" style={{ ...chip(false), display: "flex", alignItems: "center", gap: 4 }} onClick={() => setGamesOpen(!gamesOpen)}>
                  {gamesOpen ? <>Zuklappen <ChevronUp size={15} /></> : <>{gameList.length} Spiele{chosen.length ? ` · ${chosen.length} gewählt` : ""} <ChevronDown size={15} /></>}
                </button>
                {gameList.filter((g) => gamesOpen || chosen.includes(g.id)).map((g) => (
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
          {combos.length > 0 && (
            <div style={{ fontSize: 12, color: C.muted, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Pin size={13} /> {pinned.length ? `${pinned.length} Tipp${pinned.length > 1 ? "s" : ""} festgehalten – bleib${pinned.length > 1 ? "en" : "t"} beim Neu-Mischen drin.` : "Tipp antippen = festhalten, beim Neu-Mischen kommen nur die anderen neu."}
              {pinned.length > 0 && <button type="button" onClick={() => setPins([])} style={{ border: 0, background: "transparent", color: C.gold, fontWeight: 800, fontSize: 12, cursor: "pointer", padding: 0 }}>Alle lösen</button>}
            </div>
          )}
          {combos.length === 0 ? (
            <div style={{ color: C.muted, fontSize: 13 }}>
              Mit {n} Tipps {sameGame ? (chosen.length === 1 ? "aus diesem Spiel" : chosen.length ? "aus den gewählten Spielen" : "aus den geladenen Spielen") : "aus verschiedenen Spielen"} kommt keine Kombi ab Quote {fmt(target)} zustande. Versuch mehr Tipps, eine andere Zielquote oder lade mehr Ligen.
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
                {c.legs.map((l) => {
                  const on = pins.includes(l.key);
                  return (
                  <div key={l.key} role="button" onClick={() => togglePin(l.key)}
                    style={{ display: "flex", alignItems: "center", gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8, paddingBottom: on ? 6 : 0, cursor: "pointer", background: on ? "rgba(232,179,57,.12)" : "transparent", borderRadius: on ? 8 : 0 }}>
                    <div style={{ width: 42, textAlign: "center", fontWeight: 800, color: l.chance >= 0.75 ? C.green : C.gold }}>{Math.round(l.chance * 100)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}>{on && <Pin size={15} color={C.gold} fill={C.gold} />}{l.label}</div>
                      <div style={{ fontSize: 12, color: C.muted }}>{group(l.sport)} · {l.match}</div>
                    </div>
                    <div style={{ fontWeight: 800 }}>{odd(l.odds)}</div>
                  </div>
                  );
                })}
                <button type="button" disabled={!missing.length} onClick={() => missing.forEach((l) => add(l.leg))}
                  style={{ marginTop: 2, padding: "10px 12px", borderRadius: 12, border: 0, background: missing.length ? C.orange : "rgba(79,202,131,.15)", color: missing.length ? "#fff" : C.green, fontWeight: 900, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: missing.length ? "pointer" : "default" }}>
                  {missing.length ? <><Plus size={17} /> Alle {c.legs.length} in den Schein</> : <><Check size={17} /> Im Schein</>}
                </button>
              </div>
            );
          })}
          <div style={{ fontSize: 11, color: C.muted }}>
            {fewGames && !chosen.length ? `Nur ${new Set(pool.map((c) => c.eventId)).size} Spiele geladen – deshalb auch mehrere Tipps pro Spiel. ` : ""}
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
