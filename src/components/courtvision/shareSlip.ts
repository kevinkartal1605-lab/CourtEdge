import { nativeShareFiles, nativeShareText } from "./nativeShare";
/*
 * Schein teilen: als Bild (PNG, per Canvas gezeichnet) und als Text.
 * Auf dem Handy öffnet sich das Teilen-Menü (WhatsApp, Telegram …),
 * am Computer wird das Bild heruntergeladen bzw. der Text kopiert.
 *
 * Bewusst ohne Spielerfotos: ESPN-Bilder von fremder Domain würden das
 * Canvas "verunreinigen" und den Export blockieren.
 */

import { describePick, sportPickText } from "../../lib/nba/picks";
import type { SavedPick, SavedSlip } from "./useSavedSlips";

const money = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const odds = (v: number) => v.toFixed(2).replace(".", ",");
const validOdds = (o: unknown): o is number => typeof o === "number" && Number.isFinite(o) && o >= 1;

function legText(pick: SavedPick): string {
  if (pick.sport && pick.label) return `${pick.gameLabel}: ${pick.name} – ${sportPickText(pick)}`;
  if (pick.market === "HANDICAP") return `${pick.name} Handicap ${pick.line > 0 ? "+" : ""}${String(pick.line).replace(".", ",")}`;
  if (pick.market === "TD") return `${pick.name} Triple-Double`;
  return describePick(pick);
}

function resultMark(pick: SavedPick): string {
  switch (pick.result) {
    case "gewonnen": return "✅";
    case "verloren": return "❌";
    case "push": return "↩️";
    case "void": return "⚪";
    default: return "⏳";
  }
}

export function slipSummary(slip: SavedSlip) {
  const active = slip.picks.filter((p) => p.result !== "push" && p.result !== "void");
  const totalOdds = active.length === 0 ? 1 : active.every((p) => validOdds(p.odds)) ? active.reduce((x, p) => x * (p.odds as number), 1) : undefined;
  const status = slip.status.toLowerCase();
  const payout = status === "verloren" ? 0 : totalOdds !== undefined ? slip.stake * totalOdds : undefined;
  return { totalOdds, payout, status };
}

export function slipAsText(slip: SavedSlip, number: number): string {
  const { totalOdds, payout, status } = slipSummary(slip);
  const lines = [
    `🏀 CourtVision – Schein #${String(number).padStart(4, "0")} (${new Date(slip.createdAt).toLocaleDateString("de-DE")})`,
    "",
    ...slip.picks.map((pick, index) =>
      `${index + 1}. ${legText(pick)}${validOdds(pick.odds) ? ` @ ${odds(pick.odds)}` : ""} ${resultMark(pick)}${typeof pick.actualValue === "number" && pick.market !== "WINNER" && pick.market !== "DD" && pick.market !== "TD" ? ` (Ist: ${pick.actualValue})` : ""}`
    ),
    "",
    `Einsatz ${money(slip.stake)}${totalOdds !== undefined ? ` · Quote ${odds(totalOdds)}` : ""}${payout !== undefined ? ` · ${status === "offen" ? "möglicher Gewinn" : "Auszahlung"} ${money(payout)}` : ""}`,
    `Status: ${status === "gewonnen" ? "Gewonnen ✅" : status === "verloren" ? "Verloren ❌" : "Offen ⏳"}`,
  ];
  return lines.join("\n");
}

/* ---------- Bild ---------- */

