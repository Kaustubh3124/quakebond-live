"""Machine-learning triggers for the trigger study (called by scripts/basis_study.mjs).

For every file <case>_<city>_<seed>.csv in the given folder, train on the design years (set = 0) and predict all events.
  gbm, rf, nn  loss indices: predict the logarithm of the portfolio loss from what is known within hours of an earthquake
               (four station records, magnitude, distance, depth, and the PGA the ground-motion model predicts)
  best_all     payout function of any shape: predict the sponsor's layer loss itself from the same information
  best_src     the same from magnitude, distance and depth alone. The mean layer loss given the information is the payout
               with the smallest error variance, so this estimates the ceiling for every circle, box or modelled trigger.
Hyper-parameters were chosen once, by 5-fold cross-validation grouped by simulated year, on one city and seed that the
study does not use. Every model stops by itself when a tenth of the training data no longer improves. Until 29 December 2026
the limit was 400 rounds, too early for the network in the quiet cities; now a model that reaches its limit is an error.
"""
import json, os, sys, time
os.environ["OMP_NUM_THREADS"] = "1"  # one thread per process: the work is split over processes instead
import multiprocessing as mp
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import sklearn
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.model_selection import GroupKFold, cross_val_score
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

FLOOR = 1e-4
GRID = {
    "gbm": [dict(learning_rate=lr, max_leaf_nodes=l, min_samples_leaf=m, max_iter=5000) for lr in (0.03, 0.1) for l in (7, 15, 31) for m in (20, 60)],
    "rf": [dict(n_estimators=200, min_samples_leaf=m, max_features=f) for m in (3, 10, 25) for f in (0.4, 0.8)],
    "nn": [dict(hidden_layer_sizes=h, alpha=a, max_iter=10000, early_stopping=True) for h in ((16,), (32, 16)) for a in (1e-3, 1e-1)],
}
BEST = [dict(learning_rate=lr, max_leaf_nodes=l, min_samples_leaf=m, max_iter=5000) for lr in (0.03, 0.1) for l in (4, 7, 15) for m in (20, 60)]
GRID["best_all"] = GRID["best_src"] = BEST
SOURCE = [7, 8, 9]  # columns of magnitude, distance and depth


def make(kind, p):
    if kind in ("gbm", "best_all", "best_src"):
        return HistGradientBoostingRegressor(early_stopping=True, random_state=0, **p)
    if kind == "rf":
        return RandomForestRegressor(random_state=0, n_jobs=1, **p)
    return make_pipeline(StandardScaler(), MLPRegressor(random_state=0, **p))


def load(path):
    a = np.genfromtxt(path, delimiter=",", names=True)
    r = np.sort(np.column_stack([a[k] for k in ("r1", "r2", "r3", "r4")]), axis=1)
    raw = np.column_stack([a[k] for k in ("r1", "r2", "r3", "r4")])
    X = np.column_stack([raw, r.mean(1), r[:, -1], r[:, -1] - r[:, 0], a["M"], a["lnd"], a["depth"], a["point"]])
    return a, X, np.log(FLOOR + a["loss"])


def task(kind, a, X, y):
    return (X[:, SOURCE] if kind == "best_src" else X), (a["layer"] if kind.startswith("best") else y)


def cv_error(job):
    path, kind, p = job
    a, X, y = load(path)
    X, y = task(kind, a, X, y)
    d = a["set"] == 0
    return -cross_val_score(make(kind, p), X[d], y[d], groups=a["year"][d], cv=GroupKFold(5), scoring="neg_root_mean_squared_error").mean()


def tune(path, pool):
    best, jobs = {}, [(path, kind, p) for kind, grid in GRID.items() for p in grid]
    for (_, kind, p), e in zip(jobs, pool.map(cv_error, jobs)):
        if kind not in best or e < best[kind]["rmse"]:
            best[kind] = dict(params=p, rmse=round(float(e), 4), tried=len(GRID[kind]))
    return best


def run(job):
    path, best = job
    a, X0, y0 = load(path)
    d = a["set"] == 0
    cols, rounds = [a["set"].astype(int), a["year"].astype(int), a["loss"]], {}
    for kind in GRID:
        X, y = task(kind, a, X0, y0)
        m = make(kind, best[kind]["params"]).fit(X[d], y[d])
        q = m.predict(X)
        if kind != "rf":  # a forest has a fixed number of trees
            rounds[kind] = int(m[-1].n_iter_ if kind == "nn" else m.n_iter_)
            if rounds[kind] >= best[kind]["params"]["max_iter"]:
                raise RuntimeError(f"{kind} did not finish learning on {os.path.basename(path)}")
        cols.append(np.where(q < 0.02, 0, np.clip(q, 0, 1)) if kind.startswith("best") else np.maximum(0, np.exp(q) - FLOOR))
    np.savetxt(path[:-4] + ".out.csv", np.column_stack(cols), delimiter=",", header="set,year,loss," + ",".join(GRID), comments="", fmt=["%d", "%d"] + ["%.6g"] * (len(cols) - 2))
    return rounds


if __name__ == "__main__":
    folder, t0 = sys.argv[1], time.time()
    files = sorted(os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".csv") and not f.endswith(".out.csv"))
    tuning = [f for f in files if os.path.basename(f).startswith("TUNE")]
    files = [f for f in files if f not in tuning]
    # "spawn", not "fork": a forked child inherits the state of OpenMP and can wait for it for ever
    with ProcessPoolExecutor(os.cpu_count(), mp_context=mp.get_context("spawn")) as pool:
        best = tune(tuning[0] if tuning else files[0], pool)
        rounds = list(pool.map(run, [(f, best) for f in files]))
    longest = {k: max(r[k] for r in rounds) for k in rounds[0]}
    json.dump(dict(sklearn=sklearn.__version__, chosen=best, features=11, longest=longest), open(os.path.join(folder, "info.json"), "w"))
    print("ML indices:", {k: v["params"] for k, v in best.items()}, f"{time.time() - t0:.0f} s")
