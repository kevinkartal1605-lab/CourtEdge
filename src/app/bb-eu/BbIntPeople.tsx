"use client";

/**
 * BB Int. – Spieler- und Teams-Bereich im selben Aufbau wie bei der NBA
 * (gleiche Bausteine aus CourtVisionDashboard.module.css, gleiche Linien-Auswahl).
 */
import { useEffect, useMemo, useState } from "react";
import { Search, ChevronRight, ArrowLeft, UserRound } from "lucide-react";
import styles from "@/components/courtvision/CourtVisionDashboard.module.css";
import { LinePicker, PickerStyleSwitch, usePickerStyle } from "@/components/courtvision/LinePicker";
import { useBackNavigation } from "@/components/courtvision/useBackNavigation";
import type { Comp, Game, Log, Player } from "./BbEuDashboard";

export type PMarket = "pts" | "reb" | "ast" | "tpm" | "dd";
const PM: { id: PMarket; label: string; short: string; col?: number; opts: number[] }[] = [
  { id: "pts", label: "Punkte", short: "Punkte", col: 4, opts: [5, 10, 15, 20, 25] },
  { id: "reb", label: "Rebounds", short: "Rebounds", col: 5, opts: [3, 5, 7, 10] },
  { id: "ast", label: "Assists", short: "Assists", col: 6, opts: [2, 3, 4, 6, 8] },
  { id: "tpm", label: "Dreier", short: "Dreier", col: 7, opts: [1, 2, 3, 4] },
  { id: "dd", label: "Double-Doubles", short: "DD", opts: [1] },
];
const vt = (n: number | null | undefined, d = 1) => (n == null || !Number.isFinite(n) ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const isDD = (r: Log) => [r[4], r[5], r[6]].filter((v) => v >= 10).length >= 2;
const valueOf = (r: Log, m: PMarket) => (m === "dd" ? (isDD(r) ? 1 : 0) : (r[PM.find((x) => x.id === m)!.col!] as number));
const shot = (made?: number | null, att?: number | null, d = 1) => (made == null || att == null ? "–" : `${vt(made, d)} / ${vt(att, d)}`);
const shotPct = (made?: number | null, att?: number | null) => (made == null || !att ? "–" : `${((made / att) * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })}%`);
const near = (a: number | undefined, fb: number) => (a && a > 1 ? Math.floor(a - 0.5) + 0.5 : fb);

function Crest({ comp, code, size = 22 }: { comp: Comp; code: string; size?: number }) {
  const src = comp.teams[code]?.crest;
  return src
    ? <img src={src} alt="" width={size} height={size} style={{ objectFit: "contain", flex: "none" }} />
    : <span style={{ width: size, height: size, flex: "none", display: "inline-grid", placeItems: "center", fontSize: Math.max(8, size / 3), color: "#a59c90", fontWeight: 800 }}>{code}</span>;
}
const initials = (n: string) => n.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/* ============================== SPIELER ============================== */

export function BbPlayers({ comp, nextGame, onAdd, focus, onTeam }: {
  onTeam?: (code: string) => void;
  comp: Comp;
  nextGame: (team: string) => Game | undefined;
  onAdd: (pid: string, m: PMarket, line: number, dir: "OVER" | "UNDER", values: number[]) => void;
  focus?: { pid: string; k: number } | null;
}) {
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("Alle");
  const [sel, setSel] = useState<string | null>(null);
  const back = useBackNavigation("bbint-player", sel, setSel, null);
  useEffect(() => { setSel((s) => (s && comp.players[s] ? s : null)); setTeam("Alle"); }, [comp.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus && comp.players[focus.pid]) setSel(focus.pid); }, [focus?.k]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = useMemo(() => Object.entries(comp.players)
    .map(([id, p]) => ({ id, p, pts: p.season?.all?.pts ?? p.proj.pts }))
    .sort((a, b) => b.pts - a.pts), [comp]);
  const teams = useMemo(() => Array.from(new Set(entries.map((e) => e.p.t))).sort((a, b) => (comp.teams[a]?.name ?? a).localeCompare(comp.teams[b]?.name ?? b)), [entries, comp]);
  const q = search.trim().toLowerCase();
  const list = entries.filter((e) => (team === "Alle" || e.p.t === team) && (!q || e.p.n.toLowerCase().includes(q) || (comp.teams[e.p.t]?.name ?? e.p.t).toLowerCase().includes(q)));

  const chosen = sel ? comp.players[sel] : undefined;
  if (sel && chosen) return <BbPlayerProfile comp={comp} pid={sel} p={chosen} next={nextGame(chosen.t)} onBack={back} onAdd={onAdd} onTeam={onTeam} />;

  return (
    <section style={{ display: "grid", gap: 20 }}>
      <div className={styles.statsPanel}>
        <div className={styles.statsPanelHeader}>
          <p style={{ margin: 0, color: "#a39c92", fontSize: 14 }}>Spieler suchen und Profil öffnen.</p>
          <span className={styles.countPill}>{list.length} Spieler</span>
        </div>
        <div className={styles.statsFilters}>
          <label className={styles.searchBox}>
            <Search size={17} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Spieler suchen ..." aria-label="Spieler suchen" />
          </label>
          <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team auswählen">
            <option value="Alle">Alle Teams</option>
            {teams.map((t) => <option key={t} value={t}>{comp.teams[t]?.name ?? t}</option>)}
          </select>
        </div>
      </div>
      {list.length === 0 ? (
        <div className={styles.statsPanel}><p style={{ margin: 0, color: "#a39c92" }}>Keine Spieler gefunden.</p></div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 245px), 1fr))", gap: 14 }}>
          {list.slice(0, 150).map(({ id, p }) => <PlayerCard key={id} comp={comp} p={p} onClick={() => setSel(id)} />)}
        </div>
      )}
      {list.length > 150 && <p style={{ margin: 0, color: "#a39c92", fontSize: 13 }}>Die ersten 150 – such nach Name oder wähl ein Team für den Rest.</p>}
    </section>
  );
}

