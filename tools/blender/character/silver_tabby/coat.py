"""Silver classic tabby. Coordinates in mm on the fitted Astra IV surface.
Paint guides are specified in half-girth and length, so the same stripe
can cross three viewpoints without a projection seam.
"""

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree


def S(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-7)


def lerp(a, b, t):
    return a + (b - a) * t[..., None]


def curve(knots):
    q = np.array(knots, float)
    u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q[:, :2], axis=0), axis=1))]
    return CubicSpline(u, q, bc_type="natural")(np.linspace(0, u[-1], int(u[-1] * 1.7) + 1))


def stroke(field, strength, knots):
    # Compact nib with a broken, smoky edge. Each guide has its own taper.
    for u, v, r in curve(knots):
        r = max(0.1, r)
        i, j = max(0, int(u - r - 6)), max(0, int(v - r - 6))
        a, b = int(u + r + 7), int(v + r + 7)
        block = field[i:a, j:b]
        if not block.size:
            continue
        q = np.hypot(np.arange(i, i + len(block))[:, None] - u, np.arange(j, j + block.shape[1]) - v)
        fog = min(4.2, r * 0.34 + 1.3)
        np.maximum(block, strength * S(r + fog, r - fog, q) * min(1, r * 0.45 + 0.12), out=block)


def paint(field, u, v):
    return map_coordinates(field, [u, v], order=1, mode="nearest")


def noise(p, scale, seed=419):
    grid = np.random.default_rng(seed).standard_normal((41, 47, 43), dtype="f")
    return map_coordinates(grid, p.T / scale, mode="grid-wrap", order=1)


# Markings on the back and flank. u goes along the spine. v starts on
# the spine and rolls down to the belly, passing the widest point near 94.
flank = np.zeros((420, 211), "f")


def ink(knots, k=1):
    stroke(flank, k, knots)


ink(
    [
        (140, 0, 6),
        (173, 15, 9),
        (204, 18, 8),
        (247, 17, 10),
        (289, 18, 9),
        (320, 17, 8),
        (345, 15, 5),
        (370, 0, 10),
    ],
    0.97,
)
ink([(172, 0, 1.1), (217, 0, 1.6), (286, 0, 2.2), (315, 0, 1), (330, 0, 0.5)], 0.57)
# The two edges of the oyster curl are separate brush strokes.
ink(
    [
        (332, 108, 0.5),
        (321, 89, 6.2),
        (301, 65, 9.6),
        (272, 48, 11.2),
        (244, 45, 11),
        (217, 58, 10),
        (202, 79, 8.8),
        (205, 100, 9.1),
        (218, 113, 8.8),
        (231, 112, 8.5),
        (238, 101, 8),
        (236, 93, 3.5),
        (233, 91, 0.5),
    ]
)
ink(
    [
        (221, 109, 0.5),
        (221, 91, 6.3),
        (234, 78, 7.3),
        (250, 77, 9.5),
        (268, 87, 10.2),
        (275, 102, 10.3),
        (269, 117, 9.4),
        (256, 131, 5),
        (251, 139, 0.5),
    ],
    0.985,
)
ink(
    [
        (207, 5, 0.5),
        (202, 21, 8),
        (186, 47, 8.5),
        (176, 78, 7.9),
        (177, 105, 7.3),
        (187, 126, 6),
        (196, 136, 0.6),
    ],
    0.98,
)
ink(
    [(175, 14, 0.5), (157, 46, 5.5), (151, 76, 5.1), (152, 106, 4.6), (157, 126, 3), (163, 137, 0.6)],
    0.83,
)
ink([(297, 28, 1), (321, 38, 6), (339, 61, 8), (346, 86, 6), (352, 102, 1)], 0.88)
# Scapular butterfly and the broken points running down either side of the bib.
mantle = np.zeros((210, 315), "f")


def necklace(knots, k=1):
    stroke(mantle, k, knots)