const COLORS = {
  bg: "#110607", card: "#180b0c", border: "#3a1f22", text: "#f7f4f1", muted: "#aaa49b",
  accent: "#e8b339", orange: "#e23c3c", won: "#75d99c", lost: "#ff8585", warn: "#e23c3c",
};

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export async function slipAsImage(slip: SavedSlip, number: number): Promise<Blob> {
  const W = 1080, pad = 56, legH = 118;
  const headerH = 250, footerH = 230;
  const H = headerH + slip.picks.length * legH + footerH;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  const font = (weight: number, size: number) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const { totalOdds, payout, status } = slipSummary(slip);
  const statusColor = status === "gewonnen" ? COLORS.won : status === "verloren" ? COLORS.lost : COLORS.warn;

  // Hintergrund
  const gradient = ctx.createLinearGradient(0, 0, W, H);
  gradient.addColorStop(0, "#130708");
  gradient.addColorStop(1, "#1d0a0c");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);

  // Kopf
  ctx.fillStyle = COLORS.orange;
  ctx.font = font(800, 30);
  ctx.fillText("COURTVISION NBA", pad, 86);
  ctx.fillStyle = COLORS.text;
  ctx.font = font(850, 60);
  ctx.fillText(`Schein #${String(number).padStart(4, "0")}`, pad, 160);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 30);
  ctx.fillText(new Date(slip.createdAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }), pad, 206);

  // Status-Pille
  const statusLabel = status === "gewonnen" ? "GEWONNEN" : status === "verloren" ? "VERLOREN" : "OFFEN";
  ctx.font = font(800, 28);
  const pillW = ctx.measureText(statusLabel).width + 48;
  roundRect(ctx, W - pad - pillW, 118, pillW, 56, 28);
  ctx.strokeStyle = statusColor;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = statusColor;
  ctx.fillText(statusLabel, W - pad - pillW + 24, 156);

  // Tipps
  slip.picks.forEach((pick, index) => {
    const y = headerH + index * legH;
    roundRect(ctx, pad, y, W - pad * 2, legH - 14, 20);
    ctx.fillStyle = COLORS.card;
    ctx.fill();
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Nummer
    ctx.beginPath();
    ctx.arc(pad + 48, y + (legH - 14) / 2, 24, 0, Math.PI * 2);
    ctx.fillStyle = "#381216";
    ctx.fill();
    ctx.fillStyle = COLORS.accent;
    ctx.font = font(800, 26);
    ctx.textAlign = "center";
    ctx.fillText(String(index + 1), pad + 48, y + (legH - 14) / 2 + 9);
    ctx.textAlign = "left";

    const textX = pad + 96;
    const rightX = W - pad - 28;
    ctx.fillStyle = COLORS.text;
    ctx.font = font(750, 32);
    ctx.fillText(fitText(ctx, legText(pick), rightX - textX - 190), textX, y + 48);
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(500, 24);
    const actual = typeof pick.actualValue === "number" && !["WINNER", "DD", "TD"].includes(pick.market ?? "") ? ` · Ist: ${pick.actualValue}` : "";
    ctx.fillText(fitText(ctx, `${pick.gameLabel}${actual}`, rightX - textX - 190), textX, y + 84);

    // Quote + Ergebnis rechts
    ctx.textAlign = "right";
    if (validOdds(pick.odds)) {
      ctx.fillStyle = COLORS.text;
      ctx.font = font(800, 32);
      ctx.fillText(odds(pick.odds), rightX, y + 48);
    }
    // Ergebnis als farbiges Wort – Emoji-Schriften fehlen auf manchen Geräten.
    const result = pick.result === "gewonnen" ? ["Treffer", COLORS.won] : pick.result === "verloren" ? ["Daneben", COLORS.lost] : pick.result === "push" ? ["Push", COLORS.warn] : pick.result === "void" ? ["VOID", COLORS.muted] : ["Offen", COLORS.muted];
    ctx.fillStyle = result[1];
    ctx.font = font(800, 24);
    ctx.fillText(result[0], rightX, y + (validOdds(pick.odds) ? 84 : 64));
    ctx.textAlign = "left";
  });

  // Fuß: Einsatz / Quote / Auszahlung
  const footY = headerH + slip.picks.length * legH + 24;
  const cells: Array<[string, string, string]> = [
    ["Einsatz", money(slip.stake), COLORS.text],
    ["Gesamtquote", totalOdds !== undefined ? odds(totalOdds) : "–", COLORS.text],
    [status === "offen" ? "Möglicher Gewinn" : "Auszahlung", payout !== undefined ? money(payout) : "–", status === "verloren" ? COLORS.lost : COLORS.accent],
  ];
  const cellW = (W - pad * 2 - 2 * 16) / 3;
  cells.forEach(([label, value, color], i) => {
    const x = pad + i * (cellW + 16);
    roundRect(ctx, x, footY, cellW, 120, 18);
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.fill();
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(600, 24);
    ctx.fillText(label, x + 22, footY + 42);
    ctx.fillStyle = color;
    ctx.font = font(850, 38);
    ctx.fillText(fitText(ctx, value, cellW - 44), x + 22, footY + 92);
  });
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 20);
  ctx.fillText("Erstellt mit CourtVision · Statistik, keine Gewinngarantie", pad, H - 30);

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Bild konnte nicht erzeugt werden"))), "image/png")
  );
}

export type ShareOutcome = "shared" | "downloaded" | "copied" | "cancelled";

/** Bild über das Teilen-Menü (Handy) oder als Download (PC). */
export async function shareImage(blob: Blob, fileName: string, text?: string): Promise<ShareOutcome> {
  const file = new File([blob], fileName, { type: "image/png" });
  if (await nativeShareFiles([file], text)) return "shared";
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // sonst auf Download ausweichen
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
  return "downloaded";
}

/** Text über das Teilen-Menü (Handy) oder in die Zwischenablage (PC). */
export async function shareText(text: string): Promise<ShareOutcome> {
  if (nativeShareText(text)) return "shared";
  if (typeof navigator !== "undefined" && navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  await navigator.clipboard.writeText(text);
  return "copied";
}

export async function shareSlipImage(slip: SavedSlip, number: number): Promise<ShareOutcome> {
  const blob = await slipAsImage(slip, number);
  return shareImage(blob, `courtvision-schein-${String(number).padStart(4, "0")}.png`, slipAsText(slip, number));
}

export async function shareSlipText(slip: SavedSlip, number: number): Promise<ShareOutcome> {
  return shareText(slipAsText(slip, number));
}

export const shareMessage: Record<ShareOutcome, string> = {
  shared: "Geteilt.",
  downloaded: "Bild gespeichert.",
  copied: "Text kopiert – einfach einfügen.",
  cancelled: "",
};
