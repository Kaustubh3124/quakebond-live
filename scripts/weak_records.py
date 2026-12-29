"""Why does an independent ranking give our reference model for shallow earthquakes a low mark?

Selvan & Sinha (2024, J. Earthq. Eng. 28(8); open copy arXiv 2410.05918, table 4) score 16 ground-motion models on Indian records
and place Abrahamson et al. (2014) tenth for peak acceleration in the western and central Himalaya: the records are 0.88 standard
deviations stronger than it predicts. This script chooses records the way they did (network PESMOS, M >= 3, any distance up to
366 km, western and central Himalaya and the Indo-Gangetic plain) from the flat-file of Sharma et al. (2025), scores the same
models with the same measures, and then asks how much of the result comes from instruments that only save shaking above a
trigger level. Their records are not listed, so the selection is similar, not equal. Added on 29 December 2026, after the
main results were known; it changes none of them.

Writes data/weak_records.json. Needs openquake.engine, openpyxl and scipy.
Run: python3 scripts/weak_records.py [folder with IGM_Flat-file.xlsx]
"""
import json, math, os
import numpy as np
from importlib.metadata import version
from scipy.optimize import minimize
from scipy.stats import norm
from gmpe_candidates import predict  # also repairs OpenQuake for new versions of numpy
from indian_records import read_flatfile, rupture_distances

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
MMIN, RMAX, BOX = 3.0, 366.0, (25.5, 36.0, 73.0, 88.5)  # their smallest magnitude and largest distance; stations by latitude and longitude
VS30 = {"A": 1050.0, "B": 535.0, "C": 290.0}  # middle of the ranges of the network's site classes: 700-1400, 375-700, 200-375 m/s
# class in OpenQuake, name, and their mean residual, its standard deviation and the score for 0.01 s in the Himalaya
MODELS = [
    ("ZhaoEtAl2006Asc", "Zhao et al. 2006 (Japan)", (-0.08, 1.23, 1.95)),
    ("Kanno2006Shallow", "Kanno et al. 2006 (Japan)", (0.25, 1.09, 2.00)),
    ("Idriss2014", "Idriss 2014", (-0.02, 1.60, 2.76)),
    ("AbrahamsonEtAl2014", "Abrahamson et al. 2014", (0.88, 1.32, 2.81)),
    ("BooreEtAl2014", "Boore et al. 2014", (1.14, 1.47, 3.37)),
    ("ChiouYoungs2014", "Chiou & Youngs 2014", (1.19, 1.47, 3.46)),
    ("CampbellBozorgnia2014", "Campbell & Bozorgnia 2014", (1.49, 1.60, 4.32)),
    ("SharmaEtAl2009", "Sharma et al. 2009 (Himalaya, Zagros)", None),
]
REF, STRONG, CUTS = "Abrahamson et al. 2014", 0.005, (0.002, 0.005)
r2 = lambda x: round(float(x), 2)
r3 = lambda x: round(float(x), 3)


def context(rows, vs30):
    """OpenQuake context: a reverse fault dipping 45 degrees, centred on the origin, of the usual size for the magnitude."""
    n, col = len(rows), lambda k: np.array([r[k] for r in rows], float)
    mag, depth, repi = col("mag"), np.maximum(col("depth"), 1.0), np.maximum(col("repi"), 0.5)
    vs, d = np.array([vs30[r["cls"]] for r in rows]), np.array([rupture_distances(a, b, c) for a, b, c in zip(repi, mag, depth)])
    width = 10 ** (-1.01 + 0.32 * mag)
    f = dict(mag=mag, hypo_depth=depth, rake=np.full(n, 90.0), dip=np.full(n, 45.0), width=width, ztor=np.maximum(0, depth - width * math.sqrt(0.5) / 2),
             rjb=d[:, 0], rrup=np.maximum(d[:, 1], 1.0), rhypo=np.hypot(repi, depth), repi=repi, rx=-d[:, 0], ry0=np.zeros(n), vs30=vs, vs30measured=np.zeros(n), backarc=np.zeros(n), occurrence_rate=np.ones(n))
    f["z1pt0"] = np.exp(-7.15 / 4 * np.log((vs ** 4 + 571.0 ** 4) / (1360.0 ** 4 + 571.0 ** 4)))
    f["z2pt5"] = np.exp(7.089 - 1.144 * np.log(vs))
    ctx = np.recarray(n, dtype=[(k, bool if k in ("vs30measured", "backarc") else float) for k in f] + [("sids", int)])
    for k, v in f.items():
        ctx[k] = v
    ctx["sids"] = np.arange(n)
    return ctx


def measures(z, s):
    """Mean and standard deviation of the normalised residuals, and the score in bits (Scherbaum et al. 2009), as in their table."""
    return dict(mean=r2(z.mean()), sd=r2(z.std()), llh=r2(np.mean(z * z / 2 + np.log(s) + 0.5 * math.log(2 * math.pi)) / math.log(2)))


def fit(e, cut):
    """Bias and scatter by maximum likelihood; `cut` is the residual that a record at the trigger level would have, or None."""
    def nll(p):
        z = (e - p[0]) / math.exp(p[1])
        return np.sum(z * z / 2 + p[1]) + (0 if cut is None else np.sum(norm.logsf((cut - p[0]) / math.exp(p[1]))))
    return minimize(nll, [e.mean(), math.log(e.std())], method="Nelder-Mead", options=dict(xatol=1e-4, fatol=1e-4, maxiter=800)).x


