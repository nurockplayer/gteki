"""A blocked 0.45 m search band must not quietly use the next aisle."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gridnav import Grid
from build_station import floor_profile


class FlatFloor:
    def heights(self, x, y):
        return [(27.58, "floor")]


class OrangeLaneTest(unittest.TestCase):
    def test_profile_preserves_alignment_and_catches_short_ramp(self):
        class Ramp:
            def height_near(self, x, y, z, tol):
                return (round(27.58 + 0.33 * min(1, max(0, (y - 84.4) / 4.6)), 3), "floor")
        points = [[-32, 0, 27.58], [-32, 85.33, 27.647], [-32, 90, 27.91], [-32, 126, 27.91]]
        for order in (points, points[::-1]):
            got = floor_profile(order, Ramp())
            self.assertEqual((got[0], got[-1]), (order[0], order[-1]))
            self.assertLess(len(got), 12)
            for a, b in zip(got, got[1:]):
                self.assertEqual(a[0], -32)
                for k in range(1001):
                    y, z = (p + (q - p) * k / 1000 for p, q in zip(a[1:], b[1:]))
                    self.assertAlmostEqual(z, Ramp().height_near(-32, y, z, 0.1)[0], delta=0.003)

    def test_blocked_lane_has_no_off_axis_fallback(self):
        # On the 0.5 m grid the unrestricted walk can skirt this short wall.
        # The adjacent rows are outside the selected band on either side.
        wall = (2, -0.1, 2, 0.1, 27.58, 30)
        grid = Grid(FlatFloor(), [wall], {(0, 0): [0]}, (0, 4, -1, 1))
        a, b = grid.nearest(0, 0, 27.58), grid.nearest(4, 0, 27.58)
        for start, end in [(a, b), (b, a)]:
            with self.subTest(start=start):
                free = grid.astar(start, end, allow_stairs=False)
                self.assertIsNotNone(free)
                self.assertGreater(max(abs(y) for _, y, _ in free["points"]), 0.45)
                self.assertIsNone(grid.astar(start, end, allow_stairs=False, max_offset=0.45))
                self.assertIsNotNone(grid.astar(start, end, allow_stairs=False, max_offset=0.5))


if __name__ == "__main__":
    unittest.main()
