"""The main result in a second program: how often does a bond pay that was set for 2% a year with the published Indian models, if the
ground follows the best-tested ones? scripts/openquake_check.py compares our code with the OpenQuake engine for the best-tested and
the second set. Here the engine computes the published Indian set as well: with the formula of Sharma et al. (2009) at all distances
("india"), and only for M up to 7 within 100 km ("careful"). Sources, depths and rupture shapes are those of js/hazard.js; the levels
and the chances of the engine come from its own curves alone.
Writes data/openquake_bonds.json. Needs openquake.engine and node, two minutes on four cores. Run: python3 scripts/openquake_bonds.py
"""
import json, math, os, subprocess
from multiprocessing import Pool
import numpy as np
import openquake_check as Q
from openquake.hazardlib import const
from openquake.hazardlib.gsim.base import GMPE
from openquake.hazardlib.imt import PGA

SETS, PARTS = ("tested", "india", "careful"), 4
Q.abrahamson_2014._get_hanging_wall_term = lambda C, ctx: np.zeros(len(ctx.mag))
ASK, SHARMA = Q.G["AbrahamsonEtAl2014"], Q.G["SharmaEtAl2009"]
PENINSULA = {k: Q.G["RaghukanthIyengar2007" + v] for k, v in dict(wc="WesternCentral", south="Southern", koyna="KoynaWarna").items()}


class WithinRange(GMPE):
    """Sharma et al. (2009) for M up to 7 within 100 km, Abrahamson et al. (2014) elsewhere."""
    DEFINED_FOR_TECTONIC_REGION_TYPE = const.TRT.ACTIVE_SHALLOW_CRUST
    DEFINED_FOR_INTENSITY_MEASURE_TYPES = {PGA}
    DEFINED_FOR_INTENSITY_MEASURE_COMPONENT = ASK.DEFINED_FOR_INTENSITY_MEASURE_COMPONENT
    DEFINED_FOR_STANDARD_DEVIATION_TYPES = {const.StdDev.TOTAL}
    REQUIRES_SITES_PARAMETERS = ASK.REQUIRES_SITES_PARAMETERS | SHARMA.REQUIRES_SITES_PARAMETERS
    REQUIRES_RUPTURE_PARAMETERS = ASK.REQUIRES_RUPTURE_PARAMETERS | SHARMA.REQUIRES_RUPTURE_PARAMETERS
    REQUIRES_DISTANCES = ASK.REQUIRES_DISTANCES | SHARMA.REQUIRES_DISTANCES

    def __init__(self):
        super().__init__()
        self.far, self.near = ASK(), SHARMA()

    def compute(self, ctx: np.recarray, imts, mean, sig, tau, phi):
        z = [np.zeros_like(mean) for _ in range(4)]
        self.far.compute(ctx, imts, mean, sig, tau, phi)
        self.near.compute(ctx, imts, *z)
        k = (ctx.mag <= 7) & (ctx.rjb <= 100)
        mean[:, k], sig[:, k] = z[0][:, k], z[1][:, k]


def models(name):
    """One ground-motion model for each kind of source: shallow active, deep, and the parts of the peninsula."""
    if name == "tested":
        return dict(active=ASK(), deep=Q.G["ParkerEtAl2020SSlab"](), **{r: Q.G["EasternCan15Mid"]() for r in PENINSULA})
    return dict(active=SHARMA() if name == "india" else WithinRange(), deep=Q.G["Gupta2010SSlab"](), **{r: c() for r, c in PENINSULA.items()})


def run(job):
    city, b, mmin, mmax, levels, name, part = job
    beta, tom, out = b * math.log(10), Q.PoissonTOM(1.0), []
    for k, (lat, lon, rate, depths, cls, region) in enumerate(city["cells"]):
        if k % PARTS != part:
            continue
        n, cut = round((mmax[cls] - mmin) / 0.1), lambda m: math.exp(-beta * (m - mmin))
        mags = [round(mmin + 0.1 * i + 0.05, 2) for i in range(n)]
        share = [(cut(m - 0.05) - cut(m + 0.05)) / (1 - cut(mmax[cls])) for m in mags]
        hypo = Q.PMF([(1 / 3, z) for z in depths[:2]] + [(1 - 2 / 3, depths[2])]) if len(set(depths)) == 3 else Q.PMF([(1.0, depths[1])])
        for j in range(0, n, 3):  # one length-to-width ratio per source, so groups of three magnitudes, shaped like our ruptures
            g = range(j, min(j + 3, n))
            m = np.mean([mags[i] for i in g])
            out.append(Q.PointSource(f"{cls}{k}-{j}", "", cls if region == "active" else region, Q.ArbitraryMFD([mags[i] for i in g], [rate * share[i] for i in g]), 5.0, Q.WC1994(),
                                     10 ** (-2.44 + 0.59 * m) / 10 ** (-1.01 + 0.32 * m), tom, 0.0, 400.0 if cls == "deep" else 70.0, Q.Point(lon, lat), Q.PLANES, hypo))
    # just above 760 m/s: the engine counts ground of exactly 760 m/s as soil for the models with site classes
    site = Q.SiteCollection([Q.Site(Q.Point(city["lon"], city["lat"]), vs30=760.001, vs30measured=False, z1pt0=1.0, z2pt5=1.0, backarc=False)])
    site.array["z1pt0"][:] = -1
    need = {s.tectonic_region_type for s in out}
    p = Q.calc_hazard_curves(out, site, {"PGA": levels}, {k: v for k, v in models(name).items() if k in need}, truncation_level=99.0)["PGA"][0]
    return city["id"], name, -np.log1p(-np.minimum(p, 1 - 1e-12))


def main():
    d = json.loads(subprocess.run(["node", os.path.join(Q.HERE, "openquake_check.mjs")], capture_output=True, text=True, check=True).stdout)
    jobs, curve = [(c, d["b"], d["mmin"], d["mmax"], d["levels"], m, p) for c in d["cities"] for m in SETS for p in range(PARTS)], {}
    with Pool(4) as pool:
        for i, m, rates in pool.imap_unordered(run, jobs, chunksize=1):
            curve[i, m] = curve.get((i, m), 0) + rates
    lx, rows = np.log(d["levels"]), []
    for c in d["cities"]:
        truth, row = np.log(np.maximum(curve[c["id"], "tested"], 1e-300)), dict(id=c["id"], city=c["city"], ours={}, engine={})
        for m in SETS:
            a = Q.level(d["levels"], curve[c["id"], m], -math.log(1 - 0.02))
            row["engine"][m] = dict(A=round(a, 5), chance=round(1 - math.exp(-math.exp(float(np.interp(math.log(a), lx, truth)))), 5))
            row["ours"][m] = dict(A=round(c["ours"][m]["A"], 5), chance=round(c["ours"][m]["chance"], 5))
        rows.append(row)
        print(f"{c['id']}", *(f"| {m}: level {row['ours'][m]['A']:.4f} engine {100 * (row['engine'][m]['A'] / row['ours'][m]['A'] - 1):+.1f}%, pays {100 * row['ours'][m]['chance']:.2f}% engine {100 * row['engine'][m]['chance']:.2f}%" for m in SETS))
    for m in SETS[1:]:
        print(m, "average", *(f"{w} {100 * sum(r[w][m]['chance'] for r in rows) / len(rows):.3f}%" for w in ("ours", "engine")))
    json.dump(dict(source="openquake.engine " + Q.version("openquake.engine"), rows=rows), open(os.path.join(Q.HERE, "..", "data", "openquake_bonds.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
