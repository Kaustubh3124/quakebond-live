"""Second set of strong-motion records: the Indian Ground Motion flat-file of Sharma, Mannu & Bora (2025, Seismica 4(2),
doi 10.26443/seismica.v4i2.1620; data doi 10.6084/m9.figshare.29530823, version 1). It holds peaks that the authors
computed from records of the Indian networks (PESMOS, NCS), of a Japanese-Nepali array in Kathmandu and of COSMOS.

This script keeps the peaks and takes everything about the earthquakes (origin, depth, magnitude, mechanism, fault)
from the U.S. Geological Survey, so that both sets of records are treated alike. scripts/station_vs30.py adds the soil.
docs/protocol-indian-records.md states the rules, which were written before any model was compared with these records.

Writes data/indian_records.json, in the layout of data/strong_motion.json.
Needs `pip install openpyxl` and 150 MB of download. Run: python3 scripts/indian_records.py [folder for downloads]
"""
import hashlib, json, math, os, re, sys, time, urllib.error, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", ".cache")
XLSX, MD5 = "https://ndownloader.figshare.com/files/56134274", "a725aeb84ddbc3f9fcbfdeea0b13f036"
FDSN = "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson"
RMAX, MMIN = 400, 4.5  # km and catalogue magnitude, as in scripts/fetch_strong_motion.mjs


def get(url, name=None):
    """Download once; later runs read the copy in the cache folder."""
    path = os.path.join(CACHE, name or hashlib.md5(url.encode()).hexdigest())
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        for i in range(5):
            try:
                with urllib.request.urlopen(url, timeout=120) as r:
                    body = r.read()
                break
            except urllib.error.HTTPError as e:
                if e.code in (204, 404):
                    body = b""
                    break
                if i == 4:
                    raise
            except OSError:
                if i == 4:
                    raise
            time.sleep(2 ** i)
        with open(path + ".part", "wb") as f:
            f.write(body)
        os.replace(path + ".part", path)
    with open(path, "rb") as f:
        return f.read()


def km(la1, lo1, la2, lo2):
    a, b, c, d = map(math.radians, (la1, lo1, la2, lo2))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 2 * 6371 * math.asin(min(1, math.sqrt(h)))


# ---------------------------------------------------------------- magnitude and distance, as in js/hazard.js
def mw(m, kind):
    """Moment magnitude from a USGS magnitude: own fit for mb, Scordilis (2006) for Ms."""
    k = (kind or "").lower()[:2]
    return round(1.024 * m + 0.052 if k == "mb" else (0.67 * m + 2.07 if m <= 6.1 else 0.99 * m + 0.08) if k == "ms" else m, 2)


half_width = lambda m: 10 ** (-1.01 + 0.32 * m) * math.sqrt(0.5) / 2


def rupture_distances(repi, m, depth):
    """Rjb and Rrup for a rupture of unknown strike (Wells & Coppersmith 1994): mean over four strikes, 45 degree dip."""
    hl, rjb = 10 ** (-2.44 + 0.59 * m) / 2, 0.0
    for t in (0, 45, 90, 135):
        rjb += math.hypot(max(0, abs(repi * math.cos(math.radians(t))) - hl), max(0, abs(repi * math.sin(math.radians(t))) - half_width(m))) / 4
    return rjb, math.hypot(rjb, max(0, depth - half_width(m)))


