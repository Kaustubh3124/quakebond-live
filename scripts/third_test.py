"""Third test: is the formula of Sharma et al. (2009) for the Himalaya and the Zagros too high in Iran as well, or only in India?
docs/protocol-third-test.md has the rules. They and this program were published before the data: GEM opens its Global Flatfile
(version 2027, zenodo.org/records/25425903) on 31 December 2026.

Run: python3 scripts/third_test.py flatfile.csv   writes data/third_test.json
     python3 scripts/third_test.py --check        the same calculations on our two Indian sets; must repeat data/gmpe_test.json
Needs openquake.engine.
"""
import csv, json, math, os, re, sys
from datetime import datetime
import numpy as np
from gmpe_candidates import CRUSTAL, ROOT, contexts, predict

LN = math.log
km = lambda a, b, c, d: 2 * 6371 * math.asin(min(1, math.sqrt(math.sin(math.radians(c - a) / 2) ** 2 + math.cos(math.radians(a)) * math.cos(math.radians(c)) * math.sin(math.radians(d - b) / 2) ** 2)))
ZAGROS = [(45, 36.5), (49, 33.3), (51.5, 30.9), (55.5, 28.5), (57, 27.2)]  # longitude, latitude: the Zagros lies south-west of this line

# ---------------------------------------------------------------- the flat-file
def number(x):
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None

def when(x):
    for f in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%m/%d/%Y %H:%M", "%m/%d/%Y %H:%M:%S"):
        try:
            return datetime.strptime(str(x).strip()[:19], f)
        except ValueError:
            pass

def read(path):
    """The records of the Iranian and the Indian databank and all others from 5-40 N, 60-100 E, one dictionary each."""
    csv.field_size_limit(10 ** 9)
    with open(path, encoding="utf-8", errors="replace", newline="") as f:
        for q in csv.DictReader(f):
            lat, lon, db = number(q["ev_latitude"]), number(q["ev_longitude"]), q["orig_db"].strip()
            if lat is None or lon is None or not (db in ("iran_2024", "igm_2025") or (5 <= lat <= 40 and 60 <= lon <= 100)):
                continue
            u, v, r50 = (number(q[k]) for k in ("U_pga", "V_pga", "rotD50_pga"))
            pga = r50 if r50 and r50 > 0 else math.sqrt(abs(u * v)) if u and v else None
            yield dict(db=db, id=q["orig_db_rec_identifier"], ev=q["event_id"], t=when(q["event_time"]), lat=lat, lon=lon, depth=number(q["ev_depth_km"]), mag=number(q["Mw"]), rake=number(q["es_rake"]),
                       sta=q["station_code"], slat=number(q["st_latitude"]), slon=number(q["st_longitude"]), vs30=number(q["vs30_m_sec"]), measured=q["vs30_meas_type"].strip() == "measured",
                       repi=number(q["epi_dist"]), rjb=number(q["JB_dist"]), rrup=number(q["rup_dist"]), pga=pga and pga / 980.665)

# ---------------------------------------------------------------- residuals: ln(recorded, corrected to rock) - ln(predicted on rock)
def site(vs30, pga):
    """Soil term of Boore et al. (2014) for PGA, relative to 760 m/s, as in js/gmm.js."""
    f2 = -0.15 * (np.exp(-0.00701 * (np.minimum(vs30, 760) - 360)) - np.exp(-0.00701 * 400))
    return np.where(vs30 == 760, 0, -0.6 * np.log(np.minimum(vs30, 1500) / 760) + f2 * np.log((pga + 0.1) / 0.1))

