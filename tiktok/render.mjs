/**
 * Baut aus tiktok/scenes.json + Sprachaufnahmen (out/<id>.mp3, out/timing.json)
 * ein TikTok-Video im Hochformat 1080×1920 mit sprechendem Maskottchen.
 *
 *   node tiktok/voice-elevenlabs.mjs   # erst die Stimme
 *   node tiktok/render.mjs [scenes.json] [out/tiktok.mp4]
 *
 * Braucht ffmpeg und Playwright (Chromium). Gezeichnet wird in tiktok/video.html.
 */
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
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

const scenes = JSON.parse(readFileSync(process.argv[2] ?? "tiktok/scenes.json", "utf8"));
const target = process.argv[3] ?? `${OUT}/tiktok.mp4`;
const timing = JSON.parse(readFileSync(`${OUT}/timing.json`, "utf8"));

const duration = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());

// Zeitplan: jede Szene so lang wie ihre Aufnahme + Pause
let t = 0;
const plan = scenes.map((scene, i) => {
  const audio = duration(`${OUT}/${scene.id}.mp3`);
  const len = audio + (i === scenes.length - 1 ? TAIL : GAP);
  const words = (timing[scene.id] ?? []).map((w) => ({ w: w.w, t: t + w.t, e: t + w.e }));
  const item = { ...scene, start: t, end: t + len, audio, words };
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

// Zeichnen im Browser, Bilder direkt an ffmpeg
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
await page.goto(pathToFileURL(resolve(HERE, "video.html")).href);
await page.evaluate(async (data) => window.setup(data), { scenes: plan, env, fps: FPS, total });

// Vorschau: STILLS="2.5,10,20" speichert nur Einzelbilder zu diesen Sekunden
if (process.env.STILLS) {
  for (const sec of process.env.STILLS.split(",").map(Number)) {
    const url = await page.evaluate((frame) => window.frame(frame), Math.round(sec * FPS));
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
  "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
  target,
], { stdio: ["pipe", "inherit", "inherit"] });

const started = Date.now();
for (let f = 0; f < frames; f++) {
  const url = await page.evaluate((frame) => window.frame(frame), f);
  const buf = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
  if (f % 150 === 0) console.log(`Bild ${f}/${frames}`);
}
ff.stdin.end();
await new Promise((r, j) => ff.on("close", (code) => (code === 0 ? r() : j(new Error(`ffmpeg ${code}`)))));
await browser.close();
console.log(`Fertig: ${target} (${total.toFixed(1)} s, ${frames} Bilder, ${((Date.now() - started) / 1000).toFixed(0)} s Rechenzeit)`);
