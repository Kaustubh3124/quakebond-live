#!/usr/bin/env python3
"""Rebuild data/catalogue.csv: a compact snapshot of the USGS catalogue for the
India-Himalaya region. `mag` is moment magnitude; mb and Ms are converted and the
published value is kept in m0 / mt. Mw>=5.0 since 1975 and M>=6.0 since 1900 drive
the hazard model; M>=4.5 for the last six years is kept for the live event views.
The browser tops this up live. Standard library only: a weekly GitHub Action runs it."""
import csv, io, sys, urllib.request, urllib.parse, datetime as dt
from concurrent.futures import ThreadPoolExecutor

BBOX = dict(minlatitude=5, maxlatitude=40, minlongitude=60, maxlongitude=100)
URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
# Same conversion as js/hazard.js toMw(); a unit test compares the two.
MB_MW = (1.024, 0.052)

def to_mw(m, kind):
    k = (kind or "").lower()
    if k.startswith("mb"): return MB_MW[0] * m + MB_MW[1]
    if k.startswith("ms"): return 0.67 * m + 2.07 if m <= 6.1 else 0.99 * m + 0.08  # Scordilis (2006)
    return m

def fetch(start, minmag, end=None):
    q = dict(format="csv", starttime=start, minmagnitude=minmag, orderby="time-asc", **BBOX)
    if end: q["endtime"] = end
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=120) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode())))

def main(out="data/catalogue.csv"):
    six = (dt.date.today() - dt.timedelta(days=6 * 365)).isoformat()
    parts = [("1900-01-01", 6.0, "1975-01-01"), ("1975-01-01", 4.7, "1995-01-01"), ("1995-01-01", 4.7, "2008-01-01"), ("2008-01-01", 4.7, six), (six, 4.5, None)]
    with ThreadPoolExecutor(3) as ex:
        got = list(ex.map(lambda p: fetch(*p), parts))
    rows = {r["id"]: r for g in got for r in g}
    n = 0
    with open(out, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "time", "lat", "lon", "depth", "mag", "place", "m0", "mt"])
        for r in sorted(rows.values(), key=lambda r: r["time"]):
            if r["type"] != "earthquake" or not r["mag"]:
                continue
            m0, mt = float(r["mag"]), (r["magType"] or "").lower()
            mw = round(to_mw(m0, mt), 2)
            if mw < 5.0 and r["time"] < six:
                continue
            t = int(dt.datetime.fromisoformat(r["time"].replace("Z", "+00:00")).timestamp() * 1000)
            w.writerow([r["id"], t, round(float(r["latitude"]), 3), round(float(r["longitude"]), 3),
                        round(float(r["depth"] or 10), 1), mw, r["place"], round(m0, 2), mt])
            n += 1
    print(f"wrote {n} events to {out}", file=sys.stderr)

if __name__ == "__main__":
    main(*sys.argv[1:])
