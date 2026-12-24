"""Ground velocity (Vs30, m/s) at every recording station and every place with a felt report.

ShakeMap station lists give a Vs30 for each station, but stations outside the area of the map carry the default of
760 m/s. That concerned 154 of the 349 records of the first set, all of them beyond 100 km. This script reads the value
for every place from the grid of a ShakeMap that covers it, so that all records are treated alike. The grids hold the
global mosaic of the U.S. Geological Survey, which is estimated from topography where nothing was measured.

Reads data/strong_motion.json, data/indian_records.json and data/macroseismic.json; writes data/station_vs30.json.
Run after scripts/fetch_strong_motion.mjs and scripts/indian_records.py: python3 scripts/station_vs30.py [folder for downloads]
"""
import json, os
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree
import indian_records as I

FILES = ("strong_motion", "indian_records", "macroseismic")
key = lambda lat, lon: f"{lat:.4f},{lon:.4f}"


def map_of(eid=None, detail=None):
    """Extent and grid address of the preferred ShakeMap of an earthquake."""
    body = I.get(detail or f"{I.FDSN}&eventid={eid}")
    for m in json.loads(body)["properties"]["products"].get("shakemap", [])[:1] if body else []:
        p, g = m["properties"], m["contents"].get("download/grid.xml")
        if g and "minimum-latitude" in p:
            return tuple(float(p[k]) for k in ("minimum-latitude", "maximum-latitude", "minimum-longitude", "maximum-longitude")), g["url"]


def read_grid(url, places):
    """Vs30 at the grid node next to each place, and the spacing of the grid in degrees."""
    x = ElementTree.fromstring(I.get(url))
    ns = x.tag[: x.tag.index("}") + 1]
    names, spec = [f.get("name") for f in x.iter(ns + "grid_field")], x.find(ns + "grid_specification")
    if "SVEL" not in names:
        return {}, None
    iv = names.index("SVEL")
    lon0, lon1, lat0, lat1, nx, ny = (float(spec.get(k)) for k in ("lon_min", "lon_max", "lat_min", "lat_max", "nlon", "nlat"))
    dx, dy, lines, out = (lon1 - lon0) / (nx - 1), (lat1 - lat0) / (ny - 1), [l for l in x.find(ns + "grid_data").text.split("\n") if l.strip()], {}
    for lat, lon in places:
        i, j = round((lat1 - lat) / dy), round((lon - lon0) / dx)
        if 0 <= i < ny and 0 <= j < nx:
            v = lines[int(i * nx + j)].split()
            assert abs(float(v[0]) - lon) < dx and abs(float(v[1]) - lat) < dy, (url, lat, lon, v[:2])
            out[key(lat, lon)] = round(float(v[iv]))
    return out, dy


def main():
    data = {f: json.load(open(os.path.join(I.ROOT, f + ".json"))) for f in FILES}
    todo = {(r["slat"], r["slon"]) for d in data.values() for r in d["records"]}
    print(len(todo), "places")
    with ThreadPoolExecutor(6) as ex:
        maps = [m for m in ex.map(map_of, sorted({e for d in data.values() for e in d["events"]})) if m]
    vs, used = {}, []
    inside = lambda box, s: box[0] < s[0] < box[1] and box[2] < s[1] < box[3]

    def cover(maps):
        while todo and maps:
            box, url = best = max(maps, key=lambda m: (sum(inside(m[0], s) for s in todo), m[1]))
            maps.remove(best)
            hit = [s for s in todo if inside(box, s)]
            if not hit:
                break
            got, step = read_grid(url, hit)
            vs.update(got)
            used.append(dict(grid=url.split("/product/")[-1], spacing=step and round(step, 4), places=len(got)))
            todo.difference_update(s for s in hit if key(*s) in got)

    cover(maps)
    # places that none of these maps covers: any other ShakeMap nearby
    extra = {}
    for lat, lon in sorted(todo):
        q = json.loads(I.get(f"{I.FDSN}&producttype=shakemap&latitude={lat}&longitude={lon}&maxradiuskm=250&minmagnitude=4.5&orderby=magnitude&limit=6") or b'{"features":[]}')
        extra.update({e["id"]: e["properties"]["detail"] for e in q["features"]})
    with ThreadPoolExecutor(6) as ex:
        cover([m for m in ex.map(lambda u: map_of(detail=u), extra.values()) if m])

    # how well do the grids repeat the values of the station lists, where those are not the default?
    import math
    d = [math.log(vs[key(r["slat"], r["slon"])] / r["vs30"]) for r in data["strong_motion"]["records"] if r["vs30"] and r["vs30"] != 760 and key(r["slat"], r["slon"]) in vs]
    default = [r for r in data["strong_motion"]["records"] if r["vs30"] == 760]
    out = dict(source="SVEL of ShakeMap grids, U.S. Geological Survey", grids=used, missing=[key(*s) for s in sorted(todo)],
               check=dict(n=len(d), meanLogRatio=round(sum(d) / len(d), 3), sdLogRatio=round(math.sqrt(sum(x * x for x in d) / len(d) - (sum(d) / len(d)) ** 2), 3), defaults=len(default), defaultsNearest=min(r["rjb"] for r in default)),
               vs30=dict(sorted(vs.items())))
    json.dump(out, open(os.path.join(I.ROOT, "station_vs30.json"), "w"), separators=(",", ":"))
    print(len(vs), "values from", len(used), "grids; missing", out["missing"], "| check", out["check"], "| spacing", sorted({u["spacing"] for u in used if u["spacing"]}))


if __name__ == "__main__":
    main()
