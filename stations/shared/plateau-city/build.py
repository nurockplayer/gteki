# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "shapely", "mapbox-earcut", "pillow", "scipy"]
# ///
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
"""City shell, terrain and surveyed underground passages of one station, from local PLATEAU files.

    uv run stations/shared/plateau-city/build.py stations/tokyo/pipeline/city.json <source dir>

Reads the CityGML building tiles and the underground GLB that tools/gis builds from the same dataset's ubld file
(both checked by sha256), and writes `gteki/assets/{city,under,ground}.*` and `data/city.json`. Nothing is downloaded.
Output is in the renderer frame (x east, y up in Tokyo Peil metres, z south) around the station origin.
The terrain is interpolated from building base heights and stair heads. It is a look, not a survey.
"""
import hashlib, json, math, struct, sys
import xml.etree.ElementTree as ET
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from shapely import STRtree, contains_xy, distance, points, prepare
from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

cfg_path = Path(sys.argv[1]).resolve()
src = Path(sys.argv[2]).expanduser()
cfg = json.loads(cfg_path.read_text())
station = cfg_path.parent.parent
R = cfg["radiusM"]
GML = "{http://www.opengis.net/gml}"


def ecef(lat, lon, h):
    a, f = 6378137.0, 1 / 298.257222101
    e2 = f * (2 - f)
    la, lo = np.radians(lat), np.radians(lon)
    n = a / np.sqrt(1 - e2 * np.sin(la) ** 2)
    return np.stack([(n + h) * np.cos(la) * np.cos(lo), (n + h) * np.cos(la) * np.sin(lo), (n * (1 - e2) + h) * np.sin(la)], -1)


def basis(lat, lon):
    la, lo = math.radians(lat), math.radians(lon)
    sl, cl, so, co = math.sin(la), math.cos(la), math.sin(lo), math.cos(lo)
    return np.array([[-so, co, 0], [-sl * co, -sl * so, cl], [cl * co, cl * so, sl]])


O = cfg["origin"]
B0, E0 = basis(*O), ecef(*O, 0.0)


def enu(lat, lon, h):
    q = (ecef(np.asarray(lat), np.asarray(lon), np.zeros(len(lat))) - E0) @ B0.T
    q[:, 2] = h
    return q


def checked(name, sha):
    data = (src / name).read_bytes()
    got = hashlib.sha256(data).hexdigest()
    if got != sha:
        sys.exit(f"{name}: sha256 {got} is not {sha}")
    return data


# ---- buildings
exterior = cfg.get("mode") == "exterior-only"
if exterior:
    east, north = cfg["excludeHalfExtentsM"]
    exclusion = box(-east, -north, east, north)
    excluded = 0
buildings = []
for tile in cfg["tiles"]:
    checked(tile["file"], tile["sha256"])
    for _, el in ET.iterparse(src / tile["file"]):
        if not el.tag.endswith("}Building"):
            continue
        surfaces = {"Roof": [], "Wall": [], "Ground": []}
        if exterior:
            surfaces["Solid"] = []
        for s in el.iter():
            kind = s.tag.rsplit("}", 1)[-1].removesuffix("Surface")
            if exterior:
                if kind != "lod1Solid":
                    continue
            elif kind not in surfaces or not s.tag.endswith("Surface"):
                continue
            for poly in s.iter(GML + "Polygon"):
                rings = []
                for pos in poly.iter(GML + "posList"):
                    p = np.array(pos.text.split(), float).reshape(-1, 3)
                    rings.append(enu(p[:, 0], p[:, 1], p[:, 2])[:-1])
                if rings and len(rings[0]) >= 3:
                    surfaces["Solid" if exterior else kind].append(rings)
        if exterior:
            # LOD1 prisms lack semantic surfaces. Ignore the separate zero-height LOD0 outline.
            faces = surfaces.pop("Solid")
            base = min(face[0][:, 2].min() for face in faces)
            for face in faces:
                for ring in face:
                    ring[:, 2] -= base
                h = face[0][:, 2]
                kind = "Wall" if np.ptp(h) else "Ground" if h[0] == 0 else "Roof"
                surfaces[kind].append(face)
        if surfaces["Ground"]:
            foot = unary_union([Polygon(g[0][:, :2], [r[:, :2] for r in g[1:]] if exterior else None).buffer(0) for g in surfaces["Ground"]])
            if not foot.is_empty and foot.distance(Point(0, 0)) < R:
                if exterior and foot.relate_pattern(exclusion, "T********"):
                    excluded += 1
                    el.clear()
                    continue
                gid = el.get(GML + "id").removeprefix("bldg_")[:8]
                name = next((n.text for n in el.iter(GML + "name") if n.text), None)
                buildings.append({"id": gid, "name": name, "s": surfaces, "foot": foot,
                                  "base": min(g[0][:, 2].min() for g in surfaces["Ground"]),
                                  "top": max((r[0][:, 2].max() for r in surfaces["Roof"]), default=0)})
        el.clear()
