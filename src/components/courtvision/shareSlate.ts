/*
 * „Spieltag-Zettel“ für TikTok/Reels: alle Spiele des Spieltags auf einem
 * 9:16-Bild – deutsche Anwurfzeit, Sieger-Prognose mit Siegchance,
 * erwartetes Ergebnis, Back-to-Back und wichtige Ausfälle.
 *
 * Unten steht die ehrliche Bilanz der zuvor geposteten Zettel. Dafür merkt
 * sich der Browser bei jedem Export die Sieger-Tipps (localStorage) und
 * rechnet sie beim nächsten Export über /api/settlement mit den echten
 * Ergebnissen ab. Die Bilanz gilt daher pro Gerät/Browser.
 *
 * Wie beim Tipp-Export: keine Logos, keine Quoten, keine Buchmacher.
 */

import type { GameForecast, NbaGame } from "../../lib/nba/types";
import { TEAM_COLORS } from "./AnalysisBoard";
import { shareText, type ShareOutcome } from "./shareSlip";
import { nativeShareFiles } from "./nativeShare";
import { loadRecord, rememberTips, type TipRecord } from "./tipHistory";
import { C, H, PAD, W, background, drawRecordBox, fit, frame, inSafeArea, resolveFonts, roundRect, toBlob, type Fonts } from "./shareTiktok";

const TZ = "Europe/Berlin";
const HISTORY_KEY = "cv-slate-history";

/** Für andere Sportarten: Titel, Text, Dateiname und eigene Bilanz */
export type SlateOptions = {
  sport?: "nba" | "soccer" | "nhl" | "nfl";
  title?: string;
  heading?: string;
  hashtags?: string;
  filePrefix?: string;
};
const OPT_DEFAULT: Required<SlateOptions> = { sport: "nba", title: "NBA-SPIELTAG", heading: "NBA-Spieltag", hashtags: "#nba #basketball #nbastats #nbadeutschland", filePrefix: "nba-spieltag" };
const historyKeyOf = (o: Required<SlateOptions>) => (o.sport === "nba" ? HISTORY_KEY : `${HISTORY_KEY}-${o.sport}`);
const withDefaults = (o?: SlateOptions): Required<SlateOptions> => ({ ...OPT_DEFAULT, ...(o ?? {}) });
const KEY_PLAYER_MINUTES = 24;

/* ---------- Spieltag zusammenstellen ---------- */

export type SlateRow = {
  game: NbaGame;
  start: Date;
  winner: string;
  loser: string;
  winnerIsHome: boolean;
  chance: number; // 0..1
  score?: { winner: number; loser: number };
  awayB2B: boolean;
  homeB2B: boolean;
  /** Wichtigster Ausfall je Team (Nachname) */
  awayOut?: string;
  homeOut?: string;
};

function lastName(name: string) {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? name;
  return /^(jr\.?|sr\.?|ii|iii|iv)$/i.test(last) && parts.length > 1 ? parts[parts.length - 2] : last;
}

function keyAbsence(forecast: GameForecast, team: string): string | undefined {
  const out = forecast.playerProjections
    .filter((p) => p.teamAbbreviation.toUpperCase() === team && p.injury?.status === "OUT" && p.minutesPerGame >= KEY_PLAYER_MINUTES)
    .sort((a, b) => b.minutesPerGame - a.minutesPerGame);
  if (!out.length) return undefined;
  return out.length > 1 ? `${lastName(out[0].playerName)} +${out.length - 1}` : lastName(out[0].playerName);
}

