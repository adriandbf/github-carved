"""Carves a family of busts out of a marble block and renders every stage of a style pack.

Usage (one command rebuilds everything from the source scans and the family's seed):

    blender -b --python-exit-code 1 -P tools/sculpt/sculpt.py -- --family bust-forward

Options after `--`:
    --family ID        family config in tools/sculpt/families/ (required)
    --stages 0,10,35   only render these stages (default: all)
    --themes light     only render these themes (default: all in the config)
    --samples N        Cycles samples per frame (default 128)
    --voxel SIZE       carving voxel size in normalized units (default 0.005)
    --out DIR          output directory (default: packs/<pack id>)
    --angles -8,0,8    only render these angles (default: all in the config)
    --finishes rough   only render these finishes (default: all)
    --manifest-only    only rewrite manifest.json from the family config
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np  # noqa: E402

from carving import fields  # noqa: E402
from carving import staging  # noqa: E402
from carving.config import FINISHES, PACKS_DIR, Family, has_finishes, load_family  # noqa: E402
from fetch_sources import sha256_of  # noqa: E402

log = logging.getLogger("sculpt")

#: Stone left around the busts on each side and above them, in normalized units.
BLOCK_MARGIN = np.array([0.05, 0.05, 0.04], dtype=np.float32)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="sculpt.py")
    parser.add_argument("--family", required=True)
    parser.add_argument("--stages", type=lambda text: [int(s) for s in text.split(",")])
    parser.add_argument("--themes", type=lambda text: text.split(","))
    parser.add_argument("--samples", type=int, default=128)
    parser.add_argument("--voxel", type=float, default=0.005)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--angles", type=lambda text: [int(a) for a in text.split(",")])
    parser.add_argument("--finishes", type=lambda text: text.split(","))
    parser.add_argument("--manifest-only", action="store_true")
    return parser.parse_args(argv)


def check_sources(family: Family) -> None:
    for statue in family.statues:
        source = statue.source
        if not source.path.is_file():
            raise SystemExit(
                f"Missing source scan for {statue.id}: {source.path}\n"
                f"Run: python3 -I tools/sculpt/fetch_sources.py {family.id}"
            )
        if sha256_of(source.path) != source.sha256:
            raise SystemExit(f"Checksum mismatch for {source.path}; re-run fetch_sources.py")


def frame_paths(family: Family) -> tuple[str, dict[str, str]]:
    name = "{stage}_{angle}.webp" if len(family.angles) > 1 else "{stage}.webp"
    shared = f"families/{family.id}/shared/{{theme}}/{name}"
    statues = {statue.id: f"statues/{statue.id}/{{theme}}/{name}" for statue in family.statues}
    return shared, statues


def write_manifest(family: Family, out_dir: Path) -> None:
    shared, statue_frames = frame_paths(family)
    manifest = {
        "id": family.pack_id,
        "version": family.pack_version,
        "stages": family.stages,
        "frameSize": list(family.frame_size),
        "themes": list(family.themes),
        "angles": list(family.angles),
        "finishFrom": family.finish_from,
        "releaseLayout": family.release_layout,
        "families": [
            {
                "id": family.id,
                "branchAt": family.branch_at,
                "sharedFrames": shared,
                "statues": [
                    {
                        "id": statue.id,
                        "name": statue.name,
                        "frames": statue_frames[statue.id],
                        "finishes": list(FINISHES),
                        "credit": statue.credit,
                        **({"styles": list(statue.styles)} if statue.styles else {}),
                        **({"fromYear": statue.from_year} if statue.from_year else {}),
                    }
                    for statue in family.statues
                ],
            }
        ],
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


def main(argv: list[str]) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    args = parse_args(argv)
    family = load_family(args.family)
    out_dir = args.out or PACKS_DIR / family.pack_id
    if args.manifest_only:
        write_manifest(family, out_dir)
        log.info("Wrote %s", out_dir / "manifest.json")
        return
    check_sources(family)
    stages = args.stages if args.stages is not None else list(range(family.stages))
    themes = args.themes or list(family.themes)
    angles = args.angles or list(family.angles)
    finishes = args.finishes or list(FINISHES)
    started = time.monotonic()

    scene = staging.reset_scene(family.frame_size, args.samples)
    busts = {statue.id: staging.import_bust(statue) for statue in family.statues}
    low = np.min([vertices.min(axis=0) for vertices, _ in busts.values()], axis=0)
    high = np.max([vertices.max(axis=0) for vertices, _ in busts.values()], axis=0)
    block_low = np.array([low[0], low[1], 0.0], dtype=np.float32) - BLOCK_MARGIN * [1, 1, 0]
    block_high = high + BLOCK_MARGIN
    grid = fields.VoxelGrid.around(block_low, block_high, args.voxel)
    reach = float(np.linalg.norm(block_high - block_low))
    log.info("Voxel grid %s at %.4f", grid.shape, args.voxel)

    statue_sdfs = {sid: fields.mesh_sdf(grid, v, t, reach) for sid, (v, t) in busts.items()}
    envelope = np.min(list(statue_sdfs.values()), axis=0) - family.envelope_inflate
    block = fields.box_sdf(grid, block_low, block_high)
    noise = fields.carve_noise(grid, family.seed)
    branch = family.branch_progress
    carving = fields.shared_fields(grid, block, envelope, noise, branch)
    statue_times = {
        sid: fields.statue_times(carving, sdf, noise, branch) for sid, sdf in statue_sdfs.items()
    }
    log.info("Carving fields ready after %.0fs", time.monotonic() - started)

    studio = staging.Studio(scene, block_low, block_high)
    stone = {name: staging.marble_material(name, name) for name in staging.SURFACES}
    statue_objects = {
        sid: staging.mesh_object(sid, v, t, stone["carving"]) for sid, (v, t) in busts.items()
    }
    shared_template, statue_templates = frame_paths(family)

    def render(relative: str, token: str, turned: list) -> None:
        for angle in angles:
            staging.set_turn(turned, angle)
            for theme in themes:
                studio.use_theme(theme)
                path = out_dir / (
                    relative.replace("{theme}", theme)
                    .replace("{stage}", token)
                    .replace("{angle}", str(angle))
                )
                size = staging.render_frame(scene, path)
                log.info("  %s (%d KB)", path.relative_to(out_dir), size // 1024)

    for stage in stages:
        progress = family.progress(stage)
        log.info("Stage %d (progress %.3f)", stage, progress)
        if family.is_shared(stage):
            for obj in statue_objects.values():
                obj.hide_render = True
            vertices, triangles = fields.polygonize(
                grid, fields.shared_stage_field(carving, progress)
            )
            block_object = staging.mesh_object("stone", vertices, triangles, stone["block"])
            render(shared_template, str(stage), [block_object])
            staging.remove_object(block_object)
            continue
        for sid, statue_object in statue_objects.items():
            for other in statue_objects.values():
                other.hide_render = other is not statue_object
            times, scale = statue_times[sid]
            excess = fields.excess_stage_field(carving, statue_sdfs[sid], times, scale, progress)
            vertices, triangles = fields.polygonize(grid, excess)
            excess_object = (
                staging.mesh_object("excess", vertices, triangles, stone["block"])
                if len(triangles)
                else None
            )
            turned = [statue_object, excess_object]
            if has_finishes(family, stage):
                for finish in finishes:
                    statue_object.data.materials[0] = stone[finish]
                    render(statue_templates[sid], f"{stage}-{finish}", turned)
            else:
                statue_object.data.materials[0] = stone["carving"]
                render(statue_templates[sid], str(stage), turned)
            staging.set_turn(turned, 0)
            staging.remove_object(excess_object)

    write_manifest(family, out_dir)
    log.info("Done in %.0fs; wrote %s", time.monotonic() - started, out_dir)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