def share(e, cut, ev, B=200):
    """Bias with a 95% interval from resampled earthquakes."""
    ids, rng = np.unique(ev), np.random.default_rng(1)
    by = [np.flatnonzero(ev == i) for i in ids]
    b = [fit(e[k], None if cut is None else cut[k])[0] for k in (np.concatenate([by[j] for j in rng.integers(len(ids), size=len(ids))]) for _ in range(B))]
    return dict(mean=r3(fit(e, cut)[0]), lo=r3(np.percentile(b, 2.5)), hi=r3(np.percentile(b, 97.5)), n=len(e))


def slope(e, cut, x, ev, B=200, at=(0.002, 0.005, 0.03)):
    """Bias as a line in ln(expected shaking), with 95% intervals; also the bias at the levels `at` (g)."""
    def line(k):
        def nll(p):
            b, s = p[0] + p[1] * x[k], math.exp(p[2])
            z = (e[k] - b) / s
            return np.sum(z * z / 2 + p[2]) + np.sum(norm.logsf((cut[k] - b) / s))
        return minimize(nll, [0, -0.2, 0], method="Nelder-Mead", options=dict(xatol=1e-4, fatol=1e-4, maxiter=3000)).x
    ids, rng = np.unique(ev), np.random.default_rng(1)
    by = [np.flatnonzero(ev == i) for i in ids]
    p, b = line(np.arange(len(e))), np.array([line(np.concatenate([by[j] for j in rng.integers(len(ids), size=len(ids))])) for _ in range(B)])
    band = lambda v, d: dict(mean=r3(v), lo=r3(np.percentile(d, 2.5)), hi=r3(np.percentile(d, 97.5)))
    lift = lambda g: math.log(g / STRONG)
    return dict(slope=band(p[1], b[:, 1]), at=[dict(expected=g, **band(p[0] + p[1] * lift(g), b[:, 0] + b[:, 1] * lift(g))) for g in at])


def main():
    ok = lambda r: r["net"] == "PESMOS" and r["mag"] >= MMIN and r["repi"] <= RMAX and BOX[0] <= r["slat"] <= BOX[1] and BOX[2] <= r["slon"] <= BOX[3] and r["cls"] in VS30 and r["gm"] > 0
    rows = [r for r in read_flatfile() if ok(r)]
    obs, mag, ev = np.log([r["gm"] for r in rows]), np.array([r["mag"] for r in rows]), np.array([r["quake"] for r in rows])
    pred = {name: predict(cls, context(rows, VS30), False) for cls, name, _ in MODELS}
    z = {name: (obs - m) / s for name, (m, s) in pred.items()}
    m, s = pred[REF]
    strong = m >= math.log(STRONG)
    out = dict(source="openquake.engine " + version("openquake.engine"), reference=REF, n=len(rows), events=len(set(ev)), theirs=dict(n=465, events=122, himalaya=356), mmin=MMIN, rmax=RMAX,
               classes={k: sum(r["cls"] == k for r in rows) for k in VS30},
               models=[dict(name=name, theirs=t and dict(mean=t[0], sd=t[1], llh=t[2]), rebuilt=measures(z[name], pred[name][1]), strong=measures(z[name][strong], pred[name][1][strong])) for _, name, t in MODELS],
               strong=dict(level=STRONG, n=int(strong.sum()), events=len(set(ev[strong]))))
    # what a perfect model would show if only shaking above a threshold were saved: the mean of a normal distribution cut off below it
    perfect = lambda g: (lambda a: np.exp(norm.logpdf(a) - norm.logsf(a)))((math.log(g) - m) / s)
    above = lambda k: dict(n=int(k.sum()), mean=r2(z[REF][k].mean()), perfect=r2(perfect(CUTS[0])[k].mean()))
    part = lambda k: dict(n=int(k.sum()), mean=r2(z[REF][k].mean()), expected=float(f"{math.exp(np.median(m[k])):.2g}"), recorded=float(f"{math.exp(np.median(obs[k])):.2g}"), above=above(k & (obs >= math.log(CUTS[0]))))
    out["byMag"] = [dict(lo=a, hi=b, **part((mag >= a) & (mag < b))) for a, b in ((3, 4), (4, 4.5), (4.5, 5.75), (5.75, 8))]
    out["byExpected"] = [dict(lo=a, hi=b, **part((np.exp(m) >= a) & (np.exp(m) < b))) for a, b in ((0, 0.001), (0.001, 0.0025), (0.0025, 0.005), (0.005, 0.02), (0.02, 1))]
    out["perfect"] = [dict(threshold=g, n=int(k.sum()), recorded=r2(z[REF][k].mean()), expected=r2(perfect(g)[k].mean())) for g in CUTS for k in (obs >= math.log(g),)]
    # recorded over predicted, with the threshold ignored and with the threshold in the likelihood
    out["cut"] = []
    for label, k in (("M3 and above", mag >= 3), ("M3 to 4.5", mag < 4.5), ("M4.5 and above", mag >= 4.5)):
        q = lambda g: k & (obs >= math.log(g))
        out["cut"].append(dict(label=label, ignored=share((obs - m)[k], None, ev[k]), cuts=[share((obs - m)[q(g)], (math.log(g) - m)[q(g)], ev[q(g)]) for g in CUTS]))
    # does the misfit depend on the expected shaking? recorded over predicted at three levels, with the threshold in the likelihood
    out["slope"] = [dict(threshold=g, **slope((obs - m)[q], (math.log(g) - m)[q], (m - math.log(STRONG))[q], ev[q])) for g in CUTS for q in (obs >= math.log(g),)]
    # the site classes give only a range of velocities: the result with 760 m/s for class A
    a760 = [predict(cls, context(rows, VS30 | {"A": 760.0}), False) for cls, name, _ in MODELS if name == REF][0]
    out["classA760"] = measures((obs - a760[0]) / a760[1], a760[1])
    json.dump(out, open(os.path.join(ROOT, "weak_records.json"), "w"), separators=(",", ":"))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
