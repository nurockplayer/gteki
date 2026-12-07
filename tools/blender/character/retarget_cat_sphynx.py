# SPDX-License-Identifier: Apache-2.0
"""Fit the Sphynx artist's sampled joint motion to ARM_cat."""

import math

CLIPS = {
    "idle": "Cat_Idle",
    "walk": "Cat_Walk",
    "trot": "Cat_Trot",
    "run": "Cat_Gallop_Run",
}
VARIANTS = {"trot_a": "trot", "trot_b": "trot", "run_a": "run", "run_b": "run"}
JOINTS = {
    "spine_01": "spine_01",
    "spine_02": "spine_02",
    "spine_03": "chest",
    "neck": "neck_02",
    "head": "head",
    **{f"tail_{i:02}": f"tail_{j:02}" for i, j in enumerate((1, 2, 4, 5, 7, 9), 1)},
}
LEGS = {}
for side in ("L", "R"):
    JOINTS[f"ear_{side}"] = f"ear_01.{side}"
    for prefix, names, source in (
        ("fore", ("shoulder", "upper", "lower"), ("scapula", "upperarm", "forearm", "hand")),
        ("hind", ("hip", "upper", "lower"), ("thigh", "shin", "foot", "h_digit3_01")),
    ):
        chain = tuple(f"{prefix}leg_{name}_{side}" for name in names) + (f"{prefix}paw_{side}",)
        JOINTS.update({bone: f"{joint}.{side}" for bone, joint in zip(chain, source)})
        LEGS[chain] = f"{prefix[0]}_digit3_02.{side}"

HIND_CHAINS = [chain for chain in LEGS if chain[0].startswith("hind")]
FORE_ROOTS = [chain[0] for chain in LEGS if chain[0].startswith("fore")]
TAIL = tuple(f"tail_{i:02}" for i in range(1, 7))


def region(mesh, names):
    groups = {mesh.vertex_groups[name].index for name in names if name in mesh.vertex_groups}
    return [vertex.index for vertex in mesh.data.vertices
            if sum(weight.weight for weight in vertex.groups if weight.group in groups) > .5]


def rear_frame(hips, shoulders):
    from mathutils import Vector

    centre = (hips[0] + hips[1]) / 2
    forward = (shoulders[0] + shoulders[1]) / 2 - centre
    lateral = Vector((-forward.y, forward.x, 0)).normalized()
    width = (hips[0] - hips[1]).dot(lateral)
    return centre, lateral if width > 0 else -lateral, abs(width)


