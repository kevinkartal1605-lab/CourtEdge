"use client";

import { toChunks } from "@/lib/analyse/image";
import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScanLine, Layers3, Ticket, Plus, Check, Upload } from "lucide-react";
import SportShell from "@/components/sport/SportShell";
import { SlipScopeProvider, useSportSlip, type SlipLeg } from "@/components/sport/useSportSlip";
import SportKombi from "@/components/sport/SportKombi";
import SportSlips from "@/components/sport/SportSlips";
import type { DashboardData, NbaGame } from "@/lib/nba/types";
import KombiSuggest, { type KombiCand } from "./KombiSuggest";
import BetanoUs from "./BetanoUs";
import { rateBetano, bestOf, betanoGameTips } from "@/lib/nba/betanoTips";
import { findBetanoGame } from "@/lib/nba/betano";
import { saveGameTips } from "@/lib/nba/tipsMemory";
import BetanoEuro from "./BetanoEuro";
import ScreenshotEuro from "./ScreenshotEuro";
import { useOpen, FoldHead, useMinOdds, MinOddsChips } from "./Fold";
import type { BEvent } from "@/app/bb-eu/BbEuDashboard";
import BetanoFootball, { FOOT_LEAGUES, type FootEvent, type Fixtures } from "./BetanoFootball";
import { MARKETS, PERIODS, PLAYER_MARKETS, itemKey, rateItems, type Item, type PeriodKey, type Row } from "@/lib/analyse/nba";
import { TipAnalysis } from "@/components/courtvision/TipAnalysis";

/**
 * Analyse: Screenshot vom Buchmacher (z. B. Betano „Punkte 19+ / 20+ …“) hochladen,
 * die App liest Spieler-/Spiel-Märkte, Linien und Quoten aus und rechnet für jede Linie
 * die Chance (Trefferquote letzte 15 Spiele + Modellprognose) und den Wert (Chance × Quote).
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

/** Höchstens so viele Screenshots auf einmal (Gratis-Kontingent: ca. 100 Bildteile am Tag) */
const MAX_FILES = 12;

/* ---------- Letzte Analyse im Browser behalten (auch nach App-Schließen) ---------- */
const STORE = "courtedge-analyse-v2";
const OLD_STORE = "courtedge-analyse-v1";
const KEEP = 48 * 3600e3; // nach 2 Tagen sind die Spiele vorbei
type Stored = { items: Item[]; at: number };
function loadStored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Stored | null;
    if (s && Array.isArray(s.items) && Date.now() - s.at <= KEEP) return s;
    // altes Format (nur Spieler + ein Markt) übernehmen
    const o = JSON.parse(localStorage.getItem(OLD_STORE) ?? "null") as { raw: { name: string; team: string; lines: Item["lines"] }[]; market: string; at: number } | null;
    if (o && Array.isArray(o.raw) && Date.now() - o.at <= KEEP) {
      const market = ["points", "rebounds", "assists"].includes(o.market) ? o.market : "points";
      return { at: o.at, items: o.raw.map((r) => ({ type: "player", market, name: r.name, team: r.team, lines: r.lines })) };
    }
  } catch { /* kaputt */ }
  return null;
}
function saveStored(s: Stored | null) {
  try {
    localStorage.removeItem(OLD_STORE);
    if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE);
  } catch { /* kein Speicher */ }
}

