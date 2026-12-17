"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { Pick } from "./CombinedPicks";
import type { SavedSlip } from "./useSavedSlips";

type Result = "gewonnen" | "verloren" | "push" | "void" | "offen";
export type EvalPick = Pick & { result?: Result; actualValue?: number; resultReason?: string };
export type EvalSlip = { id: string; createdAt: string; stake: number; status: string; picks: EvalPick[] };

export const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;
const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const de = (v: number, d = 2) => v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });

export const isMilestone = (p: EvalPick) => p.market === "DD" || p.market === "TD" || !!p.binary;
export const hasLine = (p: EvalPick) => typeof p.actualValue === "number" && !isMilestone(p) && p.market !== "WINNER" && p.market !== "HANDICAP";
const col = (r?: Result) => r === "gewonnen" ? "var(--se-hit)" : r === "verloren" ? "var(--se-miss)" : r === "push" || r === "void" ? "var(--se-warn)" : "var(--se-open)";
export const label = (r?: Result) => r === "gewonnen" ? "Gewonnen" : r === "verloren" ? "Verloren" : r === "push" ? "Push" : r === "void" ? "VOID" : "Offen";
const lastName = (n: string) => n.split(" ").slice(-1)[0];
const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();

export function title(p: EvalPick) {
  if (p.sport && p.label) return p.binary ? `${p.name}: ${p.label}` : p.label;
  if (p.market === "WINNER") return "Sieger";
  if (p.market === "HANDICAP") return `Handicap ${p.line > 0 ? "+" : ""}${num(p.line)}`;
  if (p.market === "DD") return "Double-Double";
  if (p.market === "TD") return "Triple-Double";
  return `${p.market ?? ""} ${p.direction === "UNDER" ? "Under" : "Over"} ${num(p.line)}`;
}
export function istText(p: EvalPick) {
  if (typeof p.actualValue !== "number") return "–";
  if (isMilestone(p)) return p.actualValue >= 1 ? "Ja" : "Nein";
  return num(p.actualValue);
}
/** Puffer zur Linie aus Sicht des Tipps: positiv = Puffer, negativ = gefehlt */
export function margin(p: EvalPick): number | undefined {
  if (!hasLine(p)) return undefined;
  const v = p.actualValue as number;
  return p.direction === "UNDER" ? p.line - v : v - p.line;
}