/** Spiele des aktuellen Spieltags: noch nicht beendet, Beginn ab vor 1 Std. bis in 24 Std. */
export function buildSlate(games: NbaGame[], forecasts: GameForecast[], now = Date.now()): SlateRow[] {
  const byGame = new Map(forecasts.map((f) => [f.gameId, f]));
  return games
    .filter((game) => {
      const start = game.date ? new Date(game.date).getTime() : NaN;
      return game.status !== "completed" && Number.isFinite(start) && start > now - 3600_000 && start < now + 24 * 3600_000 && byGame.has(game.id);
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((game) => {
      const f = byGame.get(game.id)!;
      const home = game.homeTeam.abbreviation.toUpperCase();
      const away = game.awayTeam.abbreviation.toUpperCase();
      const homeWins = f.homeWinProbability >= f.awayWinProbability;
      const winner = homeWins ? home : away;
      const loser = homeWins ? away : home;
      const rawChance = homeWins ? f.homeWinProbability : f.awayWinProbability;
      const chance = rawChance > 1 ? rawChance / 100 : rawChance;
      const pts = (abbr: string) => f.teamPointsProjections?.find((t) => t.teamAbbreviation.toUpperCase() === abbr)?.projectedPoints;
      const wp = pts(winner), lp = pts(loser);
      // Ergebnis nur zeigen, wenn es zur Sieger-Prognose passt – sonst verwirrt es.
      const score = wp !== undefined && lp !== undefined && Math.round(wp) > Math.round(lp)
        ? { winner: Math.round(wp), loser: Math.round(lp) }
        : undefined;
      return {
        game, start: new Date(game.date!), winner, loser, winnerIsHome: homeWins, chance, score,
        awayB2B: Boolean(f.rest?.away.backToBack), homeB2B: Boolean(f.rest?.home.backToBack),
        awayOut: keyAbsence(f, away), homeOut: keyAbsence(f, home),
      };
    });
}

/** „Nacht auf Mi., 2.12.“ – NBA-Abendspiele laufen in Deutschland nachts. */
function slateTitle(rows: SlateRow[]): { key: string; label: string } {
  const first = rows[0]?.start ?? new Date();
  const hour = Number(first.toLocaleString("de-DE", { hour: "2-digit", hour12: false, timeZone: TZ }));
  const day = first.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: TZ });
  const key = first.toLocaleDateString("sv-SE", { timeZone: TZ }); // YYYY-MM-DD
  return { key, label: hour < 12 ? `Nacht auf ${day}` : day };
}

const timeOf = (d: Date) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

/* ---------- Bilanz (pro Browser) ---------- */

export type SlateRecord = TipRecord;

const loadSlateRecord = (key: string, o: Required<SlateOptions> = OPT_DEFAULT) => loadRecord(historyKeyOf(o), key);

function remember(key: string, label: string, rows: SlateRow[], o: Required<SlateOptions> = OPT_DEFAULT) {
  rememberTips(historyKeyOf(o), key, label, rows.map((r) => ({
    ...(o.sport !== "nba" ? { sport: o.sport, league: (r.game as unknown as { league?: string }).league } : {}),
    id: `slate-${key}-${r.game.id}`, gameId: r.game.id, teamAbbreviation: r.winner,
    type: "Team", market: "WINNER", direction: "SIEG", line: 0,
  })));
}

/* ---------- Bild ---------- */

const pct = (x: number) => `${Math.round(x * 100)} %`;

function teamChip(ctx: CanvasRenderingContext2D, fonts: Fonts, abbr: string, x: number, y: number, h: number, bold: boolean) {
  const w = 96;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = TEAM_COLORS[abbr] ?? "#3a2326";
  ctx.globalAlpha = bold ? 1 : 0.55;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = `400 ${Math.round(h * 0.62)}px ${fonts.display}`;
  ctx.fillText(abbr, x + w / 2, y + h * 0.73);
  ctx.textAlign = "left";
  return w;
}

