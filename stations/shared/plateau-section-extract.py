"""Pinned PLATEAU ubld -> FloorSurface / InteriorWallSurface and installation polygons as station ENU integer mm.

python3 -I plateau-section-extract.py <pipeline-dir> <ubld.gml> <sha256> <lat> <lon> <shell|rooms>   (JSON on stdout;
called by build-plateau-section.mjs). Frame math and polygon reading are stations/ikebukuro/pipeline/extract_plateau_ubld.py,
re-origined with h = 0 so z stays the source orthometric height (TP). Surface source: `shell` = UndergroundBuilding
boundedBy (Shinjuku; rooms never read), `rooms` = every bldg:Room boundedBy (Ikebukuro; shell only counted). bldg:opening
(Door/Window) children are detached before reading and any surface polygon reusing a detached opening gml:id is dropped,
so openings are never surface. fitment = interiorBuildingInstallation, then roomInstallation in `rooms` mode; each
installation feature is read once. Nothing here infers topology.
door / window = the detached bldg:Door / bldg:Window polygons of the approved source only (shell surfaces in `shell`,
Room surfaces in `rooms`); the other source's openings are counted as ignored, never read. They are measured faces,
not entrances or access. Opening polygon ids already used by a kept surface/fitment polygon are dropped; an id repeated
inside openings must carry identical geometry and the same kind, else exit. Opening ring diagnostics stay separate.
"""
import hashlib, json, math, os, sys, xml.etree.ElementTree as ET

pipe, src, pin, lat, lon, mode = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), float(sys.argv[5]), sys.argv[6]
if mode not in ("shell", "rooms"):
    sys.exit(f"mode {mode!r} not shell|rooms")
sys.path.insert(0, pipe)
import extract_plateau_ubld as x  # noqa: E402

x.ORIGIN, x._LA, x._LO, x._O = dict(lat=lat, lon=lon, h_m=0.0), math.radians(lat), math.radians(lon), x.ecef(lat, lon, 0.0)
rings, orings = ({"read": 0, "unclosed": 0, "posListNot3": 0, "ids": []} for _ in range(2))
R, _ring = [rings], x.ring


def ring(lr):  # diagnostics only; geometry is x.ring's
    v, rings = lr.find(x.GML + "posList").text.split(), R[0]
    rings["read"] += 1
    bad = "posListNot3" if len(v) % 3 else "unclosed" if v[:3] != v[-3:] else None
    if bad:
        rings[bad] += 1
        len(rings["ids"]) < 5 and rings["ids"].append(f"{bad}@ring{rings['read']}:{len(v)}")
    return _ring(lr)


x.ring = ring
raw = open(src, "rb").read()
sha = hashlib.sha256(raw).hexdigest()
if sha != pin:
    sys.exit(f"sha256 mismatch: {sha} != pinned {pin}")
root = ET.fromstring(raw)
ub, grp = root.find(".//" + x.URO + "UndergroundBuilding"), root.find(".//" + x.GRP + "CityObjectGroup")
if ub is None:
    sys.exit("no uro:UndergroundBuilding")
KEEP = {"FloorSurface": "floor", "InteriorWallSurface": "wall"}
mm = lambda r: [[round(v * 1000) for v in p] for p in r]  # extractor rounds to 1 mm already
polys = lambda el: [[p["id"], mm(p["outer"]), [mm(h) for h in p["holes"]]] for p in x.polygons(el)]
out, shell, rooms, fit = {"floor": [], "wall": [], "fitment": [], "door": [], "window": []}, {}, {}, {"building": 0, "rooms": {}}
OPEN = {"Door": "door", "Window": "window"}
on = {k: {"features": 0, "polygons": 0, "multiPolygonFeatures": 0, "maxPolygonsPerFeature": 0, "featuresWithoutPolygons": 0,
          "hosts": {}, "rooms": {}} for k in OPEN.values()}
oig, oempty, odet = {"features": 0, "polygons": 0}, [0], [0]  # unapproved-source openings; childless bldg:opening; approved detached


def opening(op, host, take_it, rid=None):
    if not len(op):
        oempty[0] += 1
    for f in op:
        k = OPEN.get(x.tag(f)) or sys.exit(f"bldg:opening child {x.tag(f)} is not Door|Window")
        if not take_it:
            oig["features"] += 1
            oig["polygons"] += sum(1 for _ in f.iter(x.GML + "Polygon"))
            continue
        odet[0] += sum(1 for _ in f.iter(x.GML + "Polygon"))
        R[0] = orings
        p = polys(f)
        R[0] = rings
        o = on[k]
        o["features"] += 1; o["polygons"] += len(p); o["multiPolygonFeatures"] += len(p) > 1; o["featuresWithoutPolygons"] += not p
        o["maxPolygonsPerFeature"] = max(o["maxPolygonsPerFeature"], len(p))
        o["hosts"][host] = o["hosts"].get(host, 0) + len(p)
        rid is not None and o["rooms"].__setitem__(rid, o["rooms"].get(rid, 0) + len(p))
        out[k] += p


