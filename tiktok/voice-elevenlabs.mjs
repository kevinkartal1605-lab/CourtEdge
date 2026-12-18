/**
 * Sprecher für TikTok-Videos mit ElevenLabs (Stimme „Anime baller“).
 *
 * Liest tiktok/scenes.json und spricht pro Szene den Text aus `hype` (sonst `say`).
 * Schreibt out/<id>.mp3 und out/timing.json mit den Zeiten jedes Wortes
 * (für Untertitel und Mundbewegung des Maskottchens).
 *
 *   ELEVENLABS_API_KEY=… node tiktok/voice-elevenlabs.mjs [scenes.json]
 *
 * Optional: ELEVENLABS_VOICE_ID (Standard: Anime baller), ELEVENLABS_MODEL.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const KEY = process.env.ELEVENLABS_API_KEY;
const VOICE = process.env.ELEVENLABS_VOICE_ID ?? "ldKuwMM6wX0M5QMJl9TH";
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";
const OUT = "out";

if (!KEY) {
  console.error("ELEVENLABS_API_KEY fehlt.");
  process.exit(1);
}

const all = JSON.parse(readFileSync(process.argv[2] ?? "tiktok/scenes.json", "utf8"));
// Mit Raster-Szene („grid“) werden die einzelnen Tipps nicht gesprochen. ONLY="tipps" spricht nur diese Szenen.
const only = process.env.ONLY?.split(",");
const scenes = all.filter((s) => !(all.some((x) => x.grid) && s.sport && process.env.LONG !== "1")).filter((s) => !only || only.includes(s.id));
mkdirSync(OUT, { recursive: true });

/** Zeichen-Zeiten von ElevenLabs → Wörter mit Start und Ende. */
function words(alignment) {
  const out = [];
  let cur = null;
  alignment.characters.forEach((ch, i) => {
    const t = alignment.character_start_times_seconds[i];
    const e = alignment.character_end_times_seconds[i];
    if (/\s/.test(ch)) {
      if (cur) out.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { w: "", t, e };
    cur.w += ch;
    cur.e = e;
  });
  if (cur) out.push(cur);
  return out;
}

async function speak(text, previous, next) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: MODEL,
      language_code: MODEL.includes("multilingual_v2") ? undefined : "de",
      previous_text: previous,
      next_text: next,
      // wenig Stabilität = mehr Emotion, viel Stil = mehr „Anime“
      voice_settings: { stability: 0.3, similarity_boost: 0.8, style: 0.6, use_speaker_boost: true },
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  return res.json();
}

const timing = only && existsSync(`${OUT}/timing.json`) ? JSON.parse(readFileSync(`${OUT}/timing.json`, "utf8")) : {};
let chars = 0;
for (const [i, scene] of scenes.entries()) {
  const text = scene.hype ?? scene.say;
  if (!text) continue;
  // Fester Text mit fertigem Lip-Sync-Clip (tiktok/avatar/<id>.mp3 + .json): nicht neu sprechen,
  // sonst passt der Mund im Avatar-Video nicht mehr. Kostet keine Credits.
  const fixed = `tiktok/avatar/${scene.id}`;
  if (existsSync(`${fixed}.mp3`) && existsSync(`${fixed}.json`)) {
    const saved = JSON.parse(readFileSync(`${fixed}.json`, "utf8"));
    if (saved.text === text) {
      copyFileSync(`${fixed}.mp3`, `${OUT}/${scene.id}.mp3`);
      timing[scene.id] = saved.words;
      console.log(`OK ${scene.id} (feste Aufnahme)`);
      continue;
    }
    console.log(`Hinweis: Text von „${scene.id}“ weicht von ${fixed}.json ab – wird neu gesprochen, der Avatar-Clip passt dann nicht mehr.`);
  }
  const data = await speak(text, scenes[i - 1]?.hype ?? scenes[i - 1]?.say, scenes[i + 1]?.hype ?? scenes[i + 1]?.say);
  writeFileSync(`${OUT}/${scene.id}.mp3`, Buffer.from(data.audio_base64, "base64"));
  timing[scene.id] = words(data.alignment);
  chars += text.length;
  console.log(`OK ${scene.id} (${text.length} Zeichen)`);
}
writeFileSync(`${OUT}/timing.json`, JSON.stringify(timing));
console.log(`Fertig: ${scenes.length} Szenen gesprochen, ${chars} Zeichen (≈ ${chars} Credits).`);
