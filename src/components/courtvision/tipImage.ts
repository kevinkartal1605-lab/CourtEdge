/*
 * Tipp-Analyse als Bild (1080 breit, hell – zum Teilen, z. B. TikTok/WhatsApp).
 * Fotos und Logos vom ESPN-CDN (CORS erlaubt), fehlt eins, bleibt die Stelle leer.
 */
import { shareImage, type ShareOutcome } from "./shareSlip";
import { de, whenText, type Seg, type TipModel } from "./tipModel";
import type { TeamTipModel } from "./teamTip";

const W = 1080, P = 44, IN = 34;
const K = {
  page: "#0d0d0d", card: "#fbf8f3", text: "#14261d", muted: "#5d6b63", green: "#1d7a52", greenSoft: "#e6f1ea",
  red: "#c8452f", border: "#1d7a52", coral: "#ef8a6c", dark: "#1f3a2e", glow: "#c8ff3a", grey: "#efebe5",
};
const font = (weight: number, size: number) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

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
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Text aus Stücken (normal / fett-grün) umbrechen; liefert Zeilen aus Wörtern */
type Word = { t: string; b: boolean };
function wrapSegs(ctx: CanvasRenderingContext2D, seg: Seg[], size: number, maxW: number): Word[][] {
  const words: Word[] = [];
  for (const s of seg) {
    const b = typeof s !== "string", txt = typeof s === "string" ? s : s.b;
    // Leerzeichen am Rand erhalten: Wörter mit führendem Leerzeichen markieren
    const parts = txt.split(/(\s+)/).filter((x) => x.length);
    for (const part of parts) {
      if (/^\s+$/.test(part)) words.push({ t: " ", b });
      else words.push({ t: part, b });
    }
  }
  const lines: Word[][] = [[]];
  let w = 0;
  for (const word of words) {
    ctx.font = font(word.b ? 800 : 500, size);
    const ww = ctx.measureText(word.t).width;
    if (word.t === " ") { if (lines[lines.length - 1].length) { lines[lines.length - 1].push(word); w += ww; } continue; }
    if (w + ww > maxW && lines[lines.length - 1].length) {
      const last = lines[lines.length - 1];
      while (last.length && last[last.length - 1].t === " ") last.pop();
      lines.push([]); w = 0;
    }
    lines[lines.length - 1].push(word); w += ww;
  }
  return lines;
}
function drawWords(ctx: CanvasRenderingContext2D, line: Word[], x: number, y: number, size: number) {
  let cx = x;
  for (const word of line) {
    ctx.font = font(word.b ? 800 : 500, size);
    ctx.fillStyle = word.b ? K.green : K.text;
    ctx.fillText(word.t, cx, y);
    cx += ctx.measureText(word.t).width;
  }
}
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxW: number) {
  let s = size;
  ctx.font = font(weight, s);
  while (s > 20 && ctx.measureText(text).width > maxW) { s -= 2; ctx.font = font(weight, s); }
  return s;
}

