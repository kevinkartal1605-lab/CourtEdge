import json, math, itertools, collections
d = json.load(open("fb.json"))
teams = d.get("teams") or {}
print("Teams", len(teams), "Ligen", len(d.get("leagues", [])))
# Spiele einsammeln (eindeutig), mit Heim/Gast-Id
ev = {}
for tid, ts in teams.items():
    for m in ts["matches"]:
        e = ev.setdefault(m["eventId"], {"date": m["date"], "league": m["league"]})
        e["H" if m["home"] else "A"] = (tid, m)
games = [e for e in ev.values() if "H" in e and "A" in e]
games.sort(key=lambda e: e["date"])
print("Spiele mit beiden Teams", len(games))
hist = {tid: sorted(ts["matches"], key=lambda m: m["date"]) for tid, ts in teams.items()}
lg_games = collections.defaultdict(list)
for e in games: lg_games[e["league"]].append(e)

def pois(l, k): return math.exp(-l) * l**k / math.factorial(k)

def league_avgs(lg, date):
    gs = [e for e in lg_games[lg] if e["date"] < date][-300:]
    if len(gs) < 20: gs = [e for e in games if e["date"] < date][-600:]
    hg = sum(e["H"][1]["goalsFor"] for e in gs) / max(1, len(gs)); ag = sum(e["A"][1]["goalsFor"] for e in gs) / max(1, len(gs))
    ht = [e for e in gs if e["H"][1]["htFor"] is not None and e["A"][1]["htFor"] is not None]
    tot = sum(e["H"][1]["goalsFor"] + e["A"][1]["goalsFor"] for e in ht)
    h1 = sum(e["H"][1]["htFor"] + e["A"][1]["htFor"] for e in ht)
    return hg, ag, (h1 / tot if tot else 0.44)

def lambdas(e, N, K, venue):
    hid, aid = e["H"][0], e["A"][0]
    ph = [m for m in hist[hid] if m["date"] < e["date"]][-N:]
    pa = [m for m in hist[aid] if m["date"] < e["date"]][-N:]
    if len(ph) < 6 or len(pa) < 6: return None
    hg, ag, share = league_avgs(e["league"], e["date"])
    mu = (hg + ag) / 2
    def rate(ms, key):
        # Heim/Auswärts-bereinigt: jedes Spiel auf neutral umrechnen
        s = 0
        for m in ms:
            adj = (hg / mu if m["home"] else ag / mu) if venue else 1
            s += m[key] / (adj if key == "goalsFor" else ((ag / mu) if m["home"] else (hg / mu)) if venue else 1)
        return (s + K * mu) / (len(ms) + K)
    att_h, def_h = rate(ph, "goalsFor"), rate(ph, "goalsAgainst")
    att_a, def_a = rate(pa, "goalsFor"), rate(pa, "goalsAgainst")
    lh = (att_h / mu) * (def_a / mu) * hg
    la = (att_a / mu) * (def_h / mu) * ag
    return lh, la, share

def grid(lh, la, rho):
    out = {}
    for x in range(11):
        for y in range(11):
            p = pois(lh, x) * pois(la, y)
            # Dixon-Coles-Korrektur der kleinen Ergebnisse
            if x == 0 and y == 0: p *= 1 - lh * la * rho
            elif x == 0 and y == 1: p *= 1 + lh * rho
            elif x == 1 and y == 0: p *= 1 + la * rho
            elif x == 1 and y == 1: p *= 1 - rho
            out[(x, y)] = p
    s = sum(out.values()); return {k: v / s for k, v in out.items()}

MK = {
 "T>1.5": lambda x, y: x + y >= 2, "T>2.5": lambda x, y: x + y >= 3, "T<3.5": lambda x, y: x + y <= 3, "T<2.5": lambda x, y: x + y <= 2,
 "BTTS": lambda x, y: x > 0 and y > 0, "H>0.5": lambda x, y: x > 0, "A>0.5": lambda x, y: y > 0,
 "1": lambda x, y: x > y, "X": lambda x, y: x == y, "2": lambda x, y: x < y, "1X": lambda x, y: x >= y, "X2": lambda x, y: x <= y, "12": lambda x, y: x != y,
 "H+1.5": lambda x, y: x - y > -2, "A+1.5": lambda x, y: y - x > -2, "H-1.5": lambda x, y: x - y >= 2, "A-1.5": lambda x, y: y - x >= 2,
 "Hcs": lambda x, y: y == 0, "Acs": lambda x, y: x == 0,
}
def hitrate(e, key, n=10):
    """App-Methode: beide Teams letzte 10 zusammen, aus Sicht des Teams"""
    hid, aid = e["H"][0], e["A"][0]
    ph = [m for m in hist[hid] if m["date"] < e["date"]][-n:]
    pa = [m for m in hist[aid] if m["date"] < e["date"]][-n:]
    f = MK[key]; h = 0; c = 0
    for m in ph: h += f(m["goalsFor"], m["goalsAgainst"]); c += 1
    for m in pa: h += f(m["goalsAgainst"], m["goalsFor"]) if key not in ("T>1.5", "T>2.5", "T<3.5", "T<2.5", "BTTS", "X", "12") else f(m["goalsFor"], m["goalsAgainst"]); c += 1
    return h / c if c else None