def add_residuals(rows, trigger, others=False):
    """Adds `sharma`, `faulting`, `ask` (and the other crustal models) to every record; drops failed instruments."""
    ev = {i: dict(mag=r["mag"], magType="mw", depth=r["depth"], rake=r["rake"]) for i, r in enumerate(rows)}
    rec = [dict(ev=i, rjb=r["rjb"], rrup=r["rrup"], repi=r["repi"] or r["rjb"], rhypo=math.hypot(r["repi"] or r["rjb"], r["depth"])) for i, r in enumerate(rows)]
    rock, reverse, slip = (contexts(rec, ev, np.full(len(rows), v)) for v in (760.0, 761.0, 761.0))  # above 760 m/s: the rock class of Sharma et al.
    ask = predict("AbrahamsonEtAl2014", rock, False)[0]
    reverse["rake"], slip["rake"] = 90.0, 0.0
    rv, ss = predict("SharmaEtAl2009", reverse, False)[0], predict("SharmaEtAl2009", slip, False)[0]
    known, strike = np.array([r["rake"] is not None for r in rows]), np.array([r["rake"] is not None and (abs(r["rake"]) <= 30 or abs(r["rake"]) >= 150) for r in rows])
    faulting = np.where(known, np.where(strike, ss, rv), (rv + ss) / 2)  # half of the term where the type is unknown; normal faulting as reverse
    amp = site(np.array([r["vs30"] for r in rows], float), np.exp(ask))
    y = np.log([r["pga"] for r in rows]) - amp
    p = dict(sharma=rv, faulting=faulting, ask=ask)
    if others:
        p.update({name: predict(cls, rock, False)[0] for cls, name in CRUSTAL.items() if cls not in ("SharmaEtAl2009", "AbrahamsonEtAl2014")})
    out = []
    for i, r in enumerate(rows):
        if y[i] >= min(rv[i], ask[i]) - LN(100):
            out.append({**r, "expected": float(np.exp(ask[i] + amp[i])), "res": {k: float(y[i] - v[i]) for k, v in p.items()}})
            out[-1]["keep"] = r.get("screen", True) is False or out[-1]["expected"] >= trigger
    return out

# ---------------------------------------------------------------- statistics, with whole earthquakes resampled
def resample(rows, B=2000, seed=1):
    ids, at = np.unique([r["ev"] for r in rows], return_inverse=True)
    return at, np.random.default_rng(seed).integers(0, len(ids), (B, len(ids)))

def interval(value, draws):
    lo, hi = np.quantile(draws, [0.025, 0.975])
    return dict(mean=round(float(value), 3), lo=round(float(lo), 3), hi=round(float(hi), 3))

def means(x, at, pick):
    return np.bincount(at, x)[pick].sum(1) / np.bincount(at)[pick].sum(1)

def average(rows, key, balanced=False):
    """Mean over the records (or over the means of the earthquakes) with its 95% range."""
    x, (at, pick) = np.array([r["res"][key] for r in rows]), resample(rows)
    if balanced:
        e = np.bincount(at, x) / np.bincount(at)
        return interval(e.mean(), e[pick].mean(1))
    return interval(x.mean(), means(x, at, pick))

def compare(rows, balanced=False, keys=("sharma", "faulting", "ask")):
    return dict(records=len(rows), earthquakes=len({r["ev"] for r in rows}), **{k: average(rows, k, balanced) for k in keys}) if rows else dict(records=0, earthquakes=0)

def slope(rows, key="ask"):
    """b in residual = a + b (M - 6), least squares, with its range."""
    x, y, (at, pick) = np.array([r["mag"] - 6 for r in rows]), np.array([r["res"][key] for r in rows]), resample(rows)
    s = [np.bincount(at, v)[pick].sum(1) for v in (np.ones(len(x)), x, y, x * x, x * y)]
    with np.errstate(all="ignore"):
        b = (s[0] * s[4] - s[1] * s[2]) / (s[0] * s[3] - s[1] ** 2)
    return interval(np.polyfit(x, y, 1)[0], b[np.isfinite(b)])

def surprise(rows, key):
    """LLH of every record in bits: each earthquake predicted with the spread learned from all the others."""
    x, at = np.array([r["res"][key] for r in rows]), np.unique([r["ev"] for r in rows], return_inverse=True)[1]
    s, n = np.bincount(at, x * x), np.bincount(at)
    var = ((s.sum() - s) / (n.sum() - n))[at]
    return (0.5 * np.log(2 * np.pi * var) + x * x / (2 * var)) / LN(2)

