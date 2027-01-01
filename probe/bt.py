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

report("AKTUELL (Formel wie App)", lambda r: r["proj"])
report("Nur Saisonschnitt", lambda r: r["season"])
report("Mit/ohne-Mitspieler", lambda r: r["proj"] + r["eff"])
report("Mit/ohne, halbe Wirkung", lambda r: r["proj"] + 0.5 * r["eff"])
for mult in (1.1, 1.2):
    report(f"Mit/ohne + Streuung x{mult}", lambda r: r["proj"] + r["eff"], lambda r, m=mult: r["sd"] * m)

def hit_blend(r, k, mu, sd):
    h = r["last15"]; hit = sum(1 for v in h if v >= k) / len(h)
    return 0.5 * hit + 0.5 * p_over(k, mu, sd)
report("AKTUELL Analyse (50 % Trefferquote L15 + 50 % Modell)", lambda r: r["proj"], f_prob=hit_blend)

# Schiefe Verteilung: Gamma statt Normal
def gamma_over(k, mu, sd):
    mu = max(mu, 0.5); shape = (mu / sd) ** 2; scale = sd ** 2 / mu
    x = k - 0.5
    # regularisierte untere unvollständige Gamma-Funktion (Reihe)
    a, z = shape, x / scale
    if z <= 0: return 1.0
    term = 1 / a; s = term; n = 1
    while n < 500:
        term *= z / (a + n); s += term; n += 1
        if term < 1e-10 * s: break
    lower = s * math.exp(-z + a * math.log(z) - math.lgamma(a))
    return 1 - min(1, lower)
report("Mit/ohne + Gamma-Verteilung", lambda r: r["proj"] + r["eff"], f_prob=lambda r, k, mu, sd: gamma_over(k, mu, sd))
report("Mit/ohne + Gamma + Streuung x1.1", lambda r: r["proj"] + r["eff"], lambda r: r["sd"] * 1.1, f_prob=lambda r, k, mu, sd: gamma_over(k, mu, sd))

# Nur Spiele, in denen ein wichtiger Mitspieler fehlte
sub = [r for r in rows if r["nsrc"] > 0]
print(f"\nSpiele mit fehlendem Stammspieler: {len(sub)}")
print(f"   MAE aktuell {avg([abs(r['pts']-r['proj']) for r in sub]):.2f}  Bias {avg([r['pts']-r['proj'] for r in sub]):+.2f}")
print(f"   MAE mit/ohne {avg([abs(r['pts']-r['proj']-r['eff']) for r in sub]):.2f}  Bias {avg([r['pts']-r['proj']-r['eff'] for r in sub]):+.2f}")

# Rollenwechsel: startet heute, sonst Bank (und umgekehrt)
up = [r for r in rows if r["st"] and r["sb"] < 0.3]; down = [r for r in rows if not r["st"] and r["sb"] > 0.7]
print(f"\nNeu in der Startformation: {len(up)}  Bias {avg([r['pts']-r['proj'] for r in up]) or 0:+.2f}  Min-Diff {avg([r['min']-r['mpg'] for r in up]) or 0:+.1f}")
print(f"Plötzlich Bank: {len(down)}  Bias {avg([r['pts']-r['proj'] for r in down]) or 0:+.2f}  Min-Diff {avg([r['min']-r['mpg'] for r in down]) or 0:+.1f}")

# Gewichte durchprobieren (Saison vs. Form, Minuten)
print("\nGewichte (MAE, Bias):")
best = None
for rb in (0.15, 0.25, 0.35, 0.5):
    for rs in (0.15, 0.35):
        for mw in (0.3, 0.6):
            for form in ((0.5, 0.3, 0.2), (0.34, 0.33, 0.33)):
                e = []
                for r in rows:
                    pr = project(r["hist"], rb, rs, mw, form)[0] + r["eff"]
                    e.append(abs(r["pts"] - pr))
                v = avg(e)
                if best is None or v < best[0]: best = (v, rb, rs, mw, form)
                print(f"   Form-Basis {rb} +{rs}, Minuten {mw}, Form {form}: {v:.3f}")
print("BESTE:", best)
