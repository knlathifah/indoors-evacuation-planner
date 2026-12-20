"""Fictional 4-storey office tower in Padang (West Sumatra) for an ArcGIS Indoors
earthquake-evacuation demo. Writes Indoors-model layers (facilities, levels, units),
safety equipment, assembly points, an evacuation graph and default evacuation routes."""
import json, math, os, random, heapq

random.seed(7)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
os.makedirs(OUT, exist_ok=True)

LON0, LAT0, ROT = 100.35400, -0.94700, math.radians(8)
M_LAT, M_LON = 110574.0, 111320.0 * math.cos(math.radians(LAT0))
def ll(x, y):
    xr, yr = x * math.cos(ROT) - y * math.sin(ROT), x * math.sin(ROT) + y * math.cos(ROT)
    return [round(LON0 + xr / M_LON, 8), round(LAT0 + yr / M_LAT, 8)]
def rect(x0, y0, x1, y1):
    return [[ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]]

FAC = "GSO"
FAC_NAME = "Graha Samudra Office"
LEVELS = [(f"GSO.L{i}", f"Lantai {i}", f"L{i}", i - 1) for i in range(1, 5)]
W, H, CY0, CY1 = 90, 40, 17, 23        # building width/height, corridor band
STAIRS = {"A": (0, 23, 8, 40, (4, 28)), "B": (82, 23, 90, 40, (86, 28)), "C": (41, 9, 49, 17, (45, 13))}
CORE = [("STA", "Tangga Darurat A", "Stairs", *STAIRS["A"][:4]), ("STB", "Tangga Darurat B", "Stairs", *STAIRS["B"][:4]),
        ("STC", "Tangga Darurat C", "Stairs", *STAIRS["C"][:4]), ("LFT", "Lift (tidak dipakai saat gempa)", "Elevator", 41, 23, 49, 31),
        ("PAN", "Pantry", "Pantry", 41, 31, 49, 40), ("WC", "Toilet", "Restroom", 41, 0, 49, 9)]
def office_floor(n):
    return [("RKA", f"Ruang Kerja {n}A", "Office", 8, 23, 25, 40, 22), ("RR1", f"Ruang Rapat {n}.1", "Meeting", 25, 23, 41, 40, 14),
            ("RKB", f"Ruang Kerja {n}B", "Office", 49, 23, 70, 40, 26), ("RR2", f"Ruang Rapat {n}.2", "Meeting", 70, 23, 82, 40, 10),
            ("RKC", f"Ruang Kerja {n}C", "Office", 0, 0, 20, 17, 20), ("ARS", f"Ruang Arsip {n}", "Storage", 20, 0, 30, 17, 2),
            ("RPM", f"Ruang Pimpinan {n}", "Office", 30, 0, 41, 17, 4), ("RKD", f"Ruang Kerja {n}D", "Office", 49, 0, 75, 17, 28),
            ("DKL", f"Ruang Diklat {n}", "Training", 75, 0, 90, 17, 24)]
ROOMS = {
    "GSO.L1": [("LOB", "Lobi Utama", "Lobby", 8, 23, 41, 40, 30), ("PLY", "Ruang Pelayanan Publik", "Service", 49, 23, 82, 40, 45),
               ("SRV", "Ruang Server", "Utility", 0, 0, 14, 17, 2), ("GDG", "Gudang", "Storage", 14, 0, 28, 17, 2),
               ("SEC", "Pos Keamanan", "Security", 28, 0, 41, 17, 4), ("MSH", "Musala", "Prayer", 49, 0, 62, 17, 10),
               ("KTN", "Kantin", "Canteen", 62, 0, 90, 17, 35)],
    "GSO.L2": office_floor(2), "GSO.L3": office_floor(3),
    "GSO.L4": [r for r in office_floor(4) if r[0] not in ("RKB", "RR2")] + [("AUL", "Aula Serbaguna", "Hall", 49, 23, 82, 40, 70)],
}

fc = lambda feats: {"type": "FeatureCollection", "features": feats}
feat = lambda geom, props: {"type": "Feature", "geometry": geom, "properties": props}
poly = lambda *b: {"type": "Polygon", "coordinates": rect(*b)}
pt = lambda x, y: {"type": "Point", "coordinates": ll(x, y)}

facilities = fc([feat(poly(0, 0, W, H), {"FACILITY_ID": FAC, "NAME": FAC_NAME, "NAME_LONG": FAC_NAME + " (fictional demo)",
                                         "ADDRESS": "Padang, Sumatera Barat (demo location)", "HEIGHT_RELATIVE": 18})])
levels = fc([feat(poly(0, 0, W, H), {"LEVEL_ID": l, "FACILITY_ID": FAC, "NAME": n, "NAME_SHORT": s, "LEVEL_NUMBER": o + 1,
                                     "VERTICAL_ORDER": o, "ELEVATION_RELATIVE": o * 4.5}) for l, n, s, o in LEVELS])
