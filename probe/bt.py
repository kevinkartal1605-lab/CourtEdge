"""Backtest der NBA-Punkteprognose (nur Rechenlogik, Daten aus nba_box.json)."""
import json, math, statistics as stt
from collections import defaultdict

box = json.load(open("nba_box.json"))
box.sort(key=lambda g: g["date"])

def num(v):
    try: return float(v)
    except: return None

# Spieler-Spiele und Team-Spiele chronologisch
games_by_player = defaultdict(list)   # pid -> [(gi, team, pts, min, starter)]
team_games = defaultdict(list)        # team -> [gi]
roster = defaultdict(dict)            # gi -> team -> {pid: (pts,min,starter)}
names = {}
for gi, g in enumerate(box):
    g["gi"] = gi
    for t in g["ha"]:
        team_games[t].append(gi)
    for r in g["p"]:
        m = num(r["s"].get("minutes")); p = num(r["s"].get("points"))
        names[r["id"]] = r["n"]
        if r.get("dnp") or not m or m <= 0 or p is None: continue
        games_by_player[r["id"]].append((gi, r["t"], p, m, bool(r.get("st"))))
        roster[gi].setdefault(r["t"], {})[r["id"]] = (p, m, bool(r.get("st")))

def avg(xs): return sum(xs) / len(xs) if xs else None
def clamp(x, a, b): return max(a, min(b, x))
def ncdf(z): return 0.5 * (1 + math.erf(z / math.sqrt(2)))

START = "2026-11-20"

def project(hist, recent_w_base=0.35, recent_w_span=0.35, min_w=0.6, form=(0.5, 0.3, 0.2)):
    pts = [h[2] for h in hist]; mins = [h[3] for h in hist]
    last = hist[-15:][::-1]
    l5 = avg([h[2] for h in last[:5]]); l10 = avg([h[2] for h in last[:10]]); l15 = avg([h[2] for h in last])
    season = avg(pts); mpg = avg(mins)
    rm = [h[3] for h in last[:5]]
    exp_min = mpg * (1 - min_w) + avg(rm) * min_w if len(rm) >= 3 else mpg
    sf = clamp(len(last) / 15, 0, 1)
    rf = l5 * form[0] + l10 * form[1] + l15 * form[2]
    rw = recent_w_base + sf * recent_w_span
    mf = clamp(exp_min / mpg, 0.85, 1.15) if mpg > 0 else 1
    proj = (season * (1 - rw) + rf * rw) * mf
    var = stt.variance(pts) if len(pts) > 1 else 0
    prior = 2 + 0.2 * max(season, proj)
    spread = math.sqrt((len(pts) * var + 8 * prior ** 2) / (len(pts) + 8))
    return proj, max(2.5, spread), season, mpg, exp_min

def p_over(k, mean, sd):  # P(X >= k), k ganzzahlig
    return 1 - ncdf((k - 0.5 - mean) / sd)

# Mit/ohne-Mitspieler: Differenz je Mitspieler aus früheren Spielen
def teammate_effect(pid, team, gi, hist):
    """Punkte-Änderung, weil heute wichtige Mitspieler fehlen (gelernt aus früheren Spielen)."""
    tg = [x for x in team_games[team] if x < gi]
    if len(tg) < 8: return 0.0, []
    # wichtige Mitspieler: >= 24 Min. Schnitt in diesem Team bis jetzt
    mates = defaultdict(list)
    for x in tg:
        for q, v in roster[x].get(team, {}).items():
            if q != pid: mates[q].append(v[1])
    played_today = set(roster[gi].get(team, {}).keys())
    own = {h[0]: h[2] for h in hist}
    total, src = 0.0, []
    for q, ms in mates.items():
        if len(ms) < 5 or avg(ms) < 24: continue
        if q in played_today: continue
        # fehlt er schon lange (in den letzten 10 nicht dabei), steckt es schon in der Form
        last10 = tg[-10:]
        present_recent = sum(1 for x in last10 if q in roster[x].get(team, {})) / len(last10)
        if present_recent == 0 and len(ms) < 0.3 * len(tg): continue
        with_q = [own[x] for x in tg if x in own and q in roster[x].get(team, {})]
        without_q = [own[x] for x in tg if x in own and q not in roster[x].get(team, {})]
        if len(with_q) < 3 or len(without_q) < 2: continue
        d = avg(without_q) - avg(with_q)
        shrink = len(without_q) / (len(without_q) + 4)
        total += d * shrink * present_recent
        src.append((names.get(q, q), round(d, 1), len(without_q)))
    return clamp(total, -6, 8), src

rows = []
for pid, hist_all in games_by_player.items():
    for i, (gi, team, pts, m, st) in enumerate(hist_all):
        g = box[gi]
        if g["date"][:10] < START: continue
        hist = [h for h in hist_all[:i] if h[1] == team] or hist_all[:i]
        if len(hist) < 8: continue
        proj, sd, season, mpg, exp_min = project(hist)
        if mpg < 15: continue
        eff, src = teammate_effect(pid, team, gi, hist)
        starts_before = sum(1 for h in hist[-10:] if h[4]) / min(10, len(hist))
        last15 = [h[2] for h in hist[-15:]]
        rows.append(dict(pid=pid, gi=gi, pts=pts, min=m, st=st, proj=proj, sd=sd, season=season, mpg=mpg,
                         eff=eff, nsrc=len(src), sb=starts_before, last15=last15, hist=hist))

print("Spieler-Spiele im Test:", len(rows))

