"""Addition to the third test: do the models expect the right number of strong records?
The rules are in the section "Addition of 29 December 2026" of docs/protocol-third-test.md. They and this program were published
before GEM opened its file on 31 December 2026. The program of the main test, scripts/third_test.py, is not changed; its functions
read the file, choose the records and correct them to rock.

Run: python3 scripts/third_test_strong.py flatfile.csv   writes data/third_test_strong.json
     python3 scripts/third_test_strong.py --check        the same count on our two Indian sets; must repeat data/gmpe_test.json
Needs openquake.engine.
"""
import json, math, os, sys
import numpy as np
from scipy.stats import norm
import third_test as T
from gmpe_candidates import ROOT, contexts, predict

LEVELS, DRAWS, BLOCK = (0.05, 0.1), 20000, 1000
INDIA = json.load(open(os.path.join(ROOT, "gmpe_test.json")))
A, B = INDIA["second"]["local"]["coef"]  # the correction of the reference found in India: ln(recorded / predicted) = A + B (M - 6)


def models(rows):
    """Recorded peaks on rock, and for each model the median and the published scatter at every record, all as natural logarithms."""
    ev = {i: dict(mag=r["mag"], magType="mw", depth=r["depth"], rake=r["rake"]) for i, r in enumerate(rows)}
    rec = [dict(ev=i, rjb=r["rjb"], rrup=r["rrup"], repi=r["repi"] or r["rjb"], rhypo=math.hypot(r["repi"] or r["rjb"], r["depth"])) for i, r in enumerate(rows)]
    rock, mag, res = contexts(rec, ev, np.full(len(rows), 760.0)), np.array([r["mag"] for r in rows]), lambda k: np.array([r["res"][k] for r in rows])
    ask, s = predict("AbrahamsonEtAl2014", rock, False)
    y, old = res("ask") + ask, predict("SharmaEtAl2009", rock, False)[1]
    # part of the variance that belongs to the earthquake, in Abrahamson et al. (2014)
    tau, phi = np.interp(mag, [5, 7], [0.47, 0.36]), np.interp(mag, [4, 6], [0.754, 0.520])
    return y, tau ** 2 / (tau ** 2 + phi ** 2), dict(ask=(ask, s), corrected=(ask + A + B * (mag - 6), s), faulting=(y - res("faulting"), old), sharma=(y - res("sharma"), old), kanno=predict("Kanno2006Shallow", rock, False))


