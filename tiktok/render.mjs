/**
 * Baut aus tiktok/scenes.json + Sprachaufnahmen (out/<id>.mp3, out/timing.json)
 * ein TikTok-Video im Hochformat 1080×1920 mit sprechendem Maskottchen.
 *
 *   node tiktok/voice-elevenlabs.mjs   # erst die Stimme
 *   node tiktok/render.mjs [scenes.json] [out/tiktok.mp4]
 *
 * Sprechender Avatar statt gezeichneter Figur: Video als out/avatar-<szene>.mp4 ablegen
 * (z. B. out/avatar-intro.mp4) – es wird in dieser Szene groß eingeblendet.
 * Dauerhafte Clips liegen in tiktok/avatar/<szene>.mp4 (mit passender .mp3 und .json).
 * LONG=1: nach dem Raster zusätzlich jeden Tipp einzeln (lange Version, über 60 s).
 * Figur wählen: MASCOT=held|cool|wolf|ball|robot|coach|kapitaen|abenteurer|krieger (Standard: held).
 * Braucht ffmpeg und Playwright (Chromium). Gezeichnet wird in tiktok/video.html.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = "out";
const FPS = 30;
const GAP = 0.35; // Pause zwischen den Szenen (s)
const TAIL = 1.2; // Nachlauf am Ende (s)

// ONLY="intro,nba" rendert nur diese Szenen (zum Testen)
const only = process.env.ONLY?.split(",");
const all = JSON.parse(readFileSync(process.argv[2] ?? "tiktok/scenes.json", "utf8"));
// Alle Tipps (Szenen mit „sport“). Gibt es eine Raster-Szene („grid“), zeigt sie alle auf einmal
// und die einzelnen Tipp-Szenen entfallen – das Video wird deutlich kürzer.
const tips = all.filter((s) => s.sport);
const scenes = all.filter((s) => !(all.some((x) => x.grid) && s.sport && process.env.LONG !== "1")).filter((s) => !only || only.includes(s.id));
const target = process.argv[3] ?? `${OUT}/tiktok.mp4`;
const timing = JSON.parse(readFileSync(`${OUT}/timing.json`, "utf8"));

const duration = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());

// Zeitplan: jede Szene so lang wie ihre Aufnahme + Pause
let t = 0;
const plan = scenes.map((scene, i) => {
  const audio = duration(`${OUT}/${scene.id}.mp3`);
  const len = audio + (i === scenes.length - 1 ? TAIL : GAP);
  const words = (timing[scene.id] ?? []).map((w) => ({ w: w.w, t: t + w.t, e: t + w.e }));
  // Sprechender Avatar (z. B. aus Dreamina): out/avatar-<id>.mp4 → Einzelbilder
  let avatar;
  const clip = [`${OUT}/avatar-${scene.id}.mp4`, resolve(HERE, `avatar/${scene.id}.mp4`)].find((f) => existsSync(f));
  if (clip) {
    const dir = `${OUT}/avatar-${scene.id}`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-i", clip, "-vf", `fps=${FPS},scale=900:-2`, "-q:v", "3", `${dir}/%05d.jpg`]);
    avatar = { count: readdirSync(dir).length };
  }
  const item = { ...scene, start: t, end: t + len, audio, words, avatar };
  t += len;
  return item;
});
const total = t;
const frames = Math.ceil(total * FPS);

// Tonspur: alle Szenen mit Pausen aneinander
const inputs = plan.flatMap((s) => ["-i", `${OUT}/${s.id}.mp3`]);
const pads = plan.map((s, i) => `[${i}:a]aresample=44100,apad=whole_dur=${(s.end - s.start).toFixed(3)}[a${i}]`).join(";");
const concat = `${plan.map((_, i) => `[a${i}]`).join("")}concat=n=${plan.length}:v=0:a=1[out]`;
execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", `${pads};${concat}`, "-map", "[out]", "-ac", "1", `${OUT}/voice.wav`]);

// Lautstärke pro Bild → Mundöffnung
const RATE = 16000;
const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", `${OUT}/voice.wav`, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
const per = RATE / FPS;
const raw = Array.from({ length: frames }, (_, f) => {
  let sum = 0, n = 0;
  for (let i = Math.floor(f * per); i < Math.min(samples.length, Math.floor((f + 1) * per)); i++) { sum += samples[i] * samples[i]; n++; }
  return n ? Math.sqrt(sum / n) : 0;
});
const ref = [...raw].sort((a, b) => a - b)[Math.floor(raw.length * 0.95)] || 1;
let level = 0;
const env = raw.map((v) => {
  const x = Math.min(1, v / ref);
  level = x > level ? level + (x - level) * 0.7 : level + (x - level) * 0.35; // schnell auf, etwas langsamer zu
  return Number(level.toFixed(3));
});


// Avatar-Bild zu Bild n als data-URL (Dateien direkt laden würde die Leinwand sperren)
function avatarData(n) {
  const t = n / FPS;
  const scene = plan.find((s) => t >= s.start && t < s.end);
  if (!scene?.avatar) return null;
  const i = Math.min(scene.avatar.count, Math.max(1, Math.floor((t - scene.start) * FPS) + 1));
  return `data:image/jpeg;base64,${readFileSync(`${OUT}/avatar-${scene.id}/${String(i).padStart(5, "0")}.jpg`).toString("base64")}`;
}


// Standbild des Helden (out/hero.png oder .jpg) für Szenen ohne Avatar-Video
function heroData() {
  for (const [file, type] of [[`${OUT}/hero.png`, "png"], [`${OUT}/hero.jpg`, "jpeg"]]) {
    if (existsSync(file)) return `data:image/${type};base64,${readFileSync(file).toString("base64")}`;
  }
  return null;
}

// Zeichnen im Browser, Bilder direkt an ffmpeg
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
await page.goto(pathToFileURL(resolve(HERE, "video.html")).href);
await page.evaluate(async (data) => window.setup(data), { scenes: plan, tips, env, fps: FPS, total, mascot: process.env.MASCOT ?? "held", hero: heroData() });

// Vorschau: STILLS="2.5,10,20" speichert nur Einzelbilder zu diesen Sekunden
if (process.env.STILLS) {
  for (const sec of process.env.STILLS.split(",").map(Number)) {
    const url = await page.evaluate(async ([frame, img]) => window.frame(frame, img), [Math.round(sec * FPS), avatarData(Math.round(sec * FPS))]);
    writeFileSync(`${OUT}/still-${sec}.jpg`, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  }
  await browser.close();
  console.log("Einzelbilder gespeichert.");
  process.exit(0);
}

const ff = spawn("ffmpeg", [
  "-y", "-v", "error",
  "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
  "-i", `${OUT}/voice.wav`,
  "-c:v", "libx264", "-preset", "medium", "-crf", process.env.CRF ?? "19", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
  target,
], { stdio: ["pipe", "inherit", "inherit"] });

const started = Date.now();
for (let f = 0; f < frames; f++) {
  const url = await page.evaluate(async ([frame, img]) => window.frame(frame, img), [f, avatarData(f)]);
  const buf = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
  if (f % 150 === 0) console.log(`Bild ${f}/${frames}`);
}
ff.stdin.end();
await new Promise((r, j) => ff.on("close", (code) => (code === 0 ? r() : j(new Error(`ffmpeg ${code}`)))));
await browser.close();
console.log(`Fertig: ${target} (${total.toFixed(1)} s, ${frames} Bilder, ${((Date.now() - started) / 1000).toFixed(0)} s Rechenzeit)`);
