"""
BB Int. – Euroleague und Eurocup (offizielle Euroleague-Schnittstelle) und Australien NBL (ESPN), alles kostenlos.

Baut eine kompakte Datei für die App (KV-Schlüssel „bbeu-data“):
  comps.E / comps.U = {
    name, season,
    teams:    { CODE: { name, crest } },
    upcoming: [ { id, gc, date, home, away, projHome, projAway, players: { home: [pid…], away: [pid…] } } ]   (nächste 8 Tage)
    recent:   [ { id, gc, date, home, away, hs, as } ]                                                          (letzte 12 Ergebnisse)
    players:  { pid: { n, t, log: [[datum, gegner, H/A, min, pts, reb, ast, 3pm], …15], proj: {…} } }
    teamLog:  { CODE: [[datum, gegner, erzielt, kassiert, H/A, (eigene Viertel), (Gegner-Viertel)], …20] }
  }
Boxscores beendeter Spiele werden im Ordner .cache/bbeu zwischengespeichert (actions/cache),
damit nur neue Spiele abgerufen werden.
"""
import datetime as dt
import json
import re
import os
import statistics
import time
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (CourtEdge)"}
CACHE = ".cache/bbeu"
COMPS = {"E": "Euroleague", "U": "Eurocup"}
os.makedirs(CACHE, exist_ok=True)
# Ergebnisse + Spielerwerte der letzten Tage (NBL/BBL) für die Tipp-Auswertung
RES, BOX = {}, {}


def keep_result(gid, date, hs, as_, rows, now, days=5, q=None):
    """rows: [(pid, pts, reb, ast, tpm)]; q: [[Heim Q1..Q4], [Gast Q1..Q4]] (für Viertel-Tipps)"""
    try:
        when = dt.datetime.fromisoformat(str(date).replace(".000Z", "Z").replace("Z", "+00:00"))
    except Exception:  # noqa: BLE001
        return
    if when.tzinfo is None:
        when = when.replace(tzinfo=dt.timezone.utc)
    if now - when > dt.timedelta(days=days):
        return
    RES[gid] = {"hs": hs, "as": as_, **({"q": q} if q else {})}
    BOX[gid] = {pid: [pts, reb, ast, tpm] for pid, pts, reb, ast, tpm in rows}


def set_quarters(team_log, home, away, q):
    """Viertel an die zuletzt angehängten Team-Zeilen: Zeile[5] = eigene Viertel, Zeile[6] = Gegner-Viertel"""
    if not q or len(q) != 2 or any(len(x) != 4 for x in q):
        return
    team_log[home][-1] += [q[0], q[1]]
    team_log[away][-1] += [q[1], q[0]]


def get(url, tries=3):
    for i in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read())
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(2 + i * 3)


def season_year(now):
    return now.year if now.month >= 7 else now.year - 1


def name_of(raw):
    """„NUNN, KENDRICK“ → „Kendrick Nunn“"""
    raw = (raw or "").strip()
    if "," in raw:
        last, first = [x.strip() for x in raw.split(",", 1)]
        raw = f"{first} {last}"
    cap = lambda w: "-".join(x[:1].upper() + x[1:] for x in w.split("-"))
    return " ".join(cap(w) for w in raw.lower().split())

def minutes(s):
    try:
        m, sec = str(s).split(":")
        return round(int(m) + int(sec) / 60, 1)
    except Exception:  # noqa: BLE001
        return 0.0


def avg(xs):
    return sum(xs) / len(xs) if xs else 0.0


def blend(vals):
    """Prognose: 50 % letzte 5, 30 % letzte 10, 20 % Saison (neueste zuerst)"""
    if not vals:
        return 0.0
    return 0.5 * avg(vals[:5]) + 0.3 * avg(vals[:10]) + 0.2 * avg(vals)


def boxscore(season, gc):
    path = f"{CACHE}/{season}_{gc}.json"
    if os.path.exists(path):
        return json.load(open(path))
    b = get(f"https://live.euroleague.net/api/Boxscore?gamecode={gc}&seasoncode={season}")
    json.dump(b, open(path, "w"))
    return b


def build(comp, year, now):
    season = f"{comp}{year}"
    games = get(f"https://api-live.euroleague.net/v2/competitions/{comp}/seasons/{season}/games")["data"]
    teams, players, team_log, recent, upcoming = {}, {}, {}, [], []

    for g in games:
        for side in ("local", "road"):
            c = g[side]["club"]
            teams.setdefault(c["code"], {"name": c.get("editorialName") or c.get("name"), "crest": (c.get("images") or {}).get("crest")})

    played = sorted([g for g in games if g.get("played")], key=lambda g: g.get("utcDate") or g.get("date"))
    new = 0
    for g in played:
        gc, date = g["gameCode"], (g.get("utcDate") or g.get("date"))[:10]
        home, away = g["local"]["club"]["code"], g["road"]["club"]["code"]
        hs, as_ = g["local"].get("score"), g["road"].get("score")
        team_log.setdefault(home, []).append([date, away, hs, as_, "H"])
        team_log.setdefault(away, []).append([date, home, as_, hs, "A"])
        recent.append({"id": f"{season}_{gc}", "gc": gc, "date": g.get("utcDate"), "home": home, "away": away, "hs": hs, "as": as_})
        cached = os.path.exists(f"{CACHE}/{season}_{gc}.json")
        try:
            b = boxscore(season, gc)
        except Exception as e:  # noqa: BLE001
            print("Boxscore fehlt", season, gc, e)
            continue
        if not cached:
            new += 1
            time.sleep(0.15)
        try:
            bq = [[int(x.get(f"Quarter{i}") or 0) for i in range(1, 5)] for x in (b.get("ByQuarter") or [])[:2]]
            if len(bq) == 2 and hs is not None and sum(bq[1]) == hs and sum(bq[0]) != hs:
                bq = [bq[1], bq[0]]  # Reihenfolge absichern: erst Heim
            set_quarters(team_log, home, away, bq)
        except (TypeError, ValueError):
            pass
        for st in b.get("Stats") or []:
            for p in st.get("PlayersStats") or []:
                pid = str(p.get("Player_ID") or "").strip()
                if not pid or pid.upper() == "TOTAL":
                    continue
                mins = minutes(p.get("Minutes"))
                if mins <= 0:
                    continue
                team = str(p.get("Team") or "").strip()
                opp = away if team == home else home
                ha = "H" if team == home else "A"
                pl = players.setdefault(pid, {"n": name_of(p.get("Player")), "t": team, "log": []})
                pl["t"] = team  # letzter Verein (Wechsel während der Saison)
                pl["log"].append([date, opp, ha, mins, int(p.get("Points") or 0), int(p.get("TotalRebounds") or 0),
                                  int(p.get("Assistances") or 0), int(p.get("FieldGoalsMade3") or 0),
                                  int(p.get("FieldGoalsMade2") or 0) + int(p.get("FieldGoalsMade3") or 0),
                                  int(p.get("FieldGoalsAttempted2") or 0) + int(p.get("FieldGoalsAttempted3") or 0),
                                  int(p.get("FieldGoalsAttempted3") or 0), int(p.get("FreeThrowsMade") or 0), int(p.get("FreeThrowsAttempted") or 0)])
    print(season, "gespielt", len(played), "neue Boxscores", new, "Spieler", len(players))
    return finish(COMPS[comp], season, teams, players, team_log, recent, [g for g in games if not g.get("played")], now,
                  lambda g: g.get("utcDate") or g.get("date"), lambda g: (g["local"]["club"]["code"], g["road"]["club"]["code"]),
                  lambda g: f"{season}_{g['gameCode']}", lambda g: g["gameCode"])