export async function tipAsImage(t: TipModel): Promise<Blob> {
  const logos = [...new Set([t.team, t.away, t.home, ...t.games.map((g) => g.opp)].filter(Boolean))];
  const [photo, ...logoImgs] = await Promise.all([loadImage(t.img), ...logos.map((a) => loadImage(t.logos[a]))]);
  const logo = (a: string) => logoImgs[logos.indexOf(a)] ?? null;

  // Höhe vorab: Warum-Block umbrechen
  const tmp = document.createElement("canvas").getContext("2d")!;
  const cardX = P, cardW = W - 2 * P, innerW = cardW - 2 * IN;
  const reasonSize = 30, reasonLH = 42;
  const reasonLines = t.reasons.map((r) => wrapSegs(tmp, r.seg, reasonSize, innerW - 70));
  const whyH = t.reasons.length ? 80 + reasonLines.reduce((a, l) => a + l.length * reasonLH + 16, 0) + 10 : 130;
  const headH = 300, oddsH = 130, gridH = t.games.length ? 70 + Math.ceil(t.games.length / 5) * 150 : 0, avgH = t.seasonAvg !== undefined ? 90 : 0;
  const duelH = t.duels?.length ? 70 + 150 + 20 : 0;
  const cardH = IN + headH + 24 + oddsH + 28 + whyH + 34 + duelH + gridH + (avgH ? 20 + avgH : 0) + IN;
  const H = P * 2 + cardH + 60;

  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = K.page; ctx.fillRect(0, 0, W, H);

  // Karte mit Rand oben
  rr(ctx, cardX, P, cardW, cardH, 40); ctx.fillStyle = K.coral; ctx.fill();
  rr(ctx, cardX, P + 8, cardW, cardH - 8, 40); ctx.fillStyle = K.card; ctx.fill();
  let y = P + IN;
  const x0 = cardX + IN;

  // --- Kopf: Foto links, Name/Spiel Mitte, Kästen rechts
  const boxW = 270, boxX = cardX + cardW - IN - boxW;
  const ph = 170;
  ctx.save(); ctx.beginPath(); ctx.arc(x0 + ph / 2, y + 40 + ph / 2, ph / 2, 0, Math.PI * 2); ctx.fillStyle = "#ece6dd"; ctx.fill(); ctx.clip();
  if (photo) { const s = ph / Math.min(photo.width, photo.height) * 1.05; ctx.drawImage(photo, x0 + ph / 2 - photo.width * s / 2, y + 40 + ph - photo.height * s + 6, photo.width * s, photo.height * s); }
  ctx.restore();
  const tx = x0 + ph + 26, tw = boxX - 20 - tx;
  // Sport-Pille
  ctx.font = font(800, 26); const pill = t.emoji ? `${t.emoji} ${t.sport}` : `🏀 Basketball · ${t.sport}`; const pw = ctx.measureText(pill).width + 30;
  rr(ctx, tx, y, pw, 46, 10); ctx.fillStyle = K.greenSoft; ctx.fill(); ctx.fillStyle = K.green; ctx.fillText(pill, tx + 15, y + 33);
  // Name mit Teamlogo
  const tl = logo(t.team); const nameX = tl ? tx + 52 : tx;
  if (tl) ctx.drawImage(tl, tx, y + 64, 44, 44);
  const ns = fitText(ctx, t.name, 900, 52, tx + tw - nameX); ctx.fillStyle = K.text; ctx.font = font(900, ns); ctx.fillText(t.name, nameX, y + 104);
  // Spiel
  let gx = tx; const gy = y + 150;
  for (const [i, a] of [t.away, t.home].entries()) {
    const li = logo(a); if (li) { ctx.drawImage(li, gx, gy - 28, 34, 34); gx += 40; }
    ctx.font = font(600, 28); ctx.fillStyle = K.muted; ctx.fillText(a, gx, gy); gx += ctx.measureText(a).width + 12;
    if (!i) { ctx.fillText("@", gx, gy); gx += ctx.measureText("@").width + 12; }
  }
  // Anpfiff
  const wt = whenText(t);
  if (wt) {
    const ws = fitText(ctx, `🕐 ${wt}`, 800, 28, tw - 30);
    rr(ctx, tx, gy + 22, Math.min(tw, ctx.measureText(`🕐 ${wt}`).width + 30), 56, 12); ctx.fillStyle = K.dark; ctx.fill();
    ctx.font = font(800, ws); ctx.fillStyle = "#fff"; ctx.fillText(`🕐 ${wt}`, tx + 15, gy + 60);
  }
  // Kasten: Letzte 10
  const bh = 130;
  rr(ctx, boxX, y, boxW, bh, 20); ctx.fillStyle = K.greenSoft; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = K.border; ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = font(700, 24); ctx.fillStyle = K.green; ctx.fillText(`Letzte ${t.n} · ${t.yesNo ? t.what : t.target}`, boxX + boxW / 2, y + 34);
  ctx.font = font(900, 54); ctx.fillText(`${t.hits}/${t.n}`, boxX + boxW / 2, y + 92);
  const dw = 18, dg = 4, dx = boxX + boxW / 2 - (t.dots.length * (dw + dg) - dg) / 2;
  t.dots.forEach((ok, i) => { rr(ctx, dx + i * (dw + dg), y + 104, dw, 14, 4); ctx.fillStyle = ok ? K.green : K.red; ctx.fill(); });
  // Kasten: Letztes Duell
  const by2 = y + bh + 16;
  rr(ctx, boxX, by2, boxW, bh, 20); ctx.fillStyle = K.greenSoft; ctx.fill();
  if (t.duel) { ctx.shadowColor = K.glow; ctx.shadowBlur = 18; }
  ctx.lineWidth = t.duel ? 5 : 3; ctx.strokeStyle = t.duel ? K.glow : K.border; ctx.stroke(); ctx.shadowBlur = 0;
  ctx.font = font(700, 24); ctx.fillStyle = K.green; ctx.fillText("Letztes Duell", boxX + boxW / 2, by2 + 34);
  ctx.font = font(900, 48); ctx.fillStyle = t.duel ? (t.duel.ok ? K.green : K.red) : K.muted;
  ctx.fillText(t.duel ? t.duel.val.replace("Pkt", "Punkte") : "–", boxX + boxW / 2, by2 + 88, boxW - 20);
  ctx.font = font(700, 22); ctx.fillStyle = K.green; ctx.fillText(t.duel ? `vs ${t.oppName} · ${t.duel.date}` : "kein Duell zuletzt", boxX + boxW / 2, by2 + 118, boxW - 20);
  ctx.textAlign = "left";
  y += headH + 24;

  // --- Quote
  rr(ctx, x0, y, innerW, oddsH, 22); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#e2ddd5"; ctx.stroke();
  ctx.fillStyle = K.coral; ctx.fillRect(x0 + 10, y + oddsH - 6, innerW - 20, 6);
  ctx.textAlign = "center";
  ctx.font = font(700, 28); ctx.fillStyle = K.muted; ctx.fillText(`${t.what} · Betano`, x0 + innerW / 2, y + 40);
  ctx.font = font(900, 64); ctx.fillStyle = K.text; ctx.fillText(de(t.odds, 2), x0 + innerW / 2, y + 108);
  ctx.textAlign = "left";
  y += oddsH + 28;

  // --- Warum
  rr(ctx, x0, y, innerW, whyH, 24); ctx.fillStyle = K.greenSoft; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = K.border; ctx.stroke();
  ctx.font = font(900, 36); ctx.fillStyle = K.green; ctx.fillText(`Warum ${t.lastName}?`, x0 + 30, y + 56);
  let ry = y + 104;
  if (!t.reasons.length) {
    ctx.font = font(500, 28); ctx.fillStyle = K.muted; ctx.fillText("Keine besonderen Einflüsse – Chance aus Trefferquote und Prognose.", x0 + 30, ry, innerW - 60);
  }
  t.reasons.forEach((r, i) => {
    rr(ctx, x0 + 30, ry - 22, 16, 16, 4); ctx.fillStyle = r.good ? K.green : K.red; ctx.fill();
    for (const line of reasonLines[i]) { drawWords(ctx, line, x0 + 62, ry, reasonSize); ry += reasonLH; }
    ry += 16;
  });
  y += whyH + 34;

  // --- Duelle gegen den Gegner
  const gap0 = 16, cw0 = (innerW - 4 * gap0) / 5;
  const drawTile = (g: { val: string; ok: boolean; ha: string; opp: string; date: string }, cx: number, cy: number, glow: boolean) => {
    const ch = 134;
    if (glow) { ctx.shadowColor = K.glow; ctx.shadowBlur = 24; }
    rr(ctx, cx, cy, cw0, ch, 18); ctx.fillStyle = g.ok ? K.green : K.red; ctx.fill(); ctx.shadowBlur = 0;
    if (glow) { ctx.lineWidth = 5; ctx.strokeStyle = K.glow; ctx.stroke(); }
    ctx.textAlign = "center"; ctx.fillStyle = "#fff";
    ctx.font = font(900, 44); const vw = ctx.measureText(g.val).width;
    ctx.font = font(700, 22); const uw = t.yesNo ? 0 : ctx.measureText(` ${t.unit}`).width;
    ctx.font = font(900, 44); ctx.fillText(g.val, cx + cw0 / 2 - uw / 2, cy + 52);
    if (!t.yesNo) { ctx.font = font(700, 22); ctx.textAlign = "left"; ctx.fillText(` ${t.unit}`, cx + cw0 / 2 + vw / 2 - uw / 2, cy + 52); ctx.textAlign = "center"; }
    const li = logo(g.opp);
    ctx.font = font(800, 24);
    const label = `${g.ha} `, lw = ctx.measureText(label).width, ow = ctx.measureText(g.opp).width, iw = li ? 30 : 0;
    let lx = cx + cw0 / 2 - (lw + iw + ow) / 2;
    ctx.textAlign = "left"; ctx.fillText(label, lx, cy + 92); lx += lw;
    if (li) { ctx.drawImage(li, lx, cy + 70, 26, 26); lx += iw; }
    ctx.fillText(g.opp, lx, cy + 92);
    ctx.textAlign = "center"; ctx.font = font(700, 22); ctx.globalAlpha = 0.9; ctx.fillText(g.date, cx + cw0 / 2, cy + 122); ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  };
  if (t.duels?.length) {
    ctx.font = font(900, 32); ctx.fillStyle = K.text; ctx.fillText(`Duelle gegen ${t.oppName}`, x0, y + 34, innerW);
    t.duels.forEach((g, i) => drawTile(g, x0 + i * (cw0 + gap0), y + 60, i === 0));
    y += duelH;
  }

  // --- Letzte 10
  if (t.games.length) {
    ctx.font = font(900, 32); ctx.fillStyle = K.text; ctx.fillText(`Letzte ${t.games.length} Spiele · ${t.word}${t.yesNo ? "" : ` (Ziel ${t.target})`}`, x0, y + 34);
    const gap = 16, cw = (innerW - 4 * gap) / 5, ch = 134;
    t.games.forEach((g, i) => {
      const cx = x0 + (i % 5) * (cw + gap), cy = y + 60 + Math.floor(i / 5) * (ch + gap);
      if (g.vsOpp) { ctx.shadowColor = K.glow; ctx.shadowBlur = 24; }
      rr(ctx, cx, cy, cw, ch, 18); ctx.fillStyle = g.ok ? K.green : K.red; ctx.fill(); ctx.shadowBlur = 0;
      if (g.vsOpp) { ctx.lineWidth = 5; ctx.strokeStyle = K.glow; ctx.stroke(); }
      ctx.textAlign = "center"; ctx.fillStyle = "#fff";
      ctx.font = font(900, 44); const vw = ctx.measureText(g.val).width;
      ctx.font = font(700, 22); const uw = t.yesNo ? 0 : ctx.measureText(` ${t.unit}`).width;
      ctx.font = font(900, 44); ctx.fillText(g.val, cx + cw / 2 - uw / 2, cy + 52);
      if (!t.yesNo) { ctx.font = font(700, 22); ctx.textAlign = "left"; ctx.fillText(` ${t.unit}`, cx + cw / 2 + vw / 2 - uw / 2, cy + 52); ctx.textAlign = "center"; }
      // Gegner
      const li = logo(g.opp);
      ctx.font = font(800, 24);
      const label = `${g.ha} `, lw = ctx.measureText(label).width, ow = ctx.measureText(g.opp).width, iw = li ? 30 : 0;
      let lx = cx + cw / 2 - (lw + iw + ow) / 2;
      ctx.textAlign = "left"; ctx.fillText(label, lx, cy + 92); lx += lw;
      if (li) { ctx.drawImage(li, lx, cy + 70, 26, 26); lx += iw; }
      ctx.fillText(g.opp, lx, cy + 92);
      ctx.textAlign = "center"; ctx.font = font(700, 22); ctx.globalAlpha = 0.9; ctx.fillText(g.date, cx + cw / 2, cy + 122); ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    });
    y += gridH;
  }

  // --- Schnitt
  if (t.seasonAvg !== undefined) {
    y += 20;
    rr(ctx, x0, y, innerW, avgH, 20); ctx.fillStyle = K.grey; ctx.fill();
    const seg: Seg[] = [`Schnitt ${t.seasonLabel} `, { b: `${de(t.seasonAvg)} ${t.word}` }, t.seasonGames ? ` in ${t.seasonGames} Spielen` : ""];
    const line = wrapSegs(ctx, seg, 30, innerW)[0];
    const lw = line.reduce((a, w) => { ctx.font = font(w.b ? 800 : 500, 30); return a + ctx.measureText(w.t).width; }, 0);
    drawWords(ctx, line, x0 + innerW / 2 - lw / 2, y + 56, 30);
  }

  // Fußzeile
  ctx.textAlign = "center"; ctx.font = font(800, 26); ctx.fillStyle = "#8a8a8a";
  ctx.fillText(`CourtEdge · Chance laut Modell ${Math.round(t.chance * 100)} % · keine Garantie`, W / 2, H - 36);

  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("kein Bild"))), "image/png"));
}

