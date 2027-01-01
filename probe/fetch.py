import urllib.request, json, datetime, concurrent.futures as cf
UA="Mozilla/5.0"
B="https://site.api.espn.com/apis/site/v2/sports/basketball/nba"
def get(u):
    for _ in range(3):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":UA}),timeout=25))
        except Exception as e: err=e
    print("ERR",u,err); return None
d=datetime.date(2026,10,15); end=datetime.date.today()-datetime.timedelta(days=1); evs=[]
while d<=end:
    j=get(f"{B}/scoreboard?dates={d:%Y%m%d}")
    for e in (j or {}).get("events",[]):
        if e.get("status",{}).get("type",{}).get("completed") and e.get("season",{}).get("type")==2 or (e.get("status",{}).get("type",{}).get("completed") and e.get("season",{}).get("type") in (2,)):
            evs.append((e["id"],e["date"]))
    d+=datetime.timedelta(days=1)
print("games",len(evs))
def one(ev):
    eid,date=ev; j=get(f"{B}/summary?event={eid}")
    if not j: return None
    comp=j.get("header",{}).get("competitions",[{}])[0]
    ha={c["team"]["abbreviation"]:c.get("homeAway") for c in comp.get("competitors",[])}
    sc={c["team"]["abbreviation"]:int(c.get("score") or 0) for c in comp.get("competitors",[])}
    rows=[]
    for t in j.get("boxscore",{}).get("players",[]):
        ab=t["team"]["abbreviation"]
        for s in t.get("statistics",[])[:1]:
            keys=s.get("keys") or s.get("labels")
            for a in s.get("athletes",[]):
                st=dict(zip(keys,a.get("stats",[])))
                rows.append({"id":a["athlete"]["id"],"n":a["athlete"].get("displayName"),"pos":a["athlete"].get("position",{}).get("abbreviation"),"t":ab,"st":a.get("starter",False),"dnp":a.get("didNotPlay",False),"r":a.get("reason"),"s":st})
    return {"id":eid,"date":date,"ha":ha,"sc":sc,"p":rows}
out=[]
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(one,evs):
        if r: out.append(r)
json.dump(out,open("nba_box.json","w"))
print("saved",len(out)); print(json.dumps(out[0]["p"][0])[:400])