def add_without(players, team_log):
    """Mit/ohne starke Mitspieler (wie NBA): je Spieler die Spiele fürs aktuelle Team, in denen einer der
    3 besten Punktesammler (ab 9 Pkt., ab 13 Pkt. immer) gefehlt hat, und Punkte/Minuten mit und ohne ihn."""
    tgames = {code: {(r[0], r[1]) for r in rows} for code, rows in team_log.items()}
    by_team = {}
    for pid, p in players.items():
        by_team.setdefault(p["t"], []).append(pid)
    last = lambda n: " ".join(n.split()[1:]) or n
    for code, pids in by_team.items():
        td = tgames.get(code, set())
        rows_of = {pid: [r for r in players[pid]["log"] if (r[0], r[1]) in td] for pid in pids}
        ranked = sorted(((avg([r[4] for r in rows_of[pid]]), pid) for pid in pids if len(rows_of[pid]) >= 5), reverse=True)
        keys = [(pid, {r[0] for r in rows_of[pid]}, min(r[0] for r in rows_of[pid])) for i, (ppg, pid) in enumerate(ranked) if ppg >= 9 and (i < 3 or ppg >= 13)]
        for pid in pids:
            wo, splits = {}, []
            for kid, kdates, first in keys:
                if kid == pid:
                    continue
                mine = [r for r in rows_of[pid] if r[0] >= first]
                with_k = [r for r in mine if r[0] in kdates]
                without = [r for r in mine if r[0] not in kdates]
                for r in without:
                    wo.setdefault(r[0], []).append(last(players[kid]["n"]))
                if len(with_k) >= 2:
                    splits.append({"id": kid, "n": players[kid]["n"], "g": len(without), "p": round(avg([r[4] for r in without]), 1) if without else 0,
                                   "m": round(avg([r[3] for r in without]), 1) if without else None,
                                   "wg": len(with_k), "wp": round(avg([r[4] for r in with_k]), 1), "wm": round(avg([r[3] for r in with_k]), 1)})
            players[pid]["wo"] = wo
            players[pid]["ws"] = sorted(splits, key=lambda x: -x["g"])[:5]


def finish(name, season, teams, players, team_log, recent, open_games, now, date_of, teams_of, id_of, gc_of):
    upcoming = []
    add_without(players, team_log)

    # neueste zuerst, 15 Spiele
    for pl in players.values():
        # Saisonwerte (alle Spiele, vor dem Kürzen) – gesamt, Heim, Auswärts
        def season_of(rows):
            if not rows:
                return None
            out = {"g": len(rows), "min": round(avg([r[3] for r in rows]), 1), "pts": round(avg([r[4] for r in rows]), 1),
                   "reb": round(avg([r[5] for r in rows]), 1), "ast": round(avg([r[6] for r in rows]), 1), "tpm": round(avg([r[7] for r in rows]), 2)}
            for k, i in (("fgm", 8), ("fga", 9), ("tpa", 10), ("ftm", 11), ("fta", 12)):
                vals = [r[i] for r in rows if len(r) > i and r[i] is not None]
                if vals:
                    out[k] = round(avg(vals), 2)
            return out
        pl["season"] = {"all": season_of(pl["log"]), "H": season_of([r for r in pl["log"] if r[2] == "H"]),
                        "A": season_of([r for r in pl["log"] if r[2] == "A"])}
        full = sorted(pl["log"], key=lambda r: r[0], reverse=True)
        full_pts = [r[4] for r in full]
        pl["log"] = full[:15]
        kept = {r[0] for r in pl["log"]}
        pl["wo"] = {d: v for d, v in (pl.get("wo") or {}).items() if d in kept}
        if not pl["wo"]:
            pl.pop("wo", None)
        if not pl.get("ws"):
            pl.pop("ws", None)
        cols = list(zip(*pl["log"])) if pl["log"] else [[]] * 8
        pts, reb, ast, tpm, mins = list(cols[4]), list(cols[5]), list(cols[6]), list(cols[7]), list(cols[3])
        # Saison-Test (Jan. 2027, 13.627 Spieler-Spiele aller Ligen): 70 % Saisonschnitt + 30 % Form
        # (gleich über 5/10/15) traf besser als 50/30/20-Form; Streuung über die ganze Saison.
        sa = pl["season"]["all"] or {}
        def proj_of(vals, key):
            if not vals:
                return 0.0
            recent = (avg(vals[:5]) + avg(vals[:10]) + avg(vals[:15])) / 3
            return 0.7 * (sa.get(key) if sa.get(key) is not None else avg(vals)) + 0.3 * recent
        pl["proj"] = {
            "pts": round(proj_of(pts, "pts"), 1), "reb": round(proj_of(reb, "reb"), 1), "ast": round(proj_of(ast, "ast"), 1), "tpm": round(proj_of(tpm, "tpm"), 2),
            "min": round(avg(mins[:5]), 1), "minSeason": round(avg(mins), 1),
            "sdPts": round(max(3.0, statistics.pstdev(full_pts) if len(full_pts) > 1 else 3.0), 1),
            "sdReb": round(max(1.2, statistics.pstdev(reb) if len(reb) > 1 else 1.2), 1),
            "sdAst": round(max(1.2, statistics.pstdev(ast) if len(ast) > 1 else 1.2), 1),
            "games": len(pts),
        }
    # Tabelle aus allen Saisonspielen (vor dem Kürzen auf 15)
    table = []
    for code, rows in team_log.items():
        ok = [r for r in rows if r[2] is not None and r[3] is not None]
        w = sum(1 for r in ok if r[2] > r[3])
        last5 = "".join("S" if r[2] > r[3] else "N" for r in sorted(ok, key=lambda r: r[0], reverse=True)[:5])
        table.append({"t": code, "w": w, "l": len(ok) - w, "pf": round(avg([r[2] for r in ok]), 1), "pa": round(avg([r[3] for r in ok]), 1), "f": last5})
    table.sort(key=lambda x: (-(x["w"] / max(1, x["w"] + x["l"])), -(x["pf"] - x["pa"])))
    for code in team_log:
        team_log[code] = sorted(team_log[code], key=lambda r: r[0], reverse=True)[:20]

    # Saison-Test (3.004 Team-Spiele): letzte 20 statt 10 Spiele und ±2,5 Heimvorteil waren genauer
    def team_proj(code, opp, home):
        mine = team_log.get(code, [])[:20]
        theirs = team_log.get(opp, [])[:20]
        scored = avg([r[2] for r in mine if r[2] is not None]) or 80
        allowed = avg([r[3] for r in theirs if r[3] is not None]) or 80
        return round((scored + allowed) / 2 + (2.5 if home else -2.5), 1)

    horizon = now + dt.timedelta(days=8)
    for g in sorted(open_games, key=date_of):
        raw = date_of(g)
        if len(raw) == 17:  # ESPN: 2026-12-26T08:30Z
            raw = raw[:-1] + ":00Z"
        when = dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=dt.timezone.utc)
        if when < now - dt.timedelta(hours=3) or when > horizon:
            continue
        home, away = teams_of(g)

        def roster(code):
            last_dates = {r[0] for r in team_log.get(code, [])[:6]}
            ids = [pid for pid, p in players.items() if p["t"] == code and any(r[0] in last_dates for r in p["log"][:6])]
            return sorted(ids, key=lambda pid: -players[pid]["proj"]["min"])

        upcoming.append({
            "id": id_of(g), "gc": gc_of(g), "date": when.strftime("%Y-%m-%dT%H:%M:%SZ"), "round": g.get("round"),
            "home": home, "away": away, "projHome": team_proj(home, away, True), "projAway": team_proj(away, home, False),
            "players": {"home": roster(home), "away": roster(away)},
        })

    # Alle Spieler behalten, die in den letzten 60 Tagen gespielt haben (Spieler- und Teams-Bereich)
    cutoff = (now - dt.timedelta(days=60)).strftime("%Y-%m-%d")
    keep = {pid for pid, p in players.items() if p["log"] and p["log"][0][0] >= cutoff}
    keep |= {pid for u in upcoming for side in ("home", "away") for pid in u["players"][side]}
    return {
        "name": name, "season": season, "teams": teams, "upcoming": upcoming,
        "recent": recent[-12:][::-1],
        "players": {pid: p for pid, p in players.items() if pid in keep},
        "teamLog": team_log,
        "table": table,
    }




