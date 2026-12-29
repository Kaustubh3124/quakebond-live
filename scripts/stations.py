"""How many strong-motion stations are there in the nine cities of the bond book? Counts the stations that have published at least
one recording: those of the Indian flat-file (Sharma, Mannu & Bora 2025; networks PESMOS and NCS) and of the station lists of the
U.S. Geological Survey (data/strong_motion.json). Networks may run more stations than these. Stations within 1 km of each other
count once. Writes data/stations.json. Needs openpyxl. Run: python3 scripts/stations.py [folder with downloads]
"""
import json, os, re
from collections import Counter
from indian_records import ROOT, km, read_flatfile

cities = re.findall(r"id: '(\w+)', city: '([^']+)', lat: ([\d.]+), lon: ([\d.]+)", open(os.path.join(ROOT, "..", "js", "engine.js")).read())
usgs = {r["sta"]: (r["sta"], r["slat"], r["slon"]) for r in json.load(open(os.path.join(ROOT, "strong_motion.json")))["records"]}
listed = {}
for r in read_flatfile():
    if r["net"] in ("PESMOS", "NCS"):  # COSMOS coordinates are misread there
        listed.setdefault((r["net"], r["code"]), []).append((r["net"] + " " + (r["name"] or r["code"]), r["slat"], r["slon"]))
flat = {k: Counter(v).most_common(1)[0][0] for k, v in listed.items()}  # some stations are listed at two places: take the usual one
found, rows = list(flat.values()) + list(usgs.values()), []
for i, city, lat, lon in cities:
    near, one = sorted((km(float(lat), float(lon), la, lo), name, la, lo) for name, la, lo in found), []
    for d, name, la, lo in near:
        if d <= 50 and not any(km(la, lo, q[2], q[3]) < 1 for q in one):
            one.append((d, name, la, lo))
    rows.append(dict(id=i, city=city, within10=sum(q[0] <= 10 for q in one), within25=sum(q[0] <= 25 for q in one), within50=len(one), nearest=[one[0][1], round(one[0][0], 1)] if one else None))
json.dump(dict(stations=len(found), rows=rows), open(os.path.join(ROOT, "stations.json"), "w"), separators=(",", ":"))
for r in rows:
    print(r)
