"""Machine-learning loss indices for the trigger study (called by scripts/basis_study.mjs).

For every file <city>_<seed>.csv in the given folder: train each model on the design years (set = 0) to predict the
logarithm of the portfolio loss from what is known within hours of an earthquake (four station records, magnitude,
distance, depth, and the PGA the ground-motion model predicts), then predict all events. Hyper-parameters were chosen
once, by 5-fold cross-validation grouped by simulated year, on one city and seed that the study does not use.
"""
import json, os, sys, time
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
    "gbm": [dict(learning_rate=lr, max_leaf_nodes=l, min_samples_leaf=m, max_iter=400) for lr in (0.03, 0.1) for l in (7, 15, 31) for m in (20, 60)],
    "rf": [dict(n_estimators=200, min_samples_leaf=m, max_features=f) for m in (3, 10, 25) for f in (0.4, 0.8)],
    "nn": [dict(hidden_layer_sizes=h, alpha=a, max_iter=400, early_stopping=True) for h in ((16,), (32, 16)) for a in (1e-3, 1e-1)],
}


def make(kind, p):
    if kind == "gbm":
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


def tune(path):
    a, X, y = load(path)
    d = a["set"] == 0
    best = {}
    for kind, grid in GRID.items():
        s = [-cross_val_score(make(kind, p), X[d], y[d], groups=a["year"][d], cv=GroupKFold(5), scoring="neg_root_mean_squared_error").mean() for p in grid]
        i = int(np.argmin(s))
        best[kind] = dict(params=grid[i], rmse=round(float(s[i]), 4), tried=len(grid))
    return best


def run(job):
    path, best = job
    a, X, y = load(path)
    d = a["set"] == 0
    cols = [a["set"].astype(int), a["year"].astype(int), a["loss"]]
    for kind in GRID:
        m = make(kind, best[kind]["params"]).fit(X[d], y[d])
        cols.append(np.maximum(0, np.exp(m.predict(X)) - FLOOR))
    np.savetxt(path[:-4] + ".out.csv", np.column_stack(cols), delimiter=",", header="set,year,loss,gbm,rf,nn", comments="", fmt=["%d", "%d", "%.6g", "%.6g", "%.6g", "%.6g"])


if __name__ == "__main__":
    folder, t0 = sys.argv[1], time.time()
    files = sorted(os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".csv") and not f.endswith(".out.csv"))
    tuning = [f for f in files if os.path.basename(f).startswith("TUNE")]
    files = [f for f in files if f not in tuning]
    best = tune(tuning[0] if tuning else files[0])
    with ProcessPoolExecutor(os.cpu_count()) as ex:
        list(ex.map(run, [(f, best) for f in files]))
    json.dump(dict(sklearn=sklearn.__version__, chosen=best, features=11, seconds=round(time.time() - t0, 1)), open(os.path.join(folder, "info.json"), "w"))
    print("ML indices:", {k: v["params"] for k, v in best.items()}, f"{time.time() - t0:.0f} s")
