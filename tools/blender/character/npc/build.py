# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
"""Build the shared commuter pack from the pinned Avatar Studio GLBs in a local source cache."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
import bmesh
from mathutils import Matrix
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
LIBRARY = ROOT / "assets/library/npc"
ASSET_BASE = "avatars/jp01/"
PUBLISHED = ROOT / "apps/web/public" / ASSET_BASE
GARMENTS = {"original": ["Outfit_original", "Skin_original"],
            "formal": ["Outfit_formal", "Skin_formal"]}


def read_glb(blob):
    length, = struct.unpack_from("<I", blob, 12)
    return json.loads(blob[20:20+length]), blob[28+length:]


def write_glb(path, doc, raw):
    header = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    raw += b"\0" * (-len(raw) % 4)
    path.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(raw), len(header), b"JSON")
                     + header + struct.pack("<I4s", len(raw), b"BIN\0") + raw)


def load_person(recipe, cache, temp):
    src = (cache / recipe["file"]).read_bytes()
    if hashlib.sha256(src).hexdigest() != recipe["sha256"]:
        raise ValueError("Source checksum mismatch: " + recipe["file"])
    gltf, raw = read_glb(src)
    names = ["Body", "Hair", *GARMENTS[recipe["cut"]]]
    # Omit unused wardrobe, performance-capture shapes and gestures before importing.
    for node in gltf["nodes"]:
        if "mesh" in node and node["name"] not in names:
            del node["mesh"], node["skin"]
    for mesh in gltf["meshes"]:
        mesh.pop("weights", None)
        mesh.pop("extras", None)
        for primitive in mesh["primitives"]:
            primitive.pop("targets", None)
    gltf["animations"] = [a for a in gltf["animations"] if a["name"] in ("Walk", "Idle")]
    gltf["animations"].sort(key=lambda a: a["name"])
    original = temp / "source.glb"
    write_glb(original, gltf, raw)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=str(original), merge_vertices=True)
    rig = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    meshes = [bpy.context.scene.objects[name] for name in names if name != "Hair" or name in bpy.context.scene.objects]
    return rig, meshes


def fit_head(recipe, root, rig, meshes):
    """Transfer the original Rocketbox face and alpha cards in bind space, with their weights."""
    sources = {}
    for relative, digest in recipe["head"].items():
        path = root / relative
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Rocketbox checksum mismatch: {relative}")
        sources[path.stem.split("_", 1)[-1] if path.suffix == ".tga" else "fbx"] = path
    bpy.ops.import_scene.fbx(filepath=str(sources["fbx"]), use_anim=False, use_image_search=False)
    donor = next(o for o in bpy.context.selected_objects if o.type == "MESH")
    donor.shape_key_clear()
    arm = next(o for o in bpy.context.selected_objects if o.type == "ARMATURE")
    names = {"Bip01 "+name: "mixamorig:"+name for name in ["Neck", "Head", "Spine", "Spine1", "Spine2"]}
    names.update({"Bip01 LEye": "mixamorig:LeftEye", "Bip01 REye": "mixamorig:RightEye"})
    for side, prefix in (("L", "Left"), ("R", "Right")):
        names["Bip01 "+side+" Clavicle"] = "mixamorig:"+prefix+"Shoulder"
        names["Bip01 "+side+" UpperArm"] = "mixamorig:"+prefix+"Arm"
    for name in ("Bip01 Head", "Bip01 Neck"):
        expected = rig.matrix_world @ rig.data.bones[names[name]].head_local
        actual = arm.matrix_world @ arm.data.bones[name].head_local
        if (expected-actual).length > .001:
            raise ValueError(f"Different rest pose: {name}")
    clothes = [o for o in meshes if o.name not in ("Hair", "Body")]
    for o in set(meshes) - set(clothes):
        bpy.data.objects.remove(o, do_unlink=True)

    def part(label, slot):
        obj = donor.copy()
        obj.data = donor.data.copy()
        bpy.context.collection.objects.link(obj)
        obj.name = label
        idx = next(i for i, m in enumerate(donor.data.materials) if m.name.endswith("_"+slot))
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != idx], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.transform(rig.matrix_world.inverted() @ donor.matrix_world)
        obj.parent = rig
        obj.matrix_parent_inverse.identity()
        obj.matrix_basis = Matrix.Identity(4)
        obj.modifiers.clear()
        obj.modifiers.new("Rig", "ARMATURE").object = rig
        for group in obj.vertex_groups:
            if group.name in names:
                group.name = names[group.name]
        for v in obj.data.vertices:
            if not any(g.weight > 0 for g in v.groups):
                raise ValueError(f"Unweighted {label} point: {v.index} {v.co}")
            for weight in v.groups:
                bone = obj.vertex_groups[weight.group].name
                if weight.weight > .0001 and bone not in rig.data.bones:
                    raise ValueError("Missing target joint: " + bone)
        obj.data.materials.clear()
        mat = bpy.data.materials.new(label + " source")
        obj.data.materials.append(mat)
        for face in obj.data.polygons:
            face.material_index = 0
            face.use_smooth = True
        for suffix in (["color", "normal"] if slot == "head" else ["color"]):
            node = mat.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = bpy.data.images.load(str(sources[slot+"_"+suffix]))
            if suffix == "normal":
                node.image.colorspace_settings.name = "Non-Color"
        return obj

    body, hair = part("Body", "head"), part("Hair", "opacity")
    bpy.data.objects.remove(donor, do_unlink=True)
    bpy.data.objects.remove(arm, do_unlink=True)
    bpy.context.view_layer.update()
    return [body, hair, *clothes]


def sculpt(head, rig, face):
    """Small individual displacements in mm, registered to this head's own landmarks."""
    jaw, cheek, bridge, cheek_depth, chin, brow = face
    def landmark(name):
        return head.matrix_world.inverted() @ rig.matrix_world @ rig.data.bones["Bip01 " + name].head_local
    nose, eye, mouth = (landmark(n) for n in ("MNose", "LEyeBlinkTop", "MUpperLip"))
    for v in head.data.vertices:
        x, y, z = v.co
        # Leave the neck seam, back of the skull and hairline fixed.
        front = min(1, max(0, (nose.y + .105 - y) / .052))
        side = 1 if x > 0 else -1
        def field(px, pz, sx, sz):
            return math.exp(-(((abs(x)-px)/sx)**2 + ((z-pz)/sz)**2)) * front * .001
        malar = field(.048, nose.z + .004, .026, .024)
        v.co.x += side * (jaw * field(.052, mouth.z-.003, .022, .024) + cheek * malar)
        v.co.y -= bridge * field(0, nose.z+.013, .018, .030) + cheek_depth * malar
        v.co.y -= chin * field(0, mouth.z-.030, .035, .015)
        v.co.z += brow * field(abs(eye.x), eye.z+.017, .024, .011)
    head.data.update()