units, rooms_meta = [], {}
for lid, *_ in LEVELS:
    for code, name, use, x0, y0, x1, y1, *occ in ROOMS[lid] + [c + (0,) for c in CORE]:
        uid = f"{lid}.{code}"
        o = occ[0] if occ else 0
        units.append(feat(poly(x0, y0, x1, y1), {"UNIT_ID": uid, "NAME": name, "USE_TYPE": use, "LEVEL_ID": lid,
                                                 "FACILITY_ID": FAC, "OCCUPANCY": o, "AREA_M2": (x1 - x0) * (y1 - y0)}))
        rooms_meta[uid] = {"level": lid, "name": name, "use": use, "box": [x0, y0, x1, y1], "occ": o}

# ---------------- evacuation graph (node ids "L|x|y", times in seconds) ----------------
WALK, STAIR_S_PER_FLOOR = 1.2, 16.0
nodes, edges = {}, []
def node(level, x, y, kind="corridor", ref=None):
    k = f"{level}|{round(x, 2)}|{round(y, 2)}"
    nodes.setdefault(k, {"id": k, "level": level, "x": x, "y": y, "kind": kind, "ref": ref})
    if ref and not nodes[k].get("ref"):
        nodes[k]["ref"], nodes[k]["kind"] = ref, kind
    return k
def edge(a, b, kind="walk", block=None, cost=None):
    if cost is None:
        cost = math.hypot(nodes[a]["x"] - nodes[b]["x"], nodes[a]["y"] - nodes[b]["y"]) / WALK
    edges.append({"a": a, "b": b, "kind": kind, "block": block, "t": round(cost, 2)})

segments = []  # corridor segments (blockable)
SY = 20
for lid, *_ in LEVELS:
    xs = {2.0, 88.0}
    rooms = [r for r in ROOMS[lid] if r[-1] > 0]
    for code, name, use, x0, y0, x1, y1, occ in rooms:
        xs.add((x0 + x1) / 2)
    for s, (x0, y0, x1, y1, c) in STAIRS.items():
        xs.add(c[0])
    xs = sorted(xs)
    for i in range(len(xs) - 1):
        a, b = node(lid, xs[i], SY), node(lid, xs[i + 1], SY)
        sid = f"{lid}.SEG{i + 1:02d}"
        edge(a, b, "corridor", sid)
        segments.append(feat(poly(xs[i], CY0, xs[i + 1], CY1), {"SEG_ID": sid, "LEVEL_ID": lid, "X0": xs[i], "X1": xs[i + 1]}))
    for code, name, use, x0, y0, x1, y1, occ in rooms:
        uid = f"{lid}.{code}"
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        dy = CY1 if y0 >= CY1 else CY0
        r = node(lid, cx, cy, "room", uid)
        d = node(lid, cx, dy, "door")
        edge(r, d); edge(d, node(lid, cx, SY))
        rooms_meta[uid]["node"] = r
    for s, (x0, y0, x1, y1, c) in STAIRS.items():
        st = node(lid, c[0], c[1], "stair", s)
        edge(st, node(lid, c[0], SY), "stairdoor", f"STAIR.{s}")
# vertical stair edges
for (l1, *_), (l2, *_) in zip(LEVELS, LEVELS[1:]):
    for s, (*_, c) in STAIRS.items():
        edge(node(l1, c[0], c[1]), node(l2, c[0], c[1]), "stair", f"STAIR.{s}", STAIR_S_PER_FLOOR)
# exits (L1) and assembly points (outside)
G = "GSO.L1"
EXITS = {"EX-A": ((-5, 28), "STAIR.A", node(G, 4, 28)), "EX-B": ((95, 28), "STAIR.B", node(G, 86, 28)),
         "EX-C": ((45, -5), "STAIR.C", node(G, 45, 13)), "EX-U": ((24.5, 45), "EXIT.MAIN", rooms_meta["GSO.L1.LOB"]["node"])}
APS = {"TK-1": ("Titik Kumpul 1 – Halaman Depan", (24, 66)), "TK-2": ("Titik Kumpul 2 – Parkir Timur", (122, 22)),
       "TK-3": ("Titik Kumpul 3 – Lapangan Selatan", (40, -32))}
apn = {k: node("OUT", p[0], p[1], "assembly", k) for k, (_, p) in APS.items()}
exn = {}
for k, (p, blk, src) in EXITS.items():
    e = node("OUT", p[0], p[1], "exit", k)
    exn[k] = e
    edge(src, e, "exit", blk if k == "EX-U" else None)
for k, e in exn.items():
    for a, an in apn.items():
        edge(e, an, "outside")

