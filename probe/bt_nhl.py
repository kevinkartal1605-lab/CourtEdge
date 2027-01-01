import json, math
from collections import defaultdict
d = json.load(open("out.json")); tg = d["teamGames"]
avg = lambda v: sum(v) / len(v) if v else None
games = {}
for tid, lst in tg.items():
    for g in lst:
        e = games.setdefault(g["eventId"], {"date": g["date"]})
        e["home" if g["home"] else "away"] = (tid, g)
evs = sorted([e for e in games.values() if "home" in e and "away" in e], key=lambda e: e["date"])
def prior(tid, date): return [g for g in tg[tid] if g["date"] < date]  # neueste zuerst
def pois(l, k): return math.exp(-l) * l ** k / math.factorial(k)
league = avg([g["goalsFor"] for lst in tg.values() for g in lst])
regl = avg([g["regFor"] for lst in tg.values() for g in lst if g["regFor"] is not None])
p1l = avg([g["p1For"] for lst in tg.values() for g in lst if g["p1For"] is not None])
print("Liga Tore", round(league, 2), "regulär", round(regl, 2), "1. Drittel", round(p1l, 2), "Spiele", len(evs))
def markets(H, A):
    """Markt -> (Wert aus Heimsicht, Ergebnis)"""
    hr, ar = H["regFor"], H["regAgainst"]
    return {
        "Sieg Heim": H["goalsFor"] > H["goalsAgainst"],
        "3-Weg Heim (60 Min)": None if hr is None else hr > ar,
        "Unentschieden 60 Min": None if hr is None else hr == ar,
        "Über 5,5": H["goalsFor"] + H["goalsAgainst"] >= 6,
        "Über 6,5": H["goalsFor"] + H["goalsAgainst"] >= 7,
        "Unter 6,5": H["goalsFor"] + H["goalsAgainst"] <= 6,
        "Heim Über 2,5": H["goalsFor"] >= 3,
        "Gast Über 1,5": H["goalsAgainst"] >= 2,
        "Beide treffen": H["goalsFor"] >= 1 and H["goalsAgainst"] >= 1,
        "1. Drittel Über 0,5": None if H["p1For"] is None else H["p1For"] + H["p1Against"] >= 1,
        "1. Drittel Über 1,5": None if H["p1For"] is None else H["p1For"] + H["p1Against"] >= 2,
        "Heim −1,5": H["goalsFor"] - H["goalsAgainst"] >= 2,
        "Gast +1,5": H["goalsFor"] - H["goalsAgainst"] < 2,
    }
def model(hid, aid, date, N=20, k=20, hf=1.0, dinf=1.0, sc=1.0):
    ph, pa = prior(hid, date)[:N], prior(aid, date)[:N]
    if len(ph) < 8 or len(pa) < 8: return None
    def shr(v, n): return (sum(v) + k * league) / (n + k)
    attH, defH = shr([g["regFor"] if g["regFor"] is not None else g["goalsFor"] for g in ph], len(ph)), shr([g["regAgainst"] if g["regAgainst"] is not None else g["goalsAgainst"] for g in ph], len(ph))
    attA, defA = shr([g["regFor"] if g["regFor"] is not None else g["goalsFor"] for g in pa], len(pa)), shr([g["regAgainst"] if g["regAgainst"] is not None else g["goalsAgainst"] for g in pa], len(pa))
    lh = attH * defA / league * hf * sc; la = attA * defH / league / hf * sc
    # reguläre Zeit ~ lh, la; Verlängerung: Sieger +1 nach Stärke
    share = lh / (lh + la)
    P = defaultdict(float)
    out = {k2: 0.0 for k2 in markets({"goalsFor": 0, "goalsAgainst": 0, "regFor": 0, "regAgainst": 0, "p1For": 0, "p1Against": 0}, None)}
    f1 = p1l / regl
    # Unentschieden nach 60 Min. kommen öfter vor als bei unabhängigen Toren: Diagonale anheben
    tie = sum(pois(lh, x) * pois(la, x) for x in range(12))
    norm = 1 + (dinf - 1) * tie
    for x in range(12):
        for y in range(12):
            p = pois(lh, x) * pois(la, y) * (dinf if x == y else 1.0) / norm
            for otw, q in ([(None, 1.0)] if x != y else [("h", share), ("a", 1 - share)]):
                gf, ga = x + (1 if otw == "h" else 0), y + (1 if otw == "a" else 0)
                pp = p * q
                H = {"goalsFor": gf, "goalsAgainst": ga, "regFor": x, "regAgainst": y, "p1For": None, "p1Against": None}
                for key, v in markets(H, None).items():
                    if v: out[key] += pp
    # 1. Drittel eigenes Poisson
    l1 = (lh + la) * f1
    out["1. Drittel Über 0,5"] = 1 - pois(l1, 0); out["1. Drittel Über 1,5"] = 1 - pois(l1, 0) - pois(l1, 1)
    return out