def run(N, K, rho, venue, boost, report=False):
    ll = 0; n = 0; cal = collections.defaultdict(lambda: [0, 0, 0]); calr = collections.defaultdict(lambda: [0, 0, 0])
    for e in games[len(games)//4:]:
        L = lambdas(e, N, K, venue)
        if not L: continue
        lh, la, share = L
        g = grid(lh * boost, la * boost, rho)
        x, y = e["H"][1]["goalsFor"], e["A"][1]["goalsFor"]
        for k, f in MK.items():
            p = sum(v for (a, b), v in g.items() if f(a, b)); p = min(max(p, 1e-4), 1 - 1e-4)
            o = f(x, y)
            ll += -math.log(p if o else 1 - p); n += 1
            if report:
                b = min(9, int(p * 10)); cal[b][0] += 1; cal[b][1] += p; cal[b][2] += o
                r = hitrate(e, k)
                if r is not None:
                    b2 = min(9, int(r * 10)); calr[b2][0] += 1; calr[b2][1] += r; calr[b2][2] += o
    if report:
        print("Modell-Kalibrierung (Stufe: Anzahl, vorhergesagt, echt)")
        for b in sorted(cal): c = cal[b]; print(f"  {b*10}-{b*10+9}%: {c[0]:5d}  {c[1]/c[0]*100:5.1f}  {c[2]/c[0]*100:5.1f}")
        print("Trefferquote (App heute) – Kalibrierung")
        for b in sorted(calr): c = calr[b]; print(f"  {b*10}-{b*10+9}%: {c[0]:5d}  {c[1]/c[0]*100:5.1f}  {c[2]/c[0]*100:5.1f}")
    return ll / max(1, n), n


from math import comb
def halves(lh, la, sh):
    g = grid(lh, la, 0)
    out = collections.defaultdict(float)
    for (x, y), p in g.items():
        if p < 1e-7: continue
        for a in range(x + 1):
            for b in range(y + 1):
                q = p * comb(x, a) * sh**a * (1 - sh)**(x - a) * comb(y, b) * sh**b * (1 - sh)**(y - b)
                out[(x, y, a, b)] += q
    return out
HM = {
 "H1T>0.5": lambda x, y, a, b: a + b >= 1, "H1T>1.5": lambda x, y, a, b: a + b >= 2, "H1T<1.5": lambda x, y, a, b: a + b <= 1,
 "S2T>0.5": lambda x, y, a, b: x + y - a - b >= 1, "S2T>1.5": lambda x, y, a, b: x + y - a - b >= 2,
 "HT1": lambda x, y, a, b: a > b, "HTX": lambda x, y, a, b: a == b, "HT2": lambda x, y, a, b: a < b,
 "bothHalves": lambda x, y, a, b: a + b >= 1 and x + y - a - b >= 1, "H1H>0.5": lambda x, y, a, b: a >= 1,
}
cal = collections.defaultdict(lambda: [0, 0, 0]); per = collections.defaultdict(lambda: [0, 0, 0])
for e in games[len(games)//4:]:
    if e["H"][1]["htFor"] is None or e["A"][1]["htFor"] is None: continue
    L = lambdas(e, 38, 12, False)
    if not L: continue
    lh, la, share = L
    hv = halves(lh, la, share)
    x, y, a, b = e["H"][1]["goalsFor"], e["A"][1]["goalsFor"], e["H"][1]["htFor"], e["A"][1]["htFor"]
    for k, f in HM.items():
        p = sum(v for kk, v in hv.items() if f(*kk)); o = f(x, y, a, b)
        bb = min(9, int(p * 10)); cal[bb][0] += 1; cal[bb][1] += p; cal[bb][2] += o
        per[k][0] += 1; per[k][1] += p; per[k][2] += o
print("HALBZEIT-Kalibrierung")
for bb in sorted(cal): c = cal[bb]; print(f"  {bb*10}%: {c[0]:5d} {c[1]/c[0]*100:5.1f} {c[2]/c[0]*100:5.1f}")
for k, c in per.items(): print(" ", k, c[0], round(c[1]/c[0]*100, 1), round(c[2]/c[0]*100, 1))
raise SystemExit
best = None
for N, K, rho, venue, boost in itertools.product([10, 20, 38], [3, 6, 12], [0, -0.08], [False, True], [1.0]):
    s, n = run(N, K, rho, venue, boost)
    print("N", N, "K", K, "rho", rho, "venue", venue, "logloss", round(s, 5), "n", n)
    if best is None or s < best[0]: best = (s, N, K, rho, venue, boost)
print("BEST", best)
s, N, K, rho, venue, boost = best
for bst in (0.95, 1.0, 1.05):
    print("boost", bst, round(run(N, K, rho, venue, bst)[0], 5))
run(N, K, rho, venue, boost, report=True)
# Halbzeit-Anteil prüfen
hts = [(e["H"][1]["htFor"] + e["A"][1]["htFor"], e["H"][1]["goalsFor"] + e["A"][1]["goalsFor"]) for e in games if e["H"][1]["htFor"] is not None and e["A"][1]["htFor"] is not None]
print("HT bekannt", len(hts), "Anteil 1. HZ", round(sum(a for a, b in hts) / max(1, sum(b for a, b in hts)), 3))