def source_samples(path, arm):
    """Read the action curves in Blender at the scene's 30 fps bake rate."""
    import bpy
    from mathutils import Quaternion

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported = set(bpy.data.objects) - before
    source = next(obj for obj in imported if obj.type == "ARMATURE")
    skin = [obj for obj in imported if obj.type == "MESH" and obj.find_armature() == source]
    toe_regions = {chain: [(obj, region(obj, (LEGS[chain],))) for obj in skin] for chain in HIND_CHAINS}
    animation = source.animation_data
    actions = {track.name: track.strips[0].action for track in animation.nla_tracks}
    for track in animation.nla_tracks:
        track.mute = True

    turn = Quaternion((0, 0, 1), math.pi)
    source_rest = {bone.name: bone.matrix_local.to_quaternion() for bone in source.data.bones}
    target_rest = {bone.name: bone.matrix_local.to_quaternion() for bone in arm.data.bones}
    pelvis = source.pose.bones["hips"]
    scale = arm.data.bones["spine_01"].head_local.z / pelvis.bone.head_local.z
    offsets = {
        chain: arm.data.bones[chain[-1]].head_local - scale * (turn @ source.data.bones[toe].head_local)
        for chain, toe in LEGS.items()
    }
    bases = {}
    for bone in arm.data.bones:
        if bone.name == "root":
            continue
        joint = JOINTS[bone.name]
        parent = JOINTS.get(bone.parent.name)
        parent_rest = source_rest[parent] if parent else Quaternion()
        rest = parent_rest.inverted() @ source_rest[joint]
        alignment = (turn @ source_rest[joint]).inverted() @ target_rest[bone.name]
        bases[bone.name] = joint, parent, rest.inverted(), alignment, alignment.inverted()

    scene = bpy.context.scene
    samples = {}
    for clip, name in CLIPS.items():
        action = actions[name]
        animation.action = action
        animation.action_slot = action.slots[0]
        first, last = map(round, action.frame_range)
        frames = []
        for frame in range(first, last + 1):
            scene.frame_set(frame)
            posed = {bone.name: bone.matrix.to_quaternion() for bone in source.pose.bones}
            rotations = {"root": Quaternion()}
            for bone, (joint, parent, undo_rest, align, undo_align) in bases.items():
                pose = posed[parent].inverted() @ posed[joint] if parent else posed[joint]
                rotations[bone] = undo_align @ undo_rest @ pose @ align
            feet = {chain: offsets[chain] + scale * (turn @ source.pose.bones[toe].head)
                    for chain, toe in LEGS.items()}
            directions, stance_widths, toe_heights, fore_reaches = {}, {}, {}, {}
            if clip != "idle":
                def point(name):
                    return turn @ source.pose.bones[JOINTS[name]].head

                # Bind-space deltas alone preserve Fripouille's inward hind chain and drooping tail.
                # Transfer the posed segment directions while keeping the target's lengths and twist.
                for chain in (*HIND_CHAINS, TAIL):
                    for joint, child in zip(chain, chain[1:]):
                        directions[joint] = child, point(child) - point(joint)
                directions[TAIL[-1]] = None, point(TAIL[-1]) - (turn @ source.pose.bones["tail_08"].head)
                centre, lateral, width = rear_frame([point(chain[0]) for chain in HIND_CHAINS],
                                                    [point(name) for name in FORE_ROOTS])
                stance_widths = {chain: (point(chain[-1]) - centre).dot(lateral) / width for chain in HIND_CHAINS}
                depsgraph = bpy.context.evaluated_depsgraph_get()
                to_armature = source.matrix_world.inverted()
                for chain, regions in toe_regions.items():
                    toe_heights[chain] = min((to_armature @ mesh.matrix_world @ mesh.data.vertices[i].co).z
                                             for obj, indices in regions
                                             for mesh in [obj.evaluated_get(depsgraph)] for i in indices)
                forward = sum((point(name) for name in FORE_ROOTS), centre * -2)
                forward.z = 0
                forward.normalize()
                for chain in (chain for chain in LEGS if chain[0] in FORE_ROOTS):
                    length = sum((point(a) - point(b)).length for a, b in zip(chain, chain[1:]))
                    fore_reaches[chain] = (point(chain[-1]) - point(chain[0])).dot(forward) / length
            travel = scale * (turn @ (pelvis.head - pelvis.bone.head_local))
            frames.append((rotations, travel, feet, directions, stance_widths, toe_heights, fore_reaches,
                           centre.z if clip != "idle" else 0))
        if clip != "idle":
            floor = min(z for *_, heights, reaches, hip in frames for z in heights.values())
            for *_, heights, reaches, hip in frames:
                for chain, z in heights.items():
                    heights[chain] = (z - floor) / (hip - floor)
        samples[clip] = frames

    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    for action in actions.values():
        bpy.data.actions.remove(action)
    return samples


