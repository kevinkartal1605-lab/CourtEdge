import json, re, urllib.request, sys
def page(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (CourtEdge)", "Accept": "text/html"})
    html = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "ignore")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    return (json.loads(m.group(1)) if m else {}), html
def walk(o, p="", out=None):
    out = [] if out is None else out
    if isinstance(o, dict):
        for k, v in o.items():
            q = f"{p}.{k}"
            if re.search(r"quarter|period|viertel|partial|parzial|q[1-4]|score", k, re.I):
                out.append((q, json.dumps(v)[:220]))
            walk(v, q, out)
    elif isinstance(o, list):
        for i, v in enumerate(o[:3]): walk(v, f"{p}[{i}]", out)
    return out
for url in sys.argv[1:]:
    try:
        d, html = page(url)
        print("=====", url, "len", len(html))
        for q, v in walk(d)[:40]: print(q, "=", v)
        for pat in ["quarter", "Quarter", "period", "parzial", "Viertel"]:
            i = html.find(pat); print(pat, i, html[max(0,i-80):i+120].replace("\n"," ") if i>=0 else "")
    except Exception as e:
        print("ERR", url, e)