function drawSlate(ctx: CanvasRenderingContext2D, fonts: Fonts, rows: SlateRow[], label: string, record: SlateRecord, handle: string, title = "NBA-SPIELTAG") {
  frame(ctx, fonts, handle, "");

  // Titel
  ctx.fillStyle = C.text;
  ctx.font = `400 104px ${fonts.display}`;
  ctx.fillText(title, PAD, 300);
  ctx.fillStyle = C.accent;
  ctx.font = `400 52px ${fonts.display}`;
  ctx.fillText(`${label.toUpperCase()} · ${rows.length} ${rows.length === 1 ? "SPIEL" : "SPIELE"}`, PAD, 366);

  // Spaltenköpfe
  const headY = 430;
  const colTime = PAD, colGame = PAD + 120, colPick = PAD + 470, colScore = W - PAD;
  ctx.fillStyle = C.muted;
  ctx.font = `600 26px ${fonts.body}`;
  ctx.fillText("ZEIT", colTime, headY);
  ctx.fillText("AUSWÄRTS @ HEIM", colGame, headY);
  ctx.fillText("MEIN SIEGER", colPick, headY);
  ctx.textAlign = "right";
  ctx.fillText("ERGEBNIS", colScore, headY);
  ctx.textAlign = "left";

  // Zeilen
  const top = headY + 22, bottom = 1340;
  const gap = 10;
  const rowH = Math.min(118, (bottom - top - gap * (rows.length - 1)) / Math.max(1, rows.length));
  const detailed = rowH >= 92;
  rows.forEach((row, i) => {
    const y = top + i * (rowH + gap);
    roundRect(ctx, PAD - 16, y, W - PAD * 2 + 32, rowH, 16);
    ctx.fillStyle = i % 2 ? "rgba(0,0,0,.30)" : "rgba(0,0,0,.46)";
    ctx.fill();

    const chipH = detailed ? Math.min(58, rowH * 0.5) : Math.min(52, rowH * 0.7);
    const chipY = detailed ? y + 14 : y + (rowH - chipH) / 2;
    const mid = chipY + chipH * 0.72;

    // Zeit
    ctx.fillStyle = C.text;
    ctx.font = `600 ${Math.round(Math.min(34, chipH * 0.62))}px ${fonts.body}`;
    ctx.fillText(timeOf(row.start), colTime, mid);

    // Begegnung
    const away = row.game.awayTeam.abbreviation.toUpperCase();
    const home = row.game.homeTeam.abbreviation.toUpperCase();
    const awayW = teamChip(ctx, fonts, away, colGame, chipY, chipH, row.winner === away);
    ctx.fillStyle = C.muted;
    ctx.font = `600 ${Math.round(chipH * 0.5)}px ${fonts.body}`;
    ctx.textAlign = "center";
    ctx.fillText("@", colGame + awayW + 30, mid);
    ctx.textAlign = "left";
    const homeX = colGame + awayW + 60;
    teamChip(ctx, fonts, home, homeX, chipY, chipH, row.winner === home);

    if (detailed) {
      // Hinweise unter den Teams: B2B / wichtige Ausfälle
      const note = (b2b: boolean, out?: string) => [b2b ? "B2B" : "", out ? `ohne ${out}` : ""].filter(Boolean).join(" · ");
      ctx.font = `500 22px ${fonts.body}`;
      ctx.fillStyle = C.line;
      const noteY = chipY + chipH + 28;
      const awayNote = note(row.awayB2B, row.awayOut);
      const homeNote = note(row.homeB2B, row.homeOut);
      if (awayNote && homeNote) {
        ctx.fillText(fit(ctx, `${away}: ${awayNote}  ${home}: ${homeNote}`, colPick - colGame - 20), colGame, noteY);
      } else if (awayNote || homeNote) {
        ctx.fillText(fit(ctx, `${awayNote ? away : home}: ${awayNote || homeNote}`, colPick - colGame - 20), colGame, noteY);
      }
    } else if (row.awayB2B || row.homeB2B || row.awayOut || row.homeOut) {
      ctx.fillStyle = C.line;
      ctx.beginPath();
      ctx.arc(homeX + 96 + 22, chipY + chipH / 2, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sieger + Chance
    const chanceColor = row.chance >= 0.7 ? C.hit : row.chance >= 0.58 ? C.line : C.muted;
    ctx.fillStyle = C.text;
    ctx.font = `400 ${Math.round(chipH * 0.78)}px ${fonts.display}`;
    ctx.fillText(row.winner, colPick, mid);
    const nameW = ctx.measureText(row.winner).width;
    ctx.fillStyle = chanceColor;
    ctx.font = `700 ${Math.round(chipH * 0.5)}px ${fonts.body}`;
    ctx.fillText(pct(row.chance), colPick + Math.max(nameW, 70) + 16, mid);
    if (detailed) {
      const barX = colPick, barY = chipY + chipH + 14, barW = 230;
      roundRect(ctx, barX, barY, barW, 10, 5);
      ctx.fillStyle = "rgba(255,255,255,.12)";
      ctx.fill();
      roundRect(ctx, barX, barY, Math.max(10, barW * row.chance), 10, 5);
      ctx.fillStyle = chanceColor;
      ctx.fill();
    }

    // Ergebnis (aus Sicht Auswärts : Heim)
    ctx.textAlign = "right";
    ctx.fillStyle = C.text;
    ctx.font = `600 ${Math.round(chipH * 0.55)}px ${fonts.body}`;
    if (row.score) {
      const awayPts = row.winnerIsHome ? row.score.loser : row.score.winner;
      const homePts = row.winnerIsHome ? row.score.winner : row.score.loser;
      ctx.fillText(`${awayPts}:${homePts}`, colScore, mid);
    } else {
      ctx.fillStyle = C.muted;
      ctx.fillText("knapp", colScore, mid);
    }
    ctx.textAlign = "left";
  });

  // Legende
  const flagged = !detailed && rows.some((r) => r.awayB2B || r.homeB2B || r.awayOut || r.homeOut);
  ctx.fillStyle = C.muted;
  ctx.font = `400 24px ${fonts.body}`;
  ctx.textAlign = "center";
  ctx.fillText(
    flagged
      ? "Deutsche Zeit · % = Siegchance laut Modell · ● = Back-to-Back oder Ausfall"
      : "Deutsche Zeit · % = Siegchance laut Modell · B2B = 2. Spiel in 2 Tagen",
    W / 2, 1380
  );
  ctx.textAlign = "left";

  drawRecordBox(ctx, fonts, record);
}

/* ---------- Text ---------- */

export function slateCaption(rows: SlateRow[], label: string, record: SlateRecord, handle: string, o: Required<SlateOptions> = OPT_DEFAULT): string {
  const lines = rows.map((r) => `${timeOf(r.start)} ${r.game.awayTeam.abbreviation} @ ${r.game.homeTeam.abbreviation} → ${r.winner} (${pct(r.chance)})`);
  const rec = record.last && record.overall
    ? `Bilanz ${record.last.label}: ${record.last.hits}/${record.last.total} · Gesamt ${record.overall.hits}/${record.overall.total}`
    : "";
  return [
    `${o.heading} ${label} 📊`,
    "",
    ...lines,
    "",
    rec,
    "Statistische Prognose, keine Garantie. 18+",
    handle ? `Folg ${handle} für tägliche Analysen.` : "",
    o.hashtags,
  ].filter(Boolean).join("\n");
}

/* ---------- Export ---------- */

export async function slateImage(games: NbaGame[], forecasts: GameForecast[], handle: string, recordOverride?: SlateRecord, options?: SlateOptions) {
  const o = withDefaults(options);
  const rows = buildSlate(games, forecasts);
  if (!rows.length) throw new Error("Keine anstehenden Spiele");
  const { key, label } = slateTitle(rows);
  const record = recordOverride ?? await loadSlateRecord(key, o);
  const fonts = await resolveFonts();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  background(ctx);
  inSafeArea(ctx, () => drawSlate(ctx, fonts, rows, label, record, handle, o.title));
  return { blob: await toBlob(canvas), rows, key, label, record };
}

export async function shareSlate(games: NbaGame[], forecasts: GameForecast[], handle: string, options?: SlateOptions): Promise<ShareOutcome> {
  const o = withDefaults(options);
  const { blob, rows, key, label, record } = await slateImage(games, forecasts, handle, undefined, o);
  remember(key, label, rows, o);
  const caption = slateCaption(rows, label, record, handle, o);
  const file = new File([blob], `${o.filePrefix}-${key}.png`, { type: "image/png" });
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
    // Zwischenablage nicht erlaubt
  }
  return "downloaded";
}

export async function shareSlateCaption(games: NbaGame[], forecasts: GameForecast[], handle: string, options?: SlateOptions): Promise<ShareOutcome> {
  const o = withDefaults(options);
  const rows = buildSlate(games, forecasts);
  if (!rows.length) throw new Error("Keine anstehenden Spiele");
  const { key, label } = slateTitle(rows);
  return shareText(slateCaption(rows, label, await loadSlateRecord(key, o), handle, o));
}