# ---------------- default evacuation routes (Dijkstra from all assembly points) ----------------
adj = {}
for e in edges:
    adj.setdefault(e["a"], []).append((e["b"], e["t"]))
    adj.setdefault(e["b"], []).append((e["a"], e["t"]))
dist, nxt = {}, {}
pq = [(0.0, a) for a in apn.values()]
for _, a in pq:
    dist[a] = 0.0
heapq.heapify(pq)
while pq:
    d, u = heapq.heappop(pq)
    if d > dist.get(u, 1e18): continue
    for v, t in adj.get(u, []):
        if d + t < dist.get(v, 1e18):
            dist[v], nxt[v] = d + t, u
            heapq.heappush(pq, (d + t, v))
usage = {}
for uid, r in rooms_meta.items():
    if r.get("node") is None or r["occ"] == 0: continue
    u = r["node"]
    while u in nxt:
        v = nxt[u]
        if nodes[u]["level"] == nodes[v]["level"]:
            key = (u, v)
            usage[key] = usage.get(key, 0) + r["occ"]
        u = v
route_feats = []
for (u, v), n in usage.items():
    a, b = nodes[u], nodes[v]
    lvl = a["level"] if a["level"] != "OUT" else "OUTSIDE"
    route_feats.append(feat({"type": "LineString", "coordinates": [ll(a["x"], a["y"]), ll(b["x"], b["y"])]},
                            {"LEVEL_ID": None if lvl == "OUTSIDE" else lvl, "ZONE": lvl, "PEOPLE": n, "SCENARIO": "Normal"}))

# ---------------- safety equipment ----------------
safety = []
EQUIP = [("APAR", "Fire extinguisher (APAR)"), ("HYD", "Hydrant box"), ("P3K", "First aid kit (P3K)"),
         ("MCP", "Manual call point"), ("REF", "Refuge area (evac chair)")]
for lid, *_ in LEVELS:
    for x in (10, 30, 60, 80):
        safety.append((lid, "APAR", x, 21.8))
    for s in ("A", "B"):
        c = STAIRS[s][4]
        safety.append((lid, "HYD", c[0] + (3 if s == "A" else -3), 24.5))
        safety.append((lid, "MCP", c[0] + (3 if s == "A" else -3), 18.2))
        if lid != "GSO.L1":
            safety.append((lid, "REF", c[0], 36))
    safety.append((lid, "P3K", 45, 35))
safety_fc = fc([feat(pt(x, y), {"EQUIP_ID": f"{lid[-2:]}-{k}-{i:02d}", "EQUIP_TYPE": dict(EQUIP)[k], "CODE": k, "LEVEL_ID": lid,
                                 "LAST_INSPECTION": f"2026-{random.randint(7, 12):02d}-{random.randint(1, 28):02d}"})
                for i, (lid, k, x, y) in enumerate(safety, 1)])
assembly_fc = fc([feat(pt(*p), {"AP_ID": k, "NAME": n, "CAPACITY": 500 if k == "TK-1" else 300}) for k, (n, p) in APS.items()])
exits_fc = fc([feat(pt(*p), {"EXIT_ID": k, "NAME": {"EX-A": "Pintu Darurat Barat (Tangga A)", "EX-B": "Pintu Darurat Timur (Tangga B)",
                 "EX-C": "Pintu Darurat Selatan (Tangga C)", "EX-U": "Pintu Utama Lobi"}[k]}) for k, (p, *_ ) in EXITS.items()])

graph = {"nodes": list(nodes.values()), "edges": edges, "rooms": rooms_meta,
         "meta": {"facility": FAC, "name": FAC_NAME, "origin": [LON0, LAT0], "rotation_deg": 8, "m_per_deg": [M_LON, M_LAT],
                  "levels": [{"id": l, "name": n, "short": s, "order": o} for l, n, s, o in LEVELS], "stairs": {k: v[4] for k, v in STAIRS.items()},
                  "walk": WALK, "stair_s_per_floor": STAIR_S_PER_FLOOR,
                  "assembly": {k: {"name": n, "node": apn[k]} for k, (n, p) in APS.items()}}}
files = {"facilities.geojson": facilities, "levels.geojson": levels, "units.geojson": fc(units), "corridor_segments.geojson": fc(segments),
         "safety_equipment.geojson": safety_fc, "assembly_points.geojson": assembly_fc, "exits.geojson": exits_fc,
         "evacuation_routes.geojson": fc(route_feats), "graph.json": graph}
for f, o in files.items():
    json.dump(o, open(os.path.join(OUT, f), "w"), ensure_ascii=False)
occ = sum(r["occ"] for r in rooms_meta.values())
print("occupants", occ, "nodes", len(nodes), "edges", len(edges), "routes", len(route_feats),
      "max evac (no queue) s", round(max(dist[r["node"]] for r in rooms_meta.values() if r.get("node")), 1))
