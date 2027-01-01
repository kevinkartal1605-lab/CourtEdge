"""Backtest BB Int. (alle Ligen aus bt_dump.json): Spieler-Punkte und Teampunkte."""
import json, math, statistics as st
from collections import defaultdict
D = json.load(open("bt_dump.json"))
avg = lambda v: sum(v) / len(v) if v else None
ncdf = lambda z: 0.5 * (1 + math.erf(z / math.sqrt(2)))
def p_over(k, mu, sd): return 1 - ncdf((k - 0.5 - mu) / sd)
def mix(k, mu, sd, q=0.1, a=0.5, sm=1.1):
    s = sd * sm
    return (1 - q) * p_over(k, mu, s) + q * p_over(k, mu * a, max(2.5, s * 0.7))
rows = []
for comp in D:
    for pid, p in comp["players"].items():
        log = sorted(p["log"], key=lambda r: r[0])
        for i in range(8, len(log)):
            prev = log[:i][::-1]; r = log[i]
            if r[3] is None or r[3] < 5: continue
            pts = [x[4] for x in prev]
            l5, l10, l15 = avg(pts[:5]), avg(pts[:10]), avg(pts[:15])
            season = avg(pts)
            mins = [x[3] for x in prev if x[3]]
            if avg(mins) < 12: continue
            rows.append(dict(comp=comp["name"], y=r[4], old=0.5 * l5 + 0.3 * l10 + 0.2 * l15,
                             new=0.7 * season + 0.3 * (l5 + l10 + l15) / 3, season=season,
                             sd15=max(3.0, st.pstdev(pts[:15])), sdall=max(3.0, st.pstdev(pts)), hist=pts[:15]))
print("Spieler-Spiele:", len(rows), "Ligen:", sorted({r["comp"] for r in rows}))
def rep(name, f_prob, f_mu=None):
    out = []
    for r in rows:
        for off in (-3, -1, 2):
            k = max(1, math.floor(r["season"]) + off)
            out.append((f_prob(r, k), 1 if r["y"] >= k else 0))
    br = avg([(p - y) ** 2 for p, y in out])
    hi = [(p, y) for p, y in out if p >= 0.75]
    mae = avg([abs(r["y"] - f_mu(r)) for r in rows]) if f_mu else None
    print(f"{name:52s} Brier {br:.4f} | ab 75 %: {len(hi)} erwartet {avg([p for p,_ in hi])*100:.1f} echt {avg([y for _,y in hi])*100:.1f}" + (f" | MAE {mae:.2f}" if mae else ""))
hitr = lambda r, k: sum(1 for v in r["hist"] if v >= k) / len(r["hist"])
rep("AKTUELL: 50/30/20-Form, SD L15, 50 % Trefferquote", lambda r, k: 0.5 * hitr(r, k) + 0.5 * p_over(k, r["old"], r["sd15"]), lambda r: r["old"])
rep("nur Modell alt", lambda r, k: p_over(k, r["old"], r["sd15"]))
rep("neue Gewichte (70 % Saison), SD Saison", lambda r, k: p_over(k, r["new"], r["sdall"]), lambda r: r["new"])
rep("neue Gewichte + Mischung (wie NBA)", lambda r, k: mix(k, r["new"], r["sdall"]))
rep("neue Gewichte + Mischung + 20 % Trefferquote", lambda r, k: 0.2 * hitr(r, k) + 0.8 * mix(k, r["new"], r["sdall"]))
for q in (0.05, 0.15):
    for sm in (1.0, 1.2):
        rep(f"  Mischung q={q} sd x{sm}", lambda r, k, q=q, sm=sm: mix(k, r["new"], r["sdall"], q, 0.5, sm))
for ws in (0.5, 0.85):
    rep(f"  Gewichte {ws:.0%} Saison", lambda r, k, ws=ws: mix(k, ws * r["season"] + (1 - ws) * (avg(r["hist"][:5]) + avg(r["hist"][:10]) + avg(r["hist"])) / 3, r["sdall"]), lambda r, ws=ws: ws * r["season"] + (1 - ws) * (avg(r["hist"][:5]) + avg(r["hist"][:10]) + avg(r["hist"])) / 3)
# Teampunkte: (eigene erzielt L10 + Gegner zugelassen L10)/2 ± 1,5
tr = []
for comp in D:
    tl = {k: sorted(v, key=lambda r: r[0]) for k, v in comp["team_log"].items()}
    for code, lst in tl.items():
        for i, g in enumerate(lst):
            if g[2] is None: continue
            mine = [x for x in lst[:i] if x[2] is not None][::-1]
            theirs = [x for x in tl.get(g[1], []) if x[0] < g[0] and x[3] is not None][::-1]
            if len(mine) < 6 or len(theirs) < 6: continue
            home = g[4] == "H"
            def pr(n, hb):
                return (avg([x[2] for x in mine[:n]]) + avg([x[3] for x in theirs[:n]])) / 2 + (hb if home else -hb)
            tr.append(dict(y=g[2], a=pr(10, 1.5), b=pr(20, 1.5), c=pr(20, 1.0), d=pr(99, 1.5), e=pr(20, 2.5)))
print("\nTeam-Spiele:", len(tr))
for k, lab in (("a", "AKTUELL L10 ±1,5"), ("b", "L20 ±1,5"), ("c", "L20 ±1,0"), ("d", "Saison ±1,5"), ("e", "L20 ±2,5")):
    e = [x["y"] - x[k] for x in tr]
    print(f"  {lab:20s} Bias {avg(e):+.2f} MAE {avg([abs(v) for v in e]):.2f} SD {st.pstdev(e):.2f}")
