#!/usr/bin/env python3
"""Building losses from the Global Earthquake Model (GEM) Foundation: India's residential building mix (2025) and the
published vulnerability curve of each class, plus the curves of the same concrete frames built to a higher code level
(used for the retrofit study). Output: data/gem/buildings.json. Nothing is fitted or adjusted here.

Sources, both CC BY-NC-SA 4.0 (see data/gem/README.md):
  exposure      github.com/gem/global_exposure_model, v2026.0.0
  vulnerability github.com/gem/global_vulnerability_model, v2026.0.0
Run: python3 scripts/gem_data.py
"""
import csv, io, json, re, urllib.request
from concurrent.futures import ThreadPoolExecutor

VUL = "5974372ac3f4a99f25d0649eb030fbe596f23b36"
EXP = "e2a74b9ff5c85ee8f1ab8bfd571f3662c28dea30"
RAW = "https://raw.githubusercontent.com/gem/"
IMS = {"PGA": 0, "SA(0.3)": 1, "SA(0.6)": 2, "SA(1.0)": 3}
KINDS = ("structural", "nonstructural", "contents", "fatalities")
# Formal masonry and concrete housing: the classes an insurer could plausibly cover. Adobe, field stone, timber and
# informal housing are left out. Exposure class -> (vulnerability class, short label, storeys).
CLASSES = {
    "MUR+CLBRS/LWAL/CDN+ERN/H:1/RES": ("MUR+CLBRS/LWAL/CDN+ERN/H:1/RES", "Brick masonry, 1 storey", 1),
    "MUR+CLBRS/LWAL/CDN+ERN/H:2/RES": ("MUR+CLBRS/LWAL/CDN+ERN/H:2/RES", "Brick masonry, 2 storeys", 2),
    "MUR+CLBRS/LWAL/CDN+ERN/H:3/RES": ("MUR+CLBRS/LWAL/CDN+ERN/H:3/RES", "Brick masonry, 3 storeys", 3),
    "MCF+CLBRS/LWAL/CDL+ERL/H:1/RES": ("MCF/LWAL/CDL+ERL/H:1/RES", "Confined masonry, 1 storey", 1),
    "MCF+CLBRS/LWAL/CDL+ERL/H:2/RES": ("MCF/LWAL/CDL+ERL/H:2/RES", "Confined masonry, 2 storeys", 2),
    "MCF+CLBRS/LWAL/CDL+ERL/H:3/RES": ("MCF/LWAL/CDL+ERL/H:3/RES", "Confined masonry, 3 storeys", 3),
    "MCF+CLBRS/LWAL/CDL+ERL/H:4-6/RES": ("MCF/LWAL/CDL+ERL/H:5/RES", "Confined masonry, 4-6 storeys", 5),
    "CR/LFINF/CDL+ERM/H:1/RES": ("CR/LFINF/CDL+ERM/H:1/RES", "Concrete frame, 1 storey", 1),
    "CR/LFINF/CDL+ERM/H:2/RES": ("CR/LFINF/CDL+ERM/H:2/RES", "Concrete frame, 2 storeys", 2),
    "CR/LFINF/CDL+ERM/H:3/RES": ("CR/LFINF/CDL+ERM/H:3/RES", "Concrete frame, 3 storeys", 3),
    "CR/LFINF/CDL+ERM/H:4-6/RES": ("CR/LFINF/CDL+ERM/H:5/RES", "Concrete frame, 4-6 storeys", 5),
    "CR/LFINF/CDL+ERM/H:7-10/RES": ("CR/LFINF/CDL+ERM/H:8/RES", "Concrete frame, 7-10 storeys", 8),
}
UPGRADE = {"moderate": "CDM+ERM", "high": "CDH+ERH"}  # code level + ductility of the retrofitted frame

def get(url):
    with urllib.request.urlopen(url, timeout=90) as r:
        return r.read().decode()

