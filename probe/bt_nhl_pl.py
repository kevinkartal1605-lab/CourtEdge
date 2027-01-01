import json, math
from collections import defaultdict
d = json.load(open("out.json")); tg = d["teamGames"]; pl = d["players"]
avg = lambda v: sum(v) / len(v) if v else None
abbr2id = {p["teamAbbreviation"]: p["teamId"] for p in pl}
league_ga = avg([g["goalsAgainst"] for l in tg.values() for g in l])
def ga_before(tid, date, n=20):
    l = [g["goalsAgainst"] for g in tg.get(tid, []) if g["date"] < date][:n]
    return (sum(l) + 10 * league_ga) / (len(l) + 10) if l else league_ga
def pois_atleast(l, k): return 1 - sum(math.exp(-l) * l ** i / math.factorial(i) for i in range(k))
rows = []
for p in pl:
    gs = sorted(p["games"], key=lambda g: g["date"])  # alt -> neu
    if p["gamesPlayed"] < 10: continue
    # Saisonschnitt ohne die letzten 20 ist unbekannt – nehmen: Saison gesamt minus Spiele ab i (Annäherung)
    for i in range(10, len(gs)):
        prev = gs[:i][::-1]; g = gs[i]
        oid = abbr2id.get(g["opponentAbbreviation"])
        fac = ga_before(oid, g["date"]) / league_ga if oid else 1
        later = gs[i:]
        season_goals = p["goals"] - sum(x["goals"] for x in later); season_gp = p["gamesPlayed"] - len(later)
        season_pts = p["points"] - sum(x["points"] for x in later)
        shots_l = [x["shots"] for x in prev if x["shots"] is not None]
        if season_gp < 8: continue
        rows.append(dict(g=g, prev=prev, fac=fac, sg=season_goals / season_gp, sp=season_pts / season_gp, sh=avg(shots_l[:20]), n=season_gp))
print("Spieler-Spiele:", len(rows))
def test(name, lam_fn, outcome, k=1, thr=(0.3,)):
    bs, buckets = [], defaultdict(lambda: [0, 0, 0.0])
    for r in rows:
        lam = lam_fn(r)
        if lam is None: continue
        pr = pois_atleast(lam, k); y = 1 if outcome(r["g"]) else 0
        bs.append((pr - y) ** 2); b = min(9, int(pr * 10)); buckets[b][0] += 1; buckets[b][1] += y; buckets[b][2] += pr
    line = " ".join(f"{b*10}%:{v[2]/v[0]*100:.0f}->{v[1]/v[0]*100:.0f}({v[0]})" for b, v in sorted(buckets.items()) if v[0] >= 40)
    print(f"{name:48s} Brier {avg(bs):.4f} | {line}")
r10 = lambda r, key: avg([x[key] for x in r["prev"][:10]])

# Schrumpfung zum Ligaschnitt der Rotationsspieler
mg = avg([p["goals"] / p["gamesPlayed"] for p in pl if p["gamesPlayed"] >= 10])
mp = avg([p["points"] / p["gamesPlayed"] for p in pl if p["gamesPlayed"] >= 10])
ms = avg([x["shots"] for p in pl for x in p["games"] if x["shots"] is not None])
for r in rows:
    r["gp"] = max(1, round(r["sg"] and (r["sg"] and 1) or 1))
print("Ligaschnitt Tore/Sp", round(mg, 3), "Punkte/Sp", round(mp, 3), "Schüsse/Sp", round(ms, 2))
def gp_of(r):
    # Spiele vor diesem Spiel
    return max(1, len(r["prev"]) + 0)
print("\n-- Torschütze mit Schrumpfung")
goal = lambda g: g["goals"] >= 1
for k in (0, 10, 20, 40):
    for fs in (0.5, 1.0):
        test(f"  Saison, {k} Spiele Ligaschnitt, Gegner x{fs}", lambda r, k=k, fs=fs: ((r["sg"] * r["n"] + k * mg) / (r["n"] + k)) * (1 + (r["fac"] - 1) * fs), goal)
print("\n-- 2+ Punkte mit Schrumpfung")
for k in (0, 10, 20):
    test(f"  Saison, {k} Ligaschnitt", lambda r, k=k: ((r["sp"] * r["n"] + k * mp) / (r["n"] + k)), lambda g: g["points"] >= 2, 2)
print("\n-- 1+ Punkt mit Schrumpfung")
for k in (0, 10, 20):
    test(f"  Saison, {k} Ligaschnitt, Gegner x0.5", lambda r, k=k: ((r["sp"] * r["n"] + k * mp) / (r["n"] + k)) * (1 + (r["fac"] - 1) * 0.5), lambda g: g["points"] >= 1)
print("\n-- Schüsse 3+ mit Schrumpfung")
for k in (0, 5, 10):
    test(f"  letzte 20, {k} Ligaschnitt", lambda r, k=k: (r["sh"] * min(20, r["n"]) + k * ms) / (min(20, r["n"]) + k) if r["sh"] else None, lambda g: (g["shots"] or 0) >= 3, 3)