# ---------- NBL (Australien) über ESPN ----------
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nbl"


def espn_box(eid):
    path = f"{CACHE}/nbl_{eid}.json"
    if os.path.exists(path):
        box = json.load(open(path))
        if "q" in box:
            return box, True
    s = get(f"{ESPN}/summary?event={eid}")
    box = {"players": (s.get("boxscore") or {}).get("players") or []}
    # Viertel je Team (Heim zuerst) aus dem Kopf der Zusammenfassung
    comp = ((s.get("header") or {}).get("competitions") or [{}])[0]
    side = {c.get("homeAway"): [int(float(l.get("value") if l.get("value") is not None else l.get("displayValue") or 0)) for l in c.get("linescores") or []] for c in comp.get("competitors") or []}
    box["q"] = [side.get("home", [])[:4], side.get("away", [])[:4]] if len(side.get("home", [])) >= 4 and len(side.get("away", [])) >= 4 else None
    json.dump(box, open(path, "w"))
    return box, False


def build_nbl(now):
    """Gleiches Format wie Euroleague/Eurocup; Spiel-IDs „NBL_<espn-id>“, Spieler-IDs = ESPN-IDs"""
    tl = get(f"{ESPN}/teams")["sports"][0]["leagues"][0]["teams"]
    teams, games = {}, {}
    for t in tl:
        t = t["team"]
        code = t.get("abbreviation") or t["id"]
        teams[code] = {"name": t.get("displayName"), "crest": ((t.get("logos") or [{}])[0]).get("href"), "id": t["id"]}
    by_id = {v["id"]: k for k, v in teams.items()}
    for code, t in teams.items():
        try:
            sch = get(f"{ESPN}/teams/{t['id']}/schedule")
        except Exception as e:  # noqa: BLE001
            print("Spielplan fehlt", code, e)
            continue
        for e in sch.get("events") or []:
            c = (e.get("competitions") or [{}])[0]
            comp = {x.get("homeAway"): x for x in c.get("competitors") or []}
            if "home" not in comp or "away" not in comp:
                continue
            sc = lambda x: (x.get("score") or {}).get("value") if isinstance(x.get("score"), dict) else x.get("score")
            games[e["id"]] = {
                "id": e["id"], "date": e.get("date"), "done": bool(((c.get("status") or e.get("status") or {}).get("type") or {}).get("completed")),
                "home": by_id.get(comp["home"]["team"]["id"], comp["home"]["team"].get("abbreviation")),
                "away": by_id.get(comp["away"]["team"]["id"], comp["away"]["team"].get("abbreviation")),
                "hs": sc(comp["home"]), "as": sc(comp["away"]),
            }
        time.sleep(0.1)
    for t in teams.values():
        t.pop("id", None)

    players, team_log, recent, upcoming = {}, {}, [], []
    played = sorted([g for g in games.values() if g["done"]], key=lambda g: g["date"])
    new = 0
    for g in played:
        date, home, away = g["date"][:10], g["home"], g["away"]
        hs = int(float(g["hs"])) if g["hs"] not in (None, "") else None
        as_ = int(float(g["as"])) if g["as"] not in (None, "") else None
        team_log.setdefault(home, []).append([date, away, hs, as_, "H"])
        team_log.setdefault(away, []).append([date, home, as_, hs, "A"])
        recent.append({"id": f"NBL_{g['id']}", "gc": g["id"], "date": g["date"], "home": home, "away": away, "hs": hs, "as": as_})
        try:
            box, cached = espn_box(g["id"])
        except Exception as e:  # noqa: BLE001
            print("Boxscore fehlt", g["id"], e)
            continue
        if not cached:
            new += 1
            time.sleep(0.15)
        rows = []
        for tb in box["players"]:
            team = by_id.get((tb.get("team") or {}).get("id"), (tb.get("team") or {}).get("abbreviation"))
            for st in tb.get("statistics") or []:
                lab = st.get("labels") or st.get("names") or []
                ix = {k: i for i, k in enumerate(lab)}
                for a in st.get("athletes") or []:
                    v = a.get("stats") or []
                    if not v or "MIN" not in ix:
                        continue
                    try:
                        mins = float(v[ix["MIN"]] or 0)
                    except ValueError:
                        mins = 0
                    if mins <= 0:
                        continue
                    num = lambda k: int(float(v[ix[k]])) if k in ix and v[ix[k]] not in ("", "-", None) else 0
                    def ma(k):
                        x = str(v[ix[k]]) if k in ix else ""
                        try:
                            m_, a_ = x.split("-")
                            return int(m_), int(a_)
                        except ValueError:
                            return None, None
                    fgm, fga = ma("FG")
                    tpm, tpa = ma("3PT")
                    ftm, fta = ma("FT")
                    tpm = tpm or 0
                    pid = str(a["athlete"]["id"])
                    opp = away if team == home else home
                    pl = players.setdefault(pid, {"n": a["athlete"].get("displayName"), "t": team, "log": []})
                    pl["t"] = team
                    pl["log"].append([date, opp, "H" if team == home else "A", mins, num("PTS"), num("REB"), num("AST"), tpm, fgm, fga, tpa, ftm, fta])
                    rows.append((pid, num("PTS"), num("REB"), num("AST"), tpm))
        set_quarters(team_log, home, away, box.get("q"))
        keep_result(f"NBL_{g['id']}", g["date"], hs, as_, rows, now, q=box.get("q"))
    print("NBL gespielt", len(played), "neue Boxscores", new, "Spieler", len(players))
    return finish("Australien NBL", "NBL", teams, players, team_log, recent,
                  [g for g in games.values() if not g["done"]], now, lambda g: g["date"], lambda g: (g["home"], g["away"]), lambda g: f"NBL_{g['id']}", lambda g: g["id"])


# ---------- BBL (Deutschland) über die Spielseiten von easycredit-bbl.de ----------
BBL_SITE = "https://www.easycredit-bbl.de"


def page_props(url):
    import re
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (CourtEdge)", "Accept": "text/html"})
    html = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "ignore")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    return json.loads(m.group(1))["props"]["pageProps"] if m else {}, html


def quarters_of(get):
    """[[Heim Q1..Q4], [Gast Q1..Q4]] oder None, wenn ein Viertel fehlt"""
    try:
        q = [[int(get(i, s)) for i in range(1, 5)] for s in (0, 1)]
    except (TypeError, ValueError):
        return None
    return q if sum(q[0]) + sum(q[1]) > 0 else None


