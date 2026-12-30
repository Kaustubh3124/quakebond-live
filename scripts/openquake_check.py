"""Does js/hazard.js, which does without fault planes, give the same hazard as a standard engine? The sources around the nine
cities go to the classical calculator of the OpenQuake engine, with the same rates, depths and ground-motion models. There every
earthquake becomes a rupture plane dipping at 45 degrees in four directions, and distances are measured to that plane.
  like      ruptures as long and wide as ours (Wells & Coppersmith 1994) and no hanging-wall term: tests the code
  standard  the usual settings, with a length-to-width ratio of 2 and the hanging-wall term of Abrahamson et al. (2014)
Writes data/openquake_check.json. Needs openquake.engine and node. Run: python3 scripts/openquake_check.py
"""
import json, math, os, subprocess, sys, time
from multiprocessing import Pool
import numpy as np
if not hasattr(np, "RankWarning"):
    np.RankWarning = np.exceptions.RankWarning
from importlib.metadata import version
from openquake.hazardlib import const
from openquake.hazardlib.calc.hazard_curve import calc_hazard_curves
from openquake.hazardlib.geo import NodalPlane, Point
from openquake.hazardlib.gsim import abrahamson_2014, get_available_gsims
from openquake.hazardlib.mfd import ArbitraryMFD
from openquake.hazardlib.pmf import PMF
from openquake.hazardlib.scalerel import WC1994
from openquake.hazardlib.site import Site, SiteCollection
from openquake.hazardlib.source import PointSource
from openquake.hazardlib.tom import PoissonTOM

HERE = os.path.dirname(os.path.abspath(__file__))
TRT = dict(active=const.TRT.ACTIVE_SHALLOW_CRUST.value, deep=const.TRT.SUBDUCTION_INTRASLAB.value, stable=const.TRT.STABLE_CONTINENTAL.value)
G = get_available_gsims()
MODELS = dict(tested=dict(active=("AbrahamsonEtAl2014", {}), deep=("ParkerEtAl2020SSlab", {}), stable=("EasternCan15Mid", {})),
              alt=dict(active=("BooreEtAl2014HighQ", dict(sof=False)), deep=("AbrahamsonEtAl2015SSlab", {}), stable=("SomervilleEtAl2009NonCratonic_SS14", {})))
PLANES = PMF([(0.25, NodalPlane(s, 45.0, 90.0)) for s in (0.0, 45.0, 90.0, 135.0)])
hanging_wall = abrahamson_2014._get_hanging_wall_term

def run(job):
    city, b, mmin, mmax, levels, model, kind = job
    abrahamson_2014._get_hanging_wall_term = hanging_wall if kind == "standard" else (lambda C, ctx: np.zeros(len(ctx.mag)))
    beta, tom, out = b * math.log(10), PoissonTOM(1.0), []
    for cls in {c[4] for c in city["cells"]}:
        n, cut = round((mmax[cls] - mmin) / 0.1), lambda m: math.exp(-beta * (m - mmin))
        mags = [round(mmin + 0.1 * i + 0.05, 2) for i in range(n)]
        share = [(cut(m - 0.05) - cut(m + 0.05)) / (1 - cut(mmax[cls])) for m in mags]
        # one length-to-width ratio per source: groups of three magnitudes when the shape must follow ours
        groups = [range(i, min(i + 3, n)) for i in range(0, n, 3)] if kind == "like" else [range(n)]
        for k, (lat, lon, rate, depths, c, _) in enumerate(city["cells"]):
            if c != cls:
                continue
            hypo = PMF([(1 / 3, z) for z in depths[:2]] + [(1 - 2 / 3, depths[2])]) if len(set(depths)) == 3 else PMF([(1.0, depths[1])])
            for j, g in enumerate(groups):
                m = np.mean([mags[i] for i in g])
                shape = 10 ** (-2.44 + 0.59 * m) / 10 ** (-1.01 + 0.32 * m) if kind == "like" else 2.0
                out.append(PointSource(f"{cls}{k}-{j}", "", TRT[cls], ArbitraryMFD([mags[i] for i in g], [rate * share[i] for i in g]), 5.0, WC1994(), shape, tom,
                                       0.0, 400.0 if cls == "deep" else 70.0, Point(lon, lat), PLANES, hypo))
    site = SiteCollection([Site(Point(city["lon"], city["lat"]), vs30=760.0, vs30measured=False, z1pt0=1.0, z2pt5=1.0, backarc=False)])
    site.array["z1pt0"][:] = -1  # Abrahamson et al. (2014) then take their own average basin depth
    gsims = {TRT[c]: G[n](**kw) for c, (n, kw) in MODELS[model].items()}
    t = time.time()
    p = calc_hazard_curves(out, site, {"PGA": levels}, gsims, truncation_level=99.0)["PGA"][0]
    return city["city"], model, kind, len(out), time.time() - t, (-np.log1p(-np.minimum(p, 1 - 1e-12))).tolist()

def level(levels, rates, target):
    """Level exceeded at a given yearly rate, straight between the points of the curve in log-log space."""
    x, y = np.log(levels), np.log(np.maximum(rates, 1e-300))
    i = int(np.argmax(y < math.log(target)))
    return float(np.exp(x[i - 1] + (y[i - 1] - math.log(target)) * (x[i] - x[i - 1]) / (y[i - 1] - y[i])))

def main():
    d = json.loads(subprocess.run(["node", os.path.join(HERE, "openquake_check.mjs")], capture_output=True, text=True, check=True).stdout)
    only = set(sys.argv[1:])
    jobs = [(c, d["b"], d["mmin"], d["mmax"], d["levels"], m, k) for c in d["cities"] if not only or c["city"] in only for m, k in (("tested", "like"), ("tested", "standard"), ("alt", "like"))]
    jobs.sort(key=lambda j: -len(j[0]["cells"]) * (10 if j[6] == "like" else 1))
    with Pool(4) as pool:
        res = pool.map(run, jobs, chunksize=1)
    rows, R2, R05 = [], -math.log(1 - 0.02), -math.log(1 - 0.005)
    for c in d["cities"]:
        row = dict(city=c["city"])
        for city, model, kind, n, sec, rates in res:
            if city != c["city"]:
                continue
            ours = c["ours"][model]["rates"]
            row.setdefault(model, dict(A=round(level(d["levels"], ours, R2), 5), E=round(level(d["levels"], ours, R05), 5)))
            at = float(np.exp(np.interp(math.log(row[model]["A"]), np.log(d["levels"]), np.log(np.maximum(rates, 1e-300)))))
            row[f"{model}_{kind}"] = dict(A=round(level(d["levels"], rates, R2), 5), E=round(level(d["levels"], rates, R05), 5), chance=round(1 - math.exp(-at), 5))
            print(f"{city:11} {model:6} {kind:8} {n:6} sources {sec:5.0f} s | 2% level ours {row[model]['A']:.4f} engine {row[f'{model}_{kind}']['A']:.4f} ({100 * (row[f'{model}_{kind}']['A'] / row[model]['A'] - 1):+.1f}%) | 0.5% level {row[model]['E']:.4f} {row[f'{model}_{kind}']['E']:.4f} ({100 * (row[f'{model}_{kind}']['E'] / row[model]['E'] - 1):+.1f}%) | chance at our 2% level {100 * row[f'{model}_{kind}']['chance']:.2f}%")
        if len(row) > 1:
            rows.append(row)
    if not only:
        json.dump(dict(source="openquake.engine " + version("openquake.engine"), rows=rows), open(os.path.join(HERE, "..", "data", "openquake_check.json"), "w"), separators=(",", ":"))

if __name__ == "__main__":
    main()