function Avatar({ name, size }: { name: string; size: number }) {
  return (
    <div style={{ width: size, height: size, flexShrink: 0, borderRadius: "50%", border: "2px solid #f2c14e", background: "#2a0a0e", display: "grid", placeItems: "center", color: "#f2c14e", fontFamily: "var(--cv-font-display), sans-serif", fontSize: size * 0.38, letterSpacing: 1 }}>
      {initials(name) || <UserRound size={size * 0.42} color="#7f7a72" />}
    </div>
  );
}

function PlayerCard({ comp, p, onClick }: { comp: Comp; p: Player; onClick: () => void }) {
  const s = p.season?.all;
  return (
    <button type="button" onClick={onClick} style={{ textAlign: "left", border: "1px solid rgba(242,193,78,.22)", borderLeft: "4px solid #f2c14e", borderRadius: 0, padding: 16, background: "linear-gradient(135deg, #3a0b10, #1a0507)", color: "#f3ece0", cursor: "pointer", display: "grid", font: "inherit", gap: 13, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Avatar name={p.n} size={66} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong style={{ display: "block", fontFamily: "var(--cv-font-display), sans-serif", fontWeight: 400, fontSize: 22, letterSpacing: 1, lineHeight: 1.1 }}>{p.n}</strong>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 5, fontSize: 12, color: "#bba98e" }}>
            <Crest comp={comp} code={p.t} size={20} />{comp.teams[p.t]?.name ?? p.t}
          </span>
        </div>
        <ChevronRight size={18} color="#f2c14e" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {[["PTS", s?.pts ?? p.proj.pts], ["REB", s?.reb ?? p.proj.reb], ["AST", s?.ast ?? p.proj.ast]].map(([l, v]) => (
          <div key={l as string} style={{ padding: "8px 6px", background: "rgba(0,0,0,.28)", border: "1px solid rgba(242,193,78,.18)", textAlign: "center" }}>
            <span style={{ display: "block", fontSize: 11, color: "#bba98e", letterSpacing: 1 }}>{l}</span>
            <strong style={{ fontSize: 19, color: "#f2c14e" }}>{vt(v as number)}</strong>
          </div>
        ))}
      </div>
    </button>
  );
}

