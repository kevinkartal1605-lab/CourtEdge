"""Backtest Team- und Gesamtpunkte (Formel wie provider.ts createTeamPointsProjection + Kontext)."""
import json, math, statistics as st
from collections import defaultdict
box = json.load(open("nba_box.json")); box.sort(key=lambda g: g["date"])
def num(v):
    try: return float(v)
    except: return None
avg = lambda xs: sum(xs) / len(xs) if xs else None
tg = defaultdict(list)  # team -> list of dict(gi, date, home, pf, pa, opp)
roster = defaultdict(dict)
for gi, g in enumerate(box):
    teams = list(g["ha"].keys())
    if len(teams) != 2: continue
    for t in teams:
        o = teams[1] if teams[0] == t else teams[0]
        tg[t].append(dict(gi=gi, date=g["date"][:10], home=g["ha"][t] == "home", pf=g["sc"][t], pa=g["sc"][o], opp=o))
    for r in g["p"]:
        m = num(r["s"].get("minutes")); p = num(r["s"].get("points"))
        if r.get("dnp") or not m or m <= 0 or p is None: continue
        roster[gi].setdefault(r["t"], {})[r["id"]] = (p, m)
def hist(t, gi): return [x for x in tg[t] if x["gi"] < gi]
def analysis(h):
    last = h[-15:][::-1]
    return last
def base_proj(t, o, gi, home, w_recent=0.1, n=15):
    ht, ho = hist(t, gi)[-n:][::-1], hist(o, gi)[-n:][::-1]
    if len(ht) < 8 or len(ho) < 8: return None
    sc = avg([x["pf"] for x in ht]); al = avg([x["pa"] for x in ho])
    own_split = [x["pf"] for x in ht if x["home"] == home]; opp_split = [x["pa"] for x in ho if x["home"] == (not home)]
    ws = min(max(len(own_split) / 8, 0), 0.65); wo = min(max(len(opp_split) / 8, 0), 0.65)
    own_exp = sc * (1 - ws) + (avg(own_split) or sc) * ws
    opp_exp = al * (1 - wo) + (avg(opp_split) or al) * wo
    r5 = avg([x["pf"] for x in ht[:5]]); o5 = avg([x["pa"] for x in ho[:5]])
    wb = (1 - 2 * w_recent) / 2
    return own_exp * wb + opp_exp * wb + r5 * w_recent + o5 * w_recent
def b2b(t, gi, date):
    h = hist(t, gi)
    if not h: return False
    import datetime
    d0 = datetime.date.fromisoformat(h[-1]["date"]); d1 = datetime.date.fromisoformat(date)
    return (d1 - d0).days == 1
def vacated(t, gi):
    """Punkte frischer Ausfälle (zuletzt Stammspieler, heute nicht dabei)"""
    h = hist(t, gi)[-10:]
    if len(h) < 8: return 0.0
    today = set(roster[gi].get(t, {}).keys())
    seen = defaultdict(list)
    for x in h:
        for pid, (p, m) in roster[x["gi"]].get(t, {}).items(): seen[pid].append((p, m))
    tot = 0.0
    for pid, v in seen.items():
        if pid in today or len(v) < 8: continue
        if avg([m for _, m in v]) < 15: continue
        tot += avg([p for p, _ in v])
    return tot
rows = []
for t, lst in tg.items():
    for x in lst:
        if x["date"] < "2026-11-20": continue
        b = base_proj(t, x["opp"], x["gi"], x["home"])
        if b is None: continue
        rows.append(dict(t=t, gi=x["gi"], home=x["home"], pf=x["pf"], pa=x["pa"], base=b, b2b=b2b(t, x["gi"], x["date"]), ob2b=b2b(x["opp"], x["gi"], x["date"]),
                         vac=vacated(t, x["gi"]), ovac=vacated(x["opp"], x["gi"]), opp=x["opp"]))
print("Team-Spiele:", len(rows))
def rep(name, f):
    e = [r["pf"] - f(r) for r in rows]
    print(f"{name:55s} Bias {avg(e):+.2f}  MAE {avg([abs(v) for v in e]):.2f}  SD {st.pstdev(e):.2f}")
rep("Basis (ohne Kontext)", lambda r: r["base"])
for share in (0.0, 0.1, 0.2, 0.3):
    rep(f"Basis + B2B + Ausfälle {share}", lambda r, s=share: r["base"] + (-1.8 if r["b2b"] else 0) + (1.2 if r["ob2b"] else 0) - min(r["vac"] * s, 0.1 * r["base"]))
# Was bringen B2B / Ausfälle wirklich? Regression der Reste
res = [r["pf"] - r["base"] for r in rows]
def mean_if(cond): v = [r["pf"] - r["base"] for r in rows if cond(r)]; return (avg(v), len(v))
print("Rest bei eigenem B2B:", mean_if(lambda r: r["b2b"]), " ohne:", mean_if(lambda r: not r["b2b"]))
print("Rest bei Gegner-B2B:", mean_if(lambda r: r["ob2b"]))
for lo, hi in ((0, 0.1), (0.1, 10), (10, 20), (20, 35), (35, 200)):
    print(f"Ausfall {lo}-{hi} Pkt:", mean_if(lambda r, lo=lo, hi=hi: lo <= r["vac"] < hi), " Gegner-Ausfall:", mean_if(lambda r, lo=lo, hi=hi: lo <= r["ovac"] < hi))
# Gewichte: Recent-Anteil und Fenster
for n in (10, 15, 25, 40):
    for w in (0.0, 0.1, 0.2):
        e = []
        for r in rows:
            b = base_proj(r["t"], r["opp"], r["gi"], r["home"], w, n)
            if b is not None: e.append(r["pf"] - b)
        print(f"Fenster {n} Spiele, Form-Anteil {w}: Bias {avg(e):+.2f} MAE {avg([abs(v) for v in e]):.2f}")
# Gesamtpunkte: Streuung
gs = defaultdict(list)
for r in rows: gs[r["gi"]].append(r)
tot_e = [sum(x["pf"] for x in v) - sum(x["base"] for x in v) for v in gs.values() if len(v) == 2]
print("Gesamtpunkte: Bias", round(avg(tot_e), 2), "SD", round(st.pstdev(tot_e), 2), "n", len(tot_e))
print("Teampunkte SD", round(st.pstdev(res), 2))
# Viertel-Anteile gibt es hier nicht (nur Endstände)
