"""Reference ground-motion values computed by the OpenQuake engine, against which tests/gmm.test.mjs checks js/gmm.js.
Also writes js/aa13.js, a look-up table of the Atkinson & Adams (2013) model for eastern Canada, which its authors publish
as tables too: ln motion by magnitude and epicentral distance.
Needs `pip install -r scripts/requirements.txt` (not needed by the site itself). Run: python3 scripts/gmm_reference.py
"""
import json, os
from importlib.metadata import version
import numpy as np
if not hasattr(np, "RankWarning"):
    np.RankWarning = np.exceptions.RankWarning
from openquake.hazardlib.gsim import get_available_gsims
from openquake.hazardlib.imt import from_string

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests", "gmm_openquake.json")
IMS = ["PGA", "SA(0.3)", "SA(0.6)", "SA(1.0)"]
G = get_available_gsims()

def run(cls, rows, imts=IMS):
    n = len(rows)
    ctx = np.recarray(n, dtype=[(k, bool if isinstance(v, bool) else float) for k, v in rows[0].items()] + [("sids", int), ("occurrence_rate", float)])
    for i, r in enumerate(rows):
        for k, v in r.items():
            ctx[k][i] = v
    ctx["sids"], ctx["occurrence_rate"] = np.arange(n), 1.0
    mean, sig, gsim = np.zeros((len(imts), n)), np.zeros((len(imts), n)), G[cls]()
    for m in np.unique(ctx["mag"]):  # one magnitude at a time, as the engine does: some models interpolate within the batch
        ix = np.flatnonzero(ctx["mag"] == m)
        out = [np.zeros((len(imts), len(ix))) for _ in range(4)]
        gsim.compute(ctx[ix], [from_string(s) for s in imts], *out)
        mean[:, ix], sig[:, ix] = out[0], out[1]
    return [dict(r, im=imts, ln=[round(float(x), 6) for x in mean[:, i]], sig=[round(float(x), 6) for x in sig[:, i]]) for i, r in enumerate(rows)]

ask = [dict(mag=m, rake=rk, dip=45.0, width=10.0, ztor=z, rrup=r, rx=-r, ry0=0.0, vs30=760.0, vs30measured=False, z1pt0=-1.0)
       for m in (3.8, 4.5, 5.0, 5.6, 6.75, 7.4, 8.6) for z, r in ((0.0, 1.0), (8.0, 20.0), (15.0, 60.0), (32.0, 45.0), (5.0, 280.0)) for rk in (90.0, 0.0, -90.0)]
par = [dict(mag=m, hypo_depth=z, rrup=r, vs30=760.0) for m in (5.0, 6.5, 7.6, 8.0) for z, r in ((15.0, 40.0), (52.0, 60.0), (100.0, 150.0), (180.0, 260.0), (90.0, 600.0))]
bss = [dict(mag=m, rake=rk, rjb=r, vs30=v, z1pt0=-999.0) for m in (5.0, 6.0, 7.0, 8.0) for r in (1.0, 20.0, 100.0, 300.0) for v in (760.0, 270.0) for rk in (90.0, 0.0, -90.0)]
bch = [dict(mag=m, hypo_depth=z, rhypo=r, vs30=v, backarc=False) for m in (5.0, 6.5, 7.8) for z, r in ((60.0, 70.0), (100.0, 150.0), (180.0, 260.0)) for v in (760.0, 270.0)]
rag = [dict(mag=m, rhypo=r, vs30=1000.0) for m in (5.0, 6.5, 7.8) for r in (15.0, 60.0, 250.0)]
som = [dict(mag=m, rjb=r, vs30=760.0) for m in (5.0, 6.0, 6.4, 7.0, 7.8) for r in (0.0, 20.0, 49.0, 60.0, 250.0)]
sha = [dict(mag=m, rjb=r, rake=rk, vs30=v) for m in (5.0, 6.0, 7.0) for r in (1.0, 30.0, 100.0) for rk in (90.0, 0.0) for v in (800.0, 400.0)]
gup = [dict(mag=m, hypo_depth=z, rrup=r, vs30=800.0) for m in (5.0, 6.5, 7.6, 8.2) for z, r in ((52.0, 60.0), (100.0, 150.0), (180.0, 260.0))]

can = [dict(mag=m, rake=0.0, repi=r, vs30=760.0) for m in (5.1, 5.62, 6.4, 7.07, 7.7, 7.9) for r in (2.0, 3.1, 8.3, 17.0, 45.0, 88.0, 130.0, 260.0, 390.0)]
# finer steps from M7.5 up, where the distance to a long rupture changes fast with magnitude
MAGS, DIST = [5 + 0.25 * i for i in range(10)] + [7.5 + 0.125 * i for i in range(9)], [2, 3, 4, 6, 8, 10, 12.5, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 120, 140, 170, 200, 250, 300, 400]

def table():
    rows = run("EasternCan15Mid", [dict(mag=m, rake=0.0, repi=d, vs30=760.0) for m in MAGS for d in DIST])
    f = lambda x: ("%.3f" % x).replace("-0.", "-.").replace("0.", ".") if abs(x) < 1 else "%.3f" % x
    lines = ["[" + ",".join(f(r["ln"][k]) for r in rows) + "]" for k in range(len(IMS))]
    with open(os.path.join(os.path.dirname(OUT), "..", "js", "aa13.js"), "w") as h:
        h.write("// Atkinson & Adams (2013, Can. J. Civ. Eng. 40:988), eastern Canada, central branch, Vs30 = 760 m/s: ln motion (g).\n"
                "// Written by scripts/gmm_reference.py from %s; do not edit. One row per intensity measure (PGA, SA at\n"
                "// 0.3, 0.6 and 1.0 s), distances varying fastest. Starts at 2 km: the rock correction for PGA uses log10(distance).\n" % ("openquake.engine " + version("openquake.engine")))
        h.write("export const MAGS = %s;\nexport const DIST = %s; // epicentral distance, km\nexport const SIGMA = %s;\nexport const LN = [\n  %s,\n];\n" % (json.dumps(MAGS), json.dumps(DIST), json.dumps(rows[0]["sig"]), ",\n  ".join(lines)))

if __name__ == "__main__":
    table()
    out = dict(source="openquake.engine " + version("openquake.engine"))
    for key, cls, rows, ims in (
        ("ask14", "AbrahamsonEtAl2014", ask, IMS), ("parker20_slab", "ParkerEtAl2020SSlab", par, IMS),
        ("bssa14", "BooreEtAl2014", bss, IMS), ("bssa14_china_turkey", "BooreEtAl2014HighQ", bss, IMS), ("bchydro_slab", "AbrahamsonEtAl2015SSlab", bch, IMS),
        ("ri07_wc", "RaghukanthIyengar2007WesternCentral", rag, IMS), ("ri07_south", "RaghukanthIyengar2007Southern", rag, IMS), ("ri07_koyna", "RaghukanthIyengar2007KoynaWarna", rag, IMS),
        ("aa13", "EasternCan15Mid", can, IMS), ("somerville09", "SomervilleEtAl2009NonCratonic_SS14", som, IMS), ("sharma09", "SharmaEtAl2009", sha, ["PGA"]), ("gupta10", "Gupta2010SSlab", gup, ["PGA"])):
        out[key] = run(cls, rows, ims)
    assert out["aa13"] == [run("EasternCan15Mid", [r])[0] for r in can], "one record alone must give the same answer as in a batch"
    json.dump(out, open(OUT, "w"), separators=(",", ":"))
    print(out["source"], {k: len(v) for k, v in out.items() if isinstance(v, list)})
