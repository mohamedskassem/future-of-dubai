"""Community outlines for build-city.py.

Dubai Municipality's community boundaries are not open for automated download, so this uses the polygons the open map
has (Overture divisions, from OpenStreetMap) and matches them to the official list: by name where the polygon is also in
the right place ("name"), then a polygon holding one unmatched centre ("place"). A polygon holding several unmatched
centres is shared between them by nearest centre ("shared"), and a community the open map does not draw gets the free
ground nearest its centre ("nearest"). The last two are approximate and are marked so in the data.
"""
import csv, difflib, json, re, sys
import numpy as np, shapely, pyarrow.parquet as pq
from pyproj import Transformer
FWD = Transformer.from_crs(4326, 32640, always_xy=True); INV = Transformer.from_crs(32640, 4326, always_xy=True)
ORD = {"first": "1", "second": "2", "third": "3", "fourth": "4", "fifth": "5", "sixth": "6", "seventh": "7", "eighth": "8", "ninth": "9", "tenth": "10"}
SWAP = [("qouz", "quoz"), ("jumeira ", "jumeirah "), ("nadd", "nad"), ("shiba", "sheba"), ("muhaisanah", "muhaisnah"), ("khwaneej", "khawaneej"), ("warqaa", "warqa"), ("zaabeel", "zabeel"), ("ind ", "industrial "),
        ("industrial area", "industrial"), ("center", "centre"), ("hebiah", "hebiah"), ("meaisem", "meaisem"), ("me aisem", "meaisem"), ("saih", "saih"), ("jabal", "jebel"), ("thanyah", "thanyah"), ("thanya ", "thanyah "), ("suqeim", "suqeim"), ("sufouh", "sufouh"), ("soufouh", "sufouh"), ("barsha south", "barsha south"), ("garhoud", "garhoud"), ("mankhool", "mankhool")]
def norm(s):
    s = re.sub(r"[’'`.\-/]", "", s.lower()); s = re.sub(r"\s+", " ", s).strip() + " "
    for a, b in SWAP: s = s.replace(a, b)
    s = re.sub(r"\bal ", "", s)
    return " ".join(ORD.get(w, w) for w in s.split())
def number(s):
    m = re.search(r"\b(\d+)\b", s); return m.group(1) if m else ""