export async function shareTipImage(t: TipModel): Promise<ShareOutcome> {
  const blob = await tipAsImage(t);
  const file = `${t.name.replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, "-")}-${t.target.replace(/[^\p{L}\p{N}+]/gu, "")}.png`;
  return shareImage(blob, file, `${t.name} · ${t.what} · Betano ${de(t.odds, 2)}`);
}

/* ---------- Team-Tipp (Sieg, Handicap, Team-/Gesamtpunkte) ---------- */
export async function teamTipAsImage(t: TeamTipModel): Promise<Blob> {
  const codes = Object.keys(t.logos);
  const imgs = await Promise.all(codes.map((c) => loadImage(t.logos[c])));
  const logo = (c: string) => imgs[codes.indexOf(c)] ?? null;
  const cardX = P, cardW = W - 2 * P, innerW = cardW - 2 * IN;
  const headH = 360, secTitleH = 64, tileH = 128, gap = 14, rows = (n: number) => Math.ceil(n / 5);
  const tmpc = document.createElement("canvas").getContext("2d")!;
  // Abschnittstitel und Kennzahlen: passt beides nicht in eine Zeile, kommen die Zahlen darunter
  const statW = (sct: TeamTipModel["sections"][number]) => {
    tmpc.font = font(600, 24); let w = tmpc.measureText(` letzte ${sct.tiles.length}`).width;
    tmpc.font = font(900, 34); w += tmpc.measureText(sct.last).width + 18;
    if (sct.season) { w += tmpc.measureText(sct.season).width; tmpc.font = font(600, 24); w += tmpc.measureText(" Saison").width; }
    return w;
  };
  const twoLine = (sct: TeamTipModel["sections"][number]) => { tmpc.font = font(900, 32); return 50 + tmpc.measureText(sct.title).width + 24 + statW(sct) > innerW; };
  const secH = t.sections.reduce((a, sct) => a + secTitleH + (twoLine(sct) ? 44 : 0) + rows(sct.tiles.length) * (tileH + gap) + 26, 0);
  const reasonLines = t.reasons.map((r) => wrapSegs(tmpc, r.seg, 28, innerW - 70));
  const whyH = t.reasons.length ? 76 + reasonLines.reduce((a, l) => a + l.length * 39 + 12, 0) + 8 : 0;
  const footLines = wrapSegs(tmpc, t.footer, 28, innerW - 40).slice(0, 3);
  const footH = 44 + footLines.length * 40;
  const cardH = IN + headH + (whyH ? whyH + 26 : 0) + secH + footH + IN;
  const H = P * 2 + cardH + 60;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = K.page; ctx.fillRect(0, 0, W, H);
  rr(ctx, cardX, P, cardW, cardH, 40); ctx.fillStyle = K.coral; ctx.fill();
  rr(ctx, cardX, P + 8, cardW, cardH - 8, 40); ctx.fillStyle = K.card; ctx.fill();
  const x0 = cardX + IN;
  let y = P + IN;
  const other = t.team === t.home ? t.away : t.home;
  // Logos + Platz links
  const badge = (abbr: string, cx: number, by: number) => {
    const r = t.ranks[abbr]; if (!r) return;
    ctx.font = font(900, 26); const txt = `Platz ${r}`; const bw = ctx.measureText(txt).width + 22;
    rr(ctx, cx - bw / 2, by, bw, 38, 9); ctx.fillStyle = K.dark; ctx.fill();
    ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.fillText(txt, cx, by + 28);
    ctx.font = font(700, 20); ctx.fillStyle = K.muted; ctx.fillText("von 30", cx, by + 60); ctx.textAlign = "left";
  };
  const lx = x0 + 60;
  const l1 = logo(t.team), l2 = logo(other);
  if (l1) ctx.drawImage(l1, lx - 50, y, 100, 100);
  badge(t.team, lx, y + 104);
  if (l2) ctx.drawImage(l2, lx - 45, y + 180, 90, 90);
  badge(other, lx, y + 274);
  // Betano rechts
  const bw = 230, bx = cardX + cardW - IN - bw;
  rr(ctx, bx, y + 40, bw, 130, 20); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#e2ddd5"; ctx.stroke();
  ctx.fillStyle = K.coral; ctx.fillRect(bx + 10, y + 164, bw - 20, 6);
  ctx.textAlign = "center"; ctx.font = font(700, 26); ctx.fillStyle = K.muted; ctx.fillText("Betano", bx + bw / 2, y + 80);
  ctx.font = font(900, 62); ctx.fillStyle = K.text; ctx.fillText(t.odds ? de(t.odds, 2) : "–", bx + bw / 2, y + 145); ctx.textAlign = "left";
  // Mitte
  const tx = x0 + 150, tw = bx - 20 - tx;
  ctx.font = font(800, 26); const pill = "🏀 Basketball · NBA"; const pw = ctx.measureText(pill).width + 30;
  rr(ctx, tx, y, pw, 46, 10); ctx.fillStyle = K.greenSoft; ctx.fill(); ctx.fillStyle = K.green; ctx.fillText(pill, tx + 15, y + 33);
  // Titel (max. 2 Zeilen)
  ctx.font = font(900, 46); ctx.fillStyle = K.text;
  const words = t.title.split(" "); const lines: string[] = []; let cur = "";
  for (const w of words) { const nx = cur ? `${cur} ${w}` : w; if (ctx.measureText(nx).width > tw && cur) { lines.push(cur); cur = w; } else cur = nx; }
  if (cur) lines.push(cur);
  lines.slice(0, 2).forEach((ln, i) => ctx.fillText(ln, tx, y + 100 + i * 52, tw));
  let gy = y + 100 + Math.min(2, lines.length) * 52 + 4;
  let gx = tx;
  ctx.font = font(600, 26);
  for (const [i, a] of [t.away, t.home].entries()) {
    const li = logo(a); if (li) { ctx.drawImage(li, gx, gy - 26, 30, 30); gx += 36; }
    const nm = i ? t.homeName : t.awayName; ctx.fillStyle = K.muted; ctx.fillText(nm, gx, gy, tw); gx += Math.min(tw, ctx.measureText(nm).width) + 10;
    if (!i) { ctx.fillText("@", gx, gy); gx += ctx.measureText("@").width + 10; }
    if (gx > tx + tw - 120 && !i) { gx = tx; gy += 38; }
  }
  const wt = whenText({ when: t.when } as TipModel);
  if (wt) {
    const ws = fitText(ctx, `🕐 ${wt}`, 800, 28, tw - 30);
    rr(ctx, tx, gy + 18, Math.min(tw, ctx.measureText(`🕐 ${wt}`).width + 30), 54, 12); ctx.fillStyle = K.dark; ctx.fill();
    ctx.font = font(800, ws); ctx.fillStyle = "#fff"; ctx.fillText(`🕐 ${wt}`, tx + 15, gy + 55);
  }
  y += headH;
  // Warum?
  if (whyH) {
    rr(ctx, x0, y, innerW, whyH, 24); ctx.fillStyle = K.greenSoft; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = K.border; ctx.stroke();
    ctx.font = font(900, 34); ctx.fillStyle = K.green; ctx.fillText("Warum?", x0 + 30, y + 52);
    let ry = y + 98;
    t.reasons.forEach((r, i) => {
      rr(ctx, x0 + 30, ry - 21, 15, 15, 4); ctx.fillStyle = r.good ? K.green : K.red; ctx.fill();
      for (const line of reasonLines[i]) { drawWords(ctx, line, x0 + 60, ry, 28); ry += 39; }
      ry += 12;
    });
    y += whyH + 26;
  }
  // Abschnitte
  const cw = (innerW - 4 * gap) / 5;
  for (const sct of t.sections) {
    const li = logo(sct.abbr); if (li) ctx.drawImage(li, x0, y + 8, 40, 40);
    ctx.font = font(900, 32); ctx.fillStyle = K.text; ctx.fillText(sct.title, x0 + 50, y + 40, innerW - 60);
    // rechts: Saison + letzte 10 (bei langem Titel in der Zeile darunter)
    const two = twoLine(sct);
    if (two) y += 44;
    ctx.textAlign = "right";
    let rx = x0 + innerW;
    ctx.font = font(600, 24); ctx.fillStyle = K.muted; const l10 = ` letzte ${sct.tiles.length}`; ctx.fillText(l10, rx, y + 40); rx -= ctx.measureText(l10).width;
    ctx.font = font(900, 34); ctx.fillStyle = K.text; ctx.fillText(sct.last, rx, y + 40); rx -= ctx.measureText(sct.last).width + 18;
    if (sct.season) { ctx.font = font(600, 24); ctx.fillStyle = K.muted; ctx.fillText(" Saison", rx, y + 40); rx -= ctx.measureText(" Saison").width; ctx.font = font(900, 34); ctx.fillStyle = K.text; ctx.fillText(sct.season, rx, y + 40); }
    ctx.textAlign = "left";
    y += secTitleH;
    sct.tiles.forEach((g, i) => {
      const cx = x0 + (i % 5) * (cw + gap), cy = y + Math.floor(i / 5) * (tileH + gap);
      if (g.hi) { ctx.shadowColor = K.glow; ctx.shadowBlur = 24; }
      rr(ctx, cx, cy, cw, tileH, 18); ctx.fillStyle = g.ok ? K.green : K.red; ctx.fill(); ctx.shadowBlur = 0;
      if (g.hi) { ctx.lineWidth = 5; ctx.strokeStyle = K.glow; ctx.stroke(); }
      // Sieg/Niederlage-Kennzeichen oben rechts
      ctx.font = font(900, 18); const rw = ctx.measureText(g.res).width + 12;
      rr(ctx, cx + cw - rw - 8, cy + 8, rw, 24, 6); ctx.fillStyle = g.res === "W" ? "#fff" : "#2a0d0d"; ctx.fill();
      ctx.textAlign = "center"; ctx.fillStyle = g.res === "W" ? K.green : "#ff8a7a"; ctx.fillText(g.res, cx + cw - rw / 2 - 8, cy + 26);
      ctx.fillStyle = "#fff";
      const vs = fitText(ctx, g.val, 900, 42, cw - 14); ctx.font = font(900, vs); ctx.fillText(g.val, cx + cw / 2, cy + 56);
      const ol = logo(g.opp); ctx.font = font(800, 24);
      const lab = `${g.ha} `, lw = ctx.measureText(lab).width, ow = ctx.measureText(g.opp).width, iw = ol ? 30 : 0;
      let px = cx + cw / 2 - (lw + iw + ow) / 2; ctx.textAlign = "left";
      ctx.fillText(lab, px, cy + 88); px += lw;
      if (ol) { ctx.drawImage(ol, px, cy + 66, 26, 26); px += iw; }
      ctx.fillText(g.opp, px, cy + 88);
      ctx.textAlign = "center"; ctx.font = font(g.hi ? 800 : 600, 22); ctx.fillText(g.sub, cx + cw / 2, cy + 116);
      ctx.textAlign = "left";
    });
    y += rows(sct.tiles.length) * (tileH + gap) + 26;
  }
  // Fußzeile
  rr(ctx, x0, y, innerW, footH - 10, 18); ctx.fillStyle = K.grey; ctx.fill();
  footLines.forEach((line, i) => {
    const lw2 = line.reduce((a, w) => { ctx.font = font(w.b ? 800 : 500, 28); return a + ctx.measureText(w.t).width; }, 0);
    drawWords(ctx, line, x0 + innerW / 2 - lw2 / 2, y + 44 + i * 40, 28);
  });
  ctx.textAlign = "center"; ctx.font = font(800, 26); ctx.fillStyle = "#8a8a8a";
  ctx.fillText(`CourtEdge · Chance laut Modell ${Math.round(t.chance * 100)} % · keine Garantie`, W / 2, H - 36);
  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("kein Bild"))), "image/png"));
}

export async function shareTeamTipImage(t: TeamTipModel): Promise<ShareOutcome> {
  const blob = await teamTipAsImage(t);
  return shareImage(blob, `${t.title.replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, "-")}.png`, `${t.title} · Betano ${t.odds ? de(t.odds, 2) : ""}`);
}