def bbl_side(t):
    return {"tlc": t.get("tlc"), "name": t.get("name"), "logo": t.get("logoUrl")}


BBL_KEYS_SHOWN = []


def bbl_shots(ps):
    """Würfe (Treffer/Versuche): Feldwürfe, Dreier-Versuche, Freiwürfe – Feldnamen tolerant gesucht"""
    if not BBL_KEYS_SHOWN:
        BBL_KEYS_SHOWN.append(1)
        print("BBL-Statistikfelder:", sorted(ps.keys()))
    def g(*keys):
        for k in keys:
            if ps.get(k) is not None:
                try:
                    return int(ps[k])
                except (TypeError, ValueError):
                    pass
        return None
    two_m, two_a = g("twoPointShotsMade", "twoPointFieldGoalsMade"), g("twoPointShotsAttempted", "twoPointFieldGoalsAttempted")
    three_m, three_a = g("threePointShotsMade"), g("threePointShotsAttempted", "threePointShotsTaken")
    fgm = g("fieldGoalsMade", "fieldGoalShotsMade") if g("fieldGoalsMade", "fieldGoalShotsMade") is not None else (two_m + three_m if two_m is not None and three_m is not None else None)
    fga = g("fieldGoalsAttempted", "fieldGoalShotsAttempted") if g("fieldGoalsAttempted", "fieldGoalShotsAttempted") is not None else (two_a + three_a if two_a is not None and three_a is not None else None)
    return [fgm, fga, three_a, g("freeThrowsMade", "freeThrowShotsMade"), g("freeThrowsAttempted", "freeThrowShotsAttempted")]


def bbl_game(gid):
    """Ein Spiel (kompakt). Beendete Spiele werden zwischengespeichert."""
    path = f"{CACHE}/bbl3_{gid}.json"
    if os.path.exists(path):
        return json.load(open(path)), True
    pp, _ = page_props(f"{BBL_SITE}/spiele/{gid}")
    gd = pp.get("initialGameData") or {}
    gs = pp.get("initialGameStats") or {}
    res = gd.get("result") or {}
    done = gd.get("status") in ("OFFICIAL", "POST", "FINAL", "ENDED") and res.get("homeTeamFinalScore") is not None
    g = {"id": str(gid), "comp": gd.get("competition"), "date": gd.get("scheduledTime"), "status": gd.get("status"), "done": done,
         "home": bbl_side(gd.get("homeTeam") or {}), "away": bbl_side(gd.get("guestTeam") or {}),
         "hs": res.get("homeTeamFinalScore"), "as": res.get("guestTeamFinalScore"), "players": [], "near": [],
         "q": quarters_of(lambda i, s: res.get(f"{'homeTeam' if s == 0 else 'guestTeam'}Q{i}Score"))}
    for side, key in (("home", "homeTeam"), ("away", "guestTeam")):
        for ps in (gs.get(key) or {}).get("playerStats") or []:
            sp = ps.get("seasonPlayer") or {}
            mins = round(int(ps.get("secondsPlayed") or 0) / 60, 1)
            if mins <= 0 or not sp.get("id"):
                continue
            g["players"].append([str(sp["id"]), f"{sp.get('firstName', '')} {sp.get('lastName', '')}".strip(), g[side]["tlc"], mins,
                                 int(ps.get("points") or 0), int(ps.get("totalRebounds") or 0), int(ps.get("assists") or 0),
                                 int(ps.get("threePointShotsMade") or 0), *bbl_shots(ps)])
    for lst in (pp.get("initialRecentGames") or {}).values():
        for x in lst or []:
            g["near"].append({"id": str(x.get("id")), "comp": x.get("competition"), "date": x.get("scheduledTime"), "status": x.get("status"),
                              "home": bbl_side(x.get("homeTeam") or {}), "away": bbl_side(x.get("guestTeam") or {})})
    if done:
        json.dump(g, open(path, "w"))
    return g, False


def build_bbl(now):
    """Spiel-IDs der Saison liegen in einem Block (2026/27: ca. 2006720–2007042) – alle durchgehen.
    Beendete Spiele und ungültige IDs werden gemerkt, anstehende nur neu geladen, wenn sie bald sind."""
    import concurrent.futures as cf
    lo, hi = int(os.environ.get("BBL_FROM", "2006700")), int(os.environ.get("BBL_TO", "2007100"))
    bad_path = f"{CACHE}/bbl_bad.json"
    bad = set(json.load(open(bad_path))) if os.path.exists(bad_path) else set()
    stub_path = f"{CACHE}/bbl_stubs.json"
    stubs = json.load(open(stub_path)) if os.path.exists(stub_path) else {}
    soon = now + dt.timedelta(days=10)

    def need(gid):
        if str(gid) in bad or os.path.exists(f"{CACHE}/bbl3_{gid}.json"):
            return False
        st = stubs.get(str(gid))
        if not st:
            return True
        when = dt.datetime.fromisoformat(st["date"].replace(".000Z", "Z").replace("Z", "+00:00")) if st.get("date") else None
        # anstehend: nur wenn bald (oder schon vorbei) oder der Stand älter als 2 Tage ist
        return not when or when < soon or now.timestamp() - st.get("at", 0) > 2 * 86400

    def load(gid):
        try:
            return gid, bbl_game(gid)[0], None
        except Exception as e:  # noqa: BLE001
            return gid, None, str(e)

    todo = [gid for gid in range(lo, hi) if need(gid)]
    with cf.ThreadPoolExecutor(6) as ex:
        for gid, g, err in ex.map(load, todo):
            if g is None:
                if err and ("400" in err or "404" in err):
                    bad.add(str(gid))
                continue
            if not g["done"]:
                stubs[str(gid)] = {**{k: g[k] for k in ("id", "comp", "date", "status", "home", "away")}, "at": now.timestamp()}
    json.dump(sorted(bad), open(bad_path, "w"))
    json.dump(stubs, open(stub_path, "w"))
    games = {}
    for gid in range(lo, hi):
        path = f"{CACHE}/bbl3_{gid}.json"
        if os.path.exists(path):
            games[str(gid)] = json.load(open(path))
        elif str(gid) in stubs:
            games[str(gid)] = {**stubs[str(gid)], "done": False, "hs": None, "as": None, "players": []}
    games = {k: g for k, g in games.items() if g.get("comp") == "BBL"}
    fetched = len(todo)
    teams, players, team_log, recent = {}, {}, {}, []
    for g in games.values():
        for side in ("home", "away"):
            t = g[side]
            if t.get("tlc"):
                teams[t["tlc"]] = {"name": t["name"], "crest": t["logo"]}
    played = sorted([g for g in games.values() if g["done"]], key=lambda g: g["date"])
    for g in played:
        date, home, away = g["date"][:10], g["home"]["tlc"], g["away"]["tlc"]
        team_log.setdefault(home, []).append([date, away, g["hs"], g["as"], "H"])
        team_log.setdefault(away, []).append([date, home, g["as"], g["hs"], "A"])
        recent.append({"id": f"BBL_{g['id']}", "gc": g["id"], "date": g["date"], "home": home, "away": away, "hs": g["hs"], "as": g["as"]})
        for pid, name, team, mins, pts, reb, ast, tpm, *shots in g["players"]:
            opp = away if team == home else home
            pl = players.setdefault(pid, {"n": name, "t": team, "log": []})
            pl["t"] = team
            pl["log"].append([date, opp, "H" if team == home else "A", mins, pts, reb, ast, tpm, *shots])
        set_quarters(team_log, home, away, g.get("q"))
        keep_result(f"BBL_{g['id']}", g["date"], g["hs"], g["as"], [(r[0], r[4], r[5], r[6], r[7]) for r in g["players"]], now, q=g.get("q"))
    print("BBL Spiele", len(games), "gespielt", len(played), "neu geladen", fetched, "Spieler", len(players))
    open_games = [g for g in games.values() if not g["done"] and g.get("date")]
    return finish("easyCredit BBL", "BBL", teams, players, team_log, recent, open_games, now,
                  lambda g: g["date"].replace(".000Z", "Z"), lambda g: (g["home"]["tlc"], g["away"]["tlc"]), lambda g: f"BBL_{g['id']}", lambda g: g["id"])


