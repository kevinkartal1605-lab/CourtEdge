/*
 * Kombi-Analyse teilen: dieselben Kacheln wie in „Deine Kombination“
 * als Bild (Canvas) oder als Text.
 *
 * Spielerfotos und Logos kommen vom ESPN-CDN, das CORS erlaubt
 * (access-control-allow-origin: *) – mit crossOrigin="anonymous" bleibt das
 * Canvas exportierbar. Lädt ein Bild nicht, erscheinen Initialen.
 */

import type { Pick } from "./CombinedPicks";
import { TEAM_COLORS, buildRow, comboStats, isHit, isMilestone, pickLabel, teamLogo, type Row } from "./AnalysisBoard";
import { shareImage, shareText, type ShareOutcome } from "./shareSlip";

const C = {
  bg1: "#130708", bg2: "#1d0a0c", card: "#1f080a", text: "#f3f0ed", muted: "#a39c92",
  hit: "#4fca83", warn: "#e23c3c", miss: "#d65d5d", line: "#e23c3c", under: "#56b9f2",
};
const glow = (rate?: number) => rate === undefined ? "#5e564c" : rate >= 0.75 ? C.hit : rate >= 0.6 ? C.warn : C.miss;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const de = (x: number) => x.toFixed(2).replace(".", ",");
const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;

function directionWord(pick: Pick) {
  if (pick.direction === "OVER") return "Über";
  if (pick.direction === "UNDER") return "Unter";
  return "";
}

/* ---------- Text ---------- */

const sportEmoji = (sport?: string) => (sport === "Fußball" ? "⚽" : sport === "Eishockey" ? "🏒" : sport === "NFL" ? "🏈" : "🏀");
const sportTitle = (sport?: string) => (sport === "BB EU" ? "BB INT." : sport === "Fußball" ? "FUSSBALL" : sport === "Eishockey" ? "EISHOCKEY" : sport === "NFL" ? "NFL" : "NBA");

export function analysisAsText(picks: Pick[]): string {
  const rows = picks.map(buildRow);
  const { p, q, hasOdds, ev } = comboStats(rows);
  const lines = rows.map((row, index) => {
    const { pick } = row;
    const what = pick.sport ? pickLabel(pick) : pick.market === "WINNER" ? "gewinnt" : `${pickLabel(pick)} ${directionWord(pick)}`.trim();
    const parts = [
      `${index + 1}. ${pick.name} – ${what}`,
      validOdds(pick.odds) ? `@ ${de(pick.odds)}` : "",
      row.rate !== undefined ? `· ${pct(row.rate)} (${row.hits}/${row.values.length})` : "",
      row.ev !== undefined ? `· EV ${row.ev >= 0 ? "+" : ""}${Math.round(row.ev * 100)}%` : "",
    ];
    return parts.filter(Boolean).join(" ");
  });
  return [
    `${sportEmoji(picks[0]?.sport)} CourtVision – Kombi-Analyse (${rows.length} Tipps)`,
    "",
    ...lines,
    "",
    `Chance ${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%${hasOdds ? ` · Gesamtquote ${de(q)}` : ""}${ev !== undefined ? ` · EV ${ev >= 0 ? "+" : ""}${Math.round(ev * 100)}%` : ""}`,
    "Trefferquoten aus den letzten Spielen – keine Garantie.",
  ].join("\n");
}

/* ---------- Bild ---------- */

function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    const timer = window.setTimeout(() => resolve(null), 4000);
    image.onload = () => { window.clearTimeout(timer); resolve(image); };
    image.onerror = () => { window.clearTimeout(timer); resolve(null); };
    image.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !current) current = next;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

