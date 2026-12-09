"""Signed-distance fields and per-voxel removal times for carving a block into busts.

Conventions: every field is a dense float32 array over the same voxel grid, negative
inside material. A voxel's removal time is the carving progress (0-1) at which it is cut
away; material at progress t is everything whose removal time is still greater than t.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import openvdb as vdb

#: Removal times are kept inside these bounds of their phase, so the first stage is the
#: full block and the last stage of each phase has cut everything it should.
EARLIEST_CUT = 0.02
LATEST_SHARED_CUT = 0.98
LATEST_STATUE_CUT = 0.97
#: How much noise shifts the carve order, as a fraction of a phase.
NOISE_WEIGHT = 0.25
#: Value-noise cell sizes (in model units) and their weights: big chunks plus finer bites.
NOISE_OCTAVES = ((0.08, 0.7), (0.025, 0.3))
#: How far the statue phase works from the top down, as a share of the carve order: the
#: head is finished while the shoulders and base are still rough, as a sculptor would.
WORK_FRONT_WEIGHT = 0.35
#: Keeps the leftover stone a hair outside the statue so the two surfaces never coincide.
STATUE_CLEARANCE_VOXELS = 0.5


@dataclass(frozen=True)
class VoxelGrid:
    """An axis-aligned grid: voxel (i, j, k) has its centre at origin + (i, j, k) * voxel_size."""

    origin: np.ndarray
    voxel_size: float
    shape: tuple[int, int, int]

    @classmethod
    def around(
        cls, low: np.ndarray, high: np.ndarray, voxel_size: float, pad: int = 2
    ) -> "VoxelGrid":
        start = np.floor(low / voxel_size).astype(int) - pad
        stop = np.ceil(high / voxel_size).astype(int) + pad
        shape = tuple(int(n) for n in stop - start + 1)
        return cls(origin=start * voxel_size, voxel_size=voxel_size, shape=shape)

    @property
    def index_origin(self) -> tuple[int, int, int]:
        return tuple(int(round(v)) for v in self.origin / self.voxel_size)

    def centres(self, axis: int) -> np.ndarray:
        return self.origin[axis] + np.arange(self.shape[axis], dtype=np.float32) * self.voxel_size

    def transform(self):
        return vdb.createLinearTransform(voxelSize=self.voxel_size)


def mesh_sdf(
    grid: VoxelGrid, points: np.ndarray, triangles: np.ndarray, max_distance: float
) -> np.ndarray:
    """Signed distance to a closed triangle mesh, exact up to `max_distance`, clamped beyond it."""
    half_width = max(3.0, math.ceil(max_distance / grid.voxel_size) + 2)
    level_set = vdb.FloatGrid.createLevelSetFromPolygons(
        points.astype(np.float32),
        triangles=triangles.astype(np.uint32),
        transform=grid.transform(),
        halfWidth=half_width,
    )
    dense = np.full(grid.shape, level_set.background, dtype=np.float32)
    level_set.copyToArray(dense, ijk=grid.index_origin)
    return dense


def box_sdf(grid: VoxelGrid, low: np.ndarray, high: np.ndarray) -> np.ndarray:
    """Signed distance to an axis-aligned box."""
    centre = (low + high) / 2
    half = (high - low) / 2
    axes = [np.abs(grid.centres(axis) - centre[axis]) - half[axis] for axis in range(3)]
    qx, qy, qz = np.meshgrid(*axes, indexing="ij")
    outside = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
    inside = np.minimum(np.maximum(np.maximum(qx, qy), qz), 0)
    return (outside + inside).astype(np.float32)


def value_noise(grid: VoxelGrid, cell: float, rng: np.random.Generator) -> np.ndarray:
    """Smooth, seeded noise in [-1, 1]: random values on a coarse lattice, trilinearly interpolated."""
    lattice_shape = tuple(int(math.ceil(n * grid.voxel_size / cell)) + 2 for n in grid.shape)
    lattice = rng.uniform(-1.0, 1.0, size=lattice_shape).astype(np.float32)
    result = lattice
    for axis in range(3):
        position = np.arange(grid.shape[axis], dtype=np.float32) * grid.voxel_size / cell
        lower = np.floor(position).astype(int)
        weight = _fade(position - lower).reshape([-1 if a == axis else 1 for a in range(3)])
        result = (
            np.take(result, lower, axis=axis) * (1 - weight)
            + np.take(result, lower + 1, axis=axis) * weight
        )
    return result.astype(np.float32)


def _fade(t: np.ndarray) -> np.ndarray:
    """Quintic ease between lattice values. Straight blends leave creases along the lattice,
    which show up as boxy facets on the carved stone."""
    return t * t * t * (t * (t * 6 - 15) + 10)


def carve_noise(grid: VoxelGrid, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return sum(weight * value_noise(grid, cell, rng) for cell, weight in NOISE_OCTAVES).astype(
        np.float32
    )


def removal_times(
    distance: np.ndarray,
    region: np.ndarray,
    noise: np.ndarray,
    phase_start: float,
    phase_end: float,
    latest: float,
    lag: np.ndarray | None = None,
) -> np.ndarray:
    """Removal time inside `region`: furthest from the surface first, shifted by noise.

    Voxels are ordered by distance rank rather than raw distance, so every stage of the
    phase removes a similar amount of stone. Voxels just above the surface go last, near
    `phase_start + latest * (phase_end - phase_start)`. Near the surface the noise shrinks
    to the time left before that last cut, so it never holds a lumpy shell of stone back
    until the final stage; the form shows through the thinning skin instead.
    `lag` (0-1, optional) holds areas back: stone where it is higher is cut later than its
    depth alone says, weighted by `WORK_FRONT_WEIGHT`. Outside `region` the result is +inf.
    """
    times = np.full(distance.shape, np.inf, dtype=np.float32)
    values = distance[region]
    if values.size == 0:
        return times
    rank = _rank(values)
    key = 1 - rank
    if lag is not None:
        key = (1 - WORK_FRONT_WEIGHT) * key + WORK_FRONT_WEIGHT * lag[region]
        key = _rank(key)
    depth = EARLIEST_CUT + (latest - EARLIEST_CUT) * key
    headroom = np.minimum((latest - EARLIEST_CUT) * np.minimum(rank, 1 - key), NOISE_WEIGHT)
    order = np.clip(depth + headroom * noise[region], EARLIEST_CUT, latest)
    times[region] = phase_start + (phase_end - phase_start) * order
    return times


def _rank(values: np.ndarray) -> np.ndarray:
    """Each value's place in sorted order, spread evenly over 0-1."""
    rank = np.empty(values.size, dtype=np.float32)
    rank[np.argsort(values, kind="stable")] = np.linspace(0, 1, values.size, dtype=np.float32)
    return rank