LBA_SITE = "https://www.legabasket.it"
LBA_MEDIA = "https://lba-media.s3.eu-south-1.amazonaws.com/variants/{}/thumb"


def lba_game(gid):
    """Ein LBA-Spiel von legabasket.it (Next.js-Seite mit Spielstand und Tabellino). Beendete Spiele werden gecacht."""
    path = f"{CACHE}/lba3_{gid}.json"
    if os.path.exists(path):
        return json.load(open(path)), True
    g = page_props(f"{LBA_SITE}/game/{gid}/x")[0].get("game") or {}
    m = g.get("match") or {}
    if not m.get("id"):
        raise RuntimeError("404 kein Spiel")
    done = str(m.get("game_status")) == "2"
    out = {"id": gid, "comp": m.get("competition_name") or "", "date": m.get("match_datetime"),
           "done": done, "hs": m.get("home_final_score"), "as": m.get("visitor_final_score"),
           "home": {"tlc": f"L{m.get('h_team_id')}", "name": m.get("h_team_name"), "logo": LBA_MEDIA.format(m["home_logo_key"]) if m.get("home_logo_key") else None},
           "away": {"tlc": f"L{m.get('v_team_id')}", "name": m.get("v_team_name"), "logo": LBA_MEDIA.format(m["v_logo_key"]) if m.get("v_logo_key") else None},
           "players": [], "q": quarters_of(lambda i, s: m.get(f"q{i}_{'hs' if s == 0 else 'vs'}"))}
    sc = g.get("scores") or {}
    for side, key in (("home", "ht"), ("away", "vt")):
        for r in (sc.get(key) or {}).get("rows") or []:
            sec = r.get("sec") or 0
            if not r.get("player_id") or not sec:
                continue
            n = lambda k: int(r.get(k) or 0)  # noqa: E731
            name = f"{str(r.get('player_name') or '').strip()} {str(r.get('player_surname') or '').strip().title()}".strip()
            out["players"].append([str(r["player_id"]), name, out[side]["tlc"], round(sec / 60, 1), n("pun"), n("rimbalzi_t"), n("ass"), n("t3_r"),
                                   n("t2_r") + n("t3_r"), n("t2_t") + n("t3_t"), n("t3_t"), n("tl_r"), n("tl_t")])
    if done and out["players"]:
        json.dump(out, open(path, "w"))
    return out, False


def build_lba(now):
    """Lega Basket Serie A: Spiel-IDs der Saison liegen in einem Block (2026/27: ca. 25360–25610)."""
    import concurrent.futures as cf
    lo, hi = int(os.environ.get("LBA_FROM", "25355")), int(os.environ.get("LBA_TO", "25615"))
    bad_path = f"{CACHE}/lba_bad.json"
    bad = set(json.load(open(bad_path))) if os.path.exists(bad_path) else set()
    stub_path = f"{CACHE}/lba_stubs.json"
    stubs = json.load(open(stub_path)) if os.path.exists(stub_path) else {}
    soon = now + dt.timedelta(days=10)

    def need(gid):
        if str(gid) in bad or os.path.exists(f"{CACHE}/lba3_{gid}.json"):
            return False
        st = stubs.get(str(gid))
        if not st:
            return True
        if not str(st.get("comp", "")).startswith(("Regular Season", "Playoff")):
            return now.timestamp() - st.get("at", 0) > 14 * 86400  # fremde Wettbewerbe selten prüfen
        when = dt.datetime.fromisoformat(st["date"]) if st.get("date") else None
        return not when or when < soon or now.timestamp() - st.get("at", 0) > 2 * 86400

    def load(gid):
        try:
            return gid, lba_game(gid)[0], None
        except Exception as e:  # noqa: BLE001
            return gid, None, str(e)

    todo = [gid for gid in range(lo, hi) if need(gid)]
    with cf.ThreadPoolExecutor(6) as ex:
        for gid, g, err in ex.map(load, todo):
            if g is None:
                if err and ("404" in err or "kein Spiel" in err):
                    bad.add(str(gid))
                continue
            if not (g["done"] and g["players"]):
                stubs[str(gid)] = {**{k: g[k] for k in ("id", "comp", "date", "home", "away", "hs", "as", "done")}, "at": now.timestamp()}
    json.dump(sorted(bad), open(bad_path, "w"))
    json.dump(stubs, open(stub_path, "w"))
    year = season_year(now)
    tag = f"{year}/{str(year + 1)[2:]}"
    games = {}
    for gid in range(lo, hi):
        path = f"{CACHE}/lba3_{gid}.json"
        if os.path.exists(path):
            games[str(gid)] = json.load(open(path))
        elif str(gid) in stubs:
            games[str(gid)] = {**stubs[str(gid)], "players": []}
    def ours(g):
        c = str(g.get("comp", ""))
        return c == f"Regular Season {tag}" or (c.startswith("Playoff") and str(g.get("date", "")) >= f"{year + 1}-04")
    games = {k: g for k, g in games.items() if ours(g)}
    to_utc = lambda g: dt.datetime.fromisoformat(g["date"]).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")  # noqa: E731
    teams, players, team_log, recent = {}, {}, {}, []
    for g in games.values():
        for side in ("home", "away"):
            t = g[side]
            teams[t["tlc"]] = {"name": t["name"], "crest": t.get("logo")}
    played = sorted([g for g in games.values() if g["done"] and g.get("hs") is not None], key=lambda g: g["date"])
    for g in played:
        date, home, away = g["date"][:10], g["home"]["tlc"], g["away"]["tlc"]
        team_log.setdefault(home, []).append([date, away, g["hs"], g["as"], "H"])
        team_log.setdefault(away, []).append([date, home, g["as"], g["hs"], "A"])
        recent.append({"id": f"LBA_{g['id']}", "gc": g["id"], "date": to_utc(g), "home": home, "away": away, "hs": g["hs"], "as": g["as"]})
        for pid, name, team, mins, pts, reb, ast, tpm, *shots in g["players"]:
            opp = away if team == home else home
            pl = players.setdefault(pid, {"n": name, "t": team, "log": []})
            pl["t"] = team
            pl["log"].append([date, opp, "H" if team == home else "A", mins, pts, reb, ast, tpm, *shots])
        set_quarters(team_log, home, away, g.get("q"))
        keep_result(f"LBA_{g['id']}", to_utc(g), g["hs"], g["as"], [(r[0], r[4], r[5], r[6], r[7]) for r in g["players"]], now, q=g.get("q"))
    print("LBA Spiele", len(games), "gespielt", len(played), "neu geladen", len(todo), "Spieler", len(players))
    open_games = [g for g in games.values() if not g["done"] and g.get("date")]
    return finish("Lega Basket Serie A", "LBA", teams, players, team_log, recent, open_games, now,
                  to_utc, lambda g: (g["home"]["tlc"], g["away"]["tlc"]), lambda g: f"LBA_{g['id']}", lambda g: g["id"])