const font = (weight: number, size: number, italic = false) =>
  `${italic ? "italic " : ""}${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

function drawTile(ctx: CanvasRenderingContext2D, row: Row, x: number, y: number, w: number, h: number, photo: HTMLImageElement | null) {
  const { pick, rate, ev, team } = row;
  const g = glow(rate);
  const teamColor = team ? TEAM_COLORS[team.toUpperCase()] ?? "#28231c" : "#28231c";

  // Karte mit Teamfarben-Verlauf und farbigem Rand
  ctx.save();
  ctx.shadowColor = g;
  ctx.shadowBlur = 22;
  roundRect(ctx, x, y, w, h, 24);
  const gradient = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  gradient.addColorStop(0, teamColor);
  gradient.addColorStop(0.45, C.card);
  gradient.addColorStop(1, C.card);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x, y, w, h, 24);
  ctx.strokeStyle = g;
  ctx.lineWidth = 3;
  ctx.stroke();

  const p = 24;
  // Avatar
  const r = 44, cx = x + p + r, cy = y + p + r;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.clip();
  if (photo) {
    if (pick.type === "Spieler") {
      // Porträt: oben ausrichten, Kreis ausfüllen
      const scale = (r * 2) / Math.min(photo.width, photo.height);
      const dw = photo.width * scale, dh = photo.height * scale;
      ctx.drawImage(photo, cx - dw / 2, cy - r, dw, dh);
    } else {
      ctx.drawImage(photo, cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
    }
  } else {
    ctx.fillStyle = "#fff";
    ctx.font = font(900, 30);
    ctx.textAlign = "center";
    ctx.fillText(pick.name.split(" ").map((part) => part[0]).join("").slice(0, 2), cx, cy + 11);
    ctx.textAlign = "left";
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,.14)";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Spiel + Name
  const tx = x + p + r * 2 + 18, tw = x + w - p - tx;
  ctx.fillStyle = C.muted;
  ctx.font = font(700, 22);
  ctx.fillText(wrapLines(ctx, pick.gameLabel.toUpperCase(), tw, 1)[0], tx, y + p + 26);
  ctx.fillStyle = C.text;
  ctx.font = font(800, 31);
  wrapLines(ctx, pick.name, tw, 2).forEach((line, i) => ctx.fillText(line, tx, y + p + 64 + i * 34));

  // Linie + Richtung
  let cursorY = y + p + r * 2 + 22;
  const label = pickLabel(pick);
  const dir = pick.direction === "KEIN TIPP" ? "" : pick.direction;
  ctx.font = font(800, 27, true);
  const labelW = ctx.measureText(`${label} `).width;
  const dirW = dir ? ctx.measureText(dir).width : 0;
  roundRect(ctx, x + p, cursorY, labelW + dirW + 36, 50, 12);
  ctx.fillStyle = "rgba(0,0,0,.66)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.13)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.fillText(label, x + p + 18, cursorY + 35);
  if (dir) {
    ctx.fillStyle = pick.direction === "UNDER" ? C.under : C.hit;
    ctx.fillText(dir, x + p + 18 + labelW, cursorY + 35);
  }

  // Prognose / Quote
  cursorY += 92;
  ctx.font = font(500, 25);
  ctx.fillStyle = C.muted;
  ctx.fillText("Prognose ", x + p, cursorY);
  let off = ctx.measureText("Prognose ").width;
  ctx.font = font(800, 25);
  ctx.fillStyle = C.text;
  ctx.fillText(Number.isFinite(pick.value) ? pick.value.toFixed(1) : "–", x + p + off, cursorY);
  ctx.textAlign = "right";
  const oddsText = validOdds(pick.odds) ? de(pick.odds) : "–";
  ctx.fillText(oddsText, x + w - p, cursorY);
  off = ctx.measureText(` ${oddsText}`).width;
  ctx.font = font(500, 25);
  ctx.fillStyle = C.muted;
  ctx.fillText("Quote", x + w - p - off, cursorY);
  ctx.textAlign = "left";

  // Trefferquote
  cursorY += 22;
  roundRect(ctx, x + p, cursorY, w - p * 2, 56, 14);
  ctx.fillStyle = "rgba(0,0,0,.6)";
  ctx.fill();
  ctx.strokeStyle = g;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.font = font(800, 28);
  const rateText = rate !== undefined ? pct(rate) : "–";
  const pre = row.rateSource === "model" ? "Chance: " : "Trefferquote: ";
  const total = ctx.measureText(pre + rateText).width;
  const startX = x + w / 2 - total / 2;
  ctx.fillStyle = C.text;
  ctx.fillText(pre, startX, cursorY + 38);
  ctx.fillStyle = g;
  ctx.fillText(rateText, startX + ctx.measureText(pre).width, cursorY + 38);

  // Verlaufsbalken
  cursorY += 76;
  const chartH = 92, chartW = w - p * 2;
  const values = row.values;
  if (values.length) {
    const milestone = isMilestone(pick);
    const max = milestone ? 1 : Math.max(1, ...values, pick.line * 1.3);
    const gap = 4;
    const barW = (chartW - gap * (values.length - 1)) / values.length;
    values.forEach((value, i) => {
      const hit = isHit(pick, value);
      const hh = milestone ? (value ? chartH : chartH * 0.15) : Math.max(chartH * 0.08, (value / max) * chartH);
      const bx = x + p + i * (barW + gap);
      const by = cursorY + chartH - hh;
      const barGradient = ctx.createLinearGradient(0, by, 0, by + hh);
      barGradient.addColorStop(0, hit ? "#55d58b" : "#e47770");
      barGradient.addColorStop(1, hit ? "#278452" : "#a83e43");
      ctx.fillStyle = barGradient;
      roundRect(ctx, bx, by, barW, hh, Math.min(4, barW / 2));
      ctx.fill();
    });
    if (!milestone && pick.market !== "WINNER" && pick.market !== "HANDICAP" && pick.line > 0) {
      const ly = cursorY + chartH - (pick.line / max) * chartH;
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + p, ly);
      ctx.lineTo(x + p + chartW, ly);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    ctx.fillStyle = C.muted;
    ctx.font = font(500, 22);
    ctx.fillText("Keine Verlaufsdaten", x + p, cursorY + chartH / 2);
  }

  // Treffer + EV
  cursorY += chartH + 44;
  ctx.fillStyle = C.text;
  ctx.font = font(800, 26);
  ctx.fillText(`${row.hits}/${row.values.length} Treffer`, x + p, cursorY);
  if (ev !== undefined) {
    const evText = `EV ${ev >= 0 ? "+" : ""}${Math.round(ev * 100)}%`;
    ctx.font = font(800, 25);
    const ew = ctx.measureText(evText).width + 28;
    roundRect(ctx, x + w - p - ew, cursorY - 31, ew, 42, 10);
    ctx.fillStyle = ev >= 0 ? "#14532d" : "#450a0a";
    ctx.fill();
    ctx.fillStyle = ev >= 0 ? "#86efac" : "#fca5a5";
    ctx.fillText(evText, x + w - p - ew + 14, cursorY);
  }
}

const LIST_ROW_H = 176;

/** Eine Zeile wie in der Listen-Ansicht: Platz, Foto, Name, Linie · Quote · L5, Mini-Verlauf, Prozent. */
function drawListRow(ctx: CanvasRenderingContext2D, row: Row, pos: number, x: number, y: number, w: number, photo: HTMLImageElement | null) {
  const { pick, rate } = row;
  const g = glow(rate);
  const teamColor = row.team ? TEAM_COLORS[row.team.toUpperCase()] ?? "#28231c" : "#28231c";

  roundRect(ctx, x, y, w, LIST_ROW_H, 24);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.strokeStyle = "rgba(158,143,122,.25)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  roundRect(ctx, x, y, w, LIST_ROW_H, 24);
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(x, y, 9, LIST_ROW_H);
  ctx.restore();

  // Platz
  ctx.fillStyle = C.muted;
  ctx.font = font(900, 44);
  ctx.textAlign = "center";
  ctx.fillText(String(pos), x + 58, y + LIST_ROW_H / 2 + 15);
  ctx.textAlign = "left";

  // Foto / Logo / Initialen
  const r = 48, cx = x + 150, cy = y + LIST_ROW_H / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = teamColor;
  ctx.fill();
  ctx.clip();
  if (photo) {
    if (pick.type === "Spieler") {
      const scale = (r * 2) / Math.min(photo.width, photo.height);
      const dw = photo.width * scale, dh = photo.height * scale;
      ctx.drawImage(photo, cx - dw / 2, cy - r, dw, dh);
    } else {
      ctx.drawImage(photo, cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
    }
  } else {
    ctx.fillStyle = "#fff";
    ctx.font = font(900, 32);
    ctx.textAlign = "center";
    ctx.fillText(pick.name.split(" ").map((part) => part[0]).join("").slice(0, 2), cx, cy + 11);
    ctx.textAlign = "left";
  }
  ctx.restore();

  // Rechts: Prozent, Treffer, EV
  const right = x + w - 30;
  ctx.textAlign = "right";
  ctx.fillStyle = g;
  ctx.font = font(900, 50);
  ctx.fillText(rate !== undefined ? pct(rate) : "–", right, y + 70);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 28);
  ctx.fillText(`${row.hits}/${row.values.length}`, right, y + 112);
  if (row.ev !== undefined) {
    const evText = `EV ${row.ev >= 0 ? "+" : ""}${Math.round(row.ev * 100)}%`;
    ctx.font = font(800, 24);
    const ew = ctx.measureText(evText).width + 22;
    roundRect(ctx, right - ew, y + 124, ew, 36, 9);
    ctx.fillStyle = row.ev >= 0 ? "#14532d" : "#450a0a";
    ctx.fill();
    ctx.fillStyle = row.ev >= 0 ? "#86efac" : "#fca5a5";
    ctx.fillText(evText, right - 11, y + 151);
  }
  ctx.textAlign = "left";

  // Mitte: Name, Linie · Quote · L5, Mini-Verlauf
  const tx = x + 220, tw = right - 150 - tx;
  ctx.fillStyle = C.text;
  ctx.font = font(800, 36);
  ctx.fillText(wrapLines(ctx, pick.name, tw, 1)[0], tx, y + 52);

  const parts: Array<[string, string]> = [[`${pickLabel(pick)} `, C.muted]];
  if (pick.direction !== "KEIN TIPP") parts.push([pick.direction, pick.direction === "UNDER" ? C.under : C.hit]);
  parts.push([` · Quote ${validOdds(pick.odds) ? de(pick.odds) : "–"}${row.form !== undefined ? ` · L5 ${row.form}/5` : ""}`, C.muted]);
  let px = tx;
  ctx.font = font(600, 27);
  for (const [text, color] of parts) {
    ctx.font = color === C.muted ? font(500, 27) : font(800, 27);
    ctx.fillStyle = color;
    ctx.fillText(text, px, y + 94);
    px += ctx.measureText(text).width;
  }

  const values = row.values;
  if (values.length) {
    const chartX = tx, chartY = y + 112, chartW = Math.min(300, tw), chartH = 40;
    const milestone = isMilestone(pick);
    const max = milestone ? 1 : Math.max(1, ...values, pick.line * 1.3);
    const gap = 3;
    const barW = (chartW - gap * (values.length - 1)) / values.length;
    values.forEach((value, i) => {
      const hit = isHit(pick, value);
      const hh = milestone ? (value ? chartH : chartH * 0.15) : Math.max(chartH * 0.1, (value / max) * chartH);
      ctx.fillStyle = hit ? "#3fbf74" : "#d65d5d";
      roundRect(ctx, chartX + i * (barW + gap), chartY + chartH - hh, barW, hh, Math.min(3, barW / 2));
      ctx.fill();
    });
    if (!milestone && pick.market !== "WINNER" && pick.market !== "HANDICAP" && pick.line > 0) {
      const ly = chartY + chartH - (pick.line / max) * chartH;
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(chartX, ly);
      ctx.lineTo(chartX + chartW, ly);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export type AnalysisLayout = { view: "tiles" | "list"; sortLabel?: string };

export async function analysisAsImage(picks: Pick[], layout: AnalysisLayout = { view: "tiles" }): Promise<Blob> {
  const rows = picks.map(buildRow);
  const { p, q, hasOdds, ev, complete } = comboStats(rows);
  const W = 1080, pad = 48, gap = 26, cols = rows.length === 1 ? 1 : 2;
  const tileW = (W - pad * 2 - gap * (cols - 1)) / cols, tileH = 494;
  const isList = layout.view === "list";
  const headerH = isList ? 580 : 520;
  const tileRows = Math.ceil(rows.length / cols);
  const listGap = 16;
  const H = isList
    ? headerH + rows.length * LIST_ROW_H + (rows.length - 1) * listGap + 110
    : headerH + tileRows * tileH + (tileRows - 1) * gap + 110;

  const photos = await Promise.all(
    rows.map((row) => loadImage(row.pick.type === "Spieler" ? row.pick.playerImage : row.team ? teamLogo(row.team) : undefined))
  );

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");

  const background = ctx.createLinearGradient(0, 0, W, H);
  background.addColorStop(0, C.bg1);
  background.addColorStop(1, C.bg2);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);

  // Kopf
  ctx.fillStyle = "#e23c3c";
  ctx.font = font(800, 28);
  ctx.fillText(`COURTVISION ${sportTitle(rows[0]?.pick.sport)} · DEINE KOMBINATION`, pad, 82);
  ctx.fillStyle = C.text;
  ctx.font = font(850, 58);
  ctx.fillText(`${rows.length} ausgewählte Tipps`, pad, 154);
  const games = new Set(rows.map((row) => row.pick.gameId)).size;
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 28);
  ctx.fillText(`${games} ${games === 1 ? "Spiel" : "Spiele"} · ${new Date().toLocaleDateString("de-DE", { dateStyle: "medium" })}`, pad, 198);

  // Kombi-Zusammenfassung
  const col = p >= 0.6 ? C.hit : p >= 0.3 ? C.warn : C.miss;
  const boxY = 236, boxH = 240;
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = 24;
  roundRect(ctx, pad, boxY, W - pad * 2, boxH, 28);
  ctx.fillStyle = "#15120d";
  ctx.fill();
  ctx.restore();
  roundRect(ctx, pad, boxY, W - pad * 2, boxH, 28);
  ctx.strokeStyle = col;
  ctx.lineWidth = 3;
  ctx.stroke();
  roundRect(ctx, pad + 36, boxY + 40, W - pad * 2 - 72, 20, 10);
  ctx.fillStyle = "#2a251f";
  ctx.fill();
  if (p > 0) {
    roundRect(ctx, pad + 36, boxY + 40, Math.max(20, (W - pad * 2 - 72) * p), 20, 10);
    ctx.fillStyle = col;
    ctx.fill();
  }
  const stats: Array<[string, string, string]> = [
    ["Chance", `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`, col],
    ["Gesamtquote", hasOdds ? de(q) : "–", C.text],
    ["EV", ev === undefined ? "–" : `${ev >= 0 ? "+" : ""}${Math.round(ev * 100)}%`, ev === undefined ? C.muted : ev >= 0 ? C.hit : C.miss],
  ];
  const cellW = (W - pad * 2) / 3;
  ctx.textAlign = "center";
  stats.forEach(([label, value, color], i) => {
    const cx = pad + cellW * i + cellW / 2;
    ctx.fillStyle = C.muted;
    ctx.font = font(500, 26);
    ctx.fillText(label, cx, boxY + 116);
    ctx.fillStyle = color;
    ctx.font = font(850, 52);
    ctx.fillText(value, cx, boxY + 176);
  });
  ctx.textAlign = "left";
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 20);
  ctx.fillText(
    complete ? "Chance = Trefferquoten multipliziert (ohne Korrelation). EV = Chance × Quote − 1." : "Nicht für alle Tipps Quote/Trefferquote vorhanden.",
    pad + 36, boxY + 216
  );

  if (isList) {
    // Liste in der gewählten Sortierung
    ctx.fillStyle = C.muted;
    ctx.font = font(700, 26);
    ctx.fillText(`🏆 LISTE${layout.sortLabel ? ` · SORTIERT NACH ${layout.sortLabel.toUpperCase()}` : ""}`, pad, headerH - 34);
    rows.forEach((row, index) => {
      drawListRow(ctx, row, index + 1, pad, headerH + index * (LIST_ROW_H + listGap), W - pad * 2, photos[index]);
    });
  } else {
    // Kacheln
    rows.forEach((row, index) => {
      const c = index % cols, r = Math.floor(index / cols);
      drawTile(ctx, row, pad + c * (tileW + gap), headerH + r * (tileH + gap), tileW, tileH, photos[index]);
    });
  }

  ctx.fillStyle = C.muted;
  ctx.font = font(500, 22);
  ctx.fillText("Erstellt mit CourtVision · Trefferquoten aus vergangenen Spielen, keine Garantie", pad, H - 44);

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Bild konnte nicht erzeugt werden"))), "image/png");
    } catch (error) {
      reject(error);
    }
  });
}

export async function shareAnalysisImage(picks: Pick[], layout: AnalysisLayout = { view: "tiles" }): Promise<ShareOutcome> {
  const blob = await analysisAsImage(picks, layout);
  const stamp = new Date().toISOString().slice(0, 10);
  return shareImage(blob, `courtvision-kombi-${stamp}.png`, analysisAsText(picks));
}

export async function shareAnalysisText(picks: Pick[]): Promise<ShareOutcome> {
  return shareText(analysisAsText(picks));
}