const CSS = `
.se{--se-hit:#4fca83;--se-miss:#e45f5f;--se-warn:#e23c3c;--se-open:#7fc8f2;--se-line:#e23c3c;--se-txt:#f5f3f1;--se-mut:#a9a59f;--se-card:#191610;--se-b:rgba(158, 143, 122,.22);display:grid;gap:14px;color:var(--se-txt)}
.se small{font-size:11px;color:var(--se-mut)}
.se .mut{color:var(--se-mut)}.se .hitc{color:var(--se-hit)}.se .missc{color:var(--se-miss)}
.se-back{justify-self:start;display:inline-flex;align-items:center;gap:8px;padding:9px 13px;border-radius:10px;border:1px solid rgba(226, 175, 54,.35);background:rgba(115, 43, 50,.14);color:#efd18c;font-weight:800;cursor:pointer}
.se-tabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}
.se-tabs button{flex:none;background:#201b15;color:var(--se-mut);border:1px solid var(--se-b);border-radius:20px;padding:7px 13px;font-weight:700;font-size:13px;cursor:pointer}
.se-tabs button.on{background:var(--se-hit);color:#140406;border-color:var(--se-hit)}
.se-av{width:42px;height:42px;border-radius:50%;flex:none;display:grid;place-items:center;overflow:hidden;font-weight:900;font-size:14px;background:#29241c;border:2px solid #ffffff22}
.se-av img{width:100%;height:100%;object-fit:cover;object-position:top center}
.se-av img.logo{width:80%;height:80%;object-fit:contain}
.se-hero{border-radius:18px;padding:16px;border:1.5px solid var(--sc);background:linear-gradient(150deg,color-mix(in srgb,var(--sc) 18%,transparent) -10%,#15110c 60%);box-shadow:0 0 26px -10px var(--sc)}
.se-eye{font-size:10px;letter-spacing:1.6px;font-weight:900;color:#eac56e}
.se-hrow{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:6px}
.se-hrow h2{margin:0;font-size:26px;font-style:italic;font-weight:900}
.se-headline{margin-top:10px;font-size:15px;font-weight:900;color:var(--sc)}
.se-ring{width:100px;height:100px;border-radius:50%;flex:none;display:grid;place-items:center}
.se-ring>div{width:80px;height:80px;border-radius:50%;background:#13100b;display:grid;place-items:center;text-align:center}
.se-ring b{font-size:21px;display:block}
.se-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}
.se-kpi{background:#0009;border:1px solid var(--se-b);border-radius:10px;padding:8px 9px;min-width:0}.se-kpi b{display:block;font-size:15px}
.se-fail{border-radius:14px;padding:13px;border:1px solid #e45f5f88;background:rgba(228,95,95,.08)}
.se-fail .r{display:flex;justify-content:space-between;gap:8px;font-size:13px;margin-top:7px}
.se-chips{display:flex;gap:6px;flex-wrap:wrap}
.se-chips button{padding:6px 12px;border-radius:999px;border:1px solid var(--se-b);background:#201b15;color:var(--se-mut);font-weight:800;font-size:12px;cursor:pointer}
.se-chips button.on{background:var(--se-hit);color:#110708;border-color:var(--se-hit)}
.se-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.se-tile{position:relative;border:1.5px solid var(--c);border-radius:14px;padding:11px;background:linear-gradient(160deg,color-mix(in srgb,var(--c) 14%,transparent) -20%,var(--se-card) 55%);box-shadow:0 0 14px -6px var(--c);min-width:0}
.se-tile .n{position:absolute;top:8px;right:10px;font-size:11px;font-weight:900;color:var(--se-mut)}
.se-tile .top{display:flex;gap:9px;align-items:center}
.se-tile .nm{font-weight:800;font-size:14px;line-height:1.15;padding-right:16px}
.se-pk{margin-top:9px;display:inline-block;background:#000a;border:1px solid #fff2;border-radius:6px;padding:3px 8px;font-weight:800;font-style:italic;font-size:12px}
.se-ist{display:flex;justify-content:space-between;align-items:baseline;margin-top:8px;font-size:12px}
.se-ist b.v{font-size:17px;color:var(--se-txt)}
.se-bar{position:relative;height:8px;border-radius:4px;background:#2a251d;margin-top:8px}
.se-bar .f{position:absolute;left:0;top:0;bottom:0;border-radius:4px;opacity:.85}
.se-bar .l{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--se-line)}
.se-tf{display:flex;justify-content:space-between;margin-top:9px;font-size:12px}
.se-ticket{position:relative;background:#f4f1e8;color:#24211d;border-radius:6px;padding:18px 16px 24px;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;box-shadow:0 10px 30px #0008;-webkit-mask:radial-gradient(circle 7px at 50% 100%,#0000 98%,#000) 50% 100%/18px 100% repeat-x;mask:radial-gradient(circle 7px at 50% 100%,#0000 98%,#000) 50% 100%/18px 100% repeat-x}
.se-ticket h3{text-align:center;font-size:15px;letter-spacing:3px;margin:0}
.se-ticket .c{text-align:center;font-size:11px;color:#6a706b;margin-top:3px}
.se-dash{border-top:1.5px dashed #9aa19b;margin:12px 0}
.se-trow{display:grid;grid-template-columns:22px 1fr auto;gap:8px;align-items:start;padding:7px 4px;font-size:12.5px}
.se-trow .s{font-weight:900;font-size:15px}.se-trow .d{font-size:11px;color:#6a706b;margin-top:2px}.se-trow .q{text-align:right;font-weight:700}
.se-trow.lost{background:repeating-linear-gradient(-45deg,#e45f5f18 0 6px,transparent 6px 12px);border-radius:4px}
.se-sum{display:flex;justify-content:space-between;font-size:13px;padding:3px 0}
.se-stamp{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-14deg);border:4px solid var(--sc);color:var(--sc);font-weight:900;font-size:34px;letter-spacing:4px;padding:4px 16px;border-radius:8px;opacity:.75;pointer-events:none;font-family:system-ui,sans-serif}
.se-km{background:var(--se-card);border:1px solid var(--se-b);border-radius:16px;padding:14px}
.se-km h3{margin:0;font-size:16px;font-weight:900;font-style:italic}
.se-axis{display:flex;justify-content:space-between;font-size:10px;color:var(--se-mut);margin:12px 62px 6px 118px}
.se-krow{display:grid;grid-template-columns:110px 1fr 54px;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #ffffff0d}
.se-krow .nm{font-size:12.5px;font-weight:800;line-height:1.15}.se-krow .nm small{display:block;font-weight:600}
.se-track{position:relative;height:18px}
.se-track .mid{position:absolute;left:50%;top:-4px;bottom:-4px;width:2px;background:var(--se-line)}
.se-track .b{position:absolute;top:3px;height:12px;border-radius:3px}
.se-krow .v{text-align:right;font-weight:900;font-size:13px}
.se-verdict{margin-top:12px;padding:12px;border-radius:12px;background:#0008;font-size:13px;line-height:1.5}
.se-story{position:relative;overflow:hidden;border-radius:24px;padding:22px 18px;background:radial-gradient(circle at 20% 0%,color-mix(in srgb,var(--sc) 45%,transparent),transparent 55%),radial-gradient(circle at 100% 100%,#4d1d22,transparent 50%),#100708;border:1.5px solid var(--sc);min-height:620px;width:100%;max-width:380px;margin:0 auto;display:flex;flex-direction:column}
.se-story .brand{font-size:11px;letter-spacing:3px;font-weight:900;color:#eac56e}
.se-story .big{font-size:58px;font-weight:900;font-style:italic;line-height:1;margin-top:14px}
.se-story .sub{font-size:16px;font-weight:800;margin-top:6px;color:var(--sc)}
.se-dots{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:22px 0}
.se-dot{aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-weight:900;font-size:13px;color:#110607}
.se-story .list{flex:1;display:flex;flex-direction:column;gap:5px;font-size:12px}
.se-story .list div{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #ffffff10;padding-bottom:4px}
.se-story .foot{display:flex;justify-content:space-between;margin-top:14px;font-size:12px}
.se-story .foot b{display:block;font-size:18px}
.se-note{margin:0;font-size:11px;color:var(--se-mut);line-height:1.5}
.se-share{border:1px solid rgba(226,175,54,.45);background:rgba(115,43,50,.18);color:#f1d89d;border-radius:99px;padding:8px 14px;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit}
.se-share[aria-expanded="true"]{border-color:#4fca83}
.se-sharebar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.se-sharebar button{border:1px solid rgba(226,175,54,.45);background:rgba(115,43,50,.18);color:#f1d89d;border-radius:99px;padding:7px 12px;font-weight:800;font-size:12px;cursor:pointer;font-family:inherit}
.se-sharebar button:disabled{opacity:.6;cursor:wait}
.se-sharestatus{font-size:12px;font-weight:700;color:#4fca83}
`;

