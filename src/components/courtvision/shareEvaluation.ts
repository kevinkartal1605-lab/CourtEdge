/*
 * „Bild“ in der Schein-Auswertung: dieselbe Ansicht wie das Dashboard der
 * Auswertung (für dich, mit Einsatz, Quoten und Puffer) als PNG.
 * Für TikTok gibt es das quotenfreie Ergebnisbild in shareTiktok.ts.
 *
 * Spielerfotos und Logos kommen vom ESPN-CDN, das CORS erlaubt – mit
 * crossOrigin="anonymous" bleibt das Canvas exportierbar. Lädt ein Bild
 * nicht, erscheinen Initialen.
 */

import { hasLine, istText, label, margin, title, validOdds, type EvalPick, type EvalSlip } from "./SlipEvaluation";
import { shareImage, slipAsText, type ShareOutcome } from "./shareSlip";
import { fit, fitSize, resolveFonts, roundRect, toBlob, type Fonts } from "./shareTiktok";
import type { SavedSlip } from "./useSavedSlips";

const W = 1080;
const PAD = 40;
const C = {
  bg: "#120607", card: "#191610", inner: "#0d0b09", border: "rgba(158,143,122,.28)", text: "#f5f3f1", muted: "#a9a59f",
  gold: "#eac56e", hit: "#4fca83", miss: "#e45f5f", warn: "#e23c3c", open: "#7fc8f2", track: "#2a251d",
};

const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const de = (v: number, d = 2) => v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const colorOf = (r?: string) => r === "gewonnen" ? C.hit : r === "verloren" ? C.miss : r === "push" || r === "void" ? C.warn : C.open;
const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();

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

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stroke: string, glow?: string) {
  ctx.save();
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 36; }
  roundRect(ctx, x, y, w, h, 36);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x, y, w, h, 36);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3;
  ctx.stroke();
}

function kpi(ctx: CanvasRenderingContext2D, fonts: Fonts, x: number, y: number, w: number, caption: string, value: string, color = C.text, strike = false) {
  roundRect(ctx, x, y, w, 150, 26);
  ctx.fillStyle = C.inner;
  ctx.fill();
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.muted;
  ctx.font = `400 30px ${fonts.body}`;
  ctx.fillText(fit(ctx, caption, w - 48), x + 24, y + 54);
  ctx.fillStyle = strike ? C.muted : color;
  fitSize(ctx, value, w - 48, 48, 28, (s) => `700 ${s}px ${fonts.body}`);
  ctx.fillText(value, x + 24, y + 118);
  if (strike) {
    const tw = ctx.measureText(value).width;
    ctx.fillRect(x + 24, y + 103, tw, 4);
  }
}