def image_of(obj, normal=False):
    for node in obj.active_material.node_tree.nodes:
        if node.type != "TEX_IMAGE":
            continue
        if ("normal" in node.image.name if normal else not node.image.colorspace_settings.is_data):
            return node.image
    return None


def swatch(code):
    return np.power(np.array(list(bytes.fromhex(code[1:]))) / 255, 2.2)


def pixels(image, size):
    clone = image.copy()
    clone.scale(size, size)
    data = np.empty(size * size * 4, dtype=np.float32)
    clone.pixels.foreach_get(data)
    bpy.data.images.remove(clone)
    data = data.reshape(size, size, 4)
    if not image.colorspace_settings.is_data:
        # File-backed byte images expose encoded values. Float atlas pixels are scene-linear.
        rgb = data[:, :, :3]
        rgb[:] = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
    return data


def paint(obj, rgb, recipe):
    if obj.name.startswith("Skin") or obj.name == "Body":
        return
    tint = swatch(recipe["tint"])
    if obj.name == "Outfit_original":
        # Keep lighting, seams, trim and folds. Dyed fabrics get a neutral base first.
        if recipe["id"] in ("kaede", "kei", "aki"):
            rgb[:] = rgb.mean(axis=2, keepdims=True) * tint * 1.45
        else:
            rgb *= tint * 1.14
    else:
        rgb *= tint


def texture(temp, name, data, *, normal=False, alpha=False):
    h, w, _ = data.shape
    image = bpy.data.images.new(name, width=w, height=h, alpha=alpha, float_buffer=True, is_data=normal)
    image.pixels.foreach_set(data.ravel())
    image.file_format = "PNG" if alpha else "JPEG"
    image.filepath_raw = str(temp / (name + (".png" if alpha else ".jpg")))
    if alpha:
        scene = bpy.context.scene
        scene.view_settings.view_transform = "Standard"
        settings = scene.render.image_settings
        settings.file_format, settings.color_mode, settings.color_depth = "PNG", "RGBA", "8"
        image.save_render(image.filepath_raw, scene=scene)
    else:
        image.save(quality=90)
    result = bpy.data.images.load(image.filepath_raw, check_existing=False)
    if normal:
        result.colorspace_settings.name = "Non-Color"
    return result


