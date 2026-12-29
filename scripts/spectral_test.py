"""Sharma et al. (2009) publish spectral accelerations from 0.04 to 2.5 s but no peak ground acceleration (PGA). OpenQuake, and
therefore this project, takes PGA as their value at 0.04 s. This script tests the model on its own quantities instead: spectral
accelerations at the central records of the paper (data/central_records.csv), from the U.S. Geological Survey's station lists for
the first set (0.3 and 1.0 s only) and from the Indian flat-file for the second. The records are corrected to rock with the soil
term of Boore et al. (2014) at each period. Abrahamson et al. (2014) is shown next to it.
Writes data/spectral_test.json. Needs openquake.engine and openpyxl.
Run: python3 scripts/spectral_test.py [folder with downloads]
"""
import csv, json, math, os, re, sys
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from gmpe_candidates import G, contexts, version
from indian_records import CACHE, ROOT, get
from openquake.hazardlib.imt import from_string

PERIODS = [0.04, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 1.0, 1.5, 2.0, 2.5]  # of the 13 periods of Sharma et al., those in the flat-file

def first_set():
    """Geometric mean of the horizontal spectral accelerations in ShakeMap's station lists, in g."""
    f, out = json.load(open(os.path.join(ROOT, "strong_motion.json"))), {}
    def one(eid):
        d = json.loads(get(f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventid={eid}"))
        src, code = f["events"][eid]["map"].split("/")
        maps = d["properties"]["products"]["shakemap"]
        m = next((m for m in maps if m["source"] == src and m["code"] == code), maps[0])
        return eid, json.loads(get(m["contents"]["download/stationlist.json"]["url"]))["features"]
    with ThreadPoolExecutor(8) as pool:
        for eid, stations in pool.map(one, f["events"]):
            for s in stations:
                p, v = s["properties"], {}
                if p.get("station_type") != "seismic":
                    continue
                for c in p.get("channels") or []:
                    if re.search(r"Z$|^Z|V$|UP", c["name"], re.I):
                        continue
                    for a in c["amplitudes"]:
                        t = re.match(r"sa\((0\.3|1\.0)\)$", a["name"])
                        if t and a["value"] not in (None, "null") and float(a["value"]) > 0 and str(a["flag"]) in ("0", ""):
                            v.setdefault(float(t[1]), []).append(math.log(float(a["value"]) / 100))
                out[eid, f"{p['network']}.{p['code']}"] = {t: sum(x) / len(x) for t, x in v.items() if len(x) >= 2}
    return out

def second_set():
    """Spectral accelerations of the flat-file (geometric mean, in g) and its PGA from the same processed record, by record number."""
    from openpyxl import load_workbook
    get("https://ndownloader.figshare.com/files/56134274", "IGM_Flat-file.xlsx")
    rows = load_workbook(os.path.join(CACHE, "IGM_Flat-file.xlsx"), read_only=True, data_only=True)["PGA_SA"].iter_rows(values_only=True)
    head, out = [re.sub(r"\s+", " ", str(c)).strip() for c in next(rows)], {}
    for r in rows:
        q = dict(zip(head, r))
        if q["Record_Id"] not in (None, ""):
            out[int(q["Record_Id"])] = {**{t: math.log(float(q[f"T_{t:g}" if t != 1 and t != 2 else f"T_{t:.1f}"])) for t in PERIODS}, "pga": math.log(float(q["PGA_GeoMean(g)"]))}
    return out

def predict(cls, ctx, imts, rock=None):
    c = ctx.copy()
    if rock:
        c["vs30"] = rock
    if cls.startswith("Abrahamson"):
        c["z1pt0"] = -1
    mean, gsim = np.zeros((len(imts), len(c))), G[cls]()
    for m in np.unique(c["mag"]):
        ix = np.flatnonzero(c["mag"] == m)
        out = [np.zeros((len(imts), len(ix))) for _ in range(4)]
        gsim.compute(c[ix], [from_string(i) for i in imts], *out)
        mean[:, ix] = out[0]
    return mean

def boot(res, quake, B=2000):
    """Mean and 95% range from resampling whole earthquakes, as a share: recorded over predicted."""
    ids, at = np.unique(quake, return_inverse=True)
    s, n, r = np.bincount(at, res), np.bincount(at), np.random.default_rng(1)
    k = r.integers(0, len(ids), (B, len(ids)))
    lo, hi = np.quantile(s[k].sum(1) / n[k].sum(1), [0.025, 0.975])
    return dict(mean=round(float(res.mean()), 3), lo=round(float(lo), 3), hi=round(float(hi), 3), n=len(res), events=len(ids))

def main():
    rows = list(csv.DictReader(open(os.path.join(ROOT, "central_records.csv"))))
    new = json.load(open(os.path.join(ROOT, "indian_records.json")))
    first = json.load(open(os.path.join(ROOT, "strong_motion.json")))
    ident, ev = {(r["ev"], r["sta"]): r["id"] for r in new["records"]}, {**new["events"], **first["events"]}
    whole = {(r["ev"], r["sta"]): r for r in first["records"] + new["records"]}
    A, B = first_set(), second_set()
    obs = [A.get((r["event"], r["station"]), {}) if r["set"] == "first" else B[ident[r["event"], r["station"]]] for r in rows]
    vs = np.array([float(r["vs30"]) for r in rows])
    ctx = contexts([whole[r["event"], r["station"]] for r in rows], ev, vs)
    assert np.allclose(ctx["mag"], [float(r["magnitude"]) for r in rows], atol=0.011)
    quake, mag, src = np.array([r["event"] for r in rows]), ctx["mag"].copy(), np.array([r["set"] for r in rows])
    reverse = ctx.copy()
    reverse["rake"] = 90.0  # the form for reverse faulting, as in the central comparison
    sa = [f"SA({t})" for t in PERIODS]
    site = predict("BooreEtAl2014", ctx, sa) - predict("BooreEtAl2014", ctx, sa, 760.0)
    sharma, ask = predict("SharmaEtAl2009", reverse, sa, 761.0), predict("AbrahamsonEtAl2014", ctx, sa, 760.0)
    out = []
    for i, t in enumerate(PERIODS):
        have = np.array([t in o for o in obs])
        y = np.array([o.get(t, np.nan) for o in obs]) - site[i]
        row = dict(period=t)
        for name, pick in (("both", have), ("first", have & (src == "first")), ("fresh", have & (src == "new")), ("large", have & (mag >= 5.75)), ("small", have & (mag < 5.75))):
            if pick.sum() >= 5:
                row[name] = {k: boot((y - m[i])[pick], quake[pick]) for k, m in (("sharma", sharma), ("ask", ask))}
        out.append(row)
    # spectral shape: how far each value lies above PGA, in the second set and in Abrahamson et al. (2014) at the same places (each
    # with its soil). Long periods of the second set hold noise: at 2.5 s the records have far more than earthquakes of this size can give.
    got = np.array(["pga" in o for o in obs])
    ratio = np.array([o[0.04] - o["pga"] for o in obs if "pga" in o])
    over = predict("AbrahamsonEtAl2014", ctx, sa) - predict("AbrahamsonEtAl2014", ctx, ["PGA"])
    model = over[0][got]
    for i, t in enumerate(PERIODS):
        out[i]["shape"] = dict(records=round(float(np.median([o[t] - o["pga"] for o in obs if "pga" in o])), 3), model=round(float(np.median(over[i][got])), 3))
    json.dump(dict(source="openquake.engine " + version("openquake.engine"), records=len(rows), periods=out,
                   overPga=dict(records=boot(ratio, quake[got]), model=round(float(model.mean()), 3), modelRange=[round(float(model.min()), 3), round(float(model.max()), 3)])),
              open(os.path.join(ROOT, "spectral_test.json"), "w"), separators=(",", ":"))
    pct = lambda b: f"{100 * math.exp(b['mean']):4.0f}% [{100 * math.exp(b['lo']):3.0f}, {100 * math.exp(b['hi']):3.0f}] n={b['n']}/{b['events']}"
    for r in out:
        print(f"{r['period']:4} s", " | ".join(f"{k}: Sharma {pct(r[k]['sharma'])}, ASK {pct(r[k]['ask'])}" for k in ("both", "first", "fresh") if k in r), "| over PGA: records", round(math.exp(r["shape"]["records"]), 2), "model", round(math.exp(r["shape"]["model"]), 2))
    print("SA(0.04 s) / PGA: records", pct(boot(ratio, quake[got])), "| model", round(math.exp(model.mean()), 2), np.exp([model.min(), model.max()]).round(2))

if __name__ == "__main__":
    main()