def take(s, counts, keep, rid=None):
    c = counts.setdefault(x.tag(s), [0, 0, 0, 0])  # surfaces, kept/own polygons, detached opening polygons, id-dup drops
    ids = set()
    for op in s.findall(x.BLDG + "opening"):
        for pg in op.iter(x.GML + "Polygon"):
            c[2] += 1
            pg.get(x.GML + "id") is not None and ids.add(pg.get(x.GML + "id"))
        opening(op, x.tag(s), keep, rid)
        s.remove(op)
    k = keep and KEEP.get(x.tag(s))
    if k:
        p = polys(s)
        q = [r for r in p if r[0] not in ids]
        c[3] += len(p) - len(q)
        out[k] += q
    c[0] += 1
    c[1] += len(q) if k else sum(1 for _ in s.iter(x.GML + "Polygon"))


if sys.argv[7:] == ["--envelope"]:
    KEEP.update(CeilingSurface="ceiling", ClosureSurface="closure")
    out.update(ceiling=[], closure=[])

for bb in ub.findall(x.BLDG + "boundedBy"):
    for s in bb:
        take(s, shell, mode == "shell")
for ii in ub.findall(x.BLDG + "interiorBuildingInstallation"):
    for s in ii:
        n = polys(s)
        fit["building"] += len(n)
        out["fitment"] += n
room_ids = [r.get(x.GML + "id") for r in ub.iter(x.BLDG + "Room")]
if mode == "rooms":
    for room in ub.iter(x.BLDG + "Room"):
        rid, rc = room.get(x.GML + "id"), {}
        for c in room:
            if x.tag(c) == "boundedBy":
                for s in c:
                    take(s, rc, True, rid)
            elif x.tag(c) == "roomInstallation":
                for s in c:
                    n = polys(s)
                    fit["rooms"][rid] = fit["rooms"].get(rid, 0) + len(n)
                    out["fitment"] += n
        rooms[rid] = rc
else:  # shell mode: Room openings are counted, never read
    for op in [op for room in ub.iter(x.BLDG + "Room") for op in room.iter(x.BLDG + "opening")]:
        opening(op, "Room", False)
walls = [shell] if mode == "shell" else list(rooms.values())
used = {p[0] for k in ("floor", "wall", "fitment") for p in out[k] if p[0] is not None}
oid, oids = {"noId": 0, "inSurfaceDropped": 0, "repeatDropped": 0, "ids": []}, {}
for k in ("door", "window"):
    q = []
    for p in out[k]:
        i = p[0]
        if i is None:
            oid["noId"] += 1
        elif i in used or i in oids:
            if i in oids and oids[i] != (k, p[1:]):
                sys.exit(f"opening polygon id {i} repeated with different kind or geometry")
            oid["inSurfaceDropped" if i in used else "repeatDropped"] += 1
            len(oid["ids"]) < 5 and oid["ids"].append(f"{k}:{i}")
            continue
        else:
            oids[i] = (k, p[1:])
        q.append(p)
    out[k] = q
opened = sum(c[2] for w in walls for c in w.values())  # approved detached opening polygons as counted by take()
out["provenance"] = {
    "file": os.path.basename(src), "sha256": sha, "bytes": len(raw),
    "crs": "EPSG:6697 (JGD2011 geographic 3D: lat, lon, orthometric height)",
    "license": "PLATEAU Site Policy 「３．著作権について」に拠る; modified: reprojected, triangulated and re-encoded",
    "group": {"id": grp.get(x.GML + "id"), "name": grp.findtext(x.GML + "name")} if grp is not None else None,
    "building": {"id": ub.get(x.GML + "id"), "creationDate": ub.findtext("{http://www.opengis.net/citygml/2.0}creationDate"),
                 "buildingID": ub.findtext(".//" + x.URO + "buildingID"), "lodType": ub.findtext(".//" + x.URO + "lodType")},
    "frame": {"origin": [lat, lon, 0], "axes": "E, N, orthometric height (TP)", "unit": "mm", "ellipsoid": "GRS80"},
    "extractor": "stations/ikebukuro/pipeline/extract_plateau_ubld.py", "surfaceSource": mode,
}
out["counts"] = {
    "shell": shell, "rooms": rooms, "roomCount": len(room_ids),"roomsRead": len(rooms), "fitment": fit,
    "wallOpenings": sum(w.get("InteriorWallSurface", [0, 0, 0, 0])[2] for w in walls),
    "openingIdDupsDropped": sum(c[3] for w in walls for c in w.values()), "rings": rings,
    "openings": {"source": mode, **on, "ignored": oig, "emptyOpenings": oempty[0], "detachedPolygons": opened,
                 "featurePolygons": odet[0], "ids": oid, "rings": orings},
}
json.dump(out, sys.stdout, separators=(",", ":"), ensure_ascii=False)