def material(name, color, normal=None, alpha=False):
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    principled = tree.nodes.get("Principled BSDF")
    principled.inputs["Roughness"].default_value = .76
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = color
    tree.links.new(tex.outputs["Color"], principled.inputs["Base Color"])
    if alpha:
        tree.links.new(tex.outputs["Alpha"], principled.inputs["Alpha"])
    if normal:
        data = tree.nodes.new("ShaderNodeTexImage")
        data.image = normal
        detail = tree.nodes.new("ShaderNodeNormalMap")
        detail.inputs["Strength"].default_value = .55
        tree.links.new(data.outputs["Color"], detail.inputs["Color"])
        tree.links.new(detail.outputs["Normal"], principled.inputs["Normal"])
    return mat


def wardrobe(objects, recipe, tier, temp):
    head, *clothes = objects
    hair = clothes.pop(0) if clothes[0].name == "Hair" else None
    size = 512 if tier == "full" else 256
    if hair:
        hair_map = pixels(image_of(hair), size // 2)
        # Preserve alpha cards and highlights. Fibres are tinted separately from the face.
        intensity = hair_map[:, :, :3].mean(axis=2, keepdims=True)
        hair_map[:, :, :3] = (.55 + 18 * intensity) * swatch(recipe["hair"]) * hair_map[:, :, 3:4]
        hair.data.materials.clear()
        hair.data.materials.append(material("Hair cards", texture(temp, tier+"-hair", hair_map, alpha=True), alpha=True))
    atlas = np.ones((size*2, size*2, 4), dtype=np.float32)
    normals = np.full_like(atlas, [.5, .5, 1., 1.])
    for i, obj in enumerate([head, *clothes]):
        side = size
        x, y = [(0,0), (size,0), (0,size)][i]
        img = pixels(image_of(obj), side)
        paint(obj, img[:, :, :3], recipe)
        atlas[y:y+side, x:x+side] = img
        if tier == "full" and (bump := image_of(obj, normal=True)):
            normals[y:y+side, x:x+side] = pixels(bump, side)
        uv = obj.data.uv_layers.active
        uv.name = "UVMap"
        for loop in uv.uv:
            u, v = loop.vector
            loop.vector = ((x + 1 + (side-2)*u)/(2*size), (y + 1 + (side-2)*v)/(2*size))
    albedo = texture(temp, tier+"-atlas", atlas)
    normal = texture(temp, tier+"-normal", normals, normal=True) if tier == "full" else None
    fabric = material("Commuter", albedo, normal)
    for obj in [head, *clothes]:
        obj.data.materials.clear()
        obj.data.materials.append(fabric)
    return join([head, *clothes]), hair


def join(objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    return objects[0]


def simplify(objects):
    for obj in objects:
        # Collapse in rest space, before deformation. Preserve hair cutouts and the silhouette.
        bpy.context.view_layer.objects.active = obj
        mod = obj.modifiers.new("Street LOD", "DECIMATE")
        mod.ratio = .74 if obj.name == "Hair" else .33 if obj.name in ("Body", "Skin_original") else .46
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        for v in obj.data.vertices:
            weights = sorted(((g.weight, g.group) for g in v.groups if g.weight > 0), reverse=True)
            if not weights:
                raise ValueError(f"{obj.name}: unweighted vertex {v.index}")
            total = sum(w for w, _ in weights[:4])
            for j, (w, group) in enumerate(weights):
                obj.vertex_groups[group].add([v.index], w/total if j < 4 else 0, "REPLACE")


def stats(path):
    blob = path.read_bytes()
    g, _ = read_glb(blob)
    tris = sum(g["accessors"][p["indices"]]["count"]//3 for mesh in g.get("meshes", []) for p in mesh["primitives"])
    return dict(file=path.name, triangles=tris, bytes=len(blob), sha256=hashlib.sha256(blob).hexdigest())


def in_place(doc, raw):
    # The station already advances the walker along a verified path. Keep pelvis sway and lift,
    # subtract the net horizontal travel, and retain the measured stride for the gait clock.
    walk = next(a for a in doc["animations"] if a["name"] == "Walk")
    hips = next(c for c in walk["channels"] if c["target"]["path"] == "translation"
                and doc["nodes"][c["target"]["node"]]["name"] == "mixamorig:Hips")
    sampler = walk["samplers"][hips["sampler"]]
    def view(i, width):
        ac = doc["accessors"][i]
        buf = doc["bufferViews"][ac["bufferView"]]
        offset = buf.get("byteOffset", 0) + ac.get("byteOffset", 0)
        return np.frombuffer(raw, "<f4", ac["count"]*width, offset).reshape(-1, width)
    times, positions = view(sampler["input"], 1), view(sampler["output"], 3)
    start, stop = positions[0, [0,2]].copy(), positions[-1, [0,2]].copy()
    positions[:, [0,2]] -= start + (stop-start) * (times-times[0]) / (times[-1]-times[0])
    return float(np.linalg.norm(stop-start))


def motion_bank(cache, out, r, temp):
    """Export one shared pair of clips per rest skeleton. No mesh payload or changing body scale."""
    rig, _ = load_person(r, cache, temp)
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    target = temp / (r["motion"] + ".glb")
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", use_selection=True,
                              export_animation_mode="ACTIONS", export_force_sampling=True,
                              export_frame_step=2, export_optimize_animation_size=True,
                              export_optimize_animation_keep_anim_armature=False,
                              export_morph=False, export_cameras=False, export_lights=False)
    g, raw = read_glb(target.read_bytes())
    if g.get("meshes") or sorted(a["name"] for a in g["animations"]) != ["Idle", "Walk"]:
        raise ValueError("Expected a mesh-free Walk/Idle pair")
    raw = bytearray(raw)
    stride = in_place(g, raw)
    # Retain only animated displacements and rotations away from the bind pose.
    for clip in g["animations"]:
        channels, samplers = [], []
        for c in clip["channels"]:
            node, prop = c["target"]["node"], c["target"]["path"]
            rest = g["nodes"][node].get(prop, {"rotation":[0,0,0,1], "scale":[1,1,1], "translation":[0,0,0]}[prop])
            sampler = clip["samplers"][c["sampler"]]
            ac = g["accessors"][sampler["output"]]
            buf = g["bufferViews"][ac["bufferView"]]
            start = buf.get("byteOffset", 0) + ac.get("byteOffset", 0)
            values = np.frombuffer(raw, "<f4", ac["count"]*len(rest), start).reshape(-1, len(rest))
            if np.max(np.abs(values-rest)) < 1e-5:
                continue
            c["sampler"] = len(samplers)
            channels.append(c)
            samplers.append(sampler)
        clip.update(channels=channels, samplers=samplers)
    # The motion GLB has no mesh to bind. Compact Blender's float-only sampler buffers
    # after stripping the unused skin and constant tracks.
    g.pop("skins", None)
    data, accessors, views, index = bytearray(), [], [], {}
    for clip in g["animations"]:
        for sampler in clip["samplers"]:
            for key in ("input", "output"):
                old = sampler[key]
                if old not in index:
                    ac = g["accessors"][old]
                    buf = g["bufferViews"][ac["bufferView"]]
                    start, size = buf.get("byteOffset", 0), buf["byteLength"]
                    index[old] = len(accessors)
                    accessors.append(dict(ac, bufferView=len(views)))
                    views.append(dict(buf, byteOffset=len(data)))
                    data.extend(raw[start:start+size])
                sampler[key] = index[old]
    g.update(buffers=[{"byteLength": len(data)}], accessors=accessors, bufferViews=views)
    g["asset"]["copyright"] = (PUBLISHED/"LICENSES.txt").read_text()
    g["asset"]["extras"] = dict(stride=round(stride, 6), sourceSha256=r["sha256"], license_spdx="MIT")
    target = out / target.name
    write_glb(target, g, data)
    return dict(id=r["motion"], **stats(target))


def build_person(cache, avatars, out, r, tier, temp):
    rig, meshes = load_person(r, cache, temp)
    if "head" in r:
        meshes = fit_head(r, avatars, rig, meshes)
    sculpt(meshes[0], rig, r["face"])
    if r["id"] in ("mio", "aki"):
        # These heads include a shoulder bib. Tuck its outer edges inside the new collar.
        for v in meshes[0].data.vertices:
            x, y, z = v.co
            edge = min(1, max(0, (abs(x)-.037)/.048)) * min(1, max(0, (1.486-z)/.06))
            v.co.x *= 1 - .32 * edge
            v.co.y += .02 * edge
            v.co.z -= .019 * edge
        meshes[0].data.update()
    height = max(v.co.z for o in meshes for v in o.data.vertices)
    if tier == "mobile":
        simplify(meshes)
    body, hair = wardrobe(meshes, r, tier, temp)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [body, hair, rig]:
        if obj:
            obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    target = temp / (r["id"]+"-"+tier+".glb")
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", use_selection=True,
                              export_animations=False, export_morph=False, export_tangents=tier == "full",
                              export_cameras=False, export_lights=False)
    g, raw = read_glb(target.read_bytes())
    if len(g["skins"]) != 1 or len(g["skins"][0]["joints"]) != 80:
        raise ValueError("Missing Rocketbox joints")
    # Blender places skinned objects under an identity armature. glTF skins already
    # supply their world transforms, so export the meshes as peers of that armature.
    roots = g["scenes"][0]["nodes"]
    armature = g["nodes"][roots[0]]
    if set(armature) != {"children", "name"}:
        raise ValueError("Expected an identity armature")
    for child in armature["children"][:]:
        if "skin" in g["nodes"][child]:
            armature["children"].remove(child)
            roots.append(child)
    for mat in g["materials"]:
        if mat["name"].startswith("Hair cards"):
            mat.update(alphaMode="MASK", alphaCutoff=.31, doubleSided=True)
    g["asset"]["copyright"] = (PUBLISHED/"LICENSES.txt").read_text()
    g["asset"]["extras"] = dict(avatar=r["avatar"], id=r["id"], sourceSha256=r["sha256"],
                                  scale=round(r["height"]/height, 6), motion=r["motion"], tier=tier, license_spdx="MIT")
    target = out / target.name
    write_glb(target, g, raw)
    return stats(target)


def build_bag(name, out, temp):
    path = temp/(name+".glb")
    subprocess.run(["sculta", "eval", "--strict", "--scene", "--out", str(path),
                    str(HERE/(name+".sculta"))], check=True, stdout=subprocess.DEVNULL)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.make_single_user(type="SELECTED_OBJECTS", object=True, obdata=True)
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for part in parts:
        color = part.active_material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value
        attr = part.data.color_attributes.new(name="fabric", type="BYTE_COLOR", domain="POINT")
        for vertex in attr.data:
            vertex.color = color
        part.data.materials.clear()
    bag = join(parts)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bag.name = name
    target = out / (name+".glb")
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", use_selection=True,
                              export_animations=False, export_vertex_color="ACTIVE")
    g, raw = read_glb(target.read_bytes())
    g["asset"].update(copyright="GTEki contributors · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/",
                      extras=dict(license_spdx="CC-BY-4.0", grip="right"))
    write_glb(target, g, raw)
    return dict(id=name, **stats(target))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("avatars", type=Path)
    parser.add_argument("--out", type=Path, help="Stage an isolated candidate under this NPC directory")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    library = args.out.resolve() if args.out else LIBRARY
    out = library / "glb" if args.out else PUBLISHED
    out.mkdir(exist_ok=True, parents=True)
    if args.out:
        (out/"LICENSES.txt").write_bytes((PUBLISHED/"LICENSES.txt").read_bytes())
    recipes = json.loads((HERE / "recipes.json").read_text())
    catalog = dict(version=1, assetBase=ASSET_BASE, people=[], motions=[], accessories=[])
    with TemporaryDirectory() as scratch:
        temp = Path(scratch)
        for name in ["briefcase", "tote"]:
            catalog["accessories"].append(build_bag(name, out, temp))
        for r in recipes:
            if not any(m["id"] == r["motion"] for m in catalog["motions"]):
                catalog["motions"].append(motion_bank(args.cache, out, r, temp))
            data = {k:r[k] for k in ("id", "avatar", "outfit", "height", "motion")}
            data["wardrobe"] = r.get("wardrobe", r["avatar"])
            data["head"] = Path(next(iter(r["head"]))).parts[1] if "head" in r else r["avatar"]
            for tier in ("full", "mobile"):
                info = build_person(args.cache, args.avatars, out, r, tier, temp)
                print("BUILT", info["file"], info["triangles"], info["bytes"], flush=True)
                data[tier] = info
            catalog["people"].append(data)
    (library / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")
    print("RESULT", json.dumps({"people":len(catalog["people"]), "accessories":len(catalog["accessories"])}))


if __name__ == "__main__":
    main()
