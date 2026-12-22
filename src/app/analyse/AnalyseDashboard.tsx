"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ScanLine, Layers3, Ticket, Plus, Check, Upload } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { SlipScopeProvider, useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import SportKombi from "@/components/sport/SportKombi";
import SportSlips from "@/components/sport/SportSlips";
import { calculateBookmakerPlayerPick, normalCdf, projectedValue, type Pick as NbaPick } from "@/lib/nba/picks";
import type { DashboardData, NbaGame, PlayerProjection } from "@/lib/nba/types";

/**
 * Analyse: Screenshot vom Buchmacher (z. B. Betano „Punkte 19+ / 20+ …“) hochladen,
 * die App liest Spieler, Linien und Quoten aus und rechnet für jede Stufe die Chance
 * (Trefferquote letzte 15 Spiele + Modellprognose) und den Wert (Chance × Quote).
 */

type View = "analyse" | "combined" | "slips";
const NAV = [
  { id: "analyse" as const, label: "Analyse", icon: ScanLine },
  { id: "combined" as const, label: "Kombis", icon: Layers3 },
  { id: "slips" as const, label: "Scheine", icon: Ticket },
];
const TITLES = {
  analyse: { title: "Screenshot-Analyse", text: "Betano-Screenshot rein – Prozente für jede Linie raus." },
  combined: { title: "Kombi", text: "Deine gemeinsame Kombi (dieselbe wie bei den Top-Tipps)." },
  slips: { title: "Scheine", text: "Deine gespeicherten Scheine aus Top-Tipps und Analyse." },
};
const C = { card: "#180b0c", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", red: "#e23c3c", green: "#4fca83", orange: "#e7a04a", bg: "#110607" };

type Kind = "plus" | "over" | "under";
type RawLine = { kind: Kind; value: number; odds: number };
type RawPlayer = { name: string; team: string; lines: RawLine[] };
type Market = "PTS" | "REB" | "AST";
const MARKET_OF: Record<string, Market | undefined> = { points: "PTS", rebounds: "REB", assists: "AST" };
const MARKET_TEXT: Record<Market, string> = { PTS: "Punkte", REB: "Rebounds", AST: "Assists" };

type Row = {
  key: string; player: PlayerProjection; game: NbaGame; label: string; short: string;
  line: number; dir: "OVER" | "UNDER"; odds: number;
  chance: number; hit?: number; model: number; hits: number; games: number; value: number; pick: NbaPick; suspect: boolean;
};

/** Höchstens so viele Screenshots auf einmal (Gratis-Kontingent: ca. 100 Bildteile am Tag) */
const MAX_FILES = 12;

/* ---------- Bild vorbereiten: verkleinern und lange Screenshots teilen ---------- */
async function toChunks(file: File): Promise<string[]> {
  const url = URL.createObjectURL(file);
  try {
    // Erst als <img> laden, sonst über createImageBitmap (manche Android-WebViews)
    let img: HTMLImageElement | ImageBitmap;
    try {
      img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("Bildformat nicht lesbar")); i.src = url; });
    } catch (e) {
      if (typeof createImageBitmap !== "function") throw e;
      img = await createImageBitmap(file);
    }
    const nw = "naturalWidth" in img ? img.naturalWidth : img.width, nh = "naturalHeight" in img ? img.naturalHeight : img.height;
    if (!nw || !nh) throw new Error("Bild ist leer");
    const scale = Math.min(1, 720 / nw);
    const w = Math.round(nw * scale), h = Math.round(nh * scale);
    const MAX = 2400, OVERLAP = 140;
    const chunks: string[] = [];
    for (let y = 0; y < h; y += MAX - OVERLAP) {
      const ch = Math.min(MAX, h - y);
      const c = document.createElement("canvas");
      c.width = w; c.height = ch;
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("Zeichenfläche nicht verfügbar");
      ctx.drawImage(img, 0, y / scale, nw, ch / scale, 0, 0, w, ch);
      chunks.push(c.toDataURL("image/jpeg", 0.85));
      if (y + ch >= h) break;
    }
    return chunks;
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- Namen abgleichen ---------- */
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[.'’`-]/g, " ").replace(/\b(jr|sr|ii|iii|iv)\b/g, " ").replace(/\s+/g, " ").trim();

function findPlayer(name: string, pool: { p: PlayerProjection; game: NbaGame }[]) {
  const n = norm(name);
  const exact = pool.find((x) => norm(x.p.playerName) === n);
  if (exact) return exact;
  const parts = n.split(" "), last = parts[parts.length - 1], first = parts[0]?.[0];
  const byLast = pool.filter((x) => { const q = norm(x.p.playerName).split(" "); return q[q.length - 1] === last; });
  return byLast.find((x) => norm(x.p.playerName)[0] === first) ?? (byLast.length === 1 ? byLast[0] : undefined);
}

function std(xs: number[]) {
  if (xs.length < 2) return 0;
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Chance für eine Stufe: halb Trefferquote (letzte 15), halb Modell (Prognose ± Streuung) */
function rate(player: PlayerProjection, game: NbaGame, market: Market, l: RawLine): Row | null {
  const dir = l.kind === "under" ? "UNDER" : "OVER";
  const line = l.kind === "plus" ? Math.round(l.value) : l.kind === "over" ? Math.floor(l.value) + 1 : Math.ceil(l.value) - 1;
  if (line < 0) return null;
  const label = `${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`;
  const pick = calculateBookmakerPlayerPick(player, game.id, label, market, line, dir, l.odds);
  pick.id = `betano-${game.id}-${player.id}-${market}-${dir}-${line}`;
  pick.bookmaker = "Betano";
  const history = pick.recentValues ?? [];
  const mean = projectedValue(player, market);
  const base = market === "PTS" ? player.pointsSpread ?? std(history) : std(history);
  const extra = Math.max(0, (player.uncertaintyRange ?? 2) - 2) * (market === "PTS" ? 1 : 0.4);
  const sd = Math.max(market === "PTS" ? 2.5 : 1.2, Math.sqrt(base * base + extra * extra));
  const model = dir === "OVER" ? 1 - normalCdf((line - 0.5 - mean) / sd) : normalCdf((line + 0.5 - mean) / sd);
  const hit = history.length >= 5 ? pick.hitRate : undefined;
  let chance = hit === undefined ? model : 0.5 * hit + 0.5 * model;
  if (player.injury?.status === "OUT") chance = 0;
  const hits = Math.round((pick.hitRate ?? 0) * history.length);
  const short = l.kind === "plus" ? `${line}+` : `${dir === "OVER" ? "Über" : "Unter"} ${l.value.toLocaleString("de-DE")}`;
  return {
    key: pick.id, player, game, pick, line, dir, odds: l.odds, chance, hit, model, hits, games: history.length,
    value: chance * l.odds - 1, short,
    // Buchmacher liegen nie 40 Prozentpunkte neben dem Modell – dann wurde die Linie falsch gelesen
    suspect: Math.abs(model - 1 / l.odds) > 0.4,
    label: `${player.playerName} ${short} ${MARKET_TEXT[market]}`,
  };
}

/* ---------- Letzte Analyse im Browser behalten (auch nach App-Schließen) ---------- */
const STORE = "courtedge-analyse-v1";
const KEEP = 48 * 3600e3; // nach 2 Tagen sind die Spiele vorbei
type Stored = { raw: RawPlayer[]; market: string; at: number };
function loadStored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Stored | null;
    if (!s || !Array.isArray(s.raw) || Date.now() - s.at > KEEP) return null;
    return s;
  } catch { return null; }
}
function saveStored(s: Stored | null) {
  try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE); } catch { /* kein Speicher */ }
}

