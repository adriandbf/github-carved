"""Family configuration: which busts to carve, how, and where their sources come from."""

from __future__ import annotations

import io
import json
import math
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

SCULPT_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SCULPT_DIR.parent.parent
SOURCES_DIR = SCULPT_DIR / "sources"
FAMILIES_DIR = SCULPT_DIR / "families"
PACKS_DIR = REPO_ROOT / "packs"
FINISHES = ("rough", "worked", "polished")
MESH_SUFFIXES = (".glb", ".gltf", ".stl", ".obj")
RELEASE_LAYOUTS = ("single", "per-statue")


class ConfigError(ValueError):
    """The family configuration is missing or invalid."""


@dataclass(frozen=True)
class Source:
    file: str
    #: Where the file comes from; for manual sources, the page to download it from.
    url: str
    sha256: str
    #: True when the download needs a sign-in, so fetch_sources only checks the file.
    manual: bool = False
    #: Archive members to open in turn (nested archives allowed) to reach the mesh.
    extract: tuple[str, ...] = field(default=())

    @property
    def path(self) -> Path:
        return SOURCES_DIR / self.file

    def mesh_path(self) -> Path:
        """The mesh to import, unpacking it from the downloaded archive on first use."""
        if not self.extract:
            return self.path
        target = self.path.parent / "extracted" / Path(self.extract[-1]).name
        if not target.is_file():
            data = self.path.read_bytes()
            for member in self.extract:
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    data = archive.read(member)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        return target


@dataclass(frozen=True)
class Statue:
    id: str
    name: str
    present_yaw_degrees: float
    source: Source
    credit: dict[str, str]
    #: Turn about X (degrees) that stands a scan upright, for scans stored lying down.
    upright_degrees: float = 0.0
    #: Fraction of the (upright) height to keep from the top, to crop a statue to a bust.
    keep_top: float = 1.0
    #: Half-width (fraction of the height) kept around the head's axis, to trim out arms.
    keep_half_width: float = 1.0
    #: Contributor styles the statue suits (copied to the manifest).
    styles: tuple[str, ...] = ()
    #: First year the statue is assigned automatically (copied to the manifest).
    from_year: int | None = None


@dataclass(frozen=True)
class Family:
    pack_id: str
    pack_version: str
    stages: int
    frame_size: tuple[int, int]
    themes: tuple[str, ...]
    #: Yaw angles (degrees) every stage is rendered at, for the sway; 0 is the front view.
    angles: tuple[int, ...]
    #: First stage rendered in every finish level; earlier stages show mostly uncut stone.
    finish_from: int
    #: "single" or "per-statue": how the pack's frames are split across GitHub releases.
    release_layout: str
    id: str
    branch_at: float
    seed: int
    envelope_inflate: float
    statues: tuple[Statue, ...]

    @property
    def first_statue_stage(self) -> int:
        """Stages below this show the shared rough-out (matches the style-packs resolver)."""
        return math.ceil(self.branch_at * self.stages)

    @property
    def branch_progress(self) -> float:
        """Carving progress at which the shared phase ends."""
        return self.first_statue_stage / (self.stages - 1)

    def progress(self, stage: int) -> float:
        return stage / (self.stages - 1)

    def is_shared(self, stage: int) -> bool:
        return stage < self.branch_at * self.stages


def _require(data: dict, key: str, kind: type):
    value = data.get(key)
    if not isinstance(value, kind):
        raise ConfigError(f'"{key}" must be a {kind.__name__}, got {value!r}')
    return value


def _statue(data: dict) -> Statue:
    source_data = dict(_require(data, "source", dict))
    source_data["extract"] = tuple(source_data.get("extract", ()))
    source = Source(**source_data)
    statue = Statue(
        id=_require(data, "id", str),
        name=_require(data, "name", str),
        present_yaw_degrees=float(_require(data, "presentYawDegrees", (int, float))),
        source=source,
        credit=_require(data, "credit", dict),
        upright_degrees=float(data.get("uprightDegrees", 0)),
        keep_top=float(data.get("keepTop", 1)),
        keep_half_width=float(data.get("keepHalfWidth", 1)),
        styles=tuple(data.get("styles", ())),
        from_year=data.get("fromYear"),
    )
    if not statue.credit.get("license"):
        raise ConfigError(f"Statue {statue.id} has no recorded license; never ship one without it")
    for key, value in (("keepTop", statue.keep_top), ("keepHalfWidth", statue.keep_half_width)):
        if not 0 < value <= 1:
            raise ConfigError(f"Statue {statue.id}: {key} must be above 0 and at most 1")
    mesh_name = source.extract[-1] if source.extract else source.file
    if not mesh_name.lower().endswith(MESH_SUFFIXES):
        raise ConfigError(
            f"Statue {statue.id}: the mesh must be one of {', '.join(MESH_SUFFIXES)}, got {mesh_name}"
        )
    return statue


def load_family(family_id: str) -> Family:
    path = FAMILIES_DIR / f"{family_id}.json"
    if not path.is_file():
        known = ", ".join(sorted(p.stem for p in FAMILIES_DIR.glob("*.json")))
        raise ConfigError(f'Unknown family "{family_id}". Known families: {known}')
    data = json.loads(path.read_text(encoding="utf-8"))
    pack = _require(data, "pack", dict)
    family = _require(data, "family", dict)
    statues = tuple(_statue(statue) for statue in _require(data, "statues", list))
    if not statues:
        raise ConfigError(f"Family {family_id} lists no statues")
    ids = [statue.id for statue in statues]
    if len(set(ids)) != len(ids):
        raise ConfigError(f"Family {family_id} lists a statue id more than once")
    result = Family(
        pack_id=_require(pack, "id", str),
        pack_version=_require(pack, "version", str),
        stages=_require(pack, "stages", int),
        frame_size=tuple(_require(pack, "frameSize", list)),
        themes=tuple(_require(pack, "themes", list)),
        angles=tuple(pack.get("angles", [0])),
        finish_from=int(pack.get("finishFrom", pack["stages"] - 1)),
        release_layout=pack.get("releaseLayout", "single"),
        id=_require(family, "id", str),
        branch_at=float(_require(family, "branchAt", (int, float))),
        seed=_require(family, "seed", int),
        envelope_inflate=float(_require(family, "envelopeInflate", (int, float))),
        statues=statues,
    )
    if 0 not in result.angles or list(result.angles) != sorted(set(result.angles)):
        raise ConfigError("angles must be unique, ascending and include 0 (the front view)")
    if result.release_layout not in RELEASE_LAYOUTS:
        raise ConfigError(f"releaseLayout must be one of {', '.join(RELEASE_LAYOUTS)}")
    if not 0 <= result.finish_from <= result.stages - 1:
        raise ConfigError("finishFrom must be a stage number up to the final stage")
    if result.stages < 2 or not 0 < result.branch_at < 1:
        raise ConfigError("stages must be at least 2 and branchAt between 0 and 1")
    return result


def has_finishes(family: Family, stage: int) -> bool:
    """Whether this stage is rendered once per finish level (shared stages never are)."""
    return stage >= family.finish_from and not family.is_shared(stage)
