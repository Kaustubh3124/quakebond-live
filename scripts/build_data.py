#!/usr/bin/env python3
"""Rebuild data/catalogue.csv: a compact snapshot of the USGS catalogue for the
India-Himalaya region. M>=5.0 since 1975 drives the hazard model; M>=4.5 for the
last six years is kept for the live event views. The browser tops this up live."""
import csv, io, json, sys, urllib.request, urllib.parse, datetime as dt

BBOX = dict(minlatitude=5, maxlatitude=40, minlongitude=60, maxlongitude=100)
URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"

def fetch(start, minmag, end=None):
    q = dict(format="csv", starttime=start, minmagnitude=minmag, orderby="time-asc", **BBOX)
    if end: q["endtime"] = end
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=120) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode())))

def main(out="data/catalogue.csv"):
    six = (dt.date.today() - dt.timedelta(days=6 * 365)).isoformat()
    rows = {r["id"]: r for r in fetch("1975-01-01", 5.0, six)}
    rows.update({r["id"]: r for r in fetch(six, 4.5)})
    events = sorted(rows.values(), key=lambda r: r["time"])
    with open(out, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "time", "lat", "lon", "depth", "mag", "place"])
        for r in events:
            if r["type"] != "earthquake" or not r["mag"]:
                continue
            t = int(dt.datetime.fromisoformat(r["time"].replace("Z", "+00:00")).timestamp() * 1000)
            w.writerow([r["id"], t, round(float(r["latitude"]), 3), round(float(r["longitude"]), 3),
                        round(float(r["depth"] or 10), 1), round(float(r["mag"]), 1), r["place"]])
    print(f"wrote {len(events)} events to {out}", file=sys.stderr)

if __name__ == "__main__":
    main(*sys.argv[1:])