def fit_contacts(arm, frames, raw, idle):
    """Keep the FK swing and fit the artist's low, backwards toe strokes to the floor."""
    goals = [{chain: pose[chain[-1]].copy() for chain in LEGS} for pose in raw]
    strokes = []
    for chain in LEGS:
        points = [feet[chain] for _, _, feet, *_ in frames[:-1]]
        floor = min(point.z for point in points)
        rest_z = arm.data.bones[chain[-1]].head_local.z
        n = len(points)
        grounded = [point.z - floor < 0.005 and points[(i - 1) % n].y > points[(i + 1) % n].y
                    for i, point in enumerate(points)]
        for i, point in enumerate(points):
            goal = goals[i][chain]
            if idle:
                goal.z = rest_z + point.z - floor
            else:
                goal.z = max(goal.z, rest_z + max(0.020, point.z - floor))
        if not idle:
            for start in [i for i, low in enumerate(grounded) if low and not grounded[i - 1]]:
                length = 1
                while grounded[(start + length) % n]:
                    length += 1
                if length >= 3:
                    strokes.append((chain, start, length))

    if not idle:
        n = len(frames) - 1
        # A single speed fits the mapped paw positions over the contact windows.
        windows = [([goals[(start + i) % n][chain] for i in range(length)],
                    arm.data.bones[chain[-1]].head_local.z)
                   for chain, start, length in strokes]
        step = sum((point.y * ((len(points) - 1) / 2 - i))
                   for points, _ in windows for i, point in enumerate(points))
        step /= sum(((len(points) - 1) / 2 - i)**2
                    for points, _ in windows for i in range(len(points)))
        for points, rest_z in windows:
            length = len(points)
            centre_x = sum(point.x for point in points) / length
            centre_y = sum(point.y for point in points) / length
            for i, point in enumerate(points):
                point.x = centre_x
                point.y = centre_y - step * (i - (length - 1) / 2)
                point.z = rest_z + 0.0005
    for chain in LEGS:
        goals[-1][chain] = goals[0][chain].copy()
    return goals


def skeleton_pose(bones, relative, rotations, travel, directions):
    """Evaluate the target FK in armature coordinates, retaining its bind lengths."""
    positions, oriented = {}, {}
    for bone in bones:
        name = bone.name
        offset, rest = relative[name]
        if bone.parent:
            parent = bone.parent.name
            positions[name] = positions[parent] + oriented[parent] @ offset
            basis = oriented[parent] @ rest
        else:
            positions[name], basis = offset.copy(), rest
        oriented[name] = basis @ rotations[name]
        if name in directions:
            child, direction = directions[name]
            offset = relative[child][0] if child else bone.matrix_local.inverted() @ bone.tail_local
            swing = (oriented[name] @ offset).rotation_difference(direction)
            oriented[name] = swing @ oriented[name]
            rotations[name] = basis.inverted() @ oriented[name]
        if name == "spine_01":
            positions[name] += travel
    return positions, oriented


def fit_leg(relative, chain, positions, oriented, rotations, goal, sole, reach_ratio, fore_reach=None):
    """Fit contact with small rotation offsets and a shoulder or hip translation."""
    import numpy as np
    from mathutils import Quaternion, Vector

    root, *segments, _paw = chain
    start = positions[root]
    space = oriented[root] @ rotations[root].inverted()
    offsets = [relative[name][0] for name in chain[1:]]
    rests = [relative[name][1] for name in chain]
    span = goal - start
    limit = reach_ratio * sum(offset.length for offset in offsets)
    solve_goal = start + span * min(1.0, limit / span.length)
    joints = [root, *segments]
    initial = [rotations[name].copy() for name in joints]
    angle_limit = math.radians(9.75)
    axes = np.eye(3)
    for iteration in range(9):
        centres, bases = [start], [space]
        for name, offset, rest in zip(joints, offsets, rests[1:]):
            orientation = bases[-1] @ rotations[name]
            centres.append(centres[-1] + orientation @ offset)
            bases.append(orientation @ rest)
        error = solve_goal - centres[-1]
        if error.length < 0.00015 or iteration == 8:
            break
        jacobian = np.concatenate([np.cross(axes, np.array(centres[-1] - centre)).T
                                   for centre in centres[:-1]], axis=1)
        changes = jacobian.T @ np.linalg.solve(jacobian @ jacobian.T + 0.00004 * axes, np.array(error))
        for name, base, change, original in zip(joints, bases, changes.reshape(3, 3), initial):
            angle = float(np.linalg.norm(change))
            if angle > 1e-7:
                candidate = Quaternion(base.inverted() @ Vector(change), min(angle, angle_limit)) @ rotations[name]
                deviation = 2 * math.acos(min(1.0, abs(original.dot(candidate))))
                rotations[name] = original.slerp(candidate, angle_limit / deviation) if deviation > angle_limit else candidate
    end = centres[-1]
    paw_orientation = bases[-1] @ rotations[chain[-1]]
    if fore_reach:
        forward, minimum, maximum, swing_floor = fore_reach
    if fore_reach and goal.z > swing_floor:
        span = end - start
        reach = span.dot(forward)
        radius = math.hypot(reach, span.z)
        desired = min(radius, max(minimum, min(maximum, reach)))
        # Extend the airborne stroke about the fitted shoulder, leaving stance untouched.
        pitch = math.asin(desired / radius) - math.atan2(reach, -span.z)
        swing = Quaternion(forward.cross(Vector((0, 0, 1))), pitch)
        rotations[root] = space.inverted() @ swing @ space @ rotations[root]
        rotations[chain[-1]] = (swing @ bases[-1]).inverted() @ paw_orientation
        correction = swing @ span - span
        goal = goal + correction
        end += correction
    sole_height = -min((paw_orientation @ point).z for point in sole)
    grounded = goal.copy()
    grounded.z = max(goal.z, sole_height)
    return space.inverted() @ (grounded - end)


