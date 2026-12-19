/**
 * Macht aus tips.json (scripts/tiktok-tips.ts) die Szenen fürs Video: tiktok/scenes.json.
 *
 *   npx -y tsx@4 scripts/tiktok-tips.ts        # echte Tipps von CourtEdge → tips.json
 *   node tiktok/make-scenes.mjs [tips.json] [tiktok/scenes.json]
 *
 * Intro und Outro haben festen Text (ohne Datum und Anzahl), damit derselbe
 * Lip-Sync-Clip aus tiktok/avatar/ jeden Tag passt. Datum steht nur im Bild.
 * Die Sprechtexte der Tipps entstehen nur aus den Zahlen in tips.json.
 *
 * Kombi-Video (Knopf „Video mit Stimme“ in der App): statt tips.json eine Datei
 * { date, kombi: [{ sport, title, bet, pct, match, time }] } – dann zeigt das Video
 * genau diese Tipps und der Sprecher liest jeden einzeln vor.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gameTitle, spokenName } from "./teams.mjs";
mkdirSync("out", { recursive: true });

const src = JSON.parse(readFileSync(process.argv[2] ?? "tips.json", "utf8"));
src.date ??= new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const target = process.argv[3] ?? "tiktok/scenes.json";
const PER_SPORT = Number(process.env.PER_SPORT ?? 2); // höchstens 8 Kacheln im Raster

const SPORT = { nba: ["NBA", "🏀", "NBA"], nfl: ["NFL", "🏈", "NFL"], nhl: ["EISHOCKEY", "🏒", "Eishockey"], fussball: ["FUSSBALL", "⚽", "Fußball"] };
const day = new Date(`${src.date}T12:00:00Z`);
const wd = day.toLocaleDateString("de-DE", { weekday: "short", timeZone: "UTC" }).replace(".", "").toUpperCase();
const dm = day.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const num = (s) => Number(String(s).replace(",", "."));
const de = (x, d = 1) => x.toFixed(d).replace(".", ",").replace(/,0$/, "");
const nightTime = (t) => (t && Number(t.slice(0, 2)) < 6 ? `Nacht ${t}` : t);

function nba(t) {
  // „Shai Gilgeous-Alexander über 24,5 Punkte“, „Prognose 32 Punkte · Saison Ø 31,3“
  const [, name, line] = t.title.match(/^(.*) über ([\d,]+) Punkte$/) ?? [, t.title, ""];
  const proj = t.detail.match(/Prognose ([\d,]+)/)?.[1];
  const avg = t.detail.match(/Ø ([\d,]+)/)?.[1];
  const facts = [avg && ["Saison Ø", de(num(avg))], proj && ["Prognose", de(num(proj))]].filter(Boolean);
  const room = proj && line ? num(proj) - num(line) : 0;
  const hype = `NBA! ${name}… über ${line} Punkte!` +
    (avg ? ` Im Schnitt macht er ${de(num(avg))}` + (proj ? ` – unsere Prognose: ${de(num(proj))}!` : "!") : "") +
    (room >= 2 ? ` Das sind ${de(room)} Punkte Luft.` : "");
  // „NY vs New York Knicks @ Washington Wizards“ → „New York Knicks @ Washington Wizards“
  const match = t.match?.includes(" @ ") ? t.match.replace(/^\S+ vs /, "") : t.match?.replace(" vs ", " – ");
  return { title: name, bet: `Über ${line} Punkte`, facts, hype, match };
}

function nfl(t) {
  const name = t.title.replace(/ Touchdown$/, "");
  const [, td, gp] = t.detail.match(/(\d+) TDs in (\d+) Spielen/) ?? [];
  const facts = td ? [["Touchdowns", td], ["Spiele", gp]] : [];
  const hype = `NFL! ${name}… erzielt einen Touchdown!` + (td ? ` ${td} Touchdowns in ${gp} Spielen!` : "");
  return { title: name, bet: "Erzielt einen Touchdown", facts, hype };
}

function nhl(t) {
  const name = t.title.replace(/ trifft$/, "");
  const [, g, gp] = t.detail.match(/(\d+) Tore in (\d+) Spielen/) ?? [];
  const facts = g ? [["Tore", g], ["Spiele", gp]] : [];
  const hype = `Eishockey! ${name} trifft!` + (g ? ` ${g} Tore in ${gp} Spielen!` : "");
  return { title: name, bet: "Trifft (Torschütze)", facts, hype };
}

function fussball(t) {
  const [home, away] = t.detail.split(" – ");
  const win = t.title.match(/^(.*) gewinnt$/)?.[1];
  const bet = win ? `${win} gewinnt` : t.title;
  const facts = [t.match && ["Liga", t.match], t.time && ["Anstoß", t.time]].filter(Boolean);
  const hype = `Fußball! ${home} gegen ${away}… ${bet}!` + (t.match ? ` ${t.match}` + (t.time ? `, Anstoß ${t.time}.` : ".") : "");
  return { title: `${home} – ${away}`, bet, facts, hype, match: t.match || "Fußball" };
}

const build = { nba, nfl, nhl, fussball };
const tips = [];
const KOMBI = Array.isArray(src.kombi);
const ICON = { NBA: "🏀", NFL: "🏈", EISHOCKEY: "🏒", FUSSBALL: "⚽" };
const SPOKEN = { NBA: "NBA", NFL: "NFL", EISHOCKEY: "Eishockey", FUSSBALL: "Fußball" };
// erstes Wort des Namens – daran erkennt das Video, welcher Tipp gerade vorgelesen wird
const cueOf = (text) => (text.split(/[\s–-]+/).find((w) => w.length > 1) ?? text).toUpperCase().replace(/[^A-ZÄÖÜß0-9]/g, "");
if (KOMBI) for (const [i, k] of src.kombi.slice(0, 16).entries()) {
  const sport = ICON[k.sport] ? k.sport : "NBA";
  // Spiel-Kürzel („LAL vs. MIN“) als Teamnamen zeigen und vorlesen
  const title = gameTitle(sport, String(k.title ?? "").slice(0, 60)), bet = String(k.bet ?? "").slice(0, 70);
  tips.push({ id: `tipp${i + 1}`, sport, icon: ICON[sport], spoken: SPOKEN[sport], match: String(k.match ?? "").slice(0, 60), time: String(k.time ?? ""), title, bet,
    pct: Math.round(Number(k.pct) || 0), facts: [], cue: cueOf(spokenName(title)), say: `${title}. ${bet}.`, hype: `${title}… ${bet}!` });
}
if (!KOMBI) for (const key of Object.keys(SPORT)) {
  for (const [i, t] of (src.tips[key] ?? []).slice(0, PER_SPORT).entries()) {
    const [sport, icon, spoken] = SPORT[key];
    const b = build[key](t);
    const pct = Math.round(t.pct);
    tips.push({
      id: `${key}${i + 1}`, sport, icon, spoken,
      match: b.match ?? t.match ?? "", time: nightTime(t.time) ?? "",
      title: b.title, bet: b.bet, pct, facts: b.facts,
      say: `${spoken}. ${b.title}. ${b.bet}.`,
      hype: `${b.hype} Das Modell sagt: ${pct} Prozent.`,
    });
  }
}
if (!tips.length) throw new Error("Keine Tipps in tips.json – heute keine Spiele oder Seite nicht erreichbar.");

const sports = [...new Set(tips.map((t) => t.spoken))];
const list = sports.length > 1 ? `${sports.slice(0, -1).join(", ")} und ${sports.at(-1)}` : sports[0];
// Zum Vorlesen: „UTAH vs. BOS“ → „UTAH gegen BOS“, „ANA @ MIN“ → „ANA bei MIN“
const speak = (x) => spokenName(x).replace(/\s+vs\.?\s+/gi, " gegen ").replace(/\s+@\s+/g, " bei ").replace(/\s+–\s+/g, " gegen ");
const read = tips.map((t, i) => `${i === tips.length - 1 && tips.length > 1 ? "Und zum Schluss: " : ""}${speak(t.title)}… ${t.bet}!`).join(" ");
const scenes = KOMBI ? [
  { id: "intro", say: "Hier kommen meine Prognosen.", hype: "Yo, Leute! Hier kommen meine Prognosen… Statistik pur. LOS GEHT'S!!!", banner: `MEINE PROGNOSEN · ${wd} ${dm}`, card: ["MEINE", "PROGNOSEN"], day: `${day.toLocaleDateString("de-DE", { weekday: "long", timeZone: "UTC" }).toUpperCase()} · ${dm}` },
  { id: "tipps", grid: true, title: ["MEINE", "PROGNOSEN"], unit: "PROGNOSEN", say: "Hier sind alle Prognosen.", hype: `${tips.length} Prognosen! ${read} Screenshot machen!!!` },
  ...tips.map(({ spoken, ...t }) => t),
  { id: "outro", say: "Alle Prognosen findest du in CourtEdge. Folgen für die Tipps von morgen.", hype: "Alle Prognosen findest du in CourtEdge! Nur Statistik, keine Garantie, ab achtzehn. Folgen – für die Tipps von morgen!!!", banner: "FOLGEN ➜ MORGEN NEUE PROGNOSEN" },
] : [
  { id: "intro", say: "Die Tipps des Tages sind da.", hype: "Yo, Leute! Die Tipps des Tages sind da… Statistik pur. LOS GEHT'S!!!", banner: `TIPPS DES TAGES · ${wd} ${dm}`, day: `${day.toLocaleDateString("de-DE", { weekday: "long", timeZone: "UTC" }).toUpperCase()} · ${dm}` },
  { id: "tipps", grid: true, say: "Hier sind alle Tipps auf einen Blick.", hype: `Hier sind ALLE Tipps auf einen Blick! ${list}… Screenshot machen – und LOS GEHT'S!!!` },
  ...tips.map(({ spoken, ...t }) => t),
  { id: "outro", say: "Alle Prognosen findest du in CourtEdge. Folgen für die Tipps von morgen.", hype: "Alle Prognosen findest du in CourtEdge! Nur Statistik, keine Garantie, ab achtzehn. Folgen – für die Tipps von morgen!!!", banner: "FOLGEN ➜ MORGEN NEUE PROGNOSEN" },
];
// Infos für die App: Datum, Tipps und fertiger TikTok-Text zum Kopieren
const tags = ["#prognose", "#sportstatistik", "#prognosendestages", ...sports.map((s) => `#${s.toLowerCase().replace("ß", "ss")}`), "#courtedge"];
const caption = `🔥 ${KOMBI ? "Meine Prognosen" : "Prognosen des Tages"} · ${wd} ${dm}\n` + tips.map((t) => `${t.icon} ${t.title}: ${t.bet} (${t.pct} %)`).join("\n") +
  `\n\n🤖 KI-generiert (Figur & Stimme). Nur Statistik, keine Garantie. 18+ · Glücksspiel kann süchtig machen.\n${tags.join(" ")}`;
writeFileSync(process.env.INFO ?? "out/info.json", JSON.stringify({ date: src.date, label: `${wd} ${dm}`, tips: tips.map(({ id, sport, icon, title, bet, pct, match, time }) => ({ id, sport, icon, title, bet, pct, match, time })), caption }));
writeFileSync(target, "[\n" + scenes.map((s) => " " + JSON.stringify(s)).join(",\n") + "\n]\n");
console.log(`${target}: ${tips.length} Tipps (${list}) für ${wd} ${dm}`);