buildings.sort(key=lambda b: b["id"])
canopies, brick, drop = set(cfg.get("canopies", [])), set(cfg.get("brick", [])), set(cfg.get("drop", []))
known = {b["id"] for b in buildings}
missing = (canopies | brick | drop | (set() if exterior else set(cfg["stores"].values()))) - known
# Low shells where the station itself is authored: dropped when half of the footprint lies inside a ring.
for zone in cfg.get("dropIn", []):
    ring = Polygon(zone["ring"])
    for b in buildings:
        if b["id"] not in set(cfg["stores"].values()) and b["foot"].intersection(ring).area > 0.5 * b["foot"].area and b["top"] - b["base"] < zone["maxHeightM"]:
            drop.add(b["id"])
if missing:
    sys.exit(f"building ids not found: {sorted(missing)}")


# ---- meshes
class Mesh:
    def __init__(self):
        self.p, self.uv, self.c, self.i, self.n = [], [], [], [], 0

    def add(self, pts, uv, color, tris):
        self.p.append(pts); self.uv.append(uv); self.c.append(np.tile(color, (len(pts), 1))); self.i.append(tris + self.n)
        self.n += len(pts)


def normal(r):
    q = np.roll(r, -1, 0)
    n = np.array([((r[:, 1] - q[:, 1]) * (r[:, 2] + q[:, 2])).sum(), ((r[:, 2] - q[:, 2]) * (r[:, 0] + q[:, 0])).sum(),
                  ((r[:, 0] - q[:, 0]) * (r[:, 1] + q[:, 1])).sum()])
    k = np.linalg.norm(n)
    return n / k if k > 1e-9 else None


def polygon(mesh, rings, color, base):
    n = normal(rings[0])
    if n is None:
        return
    wall = abs(n[2]) < 0.7
    u = np.array([-n[1], n[0], 0.0]) if wall else np.array([1.0, 0, 0])
    u /= np.linalg.norm(u)
    v = np.cross(n, u)
    p = np.concatenate(rings)
    flat = np.stack([p @ u, p @ v], 1)
    t = earcut.triangulate_float64(flat, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3).astype(np.int64)
    if not len(t):
        return
    a = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]) @ n
    t[a < 0] = t[a < 0][:, ::-1]
    # u starts at the wall's left end, so window bays never straddle a corner.
    uv = np.stack([flat[:, 0] - flat[:, 0].min(), p[:, 2] - base], 1) if wall else p[:, :2]
    mesh.add(p, uv, color, t)


meshes = {k: Mesh() for k in ("walls", "roofs", "brick_walls", "brick_roofs", "canopies")}
for b in buildings:
    if b["id"] in drop:
        continue
    # r: a per-building tint, g: a facade family, b: height class. The scene turns these into materials.
    seed = int(b["id"], 16)
    height = b["top"] - b["base"]
    color = np.array([seed % 251, (seed >> 8) % 251, min(255, int(height))], np.uint8)
    kind = "canopies" if b["id"] in canopies else "brick" if b["id"] in brick else ""
    for r in b["s"]["Roof"]:
        polygon(meshes["canopies" if kind == "canopies" else "brick_roofs" if kind else "roofs"], r, color, b["base"])
    if kind != "canopies":
        for w in b["s"]["Wall"]:
            polygon(meshes["brick_walls" if kind else "walls"], w, color, b["base"])