/** Einträge zusammenführen: gleicher Spieler/Markt = Linien vereinen */
function mergeItems(base: Item[], add: Item[]): Item[] {
  const map = new Map(base.map((i) => [itemKey(i), { ...i, lines: [...i.lines] }]));
  for (const i of add) {
    const k = itemKey(i), cur = map.get(k);
    if (!cur) { map.set(k, { ...i, lines: [...i.lines] }); continue; }
    for (const l of i.lines) if (!cur.lines.some((x) => x.kind === l.kind && x.value === l.value)) cur.lines.push(l);
    if (!cur.match && i.match) cur.match = i.match;
  }
  return [...map.values()];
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
const odd = (o: number) => o.toFixed(2).replace(".", ",");
const SPORT_TEXT: Record<string, string> = { football: "Fußball", hockey: "Eishockey", american_football: "NFL", other: "diese Sportart" };

/* ---------- Betano-Spielerwetten (Knopf → GitHub-Job → Apify → KV) ---------- */
/** Markt-Knöpfe je Abschnitt */
const marketsFor = (pk: "all" | PeriodKey) => pk === "all"
  ? ["points", "dd", "td", "most_points", "most_reb", "most_ast", "winner", "handicap", "total", "team_total"]
  : ["winner", "result", "handicap", "total", "team_total"].map((k) => `${pk}_${k}`);
type BetanoProp = { type?: "player" | "game"; player?: string; team: string; market: string; kind: Item["lines"][number]["kind"]; value: number; odds: number };
type BetanoData = { at: number; lookups?: number; error?: string; leagueAt?: Record<string, number>; gameLoaded?: { league: string; home: string; away: string; found: boolean }; gamesLoaded?: { league: string; home: string; away: string; found: boolean }[]; events: { league?: string; sport?: string; id: string; home: string; away: string; start: string; props: BetanoProp[] }[] };

/** Ligen fürs Betano-Laden – nur angekreuzte werden abgefragt (je Liga 1 + 1 pro Spiel Abfragen) */
const BASKET_LEAGUES = [
  { id: "nba", label: "NBA" },
  { id: "el", label: "Euroleague" },
  { id: "ec", label: "Eurocup" },
  { id: "bbl", label: "BBL" },
  { id: "nbl", label: "NBL (AUS)" },
  { id: "lba", label: "Lega A (ITA)" },
  { id: "gbl", label: "GBL (GRE)" },
  { id: "ncaa", label: "NCAA (USA)" },
];
const US_LEAGUES = [
  { id: "nhl", label: "NHL" },
  { id: "del", label: "DEL" },
  { id: "nfl", label: "NFL" },
];
const LEAGUES: { id: string; label: string }[] = [...BASKET_LEAGUES, ...US_LEAGUES, ...FOOT_LEAGUES];
const LOOKUP_CENT = 0.4;


/** "Denver" + "Nuggets" → "Denver Nuggets", aber "Denver" + "Denver Nuggets" nicht doppelt */
const fullTeam = (t: { city?: string; name: string }) => (!t.city || t.name.startsWith(t.city) ? t.name : `${t.city} ${t.name}`);

export default function AnalyseDashboard() {
  return <SlipScopeProvider scope="alle"><Analyse /></SlipScopeProvider>;
}

function Analyse() {
  const [view, setView] = useState<View>("analyse");
  useBackNavigation("analyse-view", view, setView, "analyse");
  // Tipp-Analyse (Karte mit „Warum?“) für einen NBA-Spielertipp
  const [tipKey, setTipKey] = useState("");
  useBackNavigation("analyse-tip", tipKey, setTipKey, "");
  const slip = useSportSlip("alle");
  const [nba, setNba] = useState<DashboardData | null | "error">(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [preview, setPreview] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const input = useRef<HTMLInputElement>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [betano, setBetanoRaw] = useState<BetanoData | null>(null);
  // Schon gespielte Spiele raus (älter als 4 Std. nach Anpfiff) – sonst landen Linien von gestern
  // über den Spielernamen beim heutigen Spiel desselben Teams
  // Fehler beim letzten Laden blendet die Linien nicht aus – der alte Stand bleibt sichtbar
  const setBetano = (d: BetanoData | null) => setBetanoRaw(d && Array.isArray(d.events)
    ? { ...d, events: d.events.filter((e) => { const t = Date.parse(String(e.start ?? "")); return !t || t > Date.now() - 4 * 3600e3; }) }
    : d);
  const [betanoBusy, setBetanoBusy] = useState(false);
  const [leagueSel, setLeagueSel] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("courtedge-betano-leagues") ?? "null"); if (Array.isArray(v) && v.length) return v; } catch { /* egal */ }
    return ["nba"];
  });
  const toggleLeague = (id: string) => setLeagueSel((cur) => {
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try { localStorage.setItem("courtedge-betano-leagues", JSON.stringify(next)); } catch { /* egal */ }
    return next;
  });
  const [euroCounts, setEuroCounts] = useState<Record<string, number>>({});
  const folds = { basket: useOpen("grp-basket"), us: useOpen("grp-us"), foot: useOpen("grp-foot", false), nba: useOpen("res-nba") };
  type OneGame = { league: string; home: string; away: string; date: string };
  const [euroGames, setEuroGames] = useState<Record<string, OneGame[]>>({});
  const [loadMode, setLoadMode] = useState<"ligen" | "spiel">("ligen");
  const [oneLeague, setOneLeague] = useState("nba");
  const [oneGames, setOneGames] = useState<string[]>([]);
  const gameKey = (g: OneGame) => `${g.league}|${g.home}|${g.away}|${g.date}`;
  // NCAA-Daten (groß) nur holen, wenn NCAA gewählt ist
  const wantNcaa = leagueSel.includes("ncaa") || oneLeague === "ncaa";
  useEffect(() => {
    // Spiele der nächsten 24 h in Euroleague/Eurocup (kostenlos) – nur für die Kostenschätzung
    fetch(wantNcaa ? "/api/bbeu?with=ncaa" : "/api/bbeu").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d?.comps) return;
      const within = (list: { date: string }[], h: number) => list.filter((g) => { const t = Date.parse(g.date); return t > Date.now() - 3 * 3600e3 && t < Date.now() + h * 3600e3; }).length;
      const soon = (list: { date: string }[] = []) => within(list, 48);
      setEuroCounts({ el: soon(d.comps.E?.upcoming), ec: soon(d.comps.U?.upcoming), bbl: soon(d.comps.B?.upcoming), nbl: soon(d.comps.N?.upcoming), lba: soon(d.comps.I?.upcoming), gbl: soon(d.comps.G?.upcoming), ncaa: within(d.comps.C?.upcoming ?? [], 30) });
      const list = (cid: string, lg: string): OneGame[] => (d.comps[cid]?.upcoming ?? []).map((g: { home: string; away: string; date: string }) => ({
        league: lg, home: d.comps[cid].teams[g.home]?.name ?? g.home, away: d.comps[cid].teams[g.away]?.name ?? g.away, date: g.date }));
      setEuroGames({ el: list("E", "el"), ec: list("U", "ec"), bbl: list("B", "bbl"), nbl: list("N", "nbl"), lba: list("I", "lba"), gbl: list("G", "gbl"), ncaa: list("C", "ncaa") });
    }).catch(() => {});
  }, [wantNcaa]);
  const [fixtures, setFixtures] = useState<Fixtures | null>(null);
  const [usFix, setUsFix] = useState<{ nhl?: Fixtures; nfl?: Fixtures }>({});
  useEffect(() => {
    for (const sp of ["nhl", "nfl"] as const)
      fetch(`/api/football-fixtures?sport=${sp}`).then((r) => (r.ok ? r.json() : null)).then((d) => d?.games && setUsFix((o) => ({ ...o, [sp]: d }))).catch(() => {});
  }, []);
  useEffect(() => {
    // Fußballspiele der nächsten Tage (kostenlos) – Kostenschätzung und Abgleich der Betano-Linien
    fetch("/api/football-fixtures").then((r) => (r.ok ? r.json() : null)).then((d) => d?.games && setFixtures(d)).catch(() => {});
  }, []);
  const [betanoMsg, setBetanoMsg] = useState("");
  const [betanoAll, setBetanoAll] = useState(false);
  const [minOdds, setMinOdds] = useMinOdds();
  const [betanoMarket, setBetanoMarket] = useState<string>("points");
  // Abschnitt: ganzes Spiel oder Viertel/Halbzeit (Betano-Viertelwetten)
  const [betanoPeriod, setBetanoPeriod] = useState<"all" | PeriodKey>("all");
  const [betanoGame, setBetanoGame] = useState<string>("alle");
  const [usage, setUsage] = useState<{ loads: number; lookups: number; apifyUsd?: number; apifyLimitUsd?: number } | null>(null);

  // Letzten Betano-Stand anzeigen (kostenlos, keine neue Abfrage) – läuft gerade ein Abruf, weiter warten
  const pollBetano = async (since: number) => {
    setBetanoBusy(true); setBetanoMsg("Lade Betano-Spielerwetten … (ca. 1 Minute)");
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, i ? 6000 : 3000));
      try {
        const r = await fetch("/api/betano-props", { cache: "no-store" }).then((x) => x.json());
        if (r?.usage) setUsage(r.usage);
        if (r?.data && r.data.at >= since) {
          setBetano(r.data);
          const gls: { home: string; away: string; found: boolean }[] = r.data.gamesLoaded ?? (r.data.gameLoaded ? [r.data.gameLoaded] : []);
          const ok = gls.filter((g) => g.found), miss = gls.filter((g) => !g.found);
          setBetanoMsg(r.data.error ? `Betano gerade nicht erreichbar (${r.data.error}) – der alte Stand bleibt. Probier es in ein paar Minuten nochmal.`
            : gls.length ? [ok.length ? `${ok.length === 1 ? `${ok[0].home} – ${ok[0].away}` : `${ok.length} Spiele`} geladen – siehe unten.` : "", miss.length ? `Bei Betano (noch) nicht im Angebot: ${miss.map((g) => `${g.home} – ${g.away}`).join(", ")}.` : ""].filter(Boolean).join(" ") : "");
          setBetanoBusy(false);
          return;
        }
      } catch { /* weiter warten */ }
    }
    setBetanoBusy(false); setBetanoMsg("Hat zu lange gedauert – bitte später nochmal schauen.");
  };
  useEffect(() => {
    fetch("/api/betano-props", { cache: "no-store" }).then((x) => x.json()).then((r) => {
      if (r?.usage) setUsage(r.usage);
      if (r?.data && Date.now() - r.data.at < 24 * 3600e3) setBetano(r.data);
      if (r?.loading && r.requestedAt) void pollBetano(r.requestedAt);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Alle anstehenden Spiele je Liga (kostenlose Quellen) – für „Nur ein Spiel laden“ */
  const gameOptions = useMemo(() => {
    const now = Date.now();
    const out: OneGame[] = [];
    if (nba && nba !== "error") for (const g of nba.games ?? []) if (g.status !== "completed" && g.date) out.push({ league: "nba", home: fullTeam(g.homeTeam), away: fullTeam(g.awayTeam), date: g.date });
    for (const lg of ["el", "ec", "bbl", "nbl", "lba", "gbl", "ncaa"]) out.push(...(euroGames[lg] ?? []));
    for (const [lg, f] of [["nhl", usFix.nhl], ["nfl", usFix.nfl]] as const) for (const g of f?.games ?? []) out.push({ league: lg, home: g.h, away: g.a, date: g.d });
    for (const l of FOOT_LEAGUES) for (const g of fixtures?.games ?? []) if (g.l === l.espn) out.push({ league: l.id, home: g.h, away: g.a, date: g.d });
    return out.filter((g) => { const t = Date.parse(g.date); return t > now - 2 * 3600e3 && t < now + 6 * 86400e3; }).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  }, [nba, euroGames, usFix, fixtures]);

  const loadBetano = async () => {
    if (betanoBusy) return;
    setBetanoMsg("");
    try {
      const picked = loadMode === "spiel" ? gameOptions.filter((g) => oneGames.includes(gameKey(g))) : [];
      if (loadMode === "spiel" && !picked.length) { setBetanoMsg("Bitte mindestens ein Spiel ankreuzen."); return; }
      if (loadMode === "ligen" && !leagueSel.length) { setBetanoMsg("Bitte mindestens eine Liga ankreuzen."); return; }
      const res = await fetch("/api/betano-props", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(picked.length ? { games: picked.map((g) => ({ league: g.league, home: g.home, away: g.away, date: g.date })) } : { leagues: leagueSel }) });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) { setBetanoMsg(r?.error ?? `Fehler ${res.status}`); return; }
      if (r.status === "fresh" && r.data) { setBetano(r.data); setBetanoMsg("Gerade erst geladen – das ist der aktuelle Stand."); return; }
      void pollBetano(r.requestedAt ?? Date.now());
    } catch { setBetanoMsg("Keine Verbindung."); }
  };

  // Gespeicherte Analyse beim Öffnen wiederherstellen
  useEffect(() => {
    const s = loadStored();
    if (s?.items.length) { setItems(s.items); setSavedAt(s.at); }
  }, []);
  const store = (list: Item[]) => { const at = Date.now(); saveStored({ items: list, at }); setSavedAt(at); };
  const clear = () => { saveStored(null); setItems([]); setPreview([]); setStatus(""); setSavedAt(null); };

  useEffect(() => {
    fetch("/api/dashboard", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setNba).catch(() => setNba("error"));
  }, []);

  /** Markt eines Spieler-Eintrags umstellen (falls die KI den Abschnitt falsch gelesen hat) */
  const changeMarket = (key: string, market: string) => {
    const it = items.find((i) => itemKey(i) === key);
    if (!it) return;
    const next = mergeItems(items.filter((i) => itemKey(i) !== key), [{ ...it, market }]);
    setItems(next); store(next);
  };

  async function analyse(files: FileList | null) {
    if (!files?.length || busy) return;
    setBusy(true); setStatus("");
    setPreview((old) => [...old, ...[...files].slice(0, MAX_FILES).map((f) => URL.createObjectURL(f))].slice(-24));
    // Neue Screenshots kommen zur bisherigen Analyse dazu
    let all = items;
    const before = all.length;
    const problems: string[] = [];
    const otherSports = new Set<string>();
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 80);
    const merge = (data: any) => {
      const sport = String(data?.sport ?? "basketball");
      if (sport !== "basketball") { otherSports.add(sport); return; }
      const match = String(data?.match ?? "");
      const got: Item[] = (data?.items ?? []).map((i: Item) => ({ ...i, match: i.type === "game" ? match || undefined : undefined }));
      all = mergeItems(all, got);
      setItems(all); // Zwischenstand gleich anzeigen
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
      setItems(all);
      if (files.length > MAX_FILES) problems.push(`nur die ersten ${MAX_FILES} Bilder gelesen`);
      if (otherSports.size) problems.push(`${[...otherSports].map((x) => SPORT_TEXT[x] ?? x).join(", ")} kann die Analyse noch nicht (nur Basketball: NBA, Euroleague, Eurocup, BBL, NBL)`);
      if (all.length) store(all);
      const added = all.length - before;
      const head = all.length ? (before ? `${added} neue Märkte · insgesamt ${all.length}.` : `${all.length} Märkte erkannt.`) : chunks.length ? "Nichts erkannt." : "Kein Bild lesbar.";
      setStatus(problems.length ? `${head} Hinweise: ${problems.slice(0, 3).join(" · ")}` : head);
    } catch (e) {
      setStatus(`Unerwarteter Fehler: ${why(e)}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const [euroFound, setEuroFound] = useState<string[]>([]);
  const onEuroFound = useCallback((names: string[]) => setEuroFound((old) => (old.join("|") === names.join("|") ? old : names)), []);
  const { rows, missing: missingAll } = useMemo(
    () => (nba && nba !== "error" ? rateItems(items, nba) : { rows: [] as Row[], missing: [] as string[] }),
    [nba, items],
  );
  // Spieler ohne NBA-Treffer: in Euroleague/Eurocup suchen
  const euroItems = useMemo(() => items.filter((i) => i.type === "player" && missingAll.includes(i.name)), [items, missingAll]);
  const missing = missingAll.filter((m) => !euroFound.includes(m));

  // Pro Eintrag (Spieler+Markt bzw. Spiel-Markt) die Zeilen sammeln, nach Spielzeit sortiert
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) map.set(r.itemKey, [...(map.get(r.itemKey) ?? []), r]);
    return [...map.values()].map((list) => list.sort((a, b) => a.pick.line - b.pick.line || b.chance - a.chance))
      .sort((a, b) => Date.parse(a[0].game.date ?? "") - Date.parse(b[0].game.date ?? "") || a[0].game.id.localeCompare(b[0].game.id) || a[0].subject.localeCompare(b[0].subject));
  }, [rows]);

  // Top-Tipps: je Eintrag die sicherste Linie mit Wert, sonst die sicherste überhaupt (ohne Lesefehler)
  const top = useMemo(() => groups.map((list) => {
    const ok = list.filter((r) => !r.suspect && r.chance > 0);
    return ok.filter((r) => r.value >= 0).sort((a, b) => b.chance - a.chance)[0] ?? [...ok].sort((a, b) => b.chance - a.chance)[0];
  }).filter((r): r is Row => !!r).sort((a, b) => b.chance - a.chance), [groups]);

  // Betano: jede Linie bewertet, nach Chance sortiert (ohne Lesefehler-Verdacht und Ausfälle)
  const betanoRows = useMemo(() => {
    if (!nba || nba === "error" || !betano) return { best: [] as Row[], all: [] as Row[], missing: [] as string[] };
    const r = rateBetano(betano.events, nba);
    if (minOdds <= 1) return r;
    // Mindestquote: je Spieler die beste Linie AB dieser Quote (z. B. höhere Punkte-Stufe)
    const all = r.all.filter((x) => x.odds >= minOdds);
    return { ...r, all, best: bestOf(all) };
  }, [nba, betano, minOdds]);

  const inSlip = (r: Row) => slip.legs.some((l) => l.id === `nba:${r.key}`);
  const nbaLeg = (r: Row): SlipLeg => ({
    id: `nba:${r.key}`, sport: "NBA", eventId: r.game.id, date: r.game.date ?? new Date().toISOString(),
    matchLabel: `${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation}`, label: r.label,
    rate: Math.round(r.chance * 100), odds: r.odds, playerId: r.pick.playerId, nbaPick: r.pick,
  });
  // Kombi-Vorschlag: Tipps aller Sportarten sammeln (NBA hier, die anderen melden ihre Listen)
  const [otherCands, setOtherCands] = useState<Record<string, KombiCand[]>>({});
  // „Beste Tipps zum Spiel“ für jedes geladene NBA-Spiel merken – damit sie nach dem Spiel noch auswertbar sind
  useEffect(() => {
    if (!betano || !nba || nba === "error") return;
    for (const g of nba.games) {
      if (g.status === "completed") continue;
      const ev = findBetanoGame(betano as never, g.homeTeam, g.awayTeam);
      if (ev) saveGameTips(g.id, betanoGameTips(ev as never, g, nba.forecasts, nba.teamStats ?? []));
    }
  }, [betano, nba]);
  // nur aktualisieren, wenn sich die Tipps wirklich geändert haben – sonst Render-Schleife
  const candsFrom = (src: string) => (c: KombiCand[]) => setOtherCands((prev) => {
    const sig = (l?: KombiCand[]) => (l ?? []).map((x) => `${x.key}:${x.odds}:${x.chance}`).join("|");
    return sig(prev[src]) === sig(c) ? prev : { ...prev, [src]: c };
  });
  // gefilterte Spiel-Listen fest halten (neues Array bei jedem Render löste ständig Neuberechnungen aus)
  const evEuro = useMemo(() => (betano?.events ?? []).filter((e) => ["el", "ec", "bbl", "nbl", "lba", "gbl", "ncaa"].includes(e.league ?? "")) as unknown as BEvent[], [betano]);
  const evHockey = useMemo(() => (betano?.events ?? []).filter((e) => e.sport === "hockey") as unknown as FootEvent[], [betano]);
  const evNfl = useMemo(() => (betano?.events ?? []).filter((e) => e.sport === "nfl") as unknown as FootEvent[], [betano]);
  const evFoot = useMemo(() => (betano?.events ?? []).filter((e) => e.sport === "football") as unknown as FootEvent[], [betano]);
  const kombiCands = useMemo(() => [
    ...betanoRows.best.map((r) => ({ key: `nba:${r.key}`, eventId: r.game.id, sport: "NBA", label: r.label, match: `${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation}`, odds: r.odds, chance: r.chance, leg: nbaLeg(r), player: r.pick.type === "Spieler" })),
    ...Object.values(otherCands).flat(),
    // „Quote ab“ gilt für alle Sportarten im Kombi-Vorschlag (manche Listen melden ihre Tipps ungefiltert)
  ].filter((c) => minOdds <= 1 || c.odds >= minOdds), [betanoRows, otherCands, minOdds]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (r: Row) => {
    const leg: SlipLeg = {
      id: `nba:${r.key}`, sport: "NBA", eventId: r.game.id, date: r.game.date ?? new Date().toISOString(),
      matchLabel: `${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation}`, label: r.label,
      rate: Math.round(r.chance * 100), odds: r.odds, playerId: r.pick.playerId, nbaPick: r.pick,
    };
    slip.add(leg);
  };

  const tipLabel = (r: Row, size: number) => {
    // „Meiste … im Spiel“ hat (noch) keine Tipp-Analyse-Karte
    const can = (r.pick.type === "Spieler" && !!r.pick.playerId && !r.market.startsWith("most_"))
      || (["winner", "handicap", "team_total", "total", "result"].includes(r.market.replace(/^(q[1-4]|h[12])_/, "")) && !r.pick.draw);
    return (
      <div role={can ? "button" : undefined} onClick={can ? () => setTipKey(r.key) : undefined}
        style={{ fontWeight: 800, fontSize: size, color: colorOf(r.chance), cursor: can ? "pointer" : undefined }}>
        {r.label}{can && <span style={{ fontSize: 12, color: C.muted, fontWeight: 700 }}> · Analyse ›</span>}
      </div>
    );
  };
  const tipRow = tipKey ? [...betanoRows.all, ...rows].find((x) => x.key === tipKey) : undefined;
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
  const valueText = (r: Row) => <span style={{ color: r.value >= 0 ? C.green : C.red }}>{r.value >= 0 ? `Wert +${Math.round(r.value * 100)} %` : "Quote zu niedrig"}</span>;
  const marketCount = new Set(items.map((i) => i.market)).size;

  return (
    <SportShell sport="analyse" sportName="Analyse" nav={NAV} active={view} onChange={setView} titles={TITLES} dayInfo={items.length ? `${items.length} Märkte` : "Screenshot"}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 90 }}>
        {tipRow && nba && nba !== "error" && <TipAnalysis row={tipRow} nba={nba} onClose={() => setTipKey("")} onAdd={() => add(tipRow)} added={inSlip(tipRow)} />}
        {view === "combined" && <SportKombi onSaved={() => setView("slips")} introText="Gemeinsame Kombi aus Top-Tipps und Analyse – hinzufügen mit „+“." />}
        {view === "slips" && <SportSlips onRestored={() => setView("combined")} />}

        {view === "analyse" && <>
          <section style={{ padding: "6px 2px" }}>
            <div style={{ fontSize: 12, letterSpacing: 5, color: C.red, fontWeight: 800 }}>SCREENSHOT-ANALYSE</div>
            <h1 style={{ margin: "4px 0", fontSize: 40, lineHeight: 1, color: C.gold, textTransform: "uppercase" }}>Analyse</h1>
            <p style={{ margin: 0, color: C.muted }}>Screenshot aus der Betano-App hochladen – Spieler-Märkte (Punkte, Rebounds, Assists, Dreier, Pkt+Reb+Ast, Double-Double) oder Spiel-Märkte (Sieg, Handicap, Gesamtpunkte, Teampunkte). Für jede Linie siehst du die Chance und ob sich die Quote lohnt.</p>
          </section>

          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 8, borderColor: "#ff5a00" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 24 }}>Betano-Linien</h2>
              {usage ? (() => {
                const limit = usage.apifyLimitUsd ?? 5;
                const used = usage.apifyUsd;
                const share = used !== undefined ? used / limit : 0;
                const col = share >= 0.8 ? C.red : share >= 0.5 ? C.orange : C.green;
                return (
                  <span title="Verbrauch diesen Monat" style={{ textAlign: "right", fontSize: 12, lineHeight: 1.25, color: C.muted }}>
                    <b style={{ color: col, fontSize: 14 }}>{used !== undefined ? `$${used.toFixed(2).replace(".", ",")} von $${limit.toFixed(0)} gratis` : `${usage.lookups} Abfragen`}</b><br />
                    {usage.loads}× geladen · {usage.lookups} Abfragen
                  </span>
                );
              })() : <span style={{ color: C.muted, fontSize: 12 }}>NBA · Spieler & Spiel</span>}
            </div>
            {(() => {
              // Spiele in den nächsten 24 h je Liga → geschätzte Abfragen
              const nbaIn = (h: number) => (nba && nba !== "error" ? (nba.games ?? []).filter((g) => { const t = Date.parse(g.date ?? ""); return g.status !== "completed" && t > Date.now() - 3 * 3600e3 && t < Date.now() + h * 3600e3; }).length : undefined);
              // heute keine Spiele → Betano nimmt den nächsten Tag mit
              // geladen werden alle Spiele, für die Betano schon Spielerwetten hat – meist heute und morgen
              // Spielerwetten gibt's bei Betano nur für die Spiele der nächsten Nacht – die Spiele von übermorgen
              // werden gar nicht abgefragt, also auch nicht mitzählen (sonst z. B. „13 Spiele“ statt 4)
              const nbaSoon = nbaIn(24) || nbaIn(48);
              const games: Record<string, number | undefined> = { nba: nbaSoon, el: euroCounts.el, ec: euroCounts.ec, bbl: euroCounts.bbl, nbl: euroCounts.nbl, lba: euroCounts.lba, gbl: euroCounts.gbl, ncaa: euroCounts.ncaa };
              // Fußball: Spiele der nächsten 3 Tage je Liga (aus der kostenlosen Spielliste)
              const soonUs = (f?: Fixtures, hours = 24) => (f ? f.games.filter((g) => { const t = Date.parse(g.d); return t > Date.now() - 3 * 3600e3 && t < Date.now() + hours * 3600e3; }).length : undefined);
              games.nhl = soonUs(usFix.nhl, 120); games.nfl = soonUs(usFix.nfl, 120);
              if (fixtures) for (const l of FOOT_LEAGUES) games[l.id] = fixtures.games.filter((g) => { const t = Date.parse(g.d); return g.l === l.espn && t > Date.now() - 2 * 3600e3 && t < Date.now() + 120 * 3600e3; }).length;
              // 1 Abfrage Spielliste + 1 + 1 je Spiel
              // NCAA: nur die 12 größten Spiele, einzeln (1 Spielliste + 2 je Spiel)
              if (games.ncaa !== undefined) games.ncaa = Math.min(12, games.ncaa);
              const cost = (id: string) => (games[id] !== undefined ? (id === "ncaa" ? 1 + 2 * (games[id] as number) : 2 + (games[id] as number)) * LOOKUP_CENT : undefined);
              const total = leagueSel.reduce((s, id) => s + (games[id] === 0 ? LOOKUP_CENT : cost(id) ?? 4), 0);
              return <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  {([["ligen", "Ganze Ligen"], ["spiel", "Nur ein Spiel"]] as const).map(([id, l]) => (
                    <button key={id} type="button" onClick={() => setLoadMode(id)}
                      style={{ minHeight: 40, borderRadius: 999, fontWeight: 800, cursor: "pointer", border: `1px solid ${loadMode === id ? C.gold : C.border}`, background: loadMode === id ? "rgba(232,179,57,.15)" : "transparent", color: loadMode === id ? C.gold : C.text }}>{l}</button>
                  ))}
                </div>
                {loadMode === "spiel" && (() => {
                  // NCAA steht immer zur Auswahl – die (großen) Daten werden erst geladen, wenn sie gewählt ist
                  const lgs = LEAGUES.filter((l) => l.id === "ncaa" || gameOptions.some((g) => g.league === l.id));
                  const list = gameOptions.filter((g) => g.league === oneLeague);
                  const sel: import("react").CSSProperties = { minHeight: 46, borderRadius: 12, border: `1px solid ${C.border}`, background: "#110607", color: C.text, padding: "0 10px", fontSize: 16, width: "100%" };
                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <select value={oneLeague} onChange={(e) => setOneLeague(e.target.value)} style={sel} aria-label="Liga">
                        {lgs.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                        {!lgs.some((l) => l.id === oneLeague) && <option value={oneLeague}>{LEAGUES.find((l) => l.id === oneLeague)?.label ?? oneLeague}</option>}
                      </select>
                      <div style={{ display: "flex", flexDirection: "column", border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
                        {!list.length && <div style={{ padding: "12px 10px", color: C.muted }}>{oneLeague === "ncaa" && !euroGames.ncaa?.length ? "NCAA-Spiele werden geladen …" : "Keine Spiele in den nächsten Tagen"}</div>}
                        {list.map((g, i) => {
                          const v = gameKey(g), on = oneGames.includes(v), full = !on && oneGames.length >= 8;
                          return (
                            <button key={v} type="button" aria-pressed={on} disabled={full} onClick={() => setOneGames((old) => (on ? old.filter((x) => x !== v) : [...old, v]))}
                              style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 52, padding: "8px 10px", border: 0, borderTop: i ? `1px solid ${C.border}` : 0, background: on ? "rgba(255,90,0,.14)" : "transparent", color: C.text, textAlign: "left", cursor: full ? "not-allowed" : "pointer", opacity: full ? 0.45 : 1, fontSize: 15 }}>
                              <span style={{ width: 20, height: 20, borderRadius: 5, border: `1.5px solid ${on ? "#ff5a00" : C.muted}`, background: on ? "#ff5a00" : "transparent", display: "grid", placeItems: "center", color: "#fff", flex: "0 0 auto" }}>{on ? <Check size={14} /> : null}</span>
                              <span style={{ display: "flex", flexDirection: "column" }}>
                                <span style={{ fontWeight: 700 }}>{g.home} – {g.away}</span>
                                <span style={{ color: C.muted, fontSize: 12 }}>{new Date(g.date).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {oneGames.length > 0 && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, color: C.muted, fontSize: 13 }}>
                          <span>{oneGames.length} {oneGames.length === 1 ? "Spiel" : "Spiele"} gewählt{oneGames.length >= 8 ? " (höchstens 8)" : ""}{new Set(oneGames.map((v) => v.split("|")[0])).size > 1 ? ` · ${new Set(oneGames.map((v) => v.split("|")[0])).size} Ligen` : ""}</span>
                          <button type="button" onClick={() => setOneGames([])} style={{ background: "transparent", border: 0, color: C.gold, fontWeight: 700, cursor: "pointer", minHeight: 36 }}>Leeren</button>
                        </div>
                      )}
                      <div style={{ color: C.muted, fontSize: 12 }}>Mehrere Spiele ankreuzen, auch aus verschiedenen Ligen. Lädt alle Märkte nur für diese Spiele, alles andere bleibt, wie es ist.</div>
                    </div>
                  );
                })()}
                {loadMode === "ligen" && [{ title: "🏀 Basketball", list: BASKET_LEAGUES, f: folds.basket }, { title: "🏒 Eishockey · 🏈 NFL", list: US_LEAGUES, f: folds.us }, { title: "⚽ Fußball · 5 Tage", list: FOOT_LEAGUES as unknown as { id: string; label: string }[], f: folds.foot }].map((grp) => (
                  <div key={grp.title} style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: `1px solid ${C.border}`, paddingTop: 4 }}>
                    <FoldHead open={grp.f[0]} onToggle={grp.f[1]} size={16} title={grp.title}
                      extra={(() => { const n = grp.list.filter((l) => leagueSel.includes(l.id)).length; return n ? `${n} gewählt` : undefined; })()} />
                    {grp.f[0] && <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
                      {grp.list.map((l) => {
                        const on = leagueSel.includes(l.id);
                        const c = cost(l.id);
                        const n = games[l.id];
                        const at = betano?.leagueAt?.[l.id];
                        return (
                          <button key={l.id} type="button" onClick={() => toggleLeague(l.id)} aria-pressed={on}
                            style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, padding: "7px 8px", minHeight: 58, borderRadius: 10, border: `1.5px solid ${on ? "#ff5a00" : C.border}`, background: on ? "rgba(255,90,0,.14)" : "transparent", color: C.text, cursor: "pointer", textAlign: "left", opacity: n === 0 && !on ? 0.5 : 1 }}>
                            <span style={{ display: "flex", alignItems: "center", gap: 5, width: "100%" }}>
                              <span style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${on ? "#ff5a00" : C.muted}`, background: on ? "#ff5a00" : "transparent", display: "grid", placeItems: "center", color: "#fff", flex: "0 0 auto" }}>{on ? <Check size={12} /> : null}</span>
                              <span style={{ fontWeight: 800, fontSize: 13, lineHeight: 1.1 }}>{l.label}</span>
                            </span>
                            <span style={{ color: C.muted, fontSize: 11 }}>{n !== undefined ? (n ? `${n} Sp. · ${(c as number).toFixed(1).replace(".", ",")} ct` : "keine Spiele") : "–"}</span>
                            {at ? <span style={{ color: C.green, fontSize: 10 }}>✓ {new Date(at).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span> : null}
                          </button>
                        );
                      })}
                    </div>}
                  </div>
                ))}
                <button type="button" disabled={betanoBusy} onClick={loadBetano}
                  style={{ minHeight: 52, borderRadius: 14, border: "1px solid #ff5a00", background: betanoBusy || (loadMode === "ligen" ? !leagueSel.length : !oneGames.length) ? "transparent" : "#ff5a00", color: betanoBusy || (loadMode === "ligen" ? !leagueSel.length : !oneGames.length) ? "#ff8a3d" : "#fff", fontWeight: 800, fontSize: 17, cursor: betanoBusy ? "wait" : "pointer" }}>
                  {betanoBusy ? "Lädt …" : loadMode === "spiel" ? (oneGames.length ? `${oneGames.length === 1 ? "Dieses Spiel" : `${oneGames.length} Spiele`} laden · ca. ${((new Set(oneGames.map((v) => v.split("|")[0])).size + 2 * oneGames.length) * LOOKUP_CENT).toFixed(1).replace(".", ",")} Cent` : "Spiele ankreuzen") : !leagueSel.length ? "Liga ankreuzen" : `${leagueSel.length === 1 ? LEAGUES.find((l) => l.id === leagueSel[0])?.label : `${leagueSel.length} Ligen`} laden · ca. ${total.toFixed(1).replace(".", ",")} Cent`}
                </button>
              </>;
            })()}
            <span style={{ color: C.muted, fontSize: 12 }}>
              Lädt nur auf Knopfdruck und nur die angekreuzten Ligen – alle Spiele, für die Betano schon Spielerwetten hat · NBA direkt hier, alle anderen Ligen weiter unten (Euroleague, Eurocup, BBL, NBL auch im Bereich BB Int.)
              {betano ? ` · Stand ${new Date(betano.at).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${betano.events.filter((e) => (e.league ?? "nba") === "nba").length} NBA-Spiele` : ""}
            </span>
            {betanoMsg && <div style={{ color: betanoBusy ? C.gold : C.text, fontWeight: 700 }}>{betanoMsg}</div>}
            {betano && betano.events.length > 0 && <MinOddsChips value={minOdds} onChange={setMinOdds} />}
            {betano && <KombiSuggest cands={kombiCands} has={slip.has} add={slip.add} />}
            {betano && minOdds > 1 && betanoRows.best.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>NBA: keine Linien ab Quote {String(minOdds).replace(".", ",")}.</div>}
            {betanoRows.best.length > 0 && <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
              <FoldHead open={folds.nba[0]} onToggle={folds.nba[1]} title="🏀 NBA" extra={(() => { const n = new Set(betanoRows.all.map((r) => r.game.id)).size; return `${n} ${n === 1 ? "Spiel" : "Spiele"}`; })()} />
            </div>}
            {betanoRows.best.length > 0 && folds.nba[0] && <>
              {(() => {
                const has = (pk: string) => betanoRows.best.some((r) => r.market.startsWith(`${pk}_`) && (betanoGame === "alle" || r.game.id === betanoGame));
                const periods = (Object.keys(PERIODS) as PeriodKey[]).filter(has);
                if (!periods.length) return null;
                return (
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
                    {(["all", ...periods] as ("all" | PeriodKey)[]).map((pk) => {
                      const on = betanoPeriod === pk;
                      return (
                        <button key={pk} type="button" onClick={() => {
                          setBetanoPeriod(pk);
                          const first = marketsFor(pk).find((m) => betanoRows.best.some((r) => r.market === m));
                          if (first) setBetanoMarket(first);
                        }}
                          style={{ flex: "0 0 auto", whiteSpace: "nowrap", minHeight: 34, padding: "0 12px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? C.gold : "transparent", color: on ? C.bg : C.text, fontWeight: 800, cursor: "pointer" }}>
                          {pk === "all" ? "Ganzes Spiel" : PERIODS[pk].replace("Viertel", "V.").replace("Halbzeit", "HZ")}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
                {marketsFor(betanoPeriod).map((m) => {
                  const on = betanoMarket === m;
                  const n = betanoRows.best.filter((r) => r.market === m && (betanoGame === "alle" || r.game.id === betanoGame)).length;
                  if (!n) return null;
                  return (
                    <button key={m} type="button" onClick={() => setBetanoMarket(m)}
                      style={{ flex: "0 0 auto", whiteSpace: "nowrap", minHeight: 38, padding: "0 16px", borderRadius: 999, border: `1px solid ${on ? "#ff5a00" : C.border}`, background: on ? "#ff5a00" : "transparent", color: on ? "#fff" : C.text, fontWeight: 800, cursor: "pointer" }}>
                      {(MARKETS[m]?.label ?? m).replace(betanoPeriod === "all" ? /^$/ : `${PERIODS[betanoPeriod as PeriodKey]} `, "")} ({n})
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {[false, true].map((all) => (
                  <button key={String(all)} type="button" onClick={() => setBetanoAll(all)}
                    style={{ minHeight: 34, padding: "0 12px", borderRadius: 999, border: `1px solid ${betanoAll === all ? C.gold : C.border}`, background: betanoAll === all ? C.gold : "transparent", color: betanoAll === all ? C.bg : C.text, fontWeight: 700, cursor: "pointer" }}>
                    {all ? `Alle Linien (${betanoRows.all.filter((r) => r.market === betanoMarket && (betanoGame === "alle" || r.game.id === betanoGame)).length})` : `Beste je Spieler (${betanoRows.best.filter((r) => r.market === betanoMarket && (betanoGame === "alle" || r.game.id === betanoGame)).length})`}
                  </button>
                ))}
              </div>
              {(() => {
                // Spiele aus den geladenen Linien, nach Anstoß sortiert
                const games = [...new Map(betanoRows.all.map((r) => [r.game.id, r.game])).values()]
                  .sort((a, b) => Date.parse(a.date ?? "") - Date.parse(b.date ?? ""));
                if (games.length < 2) return null;
                const chip = (on: boolean) => ({ flex: "0 0 auto", whiteSpace: "nowrap" as const, display: "inline-flex", alignItems: "center", gap: 5, minHeight: 36, padding: "0 12px", borderRadius: 999, border: `1px solid ${on ? C.gold : C.border}`, background: on ? "rgba(232,179,57,.15)" : "transparent", color: on ? C.gold : C.text, fontWeight: 700, cursor: "pointer" });
                return (
                  <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
                    <button type="button" onClick={() => setBetanoGame("alle")} style={chip(betanoGame === "alle")}>Alle Spiele</button>
                    {games.map((g) => (
                      <button key={g.id} type="button" onClick={() => setBetanoGame(g.id)} style={chip(betanoGame === g.id)}>
                        <img src={logo(g.awayTeam.abbreviation)} alt="" width={18} height={18} style={{ objectFit: "contain" }} />
                        {g.awayTeam.abbreviation} @ {g.homeTeam.abbreviation}
                        <img src={logo(g.homeTeam.abbreviation)} alt="" width={18} height={18} style={{ objectFit: "contain" }} />
                      </button>
                    ))}
                  </div>
                );
              })()}
              {(betanoAll ? betanoRows.all : betanoRows.best).filter((r) => r.market === betanoMarket && (betanoGame === "alle" || r.game.id === betanoGame)).slice(0, betanoAll ? 150 : 60).map((r, i) => (
                <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                  <div style={{ width: 50, textAlign: "center", fontSize: 22, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {tipLabel(r, 17)}
                    <GameLine game={r.game} team={r.teamAbbr} />
                    <div style={{ color: C.muted, fontSize: 13 }}>
                      Betano {odd(r.odds)} · {r.games ? `${r.hits}/${r.games} zuletzt` : "wenig Daten"}{r.forecast !== undefined ? ` · Prognose ${r.forecast.toFixed(1).replace(".", ",")}` : ""}{r.minutes ? ` · ~${Math.round(r.minutes)} Min.` : ""} · {valueText(r)}
                      {r.injury ? <span style={{ color: C.red }}> · {r.injury}</span> : null}
                    </div>
                  </div>
                  <AddBtn r={r} />
                </div>
              ))}
              {betanoRows.missing.length > 0 && <div style={{ color: C.muted, fontSize: 12 }}>Ohne Daten bei uns: {betanoRows.missing.slice(0, 12).join(", ")}{betanoRows.missing.length > 12 ? " …" : ""}</div>}
            </>}
            {betano && betano.events.length === 0 && <div style={{ color: C.muted }}>Gerade keine Spiele bei Betano für die geladenen Ligen.</div>}
            {betano && <BetanoEuro minOdds={minOdds} events={evEuro} has={slip.has} add={slip.add} onCands={candsFrom("euro")} />}
            {betano && <BetanoUs sport="hockey" minOdds={minOdds} events={evHockey} fixtures={usFix.nhl ?? null} has={slip.has} add={slip.add} onCands={candsFrom("hockey")} />}
            {betano && <BetanoUs sport="nfl" minOdds={minOdds} events={evNfl} fixtures={usFix.nfl ?? null} has={slip.has} add={slip.add} onCands={candsFrom("nfl")} />}
            {betano && <BetanoFootball minOdds={minOdds} events={evFoot} fixtures={fixtures} has={slip.has} add={slip.add} onCands={candsFrom("football")} />}
          </section>

          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
            <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => analyse(e.target.files)} />
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              style={{ minHeight: 56, borderRadius: 14, border: `1px solid ${C.gold}`, background: busy ? "transparent" : C.gold, color: busy ? C.gold : C.bg, fontWeight: 800, fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: busy ? "wait" : "pointer" }}>
              <Upload size={20} /> {busy ? "Wird ausgelesen …" : items.length ? "Weitere Screenshots hinzufügen" : "Screenshot auswählen"}
            </button>
            <span style={{ color: C.muted, fontSize: 13 }}>Bis zu {MAX_FILES} Bilder auf einmal · weitere Screenshots kommen dazu · NBA, Euroleague, Eurocup, BBL und NBL</span>
            {savedAt && !busy && items.length > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, color: C.muted, fontSize: 13 }}>
                <span>Gespeichert: {new Date(savedAt).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · {items.length} Märkte{marketCount > 1 ? ` (${marketCount} Arten)` : ""}</span>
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

          {items.length > 0 && nba === "error" && <section style={card}><strong style={{ color: C.red }}>NBA-Daten konnten nicht geladen werden.</strong></section>}

          {top.length > 0 && (
            <section style={{ ...card, display: "flex", flexDirection: "column", gap: 4 }}>
              <h2 style={{ margin: 0, fontSize: 24 }}>Top-Tipps aus den Screenshots</h2>
              <p style={{ margin: "0 0 6px", color: C.muted, fontSize: 13 }}>Je Spieler und Markt die sicherste Linie, bei der sich die Quote lohnt (Chance × Quote über 1).</p>
              {top.map((r, i) => (
                <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                  <div style={{ width: 54, textAlign: "center", fontSize: 24, fontWeight: 800, color: colorOf(r.chance) }}>{Math.round(r.chance * 100)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {tipLabel(r, 18)}
                    <GameLine game={r.game} team={r.teamAbbr} />
                    <div style={{ color: C.muted, fontSize: 13 }}>
                      Quote {odd(r.odds)} · {r.games ? `${r.hits}/${r.games} zuletzt` : "wenig Daten"}{r.forecast !== undefined ? ` · Prognose ${r.forecast.toFixed(1).replace(".", ",")}` : ""}{r.minutes ? ` · ~${Math.round(r.minutes)} Min.` : ""} · {valueText(r)}
                      {r.injury ? <span style={{ color: C.red }}> · {r.injury}</span> : null}
                    </div>
                    {r.factors.length > 0 && <div style={{ color: C.muted, fontSize: 12 }}>Einflüsse: {r.factors.slice(0, 3).join(" · ")}</div>}
                  </div>
                  <AddBtn r={r} />
                </div>
              ))}
            </section>
          )}

          {groups.map((list) => {
            const f = list[0];
            const isPlayer = MARKETS[f.market]?.type === "player";
            const showAll = open[f.itemKey];
            return (
              <section key={f.itemKey} style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 20 }}>{f.subject}</strong>
                  <GameLine game={f.game} team={f.teamAbbr} />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", color: C.muted, fontSize: 13 }}>
                  {isPlayer ? (
                    <select value={f.market} onChange={(e) => changeMarket(f.itemKey, e.target.value)} aria-label="Markt"
                      style={{ background: C.bg, color: C.gold, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 6px", fontWeight: 700 }}>
                      {PLAYER_MARKETS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}
                    </select>
                  ) : <span style={{ color: C.gold, fontWeight: 700 }}>{MARKETS[f.market]?.label}</span>}
                  {f.forecast !== undefined && <span>Prognose {f.forecast.toFixed(1).replace(".", ",")}</span>}
                  {f.minutes ? <span>· ~{Math.round(f.minutes)} Min. erwartet</span> : null}
                  {f.history.length > 0 && <span>· Letzte: {f.history.slice(0, 10).map((v, i) => {
                    const val = f.market === "dd" || f.market === "winner" ? (v ? "✓" : "✗") : String(v);
                    const m = f.minutesHistory?.[i];
                    return typeof m === "number" ? `${val} (${m}′)` : val;
                  }).join(" · ")}</span>}
                  {f.injury && <span style={{ color: C.red }}>· {f.injury}</span>}
                </div>
                {f.factors.length > 0 && (
                  <button type="button" onClick={() => setOpen((o) => ({ ...o, [f.itemKey]: !showAll }))}
                    style={{ textAlign: "left", background: "transparent", border: "none", padding: 0, color: C.muted, fontSize: 12, cursor: "pointer" }}>
                    Einflüsse: {(showAll ? f.factors : f.factors.slice(0, 2)).join(" · ")}{!showAll && f.factors.length > 2 ? ` · +${f.factors.length - 2} mehr ▾` : ""}
                  </button>
                )}
                {list.map((r) => (
                  <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
                    <div style={{ width: 76, fontWeight: 800, fontSize: 17 }}>{r.short}</div>
                    <div style={{ width: 50, color: C.gold, fontWeight: 700 }}>{odd(r.odds)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {r.suspect
                        ? <div style={{ fontWeight: 800, color: C.orange }}>⚠ evtl. falsch gelesen</div>
                        : <div style={{ fontWeight: 800, color: colorOf(r.chance) }}>{pct(r.chance)}</div>}
                      <div style={{ color: C.muted, fontSize: 12 }}>
                        {r.games ? `${r.hits}/${r.games} · ` : ""}Modell {pct(r.model)} · <span style={{ color: r.value >= 0 ? C.green : C.red }}>{r.value >= 0 ? "+" : ""}{Math.round(r.value * 100)} %</span>
                      </div>
                    </div>
                    <AddBtn r={r} />
                  </div>
                ))}
              </section>
            );
          })}

          <ScreenshotEuro items={euroItems} has={slip.has} add={slip.add} onFound={onEuroFound} />
          {missing.length > 0 && nba && nba !== "error" && (
            <section style={card}>
              <strong style={{ color: C.orange }}>Nicht zugeordnet ({missing.length})</strong>
              <p style={{ margin: "6px 0 0", color: C.muted }}>{missing.join(", ")} – weder in NBA noch Euroleague/Eurocup gefunden oder Markt noch nicht unterstützt.</p>
            </section>
          )}

          {rows.length > 0 && (
            <p style={{ color: C.muted, fontSize: 12, margin: 0 }}>Chance = halb Trefferquote der letzten 15 Spiele, halb Modellprognose (inkl. Ruhetage, Ausfälle, Gegner). Wert = Chance × Quote − 1. Keine Garantie · 18+.</p>
          )}
        </>}
      </div>
    </SportShell>
  );
}
