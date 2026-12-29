"""Median PGA on rock and total scatter of published models on a grid of magnitude, epicentral distance and depth, so that
scripts/compare_gmpe.mjs can let the ground follow any of them, or design a bond with any of them. Three blocks: shallow
active crust, earthquakes deeper than 50 km, and the peninsula. The deep and peninsular blocks also hold the models that the
logic tree of Nath & Thingbaijam (2012) needs, as listed by Ackerley (2016, github.com/nackerley/indian-subcontinent-psha).
Reverse faulting, average rupture as in js/hazard.js.
Needs `pip install -r scripts/requirements.txt` (not needed by the site itself). Run: python3 scripts/gmpe_grid.py
"""
import json, os
import numpy as np
from gmpe_candidates import CRUSTAL, ROOT, SLAB, contexts, predict, version
from indian_records import rupture_distances

DIST = [0, 2, 4, 6, 8, 10, 13, 16, 20, 25, 30, 36, 43, 52, 62, 75, 90, 108, 130, 156, 187, 225, 270, 325, 400]
mags = lambda n: [round(5.55 + 0.1 * i, 2) for i in range(n)]  # centres of the magnitude steps of the hazard sum
TREE_SLAB = {"AtkinsonBoore2003SSlabJapan": "Atkinson & Boore 2003, Japan", "AtkinsonBoore2003SSlabCascadia": "Atkinson & Boore 2003, Cascadia", "YoungsEtAl1997SSlab": "Youngs et al. 1997"}
# written for harder rock and moved to 760 m/s by the authors of the 2008 US hazard maps, except the first, which has its own soil term
TREE_STABLE = {"AtkinsonBoore2006": "Atkinson & Boore 2006 (eastern North America)", "ToroEtAl1997MwNSHMP2008": "Toro et al. 1997 (eastern North America)", "Campbell2003MwNSHMP2008": "Campbell 2003 (eastern North America)"}

def block(models, n, depths, slab):
    rec, ev = [], {}
    for m in mags(n):
        for z in depths:
            ev[f"{m}/{z}"] = dict(mag=m, magType="mw", depth=z, rake=90.0)
            for d in DIST:
                rjb, rrup = rupture_distances(d, m, z)
                rec.append(dict(ev=f"{m}/{z}", repi=d, rhypo=float(np.hypot(d, z)), rjb=rjb, rrup=rrup))
    ctx, out = contexts(rec, ev, np.full(len(rec), 760.0)), {}
    for cls, name in models.items():
        if name.endswith("2014, China"):
            continue  # the same PGA as the global version
        ln, sig = predict(cls, ctx, slab)
        out[name] = dict(ln=[round(float(x), 2) for x in ln], sigma=[round(float(x), 2) for x in sig])
    print(len(rec), "points,", len(out), "models")
    return dict(mags=mags(n), depths=depths, dist=DIST, models=out)

def main():
    crust = block(CRUSTAL, 31, [5, 10, 16, 24, 35, 50], False)
    json.dump(dict(source="openquake.engine " + version("openquake.engine"), order="magnitude, depth, distance (fastest)", **crust,
                   deep=block({**SLAB, **TREE_SLAB}, 25, [50, 65, 80, 100, 130, 160, 200, 250], True), stable=block(TREE_STABLE, 23, [5, 10, 16, 24, 35, 50], False)),
              open(os.path.join(ROOT, "gmpe_grid.json"), "w"), separators=(",", ":"))

if __name__ == "__main__":
    main()