GBL_SITE = "https://www.esake.gr/en/action"
GBL_CHAMP = os.environ.get("GBL_CHAMP", "184645B9")
GREEK = str.maketrans({"Α": "A", "Β": "V", "Γ": "G", "Δ": "D", "Ε": "E", "Ζ": "Z", "Η": "I", "Θ": "TH", "Ι": "I", "Κ": "K", "Λ": "L", "Μ": "M",
                       "Ν": "N", "Ξ": "X", "Ο": "O", "Π": "P", "Ρ": "R", "Σ": "S", "Τ": "T", "Υ": "Y", "Φ": "F", "Χ": "CH", "Ψ": "PS", "Ω": "O",
                       "Ά": "A", "Έ": "E", "Ή": "I", "Ί": "I", "Ό": "O", "Ύ": "Y", "Ώ": "O", "Ϊ": "I", "Ϋ": "Y"})
GREEK_LOOK = str.maketrans({"Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P",
                            "Τ": "T", "Υ": "Y", "Χ": "X"})


def greek_latin(txt):
    """Griechische Teamnamen lateinisch schreiben (ΗΡΑΚΛΗΣ → Iraklis, ΑΕΚ → AEK); Diphthonge zuerst"""
    t = re.sub(r"(^|\s)ΜΠ", r"\1B", str(txt or "").upper())
    t = re.sub(r"(^|\s)ΝΤ", r"\1D", t)
    t = t.replace("ΟΥ", "OU").replace("ΑΥ", "AV").replace("ΕΥΚ", "EFK").replace("ΕΥ", "EV").replace("ΜΠ", "MP").replace("ΝΤ", "NT").translate(GREEK)
    words = re.sub(r"\s+", " ", t).strip().split(" ")
    return " ".join(w if len(w) <= 3 or w in ("PAOK",) else w.title() for w in words)


def gbl_get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (CourtEdge)", "Accept": "text/html"})
            return urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")
        except Exception:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))


def gbl_when(txt, year):
    """„Sun 3 Jan - 13:00“ (Ortszeit Athen) → UTC-ISO"""
    from zoneinfo import ZoneInfo
    m = re.search(r"(\d{1,2}) ([A-Z][a-z]{2})\D+(\d{1,2}):(\d{2})", txt or "")
    if not m:
        return None
    mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].index(m.group(2)) + 1
    y = year if mon >= 8 else year + 1
    local = dt.datetime(y, mon, int(m.group(1)), int(m.group(3)), int(m.group(4)), tzinfo=ZoneInfo("Europe/Athens"))
    return local.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def gbl_round(series, year):
    """Spiele einer Runde: ID, Termin, Teams, Ergebnis"""
    h = gbl_get(f"{GBL_SITE}/EsakeResults?idchampionship={GBL_CHAMP}&idteam=&idseason=00000001&series={series:02d}")
    out = []
    for block in h.split('class="esake-program-game"')[1:]:
        gid = re.search(r"idgame=([0-9A-F]{8})", block)
        teams = re.findall(r"esaketeam/([0-9A-F]{8})/", block)
        sc = re.search(r'final-score row equal">(.*?)</div>\s*</div>\s*</div>', block, re.S)
        if not gid or len(teams) < 2 or not sc:
            continue
        spans = [re.sub(r"<[^>]+>", " ", x).strip() for x in re.findall(r"<span>(.*?)</span>(?!\s*&nbsp;)", sc.group(1).replace("<br/>", " "))]
        names = [x for x in spans if x and not re.search(r"\d|&nbsp;|vs", x)]
        score = re.search(r"(\d+)&nbsp;(?:-|<span>vs</span>)&nbsp;(\d+)", block)
        when = re.search(r"clock2?\.svg[^>]*>(?:<span>)?([^<]+)(?:</span>)?\s*([0-9:]*)", block)
        out.append({"gid": gid.group(1), "date": gbl_when(" ".join(when.groups()) if when else "", year),
                    "home": {"tlc": f"G{teams[0]}", "name": greek_latin(names[0]) if names else teams[0], "logo": f"https://www.esake.gr" + re.search(r'(/dat/esaketeam/' + teams[0] + r'/[^"]+)', block).group(1)},
                    "away": {"tlc": f"G{teams[1]}", "name": greek_latin(names[-1]) if len(names) > 1 else teams[1], "logo": f"https://www.esake.gr" + re.search(r'(/dat/esaketeam/' + teams[1] + r'/[^"]+)', block).group(1)},
                    "hs": int(score.group(1)) if score else None, "as": int(score.group(2)) if score else None})
    return out


def gbl_box(gid):
    """Tabellen „Analytic stats“ eines Spiels → Spielerzeilen (gecacht)"""
    path = f"{CACHE}/gbl2_{gid}.json"
    if os.path.exists(path):
        return json.load(open(path))
    h = gbl_get(f"{GBL_SITE}/EsakegameView?idgame={gid}&mode=3")
    rows = []

    def ma(x):
        try:
            a, b = x.split("-")
            return int(a), int(b)
        except ValueError:
            return 0, 0
    # Je Team ein Abschnitt „ANALYTIC STATS <Team>“ – das Team steht im Kopf (gleiche ID wie im Spielplan)
    for sec in h.split("table-stats-title")[1:]:
        tm = re.search(r"EsaketeamView\?idteam=([0-9A-F]{8})", sec[:400])
        if not tm:
            continue
        for m in re.finditer(r'idplayer=([0-9A-F]{8})&mode=1&idteam=[0-9A-F]{8}[^"]*">#?\d*.*?<SPAN>(.*?)</SPAN>(.*?)</a></td>(.*?)</tr>', sec, re.S):
            tds = [re.sub(r"<[^>]+>", "", x).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", m.group(4), re.S)]
            if len(tds) < 15 or not re.match(r"\d\d:\d\d:\d\d", tds[14]) or tds[14] == "00:00:00":
                continue
            hh, mm, ss = (int(x) for x in tds[14].split(":"))
            t2m, t2a = ma(tds[1])
            t3m, t3a = ma(tds[2])
            ftm, fta = ma(tds[3])
            last = m.group(2).translate(GREEK_LOOK).strip().title()
            first = re.sub(r"<[^>]+>", "", m.group(3)).translate(GREEK_LOOK).strip().title()
            rows.append([str(int(m.group(1), 16)), f"{first} {last}".strip(), f"G{tm.group(1)}", round(hh * 60 + mm + ss / 60, 1),
                         int(tds[0] or 0), int(tds[4] or 0), int(tds[7] or 0), t3m, t2m + t3m, t2a + t3a, t3a, ftm, fta])
    if rows:
        json.dump(rows, open(path, "w"))
    return rows


def gbl_quarters(gid):
    """Viertel von der Spielseite („32 | Q1 | 20“ …), zwischengespeichert"""
    path = f"{CACHE}/gblq_{gid}.json"
    if os.path.exists(path):
        return json.load(open(path))
    h = gbl_get(f"{GBL_SITE}/EsakegameView?idgame={gid}&mode=3")
    txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " | ", h))
    found = {int(q): (int(a), int(b)) for a, q, b in re.findall(r"(\d+) \|[ |]*Q([1-4]) \|[ |]*(\d+)", txt)}
    out = [[found[i][0] for i in range(1, 5)], [found[i][1] for i in range(1, 5)]] if all(i in found for i in range(1, 5)) else None
    if out:
        json.dump(out, open(path, "w"))
    return out


