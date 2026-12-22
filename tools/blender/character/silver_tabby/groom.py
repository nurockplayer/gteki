"""Comb tapered, coloured shorthair strips. Retain barycentric attachment
to the unmodified fourth body for subsequent pose transfers."""

import numpy as np
from coat import S, colors, lerp, noise, tail_frame, unit
from scipy.spatial.transform import Rotation


def groom(V, F, N, H):
    rng = np.random.default_rng(6329092)
    tri = V[F]
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) * 0.5
    centers = tri.mean(1)
    del tri
    # Surface density is slightly higher around the lateral outline and brush.
    weights = area * (1 + 0.28 * S(343, 382, centers[:, 1])) * S(1.0, 12.0, centers[:, 2])
    cum = np.cumsum(weights, dtype="d")
    nroots = 201000
    ix = np.searchsorted(cum, cum[-1] * (np.arange(nroots) + rng.random(nroots)) / nroots)
    w = rng.uniform(0, 1, (nroots, 2)).astype("f")
    w[w.sum(1) > 1] = 1 - w[w.sum(1) > 1]
    w = np.c_[w, 1.0 - w.sum(1)]

    def on(v):
        return np.einsum("ijk,ij->ik", v[F[ix]], w)

    roots = on(V)
    normals = unit(on(N))
    neck = (
        (roots - [3, 101, 255])
        @ (H[:3, :3] @ Rotation.from_euler("x", np.radians(7) + np.arctan(0.19)).as_matrix())
        / 0.90
    )
    depth = -neck[:, 2]
    neckmask = (np.hypot(*neck[:, :2].T) < 70) & (roots[:, 1] < 170)
    keep = (~neckmask | (depth > 5.7)) & (roots[:, 2] > 2.4) & (normals[:, 2] > -0.985)
    P = roots[keep]
    n = normals[keep]
    Q = len(P)
    x, y, z = P.T
    s = np.tanh(x / 19)
    _, tail, tan = tail_frame(P)
    spine = S(203, 263, z)
    shoulder = S(197, 127, y)
    chest = S(132, 75, y)
    breast = S(133, 158, z) * S(201, 124, y)
    stifle = S(237, 296, y) * S(192, 113, z)
    leg = S(166, 94, z)
    sock = S(86, 24, z)
    paw = S(37, 12, z)
    # The direction vector bends over each underlying mass before projection
    # onto the surface. Divergence at the sternum and along the spine.
    flow = np.stack(
        [
            s * (0.34 + 0.54 * spine - 0.29 * breast - 0.16 * leg),
            0.73
            + 0.39 * spine
            - 0.49 * shoulder
            - 0.29 * leg
            + 0.62 * stifle
            - 1.09 * sock
            - 1.35 * paw,
            -0.87 + 0.69 * spine - 0.16 * breast - 0.21 * leg + 0.07 * stifle - 0.18 * chest,
        ],
        axis=1,
    )
    flow = lerp(flow, tan, tail)

    def flat(v):
        return v - n * (v * n).sum(1)[:, None]

    tangent = unit(flat(flow))
    axis = unit(np.cross(n, tangent))
    locks = noise(P, 7.2, 917)
    tuft = noise(P, 2.6, 62)
    scatter = rng.normal(0, 1, Q)
    curl = 0.086 * locks + 0.104 * tuft + 0.058 * scatter
    g = unit(tangent + axis * curl[:, None])
    across = unit(np.cross(n, g))
    plume = rng.random(Q) < 0.13
    height = np.clip(
        0.265 + 0.071 * locks + 0.055 * tuft + 0.118 * plume + rng.normal(0, 0.046, Q), 0.134, 0.58
    )
    length = 5.45 + 1.7 * breast + 1.45 * S(72, 123, z) - 2.95 * sock - 1.35 * paw + 1.23 * tail
    length = np.where(tail > 0.8, 7.75, length)
    length *= np.clip(
        1 + 0.082 * tuft + 0.105 * locks + 0.255 * plume + rng.normal(0, 0.118, Q), 0.57, 1.52
    )
    length = np.minimum(length, z * 0.76)
    length = np.where(
        neckmask[keep], np.minimum(length, np.maximum(1.0, depth[keep] - 4.6) * 0.95), length
    )
    width = (0.345 + 0.052 * tail - 0.078 * paw) * np.clip(rng.normal(1, 0.144, Q), 0.59, 1.4)

    # Two root vertices, two midpoints and a fine tip, with an inward return.
    def at(u):
        return P + (
            (length * u)[:, None] * g
            + (length * (height * u + 0.25 * u * (1 - u)) - 0.12)[:, None] * n
            + (length * curl * 0.59 * u * u)[:, None] * across
        )

    roll = rng.uniform(-0.84, 0.84, Q)
    strand = unit(across + roll[:, None] * n) * width[:, None] * 0.5
    r = at(0)
    b = at(0.48)
    v = np.stack([r - strand, r + strand, b - 0.73 * strand, b + 0.73 * strand, at(1)], axis=1).astype(
        "f"
    )
    # Direction cross width points out of the body.
    f = (
        np.arange(Q, dtype="i")[:, None, None] * 5 + np.array([[0, 2, 1], [1, 2, 3], [2, 4, 3]], "i")
    ).reshape(-1, 3)
    f = (
        f[:, [0, 2, 1]]
        if np.median(np.sum(np.cross(v[:, 2] - v[:, 0], v[:, 1] - v[:, 0]) * n, 1)) < 0
        else f
    )
    normal = unit(n + across * (0.064 * scatter[:, None]) + 0.043 * g)
    ntip = unit(normal + 0.085 * g + 0.095 * curl[:, None] * across)
    norms = np.stack([normal, normal, normal, normal, ntip], axis=1).astype("f")
    # Pigment travels from a follicle to the tip, rather than being projected
    # through it. Narrow pale tips soften the borders on the tabby markings.
    col = colors(P + across * (rng.normal(0, 0.47, Q)[:, None]))
    val = np.clip(1 + 0.053 * tuft + 0.032 * locks + rng.normal(0, 0.107, Q), 0.64, 1.42)
    col = col * val[:, None]
    c = np.stack([col * 0.90, col * 0.90, col * 0.995, col * 0.995, col * 1.04 + 4.5], axis=1)
    c = np.clip(c, 0, 255).astype("f")
    assert np.isfinite(v).all() and np.isfinite(norms).all() and v[:, :, 2].min() >= 0
    print(
        "coat",
        Q,
        "length mm",
        np.round(np.quantile(length, [0.05, 0.5, 0.95]), 2),
        "surface mm²",
        int(area.sum()),
        flush=True,
    )
    return {
        "v": v.reshape(-1, 3),
        "n": norms.reshape(-1, 3),
        "f": f,
        "c": c.reshape(-1, 3),
        "triangle": ix[keep],
        "weights": w[keep],
    }