necklace(
    [
        (11, 207, 0.6),
        (21, 208, 3.8),
        (45, 220, 5.1),
        (68, 231, 6.4),
        (85, 246, 7.6),
        (101, 247, 7),
        (122, 229, 7),
        (126, 211, 2),
    ],
    0.86,
)
necklace(
    [(8, 183, 0.5), (24, 189, 3.4), (44, 194, 3.9), (65, 207, 5.3), (76, 217, 4), (78, 226, 0.8)], 0.77
)
necklace(
    [
        (17, 161, 0.3),
        (24, 169, 3),
        (44, 176, 6),
        (62, 177, 7.8),
        (76, 189, 5),
        (83, 207, 3.6),
        (82, 218, 0.7),
    ],
    0.89,
)
necklace([(56, 176, 4), (72, 166, 8), (83, 152, 8), (94, 142, 4), (98, 136, 0.4)])
necklace([(19, 222, 0.5), (41, 235, 4), (71, 249, 5.6), (91, 258, 7), (120, 262, 7)], 0.82)
# Tail sections are concentric about the curved centre line, including the hook.
path = np.array(
    [
        (1, 327, 213),
        (3, 354, 199),
        (9, 375, 162),
        (20, 395, 121),
        (37, 415, 96),
        (59, 438, 85),
        (80, 460, 84),
        (98, 477, 94),
        (109, 487, 114),
    ]
)
arc = np.r_[0.0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
spine = CubicSpline(arc, path)
ts = np.linspace(0, arc[-1], 430)
tree = cKDTree(spine(ts))


def tail_frame(p):
    t = np.zeros(len(p), "f")
    m = (p[:, 1] > 319) & (p[:, 2] < 243)
    _, ii = tree.query(p[m])
    t[m] = ts[ii]
    axis = unit(spine(t, 1)).astype("f")
    dr = p - spine(t).astype("f")
    t += (dr * axis).sum(1)
    w = S(30, 51, t) * S(344, 367, p[:, 1]) * S(29, 22, np.linalg.norm(dr, axis=1))
    return t, w, axis


def colors(p):
    x, y, z = p.T
    s = np.tanh(x / 13)
    a = abs(x)
    # Small breaks in the borders follow the hair, not screen pixels.
    q = noise(p, 11.7) * 1.48 + noise(p, 4.1, 712) * 0.79 + noise(p, 1.57, 82) * 0.81
    r = noise(p, 10, 94) * 1.24 + noise(p, 2.3, 811) * 0.94
    u = y + q + 1.7 * s * np.sin(z * 0.071 + y * 0.04)
    c = 198 + 4 * S(189, 243, y)
    g = 60 * np.arctan2(a, 0.87 * (z - c)) + r + 1.75 * s * np.sin(0.067 * y + 0.02 * z)
    sw = paint(flank, u, g) * S(155, 133, g)
    sweep = 50 * np.arctan2(abs(x - 0.017 * (z - 142)), 125 - y)
    chest = paint(mantle, sweep + 0.67 * q, z + r)
    # crossover from collar to back
    shoulder = chest * S(161, 137, y) * S(134, 157, z)
    mark = np.maximum(sw * S(128, 158, y), shoulder)
    mark = np.maximum(mark, 0.92 * S(9, 4, abs((y - 163) + 0.53 * a + r)) * S(215, 249, z))
    # Forearm stripes climb behind the elbow. Fade before the cream socks.
    arm = s * 7 - 1
    yy = y - arm * S(183, 33, z)
    forward = 134 - yy
    front = S(202, 165, y)
    outer = S(9, 38, a)
    legs = np.zeros_like(y)
    for h, w, k, tilt in [
        (145, 7.55, 1, 0.23),
        (110, 8.3, 1, -0.08),
        (80, 5, 0.84, -0.17),
        (60, 2.1, 0.57, -0.27),
        (45, 1.4, 0.38, -0.19),
        (35, 0.9, 0.21, -0.19),
    ]:
        line = (
            h
            + tilt * forward
            + (2.5 if h < 95 else -3.8) * np.sin(0.141 * (a - 28) + 0.4 * s)
            + 1.7 * s
            + 0.91 * r
        )
        fall = S(-8, 9, forward) if h < 72 else 0.5 + 0.5 * S(-28, -6, forward)
        w = w * (0.63 + 0.48 * S(11, 34, a)) * (0.93 + 0.09 * np.sin(yy * 0.19 + 0.06 * h))
        band = k * S(w + 3.7, w - 2.7, abs(z - line)) * fall
        legs = np.maximum(legs, band)
    mark = np.maximum(mark, legs * front * S(10, 22, a) * S(96, 108, yy) * S(181, 155, yy))
    # Stifle to hock. Bands climb toward the back of the leg.
    rise = y - (11 * s - 9) * S(183, 33, z)
    thigh = np.zeros_like(y)
    for h, w, k, tilt, anchor in [
        (162, 6.5, 0.92, 0.41, 300),
        (129, 9.2, 1, 0.43, 302),
        (98, 7.3, 0.96, 0.38, 319),
        (81, 3.1, 0.64, 0.35, 333),
    ]:
        level = (
            h
            + tilt * (rise - anchor)
            + 4 * np.sin((rise - 278) / 18 + s * 0.39)
            + 4.5 * (outer - 0.5)
            + 0.85 * q
        )
        w = w * (0.47 + 0.63 * S(18, 52, a)) * (0.97 + 0.09 * np.sin(y * 0.11 + h * 0.09))
        stripe = S(w + 4, w - 2.8, abs(z - level))
        thigh = np.maximum(thigh, k * stripe)
    rear = S(247, 272, y) * S(362, 336, y) * S(10, 33, a)
    mark = np.maximum(mark, thigh * rear)
    # The unpigmented chest, belly, inner legs, and pale feet form a continuous field.
    bib = S(55, 7, a) * S(123, 77, y) * S(256, 208, z)
    belly = S(169, 130, z) * S(119, 187, y) * S(330, 242, y) * S(49, 20, a)
    socks = S(114, 33, z)
    inside = S(32, 12, a) * S(152, 87, z)
    white = np.maximum.reduce([bib, belly, 0.88 * socks, inside])
    mark *= 1 - 0.22 * inside
    t, wt, _axis = tail_frame(p)
    ring = np.zeros_like(t)
    for m, w in [(45, 14), (101, 14.3), (155, 14.5), (209, 14)]:
        ring = np.maximum(ring, S(w + 3.7, w - 3.2, abs(t - m + 0.83 * r + 0.8 * np.sin(x * 0.2))))
    ring = np.maximum(ring, S(arc[-1] - 26, arc[-1] - 16, t + 0.91 * q))
    mark = mark * (1 - wt) + wt * ring
    white *= 1 - wt
    f = S(157, 250, z) * (1 - wt) + 0.50 * wt
    base = lerp(np.array([210, 201, 195], "f"), np.array([184, 176, 173], "f"), f)
    base = lerp(base, np.array([245, 234, 223], "f"), white)
    dark = lerp(np.array([83, 75, 76], "f"), np.array([63, 57, 59], "f"), f)
    tint = lerp(base, dark, np.clip(mark, 0, 1) ** 0.925)
    # Feather over the wrist and let the bare carpal pad show.
    pad = S(
        4.5, 1.5, np.sqrt(((yy - 150) / 0.92) ** 2 + ((z - 40) * 0.72) ** 2 + ((a - 26) * 0.74) ** 2)
    )
    tint = lerp(tint, np.array([158, 140, 134]), pad * front)
    micro = noise(p, 1.03, 436) * 0.047 + noise(p, 3.72, 212) * 0.029 + noise(p, 15, 44) * 0.022
    return np.clip(tint * (1 + micro[:, None]), 0, 255).astype("f")