function BbPlayerProfile({ comp, pid, p, next, onBack, onAdd, onTeam }: {
  onTeam?: (code: string) => void;
  comp: Comp; pid: string; p: Player; next?: Game; onBack: () => void;
  onAdd: (pid: string, m: PMarket, line: number, dir: "OVER" | "UNDER", values: number[]) => void;
}) {
  const [dir, setDir] = useState<"OVER" | "UNDER">("OVER");
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "H" | "A">("all");
  const [metric, setMetric] = useState<PMarket>("pts");
  const start = () => ({ pts: near(p.season?.all?.pts ?? p.proj.pts, 10), reb: near(p.season?.all?.reb ?? p.proj.reb, 4), ast: near(p.season?.all?.ast ?? p.proj.ast, 2), tpm: near(p.season?.all?.tpm ?? p.proj.tpm, 1.5), dd: 1 });
  const [lines, setLines] = useState(start);
  useEffect(() => { setLines(start()); }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps
  const [custom, setCustom] = useState("");
  const [pickerStyle, setPickerStyle] = usePickerStyle();

  const s = p.season;
  const vGames = venue === "all" ? p.log : p.log.filter((r) => r[2] === venue);
  const games = vGames.slice(0, period);
  const values = games.map((r) => valueOf(r, metric));
  const isDd = metric === "dd";
  const line = isDd ? 1 : lines[metric];
  const hit = (v: number) => (dir === "UNDER" ? v < line : v >= line);
  const hits = values.filter(hit).length;
  const label = PM.find((x) => x.id === metric)!.label;
  const active = isDd ? "standard" : pickerStyle;
  const chartH = 145;
  const chartMax = isDd ? 1 : active === "grip" ? Math.max(1, ...values) * 1.15 : Math.max(1, line * 1.25, ...values);
  const setLine = (v: number) => { if (isDd) return; setLines((c) => ({ ...c, [metric]: Math.max(0, Math.round(v * 2) / 2) })); setCustom(""); };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active !== "grip") return;
    const rect = e.currentTarget.getBoundingClientRect();
    setLine(Math.min(chartMax, Math.max(0.5, ((rect.bottom - e.clientY - chartBase) / chartH) * chartMax)));
  };
  // Feste Zeilen unter dem Balken (Datum, Wappen, Minuten, Minuten-Unterschied) – wie bei der NBA
  const ROW_GAP = 4;
  const chartBase = ROW_GAP + 12 + ROW_GAP + 22 + ROW_GAP + 12 + ROW_GAP + 12 + 1;
  const chartTotal = 16 + ROW_GAP + chartH + chartBase;
  const seasonMin = p.season?.all?.min ?? p.proj.minSeason;
  const seasonAvg = isDd ? avg(p.log.map((r) => valueOf(r, "dd"))) : (s?.all?.[metric as "pts"] ?? p.proj[metric as "pts"]);
  const l15 = avg(vGames.slice(0, 15).map((r) => valueOf(r, metric)));
  const recentAvg = avg(values);
  const addLine = custom.trim() ? Number(custom.replace(",", ".")) : line;
  const split = !isDd && s?.H && s?.A ? { h: s.H[metric as "pts"], a: s.A[metric as "pts"], hg: s.H.g, ag: s.A.g } : null;
  const hasShots = p.log.some((r) => r[9] != null);
  const shotAvg = (i: number) => avg(p.log.map((r) => r[i]).filter((x): x is number => typeof x === "number"));
  const mins = games.map((r) => r[3]).filter((m) => m > 0);

  return (
    <section className={styles.playerProfile}>
      <button type="button" onClick={onBack} className={styles.profileBack}><ArrowLeft size={17} /> Zurück zur Spielerübersicht</button>
      <div className={styles.profileHeader}>
        <div className={styles.profileImage}><Avatar name={p.n} size={84} /></div>
        <div className={styles.profileHeaderInfo}>
          <span className={styles.sectionEyebrow}>SPIELERPROFIL · {comp.name.toUpperCase()}</span>
          <h2>{p.n}</h2>
          <button type="button" onClick={() => onTeam?.(p.t)} className={styles.profileTeam} style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer" }}><Crest comp={comp} code={p.t} size={27} />{comp.teams[p.t]?.name ?? p.t} ›</button>
          <p>{s?.all?.g ?? p.log.length} absolvierte Spiele · {vt(s?.all?.min ?? p.proj.minSeason)} Minuten pro Spiel</p>
          {next && <p style={{ marginTop: 2 }}>Nächstes Spiel: {next.home === p.t ? "vs" : "@"} {comp.teams[next.home === p.t ? next.away : next.home]?.name} · {new Date(next.date).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>}
        </div>
      </div>

      <div className={styles.profileStatsGrid}>
        {[["Punkte / Spiel", s?.all?.pts ?? p.proj.pts], ["Rebounds / Spiel", s?.all?.reb ?? p.proj.reb], ["Assists / Spiel", s?.all?.ast ?? p.proj.ast], ["Minuten / Spiel", s?.all?.min ?? p.proj.minSeason]].map(([l, v]) => (
          <div className={styles.profileStatCard} key={l as string}><span>{l}</span><strong>{vt(v as number)}</strong></div>
        ))}
      </div>

      <div className={styles.profilePanel}>
        <div className={styles.profilePanelHeader}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, width: "100%" }}>
            <div style={{ minWidth: 0 }}><span className={styles.sectionEyebrow}>LEISTUNGSVERLAUF</span><h3>{label} der letzten Spiele</h3></div>
            <PickerStyleSwitch value={active} onChange={setPickerStyle} disabled={isDd} />
          </div>
          <div className={styles.periodButtons}>
            {([5, 10, 15] as const).map((v) => <button key={v} type="button" className={period === v ? styles.periodActive : ""} onClick={() => setPeriod(v)}>Letzte {v}</button>)}
          </div>
        </div>
        <div className={styles.periodButtons} style={{ marginBottom: 14 }}>
          {([["all", "Alle"], ["H", "Heim"], ["A", "Auswärts"]] as const).map(([v, l]) => <button key={v} type="button" className={venue === v ? styles.periodActive : ""} onClick={() => setVenue(v)}>{l}</button>)}
        </div>
        <div className={styles.metricButtons}>
          {PM.map((m) => <button key={m.id} type="button" className={metric === m.id ? styles.metricActive : ""} onClick={() => { setMetric(m.id); setCustom(""); }}>{m.short}</button>)}
        </div>

        <div className={styles.thresholdSection}>
          <span className={styles.thresholdLabel}>Schwellenwert auswählen</span>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 6 }}>
              {(["OVER", "UNDER"] as const).map((d) => (
                <button key={d} type="button" onClick={() => setDir(d)} style={{ padding: "8px 12px", borderRadius: 0, border: dir === d ? "1px solid #f2c14e" : "1px solid rgba(242,193,78,.3)", background: dir === d ? "linear-gradient(180deg, #f2c14e, #c8962a)" : "rgba(42,10,14,.8)", color: dir === d ? "#120405" : "#f3ece0", fontWeight: 800 }}>{d}</button>
              ))}
            </div>
            {active !== "standard" ? (
              <div style={{ flex: "1 1 100%", minWidth: 0, maxWidth: "100%" }}>
                <LinePicker style={active} values={values} line={line} direction={dir} onLine={setLine} unit={label} center={avg(values) ?? line} />
              </div>
            ) : !isDd && (<>
              <div className={styles.thresholdButtons}>
                {PM.find((x) => x.id === metric)!.opts.map((v) => <button key={v} type="button" className={line === v ? styles.thresholdActive : ""} onClick={() => setLine(v)}>{v}</button>)}
              </div>
              <input type="text" inputMode="decimal" value={custom} placeholder="eigene" aria-label="Eigener Schwellenwert"
                onChange={(e) => { setCustom(e.target.value); const n = Number(e.target.value.replace(",", ".")); if (e.target.value.trim() && Number.isFinite(n) && n >= 0) setLines((c) => ({ ...c, [metric]: n })); }}
                style={{ width: 85, height: 38, padding: "8px 10px", border: "1px solid rgba(242,193,78,.45)", borderRadius: 0, fontSize: 14, fontWeight: 700, color: "#f3ece0", background: "rgba(0,0,0,.35)" }} />
            </>)}
            <button type="button" disabled={!next || isDd || !Number.isFinite(addLine) || addLine < 0}
              title={!next ? "Kein anstehendes Spiel in den nächsten Tagen" : isDd ? "Double-Double kann (noch) nicht automatisch ausgewertet werden" : "Zum Wettschein"}
              onClick={() => onAdd(pid, metric, addLine, dir, values)}
              style={{ height: 38, padding: "8px 12px", border: 0, borderRadius: 0, background: "linear-gradient(180deg, #e23d3d, #8e1219)", color: "#fff2c2", fontWeight: 700, letterSpacing: 1, cursor: next && !isDd ? "pointer" : "not-allowed", opacity: next && !isDd ? 1 : 0.5 }}>
              Zum Wettschein
            </button>
          </div>
          {!next && <p className={styles.dataNote} style={{ marginTop: 8 }}>Kein anstehendes Spiel in den nächsten 8 Tagen – Wettschein erst, wenn das nächste Spiel feststeht.</p>}
        </div>

        {values.length > 0 ? <>
          <div className={styles.chartLegend}>
            <span><i className={styles.legendGreen} />Treffer ({dir})</span>
            <span><i className={styles.legendRed} />Kein Treffer</span>
            <span><i className={styles.legendOrange} />Schwellenwert</span>
          </div>
          <div className={styles.playerChart}
            style={{ height: chartTotal, overflow: "visible", touchAction: active === "grip" ? "none" : undefined, cursor: active === "grip" ? "ns-resize" : undefined }}
            onPointerDown={(e) => { if (active === "grip") { e.currentTarget.setPointerCapture(e.pointerId); drag(e); } }}
            onPointerMove={(e) => { if (active === "grip" && e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
            <div className={styles.thresholdLine} style={{ bottom: `${chartBase + (Math.min(line, chartMax) / chartMax) * chartH}px`, ...(active === "grip" ? { borderTop: "2px dashed #fff" } : {}) }}>
              <span>{String(line).replace(".", ",")} {label}</span>
            </div>
            {games.map((r, i) => {
              const v = values[i];
              return (
                <div className={styles.chartColumn} key={`${r[0]}-${i}`} style={{ gap: ROW_GAP }}>
                  <strong style={{ height: 16, lineHeight: "16px", flexShrink: 0 }}>{v}</strong>
                  <div className={styles.chartBarArea} style={{ height: chartH, flexShrink: 0, position: "relative" }}>
                    <div className={`${styles.chartBar} ${hit(v) ? styles.chartBarSuccess : styles.chartBarFail}`} style={{ height: `${Math.max(3, (v / chartMax) * chartH)}px` }} title={`${comp.teams[r[1]]?.name ?? r[1]}: ${v} ${label}`} />
                    {p.wo?.[r[0]]?.length ? (
                      // „ohne …“ senkrecht im Balken (wie NBA)
                      <span style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%) rotate(180deg)", writingMode: "vertical-rl", whiteSpace: "nowrap", fontSize: 11, fontWeight: 800, color: "#fff", textShadow: "0 1px 2px rgba(0,0,0,.8)", pointerEvents: "none", maxHeight: chartH - 8, overflow: "hidden" }}>
                        ohne {p.wo[r[0]].map((n) => (n.length > 11 ? `${n.slice(0, 10)}.` : n)).join(", ")}
                      </span>
                    ) : null}
                  </div>
                  <span style={{ height: 12, lineHeight: "12px", flexShrink: 0 }}>{dm(r[0])}</span>
                  <span style={{ height: 22, flexShrink: 0, display: "flex", alignItems: "center" }}><Crest comp={comp} code={r[1]} size={22} /></span>
                  <span title="Gespielte Minuten" style={{ height: 12, lineHeight: "12px", flexShrink: 0 }}>{Math.round(r[3])} Min</span>
                  {(() => {
                    const diff = seasonMin ? Math.round(r[3] - seasonMin) : undefined;
                    return <span title="Minuten im Vergleich zu seinem Schnitt" style={{ height: 12, lineHeight: "12px", flexShrink: 0, fontWeight: 800, color: diff === undefined || Math.abs(diff) < 2 ? undefined : diff > 0 ? "#4fca83" : "#e25b4f" }}>{diff === undefined ? "" : diff === 0 ? "±0" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`}</span>;
                  })()}
                </div>
              );
            })}
          </div>
          <div className={styles.thresholdSummary}>
            <strong>{hits} von {values.length} Spielen</strong>
            <span>{dir === "UNDER" ? `unter ${line.toLocaleString("de-DE")} ${label}` : `mindestens ${line.toLocaleString("de-DE")} ${label}`}</span>
            <div className={styles.successTrack}><div style={{ width: `${(hits / values.length) * 100}%` }} /></div>
            <small>Trefferquote: {Math.round((hits / values.length) * 100)}%</small>
          </div>
        </> : <p className={styles.noChartData}>Für diese Auswahl gibt es keine Einzelspielwerte.</p>}

        <div className={styles.profileAverages}>
          <div><span>Saison-Durchschnitt</span><strong>{vt(seasonAvg ?? null, isDd ? 2 : 1)}</strong></div>
          <div><span>{venue === "all" ? "Letzte" : venue === "H" ? "Heim" : "Auswärts"} {period} Ø</span><strong>{vt(recentAvg, isDd ? 2 : 1)}</strong></div>
          <div><span>{venue === "all" ? "Letzte 15" : venue === "H" ? "Heim letzte 15" : "Auswärts letzte 15"} Ø</span><strong>{vt(l15, isDd ? 2 : 1)}</strong></div>
        </div>
        <div className={styles.profileAverages}>
          <div><span>Erwartete Minuten</span><strong>~{Math.round(p.proj.min)}</strong></div>
          <div><span>Ø Minuten letzte {mins.length || period}</span><strong>{vt(avg(mins))}</strong></div>
          <div><span>Saison Ø Minuten</span><strong>{vt(s?.all?.min ?? p.proj.minSeason)}</strong></div>
        </div>
      </div>

      {p.ws?.length ? (
        <div className={styles.profilePanel}>
          <span className={styles.sectionEyebrow}>MIT / OHNE</span>
          <h3>Punkte ohne wichtige Mitspieler</h3>
          {p.ws.map((w) => {
            const diff = w.p - w.wp;
            return (
              <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: "1px solid rgba(255,255,255,.08)" }}>
                <span>
                  Ohne <b>{w.n}</b>
                  <br /><small style={{ opacity: 0.7 }}>{w.g < 2 ? `${w.g === 0 ? "Hat noch kein Spiel gefehlt" : "Erst 1 Spiel ohne ihn"} – zu wenig für einen Vergleich · mit ihm ${vt(w.wp)} Pkt` : `${w.g} Spiele ohne · ${w.wg} mit ihm (${vt(w.wp)} Pkt)`}</small>
                  {w.g >= 2 && w.m != null && <><br /><small>Minuten: <b>{vt(w.m)}</b> ohne, {vt(w.wm)} mit ihm</small></>}
                </span>
                {w.g >= 2 && <strong style={{ whiteSpace: "nowrap", color: diff >= 1 ? "#4fca83" : diff <= -1 ? "#e25b4f" : undefined }}>{vt(w.p)} Pkt <small>({diff >= 0 ? "+" : ""}{diff.toFixed(1).replace(".", ",")})</small></strong>}
              </div>
            );
          })}
          <p className={styles.dataNote}>Diese Saison, nur Spiele fürs aktuelle Team. Bei wenigen Spielen ohne ihn ist das Zufall.</p>
        </div>
      ) : null}

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>WURFSTATISTIKEN</span>
        <h3>Saison-Durchschnitt</h3>
        {hasShots ? (
          <div style={{ overflowX: "auto" }}>
            <table className={styles.recentGamesTable}>
              <thead><tr><th>Wurfart</th><th>Treffer / Versuche</th><th>Quote</th></tr></thead>
              <tbody>
                {([["Feldwürfe", 8, 9], ["Dreier", 7, 10], ["Freiwürfe", 11, 12]] as const).map(([l, m, a]) => (
                  <tr key={l}><td><strong>{l}</strong></td><td>{shot(shotAvg(m), shotAvg(a))}</td><td>{shotPct(shotAvg(m), shotAvg(a))}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={styles.noChartData}>Wurfstatistiken kommen mit dem nächsten Datenabruf.</p>}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPLIT-ANALYSE</span>
        <h3>Heim- und Auswärtswerte{!isDd ? ` · ${label}` : ""}</h3>
        {split ? <>
          <div className={styles.profileSplitGrid}>
            <div><span>Heim ({split.hg} Spiele)</span><strong>{vt(split.h)}</strong></div>
            <div><span>Auswärts ({split.ag} Spiele)</span><strong>{vt(split.a)}</strong></div>
          </div>
          <p className={styles.dataNote}>Ganze Saison.</p>
        </> : <p className={styles.noChartData}>Keine getrennten Heim- und Auswärtswerte für diese Auswahl verfügbar.</p>}
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>COURTEDGE</span>
        <h3>Spieler-Prognose</h3>
        <div className={styles.projectionStatsGrid}>
          {[["Punkte", p.proj.pts], ["Rebounds", p.proj.reb], ["Assists", p.proj.ast], ["Dreier", p.proj.tpm]].map(([l, v]) => <div key={l as string}><span>{l}</span><strong>{vt(v as number)}</strong></div>)}
        </div>
        <div className={styles.playerComparison}>
          <h4>Erweiterte Prognoseanalyse</h4>
          <div><span>Letzte 5 Spiele (Punkte)</span><strong>{vt(avg(p.log.slice(0, 5).map((r) => r[4])))}</strong></div>
          <div><span>Letzte 10 Spiele (Punkte)</span><strong>{vt(avg(p.log.slice(0, 10).map((r) => r[4])))}</strong></div>
          <div><span>Erwartete Minuten</span><strong>{vt(p.proj.min)}</strong></div>
          <div><span>Datenqualität</span><strong>{p.proj.games >= 10 ? "Hoch" : p.proj.games >= 5 ? "Mittel" : "Niedrig"}</strong></div>
          <div><span>Geschätzte Unsicherheit</span><strong>±{vt(p.proj.sdPts)} Punkte</strong></div>
        </div>
        <p className={styles.dataNote}>Prognose: 50 % letzte 5, 30 % letzte 10, 20 % Saison. Die Unsicherheit ist eine Orientierung, kein kalibriertes Intervall.</p>
      </div>

      <div className={styles.profilePanel}>
        <span className={styles.sectionEyebrow}>SPIELPROTOKOLL</span>
        <h3>{venue === "all" ? "Letzte" : venue === "H" ? "Heim" : "Auswärts"} {period} Einzelspiele</h3>
        {games.length > 0 ? (
          <div className={styles.recentGamesScroll}>
            <table className={styles.recentGamesTable}>
              <thead><tr><th>Datum</th><th>Gegner</th><th>Ort</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>FGM / FGA</th><th>FG%</th><th>3PM / 3PA</th><th>3P%</th><th>FTM / FTA</th><th>FT%</th></tr></thead>
              <tbody>
                {games.map((r, i) => (
                  <tr key={`${r[0]}-${i}`}>
                    <td><div style={{ display: "grid", justifyItems: "center", gap: 3 }}><span>{dm(r[0])}</span><Crest comp={comp} code={r[1]} size={22} /></div></td>
                    <td>{comp.teams[r[1]]?.name ?? r[1]}</td><td>{r[2] === "H" ? "Heim" : "Auswärts"}</td><td>{Math.round(r[3])}</td><td>{r[4]}</td><td>{r[5]}</td><td>{r[6]}</td>
                    <td>{shot(r[8], r[9], 0)}</td><td>{shotPct(r[8], r[9])}</td><td>{shot(r[7], r[10], 0)}</td><td>{shotPct(r[7], r[10])}</td><td>{shot(r[11], r[12], 0)}</td><td>{shotPct(r[11], r[12])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={styles.noChartData}>Keine Einzelspielwerte verfügbar.</p>}
        <p className={styles.dataNote} style={{ marginTop: 12 }}>Die Wurfstatistiken zeigen Treffer / Versuche und die jeweilige Trefferquote pro Spiel.</p>
      </div>
    </section>
  );
}

/* ============================== TEAMS ============================== */

export function BbTeams({ comp, nextGame, onAddTeam, onPlayer, focus }: {
  focus?: { code: string; k: number } | null;
  comp: Comp;
  nextGame: (team: string) => Game | undefined;
  onAddTeam: (team: string, line: number, dir: "OVER" | "UNDER", values: number[]) => void;
  onPlayer: (pid: string) => void;
}) {
  const [sel, setSel] = useState("");
  const back = useBackNavigation("bbint-team", sel, setSel, "");
  useEffect(() => { setSel((s) => (s && comp.teams[s] ? s : "")); }, [comp.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus && comp.teams[focus.code]) setSel(focus.code); }, [focus?.k]); // eslint-disable-line react-hooks/exhaustive-deps
  const [period, setPeriod] = useState<5 | 10 | 15>(10);
  const [venue, setVenue] = useState<"all" | "H" | "A">("all");
  const [kind, setKind] = useState<"scored" | "allowed">("scored");
  const [dir, setDir] = useState<"OVER" | "UNDER">("OVER");
  const [lineIn, setLineIn] = useState("");
  const [pickerStyle, setPickerStyle] = usePickerStyle();

  const table = comp.table ?? [];
  const rowOf = (t: string) => table.find((r) => r.t === t);
  const codes = useMemo(() => (table.length ? table.map((r) => r.t) : Object.keys(comp.teams)), [comp]); // eslint-disable-line react-hooks/exhaustive-deps

  const log = sel ? comp.teamLog[sel] ?? [] : [];
  const vGames = log.filter((r) => venue === "all" || r[4] === venue);
  const games = vGames.slice(0, period);
  const pts = (r: (typeof log)[number]) => (kind === "scored" ? r[2] : r[3]);
  const values = games.map(pts);
  const line = lineIn.trim() === "" ? null : Number(lineIn.replace(",", "."));
  const valid = line !== null && Number.isFinite(line) && line >= 0;
  const hits = valid ? values.filter((v) => (dir === "OVER" ? v >= line! : v < line!)).length : 0;
  const center = avg(values) ?? 80;
  const max = Math.max(110, ...values);
  const setLine = (v: number) => setLineIn(String(Math.max(0, Math.round(v * 2) / 2)));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => { const rect = e.currentTarget.getBoundingClientRect(); setLine(((rect.bottom - e.clientY - 4) / 125) * max); };
  useEffect(() => { if (pickerStyle !== "standard" && lineIn.trim() === "" && values.length) setLine(Math.floor(center) + 0.5); }, [pickerStyle, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = sel ? nextGame(sel) : undefined;

  if (sel) {
    const t = comp.teams[sel];
    const r = rowOf(sel);
    const homeAvg = avg(log.filter((x) => x[4] === "H").map((x) => x[2]));
    const awayAvg = avg(log.filter((x) => x[4] === "A").map((x) => x[2]));
    const roster = Object.entries(comp.players).filter(([, p]) => p.t === sel).sort((a, b) => (b[1].season?.all?.min ?? b[1].proj.min) - (a[1].season?.all?.min ?? a[1].proj.min));
    const canAdd = kind === "scored" && valid && !!next;
    return (
      <div className={styles.teamStatsRoot}>
        <button type="button" onClick={back} className={styles.profileBack}><ArrowLeft size={17} /> Zurück zur Teamübersicht</button>
        <div className={styles.profileHeader}>
          <div className={styles.teamProfileLogo}><Crest comp={comp} code={sel} size={62} /></div>
          <div className={styles.profileHeaderInfo}>
            <span className={styles.sectionEyebrow}>TEAMPROFIL · {comp.name.toUpperCase()}</span>
            <h2>{t?.name ?? sel}</h2>
            <span className={styles.profileTeam}>{sel}{r ? ` · Platz ${table.indexOf(r) + 1} · ${r.w}-${r.l}` : ""}</span>
            <p>{games.length} Spiele in der aktuellen Auswahl{next ? ` · Nächstes: ${next.home === sel ? "vs" : "@"} ${comp.teams[next.home === sel ? next.away : next.home]?.name}` : ""}</p>
          </div>
        </div>
        <div className={styles.profileStatsGrid}>
          {[["Punkte erzielt / Spiel", avg(games.map((x) => x[2]))], ["Punkte zugelassen / Spiel", avg(games.map((x) => x[3]))], ["Heim-Punkte / Spiel", homeAvg], ["Auswärts-Punkte / Spiel", awayAvg]].map(([l, v]) => (
            <div className={styles.profileStatCard} key={l as string}><span>{l}</span><strong>{vt(v as number | null)}</strong></div>
          ))}
        </div>
        <div className={styles.profilePanel}>
          <div className={styles.profilePanelHeader}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}><div><span className={styles.sectionEyebrow}>PUNKTE-VERLAUF</span><h3>{kind === "scored" ? "Erzielt" : "Zugelassen"} · {venue === "all" ? "Alle" : venue === "H" ? "Heim" : "Auswärts"} · letzte {period} Spiele</h3></div><PickerStyleSwitch value={pickerStyle} onChange={setPickerStyle} /></div>
            <div className={styles.periodButtons}>{([5, 10, 15] as const).map((v) => <button key={v} type="button" className={period === v ? styles.periodActive : ""} onClick={() => setPeriod(v)}>Letzte {v}</button>)}</div>
          </div>
          <div className={styles.periodButtons} style={{ marginBottom: 8 }}>
            {([["scored", "Erzielt"], ["allowed", "Zugelassen"]] as const).map(([v, l]) => <button key={v} type="button" className={kind === v ? styles.periodActive : ""} onClick={() => setKind(v)}>{l}</button>)}
          </div>
          <div className={styles.periodButtons} style={{ marginBottom: 14 }}>
            {([["all", "Alle"], ["H", "Heim"], ["A", "Auswärts"]] as const).map(([v, l]) => <button key={v} type="button" className={venue === v ? styles.periodActive : ""} onClick={() => setVenue(v)}>{l}</button>)}
          </div>
          <div style={{ display: "flex", alignItems: "stretch", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", flex: 1, minWidth: 0, flexDirection: "column", gap: 8 }}>
              <div className={styles.periodButtons}>
                {(["OVER", "UNDER"] as const).map((d) => <button key={d} type="button" onClick={() => setDir(d)} style={{ padding: "8px 12px", borderRadius: 0, border: dir === d ? "1px solid #f2c14e" : "1px solid rgba(242,193,78,.3)", background: dir === d ? "linear-gradient(180deg, #f2c14e, #c8962a)" : "rgba(42,10,14,.8)", color: dir === d ? "#120405" : "#f3ece0", fontWeight: 700 }}>{d}</button>)}
              </div>
              {pickerStyle === "standard" && <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <input type="text" inputMode="decimal" value={lineIn} placeholder={String(Math.round(center))} onChange={(e) => setLineIn(e.target.value)} aria-label="Eigene Punkte-Linie" style={{ width: 100, padding: 9, border: "1px solid rgba(242,193,78,.45)", borderRadius: 0, background: "rgba(0,0,0,.35)", color: "#f3ece0" }} />
                {valid ? <><strong>{hits}/{values.length} Treffer{values.length ? ` · ${Math.round((hits / values.length) * 100)}%` : ""}</strong><span style={{ color: "#7f7a72", fontSize: 13 }}>{kind === "scored" ? "Team-Punkte" : "Zugelassene Punkte"} {dir} {line}</span></> : <span style={{ color: "#7f7a72", fontSize: 13 }}>Punkte-Linie eingeben</span>}
              </div>}
            </div>
            <button type="button" aria-label="Team-Punkte-Tipp zum Wettschein hinzufügen" disabled={!canAdd}
              title={!next ? "Kein anstehendes Spiel" : kind !== "scored" ? "Nur bei „Erzielt“ – zugelassene Punkte sind die Punkte des Gegners" : "Zum Wettschein hinzufügen"}
              onClick={() => canAdd && onAddTeam(sel, line!, dir, values)}
              style={{ width: 76, minWidth: 76, alignSelf: "stretch", borderRadius: 10, border: "1px solid #e23c3c", background: canAdd ? "linear-gradient(180deg,#e23d3d,#8e1219)" : "rgba(90,12,18,.5)", color: "#fff2c2", display: "grid", placeItems: "center", fontSize: 30, fontWeight: 800, cursor: canAdd ? "pointer" : "not-allowed", opacity: canAdd ? 1 : 0.55 }}>+</button>
          </div>
          {pickerStyle !== "standard" && (
            <div style={{ minWidth: 0, maxWidth: "100%", marginBottom: 14 }}>
              <LinePicker style={pickerStyle} values={values} line={valid ? line! : Math.floor(center) + 0.5} direction={dir} onLine={setLine} unit="Punkte" center={center} />
            </div>
          )}
          <div
            onPointerDown={pickerStyle === "grip" ? (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); } : undefined}
            onPointerMove={pickerStyle === "grip" ? (e) => { if (e.buttons) drag(e); } : undefined}
            style={{ position: "relative", height: 190, padding: "16px 4px 4px", borderBottom: "1px solid #dedad5", overflowX: pickerStyle === "grip" ? "hidden" : "auto", touchAction: pickerStyle === "grip" ? "none" : undefined }}>
            {valid && <div style={{ position: "absolute", zIndex: 2, left: 4, right: 4, bottom: `${4 + (Math.min(line!, max) / max) * 125}px`, borderTop: pickerStyle === "grip" ? "3px dashed #fff" : "3px solid #e23c3c", pointerEvents: "none" }}><span style={{ position: "absolute", right: 0, top: -25, padding: "2px 6px", borderRadius: 5, background: pickerStyle === "grip" ? "#f2c14e" : "#e23c3c", color: pickerStyle === "grip" ? "#120405" : "white", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{line!.toLocaleString("de-DE")} Punkte</span></div>}
            <div style={{ display: "flex", alignItems: "end", gap: 8, height: "100%", minWidth: "100%" }}>
              {games.map((g, i) => {
                const v = pts(g);
                const ok = valid ? (dir === "OVER" ? v >= line! : v < line!) : false;
                return <div key={`${g[0]}-${i}`} style={{ minWidth: 34, flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "end", gap: 5 }}>
                  <strong style={{ fontSize: 11, color: "#bba98e" }}>{v}</strong>
                  <div style={{ width: "100%", maxWidth: 42, height: `${Math.max(5, (v / max) * 125)}px`, borderRadius: "7px 7px 2px 2px", background: !valid ? "#a5a19b" : ok ? "linear-gradient(#55d58b, #278452)" : "linear-gradient(#e47770, #a83e43)" }} />
                  <Crest comp={comp} code={g[1]} size={19} />
                </div>;
              })}
            </div>
          </div>
          <div className={styles.teamResultsList}>
            {games.map((g, i) => (
              <div className={styles.teamResultRow} key={`${g[0]}-r-${i}`}>
                <div className={styles.teamResultDate}>{dmy(g[0])}</div>
                <div className={styles.teamResultOpponent}>
                  <Crest comp={comp} code={g[1]} size={29} />
                  <div><strong>{comp.teams[g[1]]?.name ?? g[1]}</strong><span>{g[4] === "H" ? "Heimspiel" : g[4] === "A" ? "Auswärtsspiel" : ""}</span></div>
                </div>
                <div className={styles.teamResultScore}>
                  <strong style={{ color: !valid ? "#bba98e" : (dir === "OVER" ? g[2] >= line! : g[2] < line!) ? "#4fca83" : "#d65d5d" }}>{g[2]} : {g[3]}</strong>
                  <span className={g[2] > g[3] ? styles.teamWin : styles.teamLoss}>{g[2] > g[3] ? "Sieg" : "Niederlage"}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className={styles.profilePanel}>
          <span className={styles.sectionEyebrow}>KADER</span>
          <h3>Spieler nach Minuten</h3>
          {roster.length === 0 ? <p className={styles.noChartData}>Keine Kaderdaten.</p> : (
            <div className={styles.recentGamesScroll}>
              <table className={styles.recentGamesTable}>
                <thead><tr><th>Spieler</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th></tr></thead>
                <tbody>
                  {roster.map(([pid, p]) => (
                    <tr key={pid} onClick={() => onPlayer(pid)} style={{ cursor: "pointer" }}>
                      <td style={{ textAlign: "left" }}><strong>{p.n}</strong></td>
                      <td>{vt(p.season?.all?.min ?? p.proj.minSeason)}</td><td>{vt(p.season?.all?.pts ?? p.proj.pts)}</td><td>{vt(p.season?.all?.reb ?? p.proj.reb)}</td><td>{vt(p.season?.all?.ast ?? p.proj.ast)}</td><td>{vt(p.season?.all?.tpm ?? p.proj.tpm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className={styles.dataNote} style={{ marginTop: 10 }}>Saisonschnitt. Antippen öffnet das Spielerprofil.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.teamStatsGrid}>
      {codes.map((code) => {
        const r = rowOf(code);
        const lg = comp.teamLog[code] ?? [];
        return (
          <button type="button" key={code} className={styles.teamStatsCard} onClick={() => setSel(code)}>
            <div className={styles.teamStatsCardTop}><Crest comp={comp} code={code} size={54} /><ChevronRight size={18} /></div>
            <strong className={styles.teamStatsName}>{comp.teams[code]?.name ?? code}</strong>
            <span className={styles.teamStatsAbbr}>{code}{r ? ` · ${r.w}-${r.l}${r.f ? ` · ${r.f}` : ""}` : ""}</span>
            <div className={styles.teamStatsNumbers}>
              <div><span>Erzielt</span><b>{vt(r?.pf ?? avg(lg.map((x) => x[2])))}</b></div>
              <div><span>Zugelassen</span><b>{vt(r?.pa ?? avg(lg.map((x) => x[3])))}</b></div>
            </div>
            <span className={styles.teamStatsGames}>{r ? r.w + r.l : lg.length} Spiele ausgewertet</span>
          </button>
        );
      })}
    </div>
  );
}