def report(name, f_mean, f_sd=lambda r: r["sd"], f_prob=None):
    err = [abs(r["pts"] - f_mean(r)) for r in rows]
    bias = avg([r["pts"] - f_mean(r) for r in rows])
    brier = []; buckets = defaultdict(lambda: [0, 0, 0.0])
    for r in rows:
        mu = f_mean(r); sd = f_sd(r)
        for off in (-4, -1, 2):  # Linien unter, nahe und über der Prognose
            k = max(1, math.floor(r["season"]) + off)
            pr = f_prob(r, k, mu, sd) if f_prob else p_over(k, mu, sd)
            y = 1 if r["pts"] >= k else 0
            brier.append((pr - y) ** 2)
            b = min(9, int(pr * 10)); buckets[b][0] += 1; buckets[b][1] += y; buckets[b][2] += pr
    print(f"\n== {name}: MAE {avg(err):.2f}  Bias {bias:+.2f}  Brier {avg(brier):.4f}")
    print("   Chance-Stufe: erwartet -> echt (n)")
    for b in sorted(buckets):
        n, y, s = buckets[b]
        if n >= 60: print(f"   {b*10:>2}-{b*10+10}%: {s/n*100:5.1f} -> {y/n*100:5.1f}  ({n})")


BEST = dict(recent_w_base=0.15, recent_w_span=0.15, min_w=0.3, form=(0.34, 0.33, 0.33))
for r in rows:
    r["p2"] = project(r["hist"], **BEST)[0]

def probs(f_prob, subset=None):
    out = []
    for r in (subset or rows):
        for off in (-4, -1, 2):
            k = max(1, math.floor(r["season"]) + off)
            out.append((f_prob(r, k), 1 if r["pts"] >= k else 0, r))
    return out

def show(name, ps):
    br = avg([(p - y) ** 2 for p, y, _ in ps]); buckets = defaultdict(lambda: [0, 0, 0.0])
    for p, y, _ in ps:
        b = min(9, int(p * 10)); buckets[b][0] += 1; buckets[b][1] += y; buckets[b][2] += p
    line = "  ".join(f"{b*10}%:{buckets[b][2]/buckets[b][0]*100:.0f}->{buckets[b][1]/buckets[b][0]*100:.0f}" for b in sorted(buckets) if buckets[b][0] >= 60)
    hi = [(p, y) for p, y, _ in ps if p >= 0.75]
    print(f"\n== {name}: Brier {br:.4f} | Tipps ab 75 %: {len(hi)}, erwartet {avg([p for p,_ in hi])*100:.1f} echt {avg([y for _,y in hi])*100:.1f}\n   {line}")



# App-Umverteilung (context.ts redistributeAbsences) nachgebaut
POSG = lambda pos: set(c for c in (pos or "").upper() if c in "GFC")
pos_of = {}
for g in box:
    for r in g["p"]: pos_of[r["id"]] = r.get("pos")
def redistribute(members, share):
    gains = defaultdict(lambda: {"points": 0.0, "minutes": 0.0})
    for out in [m for m in members if m["miss"] > 0]:
        vp, vm = out["points"], out["minutes"]
        rec = [m for m in members if m["id"] != out["id"] and m["miss"] < .5 and m["minutes"] >= 8]
        og = POSG(out["pos"]); pw = lambda m: 1.6 if og & POSG(m["pos"]) else 1
        mw = [max(0, 36 - m["minutes"] - gains[m["id"]]["minutes"]) * pw(m) for m in rec]; tot = sum(mw)
        mg = [vm * w / tot if tot else 0 for w in mw]
        fm = [m["points"] / m["minutes"] * mg[i] if m["minutes"] else 0 for i, m in enumerate(rec)]
        target = vp * share; via = sum(fm); left = max(0, target - via); sc = target / via if via > target and via else 1
        rw = [max(0, m["points"]) * pw(m) for m in rec]; rt = sum(rw)
        for i, m in enumerate(rec):
            gains[m["id"]]["points"] += fm[i] * sc + (left * rw[i] / rt if rt else 0)
            gains[m["id"]]["minutes"] += mg[i]
    for m in members:
        e = gains.get(m["id"])
        if not e: continue
        e["minutes"] = min(e["minutes"], 12, max(0, 38 - m["minutes"]))
        cap = max(0.5, m["points"] * 0.3, (m["points"] / m["minutes"] if m["minutes"] else 0) * e["minutes"] * 1.2)
        e["points"] = min(e["points"], cap)
    return gains
res = defaultdict(list)
byg = defaultdict(list)
for r in rows: byg[(r["gi"], r["hist"][-1][1])].append(r)
cnt = 0
for (gi, team), rs in byg.items():
    tg = [x for x in team_games[team] if x < gi][-10:]
    if len(tg) < 8: continue
    today = set(roster[gi].get(team, {}).keys())
    allp = set()
    for x in tg: allp |= set(roster[x].get(team, {}).keys())
    members = []
    for q in allp | today:
        h = [x for x in games_by_player[q] if x[0] < gi and x[1] == team]
        if len(h) < 5: continue
        pres = sum(1 for x in tg if q in roster[x].get(team, {}))
        if q not in today and pres < 8: continue   # länger weg: steckt schon in den Schnitten
        members.append({"id": q, "pos": pos_of.get(q), "points": avg([x[2] for x in h[-15:]]), "minutes": avg([x[3] for x in h]), "miss": 0 if q in today else 1})
    if not any(m["miss"] for m in members): continue
    for share in (0.15, 0.25, 0.4, 0.8):
        g = redistribute(members, share)
        for r in rs:
            res[share].append(r["pts"] - r["p2"] - g[r["pid"]]["points"] if r["pid"] in g else r["pts"] - r["p2"])
    cnt += len(rs)
print(f"\nApp-Umverteilung bei frischen Ausfällen ({cnt} Spieler-Spiele):")
for share, v in res.items(): print(f"   Anteil {share}: Bias {avg(v):+.2f}  MAE {avg([abs(x) for x in v]):.2f}")