def top_down_lag(grid: VoxelGrid, region: np.ndarray) -> np.ndarray:
    """0 at the top of `region`, rising to 1 at its bottom."""
    heights = np.broadcast_to(grid.centres(2).reshape(1, 1, -1), grid.shape)
    inside = heights[region]
    if inside.size == 0:
        return np.zeros(grid.shape, dtype=np.float32)
    span = max(float(inside.max() - inside.min()), 1e-6)
    return ((float(inside.max()) - heights) / span).astype(np.float32)


@dataclass
class CarvingFields:
    """Everything needed to extract the stone surface at any stage."""

    grid: VoxelGrid
    block: np.ndarray
    envelope: np.ndarray
    shared_times: np.ndarray
    shared_scale: float


def shared_fields(
    grid: VoxelGrid, block: np.ndarray, envelope: np.ndarray, noise: np.ndarray, branch: float
) -> CarvingFields:
    """The shared phase carves the block down to the family envelope."""
    region = (block < 0) & (envelope > 0)
    times = removal_times(envelope, region, noise, 0.0, branch, LATEST_SHARED_CUT)
    scale = float(envelope[region].max()) if region.any() else 1.0
    return CarvingFields(grid, block, envelope, times, scale)


def shared_stage_field(fields: CarvingFields, progress: float) -> np.ndarray:
    """Stone during the shared phase: the envelope plus block material not yet cut."""
    uncut = fields.shared_scale * (progress - np.minimum(fields.shared_times, 1e6))
    return np.maximum(fields.block, np.minimum(fields.envelope, uncut))


def statue_times(
    fields: CarvingFields, statue: np.ndarray, noise: np.ndarray, branch: float
) -> tuple[np.ndarray, float]:
    """The statue phase carves the envelope down to one statue's surface.

    It works from the top down, so the face shows before the base is finished.
    Outside the envelope the shared phase's times still apply (all before `branch`), so
    stone cut in the shared phase stays cut.
    """
    region = (fields.block < 0) & (fields.envelope <= 0) & (statue > 0)
    lag = top_down_lag(fields.grid, region)
    times = removal_times(statue, region, noise, branch, 1.0, LATEST_STATUE_CUT, lag)
    times = np.where(region, times, fields.shared_times).astype(np.float32)
    scale = float(statue[region].max()) if region.any() else 1.0
    return times, scale


def excess_stage_field(
    fields: CarvingFields, statue: np.ndarray, times: np.ndarray, scale: float, progress: float
) -> np.ndarray:
    """Stone still covering the statue: inside the block, outside the statue, not yet cut.

    The statue itself is rendered from its full-detail mesh; this is only the leftover.
    """
    clearance = STATUE_CLEARANCE_VOXELS * fields.grid.voxel_size
    uncut = scale * (progress - np.minimum(times, 1e6))
    return np.maximum(np.maximum(fields.block, clearance - statue), uncut)


def polygonize(grid: VoxelGrid, field: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Extracts the zero isosurface as (vertices, triangles); empty arrays if there is none."""
    if not (field < 0).any():
        return np.zeros((0, 3), np.float32), np.zeros((0, 3), np.uint32)
    level_set = vdb.FloatGrid(background=float(field.max()))
    level_set.transform = grid.transform()
    level_set.copyFromArray(
        np.ascontiguousarray(field, dtype=np.float32), ijk=grid.index_origin, tolerance=0.0
    )
    points, triangles, quads = level_set.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    if len(quads):
        quads = np.asarray(quads, dtype=np.uint32)
        split = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
        triangles = np.concatenate([np.asarray(triangles, dtype=np.uint32).reshape(-1, 3), split])
    return np.asarray(points, dtype=np.float32), np.asarray(triangles, dtype=np.uint32)
