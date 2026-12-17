"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useSportSlip, totalOddsOf, type SlipLeg } from "./useSportSlip";
import { AddToSlip } from "./SportSlip";
import { shareText } from "@/components/courtvision/shareSlip";

/** Kombi-Bereich für Fußball, Eishockey und NFL – aufgebaut wie bei der NBA */

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#4fca83", loss: "#e5574f", orange: "#e7a04a",
};
const display: CSSProperties = { fontFamily: "var(--cv-font-display), 'Bebas Neue', Impact, sans-serif", letterSpacing: 0.5 };
const eyebrow: CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase" };
const panel: CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 };
const euro = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const fmt = (n: number | null | undefined) => (n ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const parseNum = (s: string) => { const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : undefined; };
const rateColor = (p?: number) => (p === undefined ? C.muted : p >= 75 ? C.win : p >= 60 ? C.gold : C.loss);
const when = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

export type KombiCandidate = { leg: SlipLeg; p: number; games: number };
export type KombiGame = { eventId: string; date: string; label: string; league?: string };

const chip = (on: boolean): CSSProperties => ({
  minHeight: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent",
  color: on ? C.bg : C.text, fontWeight: 800, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap",
});
const input: CSSProperties = { minHeight: 42, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 15, fontWeight: 700, padding: "0 10px" };

function OddsField({ leg }: { leg: SlipLeg }) {
  const slip = useSportSlip();
  const [raw, setRaw] = useState(leg.odds ? fmt(leg.odds) : "");
  return (
    <input inputMode="decimal" aria-label="Quote" placeholder="Quote" value={raw}
      onChange={(e) => { setRaw(e.target.value); slip.setOdds(leg.id, parseNum(e.target.value)); }}
      style={{ ...input, width: 78, textAlign: "center" }} />
  );
}

function LegTile({ leg, index }: { leg: SlipLeg; index: number }) {
  const slip = useSportSlip();
  const ev = leg.rate !== undefined && leg.odds ? Math.round(((leg.rate / 100) * leg.odds - 1) * 100) : undefined;
  const c = rateColor(leg.rate);
  return (
    <article style={{ background: "linear-gradient(145deg, #28231c, #121d22)", border: `1px solid ${c}`, borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
        <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: C.muted }}>TIPP {index + 1} · {leg.sport.toUpperCase()}</span>
        <button type="button" onClick={() => slip.remove(leg.id)} aria-label="Tipp entfernen"
          style={{ width: 30, height: 30, borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer" }}>×</button>
      </div>
      <div style={{ fontSize: 12, color: C.muted }}>{leg.matchLabel} · {when(leg.date)}</div>
      <div style={{ ...display, fontSize: 22, lineHeight: 1.05 }}>{leg.label}</div>
      <div style={{ border: `2px solid ${c}`, borderRadius: 12, padding: "6px 10px", textAlign: "center", background: "#0d0a09" }}>
        <span style={{ ...display, fontSize: 20 }}>Trefferquote: <span style={{ color: c }}>{leg.rate !== undefined ? `${leg.rate}%` : "–"}</span></span>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <OddsField leg={leg} />
        {ev !== undefined && <b style={{ padding: "4px 10px", borderRadius: 10, background: ev >= 0 ? "rgba(79,202,131,.15)" : "rgba(229,87,79,.15)", color: ev >= 0 ? C.win : C.loss, fontSize: 14 }}>EV {ev > 0 ? "+" : ""}{ev}%</b>}
      </div>
    </article>
  );
}

function CustomTip({ games, sport }: { games: KombiGame[]; sport: SlipLeg["sport"] }) {
  const slip = useSportSlip();
  const [gameId, setGameId] = useState(games[0]?.eventId ?? "");
  const [text, setText] = useState("");
  const [odds, setOdds] = useState("");
  const [rate, setRate] = useState("");
  const game = games.find((g) => g.eventId === gameId);
  const can = !!game && text.trim().length > 1;
  return (
    <section style={panel}>
      <div style={eyebrow}>Eigener Tipp</div>
      <p style={{ margin: "6px 0 10px", fontSize: 12, color: C.muted }}>Für alles, was es hier nicht gibt (z. B. ein Markt von Tipico). Eigene Tipps wertest du im Schein von Hand.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="Spiel" style={{ ...input, fontWeight: 600 }}>
          {games.map((g) => <option key={g.eventId} value={g.eventId}>{when(g.date)} · {g.label}</option>)}
        </select>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tipp, z. B. „Kane trifft“ oder „Über 9,5 Ecken“" aria-label="Tipp" style={{ ...input, fontWeight: 600 }} />
        <div style={{ display: "flex", gap: 8 }}>
          <input inputMode="decimal" value={odds} onChange={(e) => setOdds(e.target.value)} placeholder="Quote" aria-label="Quote" style={{ ...input, flex: 1, textAlign: "center" }} />
          <input inputMode="numeric" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Chance %" aria-label="Eigene Chance in Prozent" style={{ ...input, flex: 1, textAlign: "center" }} />
          <button type="button" disabled={!can}
            onClick={() => {
              if (!game) return;
              const r = parseNum(rate);
              slip.add({ id: `${sport}:${game.eventId}:custom:${Date.now()}`, sport, eventId: game.eventId, date: game.date, matchLabel: game.label, label: text.trim(), odds: parseNum(odds), rate: r !== undefined ? Math.min(99, Math.round(r)) : undefined, league: game.league, custom: true });
              setText(""); setOdds(""); setRate("");
            }}
            style={{ minHeight: 42, padding: "0 16px", borderRadius: 10, border: "none", background: can ? C.gold : C.soft, color: can ? C.bg : C.muted, fontWeight: 900, cursor: can ? "pointer" : "default" }}>+ Hinzufügen</button>
        </div>
      </div>
    </section>
  );
}

export default function SportKombi({ sport, candidates, games, onSaved, extra }: {
  sport: SlipLeg["sport"]; candidates: KombiCandidate[]; games: KombiGame[]; onSaved: () => void; extra?: ReactNode;
}) {
  const slip = useSportSlip();
  const [stakeRaw, setStakeRaw] = useState("10");
  const [threshold, setThreshold] = useState(70);
  const [gameFilter, setGameFilter] = useState("alle");
  const [shared, setShared] = useState("");
  const legs = slip.legs;
  const total = totalOddsOf(legs);
  const stake = parseNum(stakeRaw) ?? 0;
  const withRate = legs.filter((l) => l.rate !== undefined);
  const chance = withRate.length === legs.length && legs.length ? Math.round(legs.reduce((p, l) => p * ((l.rate as number) / 100), 1) * 100) : null;
  const ev = chance !== null && total ? Math.round(((chance / 100) * total - 1) * 100) : null;
  const gameCount = new Set(legs.map((l) => l.eventId)).size;
  const chanceColor = chance === null ? C.muted : chance >= 40 ? C.win : chance >= 20 ? C.gold : C.loss;

  const list = useMemo(() => candidates
    .filter((c) => c.p >= threshold && c.games >= 5 && (gameFilter === "alle" || c.leg.eventId === gameFilter))
    .sort((a, b) => b.p - a.p || b.games - a.games).slice(0, 80), [candidates, threshold, gameFilter]);

  const kombiText = () => [`🧾 Meine Kombi · ${legs.length} Tipps${total ? ` · Quote ${fmt(total)}` : ""}`,
    ...legs.map((l, i) => `${i + 1}. ${l.matchLabel}: ${l.label}${l.odds ? ` @ ${fmt(l.odds)}` : ""}${l.rate !== undefined ? ` (${l.rate} %)` : ""}`)].join("\n");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={{ ...panel, borderColor: "#564b3c" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <div>
            <div style={eyebrow}>Deine Kombination</div>
            <div style={{ ...display, fontSize: 30, marginTop: 4 }}>{legs.length} AUSGEWÄHLTE TIPPS</div>
          </div>
          <span style={{ ...display, fontSize: 24, color: "#e23c3c" }}>{gameCount} {gameCount === 1 ? "Spiel" : "Spiele"}</span>
        </div>

        {legs.length === 0 ? (
          <p style={{ color: C.muted, margin: "8px 0 0" }}>Noch keine Tipps ausgewählt. Tippe unten, in den Begegnungen oder bei Spielern auf „+“ – oder trag einen eigenen Tipp ein.</p>
        ) : (
          <>
            <div style={{ border: `2px solid ${chanceColor}`, borderRadius: 18, padding: 16, marginTop: 14, background: "#0d0a09", boxShadow: `0 0 18px ${chanceColor}33` }}>
              <div style={{ ...display, fontSize: 26 }}>🧾 DEINE KOMBI · {legs.length} LEGS</div>
              <div style={{ height: 10, borderRadius: 99, background: "#2a2420", margin: "12px 0", overflow: "hidden" }}>
                <div style={{ width: `${chance ?? 0}%`, height: "100%", background: chanceColor }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", textAlign: "center" }}>
                <div><div style={{ color: C.muted, fontSize: 13 }}>Chance</div><div style={{ ...display, fontSize: 34, color: chanceColor }}>{chance === null ? "–" : `${chance}%`}</div></div>
                <div><div style={{ color: C.muted, fontSize: 13 }}>Gesamtquote</div><div style={{ ...display, fontSize: 34 }}>{fmt(total)}</div></div>
                <div><div style={{ color: C.muted, fontSize: 13 }}>EV</div><div style={{ ...display, fontSize: 34, color: ev === null ? C.muted : ev >= 0 ? C.win : C.loss }}>{ev === null ? "–" : `${ev > 0 ? "+" : ""}${ev}%`}</div></div>
              </div>
              {legs.length >= 5 && <p style={{ color: C.loss, margin: "10px 0 0", fontSize: 13 }}>⚠ Ab 5 Legs sinkt die Chance stark – jeder Leg multipliziert das Risiko.</p>}
              <p style={{ color: C.muted, margin: "6px 0 0", fontSize: 12 }}>Chance = Trefferquoten multipliziert (ohne Korrelation). EV = Chance × Quote − 1. Quoten trägst du in den Kacheln ein.</p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))", gap: 10, marginTop: 12 }}>
              {legs.map((l, i) => <LegTile key={l.id} leg={l} index={i} />)}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                Einsatz
                <input inputMode="decimal" value={stakeRaw} onChange={(e) => setStakeRaw(e.target.value)} aria-label="Einsatz in Euro" style={{ ...input, width: 80, textAlign: "center" }} /> €
              </label>
              <span style={{ fontSize: 14, color: C.muted }}>Möglicher Gewinn: <b style={{ color: C.win }}>{total ? euro(stake * total) : "Quoten eintragen"}</b></span>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button type="button" onClick={() => { slip.save(stake); onSaved(); }}
                style={{ flex: 2, minWidth: 160, minHeight: 50, borderRadius: 12, border: "none", background: C.gold, color: C.bg, fontWeight: 900, fontSize: 16, cursor: "pointer" }}>Als Schein speichern</button>
              <button type="button" onClick={async () => { const r = await shareText(kombiText()); setShared(r === "copied" ? "Kopiert." : r === "shared" ? "Geteilt." : ""); }}
                style={{ flex: 1, minHeight: 50, borderRadius: 12, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontWeight: 800, cursor: "pointer" }}>📤 Teilen</button>
              <button type="button" onClick={() => slip.clear()}
                style={{ flex: 1, minHeight: 50, borderRadius: 12, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontWeight: 800, cursor: "pointer" }}>Leeren</button>
            </div>
            {shared && <div style={{ color: C.win, fontWeight: 700, marginTop: 6 }}>{shared}</div>}
          </>
        )}
      </section>

      <section style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ ...display, fontSize: 26 }}>Tipps hinzufügen</div>
          {list.length > 0 && (
            <button type="button" onClick={() => slip.addMany(list.slice(0, 5).map((c) => c.leg))} style={{ background: "none", border: 0, color: C.gold, ...display, fontSize: 20, cursor: "pointer" }}>Top 5 in Kombi</button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, overflowX: "auto", padding: "8px 0" }}>
          {[60, 70, 80, 90].map((t) => <button type="button" key={t} style={chip(threshold === t)} onClick={() => setThreshold(t)}>ab {t} %</button>)}
        </div>
        <select value={gameFilter} onChange={(e) => setGameFilter(e.target.value)} aria-label="Spiel filtern" style={{ ...input, width: "100%", fontWeight: 600, marginBottom: 6 }}>
          <option value="alle">Alle Spiele</option>
          {games.map((g) => <option key={g.eventId} value={g.eventId}>{when(g.date)} · {g.label}</option>)}
        </select>
        {list.length === 0 && <p style={{ color: C.muted, margin: "6px 0 0" }}>Keine Tipps ab {threshold} %.</p>}
        {list.map((c) => (
          <div key={c.leg.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
            <span style={{ minWidth: 40, textAlign: "center", ...display, fontSize: 24, color: rateColor(c.p) }}>{c.p}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{c.leg.label}</div>
              <div style={{ fontSize: 12, color: C.muted }}>{c.leg.matchLabel} · {when(c.leg.date)} · {c.games} Spiele{c.leg.odds ? ` · Quote ${fmt(c.leg.odds)}` : ""}</div>
            </div>
            <AddToSlip leg={c.leg} />
          </div>
        ))}
      </section>

      {extra}
      {games.length > 0 && <CustomTip games={games} sport={sport} />}
    </div>
  );
}