def score(rows, key="faulting"):
    a, b, (at, pick) = surprise(rows, key), surprise(rows, "ask"), resample(rows)
    return dict(records=len(rows), earthquakes=len({r["ev"] for r in rows}), sharma=round(float(a.mean()), 3), ask=round(float(b.mean()), 3), difference=interval((a - b).mean(), means(a - b, at, pick)))

central = lambda r: 5 <= r["mag"] <= 7 and r["rjb"] <= 100
india = lambda: [dict(ev=r["event"], mag=float(r["magnitude"]), res={k: LN(float(r["pga_rock"]) / float(r[c])) for k, c in (("sharma", "sharma2009"), ("faulting", "sharma2009_faulting"), ("ask", "best_tested"))}) for r in csv.DictReader(open(os.path.join(ROOT, "central_records.csv")))]

SIZES = dict(small=lambda r: r["mag"] < 5.75, large=lambda r: r["mag"] >= 5.75)

def versus_india(rows):
    """Mean in Iran minus mean in India, both resampled, for smaller and larger earthquakes."""
    out = {}
    for size, f in SIZES.items():
        here, there = [r for r in rows if f(r)], [r for r in india() if f(r)]
        out[size] = dict(records=len(here), earthquakes=len({r["ev"] for r in here}))
        for k in ("faulting", "sharma", "ask") if out[size]["earthquakes"] >= 5 else ():
            d = []
            for q, seed in ((here, 1), (there, 2)):
                at, pick = resample(q, seed=seed)
                x = np.array([r["res"][k] for r in q])
                d.append((x.mean(), means(x, at, pick)))
            out[size][k] = interval(d[0][0] - d[1][0], d[0][1] - d[1][1])
    return out

# ---------------------------------------------------------------- the three parts
def complete(r):
    return all(r[k] is not None for k in ("t", "depth", "mag", "vs30", "rjb", "rrup", "slat", "slon")) and r["pga"] and r["pga"] > 0

def zagros(r):
    if not ZAGROS[0][0] <= r["lon"] <= ZAGROS[-1][0]:
        return False
    return r["lat"] < np.interp(r["lon"], *zip(*ZAGROS))

def iran(rows):
    q = add_residuals([r for r in rows if r["db"] == "iran_2024" and complete(r) and r["depth"] <= 50 and 24 <= r["lat"] <= 40 and 44 <= r["lon"] <= 63.5 and r["mag"] >= 4.5 and r["rjb"] <= 400], 0.01, others=True)
    new = [r for r in q if r["t"].year >= 2008]
    main = [r for r in new if r["keep"] and central(r)]
    a, enough = compare(main), len({r["ev"] for r in main}) >= 10 and len(main) >= 50
    s = a.get("faulting", {})
    out = dict(main=a, verdict="too few records for a verdict" if not enough else "too high in Iran as well" if s["hi"] < 0 else "too low in Iran" if s["lo"] > 0 else "fits Iran")
    if not main:
        return out
    # `years`: 2008 or later only; the second group of runs changes one rule at a time
    pick = lambda f, base=new: compare([r for r in base if central(r) and f(r)])
    out.update(against_india=versus_india(main), slope=dict(iran=slope(main), india=slope(india())), score=score([r for r in new if r["keep"] and r["mag"] >= 5 and r["rrup"] <= 300]),
               others={k: average(main, k) for k in main[0]["res"] if k not in ("sharma", "faulting", "ask")},
               sensitivity=dict(zagros=pick(lambda r: r["keep"] and zagros(r)), all_years=pick(lambda r: r["keep"], q), from_2010=pick(lambda r: r["keep"] and r["t"].year >= 2010), measured_vs30=pick(lambda r: r["keep"] and r["measured"]),
                                no_screen=pick(lambda r: True), screen_002=pick(lambda r: r["expected"] >= 0.02), **{size: pick(lambda r, f=f: r["keep"] and f(r)) for size, f in SIZES.items()}, every_earthquake_once=compare(main, balanced=True)),
               earthquakes=[dict(id=e, date=g[0]["t"].strftime("%Y-%m-%d"), lat=g[0]["lat"], lon=g[0]["lon"], mag=g[0]["mag"], depth=g[0]["depth"], records=len(g), **{k: round(float(np.mean([r["res"][k] for r in g])), 3) for k in ("sharma", "ask")}) for e in dict.fromkeys(r["ev"] for r in sorted(main, key=lambda r: r["t"])) for g in [[r for r in main if r["ev"] == e]]])
    return out