def toe_off_orientation(orientation, sole, hip_axis, depth):
    """Roll onto the toes when the paw is traveling forward just above the floor."""
    from mathutils import Quaternion

    def sole_depth(pose):
        return -min((pose @ vertex).z for vertex in sole)

    if sole_depth(orientation) >= depth:
        return orientation
    # Use the smaller of the two rotations that give the joint clearance.
    deepest = orientation
    for degrees in range(5, 66, 5):
        for sign in (1, -1):
            trial = Quaternion(hip_axis, sign * math.radians(degrees)) @ orientation
            if sole_depth(trial) >= depth:
                return trial
            if sole_depth(trial) > sole_depth(deepest):
                deepest = trial
    return deepest


def fit_hind_leg(relative, chain, positions, oriented, rotations, goal, sole, reach_ratio, hip_axis, swing_lift):
    """Fit toe height and width with rotations around a fixed hip socket."""
    from mathutils import Quaternion

    hip, knee, hock, paw = chain
    joints = (hip, knee, hock)
    points = [positions[name].copy() for name in chain]
    lengths = [(b - a).length for a, b in zip(points, points[1:])]
    paw_orientation = oriented[paw]
    if swing_lift:
        paw_orientation = toe_off_orientation(paw_orientation, sole, hip_axis, swing_lift - goal.z)
    goal.z -= min((paw_orientation @ vertex).z for vertex in sole)

    # When the target segment lengths limit reach, preserve width and height first.
    # Keep the solve just inside full extension so the leg retains a bend.
    limit = reach_ratio * sum(lengths)
    delta = goal - points[0]
    reach = math.sqrt(max(0, limit**2 - delta.x**2 - delta.z**2))
    goal.y = points[0].y + max(-reach, min(reach, delta.y))

    hip_basis = oriented[hip] @ rotations[hip].inverted()
    bind_axis = hip_basis @ relative[knee][0]
    bind_pitch = bind_axis - hip_axis * bind_axis.dot(hip_axis)

    for _ in range(35):
        points[-1] = goal.copy()
        for i in (2, 1, 0):
            points[i] = points[i + 1] + lengths[i] * (points[i] - points[i + 1]).normalized()
        points[0] = positions[hip]
        # Bend the thigh in the pelvis plane. Leave abduction and roll at bind,
        # and let the distal joints take the lateral correction.
        knee_direction = points[1] - points[0]
        knee_pitch = knee_direction - hip_axis * knee_direction.dot(hip_axis)
        angle = math.atan2(hip_axis.dot(bind_pitch.cross(knee_pitch)), bind_pitch.dot(knee_pitch))
        hip_rotation = Quaternion(hip_axis, angle)
        points[1] = points[0] + hip_rotation @ bind_axis
        for i in (1, 2):
            points[i + 1] = points[i] + lengths[i] * (points[i + 1] - points[i]).normalized()
        if (points[-1] - goal).length < .0001:
            break

    basis = hip_basis
    for i, name in enumerate(joints):
        child = chain[i + 1]
        old_axis = oriented[name] @ relative[child][0]
        new_axis = points[i + 1] - points[i]
        rotation = hip_rotation @ hip_basis if i == 0 else old_axis.rotation_difference(new_axis) @ oriented[name]
        rotations[name] = basis.inverted() @ rotation
        basis = rotation @ relative[child][1]
    rotations[paw] = basis.inverted() @ paw_orientation