function avatar(ctx: CanvasRenderingContext2D, fonts: Fonts, pick: EvalPick, image: HTMLImageElement | null, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#29241c";
  ctx.fill();
  ctx.clip();
  if (image) {
    if (pick.type === "Spieler") {
      const scale = (r * 2) / Math.min(image.width, image.height);
      const dw = image.width * scale, dh = image.height * scale;
      ctx.drawImage(image, cx - dw / 2, cy - r, dw, dh);
    } else {
      ctx.drawImage(image, cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
    }
  } else {
    ctx.fillStyle = C.text;
    ctx.textAlign = "center";
    ctx.font = `700 ${Math.round(r * 0.7)}px ${fonts.body}`;
    ctx.fillText(initials(pick.name), cx, cy + r * 0.25);
    ctx.textAlign = "left";
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,.14)";
  ctx.lineWidth = 4;
  ctx.stroke();
}

function marginText(pick: EvalPick, m: number) {
  return m >= 0 ? `+${num(m)} Puffer` : `${num(-m)} ${pick.direction === "UNDER" ? "zu viel" : "gefehlt"}`;
}

const TILE_H = 430;

function tile(ctx: CanvasRenderingContext2D, fonts: Fonts, pick: EvalPick, index: number, image: HTMLImageElement | null, x: number, y: number, w: number) {
  const color = colorOf(pick.result);
  card(ctx, x, y, w, TILE_H, color, color);
  const p = 30;

  ctx.textAlign = "right";
  ctx.fillStyle = C.muted;
  ctx.font = `700 28px ${fonts.body}`;
  ctx.fillText(`#${index + 1}`, x + w - p, y + 50);
  ctx.textAlign = "left";

  const r = 52;
  avatar(ctx, fonts, pick, image, x + p + r, y + p + r + 6, r);
  const tx = x + p + r * 2 + 22, tw = x + w - p - 56 - tx;
  ctx.fillStyle = C.text;
  fitSize(ctx, pick.name, tw, 38, 26, (s) => `700 ${s}px ${fonts.body}`);
  ctx.fillText(fit(ctx, pick.name, tw), tx, y + p + 58);
  ctx.fillStyle = C.muted;
  ctx.font = `400 28px ${fonts.body}`;
  ctx.fillText(fit(ctx, pick.gameLabel, tw + 40), tx, y + p + 100);

  // „PTS Over 11“-Pille
  const pill = title(pick);
  ctx.font = `700 32px ${fonts.body}`;
  const pw = Math.min(w - p * 2, ctx.measureText(pill).width + 44);
  const py = y + 168;
  roundRect(ctx, x + p, py, pw, 64, 16);
  ctx.fillStyle = C.inner;
  ctx.fill();
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.fillText(fit(ctx, pill, pw - 44), x + p + 22, py + 44);

  // Ist + Puffer
  const iy = y + 300;
  ctx.fillStyle = C.muted;
  ctx.font = `400 32px ${fonts.body}`;
  ctx.fillText("Ist", x + p, iy);
  const istW = ctx.measureText("Ist ").width;
  ctx.fillStyle = C.text;
  ctx.font = `700 54px ${fonts.body}`;
  ctx.fillText(istText(pick), x + p + istW, iy);
  const m = margin(pick);
  if (m !== undefined) {
    ctx.textAlign = "right";
    ctx.fillStyle = m >= 0 ? C.hit : C.miss;
    ctx.font = `700 32px ${fonts.body}`;
    ctx.fillText(marginText(pick, m), x + w - p, iy);
    ctx.textAlign = "left";
  }

  // Balken mit Linien-Markierung
  if (m !== undefined && hasLine(pick)) {
    const v = pick.actualValue ?? 0;
    const max = Math.max(pick.line * 1.6, v * 1.1, 1);
    const bx = x + p, bw = w - p * 2, by = iy + 26;
    roundRect(ctx, bx, by, bw, 18, 9);
    ctx.fillStyle = C.track;
    ctx.fill();
    const fw = Math.max(18, Math.min(1, v / max) * bw);
    roundRect(ctx, bx, by, fw, 18, 9);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = C.warn;
    ctx.fillRect(bx + (pick.line / max) * bw - 2, by - 10, 4, 38);
  }

  // Ergebnis + Quote
  const fy = y + TILE_H - 34;
  ctx.fillStyle = color;
  ctx.font = `700 34px ${fonts.body}`;
  ctx.fillText(label(pick.result as never), x + p, fy);
  if (validOdds(pick.odds)) {
    ctx.textAlign = "right";
    ctx.fillStyle = C.muted;
    ctx.font = `400 30px ${fonts.body}`;
    ctx.fillText(`Quote ${de(pick.odds)}`, x + w - p, fy);
    ctx.textAlign = "left";
  }
}

/** Dashboard der Auswertung als Bild (1080 breit, Höhe je nach Anzahl Tipps). */
export async function evaluationImage(slip: EvalSlip, slipNumber: number, imageFor: (pick: EvalPick) => string | undefined): Promise<Blob> {
  const fonts = await resolveFonts();
  const P = slip.picks;
  const won = P.filter((p) => p.result === "gewonnen");
  const lost = P.filter((p) => p.result === "verloren");
  const open = P.filter((p) => !p.result || p.result === "offen").length;
  const decided = won.length + lost.length;
  const rate = decided ? (won.length / decided) * 100 : null;
  const status = slip.status.toLowerCase();
  const sc = status === "gewonnen" ? C.hit : status === "verloren" ? C.miss : C.open;
  const active = P.filter((p) => p.result !== "push" && p.result !== "void");
  const totalQ = active.length && active.every((p) => validOdds(p.odds)) ? active.reduce((x, p) => x * (p.odds as number), 1) : undefined;
  const pot = totalQ !== undefined ? slip.stake * totalQ : undefined;
  const withOdds = P.filter((p) => validOdds(p.odds));
  const avgQ = withOdds.length ? withOdds.reduce((s, p) => s + (p.odds as number), 0) / withOdds.length : undefined;
  const units = P.reduce((s, p) => s + (p.result === "gewonnen" && validOdds(p.odds) ? p.odds - 1 : p.result === "verloren" ? -1 : 0), 0);
  const headline = status === "gewonnen" ? `✅ Gewonnen${pot !== undefined ? ` · ${eur(pot)}` : ""}`
    : status === "verloren" ? (lost.length === 1 && won.length > 0 ? `💔 Knapp verloren – ${won.length} von ${P.length} getroffen` : `❌ Verloren – ${lost.length} Tipps daneben`)
    : `⏳ Läuft noch – ${open} offen`;

  const images = await Promise.all(P.map((p) => loadImage(imageFor(p))));

  // Höhe berechnen
  const heroH = 520;
  const failH = lost.length ? 110 + lost.length * 62 : 0;
  const gap = 32;
  const tileRows = Math.ceil(P.length / 2);
  const H = PAD + heroH + (failH ? gap + failH : 0) + gap + 150 + gap + tileRows * TILE_H + (tileRows - 1) * 28 + 90;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // --- Kopf
  let y = PAD;
  const cw = W - PAD * 2;
  card(ctx, PAD, y, cw, heroH, sc, sc);
  ctx.fillStyle = C.gold;
  ctx.font = `700 26px ${fonts.body}`;
  ctx.fillText("S C H E I N - A U S W E R T U N G", PAD + 44, y + 70);
  ctx.fillStyle = C.text;
  ctx.font = `400 84px ${fonts.display}`;
  ctx.fillText(`SCHEIN #${String(slipNumber).padStart(4, "0")}`, PAD + 44, y + 165);
  ctx.fillStyle = C.muted;
  ctx.font = `400 30px ${fonts.body}`;
  ctx.fillText(`${new Date(slip.createdAt).toLocaleString("de-DE")} · ${P.length} Tipps`, PAD + 44, y + 215);
  ctx.fillStyle = sc;
  fitSize(ctx, headline, cw - 44 - 330, 40, 26, (s) => `700 ${s}px ${fonts.body}`);
  ctx.fillText(headline, PAD + 44, y + 285);

  // Ring
  const rcx = PAD + cw - 170, rcy = y + 175, rr = 122;
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.arc(rcx, rcy, rr, 0, Math.PI * 2);
  ctx.strokeStyle = C.track;
  ctx.stroke();
  if (rate) {
    ctx.beginPath();
    ctx.arc(rcx, rcy, rr, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * rate) / 100);
    ctx.strokeStyle = sc;
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = C.text;
  ctx.font = `700 62px ${fonts.body}`;
  ctx.fillText(rate === null ? "–" : `${num(rate)}%`, rcx, rcy + 14);
  ctx.fillStyle = C.muted;
  ctx.font = `400 30px ${fonts.body}`;
  ctx.fillText("Treffer", rcx, rcy + 60);
  ctx.textAlign = "left";

  const kw = (cw - 88 - 40) / 3, ky = y + 330;
  kpi(ctx, fonts, PAD + 44, ky, kw, "Einsatz", eur(slip.stake));
  kpi(ctx, fonts, PAD + 44 + kw + 20, ky, kw, "Gesamtquote", totalQ !== undefined ? de(totalQ) : "–");
  kpi(ctx, fonts, PAD + 44 + (kw + 20) * 2, ky, kw, status === "gewonnen" ? "Auszahlung" : "Möglicher Gewinn", pot !== undefined ? eur(pot) : "–", C.text, status === "verloren");
  y += heroH;

  // --- Gescheiterte Tipps
  if (lost.length) {
    y += gap;
    roundRect(ctx, PAD, y, cw, failH, 36);
    ctx.fillStyle = "rgba(228,95,95,.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(228,95,95,.55)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = C.miss;
    ctx.font = `700 42px ${fonts.body}`;
    ctx.fillText(lost.length === 1 ? "Daran ist der Schein gescheitert" : `${lost.length} Tipps daneben`, PAD + 40, y + 70);
    lost.forEach((p, i) => {
      const ry = y + 132 + i * 62;
      const m = margin(p);
      const right = `Ist ${istText(p)}${m !== undefined ? ` · ${num(-m)} ${p.direction === "UNDER" ? "zu viel" : "gefehlt"}` : ""}`;
      ctx.font = `700 34px ${fonts.body}`;
      const rw = ctx.measureText(right).width;
      ctx.textAlign = "right";
      ctx.fillStyle = C.miss;
      ctx.fillText(right, PAD + cw - 40, ry);
      ctx.textAlign = "left";
      ctx.fillStyle = C.text;
      const nameText = fit(ctx, p.name, cw - 80 - rw - 40);
      ctx.fillText(nameText, PAD + 40, ry);
      const nw = ctx.measureText(nameText + " ").width;
      ctx.fillStyle = C.muted;
      ctx.font = `400 32px ${fonts.body}`;
      ctx.fillText(fit(ctx, `· ${title(p)}`, Math.max(0, cw - 80 - rw - 40 - nw)), PAD + 40 + nw, ry);
    });
    y += failH;
  }

  // --- Ø Quote / Einzelwetten
  y += gap;
  const hw = (cw - 24) / 2;
  kpi(ctx, fonts, PAD, y, hw, "Ø Quote", avgQ !== undefined ? de(avgQ) : "–");
  kpi(ctx, fonts, PAD + hw + 24, y, hw, "Als Einzelwetten", `${units > 0 ? "+" : ""}${de(units)} Einheiten`, units >= 0 ? C.hit : C.miss);
  y += 150 + gap;

  // --- Kacheln (2 Spalten)
  const tw = (cw - 28) / 2;
  P.forEach((pick, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    tile(ctx, fonts, pick, i, images[i], PAD + col * (tw + 28), y + row * (TILE_H + 28), tw);
  });

  ctx.fillStyle = C.muted;
  ctx.font = `400 26px ${fonts.body}`;
  ctx.textAlign = "center";
  ctx.fillText("CourtVision · Push und VOID zählen nicht zur Trefferquote", W / 2, H - 34);
  ctx.textAlign = "left";

  return toBlob(canvas);
}

export async function shareEvaluationImage(slip: EvalSlip, slipNumber: number, imageFor: (pick: EvalPick) => string | undefined): Promise<ShareOutcome> {
  const blob = await evaluationImage(slip, slipNumber, imageFor);
  return shareImage(blob, `courtvision-auswertung-${String(slipNumber).padStart(4, "0")}.png`, slipAsText(slip as unknown as SavedSlip, slipNumber));
}
