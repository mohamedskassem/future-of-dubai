#!/usr/bin/env python3
"""Build public/data/city.json: the metro at each stage, who and what lies within 800 m of it, and Dubai's communities.

    pip install pyarrow shapely pyproj numpy scipy
    python tools/build-city.py --rail osm_rail.json --areas div_area.parquet --places places.parquet \
        --landuse landuse.parquet --population hrsl_general.npz --communities dubai-growth/data

Sources: OpenStreetMap (ODbL) for rail and stations; Overture Maps for places and parks; Meta high-resolution
population (CC BY 4.0) for where people live inside a community; Dubai Statistics Center community totals for 2025.

Method, in short. Every populated 30 m cell goes to the nearest community centre and is scaled so each community adds
up to its official 2025 total. A resident is "within reach" of a station when their cell is within 800 m of it in a
straight line. Gold Line stations are not published: the places named in the announcement stand in for them, and
everything that depends on them is marked illustrative.
"""
import argparse, csv, heapq, json, math, pathlib, re
import numpy as np, shapely, shapely.ops
from pyproj import Transformer
from scipy.spatial import cKDTree

FWD = Transformer.from_crs(4326, 32640, always_xy=True)
INV = Transformer.from_crs(32640, 4326, always_xy=True)
REACH = 800.0          # metres, about a ten-minute walk
WALK = 1200.0          # metres, about fifteen minutes on foot from the middle of a community
SPEED = 600.0          # metres a minute on the train, stops included (36 km/h)
GROUPS = ["parks", "schools", "health", "leisure", "work"]
KIND = [
    ("parks", r"^park$|playground|^garden$|botanical"),
    ("schools", r"school|education|learning|college|university|library"),
    ("health", r"hospital|clinic|pharmacy|health|medical|care_facility|diagnostic|surgery|doctor|dentist"),
    ("leisure", r"restaurant|eatery|cafe|coffee|^bar$|lounge|shopping_mall|gym|fitness|sport|entertainment|movie|amusement|gallery|music|swimming|museum|juice|food_and_drink|dance|theat|bakery|ice_cream|beach|zoo|aquarium|bowling|cinema"),
    ("work", r"office|professional_service|financial_service|b2b|technical_service|media_service|design_service|attorney|legal|manufacturer|bank|supplier|government"),
]
# Blue Line stations in order, as far as OpenStreetMap has them (12 of 14).
BLUE = [["creek", "dubai-festival-city", "emaar-properties", "auto-market", "international-city-1", "international-city-2", "dubai-silicon-oasis", "academic-city"],
        ["centrepoint", "city-centre-mirdif", "al-warqaa", "dragon-mart", "international-city-1"]]
# Places named in the Gold Line announcement of 22 April 2026, in a plausible order. Existing stations are the interchanges.
GOLD = [("al-ghubaiba", None), ("gold-mina-rashid", ("Mina Rashid", "ميناء راشد", 55.2755, 25.2665)), ("gold-city-walk", ("City Walk", "سيتي ووك", 55.2620, 25.2075)),
        ("business-bay", None), ("gold-mbr-city", ("Mohammed Bin Rashid City", "مدينة محمد بن راشد", 55.2870, 25.1640)), ("gold-meydan", ("Meydan", "ميدان", 55.3000, 25.1560)),
        ("gold-nad-al-sheba", ("Nad Al Sheba", "ند الشبا", 55.3300, 25.1450)), ("gold-mbr-gardens", ("Mohammed Bin Rashid Gardens", "حدائق محمد بن راشد", 55.2450, 25.1050)),
        ("gold-barsha-south", ("Al Barsha South", "البرشاء جنوب", 55.2350, 25.0850)), ("gold-jvc", ("Jumeirah Village Circle", "قرية جميرا الدائرية", 55.2090, 25.0590)),
        ("jumeirah-golf-estates", None)]