def ours():
    """All records of the first two sets that count as shallow, with their published peaks and soil, for part B, part C and --check."""
    from indian_records import mw
    grid, out = json.load(open(os.path.join(ROOT, "station_vs30.json")))["vs30"], []
    for name in ("strong_motion", "indian_records"):
        d = json.load(open(os.path.join(ROOT, name + ".json")))
        for r in d["records"]:
            e, g = FIRST_EVENTS.get(r["ev"]) or d["events"][r["ev"]], grid.get(f"{r['slat']:.4f},{r['slon']:.4f}", 760)
            pga = r["pga"] if name == "indian_records" else r["gm"] if r["nc"] >= 2 else r["pga"] / 1.1
            out.append(dict(set="first" if name == "strong_motion" else "ktm" if r["sta"].startswith("KTM.") else "new", id=r.get("id"), ev=r["ev"], date=e["time"][:10], lat=e["lat"], lon=e["lon"], depth=e["depth"], mag=mw(e["mag"], e["magType"]), rake=e.get("rake"), sta=r["sta"], slat=r["slat"], slon=r["slon"],
                            vs30=float(r["vs30"] if name == "strong_motion" and r.get("vs30") not in (None, 760) else g), repi=r["repi"], rjb=r["rjb"], rrup=r["rrup"], pga=pga, doubt=bool(r.get("doubt")), screen=r["sta"].split(".")[0] in ("G", "PESMOS", "IITR")))
    return out

FIRST_EVENTS = json.load(open(os.path.join(ROOT, "strong_motion.json")))["events"]
crustal = lambda r: r["depth"] <= 50 and (r["lat"] >= 26 or r["lon"] >= 89 or r["lon"] <= 67.5)  # as tectonicRegion() in js/hazard.js

def indian_with_gem(rows):
    """Part B: magnitudes, depths and distances of GEM for the central records of the second set, with our peaks and soil."""
    gem, both, used = {}, [r for r in ours() if r["set"] == "new" and not r["doubt"]], []
    for r in rows:
        n = re.match(r"\D*(\d+)", r["id"] or "")
        if r["db"] == "igm_2025" and n and None not in (r["mag"], r["depth"], r["rjb"], r["rrup"]):
            gem[int(n[1])] = r
    for r in both:
        g = gem.get(r["id"])
        if g and km(g["slat"], g["slon"], r["slat"], r["slon"]) < 3 and km(g["lat"], g["lon"], r["lat"], r["lon"]) < 200:
            used.append({**r, **{k: g[k] for k in ("mag", "depth", "rjb", "rrup", "repi", "lat", "lon")}, "rake": g["rake"] if g["rake"] is not None else r["rake"]})
    pick = lambda q: [r for r in add_residuals([r for r in q if crustal(r)], 0.005) if r["keep"] and central(r)]
    return dict(matched=len(used), of=len(both), gem=compare(pick(used)) if used else None, ours=compare(pick([r for r in both if r["id"] in {u["id"] for u in used}])) if used else None)