def balance_hip_skin(arm, baseline, baked, relative):
    """Hold the bind haunch volume with a thigh roll that leaves the knee and paw in place."""
    import bpy
    from mathutils import Quaternion

    objects, actions = set(bpy.data.objects), set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=str(baseline))
    imported = set(bpy.data.objects) - objects
    body = next(obj for obj in imported if obj.type == "MESH" and obj.find_armature())
    matrix_world = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = matrix_world
    next(modifier for modifier in body.modifiers if modifier.type == "ARMATURE").object = arm
    indices = [region(body, (chain[0],)) for chain in HIND_CHAINS]
    bind_hips = [arm.data.bones[chain[0]].head_local for chain in HIND_CHAINS]
    bind_shoulders = [arm.data.bones[name].head_local for name in FORE_ROOTS]
    centre, lateral, _ = rear_frame(bind_hips, bind_shoulders)
    to_armature = arm.matrix_world.inverted() @ body.matrix_world
    bind_outline = [max((to_armature @ body.data.vertices[i].co - centre).dot(lateral) * sign for i in group)
                    for group, sign in zip(indices, (1, -1))]
    depsgraph = bpy.context.evaluated_depsgraph_get()

    for clip in ("walk", "trot", "run"):
        for frame in baked[clip]:
            for name, (position, rotation) in frame.items():
                bone = arm.pose.bones[name]
                bone.location, bone.rotation_quaternion = position, rotation
            bpy.context.view_layer.update()
            centre, lateral, _ = rear_frame([arm.pose.bones[chain[0]].head for chain in HIND_CHAINS],
                                            [arm.pose.bones[name].head for name in FORE_ROOTS])
            for chain, sign, group, neutral in zip(HIND_CHAINS, (1, -1), indices, bind_outline):
                hip, knee = chain[:2]
                origin_hip, origin_knee = frame[hip][1], frame[knee][1]
                axis, knee_rest = relative[knee]

                def width_at(angle):
                    twist = Quaternion(axis, angle)
                    arm.pose.bones[hip].rotation_quaternion = origin_hip @ twist
                    arm.pose.bones[knee].rotation_quaternion = knee_rest.inverted() @ twist.inverted() @ knee_rest @ origin_knee
                    bpy.context.view_layer.update()
                    vertices = body.evaluated_get(depsgraph).data.vertices
                    return max((to_armature @ vertices[i].co - centre).dot(lateral) * sign for i in group)

                radius = width_at(0)
                goal = max(neutral - .0011, min(neutral + .0011, radius))
                if goal == radius:
                    continue
                angle = min((step * .03 for step in range(-15, 16)),
                            key=lambda trial: abs(width_at(trial) - goal) + .0002 * abs(trial))
                width_at(angle)
                for name in (hip, knee):
                    frame[name] = frame[name][0], arm.pose.bones[name].rotation_quaternion.copy()

    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    for action in set(bpy.data.actions) - actions:
        bpy.data.actions.remove(action)