def build(areas_path, folder, min_pop=0):
    A = pq.read_table(areas_path, columns=["geometry", "subtype", "region", "class", "names"]).to_pandas()
    A = A[(A.region == "AE-DU") & (A["class"] != "maritime")]
    land = shapely.unary_union(shapely.from_wkb(A[A.subtype.isin(["region", "macrohood", "neighborhood", "locality"])].geometry.values))
    P = A[A.subtype.isin(["macrohood", "neighborhood", "locality"])].reset_index(drop=True)
    def en(n):
        c = n.get("common"); c = dict(c) if c is not None and not isinstance(c, dict) else (c or {})
        return c.get("en") or n.get("primary") or ""
    proj = lambda g: shapely.transform(g, lambda c: np.c_[FWD.transform(c[:, 0], c[:, 1])])
    polys = [shapely.make_valid(proj(g)) for g in shapely.from_wkb(P.geometry.values)]; names = [norm(en(n)) for n in P.names]; landm = shapely.make_valid(proj(land))
    centre = {r["community_no"]: r for r in csv.DictReader(open(f"{folder}/communities.csv", encoding="utf-8-sig")) if r["centroid_lon"]}
    pop = {r["community_no"]: int(r["pop_2025"] or 0) for r in csv.DictReader(open(f"{folder}/population_by_community.csv", encoding="utf-8-sig"))}
    cross = {}
    for r in csv.DictReader(open(f"{folder}/crosswalk_community_area.csv", encoding="utf-8-sig")): cross.setdefault(r["community_no"], []).extend([r["area_name_en"], *(r["known_as"] or "").split(";")])
    C = [{"no": k, "names": {norm(r["dm_name_en"]), norm(r["dsc_name_en"] or r["dm_name_en"]), *(norm(x) for x in cross.get(k, []) if x.strip())}, "raw": r["dm_name_en"], "pop": pop.get(k, 0), "pt": shapely.Point(*FWD.transform(float(r["centroid_lon"]), float(r["centroid_lat"])))} for k, r in centre.items() if 54.88 < float(r["centroid_lon"]) < 55.65]
    tree = shapely.STRtree(polys); taken = {}
    # 1. By name, where the polygon is also in the right place.
    for ci, c in enumerate(C):
        best = (0, None)
        for pi in tree.query(c["pt"].buffer(4000)):
            g = polys[pi]; near = g.contains(c["pt"]) or g.centroid.distance(c["pt"]) < 2500
            if not near: continue
            for nm in c["names"]:
                if number(nm) != number(names[pi]): continue
                s = difflib.SequenceMatcher(None, nm, names[pi]).ratio()
                if s > best[0]: best = (s, pi)
        c["sim"], c["poly"] = best
    for c in sorted(C, key=lambda c: -c["sim"]):
        if c["sim"] >= 0.84 and c["poly"] not in taken: taken[c["poly"]] = c; c["how"] = "name"
        else: c["poly"] = None
    # 2. A polygon that holds one unmatched centre and no other.
    inside = [[ci for ci, c in enumerate(C) if c.get("how") is None and g.contains(c["pt"])] for g in polys]
    for pi in sorted(range(len(polys)), key=lambda i: polys[i].area):
        if pi in taken: continue
        left = [ci for ci in inside[pi] if C[ci].get("how") is None]
        if len(left) == 1: c = C[left[0]]; c["poly"], c["how"] = pi, "place"; taken[pi] = c
    # 3. A polygon that holds several unmatched centres is shared out between them by nearest centre.
    for pi in sorted(range(len(polys)), key=lambda i: polys[i].area):
        if pi in taken: continue
        left = [ci for ci in inside[pi] if C[ci].get("how") is None]
        if len(left) >= 2:
            cells = shapely.voronoi_polygons(shapely.MultiPoint([C[ci]["pt"] for ci in left]), extend_to=polys[pi].envelope.buffer(20000))
            for ci in left:
                cell = next(g for g in cells.geoms if g.contains(C[ci]["pt"])); C[ci]["shape"] = polys[pi].intersection(cell); C[ci]["how"] = "shared"
            taken[pi] = None
    for c in C:
        if c.get("how") in ("name", "place"): c["shape"] = polys[c["poly"]]
    # No two outlines overlap: the smaller keeps its ground.
    done = []; used = shapely.Polygon()
    for c in sorted([c for c in C if "shape" in c], key=lambda c: c["shape"].area):
        g = c["shape"].difference(used).buffer(0)
        if g.area < 0.25 * c["shape"].area and c["shape"].area > 0: g = c["shape"]      # nested inside a bigger match: keep it
        c["shape"] = g; used = used.union(g); done.append(c)
    # 4. Whatever is left gets the ground nearest its centre that nobody else has.
    rest = [c for c in C if "shape" not in c]
    if rest:
        cells = shapely.voronoi_polygons(shapely.MultiPoint([c["pt"] for c in C]), extend_to=landm.envelope.buffer(20000)); free = landm.difference(used)
        for c in rest:
            cell = next(g for g in cells.geoms if g.contains(c["pt"])); g = free.intersection(cell).buffer(0)
            if g.geom_type == "MultiPolygon": g = next((q for q in g.geoms if q.contains(c["pt"])), None) or min(g.geoms, key=lambda q: q.distance(c["pt"]))
            # Free ground far from the centre is somebody else's: a small disc at the centre is the honest stand-in.
            c["shape"] = g if g.area > 4e4 and g.distance(c["pt"]) < 2500 else c["pt"].buffer(600, 12); c["how"] = "nearest"
    return C, landm