def build_gbl(now):
    """Stoiximan GBL von esake.gr: Rundenseiten (Termine, Ergebnisse) + Statistikseite je beendetem Spiel"""
    import concurrent.futures as cf
    year = season_year(now)
    rounds = int(os.environ.get("GBL_ROUNDS", "26"))
    def safe_round(r):
        try:
            return gbl_round(r, year)
        except Exception as e:  # noqa: BLE001
            print("GBL Runde", r, "Fehler", e)
            return []

    def safe_box(g):
        try:
            return gbl_box(g["gid"])
        except Exception as e:  # noqa: BLE001
            print("GBL Spiel", g["gid"], "Fehler", e)
            return []
    with cf.ThreadPoolExecutor(3) as ex:
        games = [g for lst in ex.map(safe_round, range(1, rounds + 1)) for g in lst]
    played = [g for g in games if g["hs"] is not None and g["date"] and g["date"] < now.strftime("%Y-%m-%dT%H:%M:%SZ")]
    with cf.ThreadPoolExecutor(3) as ex:
        boxes = dict(zip([g["gid"] for g in played], ex.map(safe_box, played)))

    def safe_q(g):
        try:
            return gbl_quarters(g["gid"])
        except Exception as e:  # noqa: BLE001
            print("GBL Viertel", g["gid"], "Fehler", e)
            return None
    with cf.ThreadPoolExecutor(3) as ex:
        quarters = dict(zip([g["gid"] for g in played], ex.map(safe_q, played)))
    teams, players, team_log, recent = {}, {}, {}, []
    for g in games:
        for side in ("home", "away"):
            teams[g[side]["tlc"]] = {"name": g[side]["name"], "crest": g[side]["logo"]}
    for g in sorted(played, key=lambda g: g["date"]):
        rows = boxes.get(g["gid"]) or []
        if not rows:
            continue
        date, home, away, key = g["date"][:10], g["home"]["tlc"], g["away"]["tlc"], f"GBL_{int(g['gid'], 16)}"
        team_log.setdefault(home, []).append([date, away, g["hs"], g["as"], "H"])
        team_log.setdefault(away, []).append([date, home, g["as"], g["hs"], "A"])
        recent.append({"id": key, "gc": g["gid"], "date": g["date"], "home": home, "away": away, "hs": g["hs"], "as": g["as"]})
        q = quarters.get(g["gid"])
        if q and sum(q[0]) != g["hs"] and sum(q[1]) == g["hs"]:
            q = [q[1], q[0]]
        set_quarters(team_log, home, away, q)
        for pid, name, team, mins, pts, reb, ast, tpm, *shots in rows:
            opp = away if team == home else home
            pl = players.setdefault(pid, {"n": name, "t": team, "log": []})
            pl["t"] = team
            pl["log"].append([date, opp, "H" if team == home else "A", mins, pts, reb, ast, tpm, *shots])
        keep_result(key, g["date"], g["hs"], g["as"], [(r[0], r[4], r[5], r[6], r[7]) for r in rows], now, q=q)
    print("GBL Spiele", len(games), "gespielt", len(played), "Spieler", len(players))
    open_games = [g for g in games if g["hs"] is None and g["date"]]
    return finish("Stoiximan GBL", "GBL", teams, players, team_log, recent, open_games, now,
                  lambda g: g["date"], lambda g: (g["home"]["tlc"], g["away"]["tlc"]), lambda g: f"GBL_{int(g['gid'], 16)}", lambda g: g["gid"])


# ---------- NCAA (USA College, Männer) über ESPN – nur Teams mit Spielen in den nächsten 2 Tagen ----------
ESPN_C = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball"


def ncaa_box(eid):
    path = f"{CACHE}/ncaa_{eid}.json"
    if os.path.exists(path):
        return json.load(open(path)), True
    s = get(f"{ESPN_C}/summary?event={eid}")
    box = {"players": (s.get("boxscore") or {}).get("players") or []}
    json.dump(box, open(path, "w"))
    return box, False


def build_ncaa(now):
    """Nur alle 3 Std. neu bauen (spart Actions-Minuten), dazwischen den letzten Stand nehmen."""
    path = f"{CACHE}/ncaa_out.json"
    rpath = f"{CACHE}/ncaa_res.json"
    if os.path.exists(path) and os.path.exists(rpath) and time.time() - os.path.getmtime(path) < 3 * 3600 - 300 and not os.environ.get("NCAA_FORCE"):
        print("NCAA: letzter Stand (jünger als 3 Std.)")
        r = json.load(open(rpath))
        RES.update(r.get("games", {})); BOX.update(r.get("box", {}))
        return json.load(open(path))
    out = build_ncaa_now(now)
    json.dump(out, open(path, "w"), separators=(",", ":"))
    json.dump({"games": {k: v for k, v in RES.items() if k.startswith("NCAA_")}, "box": {k: v for k, v in BOX.items() if k.startswith("NCAA_")}}, open(rpath, "w"))
    return out


