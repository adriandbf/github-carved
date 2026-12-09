"""Field tests. They need Blender's bundled openvdb: run them with tools/sculpt/run_tests.py."""

import unittest

import numpy as np

from carving import fields

CUBE_POINTS = np.array(
    [
        [-0.5, -0.5, 0],
        [0.5, -0.5, 0],
        [0.5, 0.5, 0],
        [-0.5, 0.5, 0],
        [-0.5, -0.5, 1],
        [0.5, -0.5, 1],
        [0.5, 0.5, 1],
        [-0.5, 0.5, 1],
    ],
    dtype=np.float32,
)
CUBE_TRIANGLES = np.array(
    [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [1, 2, 6],
        [1, 6, 5],
        [2, 3, 7],
        [2, 7, 6],
        [3, 0, 4],
        [3, 4, 7],
    ],
    dtype=np.uint32,
)
VOXEL = 0.05


def setup_scene():
    low, high = np.array([-0.8, -0.8, 0.0]), np.array([0.8, 0.8, 1.3])
    grid = fields.VoxelGrid.around(low, high, VOXEL)
    block = fields.box_sdf(grid, low, high)
    envelope = fields.mesh_sdf(grid, CUBE_POINTS, CUBE_TRIANGLES, 2.0) - 0.1
    statue = fields.mesh_sdf(grid, CUBE_POINTS * [0.6, 0.6, 1.0], CUBE_TRIANGLES, 2.0)
    noise = fields.carve_noise(grid, 7)
    return grid, block, envelope, statue, noise


class FieldsTest(unittest.TestCase):
    def test_grid_shape_and_origin(self) -> None:
        grid = fields.VoxelGrid.around(np.array([0, 0, 0.0]), np.array([1, 1, 1.0]), 0.1, pad=2)
        self.assertEqual(grid.shape, (15, 15, 15))
        self.assertTrue(all(isinstance(n, int) for n in grid.shape))
        np.testing.assert_allclose(grid.origin, [-0.2, -0.2, -0.2])

    def test_mesh_sdf_is_negative_inside(self) -> None:
        grid, _, _, _, _ = setup_scene()
        sdf = fields.mesh_sdf(grid, CUBE_POINTS, CUBE_TRIANGLES, 2.0)
        centre = tuple(int(round((c - o) / VOXEL)) for c, o in zip((0, 0, 0.5), grid.origin))
        self.assertAlmostEqual(float(sdf[centre]), -0.5, delta=VOXEL)
        self.assertGreater(float(sdf[0, 0, 0]), 0)

    def test_noise_is_seeded_and_bounded(self) -> None:
        grid, _, _, _, _ = setup_scene()
        first, second = fields.carve_noise(grid, 3), fields.carve_noise(grid, 3)
        np.testing.assert_array_equal(first, second)
        self.assertFalse(np.array_equal(first, fields.carve_noise(grid, 4)))
        self.assertLessEqual(float(np.abs(first).max()), 1.0)

    def test_removal_times_cut_far_stone_first_at_an_even_pace(self) -> None:
        distance = np.linspace(0, 1, 1000, dtype=np.float32).reshape(10, 10, 10)
        region = distance > 0.1
        times = fields.removal_times(distance, region, np.zeros_like(distance), 0.2, 0.6, 0.97)
        self.assertTrue(np.isinf(times[~region]).all())
        inside = times[region]
        self.assertGreaterEqual(float(inside.min()), 0.2)
        self.assertLessEqual(float(inside.max()), 0.2 + 0.4 * 0.97 + 1e-6)
        self.assertLess(float(times.flat[-1]), float(times.flat[200]))
        halfway = np.count_nonzero(inside < 0.4) / inside.size
        self.assertAlmostEqual(halfway, 0.5, delta=0.05)

    def test_noise_does_not_hold_back_the_stone_nearest_the_surface(self) -> None:
        distance = np.linspace(0, 1, 1000, dtype=np.float32).reshape(10, 10, 10)
        region = np.ones_like(distance, dtype=bool)
        noise = np.where(np.arange(1000).reshape(10, 10, 10) % 2 == 0, 0.9, -0.9)
        times = fields.removal_times(distance, region, noise.astype(np.float32), 0.0, 1.0, 0.97)
        # Only the very nearest stone is left for the last cut, not a noisy shell...
        self.assertLess(np.count_nonzero(times >= 0.97 - 1e-6) / times.size, 0.01)
        # ...and the closest twentieth comes off in the last tenth of the phase.
        self.assertGreater(float(times.flat[:50].min()), 0.87)

    def test_noise_is_smooth_across_lattice_cells(self) -> None:
        grid = fields.VoxelGrid.around(np.zeros(3), np.ones(3) * 0.2, 0.005, pad=0)
        noise = fields.value_noise(grid, 0.05, np.random.default_rng(1))[:, 0, 0]
        slope = np.diff(noise)
        # Without creases along the lattice the slope never jumps between neighbouring voxels.
        self.assertLess(float(np.abs(np.diff(slope)).max()), 0.05)

    def test_shared_phase_starts_with_the_block_and_ends_at_the_envelope(self) -> None:
        grid, block, envelope, _, noise = setup_scene()
        carving = fields.shared_fields(grid, block, envelope, noise, 0.3)
        start = fields.shared_stage_field(carving, 0.0)
        np.testing.assert_array_equal(start < 0, block < 0)
        end = fields.shared_stage_field(carving, 0.3)
        self.assertFalse(((end < 0) & (envelope > VOXEL)).any())

    def test_statue_phase_keeps_shared_cuts_and_finishes_empty(self) -> None:
        grid, block, envelope, statue, noise = setup_scene()
        carving = fields.shared_fields(grid, block, envelope, noise, 0.3)
        times, scale = fields.statue_times(carving, statue, noise, 0.3)
        at_branch = fields.excess_stage_field(carving, statue, times, scale, 0.3)
        self.assertFalse(((at_branch < 0) & (envelope > VOXEL)).any())
        self.assertTrue((at_branch < 0).any())
        final = fields.excess_stage_field(carving, statue, times, scale, 1.0)
        vertices, triangles = fields.polygonize(grid, final)
        self.assertEqual(len(triangles), 0)

    def test_statue_phase_finishes_the_top_before_the_base(self) -> None:
        grid, block, envelope, statue, noise = setup_scene()
        carving = fields.shared_fields(grid, block, envelope, noise, 0.3)
        times, _ = fields.statue_times(carving, statue, np.zeros_like(noise), 0.3)
        skin = (statue > 0) & (statue < 2 * VOXEL) & (envelope <= 0) & (block < 0)
        heights = np.broadcast_to(grid.centres(2).reshape(1, 1, -1), grid.shape)
        top = times[skin & (heights > 0.9)]
        bottom = times[skin & (heights < 0.3)]
        self.assertLess(float(np.median(top)), float(np.median(bottom)))

    def test_polygonize_returns_a_closed_surface(self) -> None:
        grid, block, _, _, _ = setup_scene()
        vertices, triangles = fields.polygonize(grid, block)
        self.assertGreater(len(triangles), 0)
        self.assertLessEqual(float(np.abs(vertices[:, 0]).max()), 0.8 + VOXEL)


if __name__ == "__main__":
    unittest.main()
