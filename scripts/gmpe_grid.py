"""Median PGA on rock and total scatter of every candidate model for shallow crust on a grid of magnitude, epicentral
distance and depth, so that scripts/compare_gmpe.mjs can let the ground follow any of them. Reverse faulting, average
rupture as in js/hazard.js.
Needs `pip install openquake.engine` (not needed by the site itself). Run: python3 scripts/gmpe_grid.py
"""
import json, os
import numpy as np
from gmpe_candidates import CRUSTAL, ROOT, contexts, predict, version
from indian_records import rupture_distances

MAGS = [round(5.55 + 0.1 * i, 2) for i in range(31)]  # centres of the magnitude steps of the hazard sum
DIST = [0, 2, 4, 6, 8, 10, 13, 16, 20, 25, 30, 36, 43, 52, 62, 75, 90, 108, 130, 156, 187, 225, 270, 325, 400]
DEPTHS = [5, 10, 16, 24, 35, 50]

def main():
    rec, ev = [], {}
    for m in MAGS:
        for z in DEPTHS:
            ev[f"{m}/{z}"] = dict(mag=m, magType="mw", depth=z, rake=90.0)
            for d in DIST:
                rjb, rrup = rupture_distances(d, m, z)
                rec.append(dict(ev=f"{m}/{z}", repi=d, rhypo=float(np.hypot(d, z)), rjb=rjb, rrup=rrup))
    ctx, out = contexts(rec, ev, np.full(len(rec), 760.0)), {}
    for cls, name in CRUSTAL.items():
        if name.endswith("2014, China"):
            continue  # the same PGA as the global version
        ln, sig = predict(cls, ctx, False)
        out[name] = dict(ln=[round(float(x), 2) for x in ln], sigma=[round(float(x), 2) for x in sig])
    json.dump(dict(source="openquake.engine " + version("openquake.engine"), order="magnitude, depth, distance (fastest)", mags=MAGS, depths=DEPTHS, dist=DIST, models=out), open(os.path.join(ROOT, "gmpe_grid.json"), "w"), separators=(",", ":"))
    print(len(rec), "points,", len(out), "models")

if __name__ == "__main__":
    main()