# Names people use, where the official one is unfamiliar.
KNOWN = {
    "MARSA DUBAI": ("Dubai Marina", "مرسى دبي"), "AL BARSHA SOUTH FOURTH": ("Jumeirah Village Circle", "قرية جميرا الدائرية"), "WARSAN FIRST": ("International City", "المدينة العالمية"),
    "BURJ KHALIFA": ("Downtown Dubai", "وسط مدينة دبي"), "NADD HESSA": ("Dubai Silicon Oasis", "واحة دبي للسيليكون"), "AL KHAIRAN FIRST": ("Dubai Creek Harbour", "مرسى خور دبي"),
    "AL KHEERAN": ("Dubai Festival City", "دبي فستيفال سيتي"), "JABAL ALI FIRST": ("Al Furjan and Discovery Gardens", "الفرجان وديسكفري جاردنز"),
    "HADAEQ SHEIKH MOHAMMED BIN RASHID": ("Dubai Hills Estate", "دبي هيلز استيت"), "AL THANYAH FIFTH": ("Jumeirah Lakes Towers", "أبراج بحيرات الجميرا"),
    "AL THANYAH FIRST": ("Barsha Heights", "برشا هايتس"), "AL THANYAH THIRD": ("The Greens", "ذا جرينز"), "AL HEBIAH FOURTH": ("Dubai Sports City", "مدينة دبي الرياضية"),
    "AL HEBIAH FIRST": ("Motor City", "موتور سيتي"), "AL BARSHA SOUTH THIRD": ("Arjan", "أرجان"), "MADINAT AL MATAAR": ("Dubai South", "دبي الجنوب"),
    "AL MERKADH": ("Meydan and Sobha Hartland", "ميدان وشوبا هارتلاند"), "MADINAT DUBAI AL MELAHEYAH": ("Dubai Maritime City", "مدينة دبي الملاحية"),
    "WADI AL SAFA 6": ("Arabian Ranches", "المرابع العربية"), "AL HEBIAH THIRD": ("DAMAC Hills", "داماك هيلز"), "WARSAN FOURTH": ("International City 3", "المدينة العالمية ٣"),
}
ORDINAL = {"FIRST": "1", "SECOND": "2", "THIRD": "3", "FOURTH": "4", "FIFTH": "5", "SIXTH": "6", "SEVENTH": "7", "EIGHTH": "8", "NINTH": "9"}
AR_ORDINAL = {"الاولى": "١", "الأولى": "١", "الاول": "١", "الأول": "١", "الثانية": "٢", "الثاني": "٢", "الثالثة": "٣", "الثالث": "٣", "الرابعة": "٤", "الرابع": "٤",
              "الخامسة": "٥", "الخامس": "٥", "السادسة": "٦", "السادس": "٦", "السابعة": "٧", "السابع": "٧"}

def ll(x, y, nd=5):
    lo, la = INV.transform(np.asarray(x, float), np.asarray(y, float)); return [[round(float(a), nd), round(float(b), nd)] for a, b in zip(np.atleast_1d(lo), np.atleast_1d(la))]

def pretty(name):
    words = [ORDINAL.get(w, w.capitalize() if w not in ("IND.",) else "Industrial") for w in name.split()]
    return re.sub(r"\bAl\b", "Al", " ".join(words)).replace("Nadd Al Shiba", "Nad Al Sheba").replace("Jumeira ", "Jumeirah ").replace("Qouz", "Quoz")

def pretty_ar(name):
    return " ".join(AR_ORDINAL.get(w, w) for w in name.split())

class Rail:
    """The track as a graph, so the line between two stations follows the rails."""
    def __init__(self, ways):
        index, self.xy, self.adj = {}, [], []
        def node(p):
            k = (round(p[0], 1), round(p[1], 1))
            if k not in index: index[k] = len(self.xy); self.xy.append(p); self.adj.append([])
            return index[k]
        for w in ways:
            x, y = FWD.transform([p["lon"] for p in w["geometry"]], [p["lat"] for p in w["geometry"]])
            ids = [node(p) for p in zip(x, y)]
            for a, b in zip(ids, ids[1:]):
                if a != b: d = math.dist(self.xy[a], self.xy[b]); self.adj[a].append((b, d)); self.adj[b].append((a, d))
        self.tree = cKDTree(np.array(self.xy))
    def hub(self, p, reach=170):
        """A station joins every track that passes it."""
        h = len(self.xy); self.xy.append(p); self.adj.append([])
        for v in self.tree.query_ball_point(p, reach):
            d = math.dist(self.xy[v], p); self.adj[h].append((v, d)); self.adj[v].append((h, d))
        return h
    def route(self, a, b, limit=4e4):
        heap, seen = [(0.0, a, -1)], {}
        while heap:
            d, v, p = heapq.heappop(heap)
            if v in seen: continue
            seen[v] = p
            if v == b:
                path = [v]
                while seen[path[-1]] != -1: path.append(seen[path[-1]])
                return d, [self.xy[i] for i in reversed(path)]
            if d < limit:
                for w, L in self.adj[v]:
                    if w not in seen: heapq.heappush(heap, (d + L, w, v))
        return None

