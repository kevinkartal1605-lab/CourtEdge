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
        rows.append(dict(g=g, prev=prev, fac=fac, sg=season_goals / season_gp, sp=season_pts / season_gp, sh=avg(shots_l[:20])))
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
print("\n-- Torschütze (mind. 1 Tor)")
goal = lambda g: g["goals"] >= 1
test("APP: 60% letzte 10 + 40% Saison, Gegner-Faktor", lambda r: (0.6 * r10(r, "goals") + 0.4 * r["sg"]) * min(1.25, max(0.8, r["fac"])), goal)
for w in (0.0, 0.2, 0.4):
    for fs in (0.0, 0.5, 1.0):
        test(f"  {w:.0%} letzte 10 + Saison, Gegner-Faktor x{fs}", lambda r, w=w, fs=fs: (w * r10(r, "goals") + (1 - w) * r["sg"]) * (1 + (r["fac"] - 1) * fs), goal)
print("\n-- Scorerpunkt (mind. 1 Punkt)")
pt = lambda g: g["points"] >= 1
for w in (0.0, 0.2, 0.6):
    test(f"  {w:.0%} letzte 10 + Saison, Gegner x0.5", lambda r, w=w: (w * r10(r, "points") + (1 - w) * r["sp"]) * (1 + (r["fac"] - 1) * 0.5), pt)
print("\n-- 2+ Punkte")
for w in (0.0, 0.2):
    test(f"  {w:.0%} letzte 10 + Saison", lambda r, w=w: (w * r10(r, "points") + (1 - w) * r["sp"]), lambda g: g["points"] >= 2, 2)
print("\n-- Schüsse (Poisson, Linien 1,5/2,5/3,5)")
for k in (2, 3, 4):
    test(f"  Schüsse {k}+ (Schnitt letzte 20)", lambda r: r["sh"], lambda g, k=k: (g["shots"] or 0) >= k, k)