def others(rows):
    """Part C: records from 5-40 N, 60-100 E that are in neither set, without the Iranian and the Indian databank."""
    have, new = ours(), []
    for r in rows:
        if r["db"] in ("iran_2024", "igm_2025") or not complete(r) or not crustal(r):
            continue
        day = r["t"].strftime("%Y-%m-%d")
        if not any(h["date"] == day and km(h["lat"], h["lon"], r["lat"], r["lon"]) < 100 and km(h["slat"], h["slon"], r["slat"], r["slon"]) < 3 for h in have):
            new.append(r)
    q = [r for r in add_residuals(new, 0.005) if r["keep"]] if new else []
    c = [r for r in q if central(r)]
    return dict(records=len(new), databases=sorted({r["db"] for r in new}), central=compare(c), counts=len({r["ev"] for r in c}) >= 5 and len(c) >= 15)

def check():
    """The program on our own records must give the published numbers of the first two tests (scripts/gmpe_test.mjs)."""
    g = json.load(open(os.path.join(ROOT, "gmpe_test.json")))
    q = [r for r in add_residuals([r for r in ours() if r["set"] != "ktm" and not r["doubt"] and crustal(r)], 0.005) if r["keep"]]
    c, s = [r for r in q if central(r)], score([r for r in q if r["mag"] >= 5 and r["rrup"] <= 300], "sharma")
    a, m, l = compare(c), g["sets"]["range"], g["llh"]["crustal"]
    rows = [("records", a["records"], m["n"]), ("earthquakes", a["earthquakes"], m["events"]), *((k, a[k]["mean"], m["models"][j]["mean"]) for k, j in (("sharma", "india"), ("faulting", "indiaMech"), ("ask", "tested"))), *((f"{k} {e}", a[k][e], m["models"][j][e]) for k, j in (("sharma", "india"), ("ask", "tested")) for e in ("lo", "hi")),
            ("score, Sharma", s["sharma"], l["scores"]["Sharma 2009"]["loeo"]), ("score, Abrahamson", s["ask"], l["scores"]["Abrahamson et al. 2014"]["loeo"]), ("records scored", s["records"], l["n"])]
    ok = True
    for name, mine, js in rows:
        tol = 0.06 if name.split()[-1] in ("lo", "hi") else 0.0025  # the ranges come from other random numbers
        ok &= abs(mine - js) <= tol
        print(f"{name:20} this program {mine:8} published {js:8}", "" if abs(mine - js) <= tol else "  DIFFERENT")
    print("slope for India", slope(india()))
    sys.exit(0 if ok else 1)

def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if sys.argv[1] == "--check":
        check()
    rows = list(read(sys.argv[1]))
    out = dict(source="GEM Global Flatfile version 2027, doi 10.5281/zenodo.25425903", iran=iran(rows), india_with_gem=indian_with_gem(rows), others=others(rows))
    json.dump(out, open(os.path.join(ROOT, "third_test.json"), "w"), separators=(",", ":"))
    pct = lambda b: f"{100 * math.exp(b['mean']):.0f}% [{100 * math.exp(b['lo']):.0f}, {100 * math.exp(b['hi']):.0f}]"
    line = lambda c: f"{c['records']} records of {c['earthquakes']} earthquakes" + (f": Sharma with faulting type {pct(c['faulting'])}, for reverse faulting {pct(c['sharma'])}, Abrahamson {pct(c['ask'])}" if c["records"] else "")
    a = out["iran"]
    print("IRAN", line(a["main"]), "->", a["verdict"])
    for k in ("against_india", "slope", "score"):
        print("  ", k, a.get(k))
    for k, c in a.get("sensitivity", {}).items():
        print("  ", k, line(c))
    for k, c in a.get("others", {}).items():
        print("  ", k, pct(c))
    b, c = out["india_with_gem"], out["others"]
    print("INDIA WITH GEM'S VALUES", b["matched"], "of", b["of"], "records found;", line(b["gem"]) if b["gem"] else "", "| same records, our values", line(b["ours"]) if b["ours"] else "")
    print("OTHER RECORDS", c["records"], c["databases"], line(c["central"]), "counts as a new test" if c["counts"] else "too few for a test")

if __name__ == "__main__":
    main()