def hitrate(hid, aid, date, key):
    ph, pa = prior(hid, date)[:10], prior(aid, date)[:10]
    if len(ph) < 8 or len(pa) < 8: return None
    # wie in der App: Team-Märkte aus eigener Sicht, Spiel-Märkte beide Teams
    own = [markets(g, None)[key] for g in ph]
    if key in ("Sieg Heim", "3-Weg Heim (60 Min)", "Heim Über 2,5", "Heim −1,5"): v = own
    elif key in ("Gast Über 1,5", "Gast +1,5"):
        v = [markets(g, None)[{"Gast Über 1,5": "Heim Über 2,5", "Gast +1,5": "Gast +1,5"}[key]] if key == "Gast +1,5" else g["goalsFor"] >= 2 for g in pa]
        if key == "Gast +1,5": v = [g["goalsAgainst"] - g["goalsFor"] < 2 for g in pa]
    else: v = own + [markets(g, None)[key] for g in pa]
    v = [x for x in v if x is not None]
    return sum(v) / len(v) if v else None
res = defaultdict(lambda: defaultdict(list))
for e in evs:
    if e["date"] < "2026-11-15": continue
    (hid, H), (aid, _) = e["home"], e["away"]
    m = model(hid, aid, e["date"])
    if not m: continue
    truth = markets(H, None)
    for key, y in truth.items():
        if y is None: continue
        hr = hitrate(hid, aid, e["date"], key)
        if hr is None: continue
        res["Trefferquote"][key].append((hr, int(y)))
        res["Modell"][key].append((m[key], int(y)))
        res["Mix 80/20"][key].append((0.8 * m[key] + 0.2 * hr, int(y)))
for name, r in res.items():
    allp = [x for v in r.values() for x in v]
    br = avg([(p - y) ** 2 for p, y in allp])
    hi = [(p, y) for p, y in allp if p >= 0.7]
    vhi = [(p, y) for p, y in allp if p >= 0.85]
    print(f"\n== {name}: Brier {br:.4f} | ab 70 %: {len(hi)} Tipps, erwartet {avg([p for p,_ in hi])*100:.1f} echt {avg([y for _,y in hi])*100:.1f} | ab 85 %: {len(vhi)}, erwartet {avg([p for p,_ in vhi])*100 if vhi else 0:.1f} echt {avg([y for _,y in vhi])*100 if vhi else 0:.1f}")
    for key, v in r.items():
        print(f"   {key:22s} Brier {avg([(p - y) ** 2 for p, y in v]):.4f}  Ø Chance {avg([p for p,_ in v])*100:5.1f}  echt {avg([y for _,y in v])*100:5.1f}  (n {len(v)})")

for dinf in (1.0, 1.2, 1.35, 1.5):
    for sc in (1.0, 1.03, 1.06):
        bs = []; cal = defaultdict(list)
        for e in evs:
            if e["date"] < "2026-11-15": continue
            (hid, H), (aid, _) = e["home"], e["away"]
            m = model(hid, aid, e["date"], 20, 20, 1.0, dinf, sc)
            if not m: continue
            for key, y in markets(H, None).items():
                if y is None: continue
                bs.append((m[key] - y) ** 2); cal[key].append((m[key], y))
        extra = " ".join(f"{k2[:10]} {avg([p for p,_ in v])*100:.0f}/{avg([y for _,y in v])*100:.0f}" for k2, v in cal.items() if k2 in ("Unentschieden 60 Min", "3-Weg Heim (60 Min)", "Über 5,5", "Über 6,5", "Sieg Heim"))
        print(f"Unentschieden x{dinf} Tore x{sc}: Brier {avg(bs):.4f} | {extra}")