def build_ncaa_now(now):
    """Gleiches Format wie NBL; Spiel-IDs „NCAA_<espn-id>“. Wegen ~360 Teams nur die Teams der nächsten Spiele."""
    from concurrent.futures import ThreadPoolExecutor
    teams, games, focus = {}, {}, set()

    def code_of(t):
        return (t.get("abbreviation") or t.get("id") or "").upper()

    def remember(t):
        c = code_of(t)
        if c and c not in teams:
            logo = t.get("logo") or ((t.get("logos") or [{}])[0]).get("href")
            teams[c] = {"name": t.get("displayName") or t.get("name") or c, "crest": logo}
        return c

    sc = lambda x: (x.get("score") or {}).get("value") if isinstance(x.get("score"), dict) else x.get("score")
    # 1) Spiele der nächsten 2 Tage (Division I)
    team_ids = {}
    finished = {}  # Spiele der letzten 2 Tage: nur für die Auswertung der Tipps (auch Teams ohne nächstes Spiel)
    for d in range(-2, 3):
        day = (now + dt.timedelta(days=d)).strftime("%Y%m%d")
        try:
            sb = get(f"{ESPN_C}/scoreboard?dates={day}&groups=50&limit=500")
        except Exception as e:  # noqa: BLE001
            print("NCAA Spielplan fehlt", day, e)
            continue
        for e in sb.get("events") or []:
            c = (e.get("competitions") or [{}])[0]
            comp = {x.get("homeAway"): x for x in c.get("competitors") or []}
            if "home" not in comp or "away" not in comp:
                continue
            done = bool(((c.get("status") or e.get("status") or {}).get("type") or {}).get("completed"))
            when = e.get("date") or ""
            try:
                w = dt.datetime.fromisoformat((when[:-1] + ":00Z" if len(when) == 17 else when).replace("Z", "+00:00"))
            except Exception:  # noqa: BLE001
                continue
            if done:
                if w >= now - dt.timedelta(days=2):
                    h, a = remember(comp["home"]["team"]), remember(comp["away"]["team"])
                    finished[e["id"]] = {"id": e["id"], "date": when, "done": True, "home": h, "away": a,
                                         "hs": sc(comp["home"]), "as": sc(comp["away"])}
                continue
            if w > now + dt.timedelta(hours=48) or w < now - dt.timedelta(hours=3):
                continue
            h, a = remember(comp["home"]["team"]), remember(comp["away"]["team"])
            team_ids[h], team_ids[a] = comp["home"]["team"]["id"], comp["away"]["team"]["id"]
            focus |= {h, a}
            games[e["id"]] = {"id": e["id"], "date": when, "done": False, "home": h, "away": a, "hs": None, "as": None}

    # 2) Spielpläne dieser Teams (Ergebnisse der Saison)
    def schedule(code):
        try:
            return code, get(f"{ESPN_C}/teams/{team_ids[code]}/schedule")
        except Exception as e:  # noqa: BLE001
            print("NCAA Spielplan fehlt", code, e)
            return code, {}
    with ThreadPoolExecutor(6) as ex:
        for code, sch in ex.map(schedule, sorted(focus)):
            for e in sch.get("events") or []:
                c = (e.get("competitions") or [{}])[0]
                comp = {x.get("homeAway"): x for x in c.get("competitors") or []}
                if "home" not in comp or "away" not in comp:
                    continue
                done = bool(((c.get("status") or e.get("status") or {}).get("type") or {}).get("completed"))
                if not done:
                    continue
                h, a = remember(comp["home"]["team"]), remember(comp["away"]["team"])
                games[e["id"]] = {"id": e["id"], "date": e.get("date"), "done": True, "home": h, "away": a, "hs": sc(comp["home"]), "as": sc(comp["away"])}

    for gid, g in finished.items():
        games.setdefault(gid, g)

    players, team_log, recent = {}, {}, []
    played = sorted([g for g in games.values() if g["done"]], key=lambda g: g["date"])
    for g in played:
        date, home, away = g["date"][:10], g["home"], g["away"]
        hs = int(float(g["hs"])) if g["hs"] not in (None, "") else None
        as_ = int(float(g["as"])) if g["as"] not in (None, "") else None
        if home in focus:
            team_log.setdefault(home, []).append([date, away, hs, as_, "H"])
        if away in focus:
            team_log.setdefault(away, []).append([date, home, as_, hs, "A"])
        recent.append({"id": f"NCAA_{g['id']}", "gc": g["id"], "date": g["date"], "home": home, "away": away, "hs": hs, "as": as_})
    # 3) Boxscores: je Team die letzten 12 Spiele (zwischengespeichert)
    want = {}
    for code in focus:
        mine = [g for g in played if code in (g["home"], g["away"])][-12:]
        for g in mine:
            want[g["id"]] = g
    for gid in finished:
        want[gid] = games[gid]
    def box(gid):
        try:
            b, cached = ncaa_box(gid)
            return gid, b, cached
        except Exception as e:  # noqa: BLE001
            print("NCAA Boxscore fehlt", gid, e)
            return gid, None, True
    new = 0
    with ThreadPoolExecutor(6) as ex:
        boxes = list(ex.map(box, sorted(want)))
    for gid, b, cached in boxes:
        if b is None:
            continue
        new += 0 if cached else 1
        g = want[gid]
        date, home, away = g["date"][:10], g["home"], g["away"]
        rows = []
        for tb in b["players"]:
            team = code_of(tb.get("team") or {})
            for st in tb.get("statistics") or []:
                lab = st.get("labels") or st.get("names") or []
                ix = {k: i for i, k in enumerate(lab)}
                for a in st.get("athletes") or []:
                    v = a.get("stats") or []
                    if not v or "MIN" not in ix:
                        continue
                    try:
                        mins = float(v[ix["MIN"]] or 0)
                    except ValueError:
                        mins = 0
                    if mins <= 0:
                        continue
                    num = lambda k: int(float(v[ix[k]])) if k in ix and v[ix[k]] not in ("", "-", None) else 0
                    def ma(k):
                        x = str(v[ix[k]]) if k in ix else ""
                        try:
                            m_, a_ = x.split("-")
                            return int(m_), int(a_)
                        except ValueError:
                            return None, None
                    fgm, fga = ma("FG")
                    tpm, tpa = ma("3PT")
                    ftm, fta = ma("FT")
                    tpm = tpm or 0
                    pid = str(a["athlete"]["id"])
                    rows.append((pid, num("PTS"), num("REB"), num("AST"), tpm))
                    if team not in focus:
                        continue
                    opp = away if team == home else home
                    pl = players.setdefault(pid, {"n": a["athlete"].get("displayName"), "t": team, "log": []})
                    pl["t"] = team
                    if not any(r[0] == date and r[1] == opp for r in pl["log"]):
                        pl["log"].append([date, opp, "H" if team == home else "A", mins, num("PTS"), num("REB"), num("AST"), tpm, fgm, fga, tpa, ftm, fta])
        keep_result(f"NCAA_{gid}", g["date"], int(float(g["hs"])) if g["hs"] not in (None, "") else None,
                    int(float(g["as"])) if g["as"] not in (None, "") else None, rows, now, days=2)
    print("NCAA Teams", len(focus), "Spiele offen", sum(1 for g in games.values() if not g["done"]), "Boxscores", len(want), "neu", new, "Spieler", len(players))
    # nur Rotationsspieler (im Schnitt 8+ Minuten) – sonst wird die Datei zu groß
    players = {pid: p for pid, p in players.items() if avg([r[3] for r in p["log"]]) >= 8}
    # nur Teams, die im Spielplan/Log vorkommen
    used = focus | {r[1] for rows in team_log.values() for r in rows}
    return finish("NCAA (USA College)", "NCAA", {k: v for k, v in teams.items() if k in used}, players, team_log,
                  [r for r in recent if r["home"] in focus or r["away"] in focus],
                  [g for g in games.values() if not g["done"]], now, lambda g: g["date"], lambda g: (g["home"], g["away"]), lambda g: f"NCAA_{g['id']}", lambda g: g["id"])


def main():
    now = dt.datetime.now(dt.timezone.utc)
    year = season_year(now)
    out = {"at": int(time.time() * 1000), "comps": {}}
    for comp in COMPS:
        try:
            out["comps"][comp] = build(comp, year, now)
        except Exception as e:  # noqa: BLE001
            print("Fehler", comp, e)
    for key, fn in (("N", build_nbl), ("B", build_bbl), ("I", build_lba), ("G", build_gbl), ("C", build_ncaa)):
        try:
            out["comps"][key] = fn(now)
        except Exception as e:  # noqa: BLE001
            print("Fehler", key, e)
    # Kleine Ergebnisliste für die Auswertung der Tipps (NBL/BBL): letzte 5 Tage
    out_res = {"at": out["at"], "games": RES, "box": BOX}
    json.dump(out_res, open("bbint-results.json", "w"), separators=(",", ":"))
    # NCAA ist groß (viele Teams) – eigener Speicher-Schlüssel, die App lädt es nur bei Bedarf dazu
    ncaa = out["comps"].pop("C", None)
    json.dump(ncaa or {}, open("ncaa.json", "w"), separators=(",", ":"))
    json.dump(out, open("bbeu.json", "w"), separators=(",", ":"))
    print("NCAA-Größe:", os.path.getsize("ncaa.json"), "Bytes")
    print("Größe:", os.path.getsize("bbeu.json"), "Bytes;",
          {c: (len(v["upcoming"]), len(v["players"])) for c, v in out["comps"].items()})


if __name__ == "__main__":
    main()