def retarget(path, arm, baseline, contact_vertices, reach_ratio):
    from mathutils import Vector

    bones = list(arm.data.bones)
    relative = {}
    for bone in bones:
        matrix = bone.matrix_local
        if bone.parent:
            matrix = bone.parent.matrix_local.inverted() @ matrix
        relative[bone.name] = matrix.to_translation(), matrix.to_quaternion()
    soles = {
        chain: [arm.data.bones[chain[-1]].matrix_local.to_quaternion().inverted() @ point
                for point in contact_vertices[chain[-1]]]
        for chain in LEGS
    }
    samples = source_samples(path, arm)
    baked, references = {}, {}
    for clip, frames in samples.items():
        raw = [skeleton_pose(bones, relative, rotations, travel, directions)
               for rotations, travel, _, directions, *_ in frames]
        goals = fit_contacts(arm, frames, [positions for positions, _ in raw], clip == "idle")
        peak_fore_reach = max((share for frame in frames for share in frame[6].values()), default=0)
        pelvis_space = relative["root"][1] @ relative["spine_01"][1]
        max_slide = 0.0
        baked[clip], references[clip] = [], []
        for i, ((rotations, travel, _, _, stance_widths, toe_heights, fore_reaches, _),
                (positions, oriented), feet) in enumerate(zip(frames, raw, goals)):
            references[clip].append(rotations.copy())
            locations = {"spine_01": pelvis_space.inverted() @ travel}
            reach_goals = {}
            if stance_widths:
                centre, lateral, width = rear_frame([positions[chain[0]] for chain in HIND_CHAINS],
                                                    [positions[name] for name in FORE_ROOTS])
                forward = sum((positions[name] for name in FORE_ROOTS), centre * -2)
                forward.z = 0
                forward.normalize()
                hip_axis = (positions[HIND_CHAINS[0][0]] - positions[HIND_CHAINS[1][0]]).normalized()
                for chain, share in stance_widths.items():
                    foot = feet[chain].copy()
                    foot += (share * width - (foot - centre).dot(lateral)) * lateral
                    foot.z = toe_heights[chain] * centre.z
                    cycle = len(frames) - 1
                    stride = goals[(i + 1) % cycle][chain].y - goals[(i - 1) % cycle][chain].y
                    rest_z = arm.data.bones[chain[-1]].head_local.z
                    lift = rest_z + .015 if stride > 0 else 0
                    if lift:
                        foot.z = max(foot.z, min(.022 * centre.z, stride * .15))
                    fit_hind_leg(relative, chain, positions, oriented, rotations, foot, soles[chain], reach_ratio,
                                 hip_axis, lift)
                for chain, share in fore_reaches.items():
                    length = sum(relative[name][0].length for name in chain[1:])
                    rest_z = arm.data.bones[chain[-1]].head_local.z
                    reach_goals[chain] = (forward, .90 * share * length, .91 * peak_fore_reach * length, rest_z + .014)
            for chain, foot in feet.items():
                if chain in stance_widths:
                    continue
                shift = fit_leg(relative, chain, positions, oriented, rotations, foot, soles[chain], reach_ratio,
                                reach_goals.get(chain))
                locations[chain[0]] = shift
                max_slide = max(max_slide, shift.length)
            baked[clip].append({name: (locations.get(name, Vector()), rotation)
                                for name, rotation in rotations.items()})
        print(f"INFO Sphynx {clip}: {len(frames) - 1} frames, max proximal fit {max_slide * 1000:.1f} mm")
    balance_hip_skin(arm, baseline, baked, relative)
    return baked, references


def print_angles(arm, actions, references):
    """Compare the baked angular excursions to the mapped source, in target bind bases."""
    import bpy

    scene = bpy.context.scene
    print("| Clip | ARM_cat joint | Sphynx joint | Max ° | RMS ° |")
    print("| --- | --- | --- | ---: | ---: |")
    for clip, frames in references.items():
        arm.animation_data.action = actions[clip]
        errors = {name: [] for name in JOINTS}
        for frame, expected in enumerate(frames):
            scene.frame_set(frame)
            for name in errors:
                q = arm.pose.bones[name].rotation_quaternion
                dot = min(1.0, abs(q.normalized().dot(expected[name].normalized())))
                errors[name].append(math.degrees(2 * math.acos(dot)))
        for name, values in errors.items():
            rms = math.sqrt(sum(value**2 for value in values) / len(values))
            print(f"| {clip} | {name} | {JOINTS[name]} | {max(values):.2f} | {rms:.2f} |")