type View = "dashboard" | "ticket" | "knapp" | "story";

export default function SlipEvaluation({
  slip, slipNumber, onBack, portraitFor, logoFor,
}: {
  slip: EvalSlip;
  slipNumber: number;
  onBack: () => void;
  portraitFor: (p: EvalPick) => string | undefined;
  logoFor: (p: EvalPick) => string | undefined;
}) {
  const [view, setView] = useState<View>("dashboard");
  const [filter, setFilter] = useState<"alle" | "gewonnen" | "verloren">("alle");
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState("");

  async function share(kind: "image" | "text" | "tiktok") {
    setShareBusy(true);
    setShareStatus("");
    try {
      // Erst beim Klick laden – die Auswertung bleibt schlank.
      const [{ shareSlipText, shareMessage }, tiktok, { shareEvaluationImage }] = await Promise.all([import("./shareSlip"), import("./shareTiktok"), import("./shareEvaluation")]);
      let handle = "@courtedge";
      try { handle = window.localStorage.getItem(tiktok.HANDLE_STORAGE_KEY) ?? handle; } catch { /* Speicher gesperrt */ }
      const saved = slip as unknown as SavedSlip;
      // „Bild“ = genau diese Auswertung (für dich, mit Quoten); TikTok = quotenfreies Ergebnisbild
      const outcome = kind === "image" ? await shareEvaluationImage(slip, slipNumber, (p) => (p.type === "Spieler" ? portraitFor(p) : undefined) ?? logoFor(p))
        : kind === "text" ? await shareSlipText(saved, slipNumber)
        : await tiktok.shareResultImage(slip.picks, tiktok.normalizeHandle(handle), slip.createdAt);
      setShareStatus(kind === "tiktok" && outcome === "downloaded" ? "Bild gespeichert, Beschreibung kopiert." : shareMessage[outcome]);
      if (outcome !== "cancelled") setShareOpen(false);
    } catch (error) {
      console.warn("Auswertung teilen fehlgeschlagen:", error);
      setShareStatus("Teilen hat nicht geklappt.");
    } finally {
      setShareBusy(false);
    }
  }

  const P = slip.picks;
  const won = P.filter((p) => p.result === "gewonnen");
  const lost = P.filter((p) => p.result === "verloren");
  const open = P.filter((p) => !p.result || p.result === "offen").length;
  const decided = won.length + lost.length;
  const rate = decided ? (won.length / decided) * 100 : null;
  const status = slip.status.toLowerCase();
  const sc = status === "gewonnen" ? "#4fca83" : status === "verloren" ? "#e45f5f" : "#7fc8f2";

  const active = P.filter((p) => p.result !== "push" && p.result !== "void");
  const totalQ = active.length && active.every((p) => validOdds(p.odds)) ? active.reduce((x, p) => x * (p.odds as number), 1) : undefined;
  const pot = totalQ !== undefined ? slip.stake * totalQ : undefined;
  const withOdds = P.filter((p) => validOdds(p.odds));
  const avgQ = withOdds.length ? withOdds.reduce((s, p) => s + (p.odds as number), 0) / withOdds.length : undefined;
  const units = P.reduce((s, p) => s + (p.result === "gewonnen" && validOdds(p.odds) ? p.odds - 1 : p.result === "verloren" ? -1 : 0), 0);
  const unitsTxt = `${units > 0 ? "+" : ""}${de(units)}`;
  const nr = String(slipNumber).padStart(4, "0");
  const date = new Date(slip.createdAt).toLocaleString("de-DE");

  const headline =
    status === "gewonnen" ? `✅ Gewonnen${pot !== undefined ? ` · ${eur(pot)}` : ""}`
    : status === "verloren" ? (lost.length === 1 && won.length > 0 ? `💔 Knapp verloren – ${won.length} von ${P.length} getroffen` : `❌ Verloren – ${lost.length} Tipps daneben`)
    : `⏳ Läuft noch – ${open} offen`;

  const Avatar = ({ p }: { p: EvalPick }) => {
    const portrait = p.type === "Spieler" ? portraitFor(p) : undefined;
    const logo = portrait ? undefined : logoFor(p);
    return (
      <div className="se-av">
        {portrait ? <img src={portrait} alt={p.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          : logo ? <img className="logo" src={logo} alt={p.name} loading="lazy" />
          : initials(p.name)}
      </div>
    );
  };

  /* ---------- 1 Dashboard ---------- */
  const shown = filter === "alle" ? P : P.filter((p) => p.result === filter);
  const dashboard = (
    <>
      <div className="se-hero">
        <div className="se-eye">SCHEIN-AUSWERTUNG</div>
        <div className="se-hrow">
          <div style={{ minWidth: 0 }}>
            <h2>Schein #{nr}</h2>
            <small>{date} · {P.length} Tipps</small>
            <div className="se-headline">{headline}</div>
          </div>
          <div className="se-ring" style={{ background: `conic-gradient(${sc} ${rate ?? 0}%, #2a251d 0)` }}>
            <div><span><b>{rate === null ? "–" : `${num(rate)}%`}</b><small>Treffer</small></span></div>
          </div>
        </div>
        <div className="se-kpis">
          <div className="se-kpi"><small>Einsatz</small><b>{eur(slip.stake)}</b></div>
          <div className="se-kpi"><small>Gesamtquote</small><b>{totalQ !== undefined ? de(totalQ) : "–"}</b></div>
          <div className="se-kpi"><small>{status === "gewonnen" ? "Auszahlung" : "Möglicher Gewinn"}</small>
            <b style={status === "verloren" ? { textDecoration: "line-through", color: "var(--se-mut)" } : undefined}>{pot !== undefined ? eur(pot) : "–"}</b></div>
        </div>
      </div>
      {lost.length > 0 && (
        <div className="se-fail">
          <b className="missc">{lost.length === 1 ? "Daran ist der Schein gescheitert" : `${lost.length} Tipps daneben`}</b>
          {lost.map((p) => {
            const m = margin(p);
            return (
              <div className="r" key={p.id}>
                <span><b>{p.name}</b> <span className="mut">· {title(p)}</span></span>
                <b className="missc" style={{ whiteSpace: "nowrap" }}>Ist {istText(p)}{m !== undefined ? ` · ${num(-m)} ${p.direction === "UNDER" ? "zu viel" : "gefehlt"}` : ""}</b>
              </div>
            );
          })}
        </div>
      )}
      <div className="se-kpis" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 0 }}>
        <div className="se-kpi"><small>Ø Quote</small><b>{avgQ !== undefined ? de(avgQ) : "–"}</b></div>
        <div className="se-kpi"><small>Als Einzelwetten</small><b className={units >= 0 ? "hitc" : "missc"}>{unitsTxt} Einheiten</b></div>
      </div>
      <div className="se-chips">
        {([["alle", `Alle ${P.length}`], ["gewonnen", `✓ Gewonnen ${won.length}`], ["verloren", `✗ Verloren ${lost.length}`]] as const).map(([k, l]) => (
          <button type="button" key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <div className="se-grid">
        {shown.map((p) => {
          const m = margin(p);
          const v = p.actualValue ?? 0;
          const max = Math.max(p.line * 1.6, v * 1.1, 1);
          return (
            <div className="se-tile" key={p.id} style={{ ["--c" as string]: col(p.result) }}>
              <span className="n">#{P.indexOf(p) + 1}</span>
              <div className="top"><Avatar p={p} /><div style={{ minWidth: 0 }}><div className="nm">{p.name}</div><small>{p.gameLabel}</small></div></div>
              <div className="se-pk">{title(p)}</div>
              <div className="se-ist">
                <span className="mut">Ist <b className="v">{istText(p)}</b></span>
                {m !== undefined && <b style={{ fontSize: 12, color: m >= 0 ? "var(--se-hit)" : "var(--se-miss)" }}>{m >= 0 ? `+${num(m)} Puffer` : `${num(-m)} ${p.direction === "UNDER" ? "zu viel" : "gefehlt"}`}</b>}
              </div>
              {m !== undefined && (
                <div className="se-bar">
                  <div className="f" style={{ width: `${Math.min(100, (v / max) * 100)}%`, background: col(p.result) }} />
                  <div className="l" style={{ left: `${(p.line / max) * 100}%` }} />
                </div>
              )}
              <div className="se-tf"><b style={{ color: col(p.result) }}>{label(p.result)}</b><span className="mut">{validOdds(p.odds) ? `Quote ${de(p.odds)}` : ""}</span></div>
              {p.resultReason && <small style={{ display: "block", marginTop: 5, fontSize: 10 }}>{p.resultReason}</small>}
            </div>
          );
        })}
      </div>
    </>
  );

  /* ---------- 2 Ticket ---------- */
  const ticket = (
    <div className="se-ticket">
      <h3>COURTVISION</h3>
      <div className="c">WETTSCHEIN #{nr} · {date}</div>
      <div className="se-dash" />
      {P.map((p) => (
        <div className={`se-trow ${p.result === "verloren" ? "lost" : ""}`} key={p.id}>
          <span className="s" style={{ color: p.result === "gewonnen" ? "#8a1f2a" : p.result === "verloren" ? "#c53b3b" : "#a07a2c" }}>{p.result === "gewonnen" ? "✓" : p.result === "verloren" ? "✗" : "•"}</span>
          <div><b>{p.name}</b><div className="d">{title(p)} · Ist {istText(p)}</div></div>
          <span className="q">{validOdds(p.odds) ? de(p.odds) : "–"}</span>
        </div>
      ))}
      <div className="se-dash" />
      <div className="se-sum"><span>Treffer</span><b>{won.length}/{P.length}{rate !== null ? ` (${num(rate)} %)` : ""}</b></div>
      <div className="se-sum"><span>Gesamtquote</span><b>{totalQ !== undefined ? de(totalQ) : "–"}</b></div>
      <div className="se-sum"><span>Einsatz</span><b>{eur(slip.stake)}</b></div>
      <div className="se-sum"><span>Auszahlung</span><b>{status === "gewonnen" && pot !== undefined ? eur(pot) : status === "verloren" ? <>0,00 € {pot !== undefined && <s style={{ color: "#9aa19b" }}>{eur(pot)}</s>}</> : "offen"}</b></div>
      <div className="se-stamp">{slip.status.toUpperCase()}</div>
    </div>
  );

  /* ---------- 3 Knapp-o-Meter ---------- */
  const linePicks = P.filter((p) => margin(p) !== undefined).sort((a, b) => (margin(a) as number) - (margin(b) as number));
  const range = Math.max(5, ...linePicks.map((p) => Math.abs(margin(p) as number)));
  const close = linePicks.filter((p) => (margin(p) as number) >= 0 && (margin(p) as number) <= 2);
  const otherPicks = P.filter((p) => margin(p) === undefined);
  const knapp = (
    <div className="se-km">
      <h3>📏 Wie knapp war&apos;s?</h3>
      <small>Sortiert vom knappsten Tipp. Mitte = Linie, rechts = Puffer, links = gefehlt.</small>
      <div className="se-axis"><span>gefehlt</span><span>Linie</span><span>Puffer</span></div>
      {linePicks.map((p) => {
        const m = margin(p) as number;
        const w = Math.max((Math.abs(m) / range) * 50, 1.5);
        return (
          <div className="se-krow" key={p.id}>
            <div className="nm">{lastName(p.name)}<small>{title(p)}</small></div>
            <div className="se-track">
              <div className="mid" />
              <div className="b" style={{ ...(m >= 0 ? { left: "50%" } : { right: "50%" }), width: `${w}%`, background: m >= 0 ? "var(--se-hit)" : "var(--se-miss)" }} />
            </div>
            <div className="v" style={{ color: m >= 0 ? "var(--se-hit)" : "var(--se-miss)" }}>{m >= 0 ? "+" : "−"}{num(Math.abs(m))}</div>
          </div>
        );
      })}
      {otherPicks.length > 0 && (
        <div className="se-krow">
          <div className="nm">Sonstige<small>{otherPicks.length} Tipps (DD, Sieger …)</small></div>
          <div className="mut" style={{ fontSize: 12 }}>{otherPicks.filter((p) => p.result === "gewonnen").length}/{otherPicks.length} geschafft</div>
          <div className="v" style={{ color: otherPicks.every((p) => p.result === "gewonnen") ? "var(--se-hit)" : "var(--se-miss)" }}>{otherPicks.every((p) => p.result === "gewonnen") ? "✓" : "✗"}</div>
        </div>
      )}
      <div className="se-verdict">
        🧠 <b>Fazit:</b>{" "}
        {lost.length === 0 ? "Kein Tipp daneben. " : `${lost.length} Tipp${lost.length > 1 ? "s haben" : " hat"} den Schein gekostet (${lost.map((p) => { const m = margin(p); return `${lastName(p.name)}${m !== undefined ? ` ${num(-m)} ${p.direction === "UNDER" ? "zu viel" : "zu wenig"}` : ""}`; }).join(", ")}). `}
        {close.length > 0 && `${close.length} weitere${close.length === 1 ? "r Tipp war" : " Tipps waren"} mit höchstens 2 Punkten Puffer sehr knapp (${close.map((p) => lastName(p.name)).join(", ")}). `}
        Als Einzelwetten wären es <b className={units >= 0 ? "hitc" : "missc"}>{unitsTxt} Einheiten</b> gewesen.
      </div>
    </div>
  );

  /* ---------- 4 Story ---------- */
  const story = (
    <>
      <div className="se-story">
        <div className="brand">COURTVISION · SCHEIN #{nr}</div>
        <div className="big">{won.length}/{P.length}</div>
        <div className="sub">{headline.replace(/^(💔|❌|✅|⏳) /, "")}</div>
        <div className="se-dots">
          {P.map((p) => <div className="se-dot" key={p.id} title={p.name} style={{ background: col(p.result) }}>{p.result === "gewonnen" ? "✓" : p.result === "verloren" ? "✗" : "•"}</div>)}
        </div>
        <div className="list">
          {P.map((p) => <div key={p.id}><span>{p.result === "gewonnen" ? "✅" : p.result === "verloren" ? "❌" : "⏳"} {lastName(p.name)} · {title(p)}</span><b>{istText(p)}</b></div>)}
        </div>
        <div className="foot">
          <div><small>Gesamtquote</small><b>{totalQ !== undefined ? de(totalQ) : "–"}</b></div>
          <div><small>Einsatz</small><b>{eur(slip.stake)}</b></div>
          <div style={{ textAlign: "right" }}><small>Einzeln</small><b className={units >= 0 ? "hitc" : "missc"}>{unitsTxt} E</b></div>
        </div>
      </div>
      <p className="se-note" style={{ textAlign: "center" }}>Tipp: Mach einen Screenshot, um die Karte zu teilen.</p>
    </>
  );

  const VIEWS: [View, string][] = [["dashboard", "📊 Dashboard"], ["ticket", "🧾 Ticket"], ["knapp", "📏 Knapp-o-Meter"], ["story", "📱 Story"]];

  return (
    <div className="se" style={{ ["--sc" as string]: sc }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <button type="button" className="se-back" onClick={onBack}><ArrowLeft size={17} /> Zurück zu meinen Scheinen</button>
        <button type="button" className="se-share" aria-expanded={shareOpen} onClick={() => { setShareOpen((v) => !v); setShareStatus(""); }}>📤 Teilen</button>
      </div>
      {(shareOpen || shareStatus) && (
        <div className="se-sharebar">
          {shareOpen && (
            <>
              <button type="button" disabled={shareBusy} onClick={() => share("image")}>🖼️ Bild</button>
              <button type="button" disabled={shareBusy} onClick={() => share("text")}>📝 Text</button>
              <button type="button" disabled={shareBusy} onClick={() => share("tiktok")}>🎬 TikTok (ohne Quoten)</button>
              {shareBusy && <span className="se-note">Wird erstellt …</span>}
            </>
          )}
          {shareStatus && <span role="status" className="se-sharestatus">{shareStatus}</span>}
        </div>
      )}
      <div className="se-tabs">
        {VIEWS.map(([k, l]) => <button type="button" key={k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{l}</button>)}
      </div>
      {view === "dashboard" ? dashboard : view === "ticket" ? ticket : view === "knapp" ? knapp : story}
      <p className="se-note">Trefferquote zählt nur gewonnene und verlorene Tipps, Push und VOID nicht. Ein einziger verlorener Tipp macht den ganzen Kombischein verloren.</p>
    </div>
  );
}
