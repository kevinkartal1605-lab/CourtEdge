"""Stimmen für TikTok-Videos mit edge-tts erzeugen.
Modus "samples": Hörbeispiel mit allen deutschen Stimmen.
Modus "scenes":  tiktok/scenes.json → je Szene eine MP3 mit der gewählten Stimme (+ Wort-Zeiten)."""
import asyncio, json, os, sys, edge_tts

OUT = "out"
os.makedirs(OUT, exist_ok=True)

async def say(text, voice, path, rate="+8%"):
    com = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary")
    words = []
    with open(path, "wb") as f:
        async for chunk in com.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({"t": chunk["offset"] / 1e7, "d": chunk["duration"] / 1e7, "w": chunk["text"]})
    return words

async def main():
    mode = sys.argv[1]
    voices = [v for v in await edge_tts.list_voices() if v["Locale"].startswith("de-")]
    print("DEUTSCHE STIMMEN:", ", ".join(f'{v["ShortName"]} ({v["Gender"]})' for v in voices))
    if mode == "extra":
        for name in ["de-DE-ConradNeural", "de-DE-KatjaNeural", "de-DE-AmalaNeural", "de-DE-KillianNeural", "de-DE-FlorianMultilingualNeural", "de-DE-SeraphinaMultilingualNeural"]:
            try:
                await say(f"Hi. Tipps des Tages: Jahmyr Gibbs erzielt einen Touchdown. 19 Touchdowns in nur 12 Spielen.", name, f"{OUT}/{name}.mp3")
                print("OK", name)
            except Exception as e:
                print("FEHLT", name, type(e).__name__)
                if os.path.exists(f"{OUT}/{name}.mp3"): os.remove(f"{OUT}/{name}.mp3")
    elif mode == "samples":
        for v in voices:
            name = v["ShortName"].split("-")[-1].replace("Neural", "").replace("Multilingual", "")
            await say(f"Hi, ich bin {name}. Tipps des Tages: Jahmyr Gibbs erzielt einen Touchdown. 19 Touchdowns in nur 12 Spielen.", v["ShortName"], f"{OUT}/{v['ShortName']}.mp3")
    else:
        voice = sys.argv[2]
        scenes = json.load(open("tiktok/scenes.json"))
        timing = {}
        for s in scenes:
            timing[s["id"]] = await say(s["say"], voice, f"{OUT}/{s['id']}.mp3")
        json.dump(timing, open(f"{OUT}/timing.json", "w"))

asyncio.run(main())