def main():
    a = argparse.ArgumentParser()
    for name in ("rail", "areas", "places", "landuse", "population", "communities", "roads"): a.add_argument(f"--{name}", required=True)
    a.add_argument("--stations", default="tools/stations.json"); a.add_argument("--street", default="tools/mustaqbal.json"); a.add_argument("--lanes", default="tools/bus-lanes.geojson"); a.add_argument("--out", default="public/data/city.json")
    o = a.parse_args()
    import pyarrow.parquet as pq

    # --- Stations and lines -------------------------------------------------------------------------------------
    raw = json.load(open(o.stations))["stations"]; osm = json.load(open(o.rail))["elements"]
    S = [{"id": s["id"], "en": s["en"].replace("'", "’"), "ar": s["ar"], "at": [round(s["lon"], 5), round(s["lat"], 5)], "lines": [], "stage": 1 if s["opens"] else 0} for s in raw]
    for sid, named in GOLD:
        if named: S.append({"id": sid, "en": named[0], "ar": named[1], "at": [named[2], named[3]], "lines": [], "stage": 2, "approx": True})
    at = {s["id"]: i for i, s in enumerate(S)}
    sx, sy = FWD.transform([s["at"][0] for s in S], [s["at"][1] for s in S]); P = np.c_[sx, sy]; stree = cKDTree(P)

    ways = [w for w in osm if w["type"] == "way" and w.get("geometry") and not w["tags"].get("service")]
    built = Rail([w for w in ways if w["tags"].get("railway") == "subway"]); planned = Rail([w for w in ways if w["tags"].get("construction") == "subway"])
    def sequence(name):
        rel = next(e for e in osm if e["type"] == "relation" and e["tags"].get("name") == name); out = []
        for m in rel["members"]:
            if m["type"] != "node": continue
            d, i = stree.query(FWD.transform(m["lon"], m["lat"]))
            if d < 300 and S[i]["stage"] == 0 and (not out or out[-1] != S[i]["id"]): out.append(S[i]["id"])
        return out
    lines = {"red": [sequence("Red1 Line: Centrepoint → Expo City Dubai"), sequence("Red2 Line: UAE Exchange → Centrepoint")], "green": [sequence("Green Line: Etisalat → Creek")], "blue": BLUE, "gold": [[g[0] for g in GOLD]]}
    edges, paths = {}, {}
    for line, seqs in lines.items():
        net = planned if line == "blue" else built; hubs = {}; segs = []
        for seq in seqs:
            for u, v in zip(seq, seq[1:]):
                key = (line, *sorted((u, v)))
                if key in edges: continue
                straight = math.dist(P[at[u]], P[at[v]]); r = None
                if line != "gold":
                    for k in (u, v): hubs.setdefault(k, net.hub(tuple(P[at[k]])))
                    r = net.route(hubs[u], hubs[v])
                    if r and r[0] > straight * 2.2: r = None
                    if not r: print(f"  no track between {u} and {v} on {line}; a straight line stands in")
                metres = r[0] if r else straight * 1.1; edges[key] = round(metres / (SPEED * (1.15 if line == "gold" else 1)) + 0.5, 1)
                if line != "gold": segs.append(shapely.LineString(r[1] if r else [P[at[u]], P[at[v]]]))
        for seq in seqs:
            for k in seq:
                if line not in S[at[k]]["lines"]: S[at[k]]["lines"].append(line)
        if segs:
            merged = shapely.line_merge(shapely.unary_union([shapely.simplify(g, 12) for g in segs]))
            parts = list(merged.geoms) if merged.geom_type == "MultiLineString" else [merged]
            paths[line] = [ll(*np.array(g.coords).T) for g in parts]; print(f"{line:6} {sum(g.length for g in parts) / 1000:5.1f} km in {len(parts)} part(s), {len({k for q in seqs for k in q})} stations")
    for s in S:
        if s["stage"] == 0 and not s["lines"]: print("  not on a line:", s["id"])

    # --- Where people live --------------------------------------------------------------------------------------
    A = pq.read_table(o.areas, columns=["geometry", "subtype", "region", "class"]).to_pandas()
    dubai = shapely.unary_union(shapely.from_wkb(A[(A.region == "AE-DU") & (A.subtype.isin(["region", "macrohood", "neighborhood", "locality"])) & (A["class"] != "maritime")].geometry.values)).buffer(0.002)
    dubai_m = shapely.transform(dubai, lambda c: np.c_[FWD.transform(c[:, 0], c[:, 1])])
    z = np.load(o.population); grid, t = z["a"], z["t"]; rows, cols = np.nonzero(grid > 0)
    lon, lat = t[2] + (cols + 0.5) * t[0], t[5] + (rows + 0.5) * t[4]; inside = shapely.contains_xy(dubai, lon, lat)
    lon, lat, w = lon[inside], lat[inside], grid[rows, cols][inside].astype(float); cx, cy = FWD.transform(lon, lat); cells = np.c_[cx, cy]
    folder = pathlib.Path(o.communities); centre = {r["community_no"]: r for r in csv.DictReader(open(folder / "communities.csv", encoding="utf-8-sig")) if r["centroid_lon"]}
    C = []
    for r in csv.DictReader(open(folder / "population_by_community.csv", encoding="utf-8-sig")):
        c = centre.get(r["community_no"]); pop = int(r["pop_2025"] or 0)
        if not c or pop < 1 or not (54.88 < float(c["centroid_lon"]) < 55.65): continue
        no = int(r["community_no"]); en, ar = KNOWN.get(r["name_en"].strip(), (None, None)); aka = (r["known_as"] or "").split(";")[0].strip()
        C.append({"id": no, "en": en or pretty(r["name_en"]).replace("'", "’"), "ar": ar or pretty_ar(r["name_ar"]), "aka": "" if en else aka.title() if aka.isupper() else aka, "pop": pop, "c": FWD.transform(float(c["centroid_lon"]), float(c["centroid_lat"]))})
    # A cell belongs to the community whose outline it falls in, and otherwise to the nearest centre.
    import areas
    shape = {int(c["no"]): c for c in areas.build(o.areas, o.communities)[0]}
    for c in C: c["shape"], c["how"] = shape[c["id"]]["shape"], shape[c["id"]]["how"]
    owner = cKDTree(np.array([c["c"] for c in C])).query(cells)[1]; share = np.zeros(len(cells))
    hit = shapely.STRtree([c["shape"] for c in C]).query(shapely.points(cells), predicate="within"); owner[hit[0]] = hit[1]
    print("outlines:", {h: sum(c["how"] == h for c in C) for h in ("name", "place", "shared", "nearest")}, f"{len(set(hit[0])) / len(cells):.0%} of cells inside one")
    for i, c in enumerate(C):
        mine = owner == i; total = w[mine].sum()
        if total > 0: share[mine] = w[mine] * c["pop"] / total; c["c"] = tuple(np.average(cells[mine], axis=0, weights=w[mine]))
        else: cells = np.vstack([cells, c["c"]]); share = np.append(share, c["pop"]); owner = np.append(owner, i); w = np.append(w, 0)
    city = int(sum(c["pop"] for c in C)); ctree = cKDTree(cells); print(f"residents placed: {share.sum():,.0f} of {city:,} in {len(C)} communities, {len(cells):,} cells")

    stage = np.array([s["stage"] for s in S]); near = np.full((3, len(cells)), False)
    for k in range(3):
        for i in np.nonzero(stage <= k)[0]: near[k, ctree.query_ball_point(P[i], REACH)] = True
    within = [int(share[near[k]].sum()) for k in range(3)]; print("residents within 800 m:", [f"{v:,} ({v / city:.1%})" for v in within])
    for i, s in enumerate(S): s["pop"] = int(round(share[ctree.query_ball_point(P[i], REACH)].sum(), -2))
    for i, c in enumerate(C): c["within"] = [int(share[(owner == i) & near[k]].sum()) for k in range(3)]

    # --- Access as heat: residents weighted by how close a station is, on a 250 m grid --------------------------
    # Full weight within 400 m (five minutes on foot), none beyond 1,600 m (twenty). Each later stage keeps only what it adds.
    dist = [cKDTree(P[stage <= k]).query(cells)[0] for k in range(3)]; access = [np.clip(1 - (d - 400) / 1200, 0, 1) * share for d in dist]
    key = np.floor(cells / 250).astype(np.int64); uniq, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    grid = np.array([np.bincount(inv, weights=a, minlength=len(uniq)) for a in access]); top = np.percentile(grid[2][grid[2] > 0], 97)
    q = np.round(np.clip(np.array([grid[0], grid[1] - grid[0], grid[2] - grid[1]]) / top, 0, 1) * 100).astype(int); keep = q.sum(axis=0) > 1
    heat = [[*p, int(a), int(b), int(c)] for p, a, b, c in zip(ll((uniq[keep, 0] + 0.5) * 250, (uniq[keep, 1] + 0.5) * 250, 4), *q[:, keep])]
    print(f"heat: {len(heat):,} cells of 250 m")

    # --- What is within reach -----------------------------------------------------------------------------------
    T = pq.read_table(o.places, columns=["geometry", "basic_category", "confidence", "operating_status"]).to_pandas()
    T = T[(T.confidence >= 0.5) & (T.operating_status != "permanently_closed") & T.basic_category.notna()]
    group = np.full(len(T), -1)
    for g, (_, pattern) in enumerate(KIND):
        hit = T.basic_category.str.contains(pattern, regex=True).values & (group < 0); group[hit] = g
    pts = shapely.from_wkb(T.geometry.values[group >= 0]); px, py = FWD.transform(shapely.get_x(pts), shapely.get_y(pts)); pg = group[group >= 0]
    L = pq.read_table(o.landuse, columns=["geometry", "subtype"]).to_pandas(); parks = shapely.from_wkb(L[L.subtype == "park"].geometry.values); cen = shapely.centroid(parks)
    kx, ky = FWD.transform(shapely.get_x(cen), shapely.get_y(cen)); big = shapely.area(parks) * 111_000 * 100_700 > 2000; kx, ky = np.asarray(kx)[big], np.asarray(ky)[big]
    listed = cKDTree(np.c_[kx, ky]); keep = ~((pg == 0) & (listed.query(np.c_[px, py])[0] < 200))   # a park already drawn as land is not counted twice
    X = np.r_[px[keep], kx]; Y = np.r_[py[keep], ky]; G = np.r_[pg[keep], np.zeros(len(kx), int)]
    ok = shapely.contains_xy(dubai, *INV.transform(X, Y)); X, Y, G = X[ok], Y[ok], G[ok]; ptree = cKDTree(np.c_[X, Y]); print("places:", {GROUPS[g]: int((G == g).sum()) for g in range(5)})
    # Each place belongs to one station only: the earliest to open, then the nearest. Sums over stations never count it twice.
    home = np.full(len(X), -1); best = np.full(len(X), np.inf)
    for k in range(3):
        for i in np.nonzero(stage == k)[0]:
            idx = np.array(ptree.query_ball_point(P[i], REACH), int)
            if not len(idx): continue
            d = np.hypot(X[idx] - P[i, 0], Y[idx] - P[i, 1]); take = (home[idx] < 0) | ((stage[np.maximum(home[idx], 0)] == k) & (d < best[idx]))
            home[idx[take]] = i; best[idx[take]] = d[take]
    for i, s in enumerate(S): s["places"] = [int(((home == i) & (G == g)).sum()) for g in range(5)]
    for c in C: idx = ptree.query_ball_point(c["c"], WALK); c["walk"] = [int((G[idx] == g).sum()) for g in range(5)]
    reached = [[int(((home >= 0) & (stage[np.maximum(home, 0)] <= k) & (G == g)).sum()) for g in range(5)] for k in range(3)]

    # --- How busy each station is (illustrative) ----------------------------------------------------------------
    # A station draws on the residents and the places around it, and an interchange on more. Today's total is set to the
    # network's daily riders in 2024, the Blue Line's to RTA's forecast for 2030, and the Gold Line eases the Red Line
    # between BurJuman and ONPASSIVE by RTA's 23%.
    pull = np.array([share[ctree.query_ball_point(P[i], REACH)].sum() + 6 * len(ptree.query_ball_point(P[i], REACH)) + 4000 for i in range(len(S))])
    def loads(k, total, only):
        m = np.array([pull[i] * (1.6 if sum(l != "gold" or k == 2 for l in s["lines"]) > 1 else 1) if only(s) else 0 for i, s in enumerate(S)]); return m / m.sum() * total
    base = loads(0, 754_000, lambda s: s["stage"] == 0); blue = loads(1, 200_000, lambda s: s["stage"] == 1); gold = loads(2, 250_000, lambda s: s["stage"] == 2)
    red = lines["red"][0]; eased = set(red[red.index("burjuman"):red.index("business-bay") + 2])
    for i, s in enumerate(S):
        joins = [1 + 0.1 * any(l == "blue" for l in s["lines"]) * (s["stage"] == 0), 1 + 0.1 * (s["id"] in dict(GOLD) and s["stage"] == 0)]
        h1 = base[i] * joins[0] + blue[i]; h2 = h1 * (0.77 if s["id"] in eased else 1) * joins[1] + gold[i]
        s["load"] = [int(round(v, -2)) for v in (base[i], h1, h2)]
    print("riders a day:", [f"{sum(s['load'][k] for s in S):,}" for k in range(3)], "eased:", len(eased), "busiest:", sorted(((s["load"][0], s["en"]) for s in S), reverse=True)[:5])

    new = {}
    for k, line in ((1, "blue"), (2, "gold")):
        fresh = (home >= 0) & (stage[np.maximum(home, 0)] == k); gained = [(c["within"][k] - c["within"][k - 1], c["id"]) for c in C]
        new[line] = {"residents": within[k] - within[k - 1], "places": [int((fresh & (G == g)).sum()) for g in range(5)], "communities": [i for n, i in sorted(gained, reverse=True) if n >= 1500]}
        if line == "blue": new[line]["dots"] = [[*p, int(g)] for p, g in zip(ll(X[fresh], Y[fresh]), G[fresh])]
        print(line, "new residents", f"{new[line]['residents']:,}", "places", new[line]["places"], "communities", len(new[line]["communities"]))

    # --- The ground within 800 m, stage by stage ----------------------------------------------------------------
    disc = [shapely.unary_union([shapely.Point(P[i]).buffer(REACH, 24) for i in np.nonzero(stage <= k)[0]]) for k in range(3)]
    def rings(g):
        g = shapely.simplify(g, 15); polys = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
        return [[ll(*np.array(r.coords).T) for r in (p.exterior, *p.interiors)] for p in polys if p.area > 5e4]
    catch = [rings(disc[0]), rings(disc[1].difference(disc[0])), rings(disc[2].difference(disc[1]))]

    def outline(g):
        g = shapely.simplify(g, 35); polys = [p for p in (list(g.geoms) if g.geom_type in ("MultiPolygon", "GeometryCollection") else [g]) if p.geom_type == "Polygon" and p.area > 2e4]
        return [[ll(*np.array(r.coords).T) for r in (p.exterior, *(i for i in p.interiors if shapely.Polygon(i).area > 5e4))] for p in polys]
    index = {(u, v, line): m for (line, u, v), m in edges.items()}
    # Dedicated bus and taxi lanes: Pixonal's own file, traced on the open street map from RTA's June 2026 announcement.
    arabic = {"Al Satwa Road": "شارع السطوة", "Sheikh Sabah Al Ahmad Al Jaber Al Sabah Street": "شارع الشيخ صباح الأحمد الجابر الصباح", "2nd December Street": "شارع ٢ ديسمبر", "Omar Bin Al Khattab Street": "شارع عمر بن الخطاب",
              "Naif Road": "شارع نايف", "Al Nahda Street": "شارع النهضة", "Al Sabkha Road": "شارع السبخة", "Al Ghubaiba Street": "شارع الغبيبة", "Khalid Bin Al Waleed Street": "شارع خالد بن الوليد"}
    lanes = [{"en": f["properties"]["street"], "ar": arabic[f["properties"]["street"]], "year": f["properties"]["first_year_on_map"], "metres": f["properties"]["length_m"],
              **({"cut": f["properties"]["peak_bus_time_cut_pct_rta"]} if "peak_bus_time_cut_pct_rta" in f["properties"] else {}), "path": [[round(x, 6), round(y, 6)] for x, y in f["geometry"]["coordinates"]]}
             for f in json.load(open(o.lanes))["features"]]
    # What each street's lanes serve: residents and places within 400 m, about five minutes on foot.
    streets = []
    for name in dict.fromkeys(l["en"] for l in lanes):
        parts = [l for l in lanes if l["en"] == name]; near_lane = shapely.unary_union([shapely.LineString(np.c_[FWD.transform(*np.array(l["path"]).T)]) for l in parts]).buffer(400)
        inside = shapely.contains_xy(near_lane, cells[:, 0], cells[:, 1]); pin = shapely.contains_xy(near_lane, X, Y)
        streets.append({"en": name, "ar": parts[0]["ar"], "years": sorted({l["year"] for l in parts}), "metres": sum(l["metres"] for l in parts), **({"cut": parts[0]["cut"]} if "cut" in parts[0] else {}),
                        "pop": int(round(share[inside].sum(), -2)), "places": [int((pin & (G == g)).sum()) for g in range(5)]})
    print("streets:", [(x["en"][:14], x["years"], x["metres"], x["pop"]) for x in streets])

    # --- Main roads, with an illustrative load ------------------------------------------------------------------
    # Wider where more people live nearby. A road within 900 m of the Blue Line is one it serves: RTA expects 20% less traffic there.
    R = pq.read_table(o.roads, columns=["geometry", "subtype", "class"]).to_pandas(); R = R[(R.subtype == "road") & R["class"].isin(["motorway", "trunk"])]
    blue_line = shapely.unary_union([shapely.LineString(np.c_[FWD.transform(*np.array(p).T)]) for p in paths["blue"]]); roads = []
    for cls, weight in (("motorway", 1.0), ("trunk", 0.62)):
        g = shapely.transform(shapely.unary_union(shapely.from_wkb(R[R["class"] == cls].geometry.values)), lambda c: np.c_[FWD.transform(c[:, 0], c[:, 1])]).intersection(dubai_m)
        merged = shapely.line_merge(g); parts = list(merged.geoms) if merged.geom_type == "MultiLineString" else [merged]
        for part in parts:
            if part.length < 400: continue
            for a in np.arange(0, part.length, 2500):          # cut long roads so the load can change along them
                piece = shapely.simplify(shapely.ops.substring(part, a, min(part.length, a + 2500)), 30)
                if piece.length < 150: continue
                mid = piece.interpolate(0.5, normalized=True); people = share[ctree.query_ball_point((mid.x, mid.y), 1500)].sum()
                roads.append([ll(*np.array(piece.coords).T), round(weight * (0.45 + 0.55 * min(1, people / 50_000)), 2), int(piece.distance(blue_line) < 900 and piece.length > 0)])
    print(f"roads: {len(roads):,} pieces, {sum(len(r[0]) for r in roads):,} points, {sum(r[2] for r in roads)} served by the Blue Line")

    street = json.load(open(o.street))  # the drive along Al Mustaqbal Street, traced on the open street map
    out = {
        "source": "OpenStreetMap contributors (ODbL); Overture Maps; Meta high-resolution population (CC BY 4.0); Dubai Statistics Center, 2025",
        "residents": city, "within": within, "groups": GROUPS,
        "stations": [{k: v for k, v in s.items()} for s in S],
        "edges": [[at[u], at[v], m, line] for (u, v, line), m in sorted(index.items(), key=lambda q: (q[0][2], q[0][0]))],
        "lines": paths, "catch": catch, "new": new,
        "gold": [g[0] for g in GOLD],
        "communities": [{"id": c["id"], "en": c["en"], "ar": c["ar"], **({"aka": c["aka"]} if c["aka"] else {}), "pop": c["pop"], "at": ll(*c["c"])[0], "within": c["within"], "walk": c["walk"], "area": outline(c["shape"]), **({"approx": True} if c["how"] in ("shared", "nearest") else {})} for c in sorted(C, key=lambda c: -c["pop"]) if c["pop"] >= 500],
        "mustaqbal": {"drive": street["drive"], "metres": street["metres"]}, "lanes": lanes, "streets": streets, "heat": heat, "roads": roads, "reached": reached,
    }
    pathlib.Path(o.out).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"{o.out}: {pathlib.Path(o.out).stat().st_size / 1024:.0f} KB, {len(out['stations'])} stations, {len(out['edges'])} links, {len(out['communities'])} communities")

if __name__ == "__main__":
    main()