# ---- write
def write_glb(path, parts, extras):
    g = {"asset": {"version": "2.0", "generator": "GTEki stations/shared/plateau-city/build.py", "copyright": cfg["credit"]},
         "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "accessors": [], "bufferViews": [], "buffers": [{}]}
    blob = bytearray()

    def view(a, kind, comp, target, norm=False, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        g["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        blob.extend(a.tobytes())
        x = {"bufferView": len(g["bufferViews"]) - 1, "componentType": comp, "count": len(a) if a.ndim > 1 else a.size, "type": kind}
        if norm:
            x["normalized"] = True
        if bounds:
            x["min"], x["max"] = [float(v) for v in a.min(0)], [float(v) for v in a.max(0)]
        g["accessors"].append(x)
        return len(g["accessors"]) - 1
    for name, (p, uv, color, i, role) in parts.items():
        q = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1).astype("<f4")
        at = {"POSITION": view(q, "VEC3", 5126, 34962, bounds=True)}
        if uv is not None:
            at["TEXCOORD_0"] = view(uv.astype("<f4"), "VEC2", 5126, 34962)
        if color is not None:
            at["COLOR_0"] = view(np.column_stack([color, np.full(len(color), 255)]).astype(np.uint8), "VEC4", 5121, 34962, norm=True)
        g["meshes"].append({"name": name, "primitives": [{"attributes": at, "indices": view(i.astype("<u4").ravel(), "SCALAR", 5125, 34963)}]})
        node = {"name": name, "mesh": len(g["meshes"]) - 1}
        if role:
            node["extras"] = {"gteki_role": role}
        g["scenes"][0]["nodes"].append(len(g["nodes"])); g["nodes"].append(node)
        print(f"  {path.name}:{name} {len(i)} triangles")
    while len(blob) % 4:
        blob.append(0)
    g["buffers"][0]["byteLength"] = len(blob)
    if extras:
        g["asset"]["extras"] = extras
    j = json.dumps(g, ensure_ascii=False, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(blob)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(blob), 0x004E4942) + blob)


def welded(p, uv, i, color=None):
    key = np.round(np.column_stack([p, uv]) if uv is not None else p, 3)
    if color is not None:
        key = np.column_stack([key, color])
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    i = inv.ravel()[i]
    i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
    return p[first], None if uv is None else uv[first], None if color is None else color[first], i


def cat(m):
    p, uv, color, i = welded(np.concatenate(m.p), np.concatenate(m.uv), np.concatenate(m.i), np.concatenate(m.c))
    return p, uv, color, i


if exterior:
    out = station / "gteki/assets"
    out.mkdir(parents=True, exist_ok=True)
    city = {k: (*cat(meshes[k]), None) for k in ("walls", "roofs")}
    path = out / "city.glb"
    write_glb(path, city, None)
    receipt = {
        **cfg,
        "derivation": "Visual backdrop only. LOD1 solid minimum height subtracted per building (base y=0); original height retained. No terrain or underground.",
        "buildings": len(buildings), "excluded": excluded,
        "triangles": {k: len(part[3]) for k, part in city.items()},
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
    (station / "data").mkdir(exist_ok=True)
    (station / "data/city.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(len(buildings), "buildings", excluded, "excluded", receipt["sha256"])
    sys.exit(0)


# ---- underground, already triangulated by tools/gis
def read_glb(data):
    n = struct.unpack("<I", data[12:16])[0]
    g = json.loads(data[20:20 + n]); body = memoryview(data)[28 + n:]

    def acc(i):
        a = g["accessors"][i]; v = g["bufferViews"][a["bufferView"]]
        t = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]; c = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        size = np.dtype(t).itemsize
        return np.ndarray((a["count"], c), t, body, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride") or size * c, size)).copy()
    return {m["name"]: (acc(m["primitives"][0]["attributes"]["POSITION"]).astype(float), acc(m["primitives"][0]["indices"]).reshape(-1, 3).astype(np.int64)) for m in g["meshes"]}


under = {}
U = cfg["underground"]
rot = basis(*U["origin"]) @ B0.T
shift = (ecef(*U["origin"], 0.0) - E0) @ B0.T
for name, (p, i) in read_glb(checked(U["file"], U["sha256"])).items():
    q = np.stack([p[:, 0], -p[:, 2], np.zeros(len(p))], 1) @ rot + shift
    q[:, 2] = p[:, 1]
    under[name] = (q, i)

# ---- terrain: inverse-distance over building bases, pinned at the stair heads and inside the flat boxes
floor_p, floor_i = under["floor"]
tri = floor_p[floor_i]
base_pts, base_z = [], []
for b in buildings:
    if b["id"] in canopies or b["id"] in drop:
        continue
    c = b["foot"].representative_point()
    base_pts.append((c.x, c.y)); base_z.append(b["base"])
tree, base_z = cKDTree(base_pts), np.array(base_z)
flats = [(Polygon(f["ring"]), f["z"], f.get("blendM", 12)) for f in cfg.get("flats", [])]


def terrain(xy, pins=None):
    d, k = tree.query(xy, 12)
    w = 1 / (d + 6) ** 2
    z = (base_z[k] * w).sum(1) / w.sum(1)
    if pins is not None:
        near, j = pins[0].query(xy)
        s = np.clip(1 - near / 14, 0, 1) ** 2 * (3 - 2 * np.clip(1 - near / 14, 0, 1))
        z = z * (1 - s) + pins[1][j] * s
    for poly, level, blend in flats:
        d = distance(poly, points(xy))
        s = np.clip(1 - d / blend, 0, 1); s = s * s * (3 - 2 * s)
        z = z * (1 - s) + level * s
    return z


c = tri.mean(1)
street = terrain(c[:, :2])
nz = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); nz = np.abs(nz[:, 2]) / (np.linalg.norm(nz, axis=1) + 1e-9)
head = (nz > 0.7) & (c[:, 2] > street - 0.7)
pins = (cKDTree(c[head][:, :2]), tri[head][:, :, 2].max(1)) if head.any() else None
# Open the street above everything that climbs to within standing height of it.
shaft = (c[:, 2] > street - 2.6)
holes = unary_union([Polygon(t[:, :2]).buffer(0.12) for t in tri[shaft] if Polygon(t[:, :2]).area > 1e-4]) if shaft.any() else Polygon()
for ring in cfg.get("holes", []):
    holes = holes.union(Polygon(ring))
prepare(holes)
CELL = cfg.get("cellM", 10)
grid = np.arange(-R, R, CELL)
ground = Mesh(); white = np.array([255, 255, 255], np.uint8)
for x in grid:
    for y in grid:
        cell = box(x, y, x + CELL, y + CELL)
        rest = cell.difference(holes) if holes.intersects(cell) else cell
        for part in getattr(rest, "geoms", [rest]):
            if part.geom_type != "Polygon" or part.area < 0.02:
                continue
            rings = [np.array(r.coords)[:-1] for r in (part.exterior, *part.interiors)]
            q = np.concatenate(rings)
            t = earcut.triangulate_float64(q, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3).astype(np.int64)
            e, f = q[t[:, 1]] - q[t[:, 0]], q[t[:, 2]] - q[t[:, 0]]
            area = e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]
            t[area < 0] = t[area < 0][:, ::-1]
            ground.add(np.column_stack([q, np.zeros(len(q))]), (q + R) / (2 * R), white, t)

xy = np.concatenate(ground.p)[:, :2]
ground.p = [np.column_stack([xy, terrain(xy, pins)])]

# ---- straight passage walls long enough for shopfronts: clear floor 3 m deep in front, no floor behind
wall_p, wall_i = under["wall"]
floors_2d = STRtree([Polygon(t[:, :2]) for t in tri]); flat_tri = nz > 0.98
W = wall_p[wall_i]
wn = np.cross(W[:, 1] - W[:, 0], W[:, 2] - W[:, 0]); area2 = np.linalg.norm(wn, axis=1)
keep = (area2 > 0.02) & (np.abs(wn[:, 2]) < 0.05 * area2)
planes = {}
for t, n in zip(W[keep], wn[keep] / area2[keep][:, None]):
    a = math.atan2(n[1], n[0]) % math.pi
    n2 = np.array([math.cos(a), math.sin(a)])
    d = np.array([-n2[1], n2[0]])
    e = t[:, :2] @ d
    planes.setdefault((round(math.degrees(a)), round(float(t[0, :2] @ n2), 1)), []).append((e.min(), e.max(), t[:, 2].min(), t[:, 2].max(), n2, d, float(t[0, :2] @ n2)))


def floor_at(x, y):
    q = Point(x, y)
    hit = floors_2d.query(q, predicate="intersects")
    hit = hit[flat_tri[hit]]
    return float(tri[hit[0]][:, 2].mean()) if len(hit) else None


bays, claimed = [], []
for key in sorted(planes):
    segs = sorted(planes[key], key=lambda v: v[0]); runs = []
    for a, b_, z0, z1, n2, d, off in segs:
        if runs and a <= runs[-1][1] + 0.05:
            runs[-1][1] = max(runs[-1][1], b_)
        else:
            runs.append([a, b_, n2, d, off])
    for a, b_, n2, d, off in runs:
        if b_ - a < 4.4:
            continue
        count = int((b_ - a - 0.4) // 4.6) or 1; width = min(4.6, b_ - a - 0.4)
        first = (a + b_) / 2 - (count - 1) * width / 2
        for k in range(count):
            at = d * (first + k * width) + n2 * off
            for side in (1, -1):
                n3 = n2 * side
                tests = [floor_at(*(at + d * (u * width) + n3 * v)) for u in (-0.48, 0, 0.48) for v in (0.7, 3.0)]
                if None in tests or max(tests) - min(tests) > 0.03 or floor_at(*(at - n3 * 0.4)) is not None:
                    continue
                corners = [at + d * u + n3 * v for u, v in ((-width / 2 + .05, .05), (width / 2 - .05, .05), (width / 2 - .05, 1.6), (-width / 2 + .05, 1.6))]
                poly = Polygon(corners)
                if any(poly.intersects(c) for c in claimed) or holes.distance(poly) < 1.5:
                    continue
                # Leave surveyed doors clear.
                dp = under["door"][0]
                if len(dp) and np.any(contains_xy(poly.buffer(0.4), dp[:, 0], dp[:, 1])):
                    continue
                claimed.append(poly)
                bays.append([round(float(at[0]), 2), round(float(at[1]), 2), round(tests[2], 2), round(math.degrees(math.atan2(n3[0], -n3[1])), 1), round(width, 2)])

# ---- distance to the nearest building, for pavement edges; street trees stand where it is about 4 m
N = 1024
mask = Image.new("L", (N, N), 255)
from PIL import ImageDraw
draw = ImageDraw.Draw(mask)
px = lambda q: [((x + R) / (2 * R) * N, (R - y) / (2 * R) * N) for x, y in q]
for b in buildings:
    if b["id"] in canopies or b["id"] in drop:
        continue
    for g in getattr(b["foot"], "geoms", [b["foot"]]):
        draw.polygon(px(g.exterior.coords), fill=0)
for f in cfg.get("flats", []):
    if f.get("solid"):
        draw.polygon(px(f["ring"]), fill=0)
dist = distance_transform_edt(np.array(mask) > 0) * (2 * R / N)
Image.fromarray(np.clip(dist * 8, 0, 255).astype(np.uint8)).save(station / "gteki/assets/ground.png", optimize=True)
gy, gx = np.gradient(dist)
trees = []
keep_out = [Polygon(r) for r in cfg.get("noTrees", [])]
rows, cols = np.nonzero((dist > 4) & (dist < 5.3))
order = np.lexsort((cols, rows)); taken = np.zeros((0, 2))
for k in order:
    x, y = cols[k] / N * 2 * R - R, R - rows[k] / N * 2 * R
    if math.hypot(x, y) > cfg.get("treeRadiusM", 380) or any(a.contains(Point(x, y)) for a in keep_out) or holes.distance(Point(x, y)) < 3:
        continue
    if len(taken) and np.min(np.hypot(*(taken - (x, y)).T)) < cfg.get("treeGapM", 11):
        continue
    taken = np.vstack([taken, (x, y)]); trees.append((x, y))
tz = terrain(np.array(trees), pins) if trees else []


# ---- walk points inside the surveyed floor, moved to the middle of their passage; a link is kept only if it stays inside
walk = {"nodes": {}, "links": []}
if cfg.get("walk"):
    from shapely.geometry import LineString
    room = unary_union([Polygon(t[:, :2]).buffer(0.03) for t, k in zip(tri, nz) if k > 0.98 and Polygon(t[:, :2]).area > 1e-4])
    edge = room.boundary; prepare(room); prepare(edge)
    offs = np.array([(a, b_) for a in np.arange(-5, 5.1, 0.5) for b_ in np.arange(-5, 5.1, 0.5)])
    for name, q in cfg["walk"]["points"].items():
        c2 = offs + q; ok = contains_xy(room, c2[:, 0], c2[:, 1])
        if not ok.any():
            sys.exit(f"walk point {name} is not over the floor")
        c2 = c2[ok]; k = int(np.argmax(np.minimum(distance(edge, points(c2)), 2.6) - 0.06 * np.hypot(*(c2 - q).T)))
        walk["nodes"][name] = [round(float(c2[k][0]), 2), round(float(c2[k][1]), 2), round(floor_at(*c2[k]) or 0, 2)]
    for a, b_ in cfg["walk"]["links"]:
        if room.covers(LineString([walk["nodes"][a][:2], walk["nodes"][b_][:2]]).buffer(0.45)):
            walk["links"].append([a, b_])
        else:
            print("  walk link leaves the floor:", a, b_)

# ---- one street door per store: the edge nearest the station with open ground in front
feet = STRtree([b["foot"] for b in buildings]); doors = {}
for name, bid in cfg["stores"].items():
    b = next(q for q in buildings if q["id"] == bid)
    shell = max(getattr(b["foot"], "geoms", [b["foot"]]), key=lambda g: g.area).simplify(0.6)
    pts = np.array(shell.exterior.coords); best = None
    toward = np.array(cfg.get("doorToward", {}).get(name, [0, 0]))
    for p0, p1 in zip(pts, pts[1:]):
        length = np.hypot(*(p1 - p0))
        if length < 9:
            continue
        m, d = (p0 + p1) / 2, (p1 - p0) / length
        n = np.array([d[1], -d[0]])
        if shell.contains(Point(*(m + n * 0.5))):
            n = -n
        ahead = Point(*(m + n * 6))
        if any(buildings[k]["id"] not in canopies | drop and buildings[k]["foot"].distance(ahead) < 3 for k in feet.query(ahead.buffer(4)) if buildings[k]["id"] != bid):
            continue
        cost = np.hypot(*(m - toward)) - min(length, 40) * 0.4
        if best is None or cost < best[0]:
            best = (cost, m, n, length)
    if best is None:
        sys.exit(f"no open street edge for {name}")
    _, m, n, length = best
    doors[name] = [round(float(m[0]), 2), round(float(m[1]), 2), round(float(terrain((m + n * 1.5)[None], pins)[0]), 2), round(math.degrees(math.atan2(n[0], -n[1])), 1), round(float(length), 1)]


out = station / "gteki/assets"
city = {}
for k, m in meshes.items():
    if m.n:
        city[k] = (*cat(m), None)
write_glb(out / "city.glb", city, None)
parts = {"ground": (*(lambda p, uv, c, i: (p, uv, None, i))(*cat(ground)), "floor")}
roles = {"floor": "floor", "wall": "wall", "ceiling": "camera_blocker", "door": None, "window": None, "fitment": None}
for k, (p, i) in under.items():
    if k in roles:
        p, _, _, i = welded(p, None, i)
        parts[f"b1_{k}"] = (p, None, None, i, roles[k])
write_glb(out / "under.glb", parts, None)
ring = lambda b: [[round(x, 2), round(y, 2)] for x, y in max(getattr(b["foot"], "geoms", [b["foot"]]), key=lambda g: g.area).simplify(0.4).exterior.coords[:-1]]
by = {b["id"]: b for b in buildings}
record = {
    "note": "Generated by stations/shared/plateau-city/build.py from PLATEAU. ENU metres; heights are Tokyo Peil.",
    "stores": {k: {"building": v, "ring": ring(by[v]), "baseM": round(float(by[v]["base"]), 2), "topM": round(float(by[v]["top"]), 2)} for k, v in cfg["stores"].items()},
    "trees": [[round(float(x), 1), round(float(y), 1), round(float(z), 2)] for (x, y), z in zip(trees, tz)],
    "bays": bays,
    "doors": doors,
    "walk": walk,
    "stairHeads": [[round(g.centroid.x, 1), round(g.centroid.y, 1), round(float(terrain(np.array([[g.centroid.x, g.centroid.y]]), pins)[0]), 2)] for g in getattr(holes, "geoms", [holes]) if not g.is_empty],
}
(station / "data/city.json").write_text(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
print(len(bays), "bays", len(buildings), "buildings", len(trees), "trees", len(record["stairHeads"]), "stair openings")
