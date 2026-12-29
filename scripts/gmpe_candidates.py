"""Median PGA from published ground-motion models at every record in data/strong_motion.json and then every record in
data/indian_records.json (on 760 m/s rock, and with each model's own soil term), and at every felt report in
data/macroseismic.json, computed with the reference code of the OpenQuake engine. scripts/gmpe_test.mjs scores these
predictions against the observations.
Needs `pip install -r scripts/requirements.txt` (not needed by the site itself). Run: python3 scripts/gmpe_candidates.py
"""
import json, os
import numpy as np
if not hasattr(np, "RankWarning"):
    np.RankWarning = np.exceptions.RankWarning
from importlib.metadata import version
from openquake.hazardlib.gsim import get_available_gsims
from openquake.hazardlib.imt import PGA
from indian_records import mw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
# Class in OpenQuake -> name used in the paper, for each tectonic setting (stable crust: all on 760 m/s rock). NathEtAl2012
# has two versions, for earthquakes above and below 25 km. Raghukanth & Iyengar (2007) is added in scripts/gmpe_test.mjs.
CRUSTAL, SLAB, STABLE = (json.load(open(os.path.join(ROOT, "gmpe_models.json")))[k] for k in ("crustal", "slab", "stable"))

def contexts(rec, ev, vs30):
    """OpenQuake context for each record, on ground with the given Vs30."""
    n, col = len(rec), lambda f: np.array([f(r, ev[r["ev"]]) for r in rec], float)
    mag, depth = col(lambda r, e: mw(e["mag"], e["magType"])), col(lambda r, e: e["depth"])
    rake = col(lambda r, e: 90.0 if e.get("rake") is None else e["rake"])
    # unknown fault geometry: Wells & Coppersmith (1994) width, 45 degree dip (vertical for strike-slip), site off the hanging wall
    ss = (np.abs(rake) <= 30) | (np.abs(rake) >= 150)
    dip, width = np.where(ss, 90.0, 45.0), 10 ** (-1.01 + 0.32 * mag)
    ztor = np.maximum(0, depth - 0.5 * width * np.sin(np.radians(dip)))
    f = dict(mag=mag, hypo_depth=depth, rake=rake, dip=dip, width=width, ztor=ztor, rjb=col(lambda r, e: r["rjb"]), rrup=col(lambda r, e: r["rrup"]), rhypo=col(lambda r, e: r["rhypo"]), repi=col(lambda r, e: r["repi"]))
    f["rx"], f["ry0"] = -f["rjb"], np.zeros(n)
    f.update(vs30=vs30, vs30measured=np.zeros(n), backarc=np.zeros(n), occurrence_rate=np.ones(n))
    # basin depths unknown: the average for this Vs30 (Chiou & Youngs 2014; Campbell & Bozorgnia 2014)
    f["z1pt0"] = np.exp(-7.15 / 4 * np.log((vs30 ** 4 + 571.0 ** 4) / (1360.0 ** 4 + 571.0 ** 4)))
    f["z2pt5"] = np.exp(7.089 - 1.144 * np.log(vs30))
    ctx = np.recarray(n, dtype=[(k, bool if k in ("vs30measured", "backarc") else float) for k in f] + [("sids", int)])
    for k, v in f.items():
        ctx[k] = v
    ctx["sids"] = np.arange(n)
    return ctx

G = get_available_gsims()
# Models with site classes instead of a Vs30 term. OpenQuake counts ground of exactly 760 m/s as their soil class, so rock starts just above.
CLASSED = {"SharmaEtAl2009", "AtkinsonBoore2003SSlab", "AtkinsonBoore2003SSlabJapan", "AtkinsonBoore2003SSlabCascadia", "Gupta2010SSlab"}
def predict(cls, ctx, slab):
    c = ctx.copy()
    if cls in CLASSED:
        c["vs30"][c["vs30"] == 760] = 761
    if slab:  # models written for shallow events get the hypocentral distance
        c["rjb"] = c["rhypo"]
    if cls.startswith("Abrahamson") and "2014" in cls:  # its own average basin depth
        c["z1pt0"] = -1
    if cls == "NathEtAl2012":
        deep, a, b = c["hypo_depth"] >= 25, predict(cls + "Upper", ctx, slab), predict(cls + "Lower", ctx, slab)
        return np.where(deep, b[0], a[0]), np.where(deep, b[1], a[1])
    out, gsim = np.zeros((2, len(c))), G[cls]()
    for m in np.unique(c["mag"]):  # one magnitude at a time, as the engine does: some models interpolate within the batch
        ix = np.flatnonzero(c["mag"] == m)
        mean, sig, tau, phi = (np.zeros((1, len(ix))) for _ in range(4))
        gsim.compute(c[ix], [PGA()], mean, sig, tau, phi)
        out[:, ix] = mean[0], sig[0]
    assert np.isfinite(out).all(), cls
    return out[0], out[1]

def main():
    src = "openquake.engine " + version("openquake.engine")
    first, new = (json.load(open(os.path.join(ROOT, f + ".json"))) for f in ("strong_motion", "indian_records"))
    rec, ev, grid = first["records"] + new["records"], first["events"] | new["events"], json.load(open(os.path.join(ROOT, "station_vs30.json")))["vs30"]
    # Vs30 of the station list, or of the grid where the list has only the default of 760 m/s (or nothing)
    vs = np.array([r["vs30"] if r.get("vs30") not in (None, 760) else grid.get(f"{r['slat']:.4f},{r['slon']:.4f}", 760) for r in rec], float)
    rock, site, out = contexts(rec, ev, np.full(len(vs), 760.0)), contexts(rec, ev, vs), {}
    for group, models in (("crustal", CRUSTAL), ("slab", SLAB)):
        out[group] = {}
        for cls, name in models.items():
            m, s = predict(cls, rock, group == "slab")
            out[group][name] = dict(ln=[round(float(x), 4) for x in m], sigma=[round(float(x), 3) for x in s], lnSite=[round(float(x), 4) for x in predict(cls, site, group == "slab")[0]])
    out["stable"] = {name: dict(ln=[round(float(x), 4) for x in m], sigma=[round(float(x), 3) for x in s]) for name, (m, s) in ((name, predict(cls, rock, False)) for cls, name in STABLE.items())}
    json.dump(dict(source=src, n=len(vs), **out), open(os.path.join(ROOT, "gmpe_candidates.json"), "w"), separators=(",", ":"))
    # rock predictions at the places where shaking was felt (M >= 5)
    f, felt = json.load(open(os.path.join(ROOT, "macroseismic.json"))), {}
    for group, models, deep in (("crustal", CRUSTAL, False), ("slab", SLAB, True), ("stable", STABLE, False)):
        ix = [i for i, r in enumerate(f["records"]) if mw(f["events"][r["ev"]]["mag"], f["events"][r["ev"]]["magType"]) >= 5 and (f["events"][r["ev"]]["depth"] > 50) == deep]
        ctx = contexts([f["records"][i] for i in ix], f["events"], np.full(len(ix), 760.0))
        felt[group] = dict(index=ix, ln={name: [round(float(x), 2) for x in predict(cls, ctx, deep)[0]] for cls, name in models.items()})
    json.dump(dict(source=src, **felt), open(os.path.join(ROOT, "gmpe_candidates_felt.json"), "w"), separators=(",", ":"))
    print({k: len(v) for k, v in out.items()}, len(vs), "records,", {k: len(v["index"]) for k, v in felt.items()}, "felt observations")

if __name__ == "__main__":
    main()
