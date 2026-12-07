# SPDX-License-Identifier: Apache-2.0
"""Measure the baked Fripouille and Sphynx gaits at 60 fps in headless Blender."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from retarget_cat_sphynx import CLIPS, FORE_ROOTS, HIND_CHAINS, JOINTS, LEGS, region


def load(path, source):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    objects = set(bpy.data.objects) - before
    arm = next(obj for obj in objects if obj.type == "ARMATURE")
    anim = arm.animation_data
    actions = {track.name: track.strips[0].action for track in anim.nla_tracks}
    for track in anim.nla_tracks:
        track.mute = True

    last = "tail_09" if source else "tail_06"
    previous = "tail_08" if source else "tail_05"
    origin = arm.matrix_world @ arm.data.bones[last].head_local
    backward = origin - arm.matrix_world @ arm.data.bones[previous].head_local
    tip_candidates = []
    for mesh in objects:
        if mesh.type == "MESH" and mesh.find_armature() == arm and last in mesh.vertex_groups:
            group = mesh.vertex_groups[last].index
            tip_candidates.extend(((mesh.matrix_world @ v.co - origin).dot(backward), mesh, v.index)
                                  for v in mesh.data.vertices if any(g.group == group and g.weight > .5 for g in v.groups))
    _, mesh, index = max(tip_candidates, key=lambda candidate: candidate[0])
    skin = [obj for obj in objects if obj.type == "MESH" and obj.find_armature() == arm]
    toe_regions = [[(obj, region(obj, (f"h_digit3_02.{side}",))) for obj in skin]
                   if source else [(mesh, region(mesh, (f"hindpaw_{side}",)))]
                   for side in "LR"]
    hip_regions = [region(mesh, (chain[0],)) for chain in HIND_CHAINS] if not source else []
    return arm, actions, mesh, index, toe_regions, hip_regions


def sample(rig, source, depsgraph):
    arm, _, mesh, index, toe_regions, hip_regions = rig

    def point(name):
        return arm.matrix_world @ arm.pose.bones[JOINTS[name] if source else name].head

    hips = [point(f"hindleg_hip_{side}") for side in "LR"]
    shoulders = [point(f"foreleg_shoulder_{side}") for side in "LR"]
    centre = (hips[0] + hips[1]) / 2
    backbone = (shoulders[0] + shoulders[1]) / 2 - centre
    forward = Vector((backbone.x, backbone.y, 0)).normalized()
    lateral = Vector((-forward.y, forward.x, 0))
    if (hips[0] - hips[1]).dot(lateral) < 0:
        lateral.negate()
    margins = [(point(f"hindpaw_{side}") - centre).dot(lateral) * sign
               for side, sign in zip("LR", (1, -1))]
    reach = [(point(f"forepaw_{side}") - shoulder).dot(forward)
             for side, shoulder in zip("LR", shoulders)]
    def vertices(obj, indices):
        evaluated = obj.evaluated_get(depsgraph)
        return [evaluated.matrix_world @ evaluated.data.vertices[i].co for i in indices]

    tip, = vertices(mesh, (index,))
    tail = tip - point("tail_01")
    toes = [arm.matrix_world @ arm.pose.bones[toe].head for chain, toe in LEGS.items()
            if chain[0].startswith("hind")] if source else []
    toe_z = [min(vertex.z for obj, indices in regions for vertex in vertices(obj, indices))
             for regions in toe_regions]
    hip_width = (hips[0] - hips[1]).dot(lateral)
    outline = [max((vertex - centre).dot(lateral) * sign for vertex in vertices(mesh, indices))
               for sign, indices in zip((1, -1), hip_regions)]
    thighs = [point(chain[1]) - point(chain[0]) for chain in HIND_CHAINS]
    leg_lengths = [sum((point(a) - point(b)).length for a, b in zip(chain, chain[1:]))
                   for chain in LEGS if chain[0] in FORE_ROOTS]
    return {
        "gap": sum(margins) / hip_width,
        "margin": min(margins),
        "reach": reach,
        "backbone": backbone.length,
        "tail": Vector((tail.dot(lateral), tail.dot(forward), tail.z)).normalized(),
        "tip_z": tip.z,
        "hock_z": max(point(f"hindleg_lower_{side}").z for side in "LR"),
        "toes": toes,
        "toe_z": toe_z,
        "hip_z": centre.z,
        "hip_width": hip_width,
        "outline": outline,
        "thigh_angle": [math.atan2(thigh.dot(forward), -thigh.z) for thigh in thighs],
        "reach_share": [value / length for value, length in zip(reach, leg_lengths)],
        "forward": forward,
    }


def contact_frames(frames):
    floors = [min(pose["toes"][i].z for pose in frames) for i in range(2)]
    return [i for i, pose in enumerate(frames)
            if any(toe.z - floor < .005 and
                   (frames[i - 1]["toes"][j] - frames[(i + 1) % len(frames)]["toes"][j]).dot(pose["forward"]) > 0
                   for j, (toe, floor) in enumerate(zip(pose["toes"], floors)))]


def source_reference(frames):
    floor = min(z for pose in frames for z in pose["toe_z"])
    return {
        "contacts": contact_frames(frames),
        "frames": [{"gap": pose["gap"], "backbone": pose["backbone"], "tail": list(pose["tail"]),
                    "reach": pose["reach"], "reach_share": pose["reach_share"],
                    "toe_height": [(z - floor) / (pose["hip_z"] - floor) for z in pose["toe_z"]]}
                   for pose in frames],
    }


def measure(clip, target, reference):
    source = reference["frames"]
    contacts = reference["contacts"]
    gap_error = max(abs(target[i]["gap"] / source[i]["gap"] - 1) for i in contacts)
    clearance = min(pose["margin"] for pose in target)
    target_reach, source_reach = ([max(pose["reach"][i] for pose in frames) for i in range(2)]
                                  for frames in (target, source))
    reach_error = abs(target_reach[0] - target_reach[1]) / max(target_reach)
    target_flex, source_flex = (max(pose["backbone"] for pose in frames) - min(pose["backbone"] for pose in frames)
                                for frames in (target, source))
    tail_angle = max(math.degrees(a["tail"].angle(Vector(b["tail"]))) for a, b in zip(target, source))
    tail_clearance = min(pose["tip_z"] - (0 if clip == "walk" else pose["hock_z"]) for pose in target)
    target_toes = [[z / pose["hip_z"] for z in pose["toe_z"]] for pose in target]
    source_toes = [pose["toe_height"] for pose in source]
    toe_error, toe_frame, toe_side = max(
        (abs(a - b), i, side) for i, (left, right) in enumerate(zip(target_toes, source_toes))
        for side, (a, b) in enumerate(zip(left, right)))
    contact_height = max(a for left, right in zip(target_toes, source_toes)
                         for a, b in zip(left, right) if b <= .03)
    # Pair by thigh angle: the gallop moves both hind legs together instead of alternating.
    hip_error = max(
        abs(pose["outline"][side] - other["outline"][1 - side]) / pose["hip_width"]
        for pose in target for side in range(2)
        for other in [min(target, key=lambda frame: abs(frame["thigh_angle"][1 - side] - pose["thigh_angle"][side]))])
    target_share, source_share = ([max(pose["reach_share"][side] for pose in frames) for side in range(2)]
                                  for frames in (target, source))
    reach_retained = min(a / b for a, b in zip(target_share, source_share))
    checks = {
        "hind": gap_error <= .20 and clearance > 0,
        "reach": clip != "run" or reach_error <= .10,
        "spine": clip != "run" or target_flex >= .80 * source_flex,
        "tail": tail_angle < 90 and tail_clearance > 0,
        "toe_height": toe_error <= .05 and contact_height <= .03,
        "hip_outline": hip_error <= .05,
        "fore_reach_share": reach_retained >= .80,
    }
    return {
        "checks": checks,
        "hind_gap_max_error_pct": 100 * gap_error,
        "hind_min_centerline_clearance_mm": 1000 * clearance,
        "hind_contact_frames": contacts,
        "hind_source_ratio_range": [min(source[i]["gap"] for i in contacts), max(source[i]["gap"] for i in contacts)],
        "hind_target_ratio_range": [min(target[i]["gap"] for i in contacts), max(target[i]["gap"] for i in contacts)],
        "fore_reach_target_mm": [1000 * value for value in target_reach],
        "fore_reach_source_mm": [1000 * value for value in source_reach],
        "fore_reach_difference_pct": 100 * reach_error,
        "spine_flex_target_mm": 1000 * target_flex,
        "spine_flex_source_mm": 1000 * source_flex,
        "spine_flex_retained_pct": 100 * target_flex / source_flex,
        "tail_max_direction_error_deg": tail_angle,
        "tail_min_clearance_mm": 1000 * tail_clearance,
        "hind_toe_error_pp": 100 * toe_error,
        "hind_toe_worst_frame": [toe_frame, "LR"[toe_side]],
        "hind_contact_max_height_pct": 100 * contact_height,
        "hip_outline_max_error_pct": 100 * hip_error,
        "fore_reach_target_pct": [100 * share for share in target_share],
        "fore_reach_source_pct": [100 * share for share in source_share],
        "fore_reach_retained_pct": 100 * reach_retained,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target", type=Path)
    parser.add_argument("report", type=Path)
    parser.add_argument("--source", type=Path, help="read the original Sphynx GLB instead of the reference samples")
    parser.add_argument("--write-reference", type=Path, help="save the reference samples from --source")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    target = load(args.target, False)
    source = load(args.source, True) if args.source else None
    reference = {} if source else json.loads(Path(__file__).with_name("cat_gait_reference.json").read_text())
    report = {}
    for clip in ("walk", "trot", "run"):
        def activate(rig, name):
            arm, actions, *_ = rig
            action = actions[name]
            arm.animation_data.action = action
            arm.animation_data.action_slot = action.slots[0]
            return tuple(map(round, action.frame_range))

        bounds = activate(target, clip)
        if source and bounds != activate(source, CLIPS[clip]):
            raise ValueError(f"{clip}: different source and target frame ranges")
        target_frames, source_frames = [], []
        for frame in range(*bounds):
            scene.frame_set(frame)
            depsgraph = bpy.context.evaluated_depsgraph_get()
            target_frames.append(sample(target, False, depsgraph))
            if source:
                source_frames.append(sample(source, True, depsgraph))
        if source:
            reference[clip] = source_reference(source_frames)
        if len(target_frames) != len(reference[clip]["frames"]):
            raise ValueError(f"{clip}: different source and target frame counts")
        report[clip] = measure(clip, target_frames, reference[clip])
        print(f"{clip}: {json.dumps(report[clip])}", flush=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    if args.write_reference:
        args.write_reference.write_text("{\n" + ",\n".join(
            f'  "{clip}": {json.dumps(samples, separators=(",", ":"))}' for clip, samples in reference.items()) + "\n}\n")
    failed = [f"{clip}/{check}" for clip, result in report.items() for check, ok in result["checks"].items() if not ok]
    if failed:
        raise RuntimeError("Failed gait checks: " + ", ".join(failed))
    print("All gait checks passed.")


if __name__ == "__main__":
    main()
