/*
 * TikTok-/Reels-Export: Bilder im Hochformat 9:16 (1080×1920).
 *
 * Erzeugt ein Titelbild plus ein Bild pro Tipp – auf TikTok als Foto-Karussell
 * hochladbar. Bewusst als STATISTIK aufbereitet, nicht als Wett-Tipp:
 *   - keine Quoten, kein EV, keine Buchmacher-Namen,
 *   - keine ESPN-Logos oder Spielerfotos (Marken-/Bildrechte), sondern
 *     Initialen in Teamfarben,
 *   - die Linie genau wie in der App („Über 24,5 Punkte“),
 *   - Hinweis „Statistische Prognose · keine Garantie · 18+“ auf jedem Bild.
 * Der Account-Name wird als Wasserzeichen eingeblendet.
 */

import { sportPickText } from "../../lib/nba/picks";
import { nativeShareFiles } from "./nativeShare";
import type { Pick } from "./CombinedPicks";
import { TEAM_COLORS, buildRow, isHit, isMilestone, type Row } from "./AnalysisBoard";
import { shareText, type ShareOutcome } from "./shareSlip";
import { dayKey, loadRecord, rememberTips, type SettlePick, type TipRecord } from "./tipHistory";

export const W = 1080;
export const H = 1920;
export const PAD = 72;

export const C = {
  bg1: "#120607", bg2: "#22090c", card: "rgba(0,0,0,.42)", text: "#f6f2ee", muted: "#b0a79c",
  accent: "#e23c3c", hit: "#4fca83", miss: "#e0645f", under: "#56b9f2", line: "#f3c84b",
};

export const HANDLE_STORAGE_KEY = "cv-tiktok-handle";

export function normalizeHandle(raw: string): string {
  const clean = raw.trim().replace(/^@+/, "").replace(/\s+/g, "");
  return clean ? `@${clean}` : "";
}

/* ---------- Schriften: dieselben wie in der App (next/font) ---------- */

export type Fonts = { display: string; body: string };

export async function resolveFonts(): Promise<Fonts> {
  const fallback = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const fonts: Fonts = { display: fallback, body: fallback };
  if (typeof document === "undefined") return fonts;
  const style = getComputedStyle(document.documentElement);
  const display = style.getPropertyValue("--cv-font-display").trim();
  const body = style.getPropertyValue("--cv-font-body").trim();
  if (display) fonts.display = `${display}, ${fallback}`;
  if (body) fonts.body = `${body}, ${fallback}`;
  try {
    await Promise.all([
      document.fonts.load(`400 80px ${fonts.display}`),
      document.fonts.load(`700 40px ${fonts.body}`),
      document.fonts.load(`400 40px ${fonts.body}`),
    ]);
  } catch {
    // Systemschrift reicht notfalls
  }
  return fonts;
}

/* ---------- Texte ---------- */

const de1 = (x: number) => x.toFixed(1).replace(".", ",");

function unit(pick: Pick): string {
  if (pick.sport) return pick.unitLabel ?? "";
  switch (pick.market) {
    case "PTS": case "TEAM": case "TOTAL": return "Punkte";
    case "REB": return "Rebounds";
    case "AST": return "Assists";
    case "3PM": return "Dreier";
    default: return "";
  }
}

/** „Über 24,5 Punkte“, „Unter 9 Rebounds“, „Double-Double“, „gewinnt das Spiel“ … */
export function targetText(pick: Pick): string {
  // Andere Sportarten: nur die Auswahl („Ja“, „Über 4,5“) – der Markt steht daneben
  if (pick.sport && pick.label) return sportPickText(pick);
  if (pick.market === "DD") return pick.direction === "UNDER" ? "kein Double-Double" : "Double-Double";
  if (pick.market === "TD") return pick.direction === "UNDER" ? "kein Triple-Double" : "Triple-Double";
  if (pick.market === "WINNER" || pick.direction === "SIEG") return "gewinnt das Spiel";
  if (pick.market === "HANDICAP") {
    const margin = Math.abs(pick.line);
    return pick.line < 0
      ? `gewinnt mit mehr als ${lineText(margin)} Punkten`
      : `verliert mit weniger als ${lineText(margin)} Punkten`;
  }
  // Genau die Linie aus der App („Über 11,5“, „Unter 20“) – nicht umrechnen,
  // sonst weicht das Bild vom Schein ab.
  const what = pick.market === "TOTAL" ? "Punkte im Spiel" : pick.market === "TEAM" ? "Team-Punkte" : unit(pick);
  return `${pick.direction === "UNDER" ? "Unter" : "Über"} ${lineText(pick.line)} ${what}`;
}

/** 11.5 → „11,5“, 20 → „20“ */
function lineText(line: number): string {
  return Number.isInteger(line) ? String(line) : line.toFixed(1).replace(".", ",");
}