def count(rows):
    """Seen and expected number of records above each level, their ratio with a 95% interval (earthquakes resampled), and how often
    a model that is exactly right would give as few or as many: every earthquake and every record draw their own deviation."""
    y, part, M = models(rows)
    at, pick = T.resample(rows)
    seen = [dict(records=int((y >= math.log(g)).sum()), earthquakes=len(set(at[y >= math.log(g)]))) for g in LEVELS]
    few, many, rng = {k: np.zeros(len(LEVELS)) for k in M}, {k: np.zeros(len(LEVELS)) for k in M}, np.random.default_rng(3)
    for _ in range(DRAWS // BLOCK):
        noise = rng.standard_normal((BLOCK, at.max() + 1))[:, at] * np.sqrt(part) + rng.standard_normal((BLOCK, len(rows))) * np.sqrt(1 - part)
        for k, (m, s) in M.items():
            made = m + s * noise
            for j, g in enumerate(LEVELS):
                n = (made >= math.log(g)).sum(1)
                few[k][j] += (n <= seen[j]["records"]).sum()
                many[k][j] += (n >= seen[j]["records"]).sum()
    out = dict(records=len(rows), earthquakes=int(at.max() + 1), levels=LEVELS, seen=seen, models={})
    for k, (m, s) in M.items():
        out["models"][k] = []
        for j, g in enumerate(LEVELS):
            hit, p = (y >= math.log(g)).astype(float), norm.sf((math.log(g) - m) / s)
            a, b = (np.bincount(at, v)[pick].sum(1) for v in (hit, p))
            out["models"][k].append(dict(expected=round(float(p.sum()), 1), ratio=T.interval(hit.sum() / p.sum(), a / b), few=round(float(few[k][j] / DRAWS), 4), many=round(float(many[k][j] / DRAWS), 4)))
    return out


def iran(rows):
    """The records of part A of the main test (the same rules), and the two questions of the addition."""
    q = T.add_residuals([r for r in rows if r["db"] == "iran_2024" and T.complete(r) and r["depth"] <= 50 and 24 <= r["lat"] <= 40 and 44 <= r["lon"] <= 63.5 and r["mag"] >= 4.5 and r["rjb"] <= 400 and r["t"].year >= 2008], 0.01)
    main = [r for r in q if r["keep"] and T.central(r)]
    if not main:
        sys.exit("no Iranian records pass the rules")
    c = count(main)
    ref = c["models"]["ask"][1]
    enough = c["earthquakes"] >= 10 and c["records"] >= 50 and ref["expected"] >= 10
    out = dict(main=c, verdict="too few records for a verdict" if not enough else "expects too many" if ref["few"] < 0.05 else "expects too few" if ref["many"] < 0.05 else "in line with the records")
    out["parts"] = {k: count(v) for k, v in dict(small=[r for r in main if r["mag"] < 5.75], large=[r for r in main if r["mag"] >= 5.75], no_screen=[r for r in q if T.central(r)]).items() if v}
    return out


def show(name, c):
    print(name, c["records"], "records of", c["earthquakes"], "earthquakes; seen", ", ".join(f"{s['records']} above {g} g (in {s['earthquakes']} earthquakes)" for g, s in zip(LEVELS, c["seen"])))
    for k, v in c["models"].items():
        print("  ", k.ljust(10), " | ".join(f"above {g} g: expected {q['expected']}, seen/expected {q['ratio']['mean']} [{q['ratio']['lo']}, {q['ratio']['hi']}], as few by chance {q['few']}, as many {q['many']}" for g, q in zip(LEVELS, v)))


def check():
    """The count on our own records must give the published numbers of scripts/gmpe_test.mjs."""
    q = [r for r in T.add_residuals([r for r in T.ours() if r["set"] != "ktm" and not r["doubt"] and T.crustal(r)], 0.005) if r["keep"]]
    c, js, ok = count([r for r in q if T.central(r)]), INDIA["strong"], True
    show("INDIA", c)
    for k, name in dict(ask="tested", corrected="corrected", faulting="indiaMech", sharma="india", kanno="kanno").items():
        for j, g in enumerate(LEVELS):
            mine, odds = c["models"][k][j], js["chance"][name]
            theirs = js["models"][name][j] if name != "kanno" else next(v for v in js["published"] if v["name"].startswith("Kanno"))["count"][j]
            ok &= c["seen"][j]["records"] == js["seen"][j]["n"] and abs(mine["expected"] - theirs["expected"]) <= max(0.15, 0.01 * theirs["expected"]) and max(abs(mine["few"] - odds["few"][j]), abs(mine["many"] - odds["many"][j])) < 0.015
    print("same as data/gmpe_test.json" if ok else "DIFFERENT from data/gmpe_test.json")
    sys.exit(0 if ok else 1)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if sys.argv[1] == "--check":
        check()
    out = dict(source="GEM Global Flatfile version 2027, doi 10.5281/zenodo.25425903", iran=iran(list(T.read(sys.argv[1]))))
    json.dump(out, open(os.path.join(ROOT, "third_test_strong.json"), "w"), separators=(",", ":"))
    show("IRAN", out["iran"]["main"])
    print("->", out["iran"]["verdict"])
    for k, c in out["iran"].get("parts", {}).items():
        show(k, c)


if __name__ == "__main__":
    main()