def curves(text):
    out = {}
    for m in re.finditer(r'<vulnerabilityFunction id="([^"]+)" dist="[^"]+">(.*?)</vulnerabilityFunction>', text, re.S):
        body = m.group(2)
        nums = lambda tag: [float(v) for v in re.search(rf"<{tag}[^>]*>([^<]+)</{tag}>", body).group(1).split()]
        out[m.group(1)] = (re.search(r'imt="([^"]+)"', body).group(1), nums("imls"), nums("meanLRs"))
    return out

def main():
    v = lambda c, k: f"{RAW}global_vulnerability_model/{VUL}/{c}/vulnerability_{k}.xml"
    urls = [v("South_Asia/India", k) for k in KINDS] + [v("Europe/Turkey", k) for k in KINDS]
    urls.append(f"{RAW}global_exposure_model/{EXP}/South_Asia/India/summaries/Exposure_Summary_Taxonomy.csv")
    with ThreadPoolExecutor(5) as ex:
        text = list(ex.map(get, urls))
    ind, tur = [curves(t) for t in text[:4]], [curves(t) for t in text[4:8]]
    rows = [r for r in csv.DictReader(io.StringIO(text[8])) if r["OCCUPANCY"] == "RES"]
    total = sum(float(r["BLDG_REPL_COST_USD"]) for r in rows)
    sig = lambda x: float(f"{x:.4g}") if x > 1e-6 else 0
    def pack(sets, cid):
        # every GEM curve is tabulated on the same 50 geometric steps from 0.05 to 10 g (rounded differently per file)
        imt = sets[0][cid][0]
        for s in sets:
            assert s[cid][0] == imt and len(s[cid][1]) == 50, cid
            assert all(abs(x / (0.05 * 200 ** (i / 49)) - 1) < 0.01 for i, x in enumerate(s[cid][1])), cid
        return dict(id=cid, im=IMS[imt], **{k: [sig(x) for x in s[cid][2]] for k, s in zip(KINDS, sets)})
    classes = []
    for r in rows:
        if r["TAXONOMY"] not in CLASSES:
            continue
        cid, label, storeys = CLASSES[r["TAXONOMY"]]
        f = lambda k: float(r[k])
        c = dict(label=label, storeys=storeys, exposure=r["TAXONOMY"], costShare=round(f("BLDG_REPL_COST_USD") / total, 5),
                 costPerM2=f("BLDG_REPL_COST_USD") / f("TOTAL_AREA_SQM"), areaM2=f("TOTAL_AREA_SQM") / f("BUILDINGS"),
                 contents=round(f("COST_CONTENTS_USD") / f("BLDG_REPL_COST_USD"), 4), occupantsPerM2=round(f("OCCUPANTS_TOTAL") / f("TOTAL_AREA_SQM"), 5))
        c["costPerM2"], c["areaM2"] = round(c["costPerM2"], 1), round(c["areaM2"], 1)
        c["curve"] = pack(ind, cid)
        if cid.startswith("CR/LFINF"):
            c["upgraded"] = {k: pack(tur, cid.replace("CDL+ERM", lv)) for k, lv in UPGRADE.items()}
            # the same class must have the same structural curve in both national files
            assert ind[0][cid] == tur[0][cid], cid
        classes.append(c)
    assert len(classes) == len(CLASSES)
    classes.sort(key=lambda c: -c["costShare"])
    out = dict(source="GEM Global Exposure Model and Global Vulnerability Model, v2026.0.0", licence="CC BY-NC-SA 4.0",
               exposureCommit=EXP, vulnerabilityCommit=VUL, coveredShare=round(sum(c["costShare"] for c in classes), 4),
               imts=list(IMS), grid=dict(first=0.05, last=10, points=50, spacing="geometric"), classes=classes)
    json.dump(out, open("data/gem/buildings.json", "w"), separators=(",", ":"))
    print(f"{len(classes)} classes, {out['coveredShare']:.1%} of residential replacement cost")

if __name__ == "__main__":
    main()