function teamOf(row: Row): string | undefined {
  return row.team?.toUpperCase();
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
}

function factorLines(pick: Pick): string[] {
  return (pick.factors ?? [])
    .filter((f) => (f.percent !== undefined && Math.abs(f.percent) >= 0.5) || (f.points !== undefined && Math.abs(f.points) >= 0.3))
    .sort((a, b) => Math.abs(b.points ?? (b.percent ?? 0) / 4) - Math.abs(a.points ?? (a.percent ?? 0) / 4))
    .slice(0, 3)
    .map((f) => {
      const change = f.points !== undefined
        ? `${f.points >= 0 ? "+" : "−"}${de1(Math.abs(f.points))}`
        : `${(f.percent ?? 0) >= 0 ? "+" : "−"}${de1(Math.abs(f.percent ?? 0))} %`;
      return `${f.label} (${change})`;
    });
}

export function tiktokCaption(picks: Pick[], handle: string, record?: TipRecord): string {
  const date = new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
  const lines = picks.map((pick) => {
    const showValue = Number.isFinite(pick.value) && !isMilestone(pick) && pick.market !== "WINNER" && pick.market !== "HANDICAP";
    if (pick.sport) return `${SPORT_META[pick.sport].emoji} ${pick.gameLabel} – ${pick.name}: ${targetText(pick)}`;
    return `🏀 ${pick.name}: ${targetText(pick)}${showValue ? ` (Prognose ${de1(pick.value)})` : ""}`;
  });
  const meta = picks[0]?.sport ? SPORT_META[picks[0].sport] : undefined;
  return [
    `${meta?.title ?? "NBA"}-Prognosen ${date} 📊`,
    "",
    ...lines,
    "",
    record?.last && record.overall
      ? `Bilanz ${record.last.label}: ${record.last.hits}/${record.last.total} · Gesamt ${record.overall.hits}/${record.overall.total}`
      : "",
    "Statistische Prognose, keine Garantie. 18+",
    handle ? `Folg ${handle} für tägliche Analysen.` : "",
    meta?.tags ?? "#nba #basketball #nbastats #nbadeutschland",
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
}

const SPORT_META: Record<"Fußball" | "Eishockey" | "NFL" | "BB EU", { emoji: string; title: string; tags: string }> = {
  "BB EU": { emoji: "🏀", title: "Basketball International", tags: "#euroleague #bbl #nbl #basketball #sportwetten" },
  "Fußball": { emoji: "⚽", title: "Fußball", tags: "#fussball #bundesliga #fussballtipps #sportwetten" },
  "Eishockey": { emoji: "🏒", title: "NHL", tags: "#nhl #eishockey #hockey #sportwetten" },
  "NFL": { emoji: "🏈", title: "NFL", tags: "#nfl #americanfootball #footballdeutschland #sportwetten" },
};

/* ---------- Zeichnen ---------- */

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** Größte Schriftgröße (bis max), bei der der Text in maxWidth passt. */
export function fitSize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, max: number, min: number, make: (size: number) => string): number {
  for (let size = max; size > min; size -= 4) {
    ctx.font = make(size);
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = make(min);
  return min;
}

export function background(ctx: CanvasRenderingContext2D, teamColor?: string) {
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, teamColor ?? C.bg2);
  bg.addColorStop(0.38, C.bg2);
  bg.addColorStop(1, C.bg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // Dezente diagonale Streifen
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  for (let x = -H; x < W; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }
  ctx.restore();
}

/** Kopf und Fuß: Account-Name, Datum, Hinweis. TikTok blendet oben/unten UI ein → genug Abstand. */
export function frame(ctx: CanvasRenderingContext2D, fonts: Fonts, handle: string, page: string) {
  const top = 150;
  ctx.textAlign = "left";
  ctx.fillStyle = C.accent;
  ctx.font = `400 54px ${fonts.display}`;
  ctx.fillText(handle || "NBA-ANALYSE", PAD, top);
  ctx.textAlign = "right";
  ctx.fillStyle = C.muted;
  ctx.font = `500 34px ${fonts.body}`;
  ctx.fillText(`${new Date().toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}${page ? ` · ${page}` : ""}`, W - PAD, top);
  ctx.textAlign = "left";

  ctx.fillStyle = C.accent;
  ctx.fillRect(PAD, top + 26, W - PAD * 2, 4);

  // Fuß über dem Bereich, den TikTok mit Beschreibung/Buttons überdeckt
  const foot = H - 330;
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = `400 30px ${fonts.body}`;
  ctx.fillText("Statistische Prognose · keine Garantie · 18+", W / 2, foot);
  ctx.textAlign = "left";
}

/** Bilanz-Kasten unten auf Zettel-Bildern (Kombi und Spieltag). */
export function drawRecordBox(ctx: CanvasRenderingContext2D, fonts: Fonts, record: TipRecord, y = 1402) {
  const boxH = 128;
  roundRect(ctx, PAD - 16, y, W - PAD * 2 + 32, boxH, 20);
  ctx.fillStyle = "rgba(0,0,0,.55)";
  ctx.fill();
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = C.accent;
  ctx.font = `400 40px ${fonts.display}`;
  ctx.fillText("MEINE BILANZ", PAD + 8, y + 52);
  ctx.font = `600 32px ${fonts.body}`;
  if (record.last && record.overall) {
    const { last, overall } = record;
    ctx.fillStyle = C.text;
    ctx.fillText(fit(ctx, `${last.label}: ${last.hits}/${last.total} richtig`, 560), PAD + 8, y + 102);
    ctx.textAlign = "right";
    const share = overall.total ? Math.round((overall.hits / overall.total) * 100) : 0;
    ctx.fillStyle = share >= 50 ? C.hit : C.miss;
    ctx.fillText(`Gesamt ${overall.hits}/${overall.total} (${share} %)`, W - PAD - 8, y + 102);
    ctx.textAlign = "left";
  } else {
    ctx.fillStyle = C.muted;
    ctx.fillText(record.pending ? "Wird nach den Spielen ausgewertet" : "Startet heute – ab morgen hier", PAD + 8, y + 102);
  }
}

function rateText(row: Row): string {
  if (row.rateSource === "hist" && row.values.length) return `${row.hits}/${row.values.length}`;
  return row.rate !== undefined ? `${Math.round(row.rate * 100)} %` : "–";
}

const MAX_SHEET_ROWS = 14;

/** Titelbild: nur die Tipps aus der Kombi, als Liste, mit Bilanz. */
function drawKombiSheet(ctx: CanvasRenderingContext2D, fonts: Fonts, rows: Row[], handle: string, record: TipRecord, withSwipe: boolean) {
  frame(ctx, fonts, handle, "");

  ctx.fillStyle = C.text;
  ctx.font = `400 104px ${fonts.display}`;
  // „Prognosen“ statt „Tipps“ – klingt für TikTok weniger nach Wetten
  fitSize(ctx, "MEINE PROGNOSEN", W - PAD * 2, 104, 72, (size) => `400 ${size}px ${fonts.display}`);
  ctx.fillText("MEINE PROGNOSEN", PAD, 300);
  ctx.fillStyle = C.accent;
  ctx.font = `400 52px ${fonts.display}`;
  ctx.fillText(`${dayKey().label.toUpperCase()} · ${rows.length} ${rows.length === 1 ? "PROGNOSE" : "PROGNOSEN"}`, PAD, 366);

  const headY = 430;
  const colName = PAD + 24, colGoal = PAD + 440, colRate = W - PAD;
  ctx.fillStyle = C.muted;
  ctx.font = `600 26px ${fonts.body}`;
  ctx.fillText("SPIELER / TEAM", colName, headY);
  ctx.fillText("PROGNOSE", colGoal, headY);
  ctx.textAlign = "right";
  ctx.fillText("TREFFER", colRate, headY);
  ctx.textAlign = "left";

  const shown = rows.slice(0, MAX_SHEET_ROWS);
  const more = rows.length - shown.length;
  const top = headY + 22;
  const bottom = (withSwipe ? 1290 : 1340) - (more > 0 ? 44 : 0);
  const gap = 10;
  const rowH = Math.min(120, (bottom - top - gap * (shown.length - 1)) / Math.max(1, shown.length));
  const detailed = rowH >= 82;

  shown.forEach((row, i) => {
    const { pick } = row;
    const y = top + i * (rowH + gap);
    roundRect(ctx, PAD - 16, y, W - PAD * 2 + 32, rowH, 16);
    ctx.fillStyle = i % 2 ? "rgba(0,0,0,.30)" : "rgba(0,0,0,.46)";
    ctx.fill();
    const team = teamOf(row);
    ctx.fillStyle = team ? TEAM_COLORS[team] ?? C.accent : C.accent;
    roundRect(ctx, PAD - 16, y, 14, rowH, 7);
    ctx.fill();

    const nameSize = Math.round(Math.min(40, rowH * (detailed ? 0.36 : 0.5)));
    const hasSub = detailed && pick.gameLabel !== pick.name;
    const nameY = hasSub ? y + rowH * 0.46 : y + rowH / 2 + nameSize * 0.36;
    ctx.fillStyle = C.text;
    // Lange Namen erst verkleinern, erst dann kürzen
    fitSize(ctx, pick.name, colGoal - colName - 24, nameSize, Math.round(nameSize * 0.72), (size) => `700 ${size}px ${fonts.body}`);
    ctx.fillText(fit(ctx, pick.name, colGoal - colName - 24), colName, nameY);
    if (hasSub) {
      ctx.fillStyle = C.muted;
      ctx.font = `500 ${Math.round(nameSize * 0.68)}px ${fonts.body}`;
      ctx.fillText(fit(ctx, pick.gameLabel, colGoal - colName - 24), colName, nameY + nameSize * 1.05);
    }

    const goal = targetText(pick).toUpperCase();
    const goalSize = fitSize(ctx, goal, colRate - colGoal - 130, Math.round(Math.min(52, rowH * 0.5)), 24, (s) => `400 ${s}px ${fonts.display}`);
    ctx.fillStyle = pick.direction === "UNDER" ? C.under : C.hit;
    ctx.fillText(fit(ctx, goal, colRate - colGoal - 130), colGoal, y + rowH / 2 + goalSize * 0.34);

    const rate = rateText(row);
    const rateColor = row.rate === undefined ? C.muted : row.rate >= 0.7 ? C.hit : row.rate >= 0.55 ? C.line : C.miss;
    ctx.textAlign = "right";
    ctx.fillStyle = rateColor;
    ctx.font = `700 ${Math.round(Math.min(36, rowH * 0.38))}px ${fonts.body}`;
    ctx.fillText(rate, colRate, y + rowH / 2 + Math.min(36, rowH * 0.38) * 0.36);
    ctx.textAlign = "left";
  });

  ctx.textAlign = "center";
  if (more > 0) {
    ctx.fillStyle = C.muted;
    ctx.font = `500 30px ${fonts.body}`;
    ctx.fillText(`+ ${more} weitere`, W / 2, bottom + 34);
  }
  if (withSwipe) {
    ctx.fillStyle = C.text;
    ctx.font = `400 40px ${fonts.display}`;
    ctx.fillText("WISCHEN FÜR DIE ANALYSE  →", W / 2, 1334);
  }
  ctx.fillStyle = C.muted;
  ctx.font = `400 24px ${fonts.body}`;
  ctx.fillText("Treffer = in den letzten Spielen geschafft · % = Chance laut Modell", W / 2, 1380);
  ctx.textAlign = "left";

  if (!rows[0]?.pick.sport) drawRecordBox(ctx, fonts, record);
}

function drawPickSlide(ctx: CanvasRenderingContext2D, fonts: Fonts, row: Row, handle: string, page: string) {
  const { pick } = row;
  const team = teamOf(row);
  const teamColor = team ? TEAM_COLORS[team] : undefined;
  frame(ctx, fonts, handle, page);

  // Spiel
  ctx.fillStyle = C.muted;
  ctx.font = `600 36px ${fonts.body}`;
  ctx.fillText(fit(ctx, pick.gameLabel.toUpperCase(), W - PAD * 2), PAD, 270);

  // Avatar mit Initialen (keine fremden Fotos/Logos)
  const r = 92, cx = PAD + r, cy = 400;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = teamColor ?? "#3a2326";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(255,255,255,.25)";
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  if (pick.sport) {
    ctx.font = `92px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.fillText(SPORT_META[pick.sport].emoji, cx, cy + 32);
  } else {
    ctx.font = `400 92px ${fonts.display}`;
    ctx.fillText(initials(pick.name), cx, cy + 32);
  }
  ctx.textAlign = "left";

  // Name (andere Sportarten: oben der Markt, groß die Auswahl)
  const nameX = cx + r + 36, nameW = W - PAD - nameX;
  const parts = pick.name.split(" ");
  const first = pick.sport ? pick.name : parts.length > 1 ? parts.slice(0, -1).join(" ") : "";
  const last = pick.sport ? sportPickText(pick) : parts[parts.length - 1] ?? pick.name;
  ctx.fillStyle = C.muted;
  ctx.font = `500 44px ${fonts.body}`;
  if (first) ctx.fillText(fit(ctx, first, nameW), nameX, cy - 30);
  ctx.fillStyle = C.text;
  fitSize(ctx, last.toUpperCase(), nameW, 120, 60, (s) => `400 ${s}px ${fonts.display}`);
  ctx.fillText(last.toUpperCase(), nameX, first ? cy + 74 : cy + 40);
  if (team && !pick.sport) {
    ctx.fillStyle = C.muted;
    ctx.font = `600 32px ${fonts.body}`;
    ctx.fillText(team, nameX, cy + 120);
  }

  // Ziel + Prognose
  const goalY = 580;
  roundRect(ctx, PAD, goalY, W - PAD * 2, 250, 30);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.strokeStyle = pick.direction === "UNDER" ? C.under : C.hit;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = `600 34px ${fonts.body}`;
  ctx.fillText(pick.sport ? "TREFFERQUOTE" : "MEINE PROGNOSE", W / 2, goalY + 62);
  const goal = pick.sport
    ? (row.rate !== undefined ? `${Math.round(row.rate * 100)} %` : "–")
    : targetText(pick).toUpperCase();
  ctx.fillStyle = pick.direction === "UNDER" ? C.under : C.hit;
  fitSize(ctx, goal, W - PAD * 2 - 60, 110, 56, (s) => `400 ${s}px ${fonts.display}`);
  ctx.fillText(goal, W / 2, goalY + 160);
  if (Number.isFinite(pick.value) && !isMilestone(pick) && pick.market !== "WINNER") {
    ctx.fillStyle = C.text;
    ctx.font = `500 36px ${fonts.body}`;
    ctx.fillText(`Erwartet: ${de1(pick.value)} ${unit(pick)}`.trim(), W / 2, goalY + 218);
  }
  ctx.textAlign = "left";

  // Verlauf
  const chartTop = 900;
  const values = row.values;
  const hits = values.filter((v) => isHit(pick, v)).length;
  ctx.fillStyle = C.text;
  ctx.font = `400 64px ${fonts.display}`;
  if (values.length) {
    const head = `${hits} VON ${values.length} SPIELEN`;
    ctx.fillText(head, PAD, chartTop);
    ctx.fillStyle = C.muted;
    ctx.font = `500 32px ${fonts.body}`;
    ctx.fillText("geschafft (letzte Spiele, links neu → rechts alt)", PAD, chartTop + 46);
  } else {
    ctx.fillText("NOCH KEINE VERLAUFSDATEN", PAD, chartTop);
  }

  const chartY = chartTop + 90, chartH = 250, chartW = W - PAD * 2;
  if (values.length) {
    const milestone = isMilestone(pick);
    const max = milestone ? 1 : Math.max(1, ...values, pick.line * 1.25);
    const gap = 8;
    const barW = (chartW - gap * (values.length - 1)) / values.length;
    values.forEach((value, i) => {
      const hit = isHit(pick, value);
      const hh = milestone ? (value ? chartH : chartH * 0.15) : Math.max(chartH * 0.06, (value / max) * chartH);
      const bx = PAD + i * (barW + gap);
      const by = chartY + chartH - hh;
      const g = ctx.createLinearGradient(0, by, 0, by + hh);
      g.addColorStop(0, hit ? "#5fe097" : "#ef7d77");
      g.addColorStop(1, hit ? "#237a4b" : "#9e3539");
      ctx.fillStyle = g;
      roundRect(ctx, bx, by, barW, hh, Math.min(8, barW / 2));
      ctx.fill();
      if (!milestone && barW >= 40) {
        ctx.fillStyle = C.text;
        ctx.textAlign = "center";
        ctx.font = `600 ${barW >= 56 ? 28 : 22}px ${fonts.body}`;
        ctx.fillText(String(Math.round(value)), bx + barW / 2, by - 10);
        ctx.textAlign = "left";
      }
    });
    if (!milestone && pick.market !== "WINNER" && pick.market !== "HANDICAP" && pick.line > 0) {
      const ly = chartY + chartH - (pick.line / max) * chartH;
      ctx.save();
      ctx.setLineDash([14, 10]);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(PAD, ly);
      ctx.lineTo(PAD + chartW, ly);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Gründe
  const reasons = factorLines(pick);
  let y = chartY + chartH + 80;
  if (reasons.length) {
    ctx.fillStyle = C.accent;
    ctx.font = `400 50px ${fonts.display}`;
    ctx.fillText("WARUM?", PAD, y);
    y += 56;
    ctx.font = `500 36px ${fonts.body}`;
    reasons.forEach((reason) => {
      ctx.fillStyle = C.accent;
      ctx.fillRect(PAD, y - 22, 10, 10);
      ctx.fillStyle = C.text;
      ctx.fillText(fit(ctx, reason, W - PAD * 2 - 30), PAD + 30, y - 6);
      y += 52;
    });
  } else if (row.form !== undefined) {
    ctx.fillStyle = C.text;
    ctx.font = `500 38px ${fonts.body}`;
    ctx.fillText(`Form: ${row.form} von 5 der letzten Spiele geschafft`, PAD, y);
  }
}

/*
 * TikTok legt rechts Like-/Kommentar-Knöpfe, oben Tabs bzw. Musikleiste und
 * unten die Beschreibung über das Bild. Der Inhalt wird deshalb verkleinert
 * in diesen freien Bereich gezeichnet; nur der Hintergrund füllt das ganze Bild.
 * Rechts bleiben so ~180 px frei, oben ~210 px, unten ~470 px.
 */
const SAFE = { scale: 0.82, x: 58, y: 130 };

export function inSafeArea(ctx: CanvasRenderingContext2D, draw: () => void) {
  ctx.save();
  ctx.translate(SAFE.x, SAFE.y);
  ctx.scale(SAFE.scale, SAFE.scale);
  try {
    draw();
  } finally {
    ctx.restore();
  }
}

export function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Bild konnte nicht erzeugt werden"))), "image/png");
    } catch (error) {
      reject(error);
    }
  });
}

const KOMBI_HISTORY_KEY = "cv-kombi-history";

/** Tipps, die sich abrechnen lassen (für die Bilanz). */
function settlePicks(picks: Pick[], key: string): SettlePick[] {
  return picks
    .filter((pick) => pick.direction !== "KEIN TIPP")
    .map((pick) => ({
      id: `kombi-${key}-${pick.id}`,
      gameId: pick.gameId,
      playerId: pick.playerId,
      playerName: pick.type === "Spieler" ? pick.name : undefined,
      teamAbbreviation: pick.teamAbbreviation ?? (pick.type === "Team" ? pick.name : undefined),
      type: pick.type,
      market: pick.market,
      direction: pick.direction,
      line: pick.line,
    }));
}

export async function kombiRecord(): Promise<TipRecord> {
  return loadRecord(KOMBI_HISTORY_KEY, dayKey().key);
}

/**
 * Titelbild (nur die Kombi-Tipps, mit Bilanz) und – außer bei sheetOnly –
 * ein Detailbild pro Tipp. Alle 1080×1920.
 */
export async function tiktokSlides(picks: Pick[], handle: string, options: { sheetOnly?: boolean; record?: TipRecord } = {}): Promise<Blob[]> {
  const fonts = await resolveFonts();
  const rows = picks.map(buildRow);
  const record = options.record ?? await kombiRecord();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");

  const blobs: Blob[] = [];
  background(ctx);
  inSafeArea(ctx, () => drawKombiSheet(ctx, fonts, rows, handle, record, !options.sheetOnly));
  blobs.push(await toBlob(canvas));
  if (options.sheetOnly) return blobs;
  for (const [index, row] of rows.entries()) {
    ctx.clearRect(0, 0, W, H);
    const team = teamOf(row);
    background(ctx, team ? TEAM_COLORS[team] : undefined);
    inSafeArea(ctx, () => drawPickSlide(ctx, fonts, row, handle, `${index + 1}/${rows.length}`));
    blobs.push(await toBlob(canvas));
  }
  return blobs;
}

/** Auf dem Handy: Bilder ins Teilen-Menü (→ TikTok-Fotomodus). Am PC: Download. Merkt die Tipps für die Bilanz. */
export async function shareTiktokSlides(picks: Pick[], handle: string, sheetOnly = false): Promise<ShareOutcome> {
  const { key, label } = dayKey();
  const other = picks.some((pick) => pick.sport);
  const record: TipRecord = other ? { pending: false } : await kombiRecord();
  const blobs = await tiktokSlides(picks, handle, { sheetOnly, record });
  if (!other) rememberTips(KOMBI_HISTORY_KEY, key, label, settlePicks(picks, key));
  const files = blobs.map((blob, i) => new File([blob], `${other ? "sport" : "nba"}-tipps-${key}-${String(i).padStart(2, "0")}.png`, { type: "image/png" }));
  const caption = tiktokCaption(picks, handle, record);

  // In der App: Bilder an die App geben (Galerie bzw. Teilen-Menü)
  if (await nativeShareFiles(files, caption)) return files.length > 1 ? "downloaded" : "shared";
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, text: caption });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
    // Browser blocken viele gleichzeitige Downloads – kurz versetzt starten
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  try {
    await navigator.clipboard.writeText(caption);
  } catch {
    // Zwischenablage nicht erlaubt – Bilder sind trotzdem gespeichert
  }
  return "downloaded";
}

export async function shareTiktokCaption(picks: Pick[], handle: string): Promise<ShareOutcome> {
  return shareText(tiktokCaption(picks, handle, picks.some((pick) => pick.sport) ? undefined : await kombiRecord()));
}

/* ---------- Ergebnis eines Scheins (9:16) ---------- */

/** Tipp mit Ergebnis aus der Abrechnung (gespeicherter Schein). */
export type ResultPick = Pick & { result?: string; actualValue?: number };

function resultIst(pick: ResultPick): string {
  if (typeof pick.actualValue !== "number") return "–";
  if (pick.market === "DD" || pick.market === "TD" || pick.binary) return pick.actualValue >= 1 ? "Ja" : "Nein";
  if (pick.market === "WINNER") return pick.result === "gewonnen" ? "Sieg" : pick.result === "verloren" ? "Niederlage" : "–";
  if (pick.market === "HANDICAP") return `${pick.actualValue > 0 ? "+" : ""}${lineText(pick.actualValue)}`;
  return lineText(pick.actualValue);
}

function resultCounts(picks: ResultPick[]) {
  const won = picks.filter((p) => p.result === "gewonnen").length;
  const lost = picks.filter((p) => p.result === "verloren").length;
  const open = picks.filter((p) => !p.result || p.result === "offen").length;
  return { won, lost, open, decided: won + lost };
}

/** „MEIN ERGEBNIS“: jeder Tipp mit Ist-Wert und ✓/✗ – ohne Einsatz, Quote, Euro. */
function drawResultSheet(ctx: CanvasRenderingContext2D, fonts: Fonts, picks: ResultPick[], handle: string, createdAt: string) {
  frame(ctx, fonts, handle, "");
  const { won, open, decided } = resultCounts(picks);
  const share = decided ? won / decided : 0;
  const scoreColor = !decided ? C.muted : share >= 0.6 ? C.hit : share >= 0.45 ? C.line : C.miss;
  const label = dayKey(new Date(createdAt)).label;

  // Großes „7/12“ rechts oben – Titel und Untertitel bekommen den Rest der Breite
  const score = `${won}/${decided || picks.length}`;
  ctx.font = `400 140px ${fonts.display}`;
  const scoreW = Math.max(ctx.measureText(score).width, (ctx.font = `600 30px ${fonts.body}`, ctx.measureText("100 % RICHTIG").width));
  const textW = W - PAD * 2 - scoreW - 40;

  ctx.fillStyle = C.text;
  fitSize(ctx, "MEIN ERGEBNIS", textW, 104, 56, (size) => `400 ${size}px ${fonts.display}`);
  ctx.fillText("MEIN ERGEBNIS", PAD, 300);
  const sub = `PROGNOSEN VOM ${label.toUpperCase()}`;
  ctx.fillStyle = C.accent;
  fitSize(ctx, sub, textW, 52, 30, (size) => `400 ${size}px ${fonts.display}`);
  ctx.fillText(sub, PAD, 366);

  ctx.textAlign = "right";
  ctx.fillStyle = scoreColor;
  ctx.font = `400 140px ${fonts.display}`;
  ctx.fillText(score, W - PAD, 318);
  ctx.font = `600 30px ${fonts.body}`;
  ctx.fillText(decided ? `${Math.round(share * 100)} % RICHTIG` : "NOCH OFFEN", W - PAD, 366);
  ctx.textAlign = "left";

  const headY = 430;
  const colName = PAD + 24, colGoal = PAD + 400, colIst = W - PAD - 76, colMark = W - PAD - 24;
  ctx.fillStyle = C.muted;
  ctx.font = `600 26px ${fonts.body}`;
  ctx.fillText("SPIELER / TEAM", colName, headY);
  ctx.fillText("PROGNOSE", colGoal, headY);
  ctx.textAlign = "right";
  ctx.fillText("IST", colIst, headY);
  ctx.textAlign = "left";

  const shown = picks.slice(0, MAX_SHEET_ROWS);
  const more = picks.length - shown.length;
  const top = headY + 22;
  const bottom = 1340 - (more > 0 ? 44 : 0);
  const gap = 10;
  const rowH = Math.min(110, (bottom - top - gap * (shown.length - 1)) / Math.max(1, shown.length));

  shown.forEach((pick, i) => {
    const y = top + i * (rowH + gap);
    const mid = y + rowH / 2;
    const state = pick.result === "gewonnen" ? "hit" : pick.result === "verloren" ? "miss" : "none";
    const stateColor = state === "hit" ? C.hit : state === "miss" ? C.miss : C.muted;

    roundRect(ctx, PAD - 16, y, W - PAD * 2 + 32, rowH, 16);
    ctx.fillStyle = state === "hit" ? "rgba(79,202,131,.10)" : state === "miss" ? "rgba(224,100,95,.10)" : "rgba(0,0,0,.40)";
    ctx.fill();
    const team = (pick.teamAbbreviation ?? (pick.type !== "Spieler" ? pick.name : "")).toUpperCase();
    ctx.fillStyle = TEAM_COLORS[team] ?? C.accent;
    roundRect(ctx, PAD - 16, y, 14, rowH, 7);
    ctx.fill();

    const size = Math.round(Math.min(38, rowH * 0.42));
    ctx.fillStyle = C.text;
    fitSize(ctx, pick.name, colGoal - colName - 20, size, Math.round(size * 0.72), (s) => `700 ${s}px ${fonts.body}`);
    ctx.fillText(fit(ctx, pick.name, colGoal - colName - 20), colName, mid + size * 0.36);

    const goal = targetText(pick).toUpperCase();
    const goalSize = fitSize(ctx, goal, colIst - colGoal - 110, Math.round(Math.min(44, rowH * 0.44)), 22, (s) => `400 ${s}px ${fonts.display}`);
    ctx.fillStyle = pick.direction === "UNDER" ? C.under : C.text;
    ctx.fillText(fit(ctx, goal, colIst - colGoal - 110), colGoal, mid + goalSize * 0.34);

    ctx.textAlign = "right";
    ctx.fillStyle = stateColor;
    ctx.font = `700 ${Math.round(Math.min(34, rowH * 0.38))}px ${fonts.body}`;
    ctx.fillText(resultIst(pick), colIst, mid + Math.min(34, rowH * 0.38) * 0.36);
    ctx.textAlign = "left";

    // ✓ / ✗ als gezeichneter Kreis (keine Emoji – sehen je nach Gerät anders aus)
    const r = Math.min(20, rowH * 0.24);
    ctx.beginPath();
    ctx.arc(colMark, mid, r, 0, Math.PI * 2);
    ctx.fillStyle = stateColor;
    ctx.fill();
    ctx.strokeStyle = "#140406";
    ctx.lineWidth = Math.max(3, r * 0.22);
    ctx.lineCap = "round";
    ctx.beginPath();
    if (state === "hit") {
      ctx.moveTo(colMark - r * 0.45, mid + r * 0.02);
      ctx.lineTo(colMark - r * 0.1, mid + r * 0.38);
      ctx.lineTo(colMark + r * 0.48, mid - r * 0.36);
    } else if (state === "miss") {
      ctx.moveTo(colMark - r * 0.38, mid - r * 0.38); ctx.lineTo(colMark + r * 0.38, mid + r * 0.38);
      ctx.moveTo(colMark + r * 0.38, mid - r * 0.38); ctx.lineTo(colMark - r * 0.38, mid + r * 0.38);
    } else {
      ctx.moveTo(colMark - r * 0.4, mid); ctx.lineTo(colMark + r * 0.4, mid);
    }
    ctx.stroke();
    ctx.lineCap = "butt";
  });

  ctx.textAlign = "center";
  if (more > 0) {
    ctx.fillStyle = C.muted;
    ctx.font = `500 30px ${fonts.body}`;
    ctx.fillText(`+ ${more} weitere`, W / 2, bottom + 34);
  }
  ctx.fillStyle = C.muted;
  ctx.font = `400 24px ${fonts.body}`;
  ctx.fillText(open ? `${open} noch offen · Push/abgesagt zählt nicht` : "Jeder Treffer, jeder Fehlschuss – nichts geschönt", W / 2, 1380);
  ctx.textAlign = "left";
}

export function resultCaption(picks: ResultPick[], handle: string, createdAt: string): string {
  const { won, decided } = resultCounts(picks);
  const label = dayKey(new Date(createdAt)).label;
  const lines = picks.map((p) => {
    const mark = p.result === "gewonnen" ? "✅" : p.result === "verloren" ? "❌" : "⏳";
    return `${mark} ${p.name}: ${targetText(p)} (Ist ${resultIst(p)})`;
  });
  return [
    `Mein Ergebnis vom ${label}: ${won}/${decided} richtig 📊`,
    "",
    ...lines,
    "",
    "Jeder Treffer, jeder Fehlschuss – nichts geschönt.",
    "Statistische Prognose, keine Garantie. 18+",
    handle ? `Folg ${handle} für tägliche Analysen.` : "",
    "#nba #basketball #nbastats #nbadeutschland",
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
}

export async function resultImage(picks: ResultPick[], handle: string, createdAt: string): Promise<Blob> {
  const fonts = await resolveFonts();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  background(ctx);
  inSafeArea(ctx, () => drawResultSheet(ctx, fonts, picks, handle, createdAt));
  return toBlob(canvas);
}

/** Ergebnisbild teilen (Handy: Teilen-Menü → TikTok; PC: Download + Beschreibung kopieren). */
export async function shareResultImage(picks: ResultPick[], handle: string, createdAt: string): Promise<ShareOutcome> {
  const blob = await resultImage(picks, handle, createdAt);
  const caption = resultCaption(picks, handle, createdAt);
  const file = new File([blob], `nba-ergebnis-${dayKey(new Date(createdAt)).key}.png`, { type: "image/png" });
  if (await nativeShareFiles([file], caption)) return "shared";
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: caption });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
  try {
    await navigator.clipboard.writeText(caption);
  } catch {
    // Zwischenablage nicht erlaubt – Bild ist trotzdem gespeichert
  }
  return "downloaded";
}
