"""Family configuration: which busts to carve, how, and where their sources come from."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path

SCULPT_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SCULPT_DIR.parent.parent
SOURCES_DIR = SCULPT_DIR / "sources"
FAMILIES_DIR = SCULPT_DIR / "families"
PACKS_DIR = REPO_ROOT / "packs"
FINISHES = ("rough", "worked", "polished")


class ConfigError(ValueError):
    """The family configuration is missing or invalid."""


@dataclass(frozen=True)
class Source:
    file: str
    url: str
    sha256: str

    @property
    def path(self) -> Path:
        return SOURCES_DIR / self.file


@dataclass(frozen=True)
class Statue:
    id: str
    name: str
    present_yaw_degrees: float
    source: Source
    credit: dict[str, str]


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


def load_family(family_id: str) -> Family:
    path = FAMILIES_DIR / f"{family_id}.json"
    if not path.is_file():
        known = ", ".join(sorted(p.stem for p in FAMILIES_DIR.glob("*.json")))
        raise ConfigError(f'Unknown family "{family_id}". Known families: {known}')
    data = json.loads(path.read_text(encoding="utf-8"))
    pack = _require(data, "pack", dict)
    family = _require(data, "family", dict)
    statues = tuple(
        Statue(
            id=_require(statue, "id", str),
            name=_require(statue, "name", str),
            present_yaw_degrees=float(_require(statue, "presentYawDegrees", (int, float))),
            source=Source(**_require(statue, "source", dict)),
            credit=_require(statue, "credit", dict),
        )
        for statue in _require(data, "statues", list)
    )
    if not statues:
        raise ConfigError(f"Family {family_id} lists no statues")
    for statue in statues:
        if not statue.credit.get("license"):
            raise ConfigError(
                f"Statue {statue.id} has no recorded license; never ship one without it"
            )
    result = Family(
        pack_id=_require(pack, "id", str),
        pack_version=_require(pack, "version", str),
        stages=_require(pack, "stages", int),
        frame_size=tuple(_require(pack, "frameSize", list)),
        themes=tuple(_require(pack, "themes", list)),
        angles=tuple(pack.get("angles", [0])),
        finish_from=int(pack.get("finishFrom", pack["stages"] - 1)),
        id=_require(family, "id", str),
        branch_at=float(_require(family, "branchAt", (int, float))),
        seed=_require(family, "seed", int),
        envelope_inflate=float(_require(family, "envelopeInflate", (int, float))),
        statues=statues,
    )
    if 0 not in result.angles or list(result.angles) != sorted(set(result.angles)):
        raise ConfigError("angles must be unique, ascending and include 0 (the front view)")
    if not 0 <= result.finish_from <= result.stages - 1:
        raise ConfigError("finishFrom must be a stage number up to the final stage")
    if result.stages < 2 or not 0 < result.branch_at < 1:
        raise ConfigError("stages must be at least 2 and branchAt between 0 and 1")
    return result


def has_finishes(family: Family, stage: int) -> bool:
    """Whether this stage is rendered once per finish level (shared stages never are)."""
    return stage >= family.finish_from and not family.is_shared(stage)
