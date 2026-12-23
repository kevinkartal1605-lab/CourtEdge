"""
BB EU – Euroleague und Eurocup aus der offiziellen (kostenlosen) Euroleague-Schnittstelle.

Baut eine kompakte Datei für die App (KV-Schlüssel „bbeu-data“):
  comps.E / comps.U = {
    name, season,
    teams:    { CODE: { name, crest } },
    upcoming: [ { id, gc, date, home, away, projHome, projAway, players: { home: [pid…], away: [pid…] } } ]   (nächste 8 Tage)
    recent:   [ { id, gc, date, home, away, hs, as } ]                                                          (letzte 12 Ergebnisse)
    players:  { pid: { n, t, log: [[datum, gegner, H/A, min, pts, reb, ast, 3pm], …15], proj: {…} } }
    teamLog:  { CODE: [[datum, gegner, erzielt, kassiert], …15] }
  }
Boxscores beendeter Spiele werden im Ordner .cache/bbeu zwischengespeichert (actions/cache),
damit nur neue Spiele abgerufen werden.
"""
import datetime as dt
import json
import os
import statistics
import time
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (CourtEdge)"}
CACHE = ".cache/bbeu"
COMPS = {"E": "Euroleague", "U": "Eurocup"}
os.makedirs(CACHE, exist_ok=True)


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
        team_log.setdefault(home, []).append([date, away, hs, as_])
        team_log.setdefault(away, []).append([date, home, as_, hs])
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
                                  int(p.get("Assistances") or 0), int(p.get("FieldGoalsMade3") or 0)])
    print(season, "gespielt", len(played), "neue Boxscores", new, "Spieler", len(players))

    # neueste zuerst, 15 Spiele
    for pl in players.values():
        pl["log"] = sorted(pl["log"], key=lambda r: r[0], reverse=True)[:15]
        cols = list(zip(*pl["log"])) if pl["log"] else [[]] * 8
        pts, reb, ast, tpm, mins = list(cols[4]), list(cols[5]), list(cols[6]), list(cols[7]), list(cols[3])
        pl["proj"] = {
            "pts": round(blend(pts), 1), "reb": round(blend(reb), 1), "ast": round(blend(ast), 1), "tpm": round(blend(tpm), 2),
            "min": round(avg(mins[:5]), 1), "minSeason": round(avg(mins), 1),
            "sdPts": round(max(3.0, statistics.pstdev(pts) if len(pts) > 1 else 3.0), 1),
            "sdReb": round(max(1.2, statistics.pstdev(reb) if len(reb) > 1 else 1.2), 1),
            "sdAst": round(max(1.2, statistics.pstdev(ast) if len(ast) > 1 else 1.2), 1),
            "games": len(pts),
        }
    for code in team_log:
        team_log[code] = sorted(team_log[code], key=lambda r: r[0], reverse=True)[:15]

    def team_proj(code, opp, home):
        mine = team_log.get(code, [])[:10]
        theirs = team_log.get(opp, [])[:10]
        scored = avg([r[2] for r in mine if r[2] is not None]) or 80
        allowed = avg([r[3] for r in theirs if r[3] is not None]) or 80
        return round((scored + allowed) / 2 + (1.5 if home else -1.5), 1)

    horizon = now + dt.timedelta(days=8)
    for g in sorted([g for g in games if not g.get("played")], key=lambda g: g.get("utcDate") or g.get("date")):
        when = dt.datetime.fromisoformat((g.get("utcDate") or g.get("date")).replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=dt.timezone.utc)
        if when < now - dt.timedelta(hours=3) or when > horizon:
            continue
        home, away = g["local"]["club"]["code"], g["road"]["club"]["code"]

        def roster(code):
            last_dates = {r[0] for r in team_log.get(code, [])[:6]}
            ids = [pid for pid, p in players.items() if p["t"] == code and any(r[0] in last_dates for r in p["log"][:6])]
            return sorted(ids, key=lambda pid: -players[pid]["proj"]["min"])

        upcoming.append({
            "id": f"{season}_{g['gameCode']}", "gc": g["gameCode"], "date": g.get("utcDate"), "round": g.get("round"),
            "home": home, "away": away, "projHome": team_proj(home, away, True), "projAway": team_proj(away, home, False),
            "players": {"home": roster(home), "away": roster(away)},
        })

    # Nur Spieler behalten, die in anstehenden Spielen dabei sind (hält die Datei klein)
    keep = {pid for u in upcoming for side in ("home", "away") for pid in u["players"][side]}
    return {
        "name": COMPS[comp], "season": season, "teams": teams, "upcoming": upcoming,
        "recent": recent[-12:][::-1],
        "players": {pid: p for pid, p in players.items() if pid in keep},
        "teamLog": team_log,
    }


def main():
    now = dt.datetime.now(dt.timezone.utc)
    year = season_year(now)
    out = {"at": int(time.time() * 1000), "comps": {}}
    for comp in COMPS:
        try:
            out["comps"][comp] = build(comp, year, now)
        except Exception as e:  # noqa: BLE001
            print("Fehler", comp, e)
    json.dump(out, open("bbeu.json", "w"), separators=(",", ":"))
    print("Größe:", os.path.getsize("bbeu.json"), "Bytes;",
          {c: (len(v["upcoming"]), len(v["players"])) for c, v in out["comps"].items()})


if __name__ == "__main__":
    main()
