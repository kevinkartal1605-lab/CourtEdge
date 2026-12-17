"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useSportSlip, type SavedSportSlip, type SlipStatus } from "./useSportSlip";
import { useSportSettle } from "./useSportSettle";
import { shareText } from "@/components/courtvision/shareSlip";

/** Scheine-Bereich für Fußball, Eishockey und NFL – aufgebaut wie bei der NBA */

const C = {
  bg: "#110607", card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90",
  gold: "#e8b339", win: "#4fca83", loss: "#e5574f", open: "#a59c90",
};
const display: CSSProperties = { fontFamily: "var(--cv-font-display), 'Bebas Neue', Impact, sans-serif", letterSpacing: 0.5 };
const eyebrow: CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: 3, color: C.gold, textTransform: "uppercase" };
const euro = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const fmt = (n: number | null | undefined) => (n ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const statusColor = (s: SlipStatus) => (s === "gewonnen" ? C.win : s === "verloren" ? C.loss : C.open);
const dateText = (iso: string) => new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const number = (i: number) => `#${String(i).padStart(4, "0")}`;

type LegState = "hit" | "miss" | "open";
const legState = (s: SavedSportSlip, id: string): LegState => {
  const r = s.results?.[id];
  return r?.hit === true ? "hit" : r?.hit === false ? "miss" : "open";
};

function Ring({ pct, color }: { pct: number; color: string }) {
  const r = 52, c = 2 * Math.PI * r;
  return (
    <svg width="124" height="124" viewBox="0 0 124 124" aria-hidden="true">
      <circle cx="62" cy="62" r={r} fill="none" stroke="#2a2420" strokeWidth="12" />
      <circle cx="62" cy="62" r={r} fill="none" stroke={color} strokeWidth="12" strokeDasharray={`${(pct / 100) * c} ${c}`} strokeLinecap="round" transform="rotate(-90 62 62)" />
      <text x="62" y="62" textAnchor="middle" fill={C.text} style={{ ...display, fontSize: 30 }}>{pct}%</text>
      <text x="62" y="84" textAnchor="middle" fill={C.muted} fontSize="11">Treffer</text>
    </svg>
  );
}

function asText(s: SavedSportSlip, no: string) {
  const lines = s.legs.map((l) => {
    const st = legState(s, l.id);
    return `${st === "hit" ? "✅" : st === "miss" ? "❌" : "⏳"} ${l.matchLabel}: ${l.label}${l.odds ? ` @ ${fmt(l.odds)}` : ""}`;
  });
  return [`🧾 Schein ${no} · ${s.legs.length} Tipps · Quote ${fmt(s.totalOdds)}`, ...lines, `Einsatz ${euro(s.stake)}`].join("\n");
}

function SlipDetail({ s, no, onBack }: { s: SavedSportSlip; no: string; onBack: () => void }) {
  const slip = useSportSlip();
  const [shared, setShared] = useState("");
  const hits = s.legs.filter((l) => legState(s, l.id) === "hit").length;
  const decided = s.legs.filter((l) => legState(s, l.id) !== "open").length;
  const pct = decided ? Math.round((hits / s.legs.length) * 100) : 0;
  const color = statusColor(s.status);
  const missed = s.legs.filter((l) => legState(s, l.id) === "miss");
  const headline = s.status === "gewonnen" ? "✅ Gewonnen – alle Tipps getroffen"
    : s.status === "verloren" ? (hits === s.legs.length - missed.length && missed.length === 1 ? `💔 Knapp verloren – ${hits} von ${s.legs.length} getroffen` : `❌ Verloren – ${hits} von ${s.legs.length} getroffen`)
    : decided ? `⏳ Läuft – ${hits} von ${s.legs.length} schon getroffen` : "⏳ Noch offen";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={onBack} style={btn(false)}>← Zurück zu meinen Scheinen</button>
        <button type="button" onClick={async () => { const r = await shareText(asText(s, no)); setShared(r === "copied" ? "Kopiert." : "Geteilt."); }} style={btn(false)}>📤 Teilen</button>
      </div>
      {shared && <span style={{ color: C.win, fontWeight: 700 }}>{shared}</span>}

      <section style={{ ...panel, borderColor: color, boxShadow: `0 0 24px ${color}33` }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
          <div style={{ minWidth: 0 }}>
            <div style={eyebrow}>Schein-Auswertung</div>
            <div style={{ ...display, fontSize: 34, marginTop: 4 }}>SCHEIN {no}</div>
            <div style={{ color: C.muted, fontSize: 13 }}>{dateText(s.createdAt)} · {s.legs.length} Tipps</div>
            <div style={{ ...display, fontSize: 22, color, marginTop: 10 }}>{headline}</div>
          </div>
          <Ring pct={pct} color={color} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 14 }}>
          <Stat label="Einsatz" value={euro(s.stake)} />
          <Stat label="Gesamtquote" value={fmt(s.totalOdds)} />
          <Stat label={s.status === "gewonnen" ? "Gewinn" : "Möglicher Gewinn"} value={s.totalOdds ? euro(s.stake * s.totalOdds) : "–"}
            color={s.status === "gewonnen" ? C.win : undefined} strike={s.status === "verloren"} />
        </div>
      </section>

      {missed.length > 0 && (
        <section style={{ ...panel, borderColor: C.loss, background: "#2a0f10" }}>
          <div style={{ ...display, fontSize: 22, color: C.loss }}>Daran ist der Schein gescheitert</div>
          {missed.map((l) => (
            <div key={l.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 8, fontSize: 14 }}>
              <span><b>{l.label}</b> <span style={{ color: C.muted }}>· {l.matchLabel}</span></span>
              {s.results?.[l.id]?.text && <b style={{ color: C.loss, whiteSpace: "nowrap" }}>Ist {s.results[l.id]?.text}</b>}
            </div>
          ))}
        </section>
      )}

      <section style={panel}>
        <div style={eyebrow}>Alle Tipps</div>
        {s.legs.map((l) => {
          const st = legState(s, l.id);
          const r = s.results?.[l.id];
          const c = st === "hit" ? C.win : st === "miss" ? C.loss : C.muted;
          return (
            <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
              <span aria-label={st === "hit" ? "getroffen" : st === "miss" ? "nicht getroffen" : "offen"}
                style={{ width: 30, height: 30, borderRadius: 99, display: "grid", placeItems: "center", background: `${c}22`, color: c, fontWeight: 900, flexShrink: 0 }}>
                {st === "hit" ? "✓" : st === "miss" ? "✗" : "…"}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14, color: st === "open" ? C.text : c }}>{l.label}</div>
                <div style={{ fontSize: 12, color: C.muted }}>
                  {l.sport} · {l.matchLabel}{r?.score ? ` · Endstand ${r.score}` : ""}{r?.text ? ` · Ergebnis ${r.text}` : ""}
                  {!l.spec && st === "open" ? " · bitte von Hand werten" : ""}
                </div>
              </div>
              <div style={{ textAlign: "right", fontSize: 12, color: C.muted }}>
                {l.odds ? <b style={{ color: C.text, fontSize: 14 }}>{fmt(l.odds)}</b> : null}
                {l.rate !== undefined && <div>{l.rate} %</div>}
              </div>
            </div>
          );
        })}
      </section>

      <section style={panel}>
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>Status von Hand setzen (z. B. für eigene Tipps)</div>
        <div style={{ display: "flex", gap: 6 }}>
          {(["offen", "gewonnen", "verloren"] as const).map((st) => (
            <button type="button" key={st} onClick={() => slip.setStatus(s.id, st)}
              style={{ flex: 1, minHeight: 42, borderRadius: 10, border: `1px solid ${s.status === st ? statusColor(st) : C.border}`, background: s.status === st ? statusColor(st) : "transparent", color: s.status === st ? C.bg : C.text, fontWeight: 800, cursor: "pointer", textTransform: "capitalize" }}>{st}</button>
          ))}
          <button type="button" onClick={() => { slip.deleteSaved(s.id); onBack(); }} aria-label="Schein löschen"
            style={{ width: 46, minHeight: 42, borderRadius: 10, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer" }}>🗑</button>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, color, strike }: { label: string; value: string; color?: string; strike?: boolean }) {
  return (
    <div style={{ background: "#0d0a09", border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
      <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
      <div style={{ ...display, fontSize: 24, color: color ?? C.text, textDecoration: strike ? "line-through" : undefined, opacity: strike ? 0.6 : 1 }}>{value}</div>
    </div>
  );
}

const panel: CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 };
const btn = (on: boolean): CSSProperties => ({
  minHeight: 42, padding: "0 16px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent",
  color: on ? C.bg : C.gold, fontWeight: 800, fontSize: 14, cursor: "pointer",
});

export default function SportSlips() {
  useSportSettle();
  const slip = useSportSlip();
  const [filter, setFilter] = useState<"alle" | SlipStatus>("alle");
  const [openId, setOpenId] = useState<string | null>(null);
  const numbered = useMemo(() => slip.saved.map((s, i) => ({ s, no: number(slip.saved.length - i) })), [slip.saved]);
  const open = numbered.find((x) => x.s.id === openId);
  if (open) return <SlipDetail s={open.s} no={open.no} onBack={() => setOpenId(null)} />;

  const settled = slip.saved.filter((s) => s.status !== "offen");
  const won = settled.filter((s) => s.status === "gewonnen");
  const staked = settled.reduce((a, s) => a + s.stake, 0);
  const returned = won.reduce((a, s) => a + (s.totalOdds ? s.stake * s.totalOdds : 0), 0);
  const allLegs = slip.saved.flatMap((s) => s.legs.map((l) => legState(s, l.id))).filter((x) => x !== "open");
  const legHit = allLegs.length ? Math.round((allLegs.filter((x) => x === "hit").length / allLegs.length) * 100) : null;
  const list = numbered.filter((x) => filter === "alle" || x.s.status === filter);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section style={panel}>
        <div style={eyebrow}>Deine Bilanz</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8, marginTop: 10 }}>
          <Stat label="Scheine" value={`${slip.saved.length}`} />
          <Stat label="Gewonnen / Verloren" value={`${won.length} / ${settled.length - won.length}`} />
          <Stat label="Bilanz" value={euro(returned - staked)} color={returned - staked >= 0 ? C.win : C.loss} />
          <Stat label="Tipps getroffen" value={legHit === null ? "–" : `${legHit} %`} />
        </div>
      </section>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {(["alle", "offen", "gewonnen", "verloren"] as const).map((f) => (
          <button type="button" key={f} onClick={() => setFilter(f)} style={{ ...btn(filter === f), textTransform: "capitalize" }}>
            {f === "alle" ? `Alle ${slip.saved.length}` : `${f === "gewonnen" ? "✓ " : f === "verloren" ? "✗ " : ""}${f} ${slip.saved.filter((s) => s.status === f).length}`}
          </button>
        ))}
      </div>

      {list.length === 0 && <p style={{ color: C.muted, margin: 0 }}>{slip.saved.length ? "Keine Scheine in diesem Filter." : "Noch keine gespeicherten Scheine. Stell im Bereich „Kombis“ einen Schein zusammen und speichere ihn."}</p>}
      {list.map(({ s, no }) => {
        const color = statusColor(s.status);
        const hits = s.legs.filter((l) => legState(s, l.id) === "hit").length;
        return (
          <button type="button" key={s.id} onClick={() => setOpenId(s.id)}
            style={{ ...panel, padding: 14, textAlign: "left", cursor: "pointer", color: C.text, borderLeft: `4px solid ${color}`, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ ...display, fontSize: 24 }}>SCHEIN {no}</span>
              <span style={{ padding: "3px 10px", borderRadius: 99, background: `${color}22`, color, fontWeight: 800, fontSize: 12, textTransform: "capitalize" }}>{s.status}</span>
            </div>
            <div style={{ fontSize: 12, color: C.muted }}>{dateText(s.createdAt)} · {s.legs.length} Tipps · {hits} getroffen</div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {s.legs.map((l) => { const st = legState(s, l.id); return <span key={l.id} title={l.label} style={{ width: 22, height: 6, borderRadius: 3, background: st === "hit" ? C.win : st === "miss" ? C.loss : "#3a322a" }} />; })}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
              <span>Quote <b style={{ color: C.gold }}>{fmt(s.totalOdds)}</b> · Einsatz <b>{euro(s.stake)}</b></span>
              <span style={{ color: s.status === "gewonnen" ? C.win : C.muted }}>{s.totalOdds ? euro(s.stake * s.totalOdds) : ""}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
