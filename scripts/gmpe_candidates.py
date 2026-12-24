"""Median PGA from published ground-motion models at every record in data/strong_motion.json (on 760 m/s rock, and with
each model's own soil term) and at every felt report in data/macroseismic.json, computed with the reference code of the
OpenQuake engine. scripts/gmpe_test.mjs scores these predictions against the observations.
Needs `pip install openquake.engine` (not needed by the site itself). Run: python3 scripts/gmpe_candidates.py
"""
import json, os
import numpy as np
if not hasattr(np, "RankWarning"):
    np.RankWarning = np.exceptions.RankWarning
from importlib.metadata import version
from openquake.hazardlib.gsim import get_available_gsims
from openquake.hazardlib.imt import PGA

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
# class in OpenQuake -> name used in the paper
CRUSTAL = {
    "SharmaEtAl2009": "Sharma et al. 2009 (Himalaya, Zagros)", "ZhaoEtAl2006Asc": "Zhao et al. 2006 (Japan)", "Kanno2006Shallow": "Kanno et al. 2006 (Japan)",
    "BooreAtkinson2008": "Boore & Atkinson 2008", "CampbellBozorgnia2008": "Campbell & Bozorgnia 2008", "AkkarBommer2010": "Akkar & Bommer 2010 (Europe, Middle East)",
    "AbrahamsonEtAl2014": "Abrahamson et al. 2014", "AbrahamsonEtAl2014RegCHN": "Abrahamson et al. 2014, China", "BooreEtAl2014": "Boore et al. 2014", "BooreEtAl2014HighQ": "Boore et al. 2014, China/Turkey",
    "CampbellBozorgnia2014": "Campbell & Bozorgnia 2014", "ChiouYoungs2014": "Chiou & Youngs 2014", "CauzziEtAl2014": "Cauzzi et al. 2015 (global)",
    "NathEtAl2012": "Nath et al. 2012 (Shillong)",  # two versions, for earthquakes above and below 25 km
}
SLAB = {
    "SharmaEtAl2009": "Sharma et al. 2009 (Himalaya, Zagros)", "AtkinsonBoore2003SSlab": "Atkinson & Boore 2003", "ZhaoEtAl2006SSlab": "Zhao et al. 2006 (Japan)", "Kanno2006Deep": "Kanno et al. 2006 (Japan)",
    "LinLee2008SSlab": "Lin & Lee 2008 (Taiwan)", "Gupta2010SSlab": "Gupta 2010 (Indo-Burma)", "AbrahamsonEtAl2015SSlab": "Abrahamson et al. 2016 (BC Hydro)",
    "AbrahamsonGulerce2020SSlab": "Abrahamson & Gulerce 2020", "ParkerEtAl2020SSlab": "Parker et al. 2020",
}

# Stable continental crust, all on 760 m/s rock. Raghukanth & Iyengar (2007) is added in scripts/gmpe_test.mjs.
STABLE = {
    "SomervilleEtAl2009NonCratonic_SS14": "Somerville et al. 2009, non-cratonic (Australia)", "SomervilleEtAl2009YilgarnCraton_SS14": "Somerville et al. 2009, cratonic (Australia)", "Allen2012_SS14": "Allen 2012 (Australia)",
    "EasternCan15Mid": "Atkinson & Adams 2013 (eastern Canada)", "AtkinsonBoore2006": "Atkinson & Boore 2006 (eastern North America)", "Atkinson2008prime": "Atkinson 2008, updated 2011 (eastern North America)",
    "PezeshkEtAl2011NEHRPBC": "Pezeshk et al. 2011 (eastern North America)", "Campbell2003MwNSHMP2008": "Campbell 2003 (eastern North America)", "FrankelEtAl1996MwNSHMP2008": "Frankel et al. 1996 (eastern North America)",
    "SilvaEtAl2002MwNSHMP2008": "Silva et al. 2002 (eastern North America)", "SomervilleEtAl2001NSHMP2008": "Somerville et al. 2001 (eastern North America)", "TavakoliPezeshk2005MwNSHMP2008": "Tavakoli & Pezeshk 2005 (eastern North America)",
    "ToroEtAl1997MwNSHMP2008": "Toro et al. 1997 (eastern North America)",
}

def contexts(rec, ev, vs30):
    """OpenQuake context for each record, on ground with the given Vs30."""
    n, col = len(rec), lambda f: np.array([f(r, ev[r["ev"]]) for r in rec], float)
    mag, depth = col(lambda r, e: e["mag"]), col(lambda r, e: e["depth"])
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
def predict(cls, ctx, slab):
    c = ctx.copy()
    if slab:  # models written for shallow events get the hypocentral distance
        c["rjb"] = c["rhypo"]
    if cls.startswith("Abrahamson") and "2014" in cls:  # its own average basin depth
        c["z1pt0"] = -1
    if cls == "NathEtAl2012":
        deep, a, b = c["hypo_depth"] >= 25, predict(cls + "Upper", ctx, slab), predict(cls + "Lower", ctx, slab)
        return np.where(deep, b[0], a[0]), np.where(deep, b[1], a[1])
    mean, sig, tau, phi = (np.zeros((1, len(c))) for _ in range(4))
    G[cls]().compute(c, [PGA()], mean, sig, tau, phi)
    assert np.isfinite(mean).all(), cls
    return mean[0], sig[0]

def main():
    src = "openquake.engine " + version("openquake.engine")
    d = json.load(open(os.path.join(ROOT, "strong_motion.json")))
    vs = np.array([r["vs30"] or 760 for r in d["records"]], float)
    rock, site, out = contexts(d["records"], d["events"], np.full(len(vs), 760.0)), contexts(d["records"], d["events"], vs), {}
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
        ix = [i for i, r in enumerate(f["records"]) if f["events"][r["ev"]]["mag"] >= 5 and (f["events"][r["ev"]]["depth"] > 50) == deep]
        ctx = contexts([f["records"][i] for i in ix], f["events"], np.full(len(ix), 760.0))
        felt[group] = dict(index=ix, ln={name: [round(float(x), 2) for x in predict(cls, ctx, deep)[0]] for cls, name in models.items()})
    json.dump(dict(source=src, **felt), open(os.path.join(ROOT, "gmpe_candidates_felt.json"), "w"), separators=(",", ":"))
    print({k: len(v) for k, v in out.items()}, len(vs), "records,", {k: len(v["index"]) for k, v in felt.items()}, "felt observations")

if __name__ == "__main__":
    main()
