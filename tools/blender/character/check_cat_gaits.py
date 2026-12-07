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
from retarget_cat_sphynx import CLIPS, JOINTS, LEGS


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
    return arm, actions, mesh, index


def sample(rig, source, depsgraph):
    arm, _, mesh, index = rig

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
    evaluated = mesh.evaluated_get(depsgraph)
    tip = evaluated.matrix_world @ evaluated.data.vertices[index].co
    tail = tip - point("tail_01")
    toes = [arm.matrix_world @ arm.pose.bones[toe].head for chain, toe in LEGS.items()
            if chain[0].startswith("hind")] if source else []
    return {
        "gap": sum(margins) / (hips[0] - hips[1]).dot(lateral),
        "margin": min(margins),
        "reach": reach,
        "backbone": backbone.length,
        "tail": Vector((tail.dot(lateral), tail.dot(forward), tail.z)).normalized(),
        "tip_z": tip.z,
        "hock_z": max(point(f"hindleg_lower_{side}").z for side in "LR"),
        "toes": toes,
        "forward": forward,
    }


def contact_frames(frames):
    floors = [min(pose["toes"][i].z for pose in frames) for i in range(2)]
    return [i for i, pose in enumerate(frames)
            if any(toe.z - floor < .005 and
                   (frames[i - 1]["toes"][j] - frames[(i + 1) % len(frames)]["toes"][j]).dot(pose["forward"]) > 0
                   for j, (toe, floor) in enumerate(zip(pose["toes"], floors)))]


def measure(clip, target, source):
    contacts = contact_frames(source)
    gap_error = max(abs(target[i]["gap"] / source[i]["gap"] - 1) for i in contacts)
    clearance = min(pose["margin"] for pose in target)
    target_reach, source_reach = ([max(pose["reach"][i] for pose in frames) for i in range(2)]
                                  for frames in (target, source))
    reach_error = abs(target_reach[0] - target_reach[1]) / max(target_reach)
    target_flex, source_flex = (max(pose["backbone"] for pose in frames) - min(pose["backbone"] for pose in frames)
                                for frames in (target, source))
    tail_angle = max(math.degrees(a["tail"].angle(b["tail"])) for a, b in zip(target, source))
    tail_clearance = min(pose["tip_z"] - (0 if clip == "walk" else pose["hock_z"]) for pose in target)
    checks = {
        "hind": gap_error <= .20 and clearance > 0,
        "reach": clip != "run" or reach_error <= .10,
        "spine": clip != "run" or target_flex >= .80 * source_flex,
        "tail": tail_angle < 90 and tail_clearance > 0,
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
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target", type=Path)
    parser.add_argument("source", type=Path)
    parser.add_argument("report", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    target, source = load(args.target, False), load(args.source, True)
    report = {}
    for clip in ("walk", "trot", "run"):
        bounds = []
        for (arm, actions, _, _), name in ((target, clip), (source, CLIPS[clip])):
            action = actions[name]
            arm.animation_data.action = action
            arm.animation_data.action_slot = action.slots[0]
            bounds.append(tuple(map(round, action.frame_range)))
        if bounds[0] != bounds[1]:
            raise ValueError(f"{clip}: different source and target frame ranges {bounds}")
        target_frames, source_frames = [], []
        for frame in range(*bounds[0]):
            scene.frame_set(frame)
            depsgraph = bpy.context.evaluated_depsgraph_get()
            target_frames.append(sample(target, False, depsgraph))
            source_frames.append(sample(source, True, depsgraph))
        report[clip] = measure(clip, target_frames, source_frames)
        print(f"{clip}: {json.dumps(report[clip])}", flush=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    failed = [f"{clip}/{check}" for clip, result in report.items() for check, ok in result["checks"].items() if not ok]
    if failed:
        raise RuntimeError("Failed gait checks: " + ", ".join(failed))
    print("All gait checks passed.")


if __name__ == "__main__":
    main()