# ---------------------------------------------------------------- the flat-file
def read_flatfile():
    from openpyxl import load_workbook
    body = get(XLSX, "IGM_Flat-file.xlsx")
    assert hashlib.md5(body).hexdigest() == MD5, "the flat-file has changed since version 1"
    rows = load_workbook(os.path.join(CACHE, "IGM_Flat-file.xlsx"), read_only=True, data_only=True)["PGA_SA"].iter_rows(values_only=True)
    head = [re.sub(r"\s+", " ", str(c)).strip() for c in next(rows)]
    out = []
    for r in rows:
        q = dict(zip(head, r))
        if q["Record_Id"] in (None, ""):
            continue
        text = lambda k: str(q[k] or "").strip()
        num = lambda k: float(re.match(r"-?[\d.]+", text(k)).group())  # one latitude reads "25.5168N"
        # NCS gives the origin time (UTC) in the name of the record; the date columns mix day and month
        m = re.match(r"(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)-", text("Eqk_Name"))
        md, hm = int(q["MODY"]), int(q["HRMN"])
        t = datetime(*map(int, m.groups())) if m else datetime(int(q["Year"]), md // 100, md % 100, hm // 100, hm % 100)
        out.append(dict(id=int(q["Record_Id"]), quake=int(q["Event_Id"]), t=t.replace(tzinfo=timezone.utc), net=text("Network"), code=text("Stn_code") or text("Stn_Id"), name=text("Stn_Name"),
                        elat=num("Eqk_Lat"), elon=num("Eqk _Long"), slat=num("Stn_Lat"), slon=num("Stn_Long"), depth=num("Depth(km)"), mag=num("Moment_Mag"),
                        repi=num("Epi_Dist(km)"), given=num("Given_PGA(g)"), gm=num("PGA_GeoMean(g)"), cls=text("Network_Site_class"), hc=num("High_Cut")))
    return out


# ---------------------------------------------------------------- the earthquakes, from the USGS
def match(q):
    """The USGS earthquake within two minutes and 200 km of the listed origin; the closest one if there are several."""
    a, b = q["t"] - timedelta(seconds=120), q["t"] + timedelta(seconds=180)  # listed to the minute
    f = json.loads(get(f"{FDSN}&starttime={a:%Y-%m-%dT%H:%M:%S}&endtime={b:%Y-%m-%dT%H:%M:%S}&minlatitude={q['elat'] - 2:.2f}&maxlatitude={q['elat'] + 2:.2f}&minlongitude={q['elon'] - 2.3:.2f}&maxlongitude={q['elon'] + 2.3:.2f}&minmagnitude=3") or b'{"features":[]}')["features"]
    f = [(km(q["elat"], q["elon"], e["geometry"]["coordinates"][1], e["geometry"]["coordinates"][0]), e) for e in f]
    f = sorted((d, e["id"], e) for d, e in f if d <= 200)
    return f[0][2] if f else None


def describe(e):
    """Origin, magnitude, rake and finite fault, as in scripts/fetch_strong_motion.mjs."""
    d = json.loads(get(e["properties"]["detail"]))
    prods, (lon, lat, depth) = d["properties"]["products"], d["geometry"]["coordinates"]
    rake = None
    for k in ("moment-tensor", "focal-mechanism"):
        for m in prods.get(k, []):
            v = m["properties"].get("nodal-plane-1-rake")
            if rake is None and v not in (None, "", "null"):
                rake = float(v)
    maps, fault = prods.get("shakemap", []), None
    for m in maps:
        url = m["contents"].get("download/rupture.json", {}).get("url")
        if url:
            for g in json.loads(get(url) or b'{"features":[]}')["features"]:
                if g["geometry"]["type"] == "MultiPolygon":
                    fault = [[p[:3] for p in ring] for poly in g["geometry"]["coordinates"] for ring in poly]
            if fault:
                break
    p = d["properties"]
    meta = dict(mag=p["mag"], magType=p["magType"], depth=depth, lat=lat, lon=lon, time=datetime.fromtimestamp(p["time"] / 1000, timezone.utc).strftime("%Y-%m-%d"), place=p["place"], rake=rake)
    return meta, fault


# ---------------------------------------------------------------- distances to a finite fault
def fault_distances(rings, slat, slon):
    """Shortest distance to the fault (Rrup) and to its surface projection (Rjb): the fault is cut into a fine mesh."""
    cs = math.cos(math.radians(slat))
    xyz = lambda p: ((p[0] - slon) * 111.195 * cs, (p[1] - slat) * 111.195, p[2] if len(p) > 2 else 0.0)
    rjb = rrup = 1e9
    for ring in rings:
        p = [xyz(q) for q in ring[:-1]]
        half = len(p) // 2  # ShakeMap lists the top edge, then the bottom edge backwards
        for i in range(half - 1):
            a, b, c, d = p[i], p[i + 1], p[-2 - i], p[-1 - i]
            for u in range(41):
                for v in range(41):
                    s, w = u / 40, v / 40
                    x, y, z = ((1 - w) * ((1 - s) * a[k] + s * b[k]) + w * ((1 - s) * d[k] + s * c[k]) for k in range(3))
                    rjb, rrup = min(rjb, math.hypot(x, y)), min(rrup, math.sqrt(x * x + y * y + z * z))
    return rjb, rrup


def main():
    rows, drop = read_flatfile(), defaultdict(list)
    total = len(rows)

    # 1. Older records from COSMOS: in version 1 of the file their computed peaks belong to other stations and the station
    #    coordinates are degrees and minutes read as decimals (see `cosmos` in the output). The first set holds these records.
    cosmos = [r for r in rows if r["net"] == "COSMOS"]
    rows = [r for r in rows if r["net"] != "COSMOS"]
    for r in rows:  # one station has latitude and longitude exchanged
        if km(r["elat"], r["elon"], r["slat"], r["slon"]) > 1000 and km(r["elat"], r["elon"], r["slon"], r["slat"]) < 600:
            r["slat"], r["slon"] = r["slon"], r["slat"]
            drop["repaired: station coordinates exchanged"].append(r["id"])

    # 2. Station positions. One code at places 2 to 50 km apart is one station with a typing error in some records: keep
    #    the place listed most often. (Places farther apart are different stations that share a code.) Two stations of
    #    one earthquake at exactly the same place: one of them must be wrong, and nobody can tell which.
    places, wrong = Counter((r["net"], r["code"].upper(), round(r["slat"], 2), round(r["slon"], 2)) for r in rows), set()
    for r in rows:
        me = (r["net"], r["code"].upper(), round(r["slat"], 2), round(r["slon"], 2))
        rivals = [n for p, n in places.items() if p[:2] == me[:2] and 2 < km(p[2], p[3], me[2], me[3]) < 50]
        if rivals and max(rivals) >= places[me]:
            wrong.add(r["id"])
            drop["station listed at two places, less common place"].append(r["id"])
        elif any(q is not r and q["quake"] == r["quake"] and q["code"] != r["code"] and (q["slat"], q["slon"]) == (r["slat"], r["slon"]) for q in rows):
            wrong.add(r["id"])
            drop["two stations at one place"].append(r["id"])
    rows = [r for r in rows if r["id"] not in wrong]

    # 3. The same record listed twice, for one earthquake or for two
    seen, once = {}, []
    for r in rows:
        k = (r["quake"], r["code"], r["gm"])
        if k in seen:
            drop["listed twice"].append(r["id"])
        else:
            seen[k] = 1
            once.append(r)
    peaks = Counter((r["net"], r["gm"], r["given"]) for r in once)
    rows = []
    for r in once:
        if peaks[(r["net"], r["gm"], r["given"])] > 1:
            drop["same peak at two places or in two earthquakes"].append(r["id"])
        else:  # 4. Doubtful: the authors' peak and the peak the network reports differ by more than a factor of two
            r["doubt"] = abs(math.log(r["gm"] / r["given"])) > math.log(2)
            rows.append(r)

    # 5. The earthquake in the USGS catalogue
    first = {}
    for r in rows:
        first.setdefault(r["quake"], r)
    with ThreadPoolExecutor(6) as ex:
        found = dict(zip(first, ex.map(match, first.values())))
        ids = {e["id"]: e for e in found.values() if e and e["properties"]["mag"] >= MMIN}
        about = dict(zip(ids, ex.map(describe, ids.values())))
    keep = []
    for r in rows:
        e = found[r["quake"]]
        if not e:
            drop["earthquake not in the USGS catalogue"].append(r["id"])
        elif e["id"] not in about:
            drop["smaller than M4.5 in the USGS catalogue"].append(r["id"])
        else:
            r["ev"] = e["id"]
            keep.append(r)

    # 6. Drop what the first set already has: the same earthquake at a station within 3 km
    sm = json.load(open(os.path.join(ROOT, "strong_motion.json")))
    have, both, recs = defaultdict(list), [], []
    for q in sm["records"]:
        have[q["ev"]].append(q)
    for r in keep:
        meta, fault = about[r["ev"]]
        repi = km(meta["lat"], meta["lon"], r["slat"], r["slon"])
        twin = min(have[r["ev"]], key=lambda q: km(q["slat"], q["slon"], r["slat"], r["slon"]), default=None)
        if twin and km(twin["slat"], twin["slon"], r["slat"], r["slon"]) < 3:
            if not r["doubt"]:
                both.append(dict(ev=r["ev"], sta=twin["sta"], usgs=twin["gm"] if twin["nc"] >= 2 else round(twin["pga"] / 1.1, 6), reported=round(r["given"], 6), computed=round(r["gm"], 6), cls=r["cls"], vs30=twin["vs30"]))
            drop["already in the first set"].append(r["id"])
            continue
        q = dict(ev=r["ev"], sta=f"{ {'PESMOS': 'PESMOS', 'NCS': 'NCS', 'Gorkha': 'KTM'}[r['net']]}.{r['code']}", slat=round(r["slat"], 4), slon=round(r["slon"], 4), repi=round(repi, 1), rhypo=round(math.hypot(repi, meta["depth"]), 1))
        rjb, rrup = fault_distances(fault, r["slat"], r["slon"]) if fault else rupture_distances(repi, mw(meta["mag"], meta["magType"]), meta["depth"])
        q.update(rjb=round(rjb, 1), rrup=round(rrup, 1))
        # `pga` is the peak that the network reports for one horizontal component, `filtered` the geometric mean of both
        # components that the authors computed after filtering
        q.update(pga=float(f"{r['given']:.4g}"), filtered=float(f"{r['gm']:.4g}"), name=r["name"], cls=r["cls"], hc=r["hc"], own=dict(repi=round(r["repi"], 1), depth=r["depth"], mag=r["mag"]), id=r["id"])
        if r["doubt"]:
            q["doubt"] = 1
        near = next((p for p in recs if p["ev"] == q["ev"] and "doubt" not in p and "doubt" not in q and km(p["slat"], p["slon"], q["slat"], q["slon"]) < 1), None)
        if repi > RMAX:
            drop["beyond 400 km"].append(r["id"])
        elif near:  # instruments within 1 km count as one observation, as in the first set
            near.update({k: float(f"{math.sqrt(near[k] * q[k]):.4g}") for k in ("pga", "filtered")})
            drop["merged with an instrument within 1 km"].append(r["id"])
        else:
            recs.append(q)

    # The COSMOS part. (a) Rank correlation of computed and reported peaks within each earthquake. (b) Distance from the
    # listed station to the nearest station of the first set, with the coordinates as listed and read as degrees.minutes.
    # (c) Scatter of both peaks against the first set, at stations that agree within 3 km.
    rank = lambda v: [sorted(v).index(x) for x in v]
    mean = lambda v: sum(v) / len(v)
    sd = lambda v: math.sqrt(mean([(x - mean(v)) ** 2 for x in v]))
    corr = lambda a, b: mean([(x - mean(a)) * (y - mean(b)) for x, y in zip(a, b)]) / (sd(a) * sd(b))
    minutes = lambda x: math.floor(x) + round((x - math.floor(x)) * 100, 3) / 60
    groups = defaultdict(list)
    for r in cosmos:
        groups[r["quake"]].append(r)
    near, pairs = dict(listed=[], minutes=[]), []
    for r in cosmos:
        for eid, e in sm["events"].items():
            if abs((datetime.fromisoformat(e["time"]) - datetime(*r["t"].timetuple()[:3])).days) <= 1 and km(e["lat"], e["lon"], r["elat"], r["elon"]) < 150:
                for k, f in (("listed", float), ("minutes", minutes)):
                    d, q = min(((km(q["slat"], q["slon"], f(r["slat"]), f(r["slon"])), q) for q in have[eid]), key=lambda x: x[0])
                    near[k].append(d)
                    if k == "minutes" and d < 3:
                        pairs.append((math.log(r["given"] / q["gm"]), math.log(r["gm"] / q["gm"])))
    ck = dict(records=len(cosmos), quakes=len(groups), overTwo=sum(abs(math.log(r["gm"] / r["given"])) > math.log(2) for r in cosmos),
              rankCorrelation={str(g[0]["t"].date()): round(corr(rank([r["gm"] for r in g]), rank([r["given"] for r in g])), 2) for g in groups.values() if len(g) >= 5},
              stations={k: dict(n=len(v), medianKm=round(sorted(v)[len(v) // 2], 1), within3km=sum(d < 3 for d in v)) for k, v in near.items()},
              againstFirstSet=dict(n=len(pairs), reportedSd=round(sd([a for a, _ in pairs]), 2), computedSd=round(sd([b for _, b in pairs]), 2)))

    evs = sorted({r["ev"] for r in recs}, key=lambda i: (about[i][0]["time"], i))
    recs.sort(key=lambda r: (evs.index(r["ev"]), r["repi"], r["id"]))
    good = [r for r in recs if "doubt" not in r]
    out = dict(source="Sharma, Mannu & Bora (2025), doi 10.6084/m9.figshare.29530823 version 1; earthquakes from the U.S. Geological Survey", listed=total, rmaxKm=RMAX, nEvents=len(evs), nRecords=len(recs), nDoubtful=len(recs) - len(good), dropped={k: len(v) for k, v in drop.items()}, droppedIds=dict(drop), cosmos=ck, bothSets={k: dict(mean=round(mean(v), 3), sd=round(sd(v), 3)) for k in ("reported", "computed") for v in [[math.log(o[k] / o["usgs"]) for o in both]]}, overlap=both, events={i: about[i][0] | dict(finite=bool(about[i][1])) for i in evs}, records=recs)
    json.dump(out, open(os.path.join(ROOT, "indian_records.json"), "w"), separators=(",", ":"))
    print(total, "rows,", len(recs), "new records from", len(evs), "earthquakes,", len(recs) - len(good), "of them doubtful;", {k: len(v) for k, v in drop.items()})
    print("COSMOS:", ck)
    print(len(both), "records in both sets, ln(peak / first set):", out["bothSets"])


if __name__ == "__main__":
    main()