/** Spiel mit Logos und Anstoßzeit, z. B. „SAC @ ORL · Di 01:00“ */
const logo = (abbr: string) => `https://a.espncdn.com/i/teamlogos/nba/500/${abbr.toLowerCase()}.png`;
function GameLine({ game, team }: { game: NbaGame; team?: string }) {
  const t = game.date ? new Date(game.date) : null;
  const when = t ? t.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const side = (abbr: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontWeight: abbr === team ? 800 : 500, color: abbr === team ? C.text : C.muted }}>
      <img src={logo(abbr)} alt="" width={16} height={16} style={{ objectFit: "contain" }} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />{abbr}
    </span>
  );
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap", color: C.muted, fontSize: 13 }}>
      {side(game.awayTeam.abbreviation)}<span>@</span>{side(game.homeTeam.abbreviation)}{when ? <span>· {when}</span> : null}
    </span>
  );
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const colorOf = (c: number) => (c >= 0.8 ? C.green : c >= 0.65 ? C.gold : c >= 0.5 ? C.orange : C.red);

export default function AnalyseDashboard() {
  return <SlipScopeProvider scope="alle"><Analyse /></SlipScopeProvider>;
}

function Analyse() {
  const [view, setView] = useState<View>("analyse");
  const slip = useSportSlip("alle");
  const [nba, setNba] = useState<DashboardData | null | "error">(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [market, setMarket] = useState<string>("points");
  const [raw, setRaw] = useState<RawPlayer[]>([]);
  const [preview, setPreview] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // Gespeicherte Analyse beim Öffnen wiederherstellen
  useEffect(() => {
    const s = loadStored();
    if (s?.raw.length) { setRaw(s.raw); setMarket(MARKET_OF[s.market] ? s.market : "points"); setSavedAt(s.at); }
  }, []);
  const clear = () => { saveStored(null); setRaw([]); setPreview([]); setStatus(""); setSavedAt(null); };

  useEffect(() => {
    fetch("/api/dashboard", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setNba).catch(() => setNba("error"));
  }, []);

  async function analyse(files: FileList | null) {
    if (!files?.length || busy) return;
    setBusy(true); setStatus("");
    setPreview((old) => [...old, ...[...files].slice(0, MAX_FILES).map((f) => URL.createObjectURL(f))].slice(-24));
    // Neue Screenshots kommen zur bisherigen Analyse dazu (gleicher Spieler = Linien zusammengeführt)
    const found = new Map<string, RawPlayer>(raw.map((r) => [norm(r.name), { ...r, lines: [...r.lines] }]));
    const before = found.size;
    // Markt per Mehrheit (ein falsch gelesenes Bild kippt nichts); bisherige Analyse zählt mit
    const votes: Record<string, number> = {};
    if (raw.length && MARKET_OF[market]) votes[market] = 3;
    let mk = raw.length && MARKET_OF[market] ? market : "points";
    const vote = (m: string) => {
      if (!MARKET_OF[m]) return;
      votes[m] = (votes[m] ?? 0) + 1;
      mk = Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
    };
    const problems: string[] = [];
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 80);
    const merge = (data: any) => {
      if (data.market) vote(String(data.market));
      for (const t of data.teams ?? []) for (const p of t.players ?? []) {
        const k = norm(p.name);
        const cur: RawPlayer = found.get(k) ?? { name: p.name, team: t.team, lines: [] };
        for (const l of p.lines) if (!cur.lines.some((x) => x.kind === l.kind && x.value === l.value)) cur.lines.push(l);
        found.set(k, cur);
      }
      // Zwischenstand gleich anzeigen
      setMarket(mk); setRaw([...found.values()]);
    };
    /** Ein Bildstück an den Server schicken – bei Verbindungsfehler einmal neu versuchen */
    const send = async (image: string, label: string): Promise<"ok" | "limit" | "fail"> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), 90_000);
          const res = await fetch("/api/analyse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }), signal: ctrl.signal });
          window.clearTimeout(timer);
          const data = await res.json().catch(() => ({}));
          if (res.ok) { merge(data); return "ok"; }
          if (res.status === 429) { problems.push(data?.error ?? "Tageslimit erreicht"); return "limit"; }
          if (res.status < 500 || attempt) { problems.push(`${label}: ${data?.error ?? `Fehler ${res.status}`}`); return "fail"; }
        } catch (e) {
          if (attempt) { problems.push(`${label}: Verbindung abgebrochen (${why(e)})`); return "fail"; }
        }
      }
      return "fail";
    };
    try {
      const chunks: { image: string; label: string }[] = [];
      const list = [...files].slice(0, MAX_FILES);
      for (let f = 0; f < list.length; f++) {
        setStatus(`Bereite Bild ${f + 1} von ${list.length} vor …`);
        try {
          const parts = await toChunks(list[f]);
          parts.forEach((image, j) => chunks.push({ image, label: `Bild ${f + 1}${parts.length > 1 ? ` Teil ${j + 1}` : ""}` }));
        } catch (e) {
          problems.push(`Bild ${f + 1} ließ sich nicht öffnen (${why(e)})`);
        }
      }
      // Drei Stücke gleichzeitig auslesen
      let done = 0, stop = false;
      const queue = [...chunks];
      const worker = async () => {
        while (queue.length && !stop) {
          const c = queue.shift()!;
          setStatus(`Lese ${chunks.length > 1 ? `${done + 1} von ${chunks.length}` : "Bild"} … (ca. 20 Sekunden pro Bild)`);
          const r = await send(c.image, c.label);
          if (r === "limit") stop = true;
          done++;
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      setMarket(mk);
      setRaw([...found.values()]);
      if (files.length > MAX_FILES) problems.push(`nur die ersten ${MAX_FILES} Bilder gelesen`);
      if (found.size) { const at = Date.now(); saveStored({ raw: [...found.values()], market: mk, at }); setSavedAt(at); }
      const added = found.size - before;
      const head = found.size ? (before ? `${added} neue Spieler · insgesamt ${found.size}.` : `${found.size} Spieler erkannt.`) : chunks.length ? "Nichts erkannt." : "Kein Bild lesbar.";
      setStatus(problems.length ? `${head} Probleme: ${problems.slice(0, 3).join(" · ")}` : head);
    } catch (e) {
      setStatus(`Unerwarteter Fehler: ${why(e)}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const mkt = MARKET_OF[market];
  const { rows, missing, byPlayer } = useMemo(() => {
    const rows: Row[] = [], missing: string[] = [];
    const byPlayer = new Map<string, Row[]>();
    if (!nba || nba === "error" || !mkt) return { rows, missing: raw.map((r) => r.name), byPlayer };
    const games = new Map((nba.games ?? []).filter((g) => g.status !== "completed").map((g) => [g.id, g]));
    const pool = (nba.forecasts ?? []).flatMap((f) => { const game = games.get(f.gameId); return game ? f.playerProjections.map((p) => ({ p, game })) : []; })
      .sort((a, b) => Date.parse(a.game.date ?? "") - Date.parse(b.game.date ?? ""));
    for (const r of raw) {
      const hit = findPlayer(r.name, pool);
      if (!hit) { missing.push(r.name); continue; }
      const list = r.lines.map((l) => rate(hit.p, hit.game, mkt, l)).filter((x): x is Row => !!x).sort((a, b) => a.line - b.line);
      rows.push(...list);
      byPlayer.set(hit.p.playerName, list);
    }
    return { rows, missing, byPlayer };
  }, [nba, raw, mkt]);

  // Top-Tipps: je Spieler die sicherste Stufe mit Wert, sonst die sicherste überhaupt
  const top = useMemo(() => {
    const best: Row[] = [];
    for (const list of byPlayer.values()) {
      const ok = list.filter((r) => !r.suspect);
      const withValue = ok.filter((r) => r.value >= 0).sort((a, b) => b.chance - a.chance)[0];
      best.push(withValue ?? [...ok].sort((a, b) => b.chance - a.chance)[0]);
    }
    return best.filter(Boolean).sort((a, b) => b.chance - a.chance);
  }, [byPlayer]);

  const inSlip = (r: Row) => slip.legs.some((l) => l.id === `nba:${r.key}`);
  const add = (r: Row) => {
    const leg: SlipLeg = {
      id: `nba:${r.key}`, sport: "NBA", eventId: r.game.id, date: r.game.date ?? new Date().toISOString(),
      matchLabel: `${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation}`, label: r.label,
      rate: Math.round(r.chance * 100), odds: r.odds, playerId: r.player.id, nbaPick: r.pick,
    };
    slip.add(leg);
  };

  const AddBtn = ({ r }: { r: Row }) => {
    const on = inSlip(r);
    return (
      <button type="button" onClick={() => !on && add(r)} aria-label={on ? "Im Schein" : "Zur Kombi hinzufügen"}
        style={{ width: 40, height: 40, flex: "0 0 auto", borderRadius: 999, border: `1px solid ${on ? C.green : C.border}`, background: on ? "rgba(79,202,131,.12)" : "transparent", color: on ? C.green : C.text, display: "grid", placeItems: "center", cursor: on ? "default" : "pointer" }}>
        {on ? <Check size={18} /> : <Plus size={18} />}
      </button>
    );
  };

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 } as const;

  return (
    <SportShell sport="analyse" sportName="Analyse" nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={raw.length ? `${raw.length} Spieler` : "Screenshot"}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {view === "combined" && <SportKombi onSaved={() => setView("slips")} introText="Gemeinsame Kombi aus Top-Tipps und Analyse – hinzufügen mit „+“." />}
        {view === "slips" && <SportSlips onRestored={() => setView("combined")} />}

        {view === "analyse" && <>
          <section style={{ padding: "6px 2px" }}>
            <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>SCREENSHOT-ANALYSE</div>
            <h1 style={{ margin: "4px 0", fontSize: 40, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Analyse</h1>
            <p style={{ margin: 0, color: C.muted }}>Mach in der Betano-App einen Screenshot von den Spieler-Punkten (z. B. „19+ · 1.55“) und lade ihn hier hoch. Für jede Linie siehst du die Chance und ob sich die Quote lohnt.</p>
          </section>

          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
            <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => analyse(e.target.files)} />
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              style={{ minHeight: 56, borderRadius: 14, border: `1px solid ${C.gold}`, background: busy ? "transparent" : C.gold, color: busy ? C.gold : C.bg, fontWeight: 800, fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: busy ? "wait" : "pointer" }}>
              <Upload size={20} /> {busy ? "Wird ausgelesen …" : raw.length ? "Weitere Screenshots hinzufügen" : "Screenshot auswählen"}
            </button>
            <span style={{ color: C.muted, fontSize: 13 }}>Bis zu {MAX_FILES} Bilder auf einmal · weitere Screenshots kommen dazu · NBA Punkte, Rebounds oder Assists</span>
            {savedAt && !busy && raw.length > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, color: C.muted, fontSize: 13 }}>
                <span>Gespeichert: {new Date(savedAt).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · {raw.length} Spieler</span>
                <button type="button" onClick={clear} style={{ minHeight: 34, padding: "0 12px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.red, fontWeight: 700, cursor: "pointer" }}>Löschen</button>
              </div>
            )}
            {status && <div style={{ color: busy ? C.gold : C.text, fontWeight: 700 }}>{status}</div>}
            {preview.length > 0 && (
              <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
                {preview.map((src) => <img key={src} src={src} alt="Screenshot" style={{ height: 90, borderRadius: 8, border: `1px solid ${C.border}` }} />)}
              </div>
            )}
          </section>

          {raw.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ color: C.muted, fontSize: 13 }}>Markt:</span>
              {(["points", "rebounds", "assists"] as const).map((m) => {
                const on = market === m;
                return (
                  <button key={m} type="button" onClick={() => {
                    setMarket(m);
                    if (savedAt) saveStored({ raw, market: m, at: savedAt });
                  }} style={{ minHeight: 36, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 700, cursor: "pointer" }}>
                    {MARKET_TEXT[MARKET_OF[m]!]}
                  </button>
                );
              })}
            </div>
          )}
          {raw.length > 0 && !mkt && (
            <section style={card}><strong style={{ color: C.orange }}>Dieser Markt wird noch nicht ausgewertet.</strong><p style={{ margin: "6px 0 0", color: C.muted }}>Bisher gehen Punkte, Rebounds und Assists.</p></section>
          )}
          {raw.length > 0 && nba === "error" && <section style={card}><strong style={{ color: C.red }}>NBA-Daten konnten nicht geladen werden.</strong></section>}

          {top.length > 0 && (
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 24 }}>Top-Tipps aus dem Screenshot</h2>
                <span style={{ color: C.muted, fontSize: 13 }}>{mkt ? MARKET_TEXT[mkt] : ""}</span>
              </div>
              <p style={{ margin: "0 0 6px", color: C.muted, fontSize: 13 }}>Je Spieler die sicherste Linie, bei der sich die Quote lohnt (Chance × Quote über 1).</p>
              {top.map((r, i) => (
                <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                  <div style={{ width: 54, textAlign: "center", fontSize: 24, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: colorOf(r.chance) }}>{r.label}</div>
                    <GameLine game={r.game} team={r.player.teamAbbreviation} />
                    <div style={{ color: C.muted, fontSize: 13 }}>
                      Quote {r.odds.toFixed(2).replace(".", ",")} · {r.games ? `${r.hits}/${r.games} zuletzt` : "wenig Daten"} · Prognose {projectedValue(r.player, mkt!).toFixed(1).replace(".", ",")}
                      {" · "}<span style={{ color: r.value >= 0 ? C.green : C.red }}>{r.value >= 0 ? `Wert +${Math.round(r.value * 100)} %` : "Quote zu niedrig"}</span>
                      {r.player.injury && r.player.injury.status !== "AVAILABLE" ? <span style={{ color: C.red }}> · {r.player.injury.status}</span> : null}
                    </div>
                  </div>
                  <AddBtn r={r} />
                </div>
              ))}
            </section>
          )}

          {[...byPlayer.entries()].map(([name, list]) => {
            const p = list[0]?.player;
            if (!p) return null;
            return (
              <section key={name} style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ fontSize: 20 }}>{name}</strong>
                  <GameLine game={list[0].game} team={p.teamAbbreviation} />
                </div>
                <div style={{ color: C.muted, fontSize: 13 }}>
                  Prognose {projectedValue(p, mkt!).toFixed(1).replace(".", ",")} · Letzte Spiele: {(list[0].pick.recentValues ?? []).slice(0, 10).join(" · ") || "–"}
                  {p.injury && p.injury.status !== "AVAILABLE" ? <span style={{ color: C.red }}> · {p.injury.status}{p.injury.reason ? ` (${p.injury.reason})` : ""}</span> : null}
                </div>
                {list.map((r) => (
                  <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
                    <div style={{ width: 70, fontWeight: 800, fontSize: 18 }}>{r.short}</div>
                    <div style={{ width: 54, color: C.gold, fontWeight: 700 }}>{r.odds.toFixed(2).replace(".", ",")}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {r.suspect
                        ? <div style={{ fontWeight: 800, color: C.orange }}>⚠ evtl. falsch gelesen</div>
                        : <div style={{ fontWeight: 800, color: colorOf(r.chance) }}>{pct(r.chance)}</div>}
                      <div style={{ color: C.muted, fontSize: 12 }}>
                        {r.games ? `${r.hits}/${r.games} · ` : ""}Modell {pct(r.model)} · <span style={{ color: r.value >= 0 ? C.green : C.red }}>{r.value >= 0 ? `+${Math.round(r.value * 100)} %` : `${Math.round(r.value * 100)} %`}</span>
                      </div>
                    </div>
                    <AddBtn r={r} />
                  </div>
                ))}
              </section>
            );
          })}

          {missing.length > 0 && mkt && nba && nba !== "error" && (
            <section style={card}>
              <strong style={{ color: C.orange }}>Nicht zugeordnet ({missing.length})</strong>
              <p style={{ margin: "6px 0 0", color: C.muted }}>{missing.join(", ")} – kein anstehendes Spiel in den NBA-Daten gefunden.</p>
            </section>
          )}

          {rows.length > 0 && (
            <p style={{ color: C.muted, fontSize: 12, margin: 0 }}>Chance = halb Trefferquote der letzten 15 Spiele, halb Modellprognose. Wert = Chance × Quote − 1 (positiv heißt: Quote ist höher als sie laut Modell sein müsste). Keine Garantie · 18+.</p>
          )}
        </>}
      </div>
    </SportShell>
  );
}
