import json, os, re, glob, sys, urllib.request
sys.path.insert(0, "scripts")
C = ".cache/bbeu"
def find_keys(o, pat, path="", out=None, depth=0):
    out = out if out is not None else []
    if depth > 8 or len(out) > 15: return out
    if isinstance(o, dict):
        for k, v in o.items():
            if re.search(pat, str(k), re.I): out.append((path + "." + str(k), json.dumps(v)[:160]))
            find_keys(v, pat, path + "." + str(k), out, depth + 1)
    elif isinstance(o, list):
        for i, v in enumerate(o[:3]): find_keys(v, pat, f"{path}[{i}]", out, depth + 1)
    return out
PAT = r"quarter|period|q[1-4]|quarto|parzial|linescore|partial|viertel|tempo|score"
print("Cache-Dateien:", len(os.listdir(C)) if os.path.isdir(C) else 0)
el = []
for f in el:
    b = json.load(open(f)); print("\nEL", f, "Schlüssel:", list(b.keys())[:20]); print(find_keys(b, PAT)[:6])
import bbeu_snapshot as S
for pref, fn, site in (("bbl_", "bbl", S.BBL_SITE + "/spiele/{}"), ("lba_", "lba", S.LBA_SITE + "/game/{}/x")):
    fs = sorted(glob.glob(f"{C}/{pref}*.json"))
    if not fs: print(fn, "kein Cache"); continue
    gid = os.path.basename(fs[-1])[len(pref):-5]
    try:
        pp, html = S.page_props(site.format(gid))
        if fn == "lba": print("LBA match keys:", sorted((pp.get("game") or {}).get("match", {}).keys())); print("LBA game keys:", sorted((pp.get("game") or {}).keys()))
        print(f"\n{fn} {gid}:", find_keys(pp, PAT)[:10])
    except Exception as e: print(fn, "Fehler", e)
gs = sorted(glob.glob(f"{C}/gbl2_*.json"))
if gs:
    gid = os.path.basename(gs[-1])[5:-5]
    h = S.gbl_get(f"{S.GBL_SITE}/EsakegameView?idgame={gid}&mode=3")
    txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " | ", h))
    k = txt.find("ANALYTIC")
    print("GBL Text vor ANALYTIC:", txt[max(0, k - 1500):k][:1500])
    i = h.lower().find("quarter")
    print("\nGBL", gid, "quarter@", i, re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h[max(0, i - 300): i + 900]))[:700] if i >= 0 else "")
    h2 = S.gbl_get(f"{S.GBL_SITE}/EsakegameView?idgame={gid}&mode=1")
    i = h2.lower().find("quarter")
    print("GBL mode=1 quarter@", i, re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h2[max(0, i - 300): i + 900]))[:700] if i >= 0 else "")
# NBL / NCAA (ESPN)
for lg in ("nbl", "mens-college-basketball"):
    sb = json.load(urllib.request.urlopen(f"https://site.api.espn.com/apis/site/v2/sports/basketball/{lg}/scoreboard?dates=20261230", timeout=30))
    ev = [e for e in sb.get("events", []) if e["competitions"][0]["status"]["type"]["completed"]][:1]
    for e in ev: print("\n", lg, e["shortName"], [c.get("linescores") for c in e["competitions"][0]["competitors"]])
